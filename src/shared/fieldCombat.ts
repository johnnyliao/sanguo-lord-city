// Field combat tuning and pure hit rules (studs, seconds). No Instances here: positions and look vectors in, hit target ids out.
// The server calls these with server-side positions; the client only uses the numbers for its cooldown ring.
import { TICK_RATE, type LordWeapon } from "shared/net";
import { LORD_FAN_SPAWN_TICK } from "shared/combat/constants";

export type AttackShape = "arc" | "thrust" | "projectile";
/** NPC strikes and separation must agree at camp and platform edges. */
export const MELEE_HEIGHT = 5;

/** Centre spacing includes the forward hand on the swing. Elite bandits are scaled 1.3x. */
export function meleeGap(kind: unknown) {
	return kind === "elite" ? 5.6 : kind === "general" ? 5.2 : 4.8;
}

export const FAN_OFFSET = 1.5;
export const FAN_RELEASE_RADIUS = 16;
export const SPEAR_CONTACT = 0.145;

/** Keep a committed thrust inside a 60-degree turn, even if the target crosses behind us. */
export function spearFacing(aim: Vector3, offset: Vector3): Vector3 {
	const live = flatDir(offset);
	return live && live.Dot(aim) > 0.5 ? live : aim;
}

export interface AttackDef {
	shape: AttackShape;
	/** Reach in studs (arc: from the lord's centre; projectile: travel distance). */
	range: number;
	/** Full arc angle in degrees (arc only). */
	arcDeg: number;
	/** Projectile speed (studs/s) and width (studs); 0 for arcs. */
	speed: number;
	width: number;
	cooldown: number;
	damage: number;
	knockback: number;
}

export interface UltimateDef {
	/** "radius": circle around the lord. "line": box in front of the lord. */
	shape: "radius" | "line";
	radius: number;
	length: number;
	width: number;
	cooldown: number;
	damage: number;
	knockback: number;
}

/** All three weapons land about 34 damage per second with their basic attack; only the feel differs. */
export const ATTACKS: Record<LordWeapon, AttackDef> = {
	sword: { shape: "arc", range: 7, arcDeg: 100, speed: 0, width: 0, cooldown: 0.35, damage: 12, knockback: 20 },
	spear: { shape: "thrust", range: 11, arcDeg: 0, speed: 0, width: 5, cooldown: 0.5, damage: 17, knockback: 45 },
	fan: { shape: "projectile", range: 40, arcDeg: 0, speed: 80, width: 4.5, cooldown: 0.6, damage: 20, knockback: 15 },
};

export const ULTIMATES: Record<LordWeapon, UltimateDef> = {
	sword: { shape: "radius", radius: 12, length: 0, width: 0, cooldown: 12, damage: 45, knockback: 60 },
	spear: { shape: "line", radius: 0, length: 25, width: 6, cooldown: 12, damage: 45, knockback: 60 },
	fan: { shape: "radius", radius: 12, length: 0, width: 0, cooldown: 12, damage: 45, knockback: 60 },
};

/** Server accepts a request this much earlier than the cooldown says (network jitter). */
export const COOLDOWN_SLACK = 0.08;
/** Body radius (studs) of a standard enemy / the lord, added to every reach so a hit counts when the body touches. */
export const BODY_RADIUS = 1.5;

export interface Target {
	id: number;
	pos: Vector3;
	radius: number;
}

/** Horizontal (XZ) unit vector of `v`, or undefined when it is zero, NaN or infinite. */
export function flatDir(v: Vector3): Vector3 | undefined {
	const x = v.X;
	const z = v.Z;
	if (x !== x || z !== z || v.Y !== v.Y) return undefined;
	const m = math.sqrt(x * x + z * z);
	if (m < 0.001 || m === math.huge) return undefined;
	return new Vector3(x / m, 0, z / m);
}

/** True for a finite number. */
export function isFinite(n: number): boolean {
	return n === n && n !== math.huge && n !== -math.huge;
}

function flatDelta(from: Vector3, to: Vector3): Vector3 {
	return new Vector3(to.X - from.X, 0, to.Z - from.Z);
}

/** Is `target` inside a circle of `radius` around `origin` (the target's own radius counts)? */
export function inRadius(origin: Vector3, target: Target, radius: number): boolean {
	return flatDelta(origin, target.pos).Magnitude <= radius + target.radius;
}

/** Is `target` inside the arc (cone) in front of `origin`? `look` is a horizontal unit vector. */
export function inArc(origin: Vector3, look: Vector3, target: Target, range: number, arcDeg: number): boolean {
	const d = flatDelta(origin, target.pos);
	const dist = d.Magnitude;
	if (dist > range + target.radius) return false;
	if (dist <= target.radius) return true; // standing inside the lord's body: always hit
	const cos = d.Dot(look) / dist;
	// Widen by the target's angular size so a body that just overlaps the edge of the cone still counts.
	const half = math.rad(arcDeg / 2) + math.asin(math.min(1, target.radius / dist));
	return cos >= math.cos(math.min(half, math.pi));
}

/** Is `target` inside the box in front of `origin` (`length` ahead, `width` across)? `look` is a horizontal unit vector. */
export function inLine(origin: Vector3, look: Vector3, target: Target, length: number, width: number): boolean {
	const d = flatDelta(origin, target.pos);
	const along = d.Dot(look);
	if (along < -target.radius || along > length + target.radius) return false;
	const side = math.abs(d.X * look.Z - d.Z * look.X);
	return side <= width / 2 + target.radius;
}

/** Does the segment from -> to (horizontal) pass within `width / 2 + radius` of the target? Used per frame by a flying projectile. */
export function segmentHits(from: Vector3, to: Vector3, width: number, target: Target): boolean {
	const seg = flatDelta(from, to);
	const len2 = seg.Dot(seg);
	const rel = flatDelta(from, target.pos);
	const t = len2 < 1e-6 ? 0 : math.clamp(rel.Dot(seg) / len2, 0, 1);
	const closest = seg.mul(t);
	return rel.sub(closest).Magnitude <= width / 2 + target.radius;
}

/** Ids hit by a melee sweep or thrust. Projectile weapons return an empty list (they hit through segmentHits as they fly). */
export function attackHits(weapon: LordWeapon, origin: Vector3, look: Vector3, targets: Target[]): number[] {
	const def = ATTACKS[weapon];
	const out: number[] = [];
	if (def.shape === "projectile") return out;
	for (const t of targets) {
		const connected = def.shape === "thrust"
			? flatDelta(origin, t.pos).Dot(look) >= 0 && inLine(origin, look, t, def.range, def.width)
			: inArc(origin, look, t, def.range, def.arcDeg);
		if (connected) out.push(t.id);
	}
	return out;
}

/** Ids hit by the ultimate of a weapon. */
export function ultimateHits(weapon: LordWeapon, origin: Vector3, look: Vector3, targets: Target[], opening = false): number[] {
	const def = ULTIMATES[weapon];
	const out: number[] = [];
	for (const t of targets) {
		const hit = def.shape === "radius" ? inRadius(origin, t, weapon === "fan" && !opening ? FAN_RELEASE_RADIUS : def.radius) : inLine(origin, look, t, def.length, def.width);
		if (hit) out.push(t.id);
	}
	return out;
}

/** Ultimate hit timing: shared by the live wavefront and client visuals. */
export const ULT_OPENING = 0.18;
export const ULT_SWORD_DELAY = 0.48;
export const ULT_SPEAR_WINDUP = 0.32;
export const ULT_SPEAR_SPEED = 85;
export const ULT_FAN_BURST = 0.66;
export const ULT_FAN_WAVE = 0.16;

/** Seconds after the cast at which the ultimate's damage reaches a target at `pos`. */
export function ultimateDelay(weapon: LordWeapon, origin: Vector3, look: Vector3, pos: Vector3): number {
	if (weapon === "sword") return ULT_SWORD_DELAY;
	const d = flatDelta(origin, pos);
	if (weapon === "spear") return ULT_SPEAR_WINDUP + math.max(0, d.Dot(look)) / ULT_SPEAR_SPEED;
	return ULT_FAN_BURST + ULT_FAN_WAVE * math.min(1, d.Magnitude / FAN_RELEASE_RADIUS);
}

/** Knockback velocity (studs/s): away from `from` along the ground, with a small lift so ground friction does not eat it. */
export function knockbackVelocity(from: Vector3, target: Vector3, look: Vector3, strength: number): Vector3 {
	const away = flatDelta(from, target);
	const dir = away.Magnitude > 0.05 ? away.Unit : look;
	return new Vector3(dir.X * strength, strength * 0.25, dir.Z * strength);
}

/** Count connected attacks, including the fourth finishing blow. */
export function comboStep(previous: number, gap: number): number {
	return gap > 1.05 ? 1 : previous % 4 + 1;
}

export function dps(weapon: LordWeapon): number {
	const d = ATTACKS[weapon];
	return d.damage / d.cooldown;
}

/** Lead the initial cast only. The wave still flies straight and can be dodged. */
export function fanAim(delta: Vector3, velocity: Vector3, delay = 0): Vector3 | undefined {
	const offset = new Vector3(delta.X, 0, delta.Z);
	const speed = ATTACKS.fan.speed;
	const travel = (distance: number) => delay + LORD_FAN_SPAWN_TICK / TICK_RATE + math.max(0, distance - FAN_OFFSET) / speed;
	const motion = new Vector3(velocity.X, 0, velocity.Z);
	// Short launches and knockback do not predict a sustained running direction.
	if (motion.Magnitude > 24 || offset.Magnitude < 5) return flatDir(offset);
	const estimate = offset.add(motion.mul(travel(offset.Magnitude)));
	const lead = motion.mul(travel(estimate.Magnitude));
	const predicted = offset.add(lead);
	return predicted.Dot(offset) > 0 ? flatDir(predicted) : flatDir(offset);
}

/** Runs the pure checks and returns failures. */
export function selfTestFieldCombat(): string[] {
	const fails: string[] = [];
	const check = (name: string, ok: boolean): void => {
		if (!ok) fails.push(name);
	};
	const o = new Vector3(0, 3, 0);
	const fwd = new Vector3(0, 0, -1);
	const at = (id: number, x: number, z: number): Target => ({ id, pos: new Vector3(x, 3, z), radius: 1.5 });

	check("sword hits in front within range", attackHits("sword", o, fwd, [at(1, 0, -6)]).size() === 1);
	check("sword misses behind", attackHits("sword", o, fwd, [at(1, 0, 6)]).size() === 0);
	check("sword misses outside the 100deg arc", attackHits("sword", o, fwd, [at(1, 7, 0)]).size() === 0);
	check("sword hits inside the arc edge", attackHits("sword", o, fwd, [at(1, 4, -4)]).size() === 1);
	check("spear reaches farther than sword", attackHits("spear", o, fwd, [at(1, 0, -10)]).size() === 1 && attackHits("sword", o, fwd, [at(1, 0, -10)]).size() === 0);
	check("spear thrust is narrower than sword", attackHits("spear", o, fwd, [at(1, 5, -3)]).size() === 0 && attackHits("sword", o, fwd, [at(1, 5, -3)]).size() === 1);
	check("spear covers near and far along the shaft", attackHits("spear", o, fwd, [at(1, 3.5, -2), at(2, 3.5, -11)]).size() === 2);
	check("spear excludes rear, wide flank and beyond the tip", attackHits("spear", o, fwd, [at(1, 0, -13), at(2, 0, 1), at(3, 5, -10)]).size() === 0);
	check("fan release reaches past its suction", ultimateHits("fan", o, fwd, [at(1, 15, 0)], true).size() === 0 && ultimateHits("fan", o, fwd, [at(1, 15, 0), at(2, 18, 0)]).size() === 1);
	check("fan has no melee hit", attackHits("fan", o, fwd, [at(1, 0, -3)]).size() === 0);
	check("projectile segment hits a target on the path", segmentHits(o, new Vector3(0, 3, -10), 3, at(1, 0.5, -5)));
	check("projectile segment misses a target to the side", !segmentHits(o, new Vector3(0, 3, -10), 3, at(1, 6, -5)));
	check("sword ultimate is a full circle (behind too)", ultimateHits("sword", o, fwd, [at(1, 0, 10), at(2, 0, 20)]).size() === 1);
	check("spear ultimate is a line 25 long 6 wide", ultimateHits("spear", o, fwd, [at(1, 0, -24), at(2, 0, -30), at(3, 6, -10), at(4, 0, 5)]).size() === 1);
	check("spear ultimate edge: 4 studs aside hits, 6 misses", ultimateHits("spear", o, fwd, [at(5, 4, -10), at(3, 6, -10)]).size() === 1);
	check("dps of the three weapons within 5 percent", math.abs(dps("sword") - dps("spear")) / dps("sword") < 0.05 && math.abs(dps("sword") - dps("fan")) / dps("sword") < 0.05);
	check("combo resets and wraps", comboStep(3, 0.7) === 4 && comboStep(4, 0.5) === 1 && comboStep(2, 1.2) === 1);
	for (const kind of ["normal", "elite", "general"]) {
		const target = at(1, 0, -meleeGap(kind));
		for (const weapon of ["sword", "spear"] as const) {
			check(weapon + " reaches " + kind + " outside hand clearance", attackHits(weapon, o, fwd, [target]).size() === 1);
		}
	}
	check("spear tracks side movement", spearFacing(fwd, new Vector3(3, 1, -8)).X > 0.3);
	check("spear never turns around mid-thrust", spearFacing(fwd, new Vector3(0, 0, 3)) === fwd);
	const across = fanAim(new Vector3(0, 0, -30), new Vector3(16, 0, 0));
	check("fan leads a running enemy", across !== undefined && across.X > 0.2 && across.X < 0.25 && across.Y === 0);
	const delayed = fanAim(fwd.mul(30), new Vector3(16, 0, 0), 0.1);
	check("fan accounts for replicated movement", delayed !== undefined && across !== undefined && delayed.X > across.X);
	check("fan ignores launch velocity", fanAim(fwd.mul(20), new Vector3(38, 21, 0)) === fwd);
	check("fan skips coincident target", fanAim(Vector3.zero, Vector3.zero) === undefined);
	check("flatDir rejects zero", flatDir(new Vector3(0, 5, 0)) === undefined);
	check("flatDir rejects NaN", flatDir(new Vector3(0 / 0, 0, 1)) === undefined);
	check("flatDir normalises", math.abs((flatDir(new Vector3(3, 9, 4)) as Vector3).Magnitude - 1) < 1e-6);
	check("spear ultimate hits later the farther the target", ultimateDelay("spear", o, fwd, at(1, 0, -20).pos) > ultimateDelay("spear", o, fwd, at(1, 0, -2).pos) && ultimateDelay("spear", o, fwd, at(1, 0, -2).pos) >= ULT_SPEAR_WINDUP);
	check("ultimate damage is never instant", ultimateDelay("sword", o, fwd, o) > 0 && ultimateDelay("fan", o, fwd, o) > 0);
	check("knockback points away", knockbackVelocity(o, new Vector3(5, 3, 0), fwd, 20).X > 19);
	return fails;
}
