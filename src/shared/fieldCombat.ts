// Field combat tuning and pure hit rules (studs, seconds). No Instances here: positions and look vectors in, hit target ids out.
// The server calls these with server-side positions; the client only uses the numbers for its cooldown ring.
import type { LordWeapon } from "shared/net";
import { FAN_STROKES, comboLength, isFinisher, CHARGE_SEVEN, CHARGE_THREE, SPEAR_CHAIN_GRACE, SPEAR_MOVES, SPEAR_STROKES, spearStep, type SpearStroke } from "shared/spearCombo";
import { SWORD_CONTACT_TIME, SWORD_COOLDOWN, SWORD_FINISHER, SWORD_STROKES } from "shared/swordCombo";
import { STORM_FIRST, STORM_HITS, STORM_KNOCKBACK, STORM_RADIUS, STORM_TIME, stormTickAt } from "shared/thousandSlashes";
import { LANCE_FINISH_PUSH, LANCE_HITS, LANCE_RADIUS, LANCE_SUSTAIN_END, LANCE_TICK, lanceDamage, lanceTickAt } from "shared/thunderLances";
import { BEAM_CHARGE, BEAM_EVERY, BEAM_HITS, BEAM_LENGTH, BEAM_LOCK, BEAM_PUSH, BEAM_START, BEAM_WIDTH, beamDamage, beamTickAt } from "shared/chargedBeam";

export type AttackShape = "arc" | "thrust" | "projectile";
/** NPC strikes and separation must agree at camp and platform edges. */
export const MELEE_HEIGHT = 5;

/** Centre spacing includes the forward hand on the swing. Elite bandits are scaled 1.3x. */
export function meleeGap(kind: unknown) {
	return kind === "elite" ? 5.6 : kind === "general" ? 5.2 : 4.8;
}

export const FAN_OFFSET = 1.5;
export const SPEAR_CONTACT = 0.145;
/** Sword contact and base fan effect timing. Each fan swing adds its own wind-up. */
export const SWORD_CONTACT = SWORD_CONTACT_TIME;
export const FAN_CONTACT = 0.117;

/** Seconds from an accepted swing to wave launch. The finisher releases on the outward sweep after the dip. */
export function fanRelease(stroke: number): number {
	return FAN_STROKES[stroke - 1].release;
}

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
	/** "radius": circle around the lord (spear: around the centre of the array, LANCE_AHEAD in front of him). "line": box in front of the lord. */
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
	sword: { shape: "arc", range: 7, arcDeg: 100, speed: 0, width: 0, cooldown: SWORD_COOLDOWN, damage: 12, knockback: 20 },
	spear: { shape: "thrust", range: 11.5, arcDeg: 0, speed: 0, width: 5, cooldown: 0.5, damage: 17, knockback: 45 },
	fan: { shape: "projectile", range: 40, arcDeg: 0, speed: 80, width: 4.5, cooldown: 0.6, damage: 20, knockback: 15 },
};

export const ULTIMATES: Record<LordWeapon, UltimateDef> = {
	sword: { shape: "radius", radius: STORM_RADIUS, length: 0, width: 0, cooldown: 12, damage: 45, knockback: STORM_KNOCKBACK },
	spear: { shape: "radius", radius: LANCE_RADIUS, length: 0, width: 0, cooldown: 12, damage: 45, knockback: LANCE_FINISH_PUSH },
	fan: { shape: "line", radius: 0, length: BEAM_START + BEAM_LENGTH, width: BEAM_WIDTH, cooldown: 12, damage: 45, knockback: BEAM_PUSH },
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
	// A full circle hits every direction in range. Skip the angle test: a target straight behind has a dot of about -1,
	// which floating-point rounding can push just below cos(180°) = -1.
	if (arcDeg >= 360) return true;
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

/** Ids hit by one sample of a stroke of the field spear combo. A thrust only reaches ahead; a sweep covers its arc. */
export function spearHits(stroke: SpearStroke, origin: Vector3, look: Vector3, targets: Target[]): number[] {
	const out: number[] = [];
	for (const t of targets) {
		const connected = stroke.shape === "thrust"
			? flatDelta(origin, t.pos).Dot(look) >= 0 && inLine(origin, look, t, stroke.range, stroke.width)
			: inArc(origin, look, t, stroke.range, stroke.arcDeg);
		if (connected) out.push(t.id);
	}
	return out;
}

/** Ids hit by the ultimate of a weapon. */
export function ultimateHits(weapon: LordWeapon, origin: Vector3, look: Vector3, targets: Target[]): number[] {
	const def = ULTIMATES[weapon];
	const out: number[] = [];
	for (const t of targets) {
		const hit = def.shape === "radius" ? inRadius(origin, t, def.radius) : inLine(origin, look, t, def.length, def.width);
		if (hit) out.push(t.id);
	}
	return out;
}

/** Damage of tick `tick` (0..10) of the sword ultimate: the finisher takes what is left, so the shares add up to `total`. */
export function stormDamage(total: number, tick: number): number {
	const share = math.floor(total * 0.07);
	const last = STORM_HITS - 1;
	return tick < last ? share : total - share * last;
}

/** Knockback velocity (studs/s): away from `from` along the ground, with a small lift so ground friction does not eat it. */
export function knockbackVelocity(from: Vector3, target: Vector3, look: Vector3, strength: number): Vector3 {
	const away = flatDelta(from, target);
	const dir = away.Magnitude > 0.05 ? away.Unit : look;
	return new Vector3(dir.X * strength, strength * 0.25, dir.Z * strength);
}

/** Count connected attacks, including the finishing blow that closes a cycle of `length`. */
export function comboStep(previous: number, gap: number, length = 4): number {
	return gap > 1.05 ? 1 : previous % length + 1;
}

export function dps(weapon: LordWeapon): number {
	const d = ATTACKS[weapon];
	return d.damage / d.cooldown;
}

/** Lead the initial cast only. The wave still flies straight and can be dodged. */
export function fanAim(delta: Vector3, velocity: Vector3, delay = 0, stroke = 1): Vector3 | undefined {
	const offset = new Vector3(delta.X, 0, delta.Z);
	const speed = ATTACKS.fan.speed;
	const travel = (distance: number) => delay + fanRelease(stroke) + math.max(0, distance - FAN_OFFSET) / speed;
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
	check("spear excludes rear, wide flank and beyond the tip", attackHits("spear", o, fwd, [at(1, 0, -13.5), at(2, 0, 1), at(3, 5, -10)]).size() === 0);
	check("fan beam is a line from the lord to the beam end, 6 wide", ultimateHits("fan", o, fwd, [at(1, 0, -42), at(2, 0, -(BEAM_START + BEAM_LENGTH + 2)), at(3, 4, -10), at(4, 6, -10), at(5, 0, 5)]).size() === 2);
	for (const total of [45, 137]) {
		let sum = 0;
		let largest = true;
		for (let i = 0; i < BEAM_HITS; i++) {
			const share = beamDamage(total, i);
			sum += share;
			largest &&= share % 1 === 0 && share <= beamDamage(total, BEAM_HITS - 1);
		}
		check("fan beam shares add up to " + total, sum === total && largest);
	}
	let beamRising = BEAM_HITS === 12 && beamTickAt(0) === BEAM_CHARGE && beamTickAt(BEAM_HITS - 1) < BEAM_LOCK;
	for (let i = 1; i < BEAM_HITS; i++) beamRising &&= math.abs(beamTickAt(i) - beamTickAt(i - 1) - BEAM_EVERY) < 1e-6;
	check("fan beam has 12 rising ticks inside the beam", beamRising);
	check("fan has no melee hit", attackHits("fan", o, fwd, [at(1, 0, -3)]).size() === 0);
	check("projectile segment hits a target on the path", segmentHits(o, new Vector3(0, 3, -10), 3, at(1, 0.5, -5)));
	check("projectile segment misses a target to the side", !segmentHits(o, new Vector3(0, 3, -10), 3, at(1, 6, -5)));
	check("sword ultimate hits all around", ultimateHits("sword", o, fwd, [at(1, 0, 10), at(2, -10, 0)]).size() === 2);
	check("sword ultimate misses outside its radius", ultimateHits("sword", o, fwd, [at(1, 0, -(STORM_RADIUS + 2))]).size() === 0);
	for (const total of [45, 137]) {
		let sum = 0;
		for (let i = 0; i < STORM_HITS; i++) sum += stormDamage(total, i);
		check("sword ultimate shares add up to " + total, sum === total);
	}
	let rising = STORM_HITS === 11 && stormTickAt(STORM_HITS - 1) < STORM_TIME;
	for (let i = 1; i < STORM_HITS; i++) rising &&= stormTickAt(i) > stormTickAt(i - 1);
	check("sword ultimate has 11 rising ticks inside the storm", rising);
	for (const total of [45, 137]) {
		let sum = 0;
		for (let i = 0; i < LANCE_HITS; i++) sum += lanceDamage(total, i);
		check("spear ultimate shares add up to " + total, sum === total);
	}
	let lancesRising = LANCE_HITS === 11 && lanceTickAt(LANCE_HITS - 1) <= LANCE_SUSTAIN_END + 1e-6;
	for (let i = 1; i < LANCE_HITS; i++) lancesRising &&= math.abs(lanceTickAt(i) - lanceTickAt(i - 1) - LANCE_TICK) < 1e-6;
	check("spear ultimate has 11 ticks 0.2 s apart", lancesRising);
	check("spear ultimate hits round the array only", ultimateHits("spear", o, fwd, [at(1, 0, 11), at(2, -11, 0), at(3, 0, 13)]).size() === 2);
	check("dps of the three weapons within 5 percent", math.abs(dps("sword") - dps("spear")) / dps("sword") < 0.05 && math.abs(dps("sword") - dps("fan")) / dps("sword") < 0.05);
	check("combo resets and wraps", comboStep(3, 0.7) === 4 && comboStep(4, 0.5) === 1 && comboStep(2, 1.2) === 1);
	const fan = comboLength("fan");
	check("fan finishes only on four", fan === 4 && !isFinisher("fan", 3) && isFinisher("fan", 4) && !isFinisher("fan", 5));
	check("fan chains, wraps and resets", comboStep(3, 0.6, fan) === 4 && comboStep(4, 0.6, fan) === 1 && comboStep(3, 1.2, fan) === 1);
	check("sword combo wraps after five", SWORD_FINISHER === 5 && comboStep(4, 0.5, SWORD_FINISHER) === 5 && comboStep(5, 0.5, SWORD_FINISHER) === 1 && comboStep(3, 1.2, SWORD_FINISHER) === 1);
	check("sword strokes follow each other in the clip", SWORD_STROKES.every((s, i) => s.start === (i > 0 ? SWORD_STROKES[i - 1].ready : 0) && s.start < s.contact && s.contact < s.ready && s.contactTime < s.cooldown));
	let spearDamage = 0;
	let spearTime = 0;
	for (const s of SPEAR_STROKES) {
		spearDamage += s.share * s.contacts.size() * ATTACKS.spear.damage;
		spearTime += s.cooldown;
	}
	check("spear combo dps within 5 percent of sword", math.abs(spearDamage / spearTime - dps("sword")) / dps("sword") < 0.05);
	// 60 degrees (flank) and 100 degrees off the facing, 7 studs out.
	const flank = at(1, 7 * math.sin(math.rad(60)), -7 * math.cos(math.rad(60)));
	const behind = at(2, 7 * math.sin(math.rad(100)), -7 * math.cos(math.rad(100)));
	const [lunge, twinThrust, turnSweep, rise, leapSmash] = SPEAR_STROKES;
	check("spear thrusts miss a flank", spearHits(lunge, o, fwd, [flank]).size() === 0 && spearHits(twinThrust, o, fwd, [flank]).size() === 0);
	check("spear smash hits a 60 degree flank", spearHits(leapSmash, o, fwd, [flank]).size() === 1 && spearHits(leapSmash, o, fwd, [behind]).size() === 0);
	check("only the flick throws up", SPEAR_STROKES.every((s) => (s.launch === true) === (s === rise)));
	check("spear turn is a full circle", turnSweep.arcDeg === 360 && spearHits(turnSweep, o, fwd, [behind]).size() === 1);
	const [three, seven] = [SPEAR_MOVES[CHARGE_THREE - 1], SPEAR_MOVES[CHARGE_SEVEN - 1]];
	check("the held attack has three and seven thrusts", three.contacts.size() === 3 && seven.contacts.size() === 8 && seven.finale?.arcDeg === 360);
	check("no spear chain after the held attack", spearStep(CHARGE_THREE, 0.5) === 1 && spearStep(CHARGE_SEVEN, 0.5) === 1);
	const whirl: SpearStroke = { ...turnSweep, range: 12.5 };
	const ring = (reach: number): Target[] => {
		const out: Target[] = [];
		for (let deg = 0; deg < 360; deg += 5) out.push(at(deg, reach * math.sin(math.rad(deg)), -reach * math.cos(math.rad(deg))));
		return out;
	};
	const straightBack = at(9, 0, 8);
	check("spear whirl hits straight behind", spearHits(whirl, o, fwd, [straightBack]).size() === 1);
	check("spear whirl hits every direction", spearHits(whirl, o, fwd, ring(8)).size() === 72 && spearHits(whirl, o, fwd, ring(whirl.range + BODY_RADIUS - 0.1)).size() === 72);
	check("spear whirl hits every direction with a turned facing", spearHits(whirl, o, new Vector3(1, 0, 0), ring(8)).size() === 72);
	check("spear whirl misses every direction past its range", spearHits(whirl, o, fwd, ring(whirl.range + BODY_RADIUS + 0.1)).size() === 0);
	check("full circle inArc ignores the facing", inArc(o, fwd, straightBack, 12.5, 360) && inArc(o, fwd, straightBack, 12.5, 400));
	// Below 360 the cone test is unchanged: 220 degrees still misses straight behind but reaches its own edge.
	const arc220: SpearStroke = { ...whirl, arcDeg: 220 };
	const edge220 = at(4, 8 * math.sin(math.rad(105)), -8 * math.cos(math.rad(105)));
	const outside220 = at(5, 8 * math.sin(math.rad(135)), -8 * math.cos(math.rad(135)));
	check("220 degree arc misses straight behind", spearHits(arc220, o, fwd, [straightBack]).size() === 0 && !inArc(o, fwd, straightBack, 12.5, 220));
	check("220 degree arc keeps its edge", spearHits(arc220, o, fwd, [edge220]).size() === 1 && spearHits(arc220, o, fwd, [outside220]).size() === 0);
	check("the other spear strokes miss straight behind", [lunge, twinThrust, rise, leapSmash].every((s) => spearHits(s, o, fwd, [straightBack]).size() === 0));
	for (const s of SPEAR_STROKES) {
		check("spear " + s.id + " reaches nothing past its range", spearHits(s, o, fwd, [at(1, 0, -(s.range + BODY_RADIUS + 0.1))]).size() === 0);
	}
	check("spear combo wraps 5 to 1", spearStep(5, 0.5) === 1 && spearStep(4, 0.5) === 5);
	check("spear combo resets after the grace", spearStep(2, SPEAR_STROKES[1].cooldown + SPEAR_CHAIN_GRACE + 0.01) === 1);
	check("spear combo continues inside the grace", spearStep(2, SPEAR_STROKES[1].cooldown + SPEAR_CHAIN_GRACE - 0.01) === 3);
	for (const kind of ["normal", "elite", "general"]) {
		const target = at(1, 0, -meleeGap(kind));
		for (const weapon of ["sword", "spear"] as const) {
			check(weapon + " reaches " + kind + " outside hand clearance", attackHits(weapon, o, fwd, [target]).size() === 1);
		}
	}
	check("spear tracks side movement", spearFacing(fwd, new Vector3(3, 1, -8)).X > 0.3);
	check("spear never turns around mid-thrust", spearFacing(fwd, new Vector3(0, 0, 3)) === fwd);
	check("fan wave timing", fanRelease(1) > FAN_CONTACT && fanRelease(4) > fanRelease(1) && fanRelease(4) < ATTACKS.fan.cooldown / 1.08);
	check("fan releases after the dip", FAN_STROKES[3].start < 126 && FAN_STROKES[3].strike === 142 && fanRelease(4) === 0.405);
	check("fan opening sweeps", fanRelease(1) === 0.29 && fanRelease(2) === 0.225 && fanRelease(3) === 0.36 && fanRelease(3) < fanRelease(4));
	const across = fanAim(new Vector3(0, 0, -30), new Vector3(16, 0, 0), 0, 2);
	// The blade and the runner must be at the same place when the blade crosses the runner's line (30 studs ahead).
	const flown = across !== undefined ? 30 / -across.Z : 0;
	const runner = 16 * (fanRelease(2) + (flown - FAN_OFFSET) / ATTACKS.fan.speed);
	check("fan leads a running enemy", across !== undefined && across.X > 0.2 && across.Y === 0 && math.abs(across.X * flown - runner) < 0.1);
	const delayed = fanAim(fwd.mul(30), new Vector3(16, 0, 0), 0.1, 2);
	check("fan accounts for replicated movement", delayed !== undefined && across !== undefined && delayed.X > across.X);
	const turning = fanAim(fwd.mul(30), new Vector3(16, 0, 0), 0, 4);
	check("fan leads through the turn", turning !== undefined && across !== undefined && turning.X > across.X);
	check("fan ignores launch velocity", fanAim(fwd.mul(20), new Vector3(38, 21, 0)) === fwd);
	check("fan skips coincident target", fanAim(Vector3.zero, Vector3.zero) === undefined);
	check("flatDir rejects zero", flatDir(new Vector3(0, 5, 0)) === undefined);
	check("flatDir rejects NaN", flatDir(new Vector3(0 / 0, 0, 1)) === undefined);
	check("flatDir normalises", math.abs((flatDir(new Vector3(3, 9, 4)) as Vector3).Magnitude - 1) < 1e-6);
	check("ultimate damage is never instant", STORM_FIRST > 0 && BEAM_CHARGE > 0 && lanceTickAt(0) > 0);
	check("knockback points away", knockbackVelocity(o, new Vector3(5, 3, 0), fwd, 20).X > 19);
	return fails;
}
