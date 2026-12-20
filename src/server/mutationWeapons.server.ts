// Clients only equip these while the stand or escort is in view.
const storage = game.GetService("ServerStorage");
const templates = storage.FindFirstChild("Weapons");
if (templates) {
	const copies = templates.Clone();
	copies.Name = "MutationWeapons";
	copies.Parent = game.GetService("ReplicatedStorage");
}
