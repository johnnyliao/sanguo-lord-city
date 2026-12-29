// Weapon-shaped marks of basic hits: sword = crescent cut, spear = piercing lance, fan = wind arc. Pooled Beams (a plain body
// and core over a wide faint glow), driven by one RenderStepped loop that only runs while a mark is alive. The wide crescents
// (swing sweeps, finisher rings) are one pooled curved beam per layer along a path, drawn by the same loop.
import type { LordWeapon } from "shared/net";
import { FAN_COMBO, SWORD_COMBO } from "./comboStrokes";
import { DASH } from "./galeWind";

const run = game.GetService("RunService");
const world = game.GetService("Workspace");
const input = game.GetService("UserInputService");

export type MarkScale = "light" | "heavy";
export type AccentLook = "arcs" | "embers" | "streaks";

// Tunables: lengths and widths in studs, lives in seconds.
const LIFE = { light: 0.16, heavy: 0.25 };
const SWORD = { light: { length: 5, edge: 0.5, core: 0.085, bulge: 0.55 }, heavy: { length: 7.5, edge: 0.8, core: 0.135, bulge: 0.6 } };
const LANCE = { light: { length: 4.5, edge: 0.46, core: 0.08 }, heavy: { length: 7, edge: 0.7, core: 0.125 } };
/** The mark of spear strokes 1..4 on a target: a short thin cut along the sweep. */
const CUT = { light: { length: 3, edge: 0.24, core: 0.06 }, heavy: { length: 4.2, edge: 0.34, core: 0.085 } };
const NEEDLE = { light: { length: 1.4, edge: 0.16, core: 0.03 }, heavy: { length: 2.1, edge: 0.22, core: 0.045 } };
const GLINT = { light: { length: 1.5, edge: 0.22, core: 0.045 }, heavy: { length: 2.4, edge: 0.32, core: 0.065 } };
const FAN = { light: { length: 4.6, edge: 0.34, core: 0.05, bulge: 0.8, travel: 1.3 }, heavy: { length: 6.6, edge: 0.52, core: 0.075, bulge: 0.9, travel: 2 } };
/** Way the edge travels for spear strokes 1..4, seen from behind the lord (x right, y up). Stroke 5 and unknown ones pierce. */
const SPEAR_SWEEPS = [new Vector2(-1, 0.16), new Vector2(1, 0.14), new Vector2(-1, -0.22), new Vector2(1, -0.1)];

/** Soft across its width (grey, tinted by the beam): the glow round every mark. */
const GLOW = "rbxassetid://112958470098124";
// The glow is only drawn once its texture is in, else its first draw is a white card. DASH is the soft ribbon of basic swings.
let glowReady = false;
task.spawn(() => {
	const probes = [GLOW, DASH].map((texture) => {
		const probe = new Instance("Decal");
		probe.Texture = texture;
		return probe;
	});
	pcall(() => game.GetService("ContentProvider").PreloadAsync(probes));
	glowReady = true;
	for (const probe of probes) probe.Destroy();
});

const WHITE = Color3.fromRGB(255, 255, 255);
const rgb = (r: number, g: number, b: number) => Color3.fromRGB(r, g, b);
/** The lightning look of the tier-4 spear: ice blue over an indigo echo. */
export const THUNDER_ICE = rgb(70, 185, 255);
const INDIGO = rgb(96, 44, 230);
/** The phoenix fan (tier 4) is orange-red throughout. */
const PHOENIX = rgb(255, 90, 30);
const PHOENIX_EDGE = rgb(255, 179, 71);
const SWORD_RED = rgb(255, 96, 30);
const KILL_GOLD = rgb(255, 190, 50);
// Tier 1 pale, 2 blue, 3 gold, 4 the weapon's own.
const COLOURS: Record<LordWeapon, Color3[]> = {
	sword: [rgb(206, 224, 248), rgb(62, 150, 255), rgb(255, 184, 41), SWORD_RED],
	spear: [rgb(206, 224, 248), rgb(62, 150, 255), rgb(255, 184, 41), rgb(78, 155, 255)],
	fan: [rgb(150, 255, 220), rgb(48, 210, 232), rgb(255, 204, 82), PHOENIX],
};
export const markColour = (kind: LordWeapon, tier: number) => COLOURS[kind][math.clamp(tier, 1, 4) - 1];
/** The bright middle of a mark: nearly white, except where the weapon's colour would wash out to cream or pink. */
function hotOf(colour: Color3): Color3 {
	if (colour === PHOENIX) return PHOENIX_EDGE;
	if (colour === SWORD_RED) return rgb(255, 204, 100);
	if (colour === THUNDER_ICE) return rgb(180, 232, 255);
	return colour.Lerp(WHITE, 0.7);
}

// A ribbon is one cubic curve drawn as two beams meeting at `peak`, so it tapers to a point at both ends.
interface Ribbon {
	a: Attachment; m: Attachment; b: Attachment;
	beams: Beam[]; // edge left, edge right, core left, core right, glow left, glow right
	p0: Vector3; p1: Vector3; p2: Vector3; p3: Vector3; drift: Vector3;
	peak: number; edge: number; core: number; born: number; life: number;
	glow: boolean;
}
const LIVE_MAX = 72;
const POOL_MAX = LIVE_MAX;
const pool: Ribbon[] = [];
const live: Ribbon[] = []; // oldest first
let loop: RBXScriptConnection | undefined;

const keys = (points: [number, number][]) => new NumberSequence(points.map(([at, t]) => new NumberSequenceKeypoint(at, t)));
const EDGE_IN = keys([[0, 1], [0.5, 0.5], [1, 0.3]]);
const EDGE_OUT = keys([[0, 0.3], [0.5, 0.5], [1, 1]]);
const CORE_IN = keys([[0, 1], [0.4, 0.34], [1, 0.28]]);
const CORE_OUT = keys([[0, 0.28], [0.6, 0.34], [1, 1]]);
const GLOW_IN = keys([[0, 1], [0.5, 0.66], [1, 0.55]]);
const GLOW_OUT = keys([[0, 0.55], [0.5, 0.66], [1, 1]]);
const SOLID = [EDGE_IN, EDGE_OUT, CORE_IN, CORE_OUT, GLOW_IN, GLOW_OUT];
// The echo of a tier-4 mark.
const FAINT = [
	keys([[0, 1], [0.5, 0.75], [1, 0.62]]), keys([[0, 0.62], [0.5, 0.75], [1, 1]]),
	keys([[0, 1], [0.4, 0.55], [1, 0.45]]), keys([[0, 0.45], [0.6, 0.55], [1, 1]]),
	keys([[0, 1], [0.5, 0.82], [1, 0.76]]), keys([[0, 0.76], [0.5, 0.82], [1, 1]]),
];

function create(): Ribbon {
	const socket = () => {
		const at = new Instance("Attachment");
		at.Name = "HitMark";
		at.Parent = world.Terrain;
		return at;
	};
	const a = socket();
	const m = socket();
	const b = socket();
	const beams = [0, 1, 2, 3, 4, 5].map((i) => {
		const beam = new Instance("Beam");
		beam.Attachment0 = i % 2 === 0 ? a : m;
		beam.Attachment1 = i % 2 === 0 ? m : b;
		beam.FaceCamera = true;
		beam.Segments = 7;
		beam.LightInfluence = 0;
		beam.LightEmission = i < 2 ? 0.88 : 1;
		beam.Brightness = i < 2 ? 1.6 : i < 4 ? 1.8 : 1.5;
		beam.ZOffset = i < 2 ? 2.3 : i < 4 ? 2.36 : 2.26; // in front of the target's body, which would cut the strip
		if (i >= 4) {
			beam.Texture = GLOW;
			beam.TextureMode = Enum.TextureMode.Stretch;
			beam.TextureSpeed = 0;
		}
		beam.Enabled = false;
		beam.Parent = a;
		return beam;
	});
	const zero = Vector3.zero;
	return {
		a, m, b, beams, p0: zero, p1: zero, p2: zero, p3: zero, drift: zero, peak: 0.5, edge: 0, core: 0, born: 0, life: 0,
		glow: false,
	};
}

/** Attachment at `position` whose RightVector (the Bezier handle) points along `along`. */
function place(at: Attachment, position: Vector3, along: Vector3) {
	const right = along.Magnitude > 1e-4 ? along.Unit : Vector3.xAxis;
	const spare = math.abs(right.Y) < 0.9 ? Vector3.yAxis : Vector3.xAxis;
	at.CFrame = CFrame.fromMatrix(position, right, spare.sub(right.mul(right.Dot(spare))).Unit);
}

/** Draws the ribbon at `now`; false once it is over. */
function draw(r: Ribbon, now: number): boolean {
	const age = now - r.born;
	if (age >= r.life) return false;
	if (age < 0) return true;
	const u = age / r.life;
	// The head shoots out, then the tail catches up while the ribbon thins.
	const head = 0.45 + 0.55 * math.min(1, u / 0.25);
	const late = math.max(0, (u - 0.35) / 0.65);
	const tail = 0.8 * late * late;
	const shift = r.drift.mul(1 - (1 - u) ** 2);
	const at = (x: number, y: number, z: number) => {
		const q0 = r.p0.Lerp(r.p1, x);
		const q1 = r.p1.Lerp(r.p2, x);
		const q2 = r.p2.Lerp(r.p3, x);
		return q0.Lerp(q1, y).Lerp(q1.Lerp(q2, y), z).add(shift);
	};
	const a = at(tail, tail, tail);
	const b = at(tail, tail, head);
	const c = at(tail, head, head);
	const d = at(head, head, head);
	const s = r.peak;
	const ab = a.Lerp(b, s);
	const bc = b.Lerp(c, s);
	const cd = c.Lerp(d, s);
	const left = ab.Lerp(bc, s);
	const right = bc.Lerp(cd, s);
	const middle = left.Lerp(right, s);
	place(r.a, a, ab.sub(a));
	place(r.m, middle, right.sub(left));
	place(r.b, d, d.sub(cd));
	const thin = (1 - late) ** 1.2;
	for (let i = 0; i < 6; i++) {
		const beam = r.beams[i];
		const width = (i < 2 ? r.edge : i < 4 ? r.core : r.edge * 3) * thin;
		const first = i % 2 === 0;
		beam.CurveSize0 = first ? ab.sub(a).Magnitude : right.sub(middle).Magnitude;
		beam.CurveSize1 = first ? middle.sub(left).Magnitude : d.sub(cd).Magnitude;
		beam.Width0 = first ? 0 : width;
		beam.Width1 = first ? width : 0;
		beam.Enabled = i < 4 || r.glow;
	}
	return true;
}

function release(r: Ribbon) {
	for (const beam of r.beams) beam.Enabled = false;
	if (pool.size() < POOL_MAX) pool.push(r);
	else for (const at of [r.a, r.m, r.b]) at.Destroy();
}

let lowAt = -10;
let low = false;
export function lowQuality(): boolean {
	const now = os.clock();
	if (now - lowAt < 2) return low;
	lowAt = now;
	const [ok, level] = pcall(() => (UserSettings().GetService("UserGameSettings") as UserGameSettings).SavedQualityLevel.Value);
	// A phone on automatic quality reports level 0.
	low = (ok && typeIs(level, "number") && level >= 1 && level <= 3) || (input.TouchEnabled && !input.MouseEnabled);
	return low;
}

// ---------- crescents: one curved beam per layer (no joints) along a circular or tilted arc, faded to a point at both ends ----------

const ARC_MAX = 10;
export interface ArcTint { edge: Color3; body: Color3; deep: Color3 }
/** `inset`: studs from the path toward the centre; `clear`: transparency at its strongest; `soft`: faded across its width. */
interface ArcLayer {
	width: number; inset: number; clear: number; tint: "edge" | "body" | "deep"; soft: boolean;
	emission: number; bright: number; z: number;
}
// The sweep of a swing: one crisp outer edge; inside it only soft light (body, then the deep colour) and a wide faint glow.
const SWEEP_LAYERS: ArcLayer[] = [
	{ width: 0.2, inset: 0, clear: 0.05, tint: "edge", soft: false, emission: 0.75, bright: 1.6, z: 1.4 },
	{ width: 1.8, inset: 0.55, clear: 0.6, tint: "body", soft: true, emission: 0.6, bright: 1.2, z: 1.3 },
	{ width: 1.5, inset: 1.2, clear: 0.65, tint: "deep", soft: true, emission: 0.35, bright: 1.2, z: 1.2 },
	{ width: 3.2, inset: 0.3, clear: 0.68, tint: "body", soft: true, emission: 0.85, bright: 1.1, z: 1.1 },
];
const RING_LAYERS: ArcLayer[] = [
	{ width: 0.2, inset: 0, clear: 0.1, tint: "edge", soft: false, emission: 0.8, bright: 1.5, z: 2.34 },
	{ width: 1, inset: 0.12, clear: 0.2, tint: "body", soft: true, emission: 0.85, bright: 1.5, z: 2.3 },
];

/** The sweep colours of a weapon; `look` picks fire or lightning on the tier-4 spear. */
export function arcTint(kind: LordWeapon, tier: number, look?: "fire" | "thunder"): ArcTint {
	if (look === "thunder") return { edge: rgb(205, 242, 255), body: THUNDER_ICE, deep: rgb(80, 36, 214) };
	if (look === "fire") return { edge: rgb(255, 196, 86), body: rgb(255, 98, 14), deep: rgb(196, 22, 6) };
	const t = math.clamp(tier, 1, 4);
	if (kind === "fan") {
		if (t === 4) return { edge: PHOENIX_EDGE, body: PHOENIX, deep: rgb(200, 30, 10) };
		if (t === 3) return { edge: rgb(255, 240, 190), body: rgb(255, 196, 70), deep: rgb(180, 106, 18) };
		if (t === 2) return { edge: rgb(204, 250, 255), body: rgb(48, 206, 232), deep: rgb(14, 96, 168) };
		return { edge: rgb(226, 255, 244), body: rgb(140, 240, 210), deep: rgb(36, 140, 122) };
	}
	if (t === 3) return { edge: rgb(255, 240, 190), body: rgb(255, 184, 41), deep: rgb(188, 98, 8) };
	if (t === 2) return { edge: rgb(204, 232, 255), body: rgb(62, 150, 255), deep: rgb(24, 60, 188) };
	return { edge: rgb(244, 250, 255), body: rgb(190, 211, 238), deep: rgb(96, 120, 158) };
}

interface Strand { from: Attachment; to: Attachment; beam: Beam }
interface Arc {
	strands: Strand[];
	layers: ArcLayer[];
	/** Layers drawn, from the first. */
	shown: number;
	/** World place at share `s` (0..1) of the path, and the point the crescent is thickest toward. */
	path: (s: number) => Vector3;
	/** Angle the whole path turns by, radians. */
	turn: number;
	hub: () => Vector3;
	/** Share of the path drawn so far; undefined once the swing is gone, which starts the fade where it stands. */
	progress: () => number | undefined;
	now: () => number;
	fade: number;
	width: number;
	anchor: BasePart | undefined;
	head: number;
	faded: number | undefined;
	born: number;
}
const arcs: Arc[] = []; // oldest first
const arcPool: Strand[][] = [];

function createStrands(): Strand[] {
	return SWEEP_LAYERS.map(() => {
		const socket = () => {
			const at = new Instance("Attachment");
			at.Name = "SweepArc";
			at.Parent = world.Terrain;
			return at;
		};
		const from = socket();
		const to = socket();
		const beam = new Instance("Beam");
		beam.Attachment0 = from;
		beam.Attachment1 = to;
		beam.FaceCamera = true;
		beam.Segments = 40;
		beam.LightInfluence = 0;
		beam.Enabled = false;
		beam.Parent = from;
		return { from, to, beam };
	});
}

// Transparency from the tail (0) to the leading end (1), nothing at either end and strongest in the middle: the textures are
// even along their length, so this makes the points.
// In steps of 5% of the strength, made once each.
const points = new Map<number, NumberSequence>();
function pointed(solid: number): NumberSequence {
	const step = math.floor(math.clamp(solid, 0, 1) * 20 + 0.5);
	let made = points.get(step);
	if (made === undefined) {
		const at = (u: number, share: number) => new NumberSequenceKeypoint(u, 1 - (step / 20) * share);
		made = new NumberSequence([at(0, 0), at(0.12, 0.15), at(0.3, 0.7), at(0.5, 1), at(0.7, 0.7), at(0.88, 0.15), at(1, 0)]);
		points.set(step, made);
	}
	return made;
}

function releaseArc(arc: Arc) {
	for (const strand of arc.strands) strand.beam.Enabled = false;
	if (arcPool.size() < ARC_MAX) arcPool.push(arc.strands);
	else for (const strand of arc.strands) for (const at of [strand.from, strand.to]) at.Destroy();
}

/** Draws the crescent; false once it is over. */
function drawArc(arc: Arc): boolean {
	if (arc.anchor !== undefined && arc.anchor.Parent === undefined) return false;
	const now = arc.now();
	if (arc.faded === undefined) {
		const value = arc.progress();
		if (value !== undefined) arc.head = math.max(arc.head, math.clamp(value, 0, 1));
		if (value === undefined || arc.head >= 1 || os.clock() - arc.born > 1.2) arc.faded = now;
	}
	const k = arc.faded === undefined ? 0 : (now - arc.faded) / arc.fade;
	// The second guard ends a crescent whose clock stands still.
	if (k >= 1 || os.clock() - arc.born > 2) return false;
	const head = arc.head;
	// Fading, the tail runs up toward the head.
	const low = head * 0.85 * math.max(0, k) ** 1.3;
	const alpha = 1 - math.clamp(k, 0, 1) ** 1.3;
	const hub = arc.hub();
	const drawn = head - low;
	if (drawn < 0.03) {
		for (const strand of arc.strands) strand.beam.Enabled = false;
		return true;
	}
	// One cubic is a circular arc (a tilted one too, being its affine image) when both handles are 4/3 tan(angle / 4) radii
	// long along the tangents; here per unit of path share, of which one radian is 1 / turn.
	const reach = ((4 / 3) * math.tan((math.abs(arc.turn) * drawn) / 4)) / math.abs(arc.turn);
	const handle = (s: number) => arc.path(s + 0.001).sub(arc.path(s - 0.001)).mul(500 * reach);
	// Inward within the arc's own plane (the hub lies in it): the layers can then never cross, from whatever side they are seen.
	const toward = (u: number) => hub.sub(arc.path(low + drawn * u)).Unit;
	const p0 = arc.path(low);
	const p3 = arc.path(head);
	const c1 = p0.add(handle(low));
	const c2 = p3.sub(handle(head));
	const in1 = toward(1 / 3);
	const in2 = toward(2 / 3);
	for (let j = 0; j < arc.layers.size(); j++) {
		const layer = arc.layers[j];
		const { from, to, beam } = arc.strands[j];
		if (j >= arc.shown) {
			beam.Enabled = false;
			continue;
		}
		// Only the handles move inward: the layers meet at both ends and part by `inset` in the middle.
		// Less on a short piece, whose own bulge is small: a full inset would fork its ends.
		const inset = ((layer.inset * arc.width) / 0.75) * drawn * drawn;
		const out = c1.add(in1.mul(inset)).sub(p0);
		const into = p3.sub(c2.add(in2.mul(inset)));
		place(from, p0, out);
		place(to, p3, into);
		beam.CurveSize0 = out.Magnitude;
		beam.CurveSize1 = into.Magnitude;
		beam.Width0 = layer.width * arc.width;
		beam.Width1 = layer.width * arc.width;
		beam.Transparency = pointed((1 - layer.clear) * alpha);
		beam.Enabled = true;
	}
	return true;
}

interface ArcSpec {
	layers: ArcLayer[]; shown: number; tint: ArcTint; width: number; fade: number; anchor?: BasePart;
	path: (s: number) => Vector3; turn: number; hub: () => Vector3; progress: () => number | undefined; now: () => number;
}
function startArc(spec: ArcSpec) {
	if (arcs.size() >= ARC_MAX) releaseArc(arcs.shift()!);
	const strands = arcPool.pop() ?? createStrands();
	// Without the textures the soft layers would be white cards: only the edge then, and a narrow plain body.
	spec.layers.forEach((layer, j) => {
		const soft = layer.soft && glowReady;
		const { beam } = strands[j];
		beam.Color = new ColorSequence(spec.tint[layer.tint]);
		beam.Texture = soft ? GLOW : "";
		beam.TextureMode = Enum.TextureMode.Stretch;
		beam.TextureLength = 1;
		beam.TextureSpeed = 0;
		beam.LightEmission = layer.emission;
		beam.Brightness = layer.bright;
		beam.ZOffset = layer.z;
	});
	const layers = glowReady ? spec.layers : spec.layers.map((l) => (l.soft ? { ...l, width: l.width * 0.4 } : l));
	const arc: Arc = {
		strands, layers, shown: glowReady ? spec.shown : math.min(spec.shown, 2), path: spec.path, turn: spec.turn, hub: spec.hub,
		progress: spec.progress, now: spec.now, fade: spec.fade, width: spec.width, anchor: spec.anchor, head: 0, faded: undefined,
		born: os.clock(),
	};
	arcs.push(arc);
	drawArc(arc);
	if (!loop) loop = run.RenderStepped.Connect(step);
}

/**
 * The sweep of a swing round the attacker. Angles in degrees from straight ahead, + to the right; heights in studs from the root:
 * `lift` all along, `front` more straight ahead, `roll` more on the right.
 */
export interface SwingShape { from: number; to: number; radius: number; lift: number; front: number; roll: number; width: number }

/** `own`: the player's own lord, who alone gets the glow. `now` is the swing's own clock, so that a hit stop holds the sweep. */
export function swingArc(
	root: BasePart, shape: SwingShape, tint: ArcTint, own: boolean,
	progress: () => number | undefined, now: () => number,
) {
	const camera = world.CurrentCamera;
	if (!own && camera && camera.CFrame.Position.sub(root.Position).Magnitude > 140) return;
	const look = root.CFrame.LookVector;
	const flat = new Vector3(look.X, 0, look.Z);
	if (flat.Magnitude < 0.01) return;
	const ahead = flat.Unit;
	const right = ahead.Cross(Vector3.yAxis);
	const path = (s: number) => {
		const angle = math.rad(shape.from + (shape.to - shape.from) * s);
		const height = shape.lift + shape.front * math.cos(angle) + shape.roll * math.sin(angle);
		return root.Position.add(ahead.mul(math.cos(angle) * shape.radius)).add(right.mul(math.sin(angle) * shape.radius))
			.add(Vector3.yAxis.mul(height));
	};
	startArc({
		layers: SWEEP_LAYERS, shown: lowQuality() ? 2 : own ? 4 : 3, tint, width: shape.width, fade: 0.2, anchor: root,
		path, turn: math.rad(shape.to - shape.from), hub: () => root.Position.add(Vector3.yAxis.mul(shape.lift)), progress, now,
	});
}

/** A crescent facing the camera: `radius` round `centre`, from angle `from` to `to` (radians, 0 = screen right), growing out. */
function viewArc(view: CFrame, centre: Vector3, radius: number, from: number, to: number, tint: ArcTint, width: number, fade: number) {
	const began = os.clock();
	const open = () => math.clamp((os.clock() - began) / 0.07, 0, 1);
	const path = (s: number) => {
		const angle = from + (to - from) * s;
		const size = radius * (0.55 + 0.45 * (1 - (1 - open()) ** 3));
		return centre.add(view.RightVector.mul(math.cos(angle) * size)).add(view.UpVector.mul(math.sin(angle) * size));
	};
	startArc({
		layers: RING_LAYERS, shown: 2, tint, width, fade, path, turn: to - from, hub: () => centre,
		progress: () => 0.6 + 0.4 * open(), now: os.clock,
	});
}

function step() {
	const now = os.clock();
	for (let i = live.size() - 1; i >= 0; i--) {
		if (draw(live[i], now)) continue;
		release(live[i]);
		live.remove(i);
	}
	for (let i = arcs.size() - 1; i >= 0; i--) {
		if (drawArc(arcs[i])) continue;
		releaseArc(arcs[i]);
		arcs.remove(i);
	}
	if (live.size() === 0 && arcs.size() === 0) {
		loop?.Disconnect();
		loop = undefined;
	}
}

interface Spec {
	colour: Color3; edge: number; core: number; life: number; peak?: number; drift?: Vector3; delay?: number;
	faint?: boolean; glow?: boolean;
}
function ribbon(p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3, spec: Spec) {
	if (live.size() >= LIVE_MAX) release(live.shift()!);
	const r = pool.pop() ?? create();
	r.p0 = p0;
	r.p1 = p1;
	r.p2 = p2;
	r.p3 = p3;
	r.drift = spec.drift ?? Vector3.zero;
	r.peak = spec.peak ?? 0.5;
	r.edge = spec.edge;
	r.core = spec.core;
	r.life = spec.life;
	r.born = os.clock() + (spec.delay ?? 0);
	r.glow = spec.glow !== false && glowReady && !lowQuality();
	const edge = new ColorSequence(spec.colour);
	const core = new ColorSequence(hotOf(spec.colour));
	const fades = spec.faint ? FAINT : SOLID;
	for (let i = 0; i < 6; i++) {
		r.beams[i].Color = i >= 2 && i < 4 ? core : edge;
		r.beams[i].Transparency = fades[i];
	}
	live.push(r);
	draw(r, os.clock());
	if (!loop) loop = run.RenderStepped.Connect(step);
}

/** A straight ribbon. */
function line(from: Vector3, to: Vector3, spec: Spec) {
	ribbon(from, from.Lerp(to, 1 / 3), from.Lerp(to, 2 / 3), to, spec);
}

/** The thin trace a quick thrust leaves in the air where the shaft was. */
export function thrustGhost(from: Vector3, to: Vector3, colour: Color3) {
	line(from, to, { colour, edge: 0.22, core: 0.07, life: 0.3, glow: false });
}

/** A crescent across `centre`, travelling along `dir` and bowed toward `bow`. */
function crescent(centre: Vector3, dir: Vector3, bow: Vector3, length: number, bulge: number, spec: Spec) {
	const lift = bow.mul(length * bulge * 0.3);
	const from = centre.sub(dir.mul(length / 2)).sub(lift.mul(0.6));
	const to = centre.add(dir.mul(length / 2)).sub(lift.mul(0.6));
	ribbon(from, from.Lerp(to, 0.25).add(lift), from.Lerp(to, 0.75).add(lift), to, spec);
}

/** Camera axes, and the attack direction laid flat (the camera's own heading without an attacker). */
function frame(dir: Vector3 | undefined) {
	const view = world.CurrentCamera?.CFrame ?? CFrame.identity;
	let flat = dir ? new Vector3(dir.X, 0, dir.Z) : Vector3.zero;
	if (flat.Magnitude < 0.1) flat = new Vector3(view.LookVector.X, 0, view.LookVector.Z);
	const ahead = flat.Magnitude > 0.01 ? flat.Unit : new Vector3(0, 0, -1);
	return { view, ahead };
}

/** `cut` (attacker's right / up) laid in the screen plane, so a side view never squashes it, and the side the crescent bows to. */
function sweep(view: CFrame, ahead: Vector3, cut: Vector2) {
	const look = view.LookVector;
	let d = ahead.Cross(Vector3.yAxis).mul(cut.X).add(Vector3.yAxis.mul(cut.Y)).Unit;
	d = d.sub(look.mul(d.Dot(look)));
	if (d.Magnitude < 0.5) d = view.RightVector.mul(cut.X).add(view.UpVector.mul(cut.Y));
	d = d.Unit;
	let bow = look.Cross(d).Unit;
	if (bow.Y < 0) bow = bow.mul(-1);
	return { d, bow };
}

type View = CFrame;
/** A cut that would stand upright over the face is leaned over. */
function lean(view: View, d: Vector3): Vector3 {
	if (math.abs(d.Dot(view.UpVector)) < 0.85) return d;
	return CFrame.fromAxisAngle(view.LookVector, math.rad(35)).VectorToWorldSpace(d);
}

/** Along the sweep of spear stroke `cut`, on screen from behind: to its side, a little up or down. */
function alongSweep(ahead: Vector3, cut: Vector2): Vector3 {
	return ahead.Cross(Vector3.yAxis).Unit.mul(math.sign(cut.X)).add(Vector3.yAxis.mul(cut.Y * 0.8)).Unit;
}

/** The direction on screen of stroke `swing` of a weapon (0: not a combo stroke). */
function cutOf(kind: LordWeapon, view: View, ahead: Vector3, swing: number) {
	const index = math.max(0, swing - 1);
	if (kind === "sword") return sweep(view, ahead, SWORD_COMBO[index % SWORD_COMBO.size()].cut);
	if (kind === "fan") return sweep(view, ahead, FAN_COMBO[index % FAN_COMBO.size()].cut);
	return sweep(view, ahead, SPEAR_SWEEPS[index] ?? new Vector2(0.3, 1));
}

/** A finisher or a kill: a broken ring of tapered arcs that opens out fast, and a short flash in the cut. A kill adds a glint. */
export function hitRing(kind: LordWeapon, point: Vector3, dir: Vector3 | undefined, swing: number, colour: Color3, kill: boolean, tip?: Vector3) {
	const { view, ahead } = frame(dir);
	const power = kill ? 1.25 : 1;
	// The spear's fifth stroke is a thrust: smaller arcs and a line of light through the target.
	const thrust = kind === "spear" && swing === 5;
	const size = thrust ? 0.7 : 1;
	const radius = 4.2 * power * size;
	const tint = { edge: hotOf(colour), body: colour, deep: colour };
	const start = math.random() * math.pi * 2;
	// begin (degrees), span (degrees), width
	const pieces = [[0, 125, 1], [155, 90, 0.7], [275, 55, 0.5]];
	const count = lowQuality() ? 2 : 3;
	for (let i = 0; i < count; i++) {
		const [begin, span, width] = pieces[i];
		const a = start + math.rad(begin);
		viewArc(view, point, radius, a, a + math.rad(span), tint, width * power * size, 0.18);
	}
	// The fan's last cut is one wide crescent: no streak standing through it.
	if (thrust) {
		// From the spear's tip through the chest to behind the enemy; level if the tip is unknown or already past the chest.
		const known = tip !== undefined && point.sub(tip).Dot(ahead) > 0;
		const from = known ? tip! : point.sub(ahead.mul(5));
		const to = known ? point.add(point.sub(tip!).Unit.mul(2.5)) : point.add(ahead.mul(3));
		line(from, to, { colour, edge: 0.2, core: 0.065, life: 0.14 });
	} else if (!(kind === "fan" && swing === FAN_COMBO.size())) {
		const reach = lean(view, cutOf(kind, view, ahead, swing).d).mul(1.6 * power);
		const middle = point.sub(view.UpVector.mul(0.5));
		line(middle.sub(reach), middle.add(reach), { colour, edge: 0.6 * power, core: 0.18 * power, life: 0.11 });
	}
	if (!kill) return;
	const rise = view.UpVector.mul(4.8);
	line(point.sub(rise), point.add(rise), { colour: KILL_GOLD, edge: 0.33, core: 0.105, life: 0.16 });
}

let turn = 0;

/** `swing`: the lord's combo stroke, 0 for any other attacker. */
export function hitMark(kind: LordWeapon, point: Vector3, dir: Vector3 | undefined, swing: number, scale: MarkScale, colour: Color3) {
	const { view, ahead } = frame(dir);
	const life = LIFE[scale];
	let index = swing - 1;
	if (swing === 0) {
		turn = 1 - turn;
		index = turn;
	}
	if (kind === "sword") {
		const size = SWORD[scale];
		let { d, bow } = sweep(view, ahead, SWORD_COMBO[index % SWORD_COMBO.size()].cut);
		const spec = { colour, edge: size.edge, core: size.core, life };
		let middle = point;
		if (scale === "heavy") {
			// Lower and leaned: the big cuts stay on the chest, off the face.
			middle = point.sub(view.UpVector.mul(0.6));
			const leaned = lean(view, d);
			if (leaned !== d) {
				d = leaned;
				bow = view.LookVector.Cross(d).Unit;
				if (bow.Y < 0) bow = bow.mul(-1);
			}
		}
		crescent(middle, d, bow, size.length, size.bulge, spec);
		if (scale === "heavy") {
			const across = CFrame.fromAxisAngle(view.LookVector, math.rad(72)).VectorToWorldSpace(d);
			const side = view.LookVector.Cross(across).Unit;
			crescent(middle, across, side.Y < 0 ? side.mul(-1) : side, size.length * 0.7, size.bulge * 0.7, { ...spec, delay: 0.035 });
		}
		return;
	}
	if (kind === "fan") {
		const size = FAN[scale];
		if (swing === FAN_COMBO.size()) {
			// One large crescent over the chest, a little tilted.
			const tilt = math.rad(-12);
			const tint = { edge: hotOf(colour), body: colour, deep: colour };
			viewArc(view, point.sub(view.UpVector.mul(3.6)), 4.6, math.rad(152) + tilt, math.rad(28) + tilt, tint, 1.5, 0.2);
			return;
		}
		const { d } = sweep(view, ahead, FAN_COMBO[index % FAN_COMBO.size()].cut);
		let bow = ahead.mul(0.6).add(view.UpVector.mul(0.6)).Unit;
		// The overhead cut runs along that bow and would come out as a straight spike: bow it sideways instead.
		if (math.abs(bow.Dot(d)) > 0.5) bow = view.RightVector.mul(-0.85).add(ahead.mul(0.5)).Unit;
		const spec = { colour, edge: size.edge, core: size.core, life, drift: ahead.mul(size.travel) };
		crescent(point.sub(ahead.mul(0.5)), d, bow, size.length, size.bulge, spec);
		if (scale === "heavy") {
			crescent(point.sub(ahead.mul(1.4)).sub(view.UpVector.mul(0.7)), d, bow, size.length * 0.72, size.bulge, { ...spec, delay: 0.045 });
		}
		return;
	}
	const cut = swing === 0 ? undefined : SPEAR_SWEEPS[swing - 1];
	if (cut) {
		const size = CUT[scale];
		const axis = alongSweep(ahead, cut).mul(size.length / 2);
		const middle = point.sub(Vector3.yAxis.mul(0.25));
		line(middle.sub(axis), middle.add(axis), { colour, edge: size.edge, core: size.core, life, peak: 0.65 });
		return;
	}
	const needle = NEEDLE[scale];
	const needleSpec = { colour, edge: needle.edge, core: needle.core, life, peak: 0.25 };
	const size = LANCE[scale];
	line(point.sub(ahead.mul(size.length * 0.62)), point.add(ahead.mul(size.length * 0.38)), {
		colour, edge: size.edge, core: size.core, life, peak: 0.7,
	});
	const side = ahead.Cross(Vector3.yAxis).Unit;
	const exit = point.add(ahead.mul(size.length * 0.16));
	const fan = lowQuality() ? [[-0.4, 0.15], [0.4, -0.1]] : [[-0.5, 0.12], [-0.22, -0.2], [0.24, 0.3], [0.48, -0.08]];
	for (const [x, y] of fan) {
		const out = ahead.add(side.mul(x)).add(Vector3.yAxis.mul(y)).Unit;
		line(exit.add(out.mul(0.2)), exit.add(out.mul(0.2 + needle.length)), needleSpec);
	}
	// From behind, the lance points into the screen: a small four-point glint facing the camera marks the strike.
	const glint = GLINT[scale];
	const glintSpec = { colour, edge: glint.edge, core: glint.core, life: life * 0.85 };
	for (const [axis, length] of [[view.RightVector, glint.length], [view.UpVector, glint.length * 0.7]] as [Vector3, number][]) {
		line(point.sub(axis.mul(length / 2)), point.add(axis.mul(length / 2)), glintSpec);
	}
}

const SPARK_GOLD = rgb(255, 214, 112);
const EMBER = rgb(255, 176, 60);

/** A fainter, later copy of the mark, a little to one side. */
function echo(kind: LordWeapon, point: Vector3, view: View, ahead: Vector3, swing: number, scale: MarkScale, colour: Color3) {
	const faint = { colour, life: LIFE[scale], faint: true, delay: 0.035 };
	if (kind === "spear") {
		const cut = SPEAR_SWEEPS[swing - 1];
		if (cut) {
			const size = CUT[scale];
			const axis = alongSweep(ahead, cut).mul(size.length * 0.45);
			const spot = point.sub(Vector3.yAxis.mul(0.8));
			line(spot.sub(axis), spot.add(axis), { ...faint, edge: size.edge, core: size.core * 0.6, peak: 0.65 });
			return;
		}
		const size = LANCE[scale];
		const spot = point.add(ahead.Cross(Vector3.yAxis).Unit.mul(0.6)).sub(Vector3.yAxis.mul(0.3));
		line(spot.sub(ahead.mul(size.length * 0.55)), spot.add(ahead.mul(size.length * 0.25)), {
			...faint, edge: size.edge * 0.55, core: size.core * 0.45, peak: 0.7,
		});
		return;
	}
	if (kind === "fan" && swing === FAN_COMBO.size()) return; // one crescent only
	const { d, bow } = cutOf(kind, view, ahead, swing);
	const size = kind === "sword" ? SWORD[scale] : FAN[scale];
	crescent(point.sub(bow.mul(0.65)), d, bow, size.length * 0.9, size.bulge, {
		...faint, edge: size.edge * 0.6, core: size.core * 0.45, drift: kind === "fan" ? ahead.mul(FAN[scale].travel) : undefined,
	});
}

/** The richer mark of a tier-4 weapon, on the main target only: an echo line and a few fine details. */
export function hitAccent(look: AccentLook, kind: LordWeapon, point: Vector3, dir: Vector3 | undefined, swing: number, scale: MarkScale, colour: Color3) {
	if (lowQuality()) return;
	const { view, ahead } = frame(dir);
	const life = LIFE[scale];
	const reach = scale === "heavy" ? 1.3 : 1;
	echo(kind, point, view, ahead, swing, scale, look === "arcs" ? INDIGO : colour);
	if (look === "arcs") {
		// Hair-thin filaments, each kinked and with one fork.
		const spec = { colour, edge: 0.09, core: 0.028, life, glow: false };
		const turned = math.random(-40, 40);
		for (let i = 0; i < 4; i++) {
			const angle = math.rad(i * 90 + turned + math.random(-18, 18));
			const out = view.RightVector.mul(math.cos(angle)).add(view.UpVector.mul(math.sin(angle)));
			const jag = view.LookVector.Cross(out).mul(i % 2 === 0 ? 0.45 : -0.45);
			const length = (i % 2 === 0 ? 2.6 : 1.9) * reach;
			const from = point.add(out.mul(0.4));
			const kink = point.add(out.mul(length * 0.55)).add(jag);
			line(from, kink, spec);
			line(kink, point.add(out.mul(length)).sub(jag.mul(0.3)), spec);
			line(kink, kink.add(out.mul(length * 0.25)).add(jag.mul(1.3)), { ...spec, edge: 0.06, core: 0.02 });
		}
		return;
	}
	if (look === "embers") {
		// Short streaks flung on along the sweep, below the face.
		const cut = SPEAR_SWEEPS[swing - 1];
		const flung = cut ? alongSweep(ahead, cut) : ahead.Cross(Vector3.yAxis).Unit;
		[-1.3, -0.5, 0.4, 1.1].forEach((x, i) => {
			const from = point.add(flung.mul(x * reach)).sub(Vector3.yAxis.mul(i % 2 === 0 ? 1 : 0.45));
			const out = flung.add(Vector3.yAxis.mul(0.2)).Unit;
			line(from, from.add(out.mul(0.75)), {
				colour: EMBER, edge: 0.11, core: 0.03, life: life * 1.2, peak: 0.75, drift: out.mul(1.1), delay: i * 0.015, glow: false,
			});
		});
		return;
	}
	const { d, bow } = cutOf(kind, view, ahead, swing);
	[-1.7, -0.6, 0.7, 1.8].forEach((along, i) => {
		const flip = i % 2 === 0 ? 1 : -1;
		const from = point.add(d.mul(along * reach)).add(bow.mul(flip * 0.45));
		if (kind === "sword") {
			// Fine gold sparks thrown off along the cut.
			const out = d.add(bow.mul(flip * 0.6)).Unit;
			line(from, from.add(out.mul(0.6)), {
				colour: SPARK_GOLD, edge: 0.09, core: 0.04, life, peak: 0.75, drift: out.mul(1.3), delay: 0.015, glow: false,
			});
			return;
		}
		// Barbs of a feather: short curved strokes swept back from the arc.
		const tip = from.add(d.mul(-0.95)).add(bow.mul(flip * 0.75));
		ribbon(from, from.add(bow.mul(flip * 0.4)), tip.add(d.mul(0.45)), tip, {
			colour: i < 2 ? colour : colour === PHOENIX ? PHOENIX_EDGE : SPARK_GOLD, edge: 0.13, core: 0.035, life, peak: 0.3, drift: ahead.mul(FAN[scale].travel * 0.7), glow: false,
		});
	});
}
