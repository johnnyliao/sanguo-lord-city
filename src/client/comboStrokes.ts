// The five cuts of a fan combo, played by bladePose.playStroke. Each cut ends where the following one winds up, so a held attack key
// reads as one continuous flow of the body. Contact times match the server (FAN_CONTACT). Grip, blade and body keys: see BladeStroke.
// The sword combo is a clip of its own (swordClipPose.ts).
import { comboStep, FAN_CONTACT } from "shared/fieldCombat";
import type { LordWeapon } from "shared/net";
import { comboLength, SPEAR_STROKES, spearStep } from "shared/spearCombo";
import type { BladeStroke } from "./bladePose";

const v = (x: number, y: number, z = 0) => new Vector3(x, y, z);

type Times = BladeStroke["time"];
const F = FAN_CONTACT;
const fanTime: Times = [F * 0.56, F * 0.8, F, 0.29, 0.62, 0.9];
const fanSlamTime: Times = [F * 0.62, F * 0.83, F, 0.27, 0.7, 1.02];

/** The sword's cuts are a keyframed clip (swordClip.ts); here only the way each one sweeps (right, up), for the hit marks. */
export const SWORD_COMBO: { cut: Vector2 }[] = [
	{ cut: new Vector2(-1, 0) },
	{ cut: new Vector2(1, 0.1) },
	{ cut: new Vector2(-1, -0.08) },
	{ cut: new Vector2(1, -0.7) },
	{ cut: new Vector2(-0.35, -1) },
];

// Staff reference 1.7-8.4 s, retimed to launch at F and chain at 0.6 s.
// The third cast circles overhead into the spin. The beam keeps its own timing.
export const FAN_COMBO: BladeStroke[] = [
	{ // Open out from a raised guard, then draw back across the chest.
		id: "fan1", followFeet: true, time: fanTime, cut: new Vector2(1, -0.45),
		grip: [v(0.14, 0.26, 0.52), v(0.26, 0.25, 0.78), v(0.38, 0.02, 0.9), v(0.62, -0.22, 0.68), v(-0.48, -0.12, 0.61)],
		blade: [v(12, 76), v(22, 44), v(12, 3), v(58, -15), v(-64, 8)],
		hipYaw: v(5, -9, -12), waistYaw: v(12, -23, -26), lean: v(-6, 9, 6),
		leftShoulder: v(18, -14, -18), leftElbow: v(42, 28, 32),
		step: 1.1, forward: 0.52, drop: 0.17,
	},
	{ // Uncoil from chest height and extend the casting arm.
		id: "fan2", followFeet: true, time: fanTime, cut: new Vector2(1, 0.05),
		grip: [v(-0.48, -0.12, 0.61), v(-0.35, -0.06, 0.83), v(-0.08, -0.02, 0.98), v(0.44, 0.03, 0.84), v(0.74, 0.09, 0.36)],
		blade: [v(-64, 8), v(-38, 4), v(0, 2), v(38, 6), v(78, 10)],
		hipYaw: v(12, 4, -9), waistYaw: v(28, 10, -21), lean: v(-5, 14, 8),
		leftShoulder: v(12, -12, -6), leftElbow: v(48, 34, 38),
		step: 1.4, forward: 0.78, drop: 0.23,
	},
	{ // Sweep across, then lift clear of the head.
		id: "fan3", followFeet: true, time: fanTime, cut: new Vector2(-1, 0.12),
		grip: [v(0.74, 0.09, 0.36), v(0.48, 0.02, 0.82), v(-0.13, 0.02, 0.96), v(-0.78, 0.12, 0.55), v(-0.21, 0.91, 0.28)],
		blade: [v(78, 10), v(46, 6), v(0, 4), v(-80, 9), v(-92, 18)],
		hipYaw: v(-10, 9, 17), waistYaw: v(-22, 18, 39), lean: v(4, 12, -9),
		leftShoulder: v(25, -10, -8), leftElbow: v(41, 32, 42),
		step: 1.6, forward: 0.67, drop: 0.32,
	},
	{ // Drop from overhead and pivot through a full turn with the arm extended.
		id: "fan4", followFeet: true, spin: true, time: [F * 0.46, F * 0.76, F, 0.32, 0.56, 0.86], cut: new Vector2(1, -0.65),
		grip: [v(-0.21, 0.91, 0.28), v(-0.49, 0.47, 0.69), v(-0.28, -0.06, 0.92), v(0.64, 0.04, 0.72), v(-0.55, -0.16, 0.63)],
		blade: [v(-92, 18), v(-54, 34), v(-5, -3), v(64, 0), v(-70, -9)],
		hipYaw: v(12, 8, -12), waistYaw: v(29, 18, -27), lean: v(-10, 15, 5),
		leftShoulder: v(4, -12, 14), leftElbow: v(38, 42, 58),
		step: 1.12, forward: 0.42, drop: 0.22,
	},
	{ // 7.7-8.9 s: unwind across the chest, cast sideways, then lift back to guard.
		id: "fan5", followFeet: true, time: [F * 0.48, F * 0.78, F, 0.23, 0.55, 0.82], cut: new Vector2(1, 0.14),
		grip: [v(-0.55, -0.16, 0.63), v(-0.18, -0.09, 0.91), v(0.29, 0.01, 0.95), v(0.92, 0.02, 0.29), v(0.12, 0.14, 0.6)],
		blade: [v(-70, -9), v(-30, -5), v(9, 1), v(88, 4), v(16, 61)],
		hipYaw: v(10, -5, -17), waistYaw: v(24, -16, -34), lean: v(7, 13, 3),
		leftShoulder: v(16, -18, -25), leftElbow: v(45, 30, 24),
		step: 1.5, forward: 0.68, drop: 0.26,
	},
];

// The beam holds its own forward thrust.
export const FAN_BEAM: BladeStroke = {
	id: "fanBeam", time: fanSlamTime, cut: new Vector2(-0.1, -1),
	grip: [v(0.25, 0.8, -0.05), v(0.2, 0.7, 0.5), v(0.05, 0.05, 0.93), v(-0.05, -0.55, 0.68), v(0.15, -0.3, 0.55)],
	blade: [v(165, 55), v(25, 68), v(5, 0), v(0, -40), v(30, -10)],
	hipYaw: v(-14, 5, 10), waistYaw: v(-24, 6, 12), lean: v(-15, 18, 24),
	leftShoulder: v(80, -5, -18), leftElbow: v(45, 50, 50),
	step: 1.6, forward: 0.95, drop: 0.55,
};

const chains = new Map<Model, { n: number; at: number; weapon: LordWeapon }>();

/** Spear stroke (1..5) that the following swing of `model` will be. */
export function nextSpearStroke(model: Model): number {
	const last = chains.get(model);
	return last !== undefined && last.weapon === "spear" ? spearStep(last.n, os.clock() - last.at) : 1;
}

/** Advance on swings only. Hit notifications can be late, repeated or absent. */
export function nextBasicStroke(model: Model, weapon: "sword" | "fan"): number {
	const last = chains.get(model);
	return last?.weapon === weapon ? comboStep(last.n, os.clock() - last.at, comboLength(weapon)) : 1;
}

/** Other players use the stroke broadcast by the server. */
export function advanceCombo(model: Model, weapon: LordWeapon, stroke?: number): number {
	const now = os.clock();
	const last = chains.get(model);
	const n = stroke ?? (weapon === "spear" ? nextSpearStroke(model) : nextBasicStroke(model, weapon));
	if (last === undefined) model.Destroying.Once(() => chains.delete(model));
	chains.set(model, { n, at: now, weapon });
	return n;
}

/** An ultimate ends the current chain. */
export function resetCombo(model: Model): void {
	const last = chains.get(model);
	if (last !== undefined) last.n = 0;
}

/**
 * Spear: the server's count is the stroke of an accepted swing, so it only differs after a rejected or late request. A hit of
 * the current swing cannot arrive before that stroke's first contact plus the trip to the server, which keeps a late packet of
 * the swing before it from overwriting the chain. Returns when the corrected swing began, if the chain changed.
 */
export function syncSpearCombo(model: Model | undefined, count: number): number | undefined {
	const last = model !== undefined ? chains.get(model) : undefined;
	const stroke = SPEAR_STROKES[count - 1];
	if (last === undefined || last.weapon !== "spear" || stroke === undefined || last.n === count) return undefined;
	const age = os.clock() - last.at;
	const ping = game.GetService("Players").LocalPlayer.GetNetworkPing();
	if (age < stroke.contacts[0] + ping - 0.02 || age > stroke.contacts[stroke.contacts.size() - 1] + stroke.linger + 1) return undefined;
	last.n = count;
	return last.at;
}
