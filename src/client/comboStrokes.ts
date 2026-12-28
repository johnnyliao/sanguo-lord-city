// The five cuts of a fan combo, played by bladePose.playStroke. Each cut ends where the following one winds up, so a held attack key
// reads as one continuous flow of the body. Contact times match the server (fanRelease). Grip, blade and body keys: see BladeStroke.
// The sword combo is a clip of its own (swordClipPose.ts).
import { comboStep, FAN_CONTACT, fanRelease } from "shared/fieldCombat";
import type { LordWeapon } from "shared/net";
import { comboLength } from "shared/spearCombo";
import { spearStepFor, spearStrokesFor } from "shared/spearTestMode";
import { spearModeOfModel } from "./spearTestClient";
import type { BladeStroke } from "./bladePose";

const v = (x: number, y: number, z = 0) => new Vector3(x, y, z);

type Times = BladeStroke["time"];
const F = FAN_CONTACT;
const outwardSweep = new Vector2(1, -0.14);
const quickCast: Times = [F * 0.34, F * 0.71, F, 0.25, 0.49, 0.94];
const fanSlamTime: Times = [F * 0.62, F * 0.83, F, 0.27, 0.7, 1.02];

/** The sword's cuts are a keyframed clip (swordClip.ts); here only the way each one sweeps (right, up), for the hit marks. */
export const SWORD_COMBO: { cut: Vector2 }[] = [
	{ cut: new Vector2(-1, 0) },
	{ cut: new Vector2(1, 0.1) },
	{ cut: new Vector2(-1, -0.08) },
	{ cut: new Vector2(1, -0.7) },
	{ cut: new Vector2(-0.35, -1) },
];

// Free arm in chest space. Brace on the load, pull back against the casting arm,
// then lead into the next guard. Each pair is upper arm and forearm.
type Guard = [Vector3, Vector3];
const guard: Guard = [v(-0.32, -0.88, 0.31), v(0.63, 0.22, 0.74)];
const pull: Guard = [v(-0.54, -0.52, -0.66), v(0.06, -0.6, 0.8)];
const spread: Guard = [v(-0.86, -0.3, -0.41), v(-0.66, -0.65, 0.37)];
const tuck: Guard = [v(-0.32, -0.81, -0.48), v(0.47, -0.1, 0.87)];
function counterArm(...keys: Guard[]) {
	return { upper: keys.map((g) => g[0]), fore: keys.map((g) => g[1]) };
}

// Staff reference 1.7-8.4 s, retimed to each cast and chain at 0.6 s.
// The third cast circles overhead into the spin. The beam keeps its own timing.
export const FAN_COMBO: BladeStroke[] = [
	{ // Turn the shoulder in. Lead with the forearm and keep the elbow below the wrist.
		id: "fan1", followFeet: true, strideAngle: 20, guardUntil: 0.62, time: [0.15, 0.2, fanRelease(1), 0.32, 0.51, 0.94], cut: new Vector2(1, -0.45),
		grip: [v(-0.63, 0.23, 0.62), v(-0.22, 0.21, 0.88), v(0.52, 0.06, 1.04), v(1.04, -0.08, 0.51), v(-0.4, 0.06, 0.59)],
		blade: [v(-58, 50), v(-36, 39), v(18, 4), v(78, -8), v(-74, 12)],
		hipYaw: v(12, -4, -13), waistYaw: v(29, -11, -28), lean: v(6, 21, 15),
		leftShoulder: v(18, -14, -18), leftElbow: v(42, 28, 32),
		step: 1.42, forward: 0.61, drop: 0.24, rearPush: 28,
		left: counterArm(tuck, pull, spread, tuck), rise: 0.095, loadBack: 0.03, loadDrop: 0.16,
		elbow: [v(0.16, -0.52, 0.85), v(0.71, -0.4, 0.65), v(0.88, -0.32, 0.45), v(0.93, -0.45, 0.18), v(0.78, -0.34, 0.4)],
		settle: { at: 0.06, share: 0.88 }, unwind: 0.9,
	},
	{ // Uncoil from chest height and extend the casting arm.
		id: "fan2", followFeet: true, strideAngle: 20, guardUntil: 0.62, time: quickCast, cut: new Vector2(1, 0.05),
		grip: [v(-0.4, 0.06, 0.59), v(-0.27, 0.04, 0.71), v(-0.06, 0.02, 1.19), v(0.03, 0.01, 1.16), v(0.74, 0.09, 0.36)],
		blade: [v(-74, 12), v(-52, 5), v(0, 2), v(6, 3), v(78, 10)],
		hipYaw: v(-6, 16, 18), waistYaw: v(-11, 31, 33), lean: v(8, 26, 21),
		leftShoulder: v(12, -12, -6), leftElbow: v(48, 34, 38),
		step: 1.78, forward: 0.82, drop: 0.31,
		left: counterArm(tuck, pull, pull, guard), rearPush: 36,
		elbow: [v(0.78, -0.34, 0.4), v(0.8, -0.45, 0.2), v(0.63, -0.52, 0.58), v(0.62, -0.55, 0.54), v(0.5, -0.8)],
		settle: { at: 0.05, share: 0.9 }, unwind: 1,
	},
	{ // Sweep across, then lift clear of the head.
		id: "fan3", followFeet: true, strideAngle: 24, time: [F * 0.38, F * 0.72, F, 0.2, 0.46, 0.85], cut: new Vector2(-1, 0.12),
		grip: [v(0.74, 0.09, 0.36), v(0.55, 0.08, 0.76), v(-0.09, 0.06, 0.98), v(-0.85, 0.11, 0.45), v(0.09, 0.95, 0.22)],
		blade: [v(78, 10), v(46, 6), v(0, 4), v(-80, 9), v(-92, 18)],
		hipYaw: v(-9, 12, 22), waistYaw: v(-24, 21, 46), lean: v(5, 15, 12),
		leftShoulder: v(25, -10, -8), leftElbow: v(41, 32, 42),
		step: 1.85, forward: 0.84, drop: 0.48,
		left: counterArm(guard, pull, tuck, spread), rearPush: 45,
		elbow: [v(0.5, -0.8), v(0.78, -0.4), v(0.83, -0.3), v(0.45, -0.45, 0.76), v(0.95, 0.12, 0.2)],
		settle: { at: 0.055, share: 0.87 }, unwind: 0.82,
	},
	{ // Lower the fan across the chest during the pivot and sweep out as the turn ends.
		id: "fan4", followFeet: true, strideAngle: 18, spin: true, guardUntil: 0.62, time: [0.125, 0.246, fanRelease(4), 0.34, 0.5, 0.94], cut: outwardSweep,
		grip: [v(-0.53, 0.02, 0.61), v(-0.24, 0.01, 0.87), v(0.55, 0.04, 1.01), v(1.09, -0.04, 0.31), v(0.91, 0.06, 0.29)],
		blade: [v(-68, 15), v(-35, 6), v(36, 4), v(87, 0), v(81, 9)],
		hipYaw: v(7, 0, -3), waistYaw: v(15, 0, -6), lean: v(9, 14, 10),
		leftShoulder: v(4, -12, 14), leftElbow: v(38, 42, 58),
		step: 1.05, forward: 0.42, drop: 0.32,
		left: counterArm(tuck, pull, spread, guard), rearPush: 36, lift: 1.35,
		elbow: [v(0.54, -0.48, 0.7), v(0.62, -0.43, 0.67), v(0.89, -0.25, 0.39), v(0.8, -0.6, 0.1), v(0.68, -0.72, 0.08)],
		unwind: 0.4,
	},
	{ // Reverse from the exact right-hand guard of the spin and finish across the left side.
		id: "fan5", gripCut: outwardSweep, followFeet: true, strideAngle: 25, time: [F * 0.32, F * 0.7, F, 0.235, 0.47, 0.85], cut: new Vector2(-1, -0.19),
		grip: [v(0.91, 0.06, 0.29), v(0.66, 0.12, 0.79), v(-0.09, 0.03, 1.14), v(-0.98, -0.18, 0.5), v(-0.72, -0.13, 0.51)],
		blade: [v(81, 9), v(52, 10), v(3, 1), v(-83, -8), v(-63, 9)],
		hipYaw: v(-6, 8, 20), waistYaw: v(-14, 21, 40), lean: v(5, 19, 12),
		leftShoulder: v(16, -18, -25), leftElbow: v(45, 30, 24),
		step: 1.92, forward: 0.96, drop: 0.46,
		left: counterArm(guard, pull, tuck, guard), rearPush: 50, lift: 1.25,
		elbow: [v(0.68, -0.72, 0.08), v(0.8, -0.42, 0.2), v(0.83, -0.31, 0.49), v(0.31, -0.46, 0.83), v(0.45, -0.56, 0.7)],
		settle: { at: 0.055, share: 0.91 }, unwind: 0.4,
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
	return last !== undefined && last.weapon === "spear" ? spearStepFor(spearModeOfModel(model), last.n, os.clock() - last.at) : 1;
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
	const stroke = spearStrokesFor(spearModeOfModel(model))[count - 1];
	if (last === undefined || last.weapon !== "spear" || stroke === undefined || last.n === count) return undefined;
	const age = os.clock() - last.at;
	const ping = game.GetService("Players").LocalPlayer.GetNetworkPing();
	if (age < stroke.contacts[0] + ping - 0.02 || age > stroke.contacts[stroke.contacts.size() - 1] + stroke.linger + 1) return undefined;
	last.n = count;
	return last.at;
}

/** [TEST ONLY] A spear test mode switch starts the chain over. */
export function resetSpearChain(model: Model | undefined): void {
	if (model !== undefined) chains.delete(model);
}
