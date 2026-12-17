// Server: the model of a general. The stored avatar ServerStorage.Avatars.<charId> is cloned (tutorial stand-in and city
// display stands both use it); a plain coloured R15 dummy stands in when the stored one is missing.
const Players = game.GetService("Players");

/** The stored general model ServerStorage.Avatars.<charId> (copied with the place); a plain coloured R15 dummy if it is missing. */
export function generalModel(charId: string, cloth: Color3): Model {
	const tpl = game.GetService("ServerStorage").FindFirstChild("Avatars")?.FindFirstChild(charId);
	if (tpl !== undefined && tpl.IsA("Model") && tpl.FindFirstChildOfClass("Humanoid") !== undefined) {
		const m = tpl.Clone();
		for (const d of m.GetDescendants()) if (d.IsA("BasePart")) d.Anchored = false;
		return m;
	}
	warn("[general] ServerStorage.Avatars." + charId + " missing, using a dummy");
	const desc = new Instance("HumanoidDescription");
	const skin = Color3.fromRGB(226, 188, 150);
	desc.HeadColor = skin;
	desc.TorsoColor = cloth;
	desc.LeftArmColor = cloth;
	desc.RightArmColor = cloth;
	desc.LeftLegColor = Color3.fromRGB(60, 50, 44);
	desc.RightLegColor = Color3.fromRGB(60, 50, 44);
	return Players.CreateHumanoidModelFromDescription(desc, Enum.HumanoidRigType.R15);
}
