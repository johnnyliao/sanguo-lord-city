// The four cuts of a fan combo, played by bladePose.playStroke. Each cut ends where the following one winds up, so a held attack key
// reads as one continuous flow of the body. Contact times match the server (FAN_CONTACT). Grip, blade and body keys: see BladeStroke.
// The sword combo is a clip of its own (swordClipPose.ts).
import { FAN_CONTACT } from "shared/fieldCombat";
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

// The fan is wide: its feathers stand up around the axis, so the sweeps stay lower and further ahead of the face than a blade's.
export const FAN_COMBO: BladeStroke[] = [
	{
		id: "fan1", time: fanTime, cut: new Vector2(-1, -0.2),
		grip: [v(0.55, 0.05, -0.15), v(0.6, -0.05, 0.5), v(0, -0.15, 0.85), v(-0.65, -0.3, 0.65), v(-0.7, -0.35, 0.6)],
		blade: [v(125, 10), v(80, 0), v(15, -10), v(-65, -18), v(-80, -15)],
		hipYaw: v(-20, 10, 24), waistYaw: v(-32, 12, 34), lean: v(-5, 15, 14),
		leftShoulder: v(30, -5, -10), leftElbow: v(35, 45, 50),
		step: 1.4, forward: 0.75, drop: 0.28,
	},
	{
		id: "fan2", time: fanTime, cut: new Vector2(1, 0.3),
		grip: [v(-0.7, -0.4, 0.6), v(-0.4, -0.3, 0.8), v(0.15, -0.15, 0.88), v(0.7, 0.1, 0.45), v(0.65, 0.05, 0.25)],
		blade: [v(-95, -18), v(-55, -14), v(5, -6), v(80, 12), v(100, 12)],
		hipYaw: v(22, -4, -18), waistYaw: v(36, -4, -30), lean: v(12, 12, 3),
		leftShoulder: v(25, 5, -10), leftElbow: v(50, 35, 40),
		step: 1.5, forward: 0.8, drop: 0.26,
	},
	{
		id: "fan3", time: fanTime, cut: new Vector2(-1, 0.25),
		grip: [v(0.6, -0.35, -0.2), v(0.6, -0.35, 0.45), v(0, -0.2, 0.88), v(-0.6, 0.25, 0.68), v(-0.3, 0.35, 0.65)],
		blade: [v(125, -20), v(80, -18), v(15, -8), v(-65, 8), v(-40, 30)],
		hipYaw: v(-26, 14, 32), waistYaw: v(-38, 16, 40), lean: v(12, 13, 5),
		leftShoulder: v(35, -5, -12), leftElbow: v(35, 50, 50),
		step: 1.6, forward: 0.95, drop: 0.34,
	},
	{
		id: "fan4", time: fanSlamTime, cut: new Vector2(-0.1, -1),
		grip: [v(0.25, 0.8, -0.05), v(0.2, 0.7, 0.5), v(0.05, 0.05, 0.93), v(-0.05, -0.55, 0.68), v(0.15, -0.3, 0.55)],
		blade: [v(165, 55), v(25, 68), v(5, 0), v(0, -40), v(30, -10)],
		hipYaw: v(-14, 5, 10), waistYaw: v(-24, 6, 12), lean: v(-15, 18, 24),
		leftShoulder: v(80, -5, -18), leftElbow: v(45, 50, 50),
		step: 1.6, forward: 0.95, drop: 0.55,
	},
];

/** A new chain starts when the last cut is this long ago (s); same window as the server's comboStep. */
const CHAIN_GAP = 1.05;
const chains = new Map<Model, { n: number; at: number; weapon: LordWeapon }>();

/** Spear stroke (1..5) that the following swing of `model` will be. */
export function nextSpearStroke(model: Model): number {
	const last = chains.get(model);
	return last !== undefined && last.weapon === "spear" ? spearStep(last.n, os.clock() - last.at) : 1;
}

/** Cut (fan 1..4, sword and spear 1..5) that `model` plays now. `stroke`: the spear stroke already decided (by the server for other players). */
export function advanceCombo(model: Model, weapon: LordWeapon, stroke?: number): number {
	const now = os.clock();
	const last = chains.get(model);
	const n = weapon === "spear" ? stroke ?? nextSpearStroke(model)
		: last !== undefined && last.weapon !== "spear" && now - last.at <= CHAIN_GAP ? (last.n % (weapon === "sword" ? SWORD_FINISHER : 4)) + 1 : 1;
	if (last === undefined) model.Destroying.Once(() => chains.delete(model));
	chains.set(model, { n, at: now, weapon });
	return n;
}

/** The server drops the spear chain at an ultimate: the next swing is the first thrust again. */
export function resetSpearCombo(model: Model): void {
	const last = chains.get(model);
	if (last !== undefined && last.weapon === "spear") last.n = 0;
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

/**
 * Sword and fan: the server counts landed hits only, so after a whiff the finisher would come at the wrong hit: follow its count again. A count
 * of 1 is ignored: enemies thrown out of reach restart it all the time, and the lord would never get to his later cuts.
 */
export function syncCombo(model: Model | undefined, count: number, weapon: LordWeapon): void {
	const last = model !== undefined ? chains.get(model) : undefined;
	// A late packet belongs to an earlier cut. The fan's hits arrive after a flight, so they never correct the chain.
	if (last === undefined || weapon === "fan" || count < 2 || os.clock() - last.at > 0.32) return;
	last.n = count;
}
