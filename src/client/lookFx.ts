// Lord look effects (R3b-3, 外觀特效): the beast (floating art sprite), the orbit (two
// swords, the halo), the foot effects (dust, sparks, trails, the vortex disc) and the kickoff entrance and goal effects.
// Client only, visual only. Every part is named "LookFx_…", anchored, massless and non-colliding, lives under the lord's
// avatar model (so a model removal clears it) and is placed by CFrame every frame (no welds). Only the local player's own
// lord (full) gets the particles, trails and the entrance / goal effects; other lords get the beast and the orbit only.
// The local gold dragon uses volumetric geometry. Other beasts, the halo, vortex and scale trail reuse art from ART4.
import type { LordClass } from "shared/combat/data";
import { SLOTS, type LookMap } from "shared/cosmetics";
import * as fx from "./fx";
import { ART4 } from "./artIds";

const Debris = game.GetService("Debris");
const Players = game.GetService("Players");
const ReplicatedStorage = game.GetService("ReplicatedStorage");

const PREFIX = "LookFx_";
const SMOKE_TEXTURE = "rbxasset://textures/particles/smoke_main.dds";
const FIRE_TEXTURE = "rbxasset://textures/particles/fire_main.dds";
const FIRE_RIBBON_TEXTURE = "rbxassetid://133611931002938";
const SPARKLE_TEXTURE = "rbxasset://textures/particles/sparkles_main.dds";

/** Foot speed (studs/s) above which the foot effects (dust, sparks, trails) run. */
const MOVE_SPEED = 2.5;
/** Beast: height above the head top, bob amplitude (studs), bob rate (rad/s), and the back offset from the lord. */
const BEAST_UP = 2.2;
const BEAST_BOB = 0.5;
const BEAST_BOB_RATE = 1.6;
const BEAST_BACK = 2.6;
const BEAST_TRANSPARENCY = 0.22;
/** Big-roar swell: the beast grows to BEAST_BIG times its size and back within BEAST_BIG_DUR seconds. */
const BEAST_BIG = 1.4;
const BEAST_BIG_DUR = 0.6;
/** Art size reference: the studs of a sprite are given for this lord height and scale with height / REF_HEIGHT. */
const REF_HEIGHT = 8.8;
/** Beast art side (studs at REF_HEIGHT). Halo and vortex disc diameters (studs at REF_HEIGHT). */
const BEAST_SIZE = 5.5;
const HALO_SIZE = 3.4;
const VORTEX_SIZE = 6.5;
/** Orbit: sword radius (studs), spin rate (rad/s), halo spin (rad/s), vortex disc spin (rad/s). */
const ORBIT_R = 2.8;
const ORBIT_SPIN = 2.5;
const HALO_SPIN = 1.2;
const VORTEX_SPIN = 2.0;
/** Entrance flags: count, pole height, rise / hold / sink times (s). */
const FLAG_X = [-6.5, -3.9, -1.3, 1.3, 3.9, 6.5];
const FLAG_POLE = 8;
const FLAG_RISE = 0.4;
const FLAG_HOLD_END = 1.5;
const FLAG_SINK = 0.4;
/** Entrance banner: shown for this many seconds (the fade takes the last 40%). */
const BANNER_DUR = 2;
/** Goal emblem duration (s) and goal dragon flight time (s). */
const EMBLEM_DUR = 2;
const DRAGON_DUR = 2;

const GOLD = Color3.fromRGB(255, 210, 90);
const WHITE = Color3.fromRGB(255, 255, 255);
const BLACK = Color3.fromRGB(0, 0, 0);
/** Class colour of the glow effects (猛將紅、軍師綠、鐵壁藍). */
const CLASS_GLOW: Record<LordClass, Color3> = {
	mengjiang: Color3.fromRGB(230, 60, 50),
	junshi: Color3.fromRGB(70, 220, 110),
	tiebi: Color3.fromRGB(70, 130, 255),
};
const BEASTS = ["beast_chihu", "beast_qingluan", "beast_xuangui", "beast_jinlong"];

/** A beast sprite: place() puts it for this frame (foot, lord facing, time, swell scale). */
interface BeastRig {
	place: (foot: Vector3, facing: Vector3, t: number, scale: number) => void;
}

interface Sword {
	blade: Part;
	edge: Part;
	guard: Part;
	grip: Part;
	gem: Part;
}

function v3(x: number, y: number, z: number): Vector3 {
	return new Vector3(x, y, z);
}

function makePart(parent: Instance, name: string, shape: Enum.PartType, size: Vector3, colour: Color3, neon: boolean, transparency: number): Part {
	const p = new Instance("Part");
	p.Name = `${PREFIX}${name}`;
	p.Shape = shape;
	p.Anchored = true;
	p.CanCollide = false;
	p.CanQuery = false;
	p.CanTouch = false;
	p.CastShadow = false;
	p.Massless = true;
	p.Size = size;
	p.Color = colour;
	p.Material = neon ? Enum.Material.Neon : Enum.Material.SmoothPlastic;
	p.Transparency = transparency;
	p.Parent = parent;
	return p;
}

/** Where the beast hovers this frame: above and behind the lord, facing the way he faces, with a slow bob and turn. */
function beastRoot(foot: Vector3, facing: Vector3, height: number, t: number): CFrame {
	const bob = math.sin(t * BEAST_BOB_RATE) * BEAST_BOB;
	const centre = v3(foot.X - facing.X * BEAST_BACK, foot.Y + height + BEAST_UP + bob, foot.Z - facing.Z * BEAST_BACK);
	const ahead = v3(centre.X + facing.X, centre.Y, centre.Z + facing.Z);
	return CFrame.lookAt(centre, ahead).mul(CFrame.Angles(0, math.sin(t * 0.5) * 0.25, 0));
}

/** Pixels per stud at a world point, from the camera's vertical FOV, so a sprite keeps its world size on screen. */
function pixelsPerStud(at: Vector3): number {
	const cam = game.Workspace.CurrentCamera;
	if (cam === undefined) return 40;
	const dist = math.max(0.1, cam.CFrame.Position.sub(at).Magnitude);
	return cam.ViewportSize.Y / (2 * dist * math.tan(math.rad(cam.FieldOfView) / 2));
}

/** A transparent image label that fills its parent (a BillboardGui or SurfaceGui). */
function artLabel(parent: Instance, image: string, transparency: number): ImageLabel {
	const label = new Instance("ImageLabel");
	label.Name = `${PREFIX}Art`;
	label.BackgroundTransparency = 1;
	label.Size = UDim2.fromScale(1, 1);
	label.Image = image;
	label.ImageTransparency = transparency;
	label.ScaleType = Enum.ScaleType.Fit;
	label.Parent = parent;
	return label;
}

/** A flat art plate: a transparent Part with one SurfaceGui per listed face, each showing the art. */
function artPlate(model: Model, name: string, image: string, size: Vector3, faces: Enum.NormalId[], transparency: number): Part {
	const part = makePart(model, name, Enum.PartType.Block, size, WHITE, false, 1);
	for (const face of faces) {
		const gui = new Instance("SurfaceGui");
		gui.Name = `${PREFIX}${name}Gui`;
		gui.Face = face;
		gui.AlwaysOnTop = false;
		gui.LightInfluence = 0;
		gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
		gui.PixelsPerStud = 100;
		gui.Parent = part;
		artLabel(gui, image, transparency);
	}
	return part;
}

/**
 * A beast sprite: a transparent anchor under the model with a BillboardGui that always faces the camera. Its pixel size is
 * the art's world size (BEAST_SIZE scaled to the lord's height, times the swell) converted at the anchor's distance.
 */
function shockwaveRing(model: Model, at: Vector3, color: Color3, startR: number, endR: number, dur: number): void {
	const ring = makePart(model, "Shockwave", Enum.PartType.Cylinder, v3(0.18, startR * 2, startR * 2), color, true, 0.2);
	ring.CFrame = new CFrame(at.X, at.Y + 0.15, at.Z).mul(CFrame.Angles(0, 0, math.pi / 2));
	Debris.AddItem(ring, dur + 0.2);
	fx.spawn(() =>
		fx.run(dur, (a) => {
			const e = fx.easeOut(a);
			const d = (startR + (endR - startR) * e) * 2;
			ring.Size = v3(0.18 * (1 - a * 0.6), d, d);
			ring.Transparency = 0.2 + 0.8 * a;
		}),
	);
}

function beastRig(model: Model, image: string, glow: Color3, height: number): BeastRig {
	const size = (BEAST_SIZE * height) / REF_HEIGHT;
	const anchor = makePart(model, "Beast", Enum.PartType.Block, v3(0.2, 0.2, 0.2), glow, false, 1);
	const light = new Instance("PointLight");
	light.Color = glow;
	light.Range = 8;
	light.Brightness = 0.65;
	light.Parent = anchor;
	const aura = new Instance("ParticleEmitter");
	aura.Name = `${PREFIX}BeastAura`;
	aura.Texture = SPARKLE_TEXTURE;
	aura.Color = new ColorSequence(WHITE, glow);
	aura.Size = new NumberSequence(0.32, 0);
	aura.Transparency = new NumberSequence(0.15, 1);
	aura.LightEmission = 0.85;
	aura.Lifetime = new NumberRange(0.45, 0.85);
	aura.Rate = 7;
	aura.Speed = new NumberRange(1, 2.2);
	aura.SpreadAngle = new Vector2(180, 180);
	aura.Parent = anchor;
	const gui = new Instance("BillboardGui");
	gui.Name = `${PREFIX}BeastGui`;
	gui.Adornee = anchor;
	gui.AlwaysOnTop = false;
	gui.LightInfluence = 0;
	gui.Parent = anchor;
	artLabel(gui, image, BEAST_TRANSPARENCY);
	return {
		place: (foot, facing, t, scale) => {
			const root = beastRoot(foot, facing, height, t);
			const px = size * scale * pixelsPerStud(root.Position);
			anchor.CFrame = root;
			gui.Size = UDim2.fromOffset(px, px);
		},
	};
}

/**
 * Builds the beast of a beast part id (beast_chihu / beast_qingluan / beast_xuangui / beast_jinlong) as its ART4 sprite.
 * Each beast hovers above and behind the lord with the same bob and swell.
 */
function buildBeast(model: Model, id: string, height: number, full: boolean): BeastRig | undefined {
	if (id === "beast_chihu") return beastRig(model, ART4.beast_chihu, Color3.fromRGB(255, 60, 50), height);
	if (id === "beast_qingluan") return beastRig(model, ART4.beast_qingluan, Color3.fromRGB(80, 255, 120), height);
	if (id === "beast_xuangui") return beastRig(model, ART4.beast_xuangui, Color3.fromRGB(60, 140, 255), height);
	if (id === "beast_jinlong") {
		if (!full) return beastRig(model, ART4.beast_jinlong, GOLD, height);
		const dragon = dragonShape(model);
		return {
			place: (foot, facing, t, swell) => {
				const size = height / REF_HEIGHT * swell;
				const root = beastRoot(foot, facing, height, t);
				dragon((u) => root.PointToWorldSpace(v3(math.sin(u * 5 - t * 2) * size, math.sin(u * 6 - t * 2) * 0.45 * size, (u * 4 - 1.5) * size)), size, 0.12);
			},
		};
	}
	return undefined;
}

/** Warning banner for the entrance: a big gold line at the top of the screen that fades out. Local player only. */
function showBanner(text: string): void {
	const playerGui = Players.LocalPlayer.FindFirstChild("PlayerGui");
	if (playerGui === undefined) return;
	const gui = new Instance("ScreenGui");
	gui.Name = "LookFxBanner";
	gui.IgnoreGuiInset = true;
	gui.ResetOnSpawn = false;
	gui.DisplayOrder = 55;
	gui.Parent = playerGui;
	const label = new Instance("TextLabel");
	label.Name = "Banner";
	label.AnchorPoint = new Vector2(0.5, 0.5);
	label.Position = UDim2.fromScale(0.5, 0.22);
	label.Size = UDim2.fromScale(0.9, 0.1);
	label.BackgroundTransparency = 1;
	label.Font = Enum.Font.GothamBlack;
	label.TextScaled = true;
	label.TextColor3 = GOLD;
	label.TextStrokeColor3 = BLACK;
	label.TextStrokeTransparency = 0;
	label.Text = text;
	label.Parent = gui;
	Debris.AddItem(gui, BANNER_DUR + 1);
	fx.spawn(() =>
		fx.run(BANNER_DUR, (a) => {
			const k = a < 0.6 ? 0 : (a - 0.6) / 0.4;
			label.TextTransparency = k;
			label.TextStrokeTransparency = k;
		}),
	);
}

function dustEmitter(host: Part): ParticleEmitter {
	const e = new Instance("ParticleEmitter");
	e.Name = `${PREFIX}Dust`;
	e.Texture = SMOKE_TEXTURE;
	e.Color = new ColorSequence(Color3.fromRGB(150, 140, 125));
	e.Size = new NumberSequence(0.65, 1.65);
	e.Transparency = new NumberSequence(0.58, 1);
	e.Lifetime = new NumberRange(0.32, 0.52);
	e.Rate = 10;
	e.Speed = new NumberRange(0.5, 1.5);
	e.SpreadAngle = new Vector2(60, 60);
	e.EmissionDirection = Enum.NormalId.Top;
	e.Enabled = false;
	e.Parent = host;
	return e;
}

function sparkEmitter(host: Part, name: string, colour: Color3, size: number, speed: NumberRange, lifetime: NumberRange): ParticleEmitter {
	const e = new Instance("ParticleEmitter");
	e.Name = `${PREFIX}${name}`;
	e.Texture = SPARKLE_TEXTURE;
	e.Color = new ColorSequence(colour);
	e.Size = new NumberSequence(size, size * 0.15);
	e.Transparency = new NumberSequence(0.12, 1);
	e.LightEmission = 0.55;
	e.Lifetime = lifetime;
	e.Rate = 12;
	e.Speed = speed;
	e.SpreadAngle = new Vector2(50, 50);
	e.EmissionDirection = Enum.NormalId.Top;
	e.Enabled = false;
	e.Parent = host;
	return e;
}

function flameEmitter(host: Part, color: Color3, tip: Color3, size: number): ParticleEmitter {
	const flame = sparkEmitter(host, "Flame", color, size, new NumberRange(2, 4), new NumberRange(0.3, 0.55));
	flame.Texture = FIRE_TEXTURE;
	flame.Color = new ColorSequence(color, tip);
	flame.Size = new NumberSequence([
		new NumberSequenceKeypoint(0, size * 0.4),
		new NumberSequenceKeypoint(0.3, size),
		new NumberSequenceKeypoint(1, size * 0.15),
	]);
	flame.LightEmission = 0.38;
	flame.Rate = 0;
	return flame;
}

/** An anchored burst with a local forward axis so it can follow the direction of a play. */
function flameBurst(model: Model, at: Vector3, direction: Vector3, color: Color3, tip: Color3, size: number, count: number): void {
	const host = makePart(model, "FireHost", Enum.PartType.Block, v3(0.15, 0.15, 0.15), BLACK, false, 1);
	host.CFrame = CFrame.lookAt(at, at.add(direction));
	const flame = flameEmitter(host, color, tip, size);
	flame.EmissionDirection = Enum.NormalId.Front;
	flame.SpreadAngle = new Vector2(29, 29);
	flame.Speed = new NumberRange(7, 15);
	flame.Emit(count);
	const embers = sparkEmitter(host, "BurstEmbers", tip, 0.34, new NumberRange(8, 17), new NumberRange(0.3, 0.6));
	embers.EmissionDirection = Enum.NormalId.Front;
	embers.Emit(count);
	Debris.AddItem(host, 0.8);
}

function fireRing(model: Model, foot: Vector3, color: Color3, tip: Color3, radius: number): void {
	for (let i = 0; i < 6; i++) {
		const a = i * math.pi / 3;
		const radial = v3(math.cos(a), 0, math.sin(a));
		flameBurst(model, foot.add(radial.mul(radius)).add(v3(0, 0.35, 0)), radial.add(v3(0, 0.55, 0)), color, tip, 1.2, 4);
	}
}

/** Draw a ring or a tapered, painted flame along a short sequence of cubic curves. */
function fireRibbon(model: Model, name: string, color: Color3, tip: Color3, sections: number, taper: boolean) {
	const host = makePart(model, name, Enum.PartType.Block, v3(0.1, 0.1, 0.1), BLACK, false, 1);
	const segments = taper ? math.min(sections, 3) : sections;
	const points: Attachment[] = [];
	const beams: Beam[] = [];
	for (let i = 0; i <= segments; i++) {
		const point = new Instance("Attachment");
		point.Parent = host;
		points.push(point);
	}
	for (let i = 0; i < segments; i++) {
		const beam = new Instance("Beam");
		beam.FaceCamera = true;
		beam.Segments = taper ? 10 : 5;
		const colors = taper ? [tip.Lerp(color, i / segments), tip.Lerp(color, (i + 1) / segments)] : [color, tip];
		beam.Color = new ColorSequence(colors[0], colors[1]);
		beam.LightEmission = taper ? 0.57 : 0.35;
		beam.LightInfluence = 0;
		if (taper) {
			beam.Texture = FIRE_RIBBON_TEXTURE;
			beam.TextureMode = Enum.TextureMode.Stretch;
			beam.TextureLength = 1;
			beam.TextureSpeed = 0;
		}
		beam.Attachment0 = points[i];
		beam.Attachment1 = points[i + 1];
		beam.Enabled = false;
		beam.Parent = host;
		beams.push(beam);
	}
	return (path: (u: number) => Vector3, width: number, fade: number): void => {
		const origin = path(0);
		host.Position = origin;
		for (let i = 0; i <= segments; i++) {
			const u = i / segments;
			const position = path(u).sub(origin);
			const tangent = path(u + 0.002).sub(path(u - 0.002));
			const axis = tangent.Magnitude > 0.0001 ? tangent.Unit : v3(1, 0, 0);
			const up = math.abs(axis.Y) < 0.9 ? v3(0, 1, 0) : v3(0, 0, 1);
			const back = axis.Cross(up).Unit;
			points[i].CFrame = CFrame.fromMatrix(position, axis, back.Cross(axis), back);
		}
		const transparency = new NumberSequence(math.clamp(fade, 0, 1));
		for (let i = 0; i < segments; i++) {
			const beam = beams[i];
			const length = points[i + 1].Position.sub(points[i].Position).Magnitude;
			beam.CurveSize0 = length * 0.35;
			beam.CurveSize1 = length * 0.35;
			beam.Width0 = taper ? width * (1 - 0.98 * i / segments) : width;
			beam.Width1 = taper ? width * (1 - 0.98 * (i + 1) / segments) : width;
			beam.Transparency = transparency;
			beam.Enabled = fade < 1;
		}
	};
}

function ribbonRing(
	place: ReturnType<typeof fireRibbon>, center: Vector3, radius: number,
	angle: number, width: number, fade: number, cloud: number,
): void {
	place((u) => {
		const a = angle + u * math.pi * 2;
		const r = radius + math.cos(u * math.pi * 8) * cloud;
		return center.add(v3(math.cos(a) * r, math.sin(u * math.pi * 8) * cloud * 0.35, math.sin(a) * r));
	}, width, fade);
}

function fireScene(model: Model, name: string): Model {
	const fullName = PREFIX + name;
	model.FindFirstChild(fullName)?.Destroy();
	const scene = new Instance("Model");
	scene.Name = fullName;
	scene.Parent = model;
	return scene;
}

function playFireScene(scene: Model, owner: Model, duration: number, frame: (a: number) => void): void {
	fx.spawn(() => {
		fx.guard(() => fx.run(duration, (a) => {
			if (scene.Parent === owner && owner.IsDescendantOf(game.Workspace)) frame(a);
		}));
		scene.Destroy();
	});
}

/** Reuse one dragon shoulder guard as the dragon's head, keeping its model-space orientation and texture. */
function dragonHeadMesh(model: Model, lifetime?: number): ((base: CFrame, scale: number, fade: number) => void) | undefined {
	const template = ReplicatedStorage.FindFirstChild("LookMeshes")?.FindFirstChild("shoulder_dragon");
	if (template === undefined || !template.IsA("Model")) return undefined;
	const source = template.FindFirstChildWhichIsA("MeshPart", true);
	if (source === undefined || !source.Archivable) return undefined;
	const rotation = template.GetAttribute("FitRotX");
	const fit = typeIs(rotation, "number") ? CFrame.Angles(math.rad(rotation), 0, 0) : new CFrame();
	const localRotation = fit.mul(template.GetPivot().ToObjectSpace(source.CFrame).Rotation);
	const mesh = source.Clone();
	for (const child of mesh.GetChildren()) {
		if (!child.IsA("SurfaceAppearance") && !child.IsA("Decal") && !child.IsA("Texture")) child.Destroy();
	}
	mesh.Name = `${PREFIX}DragonMeshHead`;
	mesh.Anchored = true;
	mesh.CanCollide = false;
	mesh.CanQuery = false;
	mesh.CanTouch = false;
	mesh.Massless = true;
	mesh.CastShadow = false;
	mesh.Transparency = 1;
	mesh.Parent = model;
	const size = source.Size.mul(1.55 / math.max(source.Size.X, source.Size.Y, source.Size.Z));
	if (lifetime !== undefined) Debris.AddItem(mesh, lifetime);
	return (base, scale, fade) => {
		mesh.CFrame = base.mul(localRotation);
		mesh.Size = size.mul(scale);
		mesh.Transparency = fade;
	};
}

/** Gold dragon volume uses shaded parts, shared by the hovering beast and the goal flight. */
function dragonShape(model: Model, lifetime?: number): (path: (lag: number) => Vector3, scale: number, fade: number) => void {
	const bronze = Color3.fromRGB(156, 72, 31);
	const gold = Color3.fromRGB(217, 149, 56);
	const pieces: Part[] = [];
	const piece = (name: string, shape: Enum.PartType, color: Color3, glow = false): Part => {
		const part = makePart(model, name, shape, v3(0.2, 0.2, 0.2), color, glow, 1);
		pieces.push(part);
		if (lifetime !== undefined) Debris.AddItem(part, lifetime);
		return part;
	};
	const placeHead = dragonHeadMesh(model, lifetime) ?? (() => {
		const head = piece("DragonHead", Enum.PartType.Ball, gold);
		const muzzle = piece("DragonMuzzle", Enum.PartType.Block, bronze);
		const leftEye = piece("DragonEyeL", Enum.PartType.Ball, GOLD, true);
		const rightEye = piece("DragonEyeR", Enum.PartType.Ball, GOLD, true);
		const leftHorn = piece("DragonHornL", Enum.PartType.Block, gold);
		const rightHorn = piece("DragonHornR", Enum.PartType.Block, gold);
		return (base: CFrame, scale: number): void => {
			head.CFrame = base;
			head.Size = v3(1.08, 0.9, 1.2).mul(scale);
			muzzle.CFrame = base.mul(new CFrame(0, -0.17 * scale, -0.63 * scale));
			muzzle.Size = v3(0.7, 0.34, 0.65).mul(scale);
			leftEye.CFrame = base.mul(new CFrame(-0.46 * scale, 0.1 * scale, -0.3 * scale));
			rightEye.CFrame = base.mul(new CFrame(0.46 * scale, 0.1 * scale, -0.3 * scale));
			leftEye.Size = v3(0.2, 0.16, 0.2).mul(scale);
			rightEye.Size = leftEye.Size;
			leftHorn.CFrame = base.mul(new CFrame(-0.38 * scale, 0.53 * scale, 0.25 * scale)).mul(CFrame.Angles(0.38, 0, 0.47));
			rightHorn.CFrame = base.mul(new CFrame(0.38 * scale, 0.53 * scale, 0.25 * scale)).mul(CFrame.Angles(0.38, 0, -0.47));
			leftHorn.Size = v3(0.12, 0.62, 0.14).mul(scale);
			rightHorn.Size = leftHorn.Size;
		};
	})();
	const sparkHost = piece("DragonSparkHost", Enum.PartType.Block, gold);
	sparkHost.Transparency = 1;
	const dragonSparks = sparkEmitter(sparkHost, "DragonSparks", GOLD, 0.35, new NumberRange(1, 2.5), new NumberRange(0.4, 0.7));
	dragonSparks.Rate = 9;
	dragonSparks.LightEmission = 0.85;
	dragonSparks.Enabled = true;
	const body = fireRibbon(model, "DragonBody", Color3.fromRGB(210, 78, 37), GOLD, 3, true);
	return (path, scale, fade) => {
		const nose = path(0);
		const neck = path(0.15);
		const tangent = nose.sub(neck);
		const base = tangent.Magnitude > 0.01 ? CFrame.lookAt(nose, nose.add(tangent)) : new CFrame(nose);
		placeHead(base, scale, fade);
		sparkHost.CFrame = base;
		body((u) => path(0.11 + u * 0.89), 1.65 * scale, fade);
		for (const part of pieces) if (part !== sparkHost) part.Transparency = fade;
	};
}

/** Six flags of the class colour rise behind the lord, stay 1.5 s and sink (entrance_flags). */
function flagRow(model: Model, glow: Color3, getFoot: () => Vector3, getFacing: () => Vector3): void {
	const parts: { pole: Part; cloth: Part; x: number }[] = [];
	for (let i = 0; i < FLAG_X.size(); i++) {
		const pole = makePart(model, `FlagPole${i}`, Enum.PartType.Block, v3(0.3, FLAG_POLE, 0.3), Color3.fromRGB(90, 60, 30), false, 0);
		const cloth = makePart(model, `Flag${i}`, Enum.PartType.Block, v3(2.6, 2.2, 0.15), glow, false, 0);
		parts.push({ pole, cloth, x: FLAG_X[i] });
	}
	fx.spawn(() =>
		fx.run(FLAG_HOLD_END + FLAG_SINK, (a, _dt) => {
			const t = a * (FLAG_HOLD_END + FLAG_SINK);
			let up = 1;
			if (t < FLAG_RISE) up = t / FLAG_RISE;
			else if (t > FLAG_HOLD_END) up = math.max(0, 1 - (t - FLAG_HOLD_END) / FLAG_SINK);
			const foot = getFoot();
			const f = getFacing();
			const base = CFrame.lookAt(v3(foot.X - f.X * 4, foot.Y, foot.Z - f.Z * 4), v3(foot.X - f.X * 4 + f.X, foot.Y, foot.Z - f.Z * 4 + f.Z));
			const drop = -FLAG_POLE * (1 - up);
			for (const p of parts) {
				p.pole.CFrame = base.mul(new CFrame(p.x, drop + FLAG_POLE / 2, 0));
				p.cloth.CFrame = base.mul(new CFrame(p.x + 1.3, drop + FLAG_POLE - 1.6, 0));
			}
		}),
	);
	for (const p of parts) {
		Debris.AddItem(p.pole, FLAG_HOLD_END + FLAG_SINK + 1);
		Debris.AddItem(p.cloth, FLAG_HOLD_END + FLAG_SINK + 1);
	}
}

export class LookFx {
	private readonly model: Model;
	private readonly name: string;
	private readonly height: number;
	private readonly full: boolean;
	private readonly lordClass: LordClass;
	private readonly worn = new Set<string>();
	private beast: BeastRig | undefined;
	private beastLeft = 0;
	private swords: Sword[] = [];
	private halo: Part | undefined;
	private haloNodes: Part[] = [];
	private vortex: Part | undefined;
	private footPart: Part | undefined;
	private footEmitters: ParticleEmitter[] = [];
	private footTrails: Trail[] = [];
	private capePart: Part | undefined;
	private capeFlame: ParticleEmitter | undefined;
	private capeEmbers: ParticleEmitter | undefined;
	private readonly flameColor: Color3;
	private readonly flameTip: Color3;
	private readonly fireStrength: number = 0;
	private fireRings: ReturnType<typeof fireRibbon>[] = [];
	private fireStreams: ReturnType<typeof fireRibbon>[] = [];
	private fireTrails: Trail[] = [];
	private fireTrailHosts: Part[] = [];
	private movingOn = false;
	private clock = 0;
	private lastFoot: Vector3 | undefined;
	private lastFacing = v3(1, 0, 0);

	constructor(model: Model, look: LookMap, lordClass: LordClass, full: boolean, name: string, height: number) {
		this.model = model;
		this.name = name;
		this.height = height;
		this.full = full;
		this.lordClass = lordClass;
		for (const slot of SLOTS) {
			const id = look[slot];
			if (id !== undefined && id !== "none") this.worn.add(id);
		}
		const glow = CLASS_GLOW[lordClass];
		const dragonCape = this.worn.has("cape_dragon") || this.worn.has("beast_jinlong");
		const goldCape = this.worn.has("cape_gold");
		this.flameColor = glow.Lerp(Color3.fromRGB(205, 66, 24), dragonCape ? 0.65 : goldCape ? 0.36 : 0.1);
		this.flameTip = glow.Lerp(GOLD, dragonCape ? 0.62 : goldCape ? 0.44 : 0.24);

		for (const id of BEASTS) {
			if (this.worn.has(id)) this.beast = buildBeast(model, id, height, full);
		}
		if (this.worn.has("orbit_weapons")) {
			for (let i = 0; i < 2; i++) {
				const blade = makePart(model, `Sword${i}Blade`, Enum.PartType.Block, v3(0.22, 3.0, 0.10), Color3.fromRGB(220, 226, 236), false, 0);
				blade.Material = Enum.Material.Metal;
				blade.Reflectance = 0.35;
				const edge = makePart(model, `Sword${i}Edge`, Enum.PartType.Block, v3(0.08, 2.7, 0.13), glow, true, 0.15);
				const guard = makePart(model, `Sword${i}Guard`, Enum.PartType.Block, v3(0.85, 0.16, 0.24), GOLD, false, 0);
				guard.Material = Enum.Material.Metal;
				guard.Reflectance = 0.25;
				const grip = makePart(model, `Sword${i}Grip`, Enum.PartType.Cylinder, v3(0.75, 0.14, 0.14), Color3.fromRGB(55, 35, 30), false, 0);
				const gem = makePart(model, `Sword${i}Gem`, Enum.PartType.Ball, v3(0.26, 0.26, 0.26), glow, true, 0);
				const tr = fx.makeTrail(blade, v3(0, 1.4, 0), v3(0, 0.6, 0), glow);
				tr.Name = `${PREFIX}SwordTrail${i}`;
				tr.Color = new ColorSequence(WHITE, glow);
				tr.LightEmission = 0.75;
				tr.Lifetime = 0.28;
				tr.Transparency = new NumberSequence(0.2, 1);
				tr.Enabled = true;
				this.swords.push({ blade, edge, guard, grip, gem });
			}
		}
		if (this.worn.has("orbit_halo")) {
			const d = (HALO_SIZE * height) / REF_HEIGHT;
			this.halo = artPlate(model, "Halo", ART4.halo, v3(d, 0.1, d), [Enum.NormalId.Top, Enum.NormalId.Bottom], 0.05);
			const hLight = new Instance("PointLight");
			hLight.Color = GOLD;
			hLight.Brightness = 0.55;
			hLight.Range = 7;
			hLight.Parent = this.halo;
			for (let i = 0; i < 4; i++) {
				const node = makePart(model, `HaloNode${i}`, Enum.PartType.Ball, v3(0.22, 0.22, 0.22), i % 2 === 0 ? GOLD : Color3.fromRGB(242, 134, 57), true, 0.1);
				this.haloNodes.push(node);
			}
		}
		if (!full) return;

		const auraWings = this.worn.has("back_wings_aura");
		const advancedAura = goldCape || auraWings || this.worn.has("trail_vortex") || this.worn.has("trail_light");
		const dragonAura = dragonCape || this.worn.has("trail_dragonscale") || this.worn.has("back_wings_gold");
		this.fireStrength = dragonAura ? 1.35 : advancedAura ? 1 : this.worn.has("cape_flame") || this.worn.has("trail_sparks") ? 0.6 : 0;
		if (this.fireStrength > 0) {
			this.fireRings.push(fireRibbon(model, "AuraInnerRing", this.flameColor, this.flameTip, 8, false));
			if (this.fireStrength >= 1) this.fireRings.push(fireRibbon(model, "AuraCloudRing", this.flameColor, this.flameTip, 8, false));
			for (const side of [-1, 1]) {
				this.fireStreams.push(fireRibbon(model, `AuraFlame${side}`, this.flameColor, this.flameTip, 5, true));
				const host = makePart(model, `AuraTrailHost${side}`, Enum.PartType.Block, v3(0.1, 0.1, 0.1), BLACK, false, 1);
				const trail = fx.makeTrail(host, v3(0, -0.2, 0), v3(0, 0.4, 0), this.flameColor);
				trail.Name = `${PREFIX}AuraFireTrail${side}`;
				trail.Color = new ColorSequence(this.flameTip, this.flameColor);
				trail.FaceCamera = true;
				trail.LightEmission = 0.35;
				trail.Lifetime = 0.14 + this.fireStrength * 0.13;
				trail.WidthScale = new NumberSequence(1, 0.03);
				trail.Transparency = new NumberSequence(0.29, 1);
				this.fireTrailHosts.push(host);
				this.fireTrails.push(trail);
			}
		}
		if (this.worn.has("back_pennant") || this.worn.has("cape_flame") || auraWings || goldCape || dragonCape) {
			this.capePart = makePart(model, "CapeWake", Enum.PartType.Block, v3(0.15, 0.15, 0.15), BLACK, false, 1);
			if (this.worn.has("cape_flame") || goldCape || dragonCape) {
				const flame = flameEmitter(this.capePart, this.flameColor, this.flameTip, dragonCape ? 1.4 : 0.95);
				flame.EmissionDirection = Enum.NormalId.Back;
				flame.Acceleration = v3(0, 4, 0);
				this.capeFlame = flame;
				const embers = sparkEmitter(this.capePart, "CapeEmbers", this.flameTip, 0.26, new NumberRange(1.5, 3), new NumberRange(0.4, 0.65));
				embers.Rate = dragonCape ? 4 : 2;
				this.capeEmbers = embers;
			}
			const wakeWidth = auraWings ? 1.05 : 0.65;
			const wake = fx.makeTrail(this.capePart, v3(-wakeWidth, 0, 0), v3(wakeWidth, 0, 0), glow);
			wake.Name = `${PREFIX}CapeWakeTrail`;
			wake.Color = new ColorSequence(this.flameTip, this.flameColor);
			wake.LightEmission = 0.31;
			wake.Transparency = new NumberSequence(dragonCape ? 0.27 : 0.6, 1);
			wake.Lifetime = dragonCape ? 0.48 : 0.23;
			if (auraWings) wake.WidthScale = new NumberSequence(0.8, 0.18);
			this.footTrails.push(wake);
		}
		const wantsFoot =
			this.worn.has("trail_dust") || this.worn.has("trail_sparks") || this.worn.has("trail_light") || this.worn.has("trail_dragonscale");
		if (wantsFoot) {
			const foot = makePart(model, "Foot", Enum.PartType.Block, v3(0.2, 0.2, 0.2), BLACK, false, 1);
			this.footPart = foot;
			if (this.worn.has("trail_dust")) this.footEmitters.push(dustEmitter(foot));
			if (this.worn.has("trail_sparks")) {
				const sp = sparkEmitter(foot, "Sparks", this.flameTip, 0.45, new NumberRange(3.5, 6), new NumberRange(0.3, 0.55));
				sp.Color = new ColorSequence(WHITE, this.flameTip);
				sp.LightEmission = 0.85;
				sp.Rate = 16;
				this.footEmitters.push(sp);
			}
			if (this.worn.has("trail_dragonscale")) {
				const gd = sparkEmitter(foot, "GoldDust", GOLD, 0.65, new NumberRange(1.5, 3), new NumberRange(0.55, 0.95));
				gd.Color = new ColorSequence(WHITE, GOLD);
				gd.LightEmission = 0.85;
				gd.Rate = 16;
				this.footEmitters.push(gd);
				const scaleTrail = fx.makeTrail(foot, v3(-1.35, 0, 0), v3(1.35, 0, 0), GOLD);
				scaleTrail.Texture = ART4.fx_dragonscale;
				scaleTrail.TextureMode = Enum.TextureMode.Stretch;
				scaleTrail.Color = new ColorSequence(GOLD, this.flameColor);
				scaleTrail.LightEmission = 0.72;
				this.footTrails.push(scaleTrail);
			}
			if (this.worn.has("trail_light")) {
				const lm = sparkEmitter(foot, "LightMotes", glow, 0.35, new NumberRange(2, 4), new NumberRange(0.25, 0.45));
				lm.LightEmission = 0.8;
				this.footEmitters.push(lm);
				const trail = fx.makeTrail(foot, v3(-1.3, 0, 0), v3(1.3, 0, 0), glow);
				trail.Color = new ColorSequence(WHITE, glow);
				trail.LightEmission = 0.75;
				this.footTrails.push(trail);
			}
		}
		if (this.worn.has("trail_vortex")) {
			const d = (VORTEX_SIZE * height) / REF_HEIGHT;
			this.vortex = artPlate(model, "Vortex", ART4.fx_vortex, v3(d, 0.1, d), [Enum.NormalId.Top], 0.25);
			const vLight = new Instance("PointLight");
			vLight.Color = glow;
			vLight.Brightness = 0.55;
			vLight.Range = 7;
			vLight.Parent = this.vortex;
			const swirl = sparkEmitter(this.vortex, "VortexSwirl", glow, 0.32, new NumberRange(2, 4), new NumberRange(0.4, 0.7));
			swirl.Color = new ColorSequence(WHITE, glow);
			swirl.LightEmission = 0.85;
			swirl.Rate = 10;
			swirl.Enabled = true;
		}
	}

	/** Every frame (render.ts drawPlayers): foot position (world studs), facing (any length) and the frame time. */
	frame(dt: number, foot: Vector3, facing: Vector3): void {
		this.clock += dt;
		let speed = 0;
		if (this.lastFoot !== undefined && dt > 0) speed = foot.sub(this.lastFoot).Magnitude / dt;
		this.lastFoot = foot;
		if (facing.Magnitude > 0.01) this.lastFacing = facing.Unit;
		const t = this.clock;

		let scale = 1;
		if (this.beastLeft > 0) {
			this.beastLeft = math.max(0, this.beastLeft - dt);
			const k = 1 - this.beastLeft / BEAST_BIG_DUR;
			scale = 1 + (BEAST_BIG - 1) * math.sin(math.pi * k);
		}
		this.beast?.place(foot, this.lastFacing, t, scale);

		for (let i = 0; i < this.swords.size(); i++) {
			const a = t * ORBIT_SPIN + i * math.pi;
			const bob = math.sin(t * 3.2 + i * math.pi) * 0.35;
			const pos = v3(foot.X + math.cos(a) * ORBIT_R, foot.Y + this.height * 0.52 + bob, foot.Z + math.sin(a) * ORBIT_R);
			const base = new CFrame(pos).mul(CFrame.Angles(0, -a, 0.32)).mul(CFrame.Angles(0.35, 0, 0));
			const s = this.swords[i];
			s.blade.CFrame = base;
			s.edge.CFrame = base;
			s.guard.CFrame = base.mul(new CFrame(0, -1.5, 0));
			s.grip.CFrame = base.mul(new CFrame(0, -1.9, 0)).mul(CFrame.Angles(0, 0, math.pi / 2));
			s.gem.CFrame = base.mul(new CFrame(0, -2.3, 0));
		}
		if (this.halo !== undefined) {
			const haloCenter = v3(foot.X, foot.Y + this.height + 0.75 + math.sin(t * 2) * 0.12, foot.Z);
			this.halo.CFrame = new CFrame(haloCenter).mul(CFrame.Angles(0, t * HALO_SPIN, 0));
			const nodeR = (HALO_SIZE * this.height) / REF_HEIGHT * 0.52;
			for (let i = 0; i < this.haloNodes.size(); i++) {
				const na = -t * HALO_SPIN * 1.4 + (i * math.pi) / 2;
				this.haloNodes[i].CFrame = new CFrame(haloCenter.X + math.cos(na) * nodeR, haloCenter.Y, haloCenter.Z + math.sin(na) * nodeR);
			}
		}
		if (this.vortex !== undefined) {
			this.vortex.CFrame = new CFrame(foot.X, foot.Y + 0.2, foot.Z).mul(CFrame.Angles(0, t * VORTEX_SPIN, 0));
		}
		if (this.footPart === undefined && this.capePart === undefined && this.fireStrength === 0) return;
		const footFrame = CFrame.lookAt(foot, foot.add(this.lastFacing));
		if (this.footPart !== undefined) this.footPart.CFrame = footFrame.mul(new CFrame(0, 0.3, 0));
		if (this.capePart !== undefined) {
			this.capePart.CFrame = footFrame.mul(new CFrame(0, this.height * 0.43, this.height * 0.19));
		}
		const moving = speed > MOVE_SPEED;
		if (this.fireStrength > 0) this.placeFireAura(footFrame, t, moving);
		if (moving !== this.movingOn) {
			this.movingOn = moving;
			for (const e of this.footEmitters) e.Enabled = moving;
			for (const tr of this.footTrails) tr.Enabled = moving;
		}
		if (this.capeFlame !== undefined && (!this.capeFlame.Enabled || this.capeFlame.LockedToPart === moving)) {
			const dragon = this.worn.has("cape_dragon") || this.worn.has("beast_jinlong");
			this.capeFlame.Enabled = true;
			this.capeFlame.LockedToPart = !moving;
			this.capeFlame.Rate = moving ? (dragon ? 18 : 12) : (dragon ? 5 : 3);
			this.capeFlame.Speed = moving ? new NumberRange(5, 10) : new NumberRange(1, 2.5);
			if (this.capeEmbers !== undefined) this.capeEmbers.Enabled = true;
		}
	}

	private placeFireAura(base: CFrame, time: number, moving: boolean): void {
		const strength = this.fireStrength;
		const scale = this.height / REF_HEIGHT;
		const floor = base.Position.add(v3(0, 0.25, 0));
		const radius = (1.55 + strength * 0.86 + math.sin(time * 4) * 0.07) * scale;
		ribbonRing(this.fireRings[0], floor, radius, time * 1.5, 0.11 + strength * 0.085, moving ? 0.40 : 0.15, radius * 0.04);
		if (this.fireRings[1] !== undefined) {
			ribbonRing(this.fireRings[1], floor.add(v3(0, 0.15, 0)), radius * 1.28, -time * 0.8, 0.17, moving ? 0.37 : 0.22, radius * 0.11);
		}
		for (let i = 0; i < this.fireStreams.size(); i++) {
			const side = i * 2 - 1;
			const path = (u: number): Vector3 => {
				const sweep = math.sin(u * math.pi) * (0.65 + math.sin(time * 7 + i) * 0.18);
				const x = side * (1.13 + sweep + u * 1.05);
				const y = moving ? 1.65 + sweep * 1.05 - u * 0.95 : 0.4 + u * (2 + strength);
				const z = 0.85 + u * (moving ? 2.2 + 3 * strength : 1.0 + strength);
				return base.PointToWorldSpace(v3(x, y, z).mul(scale));
			};
			this.fireStreams[i](path, (moving ? 0.53 : 0.27) * strength * scale, moving ? 0.1 : 0.30);
			this.fireTrailHosts[i].Position = path(0.35);
			this.fireTrails[i].Enabled = moving;
		}
	}

	/** The lord's special starts (render.ts): the beast swells. */
	special(): void {
		this.beastLeft = BEAST_BIG_DUR;
		if (this.full && this.lastFoot !== undefined && this.beast !== undefined) {
			shockwaveRing(this.model, this.lastFoot.add(v3(0, this.height + 1.5, 0)), this.flameTip, 0.8, 4.5, 0.45);
		}
	}

	/** Kickoff entrance (the first kickoff of the match, local lord only). The camera pull is done by the caller. */
	entrance(): void {
		if (!this.full || this.lastFoot === undefined) return;
		const foot = this.lastFoot;
		if (this.worn.has("entrance_roar")) {
			this.fireEntrance(foot, 1.1);
		}
		if (this.worn.has("entrance_fire")) {
			this.fireEntrance(foot, 0.65);
		}
		if (this.worn.has("entrance_flags")) {
			flagRow(
				this.model,
				CLASS_GLOW[this.lordClass],
				() => this.lastFoot ?? foot,
				() => this.lastFacing,
			);
		}
		if (this.worn.has("entrance_pillar")) {
			this.fireEntrance(foot, 1.55);
			showBanner(`大將軍統領 ${this.name} 登場！`);
		}
	}

	/** Goal by the lord's team (render.ts): emblem over the lord; the dragon flies from one pitch end to the other. */
	goal(from: Vector3, to: Vector3): void {
		if (!this.full) return;
		if (this.worn.has("goal_emblem")) this.emblem();
		if (this.worn.has("goal_dragon")) this.dragon(from, to);
	}

	private fireEntrance(foot: Vector3, strength: number): void {
		const scene = fireScene(this.model, "EntranceFire");
		const ring = fireRibbon(scene, "EntranceFireRing", this.flameColor, this.flameTip, 8, false);
		const left = fireRibbon(scene, "EntranceDragonFlameL", this.flameColor, this.flameTip, 7, true);
		const right = fireRibbon(scene, "EntranceDragonFlameR", this.flameColor, this.flameTip, 7, true);
		let erupted = false;
		playFireScene(scene, this.model, 1.45, (a) => {
			const at = (this.lastFoot ?? foot).add(v3(0, 0.23, 0));
			const t = a * 1.45;
			const charge = math.min(1, t / 0.35);
			const release = math.clamp((t - 0.35) / 0.68, 0, 1);
			const fade = math.clamp((t - 0.86) / 0.59, 0, 1);
			const width = (0.12 + 0.23 * charge + 0.19 * (1 - release)) * strength;
			const radius = (2.7 - 1.25 * charge + fx.easeOut(release) * 4.4) * strength;
			ribbonRing(ring, at, radius, t * (2 + charge), width, 0.1 + fade * 0.9, radius * 0.1);
			if (t < 0.35) return;
			const base = CFrame.lookAt(at, at.add(this.lastFacing));
			if (!erupted) {
				erupted = true;
				if (strength >= 1) this.beastLeft = BEAST_BIG_DUR;
				fireRing(scene, at, this.flameColor, this.flameTip, 2.75 * strength);
				fx.shake(0.13 * strength, 0.24);
			}
			const reach = 0.17 + 0.83 * fx.easeOut(release);
			for (const side of [-1, 1]) {
				const ribbon = side < 0 ? left : right;
				ribbon((u) => {
					const angle = u * math.pi * 1.35;
					const x = side * (1.3 + reach * (3.5 * u + math.sin(angle) * 1.45));
					const y = 0.25 + reach * (u * 1.9 + math.sin(u * math.pi) * 3.9);
					const z = 2 + reach * (u * 5 + math.sin(angle) * 0.8);
					return base.PointToWorldSpace(v3(x * strength, y * strength, z));
				}, (0.7 + reach * 0.5) * strength, 0.05 + fade * 0.95);
			}
		});
	}

	private emblem(): void {
		const frame = artPlate(this.model, "EmblemFrame", ART4.halo, v3(5.4, 0.1, 5.4), [Enum.NormalId.Top, Enum.NormalId.Bottom], 0.25);
		const glow = CLASS_GLOW[this.lordClass];
		const labels: ImageLabel[] = [];
		for (const face of frame.GetChildren()) {
			const art = face.FindFirstChildWhichIsA("ImageLabel");
			if (art !== undefined) {
				art.ImageColor3 = glow.Lerp(GOLD, 0.3);
				labels.push(art);
			}
		}
		if (this.lastFoot !== undefined) {
			fireRing(this.model, this.lastFoot, glow, this.flameTip, 2.8);
			shockwaveRing(this.model, this.lastFoot, glow, 1, 6.5, 0.55);
		}
		fx.spawn(() =>
			fx.run(EMBLEM_DUR, (a) => {
				const f = this.lastFoot ?? v3(0, 0, 0);
				const s = 0.4 + 0.85 * fx.easeOut(a);
				frame.Size = v3(5.4 * s, 0.1, 5.4 * s);
				frame.CFrame = new CFrame(f.X, f.Y + this.height + 1.5, f.Z);
				for (const art of labels) art.ImageTransparency = 0.25 + 0.75 * a;
			}),
		);
		Debris.AddItem(frame, EMBLEM_DUR + 1);
	}

	private dragon(from: Vector3, to: Vector3): void {
		const travel = to.sub(from);
		const flat = v3(travel.X, 0, travel.Z);
		if (flat.Magnitude < 0.1) return;
		const direction = flat.Unit;
		const right = v3(-direction.Z, 0, direction.X);
		const scene = fireScene(this.model, "GoalDragon");
		const placeDragon = dragonShape(scene);
		const red = this.flameColor.Lerp(Color3.fromRGB(191, 49, 22), 0.6);
		const tail = fireRibbon(scene, "GoalDragonFireTail", red, this.flameTip, 9, true);
		const tailEdge = fireRibbon(scene, "GoalDragonGoldenTail", this.flameColor, GOLD, 9, true);
		const ring = fireRibbon(scene, "GoalFinishFireRing", red, this.flameTip, 8, false);
		const ringEdge = fireRibbon(scene, "GoalFinishCloudRing", this.flameColor, GOLD, 8, false);
		const wake = makePart(scene, "GoalDragonWake", Enum.PartType.Block, v3(0.2, 0.2, 0.2), BLACK, false, 1);
		const flame = flameEmitter(wake, this.flameColor, this.flameTip, 2.7);
		flame.EmissionDirection = Enum.NormalId.Back;
		flame.Speed = new NumberRange(11, 18);
		const sparks = sparkEmitter(wake, "GoalDragonSparks", this.flameTip, 0.42, new NumberRange(10, 15), new NumberRange(0.3, 0.6));
		sparks.EmissionDirection = Enum.NormalId.Back;
		const flight = DRAGON_DUR * 0.62;
		const margin = math.min(2.6, flat.Magnitude * 0.15);
		const finish = to.sub(direction.mul(margin));
		const start = from.add(direction.mul(margin));
		const trailLength = math.clamp(flat.Magnitude * 0.31, 8.5, 23);
		let lastBurst = -1;
		let impact = false;
		playFireScene(scene, this.model, DRAGON_DUR, (a) => {
			const t = a * DRAGON_DUR;
			const progress = math.min(1, t / flight);
			const landing = math.clamp((t - flight) / (DRAGON_DUR - flight), 0, 1);
			const center = start.Lerp(finish, progress);
			const path = (length: number, u: number): Vector3 => {
				const wave = progress * math.pi * 3 - u * 5;
				return center.sub(direction.mul(u * length))
					.add(right.mul(math.sin(wave) * (0.7 + 1.6 * u)))
					.add(v3(0, 2.65 + math.sin(progress * math.pi) * 2.5 + math.sin(wave) * 0.5 + u * 0.6, 0));
			};
			const appear = math.clamp(1 - progress * 12, 0, 1);
			const fade = math.max(appear, math.min(1, landing * 2.4));
			placeDragon((u) => path(7.4, u), 2.2, fade);
			tail((u) => path(trailLength, u), 1.9, math.max(appear, landing));
			tailEdge((u) => path(trailLength * 0.83, u).add(v3(0, 0.4 + u * 0.5, 0)), 0.58, math.max(appear, landing));
			const head = path(7.4, 0);
			wake.CFrame = CFrame.lookAt(head, head.add(direction));
			const burst = math.floor(progress * 13);
			if (burst !== lastBurst && progress < 1) {
				lastBurst = burst;
				flame.Emit(4);
				sparks.Emit(6);
			}
			if (t < flight) return;
			if (!impact) {
				impact = true;
				fireRing(scene, finish, red, this.flameTip, 3.5);
			}
			const radius = 2.2 + fx.easeOut(landing) * 6.7;
			ribbonRing(ring, finish.add(v3(0, 0.39, 0)), radius, landing * 2, 0.7 - 0.55 * landing, landing, radius * 0.12);
			ribbonRing(ringEdge, finish.add(v3(0, 0.88, 0)), radius * 0.87, -landing, 0.28, landing, radius * 0.04);
		});
	}
}

/** Builds the look effects of one lord (a rig even when the look has no effect parts). full = the local player's own lord. */
export function createLookFx(model: Model, look: LookMap, lordClass: LordClass, full: boolean, name: string, height: number): LookFx {
	return new LookFx(model, look, lordClass, full, name, height);
}
