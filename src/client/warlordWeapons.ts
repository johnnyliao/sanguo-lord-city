/**
 * Warlord weapons: which LookMeshes asset a weapon is, its kind (blade or spear) and how the outfit's hands hold it.
 * Outfits and weapons are chosen independently; OUTFIT_WEAPON is the default pairing, and a weapon override (try-on
 * DebugWeapon) can replace it. The weapon's FX and pose live in weaponFx.ts.
 */
import { attachOutfitWeapon } from "./dragonBlade";
import type { WeaponShape } from "./dragonBlade";
import { OUTFIT_HAND_RIGHT } from "./warlordRig";

export type WeaponKind = "blade" | "spear" | "fan";
/** "forearm": the visible hand stays on the forearm (blade pose); "rig": the hand rides the rig's own hand part (spear pose). */
export type HandMode = "forearm" | "rig";

export interface WeaponDef {
	id: string;
	kind: WeaponKind;
	/** LookMeshes child name of the weapon template. */
	asset: string;
	handMode: HandMode;
}

const WEAPONS: { [id: string]: WeaponDef } = {
	dragon_blade: { id: "dragon_blade", kind: "blade", asset: "inferno_weapon", handMode: "forearm" },
	thunder_spear: { id: "thunder_spear", kind: "spear", asset: "lightning_weapon", handMode: "rig" },
	tiger_fan: { id: "tiger_fan", kind: "fan", asset: "gale_weapon", handMode: "rig" },
};

/** Default weapon per outfit: the ONE place to change a pairing. */
const OUTFIT_WEAPON: { [outfit: string]: string } = {
	inferno: "dragon_blade",
	lightning: "thunder_spear",
	gale: "tiger_fan",
};

/** Spear hold: blade along +Y (grip to tip), edge toward +X, grip at the shaft's origin. */
const SPEAR_SHAPE: WeaponShape = {
	gripOffset: Vector3.zero,
	bladeDir: new Vector3(0, 1, 0),
	edgeDir: new Vector3(1, 0, 0),
};

/** Feather fan hold: same grip frame as the spear (blade axis +Y, edge +X), grip at the origin. */
const FAN_SHAPE: WeaponShape = {
	gripOffset: Vector3.zero,
	bladeDir: new Vector3(0, 1, 0),
	edgeDir: new Vector3(1, 0, 0),
};

/** The weapon for `outfit`; `override` (a WEAPONS id) wins when it is valid. */
export function weaponFor(outfit: string, override?: string): WeaponDef | undefined {
	if (override !== undefined && WEAPONS[override] !== undefined) return WEAPONS[override];
	const id = OUTFIT_WEAPON[outfit];
	return id === undefined ? undefined : WEAPONS[id];
}

/** Hand mode for the outfit body: the weapon's, or "rig" when the outfit has no weapon. */
export function handModeFor(outfit: string, override?: string): HandMode {
	return weaponFor(outfit, override)?.handMode ?? "rig";
}

/** Clones the weapon into `gear`, welded to the outfit's right hand (blade and spear hold tables are per kind). */
export function attachWarlordWeapon(gear: Instance, weapon: WeaponDef, cloneName: string): BasePart | undefined {
	if (weapon.kind === "spear") {
		return attachOutfitWeapon(gear, weapon.asset, OUTFIT_HAND_RIGHT, cloneName, new Vector3(0, 0.5, -1), new Vector3(1, 0, 0), SPEAR_SHAPE);
	}
	if (weapon.kind === "fan") {
		return attachOutfitWeapon(gear, weapon.asset, OUTFIT_HAND_RIGHT, cloneName, new Vector3(0, 0.5, -1), new Vector3(1, 0, 0), FAN_SHAPE);
	}
	return attachOutfitWeapon(gear, weapon.asset, OUTFIT_HAND_RIGHT, cloneName);
}
