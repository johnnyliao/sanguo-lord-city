import { armById, starterArm } from "shared/armory";
import { attachArm } from "./armoryModels";
import { TICK_RATE, type LordWeapon } from "shared/net";
import { gearById } from "shared/equipment";
import { createGearSwing, type GearSwing } from "./gearSwing";
import { initWeaponPose, startWeaponAttack } from "./weaponPose";
import type { AvatarView } from "./avatars";


const SWORD_GEAR = "tortoise_1";
const SPEAR_TICKS = 22;

/** Holds `weapon` in the right hand of `model` (the lord's character). No-op when it already holds that one. */
export function equipFieldWeapon(model: Model, weapon: LordWeapon, id?: string): void {
	const selected = armById(id ?? game.GetService("Players").GetPlayerFromCharacter(model)?.GetAttribute("FieldArm"));
	const item = selected?.kind === weapon ? selected : starterArm(weapon);
	const key = item.id;
	if (model.GetAttribute("FieldWeapon") === key && model.FindFirstChild("Weapon") !== undefined) return;
	model.FindFirstChild("Weapon")?.Destroy();
	model.SetAttribute("FieldWeapon", undefined);
	if (attachArm(model, item)) model.SetAttribute("FieldWeapon", key);
}

export interface WeaponSwing {
	play: () => void;
}

/** The weapon's own swing pose for the character (sword: bladePose slash; spear: weaponPose thrust; fan: none, the body pose carries it). */
export function createWeaponSwing(model: Model, weapon: LordWeapon, clock?: { time: number; speed: number }): WeaponSwing {
	const root = model.FindFirstChild("HumanoidRootPart");
	if (weapon === "sword") {
		const item = armById(model.GetAttribute("FieldWeapon"));
		const gear = gearById(item ? "tortoise_" + item.tier : SWORD_GEAR);
		let swing: GearSwing | undefined;
		if (gear !== undefined && model.FindFirstChild("Weapon") !== undefined) {
			const view = { model, root, noAttackClip: false, previewAttackClock: clock, lordWeapon: "sword" } as unknown as AvatarView;
			swing = createGearSwing(view, gear, []);
		}
		return { play: () => swing?.attack() };
	}
	if (weapon === "spear" && root !== undefined && root.IsA("BasePart")) {
		initWeaponPose(model, "zhaoyun", root);
		return {
			play: () => {
				const t0 = clock?.time ?? os.clock();
				startWeaponAttack(model, SPEAR_TICKS / TICK_RATE, undefined, () => (clock?.time ?? os.clock()) - t0);
			},
		};
	}
	return { play: () => {} };
}
