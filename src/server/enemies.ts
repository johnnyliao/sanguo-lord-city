import { setBanter } from "shared/banter";
import { getFieldRemotes } from "shared/fieldNet";
import { meleeGap, MELEE_HEIGHT } from "shared/fieldCombat";
import { ENEMY_GROUP } from "./collisionGroups";
// Field enemies: 黃巾賊 and 黃巾精英賊 (R15 bandits with a spear) and wild generals. They run at the nearest lord and swing at it
// when it is in reach (a short wind-up, then the blow lands). Damage to players goes through the player's Humanoid. Damage to enemies
// goes through damageEnemy so the killer is remembered.
import { COUNTRY_INFO, RAW_CHARACTERS } from "shared/combat/data";
import { factionColor } from "shared/factionColor";
import { applyBlow, recordHit, startFight } from "./contribution";
import { GUARD } from "shared/armory";
import { attachEnemyPlate } from "./enemyPlate";
import { attachEnemyWeapon, npcHit, npcSweep } from "./enemyWeapon";
import { generalModel } from "./generalModel";

const field = getFieldRemotes();
const Players = game.GetService("Players");
const Workspace = game.GetService("Workspace");
const ServerStorage = game.GetService("ServerStorage");
const CollectionService = game.GetService("CollectionService");
const RunService = game.GetService("RunService");
const TweenService = game.GetService("TweenService");

export const ENEMY_TAG = "FieldEnemy";
export const BANDIT_HP = 60;
export const BANDIT_SPEED = 12;
/** Kind of a field enemy, also the EnemyKind attribute: "normal" 黃巾賊, "elite" 黃巾精英賊, "general" a wild general. */
export type EnemyKind = "normal" | "elite" | "general";
/** Elite: 3x the normal HP and 1.3x the normal size. Wild general: 5x the HP. */
const ELITE_HP_MULT = 3;
const GENERAL_HP_MULT = 5;
const ELITE_SIZE_MULT = 1.3;
/** Per kind: reach in studs, damage of one blow, cooldown in seconds between the starts of two swings. */
const ATTACK_STATS: Record<EnemyKind, { reach: number; damage: number; cooldown: number }> = {
	normal: { reach: 5, damage: 8, cooldown: 1.6 },
	elite: { reach: 5, damage: 12, cooldown: 1.3 },
	general: { reach: 6, damage: 15, cooldown: 0.85 },
};
/** Swing timing: the enemy stands still and faces its target for WINDUP (the telegraph), the swing animation starts, the blow lands IMPACT_AT later, and the swing ends SWING_TIME after it started. */
const WINDUP = 0.2;
const IMPACT_AT = 0.35;
const SWING_TIME = 0.6;
/** A blow only lands while the target is still within reach + this slack and in front of the enemy (dot > SWING_FRONT). */
const REACH_SLACK = 1;
const SWING_FRONT = 0.3;
const RETARGET_EVERY = 0.1;
const TURN_RATE = 14;
const STAND_UP_TIME = 0.2;
const RUN_STOP_HYSTERESIS = 0.1;
const FADE_TIME = 1.5;
const CLEANUP_AFTER = 2;
const RECOIL = 0.085;
/** A nudge slides for this long; its stagger lasts a little short of the sword ultimate's tick gap. */
export const NUDGE_TIME = 0.16;
const NUDGE_STUN = 0.16;

/** Fired as (enemy: Model, killer: Player | undefined) when an enemy dies. Server side only (ServerStorage.EnemyDefeated). */
export const EnemyDefeated: BindableEvent = (() => {
	let ev = ServerStorage.FindFirstChild("EnemyDefeated") as BindableEvent | undefined;
	if (ev === undefined) {
		ev = new Instance("BindableEvent");
		ev.Name = "EnemyDefeated";
		ev.Parent = ServerStorage;
	}
	return ev;
})();

/** One swing in progress: the target is the one faced at the start; the times are os.clock() values. */
interface Swing {
	target: BasePart;
	playAt: number;
	impactAt: number;
	endAt: number;
	played: boolean;
	resolved: boolean;
}

interface Enemy {
	id: number;
	model: Model;
	humanoid: Humanoid;
	root: BasePart;
	lastAttacker: Player | undefined;
	nextRetarget: number;
	/** os.clock() time before which this enemy may not start another swing. */
	nextAttack: number;
	stunUntil: number;
	recoverUntil: number;
	pullCenter?: Vector3;
	/** A short slide without a fall (knockEnemy "nudge"). */
	nudge?: { velocity: Vector3; until: number };
	kind: EnemyKind;
	target: BasePart | undefined;
	dead: boolean;
	/** Camp centre: when set, the bandit only chases lords within BANDIT_LEASH of it and walks back otherwise. */
	home: Vector3 | undefined;
	/** Tutorial bandit: the UserId of the only player it chases and can be hit by. */
	owner: number | undefined;
	/** Reach, blow damage and cooldown of this enemy (ATTACK_STATS of its kind). */
	reach: number;
	damage: number;
	cooldown: number;
	/** The walk / idle / run clips and the swing clip (undefined when it failed to load). */
	anims: EnemyAnims;
	swing: Swing | undefined;
	standingUp?: { from: CFrame; to: CFrame; startedAt: number };
	moving: boolean;
	stopRunAt: number;
}

interface EnemyAnims {
	idle: AnimationTrack | undefined;
	run: AnimationTrack | undefined;
	attack: AnimationTrack | undefined;
}

/** Camp bandits chase a lord only while that lord is within this many studs of the camp centre. */
export const BANDIT_LEASH = 45;

const enemies = new Map<Model, Enemy>();
let nextId = 1;
let loop: RBXScriptConnection | undefined;

// The 黃巾兵 look of the old game: ServerStorage.Avatars.xiaobing_huangjin (a stored R15 mesh model, copied with the place) holding the
// generic soldier weapon ServerStorage.Weapons.zhaoyun (the old weaponNameFor gives every xiaobing_* the zhaoyun spear).
const IDLE_ID = "rbxassetid://507766388";
const RUN_ID = "rbxassetid://913376220";
/** Swing of the 黃巾 bandits: zhaoyun's spear thrust, the soldiers' clip (animIds.ts SOLDIER_ANIMS.attack). */
const BANDIT_ATTACK_ID = "rbxassetid://100367276490268";
/** Swing of each wild general: its own attack clip (animIds.ts CHAR_ANIMS[charId].attack), so it swings the weapon it holds. */
const GENERAL_ATTACK_IDS: Record<string, string> = {
	zhangliao: "rbxassetid://77856701004123",
	caocao: "rbxassetid://77539385585321",
	simayi: "rbxassetid://122046491305455",
	zhenji: "rbxassetid://92921074076737",
	xuchu: "rbxassetid://83986224991269",
	sunquan: "rbxassetid://77539385585321",
	daqiao: "rbxassetid://122046491305455",
	zhouyu: "rbxassetid://77539385585321",
	xiaoqiao: "rbxassetid://122046491305455",
	sunce: "rbxassetid://83986224991269",
	zhangfei: "rbxassetid://100367276490268",
	guanyu: "rbxassetid://138624378858270",
	zhugeliang: "rbxassetid://122046491305455",
	machao: "rbxassetid://100367276490268",
	zhaoyun: "rbxassetid://100367276490268",
};

function attachSpear(model: Model): void {
	const tpl = ServerStorage.FindFirstChild("Weapons")?.FindFirstChild("zhaoyun");
	if (tpl === undefined || !tpl.IsA("Model")) return;
	const weapon = tpl.Clone();
	weapon.Name = "Weapon";
	for (const d of weapon.GetDescendants()) {
		if (!d.IsA("Attachment") || (d.Name !== "RightGrip" && d.Name !== "LeftGrip")) continue;
		const part = d.Parent;
		const right = d.Name === "RightGrip";
		const hand = model.FindFirstChild(right ? "RightHand" : "LeftHand");
		const grip = hand?.FindFirstChild(right ? "RightGripAttachment" : "LeftGripAttachment");
		if (part === undefined || !part.IsA("BasePart") || hand === undefined || !hand.IsA("BasePart") || grip === undefined || !grip.IsA("Attachment")) continue;
		const weld = new Instance("Weld");
		weld.Name = "WeaponGrip";
		weld.Part0 = hand;
		weld.Part1 = part;
		weld.C0 = grip.CFrame;
		weld.C1 = d.CFrame;
		weld.Parent = part;
	}
	for (const d of weapon.GetDescendants()) {
		if (d.IsA("BasePart")) {
			d.Anchored = false;
			d.CanCollide = false;
			d.CanQuery = false;
			d.CanTouch = false;
			d.Massless = true;
		}
	}
	weapon.Parent = model;
}

/** Makes every part of a freshly cloned model a walking NPC part: only the root collides (like every field enemy). */
function prepareNpc(model: Model): void {
	for (const d of model.GetDescendants()) {
		if (d.IsA("BasePart")) {
			d.Anchored = false;
			d.CollisionGroup = ENEMY_GROUP;
			d.CanCollide = d.Name === "HumanoidRootPart";
			d.CanQuery = true;
			d.CanTouch = true;
		}
	}
}

/** Clones a stored 黃巾 model (ServerStorage.Avatars.<templateName>), scales it by sizeMult and gives it the 黃巾 spear. */
function buildBanditModel(templateName: string, sizeMult: number): Model {
	const tpl = ServerStorage.FindFirstChild("Avatars")?.FindFirstChild(templateName);
	if (tpl === undefined || !tpl.IsA("Model")) error(`ServerStorage.Avatars.${templateName} is missing (a 黃巾 model)`);
	const model = tpl.Clone();
	prepareNpc(model);
	// Scaled before the spear is welded, so the grip follows the new size.
	if (sizeMult !== 1) model.ScaleTo(model.GetScale() * sizeMult);
	attachSpear(model);
	return model;
}

function loadTrack(animator: Animator, id: string, looped: boolean): AnimationTrack | undefined {
	const a = new Instance("Animation");
	a.AnimationId = id;
	const [ok, track] = pcall(() => animator.LoadAnimation(a));
	if (!ok) return undefined;
	const t = track as AnimationTrack;
	t.Looped = looped;
	return t;
}

/** Loads the idle, run and swing clips on the server Animator and starts the idle one. */
export function playMoveAnims(humanoid: Humanoid, attackId: string): EnemyAnims {
	let animator = humanoid.FindFirstChildOfClass("Animator");
	if (animator === undefined) {
		animator = new Instance("Animator");
		animator.Parent = humanoid;
	}
	const idle = loadTrack(animator, IDLE_ID, true);
	const run = loadTrack(animator, RUN_ID, true);
	const attack = loadTrack(animator, attackId, false);
	if (idle !== undefined) idle.Priority = Enum.AnimationPriority.Idle;
	if (run !== undefined) run.Priority = Enum.AnimationPriority.Movement;
	if (attack !== undefined) attack.Priority = Enum.AnimationPriority.Action;
	idle?.Play();
	return { idle, run, attack };
}

function nearestLord(from: Vector3, home?: Vector3): BasePart | undefined {
	let best: BasePart | undefined;
	let bestDist = math.huge;
	for (const p of Players.GetPlayers()) {
		const ch = p.Character;
		const hum = ch?.FindFirstChildOfClass("Humanoid");
		const root = ch?.FindFirstChild("HumanoidRootPart");
		if (hum === undefined || hum.Health <= 0 || root === undefined || !root.IsA("BasePart")) continue;
		if (home !== undefined && root.Position.sub(home).Magnitude > BANDIT_LEASH) continue;
		const d = root.Position.sub(from).Magnitude;
		if (d < bestDist) {
			bestDist = d;
			best = root;
		}
	}
	return best;
}

/** The live root of the tutorial owner (by UserId); undefined when that player is gone or dead. */
function ownerRoot(userId: number): BasePart | undefined {
	const p = Players.GetPlayerByUserId(userId);
	if (p === undefined) return undefined;
	const ch = p.Character;
	const hum = ch?.FindFirstChildOfClass("Humanoid");
	const root = ch?.FindFirstChild("HumanoidRootPart");
	if (hum === undefined || hum.Health <= 0 || root === undefined || !root.IsA("BasePart")) return undefined;
	return root;
}

/** Whether a player may see and hit this enemy: tutorial enemies (TutorialOwner set) belong to one player only. */
export function visibleTo(model: Model, player: Player): boolean {
	const owner = model.GetAttribute("TutorialOwner");
	return owner === undefined || owner === player.UserId;
}

function fadeAndRemove(model: Model): void {
	const info = new TweenInfo(FADE_TIME, Enum.EasingStyle.Linear);
	for (const d of model.GetDescendants()) {
		if (d.IsA("BasePart")) TweenService.Create(d, info, { Transparency: 1 }).Play();
	}
	task.delay(CLEANUP_AFTER, () => model.Destroy());
}

function onDied(e: Enemy): void {
	if (e.dead) return;
	e.dead = true;
	cancelSwing(e);
	enemies.delete(e.model);
	CollectionService.RemoveTag(e.model, ENEMY_TAG);
	const killer = e.lastAttacker !== undefined && e.lastAttacker.Parent === Players ? e.lastAttacker : undefined;
	EnemyDefeated.Fire(e.model, killer);
	fadeAndRemove(e.model);
}

/** Smoothly turns the enemy's root toward `point` (flat, upright) at up to `rate` rad/s. */
function faceTowards(root: BasePart, point: Vector3, dt: number, rate = TURN_RATE): void {
	const delta = new Vector3(point.X - root.Position.X, 0, point.Z - root.Position.Z);
	if (delta.Magnitude < 0.01) return;
	const goal = delta.Unit;
	const look = new Vector3(root.CFrame.LookVector.X, 0, root.CFrame.LookVector.Z);
	if (look.Magnitude < 0.01) {
		root.CFrame = CFrame.lookAt(root.Position, root.Position.add(goal));
		return;
	}
	const cur = look.Unit;
	const angle = math.atan2(cur.Z * goal.X - cur.X * goal.Z, cur.Dot(goal));
	if (math.abs(angle) < 0.005) return;
	const stepAngle = math.clamp(angle, -rate * dt, rate * dt);
	const nextDir = CFrame.Angles(0, stepAngle, 0).VectorToWorldSpace(cur);
	root.CFrame = CFrame.lookAt(root.Position, root.Position.add(nextDir));
}

/** Starts a swing at `target`: the enemy stops, smoothly turns to it during WINDUP (keeping idle alive so there is no dead pose gap), then swings. */
function startSwing(e: Enemy, target: BasePart, now: number): void {
	e.nextAttack = now + e.cooldown;
	e.swing = {
		target,
		playAt: now + WINDUP,
		impactAt: now + WINDUP + IMPACT_AT,
		endAt: now + WINDUP + SWING_TIME,
		played: false,
		resolved: false,
	};
	e.humanoid.MoveTo(e.root.Position);
	e.humanoid.AutoRotate = false;
	e.stopRunAt = 0;
	e.anims.run?.Stop(0.12);
	if (e.anims.idle?.IsPlaying === false) e.anims.idle.Play(0.12);
}

/** Ends a swing early (knock-back, death). */
function cancelSwing(e: Enemy): void {
	e.swing = undefined;
	e.humanoid.AutoRotate = true;
	e.anims.attack?.Stop(0.08);
}

/** The blow: lands only if the target is still in reach + REACH_SLACK and in front of the enemy. */
function strike(e: Enemy, target: BasePart): void {
	if (e.dead || e.humanoid.Health <= 0 || target.Parent === undefined) return;
	const hum = target.Parent.FindFirstChildOfClass("Humanoid");
	if (hum === undefined || hum.Health <= 0) return;
	const to = new Vector3(target.Position.X - e.root.Position.X, 0, target.Position.Z - e.root.Position.Z);
	const dist = to.Magnitude;
	if (math.abs(target.Position.Y - e.root.Position.Y) > MELEE_HEIGHT || dist > e.reach + REACH_SLACK) return;
	if (dist > 0.01) {
		const look = e.root.CFrame.LookVector;
		const facing = new Vector3(look.X, 0, look.Z).Unit.Dot(to.Unit);
		if (facing <= SWING_FRONT) return;
	}
	const player = Players.GetPlayerFromCharacter(target.Parent as Model);
	if (player?.GetAttribute("Capturing")) return;
	const id = player?.GetAttribute("CompanionChar");
	let absorbed = 0;
	let damage = id === "xuchu" ? e.damage * 0.92 : e.damage;
	if (player) {
		player.SetAttribute("FieldCombatAt", os.clock());
		if (((player.GetAttribute("GuardUntil") as number | undefined) ?? 0) > game.Workspace.GetServerTimeNow()) damage *= 1 - GUARD.cut;
		if (id === "sunquan") {
			const shield = (player.GetAttribute("GuardHP") as number | undefined) ?? 0;
			absorbed = math.min(damage, shield);
			player.SetAttribute("GuardHP", shield - absorbed);
			damage -= absorbed;
		}
		const before = hum.Health;
		applyBlow(e.model, player, hum, damage, absorbed);
		const knock =
			hum.Health > 0 && hum.Health < before && dist > 0.01 && !target.Anchored && !hum.PlatformStand
				? to.Unit.mul(14)
				: undefined;
		npcHit(player, e.model, hum, before, knock);
	} else hum.TakeDamage(damage);
}

/** Advances the swing in progress: clip start, the blow, and the end (the idle clip comes back). */
function updateSwing(e: Enemy, now: number, dt: number): void {
	const s = e.swing;
	if (s === undefined) return;
	if (!s.played && s.target.Parent !== undefined) {
		faceTowards(e.root, s.target.Position, dt);
	}
	if (!s.played && now >= s.playAt) {
		s.played = true;
		// Commit to the direction shown during windup. Sidestepping still dodges.
		if (e.kind !== "normal" && s.target.Parent) {
			const forward = e.root.CFrame.LookVector;
			const room = s.target.Position.sub(e.root.Position).Dot(forward) - meleeGap(e.kind);
			if (room > 0.5) e.humanoid.MoveTo(e.root.Position.add(forward.mul(math.min(room, 3.5))));
		}
		npcSweep(e.model);
		e.anims.attack?.Play(0.08);
	}
	if (!s.resolved && now >= s.impactAt) {
		s.resolved = true;
		strike(e, s.target);
	}
	if (now >= s.endAt) {
		e.swing = undefined;
		e.humanoid.AutoRotate = true;
		e.anims.attack?.Stop(0.15);
		if (e.anims.idle?.IsPlaying === false) e.anims.idle.Play(0.15);
	}
}

/**
 * Stands a knocked-down enemy upright at a safe height. Only the root collides, so a fallen enemy lies with its root about a
 * stud above the floor; turning it upright there would push its legs into the floor. The root is raised to at least the
 * standing height above the floor found by a downward raycast (or by HipHeight when nothing is below).
 */
function standUpTarget(e: Enemy): CFrame {
	const pos = e.root.Position;
	const params = new RaycastParams();
	params.RespectCanCollide = true;
	params.FilterDescendantsInstances = [e.model];
	params.FilterType = Enum.RaycastFilterType.Exclude;
	const hit = Workspace.Raycast(pos.add(new Vector3(0, 4, 0)), new Vector3(0, -10, 0), params);
	const safeY =
		hit !== undefined
			? math.max(pos.Y, hit.Position.Y + e.humanoid.HipHeight + e.root.Size.Y * 0.5 + 0.15)
			: pos.Y + e.humanoid.HipHeight;
	const at = new Vector3(pos.X, safeY, pos.Z);
	// Keep the horizontal facing; a root lying on its side may look straight up or down, then its UpVector gives the facing.
	const look = e.root.CFrame.LookVector;
	let flat = new Vector3(look.X, 0, look.Z);
	if (flat.Magnitude < 0.05) {
		const up = e.root.CFrame.UpVector;
		flat = new Vector3(-up.X, 0, -up.Z).mul(look.Y >= 0 ? 1 : -1);
	}
	return flat.Magnitude > 0.05 ? CFrame.lookAt(at, at.add(flat.Unit)) : new CFrame(at);
}

function step(dt: number): void {
	const now = os.clock();
	for (const [, e] of enemies) {
		if (e.dead || e.humanoid.Health <= 0) continue;
		if (e.pullCenter && now < e.stunUntil) {
			const offset = e.pullCenter.sub(e.root.Position);
			const flat = new Vector3(offset.X, 0, offset.Z);
			// Ease to a stop outside the lord. Physics still blocks the slide at walls.
			const gap = meleeGap(e.kind);
			if (flat.Magnitude > gap) {
				const speed = math.min(29, (flat.Magnitude - gap) * 12);
				const y = math.clamp(e.root.AssemblyLinearVelocity.Y, -24, 0);
				e.root.AssemblyLinearVelocity = flat.Unit.mul(speed).add(Vector3.yAxis.mul(y));
			}
		}
		if (e.nudge) {
			const done = now >= e.nudge.until;
			if (!e.humanoid.PlatformStand) {
				const push = done ? Vector3.zero : e.nudge.velocity;
				const y = math.clamp(e.root.AssemblyLinearVelocity.Y, -24, 0);
				e.root.AssemblyLinearVelocity = new Vector3(push.X, y, push.Z);
			}
			if (done) e.nudge = undefined;
		}
		if (now < e.stunUntil) continue;
		e.pullCenter = undefined;
		if (e.standingUp !== undefined) {
			const t = math.clamp((now - e.standingUp.startedAt) / STAND_UP_TIME, 0, 1);
			const alpha = t * t * (3 - 2 * t);
			e.root.CFrame = e.standingUp.from.Lerp(e.standingUp.to, alpha);
			e.root.AssemblyLinearVelocity = Vector3.zero;
			e.root.AssemblyAngularVelocity = Vector3.zero;
			if (t >= 1) {
				e.standingUp = undefined;
				e.humanoid.PlatformStand = false;
				e.humanoid.ChangeState(Enum.HumanoidStateType.GettingUp);
			}
			continue;
		}
		if (e.humanoid.PlatformStand || e.root.CFrame.UpVector.Y < 0.65) {
			e.humanoid.PlatformStand = true;
			e.root.AssemblyLinearVelocity = Vector3.zero;
			e.root.AssemblyAngularVelocity = Vector3.zero;
			e.standingUp = { from: e.root.CFrame, to: standUpTarget(e), startedAt: now };
			continue;
		}
		// Server-led smooth braking near meleeGap: stop MoveTo cleanly and apply only gentle damped pushback when overlapping.
		const foe = e.target;
		if (foe?.Parent) {
			const delta = e.root.Position.sub(foe.Position);
			const away = new Vector3(delta.X, 0, delta.Z);
			const short = meleeGap(e.kind) - away.Magnitude;
			if (short > -2.5 && math.abs(delta.Y) <= MELEE_HEIGHT) {
				const axis = away.Magnitude > 0.01 ? away.Unit : Vector3.xAxis;
				const v = e.root.AssemblyLinearVelocity;
				const approach = math.clamp(foe.AssemblyLinearVelocity.Dot(axis), 0, 16);
				const room = -short - approach * 0.08;
				if (short > 0.05 || (approach > 2 && room <= 0)) {
					e.humanoid.MoveTo(e.root.Position);
					e.humanoid.Move(Vector3.zero);
				}
				if (short > 0.25) {
					const desiredOut = math.min(6, (short - 0.25) * 8);
					const curOut = v.Dot(axis);
					if (desiredOut > curOut) {
						const damp = math.min(1, dt * 10);
						e.root.AssemblyLinearVelocity = v.add(axis.mul((desiredOut - curOut) * damp));
					}
				}
			}
		}
		if (e.swing !== undefined) {
			updateSwing(e, now, dt);
			continue;
		}
		if (!e.moving && e.stopRunAt > 0 && now >= e.stopRunAt) {
			e.stopRunAt = 0;
			e.anims.run?.Stop(0.15);
			if (e.anims.idle?.IsPlaying === false) e.anims.idle.Play(0.15);
		}
		if (now >= e.nextRetarget) {
			e.nextRetarget = now + RETARGET_EVERY;
			e.target = e.owner !== undefined ? ownerRoot(e.owner) : nearestLord(e.root.Position, e.home);
			const target = e.target;
			if (!target) e.humanoid.MoveTo(e.home ?? e.root.Position);
			else {
				const delta = target.Position.sub(e.root.Position);
				const planar = new Vector3(delta.X, 0, delta.Z);
				const toward = planar.Magnitude > 0.05 ? planar.Unit : Vector3.zAxis;
				const side = toward.Cross(Vector3.yAxis).mul(e.id % 2 === 0 ? 1 : -1);
				const v = target.AssemblyLinearVelocity;
				const lead = new Vector3(v.X, 0, v.Z).mul(e.kind === "normal" ? 0 : 0.22);
				const flank = e.owner !== undefined || planar.Magnitude <= e.reach ? 0 : planar.Magnitude > 9 ? 2.6 : 1.4;
				const gap = meleeGap(e.kind);
				const goal = target.Position.add(side.mul(flank)).sub(toward.mul(gap - 0.85));
				const safeLead = lead.sub(toward.mul(math.min(0, lead.Dot(toward))));
				e.humanoid.MoveTo(lead.Magnitude < 5 ? goal.add(safeLead) : goal);
			}
		}
		const t = e.target;
		if (t === undefined || t.Parent === undefined) continue;
		const delta = t.Position.sub(e.root.Position);
		if (math.abs(delta.Y) > MELEE_HEIGHT) continue;
		const dist = new Vector3(delta.X, 0, delta.Z).Magnitude;
		const rush = e.kind !== "normal" && dist <= e.reach + 3;
		if ((dist <= e.reach + 0.2 || rush) && now >= e.nextAttack) startSwing(e, t, now);
	}
}

/**
 * Common spawn of every field enemy: sets the kind (HP, reach and blow damage), the AI loop, the death hook, the nameplate and
 * the Workspace placement. `model` is a fresh NPC model (prepareNpc already applied) and is returned parented to Workspace.
 * `attackId` is the swing clip; `faction` the colour of a wild general's nameplate.
 */
function spawnEnemy(
	model: Model,
	name: string,
	kind: EnemyKind,
	position: Vector3,
	home: Vector3 | undefined,
	owner: number | undefined,
	attackId: string,
	faction: Color3 | undefined,
	hpMult = 1,
): Model {
	model.Name = name;
	model.SetAttribute("EnemyKind", kind);
	if (owner !== undefined) {
		model.SetAttribute("TutorialOwner", owner);
	}
	const humanoid = model.FindFirstChildOfClass("Humanoid") as Humanoid;
	const root = model.FindFirstChild("HumanoidRootPart") as BasePart;
	const hp = (kind === "elite" ? BANDIT_HP * ELITE_HP_MULT : kind === "general" ? BANDIT_HP * GENERAL_HP_MULT : BANDIT_HP) * hpMult;
	const stats = ATTACK_STATS[kind];
	humanoid.DisplayName = name;
	// The nameplate (enemyPlate.ts) replaces the Humanoid's own name tag.
	humanoid.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None;
	humanoid.MaxHealth = hp;
	humanoid.Health = hp;
	if (kind === "general") startFight(model, hp);
	humanoid.WalkSpeed = kind === "general" ? 18 : kind === "elite" ? 16 : BANDIT_SPEED;
	for (const state of [Enum.HumanoidStateType.FallingDown, Enum.HumanoidStateType.Ragdoll]) humanoid.SetStateEnabled(state, false);
	const anims = playMoveAnims(humanoid, attackId);
	attachEnemyPlate(model, name, kind, faction);
	model.PivotTo(new CFrame(position));
	model.Parent = Workspace;
	root.SetNetworkOwner(undefined);
	CollectionService.AddTag(model, ENEMY_TAG);
	const e: Enemy = {
		id: nextId++,
		model,
		humanoid,
		root,
		lastAttacker: undefined,
		nextRetarget: 0,
		nextAttack: 0,
		stunUntil: 0, recoverUntil: 0, kind,
		target: undefined,
		dead: false,
		home,
		owner,
		reach: stats.reach,
		damage: stats.damage,
		cooldown: stats.cooldown,
		anims,
		swing: undefined,
		moving: false,
		stopRunAt: 0,
	};
	humanoid.Running.Connect((speed) => {
		if (speed > 1) {
			e.moving = true;
			e.stopRunAt = 0;
			if (e.swing !== undefined) return;
			anims.idle?.Stop(0.15);
			if (anims.run?.IsPlaying === false) anims.run.Play(0.15);
		} else {
			e.moving = false;
			if (e.swing !== undefined) return;
			if (e.stopRunAt === 0) e.stopRunAt = os.clock() + RUN_STOP_HYSTERESIS;
		}
	});
	enemies.set(model, e);
	humanoid.Died.Connect(() => {
		// Finish recording the lethal hit even with immediate signal dispatch.
		if (kind === "general") task.defer(() => onDied(e));
		else onDied(e);
	});
	if (loop === undefined) loop = RunService.Heartbeat.Connect(step);
	return model;
}

/**
 * Builds an R15 yellow-brown 黃巾 enemy at `position` and returns its model. Camp enemies pass `home` (see BANDIT_LEASH);
 * tutorial bandits pass `owner`, their UserId. kind "elite" uses ServerStorage.Avatars.xiaobing_huangjin_boss at 1.3x the size.
 * Yields once (rig build).
 */
export function spawnBandit(position: Vector3, home?: Vector3, owner?: number, kind: EnemyKind = "normal"): Model {
	const elite = kind === "elite";
	const model = buildBanditModel(elite ? "xiaobing_huangjin_boss" : "xiaobing_huangjin", elite ? ELITE_SIZE_MULT : 1);
	return spawnEnemy(model, "黃巾賊", kind, position, home, owner, BANDIT_ATTACK_ID, undefined);
}

/**
 * A wild general of charId (a RAW_CHARACTERS id) at `position`, on the same AI as the bandits and leashed to `home`.
 * Its model is the stored general avatar (generalModel). Its weapon is attached on the client (src/client/enemyWeapons.client.ts).
 * opts.hpMult scales the max HP (set before the fight starts); opts.title prefixes the shown name. Yields once (rig build).
 */
export function spawnWildGeneral(position: Vector3, home: Vector3, charId: string, opts?: { hpMult?: number; title?: string }): Model {
	const def = RAW_CHARACTERS.find((d) => d.id === charId);
	if (def === undefined) error(`unknown general ${charId}`);
	const cloth = Color3.fromHex(string.format("%06x", COUNTRY_INFO[def.country].color));
	const model = generalModel(charId, cloth);
	prepareNpc(model);
	model.SetAttribute("CharId", charId);
	attachEnemyWeapon(model, charId);
	const attackId = GENERAL_ATTACK_IDS[charId] ?? BANDIT_ATTACK_ID;
	const name = opts?.title !== undefined ? `${opts.title} ${def.name}` : def.name;
	setBanter(model, charId, "wild");
	return spawnEnemy(model, name, "general", position, home, undefined, attackId, factionColor(def.country), opts?.hpMult ?? 1);
}

export interface EnemyView {
	model: Model;
	pos: Vector3;
	id: number;
}

/** Living enemies with their server positions (the root part). */
export function livingEnemies(): EnemyView[] {
	const out: EnemyView[] = [];
	for (const [, e] of enemies) {
		if (e.dead || e.humanoid.Health <= 0) continue;
		out.push({ model: e.model, pos: e.root.Position, id: e.id });
	}
	return out;
}

/** Applies damage (through the Humanoid) and remembers the attacker so EnemyDefeated can name the killer. */
export function damageEnemy(model: Model, amount: number, attacker: Player, secondary = false): void {
	const e = enemies.get(model);
	if (e === undefined || e.dead) return;
	const before = e.humanoid.Health;
	if (before <= 0 || amount <= 0) return;
	e.lastAttacker = attacker;
	e.humanoid.TakeDamage(amount);
	// TakeDamage can leave Health negative until the next simulation step.
	const dealt = before - math.max(0, e.humanoid.Health);
	if (e.kind === "general") recordHit(model, attacker, dealt);
	if (secondary && dealt > 0 && attacker.Parent === Players) {
		field.Hit.FireClient(attacker, model, dealt, e.root.Position, undefined, undefined, -1);
	}
}

/** A flat slide at `velocity` for NUDGE_TIME and a tiny stagger. Elites and generals keep their committed swing. */
function nudgeEnemy(e: Enemy, velocity: Vector3, now: number): void {
	// Already thrown by something else: leave the fall alone.
	if (e.humanoid.PlatformStand) return;
	if (e.swing) {
		if (e.kind !== "normal" && (e.owner === undefined || e.swing.played)) return;
		cancelSwing(e);
	}
	e.stunUntil = math.max(e.stunUntil, now + NUDGE_STUN);
	e.nextRetarget = e.stunUntil;
	e.pullCenter = undefined;
	e.humanoid.Move(Vector3.zero);
	e.nudge = { velocity: new Vector3(velocity.X, 0, velocity.Z), until: now + NUDGE_TIME };
}

/** Keep the humanoid upright. A committed swing resists light taps. "nudge" works at any time (nudgeEnemy). */
export function knockEnemy(model: Model, velocity: Vector3, force: "light" | "heavy" | "nudge" = "light", pullCenter?: Vector3, attacker?: Player): void {
	const heavy = force !== "light";
	const e = enemies.get(model);
	if (!e || e.dead || e.humanoid.Health <= 0) return;
	const now = os.clock();
	if (force === "nudge") return nudgeEnemy(e, velocity, now);
	if (now < e.recoverUntil || (!heavy && e.swing && (e.owner === undefined || e.swing.played))) return;
	if (e.swing) cancelSwing(e);
	e.standingUp = undefined;
	e.nudge = undefined;
	e.stunUntil = now + (heavy ? 0.24 : RECOIL);
	// The fan's release follows the pull by 0.48s. Let the burst displace its victims.
	e.pullCenter = pullCenter;
	e.recoverUntil = e.stunUntil + (heavy && !pullCenter ? 0.38 : 0.08);
	e.nextRetarget = e.stunUntil;
	e.humanoid.Move(Vector3.zero);
	e.root.AssemblyAngularVelocity = Vector3.zero;
	const flat = new Vector3(velocity.X, 0, velocity.Z);
	const impulse = flat.mul(heavy ? 0.82 : 0.29);
	if (heavy && attacker && !pullCenter && flat.Magnitude > 0) {
		const axis = flat.Unit;
		e.stunUntil = now + 0.42;
		e.humanoid.PlatformStand = true;
		e.root.AssemblyAngularVelocity = Vector3.yAxis.Cross(axis).mul(14);
		e.root.AssemblyLinearVelocity = impulse.add(new Vector3(0, 21, 0));
		const params = new RaycastParams();
		params.RespectCanCollide = true;
		params.FilterDescendantsInstances = [model];
		params.FilterType = Enum.RaycastFilterType.Exclude;
		task.spawn(() => {
			while (os.clock() < now + 0.32 && !e.dead && e.root.Parent && e.humanoid.PlatformStand) {
				const wall = game.GetService("Workspace").Raycast(e.root.Position, axis.mul(2.2), params);
				if (wall && wall.Instance.Anchored && wall.Normal.Dot(axis) < -0.6) {
					if (attacker.Parent && visibleTo(model, attacker)) damageEnemy(model, 5, attacker, true);
					break;
				}
				task.wait(0.04);
			}
		});
		return;
	}
	e.root.AssemblyLinearVelocity = new Vector3(impulse.X, math.clamp(e.root.AssemblyLinearVelocity.Y, -24, 0), impulse.Z);
}

/** Withdraw a living guard without a defeat event or loot. */
export function withdrawGuard(model: Model): void {
	const e = enemies.get(model);
	if (!e) return;
	e.dead = true;
	enemies.delete(model);
	cancelSwing(e);
	CollectionService.RemoveTag(model, ENEMY_TAG);
	fadeAndRemove(model);
}

/** Removes every living enemy at once (dev / test cleanup). */
export function clearEnemies(): void {
	for (const [model, e] of enemies) {
		e.dead = true;
		model.Destroy();
	}
	enemies.clear();
}
