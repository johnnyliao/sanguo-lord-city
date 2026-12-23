// Procedural body pose for a lord's spear thrust and fan sweep, on the lord's own R15 body (AnimationConstraint joints).
// The attack clip keeps running underneath; while the strike is active this layer is faded in over the clip's own joint
// Transforms (weight w), moves the waist / pelvis, places both hands by two-bone IK and keeps the feet planted by leg IK.
// The clock is the weapon's own (lordPunchAge via the caller), so hit stop freezes the body together with the weapon.
// Hand and body targets are in the root part's local frame at scale 1 (x right, y up, -z forward), multiplied by the model scale.
// Waist angles are degrees in CFrame.Angles order (negative x = lean forward; y yaw: positive = toward the character's left).
// Spear: the weapon sits in the right hand's grip (weaponPose), so the left hand is placed on that shaft: right grip point plus the
// shaft direction weaponPose uses at the same clock. Feet: locked where they stood when the strike began; the front (left) foot
// makes one explicit step forward (lift, land, lock) and one step back.
import { TICK_RATE, type LordWeapon } from "shared/net";
import { findJoint, findLeg, placeElbow, solveLeg, type Leg } from "./warlordRig";
import { driveWeapon, releaseWeapon } from "./weaponPose";

const RunService = game.GetService("RunService");

interface Pose {
	waist: Vector3;
	/** Pelvis offset (negative z = forward). */
	shift: Vector3;
	/** Right grip point. */
	right: Vector3;
	/** Left hand (fan only; the spear's left hand is derived from the shaft). */
	left: Vector3;
	/** Fan only: the left arm is driven by these joint angles (degrees), blended continuously, instead of IK. */
	lShoulder: Vector3;
	lElbow: Vector3;
}

interface Key {
	/** Strike tick (1/60 s) the pose is reached at. */
	tick: number;
	pose: Pose;
}

interface Strike {
	keys: Key[];
	/** Tick at which the strike (and the weapon's own clock) ends. */
	end: number;
	blendIn: number;
	blendOut: number;
	/** Spear only: the left hand grips the shaft this far ahead of the right grip (studs at scale 1). */
	spacing: number | undefined;
	/** Front foot step distance (studs at scale 1) and its 0..1 progress keys (tick, k). */
	stepDistance: number;
	steps: [number, number][];
	/** Pelvis offset progress 0..1 by tick (undefined = always 1). */
	shiftSteps: [number, number][] | undefined;
}

const SPEAR_TICKS = 22;
const STEP_LIFT = 0.3;

function pose(waist: Vector3, shift: Vector3, right: Vector3, left: Vector3, lShoulder = Vector3.zero, lElbow = Vector3.zero): Pose {
	return { waist, shift, right, left, lShoulder, lElbow };
}

const SPEAR_SHIFT = new Vector3(0, -0.25, -0.6);
const SPEAR_SIDE = pose(new Vector3(3, -60, 0), Vector3.zero, new Vector3(1.0, -0.05, -0.2), Vector3.zero);
const SPEAR_DRAW = pose(new Vector3(3, -60, 0), Vector3.zero, new Vector3(1.0, -0.05, 0.15), Vector3.zero);
const SPEAR_THRUST = pose(new Vector3(-8, -60, 0), SPEAR_SHIFT, new Vector3(1.0, -0.05, -1.05), Vector3.zero);
const SPEAR_BACK = pose(new Vector3(-5, -50, 0), SPEAR_SHIFT, new Vector3(1.3, -0.05, -0.25), Vector3.zero);
const SPEAR_BACK2 = pose(new Vector3(-5, -50, 0), SPEAR_SHIFT, new Vector3(1.3, -0.05, -0.75), Vector3.zero);
const SPEAR_REST = pose(Vector3.zero, SPEAR_SHIFT, new Vector3(1.0, -0.2, -0.9), Vector3.zero);

/**
 * Spear, held low and level in a side-on stance (torso turned right 60 degrees, right hand at the hip, left hand ahead and nearer the midline):
 * the hands reach the shaft position by tick 3, drift back 0.35u until tick 8, burst forward 1.2u in ticks 8..10 (the impact, same as the weapon's),
 * hold to 13, draw back 0.8u horizontally to 17 (right of the face), the left hand lets go at 17 and is back at the left hip by 21,
 * the shaft stands up on the right side by 20, and the right hand eases back to the idle grip in the last 3 ticks.
 */
const SPEAR: Strike = {
	keys: [
		{ tick: 0, pose: SPEAR_SIDE },
		{ tick: 3, pose: SPEAR_SIDE },
		{ tick: 8, pose: SPEAR_DRAW },
		{ tick: 10, pose: SPEAR_THRUST },
		{ tick: 13, pose: SPEAR_THRUST },
		{ tick: 17, pose: SPEAR_BACK },
		{ tick: 19, pose: SPEAR_BACK2 },
		{ tick: SPEAR_TICKS, pose: SPEAR_REST },
	],
	end: SPEAR_TICKS,
	blendIn: 3,
	blendOut: 5,
	spacing: 1.1,
	stepDistance: 1.2,
	steps: [[0, 0], [5, 0], [10, 1], [17, 1], [21, 0], [22, 0]],
	shiftSteps: undefined,
};

const FAN_SHIFT = new Vector3(0, -0.3, -0.8);
const FAN_WIND = pose(new Vector3(6, -30, -4), FAN_SHIFT, new Vector3(1.2, 1.2, 0.2), new Vector3(-0.75, 0.4, -0.5), Vector3.zero, Vector3.zero);
const FAN_RELEASE = pose(new Vector3(-10, -5, 2), FAN_SHIFT, new Vector3(1.2, 0.55, -1.2), new Vector3(-0.8, 0.2, -0.6));
const FAN_MID = pose(new Vector3(-10, 22, 3), FAN_SHIFT, new Vector3(0.4, 0.3, -1.8), new Vector3(-0.9, 0.25, -0.1));
const FAN_FOLLOW = pose(new Vector3(-11, 60, 5), FAN_SHIFT, new Vector3(-1.5, 0.2, -2.2), new Vector3(-1.0, 0.3, 0.3));

/**
 * Fan: right hand over the shoulder (tick 3), release (tick 4, same as the gust) at the middle of the sweep arc, follow-through across
 * the body (tick 9), settle by tick 19. Wind-up, release and pelvis move are spread so no joint travels far in one tick.
 */
const FAN: Strike = {
	keys: [
		{ tick: 0, pose: FAN_WIND },
		{ tick: 2.5, pose: FAN_WIND },
		{ tick: 4, pose: FAN_RELEASE },
		{ tick: 6, pose: FAN_MID },
		{ tick: 10, pose: FAN_FOLLOW },
		{ tick: 19, pose: FAN_FOLLOW },
	],
	end: 19,
	blendIn: 2,
	blendOut: 9,
	spacing: undefined,
	stepDistance: 1.4,
	steps: [[0, 0], [2, 0], [5, 1], [14, 1], [18, 0], [19, 0]],
	shiftSteps: [[0, 0], [2, 0], [6, 1], [19, 1]],
};

function strikeOf(kind: LordWeapon): Strike | undefined {
	if (kind === "spear") return SPEAR;
	if (kind === "fan") return FAN;
	return undefined;
}

function smooth(t: number): number {
	const c = math.clamp(t, 0, 1);
	return c * c * (3 - 2 * c);
}

/**
 * Spear shaft direction in root space (-z forward): idle (nearly upright) to level in 3 ticks, level (tip up 6 degrees, 9 degrees to the right of
 * forward) until tick 16, then upright by tick 20. On the way up the tip first goes out to the right (x never below 0.16 while it rises), so the
 * shaft turns over in a plane on the right side of the body and never crosses in front of the face.
 */
function spearAxis(tick: number): Vector3 {
	const mix = (u: number): number => 0.5 * math.clamp(u, 0, 1) + 0.5 * smooth(u);
	const ret = mix((tick - 16) / 4);
	const level = mix(tick / 4) * (1 - ret);
	const rest = new Vector3(0, 0.985, -0.174).Unit;
	const flat = new Vector3(0.16, 0.1, -1).Unit;
	const v = rest.Lerp(flat, level).add(new Vector3(0.3 * math.sin(math.pi * ret), 0, 0));
	return v.Magnitude > 0.001 ? v.Unit : rest;
}

/**
 * Fan right hand: an arc around the right shoulder (angle phi from straight right, turning through the front to the left). The per-tick travel at the
 * nominal radius 1.7u is 1.65, 1.45, 1.0, 0.65, 0.35, 0.15 for ticks 4..10 (strictly falling, stops at 10). The radius is cut to 0.8 of the arm length
 * so every point is reachable (no IK clamp), and the height follows an absolute table (low at the wind-up so the fan stays under the chin, chest high in the sweep).
 */
const FAN_PHI: [number, number][] = [[0, -0.2], [2.5, -0.2], [4, -0.55], [5, 0.42], [6, 1.273], [7, 1.861], [8, 2.243], [9, 2.449], [10, 2.537]];
const FAN_Y: [number, number][] = [[0, -0.05], [2.5, -0.05], [4, 0.15], [5, 0.4], [6, 0.4], [7, 0.45], [8, 0.55], [9, 0.55], [10, 0.55]];

function tableAt(tbl: [number, number][], tick: number): number {
	const last = tbl[tbl.size() - 1];
	if (tick >= last[0]) return last[1];
	for (let i = 1; i < tbl.size(); i++) {
		const b = tbl[i];
		if (tick <= b[0]) {
			const a = tbl[i - 1];
			return a[1] + (b[1] - a[1]) * ((tick - a[0]) / (b[0] - a[0]));
		}
	}
	return last[1];
}

/** Fan hand target (root space, scale 1) from the right shoulder `sh` (root space, scale 1) and the usable reach. */
function fanRight(tick: number, sh: Vector3, reach: number): Vector3 {
	const y = tableAt(FAN_Y, tick);
	const phi = tableAt(FAN_PHI, tick);
	const dy = y - sh.Y;
	const rh = math.sqrt(math.max(reach * reach - dy * dy, 0.25));
	// From tick 6 on the hand is 0.2u further to the left, clear of the face.
	return new Vector3(sh.X + rh * math.cos(phi) - 0.2 * math.clamp(tick - 5, 0, 1), y, sh.Z - rh * math.sin(phi));
}

/** Direction of the fan (grip toward the far edge) in root space: horizontal (5 degrees up), outward at the wind-up, turning with the sweep to the left. Not taken from the forearm, so the fan never stands up. */
const FAN_BLADE: [number, Vector3][] = [
	[0, new Vector3(1, 0.09, 0.1)],
	[2.5, new Vector3(1, 0.09, 0.1)],
	[4, new Vector3(0.9, 0.09, -0.4)],
	[6, new Vector3(0.2, 0.09, -1)],
	[8, new Vector3(-0.5, 0.09, -0.9)],
	[10, new Vector3(-0.9, 0.09, -0.5)],
];

function fanBlade(tick: number): Vector3 {
	const last = FAN_BLADE[FAN_BLADE.size() - 1];
	if (tick >= last[0]) return last[1].Unit;
	for (let i = 1; i < FAN_BLADE.size(); i++) {
		const b = FAN_BLADE[i];
		if (tick <= b[0]) {
			const a = FAN_BLADE[i - 1];
			return a[1].Lerp(b[1], (tick - a[0]) / (b[0] - a[0])).Unit;
		}
	}
	return last[1].Unit;
}

/**
 * Fan left hand, in the frame of the (turned) upper torso, as a direction from the left shoulder (unit; x right, y up, -z forward): down, a little out
 * and forward, i.e. at the lower left front of the torso; it opens a little further to the left during the sweep (ticks 4..10). The wrist sits at 0.8 of
 * the arm length from the shoulder (elbow bent about 110 degrees).
 */
const FAN_LEFT_A = new Vector3(-0.35, -0.85, -0.4).Unit;
const FAN_LEFT_B = new Vector3(-0.55, -0.78, -0.3).Unit;

/** The fan hand holds at the end of the sweep until this tick, then returns below the fan to the idle hand by the end. */
const FAN_HOLD_UNTIL = 12;

function lerpPose(a: Pose, b: Pose, s: number): Pose {
	return {
		waist: a.waist.Lerp(b.waist, s), shift: a.shift.Lerp(b.shift, s), right: a.right.Lerp(b.right, s), left: a.left.Lerp(b.left, s),
		lShoulder: a.lShoulder.Lerp(b.lShoulder, s), lElbow: a.lElbow.Lerp(b.lElbow, s),
	};
}

/** Pose at `tick`, eased between the surrounding keys. */
function poseAt(keys: Key[], tick: number, linear = 0): Pose {
	const last = keys[keys.size() - 1];
	if (tick >= last.tick) return last.pose;
	for (let i = 1; i < keys.size(); i++) {
		const b = keys[i];
		if (tick <= b.tick) {
			const a = keys[i - 1];
			const u = (tick - a.tick) / (b.tick - a.tick);
			return lerpPose(a.pose, b.pose, linear * math.clamp(u, 0, 1) + (1 - linear) * smooth(u));
		}
	}
	return last.pose;
}

function stepAt(steps: [number, number][], tick: number): number {
	const last = steps[steps.size() - 1];
	if (tick >= last[0]) return last[1];
	for (let i = 1; i < steps.size(); i++) {
		const b = steps[i];
		if (tick <= b[0]) {
			const a = steps[i - 1];
			return a[1] + (b[1] - a[1]) * smooth((tick - a[0]) / (b[0] - a[0]));
		}
	}
	return last[1];
}

function rot(v: Vector3): CFrame {
	return CFrame.Angles(math.rad(v.X), math.rad(v.Y), math.rad(v.Z));
}

/** Elbow poles in root space (u): down, outward and back; the left arm mirrors x. */
const POLE_RIGHT = new Vector3(0.8, -1.2, 0.6);
/** Roll of the spear grip about the shaft (degrees); 0 = palms face the body's midline. */
const GRIP_ROLL = 0;
/** Left arm pole of the fan, in the upper torso frame in arm lengths: down, out to the left, a little back (the elbow always points outward). */
const POLE_LEFT_FAN = new Vector3(-1.0, -0.8, 0.2);
const SWEEP_LOCAL = new Vector3(-1, 0, -0.3).Unit;
const TORSO_HALF = 0.5;

/** Hand rotation (root space) that grips a shaft: fingers (hand -Y) run along the shaft toward the tip, palms face the midline. */
function shaftHand(d: Vector3): CFrame {
	const side = new Vector3(1, 0, 0).sub(d.mul(d.X));
	const x = side.Magnitude > 0.05 ? side.Unit : new Vector3(0, 0, 1).Cross(d).Unit;
	const down = d.mul(-1);
	return CFrame.fromMatrix(Vector3.zero, x, down, x.Cross(down)).mul(CFrame.Angles(0, math.rad(GRIP_ROLL), 0));
}

/** Keeps a hand target out of the torso: at least half a torso plus 0.4u to the side unless it is 0.9u ahead (root space, studs). */
function keepOutside(point: Vector3, scale: number, side: number): Vector3 {
	const minX = (TORSO_HALF + 0.4) * scale;
	if (math.abs(point.X) >= minX || point.Z <= -0.9 * scale) return point;
	return new Vector3(side * minX, point.Y, point.Z);
}

function bezier(a: Vector3, b: Vector3, c: Vector3, d: Vector3, t: number): Vector3 {
	const u = 1 - t;
	return a.mul(u * u * u).add(b.mul(3 * u * u * t)).add(c.mul(3 * u * t * t)).add(d.mul(t * t * t));
}

interface ArmRig extends Leg {
	/** Shoulder-to-wrist length. */
	length: number;
	/** Point of the hand (hand-part space) that is put on the target: the grip attachment, or for the left hand the middle of wrist and grip. */
	ref: Vector3;
}

export interface LordBodyPose {
	/** True when `kind` is a spear or fan strike and the rig has every joint the pose needs (the caller then stops the attack clip). */
	canPlay(kind: LordWeapon): boolean;
	/** Starts the strike of `kind` (spear or fan); `age` returns the seconds into the punch, or a value past the end when it is over. The start pose is read now. */
	play(kind: LordWeapon, age: () => number): void;
	destroy(): void;
}

/** Drives the lord's own body joints during a spear or fan strike. Only used for lords without an outfit body. */
export function createLordBodyPose(model: Model): LordBodyPose {
	const root = model.FindFirstChild("HumanoidRootPart");
	const waist = findJoint(model, "Waist");
	const neck = findJoint(model, "Neck");
	const rootJoint = findJoint(model, "Root");
	const torso = waist?.Attachment1?.Parent;

	const findArm = (side: "Right" | "Left"): ArmRig | undefined => {
		const hip = findJoint(model, `${side}Shoulder`);
		const knee = findJoint(model, `${side}Elbow`);
		const ankle = findJoint(model, `${side}Wrist`);
		const foot = ankle?.Attachment1?.Parent;
		if (hip?.Attachment0 === undefined || hip.Attachment1 === undefined || knee?.Attachment0 === undefined || knee.Attachment1 === undefined
			|| ankle?.Attachment0 === undefined || ankle.Attachment1 === undefined || foot === undefined || !foot.IsA("BasePart")) return undefined;
		const upperToKnee = hip.Attachment1.CFrame.ToObjectSpace(knee.Attachment0.CFrame);
		const kneeToAnkle = knee.Attachment1.CFrame.ToObjectSpace(ankle.Attachment0.CFrame);
		const wristPos = ankle.Attachment1.Position;
		const gripAttachment = foot.FindFirstChild(`${side}GripAttachment`);
		const gripPos = gripAttachment !== undefined && gripAttachment.IsA("Attachment") ? gripAttachment.Position : wristPos;
		return {
			hip, knee, ankle, foot, upperToKnee, kneeToAnkle,
			length: upperToKnee.Position.Magnitude + kneeToAnkle.Position.Magnitude,
			ref: side === "Right" ? gripPos : wristPos.add(gripPos).mul(0.5),
		};
	};
	const rightArm = findArm("Right");
	const leftArm = findArm("Left");
	const legs: { leg: Leg; front: boolean }[] = [];
	for (const side of ["Right", "Left"] as const) {
		const leg = findLeg(model, side);
		if (leg !== undefined) legs.push({ leg, front: side === "Left" });
	}

	// Forward kinematics from the root through the joint Transforms (part CFrames lag one physics step).
	const drivers = new Map<Instance, AnimationConstraint>();
	for (const d of model.GetDescendants()) {
		if (d.IsA("AnimationConstraint") && d.Attachment1?.Parent !== undefined) drivers.set(d.Attachment1.Parent, d);
	}
	const world = (item: Instance, depth = 0): CFrame => {
		const joint = drivers.get(item);
		if (joint?.Attachment0 !== undefined && joint.Attachment1 !== undefined && depth <= 14) {
			return world(joint.Attachment0, depth + 1).mul(joint.Transform).mul(joint.Attachment1.CFrame.Inverse());
		}
		if (item.Parent !== undefined && depth <= 14) {
			if (item.IsA("Bone")) return world(item.Parent, depth + 1).mul(item.CFrame).mul(item.Transform);
			if (item.IsA("Attachment")) return world(item.Parent, depth + 1).mul(item.CFrame);
		}
		return item.IsA("BasePart") ? item.CFrame : (root as BasePart).CFrame;
	};

	let strike: Strike | undefined;
	let age: (() => number) | undefined;
	let feetLock: CFrame[] | undefined;
	/** Hands (grip points, root space) and their root-space rotations as the clip had them on the first frame. */
	let startRef: Vector3[] = [];
	let startRot: CFrame[] = [];
	/** Fan: the weapon part, its pose relative to the right hand, its blade (toward the feathers) and face-normal axes in part space. */
	let fan: { rel: CFrame; normal: Vector3 } | undefined;
	/** Fan right-hand rotation (root space) and clock of the previous frame, for the turn-rate limit. */
	let prevHand: CFrame | undefined;
	let prevTick = 0;
	/** Root-space hand targets and clock of the previous frame, for the per-tick travel cap. */
	let limitPrev: (Vector3 | undefined)[] = [];
	let limitTick = 0;
	let saved: [AnimationConstraint, CFrame][] = [];
	const restore = (): void => {
		for (let i = saved.size() - 1; i >= 0; i--) saved[i][0].Transform = saved[i][1];
		saved = [];
	};
	/** Moves a joint's Transform toward `value` by weight w, remembering the clip's Transform for the next restore. */
	const set = (joint: AnimationConstraint | undefined, value: CFrame, w: number): void => {
		if (joint === undefined) return;
		saved.push([joint, joint.Transform]);
		joint.Transform = joint.Transform.Lerp(value, w);
	};

	const rootPart = root !== undefined && root.IsA("BasePart") ? root : undefined;
	const complete = rootPart !== undefined && waist !== undefined && torso !== undefined && rightArm !== undefined && leftArm !== undefined;

	/** Reads the pre-strike pose (idle / run joints): feet and both hands in root space. Called when the strike starts, before its first frame. */
	const capture = (): void => {
		if (rootPart === undefined || rightArm === undefined || leftArm === undefined) return;
		restore();
		const rootCF = rootPart.CFrame;
		feetLock = [];
		for (const { leg } of legs) feetLock.push(rootCF.ToObjectSpace(world(leg.foot)));
		startRef = [];
		startRot = [];
		for (const arm of [rightArm, leftArm]) {
			const hand = world(arm.foot);
			startRef.push(rootCF.PointToObjectSpace(hand.PointToWorldSpace(arm.ref)));
			startRot.push(rootCF.Rotation.Inverse().mul(hand).Rotation);
		}
		fan = undefined;
		const weapon = model.FindFirstChild("Weapon");
		if (strike !== undefined && strike.spacing === undefined && weapon !== undefined) {
			for (const d of weapon.GetDescendants()) {
				if (!d.IsA("Attachment") || d.Name !== "RightGrip" || d.Parent === undefined || !d.Parent.IsA("BasePart")) continue;
				const part = d.Parent;
				const sz = part.Size;
				// Longest axis = blade (the tip is the end away from the grip); thinnest axis = the flat face normal.
				let bladeAxis = new Vector3(0, 1, 0);
				let gripComp = d.Position.Y;
				let normalAxis = sz.X <= sz.Z ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1);
				if (sz.X >= sz.Y && sz.X >= sz.Z) {
					bladeAxis = new Vector3(1, 0, 0);
					gripComp = d.Position.X;
					normalAxis = sz.Y <= sz.Z ? new Vector3(0, 1, 0) : new Vector3(0, 0, 1);
				} else if (sz.Z >= sz.X && sz.Z >= sz.Y) {
					bladeAxis = new Vector3(0, 0, 1);
					gripComp = d.Position.Z;
					normalAxis = sz.X <= sz.Y ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
				}
				if (gripComp > 0) bladeAxis = bladeAxis.mul(-1);
				fan = { rel: rightArm.foot.CFrame.ToObjectSpace(part.CFrame), normal: normalAxis };
				break;
			}
		}
	};

	const before = RunService.PreAnimation.Connect(restore);
	// PreSimulation runs after the Animator has written this frame's clip Transforms; they are restored again in PreAnimation.
	const after = RunService.PreSimulation.Connect(() => {
		if (strike === undefined || age === undefined || feetLock === undefined) return;
		if (rootPart === undefined || waist === undefined || torso === undefined || rightArm === undefined || leftArm === undefined) return;
		restore();
		const tick = age() * TICK_RATE;
		if (tick >= strike.end) {
			strike = undefined;
			age = undefined;
			releaseWeapon(model);
			return;
		}
		// Torso, neck and pelvis fade in over the idle / run pose; hands and feet are driven from the first frame.
		const w = smooth(tick / strike.blendIn) * (1 - smooth((tick - (strike.end - strike.blendOut)) / strike.blendOut));
		// Over the last blendOut ticks the hand targets, the IK Transforms and the pelvis all return to the idle / run pose together.
		const handOut = smooth((tick - (strike.end - strike.blendOut)) / strike.blendOut);
		// The fan hands return on a flatter curve (partly linear) so no single tick moves them far.
		const outLinear = math.clamp((tick - (strike.end - strike.blendOut)) / strike.blendOut, 0, 1);
		const pathOut = strike.spacing === undefined ? 0.6 * outLinear + 0.4 * handOut : handOut;
		// Spear: the arms stay on the IK all the way to the idle grip (the clip does not play under this strike), so there is no snap at the end.
		const armW = strike.spacing !== undefined ? 1 : 1 - smooth((tick - (strike.end - 2)) / 2);
		const lead0 = math.clamp(tick / strike.keys[1].tick, 0, 1);
		const handIn = 0.5 * lead0 + 0.5 * smooth(lead0);
		const scale = model.GetScale();
		const rootCF = rootPart.CFrame;

		// The idle / run pose of this frame, read before anything is changed.
		const torsoBase = world(torso);
		const arms = [rightArm, leftArm];
		const baseRef: Vector3[] = [];
		const handRel: CFrame[] = [];
		const baseRot: CFrame[] = [];
		for (const arm of arms) {
			const hand = world(arm.foot);
			baseRef.push(rootCF.PointToObjectSpace(hand.PointToWorldSpace(arm.ref)));
			// The hand keeps its orientation relative to the torso.
			handRel.push(torsoBase.Inverse().mul(hand).Rotation);
			baseRot.push(rootCF.Rotation.Inverse().mul(hand).Rotation);
		}
		const p = poseAt(strike.keys, tick, strike.spacing === undefined ? 0.5 : 0);
		const shift = p.shift.mul(scale * smooth(tick / strike.blendIn) * (1 - handOut) * (strike.shiftSteps !== undefined ? stepAt(strike.shiftSteps, tick) : 1));
		if (rootJoint !== undefined) set(rootJoint, new CFrame(shift).mul(rootJoint.Transform), 1);
		set(waist, rot(p.waist), w);
		set(neck, rot(new Vector3(0, -0.8 * p.waist.Y, 0)), w);
		const torsoNow = world(torso);

		// Hands. Spear: the shaft is placed from the HRP by this layer (weaponPose is told to stand aside); the right grip point sits on it and
		// the left hand grips the same shaft ahead of it. Both hands grip along the shaft (fingers toward the tip).
		// Fan: right hand by IK with the fan turned in the hand (blade along the arm, face toward the sweep); left arm by joint-angle keys.
		const spear = strike.spacing !== undefined;
		const axisNow = spearAxis(tick);
		const rightKey = startRef[0].Lerp(spear ? p.right.mul(scale) : fanRight(tick, rootCF.PointToObjectSpace(world(rightArm.hip.Attachment0!).Position).div(scale), math.min(1.7, 0.8 * rightArm.length / scale)).mul(scale), handIn);
		// Spear: the right hand eases from the strike pose to the idle grip over the last 3 ticks; the left hand is back at the hip by tick 21.
		const rightOut = smooth((tick - (strike.end - 3)) / 3);
		const leftS = math.clamp((tick - (strike.end - 8)) / 7, 0, 1);
		const leftOut = 0.85 * leftS + 0.15 * smooth(leftS);
		// Fan: holds at the end of the sweep, then returns low (under the fan, not across the chest) to the idle hand.
		const fanBackU = math.clamp((tick - FAN_HOLD_UNTIL) / (strike.end - FAN_HOLD_UNTIL), 0, 1);
		const fanBack = 0.7 * fanBackU + 0.3 * smooth(fanBackU);
		const rightLocal = spear
			? rightKey.Lerp(startRef[0], rightOut)
			: tick < FAN_HOLD_UNTIL
				? rightKey
				: bezier(rightKey, new Vector3(rightKey.X + 0.5 * scale, rightKey.Y - 0.6 * scale, -1.0 * scale), new Vector3(startRef[0].X + 0.4 * scale, startRef[0].Y - 0.3 * scale, -0.7 * scale), startRef[0], fanBack);
		const shaftRot = shaftHand(axisNow);
		// Fan face direction in the root's frame (-x = across to the left): outward during the wind-up, then the planned sweep (right to left, a little forward).
		const faceDir = rootCF.VectorToWorldSpace(new Vector3(1, 0, 0).Lerp(SWEEP_LOCAL, smooth(tick / 2)));
		// Fan arms keep at least 60% of the arm length between shoulder and wrist (no folded arm): pushed out toward the target and forward.
		const minReach = (wr: Vector3, sp: Vector3, len: number, bias: Vector3): Vector3 => {
			const v = wr.sub(sp);
			if (spear || v.Magnitude >= len * 0.6) return wr;
			const dirv = v.Magnitude > 0.01 ? v.Unit.add(bias) : bias;
			return sp.add(dirv.Unit.mul(len * 0.6));
		};
		let rightWorld = rootCF.PointToWorldSpace(rightLocal);
		for (let i = 0; i < 2; i++) {
			const arm = arms[i];
			const side = i === 0 ? 1 : -1;
			const torsoRot = torsoNow.Rotation.mul(handRel[i]);
			const shoulder = world(arm.hip.Attachment0!);
			if (i === 1 && !spear) {
				// Fan left arm, all in the upper torso frame: wrist 0.8 arm lengths from the shoulder along a planned direction, elbow toward the pole
				// (left, down), wrist joint left at identity so the hand simply continues the forearm (no bend, no twist).
				const startRel = torsoNow.PointToObjectSpace(rootCF.PointToWorldSpace(startRef[1])).sub(torsoNow.PointToObjectSpace(shoulder.Position));
				const rel = startRel.Lerp(FAN_LEFT_A.Lerp(FAN_LEFT_B, smooth((tick - 4) / 6)).Unit.mul(0.8 * arm.length), handIn).Lerp(startRel, fanBack);
				let wl = rootCF.PointToObjectSpace(shoulder.Position.add(torsoNow.VectorToWorldSpace(rel)));
				const pl = limitPrev[1];
				if (pl !== undefined) {
					const maxStep = 0.8 * scale * math.max(tick - limitTick, 0);
					const dv = wl.sub(pl);
					if (dv.Magnitude > maxStep) wl = pl.add(dv.Unit.mul(maxStep));
				}
				limitPrev[1] = wl;
				let wristW = rootCF.PointToWorldSpace(wl);
				const toWrist = wristW.sub(shoulder.Position);
				if (toWrist.Magnitude > arm.length * 0.85) wristW = shoulder.Position.add(toWrist.Unit.mul(arm.length * 0.85));
				const goalL = new CFrame(wristW).mul(torsoNow.Rotation).mul(arm.ankle.Attachment1!.CFrame.Inverse());
				const solvedL = solveLeg(arm, shoulder, goalL, shoulder.Position.add(torsoNow.VectorToWorldSpace(POLE_LEFT_FAN.mul(arm.length))));
				set(arm.hip, solvedL[0], armW);
				set(arm.knee, solvedL[1], armW);
				set(arm.ankle, new CFrame(), armW);
				continue;
			}
			let handLocal = rightLocal;
			if (i === 1) {
				// Left grip: on the same shaft, 1.1u ahead of the right grip (about x 1.17 with the right grip at 1.0). It reaches the shaft from the idle hand by a path in front of the body
				// (ticks 0..4), and lets go at tick 17: it goes back to the idle (left hip) hand in front of the body by tick 21, never through the torso.
				// The grip point sits 0.2u toward the right of the shaft line so the shaft runs through the middle of the fist.
				const onShaft = rootCF.PointToObjectSpace(rightWorld).add(axisNow.mul((strike.spacing ?? 0) * scale)).add(new Vector3(0.3 * scale, 0, 0));
				const inT = 0.8 * math.clamp(tick / 5, 0, 1) + 0.2 * smooth(tick / 5);
				const front = new Vector3(0, 0, -0.35 * scale);
				const goIn = bezier(startRef[1], startRef[1].Lerp(onShaft, 0.33).add(front), startRef[1].Lerp(onShaft, 0.67).add(front), onShaft, inT);
				// Release: first forward along the chest (z <= -1.6u), out to the left (x < -1.5u), only then down to the hip: three legs walked by arc length.
				const legA = new Vector3(0.2 * scale, onShaft.Y, -1.7 * scale);
				const legB = new Vector3(-1.7 * scale, (onShaft.Y + startRef[1].Y) / 2 + 0.2 * scale, -1.65 * scale);
				const d1 = legA.sub(onShaft).Magnitude;
				const d2 = legB.sub(legA).Magnitude;
				const d3 = startRef[1].sub(legB).Magnitude;
				const u = leftOut * (d1 + d2 + d3);
				handLocal = leftS > 0
					? (u <= d1 ? onShaft.Lerp(legA, u / d1) : u <= d1 + d2 ? legA.Lerp(legB, (u - d1) / d2) : legB.Lerp(startRef[1], (u - d1 - d2) / d3))
					: goIn;
			}
			// Safety cap on the spear left hand's travel per tick (0.8u), in root space.
			if (spear ? i === 1 : true) {
				const prevLocal = limitPrev[i];
				if (prevLocal !== undefined) {
					const maxStep = (spear || i === 1 ? 0.8 : tick >= FAN_HOLD_UNTIL ? 1.0 : 100) * scale * math.max(tick - limitTick, 0);
					const dv = handLocal.sub(prevLocal);
					if (dv.Magnitude > maxStep) handLocal = prevLocal.add(dv.Unit.mul(maxStep));
				}
				limitPrev[i] = handLocal;
			}
			let target = rootCF.PointToWorldSpace(handLocal);
			// Hand rotation first (the wrist offset from the grip depends on it).
			let handRot: CFrame;
			if (spear) {
				handRot = rootCF.Rotation.mul(shaftRot).Lerp(rootCF.Rotation.mul(startRot[i]), i === 0 ? rightOut : leftOut);
			} else if (fan !== undefined && i === 0) {
				// The fan's own direction (grip to centre) runs along the real forearm (elbow to wrist of the IK solution, refined a few times);
				// the fan face turns toward the sweep.
				const bladeHandRaw = fan.rel.Position.sub(arm.ref);
				const bladeHand = bladeHandRaw.Magnitude > 0.05 ? bladeHandRaw.Unit : new Vector3(0, -1, 0);
				const normalHand = fan.rel.Rotation.VectorToWorldSpace(fan.normal);
				const normalOrth = normalHand.sub(bladeHand.mul(normalHand.Dot(bladeHand)));
				const handBasis = CFrame.fromMatrix(Vector3.zero, bladeHand, normalOrth.Magnitude > 0.05 ? normalOrth.Unit : bladeHand.Cross(Vector3.xAxis).Unit);
				const poleAt = shoulder.Position.add(rootCF.VectorToWorldSpace(new Vector3(POLE_RIGHT.X * side, POLE_RIGHT.Y, POLE_RIGHT.Z).mul(scale)));
				const wristPos = arm.ankle.Attachment1!.Position;
				const fanRot = (_forearm: Vector3): CFrame => {
					// The fan lies along a planned horizontal direction (see FAN_BLADE), independent of the arm.
					const bladeFlat = rootCF.VectorToWorldSpace(fanBlade(tick));
					// Ticks 6..8: the fan is pressed forward and down about the wrist (up to 25 degrees at tick 7), eased in and out, so its top edge stays clear of the face.
					const press = math.rad(25) * smooth(math.clamp(1 - math.abs(tick - 7) / 1.5, 0, 1));
					const downPart = Vector3.yAxis.sub(bladeFlat.mul(bladeFlat.Y)).mul(-1);
					const forearm = bladeFlat.mul(math.cos(press)).add(downPart.Unit.mul(math.sin(press)));
					const faceSide = faceDir.sub(forearm.mul(faceDir.Dot(forearm)));
					const normal0 = faceSide.Magnitude > 0.05 ? faceSide.Unit : rootCF.UpVector;
					// Ticks 5..10: the top edge of the fan leans 15 degrees toward the sweep side (left / forward), eased in over 4..5 and out over 10..11.
					const lean = math.rad(15) * smooth(tick - 4) * (1 - smooth(tick - 10));
					const topRaw = forearm.Cross(normal0);
					const top = topRaw.Y >= 0 ? topRaw : topRaw.mul(-1);
					const normal = normal0.mul(math.cos(lean)).sub(top.mul(math.sin(lean)));
					return CFrame.fromMatrix(Vector3.zero, forearm, normal).mul(handBasis.Inverse());
				};
				const guess = target.sub(shoulder.Position);
				let rotNow = fanRot(guess.Magnitude > 0.01 ? guess.Unit : rootCF.LookVector);
				for (let step = 0; step < 3; step++) {
					let wr = target.sub(rotNow.VectorToWorldSpace(arm.ref.sub(wristPos)));
					const toWrist = wr.sub(shoulder.Position);
					if (toWrist.Magnitude > arm.length * 0.85) wr = shoulder.Position.add(toWrist.Unit.mul(arm.length * 0.85));
					wr = minReach(wr, shoulder.Position, arm.length, rootCF.LookVector);
					const placed = placeElbow(shoulder, wr, poleAt, arm.upperToKnee.Position.Magnitude, arm.kneeToAnkle.Position.Magnitude);
					const fore = placed.wrist.sub(placed.elbow);
					if (fore.Magnitude > 0.01) rotNow = fanRot(fore.Unit);
				}
				handRot = rotNow.Lerp(rootCF.Rotation.mul(startRot[i]), fanBack);
				// Turn-rate limit (35 degrees per tick) so the grip never flips between frames.
				let relRot = rootCF.Rotation.Inverse().mul(handRot);
				if (prevHand !== undefined) {
					const [ax, ang] = prevHand.Inverse().mul(relRot).ToAxisAngle();
					const maxAng = math.rad(30) * math.max(tick - prevTick, 0.1);
					if (ang > maxAng) relRot = prevHand.mul(CFrame.fromAxisAngle(ax, maxAng));
				}
				prevHand = relRot;
				prevTick = tick;
				handRot = rootCF.Rotation.mul(relRot);
			} else {
				handRot = torsoRot;
			}
			// Keep the wrist within 85% of the arm length of the shoulder (the grip sits a hand-length beyond the wrist), so the elbow keeps a bend.
			const wristOffset = handRot.VectorToWorldSpace(arm.ref.sub(arm.ankle.Attachment1!.Position));
			let wrist = target.sub(wristOffset);
			const reach = wrist.sub(shoulder.Position);
			const reachK = spear && i === 1 ? 0.95 : 0.85;
			if (reach.Magnitude > arm.length * reachK) wrist = shoulder.Position.add(reach.Unit.mul(arm.length * reachK));
			wrist = minReach(wrist, shoulder.Position, arm.length, i === 1 ? torsoNow.RightVector.mul(-1) : rootCF.LookVector);
			target = wrist.add(wristOffset);
			if (i === 0) rightWorld = target;
			const goal = new CFrame(target.sub(handRot.VectorToWorldSpace(arm.ref))).mul(handRot);
			// Elbow pole: a world POSITION (root-space down / outward / back of the shoulder); placeElbow bends the elbow toward it.
			const poleLocal = new Vector3(POLE_RIGHT.X * side, POLE_RIGHT.Y, POLE_RIGHT.Z).mul(scale);
			const solved = solveLeg(arm, shoulder, goal, shoulder.Position.add(rootCF.VectorToWorldSpace(poleLocal)));
			set(arm.hip, solved[0], armW);
			set(arm.knee, solved[1], armW);
			set(arm.ankle, solved[2], armW);
		}
		// The spear follows the right hand as it actually is (also while the IK fades back to idle), so hand and shaft leave together.
		if (spear) driveWeapon(model, world(rightArm.foot).PointToWorldSpace(rightArm.ref), rootCF.VectorToWorldSpace(axisNow), rootCF.RightVector);
		limitTick = tick;
		// Legs: planted where the strike began; the front foot steps forward with a lift arc and back again.
		const k = stepAt(strike.steps, tick);
		const lift = STEP_LIFT * scale * 4 * k * (1 - k);
		const stride = strike.stepDistance * k;
		for (let i = 0; i < legs.size(); i++) {
			const { leg, front } = legs[i];
			let goalLocal = feetLock[i];
			if (front) goalLocal = goalLocal.add(new Vector3(0, lift, -stride * scale));
			let goal = rootCF.mul(goalLocal);
			const hip = world(leg.hip.Attachment0!);
			const pole = hip.Position.add(rootCF.LookVector.mul(4 * scale)).add(rootCF.RightVector.mul((front ? -0.4 : 0.4) * scale));
			const solved = solveLeg(leg, hip, goal, pole);
			set(leg.hip, solved[0], 1);
			set(leg.knee, solved[1], 1);
			set(leg.ankle, solved[2], 1);
		}
	});

	return {
		canPlay(kind) {
			return complete && strikeOf(kind) !== undefined;
		},
		play(kind, clock) {
			strike = complete ? strikeOf(kind) : undefined;
			age = clock;
			feetLock = undefined;
			prevHand = undefined;
			limitPrev = [];
			limitTick = 0;
			if (strike !== undefined) capture();
			prevHand = strike !== undefined && strike.spacing === undefined ? startRot[0] : undefined;
			prevTick = 0;
		},
		destroy() {
			before.Disconnect();
			after.Disconnect();
			restore();
			releaseWeapon(model);
			strike = undefined;
			age = undefined;
		},
	};
}
