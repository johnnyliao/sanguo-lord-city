import { CHARGE_FULL, CHARGE_POSE } from "shared/spearCombo";
import { chargeGlow } from "./swordChargeGlow";
import { chargeHeld } from "./spearCharge";
// Plays the five-cut sword combo: slices of one keyframed loop (swordClip.ts) on the lord's own joints, the sword rigid in the right
// fist. Same write and restore scheme as spearClipPose.ts; the blade weld is turned to the clip's grip and put back when let go.
import { WAVE_FIRST } from "shared/swordFan";
import { WAVE_FRAMES } from "./swordWaveClip";
import { SWORD_CONTACT_TIME, SWORD_COOLDOWN, SWORD_STROKES, type SwordStroke } from "shared/swordCombo";
import { CLIP_BLADE, CLIP_EDGE, CLIP_FRAMES, CLIP_JOINTS } from "./swordClip";
import type { BladeTrace } from "./bladePose";
import { getTimeScale } from "./fx";

const RunService = game.GetService("RunService");

/** Rows the clip runs past `ready` when no cut follows, then the seconds it takes back to the carry pose. */
const TAIL = 2;
const EASE_OUT = 0.25;
/** Blend into a first cut, and into a chained one that does not start where the shown pose is. */
const BLEND_IN = 0.08;
const BLEND_CHAIN = 0.05;
const DRAW_ROW = 19;
// Local joint transforms from SwordCharge_R15_edited.rbxmx. Lower the pelvis and level both feet for the planted stance.
const CHARGE_DROP = 0.4759664;
const chargePose = new Map<string, CFrame>([
	["Waist", new CFrame(0, 0, 0, 0.814538176, -0.131294227, 0.565056975, -0.225242673, 0.826051304, 0.516628475, -0.534596388, -0.548088559, 0.64327726)],
	["Neck", new CFrame(0, 0, 0, 0.788643051, -0.00088598, -0.614850676, -0.081014534, 0.991130508, -0.105342116, 0.609490594, 0.132889169, 0.78157641)],
	["RightShoulder", new CFrame(0, 0, 0, 0.821131008, -0.570549851, -0.014721964, 0.274254937, 0.417064308, -0.866511161, 0.500527819, 0.707481612, 0.498940549)],
	["RightElbow", new CFrame(0, 0, 0, 0.804921681, 0.432726858, 0.40601546, 0.222075709, 0.414828722, -0.88238286, -0.550257636, 0.800415266, 0.237806509)],
	["RightWrist", new CFrame(0, 0, 0, 0.93532571, 0.159548599, 0.315768997, -0.0930511, 0.972054275, -0.215527214, -0.341331669, 0.172205492, 0.924033528)],
	["LeftShoulder", new CFrame(0, 0, 0, 0.721951012, 0.504751279, 0.473299992, -0.521043231, 0.846652439, -0.108136941, -0.455302853, -0.168540183, 0.874238823)],
	["LeftElbow", new CFrame(0, 0, 0, 0.873218582, -0.376881498, 0.308949259, 0.487152558, 0.692115724, -0.532595728, -0.013103164, 0.615577908, 0.787967097)],
	["LeftWrist", new CFrame(0, 0, 0, 0.947689169, -0.19707345, 0.251092201, 0.268987556, 0.916584195, -0.295836287, -0.171845665, 0.347901523, 0.92164722)],
	["RightHip", new CFrame(0, 0, 0, 0.733045518, -0.659825027, -0.165151432, 0.239960879, 0.478066444, -0.844908953, 0.636445522, 0.579726934, 0.508776784)],
	["RightKnee", new CFrame(0, 0, 0, 0.986877471, 0.154417319, 0.047203277, -0.092499473, 0.301029465, 0.949118069, 0.13235069, -0.941029518, 0.311362718)],
	["LeftHip", new CFrame(0, 0, 0, 0.686266289, 0.72495917, 0.058930316, -0.648688202, 0.646683116, -0.401253741, -0.329001819, 0.237139515, 0.914069283)],
	["RightAnkle", new CFrame(0, 0, 0, 0.97374773, 0.127732053, 0.188415319, -0.0721390918, 0.958220363, -0.276783586, -0.215897262, 0.255925119, 0.942279577)],
	["LeftAnkle", new CFrame(0, 0, 0, 0.719288647, -0.671235383, -0.179071888, 0.570287347, 0.717712283, -0.399576157, 0.396731764, 0.185288146, 0.899039567)],
]);
/** Rows before and after the contact in which the smear follows the blade. */
const SMEAR_ROWS = 4;
const RUN_SPEED = 2; // studs/s above which the legs belong to the run animation
/** How fast the legs pass between the clip and the run animation (share per second). */
const GATE_RATE = 10;
/** Most the waist takes over of the clip's hip turn while running (degrees). */
const WAIST_YAW = 75;

const FIRST_LEG = CLIP_JOINTS.indexOf("RightHip");
const HIP_YAW = 3 + CLIP_JOINTS.size() * 4;
const GRIP = HIP_YAW + 2;
const rows = new Map<number, CFrame[]>();

// V7 is continuous across the three releases. Keep its final pose instead of looping.
const waveStart = CLIP_FRAMES.size();
const waveCut = (start: number, contact: number, ready: number): SwordStroke => ({
	start: waveStart + start, contact: waveStart + contact, ready: waveStart + ready,
	contactTime: SWORD_CONTACT_TIME, cooldown: SWORD_COOLDOWN,
});
const waveCuts = [waveCut(23, 31, 57), waveCut(57, 71, 103), waveCut(103, 119, 147)];
const strokeFor = (n: number) => n >= WAVE_FIRST ? waveCuts[n - WAVE_FIRST] : SWORD_STROKES[n - 1];
const frameAt = (i: number) => i >= waveStart ? WAVE_FRAMES[i - waveStart] : CLIP_FRAMES[i];

function quat(row: number[], at: number): CFrame {
	return new CFrame(0, 0, 0, row[at], row[at + 1], row[at + 2], row[at + 3]);
}

function rowAt(i: number): CFrame[] {
	let made = rows.get(i);
	if (made === undefined) {
		const row = frameAt(i);
		made = CLIP_JOINTS.map((_, j) => quat(row, 3 + j * 4));
		if (i >= waveStart) made.push(quat(row, GRIP + 9));
		rows.set(i, made);
	}
	return made;
}

/** The two rows around a row of the loop, and how far between them. */
function around(row: number): [number, number, number] {
	if (row >= waveStart) {
		const lastRow = waveStart + WAVE_FRAMES.size() - 1;
		const i = math.min(math.floor(row), lastRow);
		return [i, math.min(i + 1, lastRow), row - i];
	}
	const n = CLIP_FRAMES.size();
	const f = ((row % n) + n) % n;
	const i = math.min(math.floor(f), n - 1);
	return [i, (i + 1) % n, f - i];
}

function vectorAt(row: number, at: number): Vector3 {
	const [i, j, t] = around(row);
	const [p, q] = [frameAt(i), frameAt(j)];
	return new Vector3(p[at], p[at + 1], p[at + 2]).Lerp(new Vector3(q[at], q[at + 1], q[at + 2]), t);
}

/** Radians to add to the pelvis so that a running lord's waist never takes more than WAIST_YAW of the clip's hip turn. */
function excessYaw(row: number, gate: number): number {
	const [i, j, t] = around(row);
	const [a, b] = [frameAt(i)[HIP_YAW], frameAt(j)[HIP_YAW]];
	// The column is not wrapped and may turn over at the loop's end: the short way between the two rows.
	const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;
	const yaw = wrap(a + wrap(b - a) * t);
	// Fades out towards straight back, or a spin would jump from one limit to the other.
	const limited = math.clamp(yaw, -WAIST_YAW, WAIST_YAW) * math.clamp((180 - math.abs(yaw)) / 30, 0, 1);
	return math.rad((limited - yaw) * (1 - gate));
}

/** Clip row of a stroke `time` seconds after it started; past the cooldown the clip runs on at the same pace. */
function rowOf(s: SwordStroke, time: number): number {
	const row = time <= s.contactTime
		? s.start + ((s.contact - s.start) * time) / s.contactTime
		: s.contact + ((s.ready - s.contact) * (time - s.contactTime)) / (s.cooldown - s.contactTime);
	return s.start >= waveStart ? row : row % waveStart;
}

function timeOf(s: SwordStroke, row: number): number {
	return row <= s.contact
		? (s.contactTime * (row - s.start)) / (s.contact - s.start)
		: s.contactTime + ((s.cooldown - s.contactTime) * (row - s.contact)) / (s.ready - s.contact);
}

function smooth(t: number): number {
	const c = math.clamp(t, 0, 1);
	return c * c * (3 - 2 * c);
}

type Joint = Motor6D | AnimationConstraint;

/** What was on screen last frame, to blend from. */
interface Shown {
	joints: (CFrame | undefined)[];
	/** C0 of the blade weld. */
	weld: CFrame | undefined;
}

interface Playing {
	charging: boolean;
	n: number;
	id: number;
	/** Seconds of the swing's own clock since the stroke started. */
	time: number;
	last: number;
	blend: number;
	from: Shown | undefined;
	/** Set once the joints have been written for this stroke. */
	drawn: boolean;
}

export interface SwordClipPose {
	/** Basic cut, charge stance, or V7 wave cut. */
	play(n: number): void;
	/** The blade's path through the cut `play` just started. */
	trace(): BladeTrace | undefined;
	/** Lets go at once: joints and blade weld are restored before this returns. */
	stop(): void;
	active(): boolean;
	destroy(): void;
}

/** `clock` is the swing's own time, so that a hit stop holds the clip. */
export function createSwordClipPose(model: Model, weld: Weld, blade: BasePart, clock?: { time: number }): SwordClipPose {
	const joints = new Map<string, Joint>();
	for (const d of model.GetDescendants()) {
		if (d.IsA("AnimationConstraint")) joints.set(d.Name, d);
		else if (d.IsA("Motor6D") && !joints.get(d.Name)?.IsA("AnimationConstraint")) joints.set(d.Name, d);
	}
	const humanoid = model.FindFirstChildOfClass("Humanoid");
	const fish = blade.Parent?.FindFirstChild("SaltedFish");

	/**
	 * The C0 that lays the sword's own BladeDir / EdgeDir along the clip's in the right hand (Part0, C0 on the hand, C1 on the
	 * blade: blade in hand = C0 * C1^-1). The grip point stays where it was.
	 */
	const gripFor = (home: CFrame, pivot?: CFrame): CFrame => {
		if (weld.Part0?.Name !== "RightHand") return home;
		const named = (name: string, other: Vector3) => {
			const value = blade.GetAttribute(name);
			return typeIs(value, "Vector3") ? value : other;
		};
		const frame = (axis: Vector3, edge: Vector3) => {
			const a = axis.Unit;
			return CFrame.fromMatrix(Vector3.zero, a, edge.sub(a.mul(edge.Dot(a))).Unit);
		};
		const own = frame(named("BladeDir", Vector3.yAxis), named("EdgeDir", Vector3.xAxis));
		const want = pivot ? frame(pivot.UpVector, pivot.RightVector) : frame(new Vector3(...CLIP_BLADE), new Vector3(...CLIP_EDGE));
		return new CFrame(home.Position).mul(want.mul(own.Inverse())).mul(weld.C1.Rotation);
	};

	let playing: Playing | undefined;
	let shown: Shown = { joints: [], weld: undefined };
	let gate = 1;
	let count = 0;
	/** The weld's own C0, kept while it is turned. */
	let homeC0: CFrame | undefined;
	let saved: [Joint, CFrame][] = [];

	const restore = (): void => {
		for (let i = saved.size() - 1; i >= 0; i--) saved[i][0].Transform = saved[i][1];
		saved = [];
	};

	let glow: ReturnType<typeof chargeGlow>;
	const letGo = (): void => {
		glow?.stop();
		glow = undefined;
		if (playing === undefined) return;
		playing = undefined;
		shown = { joints: [], weld: undefined };
		restore();
		if (homeC0 !== undefined) weld.C0 = homeC0;
		homeC0 = undefined;
		fish?.SetAttribute("Swinging", undefined);
	};

	const scaleNow = (): number => {
		const tall = humanoid?.FindFirstChild("BodyHeightScale");
		return model.GetScale() * (tall?.IsA("NumberValue") ? tall.Value : 1);
	};

	const running = (root: BasePart): boolean => {
		const velocity = root.AssemblyLinearVelocity;
		return new Vector3(velocity.X, 0, velocity.Z).Magnitude > RUN_SPEED;
	};

	const before = RunService.PreAnimation.Connect(restore);
	const died = humanoid?.Died.Connect(letGo);
	// PreSimulation runs after the Animator has written this frame's Transforms; they are restored again in PreAnimation.
	const after = RunService.PreSimulation.Connect((dt) => {
		const p = playing;
		if (p === undefined) return;
		restore();
		const root = model.FindFirstChild("HumanoidRootPart");
		if (!root?.IsA("BasePart") || !weld.IsDescendantOf(model) || (humanoid !== undefined && humanoid.Health <= 0)) {
			letGo();
			return;
		}
		if (clock !== undefined) {
			p.time += math.max(clock.time - p.last, 0);
			p.last = clock.time;
		} else p.time += dt * getTimeScale();

		const stroke = strokeFor(p.n);
		if (p.charging && !chargeHeld(model, p.time)) {
			letGo();
			return;
		}
		if (p.charging) glow?.step(p.time, p.time >= CHARGE_FULL);
		const held = p.charging ? 0 : p.time - timeOf(stroke, stroke.ready + TAIL);
		const weight = held > 0 ? 1 - smooth(held / EASE_OUT) : 1;
		if (weight <= 0) {
			letGo();
			return;
		}
		gate += math.clamp((running(root) ? 0 : 1) - gate, -dt * GATE_RATE, dt * GATE_RATE);

		const row = p.charging ? DRAW_ROW : rowOf(stroke, math.min(p.time, timeOf(stroke, stroke.ready + TAIL)));
		const [i, k, t] = around(row);
		const ahead = rowAt(k);
		const turns = rowAt(i).map((a, j) => a.Lerp(ahead[j], t));
		const offset = vectorAt(row, 0);
		const scale = scaleNow();
		// Running, the legs and the hips stay with the run animation: the clip's turn of the pelvis goes into the waist instead.
		const pelvis = turns[0];
		const hips = new CFrame().Lerp(pelvis, gate);
		const excess = CFrame.Angles(0, excessYaw(row, gate), 0);
		const keep = 0.35 + 0.65 * gate;
		// Release from the held pose. Lead with the torso, then unfold the sword arm.
		// Keep the wide stance through contact and settle into the clip before cut two.
		const release = p.n === WAVE_FIRST && p.from !== undefined;
		const b = p.blend > 0 ? smooth(p.time / p.blend) : 1;
		const armBlend = release ? smooth((p.time - 0.01) / 0.09) : b;
		const stepBlend = release ? smooth(p.time / 0.19) : b;
		for (let j = 0; j < CLIP_JOINTS.size(); j++) {
			const name = CLIP_JOINTS[j];
			const joint = joints.get(name);
			if (joint === undefined) continue;
			const live = joint.Transform;
			let goal = p.charging ? (chargePose.get(name) ?? turns[j]) : turns[j];
			let share = weight;
			if (name === "Root") {
				const height = p.charging ? offset.Y - CHARGE_DROP : offset.Y;
				const shift = new Vector3(offset.X * keep, height * gate, offset.Z * keep).mul(scale);
				goal = new CFrame(shift).mul(hips).mul(new CFrame().Lerp(live, 1 - gate));
			} else if (name === "Waist") {
				goal = hips.Inverse().mul(excess).mul(pelvis).mul(goal);
			} else if (j >= FIRST_LEG) {
				share *= gate;
			}
			const blend = j >= FIRST_LEG ? stepBlend : j >= 3 ? armBlend : b;
			if (blend < 1) goal = (p.from?.joints[j] ?? live).Lerp(goal, blend);
			const value = live.Lerp(goal, share);
			shown.joints[j] = value;
			saved.push([joint, live]);
			joint.Transform = value;
		}

		const home = homeC0;
		if (home !== undefined) {
			let goal = gripFor(home, turns[CLIP_JOINTS.size()]);
			if (armBlend < 1) goal = (p.from?.weld ?? home).Lerp(goal, armBlend);
			weld.C0 = home.Lerp(goal, weight);
			shown.weld = weld.C0;
		}
		p.drawn = true;
	});

	return {
		play(n) {
			const charging = n === CHARGE_POSE;
			if (charging) n = 2;
			const stroke = strokeFor(n);
			const root = model.FindFirstChild("HumanoidRootPart");
			if (stroke === undefined || !root?.IsA("BasePart") || (humanoid !== undefined && humanoid.Health <= 0)) return;
			const p = playing;
			let blend = BLEND_IN;
			let from: Shown | undefined;
			if (p !== undefined && p.drawn) {
				const last = strokeFor(p.n);
				const easing = !p.charging && p.time > timeOf(last, last.ready + TAIL);
				const size = CLIP_FRAMES.size();
				const row = p.charging ? DRAW_ROW : rowOf(last, math.min(p.time, timeOf(last, last.ready + TAIL)));
				const ahead = (((stroke.start - row) % size) + size) % size;
				// The clip simply goes on when the new cut starts where the old one is.
				if (charging || p.charging || easing || (p.n >= WAVE_FIRST) !== (n >= WAVE_FIRST) || math.min(ahead, size - ahead) > 0.5) {
					blend = easing ? BLEND_IN : BLEND_CHAIN;
					from = { joints: [...shown.joints], weld: shown.weld };
				} else blend = 0;
			}
			if (p === undefined) {
				gate = running(root) ? 0 : 1;
				homeC0 = weld.C0;
			}
			glow?.stop();
			glow = charging ? chargeGlow(blade, weld.C1.Position) : undefined;
			if (charging) blend = 0.16;
			else if (p?.charging) blend = n === WAVE_FIRST ? 0.09 : 0.075;
			playing = { charging, n, id: ++count, time: 0, last: clock?.time ?? 0, blend, from, drawn: false };
			fish?.SetAttribute("Swinging", true);
		},
		trace() {
			const p = playing;
			const root = model.FindFirstChild("HumanoidRootPart");
			if (p === undefined || p.charging || !root?.IsA("BasePart")) return undefined;
			const stroke = strokeFor(p.n);
			const id = p.id;
			const scale = scaleNow();
			const line = (time: number): [Vector3, Vector3, Vector3] => {
				const row = rowOf(stroke, time);
				const turn = CFrame.Angles(0, excessYaw(row, gate), 0);
				return [
					turn.VectorToWorldSpace(vectorAt(row, GRIP).mul(scale)),
					turn.VectorToWorldSpace(vectorAt(row, GRIP + 3).Unit),
					turn.VectorToWorldSpace(vectorAt(row, GRIP + 6).Unit),
				];
			};
			return {
				from: timeOf(stroke, stroke.contact - (p.n === WAVE_FIRST ? 2 : SMEAR_ROWS)),
				to: timeOf(stroke, stroke.contact + SMEAR_ROWS),
				line,
				// Read after the frame's joints have moved the parts: where the fist really is.
				drawn: () => {
					const now = playing;
					const hand = weld.Part0;
					if (now === undefined || now.id !== id || !now.drawn || hand === undefined) return undefined;
					const grip = root.CFrame.PointToObjectSpace(hand.CFrame.mul(weld.C0).Position);
					return { time: now.time, shift: grip.sub(line(now.time)[0]) };
				},
			};
		},
		stop() {
			letGo();
		},
		active() {
			return playing !== undefined;
		},
		destroy() {
			before.Disconnect();
			after.Disconnect();
			died?.Disconnect();
			letGo();
		},
	};
}
