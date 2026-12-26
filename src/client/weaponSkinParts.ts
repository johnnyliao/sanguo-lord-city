// The uploaded meshes of the weapon skins (東風電風扇, 尚方鹹魚劍, 赤兔胡蘿蔔槍). They are saved in the place file under
// ReplicatedStorage.WeaponSkins by tools/bake-weapon-skins.luau, like GearMeshes: nothing is generated or loaded here.
const storage = game.GetService("ReplicatedStorage");
const warned = new Set<string>();

/** A fresh copy of one saved mesh; undefined (the normal weapon is shown) when the place file does not have it. */
export function skinPart(name: string): MeshPart | undefined {
	const part = storage.FindFirstChild("WeaponSkins")?.FindFirstChild(name);
	if (part?.IsA("MeshPart")) return part.Clone();
	if (!warned.has(name)) {
		warned.add(name);
		warn(`[WeaponSkins] ${name} is missing from the place file`);
	}
	return undefined;
}

/** Roblox turns imported meshes half a turn about Y: turn them back. */
export const IMPORT_TURN = CFrame.Angles(0, math.pi, 0);
