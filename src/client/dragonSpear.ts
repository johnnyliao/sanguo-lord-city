// The meshes of 龍焰穿雲槍 (tier-4 spear). Game scripts cannot set MeshPart.MeshId and Rojo cannot live-sync it, so the parts are
// made once from the uploaded ids (AssetService:CreateMeshPartAsync, as in gearOrnate.ts) and cloned from then on.
import { DRAGON_SPEAR } from "./dragonSpearData";
import type { SpearLook } from "./spearLook";

// The fire colours are those of the generated data. The lightning look repaints these groups (teeth and shaft stay).
const THUNDER: Record<string, string> = {
	Gold: "F4C75C", BladeEdge: "66D9FF", BladeCore: "4B22B8", Flame: "8FE9FF", Ribbon: "3A2A9E",
	Gem: "6A3BFF", Glow: "5AA8FF", Mouth: "2A1658", Pupil: "D9FBFF",
};

const assets = game.GetService("AssetService");
let templates: MeshPart[] | undefined;

function build(): MeshPart[] {
	return DRAGON_SPEAR.map((group) => {
		const part = assets.CreateMeshPartAsync(Content.fromUri("rbxassetid://" + group.id));
		// "Shaft" and "Blade" are the names armoryStrike.ts looks for; the Shaft of the model is its invisible grip root.
		part.Name = group.name === "Shaft" ? "DragonShaft" : group.name === "BladeEdge" ? "Blade" : group.name;
		part.Size = group.size;
		part.Color = Color3.fromHex(group.colour);
		part.Material = group.material;
		// Studio's importer turned the meshes half a turn about Y (the dragon looked toward -X): turn them back.
		part.CFrame = new CFrame(group.centre).mul(CFrame.Angles(0, math.pi, 0));
		return part;
	});
}

if (DRAGON_SPEAR.every((group) => group.id !== "")) {
	task.spawn(() => {
		for (let attempt = 1; attempt <= 3; attempt++) {
			const [ok, result] = pcall(build);
			if (ok) {
				templates = result as MeshPart[];
				return;
			}
			if (attempt === 3) warn("[龍焰穿雲槍] 網格載入失敗: " + tostring(result));
			else task.wait(3);
		}
	});
}

/** Fresh copies of every group, placed about the weapon origin; undefined until all ids exist and have loaded. */
export function dragonSpearMeshes(look: SpearLook): MeshPart[] | undefined {
	return templates?.map((template, i) => {
		const part = template.Clone();
		const colour = look === "thunder" ? THUNDER[DRAGON_SPEAR[i].name] : undefined;
		if (colour !== undefined) part.Color = Color3.fromHex(colour);
		return part;
	});
}
