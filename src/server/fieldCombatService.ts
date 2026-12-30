import { chargedCuts, fanDistance, SWORD_WAVE, swordDirection, swordLock } from "shared/swordFan";
import { SWORD_COOLDOWN } from "shared/swordCombo";
// Server side of the field combat: validates Attack / Ultimate requests, computes hits from server positions, applies damage and knockback.
// The client only sends an aim direction; it never claims a hit. Plain server validation (no Server Authority).
import { rechargeTime } from "shared/companionRules";
import { focusEnemy } from "./companion";
import { FAN_OFFSET, fanRelease, SWORD_CONTACT, spearFacing, spearHits, inLine, MELEE_HEIGHT, comboStep, attackHits, ATTACKS, COOLDOWN_SLACK, flatDir, isFinite, knockbackVelocity, segmentHits, BODY_RADIUS, ULTIMATES, stormDamage, type Target } from "shared/fieldCombat";
import { STORM_HITS, STORM_RADIUS, STORM_TIME, stormTickAt } from "shared/thousandSlashes";
import { LANCE_AHEAD, LANCE_HITS, LANCE_PUSH, LANCE_RADIUS, lanceDamage, lanceTickAt } from "shared/thunderLances";
import { BEAM_FINISH_PUSH, BEAM_HITS, BEAM_LOCK, beamDamage, beamTickAt } from "shared/chargedBeam";
import { armById, armDamage, type Arm } from "shared/armory";
import { getFieldRemotes } from "shared/fieldNet";
import {
	CHARGE_BLOW, CHARGE_FINALE, CHARGE_FULL, CHARGE_MIN, CHARGE_POSE, CHARGE_SEVEN, CHARGE_THREE, comboLength, isFinisher, SPEAR_CHARGE_ATTR, SPEAR_MOVES, spearStep,
} from "shared/spearCombo";
import type { LordWeapon } from "shared/net";
import { attackFor, effectiveWeapon } from "shared/loadout";
import { LORD_MAX_LEVEL, LORD_XP, addLordXp, lordAttackMult, lordLevelOf } from "shared/rank";
import { applyLordMaxHealth } from "./lordStats";
import { getProfile, isHolding, updateProfile } from "./profile";
import { clearEnemies, damageEnemy, knockEnemy, livingEnemies, NUDGE_TIME, spawnBandit, visibleTo } from "./enemies";
import { registerPerfectDodgeReducer } from "./enemySkills";
import { isStunned, stealTargets, type StealHit } from "./stealService";

const Players = game.GetService("Players");
const Workspace = game.GetService("Workspace");
const RunService = game.GetService("RunService");

const remotes = getFieldRemotes();
const nextAttack = new Map<Player, number>();
const nextUltimate = new Map<Player, number>();

const combos = new Map<Player, { weapon: LordWeapon; at: number; count: number; character: Instance }>();
function advance(player: Player, weapon: LordWeapon): number {
	const now = os.clock();
	const prev = combos.get(player);
	const character = player.Character;
	if (!character) return 1;
	const count = prev && prev.weapon === weapon && prev.character === character ? comboStep(prev.count, now - prev.at, comboLength(weapon)) : 1;
	combos.set(player, { weapon, count, at: now, character });
	return count;
}

/** The spear chain advances on every accepted swing, whiffs included: its count is the stroke index of spearCombo.ts. */
const spearChains = new Map<Player, { at: number; count: number; character: Instance }>();
function advanceSpear(player: Player): number {
	const now = os.clock();
	const prev = spearChains.get(player);
	const character = player.Character;
	if (!character) return 1;
	const count = prev && prev.character === character ? spearStep(prev.count, now - prev.at) : 1;
	spearChains.set(player, { count, at: now, character });
	return count;
}

interface Shot {
	sword?: { age: number; width: number };
	origin: Vector3;
	seen: Set<number>;
	count: number;
	armId?: string;
	damage: number;
	owner: Player;
	pos: Vector3;
	dir: Vector3;
	travelled: number;
}
const shots: Shot[] = [];

function isConnected(player: Player): boolean {
	return (player as unknown as { Presence: EnumItem }).Presence === (Enum as unknown as { PlayerPresence: { Connected: EnumItem } }).PlayerPresence.Connected;
}

/** Tutorial only: a borrowed weapon that overrides the saved one. It lives in memory and never reaches the profile. */
const trialArms = new Map<Player, Arm>();
export interface TrialListener {
	/** A hit of this player did damage. */
	hit: (player: Player, weapon: LordWeapon, ultimate: boolean) => void;
	/** The server accepted an ultimate. */
	ultimate: (player: Player, weapon: LordWeapon) => void;
}
let trialListener: TrialListener | undefined;
export function onTrial(listener: TrialListener): void {
	trialListener = listener;
}

/** The weapon the server uses for a player: Studio dev override, else the profile loadout. */
export function weaponOf(player: Player): LordWeapon {
	if (RunService.IsStudio()) {
		const dev = player.GetAttribute("DebugFieldWeapon");
		if (dev === "sword" || dev === "spear" || dev === "fan") return dev;
	}
	const trial = trialArms.get(player);
	if (trial !== undefined) return trial.kind;
	const p = getProfile(player);
	if (p === undefined || p.lordClass === undefined) return "sword";
	return armById(p.armory.equipped)?.kind ?? attackFor(effectiveWeapon(p.lordClass, p.loadout.weapon), p.lordClass);
}

function activeArm(player: Player, kind: LordWeapon) {
	const item = trialArms.get(player) ?? armById(getProfile(player)?.armory.equipped);
	return item?.kind === kind ? item : undefined;
}

function aliveRoot(player: Player): BasePart | undefined {
	const ch = player.Character;
	const hum = ch?.FindFirstChildOfClass("Humanoid");
	const root = ch?.FindFirstChild("HumanoidRootPart");
	if (hum === undefined || hum.Health <= 0 || root === undefined || !root.IsA("BasePart")) return undefined;
	return root;
}

/** Common checks. Returns the root part and the flat unit aim, or undefined to reject. */
function validate(player: Player, aim: unknown, ready: Map<Player, number>): [BasePart, Vector3] | undefined {
	if (!typeIs(aim, "Vector3")) return undefined;
	if (!isFinite(aim.X) || !isFinite(aim.Y) || !isFinite(aim.Z)) return undefined;
	const dir = flatDir(aim);
	if (dir === undefined) return undefined;
	if (!isConnected(player)) return undefined;
	// A lord knocked down by a thief cannot attack for a moment (stealService.ts).
	if (isStunned(player) || player.GetAttribute("Capturing")) return undefined;
	const root = aliveRoot(player);
	if (root === undefined) return undefined;
	const now = os.clock();
	if (now < (ready.get(player) ?? 0) - COOLDOWN_SLACK) return undefined;
	return [root, dir];
}

/**
 * Hit targets: living enemies (their positive ids) and the players the steal rules let this attacker hit (stealTargets:
 * the thief of an own general, or the owner of a general carried by the attacker). Strangers are never targets.
 */
function targets(attacker: Player): { list: Target[]; byId: Map<number, Model>; steal: Map<number, StealHit>; guards: Map<number, Model>; bodies: Map<number, Model> } {
	const list: Target[] = [];
	const byId = new Map<number, Model>();
	for (const e of livingEnemies()) {
		if (!visibleTo(e.model, attacker)) continue;
		list.push({ id: e.id, pos: e.pos, radius: BODY_RADIUS });
		byId.set(e.id, e.model);
	}
	const steal = stealTargets(attacker);
	for (const t of steal.list) list.push(t);
	return { list, byId, steal: steal.hits, guards: steal.guards, bodies: steal.bodies };
}

/** A hit decided by the steal rules. An NPC lord (guards) also gives the attacker the normal enemy hit feedback. */
function stealHit(player: Player, t: ReturnType<typeof targets>, id: number, from: Vector3, look: Vector3, damage: number, weapon: LordWeapon, count: () => number, armId?: string): void {
	const land = t.steal.get(id);
	if (!land) return;
	const guard = t.guards.get(id);
	const hum = guard?.FindFirstChildOfClass("Humanoid");
	const at = guard?.PrimaryPart?.Position;
	// The arrow tower has no Humanoid.
	const before = hum?.Health ?? (guard?.GetAttribute("TowerHp") as number | undefined) ?? 0;
	land(from, look, damage);
	if (guard && at && before > 0) remotes.Hit.FireClient(player, guard, math.min(before, damage), at, armId, weapon, count(), damage >= before);
}

function hit(player: Player, model: Model, damage: number, knock: number, from: Vector3, look: Vector3, weapon: LordWeapon, count: number, armId?: string, shown = count): void {
	const root = model.FindFirstChild("HumanoidRootPart") as BasePart | undefined;
	const hum = model.FindFirstChildOfClass("Humanoid");
	const before = hum?.Health ?? 0;
	const position = root?.Position;
	const buddy = player.GetAttribute("CompanionChar");
	const finisher = isFinisher(weapon, count);
	damageEnemy(model, finisher && buddy === "guanyu" ? damage * 1.2 : damage, player);
	if (hum && position && before > hum.Health && player.Parent === Players) {
		// Ultimates pass count 0.
		if (trialArms.has(player)) trialListener?.hit(player, weapon, count === 0);
		if (hum.Health > 0) {
			focusEnemy(player, model);
			if (buddy === "zhouyu" && count > 0) task.delay(1, () => {
				if (player.Parent === Players && !player.GetAttribute("Capturing") && hum.Health > 0 && aliveRoot(player) && visibleTo(model, player)) damageEnemy(model, 3, player, true);
			});
		}
		remotes.Hit.FireClient(player, model, before - math.max(0, hum.Health), position, armId, weapon, shown, hum.Health <= 0);
	}
	if (root && hum && before > hum.Health && knock > 0) {
		// The spear's knockback comes with its stroke (and its ultimate); sword and fan throw on their finishers.
		const power = finisher && weapon !== "spear" ? 38 : knock;
		knockEnemy(model, knockbackVelocity(from, root.Position, look, buddy === "zhangfei" ? power * 1.2 : power), count === 0 || finisher ? "heavy" : weapon === "fan" ? "gust" : "light", undefined, player);
	}
}

/**
 * 一瞬千斬: eleven ticks around wherever the lord stands, each hitting everyone in the circle at that moment with a small slide
 * outward, never past the rim. Every tick on a thief or NPC lord of the steal rules counts as its own hit (one struggle cell).
 */
function swordStorm(player: Player, dir: Vector3, damage: number, knockback: number, armId?: string): void {
	const character = player.Character;
	const started = os.clock();
	nextAttack.set(player, started + STORM_TIME - 0.1);
	const tickHits = (root: BasePart, tick: number) => {
		const center = root.Position;
		const look = flatDir(root.CFrame.LookVector) ?? dir;
		const t = targets(player);
		// Tells the attacker's client which tick landed.
		const tag = -(10 + tick);
		const share = stormDamage(damage, tick);
		const push = tick === STORM_HITS - 1 ? knockback * 2.5 : knockback;
		for (const target of t.list) {
			const id = target.id;
			const d = target.pos.sub(center);
			const flat = new Vector3(d.X, 0, d.Z);
			if (flat.Magnitude > STORM_RADIUS + BODY_RADIUS || math.abs(d.Y) > MELEE_HEIGHT) continue;
			const model = t.byId.get(id);
			if (model) {
				hit(player, model, share, 0, center, look, "sword", 0, armId, tag);
				const away = flat.Magnitude > 0.05 ? flat.Unit : look;
				const speed = math.clamp((STORM_RADIUS - 1.5 - flat.Magnitude) / NUDGE_TIME, 0, push);
				knockEnemy(model, away.mul(speed), "nudge", undefined, player);
			}
			if (t.steal.has(id)) {
				stealHit(player, t, id, center, look, share, "sword", () => tag, armId);
				// A player takes no damage, so stealHit sends the attacker nothing: the feedback alone.
				const body = t.bodies.get(id);
				if (body) remotes.Hit.FireClient(player, body, 0, target.pos, armId, "sword", tag, false);
			}
		}
	};
	task.spawn(() => {
		let tick = 0;
		while (tick < STORM_HITS) {
			const root = aliveRoot(player);
			if (player.Parent !== Players || player.Character !== character || player.GetAttribute("Capturing") || !root
				|| isStunned(player) || weaponOf(player) !== "sword") return;
			if (os.clock() - started >= stormTickAt(tick)) tickHits(root, tick++);
			task.wait();
		}
	});
}

/**
 * 蓄力光炮: twelve ticks along wherever the lord faces at that moment, from where he stands then. Each hits everyone in the line
 * and pushes them down the beam; the last one throws them.
 */
function chargedBeam(player: Player, dir: Vector3, damage: number, knockback: number, armId?: string): void {
	const character = player.Character;
	const started = os.clock();
	nextAttack.set(player, started + BEAM_LOCK - 0.1);
	const tickHits = (root: BasePart, tick: number) => {
		const origin = root.Position;
		const look = flatDir(root.CFrame.LookVector) ?? dir;
		const t = targets(player);
		const tag = -(30 + tick);
		const share = beamDamage(damage, tick);
		const last = tick === BEAM_HITS - 1;
		for (const target of t.list) {
			const id = target.id;
			if (!inLine(origin, look, target, ULTIMATES.fan.length, ULTIMATES.fan.width) || math.abs(target.pos.Y - origin.Y) > MELEE_HEIGHT) continue;
			const model = t.byId.get(id);
			if (model) {
				hit(player, model, share, 0, origin, look, "fan", 0, armId, tag);
				knockEnemy(model, look.mul(last ? BEAM_FINISH_PUSH : knockback), last ? "heavy" : "nudge", undefined, player);
			}
			if (t.steal.has(id)) {
				stealHit(player, t, id, origin, look, share, "fan", () => tag, armId);
				const body = t.bodies.get(id);
				if (body) remotes.Hit.FireClient(player, body, 0, target.pos, armId, "fan", tag, false);
			}
		}
	};
	task.spawn(() => {
		let tick = 0;
		while (tick < BEAM_HITS) {
			const root = aliveRoot(player);
			if (player.Parent !== Players || player.Character !== character || player.GetAttribute("Capturing") || !root
				|| isStunned(player) || weaponOf(player) !== "fan") return;
			if (os.clock() - started >= beamTickAt(tick)) tickHits(root, tick++);
			task.wait();
		}
	});
}

/**
 * 究極雷槍連鎖陣: eleven ticks around the array, which stays where it was cast. Each hits everyone inside at that moment and slides
 * them outward, never past the rim; the last one throws them. The lord is free to move and fight meanwhile.
 */
function thunderLances(player: Player, origin: Vector3, dir: Vector3, damage: number, knockback: number, armId?: string): void {
	const character = player.Character;
	const started = os.clock();
	const center = origin.add(dir.mul(LANCE_AHEAD));
	const tickHits = (tick: number) => {
		const t = targets(player);
		const tag = -(50 + tick);
		const share = lanceDamage(damage, tick);
		const last = tick === LANCE_HITS - 1;
		for (const target of t.list) {
			const id = target.id;
			const d = target.pos.sub(center);
			const flat = new Vector3(d.X, 0, d.Z);
			if (flat.Magnitude > LANCE_RADIUS + BODY_RADIUS || math.abs(d.Y) > MELEE_HEIGHT) continue;
			const model = t.byId.get(id);
			if (model) {
				hit(player, model, share, 0, center, dir, "spear", 0, armId, tag);
				if (last) knockEnemy(model, knockbackVelocity(center, target.pos, dir, knockback), "heavy", undefined, player);
				else {
					const away = flat.Magnitude > 0.05 ? flat.Unit : dir;
					const speed = math.clamp((LANCE_RADIUS - 1.5 - flat.Magnitude) / NUDGE_TIME, 0, LANCE_PUSH);
					knockEnemy(model, away.mul(speed), "nudge", undefined, player);
				}
			}
			if (t.steal.has(id)) {
				stealHit(player, t, id, center, dir, share, "spear", () => tag, armId);
				const body = t.bodies.get(id);
				if (body) remotes.Hit.FireClient(player, body, 0, target.pos, armId, "spear", tag, false);
			}
		}
	};
	task.spawn(() => {
		let tick = 0;
		while (tick < LANCE_HITS) {
			if (player.Parent !== Players || player.Character !== character || player.GetAttribute("Capturing") || !aliveRoot(player)
				|| isStunned(player) || weaponOf(player) !== "spear") return;
			if (os.clock() - started >= lanceTickAt(tick)) tickHits(tick++);
			task.wait();
		}
	});
}

function broadcast(player: Player, kind: "attack" | "ultimate", weapon: LordWeapon, origin: Vector3, dir: Vector3, stroke?: number): void {
	for (const other of Players.GetPlayers()) {
		if (other !== player) remotes.Fx.FireClient(other, player.UserId, kind, weapon, origin, dir, stroke);
	}
}

/** Facing of a spear sample. Facing may replicate after the attack, so only steer toward a current server-listed NPC. */
function spearAim(root: BasePart, dir: Vector3, t: ReturnType<typeof targets>, spearFocus: unknown): Vector3 {
	// No focus preserves manual thrust steering. A lost target leaves the original aim intact.
	if (spearFocus === undefined) return flatDir(root.CFrame.LookVector) ?? dir;
	const match = t.list.find(v => v.id > 0 && t.byId.get(v.id) === spearFocus);
	if (match && math.abs(match.pos.Y - root.Position.Y) <= MELEE_HEIGHT) return spearFacing(dir, match.pos.sub(root.Position));
	return dir;
}

/**
 * One swing of the spear combo. The spear is attached to the moving character, so each contact of the stroke is sampled when it
 * lands and again after its linger. A contact hits a target once; the steal rules answer once per swing.
 */
function spearSwing(player: Player, root: BasePart, dir: Vector3, baseDamage: number, spearFocus: unknown, armId?: string, release?: number): number {
	const count = release ?? advanceSpear(player);
	const stroke = SPEAR_MOVES[count - 1];
	const stolen = new Set<number>();
	stroke.contacts.forEach((at, blow) => {
		const seen = new Set<number>();
		const last = blow === stroke.contacts.size() - 1;
		const form = last && stroke.finale !== undefined ? { ...stroke, ...stroke.finale } : stroke;
		const { share, knockback } = form;
		const damage = math.max(1, math.round(baseDamage * share));
		// The held attack: only the sweep that closes the full one is a finisher.
		const kind = release === undefined ? count : last && release === CHARGE_SEVEN ? 5 : 2;
		const shown = release === undefined ? count : (kind === 5 ? CHARGE_FINALE : CHARGE_BLOW) + blow + 1;
		const sample = () => {
			if (player.Parent !== Players || aliveRoot(player) !== root || isStunned(player) || player.GetAttribute("Capturing")
				|| weaponOf(player) !== "spear") return;
			const point = root.Position;
			const t = targets(player);
			const facing = spearAim(root, dir, t, spearFocus);
			for (const id of spearHits(form, point, facing, t.list)) {
				const model = t.byId.get(id);
				if (model && !seen.has(id)) {
					seen.add(id);
					const before = model.FindFirstChildOfClass("Humanoid")?.Health ?? 0;
					hit(player, model, damage, stroke.launch ? 0 : knockback, point, facing, "spear", kind, armId, shown);
					// Stroke 4: the heavy knock carries the lift; `knockback` is only the small drift away.
					const body = model.FindFirstChild("HumanoidRootPart");
					if (stroke.launch && body?.IsA("BasePart") && (model.FindFirstChildOfClass("Humanoid")?.Health ?? 0) < before) {
						knockEnemy(model, knockbackVelocity(point, body.Position, facing, stroke.knockback), "heavy", undefined, player);
					}
				}
				if (t.steal.has(id) && !stolen.has(id)) {
					stolen.add(id);
					stealHit(player, t, id, point, facing, damage, "spear", () => shown, armId);
				}
			}
		};
		task.delay(at, sample);
		task.delay(at + stroke.linger, sample);
	});
	return count;
}

// Sword and spear, held attack key. The server times the charge itself: the client only says when it begins and ends.
const chargeSince = new Map<Player, { weapon: LordWeapon; at: number; character: Instance }>();
/** A release may arrive this much closer to its start than it was sent (network jitter). */
const CHARGE_SLACK = 0.15;
function endCharge(player: Player): void {
	chargeSince.delete(player);
	if (player.GetAttribute(SPEAR_CHARGE_ATTR) !== undefined) player.SetAttribute(SPEAR_CHARGE_ATTR, undefined);
}
Players.PlayerRemoving.Connect((p) => chargeSince.delete(p));
remotes.SpearCharge.OnServerEvent.Connect((player, phase: unknown, aim: unknown, spearFocus: unknown, full: unknown) => {
	const since = chargeSince.get(player);
	endCharge(player);
	const weapon = weaponOf(player);
	if (weapon === "fan") return;
	const character = player.Character;
	if (phase === "start") {
		if (weapon === "sword" && os.clock() < (nextAttack.get(player) ?? 0) - COOLDOWN_SLACK) return;
		const root = aliveRoot(player);
		if (root === undefined || character === undefined || isStunned(player) || player.GetAttribute("Capturing")) return;
		chargeSince.set(player, { at: os.clock(), character, weapon });
		player.SetAttribute(SPEAR_CHARGE_ATTR, true);
		broadcast(player, "attack", weapon, root.Position, root.CFrame.LookVector, CHARGE_POSE);
		return;
	}
	if (phase !== "release" || since === undefined || since.weapon !== weapon || since.character !== character) return;
	const held = os.clock() - since.at + CHARGE_SLACK;
	if (held < CHARGE_MIN) return;
	const v = validate(player, aim, nextAttack);
	if (v === undefined) return;
	const [root, dir] = v;
	const item = activeArm(player, weapon);
	const damage = math.max(1, math.round(armDamage(ATTACKS[weapon].damage, item) * lordAttackMult(lordLevelOf(player))));
	const haste = player.GetAttribute("CompanionChar") === "zhangliao" ? 1.08 : 1;
	const stroke = full === true && held >= CHARGE_FULL ? CHARGE_SEVEN : CHARGE_THREE;
	spearChains.delete(player);
	if (weapon === "sword") {
		combos.delete(player);
		const charged = stroke === CHARGE_SEVEN;
		const lockEnd = os.clock() + swordLock(charged);
		nextAttack.set(player, lockEnd);
		broadcast(player, "attack", weapon, root.Position, dir, stroke);
		chargedCuts(charged).forEach((cut, i) => {
			task.delay(i * SWORD_COOLDOWN + SWORD_CONTACT, () => {
				if (nextAttack.get(player) !== lockEnd || aliveRoot(player) !== root || weaponOf(player) !== weapon
					|| isStunned(player) || player.GetAttribute("Capturing")) return;
				const origin = root.Position;
				shots.push({ owner: player, origin, pos: origin, dir: swordDirection(dir, cut.yaw), damage, armId: item?.id,
					count: i + 1, travelled: 0, seen: new Set<number>(), sword: { age: 0, width: cut.width } });
			});
		});
		return;
	}
	spearSwing(player, root, dir, damage, spearFocus, item?.id, stroke);
	nextAttack.set(player, os.clock() + SPEAR_MOVES[stroke - 1].cooldown / haste);
	broadcast(player, "attack", "spear", root.Position, dir, stroke);
});

remotes.Attack.OnServerEvent.Connect((player, aim, spearFocus: unknown) => {
	const v = validate(player, aim, nextAttack);
	if (v === undefined) return;
	endCharge(player);
	const [root, dir] = v;
	const weapon = weaponOf(player);
	const def = ATTACKS[weapon];
	const item = activeArm(player, weapon);
	const damage = math.max(1, math.round(armDamage(def.damage, item) * lordAttackMult(lordLevelOf(player))));
	const haste = player.GetAttribute("CompanionChar") === "zhangliao" ? 1.08 : 1;
	const origin = root.Position;
	if (weapon === "spear") {
		const stroke = spearSwing(player, root, dir, damage, spearFocus, item?.id);
		nextAttack.set(player, os.clock() + SPEAR_MOVES[stroke - 1].cooldown / haste);
		broadcast(player, "attack", weapon, origin, dir, stroke);
		return;
	}
	spearChains.delete(player);
	nextAttack.set(player, os.clock() + def.cooldown / haste);
	const seen = new Set<number>();
	// Lock the stroke on acceptance. A wave can miss or hit several targets after the next swing.
	const count = advance(player, weapon);
	const contact = () => {
		if (player.Parent !== Players || aliveRoot(player) !== root || (isStunned(player) || player.GetAttribute("Capturing"))) return;
		if (weapon === "fan") {
			const launch = root.Position;
			shots.push({ count, armId: item?.id, damage, owner: player, origin: launch, pos: launch, dir, travelled: 0, seen });
			return;
		}
		const t = targets(player);
		for (const id of attackHits(weapon, origin, dir, t.list)) {
			if (seen.has(id)) continue;
			seen.add(id);
			const model = t.byId.get(id);
			if (model) {
				hit(player, model, damage, def.knockback, origin, dir, weapon, count, item?.id);
			}
			stealHit(player, t, id, origin, dir, damage, weapon, () => count, item?.id);
		}
	};
	task.delay(weapon === "fan" ? fanRelease(count) : SWORD_CONTACT, contact);
	broadcast(player, "attack", weapon, origin, dir, count);
});

remotes.Ultimate.OnServerEvent.Connect((player, aim) => {
	const v = validate(player, aim, nextUltimate);
	if (v === undefined) return;
	// A thief carrying a general cannot use an ultimate (stealService.ts).
	if (isHolding(player.UserId)) return;
	endCharge(player);
	const [root, dir] = v;
	const weapon = weaponOf(player);
	const def = ULTIMATES[weapon];
	const item = activeArm(player, weapon);
	const damage = math.max(1, math.round(armDamage(def.damage, item) * lordAttackMult(lordLevelOf(player))));
	nextUltimate.set(player, os.clock() + rechargeTime(player, def.cooldown));
	const origin = root.Position;
	combos.delete(player);
	spearChains.delete(player);
	if (trialArms.has(player)) trialListener?.ultimate(player, weapon);
	if (weapon === "sword") {
		swordStorm(player, dir, damage, def.knockback, item?.id);
		broadcast(player, "ultimate", weapon, origin, dir);
		return;
	}
	if (weapon === "fan") {
		chargedBeam(player, dir, damage, def.knockback, item?.id);
		broadcast(player, "ultimate", weapon, origin, dir);
		return;
	}
	thunderLances(player, origin, dir, damage, def.knockback, item?.id);
	broadcast(player, "ultimate", weapon, origin, dir);
});

// Fan and sword projectiles fly on the server and sweep each frame segment against the live enemy positions.
RunService.Heartbeat.Connect((dt) => {
	for (let i = shots.size() - 1; i >= 0; i--) {
		const s = shots[i];
		const sword = s.sword;
		const weapon = sword ? "sword" : "fan";
		const def = ATTACKS[weapon];
		if (sword) sword.age += dt;
		const step = sword ? fanDistance(sword.age, SWORD_WAVE) - s.travelled : math.min(def.speed * dt, def.range - s.travelled);
		// Only the fan starts ahead of the hand. fanDistance already includes the sword offset.
		const to = s.pos.add(s.dir.mul(step + (!sword && s.travelled === 0 ? FAN_OFFSET : 0)));
		const t = targets(s.owner);
		for (const target of t.list) {
			if (sword && math.abs(target.pos.Y - s.origin.Y) > MELEE_HEIGHT) continue;
			if (s.seen.has(target.id) || !segmentHits(s.pos, to, sword?.width ?? def.width, target)) continue;
			if (target.pos.sub(s.origin).Dot(s.dir) < 0) continue;
			s.seen.add(target.id);
			const model = t.byId.get(target.id);
			if (model) {
				hit(s.owner, model, s.damage, def.knockback, s.pos, s.dir, weapon, s.count, s.armId, sword ? CHARGE_BLOW + s.count : s.count);
			}
			stealHit(s.owner, t, target.id, s.pos, s.dir, s.damage, weapon, () => sword ? CHARGE_BLOW + s.count : s.count, s.armId);
		}
		s.pos = to;
		s.travelled += step;
		if (sword ? sword.age >= SWORD_WAVE.flight : s.travelled >= def.range) shots.remove(i);
	}
});

/** 升級瞬間統一處理：套用新血量上限並回滿、重置必殺冷卻、通知客戶端跳出升級與戰力提升提示。 */
export function notifyLordLevelUp(player: Player, beforeLevel: number, afterLevel: number): void {
	if (afterLevel <= beforeLevel || player.Parent !== Players) return;
	applyLordMaxHealth(player, "full");
	nextUltimate.delete(player);
	remotes.Ultimate.FireClient(player, afterLevel, undefined, beforeLevel);
}

/** Settle loot and experience in one profile update. Only a real level gain triggers the burst. */
export function rewardDefeat(player: Player, kind: keyof typeof LORD_XP, gold = 0): void {
	const current = getProfile(player);
	if (!current || player.Parent !== Players || (gold === 0 && current.lordLevel >= LORD_MAX_LEVEL)) return;
	let beforeLevel = current.lordLevel;
	let advanced = false;
	const profile = updateProfile(player, (p) => {
		p.coins += gold;
		beforeLevel = p.lordLevel;
		advanced = addLordXp(p, LORD_XP[kind]);
	});
	if (!advanced) return;
	notifyLordLevelUp(player, beforeLevel, profile.lordLevel);
}

export function resetCityUltimate(player: Player, level?: number): void {
	nextUltimate.delete(player);
	remotes.Ultimate.FireClient(player, level);
}

/** 安全縮短必殺技「仍在冷卻中的剩餘秒數」並同步給該玩家客戶端，不造成負值也不影響未在冷卻中的玩家。 */
export function reduceUltimateCooldown(player: Player, seconds: number): { reducedSec: number; remainingCd: number } {
	if (seconds <= 0) return { reducedSec: 0, remainingCd: 0 };
	const now = os.clock();
	const readyAt = nextUltimate.get(player);
	if (readyAt === undefined || readyAt <= now) {
		return { reducedSec: 0, remainingCd: 0 };
	}
	const before = readyAt - now;
	const nextReady = math.max(now, readyAt - seconds);
	const remainingCd = math.max(0, nextReady - now);
	const reducedSec = math.max(0, before - remainingCd);
	if (remainingCd <= 0) {
		nextUltimate.delete(player);
	} else {
		nextUltimate.set(player, nextReady);
	}
	remotes.Ultimate.FireClient(player, undefined, remainingCd);
	return { reducedSec, remainingCd };
}

registerPerfectDodgeReducer((player, seconds) => reduceUltimateCooldown(player, seconds));

// Tell each client which weapon the server uses (for its local visuals and cooldown ring).
export function sendWeapon(player: Player): void {
	if (player.Parent !== Players) return;
	const kind = weaponOf(player);
	const id = activeArm(player, kind)?.id ?? kind;
	player.SetAttribute("FieldSkin", trialArms.has(player) ? undefined : getProfile(player)?.armory.wearing?.[kind]);
	player.SetAttribute("FieldArm", id);
	remotes.Weapon.FireClient(player, kind, id);
}

/** Puts a borrowed weapon in the player's hand (tutorial), or takes it back with undefined. */
export function setTrialArm(player: Player, armId: string | undefined): void {
	const arm = armById(armId);
	if (arm !== undefined) trialArms.set(player, arm);
	else trialArms.delete(player);
	combos.delete(player);
	spearChains.delete(player);
	nextAttack.delete(player);
	// Fan waves still in the air belong to the weapon that just left the hand.
	for (let i = shots.size() - 1; i >= 0; i--) if (shots[i].owner === player) shots.remove(i);
	sendWeapon(player);
}
Players.PlayerAdded.Connect((p) => {
	task.spawn(() => {
		while (!isConnected(p) && p.Parent === Players) task.wait(0.2);
		p.GetAttributeChangedSignal("DebugFieldWeapon").Connect(() => sendWeapon(p));
		p.CharacterAdded.Connect(() => task.delay(1, () => sendWeapon(p)));
		while (!getProfile(p) && p.Parent === Players) task.wait(0.2);
		sendWeapon(p);
	});
});
Players.PlayerRemoving.Connect((p) => {
	trialArms.delete(p);
	nextAttack.delete(p);
	combos.delete(p);
	spearChains.delete(p);
	for (let i = shots.size() - 1; i >= 0; i--) if (shots[i].owner === p) shots.remove(i);
	nextUltimate.delete(p);
});

// Dev hook (Studio Play only): Workspace attribute DevSpawnBandits = n spawns n bandits near the first player, then resets itself to 0.
function devSpawn(): void {
	if (!RunService.IsStudio() || !RunService.IsRunning()) return;
	const n = Workspace.GetAttribute("DevSpawnBandits");
	if (!typeIs(n, "number") || n <= 0) return;
	Workspace.SetAttribute("DevSpawnBandits", 0);
	for (const p of Players.GetPlayers()) {
		const root = p.Character?.FindFirstChild("HumanoidRootPart");
		if (root === undefined || !root.IsA("BasePart")) continue;
		for (let i = 0; i < n; i++) {
			const a = (i / n) * math.pi * 0.8 - math.pi * 0.4;
			const offset = new Vector3(math.sin(a), 0, -math.cos(a)).mul(18);
			task.spawn(() => spawnBandit(root.Position.add(offset).add(new Vector3(0, 3, 0))));
		}
		break;
	}
}
Workspace.GetAttributeChangedSignal("DevSpawnBandits").Connect(devSpawn);
Workspace.GetAttributeChangedSignal("DevClearBandits").Connect(() => {
	if (Workspace.GetAttribute("DevClearBandits") === true && RunService.IsRunning()) {
		Workspace.SetAttribute("DevClearBandits", undefined);
		clearEnemies();
	}
});
