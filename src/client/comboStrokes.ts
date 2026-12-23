// The four cuts of a sword or fan combo, played by bladePose.playStroke. Each cut ends where the following one winds up, so a held
// attack key reads as one continuous flow of the body: down to the left, back up to the right, flat across, then the heavy overhead.
// Contact times match the server (SWORD_CONTACT / FAN_CONTACT). Grip, blade and body keys: see BladeStroke.
import { FAN_CONTACT, SWORD_CONTACT } from "shared/fieldCombat";
import type { LordWeapon } from "shared/net";
import { SPEAR_STROKES, spearStep } from "shared/spearCombo";
import type { BladeStroke } from "./bladePose";

const v = (x: number, y: number, z = 0) => new Vector3(x, y, z);

type Times = BladeStroke["time"];
const S = SWORD_CONTACT;
const F = FAN_CONTACT;
const cutTime: Times = [S * 0.55, S * 0.78, S, 0.26, 0.5, 0.76];
const slamTime: Times = [S * 0.55, S * 0.74, S * 0.92, 0.24, 0.6, 0.9];
const fanTime: Times = [F * 0.56, F * 0.8, F, 0.29, 0.62, 0.9];
const fanSlamTime: Times = [F * 0.62, F * 0.83, F, 0.27, 0.7, 1.02];

export const SWORD_COMBO: BladeStroke[] = [
	{
		id: "sword1", time: cutTime, cut: new Vector2(-1, -0.55),
		grip: [v(0.35, 0.35, -0.4), v(0.45, 0.15, 0.55), v(-0.3, -0.15, 0.85), v(-0.8, -0.45, 0.35), v(-0.65, -0.3, 0.45)],
		blade: [v(155, 45), v(95, 22), v(5, -3), v(-85, -28), v(-105, -18)],
		hipYaw: v(-20, 14, 28), waistYaw: v(-32, 18, 38), lean: v(-6, 13, 10),
		leftShoulder: v(50, -8, -12), leftElbow: v(25, 55, 60),
		step: 1.0, forward: 0.6, drop: 0.2,
	},
	{
		id: "sword2", time: cutTime, cut: new Vector2(1, 0.4),
		grip: [v(-0.8, -0.3, 0.35), v(-0.4, -0.12, 0.75), v(0.15, 0, 0.9), v(0.65, 0.3, 0.4), v(0.5, 0.15, 0.3)],
		blade: [v(-125, -25), v(-65, -12), v(0, 3), v(95, 30), v(110, 25)],
		hipYaw: v(26, -4, -20), waistYaw: v(42, -4, -34), lean: v(12, 8, -2),
		leftShoulder: v(35, 0, -18), leftElbow: v(55, 35, 40),
		step: 1.15, forward: 0.65, drop: 0.18,
	},
	{
		id: "sword3", time: cutTime, cut: new Vector2(-1, -0.08),
		grip: [v(0.5, 0.05, -0.45), v(0.6, -0.05, 0.5), v(-0.15, -0.1, 0.9), v(-0.88, -0.05, 0.25), v(-0.5, 0.25, 0.4)],
		blade: [v(160, 8), v(98, 3), v(5, 0), v(-110, 0), v(-120, 30)],
		hipYaw: v(-28, 18, 32), waistYaw: v(-40, 20, 38), lean: v(2, 15, 12),
		leftShoulder: v(55, -10, -15), leftElbow: v(30, 60, 55),
		step: 1.35, forward: 0.85, drop: 0.28,
	},
	{
		id: "sword4", time: slamTime, cut: new Vector2(-0.12, -1),
		grip: [v(-0.1, 0.8, -0.05), v(-0.1, 0.72, 0.5), v(-0.25, 0.05, 0.93), v(-0.35, -0.7, 0.6), v(-0.1, -0.4, 0.6)],
		blade: [v(170, 48), v(12, 72), v(0, 5), v(-8, -52), v(20, -12)],
		hipYaw: v(-12, 6, 10), waistYaw: v(-24, 8, 14), lean: v(-16, 20, 27),
		leftShoulder: v(95, -5, -22), leftElbow: v(45, 50, 55),
		step: 2.0, forward: 1.2, drop: 0.6,
	},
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

/** Tilt (radians) of the travelling wave of each cut, on top of armoryStrike's own. */
export const SWORD_WAVE_ROLL = [0.24, 0.12, -0.18, 1.3];

/** A new chain starts when the last cut is this long ago (s); same window as the server's comboStep. */
const CHAIN_GAP = 1.05;
const chains = new Map<Model, { n: number; at: number; weapon: LordWeapon }>();

/** Spear stroke (1..5) that the following swing of `model` will be. */
export function nextSpearStroke(model: Model): number {
	const last = chains.get(model);
	return last !== undefined && last.weapon === "spear" ? spearStep(last.n, os.clock() - last.at) : 1;
}

/** Cut (1..4, spear 1..5) that `model` plays now. `stroke`: the spear stroke already decided (by the server for other players). */
export function advanceCombo(model: Model, weapon: LordWeapon, stroke?: number): number {
	const now = os.clock();
	const last = chains.get(model);
	const n = weapon === "spear" ? stroke ?? nextSpearStroke(model)
		: last !== undefined && last.weapon !== "spear" && now - last.at <= CHAIN_GAP ? (last.n % 4) + 1 : 1;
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
