import { armorColors } from "./armorColors";
import type { Build } from "./mutationLooks";
import { goldMaps } from "./goldMaps";
import { zhangjiaoDemonBody } from "./zhangjiaoDemon";

const shared = game.GetService("ReplicatedStorage").WaitForChild("TS");

export type Finish = "silver" | "gold" | "thunder" | "demon";

// SurfaceAppearance map properties are restricted at runtime. Clone the authored
// template for this exact UV layout and use the same baked colour at low quality.
export function armorPlate(build: Build, mesh: MeshPart, finish: Finish): boolean {
	if (mesh.Parent !== build.rig.model) return false;
	const sample = finish === "gold" ? goldMaps.get(mesh.MeshId) : undefined;
	const silk = finish === "demon" ? zhangjiaoDemonBody.get(mesh.MeshId) : undefined;
	const color = sample ?? silk ?? armorColors.get(mesh.MeshId)?.[finish];
	if (!color) return false;
	const id = mesh.MeshId.sub(14);
	const template = sample ? shared.FindFirstChild("GoldArmor")?.FindFirstChild(mesh.Name)
		: shared.FindFirstChild(silk !== undefined ? "ZhangjiaoDemonArmor" : "MutationArmor")?.FindFirstChild(finish + "_" + id);

	const original = mesh.FindFirstChildOfClass("SurfaceAppearance");
	const texture = mesh.TextureContent;
	const tint = mesh.Color;
	const material = mesh.Material;
	if (original) original.Parent = undefined;
	mesh.Color = new Color3(1, 1, 1);
	mesh.Material = silk !== undefined ? Enum.Material.SmoothPlastic : Enum.Material.Metal;
	mesh.TextureID = color;
	const applied = template?.IsA("SurfaceAppearance") ? template.Clone() : undefined;
	if (applied) applied.Parent = mesh;
	build.restore.push(() => {
		applied?.Destroy();
		if (!mesh.Parent) return;
		mesh.TextureContent = texture;
		mesh.Color = tint;
		mesh.Material = material;
		if (original) original.Parent = mesh;
	});
	return true;
}

// Move the existing gold light just above the breastplate, in torso space.
export function sweepGold(build: Build, light: PointLight): void {
	const upper = build.rig.upper;
	const anchor = new Instance("Attachment");
	anchor.Name = "GoldSweep";
	anchor.Parent = upper;
	build.extras.push(anchor);
	light.Parent = anchor;
	light.Range = upper.Size.X * 0.95;
	light.Color = Color3.fromRGB(255, 241, 199);
	build.anim.push((t) => {
		const phase = math.min(1, (t % 4.8) / 1.65);
		anchor.Position = upper.Size.mul(new Vector3(phase * 1.36 - 0.68, 0.33 - phase * 0.48, -0.84));
		light.Brightness = 0.24 + 2.1 * math.sin(phase * math.pi) ** 2;
	});
}
