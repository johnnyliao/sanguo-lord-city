import { scheduleAtlas } from "./silverLook";
import type { Build, Rig } from "./mutationLooks";

// SurfaceAppearance.ColorMap is Studio-only. Key by mesh so replacements never inherit an unrelated face.
const atlas = new Map<string, string>([
	["rbxassetid://94595023814357", "rbxassetid://100808250035515"], // Cao Cao
	["rbxassetid://83864364148669", "rbxassetid://101522543835135"], // Guan Yu
	["rbxassetid://83341312933682", "rbxassetid://81204526484874"], // Ma Chao
	["rbxassetid://104687799985578", "rbxassetid://102757939851468"], // Zhang Liao
	["rbxassetid://134576361191417", "rbxassetid://127498307663531"], // Zhao Yun
]);

// The helmet, hair and face share a texture. Preserve the warm skin tones,
// then map the remaining luminance (including silver and red) to violet steel.
function regrade(image: EditableImage): void {
	const size = image.Size;
	const pixels = image.ReadPixelsBuffer(Vector2.zero, size);
	for (let i = 0; i < buffer.len(pixels); i += 4) {
		const red = buffer.readu8(pixels, i);
		const green = buffer.readu8(pixels, i + 1);
		const blue = buffer.readu8(pixels, i + 2);
		if (i > 0 && i % 131072 === 0) task.wait();
		if (red > green && red > blue && green >= red * 0.56 && blue >= red * 0.42 && blue < green * 1.14) continue;
		const value = math.max(red, green, blue) / 255;
		const metal = value * value;
		buffer.writeu8(pixels, i, 9 + math.floor(68 * metal));
		buffer.writeu8(pixels, i + 1, 5 + math.floor(38 * metal));
		buffer.writeu8(pixels, i + 2, 17 + math.floor(116 * metal));
	}
	image.WritePixelsBuffer(Vector2.zero, size, pixels);
}

// Share the atlas queue with metal finishes. Release the result with the look.
function request(uri: string, active: () => boolean, apply: (image: EditableImage) => void): void {
	scheduleAtlas(() => {
		if (!active()) return;
		const assets = game.GetService("AssetService");
		let original: EditableImage | undefined;
		let small: EditableImage | undefined;
		const [ok, reason] = pcall(() => {
			original = assets.CreateEditableImageAsync(Content.fromUri(uri));
			const size = new Vector2(256, 256);
			small = assets.CreateEditableImage({ Size: size });
			if (!small) return;
			small.DrawImageTransformed(size.mul(0.5), size.div(original.Size), 0, original, {
				CombineType: Enum.ImageCombineType.AlphaBlend,
				SamplingMode: Enum.ResamplerMode.Default,
				PivotPoint: original.Size.mul(0.5),
			});
			original.Destroy();
			original = undefined;
			regrade(small);
		});
		original?.Destroy();
		if (!ok || !small) {
			small?.Destroy();
			warn(`[demonHead] Keeping original texture for ${uri}: ${reason}`);
			return;
		}
		if (active()) apply(small);
		else small.Destroy();
	}, true);
}

export function shadeWarriorHead(b: Build, r: Rig): void {
	const head = r.head;
	for (const extra of ["FaceMask", "TigerPelt"]) {
		const mesh = r.model.FindFirstChild(extra, true);
		if (!mesh?.IsA("MeshPart")) continue;
		const surface = mesh.FindFirstChildOfClass("SurfaceAppearance");
		const original = mesh.TextureID;
		const tint = surface ?? mesh;
		const color = tint.Color;
		if (!surface) mesh.TextureID = "";
		tint.Color = Color3.fromRGB(53, 29, 89);
		b.restore.push(() => {
			tint.Color = color;
			if (!surface) mesh.TextureID = original;
		});
	}
	if (!head.IsA("MeshPart")) return;
	const surface = head.FindFirstChildOfClass("SurfaceAppearance");
	const uri = surface ? atlas.get(head.MeshId) : head.TextureID;
	if (!uri || uri === "") return;
	const texture = head.TextureContent;
	const color = head.Color;
	let active = true;
	let changed = false;
	b.restore.push(() => {
		active = false;
		if (!changed || !head.Parent) return;
		head.TextureContent = texture;
		head.Color = color;
		if (surface) surface.Parent = head;
	});
	request(uri, () => active, (image) => {
		if (!active || !head.Parent) return;
		head.TextureContent = Content.fromObject(image);
		changed = true;
		b.restore.push(() => image.Destroy());
		if (surface) surface.Parent = undefined;
		head.Color = Color3.fromRGB(255, 255, 255);
	});
}
