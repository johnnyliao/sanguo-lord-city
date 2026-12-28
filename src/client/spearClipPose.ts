// V8 uses the existing spear combat clock. The ultimate still uses the original lance clip.
import { SPEAR_V8 } from "./spearV8";
import { SPEAR_BASIC_FPS, SPEAR_STROKES } from "shared/spearCombo";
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
	{ at: 4, done: 9, from: 45, to: -105, lift: 0.1, front: 1.2, roll: 0.45 },
	{ at: 15, done: 20, from: -115, to: 145, lift: -0.4, front: 0.4, roll: -0.3 },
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
const CUTS = [18, 13, 47, 65, 81, 132];
const IMPACTS = [15.8, 36.1, 58, 79, 95];
function sourceFrame(n: number, frame: number): number {
	const stroke = SPEAR_STROKES[n - 1];
	const elapsed = frame - stroke.startFrame;
	const hit = stroke.contacts[0] * SPEAR_BASIC_FPS;
	const at = IMPACTS[n - 1];
	// Wind up on the right, then cut down to the left guard.
	if (n === 1) {
		if (elapsed < 3) return 18 + 2 * smooth(elapsed / 3);
		if (elapsed < hit) return 20 - (20 - at) * ((elapsed - 3) / (hit - 3)) ** 2;
		return at - (at - 13) * (1 - (1 - math.min(1, (elapsed - hit) / 4)) ** 2);
	}
	// Replay the full pivot from the left guard. Move faster through the
	// overhead carry (18..26) where the chest turns only 53 degrees.
	if (n === 2) {
		if (elapsed <= hit) {
			const phase = elapsed / hit;
			if (phase < 0.32) return 13 + 5 * phase / 0.32;
			if (phase < 0.48) return 18 + 8 * (phase - 0.32) / 0.16;
			return 26 + (at - 26) * (phase - 0.48) / 0.52;
		}
		const after = elapsed - hit;
		if (after < 2) return at + (41 - at) * after / 2;
		return 41 + 6 * smooth((after - 2) / (stroke.cooldown * SPEAR_BASIC_FPS - hit - 2));
	}
	if (n === 3) {
		// Draw back against the planted left foot, settle, then drive through.
		if (elapsed < 2) return 47 + 5 * smooth(elapsed / 2);
		if (elapsed < 3) return 52 + elapsed - 2;
		if (elapsed <= hit) return 53 + 5 * (elapsed - 3) / (hit - 3);
		const after = elapsed - hit;
		if (after <= 2) return at + after * 0.25;
		return 58.5 + 6.5 * smooth((after - 2) / (stroke.cooldown * SPEAR_BASIC_FPS - hit - 2));
	}
	// Keep the extended landing visible for two game frames before recovering.
	if (n === 5 && elapsed > hit) {
		const after = elapsed - hit;
		if (after <= 2) return at + after;
		return at + 2 + (CUTS[n] - at - 2) * (after - 2) / (stroke.cooldown * SPEAR_BASIC_FPS - hit - 2);
	}
	return elapsed <= hit
		? CUTS[n - 1] + (at - CUTS[n - 1]) * elapsed / hit
		: at + (CUTS[n] - at) * (elapsed - hit) / (stroke.cooldown * SPEAR_BASIC_FPS - hit);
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
	const nextRow = i + 1;
	const t = f - i;
	const b = rowAt(nextRow, ultimate);
	const turns = rowAt(i, ultimate).map((a, j) => a.Lerp(b[j], t));
	const [p, q] = [clip[i], clip[nextRow]];
	const channel = (j: number) => (p[j] ?? 0) * (1 - t) + (q[j] ?? 0) * t;
	// Drive the right knee ahead of the shoulder, keeping the sole level.
	const stride = ultimate ? 0 : smooth((f - 52) / 4) * smooth((64 - f) / 4);
	if (stride > 0) {
		const step = math.rad(15) * stride;
		turns[9] = turns[9].mul(CFrame.Angles(step, 0, 0));
		turns[10] = turns[10].mul(CFrame.Angles(-step * 0.6, 0, 0));
		turns[11] = CFrame.Angles(-step * 0.4, 0, 0).mul(turns[11]);
	}
	const track = (index: number) => {
		const j = GRIP_SHIFT + 3 + 3 * index;
		return new Vector3(channel(j), channel(j + 1), channel(j + 2));
	};
	return { turns, track, opening: n === 1, tipHeight: channel(GRIP_SHIFT + 18), poseFrame: f + 1, offset: new Vector3(p[0], p[1], p[2]).Lerp(new Vector3(q[0], q[1], q[2]), t),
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
	thrustStart?: number;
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
		let lo = 0, hi = 2.65;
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
	// DOT's solved hand paths already include the release, reach and catch.
	// Adapt the distance from each shoulder to this avatar's arm length.
	const flourish = (pose: ReturnType<typeof sample>, root: BasePart, y: number) => {
		const { turns: q, track, hold, spread, gripShift, poseFrame: f, tipHeight } = pose;
		const r = arms[0], l = arms[1];
		if (!r || !l) return;
		const reach = (arm: typeof r) => arm.upper.Magnitude + arm.lower.Magnitude;
		let right = r.base.add(track(0).sub(new Vector3(0.34, 0, 0)).mul(reach(r) / 0.79));
		const left = l.base.add(track(1).add(new Vector3(0.34, 0, 0)).mul(reach(l) / 0.79));
		const j = CLIP_JOINTS.size();
		const rotation = q[3].mul(q[4]).mul(q[j]);
		let direction = track(4).Unit;
		// Raise the point above the shoulder before cutting down across the body.
		if (pose.opening) {
			const lift = smooth((f - 14) / 5);
			const chest = q[0].mul(q[1]);
			const up = chest.VectorToObjectSpace(Vector3.yAxis);
			right = right.add(up.mul(0.32 * lift * model.GetScale()));
			direction = direction.add(up.mul(0.32 * lift)).Unit;
		}
		// Lead with the right shoulder. Keep the spear on the target line
		// as the chest turns away and the free arm opens behind the body.
		const drive = smooth((f - 54) / 3.8) * smooth((65 - f) / 5);
		if (drive > 0) {
			const turn = CFrame.Angles(0, math.rad(26) * drive, 0);
			const old = q[1];
			const lean = CFrame.Angles(-math.rad(10) * drive, 0, 0);
			q[1] = q[0].Inverse().mul(lean).mul(q[0]).mul(turn).mul(old);
			const compensate = q[1].Inverse().mul(old);
			q[2] = compensate.mul(q[2]);
			direction = compensate.VectorToWorldSpace(direction);
			const reachOut = direction.mul(reach(r) * 0.98)
				.sub(q[0].mul(q[1]).VectorToObjectSpace(Vector3.yAxis).mul(0.22 * model.GetScale()));
			right = right.Lerp(r.base.add(reachOut), drive);
		}
		const scale = model.GetScale();
		const charge = smooth((f - 47) / 5) * smooth((56 - f) / 2.5);
		// Pull the rear elbow past the waist while the guide hand stays on the shaft.
		right = right.sub(direction.mul(0.42 * scale * charge));
		const span = (spread + 0.16 * charge) * scale;
		// The R15 head sits higher than DOT's. Clear the crown during the backswing.
		const high = smooth((f - 82) / 4) * smooth((93 - f) / 4);
		const slam = smooth((f - 93) / 2) * smooth((102 - f) / 5);
		let rear = right.add(new Vector3(-0.02, 0.24, 0.18).mul(high * scale))
			.add(new Vector3(-0.23, -0.05, 0.12).mul(slam * scale))
			.sub(Vector3.yAxis.mul(0.09 * charge * scale));
		const base = chain[0], waist = chain[1];
		const floor = humanoid ? humanoid.HipHeight + root.Size.Y / 2 : 0;
		const length = (1 - CLIP_GRIP + gripShift) * spearLength;
		const low = smooth((f - 65) / 4) * smooth((76 - f) / 4)
			+ smooth(f - 94) * smooth((104 - f) / 6);
		const chest = low > 0 && base && waist && length > 0.1
			? base.C0.mul(q[0]).mul(base.C1.Inverse()).mul(waist.C0).mul(q[1]).mul(waist.C1.Inverse())
			: undefined;
		// Solve the tip and both fists together. Each adjustment of the rear
		// hand changes the pitch needed for the same ground clearance.
		const aim = (target: Vector3) => {
			if (!chest) return direction;
			const h = chest.PointToWorldSpace(target).Y + y + floor;
			const dir = chest.VectorToWorldSpace(direction);
			const horizontal = new Vector3(dir.X, 0, dir.Z);
			if (horizontal.Magnitude < 0.001) return direction;
			const pitch = math.clamp((math.max(0.12, tipHeight * floor * 0.82) - h) / length, -1, 1);
			const goal = horizontal.Unit.mul(math.sqrt(1 - pitch * pitch)).add(Vector3.yAxis.mul(pitch));
			return direction.Lerp(chest.VectorToObjectSpace(goal), low).Unit;
		};
		const limit = l.upper.add(l.lower).Magnitude - 0.008 * scale;
		const folded = r.upper.add(CFrame.Angles(2.65, 0, 0).VectorToWorldSpace(r.lower)).Magnitude;
		const extended = r.upper.add(r.lower).Magnitude;
		for (let k = 0; k < 4 && hold > 0; k++) {
			const front = rear.add(aim(rear).mul(span)).sub(l.base);
			if (front.Magnitude <= limit) break;
			rear = rear.sub(front.Unit.mul((front.Magnitude - limit) * hold));
			const delta = rear.sub(r.base);
			if (delta.Magnitude > 0.001) rear = r.base.add(delta.Unit.mul(math.clamp(delta.Magnitude, folded, extended)));
		}
		placeHand(q, 0, rear, 1, track(2));
		const hand = q[3].mul(q[4]);
		const grip = r.base.add(q[3].VectorToWorldSpace(r.upper)).add(hand.VectorToWorldSpace(r.lower));
		const axis = aim(grip);
		const normal = rotation.LookVector.Cross(axis);
		const bladePose = normal.Magnitude > 0.0001
			? CFrame.fromAxisAngle(normal.Unit, math.atan2(normal.Magnitude, rotation.LookVector.Dot(axis))).mul(rotation)
			: rotation;
		q[j] = hand.Inverse().mul(bladePose);
		// The free-hand track already contains the partial release. Only close
		// the remaining distance when the fingers are about to lock.
		const lock = smooth((hold - 0.7) / 0.3);
		placeHand(q, 1, left.Lerp(grip.add(axis.mul(span)), lock), 1, track(3));
	};

	const chain = ["Root", "Waist"].map((name) => joints.get(name));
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
	let supportZ = 0;
	const ground = (q: CFrame[], root: BasePart, y: number) => {
		supportZ = 0;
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
			if (i === 1) supportZ = pose.Z;
			low = math.min(low, pose.Y - foot.Size.Y / 2);
		}
		return low === math.huge ? y : -humanoid.HipHeight - root.Size.Y / 2 - low;
	};
	let blade: CFrame | undefined;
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
			const contact = stroke.startFrame + stroke.contacts[0] * SPEAR_BASIC_FPS;
			const fps = p.ultimate ? CLIP_FPS : SPEAR_BASIC_FPS;
			let frame = p.frame + dt * fps * p.rate;
			if (p.rate !== 1 && frame >= contact) {
				frame = contact + (frame - contact) / p.rate;
				p.rate = 1;
			}
			// The server measures contact from the request. A lingering sweep
			// freeze must not leave the spear wound up when the thrust hits.
			if (p.n === 3 && p.thrustStart !== undefined && frame < contact) {
				const remaining = stroke.contacts[0] - (os.clock() - p.thrustStart);
				// Allow one render tick for the joint transforms to reach the rig.
				frame = math.max(frame, contact - math.max(0, remaining * SPEAR_BASIC_FPS - 0.6) * p.rate);
				if (frame >= contact) p.rate = 1;
			}
			const stop = stroke.startFrame + stroke.cooldown * SPEAR_BASIC_FPS + (p.n === SPEAR_STROKES.size() ? 0 : TAIL);
			if (frame >= stop) p.held = (frame - stop) / fps;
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

		const pose = sample(p);
		const { turns, offset, poseFrame } = pose;
		const tall = model.FindFirstChildOfClass("Humanoid")?.FindFirstChild("BodyHeightScale");
		const scale = model.GetScale() * (tall?.IsA("NumberValue") ? tall.Value : 1);
		const f = poseFrame;
		const jump = smooth((f - 82) / 2) * smooth((95 - f) / 2);
		let y = offset.Y * scale;
		if (!p.ultimate) y += 1.43 * scale * smooth((f - 82) / 6) * smooth((95 - f) / 7);
		if (!p.ultimate && jump < 1) y += (ground(turns, root, y) - y) * (1 - jump);
		if (!p.ultimate) flourish(pose, root, y);
		blade = turns[CLIP_JOINTS.size()];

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
				// The in-place clip recenters the feet each frame. Anchor the left
				// foot through the lunge so the pelvis travels instead of the sole.
				const plant = p.ultimate ? 0 : gate * smooth((f - 47) / 4) * smooth((65 - f) / 4);
				const z = offset.Z * keep * scale;
				const shift = new Vector3(offset.X * keep * scale, y * gate, z + (-0.16 * scale - supportZ - z) * plant);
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
				const contact = stroke.startFrame + stroke.contacts[0] * SPEAR_BASIC_FPS;
				p.n = n;
				if (n === 3) p.thrustStart = os.clock();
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
