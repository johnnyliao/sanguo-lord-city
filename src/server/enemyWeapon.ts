// Server: a wild general holds its own weapon (ServerStorage.Weapons.<charId>, the same templates the lords' weapons come from),
// welded to its hands the way client weapons.ts attachWeapons does. Done on the server so every client sees it and streaming
// cannot drop it.
import { strikeTrail, sweep } from "shared/strikeTrail";
import { weaponTypeOf } from "shared/loadout";
import { getFieldRemotes } from "shared/fieldNet";
import { gripCFrame } from "shared/weaponGrip";
import { attachZhangliaoHalberd } from "./zhangliaoHalberd";

export function npcSweep(model: Model) {
	const weapon = model.FindFirstChild("Weapon");
	if (!weapon) return;
	const existing = weapon.FindFirstChild("StrikeTrail", true);
	if (existing?.IsA("Trail")) return sweep(existing, 0.48);
	const grip = weapon.FindFirstChild("RightGrip", true) ?? weapon.FindFirstChild("LeftGrip", true);
	const part = grip?.Parent;
	if (!grip?.IsA("Attachment") || !part?.IsA("BasePart")) return;
	const s = part.Size;
	const axis = s.X >= math.max(s.Y, s.Z) ? Vector3.xAxis : s.Y >= s.Z ? Vector3.yAxis : Vector3.zAxis;
	const tip = axis.mul(axis.Dot(s) * (grip.Position.Dot(axis) > 0 ? -0.5 : 0.5));
	const color = model.GetAttribute("EnemyKind") ? Color3.fromRGB(255, 120, 55) : Color3.fromRGB(89, 227, 255);
	sweep(strikeTrail(part, tip.mul(0.64), tip, color), 0.48);
}

const field = getFieldRemotes();
/** `absorbed`: what the victim's shield took out of this blow; sent even when nothing got through, for the shield feedback. */
export function npcHit(player: Player, attacker: Model, victim: Humanoid, before: number, absorbed = 0, knock?: Vector3) {
	const damage = before - math.max(0, victim.Health);
	const root = victim.RootPart;
	if ((damage <= 0 && absorbed <= 0) || !root || !player.Parent) return;
	const id = attacker.GetAttribute("CharId");
	const kind = typeIs(id, "string") ? weaponTypeOf(id) : "polearm";
	const weapon = kind === "fan" || kind === "sword" ? kind : "spear";
	field.Hit.FireClient(player, victim.Parent, math.max(0, damage), root.Position, undefined, weapon, 1, victim.Health <= 0, attacker, absorbed, knock);
}

const ServerStorage = game.GetService("ServerStorage");

/** Clones ServerStorage.Weapons.<charId> into `model`, welded by its RightGrip / LeftGrip attachments. Silent when there is none. */
export function attachEnemyWeapon(model: Model, charId: string): void {
	// 張遼：原本 ServerStorage.Weapons.zhangliao 是一對短斧，改掛程式化長柄戰戟（不 clone 原模板，避免重複）。
	if (charId === "zhangliao" && attachZhangliaoHalberd(model)) return;
	const template = ServerStorage.FindFirstChild("Weapons")?.FindFirstChild(charId);
	if (template === undefined || !template.IsA("Model")) return;
	const weapon = template.Clone();
	weapon.Name = "Weapon";
	const factor = model.GetScale();
	if (factor > 0 && factor !== 1) weapon.ScaleTo(weapon.GetScale() * factor);
	for (const d of weapon.GetDescendants()) {
		if (d.IsA("BasePart")) {
			d.Anchored = false;
			d.CanCollide = false;
			d.CanQuery = false;
			d.CanTouch = false;
			d.Massless = true;
		}
	}
	for (const d of weapon.GetDescendants()) {
		if (!d.IsA("Attachment")) continue;
		const isRight = d.Name === "RightGrip";
		if (!isRight && d.Name !== "LeftGrip") continue;
		const part = d.Parent;
		if (part === undefined || !part.IsA("BasePart")) continue;
		const hand = model.FindFirstChild(isRight ? "RightHand" : "LeftHand");
		if (hand === undefined || !hand.IsA("BasePart")) continue;
		const grip = hand.FindFirstChild(isRight ? "RightGripAttachment" : "LeftGripAttachment");
		if (grip === undefined || !grip.IsA("Attachment")) continue;
		const weld = new Instance("Weld");
		weld.Name = "WeaponGrip";
		weld.Part0 = hand;
		weld.Part1 = part;
		weld.C0 = grip.CFrame;
		weld.C1 = gripCFrame(charId, d.CFrame);
		weld.Parent = part;
	}
	weapon.Parent = model;
}
