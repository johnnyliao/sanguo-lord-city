import { createHalberd } from "./zhangliaoHalberd";

// Clients only equip these while the stand or escort is in view.
const storage = game.GetService("ServerStorage");
const templates = storage.FindFirstChild("Weapons");
if (templates) {
	const copies = templates.Clone();
	copies.Name = "MutationWeapons";
	// 張遼 fights with the halberd, not the pair of axes in the stored template: stands and previews show the same weapon.
	copies.FindFirstChild("zhangliao")?.Destroy();
	const halberd = createHalberd(1);
	halberd.Name = "zhangliao";
	halberd.Parent = copies;
	copies.Parent = game.GetService("ReplicatedStorage");
}
