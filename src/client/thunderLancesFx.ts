// 槍必殺「究極雷槍連鎖陣」, ported from 00GameDevs "Ultimate Thunder Lance Array" (MIT, docs/THIRD-PARTY.md). Textures:
// tools/make-lance-textures.mjs. Timing and size come from shared/thunderLances. Everything is a function of the age,
// so any moment can be held (Studio: workspace attribute QALanceAge). One rig per caster, pooled.
import { STREAK as THRUST_STREAK } from "./galeWind";
import { LANCE_AHEAD, LANCE_ERUPT, LANCE_HITS, LANCE_IMPACTS, LANCE_OFFSETS, LANCE_RADIUS, LANCE_SUSTAIN_END, LANCE_TIME, lanceTickAt } from "shared/thunderLances";
import { BEAM_1, BEAM_2, BEAM_3, GROUND } from "./lightningPreviewFx";
import { ultimateLook } from "./ultimateTier";

const RunService = game.GetService("RunService");
const SEAL = "rbxassetid://73367590695549";
const CRACKS = "rbxassetid://106685713840707";
const NET_A = "rbxassetid://99409602275229";
const NET_B = "rbxassetid://82506680819648";
const DARK = "rbxassetid://119558738708628";
const BOLTS = ["rbxassetid://82123231271521", "rbxassetid://137478767475526", "rbxassetid://93374506783252"];
const BLADE = "rbxassetid://126262234114961";
const RING = "rbxassetid://118812223901353";
const HALO = "rbxassetid://137274719568264";
const CLOUD = "rbxassetid://93157732544746";
const STREAK = "rbxassetid://123760981906574";
const FLARE = "rbxassetid://115616508545169";
const MOTE = "rbxassetid://72047648601806";
/** White soft-edged stroke of the kinked pillar bolts, tinted per beam. */
const KINK = "rbxassetid://91293996090788";
/** Grey copies (tools/make-lance-textures.mjs neutral) that tiers 1, 2 and 4 tint; tier 3 keeps the coloured ones. */
const NEUTRAL = new Map<string, string>([
	[SEAL, "rbxassetid://125759764582108"],
	[CRACKS, "rbxassetid://72255062631850"],
	[NET_A, "rbxassetid://105292270273462"],
	[NET_B, "rbxassetid://109217792261191"],
	[DARK, "rbxassetid://123245382625630"],
	[BOLTS[0], "rbxassetid://71053863053444"],
	[BOLTS[1], "rbxassetid://97485299935114"],
	[BOLTS[2], "rbxassetid://82291219351945"],
	[BLADE, "rbxassetid://140025931062616"],
	[RING, "rbxassetid://108512297402008"],
	[HALO, "rbxassetid://83971241122407"],
	[CLOUD, "rbxassetid://97802378854119"],
	[STREAK, "rbxassetid://121872580047605"],
	[FLARE, "rbxassetid://84488485090331"],
	[MOTE, "rbxassetid://131335933003779"],
]);
const skin = (id: string, neutral: boolean) => (neutral ? NEUTRAL.get(id) ?? id : id);
const COLOURED = [SEAL, CRACKS, NET_A, NET_B, DARK, ...BOLTS, BLADE, RING, HALO, CLOUD, STREAK, FLARE, MOTE];
export const LANCE_TEXTURES = [...COLOURED, ...COLOURED.map((id) => skin(id, true)), KINK];

const WHITE = Color3.fromRGB(255, 248, 226);
const GOLD = Color3.fromRGB(255, 184, 41);
const BLUE = Color3.fromRGB(70, 130, 255);
const DEEP = Color3.fromRGB(40, 92, 232);
const ORANGE = Color3.fromRGB(255, 112, 22);
const CREAM = Color3.fromRGB(255, 236, 184);
/** Colours of the stray bolts and of the pillar bolts behind the white one. */
const HEAT = [GOLD, ORANGE, CREAM, GOLD, DEEP];
const UP = Vector3.yAxis;
const TAU = math.pi * 2;

/** Tip of each lance while it forms: [right, height, ahead of the centre]. */
const SPAWNS: [number, number, number][] = [[0, 9.5, -7], [-4.5, 7.5, -12], [4, 11, -3], [-10, 8, -6], [10, 8, -6]];
const SCALES = [1.35, 0.92, 0.92, 0.88, 0.88];
/** The model's tip is this far up its own axis. */
const TIP = 8.45;
const HEIGHTS = [58, 41, 45, 37, 43];
const RADII = [2.7, 1.9, 2, 1.85, 1.95];
/** Kinked bolts of each pillar and the segments of each. */
const BOLT_COUNT = [6, 4, 4, 4, 4];
const BOLT_PARTS = [8, 6, 6, 6, 6];
const HELIX = 1;
const RINGS = [3, 1, 1, 1, 1];
const ROCKS = 46;
/** Stray bolts that lash out of the pillars, and the segments of each. */
const WILD = 16;
const WILD_PARTS = 6;
/** Crackles over the dome of plasma at each pillar's foot. */
const CRACKLES = 7;
/** Great rings in the air round the whole array: [height, radius]. */
const HOOPS = [[4, 13], [15, 11], [30, 16]];

const clamp01 = (x: number) => math.clamp(x, 0, 1);
const smooth = (a: number, b: number, x: number) => {
	const t = clamp01((x - a) / (b - a));
	return t * t * (3 - 2 * t);
};
const outExpo = (x: number) => (x >= 1 ? 1 : 1 - math.pow(2, -10 * clamp01(x)));
const hash = (a: number, b: number) => {
	const x = math.sin(a * 127.1 + b * 311.7) * 43758.5453;
	return x - math.floor(x);
};

// Transparency sequences are made once: flat ones, and ones that die out at both ends.
const FLAT: NumberSequence[] = [];
const ENDS: NumberSequence[] = [];
for (let i = 0; i <= 20; i++) {
	const t = 1 - i / 20;
	FLAT.push(new NumberSequence(t));
	ENDS.push(new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.07, t), new NumberSequenceKeypoint(0.7, t), new NumberSequenceKeypoint(1, 1)]));
}

// Every layer whose texture is not there yet is
// drawn as a plain tinted beam (or left out, where a plain beam would be a solid square).
const fetched = new Set<string>();
let asked = false;
/** Studio QA: workspace attribute QALanceNoLoad forces the look without textures. */
let bare = false;
const has = (id: string) => !bare && fetched.has(id);
/** Seconds a fetched texture is drawn, large and all but invisible, before a cast may use it: its first draw is a white card. */
const WARM_DRAW = 2;
function fetch() {
	if (asked) return;
	asked = true;
	const provider = game.GetService("ContentProvider");
	const began = os.clock();
	const host = part("LanceWarm", game.Workspace, new Vector3(0.2, 0.2, 0.2));
	// All at once: one slow texture must not hold up the rest.
	WANTED.forEach((id, i) => {
		task.spawn(() => {
			// Asked through a Beam, as it is drawn: a fresh upload can load in an ImageLabel while a Beam still draws a white card.
			const warm = strip(host, id, 1, true);
			const x = (i / (WANTED.size() - 1) - 0.5) * 12;
			warm.a0.Position = new Vector3(x - 1.5, 0, 0);
			warm.a1.Position = new Vector3(x + 1.5, 0, 0);
			warm.beam.Width0 = warm.beam.Width1 = 3;
			warm.beam.Transparency = new NumberSequence(0.99);
			let loaded = false;
			while (!loaded) {
				pcall(() => provider.PreloadAsync([warm.beam], (_, status) => {
					if (status === Enum.AssetFetchStatus.Success) loaded = true;
				}));
				if (!loaded) task.wait(2);
			}
			warm.beam.Enabled = true;
			task.wait(WARM_DRAW);
			fetched.add(id);
			if (fetched.size() === WANTED.size()) game.Workspace.SetAttribute("LanceReadyIn", os.clock() - began);
		});
	});
	task.spawn(() => {
		// Half of each strip is below the lower edge of the screen. The row stays for good: the engine drops a texture that is
		// not drawn for a while, and its next first draw is a white card again.
		const lance = lanceModel(host, 0.05);
		for (const piece of lance) piece.part.Transparency = 0.98;
		RunService.RenderStepped.Connect(() => {
			const camera = game.Workspace.CurrentCamera;
			if (!camera) return;
			host.CFrame = camera.CFrame.mul(new CFrame(0, -math.tan(math.rad(camera.FieldOfView / 2)) * 6, -6));
			for (const piece of lance) piece.part.CFrame = host.CFrame.mul(piece.offset);
		});
	});
}

/** Width share (and colour, else its own tint) of the stand-in of a textured beam; none = left out. */
const PLAIN = new Map<string, [number, ColorSequence?]>([
	[KINK, [0.09]],
	[NET_A, [0.06, new ColorSequence(GOLD)]],
	[BOLTS[0], [0.1, new ColorSequence(GOLD)]],
	[BOLTS[1], [0.08, new ColorSequence(GOLD)]],
	[BOLTS[2], [0.08, new ColorSequence(BLUE)]],
	[STREAK, [0.14, new ColorSequence(GOLD)]],
	[BLADE, [0.14, new ColorSequence(BLUE)]],
]);
/** Pictures of the lightning general, long since processed by Roblox: drawn until the array's own have arrived. */
const SPARE = new Map<string, [string, number, ColorSequence]>([
	[NET_A, [BEAM_1, 1.5, new ColorSequence(GOLD)]],
	[NET_B, [BEAM_2, 1.5, new ColorSequence(ORANGE)]],
	[BOLTS[0], [BEAM_1, 0.8, new ColorSequence(GOLD)]],
	[BOLTS[1], [BEAM_2, 0.8, new ColorSequence(GOLD)]],
	[BOLTS[2], [BEAM_3, 0.8, new ColorSequence(DEEP)]],
	[STREAK, [BEAM_3, 0.6, new ColorSequence(GOLD)]],
	[BLADE, [BEAM_2, 0.8, new ColorSequence(ORANGE)]],
	[SEAL, [GROUND, 0.9, new ColorSequence(GOLD)]],
	[CRACKS, [GROUND, 1, new ColorSequence(ORANGE)]],
]);
const spares = [BEAM_1, BEAM_2, BEAM_3, GROUND];
const WANTED = [...spares, ...LANCE_TEXTURES, THRUST_STREAK]; // the thrust that goes with the cast (armoryStrike.ts)
const PURE = new ColorSequence(new Color3(1, 1, 1));

function strip(host: BasePart, texture: string, brightness: number, facing = true, segments = 1, ends = false, emission = 1, color?: Color3) {
	const tint = color ? new ColorSequence(color) : PURE;
	const a0 = new Instance("Attachment");
	const a1 = new Instance("Attachment");
	a0.Parent = a1.Parent = host;
	const beam = new Instance("Beam");
	beam.Attachment0 = a0;
	beam.Attachment1 = a1;
	beam.Texture = texture;
	beam.TextureMode = Enum.TextureMode.Stretch;
	beam.TextureSpeed = 0;
	beam.FaceCamera = facing;
	beam.Segments = segments;
	beam.Color = tint;
	beam.LightEmission = emission;
	beam.LightInfluence = 0;
	beam.Brightness = brightness;
	beam.Enabled = false;
	beam.Parent = host;
	// `own` and `base` are the tier 3 colour and brightness; dress() sets the others on every cast.
	return { a0, a1, beam, texture, tint, own: tint, look: texture, shown: -1, table: ends ? ENDS : FLAT, brightness, base: brightness, neutral: false, fade: 1 };
}
type Strip = ReturnType<typeof strip>;

/** `lie` is the way the width runs on a strip that does not face the camera. */
function draw(s: Strip, from: Vector3, to: Vector3, w0: number, w1: number, alpha: number, lie?: Vector3) {
	const step = math.floor(clamp01(alpha * s.fade) * 20 + 0.5);
	const id = skin(s.texture, s.neutral);
	const plain = !has(id);
	const spare = plain ? SPARE.get(s.texture) : undefined;
	const lent = spare && fetched.has(spare[0]) ? spare : undefined;
	const stand = plain && !lent ? PLAIN.get(s.texture) : undefined;
	const on = step > 0 && math.max(w0, w1) > 0.03 && (!plain || lent !== undefined || stand !== undefined);
	s.beam.Enabled = on;
	if (!on) return;
	const look = lent ? lent[0] : stand ? "" : id;
	if (look !== s.look) {
		s.look = look;
		s.shown = -1;
		s.beam.Color = s.neutral ? s.tint : lent?.[2] ?? stand?.[1] ?? s.tint;
		s.beam.Texture = look;
	}
	const share = lent?.[1] ?? stand?.[0] ?? 1;
	if (lie) {
		const along = to.sub(from).Unit;
		s.a0.WorldCFrame = CFrame.fromMatrix(from, along, lie);
		s.a1.WorldCFrame = CFrame.fromMatrix(to, along, lie);
	} else {
		s.a0.WorldPosition = from;
		s.a1.WorldPosition = to;
	}
	s.beam.Width0 = w0 * share;
	s.beam.Width1 = w1 * share;
	if (step !== s.shown) {
		s.shown = step;
		// Segments of a polyline keep their ends, or the bolt turns into dashes.
		s.beam.Transparency = stand && s.texture !== KINK ? ENDS[step] : s.table[step];
	}
}

/** A flat square picture of half size `r`, turned by `turn` about `normal`'s frame (forward = -z of `frame`). */
function plate(s: Strip, center: Vector3, ahead: Vector3, right: Vector3, r: number, alpha: number) {
	draw(s, center.add(ahead.mul(r)), center.sub(ahead.mul(r)), r * 2, r * 2, alpha, right);
}

function glowAt(host: BasePart, texture: string, brightness: number, emission = true) {
	const at = new Instance("Attachment");
	at.Parent = host;
	const gui = new Instance("BillboardGui");
	gui.Adornee = at;
	gui.LightInfluence = 0;
	gui.Brightness = emission ? brightness : 1;
	gui.Enabled = false;
	const image = new Instance("ImageLabel");
	image.Size = UDim2.fromScale(1, 1);
	image.BackgroundTransparency = 1;
	image.Image = texture;
	image.Parent = gui;
	gui.Parent = at;
	return (pos: Vector3, size: number, alpha: number, turn = 0, tint = WHITE, neutral = false) => {
		const id = skin(texture, neutral);
		gui.Enabled = size > 0.05 && alpha > 0.02 && has(id);
		if (!gui.Enabled) return;
		at.WorldPosition = pos;
		gui.Size = UDim2.fromScale(size, size);
		image.Image = id;
		image.ImageTransparency = 1 - clamp01(alpha);
		image.ImageColor3 = tint;
		image.Rotation = turn;
	};
}

function part(name: string, parent: Instance, size: Vector3) {
	const p = new Instance("Part");
	p.Name = name;
	p.Anchored = true;
	p.CanCollide = p.CanTouch = p.CanQuery = p.CastShadow = false;
	p.Transparency = 1;
	p.Size = size;
	p.Parent = parent;
	return p;
}

function emitter(parent: Instance, size: number, life: [number, number], speed: [number, number], from: Color3, to: Color3) {
	const e = new Instance("ParticleEmitter");
	e.Texture = MOTE;
	e.Rate = 0;
	e.Lifetime = new NumberRange(life[0], life[1]);
	e.Speed = new NumberRange(speed[0], speed[1]);
	e.Size = new NumberSequence(size, 0);
	e.Transparency = new NumberSequence(0, 1);
	e.Color = new ColorSequence(from, to);
	e.LightEmission = 0.6;
	e.LightInfluence = 0;
	e.Brightness = 1.4;
	e.Parent = parent;
	return e;
}

/** The lance: the spear's own mesh and surface maps, never its joints or scripts. */
function lanceModel(parent: Instance, scale: number, drop?: MeshPart) {
	if (drop) {
		const carrot = drop.Clone();
		carrot.Anchored = true;
		carrot.CanCollide = carrot.CanTouch = carrot.CanQuery = carrot.CastShadow = false;
		carrot.Size = drop.Size.mul(15 * scale / drop.Size.Y);
		carrot.Transparency = 1;
		carrot.Parent = parent;
		// Align the point, so the impact and burial depth are identical to the lance.
		return [{ part: carrot as BasePart, offset: new CFrame(0, TIP * scale - carrot.Size.Y / 2, 0) }];
	}
	const model = game.GetService("ReplicatedStorage").FindFirstChild("LookMeshes")?.FindFirstChild("lightning_weapon");
	const pieces: { part: BasePart; offset: CFrame }[] = [];
	if (model?.IsA("Model")) {
		const wide = new Vector3(1.65, 1, 1.65);
		for (const source of model.GetDescendants()) {
			if (!source.IsA("BasePart")) continue;
			const p = source.Clone();
			for (const child of p.GetChildren()) {
				if (!child.IsA("SurfaceAppearance") && !child.IsA("SpecialMesh")) child.Destroy();
			}
			p.Anchored = true;
			p.CanCollide = p.CanTouch = p.CanQuery = p.CastShadow = false;
			p.Size = source.Size.mul(wide).mul(scale);
			p.Transparency = 1;
			p.Parent = parent;
			const cf = model.GetPivot().ToObjectSpace(source.CFrame);
			pieces.push({ part: p, offset: new CFrame(cf.Position.mul(wide).mul(scale)).mul(cf.Rotation) });
		}
	}
	return pieces;
}

function makeRig(drop?: MeshPart) {
	const root = new Instance("Model");
	root.Name = "ThunderLances";
	const host = part("Host", root, new Vector3(0.2, 0.2, 0.2));
	// Scorched ground under the seal, so that it reads on bright grass.
	const scorch = strip(host, CLOUD, 1, false, 1, false, 0, Color3.fromRGB(34, 20, 14));
	const seal = strip(host, SEAL, 3, false, 1, false, 0.6);
	const cracks = strip(host, CRACKS, 2.4, false, 1, false, 0.6);
	const orbit = strip(host, RING, 2, false, 1, false, 0.6);
	scorch.beam.ZOffset = 0.2;
	cracks.beam.ZOffset = 0.3;
	seal.beam.ZOffset = orbit.beam.ZOffset = 0.4;
	const hoops = HOOPS.map(() => strip(host, RING, 1.8, false, 1, false, 0.7));
	const wild: { line: Strip[]; seed: number }[] = [];
	for (let i = 0; i < WILD; i++) {
		const line: Strip[] = [];
		for (let j = 0; j < WILD_PARTS; j++) line.push(strip(host, KINK, 2.8, true, 1, false, 0.9, HEAT[i % HEAT.size()]));
		wild.push({ line, seed: -1 });
	}
	const lances = SCALES.map((scale) => ({
		pieces: lanceModel(root, scale, drop),
		sheath: strip(host, BOLTS[1], 1.3, true, 1, false, 0.6),
		halo: strip(host, RING, 1.2, false, 1, false, 0.5),
		trail: strip(host, STREAK, 1.4, true, 1, false, 0.6),
		shock: strip(host, RING, 1.3, false, 1, false, 0.5),
		leader: strip(host, BOLTS[2], 1.4, true, 1, false, 0.6),
		glow: glowAt(host, FLARE, 1),
	}));
	// Stand-in of the seal: a circle of two curved beams and the four sides of the rhombus.
	const outline: Strip[] = [];
	for (let i = 0; i < 6; i++) outline.push(strip(host, BOLTS[1], 2.4, true, i < 2 ? 14 : 1, false, 0.3));
	const arcs: Strip[] = [];
	for (let i = 0; i < 4; i++) arcs.push(strip(host, BOLTS[i % 3], 2.6, true, 14, false, 0.8));
	const pillars = HEIGHTS.map((_, p) => {
		// Blue glow round the centre pillar only: round all five it closes the gaps between them.
		const halo = p === 0 ? strip(host, HALO, 1, true, 16, true, 0.4) : undefined;
		// A soft dark column behind each pillar keeps it bright against a daylight sky.
		const shade = strip(host, HALO, 1, true, 16, true, 0, Color3.fromRGB(46, 22, 10));
		shade.beam.ZOffset = -3;
		const dark = strip(host, DARK, 1, true, 16, true, 0);
		const body = strip(host, NET_A, 1.8, true, 16, true, 0.3);
		const edge = strip(host, NET_B, 1.8, true, 16, true, 0.3);
		const core = strip(host, KINK, 3.2, true, 16, true, 1, CREAM);
		core.beam.ZOffset = 0.3;
		for (const [s, length, speed] of [[dark, 15, 1.8], [body, 17, 3.2], [edge, 13, 4.6]] as [Strip, number, number][]) {
			s.beam.TextureMode = Enum.TextureMode.Wrap;
			s.beam.TextureLength = length;
			s.beam.TextureSpeed = speed;
		}
		// Kinked bolts: a thin warm white core, then gold and blue ones.
		const bolts: Strip[][] = [];
		for (let k = 0; k < BOLT_COUNT[p]; k++) {
			const [color, brightness, emission] = k === 0 ? [WHITE, 3.4, 1] : [HEAT[(k * 3 + p) % HEAT.size()], 2.6, 0.8];
			const line: Strip[] = [];
			for (let j = 0; j < BOLT_PARTS[p]; j++) line.push(strip(host, KINK, brightness, true, 1, false, emission, color));
			for (const s of line) s.beam.ZOffset = 0.6;
			bolts.push(line);
		}
		const dome = part("Dome", root, Vector3.one);
		dome.Shape = Enum.PartType.Ball;
		dome.Material = Enum.Material.Neon;
		dome.Color = Color3.fromRGB(255, 120, 26);
		const crackles: Strip[][] = [];
		for (let k = 0; k < CRACKLES; k++) {
			const line: Strip[] = [];
			for (let j = 0; j < 3; j++) line.push(strip(host, KINK, 3, true, 1, false, 1, k % 2 === 0 ? WHITE : CREAM));
			crackles.push(line);
		}
		const jetAt = new Instance("Attachment");
		jetAt.Parent = host;
		const jet = emitter(jetAt, 0.7, [0.5, 1], [28, 62], WHITE, ORANGE);
		jet.SpreadAngle = new Vector2(16, 16);
		jet.Drag = 0.8;
		jet.Orientation = Enum.ParticleOrientation.VelocityParallel;
		jet.Squash = new NumberSequence(2);
		const glow = glowAt(host, FLARE, 2);
		const helix: Strip[] = [];
		if (p === 0) for (let i = 0; i < HELIX * 2; i++) helix.push(strip(host, BLADE, 1.1, true, 14, false, 0.45));
		const rings: Strip[] = [];
		for (let i = 0; i < RINGS[p]; i++) rings.push(strip(host, RING, 1.8, false, 1, false, 0.7));
		return { halo, shade, core, dome, crackles, jetAt, jet, glow, seed: -1, struck: bolts.map(() => -1), dark, body, edge, bolts, helix, rings };
	});
	const spikes: Strip[] = [];
	for (let i = 0; i < 6; i++) spikes.push(strip(host, STREAK, 2.4, false, 1, false, 0.8));
	// Small irregular chips.
	const rocks: BasePart[] = [];
	for (let i = 0; i < ROCKS; i++) {
		const rock = i % 3 === 0 ? new Instance("CornerWedgePart") : new Instance("WedgePart");
		rock.Name = "Rock";
		rock.Anchored = true;
		rock.CanCollide = rock.CanTouch = rock.CanQuery = rock.CastShadow = false;
		rock.Transparency = 1;
		// Every fourth chip is red hot.
		rock.Material = i % 4 === 1 ? Enum.Material.Neon : Enum.Material.Slate;
		rock.Color = i % 4 === 1 ? Color3.fromRGB(255, 132, 34) : Color3.fromRGB(58, 50, 50);
		rock.Parent = root;
		rocks.push(rock);
	}
	const clouds = [0, 1, 2, 3, 4, 5].map(() => glowAt(host, CLOUD, 1, false));
	const flash = glowAt(host, FLARE, 1);
	const orb = glowAt(host, FLARE, 1);
	const lightAt = new Instance("Attachment");
	lightAt.Parent = host;
	const light = new Instance("PointLight");
	light.Color = GOLD;
	light.Range = 48;
	light.Brightness = 0;
	light.Shadows = false;
	light.Parent = lightAt;
	const sparkAt = new Instance("Attachment");
	sparkAt.Parent = host;
	const burst = emitter(sparkAt, 0.95, [0.3, 0.8], [26, 78], WHITE, ORANGE);
	burst.Orientation = Enum.ParticleOrientation.VelocityParallel;
	burst.Squash = new NumberSequence(2);
	burst.SpreadAngle = new Vector2(180, 180);
	burst.Drag = 3;
	burst.Acceleration = new Vector3(0, -45, 0);
	const well = part("Well", root, new Vector3(20, 10, 20));
	const inward = emitter(well, 0.5, [0.3, 0.3], [24, 24], BLUE, WHITE);
	inward.Shape = Enum.ParticleEmitterShape.Sphere;
	inward.ShapeStyle = Enum.ParticleEmitterShapeStyle.Surface;
	inward.ShapeInOut = Enum.ParticleEmitterShapeInOut.Inward;
	inward.Transparency = new NumberSequence(0.5, 0);
	const field = part("Field", root, new Vector3(20, 0.4, 20));
	const rise = emitter(field, 0.6, [0.6, 1.4], [10, 36], WHITE, ORANGE);
	rise.EmissionDirection = Enum.NormalId.Top;
	rise.Shape = Enum.ParticleEmitterShape.Box;
	rise.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume;
	rise.Orientation = Enum.ParticleOrientation.VelocityParallel;
	rise.Squash = new NumberSequence(1.4);
	const sprays = [burst, rise, inward, ...pillars.map((pillar) => pillar.jet)].map((e) => ({ e, size: e.Size.Keypoints[0].Value, speed: e.Speed, color: e.Color }));
	return { carrot: drop !== undefined, sprays, root, host, scorch, seal, cracks, orbit, hoops, wild, outline, lances, arcs, pillars, spikes, rocks, clouds, flash, orb, lightAt, light, sparkAt, burst, well, inward, field, rise, busy: false };
}
type Rig = ReturnType<typeof makeRig>;
const rigs: Rig[] = [];

/** Colours, textures and counts of one cast by weapon tier. Rigs are pooled: everything is set every time. */
function dress(r: Rig, tier: number) {
	const look = ultimateLook(tier);
	const { width, length, amount, glow } = look;
	const neutral = r.carrot || tier !== 3;
	const count = (full: number) => math.max(1, math.floor(full * amount + 0.5));
	// Whatever this tier leaves out must not stay from the last cast.
	for (const child of r.host.GetDescendants()) if (child.IsA("Beam") || child.IsA("BillboardGui")) child.Enabled = false;
	for (const rock of r.rocks) rock.Transparency = 1;
	const paint = (s: Strip, color: Color3, fade = glow, bright = fade) => {
		s.neutral = neutral;
		s.tint = neutral ? new ColorSequence(color) : s.own;
		s.fade = fade;
		s.brightness = s.base * bright;
		s.beam.Color = s.tint;
		s.beam.Brightness = s.brightness;
		// Makes draw() put texture, colour and transparency on again.
		s.look = "?";
		s.shown = -1;
	};
	const shaded = (color: Color3, k: number) => new Color3(color.R * k, color.G * k, color.B * k);
	// The main pieces (seal, pillar cores, bolts) are never faint, only less bright.
	const lead = math.max(0.75, glow);
	const { main, deep, core, pale } = r.carrot
		? { main: Color3.fromHex("FF5210"), deep: Color3.fromHex("E32108"), core: Color3.fromHex("FFB332"), pale: Color3.fromHex("FF8520") }
		: look;
	const jade = r.carrot ? Color3.fromHex("10FFC1") : main;
	const heat = [main, deep, pale, main, deep];
	paint(r.scorch, shaded(deep, 0.16), 1);
	paint(r.seal, jade, lead, glow);
	paint(r.cracks, jade);
	paint(r.orbit, jade);
	for (const s of r.hoops) paint(s, main);
	r.wild.forEach((w, i) => {
		for (const s of w.line) paint(s, heat[i % heat.size()], lead, glow);
	});
	for (const l of r.lances) {
		paint(l.sheath, main);
		paint(l.halo, main);
		paint(l.trail, main);
		paint(l.shock, r.carrot ? jade : core);
		paint(l.leader, deep);
	}
	for (const s of r.outline) paint(s, jade);
	for (const s of r.arcs) paint(s, main);
	for (const s of r.spikes) paint(s, main);
	r.pillars.forEach((pillar, p) => {
		if (pillar.halo) paint(pillar.halo, deep);
		paint(pillar.shade, shaded(deep, 0.25));
		paint(pillar.dark, shaded(deep, 0.35));
		paint(pillar.body, main, lead, glow);
		paint(pillar.edge, deep, lead, glow);
		paint(pillar.core, core, lead, glow);
		pillar.bolts.forEach((line, k) => {
			for (const s of line) paint(s, k === 0 ? core : heat[(k * 3 + p) % heat.size()], lead, glow);
		});
		pillar.crackles.forEach((line, k) => {
			for (const s of line) paint(s, k % 2 === 0 ? core : pale);
		});
		for (const s of pillar.helix) paint(s, main);
		for (const s of pillar.rings) paint(s, main);
		pillar.dome.Color = neutral ? main : Color3.fromRGB(255, 120, 26);
	});
	r.rocks.forEach((rock, i) => {
		if (i % 4 === 1) rock.Color = neutral ? main : Color3.fromRGB(255, 132, 34);
	});
	r.light.Color = neutral ? main : GOLD;
	const fat = math.max(0.6, width);
	const mote = skin(MOTE, neutral);
	for (const s of r.sprays) {
		// The engine's own spark until the mote is there.
		s.e.Texture = has(mote) ? mote : "rbxasset://textures/particles/sparkles_main.dds";
		s.e.Color = !neutral ? s.color : s.e === r.inward ? new ColorSequence(main, core) : new ColorSequence(pale, main);
		s.e.Size = new NumberSequence(s.size * fat, 0);
		s.e.Speed = s.e === r.inward ? s.speed : new NumberRange(s.speed.Min * length, s.speed.Max * length);
		s.e.Brightness = 1.4 * glow;
	}
	return {
		neutral, width, length, amount, glow, fat,
		main: neutral ? main : GOLD,
		cloud: neutral ? pale : Color3.fromRGB(255, 196, 148),
		dusk: tier <= 2 ? new Color3(0.84, 0.84, 0.84).Lerp(main, 0.12) : Color3.fromRGB(238, 204, 184),
		bolts: BOLT_COUNT.map(count),
		wild: count(WILD),
		crackles: count(CRACKLES),
		hoops: count(HOOPS.size()),
		rings: RINGS.map((n) => (n > 1 ? count(n) : amount >= 0.4 ? n : 0)),
		helix: math.ceil(HELIX * 2 * amount),
		spikes: math.max(2, count(6)),
		clouds: count(6),
		rocks: count(ROCKS),
	};
}

function lowQuality(): boolean {
	const [ok, level] = pcall(() => (UserSettings().GetService("UserGameSettings") as UserGameSettings).SavedQualityLevel.Value);
	if (ok && typeIs(level, "number") && level >= 1 && level <= 3) return true;
	// A phone on automatic quality reports level 0.
	return game.GetService("UserInputService").TouchEnabled && !game.GetService("UserInputService").MouseEnabled;
}

/** The ground under `at`, looking past anything that is alive. */
function ground(at: Vector3, fallback: number): number {
	const params = new RaycastParams();
	params.FilterType = Enum.RaycastFilterType.Exclude;
	params.RespectCanCollide = true;
	for (let i = 0; i < 6; i++) {
		const hit = game.Workspace.Raycast(at.add(UP.mul(5)), UP.mul(-30), params);
		if (!hit) break;
		const model = hit.Instance.FindFirstAncestorOfClass("Model");
		if (!model?.FindFirstChildOfClass("Humanoid")) return hit.Position.Y;
		params.AddToFilter(model);
	}
	return fallback;
}

/** Own cast only: the camera shakes at the eruption and on every strike. */
function shaker() {
	const name = "ThunderLancesCamera";
	let amp = 0;
	let at = 0;
	let done = false;
	RunService.BindToRenderStep(name, Enum.RenderPriority.Camera.Value + 2, () => {
		const camera = game.Workspace.CurrentCamera;
		const age = os.clock() - at;
		const k = amp * math.max(0, 1 - age / 0.22);
		if (camera && k > 0) camera.CFrame = camera.CFrame.mul(new CFrame(math.noise(age * 40, 1) * k, math.noise(1, age * 40) * k, 0));
		if (done && k <= 0) RunService.UnbindFromRenderStep(name);
	});
	return {
		kick(strength: number) {
			amp = strength;
			at = os.clock();
		},
		stop() {
			done = true;
		},
	};
}

/** Own cast only: the daylight sinks while the array burns, so the gold stands out. */
function grader(dusk: Color3) {
	const grade = new Instance("ColorCorrectionEffect");
	grade.Name = "ThunderLancesGrade";
	grade.Parent = game.GetService("Lighting");
	const day = new Color3(1, 1, 1);
	return {
		set(amount: number, flash: number) {
			grade.Brightness = -0.24 * amount + 0.22 * flash;
			grade.Contrast = 0.46 * amount;
			grade.Saturation = 0.15 * amount;
			grade.TintColor = day.Lerp(dusk, amount);
		},
		stop: () => grade.Destroy(),
	};
}

/** One cast from `origin` (the lord's root part) towards `aim`. The returned function breaks it off: gone at once before the eruption, faded after it. */
export function startLances(origin: Vector3, aim: Vector3, own: boolean, tier: number, drop?: MeshPart): () => void {
	const cam = game.Workspace.CurrentCamera;
	if (!own && cam && cam.CFrame.Position.sub(origin).Magnitude > 150) return () => {};
	let rig = rigs.find((r) => !r.busy && r.carrot === (drop !== undefined));
	if (!rig || rig.lances[0].pieces.size() === 0) {
		rig = makeRig(drop);
		rigs.push(rig);
	}
	const r = rig;
	r.busy = true;
	r.root.Parent = game.Workspace;
	const low = lowQuality();
	const flat = new Vector3(aim.X, 0, aim.Z);
	const ahead = flat.Magnitude > 0.01 ? flat.Unit : new Vector3(0, 0, -1);
	const right = ahead.Cross(UP).Unit;
	const base = origin.add(ahead.mul(LANCE_AHEAD));
	const floorY = ground(base, origin.Y - 2.8);
	const C = new Vector3(base.X, floorY + 0.25, base.Z);
	r.host.CFrame = new CFrame(C);
	const rel = (x: number, y: number, z: number) => C.add(right.mul(x)).add(UP.mul(y)).add(ahead.mul(z));
	const S = LANCE_OFFSETS.map(([x, z]) => {
		const p = rel(x, 0, z);
		return new Vector3(p.X, ground(p, floorY) + 0.28, p.Z);
	});
	const spawns = SPAWNS.map(([x, y, z]) => rel(x, y, z));
	// Planted: the tip is buried along the lance's own axis.
	const dirs = S.map((s, i) => s.sub(spawns[i]).Unit);
	const planted = S.map((s, i) => s.add(dirs[i].mul(2.1 * SCALES[i])));
	const camera = own && !game.GetService("GuiService").ReducedMotionEnabled ? shaker() : undefined;
	const calm = game.GetService("GuiService").ReducedMotionEnabled;
	const fit = dress(r, r.carrot ? 4 : tier);
	const grade = own ? grader(fit.dusk) : undefined;
	// Bolts keep their shape between strikes; a new cast starts from none.
	for (const w of r.wild) w.seed = -1;
	for (const pillar of r.pillars) {
		pillar.seed = -1;
		for (let k = 0; k < pillar.struck.size(); k++) pillar.struck[k] = -1;
	}
	let began = os.clock();
	let prev = -1;
	let ended = false;
	let conn: RBXScriptConnection | undefined = undefined;

	const dispose = () => {
		ended = true;
		conn?.Disconnect();
		camera?.stop();
		grade?.stop();
		for (const pillar of r.pillars) {
			pillar.jet.Rate = 0;
			pillar.jet.Clear();
		}
		r.inward.Rate = r.rise.Rate = 0;
		r.inward.Clear();
		r.rise.Clear();
		r.burst.Clear();
		r.light.Brightness = 0;
		r.root.Parent = undefined;
		r.busy = false;
	};

	const step = (age: number, live: boolean) => {
		// True once when the age passes `t` (never for a moment long gone).
		const passed = (t: number) => prev < t && age >= t && age - t < 0.12;
		const flick = math.floor(age * 22);
		const erupted = age >= LANCE_ERUPT;
		const tick = math.clamp(math.floor((age - LANCE_ERUPT) / 0.2 + 0.001), 0, LANCE_HITS - 1);
		const since = erupted ? age - lanceTickAt(tick) : 9;
		const last = tick === LANCE_HITS - 1;
		const pulse = erupted && age < LANCE_SUSTAIN_END + 0.25 ? math.max(0, 1 - since / (last ? 0.25 : 0.15)) * (last ? 1.7 : 1) : 0;
		const thin = 1 - 0.9 * smooth(LANCE_SUSTAIN_END + 0.08, 3.75, age);
		const out = 1 - smooth(3.5, LANCE_TIME - 0.02, age);
		// After the sustain only filaments and embers stay.
		const mass = 1 - smooth(LANCE_SUSTAIN_END - 0.02, LANCE_SUSTAIN_END + 0.12, age);
		const charge = smooth(0.92, 1.05, age) * (erupted ? 0 : 1);

		// ---- ground
		const sealA = (0.9 * smooth(0, 0.22, age) + 0.1 * smooth(0.92, 1.12, age)) * out;
		grade?.set(smooth(0.05, 0.6, age) * out * fit.glow, erupted && !calm ? math.max(0, 1 - (age - LANCE_ERUPT) / 0.16) * fit.glow : 0);
		plate(r.scorch, C.sub(UP.mul(0.08)), ahead, right, 17, 0.85 * sealA);
		const roll = age * 0.9;
		plate(r.orbit, C.add(UP.mul(0.04)), ahead.mul(math.cos(roll)).add(right.mul(math.sin(roll))), right.mul(math.cos(roll)).sub(ahead.mul(math.sin(roll))),
			19 * (0.6 + 0.4 * outExpo((age - LANCE_ERUPT + 0.1) / 0.3)), 0.8 * smooth(1.2, 1.4, age) * out);
		for (let i = 0; i < fit.hoops; i++) {
			const [height, radius] = HOOPS[i];
			const grown = outExpo((age - LANCE_ERUPT - 0.05 * i) / 0.35);
			const a = age * (i % 2 === 0 ? 1.7 : -2.2) + i * 2;
			const tilt = 0.13 * (i % 2 === 0 ? 1 : -1);
			const u = right.mul(math.cos(a)).add(ahead.mul(math.sin(a))).add(UP.mul(tilt)).Unit;
			const v = u.Cross(UP).Unit;
			const c = C.add(UP.mul(height * fit.length * grown));
			const rad = radius * grown * (1 + 0.1 * pulse);
			draw(r.hoops[i], c.sub(u.mul(rad)), c.add(u.mul(rad)), rad * 2, rad * 2, age >= LANCE_ERUPT ? 0.7 * out * mass : 0, v);
		}
		r.seal.beam.Brightness = r.seal.brightness * (1 + 0.2 * pulse + 0.35 * charge);
		plate(r.seal, C, ahead, right, 14 * (0.86 + 0.14 * outExpo(age / 0.4)), sealA * (0.6 + 0.4 * mass));
		plate(r.cracks, C.sub(UP.mul(0.05)), ahead, right, 9 + 11 * outExpo((age - LANCE_ERUPT) / 0.3), smooth(0.92, 0.98, age) * out * (0.3 + 0.7 * mass) * (erupted ? 0.8 : 0.9));

		// The outline stands in for a missing seal; while charging it crackles over the drawn one too.
		const bareSeal = math.max((has(skin(SEAL, fit.neutral)) ? 0.6 : 1) * sealA, charge);
		const thick = (1 + 0.7 * charge) * fit.width;
		for (let i = 0; i < 6; i++) {
			const s = r.outline[i];
			const corner = (k: number) => C.add(UP.mul(0.15)).add((k % 2 === 0 ? ahead : right).mul(k % 4 < 2 ? 10 : -10));
			if (i < 2) {
				const side = right.mul(i === 0 ? 12 : -12);
				const from = C.add(UP.mul(0.15)).add(ahead.mul(12));
				const to = C.add(UP.mul(0.15)).sub(ahead.mul(12));
				draw(s, from, to, 3 * thick, 3 * thick, bareSeal);
				s.texture = BOLTS[math.floor(hash(flick, i + 70) * 2)];
				s.a0.WorldCFrame = CFrame.fromMatrix(from, side.Unit, ahead);
				s.a1.WorldCFrame = CFrame.fromMatrix(to, side.Unit.mul(-1), ahead);
				s.beam.CurveSize0 = s.beam.CurveSize1 = 16;
			} else {
				s.texture = BOLTS[math.floor(hash(flick, i + 70) * 2)];
				draw(s, corner(i - 2), corner(i - 1), 2.4 * thick, 2.4 * thick, bareSeal);
			}
		}

		// ---- lances
		for (let i = 0; i < 5; i++) {
			const l = r.lances[i];
			const scale = SCALES[i];
			const hit = LANCE_IMPACTS[i];
			const d = dirs[i];
			const fly = clamp01((age - (hit - 0.2)) / 0.2);
			const down = age >= hit;
			const bob = down ? 0 : math.sin(age * 9 + i * 2) * 0.18 * (1 - fly);
			const shake = down ? math.sin(age * 90 + i) * (0.14 * math.max(0, 1 - (age - hit) / 0.3) + 0.04 * pulse) : 0;
			const tip = (down ? planted[i] : spawns[i].Lerp(planted[i], fly * fly * fly)).add(right.mul(shake)).add(UP.mul(bob));
			const gone = smooth(i === 0 ? 3.45 : 3.3, i === 0 ? 3.85 : 3.7, age);
			const shown = smooth(0.02 + i * 0.03, 0.2 + i * 0.03, age) * (1 - gone);
			const side = right.sub(d.mul(right.Dot(d))).Unit;
			const pivot = CFrame.fromMatrix(tip.sub(d.mul(TIP * scale)), side, d);
			for (const piece of l.pieces) {
				piece.part.CFrame = pivot.mul(piece.offset);
				piece.part.Transparency = 1 - shown;
			}
			const butt = tip.sub(d.mul(13 * scale));
			const buzz = down ? (erupted ? 0.3 : 0.55) : 1;
			const s = l.sheath;
			s.texture = BOLTS[math.floor(hash(flick + 7, i) * 3)];
			const off = side.mul((hash(flick, i * 5) - 0.5) * 1.4 * scale);
			const flip = hash(flick + 3, i) > 0.5;
			draw(s, (flip ? tip : butt).add(off), (flip ? butt : tip).sub(off), 3.6 * scale * fit.width, 3 * scale * fit.width, shown * buzz * (0.4 + 0.6 * mass));
			// A ring round the shaft, turning.
			const mid = tip.sub(d.mul(5.2 * scale));
			const spin = age * 5 + i;
			const u = side.mul(math.cos(spin)).add(d.Cross(side).mul(math.sin(spin)));
			const rad = 2.5 * scale * (1 + 0.1 * math.sin(age * 20 + i));
			draw(l.halo, mid.sub(u.mul(rad)), mid.add(u.mul(rad)), rad * 2, rad * 2, shown * (down ? 0.35 : 0.9) * mass, d.Cross(u));
			const trail = down ? 1 - clamp01((age - hit) / 0.22) : fly > 0 ? 1 : 0;
			draw(l.trail, tip.sub(d.mul(22 * scale)), tip, 0.4, 4.4 * scale * fit.width, trail);
			const forming = age < 0.45 ? math.sin(clamp01(age / 0.45) * math.pi) : 0;
			const struck = down ? math.max(0, 1 - (age - hit) / 0.16) : 0;
			l.glow(struck > 0 ? S[i].add(UP.mul(0.8)) : tip.sub(d.mul(6 * scale)), (struck > 0 ? 6 * scale : 6 * scale * forming) * fit.fat,
				(struck > 0 ? struck * 0.6 : forming * 0.7) * fit.glow, age * 160, fit.main, fit.neutral);
			const wave = down ? clamp01((age - hit) / 0.3) : 0;
			const waving = wave > 0 && wave < 1;
			// While charging, a ring closes on each planted lance again and again.
			const shut = (age * 4 + i * 0.2) % 1;
			const ringR = waving || charge <= 0 ? (i === 0 ? 10 : 6) * math.sqrt(wave) : (i === 0 ? 6 : 3.6) * (1 - 0.55 * shut);
			plate(l.shock, S[i].add(UP.mul(0.12)), ahead, right, ringR, waving ? 1 - wave * wave : charge);
			if (passed(hit)) {
				r.sparkAt.WorldPosition = S[i].add(UP.mul(0.6));
				r.burst.Emit(math.floor((low ? 24 : i === 0 ? 90 : 50) * fit.amount));
				if (live) camera?.kick((i === 0 ? 0.7 : 0.35) * fit.glow);
			}
			// Small leaders climb before the eruption.
			const climb = smooth(0.95, LANCE_ERUPT, age);
			l.leader.texture = BOLTS[math.floor(hash(flick, i + 40) * 3)];
			draw(l.leader, S[i], S[i].add(UP.mul((3 + climb * (i === 0 ? 12 : 8)) * fit.length)), (4 * climb + 1.4) * fit.width, 1.8 * fit.width, age >= 0.95 && !erupted ? 0.6 + 0.4 * climb : 0);
		}

		// ---- arcs from the flank sockets to the centre
		const charging = age >= 0.92 && !erupted;
		const crawl = age > LANCE_SUSTAIN_END && age < 3.85;
		for (let i = 0; i < 4; i++) {
			const s = r.arcs[i];
			const from = S[i + 1].add(UP.mul(0.7));
			const to = (crawl ? S[1 + ((i + 2) % 4)] : S[0]).add(UP.mul(0.7));
			const jig = right.mul((hash(flick, i + 9) - 0.5) * 2.4).add(ahead.mul((hash(flick, i + 19) - 0.5) * 2.4));
			const alpha = charging ? smooth(0.92, 1.05, age) : erupted && !crawl ? 0.45 + 0.55 * pulse : crawl ? (hash(flick, i) > 0.35 ? out : 0) : 0;
			s.texture = BOLTS[math.floor(hash(flick + i, 3) * 3)];
			const width = (alpha <= 0 ? 0 : charging ? 8 : crawl ? 2 : 6) * fit.width;
			draw(s, from, to, width, width, alpha);
			const lift = UP.mul(1.6 + hash(flick, i + 2) * 2).add(jig);
			s.a0.WorldCFrame = CFrame.fromMatrix(from, lift.Unit, lift.Unit.Cross(to.sub(from).Unit).Unit);
			const back = lift.mul(-1).add(jig.mul(2)).Unit;
			s.a1.WorldCFrame = CFrame.fromMatrix(to, back, back.Cross(to.sub(from).Unit).Unit);
			s.beam.CurveSize0 = s.beam.CurveSize1 = lift.Magnitude;
		}

		// ---- pillars
		for (let p = 0; p < 5; p++) {
			const pillar = r.pillars[p];
			const start = LANCE_ERUPT + (p === 0 ? 0 : 0.025 * p);
			const up = outExpo((age - start) / 0.14);
			const on = age >= start ? out : 0;
			const H = HEIGHTS[p] * fit.length * up;
			const R = RADII[p] * fit.width * (0.45 + 0.55 * outExpo((age - start - 0.03) / 0.2)) * (1 + 0.14 * pulse);
			const foot = S[p];
			const bright = 1 + 0.2 * pulse;
			const solid = on * mass;
			const crown = foot.add(UP.mul(math.max(H * 0.86, 0.5)));
			draw(pillar.shade, foot, crown, R * 4.4, R * 3.4, 0.7 * solid);
			if (pillar.halo) draw(pillar.halo, foot, crown, R * 3.4, R * 2.4, 0.25 * solid);
			draw(pillar.dark, foot, crown, R * 1.8, R * 1.2, low ? 0 : 0.7 * solid);
			pillar.core.beam.Brightness = pillar.core.brightness * (1 + 0.5 * pulse);
			draw(pillar.core, foot, crown, R * (0.5 + 0.3 * hash(flick, p)), R * 0.3, 0.8 * solid);
			// The dome of plasma the pillar stands on.
			const swellUp = smooth(0.95, LANCE_ERUPT, age);
			const dome = RADII[p] * fit.width * (erupted ? 1.6 + 0.2 * pulse : 0.8 * swellUp) * (0.2 + 0.8 * mass);
			const domed = (erupted ? 1 : swellUp) * mass;
			pillar.dome.Transparency = domed > 0.02 ? 1 - 0.8 * domed * fit.glow : 1;
			pillar.dome.Size = Vector3.one.mul(math.max(dome * 2, 0.1));
			pillar.dome.CFrame = new CFrame(foot.sub(UP.mul(dome * 0.35)));
			pillar.glow(foot.add(UP.mul(dome * 0.5)), dome * (2.4 + 0.8 * pulse), 0.4 * domed * fit.glow, age * 70 + p * 40, fit.main, fit.neutral);
			const beat = math.floor(age * 18 + p * 0.21);
			if (beat !== pillar.seed || mass < 1) {
				pillar.seed = beat;
				for (let k = 0; k < fit.crackles; k++) {
					const a0 = hash(beat, k + p * 7) * TAU;
					const turn = (hash(beat, k * 3 + 50) - 0.5) * 1.6;
					// From the skirt of the dome over its shoulder.
					const over = (j: number) => {
						const a = a0 + turn * j / 3 + (hash(beat, k * 5 + j) - 0.5) * 0.5;
						const rise0 = 0.15 + 1.1 * j / 3;
						const flat0 = math.cos(rise0) * dome * 1.06;
						return foot.add(right.mul(math.cos(a) * flat0)).add(ahead.mul(math.sin(a) * flat0)).add(UP.mul(math.max(0.1, math.sin(rise0) * dome * 1.06 - dome * 0.35)));
					};
					for (let j = 0; j < 3; j++) draw(pillar.crackles[k][j], over(j), over(j + 1), fit.width, 0.8 * fit.width, low && k > 1 ? 0 : domed);
				}
			}
			pillar.jetAt.WorldPosition = foot.add(UP.mul(dome * 0.6));
			pillar.jet.Rate = erupted && age < LANCE_SUSTAIN_END ? (low ? 22 : p === 0 ? 110 : 65) * fit.amount : 0;
			pillar.body.beam.Brightness = pillar.body.brightness * bright;
			// While charging, a short gold glow climbs off each socket.
			const swell = erupted ? 0 : smooth(0.95, LANCE_ERUPT, age);
			if (swell > 0) draw(pillar.body, foot, foot.add(UP.mul((2 + 5 * swell) * fit.length)), RADII[p] * 2 * fit.width, 0.4 * fit.width, 0.95);
			else draw(pillar.body, foot, crown, R * 1.9, R * 1.35, 0.9 * solid);
			pillar.edge.beam.Brightness = pillar.edge.brightness * bright;
			draw(pillar.edge, foot, crown, R * 2.3, R * 1.7, 0.75 * solid);
			// Re-struck 22 times a second, each bolt on its own beat. Before the eruption the same beams are leaders.
			const climb = smooth(0.95, LANCE_ERUPT, age);
			for (let k = 0; k < fit.bolts[p]; k++) {
				const line = pillar.bolts[k];
				const count = line.size();
				const seed = math.floor(age * 22 + k * 0.37 + p * 0.19) + k * 31 + p * 101;
				if (pillar.struck[k] === seed && age > start + 0.35 && mass >= 1) continue;
				pillar.struck[k] = seed;
				let height = H * (k === 0 ? 1.04 : 0.78 + 0.36 * hash(seed, 4));
				let amp = R * (k === 0 ? 0.75 : 1.3);
				let width = (p === 0 ? 1.7 : 1.35) * (k === 0 ? 1 : 0.85) * (1 + 0.25 * pulse) * (0.3 + 0.7 * mass) * fit.width;
				let alpha = low && k > 2 ? 0 : (k === 0 ? 1 : 0.95) * on;
				const around = k * TAU / count + p;
				const root0 = foot.add(right.mul(math.cos(around) * R * 0.5)).add(ahead.mul(math.sin(around) * R * 0.5));
				if (!erupted) {
					height = (1.5 + climb * (p === 0 ? 9 : 6) * (0.6 + 0.7 * hash(seed, 4))) * fit.length;
					amp = 0.9 * fit.width;
					width = 1.25 * fit.width;
					alpha = age >= 0.95 && hash(seed, 6) > 0.2 ? 0.55 + 0.45 * climb : 0;
				} else if (mass < 1) alpha *= hash(seed, 6) > 0.3 ? 1 : 0.35;
				const point = (j: number) => {
					const at = j / count;
					// Alternating sides keep it kinked.
					const sway = j === 0 ? 0 : (j % 2 === 0 ? 1 : -1) * (0.35 + 0.65 * hash(seed, j * 3)) * amp;
					return root0.add(right.mul(sway)).add(ahead.mul((hash(seed, j * 3 + 1) - 0.5) * amp)).add(UP.mul(height * at + (j === 0 || j === count ? 0 : (hash(seed, j * 3 + 2) - 0.5) * height * 0.4 / count)));
				};
				const taper = (j: number) => width * (1 - 0.8 * math.pow(j / count, 2));
				for (let j = 0; j < count; j++) draw(line[j], point(j), point(j + 1), taper(j), taper(j + 1), height > 0.6 ? alpha : 0);
			}
			const dh = math.max(H, 0.5) * 0.7;
			for (let blade = 0; blade < math.min(pillar.helix.size(), fit.helix); blade++) {
				const s = pillar.helix[blade];
				const sense = blade === 0 ? 1 : -1;
				const phase = age * 9 * sense + blade * math.pi;
				const rad = R * 1.3;
				const point = (at: number) => {
					const a = phase + at * math.pi * sense;
					const around = right.mul(math.cos(a)).add(ahead.mul(math.sin(a)));
					const tangent = ahead.mul(math.cos(a)).sub(right.mul(math.sin(a))).mul(sense);
					const pos = foot.add(around.mul(rad)).add(UP.mul(0.4 + at * dh));
					const handle = tangent.mul(rad * 1.333).add(UP.mul(dh / 3));
					return $tuple(pos, handle);
				};
				const [p0, h0] = point(0);
				const [p1, h1] = point(1);
				draw(s, p0, p1, R * 0.9, R * 0.5, low && blade === 1 ? 0 : 0.6 * solid);
				const x0 = h0.Unit;
				const x1 = h1.Unit;
				s.a0.WorldCFrame = CFrame.fromMatrix(p0, x0, x0.Cross(right).Unit);
				s.a1.WorldCFrame = CFrame.fromMatrix(p1, x1, x1.Cross(right).Unit);
				s.beam.CurveSize0 = h0.Magnitude;
				s.beam.CurveSize1 = h1.Magnitude;
			}
			const count = fit.rings[p];
			for (let k = 0; k < count; k++) {
				const born = clamp01((age - start - k * 0.05) / 0.2);
				const lift = ((k + 0.45) / (count + 0.6) + 0.06 * math.sin(age * 3 + k * 2 + p)) * H * 0.8;
				const c = foot.add(UP.mul(lift));
				const a = age * (k % 2 === 0 ? 2.4 : -3) + p + k * 2;
				const tilt = 0.22 * (k % 2 === 0 ? 1 : -1);
				const u = right.mul(math.cos(a)).add(ahead.mul(math.sin(a))).add(UP.mul(tilt * math.sin(a * 0.7 + 1))).Unit;
				const v = u.Cross(UP).Unit.add(UP.mul(tilt)).Unit;
				const rad = RADII[p] * fit.width * (1.35 - 0.2 * k) * outExpo(born) * (1 + 0.25 * pulse);
				draw(pillar.rings[k], c.sub(u.mul(rad)), c.add(u.mul(rad)), rad * 2, rad * 2, 0.5 * solid, v);
			}
		}

		// ---- stray bolts: out of a pillar, to the ground far outside the ring or into the air
		for (let i = 0; i < fit.wild; i++) {
			const w = r.wild[i];
			const seed = math.floor(age * 13 + i * 0.37) * WILD + i;
			if (w.seed === seed && mass >= 1) continue;
			w.seed = seed;
			const p = i % 5;
			const on = erupted && age < 3.7 && !(low && i > 5) && hash(seed, 1) > 0.18;
			const a = hash(seed, 2) * TAU;
			const reach = 9 + hash(seed, 3) * 13;
			const from = S[p].add(UP.mul((0.03 + 0.5 * hash(seed, 4)) * HEIGHTS[p] * fit.length * outExpo((age - LANCE_ERUPT) / 0.14) * (0.15 + 0.85 * mass)));
			const land = rel(math.cos(a) * reach, hash(seed, 5) > 0.4 ? 0.2 : (5 + hash(seed, 6) * 26) * fit.length * mass, math.sin(a) * reach);
			const span = land.sub(from).Magnitude;
			const point = (j: number) => {
				const at = from.Lerp(land, j / WILD_PARTS);
				if (j === 0 || j === WILD_PARTS) return at;
				const k = span * 0.17;
				return at.add(right.mul((hash(seed, j * 3 + 10) - 0.5) * 2 * k)).add(UP.mul((hash(seed, j * 3 + 11) - 0.5) * 2 * k)).add(ahead.mul((hash(seed, j * 3 + 12) - 0.5) * k));
			};
			const width = (0.75 + 0.75 * hash(seed, 7)) * (1 + 0.4 * pulse) * (0.4 + 0.6 * mass) * fit.width;
			for (let j = 0; j < WILD_PARTS; j++) draw(w.line[j], point(j), point(j + 1), width * (1 - 0.1 * j), width * (0.9 - 0.1 * j), on ? out : 0);
		}

		// ---- eruption and strikes: shock waves over the ground, spikes, flash
		if (erupted) {
			// The first ring of each pillar's socket throws the wave; the centre one repeats it on every strike.
			const first = clamp01((age - LANCE_ERUPT) / 0.45);
			if (first < 1) {
				for (let p = 1; p < 5; p++) plate(r.lances[p].shock, S[p].add(UP.mul(0.12)), ahead, right, 2 + 7 * math.sqrt(first), (1 - first * first) * 0.8);
			}
			const wave = clamp01(since / (last ? 0.25 : 0.22));
			const reach = tick === 0 ? 24 : last ? LANCE_RADIUS * 1.45 : LANCE_RADIUS;
			plate(r.lances[0].shock, C.add(UP.mul(0.2)), ahead, right, 3 + (reach - 3) * math.sqrt(wave), wave < 1 ? (1 - wave * wave) * (last || tick === 0 ? 0.9 : 0.6) : 0);
		}
		for (let i = 0; i < fit.spikes; i++) {
			const a = i * TAU / fit.spikes + hash(tick, i) * 0.6;
			const v = right.mul(math.cos(a)).add(ahead.mul(math.sin(a)));
			const reach = (8 + hash(tick + 2, i) * 7) * (last ? 1.3 : 1) * outExpo(since / 0.12);
			draw(r.spikes[i], C.add(v.mul(2)).add(UP.mul(0.2)), C.add(v.mul(2 + reach)).add(UP.mul(0.2)), 2.4 * fit.width, 0.3 * fit.width, low || !erupted ? 0 : clamp01(pulse) * 0.8 * mass, v.Cross(UP));
		}
		const blast = erupted ? math.max(0, 1 - (age - LANCE_ERUPT) / 0.11) : 0;
		r.flash(C.add(UP.mul(7)), 38 * (1.2 - 0.4 * blast) * fit.fat, (calm ? 0.3 : 0.8) * blast * fit.glow, age * 90, fit.main, fit.neutral);
		const gather = smooth(0.95, 1.2, age) * (1 - smooth(1.25, 1.3, age));
		r.orb(C.add(UP.mul(2.2)), 8 * fit.fat * gather * (1 + 0.15 * math.sin(age * 60)), 0.75 * gather * fit.glow, -age * 200, fit.main, fit.neutral);
		r.lightAt.WorldPosition = C.add(UP.mul(5));
		r.light.Brightness = (erupted ? 2.4 + 1.6 * pulse + 2 * blast : 0.8 * smooth(0.9, 1.25, age)) * out * (0.3 + 0.7 * mass) * fit.glow;

		// ---- dust rolls outwards from the eruption
		const roll0 = clamp01((age - LANCE_ERUPT) / 1.1);
		for (let i = 0; i < fit.clouds; i++) {
			const a = i * TAU / fit.clouds + 0.4;
			const far = 6 + 13 * outExpo(roll0);
			r.clouds[i](rel(math.cos(a) * far, 1.6 + roll0 * 1.6, math.sin(a) * far), 6 + 7 * roll0, roll0 > 0 && roll0 < 1 ? 0.5 * (1 - roll0) : 0, i * 60 + age * 20, fit.cloud, fit.neutral);
		}

		// ---- rock chips: thrown at each impact, then tumbling round the pillars
		for (let i = 0; i < fit.rocks; i++) {
			const rock = r.rocks[i];
			const k = i % 5;
			const a = i * 2.39996;
			const out1 = right.mul(math.cos(a)).add(ahead.mul(math.sin(a)));
			const size = i % 4 === 1 ? 0.25 + hash(i, 7) * 0.35 : 0.35 + math.pow(hash(i, 7), 2) * 1.6;
			const chip = size * fit.fat;
			let pos: Vector3 | undefined;
			let fade = 0;
			const t = (age - LANCE_IMPACTS[k]) / 0.45;
			if (t > 0 && t < 1) {
				pos = S[k].add(out1.mul(0.8 + (4 + 6 * hash(i, 1)) * t)).add(UP.mul(t * (1 - t) * (12 + hash(i, 2) * 20) * fit.length));
				fade = t * t * t;
			} else if (erupted && age < 3.55 && !(low && i % 3 !== 0)) {
				const e = age - LANCE_ERUPT;
				const lift = 0.6 + (outExpo(e / 0.35) * (1 + hash(i, 4) * 17) + e * (0.4 + hash(i, 5))) * fit.length;
				const drop = age > 3.25 ? (age - 3.25) * (age - 3.25) * 90 : 0;
				pos = S[k].add(out1.mul(RADII[k] * 1.6 + 0.6 + hash(i, 6) * 4.5)).add(UP.mul(math.max(0.2, lift - drop)));
				fade = smooth(3.3, 3.55, age);
			}
			rock.Transparency = pos ? fade : 1;
			if (pos) {
				rock.Size = new Vector3(1, 0.55 + hash(i, 9) * 0.4, 0.75).mul(chip);
				rock.CFrame = new CFrame(pos).mul(CFrame.Angles(a + age * (2 + hash(i, 3) * 4), age * (1 + hash(i, 8) * 3), a * 2 + age * 3));
			}
		}

		// ---- particles
		r.well.CFrame = new CFrame(C.add(UP.mul(2)));
		r.inward.Rate = age >= 0.92 && age < 1.18 ? (low ? 120 : 420) * fit.amount : 0;
		r.field.CFrame = CFrame.lookAt(C.add(UP.mul(0.3)), C.add(UP.mul(0.3)).add(ahead));
		r.rise.Rate = (erupted && age < 3.75 ? (age < LANCE_SUSTAIN_END ? (low ? 70 : 260) : 60) : charge > 0 ? (low ? 50 : 160) : 0) * fit.amount;
		if (passed(LANCE_ERUPT)) {
			r.inward.Clear();
			r.sparkAt.WorldPosition = C.add(UP.mul(1.5));
			r.burst.Emit(math.floor((low ? 60 : 200) * fit.amount));
			if (live) camera?.kick(1.5 * fit.glow);
		}
		if (erupted && tick > 0 && passed(lanceTickAt(tick))) {
			r.sparkAt.WorldPosition = S[1 + (tick % 4)].add(UP.mul(1));
			r.burst.Emit(math.floor((low ? 12 : last ? 140 : 45) * fit.amount));
			if (live) camera?.kick((last ? 1.3 : 0.4) * fit.glow);
		}
		prev = age;
	};

	fetch();
	bare = RunService.IsStudio() && game.Workspace.GetAttribute("QALanceNoLoad") === true;
	step(0, true);
	conn = RunService.RenderStepped.Connect(() => {
		const held = RunService.IsStudio() ? game.Workspace.GetAttribute("QALanceAge") : undefined;
		const live = !typeIs(held, "number");
		const age = typeIs(held, "number") ? held : os.clock() - began;
		bare = RunService.IsStudio() && game.Workspace.GetAttribute("QALanceNoLoad") === true;
		if (age >= LANCE_TIME) return dispose();
		step(age, live);
	});
	return () => {
		if (ended) return;
		const age = os.clock() - began;
		if (age < LANCE_ERUPT) return dispose();
		// Past the last strike, where the pillars thin out.
		const fade = LANCE_SUSTAIN_END + 0.13;
		if (age < fade) began = os.clock() - fade;
	};
}

/** Builds one rig ahead of the first cast (fetch draws the textures once). */
export function lancePreload(): void {
	fetch();
	if (rigs.size() === 0) rigs.push(makeRig());
}
