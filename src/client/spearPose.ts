/** Two-handed standing spear pose for the outfit body's visible fists and R15+ arms. The weapon and its template come from the caller. */
import { findJoint, findLeg, hingeFrame, numberAttr, OUTFIT_HAND_LEFT, OUTFIT_HAND_RIGHT, OUTFIT_WEAPON_IDLE_WELD, OUTFIT_WEAPON_WELD, placeElbow, smooth, solveLeg, twistAbout } from "./warlordRig";
import type { Leg, LegPose } from "./warlordRig";

const RunService = game.GetService("RunService");

// Body-root coordinates at scale 1. Positive yaw aims toward the character's left.
const GRIP_OFFSET = new Vector3(1.1, -0.6, -0.2);
const GRIP_SPACING = 1.5;
const GRIP_PITCH = 20;
const GRIP_YAW = 30;
const FRONT_SLIDE = 1.0;
const MIN_SPACING = 0.72;
/** Slides the spear toward its tip inside both fists (studs at scale 1) so only a short butt shows behind the rear hand and clears the cape. */
const SPEAR_SLIDE = 1.0;
const REACH_MARGIN = 0.95;
const THRUST_SECONDS = 0.5;
const THRUST_BACK = 0.5;
const THRUST_REACH = 1.1;
const THRUST_PITCH = 0;
/** Spear yaw at the thrust peak: the cross-body guard angle turns toward the step direction. */
const THRUST_YAW = 20;
const TORSO_TWIST = 18;
/** Upper-body turn held in the two-hand guard (degrees, negative = right). */
const STANCE_TWIST = -45;
const TORSO_TWIST_BACK = 10;
const TORSO_LEAN = 18;
const TORSO_LEAN_BACK = 5;
/** Maximum head turn toward the spear tip (degrees). */
const HEAD_LOOK_MAX = 75;
/** Distance along the shaft (studs at scale 1) of the point the head looks at. */
const HEAD_LOOK_DISTANCE = 8;
const HIP_SHIFT = 0;
/** Lunge at the thrust peak (studs at scale 1): the pelvis moves forward and drops, the left (front) foot steps forward
 * with a small lift, the right (rear) foot stays planted. The grips ride along with the pelvis. */
const LUNGE_FORWARD = 1.6;
const LUNGE_DROP = 0.2;
const LUNGE_STEP = 2.1;
const LUNGE_LIFT = 0.35;
/** Cape swing back at the lunge peak (degrees) so its hem clears the floor and trails the rear leg. */
const LUNGE_CAPE_LIFT = 25;
const HIP_SHIFT_BACK = 0;
const ELBOW_POLE = new Vector3(1.0, -1.0, 1.8);
const ELBOW_POLE_LEFT = new Vector3(-3.0, -0.8, 0.6);
/** Shaft angle across each palm (degrees about the fist X axis), found by probing wrist swing in Studio. */
const GRIP_TILT_RIGHT = 40;
const GRIP_TILT_LEFT = 12;
/** Visible glove size factor while this pose owns the arms (the outfit gloves are about twice a fist). */
const FIST_SCALE = 0.7;
const FIST_COLOR = Color3.fromRGB(104, 98, 124);
const WRIST_ITERATIONS = 3;
const EPSILON = 0.001;

interface Arm {
	shoulder: AnimationConstraint;
	elbow: AnimationConstraint;
	wrist: AnimationConstraint;
	shoulderBase: Attachment;
	upperToElbow: CFrame;
	elbowToWrist: CFrame;
	fistToWrist: CFrame;
}

type ArmPose = [shoulder: CFrame, elbow: CFrame, wrist: CFrame];

interface TorsoJoint {
	joint: AnimationConstraint;
	base: Attachment;
}

function findTorsoJoint(body: Model, name: string): TorsoJoint | undefined {
	const joint = findJoint(body, name);
	const base = joint?.Attachment0;
	return joint !== undefined && base !== undefined ? { joint, base } : undefined;
}

function findArm(body: Model, side: "Right" | "Left"): Arm | undefined {
	const shoulder = findJoint(body, `${side}Shoulder`);
	const elbow = findJoint(body, `${side}Elbow`);
	const wrist = findJoint(body, `${side}Wrist`);
	const fist = body.FindFirstChild(side === "Right" ? OUTFIT_HAND_RIGHT : OUTFIT_HAND_LEFT);
	const fistWeld = fist?.FindFirstChildWhichIsA("Weld");
	if (shoulder === undefined || elbow === undefined || wrist === undefined || fistWeld === undefined) return undefined;
	const shoulderBase = shoulder.Attachment0;
	const shoulderEnd = shoulder.Attachment1;
	const elbowBase = elbow.Attachment0;
	const elbowEnd = elbow.Attachment1;
	const wristBase = wrist.Attachment0;
	const wristEnd = wrist.Attachment1;
	if (shoulderBase === undefined || shoulderEnd === undefined || elbowBase === undefined || elbowEnd === undefined
		|| wristBase === undefined || wristEnd === undefined || fistWeld.Part0 !== wristEnd.Parent || fistWeld.Part1 !== fist) return undefined;
	const upperToElbow = shoulderEnd.CFrame.ToObjectSpace(elbowBase.CFrame);
	const elbowToWrist = elbowEnd.CFrame.ToObjectSpace(wristBase.CFrame);
	if (upperToElbow.Position.Magnitude < EPSILON || elbowToWrist.Position.Magnitude < EPSILON) return undefined;
	return {
		shoulder, elbow, wrist, shoulderBase, upperToElbow, elbowToWrist,
		fistToWrist: fistWeld.C1.mul(fistWeld.C0.Inverse()).mul(wristEnd.CFrame),
	};
}

function readPose(arm: Arm): ArmPose {
	return [arm.shoulder.Transform, arm.elbow.Transform, arm.wrist.Transform];
}

function writePose(arm: Arm, pose: ArmPose): void {
	[arm.shoulder.Transform, arm.elbow.Transform, arm.wrist.Transform] = pose;
}

/** Rotate the animated joint by the shortest arc so its limb points along `direction`, retaining its roll. */
function aimJoint(animated: CFrame, limb: Vector3, direction: Vector3): CFrame {
	const from = animated.VectorToWorldSpace(limb.Unit);
	const cross = from.Cross(direction);
	const dot = math.clamp(from.Dot(direction), -1, 1);
	if (cross.Magnitude >= EPSILON) return CFrame.fromAxisAngle(cross.Unit, math.acos(dot)).mul(animated);
	if (dot > 0) return animated;
	const other = math.abs(from.X) < 0.9 ? Vector3.xAxis : Vector3.yAxis;
	return CFrame.fromAxisAngle(from.Cross(other).Unit, math.pi).mul(animated);
}

/** Maximum shoulder-to-grip distance: the arm's total bone length, slightly shortened. */
function armReach(arm: Arm): number {
	return (arm.upperToElbow.Position.Magnitude + arm.elbowToWrist.Position.Magnitude + arm.fistToWrist.Position.Magnitude) * REACH_MARGIN;
}

/** Rear grip offset along the shaft (studs at scale 1): pulls back, thrusts out to `reach`, then returns. u runs 0..1. */
function thrustOffset(u: number, back: number, reach: number): number {
	if (u < 0.27) return -back * smooth(u / 0.27);
	if (u < 0.47) {
		const s = (u - 0.27) / 0.2;
		return -back + (reach + back) * (1 - (1 - s) * (1 - s) * (1 - s));
	}
	if (u < 0.6) return reach;
	return reach * (1 - smooth((u - 0.6) / 0.4));
}

/** Weight that blends the pitch from the idle pitch toward THRUST_PITCH. */
function thrustLevel(u: number): number {
	if (u < 0.6) return smooth(u / 0.27);
	return 1 - smooth((u - 0.6) / 0.4);
}

/** Fist +Z follows the shaft back toward the butt; its rest forearm axis points from the elbow. */
/** flip turns the fist 180° about the forearm axis side: the shaft then runs out of the fist's +Z instead of -Z (thumb toward the butt instead of the tip). */
function fistAt(shaft: CFrame, point: Vector3, toElbow: Vector3, contact: Vector3, flip = false, tilt = 0, foreRest = new Vector3(0, -1, 0)): CFrame {
	const back = shaft.RightVector.mul(flip ? 1 : -1);
	// tilt (radians) turns the fist about its X axis around the contact point: the shaft crosses the palm diagonally, as in a real power grip.
	// The fist's own +Z runs along the shaft (back toward the butt) and its rest forearm direction (foreRest, fist frame)
	// is turned so the forearm points from the elbow: the hand then sits on the wrist as in the rig's rest pose.
	const rotation = hingeFrame(back, toElbow).mul(hingeFrame(Vector3.zAxis, foreRest.mul(-1)).Inverse());
	return new CFrame(point).mul(rotation).mul(CFrame.Angles(tilt, 0, 0)).mul(new CFrame(contact.mul(-1)));
}

function solveArm(arm: Arm, pose: ArmPose, shaft: CFrame, point: Vector3, contact: Vector3, pole: Vector3, shoulderOverride?: CFrame, flip = false, tilt = 0): ArmPose {
	// The shoulders are attached to animated clavicle bones. Their world frames include the torso and clavicle pose.
	const shoulderBase = shoulderOverride !== undefined ? shoulderOverride : arm.shoulderBase.WorldCFrame;
	const upper = arm.upperToElbow.Position.Magnitude;
	// Rest forearm direction seen from the fist (wrist Transform identity).
	const foreRest = arm.fistToWrist.Rotation.mul(arm.elbowToWrist.Rotation.Inverse().mul(arm.elbowToWrist.Position.Unit));
	const lower = arm.elbowToWrist.Position.Magnitude;
	let placement = placeElbow(shoulderBase, point, pole, upper, lower);
	let wristGoal = fistAt(shaft, point, placement.elbow.sub(point), contact, flip, tilt, foreRest).mul(arm.fistToWrist);
	// The fist roll changes the wrist location. Refine it against the elbow at that actual wrist, starting fresh each frame.
	for (let i = 0; i < WRIST_ITERATIONS; i++) {
		placement = placeElbow(shoulderBase, wristGoal.Position, pole, upper, lower);
		wristGoal = fistAt(shaft, point, placement.elbow.sub(point), contact, flip, tilt, foreRest).mul(arm.fistToWrist);
	}
	placement = placeElbow(shoulderBase, wristGoal.Position, pole, upper, lower);
	const upperDir = placement.elbow.sub(shoulderBase.Position).Unit;
	const foreDir = placement.wrist.sub(placement.elbow).Unit;
	// The elbow is a hinge about its attachment's X axis. Roll the upper arm so that axis is normal to the
	// shoulder-elbow-wrist plane; the elbow then only bends, never twists. Near a straight arm the plane is
	// undefined, so blend toward the pole side (the elbow points at the pole, the forearm bends away from it).
	const geo = upperDir.Cross(foreDir);
	const toPole = pole.sub(placement.elbow);
	const poleSide = toPole.sub(upperDir.mul(toPole.Dot(upperDir)));
	const poleHinge = poleSide.Magnitude >= EPSILON ? upperDir.Cross(poleSide.Unit.mul(-1)) : geo;
	const weight = math.clamp(geo.Magnitude / 0.2, 0, 1);
	const blended = (geo.Magnitude >= EPSILON ? geo.Unit.mul(weight) : Vector3.zero).add(poleHinge.mul(1 - weight));
	const hinge = blended.Magnitude >= EPSILON ? blended.Unit : poleHinge;
	// Rest hinge axis from the rig's own rest pose (this rig's arms rest spread and slightly bent, so it is not the attachment X).
	const restUpper = arm.upperToElbow.Position.Unit;
	const restFore = arm.upperToElbow.Rotation.mul(arm.elbowToWrist.Position.Unit);
	const restCross = restUpper.Cross(restFore);
	const hingeUpper = restCross.Magnitude >= EPSILON ? restCross.Unit : arm.upperToElbow.RightVector;
	const hingeElbow = arm.upperToElbow.Rotation.Inverse().mul(hingeUpper);
	const shoulderRotation = hingeFrame(upperDir, hinge).mul(hingeFrame(restUpper, hingeUpper).Inverse());
	const shoulderEnd = new CFrame(shoulderBase.Position).mul(shoulderRotation);
	const elbowBase = shoulderEnd.mul(arm.upperToElbow);
	const elbowRotation = hingeFrame(foreDir, hinge).mul(hingeFrame(arm.elbowToWrist.Position.Unit, hingeElbow).Inverse());
	const bentElbow = new CFrame(elbowBase.Position).mul(elbowRotation);
	// Forearm roll: the twist the hand needs about the forearm axis is taken by the forearm (pronation), not the wrist.
	const foreAxis = arm.elbowToWrist.Position.Unit;
	const handTurn = bentElbow.mul(arm.elbowToWrist).Rotation.ToObjectSpace(wristGoal.Rotation);
	const roll = twistAbout(handTurn, arm.elbowToWrist.Rotation.Inverse().mul(foreAxis));
	const elbowEnd = bentElbow.mul(CFrame.fromAxisAngle(foreAxis, roll));
	const wristBase = elbowEnd.mul(arm.elbowToWrist);
	return [
		shoulderBase.ToObjectSpace(shoulderEnd),
		elbowBase.ToObjectSpace(elbowEnd),
		wristBase.Rotation.ToObjectSpace(wristGoal.Rotation),
	];
}

export interface SpearPose {
	setIdle(active: boolean): void;
	thrust(): void;
	isThrusting(): boolean;
	destroy(): void;
}

/**
 * `body` is the outfit body rig (gear's OUTFIT_BODY clone), `spear` the weapon clone welded to the right hand (OUTFIT_WEAPON_WELD),
 * `template` the weapon's LookMeshes entry (TwoHand*, Thrust*, LungeCapeLift attributes; TwoHandFist* and ThrustSeconds too).
 */
export function createSpearPose(gear: Folder, body: Model, spear: BasePart, template: Instance | undefined): SpearPose | undefined {
	const root = body.FindFirstChild("HumanoidRootPart");
	const handWeld = spear.FindFirstChild(OUTFIT_WEAPON_WELD);
	// The outfit's gloves are oversized black blocks that swallow the shaft. Shrink both about the wrist (glove, glove weld
	// and the spear's contact point scale together) before the arms are measured; destroy() restores them.
	const fistScale = numberAttr(template, "TwoHandFistScale", FIST_SCALE);
	const fistRestore: (() => void)[] = [];
	for (const side of ["Right", "Left"]) {
		const fist = body.FindFirstChild(side === "Right" ? OUTFIT_HAND_RIGHT : OUTFIT_HAND_LEFT);
		// The bare glove is near-black untextured metal that vanishes against the dark shaft; paint it like the claw
		// gauntlet on the same forearm so the grip reads as an armoured fist.
		// Same colour as the claw made fist and gauntlet merge into one blob, so the fist gets a darker steel tone
		// (template attribute TwoHandFistColor overrides it).
		const claw = gear.FindFirstChild(`OutfitMesh_claw_${side.lower()}`);
		if (fist?.IsA("BasePart") && claw?.IsA("BasePart")) {
			const [color, material] = [fist.Color, fist.Material];
			const tint = template?.GetAttribute("TwoHandFistColor");
			fist.Color = typeIs(tint, "Color3") ? tint : FIST_COLOR;
			fist.Material = Enum.Material.SmoothPlastic;
			fistRestore.push(() => {
				fist.Color = color;
				fist.Material = material;
			});
		}
		const weld = fist?.FindFirstChildWhichIsA("Weld");
		if (!fist?.IsA("BasePart") || weld === undefined || fistScale === 1) continue;
		const size = fist.Size;
		const [c0, c1] = [weld.C0, weld.C1];
		const rel = c0.mul(c1.Inverse());
		fist.Size = size.mul(fistScale);
		weld.C0 = new CFrame(rel.Position.mul(fistScale)).mul(rel.Rotation);
		weld.C1 = new CFrame();
		fistRestore.push(() => {
			fist.Size = size;
			weld.C0 = c0;
			weld.C1 = c1;
		});
	}
	if (handWeld?.IsA("Weld") && fistScale !== 1) {
		const c0 = handWeld.C0;
		handWeld.C0 = new CFrame(c0.Position.mul(fistScale)).mul(c0.Rotation);
		fistRestore.push(() => (handWeld.C0 = c0));
	}
	const right = findArm(body, "Right");
	const left = findArm(body, "Left");
	if (!root?.IsA("BasePart") || !handWeld?.IsA("Weld") || right === undefined || left === undefined) {
		for (const undo of fistRestore) undo();
		return undefined;
	}
	const scale = body.GetScale();
	const rootTorso = findTorsoJoint(body, "Root");
	const rightLeg = findLeg(body, "Right");
	const leftLeg = findLeg(body, "Left");
	const waistTorso = findTorsoJoint(body, "Waist");
	const neckJoint = findTorsoJoint(body, "Neck");
	const rightReach = armReach(right);
	const leftReach = armReach(left);
	const rightContact = handWeld.C0.Position;
	const leftContact = new Vector3(-rightContact.X, rightContact.Y, rightContact.Z);
	const idleWeld = new Instance("Weld");
	idleWeld.Name = OUTFIT_WEAPON_IDLE_WELD;
	idleWeld.Part0 = root;
	idleWeld.Part1 = spear;
	idleWeld.C1 = handWeld.C1;
	idleWeld.Enabled = false;
	idleWeld.Parent = spear;
	const probeRear = new Instance("Attachment");
	probeRear.Name = "ProbeGripRear";
	probeRear.Parent = root;
	const probeFront = new Instance("Attachment");
	probeFront.Name = "ProbeGripFront";
	probeFront.Parent = root;
	// Contact points are expressed in the fist part's frame: fistAt() returns the fist's world CFrame and multiplies contact on the right.
	const probeRightContact = new Instance("Attachment");
	probeRightContact.Name = "ProbeContact";
	probeRightContact.Position = rightContact;
	probeRightContact.Parent = body.FindFirstChild(OUTFIT_HAND_RIGHT);
	const probeLeftContact = new Instance("Attachment");
	probeLeftContact.Name = "ProbeContact";
	probeLeftContact.Position = leftContact;
	probeLeftContact.Parent = body.FindFirstChild(OUTFIT_HAND_LEFT);
	let idle = false;
	let thrustStart = -math.huge;
	let savedRight: ArmPose | undefined;
	let savedLeft: ArmPose | undefined;
	let savedRoot: CFrame | undefined;
	let savedWaist: CFrame | undefined;
	let savedNeck: CFrame | undefined;
	let savedLegs: [Leg, LegPose][] = [];
	// Joint driving each body part (keyed by its Attachment1 parent), for forward kinematics from the root.
	const drivers = new Map<Instance, AnimationConstraint>();
	for (const d of body.GetDescendants()) {
		if (d.IsA("AnimationConstraint") && d.Attachment1?.Parent !== undefined) drivers.set(d.Attachment1.Parent, d);
	}
	/** World frame of a body part from the root through the current joint Transforms. Attachment WorldCFrame lags one physics step, so it would include last frame's torso bend. */
	const fkWorld = (part: Instance, depth: number): CFrame => {
		const joint = drivers.get(part);
		const a0 = joint?.Attachment0;
		const a1 = joint?.Attachment1;
		if (joint === undefined || a0 === undefined || a1 === undefined || a0.Parent === undefined || depth > 12) {
			// Clavicles are Bones under the torso: their frame follows the parent part plus the bone's own Transform.
			if (part.IsA("Bone") && part.Parent !== undefined && depth <= 12) return fkWorld(part.Parent, depth + 1).mul(part.CFrame).mul(part.Transform);
			if (part.IsA("Attachment") && part.Parent !== undefined && depth <= 12) return fkWorld(part.Parent, depth + 1).mul(part.CFrame);
			return part.IsA("BasePart") ? part.CFrame : root.CFrame;
		}
		return fkWorld(a0.Parent, depth + 1).mul(a0.CFrame).mul(joint.Transform).mul(a1.CFrame.Inverse());
	};
	const shoulderFrame = (arm: Arm): CFrame => {
		return fkWorld(arm.shoulderBase, 0);
	};

	/** Thrust progress 0..1, or undefined when no thrust is running. The SpearThrustProbe gear attribute overrides the clock. */
	const thrustProgress = (): number | undefined => {
		const probe = gear.GetAttribute("SpearThrustProbe");
		if (typeIs(probe, "number")) return math.clamp(probe, 0, 1);
		const seconds = numberAttr(template, "ThrustSeconds", THRUST_SECONDS);
		const u = (os.clock() - thrustStart) / math.max(seconds, EPSILON);
		return u < 1 ? u : undefined;
	};

	const restoreArms = () => {
		// Clear the previous procedural pose before Animator evaluates. Unkeyed joints keep their original Transform.
		if (body.Parent === gear) {
			if (savedRight !== undefined) writePose(right, savedRight);
			if (savedLeft !== undefined) writePose(left, savedLeft);
			if (savedRoot !== undefined && rootTorso !== undefined) rootTorso.joint.Transform = savedRoot;
			if (savedWaist !== undefined && waistTorso !== undefined) waistTorso.joint.Transform = savedWaist;
			if (savedNeck !== undefined && neckJoint !== undefined) neckJoint.joint.Transform = savedNeck;
			for (const [leg, pose] of savedLegs) [leg.hip.Transform, leg.knee.Transform, leg.ankle.Transform] = pose;
		}
		savedLegs = [];
		savedRight = undefined;
		savedLeft = undefined;
		savedRoot = undefined;
		savedWaist = undefined;
		savedNeck = undefined;
	};

	const setIdleWeld = (active: boolean) => {
		if (idleWeld.Parent !== spear || handWeld.Parent !== spear || idleWeld.Enabled === active) return;
		if (active) {
			handWeld.Enabled = false;
			idleWeld.Enabled = true;
		} else {
			idleWeld.Enabled = false;
			handWeld.Enabled = true;
		}
	};

	const beforeAnimation = RunService.PreAnimation.Connect(restoreArms);
	const afterAnimation = RunService.PreSimulation.Connect(() => {
		if (body.Parent !== gear || idleWeld.Parent !== spear) return;
		const progress = thrustProgress();
		if (!idle && progress === undefined) {
			gear.SetAttribute("CapeShift", undefined);
			gear.SetAttribute("CapeLift", undefined);
			setIdleWeld(false);
			return;
		}
		// u = 1 is the idle end of the thrust curve (zero offset, idle pitch).
		const u = progress !== undefined ? progress : 1;
		const level = progress !== undefined ? thrustLevel(u) : 0;
		const offset = template?.GetAttribute("TwoHandGripOffset");
		const pitch = template?.GetAttribute("TwoHandGripPitch");
		const spacing = template?.GetAttribute("TwoHandGripSpacing");
		const idlePitch = typeIs(pitch, "number") ? pitch : GRIP_PITCH;
		const idleYaw = numberAttr(template, "TwoHandYaw", GRIP_YAW);
		const aim = CFrame.Angles(0, math.rad(idleYaw + (numberAttr(template, "ThrustYaw", THRUST_YAW) - idleYaw) * level), 0)
			.mul(CFrame.Angles(math.rad(idlePitch + (THRUST_PITCH - idlePitch) * level), 0, 0));
		const rear = (typeIs(offset, "Vector3") ? offset : GRIP_OFFSET).mul(scale);
		const back = numberAttr(template, "ThrustBack", THRUST_BACK);
		const reach = numberAttr(template, "ThrustReach", THRUST_REACH);
		const gap = (typeIs(spacing, "number") ? spacing : GRIP_SPACING) * scale;
		const base = root.CFrame;
		// Body weight: -1 at full wind-up, +1 at full thrust. The torso joints bend by this amount while thrusting.
		const bodyK = progress !== undefined ? thrustOffset(u, 1, 1) : 0;
		gear.SetAttribute("ProbeBodyK", bodyK);
		const lungeK = math.max(bodyK, 0);
		const lungeForward = numberAttr(template, "LungeForward", LUNGE_FORWARD) * scale * lungeK;
		const lungeDrop = numberAttr(template, "LungeDrop", LUNGE_DROP) * scale * lungeK;
		// Feet in the animated pose, read before the pelvis moves: the rear foot stays here, the front foot steps from here.
		const feet: [Leg, CFrame][] = [];
		if (progress !== undefined) {
			for (const leg of [rightLeg, leftLeg]) if (leg !== undefined) feet.push([leg, fkWorld(leg.foot, 0)]);
		}
		// Bend the torso joints first; the shoulder frames below are then read by forward kinematics.
		// Guard stance: the upper body stays turned (negative = toward the character's right, left shoulder forward) and the thrust twists from there.
		const stance = numberAttr(template, "TwoHandStanceTwist", STANCE_TWIST);
		if (progress !== undefined || stance !== 0) {
			const yaw = math.rad(stance + (bodyK > 0 ? numberAttr(template, "ThrustTwist", TORSO_TWIST) * bodyK : TORSO_TWIST_BACK * bodyK));
			const pitch = math.rad(bodyK > 0 ? -numberAttr(template, "ThrustLean", TORSO_LEAN) * bodyK : -TORSO_LEAN_BACK * bodyK);
			const hip = bodyK > 0 ? -HIP_SHIFT * scale * bodyK : -HIP_SHIFT_BACK * scale * bodyK;
			const rootDelta = new CFrame(0, -lungeDrop, hip - lungeForward);
			const waistDelta = CFrame.Angles(pitch, yaw, 0);
			if (rootTorso !== undefined) {
				savedRoot = rootTorso.joint.Transform;
				rootTorso.joint.Transform = rootDelta.mul(savedRoot);
			}
			if (waistTorso !== undefined) {
				savedWaist = waistTorso.joint.Transform;
				waistTorso.joint.Transform = waistDelta.mul(savedWaist);
			}
		}
		// The cape hangs from the hidden base torso. Shift it by how far the outfit's upper back moved relative to the
		// plain guard (stance twist only), so it follows the lunge and the lean; zero in idle.
		const upperTorso = body.FindFirstChild("UpperTorso");
		if (upperTorso?.IsA("BasePart") && rootTorso !== undefined && waistTorso !== undefined && savedRoot !== undefined && savedWaist !== undefined) {
			const backTop = new Vector3(0, upperTorso.Size.Y * 0.3, upperTorso.Size.Z / 2);
			const full = fkWorld(upperTorso, 0).PointToWorldSpace(backTop);
			const [rootNow, waistNow] = [rootTorso.joint.Transform, waistTorso.joint.Transform];
			rootTorso.joint.Transform = savedRoot;
			waistTorso.joint.Transform = CFrame.Angles(0, math.rad(stance), 0).mul(savedWaist);
			const guard = fkWorld(upperTorso, 0).PointToWorldSpace(backTop);
			rootTorso.joint.Transform = rootNow;
			waistTorso.joint.Transform = waistNow;
			const capeShift = base.VectorToObjectSpace(full.sub(guard));
			gear.SetAttribute("CapeShift", capeShift);
			// Swing the cape back far enough that its hem rises by at least the amount the body lowered it (plus a margin),
			// and at least LUNGE_CAPE_LIFT at the lunge peak. A hem of length L hinged at the top rises L * (1 - cos θ).
			const cape = gear.FindFirstChild("OutfitMesh_cape");
			const capeLength = cape?.IsA("BasePart") ? cape.Size.Y : 0;
			const lowered = math.max(0, -capeShift.Y);
			const needed = capeLength > EPSILON && lowered > 0 ? math.acos(math.clamp(1 - (lowered + 0.1 * scale) / capeLength, -1, 1)) : 0;
			gear.SetAttribute("CapeLift", math.max(needed, math.rad(numberAttr(template, "LungeCapeLift", LUNGE_CAPE_LIFT)) * lungeK));
		}
		const rightFrame = shoulderFrame(right);
		const leftFrame = shoulderFrame(left);
		const rightShoulder = rightFrame.Position;
		const leftShoulder = leftFrame.Position;
		// d is the thrust offset in studs along the shaft; the front grip slides back by FRONT_SLIDE * d.
		const lungeAt = new Vector3(0, -lungeDrop, -lungeForward);
		const gripAt = (d: number): CFrame => CFrame.fromMatrix(rear.add(lungeAt).add(aim.LookVector.mul(d)), aim.LookVector, aim.UpVector);
		// The front hand wants to sit `gap` ahead of the rear grip (minus FRONT_SLIDE * d). When the left arm cannot reach
		// that far it slides back along the shaft, like a real front hand, to the first reachable point, never closer to
		// the rear hand than MIN_SPACING. Returns the farthest point if nothing in that range is reachable.
		const minSpacing = numberAttr(template, "TwoHandMinSpacing", MIN_SPACING) * scale;
		const frontAt = (shaft: CFrame, d: number): Vector3 => {
			const want = math.max(gap - numberAttr(template, "TwoHandFrontSlide", FRONT_SLIDE) * d, minSpacing);
			const steps = 24;
			for (let i = 0; i <= steps; i++) {
				const point = shaft.PointToWorldSpace(new Vector3(want + (minSpacing - want) * (i / steps), 0, 0));
				if (point.sub(leftShoulder).Magnitude <= leftReach) return point;
			}
			return shaft.PointToWorldSpace(new Vector3(want, 0, 0));
		};
		const fits = (d: number): boolean => {
			const shaft = base.mul(gripAt(d));
			return shaft.Position.sub(rightShoulder).Magnitude <= rightReach
				&& frontAt(shaft, d).sub(leftShoulder).Magnitude <= leftReach;
		};
		// Shrink the thrust offset toward 0 by bisection until both grips are within reach.
		const requested = thrustOffset(u, back, reach) * scale;
		let thrustD = requested;
		if (!fits(requested)) {
			let lo = 0;
			let hi = requested;
			for (let i = 0; i < 8; i++) {
				const mid = (lo + hi) / 2;
				if (fits(mid)) lo = mid;
				else hi = mid;
			}
			thrustD = lo;
		}
		const grip = gripAt(thrustD);
		idleWeld.C0 = grip.mul(new CFrame(numberAttr(template, "TwoHandSpearSlide", SPEAR_SLIDE) * scale, 0, 0));
		const shaft = base.mul(grip);
		const front = frontAt(shaft, thrustD);
		probeRear.WorldPosition = shaft.Position;
		probeFront.WorldPosition = front;
		gear.SetAttribute("ProbeThrustD", thrustD);
		gear.SetAttribute("ProbeReachR", shaft.Position.sub(rightShoulder).Magnitude / rightReach);
		gear.SetAttribute("ProbeReachL", front.sub(leftShoulder).Magnitude / leftReach);
		savedRight = readPose(right);
		savedLeft = readPose(left);
		const poleRAttr = template?.GetAttribute("TwoHandElbowPoleR");
		const poleLAttr = template?.GetAttribute("TwoHandElbowPoleL");
		const rightPole = (typeIs(poleRAttr, "Vector3") ? poleRAttr : ELBOW_POLE).mul(scale);
		writePose(right, solveArm(right, savedRight, shaft, shaft.Position, rightContact, base.PointToWorldSpace(rightPole), rightFrame, template?.GetAttribute("TwoHandFistFlipR") === true, math.rad(numberAttr(template, "TwoHandGripTiltR", GRIP_TILT_RIGHT))));
		const leftPole = (typeIs(poleLAttr, "Vector3") ? poleLAttr : ELBOW_POLE_LEFT).mul(scale);
		writePose(left, solveArm(left, savedLeft, shaft, front, leftContact, base.PointToWorldSpace(leftPole), leftFrame, template?.GetAttribute("TwoHandFistFlipL") === true, math.rad(numberAttr(template, "TwoHandGripTiltL", GRIP_TILT_LEFT))));
		// The guard turns the upper body 45° to the right, so the head is turned back to face along the spear.
		// The rotation is applied about the neck joint, in the neck's base frame.
		const headPart = neckJoint?.joint.Attachment1?.Parent;
		if (neckJoint !== undefined && headPart?.IsA("BasePart")) {
			savedNeck = neckJoint.joint.Transform;
			const neckBase = fkWorld(neckJoint.base, 0);
			const head = fkWorld(headPart, 0);
			const target = shaft.Position.add(shaft.RightVector.mul(numberAttr(template, "HeadLookDistance", HEAD_LOOK_DISTANCE) * scale));
			const want = target.sub(neckBase.Position).Unit;
			const look = head.LookVector;
			const axis = look.Cross(want);
			if (axis.Magnitude >= EPSILON) {
				const angle = math.min(math.acos(math.clamp(look.Dot(want), -1, 1)), math.rad(numberAttr(template, "HeadLookMax", HEAD_LOOK_MAX)));
				const q = CFrame.fromAxisAngle(axis.Unit, angle);
				const baseRot = neckBase.Rotation;
				neckJoint.joint.Transform = baseRot.Inverse().mul(q).mul(baseRot).mul(savedNeck);
			}
		}
		// Legs: rear (right) foot planted, front (left) foot steps forward along the root's facing with a lift arc.
		for (const [leg, foot] of feet) {
			const front = leg === leftLeg;
			const step = front ? numberAttr(template, "LungeStep", LUNGE_STEP) * scale * lungeK : 0;
			const lift = front ? numberAttr(template, "LungeLift", LUNGE_LIFT) * scale * math.sin(math.pi * lungeK) : 0;
			const goal = foot.add(base.LookVector.mul(step)).add(new Vector3(0, lift, 0));
			const hipBase = fkWorld(leg.hip.Attachment0!, 0);
			const pole = hipBase.Position.add(base.LookVector.mul(4 * scale)).add(base.RightVector.mul((front ? -0.5 : 0.5) * scale));
			savedLegs.push([leg, [leg.hip.Transform, leg.knee.Transform, leg.ankle.Transform]]);
			[leg.hip.Transform, leg.knee.Transform, leg.ankle.Transform] = solveLeg(leg, hipBase, goal, pole);
		}
		setIdleWeld(true);
	});

	return {
		setIdle(active) {
			idle = active;
		},
		thrust() {
			thrustStart = os.clock();
		},
		isThrusting() {
			return thrustProgress() !== undefined;
		},
		destroy() {
			gear.SetAttribute("CapeShift", undefined);
			gear.SetAttribute("CapeLift", undefined);
			for (const undo of fistRestore) undo();
			beforeAnimation.Disconnect();
			afterAnimation.Disconnect();
			restoreArms();
			setIdleWeld(false);
			idleWeld.Destroy();
			probeRear.Destroy();
			probeFront.Destroy();
			probeRightContact.Destroy();
			probeLeftContact.Destroy();
		},
	};
}
