// Project once onto the same UV atlas as the painted eyes. No geometry in front of the face.
// Half spacing, centre height, depth, width, aperture and tilt measured on each source mesh.
// Ma Chao and Xu Chu use the visible mask and pelt instead of the head underneath.
const fits = new Map<string, [number, number, number, number, number, number]>([
	["rbxassetid://88539828973129", [0.15, 0.048, 0.31, 0.217, 0.72, 18]], // zhangfei
	["rbxassetid://101522543835135", [0.17, 0.052, 0.39, 0.215, 1.03, 14]], // guanyu
	["rbxassetid://103156184754985", [0.195, -0.164, 0.39, 0.25, 1.09, 14]], // zhugeliang
	["rbxassetid://102168011432932", [0.15, 0.069, 0.475, 0.217, 0.85, 12]], // machao
	["rbxassetid://127498307663531", [0.17, -0.166, 0.337, 0.235, 1.1, 16]], // zhaoyun
	["rbxassetid://111588701159588", [0.079, 0.41, 0.414, 0.113, 1.08, 14]], // xuchu
	["rbxassetid://100808250035515", [0.17, -0.155, 0.41, 0.216, 0.85, 15]], // caocao
	["rbxassetid://134870620292905", [0.14, -0.105, 0.414, 0.198, 1.23, 14]], // zhenji
	["rbxassetid://103026573872193", [0.18, -0.15, 0.43, 0.235, 0.77, 16]], // simayi
	["rbxassetid://102757939851468", [0.141, -0.112, 0.355, 0.219, 1.02, 17]], // zhangliao
	["rbxassetid://131511534054551", [0.189, -0.173, 0.363, 0.24, 1.04, 14]], // sunquan
	["rbxassetid://140076097242942", [0.145, -0.16, 0.414, 0.207, 1.23, 14]], // daqiao
	["rbxassetid://118027942988454", [0.165, -0.054, 0.43, 0.208, 0.91, 14]], // zhouyu
	["rbxassetid://131007515809919", [0.128, -0.189, 0.402, 0.184, 1.29, 13]], // xiaoqiao
	["rbxassetid://109877212858161", [0.147, -0.144, 0.366, 0.213, 0.95, 17]], // sunce
]);

const assets = game.GetService("AssetService");
const sideLength = 64;
const brushSize = new Vector2(sideLength, sideLength);

function ramp(value: number) {
	const t = math.clamp(value, 0, 1);
	return t * t * (3 - 2 * t);
}

// Lens-shaped opening with a pointed inner corner, soft socket and a thin hot centre.
function paintBrush(brush: EditableImage, demon: boolean, emission: boolean) {
	const pixels = buffer.create(sideLength * sideLength * 4);
	const socket = demon ? Color3.fromRGB(17, 3, 32) : Color3.fromRGB(234, 247, 255);
	const rim = demon ? Color3.fromRGB(132, 14, 245) : Color3.fromRGB(10, 92, 230);
	const iris = demon ? Color3.fromRGB(224, 109, 255) : Color3.fromRGB(56, 220, 255);
	const white = new Color3(1, 1, 1);
	for (let j = 0; j < sideLength; j++) {
		const y = math.abs((j + 0.5) / sideLength - 0.5) * 1.46;
		for (let i = 0; i < sideLength; i++) {
			const x = math.abs((i + 0.5) / sideLength - 0.5) * 1.86;
			const radius = math.sqrt((x / 0.72) ** 2 + (y / 0.475) ** 2);
			const lens = (x / 0.46) ** 1.55 + (y / 0.152) ** 1.28;
			const glow = math.exp(-lens * 0.89);
			const alpha = ramp((1 - radius) * 2.24);
			const core = ramp((0.63 - lens) * 2.25);
			const c = emission ? new Color3().Lerp(white, math.min(1, glow * 0.68 + core * 0.4))
				: socket.Lerp(rim, ramp((2.15 - lens) * 0.84)).Lerp(iris, ramp((1.23 - lens) * 1.95)).Lerp(white, core);
			const offset = (j * sideLength + i) * 4;
			buffer.writeu8(pixels, offset, c.R * 255);
			buffer.writeu8(pixels, offset + 1, c.G * 255);
			buffer.writeu8(pixels, offset + 2, c.B * 255);
			buffer.writeu8(pixels, offset + 3, alpha * 255);
		}
	}
	brush.WritePixelsBuffer(Vector2.zero, brushSize, pixels);
}

export interface EyeLight {
	surface: SurfaceAppearance;
	mask: EditableImage;
}

export function paintEyes(image: EditableImage, meshId: string, uri: string, demon: boolean): EyeLight | undefined {
	const fit = fits.get(uri);
	if (!fit) return undefined;
	const [x, y, depth, width, aperture, angle] = fit;
	let mesh: EditableMesh | undefined;
	let brush: EditableImage | undefined;
	let mask: EditableImage | undefined;
	const [ok, result] = pcall(() => {
		const target = assets.CreateEditableMeshAsync(Content.fromUri(meshId));
		mesh = target;
		const size = target.GetSize();
		const w = width * size.X;
		const stamp = assets.CreateEditableImage({ Size: brushSize });
		brush = stamp;
		function project(dest: EditableImage, emission: boolean) {
			paintBrush(stamp, demon, emission);
			for (const side of [-1, 1]) {
				const tilt = math.rad(angle) * side;
				dest.DrawImageProjected(target, {
					Position: size.mul(new Vector3(side * x, y, -0.55)),
					Direction: Vector3.zAxis,
					Up: new Vector3(-math.sin(tilt), math.cos(tilt), 0),
					Size: new Vector3(w * 1.86, w * 1.46 * aperture, size.Z * (1.1 - depth)),
				}, {
					Decal: stamp, ColorBlendType: Enum.ImageCombineType.AlphaBlend,
					AlphaBlendType: Enum.ImageAlphaType.Default, FadeAngle: 82, BlendIntensity: 1,
				});
			}
		}
		project(image, false);
		const light = assets.CreateEditableImage({ Size: new Vector2(128, 128) });
		mask = light;
		project(light, true);
		const surface = assets.CreateSurfaceAppearanceAsync({
			ColorMap: Content.fromObject(image), EmissiveMask: Content.fromObject(light),
		});
		surface.Name = "MutationEyes";
		surface.EmissiveStrength = 1.85;
		return { surface, mask: light };
	});
	mesh?.Destroy();
	brush?.Destroy();
	if (ok) return result;
	mask?.Destroy();
	warn(`[mutation] Eye projection failed for ${meshId}: ${result}`);
	return undefined;
}
