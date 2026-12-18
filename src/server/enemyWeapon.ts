// Server: a wild general holds its own weapon (ServerStorage.Weapons.<charId>, the same templates the lords' weapons come from),
// welded to its hands the way client weapons.ts attachWeapons does. Done on the server so every client sees it and streaming
// cannot drop it.
const ServerStorage = game.GetService("ServerStorage");

/** Clones ServerStorage.Weapons.<charId> into `model`, welded by its RightGrip / LeftGrip attachments. Silent when there is none. */
export function attachEnemyWeapon(model: Model, charId: string): void {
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
		weld.C1 = d.CFrame;
		weld.Parent = part;
	}
	weapon.Parent = model;
}
