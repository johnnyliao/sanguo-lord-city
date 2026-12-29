// 一瞬千斬 storm of slashes, ported from 00GameDevs "Thousand Slashes" (MIT, docs/THIRD-PARTY.md). Textures:
// tools/make-storm-textures.mjs. An arc is a half ellipse on two curved Beams (body, white-hot edge, black ink); its head and tail
// sweep by a Transparency sequence. Timing, reach and cut directions come from shared/thousandSlashes. All instances are pooled.
import { WATER, FOAM, DEEP, breakWave } from "./fishWater";
import { STORM_AUTO_AT, STORM_CUTS, STORM_RADIUS, STORM_TIME } from "shared/thousandSlashes";
import { ultimateLook } from "./ultimateTier";

const BODY = [
	["rbxassetid://127728219355786", "rbxassetid://137933852321515"],
	["rbxassetid://86693487847178", "rbxassetid://112731271314229"],
];
const EDGE = ["rbxassetid://121388055643949", "rbxassetid://111294428894364"];
const INK = ["rbxassetid://124178887955532", "rbxassetid://96301025214960"];
const FLURRY = ["rbxassetid://136829946007349", "rbxassetid://135048410175032"];
const FLURRY_INK = "rbxassetid://122922821178096";
const NEEDLE = "rbxassetid://98691380056383";
const GOUGE = "rbxassetid://78928716843109";
const FISSURE = "rbxassetid://126418344613613";
const POOL = "rbxassetid://122364037561618";
/** The same shapes in light greys (art-src/storm-neutral), tinted for weapon tiers 1-3; the black inks serve every tier. */
const NEUTRAL = new Map<string, string>([
	[BODY[0][0], "rbxassetid://124874080476572"],
	[BODY[0][1], "rbxassetid://70825485827785"],
	[BODY[1][0], "rbxassetid://133125499341087"],
	[BODY[1][1], "rbxassetid://120411765304412"],
	[EDGE[0], "rbxassetid://116094276618237"],
	[EDGE[1], "rbxassetid://134413781923170"],
	[FLURRY[0], "rbxassetid://107288050421913"],
	[FLURRY[1], "rbxassetid://123659687119765"],
	[NEEDLE, "rbxassetid://94609965549369"],
	[GOUGE, "rbxassetid://127985549744954"],
	[FISSURE, "rbxassetid://107902351619140"],
	[POOL, "rbxassetid://91112543625856"],
]);

const FAR = 150;
/** The blade's outer rim lies this share of a beam's width outside its path. */
const RIM = 0.43;
/** How far the camera behind the lord sits, for the side a plane is tilted to. */
const CAMERA_BACK = 14;
const CAMERA_UP = 8;
const KEYS = 8;
/** The two halves of an arc cross-fade over twice this angle: each texture's end samples its far, empty end (a thin line at the joint). */
const LAP = math.rad(1);
/** Seconds of the fade when the storm is interrupted. */
const STOP_FADE = 0.15;
const ARC_LIFE = 0.32;
const FINISHER_LIFE = 0.36;
/** Seconds of the short arcs' cycles after which none starts again. */
const AMBIENT_END = STORM_TIME - 0.36;
/** Hero arcs alive at once, finisher included: none is ever cut off. */
const HERO_SLOTS = 8;
const FLURRY_ARCS = 20;
const FLURRY_INKS = 8;
/** Hero arcs the storm throws by itself, evenly between the hand's cuts (one fewer before the finisher). */
const AUTO_AT = STORM_AUTO_AT;
/** The ones kept on a weak device and for other players' storms. */
const AUTO_SPARSE = [2, 7, 11, 16];
/** Brightness of a hand arc's layers. */
const BODY_GLOW = 1.3;
const EDGE_GLOW = 2.5;
const ECHO_GLOW = 0.9;
/** Short arcs and hero arcs thrown by the storm keep at least this far from the camera. */
const CAMERA_CLEAR = 10;
const NEEDLES = 6;
const GOUGES = 20;
const FISSURES = 18;
/** The thin rim on the ground at the damage radius: quarter circles. */
const RING = 4;
const RING_WIDTH = 0.4;
/** stormPreload: studs before the camera, studs a strip is long and wide, studs the row spans. */
const WARM_DEPTH = 6;
const WARM_SIZE = 3;
const WARM_SPREAD = 12;
const WARM_HIDDEN = 0.99;
const ORANGE = new ColorSequence(Color3.fromRGB(255, 85, 20));
/** Darkens the black short arcs. */
const INK_TINT = new ColorSequence(new Color3(0.55, 0.55, 0.55));
/** Tint of the finisher's cross flash. */
const FLASH_TINT = new ColorSequence(Color3.fromRGB(255, 150, 70));
const WHITE = new ColorSequence(new Color3(1, 1, 1));
/** Takes the orange rim out of the black inks on tiers 1-3. */
const INK_DARK = new ColorSequence(new Color3(0.15, 0.15, 0.15));
/** Stand-ins of a cast that starts before the textures are ready: untextured beams, which need no download. */
const PLAIN_BODY = new ColorSequence(Color3.fromRGB(255, 80, 12));
const PLAIN_EDGE = new ColorSequence(Color3.fromRGB(255, 215, 150));
/** Width of the stand-in body and edge as shares of the textured arc, and of a short arc; width left at the thin end. */
const PLAIN_WIDTH = 0.6;
const PLAIN_RIM = 0.13;
const PLAIN_FLURRY = 0.35;
const PLAIN_TIP = 0.12;
/** Seconds between the last texture being fetched and the textured look being used. */
const READY_MARGIN = 1;

/** Colours, brightness and shares of tier 4 for one cast. */
interface Paint {
	water?: boolean;
	neutral: boolean;
	width: number;
	amount: number;
	/** Opacity of the echo and ink arcs. */
	soft: number;
	/** Opacity of the ground glow. */
	haze: number;
	body: ColorSequence;
	edge: ColorSequence;
	echo: ColorSequence;
	/** Short arcs, alternating. */
	flurry: ColorSequence[];
	ink: ColorSequence;
	flurryInk: ColorSequence;
	needle: ColorSequence;
	flash: ColorSequence;
	/** Gouges, fissures and the ground glow. */
	mark: ColorSequence;
	ring: ColorSequence;
	plainBody: ColorSequence;
	plainEdge: ColorSequence;
	bodyGlow: number;
	/** Most a finisher multiplies the body by: a tint turns pale above this. */
	bodyCap: number;
	edgeGlow: number;
	echoGlow: number;
	flurryGlow: number;
	needleGlow: number;
	gougeGlow: number;
	fissureGlow: number;
}

/** Tier 4 is the orange-red baked into the textures; tiers 1-3 tint the neutral ones from ultimateLook. */
function paintFor(tier: number, water = false): Paint {
	if (!water && tier >= 4) {
		return {
			neutral: false,
			width: 1,
			amount: 1,
			soft: 1,
			haze: 1,
			body: WHITE,
			edge: WHITE,
			echo: WHITE,
			flurry: [WHITE, WHITE],
			ink: WHITE,
			flurryInk: INK_TINT,
			needle: WHITE,
			flash: FLASH_TINT,
			mark: WHITE,
			ring: ORANGE,
			plainBody: PLAIN_BODY,
			plainEdge: PLAIN_EDGE,
			bodyGlow: BODY_GLOW,
			bodyCap: math.huge,
			edgeGlow: EDGE_GLOW,
			echoGlow: ECHO_GLOW,
			flurryGlow: 2.2,
			needleGlow: 3,
			gougeGlow: 1.8,
			fissureGlow: 1.6,
		};
	}
	const look = water ? { ...ultimateLook(4), main: WATER, pale: FOAM, core: FOAM, deep: DEEP } : ultimateLook(tier);
	const main = new ColorSequence(look.main);
	const pale = new ColorSequence(look.pale);
	const core = new ColorSequence(look.core);
	const lit = math.max(0.7, look.glow);
	return {
		water,
		neutral: true,
		width: look.width,
		amount: look.amount,
		soft: look.glow,
		haze: look.glow * look.glow,
		body: main,
		edge: core,
		echo: new ColorSequence(look.deep),
		flurry: [main, pale],
		ink: INK_DARK,
		flurryInk: INK_DARK,
		needle: pale,
		flash: main,
		mark: main,
		ring: main,
		plainBody: main,
		plainEdge: core,
		bodyGlow: 1.1,
		bodyCap: 1.15,
		edgeGlow: EDGE_GLOW * look.glow,
		echoGlow: ECHO_GLOW * look.glow,
		flurryGlow: 1.3 * (0.7 + 0.3 * look.glow),
		needleGlow: 2 * look.glow,
		gougeGlow: 1.2 * lit,
		fissureGlow: 1.3 * lit,
	};
}

/** How many of `n` the k-th turn gets when only `share` of them are drawn, spread evenly over the turns. */
const portion = (k: number, n: number, share: number) => math.floor((k + 1) * n * share + 1e-6) - math.floor(k * n * share + 1e-6);

export interface StormFx {
	cut(index: number, look: Vector3): void;
	stop(): void;
}

interface Strip {
	beam: Beam;
	a0: Attachment;
	a1: Attachment;
	texture: string;
	/** Its neutral twin, or `texture` again. */
	neutral: string;
	/** Share of the length that crosses the joint with the other half, at the start and the end. */
	lapIn?: number;
	lapOut?: number;
}

/** One half ellipse: the two halves of each layer. */
interface Arc {
	age: number;
	life: number;
	live: boolean;
	body: Strip[];
	edge: Strip[];
	ink: Strip[];
	echo: Strip[];
	echoOn: boolean;
	inkOn: boolean;
	strength: number;
}

/** The repeat of one short-arc slot. */
interface Slot {
	start: number;
	period: number;
	life: number;
	cycle: number;
}

/** A short-lived single beam: flurry crescent, needle, gouge or fissure. */
interface Bit {
	strip: Strip;
	age: number;
	life: number;
	live: boolean;
}

interface Storm {
	serial: number;
	busy: boolean;
	age: number;
	stopAt?: number;
	root?: BasePart;
	own: boolean;
	low: boolean;
	/** This whole cast is drawn without textures. */
	plain: boolean;
	/** The weapon tier's look. */
	paint: Paint;
	/** Root height above the floor. */
	height: number;
	/** Follows the lord. */
	follow: BasePart;
	/** Stays where the cast began: the ground marks. */
	world: BasePart;
	pool: Strip;
	ring: Strip[];
	flash: number;
	arcs: Arc[];
	flurry: Bit[];
	inks: Bit[];
	flurrySlots: Slot[];
	inkSlots: Slot[];
	/** Next of AUTO_AT. */
	auto: number;
	/** Arcs launched this cast, read by tests. */
	launched: { hero: number; flurry: number; ink: number };
	needles: Bit[];
	gouges: Bit[];
	fissures: Bit[];
	nextGouge: number;
	random: Random;
	heroRandom: Random;
}

const storms: Storm[] = [];
let folder: Folder | undefined;
let connection: RBXScriptConnection | undefined;
let warmed = false;
let ready = false;

/** The textured look or the stand-in: decided once per cast. */
function plainCast(): boolean {
	const forced = game.GetService("RunService").IsStudio() && game.Workspace.GetAttribute("DebugStormPlain") === true;
	return forced || !ready;
}

/** Texture, colour and brightness of a pooled strip for this cast. */
function dress(s: Strip, storm: Storm, colour: ColorSequence, brightness: number): void {
	s.beam.Texture = storm.plain ? "" : storm.paint.neutral ? s.neutral : s.texture;
	s.beam.Color = colour;
	s.beam.Brightness = brightness;
}

/** Dresses every pooled strip: a set last used by another tier keeps nothing of it. */
function paintStorm(storm: Storm): void {
	const p = storm.paint;
	const body = storm.plain ? p.plainBody : p.body;
	const edge = storm.plain ? p.plainEdge : p.edge;
	for (const arc of storm.arcs) {
		for (const s of arc.body) dress(s, storm, body, p.bodyGlow);
		for (const s of arc.edge) dress(s, storm, edge, p.edgeGlow);
		for (const s of arc.ink) dress(s, storm, p.ink, 1);
		for (const s of arc.echo) dress(s, storm, p.echo, p.echoGlow);
	}
	storm.flurry.forEach((bit, i) => dress(bit.strip, storm, storm.plain ? p.plainBody : p.flurry[i % 2], p.flurryGlow));
	for (const bit of storm.inks) dress(bit.strip, storm, p.flurryInk, 1);
	for (const bit of storm.needles) dress(bit.strip, storm, p.needle, p.needleGlow);
	for (const bit of storm.gouges) dress(bit.strip, storm, p.mark, p.gougeGlow);
	for (const bit of storm.fissures) dress(bit.strip, storm, p.mark, p.fissureGlow);
	dress(storm.pool, storm, p.mark, 1.05);
	for (const s of storm.ring) dress(s, storm, p.ring, 2);
}

/** The stand-in arc: a solid orange band thinning to both ends, a pale line on its outer rim. */
function plainArc(arc: Arc, centre: Vector3, f: Vector3, d: Vector3, from: number, to: number, w: number): void {
	const band = (halves: Strip[], out: number, thick: number) => {
		const k = 1 + (w * out) / f.Magnitude;
		layArc(halves, centre, f.mul(k), d.mul(k), from, to, thick, LAP);
		halves[0].beam.Width0 = thick * PLAIN_TIP;
		halves[1].beam.Width1 = thick * PLAIN_TIP;
	};
	band(arc.body, RIM - PLAIN_WIDTH / 2, w * PLAIN_WIDTH);
	band(arc.edge, RIM, w * PLAIN_RIM);
}

function lowQuality(): boolean {
	const [ok, level] = pcall(() => (UserSettings().GetService("UserGameSettings") as UserGameSettings).SavedQualityLevel.Value);
	return ok && typeIs(level, "number") && level >= 1 && level <= 3;
}

function hostPart(parent: Instance, name: string): Part {
	const p = new Instance("Part");
	p.Name = name;
	p.Anchored = true;
	p.CanCollide = false;
	p.CanTouch = false;
	p.CanQuery = false;
	p.CastShadow = false;
	p.Transparency = 1;
	p.Size = new Vector3(0.2, 0.2, 0.2);
	p.Parent = parent;
	return p;
}

function strip(host: BasePart, texture: string, emission: number, brightness: number, z: number, segments = 1, facing = false): Strip {
	const a0 = new Instance("Attachment");
	a0.Parent = host;
	const a1 = new Instance("Attachment");
	a1.Parent = host;
	const beam = new Instance("Beam");
	beam.Attachment0 = a0;
	beam.Attachment1 = a1;
	beam.Texture = texture;
	beam.TextureMode = Enum.TextureMode.Stretch;
	beam.TextureLength = 1;
	beam.TextureSpeed = 0;
	beam.FaceCamera = facing;
	beam.Segments = segments;
	beam.Color = WHITE;
	beam.LightInfluence = 0;
	beam.LightEmission = emission;
	beam.Brightness = brightness;
	beam.ZOffset = z;
	beam.Enabled = false;
	beam.Parent = host;
	return { beam, a0, a1, texture, neutral: NEUTRAL.get(texture) ?? texture };
}

function show(s: Strip, alpha: number): void {
	const on = alpha > 0.02;
	s.beam.Enabled = on;
	if (on) s.beam.Transparency = new NumberSequence(1 - math.min(1, alpha));
}

function width(s: Strip, w: number): void {
	s.beam.Width0 = w;
	s.beam.Width1 = w;
}

const smooth = (a: number, b: number, x: number) => {
	const t = math.clamp((x - a) / (b - a), 0, 1);
	return t * t * (3 - 2 * t);
};

/** Draws one half of an arc (u from `u0` to u0 + 0.5) as far as the head has come and the tail has not yet eaten. */
function sweep(s: Strip, u0: number, head: number, tail: number, alpha: number): void {
	const gone = alpha <= 0.02 || head - 0.02 <= u0 || tail - 0.04 >= u0 + 0.5;
	s.beam.Enabled = !gone;
	if (gone) return;
	const lapIn = s.lapIn ?? 0;
	const lapOut = s.lapOut ?? 0;
	const shares = [0];
	if (lapIn > 0) shares.push(lapIn);
	for (let i = 1; i < KEYS - 1; i++) shares.push(i / (KEYS - 1));
	if (lapOut > 0) shares.push(1 - lapOut);
	shares.push(1);
	const keys = shares.map((share) => {
		const u = u0 + share * 0.5;
		let a = (1 - smooth(head - 0.1, head + 0.02, u)) * smooth(tail - 0.04, tail + 0.26, u);
		if (share < lapIn) a *= (share / lapIn) ** 0.75;
		if (1 - share < lapOut) a *= ((1 - share) / lapOut) ** 0.75;
		return new NumberSequenceKeypoint(share, 1 - math.clamp(a * alpha, 0, 1));
	});
	s.beam.Transparency = new NumberSequence(keys);
}

/**
 * Lays one or two beams on the curve centre + f cos θ + d sin θ, θ from `from` to `to`. A single cubic is exact enough for under 100°, also
 * when the ellipse is squashed. The width of each beam lies in the plane, pointing outward (the texture's rim side).
 */
function layArc(halves: Strip[], centre: Vector3, f: Vector3, d: Vector3, from: number, to: number, w: number, lap = 0): void {
	const at = (angle: number): [CFrame, number] => {
		const p = f.mul(math.cos(angle)).add(d.mul(math.sin(angle)));
		const tangent = d.mul(math.cos(angle)).sub(f.mul(math.sin(angle)));
		const along = tangent.Unit;
		const out = p.sub(along.mul(p.Dot(along))).Unit;
		return [CFrame.fromMatrix(centre.add(p), along, out), tangent.Magnitude];
	};
	const half = (to - from) / halves.size();
	halves.forEach((s, i) => {
		const before = i > 0 ? lap : 0;
		const after = i < halves.size() - 1 ? lap : 0;
		const span = half + before + after;
		const k = (4 / 3) * math.tan(span / 4);
		s.lapIn = (before * 2) / span;
		s.lapOut = (after * 2) / span;
		const [c0, speed0] = at(from + half * i - before);
		const [c1, speed1] = at(from + half * (i + 1) + after);
		s.a0.CFrame = c0;
		s.a1.CFrame = c1;
		s.beam.CurveSize0 = speed0 * k;
		s.beam.CurveSize1 = speed1 * k;
		width(s, w);
	});
}

function makeArc(host: BasePart, variant: number): Arc {
	const pair = (textures: string[], emission: number, brightness: number, z: number) =>
		textures.map((id) => strip(host, id, emission, brightness, z, 20));
	return {
		age: 0,
		life: ARC_LIFE,
		live: false,
		body: pair(BODY[variant % 2], 0, BODY_GLOW, 0.02),
		edge: pair(EDGE, 1, EDGE_GLOW, 0.12),
		ink: pair(INK, 0, 1, -0.12),
		echo: pair(BODY[(variant + 1) % 2], 0.35, ECHO_GLOW, -0.25),
		echoOn: true,
		inkOn: true,
		strength: 1,
	};
}

function makeBit(host: BasePart, texture: string, emission: number, brightness: number, z: number, segments = 1, facing = false): Bit {
	return { strip: strip(host, texture, emission, brightness, z, segments, facing), age: 0, life: 1, live: false };
}

function build(): Folder {
	if (folder !== undefined && folder.Parent !== undefined) return folder;
	const made = new Instance("Folder");
	made.Name = "ThousandSlashesFx";
	made.Parent = game.Workspace;
	folder = made;
	storms.clear();
	return made;
}

function makeStorm(): Storm {
	const parent = build();
	const follow = hostPart(parent, "StormFollow");
	const world = hostPart(parent, "StormGround");
	const many = (n: number, f: (i: number) => Bit) => {
		const list: Bit[] = [];
		for (let i = 0; i < n; i++) list.push(f(i));
		return list;
	};
	const arcs: Arc[] = [];
	for (let i = 0; i < HERO_SLOTS; i++) arcs.push(makeArc(follow, i));
	const storm: Storm = {
		serial: 0,
		busy: false,
		age: 0,
		own: true,
		low: false,
		plain: false,
		paint: paintFor(4),
		height: 3,
		follow,
		world,
		pool: strip(follow, POOL, 0.45, 1.05, 0.02),
		ring: [],
		flash: 0,
		arcs,
		flurry: many(FLURRY_ARCS, (i) => makeBit(follow, FLURRY[i % 2], 0.25, 2.2, 0, 16)),
		inks: many(FLURRY_INKS, () => makeBit(follow, FLURRY_INK, 0, 1, 0.05, 16)),
		needles: many(NEEDLES, () => makeBit(follow, NEEDLE, 1, 3, 0.6, 1, true)),
		gouges: many(GOUGES, () => makeBit(world, GOUGE, 0.25, 1.8, 0)),
		fissures: many(FISSURES, () => makeBit(world, FISSURE, 0.4, 1.6, 0.05)),
		nextGouge: 0,
		flurrySlots: [],
		inkSlots: [],
		auto: 0,
		launched: { hero: 0, flurry: 0, ink: 0 },
		random: new Random(202611),
		heroRandom: new Random(7312),
	};
	for (let i = 0; i < RING; i++) storm.ring.push(strip(follow, "", 0.3, 2, 0.05, 24));
	storms.push(storm);
	return storm;
}

function hide(storm: Storm): void {
	storm.pool.beam.Enabled = false;
	for (const s of storm.ring) s.beam.Enabled = false;
	for (const arc of storm.arcs) {
		for (const list of [arc.body, arc.edge, arc.ink, arc.echo]) for (const s of list) s.beam.Enabled = false;
	}
	for (const list of [storm.flurry, storm.inks, storm.needles, storm.gouges, storm.fissures]) {
		for (const bit of list) bit.strip.beam.Enabled = false;
	}
}

function release(storm: Storm): void {
	hide(storm);
	for (const [name, count] of pairs(storm.launched)) storm.follow.SetAttribute(name, count);
	for (const arc of storm.arcs) arc.live = false;
	for (const list of [storm.flurry, storm.inks, storm.needles, storm.gouges, storm.fissures]) {
		for (const bit of list) bit.live = false;
	}
	storm.busy = false;
	storm.root = undefined;
}

function tooFar(storm: Storm, at: Vector3): boolean {
	const camera = game.Workspace.CurrentCamera;
	return !storm.own && camera !== undefined && camera.CFrame.Position.sub(at).Magnitude > FAR;
}

/** Flattens an ellipse that would sink more than about a stud into the ground or tower over `top`. */
function fit(storm: Storm, centreY: number, f: Vector3, d: Vector3, from: number, to: number, top: number): [Vector3, Vector3] {
	let low = 0;
	let high = 0;
	for (let i = 0; i <= 10; i++) {
		const angle = from + ((to - from) * i) / 10;
		const y = f.Y * math.cos(angle) + d.Y * math.sin(angle);
		low = math.min(low, y);
		high = math.max(high, y);
	}
	const floor = -(storm.height - 0.8) - centreY;
	const squash = math.min(1, low < floor ? floor / low : 1, high > top - centreY ? (top - centreY) / high : 1);
	return [new Vector3(f.X, f.Y * squash, f.Z), new Vector3(d.X, d.Y * squash, d.Z)];
}

/** Smaller where the arc would sweep right past the camera and fill the screen. */
function clearance(storm: Storm, centre: Vector3, f: Vector3, d: Vector3, from: number, to: number): number {
	const camera = game.Workspace.CurrentCamera;
	if (camera === undefined) return 1;
	const eye = camera.CFrame.Position.sub(storm.follow.Position).sub(centre);
	for (let i = 0; i <= 8; i++) {
		const angle = from + ((to - from) * i) / 8;
		if (f.mul(math.cos(angle)).add(d.mul(math.sin(angle))).sub(eye).Magnitude < CAMERA_CLEAR) return 0.7;
	}
	return 1;
}

/** A short crescent anywhere in the circle, in a plane of its own, mostly lying flat so that it is never a mere line from behind. */
function spawnFlurry(storm: Storm, bit: Bit, ink: boolean, life: number): void {
	const r = storm.random;
	const radius = ink ? r.NextNumber(7.5, 11.5) : r.NextNumber(6.5, 11);
	// its own centre stays far enough inside for the whole crescent to lie within the damage radius
	const away = math.sqrt(r.NextNumber(0, 1)) * (STORM_RADIUS - radius);
	const bearing = r.NextNumber(0, math.pi * 2);
	const centre = new Vector3(math.cos(bearing) * away, r.NextNumber(1, 6) - storm.height, math.sin(bearing) * away);
	const normal = new Vector3(r.NextNumber(-0.9, 0.9), 1, r.NextNumber(-0.9, 0.9)).Unit;
	const heading = r.NextNumber(0, math.pi * 2);
	const side = new Vector3(math.cos(heading), 0, math.sin(heading));
	const forward = side.sub(normal.mul(side.Dot(normal))).Unit;
	const across = normal.Cross(forward).mul(r.NextInteger(0, 1) === 0 ? 1 : -1);
	const half = math.rad(r.NextNumber(45, 55));
	let [f, d] = fit(storm, centre.Y, forward.mul(radius), across.mul(radius * r.NextNumber(0.75, 0.9)), -half, half, 8);
	const shrink = clearance(storm, centre, f, d, -half, half);
	f = f.mul(shrink);
	d = d.mul(shrink);
	layArc([bit.strip], centre, f, d, -half, half, (ink ? r.NextNumber(2.4, 3.4) : r.NextNumber(2.8, 4.4)) * shrink * storm.paint.width);
	if (!ink && storm.plain) {
		const wide = bit.strip.beam.Width0 * PLAIN_FLURRY;
		bit.strip.beam.Width0 = wide * PLAIN_TIP;
		bit.strip.beam.Width1 = wide;
	}
	bit.age = 0;
	bit.life = life;
	bit.live = true;
}

/** Head and tail of a one-beam crescent: transparency keys over its whole length. */
function sweepBit(bit: Bit, alpha: number): void {
	const phase = bit.age / bit.life;
	const head = 0.15 + smooth(0, 0.45, phase);
	const tail = smooth(0.35, 1, phase) * 1.1;
	const keys: NumberSequenceKeypoint[] = [];
	for (let i = 0; i < 6; i++) {
		const u = i / 5;
		const a = (1 - smooth(head - 0.15, head + 0.02, u)) * smooth(tail - 0.04, tail + 0.3, u);
		keys.push(new NumberSequenceKeypoint(u, 1 - math.clamp(a * alpha, 0, 1)));
	}
	bit.strip.beam.Transparency = new NumberSequence(keys);
	bit.strip.beam.Enabled = alpha > 0.02;
}

function freeBit(list: Bit[]): Bit {
	let best = list[0];
	for (const bit of list) {
		if (!bit.live) return bit;
		if (bit.age > best.age) best = bit;
	}
	return best;
}

/** A needle flash in the screen plane: `at` in the follow host's space. */
function needle(storm: Storm, at: Vector3, angle: number, length: number, w: number, life: number, tint = storm.paint.needle): void {
	// no stand-in: a needle is nothing but its texture
	if (storm.plain) return;
	const camera = game.Workspace.CurrentCamera;
	const right = camera ? camera.CFrame.RightVector : Vector3.xAxis;
	const up = camera ? camera.CFrame.UpVector : Vector3.yAxis;
	const half = right.mul(math.cos(angle)).add(up.mul(math.sin(angle))).mul(length / 2);
	const bit = freeBit(storm.needles);
	bit.strip.beam.Color = tint;
	bit.strip.a0.Position = at.sub(half);
	bit.strip.a1.Position = at.add(half);
	width(bit.strip, w * storm.paint.width);
	bit.age = 0;
	bit.life = life;
	bit.live = true;
}

/** A flat beam on the ground from `a` to `b` (world). */
function layGround(storm: Storm, bit: Bit, a: Vector3, b: Vector3, w: number, life: number): void {
	const dir = b.sub(a).Unit;
	const cross = dir.Cross(Vector3.yAxis);
	const origin = storm.world.Position;
	bit.strip.a0.CFrame = CFrame.fromMatrix(a.sub(origin), dir, cross);
	bit.strip.a1.CFrame = CFrame.fromMatrix(b.sub(origin), dir, cross);
	width(bit.strip, w * storm.paint.width);
	bit.age = 0;
	bit.life = life;
	bit.live = true;
}

function ground(storm: Storm, root: BasePart, index: number, finisher: boolean): void {
	const r = storm.random;
	const floor = new Vector3(root.Position.X, root.Position.Y - storm.height, root.Position.Z);
	const way = (angle: number) => new Vector3(math.cos(angle), 0, math.sin(angle));
	const full = finisher ? (storm.low ? 9 : FISSURES) : storm.low ? 3 : 7;
	const count = math.max(1, math.round(full * storm.paint.amount));
	const turn = r.NextNumber(0, math.pi * 2);
	for (let i = 0; i < count; i++) {
		const dir = way(turn + ((i + r.NextNumber(-0.3, 0.3)) / count) * math.pi * 2);
		const lift = new Vector3(0, 0.14 + i * 0.004, 0);
		const near = floor.add(dir.mul(finisher ? 1 : 2.5)).add(lift);
		const far = floor.add(dir.mul(finisher ? r.NextNumber(9.5, STORM_RADIUS + 1) : r.NextNumber(9, STORM_RADIUS - 0.5))).add(lift);
		layGround(storm, freeBit(storm.fissures), near, far, finisher ? r.NextNumber(2.2, 3.2) : r.NextNumber(1.2, 1.8), finisher ? 0.45 : 0.25);
	}
	const marks = storm.low ? GOUGES / 2 : GOUGES;
	const cuts = portion(index, storm.low ? 1 : 3, storm.paint.amount);
	for (let i = 0; i < cuts; i++) {
		const length = r.NextNumber(5, 8.5);
		const centre = floor.add(way(r.NextNumber(0, math.pi * 2)).mul(r.NextNumber(3, STORM_RADIUS - length / 2)));
		const half = way(r.NextNumber(0, math.pi * 2)).mul(length / 2);
		const height = new Vector3(0, 0.07 + (storm.nextGouge % GOUGES) * 0.004, 0);
		const bit = storm.gouges[storm.nextGouge % marks];
		storm.nextGouge++;
		layGround(storm, bit, centre.sub(half).add(height), centre.add(half).add(height), r.NextNumber(0.9, 1.5), STORM_TIME);
	}
}

interface Shape {
	look: Vector3;
	cut: Vector2;
	reach: number;
	w: number;
	from: number;
	to: number;
	height: number;
	life: number;
	lean: number;
	/** Highest point above the root. */
	top: number;
	/** Opacity and brightness against a hand arc. */
	strength: number;
	glow: number;
	/** Thrown by the storm: the plane leans to the real camera. */
	auto?: boolean;
	/** Keeps its full size even right past the camera: the finisher. */
	near?: boolean;
}

/** A hero arc in the plane of `look` and the cut, turned about the cut toward the camera, squashed where it would sink or tower. */
function hero(storm: Storm, shape: Shape, echoOn: boolean, inkOn: boolean): void {
	let arc = storm.arcs[0];
	for (const a of storm.arcs) {
		if (!a.live) {
			arc = a;
			break;
		}
		if (a.age > arc.age) arc = a;
	}
	const { look, cut, from, to } = shape;
	// thinner on a low tier; the radius below grows with it, so the outer rim stays at the reach
	const w = shape.w * storm.paint.width;
	const right = look.Cross(Vector3.yAxis);
	const way = right.mul(cut.X).add(Vector3.yAxis.mul(cut.Y * 0.7)).Unit;
	const normal = look.Cross(way).Unit;
	const camera = game.Workspace.CurrentCamera;
	const behind = look.mul(-CAMERA_BACK).add(new Vector3(0, CAMERA_UP, 0));
	const view = (shape.auto && camera !== undefined ? camera.CFrame.Position.sub(storm.follow.Position) : behind).Unit;
	const tilted = (sign: number) => look.mul(math.cos(shape.lean)).add(normal.mul(math.sin(shape.lean) * sign));
	const facing = (sign: number) => math.abs(tilted(sign).Cross(way).Unit.Dot(view));
	const forward = tilted(facing(1) >= facing(-1) ? 1 : -1);
	const radius = shape.reach - w * RIM;
	const centre = new Vector3(0, shape.height, 0);
	let [f, d] = fit(storm, shape.height, forward.mul(radius), way.mul(radius * 0.92), from, to, shape.top);
	let thick = w;
	if (shape.near !== true) {
		const shrink = clearance(storm, centre, f, d, from, to);
		f = f.mul(shrink);
		d = d.mul(shrink);
		thick *= shrink;
	}
	layArc(arc.body, centre, f, d, from, to, thick, LAP);
	// the edge's outer rim on the body's, a little thicker than its share
	layArc(arc.edge, centre, f, d, from, to, thick * 1.06, LAP);
	layArc(arc.ink, centre, f.mul(1.07), d.mul(1.07), from, to, thick * 0.62, LAP);
	layArc(arc.echo, centre.add(new Vector3(0, -0.5, 0)), f.mul(0.82), d.mul(0.82), from, to, thick * 0.8, LAP);
	if (storm.plain) plainArc(arc, centre, f, d, from, to, thick);
	const p = storm.paint;
	for (const s of arc.body) s.beam.Brightness = p.bodyGlow * math.min(shape.glow, p.bodyCap);
	for (const s of arc.edge) s.beam.Brightness = p.edgeGlow * shape.glow;
	for (const s of arc.echo) s.beam.Brightness = p.echoGlow * shape.glow;
	arc.strength = shape.strength;
	storm.launched.hero++;
	arc.age = 0;
	arc.life = shape.life;
	arc.live = true;
	arc.echoOn = echoOn && !storm.low && !storm.plain;
	if (p.water && !shape.auto) breakWave(storm.follow.Position.add(centre), f, d, from, to, shape.near === true, storm.low);
	arc.inkOn = !p.water && inkOn && !storm.low && !storm.plain && p.amount >= 0.3;
}

/** One of the storm's own hero arcs: any heading around the lord, any tilt, thinner and dimmer than the hand's. */
function autoArc(storm: Storm, index: number, nth: number): void {
	const r = storm.heroRandom;
	// the golden angle keeps neighbours apart whatever the start
	const heading = nth * 2.39996 + r.NextNumber(-0.4, 0.4);
	const roll = r.NextNumber(-0.75, 0.75) + (nth % 2 === 0 ? 0 : math.pi);
	const half = math.rad(r.NextNumber(45, 55));
	hero(
		storm,
		{
			look: new Vector3(math.cos(heading), 0, math.sin(heading)),
			cut: new Vector2(math.cos(roll), math.sin(roll)),
			reach: 15 * r.NextNumber(0.9, 1.05),
			w: r.NextNumber(3.0, 3.8),
			from: -half,
			to: half,
			height: r.NextNumber(-0.3, 2.8),
			life: 0.36,
			lean: math.rad(r.NextNumber(8, 40)),
			top: 7,
			strength: 1,
			glow: 0.9,
			auto: true,
		},
		false,
		true,
	);
}

function cutStorm(storm: Storm, index: number, flat: Vector3): void {
	const root = storm.root;
	const slash = STORM_CUTS[index];
	if (root === undefined || slash === undefined || storm.stopAt !== undefined || tooFar(storm, root.Position)) return;
	const planar = new Vector3(flat.X, 0, flat.Z);
	const look = planar.Magnitude > 0.01 ? planar.Unit : new Vector3(0, 0, -1);
	const r = storm.random;
	const finisher = index === STORM_CUTS.size() - 1;
	if (!finisher) {
		const reach = 15 * r.NextNumber(0.9, 1.05);
		hero(
			storm,
			{
				look,
				cut: slash.cut,
				reach,
				w: r.NextNumber(3.8, 4.5),
				from: math.rad(-80),
				to: math.rad(80),
				height: r.NextNumber(0, 1.2),
				life: ARC_LIFE,
				lean: math.rad(math.abs(slash.cut.Y) > 0.4 ? 40 : 22),
				top: 11,
				strength: 1,
				glow: 1,
			},
			true,
			true,
		);
		if (portion(index, 1, storm.paint.amount) > 0) {
			needle(
				storm,
				look.mul(r.NextNumber(5, 8)).add(new Vector3(r.NextNumber(-3, 3), r.NextNumber(0, 3), r.NextNumber(-2, 2))),
				r.NextNumber(0.4, 1.1) * (r.NextInteger(0, 1) === 0 ? 1 : -1),
				r.NextNumber(8, 12),
				r.NextNumber(0.6, 0.9),
				0.08,
			);
		}
		storm.flash = math.max(storm.flash, 0.2);
	} else {
		// overhead: from behind the lord's head down to the ground ahead
		hero(
			storm,
			{
				look,
				cut: slash.cut,
				reach: 18,
				w: 9,
				from: math.rad(-70),
				to: math.rad(42),
				height: 3,
				life: FINISHER_LIFE,
				lean: math.rad(40),
				top: 9.5,
				strength: 1,
				glow: 1.6,
				near: true,
			},
			true,
			true,
		);
		// and the widest ring around
		hero(
			storm,
			{
				look,
				cut: new Vector2(1, 0),
				reach: 17.5,
				w: 7,
				from: math.rad(-100),
				to: math.rad(100),
				height: -0.6,
				life: FINISHER_LIFE,
				lean: math.rad(25),
				top: 11,
				strength: 1,
				glow: 1.3,
				near: true,
			},
			false,
			true,
		);
		const at = look.mul(6).add(new Vector3(0, 5, 0));
		// the large cross first, then the small one as far as the tier goes
		const flash = storm.paint.flash;
		const needles = math.max(2, math.round(4 * storm.paint.amount));
		for (const sign of [1, -1]) needle(storm, at, sign * 0.75, 14, 1.2, 0.22, flash);
		for (let i = 0; i < needles - 2; i++) needle(storm, at.add(new Vector3(0, -0.5, 0)), (i === 0 ? 1 : -1) * 0.55, 8, 0.7, 0.16, flash);
		storm.flash = 0.6;
	}
	if (!storm.plain) ground(storm, root, index, finisher);
}

function stepStorm(storm: Storm, dt: number): void {
	storm.age += dt;
	const age = storm.age;
	const root = storm.root;
	if (root === undefined || root.Parent === undefined) storm.stopAt ??= age;
	const stopping = storm.stopAt === undefined ? 1 : 1 - (age - storm.stopAt) / STOP_FADE;
	if (age >= STORM_TIME || stopping <= 0) {
		release(storm);
		return;
	}
	if (root !== undefined && root.Parent !== undefined) {
		if (tooFar(storm, root.Position)) {
			hide(storm);
			return;
		}
		storm.follow.CFrame = new CFrame(root.Position);
	}
	const master = math.min(1, stopping);
	// the ambient layers end first, the finisher and the ground last
	const ambient = master * math.min(1, age / 0.08) * (1 - smooth(STORM_TIME - 0.36, STORM_TIME - 0.08, age));
	const last = master * (1 - smooth(STORM_TIME - 0.14, STORM_TIME - 0.01, age));

	storm.flash = math.max(0, storm.flash - dt * 2.2);
	// its readable edge lies at the true damage radius
	const poolHalf = (STORM_RADIUS * 13) / 12;
	const floor = 0.1 - storm.height;
	storm.pool.a0.CFrame = new CFrame(-poolHalf, floor, 0).mul(CFrame.Angles(-math.pi / 2, 0, 0));
	storm.pool.a1.CFrame = new CFrame(poolHalf, floor, 0).mul(CFrame.Angles(-math.pi / 2, 0, 0));
	width(storm.pool, poolHalf * 2);
	show(storm.pool, storm.plain ? 0 : (0.65 + storm.flash) * storm.paint.haze * math.max(ambient, storm.flash > 0.3 ? last : 0));
	const rim = new Vector3(0, floor + 0.04, 0);
	for (let i = 0; i < 2; i++) {
		const pieces = [storm.ring[i * 2], storm.ring[i * 2 + 1]];
		layArc(pieces, rim, Vector3.xAxis.mul(STORM_RADIUS), Vector3.zAxis.mul(STORM_RADIUS), math.pi * i, math.pi * (i + 1), RING_WIDTH * math.max(0.6, storm.paint.width));
	}
	const rimAlpha = master * math.min(1, age / 0.08) * (1 - smooth(STORM_TIME - 0.4, STORM_TIME - 0.02, age));
	for (const s of storm.ring) show(s, rimAlpha * 0.9);

	while (storm.auto < AUTO_AT.size() && age >= AUTO_AT[storm.auto]) {
		const index = storm.auto++;
		const sparse = AUTO_SPARSE.indexOf(index);
		if (storm.stopAt !== undefined || (storm.low && sparse < 0)) continue;
		// a low tier draws an even share of them (at least one of the few on a weak device)
		const turn = storm.low ? sparse : index;
		const amount = storm.low ? math.max(0.25, storm.paint.amount) : storm.paint.amount;
		if (portion(turn, 1, amount) > 0) autoArc(storm, index, math.floor(index * storm.paint.amount));
	}

	for (const arc of storm.arcs) {
		if (!arc.live) continue;
		arc.age += dt;
		if (arc.age >= arc.life) {
			arc.live = false;
			for (const list of [arc.body, arc.edge, arc.ink, arc.echo]) for (const s of list) s.beam.Enabled = false;
			continue;
		}
		const t = arc.age;
		const k = arc.life / ARC_LIFE;
		// the blade is already a third of the way at the first frame: it crosses the front with the hand
		const head = 0.34 + 0.8 * smooth(0, 0.11 * k, t);
		const tail = 1.14 * smooth(0.11 * k, arc.life, t);
		const fade = last * arc.strength * (1 - smooth(arc.life * 0.68, arc.life, t));
		arc.body.forEach((s, i) => sweep(s, i * 0.5, head, tail, fade));
		// the white edge leads and goes out first
		arc.edge.forEach((s, i) => sweep(s, i * 0.5, head + 0.02, tail * 1.1, fade));
		arc.ink.forEach((s, i) => sweep(s, i * 0.5, head - 0.08, tail, arc.inkOn ? fade * 0.95 * storm.paint.soft : 0));
		arc.echo.forEach((s, i) => sweep(s, i * 0.5, head - 0.25, tail - 0.1, arc.echoOn ? fade * 0.45 * storm.paint.soft : 0));
	}

	const amount = storm.paint.amount;
	const flurry = math.round((storm.low ? (storm.own ? 8 : FLURRY_ARCS / 2) : FLURRY_ARCS) * amount);
	// the lowest tier is a clean cut: no black ink
	const inks = storm.paint.water || amount < 0.3 ? 0 : math.round((storm.low ? FLURRY_INKS / 2 : FLURRY_INKS) * amount);
	const step = (list: Bit[], slots: Slot[], count: number, ink: boolean) => {
		list.forEach((bit, i) => {
			if (bit.live) {
				bit.age += dt;
				if (bit.age >= bit.life) bit.live = false;
			}
			const slot = slots[i];
			if (i < count && age >= slot.start && storm.stopAt === undefined) {
				const cycle = math.floor((age - slot.start) / slot.period);
				if (cycle > slot.cycle && slot.start + cycle * slot.period <= AMBIENT_END) {
					slot.cycle = cycle;
					spawnFlurry(storm, bit, ink, slot.life);
					if (ink) storm.launched.ink++;
					else storm.launched.flurry++;
				}
			}
			if (bit.live) sweepBit(bit, ink ? ambient * storm.paint.soft : ambient);
			else bit.strip.beam.Enabled = false;
		});
	};
	step(storm.flurry, storm.flurrySlots, flurry, false);
	if (!storm.plain) step(storm.inks, storm.inkSlots, inks, true);

	for (const bit of storm.needles) {
		if (!bit.live) continue;
		bit.age += dt;
		const k = bit.age / bit.life;
		bit.live = k < 1;
		show(bit.strip, bit.live ? last * (1 - k * k) : 0);
	}
	for (const bit of storm.fissures) {
		if (!bit.live) continue;
		bit.age += dt;
		const k = bit.age / bit.life;
		bit.live = k < 1;
		show(bit.strip, bit.live ? last * (1 - smooth(0.4, 1, k)) : 0);
	}
	for (const bit of storm.gouges) {
		if (!bit.live) continue;
		bit.age += dt;
		show(bit.strip, master * math.min(1, bit.age / 0.05) * (1 - smooth(STORM_TIME - 0.3, STORM_TIME - 0.02, age)));
	}
}

/** One RenderStepped connection, only while a storm is live. */
function run(): void {
	if (connection !== undefined) return;
	connection = game.GetService("RunService").RenderStepped.Connect((dt) => {
		let busy = false;
		for (const storm of storms) {
			if (!storm.busy) continue;
			stepStorm(storm, dt);
			busy = busy || storm.busy;
		}
		if (!busy) {
			connection?.Disconnect();
			connection = undefined;
		}
	});
}

export function startStorm(root: BasePart, own: boolean, tier: number, water = false): StormFx {
	build();
	const storm = storms.find((s) => !s.busy) ?? makeStorm();
	storm.serial++;
	const serial = storm.serial;
	storm.busy = true;
	storm.age = 0;
	storm.stopAt = undefined;
	storm.root = root;
	storm.own = own;
	const touch = game.GetService("UserInputService").PreferredInput === Enum.PreferredInput.Touch;
	storm.low = !own || touch || lowQuality();
	storm.plain = plainCast();
	storm.paint = paintFor(tier, water);
	paintStorm(storm);
	storm.flash = 0;
	storm.nextGouge = 0;
	storm.random = new Random(202611);
	storm.heroRandom = new Random(7312);
	storm.auto = 0;
	storm.launched = { hero: 0, flurry: 0, ink: 0 };
	// the source's repeats: many short crescents and a few black ones, each slot on its own beat
	const r = storm.random;
	const slots = (n: number, f: (i: number) => Slot) => {
		const list: Slot[] = [];
		for (let i = 0; i < n; i++) list.push(f(i));
		return list;
	};
	storm.flurrySlots = slots(FLURRY_ARCS, (i) => ({
		start: i < 4 ? 0.005 + i * 0.01 : 0.04 + ((i - 4) / 36) * 0.68,
		period: r.NextNumber(1.55, 2.2) / 6,
		life: r.NextNumber(1.0, 1.4) / 6,
		cycle: -1,
	}));
	storm.inkSlots = slots(FLURRY_INKS, (i) => ({ start: (i * 0.2) / 6, period: 0.245, life: 0.195, cycle: -1 }));
	const humanoid = root.Parent?.FindFirstChildOfClass("Humanoid");
	storm.height = humanoid ? humanoid.HipHeight + root.Size.Y / 2 : 3;
	storm.follow.CFrame = new CFrame(root.Position);
	storm.world.CFrame = new CFrame(root.Position);
	run();
	// a set is reused: an old handle no longer reaches it
	const current = () => storm.busy && storm.serial === serial;
	return {
		cut(index: number, look: Vector3) {
			if (current()) cutStorm(storm, index, look);
		},
		stop() {
			if (current()) storm.stopAt ??= storm.age;
		},
	};
}

/**
 * The first draw of a texture takes seconds (PreloadAsync does not help) and a tiny draw loads a tiny copy only: each is drawn
 * large and all but invisible along the lower edge of the screen for a while after the client starts.
 */
/** `extra`: textures of other effects to draw once, hidden, so that their first cast is not missing them. */
export function stormPreload(extra: string[] = []): void {
	if (warmed) return;
	warmed = true;
	const part = hostPart(game.Workspace, "StormWarm");
	const all = [...BODY[0], ...BODY[1], ...EDGE, ...FLURRY, FLURRY_INK, NEEDLE, GOUGE, FISSURE, POOL, ...extra];
	// Neutral blade arcs and ink are shared with Fierce Slash. Load them only when drawn.
	for (const source of [...FLURRY, NEEDLE, GOUGE, FISSURE, POOL]) {
		const neutral = NEUTRAL.get(source);
		if (neutral !== undefined) all.push(neutral);
	}
	all.forEach((id, i) => {
		const s = strip(part, id, 0, 1, 0, 1, true);
		const x = (i / (all.size() - 1) - 0.5) * WARM_SPREAD;
		s.a0.Position = new Vector3(x - WARM_SIZE / 2, 0, 0);
		s.a1.Position = new Vector3(x + WARM_SIZE / 2, 0, 0);
		width(s, WARM_SIZE);
		s.beam.Transparency = new NumberSequence(WARM_HIDDEN);
		s.beam.Enabled = true;
	});
	task.spawn(() => {
		const began = os.clock();
		const provider = game.GetService("ContentProvider");
		pcall(() => provider.PreloadAsync(all));
		while (!all.every((id) => provider.GetAssetFetchStatus(id) === Enum.AssetFetchStatus.Success)) task.wait(0.25);
		game.Workspace.SetAttribute("StormFetchedIn", os.clock() - began);
		task.wait(READY_MARGIN);
		ready = true;
	});
	task.spawn(() => {
		// For good: a texture that is not drawn for a while is dropped, and its next first draw is a white card.
		while (true) {
			const camera = game.Workspace.CurrentCamera;
			// Half of each strip is below the screen.
			if (camera !== undefined) {
				const low = math.tan(math.rad(camera.FieldOfView / 2)) * WARM_DEPTH;
				part.CFrame = camera.CFrame.mul(new CFrame(0, -low, -WARM_DEPTH));
			}
			task.wait();
		}
	});
}
