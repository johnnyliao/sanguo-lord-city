// Client: the look of a general's mutation (異變) version, built from local instances inside the stand/escort model so it
// dies with the model and follows the escort. Quality target: the three paid generals (inferno / violet lightning / gale).
//   silver and gold share the original outfit textures, recoloured with distinct metallic finishes.
//   thunder ice-blue armour, glowing eyes and arcs along the shoulders, arms, signature weapons and soles.
//   holy    Tyrael-like wings of sharp light-feather blades (long/short layers with gaps) that sway, a rune halo, motes.
//   demon   sculpted armour, violet eye trails, inferno flipbooks and rising sparks on counter-rotating sigils.
// Everything is sized from the body itself (shoulder span, arm thickness, body height), so 許褚 gets bigger pieces than 諸葛亮.
// Textures: tools/make-mutation-textures.mjs, tools/make-thunder-textures.mjs. LOD lives in mutationFx.client.ts.
import { addRim, coat, equipMetal } from "./silverLook";
import { demonPulse } from "./demonPulse";
import { equipDemonArmor, wearsDemonRobes } from "./demonArmor";
import { FIRE4, flameSize, flipbook } from "./infernoPreviewFx";
import { GLOW_DOT } from "./lightningPreviewFx";

const TEX = {
	star: "rbxassetid://121311639123543",
	mote: "rbxassetid://81149831794444",
	crest: "rbxassetid://115446904736908",
	quill: "rbxassetid://73011303706329",
	plume: "rbxassetid://102564444695082",
	halo: "rbxassetid://93042786339145",
	rune: "rbxassetid://100684896170099",
	eye: "rbxassetid://94717367928553",
	arc: "rbxassetid://111905440683421",
	bolt: "rbxassetid://99937071511361",
	beams: ["rbxassetid://93661194264387", "rbxassetid://94730282789349", "rbxassetid://76818131344586"],
	ground: "rbxassetid://92989484508916",
};
const SMOKE = "rbxasset://textures/particles/smoke_main.dds";
export const FX_FOLDER = "MutationFxLocal";
/** What mutationFx.client.ts drives. full = within the near radius and not low quality: particles and arcs run. */
export interface LookHandle {
	destroy: () => void;
	setFull: (full: boolean) => void;
	/** Per frame while near (t = os.clock()). */
	step: (t: number) => void;
}

export interface Rig {
	model: Model;
	root: BasePart;
	head: BasePart;
	upper: BasePart;
	lower: BasePart;
	lua: BasePart;
	rua: BasePart;
	lla: BasePart;
	rla: BasePart;
	lll: BasePart;
	rll: BasePart;
	lf: BasePart;
	rf: BasePart;
	look: Vector3;
	right: Vector3;
	/** Shoulder joints, world. shoulderL is the character's left (-right). */
	shoulderL: Vector3;
	shoulderR: Vector3;
	/** Shoulder span (studs, at least 1.2): the size unit of everything on the torso. */
	u: number;
	/** Size unit of shoulder plates: the thicker of the upper-arm thickness and 0.55 of the shoulder span. */
	k: number;
	/** Half the head width. */
	hw: number;
	/** Body height, head top to sole (studs): the size unit of wings, halo and horns. */
	h: number;
	/** Body mass size: the larger of the height and 2.9 shoulder spans. Drives aura, rune and glow. */
	m: number;
	/** Particle scale like the paid generals (UpperTorso width / 1.9). */
	s: number;
	headTop: number;
	sole: number;
	params: RaycastParams;
}

const NAMES = ["HumanoidRootPart", "Head", "UpperTorso", "LowerTorso", "LeftUpperArm", "RightUpperArm", "LeftLowerArm", "RightLowerArm", "LeftLowerLeg", "RightLowerLeg", "LeftFoot", "RightFoot"];

/** The body parts and measurements of an R15 general, or undefined while parts are still streaming in. */
function readRig(model: Model): Rig | undefined {
	const p = new Map<string, BasePart>();
	for (const n of NAMES) {
		const part = model.FindFirstChild(n);
		if (part === undefined || !part.IsA("BasePart")) return undefined;
		p.set(n, part);
	}
	const root = p.get("HumanoidRootPart") as BasePart;
	const upper = p.get("UpperTorso") as BasePart;
	const lua = p.get("LeftUpperArm") as BasePart;
	const rua = p.get("RightUpperArm") as BasePart;
	const right = root.CFrame.RightVector;
	const shoulder = (arm: BasePart, name: string): Vector3 => {
		const a = arm.FindFirstChild(name);
		if (a !== undefined && a.IsA("Attachment")) return a.WorldPosition;
		return upper.Position.add(right.mul((arm === lua ? -1 : 1) * upper.Size.X * 0.5)).add(new Vector3(0, upper.Size.Y * 0.3, 0));
	};
	let sL = shoulder(lua, "LeftShoulderAttachment");
	let sR = shoulder(rua, "RightShoulderAttachment");
	if (sL.sub(sR).Dot(right) > 0) [sL, sR] = [sR, sL];
	const head = p.get("Head") as BasePart;
	const lf = p.get("LeftFoot") as BasePart;
	const rf = p.get("RightFoot") as BasePart;
	const headTop = head.Position.Y + head.Size.Y * 0.5;
	const sole = math.min(lf.Position.Y - lf.Size.Y * 0.5, rf.Position.Y - rf.Size.Y * 0.5);
	const params = new RaycastParams();
	params.FilterType = Enum.RaycastFilterType.Include;
	params.FilterDescendantsInstances = [model];
	const u = math.max(1.2, sL.sub(sR).Magnitude);
	const arm = math.max(lua.Size.X, lua.Size.Z, rua.Size.X, rua.Size.Z);
	const h = math.max(3, headTop - sole);
	return {
		model,
		root,
		head,
		upper,
		lower: p.get("LowerTorso") as BasePart,
		lua,
		rua,
		lla: p.get("LeftLowerArm") as BasePart,
		rla: p.get("RightLowerArm") as BasePart,
		lll: p.get("LeftLowerLeg") as BasePart,
		rll: p.get("RightLowerLeg") as BasePart,
		lf,
		rf,
		look: root.CFrame.LookVector,
		right,
		shoulderL: sL,
		shoulderR: sR,
		u,
		k: math.max(arm, u * 0.55),
		hw: head.Size.X * 0.5,
		h,
		m: math.max(h, u * 2.9),
		s: math.clamp(upper.Size.X / 1.9, 0.5, 1.8),
		headTop,
		sole,
		params,
	};
}

/** Outward offset (studs) of a plate of diameter d on a shoulder: at least a little, more if the head is wide, so it never covers the face. */
function shoulderOffset(r: Rig, d: number): number {
	const need = r.hw * 0.55 + d * 0.5 - r.u * 0.5;
	return math.clamp(math.max(d * 0.08, need), 0, d * 0.22);
}

/** First body surface hit by a ray from `from` along `dir`; falls back to `fallback`. Returns [point, normal]. */
function surface(r: Rig, from: Vector3, dir: Vector3, fallback: Vector3): [Vector3, Vector3] {
	const hit = game.Workspace.Raycast(from, dir.Unit.mul(r.h * 2), r.params);
	if (hit !== undefined) return [hit.Position, hit.Normal];
	return [fallback, dir.Unit.mul(-1)];
}

const seq = (...p: [number, number][]) => new NumberSequence(p.map(([t, v]) => new NumberSequenceKeypoint(t, v)));
const cseq = (...p: [number, Color3][]) => new ColorSequence(p.map(([t, c]) => new ColorSequenceKeypoint(t, c)));
const rgb = (r: number, g: number, b: number) => Color3.fromRGB(r, g, b);
const UP = new Vector3(0, 1, 0);
/** A disc facing `n` at `pos` (a Cylinder's axis is its X). */
const discCf = (pos: Vector3, n: Vector3) => CFrame.lookAt(pos, pos.add(n)).mul(CFrame.Angles(0, math.pi / 2, 0));
const BALL = Enum.PartType.Ball;
const CYL = Enum.PartType.Cylinder;
const BLOCK = Enum.PartType.Block;
const rng = new Random();
const rand = (lo: number, hi: number) => rng.NextNumber(lo, hi);

/** Everything a look creates: a folder inside the model plus the lists the LOD and the animation need. */
export class Build {
	readonly folder = new Instance("Folder");
	readonly emitters: ParticleEmitter[] = [];
	/** Beams that only run near (animated); static beams are simply left enabled. */
	readonly liveBeams: Beam[] = [];
	/** Instances parented outside the folder (attachments, emitters on body parts): destroyed with it. */
	readonly extras: Instance[] = [];
	readonly anim: ((t: number) => void)[] = [];
	readonly onFull: ((full: boolean) => void)[] = [];
	/** Undo steps for changes to the model's own parts (tints), run on destroy. */
	readonly restore: (() => void)[] = [];
	constructor(readonly rig: Rig) {
		this.folder.Name = FX_FOLDER;
		this.folder.Parent = rig.model;
	}

	/** A non-colliding, massless part welded (Weld, so C0 can animate) to `body` at world cframe `cf`. */
	part(name: string, shape: Enum.PartType, size: Vector3, cf: CFrame, body: BasePart, color: Color3, material: Enum.Material): Part {
		const p = new Instance("Part");
		p.Name = name;
		p.Shape = shape;
		p.Size = size;
		p.Color = color;
		p.Material = material;
		p.Anchored = false;
		p.CanCollide = false;
		p.CanTouch = false;
		p.CanQuery = false;
		p.Massless = true;
		p.CastShadow = false;
		p.TopSurface = Enum.SurfaceType.Smooth;
		p.BottomSurface = Enum.SurfaceType.Smooth;
		p.CFrame = cf;
		const w = new Instance("Weld");
		w.Part0 = body;
		w.Part1 = p;
		w.C0 = body.CFrame.ToObjectSpace(cf);
		w.Parent = p;
		p.Parent = this.folder;
		return p;
	}

	/** Gold plate: polished Metal (Foil's crinkled normal map read as crumpled paper), a touch of reflection. */
	gold(name: string, shape: Enum.PartType, size: Vector3, cf: CFrame, body: BasePart, color: Color3): Part {
		const p = this.part(name, shape, size, cf, body, color, Enum.Material.Metal);
		p.Reflectance = 0;
		return p;
	}

	/** An invisible part carrying an image (SurfaceGui) on the given faces. */
	imagePart(name: string, size: Vector3, cf: CFrame, body: BasePart, images: [Enum.NormalId, string][], brightness: number, tint?: Color3, imageTransparency = 0): [Part, Weld, ImageLabel[]] {
		const p = this.part(name, BLOCK, size, cf, body, rgb(255, 255, 255), Enum.Material.SmoothPlastic);
		p.Transparency = 1;
		const labels: ImageLabel[] = [];
		for (const [face, id] of images) {
			const gui = new Instance("SurfaceGui");
			gui.Face = face;
			gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
			gui.PixelsPerStud = 512 / math.max(size.X, size.Y, size.Z, 0.5);
			gui.LightInfluence = 0;
			gui.Brightness = brightness;
			gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling;
			const img = new Instance("ImageLabel");
			img.BackgroundTransparency = 1;
			img.Size = UDim2.fromScale(1, 1);
			img.Image = id;
			img.ImageTransparency = imageTransparency;
			if (tint !== undefined) img.ImageColor3 = tint;
			img.Parent = gui;
			gui.Parent = p;
			labels.push(img);
		}
		return [p, p.FindFirstChildOfClass("Weld") as Weld, labels];
	}

	/** A flat image lying on the ground under the feet, optionally turning. */
	floor(name: string, tex: string, size: number, color: Color3 | undefined, transparency: number, brightness: number): Weld {
		const r = this.rig;
		const pos = new Vector3(r.root.Position.X, r.sole + 0.06, r.root.Position.Z);
		const [, w] = this.imagePart(name, new Vector3(size, 0.05, size), CFrame.lookAt(pos, pos.add(r.look), UP), r.root, [[Enum.NormalId.Top, tex]], brightness, color, transparency);
		return w;
	}

	/** Attachment on `part` at world position `pos`, optionally with world axes (x = Axis, y = SecondaryAxis). */
	att(part: BasePart, pos: Vector3, axis?: Vector3): Attachment {
		const a = new Instance("Attachment");
		a.Name = "MutFx";
		if (axis !== undefined) {
			const x = axis.Unit;
			const ref = math.abs(x.Dot(UP)) > 0.95 ? this.rig.look : UP;
			const cf = CFrame.fromMatrix(pos, x, ref.sub(x.mul(ref.Dot(x))).Unit);
			a.CFrame = part.CFrame.ToObjectSpace(cf);
		} else a.Position = part.CFrame.PointToObjectSpace(pos);
		a.Parent = part;
		this.extras.push(a);
		return a;
	}

	emitter(parent: Instance, name: string, rate: number, setup: (e: ParticleEmitter) => void): ParticleEmitter {
		const e = new Instance("ParticleEmitter");
		e.Name = name;
		e.Rate = rate;
		e.LightInfluence = 0;
		e.Enabled = false;
		setup(e);
		e.Parent = parent;
		this.emitters.push(e);
		this.extras.push(e);
		return e;
	}

	/** A camera-facing additive beam between two attachments. live = only while near (animated). */
	beam(a0: Attachment, a1: Attachment, tex: string, color: ColorSequence, live: boolean): Beam {
		const b = new Instance("Beam");
		b.Name = "MutBeam";
		b.Attachment0 = a0;
		b.Attachment1 = a1;
		b.Texture = tex;
		b.TextureMode = Enum.TextureMode.Stretch;
		b.TextureLength = 1;
		b.Color = color;
		b.LightEmission = 1;
		b.LightInfluence = 0;
		b.FaceCamera = true;
		b.Segments = 4;
		b.Enabled = !live;
		b.Parent = this.folder;
		if (live) this.liveBeams.push(b);
		return b;
	}

	/** Tints the model's own body (SurfaceAppearance.Color, or Color for plain parts) except the head; undone on destroy. */
	tint(color: Color3, skip: string[] = []): void {
		for (const c of this.rig.model.GetChildren()) {
			if (!c.IsA("BasePart") || c.Name === "Head" || c.Name === "HumanoidRootPart" || skip.includes(c.Name)) continue;
			const sa = c.FindFirstChildOfClass("SurfaceAppearance");
			if (sa !== undefined) {
				const old = sa.Color;
				sa.Color = color;
				this.restore.push(() => {
					sa.Color = old;
				});
			} else {
				const old = c.Color;
				c.Color = new Color3(old.R * color.R, old.G * color.G, old.B * color.B);
				this.restore.push(() => {
					c.Color = old;
				});
			}
		}
	}

	handle(): LookHandle {
		return {
			destroy: () => {
				for (const f of this.restore) f();
				for (const x of this.extras) x.Destroy();
				this.folder.Destroy();
			},
			setFull: (full) => {
				for (const e of this.emitters) e.Enabled = full;
				if (!full) for (const b of this.liveBeams) b.Enabled = false;
				for (const f of this.onFull) f(full);
			},
			step: (t) => {
				for (const a of this.anim) a(t);
			},
		};
	}
}

/** Shoulder anchors: [joint, arm, side(-1 left / +1 right)]. */
const shoulders = (r: Rig): [Vector3, BasePart, number][] => [
	[r.shoulderL, r.lua, -1],
	[r.shoulderR, r.rua, 1],
];

// -------------------------------------------------------------------------------------------------------- thunder
const TH_CORE = rgb(235, 248, 255);
const TH_MID = rgb(140, 215, 255);
const TH_OUT = rgb(60, 140, 255);
const TH_SPARK = cseq([0, TH_CORE], [0.5, TH_MID], [1, TH_OUT]);
const TH_BEAM = new ColorSequence(rgb(190, 232, 255), rgb(70, 150, 255));

function eyeFrames(r: Rig) {
	const head = r.head;
	const result: { side: number; at: Vector3; ew: number; cf: CFrame; tiger: boolean }[] = [];
	// Aim at the painted eyes below the brows. Keep each outer corner higher than its inner corner.
	const hd = head.Size.X;
	const mesh = head.IsA("MeshPart") ? head.MeshId : "";
	// Per-mesh offsets from frontal A/B captures. The tiger eyes sit above the rig head centre.
	const tiger = mesh === "rbxassetid://133787127484449";
	const id = r.model.GetAttribute("CharId");
	const guan = id === "guanyu";
	const mask = id === "machao" ? r.model.FindFirstChild("FaceMask", true) : undefined;
	const xRatio = guan ? 0.17 : tiger ? 0.215 : mesh === "rbxassetid://134576361191417" ? 0.161 : mesh === "rbxassetid://122399670216232" ? 0.196 : 0.18;
	const eyeHeight = guan ? 0.061 : id === "zhouyu" ? -0.056 : id === "zhangfei" ? 0.045 : tiger ? 0.377 : id === "zhenji" ? -0.093 : -0.165;
	const eyeCenter = head.Position.add(UP.mul(head.Size.Y * eyeHeight));
	for (const side of [-1, 1]) {
		if (mask?.IsA("BasePart")) {
			const cf = mask.CFrame.mul(new CFrame(side * mask.Size.X * 0.16, mask.Size.Y * 0.092, -mask.Size.Z * 0.51))
				.mul(CFrame.Angles(0, -side * 0.23, 0));
			result.push({ side, at: cf.Position, ew: mask.Size.X * 0.23, cf, tiger });
			continue;
		}
		const ep = eyeCenter.add(r.right.mul(side * hd * xRatio));
		const [hit, nrm] = surface(r, ep.add(r.look.mul(hd * 2)), r.look.mul(-1), ep.add(r.look.mul(head.Size.Z * 0.5)));
		const n = nrm.Dot(r.look) > 0.5 ? nrm : r.look;
		const at = guan ? ep.add(r.look.mul(head.Size.Z * 0.476)) : tiger ? ep.add(r.look.mul(head.Size.Z * 0.85)) : hit.add(n.mul(mesh === "rbxassetid://122399670216232" ? 0.095 : 0.028));
		const ew = hd * (guan ? 0.25 : tiger ? 0.235 : 0.3);
		const cf = CFrame.lookAt(at, at.add(guan ? r.look.add(r.right.mul(side * 0.28)) : tiger ? r.look.add(r.right.mul(side * 0.28)) : n), UP);
		result.push({ side, at, ew, cf, tiger });
	}
	return result;
}

// Use the original grip position, but present the broad face outwards in the idle pose.
// Each mesh has its own local axes. The grip offset points away from the cutting end.
function equipSignature(b: Build, finish: "silver" | "gold" | "thunder" | "demon",
	arc?: (neck: Attachment, tip: Attachment, side: number) => void): void {
	const r = b.rig;
	const id = r.model.GetAttribute("CharId");
	if (!typeIs(id, "string") || r.model.FindFirstChild("Weapon")) return;
	const source = game.GetService("ReplicatedStorage").FindFirstChild("MutationWeapons")?.FindFirstChild(id);
	if (!source?.IsA("Model")) return;
	const weapon = source.Clone();
	weapon.Name = "Weapon";
	const dual = weapon.FindFirstChild("LeftGrip", true) !== undefined && weapon.FindFirstChild("RightGrip", true) !== undefined;
	const pole = ["guanyu", "machao", "zhangfei", "zhaoyun"].includes(id);
	const fan = ["simayi", "daqiao", "xiaoqiao", "zhugeliang"].includes(id);
	const heavy = id === "xuchu" || id === "sunce";
	// Zhang Fei grips his long shaft lower than the other spear users. Keep the butt off the floor.
	const fit = heavy ? 0.81 : id === "zhangfei" ? 0.88 : 1;
	weapon.ScaleTo(weapon.GetScale() * r.model.GetScale() * fit);
	for (const grip of weapon.GetDescendants()) {
		if (!grip.IsA("Attachment") || (grip.Name !== "RightGrip" && grip.Name !== "LeftGrip")) continue;
		const side = grip.Name === "RightGrip" ? 1 : -1;
		// The display armour can replace a splayed arm. Anchor to the visible fist.
		const prefix = side > 0 ? "Right" : "Left";
		const palm = b.folder.FindFirstChild(prefix + "DemonPalm");
		const hand = palm ?? r.model.FindFirstChild(prefix + "Hand");
		const p = grip.Parent;
		if (!p?.IsA("BasePart") || !hand?.IsA("BasePart")) continue;
		const socket = hand.FindFirstChild(grip.Name + "Attachment");
		const origin = palm ? hand.Position.add(r.look.mul(hand.Size.Z * 0.31))
			: socket?.IsA("Attachment") ? socket.WorldPosition : hand.Position;
		const outward = r.right.mul(side);
		const axis = UP.add(outward.mul(pole ? 0.41 : fan ? 0.91 : 0.74)).add(r.look.mul(0.32)).Unit;
		const width = r.look.Cross(axis).Unit;
		const across = math.abs(grip.Position.X) > math.abs(grip.Position.Y);
		const alongZ = math.abs(grip.Position.Z) > math.max(math.abs(grip.Position.X), math.abs(grip.Position.Y));
		const frame = alongZ ? CFrame.fromMatrix(origin, width, axis.Cross(width))
			: across ? CFrame.fromMatrix(origin, axis.mul(-1), width)
			: CFrame.fromMatrix(origin, width, grip.Position.Y > 0 ? axis.mul(-1) : axis);
		// Slide only the cloned grip along the shaft. The lowered gauntlets otherwise bury the butt.
		if (palm && pole) {
			const slide = (id === "guanyu" ? 1.13 : 0.23) * r.model.GetScale();
			grip.Position = grip.Position.sub(frame.VectorToObjectSpace(axis.mul(slide)));
		}
		p.CFrame = frame.mul(new CFrame(grip.Position.mul(-1)));
		p.Anchored = false;
		p.CanCollide = p.CanTouch = p.CanQuery = p.CastShadow = false;
		p.Massless = true;
		const weld = new Instance("Weld");
		weld.Name = "WeaponGrip";
		weld.Part0 = hand;
		weld.Part1 = p;
		weld.C0 = hand.CFrame.ToObjectSpace(frame);
		weld.C1 = new CFrame(grip.Position);
		weld.Parent = p;
		coat(b, p, false, finish);
		const reach = grip.Position.Magnitude + (alongZ ? p.Size.Z : across ? p.Size.X : p.Size.Y) * 0.5;
		const tip = b.att(p, origin.add(axis.mul(reach * 0.95)));
		const neck = b.att(p, origin.add(axis.mul(reach * (pole ? 0.66 : 0.42))));
		if (arc) {
			arc(neck, tip, side);
			continue;
		}
		const dark = finish === "demon";
		const tint = dark ? rgb(181, 74, 255) : finish === "gold" ? rgb(255, 204, 75) : rgb(210, 239, 255);
		b.emitter(tip, "WeaponGleam", dark ? (dual ? 3.5 : 7) : 2, (e) => {
			e.Texture = dark ? TEX.mote : TEX.star;
			e.Color = new ColorSequence(tint, rgb(255, 255, 255));
			e.LightEmission = 0.85;
			e.Size = seq([0, 0], [0.35, dark ? 0.52 : 0.39], [1, 0]);
			e.Lifetime = new NumberRange(0.32, 0.56);
			e.Speed = new NumberRange(0, dark ? 1.7 : 0.35);
			e.RotSpeed = new NumberRange(-85, 85);
			e.LockedToPart = true;
		});
	}
	weapon.Parent = b.folder;
}

function buildThunder(r: Rig): LookHandle {
	const b = new Build(r);
	const s = r.s;
	const u = r.u;
	// Ma Chao's painted eyes are on the raised mask, ahead of the skin.
	const id = r.model.GetAttribute("CharId");
	const sisters = id === "xiaoqiao" || id === "daqiao";
	const lift = id === "zhangliao" ? 0.038 : id === "sunce" ? 0.032 : id === "xiaoqiao" ? -0.03
		: id === "daqiao" ? 0.006 : id === "simayi" ? 0.044 : 0;
	for (const frame of eyeFrames(r)) {
		const { side, tiger, ew } = frame;
		let cf = frame.cf;
		if (lift !== 0) {
			const inward = id === "xiaoqiao" ? 0.056 : id === "daqiao" ? 0.028 : id === "simayi" ? -0.018 : 0;
			cf = cf.add(UP.mul(r.head.Size.X * lift)).sub(r.right.mul(side * inward * r.head.Size.X))
				.add(r.look.mul(ew * (sisters ? 0.23 : 0.09)));
		}
		const [, , labels] = b.imagePart("ThunderEye", new Vector3(ew * 2.1, ew * 1.85, 0.012), cf, r.head,
			[[Enum.NormalId.Front, TEX.mote]], 1.25, TH_CORE);
		// Overlap soft white masks like the demon sockets so the original pupils cannot show through.
		const layer = (name: string, texture: string, w: number, h: number, angle: number, tint: Color3, z: number, x = 0, y = 0) => {
			const eye = new Instance("ImageLabel");
			eye.Name = name;
			eye.BackgroundTransparency = 1;
			eye.AnchorPoint = new Vector2(0.5, 0.5);
			eye.Position = UDim2.fromScale(0.5 + side * x, 0.5 + y);
			eye.Rotation = side * angle;
			eye.Size = UDim2.fromScale(w, h);
			eye.Image = texture;
			eye.ImageColor3 = tint;
			eye.ZIndex = z;
			eye.Parent = labels[0];
		};
		for (let i = 0; i < 3; i++) layer("WhiteShadow", TEX.mote, 1.21, lift !== 0 || tiger ? 0.79 : 1.05, 11, rgb(255, 255, 255), 2);
		if (lift !== 0) {
			// Cover the lower iris separately from the outer lash without washing out the eyebrows.
			for (let i = 0; i < 3; i++) {
				layer("LidMask", TEX.mote, 1.04, 0.63, 10, TH_CORE, 2, id === "simayi" ? 0.15 : 0.09, -0.018);
				if (sisters) layer("IrisMask", TEX.mote, 0.93, 0.84, 0, TH_CORE, 2, -0.04, 0.07);
			}
		}
		layer("StormRim", TEX.eye, 0.73, 1.04, 19, rgb(2, 65, 214), 3);
		layer("IceGlow", TEX.eye, 0.62, 0.82, 19, rgb(8, 165, 255), 4);
		layer("WhiteCore", TEX.eye, 0.48, 0.47, 19, TH_CORE, 5);
	}
	const arcFlip = (parent: Attachment, name: string, rate: number, lo: number, hi: number) =>
		b.emitter(parent, name, rate, (e) => {
			e.Texture = TEX.arc;
			e.Color = TH_SPARK;
			e.LightEmission = 0.6;
			e.Brightness = 3.5;
			e.Transparency = seq([0, 0], [0.5, 0.2], [1, 1]);
			e.Rotation = new NumberRange(0, 360);
			e.FlipbookLayout = Enum.ParticleFlipbookLayout.Grid4x4;
			e.FlipbookMode = Enum.ParticleFlipbookMode.OneShot;
			e.FlipbookFramerate = new NumberRange(30, 30);
			e.Orientation = Enum.ParticleOrientation.FacingCamera;
			e.LockedToPart = true;
			e.Size = seq([0, lo * s], [1, hi * s]);
			e.Lifetime = new NumberRange(0.12, 0.25);
			e.Speed = new NumberRange(0, 1);
			e.SpreadAngle = new Vector2(180, 180);
			e.ZOffset = 0.5;
		});
	const sparks = (parent: Attachment, rate: number) =>
		b.emitter(parent, "ThunderSpark", rate, (e) => {
			e.Texture = GLOW_DOT;
			e.Color = TH_SPARK;
			e.LightEmission = 1;
			e.Size = seq([0, 0.22 * s], [1, 0.08 * s]);
			e.Transparency = seq([0, 0], [1, 1]);
			e.Lifetime = new NumberRange(0.2, 0.4);
			e.Speed = new NumberRange(5, 9);
			e.SpreadAngle = new Vector2(180, 180);
			e.Drag = 3;
			e.Acceleration = new Vector3(0, -20, 0);
		});
	/** Re-rolled bolt beams: every 0.05-0.09 s a shown beam takes a new strip, curve, width and target. */
	interface Slot {
		beam: Beam;
		aim: () => void;
		clock: number;
		width: number;
	}
	const slots: Slot[] = [];
	const slot = (from: Attachment, to: Attachment, width: number, aim: () => void = () => {}) => {
		const beam = b.beam(from, to, TEX.beams[0], TH_BEAM, true);
		beam.Segments = 6;
		aim();
		// partly alpha-blended so the blue still reads on the bright city floor and sky
		beam.LightEmission = 0.36;
		beam.TextureSpeed = 0;
		beam.Transparency = new NumberSequence(0.13);
		slots.push({ beam, aim, clock: 0, width });
	};

	// shoulder blades: a small crackling knot on each side of the upper back; thin forked bolts hop to the shoulder top, out
	// along the shoulder and down the back (thin and few, so each reads as a sharp line, not a glowing blob)
	const backAt = (x: number, y: number): [Vector3, Vector3] => {
		const p = r.upper.Position.add(r.right.mul(x)).add(UP.mul(y));
		return surface(r, p.sub(r.look.mul(u * 3)), r.look, p.sub(r.look.mul(r.upper.Size.Z * 0.5)));
	};
	const shoulderY = (r.shoulderL.Y + r.shoulderR.Y) * 0.5 - r.upper.Position.Y;
	for (const side of [-1, 1]) {
		const [p] = backAt(side * u * 0.5, shoulderY - u * 0.05);
		const knot = b.att(r.upper, p.sub(r.look.mul(u * 0.12)).add(UP.mul(u * 0.08)));
		arcFlip(knot, "ThunderBladeArc", 3, 0.9, 1.6);
		sparks(knot, 1.5);
		const knotPos = knot.Position;
		for (let i = 0; i < 3; i++) {
			const to = b.att(r.upper, p);
			slot(knot, to, 1.0 * s, () => {
				to.Position = knotPos.add(new Vector3(side * rand(0.25, 0.75) * u, rand(-0.7, 0.6) * u, rand(0.0, 0.25) * u));
			});
		}
	}

	// Shoulder to wrist discharges follow the bent arm, then jump across the front of the belt.
	const wrists: Attachment[] = [];
	for (const [joint, arm, side] of shoulders(r)) {
		const forearm = side < 0 ? r.lla : r.rla;
		const edge = r.right.mul(side * r.k);
		const crest = b.att(arm, joint.add(edge.mul(0.32)).add(UP.mul(r.k * 0.32)));
		const wrist = b.att(forearm, forearm.Position.add(r.look.mul(r.k * 0.46)));
		wrists.push(wrist);
		const fork = b.att(arm, joint);
		slot(crest, fork, 1.35 * s, () => {
			fork.WorldPosition = crest.WorldPosition.Lerp(wrist.WorldPosition, rand(0.24, 0.72))
				.add(r.root.CFrame.RightVector.mul(side * r.k * rand(0.36, 0.87)));
		});
		slot(fork, wrist, 1.35 * s);
		arcFlip(crest, "ThunderCrest", 3.5, 1.4, 2.3);
		arcFlip(wrist, "ThunderGauntlet", 4, 1.05, 2.05);
		sparks(wrist, 2);
	}
	const waist = b.att(r.lower, r.lower.Position);
	slot(wrists[0], waist, s, () => {
		waist.WorldPosition = r.lower.Position.add(r.root.CFrame.LookVector.mul(u * 0.64))
			.add(UP.mul(rand(-0.5, 0.1) * u));
	});
	slot(waist, wrists[1], s);

	addRim(b, "thunder");
	equipMetal(b, wearsDemonRobes(r), TEX.star, "thunder");
	equipSignature(b, "thunder", (neck, tip, side) => {
		arcFlip(neck, "ThunderWeapon", 2.25, 0.85, 1.6);
		slot(wrists[side > 0 ? 1 : 0], neck, s);
		slot(neck, tip, 1.35 * s);
	});

	// feet: small arcs, a ground crack flash and a thin bolt to the ground at each sole
	for (const foot of [r.lf, r.rf]) {
		const solePos = foot.Position.sub(UP.mul(foot.Size.Y * 0.5));
		const sole = b.att(foot, solePos);
		arcFlip(sole, "ThunderFootArc", 2, 1.0, 1.8);
		b.emitter(sole, "ThunderCrack", 1.2, (e) => {
			e.Texture = TEX.ground;
			e.Color = TH_SPARK;
			e.LightEmission = 1;
			e.Brightness = 3;
			e.Orientation = Enum.ParticleOrientation.VelocityPerpendicular;
			e.EmissionDirection = Enum.NormalId.Top;
			e.Speed = new NumberRange(0.01, 0.01);
			e.Size = seq([0, 1.8 * s], [1, 2.8 * s]);
			e.Lifetime = new NumberRange(0.14, 0.14);
			e.Transparency = seq([0, 0], [1, 1]);
			e.Rotation = new NumberRange(0, 360);
		});
		const solePosL = sole.Position;
		const to = b.att(foot, solePos);
		slot(sole, to, 0.9 * s, () => {
			const a = rand(0, math.pi * 2);
			const reach = rand(0.8, 1.6) * u;
			to.Position = solePosL.add(new Vector3(math.cos(a) * reach, -0.02, math.sin(a) * reach));
		});
	}
	b.floor("ThunderGlow", GLOW_DOT, r.m * 0.8, rgb(90, 170, 255), 0.55, 1.2);

	let full = false;
	b.onFull.push((f) => {
		full = f;
	});
	let last = os.clock();
	b.anim.push((t) => {
		const dt = t - last;
		last = t;
		if (!full) return;
		for (const x of slots) {
			x.clock -= dt;
			if (x.clock > 0) continue;
			x.clock = rand(0.05, 0.09);
			// calmer than the lightning general: occasional re-rolls leave the beam dark
			x.beam.Enabled = rng.NextNumber() < 0.82;
			if (!x.beam.Enabled) continue;
			x.beam.Texture = TEX.beams[rng.NextInteger(0, 2)];
			x.beam.CurveSize0 = rand(-0.3, 0.3) * u;
			x.beam.CurveSize1 = rand(-0.3, 0.3) * u;
			x.beam.Width0 = rand(0.45, 0.84) * x.width;
			x.beam.Width1 = rand(0.45, 0.84) * x.width;
			x.beam.Brightness = rand(2.2, 3.4);
			x.aim();
		}
	});
	return b.handle();
}

// ---------------------------------------------------------------------------------------------------------- holy
function buildHoly(r: Rig): LookHandle {
	const b = new Build(r);
	addRim(b, "holy");
	coat(b, r.head, false, "gold");
	for (const name of ["FaceMask", "TigerPelt"]) {
		const piece = r.model.FindFirstChild(name);
		if (piece?.IsA("BasePart")) coat(b, piece, false, "gold");
	}
	const { u, h } = r;
	const cy = (r.shoulderL.Y + r.shoulderR.Y) * 0.5 - u * 0.12;
	const probe = new Vector3(r.upper.Position.X, cy, r.upper.Position.Z);
	const [back] = surface(r, probe.sub(r.look.mul(u * 3)), r.look, probe.sub(r.look.mul(r.upper.Size.Z * 0.5)));
	// Wing profile in body heights. Keep the high points outside the head silhouette.
	// Each row gives reach, lift, swept-back depth and width, from leading edge to tail.
	const flights = [
		[[0.91, 0.54, 0.34, 0.16], [1.06, 0.36, 0.39, 0.18], [1.01, 0.17, 0.42, 0.19],
			[0.92, -0.03, 0.41, 0.18], [0.79, -0.21, 0.37, 0.17], [0.61, -0.39, 0.29, 0.14]],
		[[0.76, 0.39, 0.22, 0.14], [0.81, 0.19, 0.26, 0.15], [0.72, -0.025, 0.24, 0.15], [0.54, -0.23, 0.19, 0.13]],
		[[0.51, 0.27, 0.13, 0.12], [0.53, 0.08, 0.14, 0.13]],
	];
	const colors = [
		cseq([0, rgb(183, 108, 38)], [0.48, rgb(255, 218, 142)], [1, rgb(255, 253, 244)]),
		cseq([0, rgb(255, 208, 107)], [0.6, rgb(255, 255, 255)], [1, rgb(255, 234, 193)]),
		new ColorSequence(rgb(255, 247, 212)),
	];
	const tendrils: { tip: Attachment; base: Vector3; amp: Vector3; ph: number }[] = [];
	for (const side of [-1, 1]) {
		const out = r.right.mul(side);
		const rootBase = back.sub(r.look.mul(u * 0.12)).add(out.mul(u * 0.14));
		const offset = (x: number, y: number, z: number) => out.mul(x).add(UP.mul(y)).sub(r.look.mul(z)).mul(h);
		flights.forEach((layer, j) => layer.forEach(([x, y, z, width], i) => {
			const station = i / (layer.size() - 1);
			const start = rootBase.add(offset(0.015, 0.055 - station * 0.11, 0.035 * (2 - j)));
			const tipPos = rootBase.add(offset(x, y, z));
			const root = b.att(r.upper, start, offset(0.54, 0.93 - station * 0.84, 0.3));
			const tip = b.att(r.upper, tipPos, offset(0.68, y * 1.55 - 0.49, 0.12));
			const beam = b.beam(root, tip, TEX.quill, colors[j], false);
			beam.Segments = 14;
			beam.TextureSpeed = 0;
			beam.Width0 = h * width * 1.16;
			beam.Width1 = h * 0.003;
			beam.Transparency = seq([0, 0.4], [0.32, 0], [0.94, 0], [1, 0.2]);
			beam.CurveSize0 = h * x * 0.48;
			beam.CurveSize1 = h * x * 0.35;
			beam.Brightness = 1.4 + j * 0.18;
			beam.LightEmission = 0.04 + j * 0.12;
			// A shared slow wave keeps neighbouring tips in order.
			const amp = offset(0.012, 0.045, 0.048).mul(x);
			tendrils.push({ tip, base: tip.Position, amp: r.upper.CFrame.VectorToObjectSpace(amp), ph: station * 0.9 + j * 0.22 });
		}));

		// Overlapping gilt coverts with a luminous raised shaft on either face.
		for (let i = 0; i < 4; i++) {
			const axis = offset(0.39 - i * 0.025, 0.31 - i * 0.14, 0.13);
			const mid = rootBase.add(axis.mul(0.5));
			const cf = CFrame.lookAt(mid, mid.add(axis), UP);
			b.gold("HolyCovert", BALL, new Vector3(h * 0.055, h * 0.096, axis.Magnitude), cf, r.upper, rgb(235, 158, 48));
			b.part("HolyShaft", BALL, new Vector3(h * 0.061, h * 0.028, axis.Magnitude * 0.91), cf, r.upper, rgb(255, 241, 189), Enum.Material.Neon);
		}
		// soft glow where the wing grows from the back, and motes drifting off the tendril tips
		b.emitter(b.att(r.upper, rootBase), "HolyRootGlow", 3, (e) => {
			e.Texture = TEX.mote;
			e.Color = new ColorSequence(rgb(255, 238, 190));
			e.Lifetime = new NumberRange(0.6, 0.9);
			e.Speed = new NumberRange(0, 0);
			e.Size = seq([0, u * 0.5], [1, u * 0.7]);
			e.Transparency = seq([0, 1], [0.4, 0.55], [1, 1]);
			e.LightEmission = 1;
			e.LockedToPart = true;
		});
	}
	// A sun clasp bridges the two wing roots, facing away from the torso.
	const clasp = back.sub(r.look.mul(u * 0.21));
	const diameter = u * 0.54;
	b.gold("HolySun", CYL, new Vector3(u * 0.14, diameter, diameter), discCf(clasp, r.look), r.upper, rgb(194, 111, 27));
	const face = clasp.sub(r.look.mul(u * 0.075));
	b.part("HolyPearl", BALL, new Vector3(diameter * 0.46, diameter * 0.46, u * 0.12), CFrame.lookAt(face, face.sub(r.look)), r.upper, rgb(255, 240, 175), Enum.Material.Neon);
	b.imagePart("HolySeal", new Vector3(diameter, diameter, 0.02), CFrame.lookAt(face, face.sub(r.look)), r.upper, [[Enum.NormalId.Front, TEX.halo]], 1.6);
	for (const i of [1, 3, 13, 15]) {
		b.emitter(tendrils[i].tip, "HolyTipMote", 1.6, (e) => {
			e.Texture = TEX.mote;
			e.Color = new ColorSequence(rgb(255, 226, 150), rgb(255, 252, 230));
			e.Lifetime = new NumberRange(1.2, 2);
			e.Speed = new NumberRange(0.2, 0.6);
			e.Acceleration = new Vector3(0, 0.8, 0);
			e.Size = seq([0, 0], [0.3, r.h * 0.035], [1, 0]);
			e.Transparency = seq([0, 1], [0.25, 0.05], [1, 1]);
			e.LightEmission = 1;
		});
	}
	b.anim.push((t) => {
		for (const x of tendrils) {
			const w = math.sin(t * 1.65 - x.ph);
			x.tip.Position = x.base.add(x.amp.mul(w));
		}
	});
	// halo: a rune ring tilted towards the city camera above the head, slowly turning and bobbing
	const hd = math.max(r.head.Size.X, r.head.Size.Z);
	const hs = hd * 1.48;
	const hpos = new Vector3(r.head.Position.X, r.headTop + h * 0.14, r.head.Position.Z).sub(r.look.mul(hd * 0.05));
	const [, hweld] = b.imagePart("HolyHalo", new Vector3(hs, 0.03, hs), CFrame.lookAt(hpos, hpos.add(r.look), UP), r.head, [[Enum.NormalId.Top, TEX.halo], [Enum.NormalId.Bottom, TEX.halo]], 2);
	const hbase = hweld.C0.mul(CFrame.Angles(math.rad(-20), 0, 0));
	hweld.C0 = hbase;
	b.anim.push((t) => {
		hweld.C0 = hbase.mul(new CFrame(0, math.sin(t * 1.3) * hs * 0.02, 0)).mul(CFrame.Angles(0, t * 0.3, 0));
	});
	b.floor("HolyGlow", TEX.mote, r.m * 1.1, rgb(255, 225, 140), 0.5, 1.4);
	b.emitter(r.upper, "HolyMote", 5, (e) => {
		e.Texture = TEX.mote;
		e.Color = new ColorSequence(rgb(255, 226, 150), rgb(255, 252, 230));
		e.Lifetime = new NumberRange(1.8, 2.8);
		e.Speed = new NumberRange(0.2, 0.6);
		e.Acceleration = new Vector3(0, 1.2, 0);
		e.Size = seq([0, 0], [0.3, r.h * 0.04], [1, 0]);
		e.Transparency = seq([0, 1], [0.25, 0.1], [1, 1]);
		e.LightEmission = 1;
		e.Shape = Enum.ParticleEmitterShape.Box;
		e.ShapeStyle = Enum.ParticleEmitterShapeStyle.Surface;
	});
	return b.handle();
}

// --------------------------------------------------------------------------------------------------------- demon
// GROUND4 is the private foot flipbook in infernoPreviewFx.ts.
const GROUND4 = "rbxassetid://17703352839";
const VIOLET_FIRE = cseq([0, rgb(161, 107, 255)], [0.3, rgb(121, 57, 255)], [0.7, rgb(76, 18, 213)], [1, rgb(39, 8, 96)]);
const VIOLET_SPARK = cseq([0, rgb(96, 18, 255)], [0.22, rgb(156, 70, 255)], [0.6, rgb(111, 32, 255)], [1, rgb(77, 16, 228)]);

// Layered pinions share a single swept leading edge. Static beams keep the
// silhouette at low quality, while the existing fire budget lights the tips.
function violetWings(b: Build, r: Rig): void {
	const h = r.h;
	const feathers: Beam[] = [];
	const ink = cseq([0, rgb(13, 5, 29)], [0.42, rgb(38, 10, 84)], [0.78, rgb(98, 25, 192)], [1, rgb(152, 64, 255)]);
	const light = cseq([0, rgb(38, 10, 74)], [0.55, rgb(108, 22, 218)], [1, rgb(161, 72, 255)]);
	for (const side of [-1, 1]) {
		const out = r.right.mul(side);
		const point = (x: number, y: number, z: number) =>
			r.upper.Position.add(out.mul(x * h)).add(UP.mul(y * h)).sub(r.look.mul(z * h));
		for (let i = 0; i < 9; i++) {
			const f = i / 8;
			const base = point(0.012 + 0.02 * math.sin(f * math.pi), 0.042 - f * 0.15, 0.132 + f * 0.035);
			const tip = point(0.71 - 0.335 * f ** 1.65, 0.435 - 0.73 * f ** 0.86, 0.29 + f * 0.09);
			const root = b.att(r.upper, base, out.add(UP.mul(1.28 - f * 1.45)));
			const endPoint = b.att(r.upper, tip, out.mul(0.48).add(UP.mul(1.05 - f * 1.36)));
			const feather = b.beam(root, endPoint, TEX.quill, ink, false);
			feather.Name = "DemonWing";
			feather.TextureSpeed = 0;
			feather.LightEmission = 0.06;
			feather.Transparency = new NumberSequence(0.045);
			feather.Segments = 16;
			feather.Width0 = h * (0.24 - 0.08 * f);
			feather.Width1 = h * 0.081;
			feather.CurveSize0 = h * (0.45 - f * 0.19);
			feather.CurveSize1 = h * (0.29 - f * 0.16);
			feathers.push(feather);
			if (i === 0 || i === 4) {
				const vein = b.beam(root, endPoint, TEX.plume, light, false);
				vein.Name = "DemonWingGlow";
				vein.TextureSpeed = 0;
				vein.Segments = feather.Segments;
				vein.Width0 = h * 0.11;
				vein.Width1 = h * 0.04;
				vein.CurveSize0 = feather.CurveSize0;
				vein.CurveSize1 = feather.CurveSize1;
			}
		}
	}
	let level = -1;
	b.anim.push((t) => {
		const glow = math.floor(10 * demonPulse(t).beat);
		if (glow === level) return;
		level = glow;
		for (const feather of feathers) feather.Brightness = 1.15 + glow * 0.11;
	});
}

function buildDemon(r: Rig): LookHandle {
	const b = new Build(r);
	const { k, s, u, head } = r;
	addRim(b, "demon");
	if (wearsDemonRobes(r)) coat(b, r.head, true, "demon");
	equipDemonArmor(b, r);
	equipSignature(b, "demon");
	const robes = wearsDemonRobes(r);
	if (robes) violetWings(b, r);
	const cloak = b.folder.FindFirstChild("DemonCape");

	// 50/s continuous + two bursts of 18 per four seconds.
	let lastBurst: number | undefined;
	b.anim.push((t) => {
		const { burst } = demonPulse(t);
		if (burst === lastBurst) return;
		if (lastBurst !== undefined && burst === lastBurst + 1) {
			for (const e of b.emitters) {
				if (e.Texture === FIRE4 || e.Texture === GROUND4) {
					e.Emit(e.Name === "DemonEyeFire" ? 1 : 2);
				}
			}
		}
		lastBurst = burst;
	});
	const fire = (parent: Instance, name: string, rate: number, setup: (e: ParticleEmitter) => void) =>
		b.emitter(parent, name, rate, (e) => {
			e.Texture = FIRE4;
			flipbook(e, Enum.ParticleFlipbookLayout.Grid4x4);
			e.Brightness = 2.2;
			e.LightEmission = 0.12;
			e.Color = VIOLET_FIRE;
			e.Drag = 0.5;
			e.EmissionDirection = Enum.NormalId.Top;
			setup(e);
		});

	// Tiny bright cores pulse twice as they rise. The texture fades to zero at the edge.
	const sparks = (parent: Instance, name: string, rate: number, scale: number, setup: (e: ParticleEmitter) => void) =>
		b.emitter(parent, name, rate, (e) => {
			e.Texture = GLOW_DOT;
			e.Color = VIOLET_SPARK;
			e.LightEmission = 0.27;
			e.Brightness = 1.8;
			e.Size = seq([0, 0], [0.16, scale], [0.45, scale * 0.7], [0.64, scale * 0.8], [1, 0]);
			e.Transparency = seq([0, 1], [0.14, 0], [0.45, 0.32], [0.64, 0.06], [1, 1]);
			e.EmissionDirection = Enum.NormalId.Top;
			e.SpreadAngle = new Vector2(16, 16);
			setup(e);
		});

	const hd = head.Size.X;
	for (const { side, at, ew, cf, tiger } of eyeFrames(r)) {
		// Composite both lids, light and brow on a single face. The shadows fade at the temples.
		const [, , labels] = b.imagePart("DemonEye", new Vector3(ew * 2.1, ew * 1.85, 0.012), cf, head, [[Enum.NormalId.Front, TEX.mote]], 1.65, rgb(26, 6, 49));
		const shade = labels[0];
		function layer(id: string, w: number, h: number, y: number, angle: number, tint: Color3, z: number): ImageLabel {
			const img = new Instance("ImageLabel");
			img.BackgroundTransparency = 1;
			img.AnchorPoint = new Vector2(0.5, 0.5);
			img.Position = UDim2.fromScale(0.5, 0.5 + y);
			img.Size = UDim2.fromScale(w, h);
			img.Rotation = angle * side;
			img.Image = id;
			img.ImageColor3 = tint;
			img.ZIndex = z;
			img.Parent = shade;
			return img;
		}
		// Separate sockets leave the bridge clear. A soft falloff hides the painted iris
		// without a hard rim against the face.
		for (let i = 0; i < 3; i++) layer(TEX.mote, 1.21, tiger ? 0.79 : 1.05, 0, 11, rgb(13, 3, 27), 2);
		layer(TEX.eye, 0.71, 1.08, 0, 19, rgb(87, 16, 184), 3);
		layer(TEX.eye, 0.59, 0.78, 0, 19, rgb(144, 33, 255), 4);
		const iris = layer(TEX.eye, 0.51, 0.56, 0, 19, rgb(212, 146, 255), 5);
		// A steeper upper lid cuts a pointed inner corner and narrows the incandescent core.
		const lid = layer(TEX.eye, 0.79, 0.43, -0.068, 24, rgb(11, 3, 23), 6);
		lid.ImageTransparency = 0.1;
		b.anim.push((t) => { iris.ImageTransparency = 0.09 + math.sin(t * 3.8) * 0.09; });
		const trailDir = r.right.mul(side).add(UP.mul(0.4)).sub(r.look.mul(0.18)).Unit;
		const ea = b.att(head, at.add(r.right.mul(side * ew * 0.28)).add(UP.mul(0.09 * ew)), trailDir);
		fire(ea, "DemonEyeFire", 3, (e) => {
			e.EmissionDirection = Enum.NormalId.Right;
			e.Lifetime = new NumberRange(0.34, 0.55);
			e.Speed = new NumberRange(hd * 0.59, hd * 0.86);
			e.Size = flameSize(hd * 0.065, hd * 0.17);
			e.SpreadAngle = new Vector2(6, 6);
			e.Acceleration = UP.mul(hd * 0.66);
			e.ZOffset = 0.05;
			e.LockedToPart = true;
			e.LightEmission = 0.22;
		});
		const tail = b.att(head, ea.WorldPosition.add(trailDir.mul(hd * 0.34)), trailDir);
		const streak = b.beam(ea, tail, GLOW_DOT, new ColorSequence(rgb(145, 49, 255), rgb(63, 9, 198)), true);
		streak.Width0 = ew * 0.47;
		streak.Width1 = ew * 0.04;
		streak.Transparency = seq([0, 0.08], [0.45, 0.3], [1, 1]);
		streak.LightEmission = 0.48;
		b.onFull.push((full) => { streak.Enabled = full; });
	}


	for (const [pos, arm, side] of shoulders(r)) {
		const top = pos.add(r.right.mul(side * k * 0.46)).add(UP.mul(k * 0.33));
		if (robes) {
			// Redirect the shoulder and breath emitters to the two tiers of each wing.
			for (const outer of [false, true]) {
				const root = r.upper.Position.add(r.right.mul(side * r.h * (outer ? 0.545 : 0.365)))
					.sub(r.look.mul(r.h * 0.24)).add(UP.mul(r.h * (outer ? 0.155 : -0.07)));
				const axis = UP.add(r.right.mul(side * (outer ? 0.6 : 0.85)));
				fire(b.att(r.upper, root, axis), "DemonWingFire", outer ? 5 : 4, (e) => {
					e.Color = cseq([0, rgb(25, 4, 58)], [0.43, rgb(92, 15, 194)], [1, rgb(192, 56, 255)]);
					e.LightEmission = 0.075;
					e.Brightness = 1.85;
					e.EmissionDirection = Enum.NormalId.Right;
					e.Size = flameSize(r.h * 0.115, r.h * 0.242);
					e.Lifetime = new NumberRange(0.56, 0.83);
					e.Speed = new NumberRange(r.h * 0.23, r.h * 0.36);
					e.Acceleration = UP.mul(r.h * 0.34);
					e.SpreadAngle = new Vector2(11, 11);
					e.LockedToPart = true;
				});
			}
		} else {
			fire(b.att(arm, top, r.right.mul(side).add(UP.mul(0.75))), "DemonShoulderFire", 3, (e) => {
				e.Brightness = 1.25;
				e.Lifetime = new NumberRange(0.4, 0.6);
				e.Speed = new NumberRange(2 * s, 3 * s);
				e.SpreadAngle = new Vector2(12, 12);
				e.Acceleration = UP.mul(3 * s);
				e.EmissionDirection = Enum.NormalId.Right;
				e.Size = flameSize(k * 0.31, k * 0.86);
				e.ZOffset = -0.25 * k;
			});
		}
		const seam = top.add(r.look.mul(k * 0.18)).sub(UP.mul(k * 0.26));
		sparks(b.att(arm, seam), "DemonSeamSpark", 2, k * 0.23, (e) => {
			e.Lifetime = new NumberRange(1.2, 1.85);
			e.Speed = new NumberRange(k * 0.44, k * 1.02);
			e.Acceleration = r.right.mul(side * k * 0.55).add(UP.mul(k * 0.6));
		});
	}

	const rs = math.min(r.m * 1.23, r.h * 1.46);
	const outer = b.floor("DemonRune", TEX.rune, rs, rgb(174, 174, 255), 0.16, 1.25);
	const inner = b.floor("DemonRuneInner", TEX.rune, rs * 0.52, rgb(160, 135, 255), 0.48, 1.35);
	const obase = outer.C0;
	const ibase = inner.C0.mul(new CFrame(0, 0.025, 0));
	inner.C0 = ibase;
	b.anim.push((t) => {
		outer.C0 = obase.mul(CFrame.Angles(0, -t * 0.19, 0));
		inner.C0 = ibase.mul(CFrame.Angles(0, t * 0.32, 0));
	});
	const center = new Vector3(r.root.Position.X, r.sole + 0.1, r.root.Position.Z);
	const disc = b.part("DemonEmberDisc", BLOCK, new Vector3(rs * 0.66, 0.05, rs * 0.66), new CFrame(center), r.root, rgb(0, 0, 0), Enum.Material.SmoothPlastic);
	disc.Transparency = 1;
	sparks(disc, "DemonRuneSpark", 3, 0.46 * s, (e) => {
		e.Shape = Enum.ParticleEmitterShape.Disc;
		e.ShapeStyle = Enum.ParticleEmitterShapeStyle.Surface;
		e.Lifetime = new NumberRange(1.8, 2.55);
		e.Speed = new NumberRange(1.1 * s, 2.3 * s);
		e.Acceleration = UP.mul(0.8 * s);
		e.SpreadAngle = new Vector2(10, 10);
	});

	for (const foot of [r.lf, r.rf]) {
		const pos = new Vector3(foot.Position.X, r.sole + 0.1 * s, foot.Position.Z);
		const pad = b.part("DemonFootPad", BLOCK, new Vector3(1.2 * s, 0.1, 1.2 * s), new CFrame(pos), foot, rgb(0, 0, 0), Enum.Material.SmoothPlastic);
		pad.Transparency = 1;
		fire(pad, "DemonFootFire", 5, (e) => {
			e.Texture = GROUND4;
			e.Shape = Enum.ParticleEmitterShape.Disc;
			e.ShapeStyle = Enum.ParticleEmitterShapeStyle.Surface;
			e.Size = flameSize(0.58 * s, 0.92 * s);
			e.Lifetime = new NumberRange(0.38, 0.58);
			e.Speed = new NumberRange(0.75, 1.45);
			e.ZOffset = -0.5;
			e.Brightness = 4;
		});
	}
	for (const side of [-1, 1]) {
		const pos = center.add(r.right.mul(side * u * 0.79)).sub(r.look.mul(u * 0.16));
		// Redirect the flank flames to the moving cloth without increasing the particle budget.
		const hem = cloak?.IsA("MeshPart") ? cloak : undefined;
		const anchor = hem ? hem.CFrame.PointToWorldSpace(hem.Size.mul(new Vector3(side * 0.32, -0.41, 0.32))) : pos;
		fire(b.att(hem ?? r.root, anchor), hem ? "DemonCapeFire" : "DemonFlankFire", 4, (e) => {
			e.Size = flameSize(r.h * 0.16, r.h * 0.29);
			e.Lifetime = new NumberRange(0.57, 0.77);
			e.Speed = new NumberRange(r.h * 0.3, r.h * 0.42);
			e.SpreadAngle = new Vector2(8, 8);
			e.Acceleration = UP.mul(r.h * 0.5);
			if (hem) {
				e.Color = cseq([0, rgb(13, 4, 22)], [0.55, rgb(56, 10, 103)], [1, rgb(138, 38, 234)]);
				e.LightEmission = 0;
				e.Size = flameSize(r.h * 0.19, r.h * 0.37);
				e.LockedToPart = true;
			}
			e.ZOffset = hem ? 0.08 : -0.36;
		});
	}
	b.emitter(b.att(r.root, center.sub(r.look.mul(u * 0.43))), "DemonSmoke", 1, (e) => {
		e.Texture = SMOKE;
		e.Color = new ColorSequence(rgb(10, 4, 16), rgb(36, 10, 52));
		e.Lifetime = new NumberRange(1.4, 2);
		e.Speed = new NumberRange(s, 1.8 * s);
		e.Acceleration = UP.mul(s);
		e.EmissionDirection = Enum.NormalId.Top;
		e.Size = seq([0, r.h * 0.18], [1, r.h * 0.4]);
		e.Transparency = seq([0, 1], [0.3, 0.75], [1, 1]);
		e.Rotation = new NumberRange(0, 360);
		e.RotSpeed = new NumberRange(-25, 25);
		e.LightEmission = 0;
		e.ZOffset = -1;
	});
	return b.handle();
}

/** Builds the look of a version on a general model; undefined for normal, an unknown id, or while body parts are missing. */
export function buildLook(mutationId: string, model: Model): LookHandle | undefined {
	// A streamed stand can have its torso before its hands. Retry on the next LOD tick.
	if (mutationId !== "holy" && model.GetAttribute("CharId") !== undefined &&
		(!model.FindFirstChild("RightHand") || !model.FindFirstChild("LeftHand"))) return undefined;
	const rig = readRig(model);
	if (rig === undefined) return undefined;
	if (mutationId === "silver" || mutationId === "gold") {
		const build = new Build(rig);
		addRim(build, mutationId);
		equipMetal(build, wearsDemonRobes(rig), TEX.star, mutationId);
		equipSignature(build, mutationId);
		return build.handle();
	}
	if (mutationId === "thunder") return buildThunder(rig);
	if (mutationId === "holy") return buildHoly(rig);
	if (mutationId === "demon") return buildDemon(rig);
	return undefined;
}
