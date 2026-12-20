// The lord's weapon model in the field. The place has no stock lord weapon (the old Weapons / Avatars folders did not come over), so the
// simplest stored meshes stand in: the sword is the lowest gear sword (GearMeshes.tortoise_1_weapon, the real gear attach + bladePose swing);
// the spear and the fan are the plain meshes of LookMeshes.lightning_weapon / gale_weapon WITHOUT their outfit effects.
import { armById } from "shared/armory";
import { attachArm } from "./armoryModels";
import { TICK_RATE, type LordWeapon } from "shared/net";
import { gearById } from "shared/equipment";
import { attachGearWeapon, gearWeaponTemplate } from "./gearWear";
import { createGearSwing, type GearSwing } from "./gearSwing";
import { initWeaponPose, startWeaponAttack } from "./weaponPose";
import type { AvatarView } from "./avatars";

const ReplicatedStorage = game.GetService("ReplicatedStorage");

const SWORD_GEAR = "tortoise_1";
const SPEAR_TICKS = 22;

/** Strips physics from every part of a weapon model. */
function floating(weapon: Model): void {
	for (const d of weapon.GetDescendants()) {
		if (!d.IsA("BasePart")) continue;
		d.CanCollide = false;
		d.CanQuery = false;
		d.CanTouch = false;
		d.Massless = true;
		d.Anchored = false;
	}
}

/** Clones a LookMeshes model, welds all its parts to `main`, puts a RightGrip attachment on it and welds it to the right hand. */
function attachMeshWeapon(model: Model, templateName: string, mainName: string, gripOf: (main: BasePart, others: BasePart[]) => Vector3): boolean {
	const template = ReplicatedStorage.FindFirstChild("LookMeshes")?.FindFirstChild(templateName);
	const hand = model.FindFirstChild("RightHand");
	const handGrip = hand?.FindFirstChild("RightGripAttachment");
	if (template === undefined || !template.IsA("Model") || hand === undefined || !hand.IsA("BasePart") || handGrip === undefined || !handGrip.IsA("Attachment")) return false;
	const weapon = template.Clone();
	weapon.Name = "Weapon";
	const main = weapon.FindFirstChild(mainName);
	if (main === undefined || !main.IsA("BasePart")) {
		weapon.Destroy();
		return false;
	}
	floating(weapon);
	const others: BasePart[] = [];
	for (const d of weapon.GetDescendants()) {
		if (d.IsA("BasePart") && d !== main) others.push(d);
	}
	for (const o of others) {
		const w = new Instance("Weld");
		w.Part0 = main;
		w.Part1 = o;
		w.C0 = main.CFrame.ToObjectSpace(o.CFrame);
		w.Parent = o;
	}
	const grip = new Instance("Attachment");
	grip.Name = "RightGrip";
	grip.Position = gripOf(main, others);
	grip.Parent = main;
	const weld = new Instance("Weld");
	weld.Name = "WeaponGrip";
	weld.Part0 = hand;
	weld.Part1 = main;
	weld.C0 = handGrip.CFrame;
	weld.C1 = grip.CFrame;
	weld.Parent = main;
	weapon.Parent = model;
	return true;
}

function equip(model: Model, weapon: LordWeapon): boolean {
	if (weapon === "sword") {
		const tpl = gearWeaponTemplate(SWORD_GEAR);
		return tpl !== undefined && attachGearWeapon(model, tpl, 1);
	}
	if (weapon === "spear") {
		// Grip a quarter of the way up the shaft from the butt; the spike side is the tip.
		return attachMeshWeapon(model, "lightning_weapon", "Shaft", (main, others) => {
			let tip = 1;
			const spike = others.find((p) => p.Name === "Spike" || p.Name === "Blade");
			if (spike !== undefined) tip = main.CFrame.ToObjectSpace(spike.CFrame).Position.Y >= 0 ? 1 : -1;
			return new Vector3(0, -tip * main.Size.Y * 0.2, 0);
		});
	}
	return attachMeshWeapon(model, "gale_weapon", "Fan", (main) => new Vector3(0, -main.Size.Y * 0.4, 0));
}

/** Holds `weapon` in the right hand of `model` (the lord's character). No-op when it already holds that one. */
export function equipFieldWeapon(model: Model, weapon: LordWeapon, id?: string): void {
	const selected = armById(id ?? game.GetService("Players").GetPlayerFromCharacter(model)?.GetAttribute("FieldArm"));
	const item = selected?.kind === weapon ? selected : undefined;
	const key = item?.id ?? weapon;
	if (model.GetAttribute("FieldWeapon") === key && model.FindFirstChild("Weapon") !== undefined) return;
	model.FindFirstChild("Weapon")?.Destroy();
	model.SetAttribute("FieldWeapon", undefined);
	if (item ? attachArm(model, item) : equip(model, weapon)) model.SetAttribute("FieldWeapon", key);
}

export interface WeaponSwing {
	play: () => void;
}

/** The weapon's own swing pose for the character (sword: bladePose slash; spear: weaponPose thrust; fan: none, the body pose carries it). */
export function createWeaponSwing(model: Model, weapon: LordWeapon): WeaponSwing {
	const root = model.FindFirstChild("HumanoidRootPart");
	if (weapon === "sword") {
		const item = armById(model.GetAttribute("FieldWeapon"));
		const gear = gearById(item ? "tortoise_" + item.tier : SWORD_GEAR);
		let swing: GearSwing | undefined;
		if (gear !== undefined && model.FindFirstChild("Weapon") !== undefined) {
			const view = { model, root, noAttackClip: false, previewAttackClock: undefined, lordWeapon: "sword" } as unknown as AvatarView;
			swing = createGearSwing(view, gear, []);
		}
		return { play: () => swing?.attack() };
	}
	if (weapon === "spear" && root !== undefined && root.IsA("BasePart")) {
		initWeaponPose(model, "zhaoyun", root);
		return {
			play: () => {
				const t0 = os.clock();
				startWeaponAttack(model, SPEAR_TICKS / TICK_RATE, undefined, () => os.clock() - t0);
			},
		};
	}
	return { play: () => {} };
}
