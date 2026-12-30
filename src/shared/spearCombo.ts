// The five strokes of the field spear combo: one table for the server's hit tests and the client's motion, trail and cooldown.
// Each stroke is a slice of one continuous 30 fps clip (client/longdanClip.ts): an unbroken chain plays the clip straight through.
// Seconds from the request, studs. Damage is a share of ATTACKS.spear.damage per contact.
import { SWORD_FINISHER } from "shared/swordCombo";

export interface SpearStroke {
	id: string;
	/** Frame of the clip the stroke starts at. */
	startFrame: number;
	shape: "thrust" | "arc";
	/** Damage moments. Each one hits a target at most once. */
	contacts: number[];
	/** Extra seconds after a contact during which the moving spear still catches a target it has not hit in that contact. */
	linger: number;
	range: number;
	/** Thrust: box width. Arc: full angle in degrees. */
	width: number;
	arcDeg: number;
	/** Time until the next stroke may start. */
	cooldown: number;
	share: number;
	knockback: number;
	/** Throws the target up instead of pushing it away. */
	launch?: boolean;
	/** The body goes through a full turn of its own up to this time (seconds): nothing else may turn the lord meanwhile. */
	fullTurn?: number;
	/** Seconds at which that turn begins (default: with the stroke). */
	turnFrom?: number;
	/** The last contact is a blow of its own. */
	finale?: Pick<SpearStroke, "shape" | "range" | "width" | "arcDeg" | "share" | "knockback">;
}

/** Frames of 龍膽五式 (client/longdanClip.ts, tools/spear-tune/longdan.mjs) run at 30 a second. */
export const SPEAR_FPS = 30;
const move = (id: string, start: number, contacts: number[], ready: number, rest: Omit<SpearStroke, "id" | "startFrame" | "contacts" | "linger" | "cooldown">): SpearStroke =>
	({ id, startFrame: start, contacts: contacts.map((c) => (c - start) / SPEAR_FPS), linger: 0.06, cooldown: (ready - start) / SPEAR_FPS, ...rest });

/** 龍膽五式: step-in thrust, double thrust, full-turn sweep, rising flick, leaping smash. Shares add up to 6.95 over 3.47 s. */
export const SPEAR_STROKES: SpearStroke[] = [
	move("lunge", 0, [7], 20, { shape: "thrust", range: 11.5, width: 5, arcDeg: 0, share: 1.25, knockback: 14 }),
	move("twinThrust", 20, [27, 33], 41, { shape: "thrust", range: 11.5, width: 5, arcDeg: 0, share: 0.6, knockback: 8 }),
	move("turnSweep", 41, [51], 61, { shape: "arc", range: 11.5, width: 0, arcDeg: 360, share: 1.2, knockback: 14, fullTurn: 17 / SPEAR_FPS }),
	move("rise", 61, [69], 79, { shape: "arc", range: 11.5, width: 0, arcDeg: 100, share: 1.1, knockback: 8, launch: true }),
	move("leapSmash", 79, [94], 104, { shape: "arc", range: 11.5, width: 0, arcDeg: 160, share: 2.2, knockback: 56, fullTurn: 15 / SPEAR_FPS }),
];

/** Every move by its number: the five strokes, then the held attack. */
export const SPEAR_MOVES: SpearStroke[] = [
	...SPEAR_STROKES,
	// The held attack is no part of the chain (spearStep starts over after it). Frames of longdanCharge1Clip.ts / longdanCharge2Clip.ts.
	// The pose: its one "contact" is only the moment the charge is full; it never hits.
	move("charge", 0, [30], 30, { shape: "thrust", range: 0, width: 0, arcDeg: 0, share: 0, knockback: 0 }),
	// Released early: with stroke 1 before it no more damage per second than the chain, so that it is not worth repeating.
	{ ...move("chargeThree", 30, [33, 38, 43], 52, { shape: "thrust", range: 11.5, width: 6, arcDeg: 0, share: 0.4, knockback: 0 }),
		finale: { shape: "thrust", range: 11.5, width: 6, arcDeg: 0, share: 0.7, knockback: 18 } },
	// Released full: 5.75 for the second of holding and 1.73 s of blows, 15% above the chain. The thrusts do not push, or the
	// enemies would be gone before the sweep.
	{ ...move("chargeSeven", 30, [33, 37, 41, 45, 49, 53, 57, 70], 82, { shape: "thrust", range: 11.5, width: 8, arcDeg: 0, share: 0.5, knockback: 0, fullTurn: 46 / SPEAR_FPS }),
		turnFrom: 28 / SPEAR_FPS, finale: { shape: "arc", range: 11.5, width: 0, arcDeg: 360, share: 2.25, knockback: 56 } },
];
/** Stroke numbers of the held attack in the table above. */
export const CHARGE_POSE = 6;
export const CHARGE_THREE = 7;
export const CHARGE_SEVEN = 8;
/** Holding the attack key this long after the first thrust begins the charge; this long into it the charge is full. */
export const CHARGE_AFTER = 0.3;
export const CHARGE_FULL = 1;
/** The spear has to be drawn back before it can be let go. */
export const CHARGE_MIN = 0.27;
/** Share of the walking speed while holding and striking. */
export const CHARGE_WALK = 0.35;
/** true on a player while the server has their lord charging. */
export const SPEAR_CHARGE_ATTR = "SpearCharging";
/** Combo number of a hit of the held attack as sent to the attacker: the number of the blow on top of one of these. */
export const CHARGE_BLOW = 60;
export const CHARGE_FINALE = 80;

export const SPEAR_FINISHER = SPEAR_STROKES.size();
/** A chain goes on when the following stroke starts within this many seconds after the previous one was ready again. */
export const SPEAR_CHAIN_GRACE = 0.55;

/** Stroke (1..5) that follows `previous`, `gap` seconds after it started. */
export function spearStep(previous: number, gap: number): number {
	// The held attack (numbers past the finisher) ends the chain.
	const last = SPEAR_STROKES[previous - 1];
	return last === undefined || gap > last.cooldown + SPEAR_CHAIN_GRACE ? 1 : (previous % SPEAR_FINISHER) + 1;
}

// Impact clip, zero-based frames. The dip at 126 winds up the last sweep.
export const FAN_STROKES = [
	{ start: 0, strike: 21, release: 0.29 },
	{ start: 42, strike: 58, release: 0.225 },
	{ start: 75, strike: 90, release: 0.36 },
	{ start: 109, strike: 142, release: 0.405 },
];
export const FAN_FINISHER = FAN_STROKES.size();

export function comboLength(weapon: string): number {
	return weapon === "spear" ? SPEAR_FINISHER : weapon === "sword" ? SWORD_FINISHER : FAN_FINISHER;
}

/** The blow that throws the target and carries the finisher feedback. */
export function isFinisher(weapon: string, count: number): boolean {
	return count === comboLength(weapon);
}
