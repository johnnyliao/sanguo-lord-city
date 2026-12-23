// The look of the three ultimates by weapon tier (1 white, 2 blue, 3 gold, 4 red). The only table of its kind: thousandSlashesFx,
// thunderLancesFx and chargedBeamFx read it. Looks only: reach, timing and damage are the same on every tier.
import { armById } from "shared/armory";

export interface UltimateLook {
	/** Hot centre, main colour, shade of the main colour, and the paler second colour of particles. */
	core: Color3;
	main: Color3;
	deep: Color3;
	pale: Color3;
	/** Thickness of arcs, bolts and beams, as a share of tier 4. */
	width: number;
	/** Height or length of bolts and pillars, as a share of tier 4. */
	length: number;
	/** Number of secondary pieces and the rate of particles, as a share of tier 4. */
	amount: number;
	/** Opacity and brightness of the secondary layers, as a share of tier 4. */
	glow: number;
}

const rgb = (r: number, g: number, b: number) => Color3.fromRGB(r, g, b);
const LOOKS: UltimateLook[] = [
	{ core: rgb(255, 255, 255), main: rgb(222, 232, 244), deep: rgb(150, 168, 190), pale: rgb(240, 246, 255), width: 0.4, length: 0.5, amount: 0.2, glow: 0.5 },
	{ core: rgb(236, 248, 255), main: rgb(62, 150, 255), deep: rgb(24, 74, 214), pale: rgb(150, 212, 255), width: 0.6, length: 0.68, amount: 0.45, glow: 0.7 },
	{ core: rgb(255, 248, 226), main: rgb(255, 184, 41), deep: rgb(226, 118, 16), pale: rgb(255, 228, 150), width: 0.8, length: 0.85, amount: 0.7, glow: 0.85 },
	{ core: rgb(255, 240, 214), main: rgb(255, 58, 26), deep: rgb(170, 10, 14), pale: rgb(255, 146, 84), width: 1, length: 1, amount: 1, glow: 1 },
];

export const ultimateLook = (tier: number): UltimateLook => LOOKS[math.clamp(tier, 1, LOOKS.size()) - 1];

/** Tier of the weapon in the hand of `model`; 1 without a bought weapon. */
export const heldTier = (model: Model): number => armById(model.GetAttribute("FieldWeapon"))?.tier ?? 1;
