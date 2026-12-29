// 龍膽五式 and its held attack: plays the clips written by tools/spear-tune/longdan.mjs on the spear combat clock (shared/spearCombo.ts).
// The ultimate stays the original lance clip.
import { CHARGE_POSE, CHARGE_SEVEN, CHARGE_THREE, SPEAR_FPS, SPEAR_MOVES, SPEAR_STROKES } from "shared/spearCombo";
import { playSpearDust } from "./spearDust";
import { CLIP_FPS, CLIP_FRAMES, CLIP_GRIP, CLIP_JOINTS, CLIP_SUB } from "./spearClip";
import { LONGDAN_FRAMES } from "./longdanClip";
import { LONGDAN_FRAMES as CHARGE_ONE_FRAMES } from "./longdanCharge1Clip";
import { LONGDAN_FRAMES as CHARGE_TWO_FRAMES } from "./longdanCharge2Clip";
import { chargeHeld } from "./spearCharge";
import { CARRY_JOINTS, carryGrip, overlayWeapon, type WeaponOverlay } from "./weaponPose";
import { spearLook, strikeColour, type SpearLook } from "./spearLook";
import { DASH } from "./galeWind";
import { arcTint, swingArc, thrustGhost } from "./hitMarks";
import { armById } from "shared/armory";

const ContentProvider = game.GetService("ContentProvider");
const RunService = game.GetService("RunService");

/** Thin parallel white lines along the ribbon (tools/make-spear-trail-texture.mjs). */
const LINES = "rbxassetid://116808874602517";

/** The clip runs this far past the frame the following stroke could start at, then eases back to the carry. */
const TAIL = 2;
const EASE_OUT = 0.3;
const FINISH_OUT = 0.15;
/** Blend from the shown pose into a slice that does not follow on. */
const BLEND_IN = 0.08;
/** Limits of the pace that brings a chained stroke onto its contact. */
const RATE_MIN = 0.75;
const RATE_MAX = 2.3; // stroke 4 follows the hit-stop of 3 and has 0.12 s to its contact: 1.6 came late and was frozen before its arc
const RUN_SPEED = 2; // studs/s above which the legs belong to the run animation
/** How fast the legs pass between the clip and the run animation (share per second). */
const GATE_RATE = 10;
/** Stroke 3 turns the whole body up to this frame, also on the run: hips half given to the run animation flip over at half a turn. */
const TURN_DONE = 57;
/** The sweep that ends the full charge is the turn of stroke 3, this many frames later in its own clip (tools/spear-tune/longdan.mjs). */
const CHARGE_TURN = 19;
/** Out of the thrust that began the press the lord sinks into the charge without a jerk. */
const CHARGE_IN = 0.2;
/** Clip frames of the charge pose at which the tip gleams: spear drawn back, charge full. */
const GLEAMS = [9, 30];

/** Clip frames the blade draws its ribbon in; `alpha` is the transparency at the blade, `inner` where the ribbon starts. */
const TRAILS: { from: number; to: number; alpha: number; inner: number; last?: boolean }[] = [
	{ from: 65.7, to: 73, alpha: 0.05, inner: 0.42 }, // rising flick
	{ from: 84.6, to: 95, alpha: 0, inner: 0.35, last: true }, // leaping smash: the whole slanted circle
];
/** The thrusts of the held attack show their streak and the sweep its crescents: no ribbon. */
const NO_TRAILS: typeof TRAILS = [];
/** The same for the ultimate, in frames of the original lance clip. */
const ULTIMATE_TRAILS: typeof TRAILS = [{ from: 4.8, to: 8.5, alpha: 0.05, inner: 0.5 }];
/** A thrust runs along its own shaft, where a ribbon has no width: a streak past the tip shows it instead (clip frames). */
const THRUSTS = [[4.5, 9.5], [24.7, 28.5], [31, 36]];
const CHARGE_THRUSTS: Record<number, number[][]> = {
	[CHARGE_THREE]: [[31.2, 34.8], [36.2, 39.8], [41.2, 46.5]],
	[CHARGE_SEVEN]: [...[33, 37, 41, 45, 49, 53].map((hit) => [hit - 1.6, hit + 1.2]), [55.4, 60]],
};
const TRAIL_LIFE = 0.13;
/** Stroke 5's tip ribbon: a little longer than the ordinary strokes', so the big circle stays readable, still gone quickly. */
const FINISH_LIFE = 0.16;
/** Stroke 3: crescents that hand over to each other round the full turn, since one Beam cannot bend past about half a turn. */
const ARCS: { at: number; done: number; from: number; to: number; lift: number; front: number; roll: number }[] = [
	{ at: 45.9, done: 47.7, from: 10, to: -98, lift: 0.7, front: 0, roll: 0 },
	{ at: 47.7, done: 49.0, from: -98, to: -208, lift: 0.7, front: 0, roll: 0 },
	{ at: 49.0, done: 50.4, from: -208, to: -317, lift: 0.5, front: 0, roll: 0 },
	{ at: 50.4, done: 53.8, from: -317, to: -411, lift: 0.1, front: 0, roll: 0 },
];
const ARC_RADIUS = 7.3; // a little past the tip
/** The red spear's flame ribbon runs this much past the tip, so that it reaches what the 13-stud hit reaches. Looks only. */
const FLAME_REACH = 1.53;
function ribbonColors(head: string, middle: string, tail: string) {
	return new ColorSequence([
		new ColorSequenceKeypoint(0, Color3.fromHex(head)),
		new ColorSequenceKeypoint(0.45, Color3.fromHex(middle)),
		new ColorSequenceKeypoint(1, Color3.fromHex(tail)),
	]);
}
/** Ribbon colours of the red spear by look, from the newest part of the ribbon to the oldest. */
const RED_RIBBON: Record<SpearLook, ColorSequence> = {
	fire: ribbonColors("FFB02E", "FF6410", "C41206"),
	thunder: ribbonColors("8FDCFF", "3C8CFF", "5A28E0"),
};


type ClipName = "chain" | "chargeOne" | "chargeTwo" | "ultimate";
const clipOf = (n: number): ClipName => (n === CHARGE_THREE ? "chargeOne" : n >= CHARGE_POSE ? "chargeTwo" : "chain");
const CLIPS: Record<ClipName, number[][]> = { chain: LONGDAN_FRAMES, chargeOne: CHARGE_ONE_FRAMES, chargeTwo: CHARGE_TWO_FRAMES, ultimate: CLIP_FRAMES };

const lastFrame = (clip: ClipName) => (CLIPS[clip].size() - 1) / CLIP_SUB;
/** The thrust of the ultimate: the first slice of the lance clip. */
const LANCE = [{ startFrame: 0, contacts: [6.5 / CLIP_FPS], cooldown: 12 / CLIP_FPS }];
const strokesOf = (ultimate: boolean) => (ultimate ? LANCE : SPEAR_MOVES);
const fpsOf = (ultimate: boolean) => (ultimate ? CLIP_FPS : SPEAR_FPS);
/** The chain; what follows it in the table is the held attack. */
const STROKES = SPEAR_STROKES.size();
const SPEAR_JOINT = 3 + CLIP_JOINTS.size() * 4;
const rows: Record<ClipName, Map<number, CFrame[]>> = { chain: new Map(), chargeOne: new Map(), chargeTwo: new Map(), ultimate: new Map() };

function quat(row: number[], at: number): CFrame {
	return new CFrame(0, 0, 0, row[at], row[at + 1], row[at + 2], row[at + 3]);
}

/** Joint rotations of one row, then the spear's. */
function rowAt(i: number, clip: ClipName): CFrame[] {
	let made = rows[clip].get(i);
	if (made === undefined) {
		const row = CLIPS[clip][i];
		made = CLIP_JOINTS.map((_, j) => quat(row, 3 + j * 4));
		made.push(quat(row, SPEAR_JOINT));
		rows[clip].set(i, made);
	}
	return made;
}

const GRIP_SHIFT = SPEAR_JOINT + 4;

function sample(frame: number, clip: ClipName): { turns: CFrame[]; offset: Vector3; gripShift: number } {
	const frames = CLIPS[clip];
	const last = frames.size() - 1;
	const f = math.clamp(frame * CLIP_SUB, 0, last);
	const i = math.min(math.floor(f), last - 1);
	const t = f - i;
	const b = rowAt(i + 1, clip);
	const turns = rowAt(i, clip).map((a, j) => a.Lerp(b[j], t));
	const [p, q] = [frames[i], frames[i + 1]];
	const shift = (p[GRIP_SHIFT] ?? 0) + ((q[GRIP_SHIFT] ?? 0) - (p[GRIP_SHIFT] ?? 0)) * t;
	return { turns, offset: new Vector3(p[0], p[1], p[2]).Lerp(new Vector3(q[0], q[1], q[2]), t), gripShift: shift };
}

function smooth(t: number): number {
	const c = math.clamp(t, 0, 1);
	return c * c * (3 - 2 * c);
}

type Joint = Motor6D | AnimationConstraint;

/** What was on screen last frame, to blend from. */
interface Shown {
	joints: (CFrame | undefined)[];
	/** Spear in the hand's frame, and how far it was slid from the carry grip toward the clip's (0..1). */
	spear: CFrame | undefined;
	slide: number;
	/** Stroke 5: share of the spear length the grip is slid toward the butt (0 = the clip's usual grip). */
	gripShift: number;
}

interface Playing {
	n: number;
	/** The lance thrust of the ultimate: thunder ribbon whatever the look. */
	ultimate: boolean;
	clip: ClipName;
	frame: number;
	rate: number;
	clock: () => number;
	last: number;
	/** Seconds since the stroke that did not follow on began. */
	age: number;
	/** Seconds the clip has been held at its end (undefined: still running). */
	held: number | undefined;
	from: Shown | undefined;
	/** Stroke 5: the dust of the landing has been played for this stroke. */
	slammed?: boolean;
	/** Charge pose: gleams of the tip shown so far. */
	gleams?: number;
	/** Held attack: thrusts whose trace has been left in the air. */
	ghosts?: number;
	/** Crescents of stroke `arcedFor` already started, as bits (stroke 5 draws three). */
	arced?: number;
	arcedFor?: number;
	/** Seconds into the clip clock: weight of the clip over the live animation. */
	weight: number;
	/** Axis of the turn from the carry to the clip while easing out, so that it does not change sides midway. */
	arc: Vector3 | undefined;
}

export interface SpearClipPose {
	/** Stroke `n` (1..5). `clock` is the swing's own time in seconds, so that a hit stop holds the clip. */
	play(n: number, clock: () => number, ultimate?: boolean): void;
	destroy(): void;
}

export function createSpearClipPose(model: Model): SpearClipPose {
	const joints = new Map<string, Joint>();
	for (const d of model.GetDescendants()) {
		if (d.IsA("AnimationConstraint")) joints.set(d.Name, d);
		else if (d.IsA("Motor6D") && !joints.get(d.Name)?.IsA("AnimationConstraint")) joints.set(d.Name, d);
	}

	// The spear: its ribbon, and where the clip's grip point lies on it compared with the carry grip (studs toward the tip).
	const held = model.FindFirstChild("Weapon");
	const ribbon = held?.FindFirstChild("StrikeTrail", true);
	const trail = ribbon?.IsA("Trail") ? ribbon : undefined;
	const carrot = trail?.GetAttribute("CarrotLook") === true;
	const [inner, outer] = [trail?.Attachment0, trail?.Attachment1];
	const home = trail !== undefined && inner !== undefined && outer !== undefined
		? {
			at: inner.Position,
			tip: outer.Position,
			life: trail.Lifetime,
			texture: trail.Texture,
			mode: trail.TextureMode,
			length: trail.TextureLength,
			seen: trail.Transparency,
			color: trail.Color,
			glow: trail.LightEmission,
			lit: trail.LightInfluence,
			bright: trail.Brightness,
			faces: trail.FaceCamera,
			width: trail.WidthScale,
		}
		: undefined;
	// The ribbon's end is stretched during a swing: where the tip really is stays readable on it (fieldImpact.ts).
	if (home !== undefined && trail?.GetAttribute("Tip") === undefined) trail?.SetAttribute("Tip", home.tip);
	// Fetched ahead, so that the first swing already shows the lines.
	task.spawn(() => {
		const probes = [LINES, DASH].map((texture) => {
			const probe = new Instance("Decal");
			probe.Texture = texture;
			return probe;
		});
		ContentProvider.PreloadAsync(probes);
		for (const probe of probes) probe.Destroy();
	});
	const red = model.GetAttribute("FieldWeapon") === "spear_4";
	const reach = red ? FLAME_REACH : 1;
	let slideBy = 0;
	/** Length of the held spear from butt to tip (studs), to turn the clip's grip shift (a share of it) into studs. */
	let spearLength = 0;
	const grip = held?.FindFirstChild("RightGrip", true);
	const shaft = grip?.Parent;
	if (grip?.IsA("Attachment") && shaft?.IsA("BasePart") && held !== undefined) {
		let [butt, tip] = [-shaft.Size.Y / 2, shaft.Size.Y / 2];
		for (const d of held.GetDescendants()) {
			if (!d.IsA("BasePart")) continue;
			const rel = shaft.CFrame.ToObjectSpace(d.CFrame);
			const half = d.Size.div(2);
			const reach = math.abs(rel.RightVector.Y) * half.X + math.abs(rel.UpVector.Y) * half.Y + math.abs(rel.LookVector.Y) * half.Z;
			butt = math.min(butt, rel.Y - reach);
			tip = math.max(tip, rel.Y + reach);
		}
		slideBy = grip.Position.Y - (butt + CLIP_GRIP * (tip - butt));
		spearLength = tip - butt;
	}

	let playing: Playing | undefined;
	let shown: Shown = { joints: [], spear: undefined, slide: 0, gripShift: 0 };
	let gate = 1;
	let ribbonOn: (typeof TRAILS)[number] | undefined;
	let saved: [Joint, CFrame][] = [];

	const restore = (): void => {
		for (let i = saved.size() - 1; i >= 0; i--) saved[i][0].Transform = saved[i][1];
		saved = [];
	};

	const drawRibbon = (look: (typeof TRAILS)[number] | undefined): void => {
		if (trail === undefined || inner === undefined || outer === undefined || home === undefined || look === ribbonOn) return;
		const finishing = ribbonOn !== undefined && ribbonOn.last === true;
		ribbonOn = look;
		if (look === undefined) {
			trail.Enabled = false;
			if (finishing) trail.Clear();
			return;
		}
		trail.Lifetime = look.last ? FINISH_LIFE : TRAIL_LIFE;
		// The red spear's is one soft streak, faded toward both its edges; the lines of the others read as a comb on it.
		trail.Texture = red ? DASH : LINES;
		trail.TextureMode = Enum.TextureMode.Stretch;
		trail.TextureLength = 1;
		// The ultimate is thunder in both looks.
		trail.Color = carrot ? home.color : red ? RED_RIBBON[playing?.ultimate ? "thunder" : spearLook()] : new ColorSequence(Color3.fromRGB(255, 255, 255));
		trail.LightEmission = red ? 0.85 : 0.3;
		trail.LightInfluence = 0;
		trail.Brightness = red ? 2.2 : 1;
		trail.FaceCamera = false;
		// The texture thins its lines out itself; the ribbon only narrows a little and fades over its older half.
		trail.WidthScale = new NumberSequence(1, 0.7);
		// Stroke 5 in thunder: half as opaque, or its old end hangs behind the butt as a blue clump.
		const dim = !carrot && red && look.last === true && !playing?.ultimate && spearLook() === "thunder" ? 0.5 : 1;
		const veil = (t: number) => 1 - (1 - t) * dim;
		trail.Transparency = new NumberSequence([
			new NumberSequenceKeypoint(0, veil(red ? math.max(look.alpha, 0.1) : look.alpha)),
			// The red ribbon starts to fade sooner, so that its long outer end has no hard edge.
			new NumberSequenceKeypoint(0.5, veil(red ? look.alpha + (1 - look.alpha) * 0.35 : look.alpha)),
			new NumberSequenceKeypoint(1, 1),
		]);
		inner.Position = home.tip.mul(red ? math.min(look.inner, 0.25) : look.inner);
		outer.Position = home.tip.mul(reach);
		trail.Enabled = true;
	};

	const resetRibbon = (): void => {
		drawRibbon(undefined);
		if (trail === undefined || inner === undefined || outer === undefined || home === undefined) return;
		outer.Position = home.tip;
		trail.Lifetime = home.life;
		trail.Texture = home.texture;
		trail.TextureMode = home.mode;
		trail.TextureLength = home.length;
		trail.Transparency = home.seen;
		const ends = trail.GetAttribute("ThunderUntil");
		trail.Color = typeIs(ends, "number") && os.clock() < ends ? strikeColour("thunder") : home.color;
		trail.LightEmission = home.glow;
		trail.LightInfluence = home.lit;
		trail.Brightness = home.bright;
		trail.FaceCamera = home.faces;
		trail.WidthScale = home.width;
		inner.Position = home.at;
	};

	// The streak lies on the shaft from its front half to a little past the tip, and fades while the thrust holds.
	let streak: { beam: Beam; ends: Attachment[] } | undefined;
	const drawStreak = (p: Playing | undefined): void => {
		const span = p !== undefined && !p.ultimate && p.held === undefined ? (CHARGE_THRUSTS[p.n] ?? (p.n < CHARGE_POSE ? THRUSTS : [])).find((t) => p.frame >= t[0] && p.frame <= t[1]) : undefined;
		if (p === undefined || span === undefined) {
			if (streak !== undefined) streak.beam.Enabled = false;
			return;
		}
		if (streak === undefined) {
			const holder = outer?.Parent;
			if (home === undefined || holder === undefined) return;
			const ends = [0.45, 1.28].map((share) => {
				const at = new Instance("Attachment");
				at.Name = "ThrustStreak";
				at.Position = home.tip.mul(share);
				at.Parent = holder;
				return at;
			});
			const beam = new Instance("Beam");
			beam.Name = "ThrustStreak";
			beam.Attachment0 = ends[0];
			beam.Attachment1 = ends[1];
			beam.Texture = DASH;
			beam.TextureMode = Enum.TextureMode.Stretch;
			beam.TextureSpeed = 0;
			beam.FaceCamera = true;
			beam.LightEmission = 0.85;
			beam.LightInfluence = 0;
			beam.Width0 = 0.5;
			beam.Width1 = 1.5;
			beam.Parent = holder;
			streak = { beam, ends };
		}
		const done = (p.frame - span[0]) / (span[1] - span[0]);
		streak.beam.Color = carrot && home !== undefined ? home.color : red ? RED_RIBBON[spearLook()] : new ColorSequence(Color3.fromRGB(255, 255, 255));
		streak.beam.Transparency = new NumberSequence(1, math.clamp(done * done, 0.05, 1));
		streak.beam.Enabled = true;
	};

	/** A short gleam on the tip: small when the spear is drawn back, larger and golden when the charge is full. */
	let gleamer: { at: Attachment; dots: ParticleEmitter[] } | undefined;
	const gleam = (full: boolean): void => {
		const holder = outer?.Parent;
		if (home === undefined || holder === undefined) return;
		if (gleamer === undefined) {
			const at = new Instance("Attachment");
			at.Name = "ChargeGleam";
			at.Position = home.tip;
			at.Parent = holder;
			const dots = [[1.5, 0.18, 255, 255, 255], [3.2, 0.3, 255, 226, 150]].map(([size, life, r, g, b]) => {
				const dot = new Instance("ParticleEmitter");
				dot.Rate = 0;
				dot.Texture = "rbxasset://textures/particles/sparkles_main.dds";
				dot.Color = new ColorSequence(Color3.fromRGB(r, g, b));
				dot.LightEmission = 0.8;
				dot.LightInfluence = 0;
				dot.LockedToPart = true;
				dot.Speed = new NumberRange(0);
				dot.Lifetime = new NumberRange(life);
				dot.Rotation = new NumberRange(0, 90);
				dot.Size = new NumberSequence([new NumberSequenceKeypoint(0, size * 0.3), new NumberSequenceKeypoint(0.3, size), new NumberSequenceKeypoint(1, 0)]);
				dot.Parent = at;
				return dot;
			});
			gleamer = { at, dots };
		}
		gleamer.dots[full ? 1 : 0].Emit(full ? 2 : 1);
	};

	/** Each thrust of the held attack leaves a thin trace that stays behind for a moment, so that several show at once. */
	const leaveGhost = (p: Playing): void => {
		if (p.ultimate || p.n <= CHARGE_POSE || p.held !== undefined) return;
		const holder = outer?.Parent;
		const at = p.ghosts ?? 0;
		const thrusts = CHARGE_THRUSTS[p.n];
		if (home === undefined || !holder?.IsA("BasePart") || at >= thrusts.size()) return;
		const stroke = SPEAR_MOVES[p.n - 1];
		if (p.frame < stroke.startFrame + stroke.contacts[at] * SPEAR_FPS + 0.3) return;
		p.ghosts = at + 1;
		const colour = carrot ? Color3.fromHex("FFAC12") : red ? RED_RIBBON[spearLook()].Keypoints[1].Value : Color3.fromRGB(225, 238, 255);
		thrustGhost(holder.CFrame.PointToWorldSpace(home.tip.mul(0.35)), holder.CFrame.PointToWorldSpace(home.tip.mul(1.2)), colour);
	};

	const startArc = (p: Playing, root: BasePart): void => {
		const n = p.n;
		if (p.ultimate || p.held !== undefined) return;
		const arcs = n === 3 || n === CHARGE_SEVEN ? ARCS : [];
		const frame = n === CHARGE_SEVEN ? p.frame - CHARGE_TURN : p.frame;
		for (let i = 0; i < arcs.size(); i++) {
			const arc = arcs[i];
			const bit = 2 ** i;
			const started = p.arcedFor === n ? (p.arced ?? 0) : 0;
			if ((math.floor(started / bit) % 2) === 1 || frame < arc.at) continue;
			p.arced = started + bit;
			p.arcedFor = n;
			if (i === 0 && carrot) {
				for (const socket of [inner, outer]) {
					const burst = socket?.FindFirstChildOfClass("ParticleEmitter");
					burst?.Emit(5);
				}
			}
			const tier = armById(model.GetAttribute("FieldWeapon"))?.tier ?? 1;
			const size = model.GetScale();
			const radius = ARC_RADIUS * size;
			swingArc(
				root,
				{ from: arc.from, to: arc.to, radius, lift: arc.lift, front: arc.front, roll: arc.roll, width: tier >= 3 ? 1.1 : 1 },
				carrot
					? { edge: Color3.fromHex("FFF27D"), body: Color3.fromHex("FFAC12"), deep: Color3.fromHex("FF6708") }
					: arcTint("spear", tier, red ? spearLook() : undefined),
				model === game.GetService("Players").LocalPlayer.Character,
				// Eased out: the blade is fastest at first. Gone (another stroke, or let go) leaves the sweep where it is.
				() => playing === p && p.n === n && p.held === undefined
					? 1 - (1 - math.clamp(((n === CHARGE_SEVEN ? p.frame - CHARGE_TURN : p.frame) - arc.at) / (arc.done - arc.at), 0, 1)) ** 1.7
					: undefined,
				() => p.clock(),
			);
		}
	};

	/** Share of the blend from the shown pose into the slice. */
	const entered = (p: Playing): number => smooth(p.age / (p.n === CHARGE_POSE && !p.ultimate ? CHARGE_IN : BLEND_IN));

	const overlay: WeaponOverlay = (hand, d, n) => {
		const p = playing;
		if (p === undefined) return $tuple(d, n, 0);
		const toHand = hand.Rotation.Inverse();
		const carry = CFrame.fromMatrix(Vector3.zero, toHand.VectorToWorldSpace(d), toHand.VectorToWorldSpace(n));
		const turn = sample(p.frame, p.clip).turns[CLIP_JOINTS.size()];
		let clip = CFrame.fromMatrix(Vector3.zero, turn.VectorToWorldSpace(new Vector3(0, 0, -1)), turn.VectorToWorldSpace(Vector3.yAxis));
		const b = entered(p);
		if (b < 1) clip = (p.from?.spear ?? carry).Lerp(clip, b);
		// A plain Lerp takes the short way anew each frame and flips the spear when the two come to be opposite.
		let [axis, angle] = carry.ToObjectSpace(clip).ToAxisAngle();
		// The two are the same on the first tick of a swing: no axis then.
		if (axis !== axis || angle !== angle || axis.Magnitude < 0.5) [axis, angle] = [p.arc ?? Vector3.yAxis, 0];
		if (p.arc !== undefined && axis.Dot(p.arc) < 0) [axis, angle] = [axis.mul(-1), 2 * math.pi - angle];
		p.arc = p.weight < 1 ? axis : undefined;
		const rel = carry.mul(CFrame.fromAxisAngle(axis, angle * p.weight));
		const from = p.from?.slide ?? 0;
		shown.spear = rel;
		shown.slide = (from + (1 - from) * b) * p.weight;
		// Stroke 5 slides the whole weapon toward its tip, so the fist holds the rear section; it rides the same blend in,
		// ease out and weight as the grip slide, so letting go, switching or interrupting puts the grip back.
		const shiftFrom = p.from?.gripShift ?? 0;
		shown.gripShift = (shiftFrom + (sample(p.frame, p.clip).gripShift - shiftFrom) * b) * p.weight;
		const world = hand.Rotation.mul(rel);
		return $tuple(world.RightVector, world.UpVector, slideBy * shown.slide + shown.gripShift * spearLength);
	};

	/** Moves the clip on to the clock's time. */
	const advance = (p: Playing): void => {
		const now = p.clock();
		const dt = math.max(now - p.last, 0);
		p.last = now;
		p.age += dt;
		if (p.held !== undefined) {
			p.held += dt;
		} else if (!p.ultimate && p.n === CHARGE_POSE) {
			// Down into the pose, then still for as long as the key is held.
			p.frame = math.min(p.frame + dt * SPEAR_FPS, GLEAMS[1]);
			const shown = p.gleams ?? 0;
			if (shown < GLEAMS.size() && p.frame >= GLEAMS[shown]) {
				p.gleams = shown + 1;
				gleam(shown === 1);
			}
			if (!chargeHeld(model, p.age)) p.held = dt;
		} else {
			const stroke = strokesOf(p.ultimate)[p.n - 1];
			const fps = fpsOf(p.ultimate);
			const contact = stroke.startFrame + stroke.contacts[0] * fps;
			let frame = p.frame + dt * fps * p.rate;
			if (p.rate !== 1 && frame >= contact) {
				frame = contact + (frame - contact) / p.rate;
				p.rate = 1;
			}
			const stop = p.n >= STROKES ? lastFrame(p.clip) : stroke.startFrame + stroke.cooldown * fps + TAIL;
			if (frame >= stop) p.held = (frame - stop) / fps;
			p.frame = math.min(frame, stop);
			// Stroke 5 lands the spear head on the ground at its contact frame: a little dust, one thin ring of it and a light shake.
			if (!p.ultimate && p.n === STROKES && !p.slammed && p.frame >= contact) {
				p.slammed = true;
				playSpearDust(model);
			}
		}
		const out = p.n >= STROKES && p.n !== CHARGE_POSE ? FINISH_OUT : EASE_OUT;
		p.weight = p.held === undefined ? 1 : 1 - smooth(p.held / out);
	};

	const stopPlaying = (): void => {
		playing = undefined;
		shown = { joints: [], spear: undefined, slide: 0, gripShift: 0 };
		overlayWeapon(model, undefined);
		resetRibbon();
		drawStreak(undefined);
	};

	const before = RunService.PreAnimation.Connect(restore);
	// PreSimulation runs after the Animator has written this frame's Transforms; they are restored again in PreAnimation.
	const after = RunService.PreSimulation.Connect((dt) => {
		const p = playing;
		if (p === undefined) return;
		restore();
		advance(p);
		const root = model.FindFirstChild("HumanoidRootPart");
		// At ease the fist already closes around the carried spear: that, not the bare animation, is what the clip leaves and returns to.
		const fit = carryGrip(model, (name) => joints.get(name)?.Transform);
		if (p.weight <= 0 || !root?.IsA("BasePart")) {
			stopPlaying();
			// weaponPose takes over from the next frame on.
			CARRY_JOINTS.forEach((name, i) => {
				const joint = joints.get(name);
				if (joint === undefined || fit === undefined) return;
				saved.push([joint, joint.Transform]);
				joint.Transform = fit[i];
			});
			return;
		}
		overlayWeapon(model, overlay);
		const velocity = root.AssemblyLinearVelocity;
		// Running keeps the legs, except for the full turn and the jump, which need the whole body.
		const whole = p.n === STROKES || (!p.ultimate && p.n === 3 && p.frame < TURN_DONE)
			|| (p.n === CHARGE_SEVEN && p.frame > 40 + CHARGE_TURN && p.frame < TURN_DONE + CHARGE_TURN);
		const moving = !whole && new Vector3(velocity.X, 0, velocity.Z).Magnitude > RUN_SPEED;
		gate += math.clamp((moving ? 0 : 1) - gate, -dt * GATE_RATE, dt * GATE_RATE);

		const { turns, offset } = sample(p.frame, p.clip);
		const tall = model.FindFirstChildOfClass("Humanoid")?.FindFirstChild("BodyHeightScale");
		const scale = model.GetScale() * (tall?.IsA("NumberValue") ? tall.Value : 1);
		// Walking, the legs and the hips stay with the run animation: the clip's turn of the pelvis goes into the waist instead.
		const pelvis = turns[0];
		const hips = new CFrame().Lerp(pelvis, gate);
		const keep = 0.35 + 0.65 * gate;
		const b = entered(p);
		for (let j = 0; j < CLIP_JOINTS.size(); j++) {
			const name = CLIP_JOINTS[j];
			const joint = joints.get(name);
			if (joint === undefined) continue;
			const bare = joint.Transform;
			const live = fit?.[CARRY_JOINTS.indexOf(name)] ?? bare;
			let goal = turns[j];
			let weight = p.weight;
			if (name === "Root") {
				const shift = new Vector3(offset.X * keep, offset.Y * gate, offset.Z * keep).mul(scale);
				goal = new CFrame(shift).mul(hips).mul(new CFrame().Lerp(live, 1 - gate));
			} else if (name === "Waist") {
				goal = hips.Inverse().mul(pelvis).mul(goal);
			} else if (j >= 9) {
				weight *= gate;
			}
			if (b < 1) goal = (p.from?.joints[j] ?? live).Lerp(goal, b);
			const value = live.Lerp(goal, weight);
			shown.joints[j] = value;
			saved.push([joint, bare]);
			joint.Transform = value;
		}

		const last = p.n === STROKES;
		const trails = p.ultimate ? ULTIMATE_TRAILS : p.n >= CHARGE_POSE ? NO_TRAILS : TRAILS;
		startArc(p, root);
		leaveGhost(p);
		drawRibbon(p.held === undefined ? trails.find((t) => p.frame >= t.from && p.frame <= t.to && (t.last !== true || last)) : undefined);
		drawStreak(p);
	});

	return {
		play(n, clock, ultimate) {
			const stroke = strokesOf(ultimate === true)[n - 1];
			const p = playing;
			if (p !== undefined) {
				p.clock = clock;
				advance(p);
			}
			if (p !== undefined && !p.ultimate && ultimate !== true && p.held === undefined && n === p.n + 1 && n <= STROKES) {
				// The clip simply goes on; only its pace changes so that the contact comes on time.
				const contact = stroke.startFrame + stroke.contacts[0] * SPEAR_FPS;
				p.n = n;
				p.ultimate = false;
				p.clip = "chain";
				p.rate = p.frame < contact ? math.clamp((contact - p.frame) / (contact - stroke.startFrame), RATE_MIN, RATE_MAX) : 1;
				return;
			}
			const from = p !== undefined ? { joints: [...shown.joints], spear: shown.spear, slide: shown.slide, gripShift: shown.gripShift } : undefined;
			// A stroke that interrupts keeps the share of the legs it had; a new one takes it from the movement.
			if (p === undefined) gate = 1;
			drawRibbon(undefined);
			playing = { n, ultimate: ultimate === true, clip: ultimate === true ? "ultimate" : clipOf(n), frame: stroke.startFrame, rate: 1, clock, last: clock(), age: 0, held: undefined, from, weight: 1, arc: undefined };
			overlayWeapon(model, overlay);
		},
		destroy() {
			before.Disconnect();
			after.Disconnect();
			restore();
			stopPlaying();
			streak?.beam.Destroy();
			for (const at of streak?.ends ?? []) at.Destroy();
			streak = undefined;
			gleamer?.at.Destroy();
			gleamer = undefined;
		},
	};
}
