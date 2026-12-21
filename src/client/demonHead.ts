import { coat } from "./silverLook";
import type { Build, Rig } from "./mutationLooks";

// The helmet, hair and face share a texture. Preserve the warm skin tones,
// then map the remaining luminance (including silver and red) to violet steel.
function regrade(image: EditableImage, preserveSkin = true): void {
	const size = image.Size;
	const pixels = image.ReadPixelsBuffer(Vector2.zero, size);
	for (let i = 0; i < buffer.len(pixels); i += 4) {
		const red = buffer.readu8(pixels, i);
		const green = buffer.readu8(pixels, i + 1);
		const blue = buffer.readu8(pixels, i + 2);
		if (i > 0 && i % 131072 === 0) task.wait();
		if (preserveSkin && red > green && red > blue && green >= red * 0.61 && blue >= green * 0.65 && blue < green * 1.14) continue;
		const value = math.max(red, green, blue) / 255;
		const metal = value * value;
		buffer.writeu8(pixels, i, 9 + math.floor(68 * metal));
		buffer.writeu8(pixels, i + 1, 5 + math.floor(38 * metal));
		buffer.writeu8(pixels, i + 2, 17 + math.floor(116 * metal));
	}
	image.WritePixelsBuffer(Vector2.zero, size, pixels);
}

export function shadeWarriorHead(b: Build, r: Rig): void {
	coat(b, r.head, false, "demon", regrade);
	for (const extra of ["FaceMask", "TigerPelt"]) {
		const mesh = r.model.FindFirstChild(extra, true);
		if (mesh?.IsA("MeshPart")) coat(b, mesh, false, "demon", (image) => regrade(image, false));
	}
}
