// The four cuts of a fan combo, played by bladePose.playStroke. Each cut ends where the following one winds up, so a held attack key
// reads as one continuous flow of the body. Contact times match the server (FAN_CONTACT). Grip, blade and body keys: see BladeStroke.
// The sword combo is a clip of its own (swordClipPose.ts).
import { comboStep, FAN_CONTACT } from "shared/fieldCombat";
import type { LordWeapon } from "shared/net";
import { SPEAR_STROKES, spearStep } from "shared/spearCombo";
import { SWORD_FINISHER } from "shared/swordCombo";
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

// WarFan at 50 fps. Sample the hand relative to the shoulder and the fan spine in root space.
// Keep the arm within reach and let the existing leg solver plant the feet on the live avatar.
export const FAN_COMBO: BladeStroke[] = [
	{ // 7 / 12 / 16 / 21 / 27
		id: "fan1", followFeet: true, time: fanTime, cut: new Vector2(-0.45, -1),
		grip: [v(0.32, 0.57, 0.34), v(-0.05, 0.26, 0.94), v(-0.28, -0.25, 0.9), v(-0.48, -0.57, 0.62), v(-0.56, -0.36, 0.47)],
		blade: [v(-112, 48), v(13, 55), v(-7, 2), v(-49, -32), v(-68, -17)],
		hipYaw: v(-10, 5, 11), waistYaw: v(-29, 16, 34), lean: v(-12, 24, 31),
		leftShoulder: v(30, -5, -10), leftElbow: v(35, 45, 50),
		step: 1.4, forward: 0.75, drop: 0.38,
	},
	{ // 27 / 32 / 35 / 42 / 49
		id: "fan2", followFeet: true, time: fanTime, cut: new Vector2(1, 0.8),
		grip: [v(-0.56, -0.36, 0.47), v(-0.51, -0.33, 0.75), v(-0.22, -0.12, 0.94), v(0.54, 0.43, 0.69), v(0.83, 0.25, -0.04)],
		blade: [v(-68, -17), v(-43, -2), v(-11, 12), v(51, 61), v(114, 29)],
		hipYaw: v(11, 2, -7), waistYaw: v(33, 7, -22), lean: v(22, 9, -6),
		leftShoulder: v(25, 5, -10), leftElbow: v(50, 35, 40),
		step: 1.5, forward: 0.8, drop: 0.2,
	},
	{ // 52 / 57 / 61 / 69 / 78
		id: "fan3", followFeet: true, time: fanTime, cut: new Vector2(-1, -0.15),
		grip: [v(0.9, 0.09, 0.05), v(0.65, -0.22, 0.69), v(-0.15, -0.38, 0.88), v(-0.81, -0.45, 0.32), v(-0.66, 0.25, 0.46)],
		blade: [v(109, 14), v(64, -2), v(0, -8), v(-89, -14), v(-73, 53)],
		hipYaw: v(-12, 5, 16), waistYaw: v(-35, 14, 49), lean: v(5, 20, 24),
		leftShoulder: v(35, -5, -12), leftElbow: v(35, 50, 50),
		step: 1.6, forward: 0.95, drop: 0.34,
	},
	{ // 93 / 100 / 103 / 110 / 146
		id: "fan4", followFeet: true, time: fanSlamTime, cut: new Vector2(-0.1, -1),
		grip: [v(-0.04, 0.84, 0.31), v(-0.21, 0.55, 0.76), v(-0.27, -0.24, 0.9), v(-0.29, -0.48, 0.79), v(0.07, -0.31, 0.7)],
		blade: [v(-176, 26), v(0, 81), v(-2, 5), v(-6, -13), v(18, 49)],
		hipYaw: v(-5, 4, 6), waistYaw: v(-16, 13, 19), lean: v(-18, 29, 36),
		leftShoulder: v(80, -5, -18), leftElbow: v(45, 50, 50),
		step: 1.6, forward: 0.95, drop: 0.55,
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
	return last?.weapon === weapon ? comboStep(last.n, os.clock() - last.at, weapon === "sword" ? SWORD_FINISHER : FAN_COMBO.size()) : 1;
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
