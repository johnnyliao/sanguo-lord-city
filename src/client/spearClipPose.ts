// V8 uses the existing spear combat clock. The ultimate still uses the original lance clip.
import { SPEAR_V8 } from "./spearV8";
import { SPEAR_STROKES } from "shared/spearCombo";
import { CLIP_FPS, CLIP_FRAMES, CLIP_GRIP, CLIP_JOINTS, CLIP_SUB } from "./spearClip";
import { CARRY_JOINTS, carryGrip, overlayWeapon, type WeaponOverlay } from "./weaponPose";
import { spearLook, strikeColour, type SpearLook } from "./spearLook";
import { DASH } from "./galeWind";
import { arcTint, swingArc } from "./hitMarks";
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

/** Clip frames the blade draws its ribbon in; `alpha` is the transparency at the blade, `inner` where the ribbon starts. */
const TRAILS: { from: number; to: number; alpha: number; inner: number; last?: boolean }[] = [
	{ from: 4.8, to: 8.5, alpha: 0.05, inner: 0.5 },
	{ from: 15.5, to: 19.5, alpha: 0.05, inner: 0.5 },
	{ from: 27.0, to: 31.0, alpha: 0.05, inner: 0.5 },
	{ from: 38.5, to: 42.5, alpha: 0.05, inner: 0.5 },
	{ from: 51, to: 58, alpha: 0, inner: 0.35, last: true },
];
const TRAIL_LIFE = 0.13;
const FINISH_LIFE = 0.16;
// Only the sweeps draw a crescent. The thrust and vertical slam follow the shaft.
const ARCS = [
	{ at: 4, done: 8, from: -105, to: 45, lift: 0.1, front: 1.2, roll: 0.45 },
	{ at: 14, done: 19, from: -115, to: 145, lift: -0.4, front: 0.4, roll: -0.3 },
	undefined,
	{ at: 38, done: 42, from: -85, to: 45, lift: 0.5, front: 1.2, roll: 1 },
];
const ARC_RADIUS = 8.6;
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


// V8 frame numbers are one-based. Anchor both halves of each stroke to the
// shared cooldown and contact so hit stop and haste also move the weapon.
const CUTS = [1, 26, 49, 65, 81, 132];
const IMPACTS = [18, 39, 58, 79, 95];
function sourceFrame(n: number, frame: number): number {
	const stroke = SPEAR_STROKES[n - 1];
	const elapsed = frame - stroke.startFrame;
	const hit = stroke.contacts[0] * CLIP_FPS;
	const at = IMPACTS[n - 1];
	// Start the turn and catch on the preceding follow-through. Leave time
	// for both hands to settle before the right foot drives the thrust.
	if (n === 3 && elapsed <= hit) {
		if (elapsed <= 2.5) return 49 + elapsed * 1.2;
		if (elapsed <= 4) return 52 + (elapsed - 2.5) * 2;
		return 55 + (elapsed - 4) * 1.5;
	}
	// Keep the extended landing visible for two game frames before recovering.
	if (n === 5 && elapsed > hit) {
		const after = elapsed - hit;
		if (after <= 2) return at + after;
		return at + 2 + (CUTS[n] - at - 2) * (after - 2) / (stroke.cooldown * CLIP_FPS - hit - 2);
	}
	return elapsed <= hit
		? CUTS[n - 1] + (at - CUTS[n - 1]) * elapsed / hit
		: at + (CUTS[n] - at) * (elapsed - hit) / (stroke.cooldown * CLIP_FPS - hit);
}
const SPEAR_JOINT = 3 + CLIP_JOINTS.size() * 4;
const rows = new Map<number, CFrame[]>();

function quat(row: number[], at: number): CFrame {
	return new CFrame(0, 0, 0, row[at], row[at + 1], row[at + 2], row[at + 3]);
}

/** Joint rotations of one row, then the spear's. */
function rowAt(index: number, ultimate: boolean): CFrame[] {
	const i = ultimate ? index : index + CLIP_FRAMES.size();
	let made = rows.get(i);
	if (made === undefined) {
		const row = (ultimate ? CLIP_FRAMES : SPEAR_V8)[index];
		made = CLIP_JOINTS.map((_, j) => quat(row, 3 + j * 4));
		made.push(quat(row, SPEAR_JOINT));
		rows.set(i, made);
	}
	return made;
}

const GRIP_SHIFT = SPEAR_JOINT + 4;

function sample(play: Playing) {
	const { frame, ultimate } = play;
	// Hit stop can leave the clock in the preceding slice on the first tick.
	const n = play.n > 1 && frame < SPEAR_STROKES[play.n - 1].startFrame ? play.n - 1 : play.n;
	const clip = ultimate ? CLIP_FRAMES : SPEAR_V8;
	const last = clip.size() - 1;
	const f = math.clamp(ultimate ? frame * CLIP_SUB : sourceFrame(n, frame) - 1, 0, last);
	const i = math.min(math.floor(f), last - 1);
	const t = f - i;
	const b = rowAt(i + 1, ultimate);
	const turns = rowAt(i, ultimate).map((a, j) => a.Lerp(b[j], t));
	const [p, q] = [clip[i], clip[i + 1]];
	const channel = (j: number) => (p[j] ?? 0) * (1 - t) + (q[j] ?? 0) * t;
	return { turns, poseFrame: f + 1, offset: new Vector3(p[0], p[1], p[2]).Lerp(new Vector3(q[0], q[1], q[2]), t),
		gripShift: channel(GRIP_SHIFT), hold: channel(GRIP_SHIFT + 1), spread: channel(GRIP_SHIFT + 2) };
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
	/** Signed share of the spear length the grip is slid toward the butt (0 = the clip's usual grip). */
	gripShift: number;
}

interface Playing {
	n: number;
	/** The lance thrust of the ultimate: thunder ribbon whatever the look. */
	ultimate: boolean;
	frame: number;
	rate: number;
	clock: () => number;
	last: number;
	/** Seconds since the stroke that did not follow on began. */
	age: number;
	/** Seconds the clip has been held at its end (undefined: still running). */
	held: number | undefined;
	from: Shown | undefined;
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

	// Fit the left fist to the line through the right grip on the actual avatar.
	// Shoulder offsets and forearm lengths vary between R15 bodies.
	const arms = ["Right", "Left"].map((side) => {
		const shoulder = joints.get(side + "Shoulder");
		const elbow = joints.get(side + "Elbow");
		const wrist = joints.get(side + "Wrist");
		const socket = model.FindFirstChild(side + "Hand")?.FindFirstChild(side + "GripAttachment");
		if (!shoulder || !elbow || !wrist || !socket?.IsA("Attachment")) return undefined;
		return {
			base: shoulder.C0.Position,
			upper: elbow.C0.Position.sub(shoulder.C1.Position),
			lower: wrist.C0.Position.sub(elbow.C1.Position).add(socket.Position.sub(wrist.C1.Position)),
		};
	});
	// Solve in chest space. On the live R15 the grip socket is off the
	// forearm axis, so measure reach with the socket included in the bend.
	const placeHand = (q: CFrame[], side: number, target: Vector3, weight: number, pole?: Vector3) => {
		const arm = arms[side];
		if (!arm || weight <= 0) return;
		const j = 3 + side * 3;
		const delta = target.sub(arm.base);
		if (delta.Magnitude < 0.01) return;
		const reachAt = (angle: number) => arm.upper.add(CFrame.Angles(angle, 0, 0).VectorToWorldSpace(arm.lower));
		let lo = 0, hi = 2.35;
		for (let i = 0; i < 9; i++) {
			const mid = (lo + hi) / 2;
			if (reachAt(mid).Magnitude > delta.Magnitude) lo = mid;
			else hi = mid;
		}
		const reach = reachAt(lo);
		const dir = q[j].VectorToWorldSpace(reach).Unit;
		const normal = dir.Cross(delta.Unit);
		let shoulder = q[j];
		if (normal.Magnitude > 0.0001) {
			shoulder = CFrame.fromAxisAngle(normal.Unit, math.atan2(normal.Magnitude, dir.Dot(delta.Unit))).mul(shoulder);
		}
		if (pole) {
			const axis = delta.Unit;
			const from = axis.Cross(shoulder.VectorToWorldSpace(arm.upper));
			const to = axis.Cross(pole);
			if (from.Magnitude > 0.001 && to.Magnitude > 0.001) {
				const twist = math.atan2(axis.Dot(from.Cross(to)), from.Dot(to));
				shoulder = CFrame.fromAxisAngle(axis, twist).mul(shoulder);
			}
		}
		q[j] = q[j].Lerp(shoulder, weight);
		q[j + 1] = q[j + 1].Lerp(CFrame.Angles(lo, 0, 0), weight);
	};
	const fitGrip = (q: CFrame[], hold: number, spread: number) => {
		const r = arms[0];
		if (!r) return;
		const hand = q[3].mul(q[4]);
		const rear = r.base.add(q[3].VectorToWorldSpace(r.upper)).add(hand.VectorToWorldSpace(r.lower));
		const axis = hand.mul(q[CLIP_JOINTS.size()]).LookVector;
		placeHand(q, 1, rear.add(axis.mul(spread * model.GetScale())), hold);
	};

	// Targets relative to the pelvis, +X right, +Z behind. Preserve the
	// authored shaft direction as the shoulder and elbow are retargeted.
	const flourish = (q: CFrame[], f: number, hold: number, spread: number) => {
		const base = chain[0], waist = chain[1];
		const r = arms[0], l = arms[1];
		if (!base || !waist || !r || !l) return;
		const pelvis = base.C0.mul(q[0]).mul(base.C1.Inverse());
		const overhead = smooth((f - 82) / 4) * smooth((93 - f) / 4);
		const finish = smooth((f - 92) / 3) * smooth((103 - f) / 6);
		// Level the shoulders overhead, then fold over the lead leg with
		// the front shoulder lower. Counter-rotate the shaft and gaze.
		const tilt = CFrame.Angles(math.rad(-9 * finish), 0, math.rad(14 * finish - 10 * overhead));
		q[1] = q[1].mul(tilt);
		q[2] = tilt.Inverse().mul(q[2]);
		const chest = pelvis.mul(waist.C0).mul(q[1]).mul(waist.C1.Inverse());
		const point = (x: number, y: number, z: number) => chest.PointToObjectSpace(pelvis.Position.add(new Vector3(x, y, z).mul(model.GetScale())));
		const window = (a: number, b: number, c: number, d: number) => smooth((f - a) / (b - a)) * smooth((d - f) / (d - c));
		const bladeIndex = CLIP_JOINTS.size();
		const savedAxis = tilt.Inverse().mul(q[3]).mul(q[4]).mul(q[bladeIndex]);
		const opening = window(1, 8, 12, 16);
		if (opening > 0) {
			// Let the rear wrist travel with the shoulder through the sliding grip.
			const travel = smooth((f - 12) / 4);
			const rear = point(-0.05, 1.43, -1.18).Lerp(point(1.72, 1.4, -1.62), travel);
			placeHand(q, 0, rear, opening, new Vector3(1, -1, 0.6));
		}
		const sweep = window(35, 39, 42, 47);
		const load = window(45, 50, 58, 64);
		if (sweep > 0) {
			placeHand(q, 0, point(2.52, 1.45, 2.05), sweep, new Vector3(1, -1, 0));
			placeHand(q, 1, point(-2.48, 1.24 - 0.56 * smooth((f - 39) / 5), -1.5), sweep, new Vector3(-1, -1, 0));
		}
		if (load > 0) {
			const drive = smooth((f - 54) / 3.8);
			const rear = point(1.41, 0.78, 1.09).Lerp(point(0.55, 1.28, -3.12), drive);
			placeHand(q, 0, rear, load, new Vector3(1, -0.65, 1));
			const release = window(54, 56, 59, 64);
			placeHand(q, 1, point(-1.6, 0.72, -0.95).Lerp(point(-2.6, 0.9, 1.33), smooth((f - 55) / 3)), release, new Vector3(-1, -1, 0));
		}
		const drag = window(63, 68, 73, 78);
		if (drag > 0) {
			const lift = smooth((f - 72) / 6);
			placeHand(q, 0, point(0.71, 0.97, -0.94).Lerp(point(1.6, 1.54, -1.37), lift), drag, new Vector3(1, -1, 0.7));
		}
		const high = window(81, 85, 89, 93);
		if (high > 0) {
			placeHand(q, 0, point(-0.31, 3.29, 0.56), high, new Vector3(1, 0, -1));
		}
		const slam = window(92, 95, 97, 102);
		if (slam > 0) {
			placeHand(q, 0, point(0.29, -0.57, -1.59), slam, new Vector3(1, -0.2, 1));
		}
		// If the guiding fist cannot reach the shaft, bring the rear wrist
		// inward too. Keep the slide and the angle of the weapon intact.
		if (hold > 0) {
			const rear = r.base.add(q[3].VectorToWorldSpace(r.upper)).add(q[3].mul(q[4]).VectorToWorldSpace(r.lower));
			// Anticipate the ground correction when checking the forward hand.
			const down = chest.VectorToObjectSpace(new Vector3(0, -0.35, -0.937));
			const front = rear.add(savedAxis.LookVector.Lerp(down, finish).mul(spread * model.GetScale())).sub(l.base);
			const limit = l.upper.add(l.lower).Magnitude - 0.025 * (1 - finish);
			if (front.Magnitude > limit) placeHand(q, 0, rear.sub(front.Unit.mul(front.Magnitude - limit)), hold);
		}
		q[bladeIndex] = q[3].mul(q[4]).Inverse().mul(savedAxis);
	};

	// The same downward pitch misses the ground on tall avatars. Use the actual
	// grip height and blade length, then solve the left hand against the new axis.
	const chain = ["Root", "Waist", "RightShoulder", "RightElbow", "RightWrist"].map((name) => joints.get(name));
	const socket = model.FindFirstChild("RightHand")?.FindFirstChild("RightGripAttachment");
	const humanoid = model.FindFirstChildOfClass("Humanoid");
	const feet = ["Right", "Left"].map((side) => {
		const foot = model.FindFirstChild(side + "Foot");
		const hip = joints.get(side + "Hip");
		const knee = joints.get(side + "Knee");
		const ankle = joints.get(side + "Ankle");
		if (!foot?.IsA("BasePart") || !hip || !knee || !ankle) return undefined;
		return { foot, hip, knee, ankle };
	});
	// Measure both soles in root space before applying the pose. Preserve the jump.
	const ground = (q: CFrame[], root: BasePart, y: number) => {
		const base = chain[0];
		if (!base || !humanoid) return y;
		const pelvis = base.C0.mul(q[0]).mul(base.C1.Inverse());
		let low = math.huge;
		for (let i = 0; i < 2; i++) {
			const leg = feet[i];
			if (!leg) continue;
			const { hip, knee, ankle, foot } = leg;
			const j = 9 + i * 3;
			const pose = pelvis.mul(hip.C0).mul(q[j]).mul(hip.C1.Inverse())
				.mul(knee.C0).mul(q[j + 1]).mul(knee.C1.Inverse())
				.mul(ankle.C0).mul(q[j + 2]).mul(ankle.C1.Inverse());
			low = math.min(low, pose.Y - foot.Size.Y / 2);
		}
		return low === math.huge ? y : -humanoid.HipHeight - root.Size.Y / 2 - low;
	};
	let blade: CFrame | undefined;
	const land = (turns: CFrame[], shift: Vector3, reach: number, weight: number, root: BasePart) => {
		if (!socket?.IsA("Attachment") || !humanoid || reach < 0.1) return;
		let hand = new CFrame(shift);
		for (let i = 0; i < chain.size(); i++) {
			const joint = chain[i];
			if (!joint) return;
			hand = hand.mul(joint.C0).mul(turns[i < 2 ? i : i + 1]).mul(joint.C1.Inverse());
		}
		const height = hand.PointToWorldSpace(socket.Position).Y + humanoid.HipHeight + root.Size.Y / 2;
		const j = CLIP_JOINTS.size();
		const dir = hand.mul(turns[j]).LookVector;
		const axis = dir.Cross(Vector3.yAxis);
		if (axis.Magnitude < 0.001) return;
		const pitch = math.asin(math.clamp((0.12 - height) / reach, -1, 1));
		const delta = pitch - math.asin(math.clamp(dir.Y, -1, 1));
		turns[j] = CFrame.fromAxisAngle(hand.VectorToObjectSpace(axis.Unit), delta * weight).mul(turns[j]);
	};

	let playing: Playing | undefined;
	let shown: Shown = { joints: [], spear: undefined, slide: 0, gripShift: 0 };
	let gate = 1;
	let ribbonOn: number | undefined;
	let saved: [Joint, CFrame][] = [];

	const restore = (): void => {
		for (let i = saved.size() - 1; i >= 0; i--) saved[i][0].Transform = saved[i][1];
		saved = [];
	};

	const drawRibbon = (index: number | undefined): void => {
		if (trail === undefined || inner === undefined || outer === undefined || home === undefined || index === ribbonOn) return;
		const finishing = ribbonOn !== undefined && TRAILS[ribbonOn].last === true;
		ribbonOn = index;
		if (index === undefined) {
			trail.Enabled = false;
			if (finishing) trail.Clear();
			return;
		}
		const look = TRAILS[index];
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

	const startArc = (p: Playing, root: BasePart): void => {
		const n = p.n;
		if (p.ultimate || p.held !== undefined) return;
		const arc = ARCS[n - 1];
		if (p.arcedFor === n || p.frame < (arc?.at ?? TRAILS[n - 1].from)) return;
		p.arcedFor = n;
		if (carrot) {
			for (const socket of [inner, outer]) {
				const burst = socket?.FindFirstChildOfClass("ParticleEmitter");
				burst?.Emit(5);
			}
		}
		if (!arc) return;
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
				? 1 - (1 - math.clamp((p.frame - arc.at) / (arc.done - arc.at), 0, 1)) ** 1.7
				: undefined,
			() => p.clock(),
		);
	};

	/** Share of the blend from the shown pose into the slice. */
	const entered = (p: Playing): number => smooth(p.age / BLEND_IN);

	const overlay: WeaponOverlay = (hand, d, n) => {
		const p = playing;
		if (p === undefined) return $tuple(d, n, 0);
		const toHand = hand.Rotation.Inverse();
		const carry = CFrame.fromMatrix(Vector3.zero, toHand.VectorToWorldSpace(d), toHand.VectorToWorldSpace(n));
		const pose = sample(p);
		const turn = blade ?? pose.turns[CLIP_JOINTS.size()];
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
		// The rear grip slides the whole weapon toward its tip, so the fist holds the rear section; it rides the same blend in,
		// ease out and weight as the grip slide, so letting go, switching or interrupting puts the grip back.
		const shiftFrom = p.from?.gripShift ?? 0;
		shown.gripShift = (shiftFrom + (pose.gripShift - shiftFrom) * b) * p.weight;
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
		} else {
			const stroke = SPEAR_STROKES[p.n - 1];
			const contact = stroke.startFrame + stroke.contacts[0] * CLIP_FPS;
			let frame = p.frame + dt * CLIP_FPS * p.rate;
			if (p.rate !== 1 && frame >= contact) {
				frame = contact + (frame - contact) / p.rate;
				p.rate = 1;
			}
			const stop = stroke.startFrame + stroke.cooldown * CLIP_FPS + (p.n === SPEAR_STROKES.size() ? 0 : TAIL);
			if (frame >= stop) p.held = (frame - stop) / CLIP_FPS;
			p.frame = math.min(frame, stop);
		}
		const out = p.n === SPEAR_STROKES.size() ? FINISH_OUT : EASE_OUT;
		p.weight = p.held === undefined ? 1 : 1 - smooth(p.held / out);
	};

	const stopPlaying = (): void => {
		playing = undefined;
		shown = { joints: [], spear: undefined, slide: 0, gripShift: 0 };
		overlayWeapon(model, undefined);
		resetRibbon();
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
		const moving = p.n !== 5 && new Vector3(velocity.X, 0, velocity.Z).Magnitude > RUN_SPEED;
		gate += math.clamp((moving ? 0 : 1) - gate, -dt * GATE_RATE, dt * GATE_RATE);

		const { turns, offset, hold, spread, gripShift, poseFrame } = sample(p);
		const tall = model.FindFirstChildOfClass("Humanoid")?.FindFirstChild("BodyHeightScale");
		const scale = model.GetScale() * (tall?.IsA("NumberValue") ? tall.Value : 1);
		const f = poseFrame;
		const jump = smooth((f - 82) / 2) * smooth((95 - f) / 2);
		let y = offset.Y * scale;
		if (!p.ultimate) y += 0.42 * scale * smooth((f - 82) / 6) * smooth((95 - f) / 7);
		if (!p.ultimate && jump < 1) y += (ground(turns, root, y) - y) * (1 - jump);
		if (!p.ultimate) flourish(turns, f, hold, spread);
		if (!p.ultimate) {
			const weight = smooth((f - 65) / 5) * smooth((76 - f) / 4)
				+ smooth((f - 93) / 2) * smooth((103 - f) / 6);
			if (weight > 0) land(turns, new Vector3(0, y, 0), (1 - CLIP_GRIP + gripShift) * spearLength, weight, root);
		}
		blade = turns[CLIP_JOINTS.size()];
		if (hold > 0) fitGrip(turns, hold, spread);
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
				const shift = new Vector3(offset.X * keep * scale, y * gate, offset.Z * keep * scale);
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

		const last = p.n === SPEAR_STROKES.size();
		const window = TRAILS.findIndex((t) => p.frame >= t.from && p.frame <= t.to && (t.last !== true || last));
		startArc(p, root);
		drawRibbon(p.held === undefined && window >= 0 && (p.ultimate || ARCS[p.n - 1] === undefined) ? window : undefined);
	});

	return {
		play(n, clock, ultimate) {
			const stroke = SPEAR_STROKES[n - 1];
			const p = playing;
			if (p !== undefined) {
				p.clock = clock;
				advance(p);
			}
			if (p !== undefined && p.held === undefined && !p.ultimate && !ultimate && n === p.n + 1) {
				// The clip simply goes on; only its pace changes so that the contact comes on time.
				const contact = stroke.startFrame + stroke.contacts[0] * CLIP_FPS;
				p.n = n;
				p.rate = p.frame < contact ? math.clamp((contact - p.frame) / (contact - stroke.startFrame), RATE_MIN, RATE_MAX) : 1;
				return;
			}
			const from = p !== undefined ? { joints: [...shown.joints], spear: shown.spear, slide: shown.slide, gripShift: shown.gripShift } : undefined;
			// A stroke that interrupts keeps the share of the legs it had; a new one takes it from the movement.
			if (p === undefined) gate = 1;
			drawRibbon(undefined);
			blade = undefined;
			playing = { n, ultimate: ultimate === true, frame: stroke.startFrame, rate: 1, clock, last: clock(), age: 0, held: undefined, from, weight: 1, arc: undefined };
			overlayWeapon(model, overlay);
		},
		destroy() {
			before.Disconnect();
			after.Disconnect();
			restore();
			stopPlaying();
		},
	};
}
