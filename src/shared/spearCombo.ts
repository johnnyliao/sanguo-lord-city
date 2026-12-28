// The five strokes of the field spear combo: one table for the server's hit tests and the client's motion, trail and cooldown.
// The original 30 fps timeline maps the five strokes to the V8 poses in spearClipPose.
// Seconds from the request, studs. Damage is a share of ATTACKS.spear.damage per contact.
import { SWORD_FINISHER } from "shared/swordCombo";

// Scale damage with the longer interval to keep sustained damage unchanged.
const BASIC_SPEED = 0.7;
export const SPEAR_BASIC_FPS = 30 * BASIC_SPEED;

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
}

/** A stroke from clip frames: its start, its contact and the frame the following stroke may start at. */
const cut = (id: string, start: number, contact: number, ready: number, arcDeg = 170, range = 11.5, share = 0.8, knockback = 18): SpearStroke =>
	({ id, startFrame: start, shape: "arc", contacts: [(contact - start) / SPEAR_BASIC_FPS], linger: 0.06, range, width: 0, arcDeg, cooldown: (ready - start) / SPEAR_BASIC_FPS, share: share / BASIC_SPEED, knockback });

export const SPEAR_STROKES: SpearStroke[] = [
	cut("slash", 0, 6.5, 12), // high-right to low-left diagonal cleave
	cut("flipSweep", 12, 17.5, 23), // full turn into a left-to-right sweep
	cut("lowSweep", 23, 29.0, 35), // draw back and drive the spear forward
	cut("backSweep", 35, 40.5, 46), // low-left rising backhand sweep L->R
	cut("whirl", 46, 57.0, 70, 360, 12.5, 1.5, 56), // jumping slam, hits all around
];

export const SPEAR_FINISHER = SPEAR_STROKES.size();
/** A chain goes on when the following stroke starts within this many seconds after the previous one was ready again. */
export const SPEAR_CHAIN_GRACE = 0.55;

/** Stroke (1..5) that follows `previous`, `gap` seconds after it started. */
export function spearStep(previous: number, gap: number): number {
	const last = SPEAR_STROKES[previous - 1];
	return last === undefined || gap > last.cooldown + SPEAR_CHAIN_GRACE ? 1 : (previous % SPEAR_FINISHER) + 1;
}

export const FAN_FINISHER = 5;

export function comboLength(weapon: string): number {
	return weapon === "spear" ? SPEAR_FINISHER : weapon === "sword" ? SWORD_FINISHER : FAN_FINISHER;
}

/** The blow that throws the target and carries the finisher feedback. */
export function isFinisher(weapon: string, count: number): boolean {
	return count === comboLength(weapon);
}
