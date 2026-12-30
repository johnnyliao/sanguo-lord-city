import { comboStep, FAN_CONTACT } from "shared/fieldCombat";
import type { LordWeapon } from "shared/net";
import { comboLength, SPEAR_STROKES, spearStep } from "shared/spearCombo";
import type { BladeStroke } from "./bladePose";

const v = (x: number, y: number, z = 0) => new Vector3(x, y, z);

type Times = BladeStroke["time"];
const F = FAN_CONTACT;
const fanSlamTime: Times = [F * 0.62, F * 0.83, F, 0.27, 0.7, 1.02];

/** The sword's cuts are a keyframed clip (swordClip.ts); here only the way each one sweeps (right, up), for the hit marks. */
export const SWORD_COMBO: { cut: Vector2 }[] = [
	{ cut: new Vector2(-1, 0) },
	{ cut: new Vector2(1, 0.1) },
	{ cut: new Vector2(-1, -0.08) },
	{ cut: new Vector2(1, -0.7) },
	{ cut: new Vector2(-0.35, -1) },
];

// Hit mark directions only. The four actual swings are sampled by fanClipPose.
export const FAN_COMBO: { cut: Vector2 }[] = [
	{ cut: new Vector2(1, 0.3) },
	{ cut: new Vector2(-1, 1) },
	{ cut: new Vector2(1, -0.15) },
	{ cut: new Vector2(1, 0.2) },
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
	// The held attack is no part of the chain: a late hit of the thrust before it changes nothing.
	if (last.n > SPEAR_STROKES.size()) return undefined;
	const age = os.clock() - last.at;
	const ping = game.GetService("Players").LocalPlayer.GetNetworkPing();
	if (age < stroke.contacts[0] + ping - 0.02 || age > stroke.contacts[stroke.contacts.size() - 1] + stroke.linger + 1) return undefined;
	last.n = count;
	return last.at;
}

/** A charge let go without a blow starts the chain over. */
export function resetSpearChain(model: Model | undefined): void {
	if (model !== undefined) chains.delete(model);
}
