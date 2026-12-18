// Client: the look of a general's mutation (異變) version, built from local instances inside the stand/escort model so it
// dies with the model and follows the escort. Quality target: the three paid generals (inferno / violet lightning / gale).
//   gold    real gold armour plates (no body tint): cuirass with heart mirror, tassets, greaves, layered pauldrons, bracers,
//           knee cops and an engraved crest; each plate is a dark under-layer, engraved Foil gold and a bright Foil rim.
//   thunder blue-white textured lightning (the lightning general's technique, calmer): thin forked arcs on the shoulder
//           blades, a navy cape with a ForceField energy face and bolts down it, arcs at the soles, a ForceField body shell.
//   holy    Tyrael-like wings of sharp light-feather blades (long/short layers with gaps) that sway, a rune halo, motes.
//   demon   sculpted armour, violet eye trails, inferno flipbooks and rising sparks on counter-rotating sigils.
// Everything is sized from the body itself (shoulder span, arm thickness, body height), so 許褚 gets bigger pieces than 諸葛亮.
// Textures: tools/make-mutation-textures.mjs, tools/make-thunder-textures.mjs. LOD lives in mutationFx.client.ts.
import { equipDemonArmor } from "./demonArmor";
import { FIRE4, flameSize, flipbook } from "./infernoPreviewFx";
import { GLOW_DOT } from "./lightningPreviewFx";

const TEX = {
	star: "rbxassetid://121311639123543",
	mote: "rbxassetid://81149831794444",
	crest: "rbxassetid://115446904736908",
	quill: "rbxassetid://73011303706329",
	capeA: "rbxassetid://101227405031164",
	capeB: "rbxassetid://83290768419827",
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

// ---------------------------------------------------------------------------------------------------------- gold
const GOLD = rgb(255, 214, 96);
const GOLD_DEEP = rgb(240, 182, 64);
const GOLD_DARK = rgb(126, 74, 10);
const GOLD_HI = rgb(255, 236, 150);
const RUBY = rgb(200, 20, 36);

function buildGold(r: Rig): LookHandle {
	const b = new Build(r);
	const k = r.k;
	// gold v3: no body tint (it read as yellow paint); real gold plates instead. Every plate is a dark engraved under-layer, the
	// engraved Foil gold plate and a bright Foil rim, so lit faces flash and edges stay bright while the recesses stay dark.
	// a light champagne wash over the cloth and armour so the gold plates sit on a warm base (not a gold paint)
	b.tint(rgb(255, 238, 205));
	// cuirass: a curved breastplate with a bright centre ridge and a round heart mirror (護心鏡)
	{
		const cc = r.upper.Position.sub(UP.mul(r.upper.Size.Y * 0.14));
		const only = new RaycastParams();
		only.FilterType = Enum.RaycastFilterType.Include;
		only.FilterDescendantsInstances = [r.upper];
		const ray = game.Workspace.Raycast(cc.add(r.look.mul(r.u * 3)), r.look.mul(-r.u * 6), only);
		const hit = ray !== undefined ? ray.Position : cc.add(r.look.mul(r.upper.Size.Z * 0.5));
		const W = r.upper.Size.X * 0.8;
		const H = r.upper.Size.Y * 0.5;
		const D = r.upper.Size.Z * 0.36;
		const c = hit.sub(r.look.mul(D * 0.32));
		const cf = CFrame.lookAt(c, c.add(r.look), UP);
		b.part("GoldCuirassUnder", BALL, new Vector3(W * 1.05, H * 1.05, D), cf, r.upper, GOLD_DARK, Enum.Material.Metal);
		b.gold("GoldCuirass", BALL, new Vector3(W, H, D), cf.mul(new CFrame(0, 0, -D * 0.05)), r.upper, GOLD);
		b.part("GoldCuirassRidge", BALL, new Vector3(W * 0.07, H * 0.92, D * 1.06), cf.mul(new CFrame(0, 0, -D * 0.05)), r.upper, GOLD_HI, Enum.Material.Metal).Reflectance = 0.25;
		const mp = hit.add(r.look.mul(D * 0.16)).add(UP.mul(H * 0.08));
		const md = W * 0.36;
		b.part("GoldMirrorRim", CYL, new Vector3(D * 0.08, md * 1.16, md * 1.16), discCf(mp, r.look), r.upper, GOLD_DARK, Enum.Material.Metal);
		b.gold("GoldMirror", CYL, new Vector3(D * 0.1, md, md), discCf(mp.add(r.look.mul(D * 0.03)), r.look), r.upper, GOLD);
		b.part("GoldMirrorFace", CYL, new Vector3(D * 0.06, md * 0.6, md * 0.6), discCf(mp.add(r.look.mul(D * 0.07)), r.look), r.upper, GOLD_HI, Enum.Material.Metal).Reflectance = 0.35;
	}
	// tassets: five gold plates hanging from the belt (three in front, one on each hip), flared a little at the bottom
	{
		const top = r.lower.Position.add(UP.mul(r.lower.Size.Y * 0.2));
		const lh = r.h * 0.13;
		const lw = r.lower.Size.X * 0.34;
		const th = math.max(0.04, r.u * 0.03);
		for (const [x, yaw] of [[-0.34, 0], [0, 0], [0.34, 0], [-0.56, 70], [0.56, -70]] as [number, number][]) {
			const p0 = top.add(r.right.mul(yaw === 0 ? x * r.lower.Size.X : 0));
			const dir = CFrame.Angles(0, math.rad(yaw), 0).mul(new CFrame(Vector3.zero, r.look)).LookVector;
			const [hit] = surface(r, p0.add(dir.mul(r.u * 3)), dir.mul(-1), p0.add(dir.mul(r.lower.Size.Z * 0.5)));
			const piv = CFrame.lookAt(hit.add(dir.mul(th)), hit.add(dir.mul(2)), UP).mul(CFrame.Angles(math.rad(7), 0, 0));
			const cf = piv.mul(new CFrame(0, -lh * 0.5, 0));
			b.part("GoldTassetUnder", BLOCK, new Vector3(lw * 1.08, lh * 1.04, th), cf.mul(new CFrame(0, 0, th * 0.6)), r.lower, GOLD_DARK, Enum.Material.Metal);
			b.gold("GoldTasset", BLOCK, new Vector3(lw, lh, th), cf, r.lower, GOLD);
			b.part("GoldTassetRim", BLOCK, new Vector3(lw * 1.1, lh * 0.12, th * 1.4), piv.mul(new CFrame(0, -lh * 0.06, 0)), r.lower, GOLD_HI, Enum.Material.Metal).Reflectance = 0.3;
			b.part("GoldTassetHem", BLOCK, new Vector3(lw * 1.04, lh * 0.08, th * 1.3), piv.mul(new CFrame(0, -lh * 0.96, 0)), r.lower, GOLD_HI, Enum.Material.Metal).Reflectance = 0.3;
		}
	}
	// greaves: gold shin guards with a bright top rim and a dark lower edge
	for (const leg of [r.lll, r.rll]) {
		const d = math.max(leg.Size.X, leg.Size.Z) * 1.14;
		const axis = leg.CFrame.UpVector;
		const len = leg.Size.Y * 0.62;
		const mid = leg.Position.sub(axis.mul(leg.Size.Y * 0.1));
		b.gold("GoldGreave", CYL, new Vector3(len, d, d), discCf(mid, axis), leg, GOLD);
		b.part("GoldGreaveRim", CYL, new Vector3(len * 0.12, d * 1.08, d * 1.08), discCf(mid.add(axis.mul(len * 0.46)), axis), leg, GOLD_HI, Enum.Material.Metal).Reflectance = 0.3;
		b.part("GoldGreaveEdge", CYL, new Vector3(len * 0.1, d * 1.08, d * 1.08), discCf(mid.sub(axis.mul(len * 0.46)), axis), leg, GOLD_DARK, Enum.Material.Metal);
	}
	// layered pauldrons: three stepped lames, each a dark under-lip, a gold plate and a bright raised rim; a crest ridge with a
	// ruby stud on top and a row of rivets along the lowest lame
	for (const [pos, arm, side] of shoulders(r)) {
		const off = shoulderOffset(r, k * 1.2);
		const c = pos.add(r.right.mul(side * off)).add(UP.mul(k * 0.08));
		const base = CFrame.lookAt(c, c.add(r.look));
		for (let i = 0; i < 3; i++) {
			const w = k * (1.28 - 0.1 * i);
			const hgt = k * 0.34;
			const cf = base.mul(new CFrame(side * k * (0.02 + 0.2 * i), -k * 0.21 * i, 0)).mul(CFrame.Angles(0, 0, -side * (0.12 + 0.22 * i)));
			b.part("GoldUnder", BALL, new Vector3(w * 1.04, hgt * 0.85, w * 0.98), cf.mul(new CFrame(0, -hgt * 0.16, 0)), arm, GOLD_DARK, Enum.Material.Metal);
			b.gold("GoldLame", BALL, new Vector3(w, hgt, w * 0.92), cf, arm, i === 0 ? GOLD : GOLD_DEEP.Lerp(GOLD, 0.6 - i * 0.15));
			b.part("GoldRim", BALL, new Vector3(w * 1.06, hgt * 0.22, w * 0.99), cf.mul(new CFrame(0, -hgt * 0.2, 0)), arm, GOLD_HI, Enum.Material.Metal);
			if (i === 2) {
				for (let j = -2; j <= 2; j++) {
					const rp = cf.mul(CFrame.Angles(0, j * 0.42, 0)).mul(new CFrame(side * w * 0.5, -hgt * 0.2, 0)).Position;
					b.part("GoldRivet", BALL, Vector3.one.mul(k * 0.085), new CFrame(rp), arm, GOLD_HI, Enum.Material.Metal);
				}
			}
		}
		const ridge = base.mul(new CFrame(side * k * 0.02, k * 0.17, 0));
		b.gold("GoldRidge", BALL, new Vector3(k * 0.16, k * 0.2, k * 1.05), ridge, arm, GOLD_HI);
		b.part("GoldStud", BALL, Vector3.one.mul(k * 0.18), ridge.mul(new CFrame(0, k * 0.08, -k * 0.2)), arm, GOLD_HI, Enum.Material.Metal).Reflectance = 0.35;
	}
	// engraved gold crest standing on the helmet above the forehead (front and a darker back layer for thickness)
	const hd = math.max(r.head.Size.X, r.head.Size.Z);
	{
		const probe = r.head.Position.add(UP.mul(r.head.Size.Y * 0.22)).add(r.look.mul(hd * 2));
		const [hit, nrm] = surface(r, probe, r.look.mul(-1), r.head.Position.add(r.look.mul(r.head.Size.Z * 0.45)));
		const cw = hd * 1.0;
		const chh = cw * 0.75;
		const n = nrm.Dot(r.look) > 0.2 ? nrm.sub(UP.mul(nrm.Dot(UP))).Unit : r.look;
		const gem = hit.add(n.mul(hd * 0.03));
		const centre = gem.add(UP.mul(chh * 0.1));
		const cf = CFrame.lookAt(centre, centre.add(n), UP).mul(CFrame.Angles(math.rad(-12), 0, 0));
		b.imagePart("GoldCrestBack", new Vector3(cw, chh, 0.02), cf.mul(new CFrame(0, -chh * 0.012, hd * 0.035)), r.head, [[Enum.NormalId.Front, TEX.crest], [Enum.NormalId.Back, TEX.crest]], 1, rgb(110, 64, 10));
		b.imagePart("GoldCrest", new Vector3(cw, chh, 0.02), cf, r.head, [[Enum.NormalId.Front, TEX.crest]], 1.25);
	}
	// belt plaque: rim, plate, inner ring, ruby
	{
		const lc = r.lower.Position.add(UP.mul(r.lower.Size.Y * 0.15));
		const [hit, nrm] = surface(r, lc.add(r.look.mul(r.u * 3)), r.look.mul(-1), lc.add(r.look.mul(r.lower.Size.Z * 0.5)));
		const n = nrm.Dot(r.look) > 0.3 ? nrm : r.look;
		const d = r.u * 0.5;
		const at = (x: number) => hit.add(n.mul(d * x));
		b.part("GoldPlaque", CYL, new Vector3(d * 0.12, d * 1.08, d * 1.08), discCf(at(0.03), n), r.lower, GOLD_DARK, Enum.Material.Metal);
		b.gold("GoldPlaque", CYL, new Vector3(d * 0.12, d, d), discCf(at(0.09), n), r.lower, GOLD);
		b.part("GoldPlaque", CYL, new Vector3(d * 0.06, d * 0.72, d * 0.72), discCf(at(0.16), n), r.lower, GOLD_HI, Enum.Material.Metal);
		b.part("GoldPlaque", CYL, new Vector3(d * 0.06, d * 0.6, d * 0.6), discCf(at(0.18), n), r.lower, GOLD_DEEP, Enum.Material.Metal);
		b.part("GoldGem", BALL, new Vector3(d * 0.26, d * 0.26, d * 0.18), CFrame.lookAt(at(0.24), at(0.24).add(n)), r.lower, RUBY, Enum.Material.Glass).Reflectance = 0.2;
	}
	// bracers: wide band with dark edge rings and a bright middle ring
	for (const arm of [r.lla, r.rla]) {
		const d = math.max(arm.Size.X, arm.Size.Z) * 1.16;
		const axis = arm.CFrame.UpVector;
		const len = math.max(0.4, arm.Size.Y * 0.5);
		const cf = (off: number) => discCf(arm.Position.add(axis.mul(off)), axis);
		const mid = -arm.Size.Y * 0.05;
		b.gold("GoldBracer", CYL, new Vector3(len, d, d), cf(mid), arm, GOLD);
		b.part("GoldBracerRing", CYL, new Vector3(len * 0.14, d * 1.08, d * 1.08), cf(mid), arm, GOLD_HI, Enum.Material.Metal);
		for (const e of [-1, 1]) b.part("GoldBracerEdge", CYL, new Vector3(len * 0.14, d * 1.1, d * 1.1), cf(mid + e * len * 0.46), arm, GOLD_DARK, Enum.Material.Metal);
	}
	// knee cops on the front of the lower legs, a rim and a rivet
	for (const leg of [r.lll, r.rll]) {
		const kp = leg.Position.add(UP.mul(leg.Size.Y * 0.32));
		const [hit, nrm] = surface(r, kp.add(r.look.mul(r.u * 3)), r.look.mul(-1), kp.add(r.look.mul(leg.Size.Z * 0.5)));
		const n = nrm.Dot(r.look) > 0.3 ? nrm : r.look;
		const d = math.max(leg.Size.X, 0.4) * 0.95;
		const c = hit.add(n.mul(d * 0.02));
		b.part("GoldKneeRim", BALL, new Vector3(d * 1.1, d * 0.95, d * 0.34), CFrame.lookAt(c, c.add(n)), leg, GOLD_DARK, Enum.Material.Metal);
		b.gold("GoldKnee", BALL, new Vector3(d, d * 0.85, d * 0.4), CFrame.lookAt(c.add(n.mul(d * 0.04)), c.add(n)), leg, GOLD);
		b.part("GoldRivet", BALL, Vector3.one.mul(d * 0.18), new CFrame(c.add(n.mul(d * 0.22))), leg, GOLD_HI, Enum.Material.Metal);
	}
	b.floor("GoldGlow", TEX.mote, r.m * 1.15, rgb(255, 205, 80), 0.5, 1.4);
	// twinkling four-point glints on the armour
	const glint = (parent: BasePart, rate: number, size: number) =>
		b.emitter(parent, "GoldGlint", rate, (e) => {
			e.Texture = TEX.star;
			e.Color = new ColorSequence(rgb(255, 228, 140), rgb(255, 255, 240));
			e.Lifetime = new NumberRange(0.5, 0.9);
			e.Speed = new NumberRange(0, 0);
			e.Size = seq([0, 0], [0.4, size], [1, 0]);
			e.Transparency = seq([0, 0], [0.7, 0.05], [1, 1]);
			e.Rotation = new NumberRange(-15, 15);
			e.RotSpeed = new NumberRange(-30, 30);
			e.LightEmission = 1;
			e.Brightness = 2;
			e.ZOffset = 0.6;
			e.Shape = Enum.ParticleEmitterShape.Box;
			e.ShapeStyle = Enum.ParticleEmitterShapeStyle.Surface;
		});
	glint(r.upper, 4, r.m * 0.16);
	glint(r.lua, 1.5, r.m * 0.13);
	glint(r.rua, 1.5, r.m * 0.13);
	glint(r.lower, 1.5, r.m * 0.13);
	glint(r.head, 1, r.m * 0.12);
	// shimmer sweep: a band of light glints runs down the armour from the crest to the knees every few seconds
	// the band is a thin invisible slab moved down the body; its volume emits the glints
	const slab = b.part("GoldSweepSlab", BLOCK, new Vector3(r.u * 1.3, 0.15, r.u * 0.9), r.root.CFrame, r.root, rgb(255, 255, 255), Enum.Material.SmoothPlastic);
	slab.Transparency = 1;
	const sweep = b.emitter(slab, "GoldSweep", 0, (e) => {
		e.Texture = TEX.star;
		e.Color = new ColorSequence(rgb(255, 240, 180), rgb(255, 255, 250));
		e.Lifetime = new NumberRange(0.25, 0.4);
		e.Speed = new NumberRange(0, 0);
		e.Size = seq([0, 0], [0.4, r.m * 0.1], [1, 0]);
		e.Transparency = seq([0, 0.1], [1, 1]);
		e.LightEmission = 1;
		e.Brightness = 3;
		e.ZOffset = 0.8;
		e.LockedToPart = true;
		e.Shape = Enum.ParticleEmitterShape.Box;
		e.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume;
	});
	const slabWeld = slab.FindFirstChildOfClass("Weld") as Weld;
	const yTop = r.headTop - r.root.Position.Y - r.h * 0.12;
	const yBot = r.sole + r.h * 0.2 - r.root.Position.Y;
	let full = false;
	b.onFull.push((f) => {
		full = f;
	});
	b.anim.push((t) => {
		const ph = (t % 3.2) / 0.7;
		if (!full || ph > 1) {
			sweep.Rate = 0;
			return;
		}
		sweep.Rate = 45;
		slabWeld.C0 = new CFrame(0, yTop + (yBot - yTop) * ph, -r.u * 0.15);
	});
	return b.handle();
}

// -------------------------------------------------------------------------------------------------------- thunder
const TH_CORE = rgb(235, 248, 255);
const TH_MID = rgb(140, 215, 255);
const TH_OUT = rgb(60, 140, 255);
const TH_SPARK = cseq([0, TH_CORE], [0.5, TH_MID], [1, TH_OUT]);
const TH_BEAM = new ColorSequence(rgb(190, 232, 255), rgb(70, 150, 255));

function buildThunder(r: Rig): LookHandle {
	const b = new Build(r);
	const s = r.s;
	const u = r.u;
	b.tint(rgb(150, 186, 255));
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
		to: Attachment;
		aim: () => void;
		clock: number;
		width: number;
	}
	const slots: Slot[] = [];
	const slot = (from: Attachment, to: Attachment, width: number, aim: () => void) => {
		const beam = b.beam(from, to, TEX.beams[0], TH_BEAM, true);
		beam.Segments = 6;
		// partly alpha-blended so the blue still reads on the bright city floor and sky
		beam.LightEmission = 0.6;
		slots.push({ beam, to, aim, clock: 0, width });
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

	// blue energy shell: a faint Neon copy of each torso and limb part, slightly larger, wraps the body in a blue-white glow
	// whose edges read as a blue outline from far away (static, so it also shows at mid distance and in low quality)
	// every visible body mesh except the head (face) and the root, including extra pieces such as 許褚's tiger pelt
	for (const src of r.model.GetChildren()) {
		if (!src.IsA("MeshPart") || src.Name === "Head" || src.Name === "HumanoidRootPart" || src.Transparency >= 1) continue;
		const c = src.Clone();
		for (const ch of c.GetChildren()) ch.Destroy();
		c.Name = "ThunderShell";
		c.Size = src.Size.mul(1.07);
		c.Material = Enum.Material.Neon;
		c.Color = rgb(80, 160, 255);
		c.Transparency = 0.8;
		// a textured mesh (許褚 has no SurfaceAppearance) would draw its texture instead of the glow
		c.TextureID = "";
		c.Anchored = false;
		c.CanCollide = false;
		c.CanQuery = false;
		c.CanTouch = false;
		c.Massless = true;
		c.CastShadow = false;
		c.CFrame = src.CFrame;
		const w = new Instance("Weld");
		w.Part0 = src;
		w.Part1 = c;
		w.Parent = c;
		c.Parent = b.folder;
	}

	// lightning cape: a navy cape with a shimmering blue energy face hangs from the shoulder blades and flares to a hem behind
	// the knees; thin bolts run down it and arcs crackle on the hem
	const [topC] = backAt(0, shoulderY - u * 0.05);
	const hemY = r.sole + r.h * 0.2;
	const hemCentre = new Vector3(topC.X, hemY, topC.Z).sub(r.look.mul(u * 0.45));
	// the cape is a painted image (tools/make-mutation-textures.mjs cape_th_a/b: navy cloth flaring to a jagged hem, a cyan
	// outline and forked bolts); near, the two variants swap every 0.06-0.12 s so the bolts crackle
	let capeLabels: ImageLabel[] = [];
	{
		const top = topC.sub(r.look.mul(u * 0.22)).add(UP.mul(u * 0.12));
		const bot = hemCentre.sub(UP.mul(u * 0.05)).sub(r.look.mul(u * 0.3));
		const len = bot.sub(top).Magnitude;
		const upv = top.sub(bot).Unit;
		const wide = u * 1.75;
		const cf = CFrame.fromMatrix(top.add(bot).mul(0.5), r.right, upv);
		const [, , labels] = b.imagePart("ThunderCape", new Vector3(wide, len, 0.02), cf, r.upper, [[Enum.NormalId.Back, TEX.capeA], [Enum.NormalId.Front, TEX.capeA]], 1.3);
		capeLabels = labels;
	}
	const tops: Attachment[] = [];
	for (const x of [-0.3, 0, 0.3]) tops.push(b.att(r.upper, topC.add(r.right.mul(x * u)).sub(r.look.mul(u * 0.16))));
	const hem: Attachment[] = [];
	for (let i = 0; i < 4; i++) {
		const x = (-0.5 + i / 3) * u * 1.4;
		const a = b.att(r.lower, hemCentre.add(r.right.mul(x)).sub(r.look.mul(u * 0.06)));
		hem.push(a);
		arcFlip(a, "ThunderHemArc", 1.5, 0.9, 1.6);
	}
	for (let i = 0; i < 3; i++) {
		const from = tops[i];
		const to = b.att(r.lower, hemCentre);
		slot(from, to, 1.0 * s, () => {
			const h = hem[rng.NextInteger(0, hem.size() - 1)];
			to.Position = h.Position.add(new Vector3(rand(-0.1, 0.1) * u, rand(-0.05, 0.15) * u, 0));
		});
	}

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
	let capeClock = 0;
	let capeB = false;
	b.anim.push((t) => {
		const dt = t - last;
		last = t;
		if (!full) return;
		capeClock -= dt;
		if (capeClock <= 0) {
			capeClock = rand(0.06, 0.12);
			capeB = !capeB;
			for (const l of capeLabels) l.Image = capeB ? TEX.capeB : TEX.capeA;
		}
		for (const x of slots) {
			x.clock -= dt;
			if (x.clock > 0) continue;
			x.clock = rand(0.05, 0.09);
			// calmer than the lightning general: about a third of the re-rolls leave the beam dark
			x.beam.Enabled = rng.NextNumber() < 0.68;
			if (!x.beam.Enabled) continue;
			x.beam.Texture = TEX.beams[rng.NextInteger(0, 2)];
			x.beam.CurveSize0 = rand(-0.3, 0.3) * u;
			x.beam.CurveSize1 = rand(-0.3, 0.3) * u;
			x.beam.Width0 = rand(0.6, 1.2) * x.width;
			x.beam.Width1 = rand(0.6, 1.2) * x.width;
			x.beam.Brightness = rand(3, 5);
			x.aim();
		}
	});
	return b.handle();
}

// ---------------------------------------------------------------------------------------------------------- holy
const HOLY_TENDRIL = cseq([0, rgb(255, 242, 205)], [1, rgb(255, 196, 96)]);

function buildHoly(r: Rig): LookHandle {
	const b = new Build(r);
	const u = r.u;
	b.tint(rgb(255, 247, 228));
	// wings: Tyrael-like ribbon tendrils fanning from the upper back in a wide V. Outer layer: 7 long tendrils from up-out to
	// slightly down-out; inner layer: 3 shorter, brighter ones. Each is a curved camera-facing beam (bowing upward, tip curling
	// down) whose tip sways with its own phase. The tips stay below the head top, so the lifted name tag is never covered.
	const shoulderY = (r.shoulderL.Y + r.shoulderR.Y) * 0.5;
	const cy = shoulderY - u * 0.12;
	const probe = new Vector3(r.upper.Position.X, cy, r.upper.Position.Z);
	const [back] = surface(r, probe.sub(r.look.mul(u * 3)), r.look, probe.sub(r.look.mul(r.upper.Size.Z * 0.5)));
	const L = r.h * 1.2;
	const maxUp = r.headTop - r.h * 0.06;
	interface Tendril {
		tip: Attachment;
		base: Vector3;
		amp: Vector3;
		ph: number;
		hz: number;
		beam: Beam;
		c0: number;
		c1: number;
	}
	const tendrils: Tendril[] = [];
	const backDir = r.look.mul(-1);
	const spec: [number, number, number, boolean][] = [
		// angle above horizontal (deg), length factor, width factor, inner
		// long and short blades alternate so the wing reads as layered feathers with clear gaps between them
		[56, 0.8, 0.9, false],
		[46, 1, 1, false],
		[36, 0.82, 0.95, false],
		[26, 1, 1, false],
		[16, 0.8, 0.95, false],
		[6, 0.9, 0.95, false],
		[-4, 0.66, 0.85, false],
		[-14, 0.56, 0.8, false],
		[40, 0.5, 1.1, true],
		[24, 0.54, 1.15, true],
		[9, 0.5, 1.1, true],
		[-6, 0.42, 1, true],
	];
	for (const side of [-1, 1]) {
		const rootBase = back.add(backDir.mul(u * 0.12)).add(r.right.mul(side * u * 0.14));
		spec.forEach(([deg, lf, wf, inner], i) => {
			const a = math.rad(deg);
			// roots spread a little along the shoulder blade (higher tendrils grow from higher up), not from one point
			const rootPos = rootBase.add(UP.mul(u * 0.5 * math.sin(a))).add(r.right.mul(side * u * 0.06 * math.cos(a)));
			const dir = r.right.mul(side * math.cos(a)).add(UP.mul(math.sin(a))).add(backDir.mul(0.28)).Unit;
			let len = L * lf;
			// shorten (never bend) a tendril whose tip would rise above the head top
			if (dir.Y > 0.01) len = math.max(L * 0.4, math.min(len, (maxUp - rootPos.Y) / dir.Y));
			const tipPos = rootPos.add(dir.mul(len));
			// root axis bows the tendril upward; tip axis curls it outward and down
			// perpendicular to the tendril in the wing plane, pointing up/inward: both control points sit on that side, so the
			// tendril arches up and its tip droops outward
			const perp = r.right.mul(-side * math.sin(a)).add(UP.mul(math.cos(a))).Unit;
			const up0 = dir.add(perp.mul(0.6)).Unit;
			const out1 = dir.sub(perp.mul(0.75)).Unit;
			const root = b.att(r.upper, rootPos, up0);
			const tip = b.att(r.upper, tipPos, out1);
			// a sharp light-feather blade (quill texture: hard white spine, narrow gold vanes, pointed tip, no outer glow),
			// mostly alpha-blended so it keeps its contrast against a bright sky
			const beam = b.beam(root, tip, TEX.quill, HOLY_TENDRIL, false);
			beam.Segments = 12;
			const w = r.h * 0.052 * wf;
			beam.Width0 = w * 0.75;
			beam.Width1 = w * 1.1;
			beam.CurveSize0 = len * 0.28;
			beam.CurveSize1 = len * 0.16;
			beam.Brightness = inner ? 1.5 : 1.2;
			beam.Transparency = seq([0, 0], [1, 0]);
			beam.ZOffset = inner ? 0.3 : 0;
			beam.LightEmission = inner ? 0.25 : 0.1;
			const amp = r.right.mul(side * 0.06).add(UP.mul(0.1)).add(backDir.mul(0.05)).mul(len);
			tendrils.push({ tip, base: tip.Position, amp: r.upper.CFrame.VectorToObjectSpace(amp), ph: i * 0.55 + (side > 0 ? 0.3 : 0), hz: 0.7 + (i % 3) * 0.08, beam, c0: len * 0.28, c1: len * 0.16 });
		});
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
			const w = math.sin(t * x.hz * math.pi * 2 * 0.5 + x.ph);
			x.tip.Position = x.base.add(x.amp.mul(w));
			x.beam.CurveSize0 = x.c0 * (1 + 0.12 * w);
			x.beam.CurveSize1 = x.c1 * (1 - 0.3 * w);
		}
	});
	// halo: a rune ring tilted towards the city camera above the head, slowly turning and bobbing
	const hd = math.max(r.head.Size.X, r.head.Size.Z);
	const hs = hd * 1.3;
	const hpos = new Vector3(r.head.Position.X, r.headTop + r.h * 0.035, r.head.Position.Z).sub(r.look.mul(hd * 0.05));
	const [, hweld] = b.imagePart("HolyHalo", new Vector3(hs, 0.03, hs), CFrame.lookAt(hpos, hpos.add(r.look), UP), r.head, [[Enum.NormalId.Top, TEX.halo], [Enum.NormalId.Bottom, TEX.halo]], 2);
	const hbase = hweld.C0.mul(CFrame.Angles(math.rad(-30), 0, 0));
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

function buildDemon(r: Rig): LookHandle {
	const b = new Build(r);
	const { k, s, u, head } = r;
	equipDemonArmor(b, r);

	// Per second: 2 × (4 eye + 6 shoulder + 3 seam + 8 sole + 4 flank) + 9 rune + 1 smoke = 60.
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

	// Aim at the painted eyes below the brows. Keep each outer corner higher than its inner corner.
	const hd = head.Size.X;
	const mesh = head.IsA("MeshPart") ? head.MeshId : "";
	// Per-mesh offsets from frontal A/B captures. The tiger eyes sit above the rig head centre.
	const tiger = mesh === "rbxassetid://133787127484449";
	const xRatio = tiger ? 0.215 : mesh === "rbxassetid://134576361191417" ? 0.161 : mesh === "rbxassetid://122399670216232" ? 0.196 : 0.18;
	const eyeCenter = head.Position.add(UP.mul(head.Size.Y * (tiger ? 0.377 : -0.165)));
	for (const side of [-1, 1]) {
		const ep = eyeCenter.add(r.right.mul(side * hd * xRatio));
		const [hit, nrm] = surface(r, ep.add(r.look.mul(hd * 2)), r.look.mul(-1), ep.add(r.look.mul(head.Size.Z * 0.5)));
		const n = nrm.Dot(r.look) > 0.5 ? nrm : r.look;
		const at = tiger ? ep.add(r.look.mul(head.Size.Z * 0.85)) : hit.add(n.mul(mesh === "rbxassetid://122399670216232" ? 0.095 : 0.028));
		const ew = hd * (tiger ? 0.235 : 0.3);
		const cf = CFrame.lookAt(at, at.add(tiger ? r.look.add(r.right.mul(side * 0.28)) : n), UP);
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
		fire(ea, "DemonEyeFire", 4, (e) => {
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
		fire(b.att(arm, top), "DemonShoulderFire", 6, (e) => {
			e.Size = flameSize(k * 0.31, k * 0.8);
			e.Lifetime = new NumberRange(0.4, 0.6);
			e.Speed = new NumberRange(2 * s, 3 * s);
			e.SpreadAngle = new Vector2(12, 12);
			e.Acceleration = UP.mul(3 * s);
			e.ZOffset = -0.25 * k;
		});
		const seam = top.add(r.look.mul(k * 0.48)).sub(UP.mul(k * 0.26));
		sparks(b.att(arm, seam), "DemonSeamSpark", 3, k * 0.36, (e) => {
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
	sparks(disc, "DemonRuneSpark", 9, 0.46 * s, (e) => {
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
		fire(pad, "DemonFootFire", 8, (e) => {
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
		fire(b.att(r.root, pos), "DemonFlankFire", 4, (e) => {
			e.Size = flameSize(r.h * 0.16, r.h * 0.29);
			e.Lifetime = new NumberRange(0.57, 0.77);
			e.Speed = new NumberRange(r.h * 0.3, r.h * 0.42);
			e.SpreadAngle = new Vector2(8, 8);
			e.Acceleration = UP.mul(r.h * 0.5);
			e.ZOffset = -0.36;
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
	const rig = readRig(model);
	if (rig === undefined) return undefined;
	if (mutationId === "gold") return buildGold(rig);
	if (mutationId === "thunder") return buildThunder(rig);
	if (mutationId === "holy") return buildHoly(rig);
	if (mutationId === "demon") return buildDemon(rig);
	return undefined;
}
