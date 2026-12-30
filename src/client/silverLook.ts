import { armorPlate, sweepGold, type Finish } from "./goldArmor";
import { paintEyes, type EyeLight } from "./mutationEyes";
import { rimSpread } from "shared/mutationVisual";
import { GLOW_DOT } from "./lightningPreviewFx";
import type { Build } from "./mutationLooks";
import { headMaps } from "./headMaps";
import { zhangjiaoDemonDetail } from "./zhangjiaoDemon";
import { silverAtlas } from "./silverAtlas";

const assets = game.GetService("AssetService");
const white = Color3.fromRGB(246, 250, 255);
const steel = Color3.fromRGB(177, 193, 209);

const sunlight = Color3.fromRGB(255, 226, 112);
const amber = Color3.fromRGB(235, 156, 32);

// Eye bands on the original head atlases, in 1/32 UV units [left, top, right, bottom].
// A helmet and pale blue irises can have the same RGB. Preserve the whole eye band.
const eyeBands = new Map<string, [number, number, number, number]>([
	["rbxassetid://134870620292905", [0, 4, 12, 8]], // Zhen Ji
	["rbxassetid://102757939851468", [0, 5, 13, 10]], // Zhang Liao
	["rbxassetid://100808250035515", [0, 19, 27, 26]], // Cao Cao
	["rbxassetid://103026573872193", [0, 5, 14, 10]], // Sima Yi
	["rbxassetid://101522543835135", [0, 5, 15, 10]], // Guan Yu
	["rbxassetid://127498307663531", [0, 4, 12, 8]], // Zhao Yun
	["rbxassetid://103156184754985", [0, 12, 11, 16]], // Zhuge Liang
	["rbxassetid://118027942988454", [0, 5, 13, 10]], // Zhou Yu
	["rbxassetid://109877212858161", [0, 5, 13, 10]], // Sun Ce
	["rbxassetid://88539828973129", [0, 25, 16, 30]], // Zhang Fei
	["rbxassetid://131007515809919", [0, 4, 13, 8]], // Xiao Qiao
	["rbxassetid://140076097242942", [15, 7, 27, 11]], // Da Qiao
	["rbxassetid://81204526484874", [0, 5, 14, 10]], // Ma Chao
	["rbxassetid://72330305010494", [0, 7, 21, 11]], // Xu Chu
	["rbxassetid://131511534054551", [0, 4, 14, 9]], // Sun Quan
]);

// Decode one full atlas at a time, prioritizing faces and weapons over cloth. Share textures between identical stands and release on last removal.
interface Entry {
	users: number;
	image?: EditableImage;
	light?: EyeLight;
	waiters: ((image: EditableImage, light?: EyeLight) => void)[];
}
const cache = new Map<string, Entry>();
const queue = new Array<() => void>();
let loading = false;

// Share the untinted pixels only while the same source is queued for several finishes.
// Never hold the full-resolution source across jobs or share a writable colour buffer.
interface AtlasBatch {
	jobs: (() => void)[];
	pixels?: buffer;
}
const batches = new Map<string, AtlasBatch>();

let imageAccessDenied = false;
function metalMap(uri: string, head: boolean, finish: Finish, batch: AtlasBatch, regrade?: (image: EditableImage) => void): EditableImage | undefined {
	let source: EditableImage | undefined;
	let image: EditableImage | undefined;
	const [ok, reason] = pcall(() => {
		const size = head ? new Vector2(256, 256) : new Vector2(128, 128);
		let pixels: buffer;
		if (batch.pixels) {
			image = assets.CreateEditableImage({ Size: size });
			if (!image) return;
			pixels = buffer.create(buffer.len(batch.pixels));
			buffer.copy(pixels, 0, batch.pixels);
		} else {
			source = assets.CreateEditableImageAsync(Content.fromUri(uri));
			image = assets.CreateEditableImage({ Size: size });
			if (!image) return;
			image.DrawImageTransformed(size.mul(0.5), size.div(source.Size), 0, source, {
				CombineType: Enum.ImageCombineType.AlphaBlend,
				SamplingMode: Enum.ResamplerMode.Default,
				PivotPoint: source.Size.mul(0.5),
			});
			source.Destroy();
			source = undefined;
			pixels = image.ReadPixelsBuffer(Vector2.zero, size);
			if (batch.jobs.size() > 1) {
				batch.pixels = buffer.create(buffer.len(pixels));
				buffer.copy(batch.pixels, 0, pixels);
			}
		}
		if (regrade) {
			image.WritePixelsBuffer(Vector2.zero, size, pixels);
			regrade(image);
			return;
		}
		const eyes = head ? eyeBands.get(uri) : undefined;
		// Zhuge Liang's blue hair highlights share the face mesh. Keep them with the dark strands.
		// The ends of long hair are baked into the torso rather than the head.
		const blueHair = uri === "rbxassetid://115313871782795" || uri === "rbxassetid://82683430759495";
		const darkHair = uri === "rbxassetid://128614769279084" || uri === "rbxassetid://79699034982092" ||
			uri === "rbxassetid://89632100798789" || uri === "rbxassetid://86704674669931" ||
			uri === "rbxassetid://118334047795966" || uri === "rbxassetid://95045280878178" ||
			uri === "rbxassetid://118735393173292" || uri === "rbxassetid://134365271001051";
		const shadowLimit = uri === "rbxassetid://103156184754985" ? 190 : 95;
		for (let i = 0; i < buffer.len(pixels); i += 4) {
			if (i > 0 && i % 131072 === 0) task.wait();
			if (eyes) {
				const y = i / (4 * size.X * size.Y) * 32;
				const x = ((i / 4) % size.X) / size.X * 32;
				if (y >= eyes[1] && y < eyes[3] && x >= eyes[0] && x < eyes[2]) continue;
			}
			const r = buffer.readu8(pixels, i);
			const g = buffer.readu8(pixels, i + 1);
			const b = buffer.readu8(pixels, i + 2);
			const peak = math.max(r, g, b);
			// Leave shadows in hair, brows, eyes, beard and warm facial tones untouched.
			if (blueHair && peak < 178 && b > r * 1.16) continue;
			if (darkHair && peak < 85 && r < b * 1.35) continue;
			if (head && uri === "rbxassetid://131511534054551" && r > g * 1.7 && b > g * 0.7) continue;
			const plume = r > g * 1.65 && r > b * 1.45 && r > 65;
			const trim = (g > r * 1.16 && g > b * 1.06 && g > 36) ||
				(r > 96 && g > r * 0.61 && b < g * 0.65);
			// Saturated enamel, gems and ribbons can be darker than the hair cutoff.
			const ornament = peak > 58 && (b > math.max(r, g) * 1.24 || (r > g * 1.38 && b > g * 1.16));
			// Only face atlases have eye bands. The separate mask and pelt have no skin.
			if (eyes && !ornament && !plume && !trim && (peak < shadowLimit || (r >= g && r > b && g >= r * 0.5 && b >= r * 0.31))) continue;
			if (finish === "demon") {
				// Obsidian recesses, amethyst facets and lilac cutting edges.
				const v = (peak * 0.7 + g * 0.3) / 255;
				buffer.writeu8(pixels, i, math.floor(25 + 206 * v * v));
				buffer.writeu8(pixels, i + 1, math.floor(7 + 162 * v ** 3));
				buffer.writeu8(pixels, i + 2, math.min(255, math.floor(48 + 247 * v)));
				continue;
			}
			if (finish === "thunder") {
				// Deep cobalt recesses, glacial midtones and white polished ridges.
				const luminance = (peak * 0.62 + g * 0.38) / 255;
				const v = head ? luminance : luminance ** 1.35;
				buffer.writeu8(pixels, i, math.floor(14 + 239 * v * v));
				buffer.writeu8(pixels, i + 1, math.floor(40 + 215 * v));
				buffer.writeu8(pixels, i + 2, math.min(255, math.floor(93 + 202 * v)));
				continue;
			}
			if (finish === "gold") {
				// Preserve engraved shadows and reserve pale yellow for specular highlights.
				const v = (peak * 0.55 + g * 0.45) / 255;
				const shine = v * v * v;
				buffer.writeu8(pixels, i, math.min(255, math.floor(67 + 244 * v)));
				buffer.writeu8(pixels, i + 1, math.floor(25 + 207 * v ** 1.25));
				buffer.writeu8(pixels, i + 2, math.floor(5 + 42 * v + 114 * shine));
				continue;
			}
			const luminance = peak * 0.56 + g * 0.43;
			const value = math.min(255, math.floor(head ? 44 + luminance : 46 + luminance * 0.84));
			buffer.writeu8(pixels, i, math.floor(value * 0.94));
			buffer.writeu8(pixels, i + 1, math.floor(value * 0.975));
			buffer.writeu8(pixels, i + 2, math.min(255, value + 6));
		}
		image.WritePixelsBuffer(Vector2.zero, size, pixels);
	});
	source?.Destroy();
	if (ok) return image;
	if (tostring(reason).find("EditableImage is not accessible", 1, true)[0] !== undefined) {
		imageAccessDenied = true;
		warn("[mutation] EditableImage 未開放，未烘焙部位使用備援材質");
	}
	image?.Destroy();
	return undefined;
}

function request(build: Build, uri: string, head: boolean, finish: Finish, meshId: string, priority: boolean, regrade: ((image: EditableImage) => void) | undefined, apply: (image: EditableImage, light?: EyeLight) => void): void {
	const sourceKey = (head ? "head:" : "body:") + uri;
	const key = finish + sourceKey + (head ? meshId : "");
	const existing = cache.get(key);
	const entry: Entry = existing ?? { users: 0, waiters: [] };
	entry.users++;
	let active = true;
	build.restore.push(() => {
		active = false;
		if (--entry.users === 0) {
			if (cache.get(key) === entry) cache.delete(key);
			entry.light?.surface.Destroy();
			entry.light?.mask.Destroy();
			entry.image?.Destroy();
		}
	});
	if (entry.image) return apply(entry.image, entry.light);
	entry.waiters.push((image, light) => { if (active) apply(image, light); });
	if (existing) return;
	cache.set(key, entry);
	const waiting = batches.get(sourceKey);
	const batch: AtlasBatch = waiting ?? { jobs: [] };
	const job = () => {
		if (entry.users === 0 || imageAccessDenied) return;
		let image = metalMap(uri, head, finish, batch, regrade);
		if (!image && !imageAccessDenied && priority && entry.users > 0) {
			task.wait(0.5);
			if (entry.users > 0) image = metalMap(uri, head, finish, batch, regrade);
		}
		const light = image && head && entry.users > 0 && (finish === "thunder" || finish === "demon")
			? paintEyes(image, meshId, uri, finish === "demon") : undefined;
		if (entry.users === 0) {
			light?.surface.Destroy();
			light?.mask.Destroy();
			image?.Destroy();
			return;
		}
		if (!image) cache.delete(key);
		entry.image = image;
		entry.light = light;
		if (image) for (const use of entry.waiters) pcall(() => use(image, light));
		entry.waiters.clear();
	};
	batch.jobs.push(job);
	if (waiting) return;
	batches.set(sourceKey, batch);
	scheduleAtlas(() => {
		batches.delete(sourceKey);
		for (const run of batch.jobs) {
			const [ok, err] = pcall(run);
			if (!ok) warn(`[mutation] ${err}`);
		}
	}, priority);
}

export function scheduleAtlas(job: () => void, priority: boolean): void {
	if (priority) queue.unshift(job);
	else queue.push(job);
	if (loading) return;
	loading = true;
	task.defer(() => {
		while (!queue.isEmpty()) {
			const job = queue.shift();
			if (job) {
				const [ok, err] = pcall(job);
				if (!ok) warn(`[mutation] ${err}`);
			}
			task.wait();
		}
		loading = false;
	});
}

export function coat(build: Build, part: BasePart, robes: boolean, finish: Finish, regrade?: (image: EditableImage) => void): void {
	const head = part === build.rig.head || ((finish === "thunder" || finish === "demon") &&
		(part.Name === "FaceMask" || part.Name === "TigerPelt"));
	const cloth = robes && part.Parent === build.rig.model &&
		["Torso", "Leg", "Arm"].some((region) => part.Name.find(region)[0] !== undefined);
	if (part.IsA("MeshPart") && armorPlate(build, part, finish)) return;
	const material = part.Material;
	const reflectance = part.Reflectance;
	const color = part.Color;
	const mesh = part.IsA("MeshPart") ? part : undefined;
	const surface = part.FindFirstChildOfClass("SurfaceAppearance");
	const texture = mesh?.TextureContent;
	const originalTint = surface?.Color;
	const uri = mesh && (surface ? silverAtlas.get(mesh.MeshId) ?? mesh.TextureID : mesh.TextureID);
	build.restore.push(() => {
		if (!part.Parent) return;
		part.Material = material;
		part.Reflectance = reflectance;
		part.Color = color;
		if (mesh && texture) mesh.TextureContent = texture;
		if (surface && originalTint) {
			surface.Color = originalTint;
			surface.Parent = part;
		}
	});
	// Faces, helmets and the outer mask/pelt have baked colour and eye pixels.
	// Resolve these before any editable-image access or device quality checks.
	const baked = mesh && (headMaps.get(mesh.MeshId)?.[finish] ?? (finish === "demon" ? zhangjiaoDemonDetail.get(mesh.MeshId) : undefined));
	if (mesh && baked) {
		if (surface) surface.Parent = undefined;
		mesh.TextureID = baked;
		mesh.Color = new Color3(1, 1, 1);
		return;
	}
	// Keep the source engravings even while the processed atlas loads or is unavailable.
	if (part !== build.rig.head) {
		const tint = finish === "demon" ? Color3.fromRGB(157, 83, 255)
			: finish === "thunder" ? Color3.fromRGB(110, 203, 255)
			: finish === "gold" ? Color3.fromRGB(255, 191, 62) : Color3.fromRGB(204, 228, 255);
		if (surface) {
			surface.Color = tint;
			return;
		}
		// A plain MeshPart texture ignores part.Color. Reuse the robe technique on
		// rigid textured pieces only. The original still drives joints and grips.
		if (mesh && mesh.TextureID !== "" && math.min(mesh.MeshSize.X, mesh.MeshSize.Y, mesh.MeshSize.Z) > 0) {
			const shell = build.part("MutationDetail", Enum.PartType.Block, mesh.Size, mesh.CFrame,
				mesh, new Color3(1, 1, 1), Enum.Material.SmoothPlastic);
			const detail = new Instance("SpecialMesh");
			detail.MeshType = Enum.MeshType.FileMesh;
			detail.MeshId = mesh.MeshId;
			detail.TextureId = mesh.TextureID;
			detail.Scale = mesh.Size.div(mesh.MeshSize);
			detail.VertexColor = finish === "gold" ? new Vector3(1.5, 0.86, 0.18)
				: finish === "thunder" ? new Vector3(0.3, 0.92, 1.55)
				: finish === "demon" ? new Vector3(0.64, 0.23, 1.18) : new Vector3(0.86, 1.05, 1.3);
			detail.Parent = shell;
			shell.Transparency = mesh.Transparency;
			const previous = mesh.LocalTransparencyModifier;
			mesh.LocalTransparencyModifier = 1;
			build.restore.push(() => { if (mesh.Parent) mesh.LocalTransparencyModifier = previous; });
			return;
		} else {
			part.Material = cloth ? Enum.Material.SmoothPlastic : Enum.Material.Metal;
			part.Reflectance = cloth ? 0.025 : 0.055;
			part.Color = tint;
		}
	}
	if (imageAccessDenied || !mesh || !uri || uri === "") return;
	const priority = head || part.Name === "FaceMask" || part.Name === "TigerPelt" || part.Parent?.Name === "Weapon";
	request(build, uri, head, finish, mesh.MeshId, priority, regrade, (image, light) => {
		if (!mesh.Parent) return;
		mesh.TextureContent = Content.fromObject(image);
		if (surface) surface.Parent = undefined;
		mesh.Color = new Color3(1, 1, 1);
		if (light) {
			const glow = light.surface.Clone();
			glow.Parent = mesh;
			build.restore.push(() => glow.Destroy());
		}
	});
}

export function equipMetal(build: Build, robes: boolean, star: string, finish: Finish): void {
	const gold = finish === "gold";
	const r = build.rig;
	const held = r.model.FindFirstChild("Weapon");
	for (const part of r.model.GetDescendants()) {
		if (held && part.IsDescendantOf(held)) continue; // equipSignature handles both grips.
		if (!part.IsA("BasePart") || part === r.root || part.Transparency === 1) continue;
		const name = part.Parent?.IsA("Accessory") ? part.Parent.Name.lower() : part.Name.lower();
		if (name === "hair" || name.match("beard")[0] || name.match("eye")[0]) continue;
		coat(build, part, robes, finish);
	}
	if (finish === "thunder") return;
	if (gold) {
		const light = new Instance("PointLight");
		light.Color = sunlight;
		light.Brightness = robes ? 0.55 : 0.98;
		light.Range = r.h * 0.88;
		light.Enabled = false;
		light.Parent = r.upper;
		sweepGold(build, light);
		build.extras.push(light);
		build.onFull.push((full) => { light.Enabled = full; });
	}
	for (const part of [r.lua, r.rua, r.lower]) {
		build.emitter(part, gold ? "GoldStar" : "SilverStar", gold ? 3.6 : 1.2, (e) => {
			e.Texture = star;
			e.Color = gold ? new ColorSequence(amber, sunlight) : new ColorSequence(steel, white);
			e.LightEmission = gold ? 1 : 0.85;
			e.Lifetime = gold ? new NumberRange(0.85, 1.45) : new NumberRange(0.52, 0.95);
			e.Speed = gold ? new NumberRange(r.h * 0.15, r.h * 0.32) : new NumberRange(r.h * 0.08, r.h * 0.18);
			e.SpreadAngle = gold ? new Vector2(82, 82) : new Vector2(42, 42);
			e.ZOffset = r.h * 0.07;
			e.Rotation = new NumberRange(-20, 20);
			e.RotSpeed = new NumberRange(-40, 40);
			e.Size = new NumberSequence([
				new NumberSequenceKeypoint(0, 0),
				new NumberSequenceKeypoint(0.42, r.h * (gold ? 0.115 : 0.082)),
				new NumberSequenceKeypoint(1, 0),
			]);
		});
	}
}

// Highlight has a fixed edge. Put the diffuse layer behind the silhouette in camera space.
export function addRim(build: Build, id: string): void {
	const r = build.rig;
	const spread = rimSpread(id);
	const color = id === "silver" ? Color3.fromRGB(171, 220, 255) : id === "gold" ? Color3.fromRGB(255, 190, 35)
		: id === "thunder" ? Color3.fromRGB(57, 196, 255) : Color3.fromRGB(181, 70, 255);
	const edge = new Instance("Highlight");
	edge.Adornee = r.model;
	edge.DepthMode = Enum.HighlightDepthMode.Occluded;
	edge.FillColor = color;
	edge.FillTransparency = id === "demon" ? 1 : id === "silver" ? 0.78 : 0.74;
	edge.OutlineColor = color;
	edge.OutlineTransparency = 0;
	edge.Parent = build.folder;
	for (const part of [r.head, r.upper, r.lua, r.rua, r.lla, r.rla, r.lower, r.lll, r.rll]) {
		const diameter = math.max(part.Size.X, part.Size.Y) * 1.55 + r.h * 0.085 * spread;
		const halo = new Instance("BillboardGui");
		halo.Name = "RimGlow";
		halo.Adornee = part;
		halo.Size = UDim2.fromScale(diameter, diameter);
		halo.StudsOffset = new Vector3(0, 0, -r.h * 0.11);
		halo.LightInfluence = 0;
		halo.Brightness = 1.6;
		halo.Parent = build.folder;
		const sprite = new Instance("ImageLabel");
		sprite.Size = UDim2.fromScale(1, 1);
		sprite.BackgroundTransparency = 1;
		sprite.Image = id === "silver" ? "rbxassetid://81149831794444" : GLOW_DOT;
		sprite.ImageTransparency = id === "demon" ? 0.13 : 0.28;
		sprite.ImageColor3 = color;
		sprite.Parent = halo;
	}
}
