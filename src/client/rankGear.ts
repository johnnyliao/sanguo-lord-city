// Lord cosmetic gear (R3b-2, 外觀部件拼裝): builds the parts a look picks (shared/cosmetics.ts) from plain Parts welded to
// the lord model's R15 parts. Client only. Part sizes are taken from the model's own Head and UpperTorso, so applyLook
// must run after makeAvatar has scaled the model. Every gear part is named "RankGear_…", massless and non-colliding; a
// repeat call removes the old gear first. Helmets and shoulders use the 3D meshes in ReplicatedStorage.LookMeshes when
// present (R3b-4), else plain Parts. The effect slots (beast, trail, orbit,
// entrance, goal) are R3b-3 and are not built here.
import type { LordClass } from "shared/combat/data";
import type { LookMap, Slot } from "shared/cosmetics";
import { addChestDetail } from "./armorDetail";
import { addArmorOrnament, type ArmorOrnament } from "./armorOrnaments";

const ReplicatedStorage = game.GetService("ReplicatedStorage");

const PREFIX = "RankGear_";
/** Length of PREFIX (9). */
const PREFIX_LEN = 9;

/** Main colour of the armour cloth by class (猛將紅、軍師綠、鐵壁藍). */
const CLASS_MAIN: Record<LordClass, Color3> = {
	mengjiang: Color3.fromRGB(180, 40, 40),
	junshi: Color3.fromRGB(40, 130, 70),
	tiebi: Color3.fromRGB(50, 90, 170),
};
const METAL_LEATHER = Color3.fromRGB(110, 72, 40);
const METAL_IRON = Color3.fromRGB(78, 82, 90);
const METAL_SILVER = Color3.fromRGB(155, 177, 194);
const METAL_GOLD = Color3.fromRGB(166, 117, 42);
const GOLD_TRIM = Color3.fromRGB(216, 164, 73);
const WHITE = Color3.fromRGB(255, 255, 255);
const EYE_GLOW = Color3.fromRGB(215, 169, 75);
const PLUME_RED = Color3.fromRGB(198, 40, 40);
const FLAG_POLE = Color3.fromRGB(90, 60, 30);
const CAPE_BROWN = Color3.fromRGB(110, 68, 35);
const CAPE_RED = Color3.fromRGB(128, 27, 41);
const CAPE_DRAGON = Color3.fromRGB(75, 29, 34);
/** Back flag poles: x of each pole as a fraction of the torso width (1 / 2 / 4 flags). */
const FLAG_X: Record<number, number[]> = {
	1: [0],
	2: [-0.3, 0.3],
	4: [-0.45, -0.15, 0.15, 0.45],
};

/** Attribute on a hair Handle that a 3D helmet hid: its transparency before hiding. */
const HID_HAIR = "RankGearHairTransparency";

/** Temporary fitting values for one cosmetic during a Studio preview. */
export interface LookFitOverride {
	readonly id: string;
	readonly depth: number;
	readonly offsetY: number;
}

/** Removes the gear of an earlier call (every part named with the RankGear_ prefix) and shows hair a helmet hid. */
function clearGear(model: Model): void {
	for (const d of model.GetDescendants()) {
		if (string.sub(d.Name, 1, PREFIX_LEN) === PREFIX) d.Destroy();
		else if (d.IsA("BasePart")) {
			const was = d.GetAttribute(HID_HAIR);
			if (typeIs(was, "number")) {
				d.Transparency = was;
				d.SetAttribute(HID_HAIR, undefined);
			}
		}
	}
}

/** Hides the model's hair accessories (they poke through a closed 3D helmet). clearGear shows them again. */
export function hideHair(model: Instance): void {
	for (const acc of model.GetDescendants()) {
		if (!acc.IsA("Accessory") || acc.AccessoryType !== Enum.AccessoryType.Hair) continue;
		for (const d of acc.GetDescendants()) {
			if (!d.IsA("BasePart") || d.GetAttribute(HID_HAIR) !== undefined) continue;
			d.SetAttribute(HID_HAIR, d.Transparency);
			d.Transparency = 1;
		}
	}
}

/** The part worn in a slot, or undefined when the slot is empty or set to "none". */
function wornIn(look: LookMap, slot: Slot): string | undefined {
	const id = look[slot];
	return id === undefined || id === "none" ? undefined : id;
}

/** One gear part welded to `anchor` at `offset` (a CFrame in the anchor's local space). Returns the part. */
function addGear(anchor: BasePart, name: string, shape: Enum.PartType, size: Vector3, offset: CFrame, colour: Color3): Part {
	const part = new Instance("Part");
	part.Name = `${PREFIX}${name}`;
	part.Shape = shape;
	part.Size = size;
	part.Color = colour;
	part.Material = Enum.Material.SmoothPlastic;
	part.Anchored = false;
	part.CanCollide = false;
	part.CanQuery = false;
	part.CanTouch = false;
	part.Massless = true;
	part.CFrame = anchor.CFrame.mul(offset);
	part.Parent = anchor.Parent;
	const weld = new Instance("Weld");
	weld.Part0 = anchor;
	weld.Part1 = part;
	weld.C0 = offset;
	weld.Parent = part;
	return part;
}

/** Silhouettes available when the place lacks the authored headwear mesh. */
function addHeadwear(head: BasePart, kind: string, metal: Color3, main: Color3): void {
	const s = head.Size;
	const w = s.X;
	const h = s.Y;
	const d = s.Z;
	if (kind === "cloth") {
		// A cylinder lies flat: its length (X) is turned to Y by the rotation, so Size.X is the thickness.
		const flat = new CFrame(0, h * 0.42, 0).mul(CFrame.Angles(0, 0, math.pi / 2));
		const dyed = main.Lerp(Color3.fromRGB(94, 83, 62), 0.32);
		const fold = dyed.Lerp(Color3.fromRGB(170, 146, 106), 0.38);
		addGear(head, "Headband", Enum.PartType.Cylinder, new Vector3(h * 0.18, w * 1.12, d * 1.12), flat, dyed).Material = Enum.Material.Fabric;
		for (const side of [-1, 1]) {
			const binding = new CFrame(0, h * (0.42 + side * 0.045), 0).mul(CFrame.Angles(0, side * 0.12, math.pi / 2 - side * 0.085));
			addGear(head, `HeadbandFold${side}`, Enum.PartType.Cylinder, new Vector3(h * 0.049, w * 1.137, d * 1.137), binding, fold).Material = Enum.Material.Fabric;
			const tail = new CFrame(w * (0.32 + side * 0.063), h * 0.30, d * 0.56).mul(CFrame.Angles(0.26, 0.2, side * 0.28));
			addGear(head, `HeadbandTail${side}`, Enum.PartType.Wedge, new Vector3(w * 0.14, h * 0.39, d * 0.072), tail, dyed).Material = Enum.Material.Fabric;
		}
		addGear(head, "HeadbandKnot", Enum.PartType.Ball, new Vector3(w * 0.24, h * 0.16, d * 0.18), new CFrame(w * 0.32, h * 0.44, d * 0.54), fold).Material = Enum.Material.Fabric;
		return;
	}
	const material = kind === "leather" ? Enum.Material.Leather : Enum.Material.Metal;
	const binding = kind === "leather" ? Color3.fromRGB(154, 110, 69) : metal.Lerp(Color3.fromRGB(224, 189, 125), 0.3);
	addGear(head, "Helmet", Enum.PartType.Ball, new Vector3(w * 1.18, h * 0.8, d * 1.18), new CFrame(0, h * 0.45, 0), metal).Material = material;
	const brim = new CFrame(0, h * 0.38, 0).mul(CFrame.Angles(0, 0, math.pi / 2));
	addGear(head, "HelmetBrim", Enum.PartType.Cylinder, new Vector3(h * 0.10, w * 1.18, d * 1.20), brim, binding).Material = material;
	for (const side of [-1, 1]) {
		const cheek = new CFrame(side * w * 0.49, h * 0.16, -d * 0.18).mul(CFrame.Angles(-0.2, side * 0.35, side * 0.2));
		addGear(head, `CheekGuard${side}`, Enum.PartType.Ball, new Vector3(w * 0.24, h * 0.51, d * 0.48), cheek, metal).Material = material;
		const rivet = new CFrame(side * w * 0.48, h * 0.36, -d * 0.42);
		addGear(head, `HelmetRivet${side}`, Enum.PartType.Ball, new Vector3(w * 0.12, h * 0.12, d * 0.12), rivet, binding).Material = Enum.Material.Metal;
	}
	if (kind === "plume") {
		addGear(head, "Plume", Enum.PartType.Wedge, new Vector3(w * 0.16, h * 0.48, d * 0.85), new CFrame(0, h * 0.96, d * 0.1), PLUME_RED).Material = Enum.Material.Fabric;
	} else if (kind === "phoenix") {
		// Two wing flakes on the helmet sides, leaning outward, plus a crest gem.
		for (const sign of [-1, 1]) {
			const wing = new CFrame(sign * w * 0.6, h * 0.55, 0).mul(CFrame.Angles(0, 0, -sign * 0.45));
			const p = addGear(head, sign < 0 ? "WingL" : "WingR", Enum.PartType.Wedge, new Vector3(w * 0.13, h * 0.79, d * 0.58), wing, GOLD_TRIM);
			p.Material = Enum.Material.Metal;
			p.Reflectance = 0.25;
		}
		const gem = addGear(head, "PhoenixGem", Enum.PartType.Ball, new Vector3(w * 0.16, h * 0.20, d * 0.12), new CFrame(0, h * 0.52, -d * 0.62), Color3.fromRGB(255, 110, 60));
		gem.Material = Enum.Material.Neon;
	} else if (kind === "dragon") {
		// Two dragon horns on the front top, leaning forward and out.
		for (const sign of [-1, 1]) {
			const horn = new CFrame(sign * w * 0.28, h * 0.95, -d * 0.55).mul(CFrame.Angles(0.5, 0, sign * 0.35));
			const p = addGear(head, sign < 0 ? "HornL" : "HornR", Enum.PartType.Wedge, new Vector3(w * 0.15, h * 0.54, d * 0.23), horn, GOLD_TRIM);
			p.Material = Enum.Material.Metal;
			p.Reflectance = 0.28;
		}
		const gem = addGear(head, "DragonCrownGem", Enum.PartType.Ball, new Vector3(w * 0.18, h * 0.18, d * 0.12), new CFrame(0, h * 0.56, -d * 0.62), Color3.fromRGB(255, 175, 50));
		gem.Material = Enum.Material.Neon;
	}
}

/** Open-faced Chinese helmet, calibrated to the saved eye-glow fit values in the place. */
function addLamellarHelmet(head: BasePart, main: Color3, fit?: LookFitOverride): void {
	const size = head.Size;
	const template = findGearTemplate("helmet_eyeglow");
	const depth = fit?.depth ?? template?.GetAttribute("FitDepth");
	const offsetY = fit?.offsetY ?? template?.GetAttribute("FitOffsetY");
	const scale = isFiniteNumber(depth) && depth > 0 ? depth / 1.75 : 1;
	const shift = isFiniteNumber(offsetY) ? offsetY - 0.12 : 0;
	const lining = Color3.fromRGB(44, 41, 44);
	const edge = Color3.fromRGB(166, 123, 62);
	const mount = (
		name: string, shape: Enum.PartType, color: Color3, material: Enum.Material,
		x: number, y: number, z: number, w: number, h: number, d: number, pitch = 0, yaw = 0, roll = 0,
	) => {
		const pos = new Vector3(x * scale, y * scale + shift, z * scale).mul(size);
		const part = addGear(head, name, shape, new Vector3(w, h, d).mul(size).mul(scale),
			new CFrame(pos).mul(CFrame.Angles(pitch, yaw, roll)), color);
		part.Material = material;
		if (material === Enum.Material.Metal) part.Reflectance = 0.10;
		return part;
	};
	const metal = Enum.Material.Metal;
	const fabric = Enum.Material.Fabric;
	const oval = Enum.PartType.Ball;
	const slab = Enum.PartType.Block;
	const disc = Enum.PartType.Cylinder;
	mount("LamellarDome", oval, METAL_IRON, metal, 0, 0.458, 0.03, 1.13, 0.72, 1.12);
	mount("LamellarBrim", disc, lining, metal, 0, 0.37, 0.014, 0.135, 1.15, 1.18, 0, 0, math.pi / 2);
	mount("LamellarRim", disc, edge, metal, 0, 0.40, 0.016, 0.032, 1.158, 1.19, 0, 0, math.pi / 2);
	mount("HelmetComb", oval, edge, metal, 0, 0.64, -0.18, 0.15, 0.35, 0.80, -0.29);
	mount("PlumeSocket", oval, METAL_IRON, metal, 0, 0.795, -0.174, 0.185, 0.14, 0.16);
	mount("ForePlume", oval, PLUME_RED, fabric, 0, 0.905, -0.104, 0.149, 0.34, 0.19, 0.41);
	mount("ForePlumeSweep", oval, PLUME_RED.Lerp(lining, 0.32), fabric, 0.035, 0.994, 0.03, 0.115, 0.35, 0.17, 0.82, 0, -0.23);
	for (const side of [-1, 1]) {
		mount(`Brow${side}`, oval, edge, metal, side * 0.195, 0.386, -0.55, 0.39, 0.079, 0.119, 0, -side * 0.31, side * 0.11);
		mount(`BrowInlay${side}`, oval, EYE_GLOW, Enum.Material.Neon, side * 0.177, 0.375, -0.604, 0.245, 0.029, 0.028, 0, -side * 0.31, side * 0.11);
		for (let row = 0; row < 3; row++) {
			const y = 0.226 - row * 0.151;
			const z = 0.104 + row * 0.042;
			mount(`HelmetLame${side}_${row}`, slab, METAL_IRON.Lerp(lining, row * 0.16), metal,
				side * (0.52 - row * 0.017), y, z, 0.116, 0.188, 0.54 - row * 0.055, 0.15, side * 0.17, side * 0.10);
			mount(`HelmetLace${side}_${row}`, oval, main.Lerp(edge, 0.46), fabric,
				side * (0.582 - row * 0.017), y + 0.04, z - 0.137, 0.036, 0.12, 0.047, 0, 0, side * 0.14);
		}
	}
	for (let row = 0; row < 3; row++) {
		mount(`NeckLame${row}`, slab, METAL_IRON.Lerp(lining, row * 0.17), metal, 0, 0.216 - row * 0.14,
			0.522 - row * 0.02, 0.86 - row * 0.065, 0.18, 0.115, -0.14);
	}
	if (head.Parent !== undefined) hideHair(head.Parent);
}

function findGearTemplate(id: string): Model | undefined {
	const template = ReplicatedStorage.FindFirstChild("LookMeshes")?.FindFirstChild(id);
	return template?.IsA("Model") ? template : undefined;
}

/** Weld every mesh piece to the body at its fitted position, keeping the gear outside gameplay physics. */
function mountGearModel(anchor: BasePart, model: Model): void {
	const toAnchor = anchor.CFrame.Inverse();
	for (const part of model.GetDescendants()) {
		if (!part.IsA("BasePart")) continue;
		part.Anchored = false;
		part.CanCollide = false;
		part.CanQuery = false;
		part.CanTouch = false;
		part.Massless = true;
		const weld = new Instance("Weld");
		weld.Part0 = anchor;
		weld.Part1 = part;
		weld.C0 = toAnchor.mul(part.CFrame);
		weld.Parent = part;
	}
	model.Parent = anchor.Parent;
}

/**
 * 3D helmet from ReplicatedStorage.LookMeshes (AI-generated meshes saved in the place, named by cosmetic id, front = -Z).
 * Fit attributes on each template, tuned in Studio: FitDepth = helmet depth / head depth, FitOffsetY = centre height
 * above the head centre in head heights, FitRotX (optional, degrees) = turn about X before fitting, HideHair (optional)
 * = hide hair accessories while worn.
 */
function addMeshHelmet(head: BasePart, id: string, fit?: LookFitOverride): boolean {
	const tpl = findGearTemplate(id);
	if (tpl === undefined) return false;
	const depth = fit?.depth ?? tpl.GetAttribute("FitDepth");
	const offsetY = fit?.offsetY ?? tpl.GetAttribute("FitOffsetY");
	if (!typeIs(depth, "number") || !typeIs(offsetY, "number")) return false;
	const rotX = tpl.GetAttribute("FitRotX");
	const turn = CFrame.Angles(math.rad(typeIs(rotX, "number") ? rotX : 0), 0, 0);
	const m = tpl.Clone();
	m.Name = `${PREFIX}MeshHelmet`;
	// Turn first, so the box is measured along the head's axes.
	m.PivotTo(turn);
	const [, size] = m.GetBoundingBox();
	m.ScaleTo((m.GetScale() * head.Size.Z * depth) / size.Z);
	m.PivotTo(head.CFrame.mul(new CFrame(0, offsetY * head.Size.Y, 0)).mul(turn));
	if (id === "helmet_dragon" || id === "helmet_phoenix") {
		const primary = m.FindFirstChildWhichIsA("BasePart", true);
		if (primary !== undefined) {
			const light = new Instance("PointLight");
			light.Color = Color3.fromRGB(255, 195, 85);
			light.Brightness = 0.45;
			light.Range = 4.5;
			light.Parent = primary;
			if (id === "helmet_dragon") {
				const sparks = new Instance("ParticleEmitter");
				sparks.Texture = "rbxasset://textures/particles/sparkles_main.dds";
				sparks.Color = new ColorSequence(Color3.fromRGB(255, 230, 140), GOLD_TRIM);
				sparks.Size = new NumberSequence(0.22, 0);
				sparks.Transparency = new NumberSequence(0.2, 1);
				sparks.LightEmission = 0.85;
				sparks.Lifetime = new NumberRange(0.35, 0.65);
				sparks.Rate = 3;
				sparks.Speed = new NumberRange(0.6, 1.4);
				sparks.SpreadAngle = new Vector2(45, 45);
				sparks.Parent = primary;
			}
		}
	}
	mountGearModel(head, m);
	if (tpl.GetAttribute("HideHair") === true && head.Parent !== undefined) hideHair(head.Parent);
	return true;
}

/** Helmet part ids → the 3D mesh when the place has one, else the headwear kind and metal colour. */
function addHelmet(head: BasePart, id: string, main: Color3, fit?: LookFitOverride): void {
	if (id === "helmet_eyeglow") {
		addLamellarHelmet(head, main, fit);
		return;
	}
	if (addMeshHelmet(head, id, fit)) return;
	if (id === "helmet_cloth") addHeadwear(head, "cloth", main, main);
	else if (id === "helmet_leather") addHeadwear(head, "leather", METAL_LEATHER, main);
	else if (id === "helmet_iron_plume") addHeadwear(head, "plume", METAL_IRON, main);
	else if (id === "helmet_phoenix") addHeadwear(head, "phoenix", METAL_GOLD, main);
	else if (id === "helmet_dragon") addHeadwear(head, "dragon", METAL_GOLD, main);
}

/** Fit the two chest shells independently to the width, height and depth of UpperTorso. */
function addMeshChest(torso: BasePart, id: string, fit?: LookFitOverride): boolean {
	const template = findGearTemplate(id);
	if (template === undefined || !template.Archivable) return false;
	const depth = fit?.depth ?? template.GetAttribute("FitDepth") ?? 1.04;
	const offsetY = fit?.offsetY ?? template.GetAttribute("FitOffsetY") ?? 0;
	if (!isFiniteNumber(depth) || depth <= 0 || !isFiniteNumber(offsetY)) return false;

	const model = template.Clone();
	const front = model.FindFirstChild("Front", true);
	const back = model.FindFirstChild("Back", true);
	const parts = model.GetDescendants().filter((part) => part.IsA("BasePart"));
	if (!front?.IsA("MeshPart") || !back?.IsA("MeshPart") || parts.size() !== 2) {
		model.Destroy();
		return false;
	}
	model.Name = `${PREFIX}MeshChest`;
	model.PivotTo(CFrame.identity);
	const [, size] = model.GetBoundingBox();
	const scale = new Vector3((torso.Size.X * 0.98) / size.X, (torso.Size.Y * 0.92) / size.Y, torso.Size.Z);
	const clearance = (torso.Size.Z * depth) / 2;
	for (const [panel, sign] of [[front, -1], [back, 1]] as const) {
		const position = panel.Position.mul(scale);
		const rotation = panel.CFrame.Rotation;
		panel.Size = panel.Size.mul(scale);
		const center = new Vector3(position.X, position.Y + offsetY * torso.Size.Y, sign * (clearance + panel.Size.Z / 2));
		panel.CFrame = torso.CFrame.mul(new CFrame(center)).mul(rotation);
	}
	mountGearModel(torso, model);
	return true;
}

/** Fit chest pieces using the mesh prototype's measurements when it has them. */
function addChest(torso: BasePart, id: string, main: Color3, fit?: LookFitOverride): void {
	// Preserve the gold prototype's sizing and use the procedural paired mirrors for its silhouette.
	if (id !== "chest_gold" && addMeshChest(torso, id, fit)) return;
	const template = findGearTemplate(id);
	const fitDepth = fit?.depth ?? template?.GetAttribute("FitDepth");
	const fitOffset = fit?.offsetY ?? template?.GetAttribute("FitOffsetY");
	const depth = isFiniteNumber(fitDepth) && fitDepth > 0 ? fitDepth : undefined;
	const offsetY = isFiniteNumber(fitOffset) ? fitOffset : undefined;
	addChestDetail(torso, id, main, (name, shape, size, offset, color) =>
		addGear(torso, name, shape, size, offset, color), depth, offsetY);
	const ornament = id === "chest_dragon" ? "dragon"
		: id === "chest_silver_gold" || id === "chest_silver_shiny" ? "cloud"
		: id === "chest_iron" || id === "chest_leather" ? "thunder"
		: undefined;
	if (ornament !== undefined) {
		const size = torso.Size;
		const dragon = ornament === "dragon";
		const silver = ornament === "cloud";
		const plate = addGear(torso, "ChestOrnament", Enum.PartType.Block,
			new Vector3(size.X * (dragon ? 0.52 : silver ? 0.54 : 0.22), size.Y * (dragon ? 0.66 : silver ? 0.38 : 0.24), 0.01),
			new CFrame(0, size.Y * ((offsetY ?? 0) + (dragon ? -0.038 : silver ? 0.16 : 0.20)),
				-size.Z * ((depth ?? 1.04) / 2 + (dragon ? 0.36 : 0.17))), WHITE);
		plate.Transparency = 1;
		addArmorOrnament(plate, Enum.NormalId.Front, ornament);
	}
}

function addShoulderSteam(source: Attachment | BasePart): void {
	const steam = new Instance("ParticleEmitter");
	steam.Texture = "rbxasset://textures/particles/smoke_main.dds";
	steam.Color = new ColorSequence(Color3.fromRGB(255, 225, 165), Color3.fromRGB(210, 210, 220));
	steam.Size = new NumberSequence([
		new NumberSequenceKeypoint(0, 0.35),
		new NumberSequenceKeypoint(0.4, 0.85),
		new NumberSequenceKeypoint(1, 1.15),
	]);
	steam.Transparency = new NumberSequence(0.35, 1);
	steam.LightEmission = 0.35;
	steam.Lifetime = new NumberRange(0.5, 0.9);
	steam.Rate = 7;
	steam.Speed = new NumberRange(1.5, 2.8);
	steam.SpreadAngle = new Vector2(22, 22);
	if (source.IsA("Attachment")) steam.EmissionDirection = Enum.NormalId.Front;
	steam.Parent = source;
	const embers = new Instance("ParticleEmitter");
	embers.Texture = "rbxasset://textures/particles/sparkles_main.dds";
	embers.Color = new ColorSequence(Color3.fromRGB(255, 210, 100), Color3.fromRGB(255, 110, 40));
	embers.Size = new NumberSequence(0.24, 0);
	embers.Transparency = new NumberSequence(0.1, 1);
	embers.LightEmission = 0.85;
	embers.Lifetime = new NumberRange(0.3, 0.55);
	embers.Rate = 5;
	embers.Speed = new NumberRange(2, 4);
	embers.SpreadAngle = new Vector2(25, 25);
	if (source.IsA("Attachment")) embers.EmissionDirection = Enum.NormalId.Front;
	embers.Parent = source;
}

function isFiniteNumber(value: unknown): value is number {
	return typeIs(value, "number") && math.abs(value) < math.huge;
}

/** Depth projected onto the torso's -Z axis after the model has been put into its fitting orientation. */
function shoulderModelDepth(model: Model): number {
	let back = -math.huge;
	let front = math.huge;
	for (const part of model.GetDescendants()) {
		if (!part.IsA("BasePart")) continue;
		const frame = part.CFrame;
		const size = part.Size;
		const halfDepth = (math.abs(frame.RightVector.Z) * size.X + math.abs(frame.UpVector.Z) * size.Y + math.abs(frame.LookVector.Z) * size.Z) / 2;
		back = math.max(back, frame.Position.Z + halfDepth);
		front = math.min(front, frame.Position.Z - halfDepth);
	}
	return back - front;
}

const SHOULDER_OFFSET_Y = 0.38;

/** The top of each upper arm in the torso's coordinates at rest. */
function shoulderAnchors(torso: BasePart): Map<number, Vector3> {
	const anchors = new Map<number, Vector3>();
	for (const side of ["Left", "Right"]) {
		const joint = torso.FindFirstChild(`${side}ShoulderRigAttachment`);
		if (!joint?.IsA("Attachment")) continue;
		const sign = math.sign(joint.Position.X);
		const arm = torso.Parent?.FindFirstChild(`${side}UpperArm`);
		const armJoint = arm?.FindFirstChild(joint.Name);
		const top = arm?.FindFirstChild(`${side}ShoulderAttachment`);
		if (arm?.IsA("BasePart") && armJoint?.IsA("Attachment")) {
			const armToTorso = joint.CFrame.mul(armJoint.CFrame.Inverse());
			anchors.set(sign, armToTorso.PointToWorldSpace(top?.IsA("Attachment") ? top.Position : new Vector3(0, arm.Size.Y / 2, 0)));
		} else {
			anchors.set(sign, joint.Position.add(new Vector3(sign * torso.Size.X * 0.2, torso.Size.Y * 0.12, 0)));
		}
	}
	return anchors;
}

function alignMeshShoulders(torso: BasePart, model: Model, depth: number, offsetY: number): boolean {
	const guards = new Map<number, { group: Model | BasePart; center: Vector3 }>();
	for (const group of model.GetChildren()) {
		let center: Vector3;
		if (group.IsA("BasePart")) center = group.Position;
		else if (group.IsA("Model") && group.FindFirstChildWhichIsA("BasePart", true) !== undefined) {
			const [box] = group.GetBoundingBox();
			center = box.Position;
		} else continue;
		center = torso.CFrame.PointToObjectSpace(center);
		const sign = math.sign(center.X);
		if (sign === 0 || guards.has(sign)) return false;
		guards.set(sign, { group, center });
	}
	if (guards.size() !== 2) return false;

	const anchors = shoulderAnchors(torso);
	const lift = depth * 0.12 + (offsetY - SHOULDER_OFFSET_Y) * torso.Size.Y;
	for (const [sign, { group, center }] of guards) {
		const anchor = anchors.get(sign) ?? new Vector3(sign * torso.Size.X * 0.7, torso.Size.Y * 0.48, 0);
		const x = anchor.X + sign * depth * 0.03;
		const y = anchor.Y + lift;
		// Move the entire guard in torso axes while keeping its authored depth.
		const translation = torso.CFrame.VectorToWorldSpace(new Vector3(x - center.X, y - center.Y, 0));
		group.PivotTo(new CFrame(translation).mul(group.GetPivot()));
	}
	return true;
}

/** One 3D model holds both guards, with the pivot between the shoulders. */
function addMeshShoulders(torso: BasePart, id: string, fit?: LookFitOverride): boolean {
	const template = findGearTemplate(id);
	if (template === undefined || !template.Archivable) return false;
	const depth = fit?.depth ?? template.GetAttribute("FitDepth") ?? 1.2;
	const offsetY = fit?.offsetY ?? template.GetAttribute("FitOffsetY") ?? SHOULDER_OFFSET_Y;
	const rotX = template.GetAttribute("FitRotX") ?? 0;
	if (!isFiniteNumber(depth) || depth <= 0 || !isFiniteNumber(offsetY) || !isFiniteNumber(rotX)) return false;
	const turn = CFrame.Angles(math.rad(rotX), 0, 0);
	const model = template.Clone();
	model.Name = `${PREFIX}MeshShoulders`;
	model.PivotTo(turn);
	const modelDepth = shoulderModelDepth(model);
	const fittedDepth = torso.Size.Z * depth;
	const scale = (model.GetScale() * fittedDepth) / modelDepth;
	if (!isFiniteNumber(modelDepth) || modelDepth <= 0 || !isFiniteNumber(scale) || scale <= 0
		|| !isFiniteNumber(offsetY * torso.Size.Y)) {
		model.Destroy();
		return false;
	}
	model.ScaleTo(scale);
	model.PivotTo(torso.CFrame.mul(turn));
	if (!alignMeshShoulders(torso, model, fittedDepth, offsetY)) {
		model.Destroy();
		return false;
	}
	if (id === "shoulder_lion") {
		const vent = model.FindFirstChild("SteamVent", true);
		if (vent?.IsA("Attachment") && vent.Parent?.IsA("BasePart")) addShoulderSteam(vent);
	} else if (id === "shoulder_dragon") {
		const primary = model.FindFirstChildWhichIsA("BasePart", true);
		if (primary !== undefined) {
			const embers = new Instance("ParticleEmitter");
			embers.Texture = "rbxasset://textures/particles/sparkles_main.dds";
			embers.Color = new ColorSequence(Color3.fromRGB(255, 230, 125), Color3.fromRGB(255, 140, 40));
			embers.Size = new NumberSequence(0.24, 0);
			embers.Transparency = new NumberSequence(0.15, 1);
			embers.LightEmission = 0.85;
			embers.Lifetime = new NumberRange(0.35, 0.65);
			embers.Rate = 4;
			embers.Speed = new NumberRange(0.8, 1.8);
			embers.SpreadAngle = new Vector2(45, 45);
			embers.Parent = primary;
		}
	}
	mountGearModel(torso, model);
	return true;
}

/** Shoulder guards from LookMeshes, with simple parts available when a template is missing or invalid. */
function addShoulders(torso: BasePart, id: string, fit?: LookFitOverride): void {
	if (addMeshShoulders(torso, id, fit)) return;
	const w = torso.Size.X;
	const h = torso.Size.Y;
	const d = torso.Size.Z;
	let metal = METAL_GOLD;
	if (id === "shoulder_leather") metal = METAL_LEATHER;
	else if (id === "shoulder_silver") metal = METAL_SILVER;
	const dragon = id === "shoulder_dragon";
	const leather = id === "shoulder_leather";
	const material = leather ? Enum.Material.Leather : Enum.Material.Metal;
	const trim = leather ? Color3.fromRGB(156, 108, 61) : dragon ? GOLD_TRIM : metal.Lerp(WHITE, 0.18);
	const anchors = shoulderAnchors(torso);
	for (const sign of [-1, 1]) {
		const origin = anchors.get(sign) ?? new Vector3(sign * w * 0.65, h * 0.45, 0);
		const shoulderFrame = new CFrame(origin).mul(CFrame.Angles(0, 0, -sign * 0.28));
		const cap = new Vector3(w * (dragon ? 0.48 : 0.40), h * 0.41, d * 0.93);
		const shoulder = addGear(torso, `ShoulderShell${sign}`, Enum.PartType.Ball, cap, shoulderFrame, metal);
		shoulder.Material = material;
		for (let row = 0; row < 2; row++) {
			const rim = shoulderFrame.mul(new CFrame(sign * w * (0.045 + row * 0.057), -h * (0.085 + row * 0.080), -d * 0.037));
			addGear(torso, `ShoulderLame${sign}_${row}`, Enum.PartType.Ball, new Vector3(w * (0.41 - row * 0.045), h * 0.15, d * (0.94 - row * 0.09)), rim, row === 0 ? trim : metal).Material = material;
		}
		const emblem = shoulderFrame.mul(new CFrame(sign * w * 0.02, 0, -d * 0.45));
		addGear(torso, `ShoulderBoss${sign}`, Enum.PartType.Ball, new Vector3(w * 0.14, h * 0.15, d * 0.18), emblem, trim).Material = Enum.Material.Metal;
		if (dragon) {
			const claw = shoulderFrame.mul(new CFrame(sign * w * 0.13, h * 0.14, -d * 0.12)).mul(CFrame.Angles(0.5, 0.3 * sign, -0.31 * sign));
			addGear(torso, `ShoulderClaw${sign}`, Enum.PartType.Wedge, new Vector3(w * 0.15, h * 0.35, d * 0.49), claw, GOLD_TRIM).Material = Enum.Material.Metal;
		}
		if (id === "shoulder_lion") {
			const muzzle = shoulderFrame.mul(new CFrame(0, -h * 0.024, -d * 0.49));
			const mouth = addGear(torso, `ShoulderLionMouth${sign}`, Enum.PartType.Ball, new Vector3(w * 0.21, h * 0.12, d * 0.21), muzzle, Color3.fromRGB(57, 39, 35));
			for (const cheekSide of [-1, 1]) {
				const eye = muzzle.mul(new CFrame(cheekSide * w * 0.083, h * 0.086, 0));
				addGear(torso, `ShoulderLionEye${sign}_${cheekSide}`, Enum.PartType.Ball, new Vector3(w * 0.077, h * 0.079, d * 0.19), eye, trim).Material = Enum.Material.Metal;
			}
			if (sign > 0) {
				const vent = new Instance("Attachment");
				vent.Position = new Vector3(0, 0, -d * 0.08);
				vent.Parent = mouth;
				addShoulderSteam(vent);
			}
		}
	}
}

/**
 * Cape hanging from the back of the torso: short ends at the waist, the others reach the calf. kind: short = brown,
 * long = red, gold = red with gold trim, dragon = gold cloth. flame adds a class-coloured fire along the bottom edge.
 */
function addCape(torso: BasePart, kind: string, main: Color3, flame: boolean): void {
	const s = torso.Size;
	const w = s.X;
	const h = s.Y;
	const d = s.Z;
	const short = kind === "short";
	const length = short ? h * 1.13 : h * 2.78;
	const top = h * 0.45;
	const dragon = kind === "dragon";
	const gilt = kind === "gold" || dragon;
	const cloth = short ? CAPE_BROWN : dragon ? CAPE_DRAGON : CAPE_RED;
	const shadow = cloth.Lerp(Color3.fromRGB(30, 23, 33), 0.42);
	const edge = gilt ? GOLD_TRIM : flame ? main.Lerp(GOLD_TRIM, 0.28) : cloth.Lerp(GOLD_TRIM, 0.38);
	const capeFrame = new CFrame(0, top - length / 2, d * 0.74 + length * 0.10).mul(CFrame.Angles(-0.18, 0, 0));
	const fabric = (name: string, shape: Enum.PartType, dimensions: Vector3, pose: CFrame, color: Color3) =>
		addGear(torso, name, shape, dimensions, capeFrame.mul(pose), color).Material = Enum.Material.Fabric;
	fabric("CapeCentre", Enum.PartType.Block, new Vector3(w * 0.47, length, d * 0.060), CFrame.identity, cloth);
	if (gilt) {
		const collar = addGear(torso, "CapeCollar", Enum.PartType.Block, new Vector3(w * 0.72, h * 0.13, d * 0.16), capeFrame.mul(new CFrame(0, length * 0.48, -d * 0.02)), edge);
		collar.Material = Enum.Material.Metal;
		collar.Reflectance = 0.24;
	}
	for (const side of [-1, 1]) {
		const clasp = new CFrame(side * w * 0.19, length * 0.47, -d * 0.038);
		const claspPart = addGear(torso, `CapeClasp${side}`, Enum.PartType.Ball, new Vector3(w * 0.16, h * 0.17, d * 0.21), capeFrame.mul(clasp), edge);
		claspPart.Material = gilt ? Enum.Material.Metal : Enum.Material.Fabric;
		if (gilt) {
			claspPart.Reflectance = 0.24;
			const gem = addGear(torso, `CapeClaspGem${side}`, Enum.PartType.Ball, new Vector3(w * 0.08, h * 0.09, d * 0.12), capeFrame.mul(clasp).mul(new CFrame(0, 0, d * 0.07)), dragon ? Color3.fromRGB(255, 160, 45) : main);
			gem.Material = Enum.Material.Neon;
		}
		const fold = new CFrame(side * w * (short ? 0.29 : 0.35), h * 0.06, -d * 0.045)
			.mul(CFrame.Angles(0, -side * 0.18, side * (short ? 0.12 : 0.093)));
		fabric(`CapeFold${side}`, Enum.PartType.Block, new Vector3(w * 0.27, length * 0.94, d * 0.06), fold, shadow);
		fabric(`CapePiping${side}`, Enum.PartType.Block, new Vector3(w * 0.039, length * 0.94, d * 0.066), fold.mul(new CFrame(side * w * 0.106, 0, d * 0.017)), edge);
		fabric(`CapeHem${side}`, Enum.PartType.Block, new Vector3(w * 0.27, h * 0.066, d * 0.071), fold.mul(new CFrame(0, -length * 0.43, d * 0.019)), edge);
	}
	fabric("CapeHemCentre", Enum.PartType.Block, new Vector3(w * 0.47, h * 0.071, d * 0.073), new CFrame(0, -length * 0.462, d * 0.019), edge);
	const emblem = new CFrame(0, length * 0.17, d * 0.045);
	const pattern: ArmorOrnament = dragon ? "dragon" : gilt ? "phoenix" : flame ? "cloud" : "thunder";
	const embroidery = addGear(torso, "CapeEmbroidery", Enum.PartType.Block,
		new Vector3(w * (gilt ? 0.58 : 0.34), h * (gilt ? 0.86 : 0.45), 0.01),
		capeFrame.mul(emblem), WHITE);
	embroidery.Transparency = 1;
	addArmorOrnament(embroidery, Enum.NormalId.Back, pattern);
	if (flame || dragon) {
		// An invisible anchor on the bottom edge carries the fire and ember emitters.
		const anchor = addGear(torso, "CapeFlame", Enum.PartType.Block, new Vector3(w * 0.85, h * 0.1, d * 0.1), capeFrame.mul(new CFrame(0, -length / 2, 0)), main);
		anchor.Transparency = 1;
		const fire = new Instance("ParticleEmitter");
		fire.Texture = "rbxasset://textures/particles/fire_main.dds";
		fire.Color = new ColorSequence(dragon ? GOLD_TRIM : main, dragon ? Color3.fromRGB(255, 110, 40) : main.Lerp(GOLD_TRIM, 0.45));
		fire.Size = new NumberSequence([
			new NumberSequenceKeypoint(0, 0.35),
			new NumberSequenceKeypoint(0.35, 0.85),
			new NumberSequenceKeypoint(1, 0.1),
		]);
		fire.Transparency = new NumberSequence(0.15, 1);
		fire.Lifetime = new NumberRange(0.45, 0.8);
		fire.Rate = dragon ? 15 : 12;
		fire.Speed = new NumberRange(0.8, 2.0);
		fire.SpreadAngle = new Vector2(25, 25);
		fire.LightEmission = 0.55;
		fire.EmissionDirection = Enum.NormalId.Bottom;
		fire.Parent = anchor;
	}
}

/** The single pennant, paired command flags and four ceremonial flags have different profiles. */
function addFlags(torso: BasePart, count: number, main: Color3): void {
	const xs = FLAG_X[count];
	if (xs === undefined) return;
	const s = torso.Size;
	const w = s.X;
	const h = s.Y;
	const d = s.Z;
	const backZ = d * 0.5 + d * 0.2;
	for (let i = 0; i < xs.size(); i++) {
		const x = xs[i] * w;
		const side = xs[i] < 0 ? -1 : 1;
		const spread = count === 4 ? 0.18 + math.abs(xs[i]) * 0.85 : count === 2 ? 0.28 : 0.22;
		const elevation = count === 4 && math.abs(xs[i]) < 0.2 ? 0.58 : 0.39;
		const pole = new CFrame(x, h * elevation, backZ).mul(CFrame.Angles(0, 0, -side * spread));
		const shaft = pole.mul(CFrame.Angles(0, 0, math.pi / 2));
		addGear(torso, `FlagPole${i}`, Enum.PartType.Cylinder, new Vector3(h * 1.91, w * 0.053, d * 0.053), shaft, FLAG_POLE).Material = Enum.Material.Wood;
		const top = pole.mul(new CFrame(0, h * 0.961, 0));
		const finial = addGear(torso, `FlagFinial${i}`, Enum.PartType.Ball, new Vector3(w * 0.11, h * 0.14, d * 0.10), top, GOLD_TRIM);
		finial.Material = Enum.Material.Metal;
		finial.Reflectance = 0.28;
		const spear = addGear(torso, `FlagSpear${i}`, Enum.PartType.Wedge, new Vector3(w * 0.07, h * 0.24, d * 0.08), top.mul(new CFrame(0, h * 0.14, 0)), GOLD_TRIM);
		spear.Material = Enum.Material.Metal;
		spear.Reflectance = 0.32;
		const width = w * (count === 4 ? 0.50 : 0.56);
		const tall = h * (count === 2 ? 0.53 : 0.40);
		const flag = pole.mul(new CFrame(side * width / 2, h * 0.70, 0));
		const seam = main.Lerp(GOLD_TRIM, count === 4 ? 0.73 : 0.46);
		const field = main.Lerp(Color3.fromRGB(40, 33, 37), 0.22);
		const body = count === 2 ? flag : flag.mul(CFrame.Angles(0, side * math.pi / 2, 0));
		const shape = count === 2 ? Enum.PartType.Block : Enum.PartType.Wedge;
		const outer = count === 2 ? new Vector3(width, tall, d * 0.046) : new Vector3(d * 0.046, tall, width);
		addGear(torso, `FlagEdge${i}`, shape, outer, body, seam).Material = Enum.Material.Fabric;
		const inset = count === 2 ? new Vector3(width * 0.85, tall * 0.77, d * 0.053) : new Vector3(d * 0.053, tall * 0.77, width * 0.85);
		addGear(torso, `Flag${i}`, shape, inset, body.mul(new CFrame(0, -tall * 0.025, count === 2 ? 0 : width * 0.035)), field).Material = Enum.Material.Fabric;
		if (count === 2) {
			const badge = flag.mul(CFrame.Angles(0, 0, math.pi / 4));
			addGear(torso, `FlagBadge${i}`, Enum.PartType.Block, new Vector3(width * 0.23, tall * 0.26, d * 0.061), badge, seam).Material = Enum.Material.Fabric;
		} else if (count === 4) {
			const gem = addGear(torso, `FlagGem${i}`, Enum.PartType.Ball, new Vector3(d * 0.08, tall * 0.22, width * 0.22), body, main.Lerp(GOLD_TRIM, 0.5));
			gem.Material = Enum.Material.Neon;
		}
	}
}

/** Swept phoenix plumes and cloud pendants, layered around the center of the back. */
function addWings(torso: BasePart, isGold: boolean): void {
	const size = torso.Size;
	const rootColor = isGold ? Color3.fromRGB(111, 58, 36) : Color3.fromRGB(40, 66, 91);
	const edge = isGold ? GOLD_TRIM : Color3.fromRGB(124, 169, 187);
	const bright = isGold ? Color3.fromRGB(249, 170, 71) : Color3.fromRGB(133, 213, 227);
	const dark = isGold ? Color3.fromRGB(101, 34, 35) : Color3.fromRGB(41, 81, 105);
	const mount = (
		name: string, shape: Enum.PartType, color: Color3, material: Enum.Material, position: Vector3, dimensions: Vector3, rotation = CFrame.identity,
	) => {
		const part = addGear(torso, name, shape, dimensions, new CFrame(position).mul(rotation), color);
		part.Material = material;
		if (material === Enum.Material.Metal) part.Reflectance = 0.16;
		return part;
	};
	const oval = Enum.PartType.Ball;
	const fabric = Enum.Material.Fabric;
	const metal = Enum.Material.Metal;
	const neon = Enum.Material.Neon;
	const at = (x: number, y: number, z: number) => new Vector3(x, y, z).mul(size);
	const spine = mount("WingMount", oval, rootColor, metal, at(0, 0.13, 0.73), at(0.38, 0.52, 0.25));
	mount("WingMountJewel", oval, bright, neon, at(0, 0.19, 0.877), at(0.095, 0.127, 0.063));
	for (const side of [-1, 1]) {
		for (let feather = 0; feather < 5; feather++) {
			// Stacked, splayed feathers are offset in depth so the side view retains the silhouette.
			const start = at(side * (0.29 + feather * 0.045), 0.42 - feather * 0.095, 0.82 + feather * 0.081);
			const tip = at(side * (0.78 + feather * 0.136), 1.39 - feather * 0.371, 1.28 + feather * 0.124);
			const delta = tip.sub(start);
			const basis = CFrame.lookAt(Vector3.zero, delta).mul(CFrame.Angles(math.pi / 2, 0, 0));
			const middle = start.Lerp(tip, 0.5);
			const primaryColor = dark.Lerp(edge, 0.57 + feather * 0.05);
			mount(`PhoenixPrimary${side}_${feather}`, oval, primaryColor, metal,
				middle, new Vector3(size.X * 0.145, delta.Magnitude, size.Z * 0.13), basis);
			mount(`PhoenixSpine${side}_${feather}`, oval, bright.Lerp(edge, 0.42), neon,
				start.Lerp(tip, 0.56).add(at(0, 0, 0.068)), new Vector3(size.X * 0.026, delta.Magnitude * 0.68, size.Z * 0.038), basis);
			mount(`PhoenixCover${side}_${feather}`, oval, edge.Lerp(rootColor, feather * 0.08), metal,
				start.Lerp(tip, 0.21).add(at(0, 0, 0.085)), new Vector3(size.X * 0.155, delta.Magnitude * 0.49, size.Z * 0.16), basis);
		}
		const hook = new CFrame(at(side * 0.245, 0.145, 0.931)).mul(CFrame.Angles(0, 0, -side * 0.54));
		mount(`PhoenixCloud${side}`, oval, edge, metal, hook.Position, at(0.27, 0.22, 0.091), hook.Rotation);
		mount(`PhoenixCloudInlay${side}`, oval, rootColor, metal, hook.Position.add(at(side * 0.026, 0.024, 0.039)), at(0.155, 0.113, 0.065), hook.Rotation);
		mount(`PhoenixCloudCurl${side}`, oval, edge, metal, hook.Position.add(at(side * 0.038, 0.029, 0.067)), at(0.08, 0.065, 0.037), hook.Rotation);
		const tasselTilt = CFrame.Angles(-0.21, 0, side * 0.14);
		mount(`WingTasselCord${side}`, oval, edge, fabric, at(side * 0.155, -0.123, 0.865), at(0.033, 0.289, 0.047), tasselTilt);
		mount(`WingTassel${side}`, oval, isGold ? PLUME_RED : edge, fabric, at(side * 0.172, -0.294, 0.883), at(0.102, 0.218, 0.105), tasselTilt);
	}
	const motes = new Instance("ParticleEmitter");
	motes.Texture = "rbxasset://textures/particles/sparkles_main.dds";
	motes.Color = new ColorSequence(bright, edge);
	motes.Size = new NumberSequence(0.22, 0);
	motes.Transparency = new NumberSequence(0.2, 1);
	motes.LightEmission = 0.7;
	motes.Lifetime = new NumberRange(0.5, 0.9);
	motes.Rate = 5;
	motes.Speed = new NumberRange(0.8, 1.6);
	motes.SpreadAngle = new Vector2(45, 45);
	motes.Parent = spine;
}

/** Puts the look's gear on a lord model (R15 rig: Head and UpperTorso must exist). Empty slots and "none" add nothing. */
export function applyLook(model: Model, look: LookMap, lordClass: LordClass, fit?: LookFitOverride): void {
	clearGear(model);
	const head = model.FindFirstChild("Head") as BasePart | undefined;
	const torso = model.FindFirstChild("UpperTorso") as BasePart | undefined;
	if (head === undefined || torso === undefined) return;
	const main = CLASS_MAIN[lordClass];

	const helmet = wornIn(look, "helmet");
	if (helmet !== undefined) addHelmet(head, helmet, main, fit?.id === helmet ? fit : undefined);
	const chest = wornIn(look, "chest");
	if (chest !== undefined) addChest(torso, chest, main, fit?.id === chest ? fit : undefined);
	const shoulder = wornIn(look, "shoulder");
	if (shoulder !== undefined) addShoulders(torso, shoulder, fit?.id === shoulder ? fit : undefined);
	const cape = wornIn(look, "cape");
	if (cape === "cape_brown") addCape(torso, "short", main, false);
	else if (cape === "cape_red") addCape(torso, "long", main, false);
	else if (cape === "cape_flame") addCape(torso, "long", main, true);
	else if (cape === "cape_gold") addCape(torso, "gold", main, false);
	else if (cape === "cape_dragon") addCape(torso, "dragon", main, false);
	const back = wornIn(look, "back");
	if (back === "back_pennant") addFlags(torso, 1, main);
	else if (back === "back_flags2") addFlags(torso, 2, main);
	else if (back === "back_flags4") addFlags(torso, 4, main);
	else if (back === "back_wings_aura") addWings(torso, false);
	else if (back === "back_wings_gold") addWings(torso, true);
}
