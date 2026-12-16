/**
 * Fan cast pose for the outfit body (procedural, like spearPose): a fast wind-up over the right shoulder, a full-body sweep that
 * pushes the fan face forward (the qi leaves here), a follow-through across the body and an eased recovery. Torso, both arms and,
 * when standing, a short lunge. The hands are placed by two-bone IK; the fan turns in the grip so its face always leads the sweep.
 * QA: gear attribute FanSwingProbe (0..1) freezes the cast at that fraction.
 */
import { findJoint, findLeg, OUTFIT_HAND_RIGHT, OUTFIT_WEAPON_WELD, smooth, solveLeg, type Leg } from "./warlordRig";

const RunService = game.GetService("RunService");

export const FAN_CAST_SECONDS = 0.55;
/** The sweep reaches full extension: the qi leaves the fan. */
export const FAN_RELEASE = 0.11;
const BLEND_IN = 0.05;
const BLEND_OUT_FROM = 0.33;

interface Sample {
	/** Right / left wrist from its shoulder, in body space (x right, y up, -z forward), in arm lengths. */
	right: Vector3;
	left: Vector3;
	/** Fan direction (grip to feathers) and face normal, in body space. */
	up: Vector3;
	face: Vector3;
	/** Torso yaw (+ = left), pitch (- = forward), roll, in degrees; lunge 0..1. */
	turn: Vector3;
	lunge: number;
}

const WINDUP: Sample = {
	right: new Vector3(0.62, 0.42, 0.36), left: new Vector3(0.22, -0.18, -0.74),
	up: new Vector3(0.45, 0.82, 0.35), face: new Vector3(-0.3, 0, -0.95), turn: new Vector3(-34, 6, -4), lunge: -0.25,
};
const STRIKE: Sample = {
	right: new Vector3(0.1, 0.1, -0.9), left: new Vector3(-0.5, -0.5, 0.42),
	up: new Vector3(0.25, 0.95, -0.15), face: new Vector3(-0.2, -0.1, -0.97), turn: new Vector3(16, -15, 3), lunge: 1,
};
const FOLLOW: Sample = {
	right: new Vector3(-0.48, -0.12, -0.7), left: new Vector3(-0.62, -0.5, 0.36),
	up: new Vector3(-0.35, 0.5, -0.8), face: new Vector3(-0.9, -0.3, -0.3), turn: new Vector3(36, -11, 5), lunge: 1,
};

function mix(a: Sample, b: Sample, t: number): Sample {
	return {
		right: a.right.Lerp(b.right, t), left: a.left.Lerp(b.left, t), up: a.up.Lerp(b.up, t), face: a.face.Lerp(b.face, t),
		turn: a.turn.Lerp(b.turn, t), lunge: a.lunge + (b.lunge - a.lunge) * t,
	};
}

/** Pose at `t` seconds; `from` is where the body was when the cast started. */
function sampleAt(t: number, from: Sample): Sample {
	if (t < 0.06) return mix(from, WINDUP, 1 - (1 - t / 0.06) * (1 - t / 0.06));
	if (t < FAN_RELEASE) {
		const s = (t - 0.06) / (FAN_RELEASE - 0.06);
		return mix(WINDUP, STRIKE, s * s);
	}
	// Impact hold, then the follow-through decelerates.
	if (t < 0.15) return STRIKE;
	return mix(STRIKE, FOLLOW, 1 - (1 - math.clamp((t - 0.15) / 0.13, 0, 1)) ** 3);
}

interface Arm extends Leg {
	length: number;
}

export interface FanPose {
	cast(): void;
	setRunning(running: boolean): void;
	destroy(): void;
}

export function createFanPose(gear: Folder, body: Model, fan: BasePart): FanPose | undefined {
	const root = body.FindFirstChild("HumanoidRootPart");
	const weld = fan.FindFirstChild(OUTFIT_WEAPON_WELD);
	const fist = body.FindFirstChild(OUTFIT_HAND_RIGHT);
	const fistWeld = fist?.FindFirstChildWhichIsA("Weld");
	const rootJoint = findJoint(body, "Root");
	const waist = findJoint(body, "Waist");
	const neck = findJoint(body, "Neck");
	const findArm = (side: "Right" | "Left"): Arm | undefined => {
		const hip = findJoint(body, `${side}Shoulder`);
		const knee = findJoint(body, `${side}Elbow`);
		const ankle = findJoint(body, `${side}Wrist`);
		const foot = ankle?.Attachment1?.Parent;
		if (hip?.Attachment0 === undefined || hip.Attachment1 === undefined || knee?.Attachment0 === undefined || knee.Attachment1 === undefined
			|| ankle?.Attachment0 === undefined || !foot?.IsA("BasePart")) return undefined;
		const upperToKnee = hip.Attachment1.CFrame.ToObjectSpace(knee.Attachment0.CFrame);
		const kneeToAnkle = knee.Attachment1.CFrame.ToObjectSpace(ankle.Attachment0.CFrame);
		return { hip, knee, ankle, foot, upperToKnee, kneeToAnkle, length: upperToKnee.Position.Magnitude + kneeToAnkle.Position.Magnitude };
	};
	const rightArm = findArm("Right");
	const leftArm = findArm("Left");
	const legs: { leg: Leg; front: boolean }[] = [];
	for (const side of ["Right", "Left"] as const) {
		const leg = findLeg(body, side);
		if (leg !== undefined) legs.push({ leg, front: side === "Left" });
	}
	if (!root?.IsA("BasePart") || !weld?.IsA("Weld") || !fistWeld?.IsA("Weld") || waist === undefined || rightArm === undefined || leftArm === undefined) {
		warn("[fanPose] rig joints missing; the fan cast has no pose");
		return undefined;
	}
	const gripRest = weld.C0;
	const unit = rightArm.length;

	// Forward kinematics from the root through the joint Transforms (part CFrames lag one physics step).
	const drivers = new Map<Instance, AnimationConstraint>();
	for (const d of body.GetDescendants()) {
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
		return item.IsA("BasePart") ? item.CFrame : root.CFrame;
	};

	let started = -math.huge;
	let running = false;
	let from = WINDUP;
	let fromWeight = 0;
	let last: Sample | undefined;
	let weight = 0;
	let saved: [AnimationConstraint, CFrame][] = [];
	const pose = (joint: AnimationConstraint, value: CFrame, w: number): void => {
		saved.push([joint, joint.Transform]);
		joint.Transform = joint.Transform.Lerp(value, w);
	};
	const restore = (): void => {
		for (let i = saved.size() - 1; i >= 0; i--) saved[i][0].Transform = saved[i][1];
		saved = [];
	};
	const idle = (): void => {
		if (last === undefined) return;
		last = undefined;
		weight = 0;
		weld.C0 = gripRest;
		gear.SetAttribute("CapeShift", undefined);
	};

	const reach = (arm: Arm, offset: Vector3, pole: Vector3, w: number): void => {
		const base = root.CFrame.Rotation;
		const shoulder = world(arm.hip.Attachment0!);
		const target = shoulder.Position.add(base.VectorToWorldSpace(offset.mul(arm.length)));
		const goal = new CFrame(target).mul(base).mul(arm.ankle.Attachment1!.CFrame.Inverse());
		const [upper, lower] = solveLeg(arm, shoulder, goal, shoulder.Position.add(base.VectorToWorldSpace(pole.mul(arm.length))));
		pose(arm.hip, upper, w);
		pose(arm.knee, lower, w);
		// The wrist goes straight: the fan's aim comes from turning it in the grip.
		pose(arm.ankle, new CFrame(), w);
	};

	const before = RunService.PreAnimation.Connect(restore);
	const after = RunService.PreSimulation.Connect(() => {
		if (body.Parent !== gear || fan.Parent === undefined) return;
		restore();
		const probe = gear.GetAttribute("FanSwingProbe");
		const frozen = typeIs(probe, "number");
		const t = frozen ? (probe as number) * FAN_CAST_SECONDS : os.clock() - started;
		if (t >= FAN_CAST_SECONDS) {
			idle();
			return;
		}
		const s = sampleAt(t, frozen ? WINDUP : from);
		last = s;
		const blendIn = frozen ? smooth(t / BLEND_IN) : fromWeight + (1 - fromWeight) * smooth(t / BLEND_IN);
		weight = blendIn * (1 - smooth((t - BLEND_OUT_FROM) / (FAN_CAST_SECONDS - BLEND_OUT_FROM)));
		const w = weight;

		// Feet in the animated pose, read before the pelvis moves.
		const feet = legs.map(({ leg }) => world(leg.foot));
		const lunge = running ? 0 : s.lunge * w;
		const shift = new Vector3(0, -0.15 * unit * math.max(lunge, 0), -0.42 * unit * lunge);
		if (rootJoint !== undefined) pose(rootJoint, new CFrame(shift).mul(rootJoint.Transform), 1);
		gear.SetAttribute("CapeShift", shift);
		const turn = CFrame.fromOrientation(math.rad(s.turn.Y * w), math.rad(s.turn.X * w), math.rad(s.turn.Z * w));
		pose(waist, turn.mul(waist.Transform), 1);
		// The head stays on the target while the shoulders turn under it.
		if (neck !== undefined) pose(neck, CFrame.Angles(0, math.rad(-s.turn.X * w * 0.85), 0).mul(neck.Transform), 1);

		reach(rightArm, s.right, new Vector3(0.8, -0.9, 0.5), w);
		reach(leftArm, s.left, new Vector3(-0.9, -0.8, 0.7), w);

		if (!running) {
			legs.forEach(({ leg, front }, i) => {
				const foot = feet[i];
				const step = front ? math.max(lunge, 0) : 0;
				const goal = foot.add(root.CFrame.LookVector.mul(0.78 * unit * step)).add(new Vector3(0, 0.12 * unit * math.sin(math.pi * step), 0));
				const hip = world(leg.hip.Attachment0!);
				const pole = hip.Position.add(root.CFrame.LookVector.mul(3 * unit)).add(root.CFrame.RightVector.mul((front ? -0.4 : 0.4) * unit));
				const solved = solveLeg(leg, hip, goal, pole);
				pose(leg.hip, solved[0], 1);
				pose(leg.knee, solved[1], 1);
				pose(leg.ankle, solved[2], 1);
			});
		}

		// Fan in the grip: grip frame axes are (blade direction, edge, face normal).
		const hand = world(rightArm.foot).mul(fistWeld.C0).mul(fistWeld.C1.Inverse());
		const up = root.CFrame.VectorToWorldSpace(s.up).Unit;
		const faceRaw = root.CFrame.VectorToWorldSpace(s.face);
		const face = faceRaw.sub(up.mul(faceRaw.Dot(up))).Unit;
		const aim = CFrame.fromMatrix(hand.PointToWorldSpace(gripRest.Position), up, face.Cross(up), face);
		weld.C0 = gripRest.Lerp(hand.ToObjectSpace(aim), w);
	});

	return {
		cast() {
			from = last ?? WINDUP;
			fromWeight = weight;
			started = os.clock();
		},
		setRunning(value) {
			running = value;
		},
		destroy() {
			before.Disconnect();
			after.Disconnect();
			restore();
			idle();
		},
	};
}
