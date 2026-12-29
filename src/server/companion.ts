import { tryFlying } from "./flyingCast";
import { FLIGHT } from "shared/flyingSlash";
import { tryFierce } from "./fierceCast";
import { FIERCE } from "shared/fierceSlash";
import { trySwordFan } from "./swordFanCast";
import { SWORD_FAN } from "shared/swordFan";
import { healLord } from "./contribution";
import { applyLordMaxHealth } from "./lordStats";
import { fieldIdleOf } from "shared/charAnims";
import { scaleDisplay } from "shared/mutationVisual";
import { RAW_CHARACTERS } from "shared/combat/data";
import { factionColor } from "shared/factionColor";
import { STEAL_PROMPT } from "shared/stealRules";
import { STEAL_HOLD_SECONDS, type OwnedGeneral } from "shared/city";
import { freezeCarried, releaseCarried, isCarried, getProfile, isHolding } from "./profile";
import { meleeGap, MELEE_HEIGHT } from "shared/fieldCombat";
import { BUDDY_AFK, BUDDY_AGGRO, BUDDY_SWING, buddyDamage, buddySpeed } from "shared/companionCombat";
import { getFieldRemotes } from "shared/fieldNet";
import { damageEnemy, knockEnemy, livingEnemies, playMoveAnims, visibleTo } from "./enemies";
import { generalModel } from "./generalModel";
import { attachEnemyWeapon, npcHit } from "./enemyWeapon";
import { ENEMY_GROUP } from "./collisionGroups";
import { isStunned, removeCompanionSpeed } from "./stealService";

const Players = game.GetService("Players");
const world = game.GetService("Workspace");
const party = new Map<Player, Buddy>();
const loading = new Set<Player>();
const field = getFieldRemotes();
interface Buddy {
	id: string;
	lord: Humanoid;
	model: Model;
	root: BasePart;
	hum: Humanoid;
	anim: ReturnType<typeof playMoveAnims>;
	target?: Model;
	/** The target was picked by the general itself (not focused by the lord). */
	auto: boolean;
	until: number;
	ready: number;
	/** The swing in progress is planted until this time. */
	swingUntil: number;
	/** Next auto-target scan. */
	scanAt: number;
	/** Lord's last horizontal position that counted as movement, and the last time the lord was active. */
	lordPos?: Vector3;
	lastActive: number;
	pulse: number;
	speed: number;
	hp: number;
	power: number;
}

function dismiss(player: Player, keep = false) {
	const b = party.get(player);
	if (!b) return;
	party.delete(player);
	if (!keep) b.model.Destroy();
	player.SetAttribute("CompanionChar", undefined);
	player.SetAttribute("GuardHP", undefined);
	if (b.lord.Parent) {
		applyLordMaxHealth(player, "delta");
		if (b.speed !== 0) removeCompanionSpeed(player, b.lord, b.speed);
	}
}

function summon(player: Player, lord: Humanoid, g: OwnedGeneral) {
	const def = RAW_CHARACTERS.find((d) => d.id === g.charId);
	if (!def) return;
	const model = generalModel(g.charId, factionColor(def.country));
	const root = model.FindFirstChild("HumanoidRootPart");
	const hum = model.FindFirstChildOfClass("Humanoid");
	if (!root?.IsA("BasePart") || !hum || !lord.RootPart || player.Parent !== Players ||
		player.Character !== lord.Parent || getProfile(player)?.companionId !== g.instanceId) {
		model.Destroy();
		return;
	}
	model.Name = "Companion_" + player.UserId;
	model.PrimaryPart = root;
	scaleDisplay(model, g.mutationId, true);
	model.SetAttribute("CharId", g.charId);
	model.SetAttribute("GeneralUid", g.uid);
	if (g.mutationId !== "normal") {
		model.SetAttribute("MutationId", g.mutationId);
		model.AddTag("MutationFx");
	}
	attachEnemyWeapon(model, g.charId);
	for (const part of model.GetDescendants()) {
		if (!part.IsA("BasePart")) continue;
		part.Anchored = false;
		part.CanCollide = part === root;
		part.CanTouch = false;
		part.CanQuery = false;
		part.CollisionGroup = ENEMY_GROUP;
	}
	for (const state of [Enum.HumanoidStateType.FallingDown, Enum.HumanoidStateType.Ragdoll]) hum.SetStateEnabled(state, false);
	hum.DisplayName = "隨行・" + def.name;
	hum.HealthDisplayType = Enum.HumanoidHealthDisplayType.AlwaysOff;
	hum.NameDisplayDistance = 36;
	model.PivotTo(lord.RootPart.CFrame.mul(new CFrame(3, 1, 2)));
	model.Parent = world;
	root.SetNetworkOwner(undefined);
	const anim = playMoveAnims(hum, "rbxassetid://100367276490268", fieldIdleOf(g.charId));
	const hp = 0;
	player.SetAttribute("CompanionChar", g.charId);
	applyLordMaxHealth(player, "delta");
	party.set(player, { id: g.instanceId, lord, model, hum, root, anim, hp, speed: 0,
		until: 0, ready: 0, swingUntil: 0, scanAt: 0, auto: false, lastActive: os.clock(), power: def.stats.power,
		pulse: os.clock() + 5 });
}

export function focusEnemy(player: Player, model: Model) {
	const b = party.get(player);
	if (!b) return;
	player.SetAttribute("FieldCombatAt", os.clock());
	b.target = model;
	b.auto = false;
	b.until = os.clock() + 5;
}

/** The blade lands at the end of the wind-up: damage only if lord, general and target still fit the swing. */
function buddyStrike(player: Player, b: Buddy, target: Model, enemy: Humanoid, power: number) {
	const lord = player.Character?.FindFirstChildOfClass("Humanoid");
	const victim = enemy.RootPart;
	if (party.get(player) !== b || !lord || lord.Health <= 0 || player.Parent !== Players || isStunned(player) ||
		isHolding(player.UserId) || !!player.GetAttribute("Capturing") || target.Parent === undefined ||
		enemy.Health <= 0 || !victim || !visibleTo(target, player)) return;
	const delta = victim.Position.sub(b.root.Position);
	const horizontal = new Vector3(delta.X, 0, delta.Z);
	if (horizontal.Magnitude > 7.5 || math.abs(delta.Y) > MELEE_HEIGHT) return;
	const axis = horizontal.Magnitude > 0.1 ? horizontal.Unit : Vector3.zAxis;
	const before = enemy.Health;
	damageEnemy(target, buddyDamage(power), player);
	npcHit(player, b.model, enemy, before);
	if (enemy.Health < before) knockEnemy(target, axis.mul(BUDDY_SWING.knockback));
}

const COMPANION_TURN_RATE = 12;

function turnTowards(root: BasePart, dir: Vector3, dt: number): void {
	const goal = new Vector3(dir.X, 0, dir.Z);
	if (goal.Magnitude < 0.01) return;
	const goalUnit = goal.Unit;
	const look = new Vector3(root.CFrame.LookVector.X, 0, root.CFrame.LookVector.Z);
	if (look.Magnitude < 0.01) {
		root.CFrame = CFrame.lookAt(root.Position, root.Position.add(goalUnit));
		return;
	}
	const cur = look.Unit;
	const angle = math.atan2(cur.Z * goalUnit.X - cur.X * goalUnit.Z, cur.Dot(goalUnit));
	if (math.abs(angle) < 0.005) return;
	const stepAngle = math.clamp(angle, -COMPANION_TURN_RATE * dt, COMPANION_TURN_RATE * dt);
	const nextDir = CFrame.Angles(0, stepAngle, 0).VectorToWorldSpace(cur);
	root.CFrame = CFrame.lookAt(root.Position, root.Position.add(nextDir));
}

function step(player: Player, now: number, dt: number) {
	const p = getProfile(player);
	const lord = player.Character?.FindFirstChildOfClass("Humanoid");
	const origin = lord?.RootPart;
	const b = party.get(player);
	if (b && b.lord.Health <= 0 && b.id === p?.companionId && !isCarried(b.id) && b.root.IsDescendantOf(world) &&
		p.generals.some(g => g.instanceId === b.id && !g.bound && !g.isStarter)) {
		dismiss(player, true);
		b.root.Anchored = true;
		const ray = new RaycastParams();
		ray.FilterType = Enum.RaycastFilterType.Exclude;
		ray.FilterDescendantsInstances = [b.model, ...(player.Character ? [player.Character] : [])];
		ray.RespectCanCollide = true;
		const floor = world.Raycast(b.root.Position.add(Vector3.yAxis.mul(3)), Vector3.yAxis.mul(-32), ray);
		if (!floor) {
			b.model.Destroy();
			return;
		}
		const height = b.hum.HipHeight + b.root.Size.Y / 2;
		b.root.CFrame = b.root.CFrame.Rotation.add(floor.Position.add(Vector3.yAxis.mul(height)));
		b.model.SetAttribute("Dropped", true);
		b.model.SetAttribute("OwnerUserId", player.UserId);
		const prompt = new Instance("ProximityPrompt");
		prompt.Name = STEAL_PROMPT;
		prompt.ActionText = "抱走隨行武將";
		prompt.RequiresLineOfSight = false;
		prompt.HoldDuration = STEAL_HOLD_SECONDS;
		prompt.Parent = b.root;
		freezeCarried(b.id, 0);
		task.delay(12, () => {
			if (b.model.GetAttribute("StealState") === "carried") return;
			releaseCarried(b.id);
			b.model.Destroy();
		});
		return;
	}
	if (!lord || !origin || lord.Health <= 0 || !p?.companionId || isCarried(p.companionId) || b && (b.id !== p.companionId ||
		lord !== b.lord || b.hum.Health <= 0 || !b.root.IsDescendantOf(world))) {
		dismiss(player);
		return;
	}
	if (!b) {
		if (loading.has(player)) return;
		const g = p.generals.find((item) => item.instanceId === p.companionId);
		if (!g) return;
		loading.add(player);
		task.spawn(() => {
			const [ok, err] = pcall(() => summon(player, lord, g));
			if (!ok) { warn(err); task.wait(5); }
			loading.delete(player);
		});
		return;
	}
	if (isStunned(player) || isHolding(player.UserId)) {
		b.target = undefined;
		b.auto = false;
		b.hum.Move(Vector3.zero);
		b.anim.run?.Stop();
		return;
	}
	const id = player.GetAttribute("CompanionChar");
	const rested = now - ((player.GetAttribute("FieldCombatAt") as number | undefined) ?? -10) > 5;
	const bonus = id === "zhaoyun" ? 0.05 : id === "machao" && rested ? 0.1 : 0;
	const base = lord.WalkSpeed - b.speed;
	if (math.abs(b.speed - base * bonus) > 0.001) {
		b.speed = base * bonus;
		lord.WalkSpeed = base + b.speed;
	}
	if (now >= b.pulse) {
		b.pulse = now + 5;
		if (id === "zhenji") healLord(player, lord, 5);
		if (id === "sunquan") player.SetAttribute("GuardHP", 5);
	}
	// The lord's activity: moving more than a stud, or a fight (FieldCombatAt), counts. Away for BUDDY_AFK means no fights.
	const flat = new Vector3(origin.Position.X, 0, origin.Position.Z);
	if (!b.lordPos || flat.sub(b.lordPos).Magnitude > 1) {
		b.lordPos = flat;
		b.lastActive = now;
	}
	const fightAt = player.GetAttribute("FieldCombatAt") as number | undefined;
	if (fightAt !== undefined && fightAt > b.lastActive) b.lastActive = fightAt;
	const busy = now - b.lastActive > BUDDY_AFK || !!player.GetAttribute("Capturing");
	if (busy && b.auto) {
		b.target = undefined;
		b.auto = false;
	}
	// Auto target: while idle, every 0.3 s the nearest fair enemy close to the lord.
	if (!b.target && !busy && now >= b.scanAt) {
		b.scanAt = now + 0.3;
		let best: Model | undefined;
		let bestDist = BUDDY_AGGRO + 1;
		for (const e of livingEnemies()) {
			const offset = e.pos.sub(origin.Position);
			const d = new Vector3(offset.X, 0, offset.Z).Magnitude;
			if (d > BUDDY_AGGRO || d >= bestDist || math.abs(offset.Y) > MELEE_HEIGHT + 3) continue;
			if (e.model.GetAttribute("EnemyKind") === "general" || e.model.GetAttribute("TutorialOwner") !== undefined ||
				e.model.GetAttribute("RaidOwner") !== undefined || !visibleTo(e.model, player)) continue;
			best = e.model;
			bestDist = d;
		}
		if (best) {
			b.target = best;
			b.auto = true;
			b.until = now + 5;
		}
	}
	const target = b.target;
	const enemy = target?.FindFirstChildOfClass("Humanoid");
	const victim = enemy?.RootPart;
	let goal = origin.CFrame.PointToWorldSpace(new Vector3(3, 0, 2));
	const pos = b.root.Position;
	const swinging = now < b.swingUntil;
	const distToLord = pos.sub(origin.Position).Magnitude;
	if (distToLord > 55) {
		b.model.PivotTo(origin.CFrame.mul(new CFrame(3, 1, 2)));
		b.root.AssemblyLinearVelocity = Vector3.zero;
		b.target = undefined;
		b.auto = false;
		return;
	}
	// An auto target stays alive while it is valid within the leash.
	if (b.auto && target && enemy && enemy.Health > 0 && victim && visibleTo(target, player) &&
		victim.Position.sub(origin.Position).Magnitude <= 24) b.until = now + 5;
	if (target && enemy && enemy.Health > 0 && victim && now < b.until && visibleTo(target, player) &&
		victim.Position.sub(origin.Position).Magnitude <= 24) {
		const delta = victim.Position.sub(pos);
		const horizontal = new Vector3(delta.X, 0, delta.Z);
		const axis = horizontal.Magnitude > 0.1 ? horizontal.Unit : Vector3.zAxis;
		const gap = meleeGap(target.GetAttribute("EnemyKind"));
		// Allow for MoveTo's arrival tolerance, then brake against an oncoming target.
		goal = victim.Position.sub(axis.mul(gap - 0.8));
		if (horizontal.Magnitude <= 6 && math.abs(delta.Y) <= MELEE_HEIGHT) {
			if (horizontal.Magnitude >= gap - 0.25) goal = pos;
			else goal = victim.Position.sub(axis.mul(gap + 1.1));
			if (horizontal.Magnitude > 0.1 && !swinging) turnTowards(b.root, horizontal, dt);
			// The turn is gradual and stops during a swing: start one only when nearly facing the target.
			const faced = horizontal.Magnitude <= 0.1 || b.root.CFrame.LookVector.Dot(axis) > 0.94;
			if (now >= b.ready && faced && !player.GetAttribute("Capturing")) {
				const speed = buddySpeed(b.model.GetAttribute("MutationId"));
				// Counted from when it was due (at most one 0.1 s step ago), so the step does not slow the fast tiers down.
				b.ready = math.max(b.ready, now - 0.1) + BUDDY_SWING.cooldown / speed;
				b.swingUntil = now + BUDDY_SWING.follow / speed;
				const contact = BUDDY_SWING.contact / speed;
				const aim = horizontal.Magnitude > 0.1 ? CFrame.lookAt(pos, pos.add(axis)) : b.root.CFrame;
				const valid = () => party.get(player) === b && b.hum.Health > 0 && b.lord.Health > 0 && player.Parent === Players &&
						!isStunned(player) && !isHolding(player.UserId) && !player.GetAttribute("Capturing");
				const targets = () => livingEnemies().filter(e => e.pos.sub(pos).Magnitude <= SWORD_FAN.range * 2 &&
						visibleTo(e.model, player) && (e.model === target || (e.model.GetAttribute("EnemyKind") !== "general" &&
						e.model.GetAttribute("TutorialOwner") === undefined && e.model.GetAttribute("RaidOwner") === undefined)))
						.map(e => e.model);
				const skill = p.generals.find(g => g.instanceId === b.id)?.skill;
				const casting = skill === "fan" && trySwordFan(b.id, b.model, aim, contact, valid, targets,
					(model, hum) => {
						const before = hum.Health;
						damageEnemy(model, SWORD_FAN.damage, player);
						npcHit(player, b.model, hum, before);
					});
				if (skill === "fierce" && tryFierce(b.id, b.model, aim, valid, targets, (model, hum, cut, dir) => {
					const before = hum.Health;
					damageEnemy(model, cut.damage, player);
					if (hum.Health < before) knockEnemy(model, dir.mul(cut.push), "nudge", undefined, player);
					npcHit(player, b.model, hum, before);
				})) {
					b.ready = b.swingUntil = now + FIERCE.duration;
				} else if (skill === "flying" && tryFlying(b.id, b.model, aim, valid, targets, (model, hum, last, dir) => {
					const before = hum.Health;
					damageEnemy(model, last ? 5 : 3, player);
					if (last && hum.Health < before) knockEnemy(model, dir.mul(6), "nudge", undefined, player);
					npcHit(player, b.model, hum, before);
				})) {
					b.ready = b.swingUntil = now + FLIGHT.duration;
				} else if (!casting) {
					field.BuddySwing.FireAllClients(b.model);
					const power = b.power;
					task.delay(contact, () => buddyStrike(player, b, target, enemy, power));
				}
			}
		}
	} else {
		b.target = undefined;
		b.auto = false;
	}
	// Planted during a swing: no walking, so the feet stay put and the cut lands where it was aimed.
	if (now < b.swingUntil) {
		b.hum.Move(Vector3.zero);
		b.anim.run?.Stop();
		return;
	}
	const gap = goal.sub(pos).mul(new Vector3(1, 0, 1)).Magnitude;
	if (gap > (b.target ? 0.8 : 1.4)) {
		const catchup = gap > 16 ? math.min(28, gap * 1.4) : math.min(14, gap);
		const speed = math.max(18, lord.WalkSpeed + catchup);
		b.hum.WalkSpeed = b.target ? math.min(speed, math.max(7, gap * 4)) : speed;
		b.hum.MoveTo(goal);
		if (!b.anim.run?.IsPlaying) b.anim.run?.Play();
	} else {
		b.hum.Move(Vector3.zero);
		if (b.anim.run?.IsPlaying) b.anim.run.Stop();
		if (!b.target) {
			const look = origin.CFrame.LookVector;
			const flat = new Vector3(look.X, 0, look.Z);
			if (flat.Magnitude > 0.1 && b.root.CFrame.LookVector.Dot(flat.Unit) < 0.995)
				turnTowards(b.root, flat, dt);
		}
	}
}

Players.PlayerRemoving.Connect(player => dismiss(player));
let last = os.clock();
game.GetService("RunService").Heartbeat.Connect(() => {
	const now = os.clock();
	const dt = now - last;
	if (dt < 0.05) return;
	last = now;
	for (const player of Players.GetPlayers()) step(player, now, dt);
});
