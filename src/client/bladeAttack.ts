/**
 * Procedural one-handed horizontal blade attack for the R15+ outfit body (AnimationConstraint joints). No charge: a tiny
 * counter-move, a fast sweep, a hit-stop on impact, a follow-through with overshoot, then a recovery. Whole body.
 *
 * Timeline (seconds, 0.56 total) and the matching 0..1 phases for the DebugAttackPhase QA freeze:
 *   A anticipation  0.000-0.070  (phase 0.000-0.125)  small counter-move: torso twists left, hand pulled to the left of the chest
 *   B strike        0.070-0.170  (phase 0.125-0.304)  accelerating sweep left -> front, blade points straight forward at the end
 *   C hit-stop      0.170-0.235  (phase 0.304-0.420)  the whole pose is frozen at the impact frame
 *   D follow-though 0.235-0.310  (phase 0.420-0.554)  sweep front -> right with overshoot (arm ends about +105 degrees)
 *   E recover       0.310-0.560  (phase 0.554-1.000)  smooth blend back to the synced idle / run pose
 * Freeze at ATTACK_PHASE_ANTICIPATION_END, ATTACK_PHASE_IMPACT, ATTACK_PHASE_HITSTOP_MID or ATTACK_PHASE_FOLLOW_END.
 *
 * Joints are overridden by writing `Transform` in RunService.PreSimulation: that is after the Animator wrote this
 * frame's mirrored pose and before the constraints are solved, so the override is what gets drawn. Every joint except the
 * IK arm gets an additive world-space rotation on top of the synced pose (see `drive`); the right arm is solved by IK.
 * The blade is NOT left to HoldRot: while attacking, the weld C0 is rebuilt each frame so the blade axis is horizontal.
 */
import { createBladePose } from "./bladePose";

const RunService = game.GetService("RunService");

const T_ANTICIPATION = 0.07;
const T_IMPACT = 0.17;
const T_HITSTOP_END = 0.235;
const T_FOLLOW_END = 0.31;
export const ATTACK_TOTAL = 0.56;
export const ATTACK_PHASE_ANTICIPATION_END = T_ANTICIPATION / ATTACK_TOTAL;
export const ATTACK_PHASE_IMPACT = T_IMPACT / ATTACK_TOTAL;
export const ATTACK_PHASE_HITSTOP_MID = (T_IMPACT + T_HITSTOP_END) / 2 / ATTACK_TOTAL;
export const ATTACK_PHASE_FOLLOW_END = T_FOLLOW_END / ATTACK_TOTAL;

const WEIGHT_RAMP = 0.04; // arm / blade blend ramps in over the first 0.04 s so nothing pops
const OVERSHOOT = 1.5; // ease-out-back strength; about 8% overshoot
const SHAKE_SECONDS = 0.18;
const SHAKE_OFFSET = 0.12; // studs
const SHAKE_ROLL = math.rad(1.5);

type Key = [number, number, number]; // value at: end of anticipation, impact, end of follow-through

const rad = math.rad;
// Right hand (absolute values, used with the arm weight): direction around the shoulder (0 forward, + toward the right), etc.
const ARC: Key = [rad(-55), 0, rad(105)];
const REACH: Key = [0.8, 1, 0.95]; // hand distance from the shoulder, in arm lengths
const RISE: Key = [-0.1, -0.05, 0]; // hand height relative to the shoulder, in arm lengths
const BLADE_LAG: Key = [rad(-70), 0, 0]; // blade direction minus hand direction: the blade trails, then whips through
// Body (additive on the synced pose; angles about the character's own axes, studs along its forward / up).
const HIP_YAW: Key = [rad(8), rad(-10), rad(-25)]; // + = turn left
const WAIST_YAW: Key = [rad(12), rad(-15), rad(-35)];
const LEAN: Key = [0, rad(10), rad(8)]; // forward lean of the upper body
const NECK_TILT: Key = [0, rad(-6), rad(-4)]; // - = look down
const DROP: Key = [0.06, 0.22, 0.18]; // hips lowered (studs, scaled by body scale)
const SHIFT: Key = [-0.04, 0.3, 0.26]; // hips pushed forward
const L_SHOULDER_PITCH: Key = [rad(-10), rad(-35), rad(-40)]; // - = arm swings back
const L_SHOULDER_OUT: Key = [rad(-8), rad(-25), rad(-30)]; // - = arm swings out to the left
const L_ELBOW: Key = [rad(15), rad(40), rad(45)];
const L_HIP: Key = [rad(5), rad(28), rad(25)]; // + = leg forward (left foot steps forward)
const L_KNEE: Key = [rad(8), rad(38), rad(34)];
const R_HIP: Key = [rad(-3), rad(-15), rad(-12)]; // - = leg back
const R_KNEE: Key = [rad(5), rad(22), rad(20)];

export interface BladeAttackOptions {
	/** Called with true when the strike starts and false when the follow-through ends (or the attack is cut short). */
	onSlash?: (active: boolean) => void;
	/** Called once when the strike reaches the impact frame (start of the hit-stop), with the character's forward / right. */
	onImpact?: (forward: Vector3, right: Vector3) => void;
	/** Called once per attack for the blade flame burst (animation mode: ImpactTime - 0.15 s; procedural: when the slash starts). */
	onBurst?: () => void;
	/** Use the old procedural joint posing instead of the AI keyframe animation (default false). */
	procedural?: boolean;
	/** Lord avatar model: the animation track plays on its Animator and syncInfernoBody mirrors it onto the outfit body. */
	lordAvatar?: Model;
}

export type AttackVariant = "A" | "B" | "C";

export interface BladeAttack {
	play(): void;
	update(dt: number): void;
	/** phase 0..1 holds the attack there; ATTACK_FREEZE_AT_IMPACT (2) holds it at the impact frame; undefined / negative resumes. */
	setFreeze(phase?: number): void;
	/** Pick the keyframe animation (animation mode only). */
	setVariant(variant: AttackVariant): void;
	isPlaying(): boolean;
	/** Seconds since the impact frame (advances through the hit-stop too, frozen while the QA freeze holds); huge when not applicable. */
	impactAge(): number;
	destroy(): void;
}

interface Pose {
	weight: number; // arm / blade blend, 0 = synced idle pose, 1 = full attack pose
	arc: number;
	reach: number;
	rise: number;
	blade: number; // blade direction around the grip
	hipYaw: number;
	waistYaw: number;
	lean: number;
	neckTilt: number;
	drop: number;
	shift: number;
	lShoulderPitch: number;
	lShoulderOut: number;
	lElbow: number;
	lHip: number;
	lKnee: number;
	rHip: number;
	rKnee: number;
}

function smooth(x: number): number {
	const t = math.clamp(x, 0, 1);
	return t * t * (3 - 2 * t);
}

function mix(from: number, to: number, t: number): number {
	return from + (to - from) * t;
}

function easeStrike(u: number): number {
	return 0.2 * u + 0.8 * u * u; // accelerating, with a little starting speed so the anticipation does not stall
}

function easeOutBack(u: number): number {
	const s = u - 1;
	return 1 + (OVERSHOOT + 1) * s * s * s + OVERSHOOT * s * s;
}

/** One channel over the whole timeline: v0 at t=0, then the three keys, then vEnd when the recovery is done. */
function sample(key: Key, v0: number, vEnd: number, t: number): number {
	if (t < T_ANTICIPATION) return mix(v0, key[0], smooth(t / T_ANTICIPATION));
	if (t < T_IMPACT) return mix(key[0], key[1], easeStrike((t - T_ANTICIPATION) / (T_IMPACT - T_ANTICIPATION)));
	if (t < T_HITSTOP_END) return key[1];
	if (t < T_FOLLOW_END) return mix(key[1], key[2], easeOutBack((t - T_HITSTOP_END) / (T_FOLLOW_END - T_HITSTOP_END)));
	return mix(key[2], vEnd, smooth((t - T_FOLLOW_END) / (ATTACK_TOTAL - T_FOLLOW_END)));
}

function poseAt(t: number): Pose {
	const hand = (key: Key): number => sample(key, key[0], key[2], t);
	const body = (key: Key): number => sample(key, 0, 0, t);
	let weight = 1;
	if (t < T_ANTICIPATION) weight = smooth(t / WEIGHT_RAMP);
	else if (t >= T_FOLLOW_END) weight = 1 - smooth((t - T_FOLLOW_END) / (ATTACK_TOTAL - T_FOLLOW_END));
	const arc = hand(ARC);
	return {
		weight,
		arc,
		reach: hand(REACH),
		rise: hand(RISE),
		blade: arc + hand(BLADE_LAG),
		hipYaw: body(HIP_YAW),
		waistYaw: body(WAIST_YAW),
		lean: body(LEAN),
		neckTilt: body(NECK_TILT),
		drop: body(DROP),
		shift: body(SHIFT),
		lShoulderPitch: body(L_SHOULDER_PITCH),
		lShoulderOut: body(L_SHOULDER_OUT),
		lElbow: body(L_ELBOW),
		lHip: body(L_HIP),
		lKnee: body(L_KNEE),
		rHip: body(R_HIP),
		rKnee: body(R_KNEE),
	};
}

/** Rotation that turns unit vector `from` onto unit vector `to` by the shortest arc. */
function shortestArc(from: Vector3, to: Vector3): CFrame {
	const dot = math.clamp(from.Dot(to), -1, 1);
	const axis = from.Cross(to);
	if (axis.Magnitude < 1e-4) {
		if (dot > 0) return new CFrame();
		const other = math.abs(from.X) < 0.9 ? Vector3.xAxis : Vector3.yAxis;
		return CFrame.fromAxisAngle(from.Cross(other).Unit, math.pi);
	}
	return CFrame.fromAxisAngle(axis.Unit, math.acos(dot));
}

function findJoint(body: Model, name: string): AnimationConstraint | undefined {
	const joint = body.FindFirstChild(name, true);
	return joint !== undefined && joint.IsA("AnimationConstraint") ? joint : undefined;
}

/** Camera shake for the impact: small high-frequency offset (camera space, studs) plus a roll (radians), decaying over 0.18 s. */
export function impactShake(age: number): { offset: Vector3; roll: number } | undefined {
	if (age < 0 || age >= SHAKE_SECONDS) return undefined;
	const k = (1 - age / SHAKE_SECONDS) * (1 - age / SHAKE_SECONDS);
	const wave = (seed: number): number => math.clamp(math.noise(age * 70, 0.31 + seed * 7.7) * 2.2, -1, 1);
	return {
		offset: new Vector3(wave(1), wave(2), wave(3)).mul(SHAKE_OFFSET * k),
		roll: wave(4) * SHAKE_ROLL * k,
	};
}

export interface ImpactFx {
	/** Place and arm the flash / sparks / ring at `point` (world), sparks flying along `tangent` (the slash direction). */
	trigger(point: Vector3, tangent: Vector3): void;
	/** Drive the visuals from the seconds since the impact (huge = hidden). */
	update(age: number): void;
	destroy(): void;
}

/** Impact flash (light + neon sphere), spark burst and a flat expanding shock ring in the slash (horizontal) plane. */
export function createImpactFx(parent: Instance): ImpactFx {
	function make(name: string, shape: Enum.PartType, size: Vector3, color: Color3): Part {
		const result = new Instance("Part");
		result.Name = name;
		result.Shape = shape;
		result.Size = size;
		result.Color = color;
		result.Material = Enum.Material.Neon;
		result.Anchored = true;
		result.CanCollide = false;
		result.CanTouch = false;
		result.CanQuery = false;
		result.CastShadow = false;
		result.Massless = true;
		result.Transparency = 1;
		result.Parent = parent;
		return result;
	}
	const anchor = make("InfernoImpactAnchor", Enum.PartType.Block, new Vector3(0.2, 0.2, 0.2), Color3.fromRGB(255, 220, 150));
	const light = new Instance("PointLight");
	light.Name = "InfernoImpactLight";
	light.Color = Color3.fromRGB(255, 190, 110);
	light.Range = 10;
	light.Brightness = 0;
	light.Shadows = false;
	light.Parent = anchor;
	const sparkPoint = new Instance("Attachment");
	sparkPoint.Name = "InfernoImpactSparkPoint";
	sparkPoint.Parent = anchor;
	const sparks = new Instance("ParticleEmitter");
	sparks.Name = "InfernoImpactSparks";
	sparks.Enabled = false;
	sparks.Rate = 0;
	sparks.Color = new ColorSequence([
		new ColorSequenceKeypoint(0, Color3.fromRGB(255, 252, 225)),
		new ColorSequenceKeypoint(0.5, Color3.fromRGB(255, 215, 90)),
		new ColorSequenceKeypoint(1, Color3.fromRGB(255, 120, 30)),
	]);
	sparks.Size = new NumberSequence([new NumberSequenceKeypoint(0, 0.28), new NumberSequenceKeypoint(1, 0.04)]);
	sparks.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0), new NumberSequenceKeypoint(0.7, 0.15), new NumberSequenceKeypoint(1, 1)]);
	sparks.Lifetime = new NumberRange(0.15, 0.3);
	sparks.Speed = new NumberRange(12, 20);
	sparks.Drag = 6;
	sparks.SpreadAngle = new Vector2(70, 70);
	sparks.EmissionDirection = Enum.NormalId.Top;
	sparks.LightEmission = 1;
	sparks.LightInfluence = 0;
	sparks.Brightness = 4;
	sparks.Parent = sparkPoint;
	const flashBall = make("InfernoImpactFlash", Enum.PartType.Ball, new Vector3(1, 1, 1), Color3.fromRGB(255, 232, 180));
	const ring = make("InfernoImpactRing", Enum.PartType.Cylinder, new Vector3(0.06, 1, 1), Color3.fromRGB(255, 190, 90));
	let center = new CFrame();

	return {
		trigger(point, tangent) {
			const side = tangent.Cross(Vector3.yAxis);
			const sideDir = side.Magnitude > 0.001 ? side.Unit : Vector3.xAxis;
			anchor.CFrame = CFrame.fromMatrix(point, sideDir, tangent.Unit);
			center = new CFrame(point);
			sparks.Emit(35);
		},
		update(age) {
			const flashU = math.clamp(age / 0.12, 0, 1);
			light.Brightness = age < 0 ? 0 : 6 * (1 - flashU) * (1 - flashU);
			if (age < 0 || age >= 0.2) {
				flashBall.Transparency = 1;
				ring.Transparency = 1;
				return;
			}
			const ballSize = mix(0.5, 2.2, 1 - (1 - flashU) * (1 - flashU));
			flashBall.Size = new Vector3(ballSize, ballSize, ballSize);
			flashBall.CFrame = center;
			flashBall.Transparency = 0.1 + 0.9 * flashU;
			const ringU = math.clamp(age / 0.15, 0, 1);
			const ringSize = mix(0.3, 4.5, 1 - (1 - ringU) * (1 - ringU));
			ring.Size = new Vector3(0.06, ringSize, ringSize);
			ring.CFrame = center.mul(CFrame.Angles(0, 0, math.pi / 2)); // cylinder axis up: a flat disc in the horizontal slash plane
			ring.Transparency = 0.3 + 0.7 * ringU;
		},
		destroy() {
			anchor.Destroy();
			flashBall.Destroy();
			ring.Destroy();
		},
	};
}

export function createProceduralBladeAttack(body: Model, _blade: BasePart, bladeWeld: Weld, opts: BladeAttackOptions = {}): BladeAttack {
	const bodyRoot = body.FindFirstChild("HumanoidRootPart");
	const hand = bladeWeld.Part0;
	const holdFrame = bladeWeld.C0;
	// The 15 standard R15 joints; the attack drives the ones used below and leaves the wrists to the synced animation.
	const rootJoint = findJoint(body, "Root");
	const waist = findJoint(body, "Waist");
	const neck = findJoint(body, "Neck");
	const shoulder = findJoint(body, "RightShoulder");
	const elbow = findJoint(body, "RightElbow");
	const leftShoulder = findJoint(body, "LeftShoulder");
	const leftElbow = findJoint(body, "LeftElbow");
	const leftHip = findJoint(body, "LeftHip");
	const leftKnee = findJoint(body, "LeftKnee");
	const leftAnkle = findJoint(body, "LeftAnkle");
	const rightHip = findJoint(body, "RightHip");
	const rightKnee = findJoint(body, "RightKnee");
	const rightAnkle = findJoint(body, "RightAnkle");
	const unit = body.GetScale();

	// Limb vectors in the child attachment's space: shoulder -> elbow and elbow -> wrist. Their lengths feed the 2-bone IK.
	let armReady = false;
	let upperLocal = Vector3.zero;
	let foreLocal = Vector3.zero;
	if (shoulder?.Attachment0 !== undefined && shoulder.Attachment1 !== undefined && elbow?.Attachment0 !== undefined
		&& elbow.Attachment1 !== undefined) {
		const wrist = elbow.Part1?.FindFirstChild("RightWristRigAttachment");
		if (wrist !== undefined && wrist.IsA("Attachment")) {
			upperLocal = shoulder.Attachment1.CFrame.PointToObjectSpace(elbow.Attachment0.CFrame.Position);
			foreLocal = elbow.Attachment1.CFrame.PointToObjectSpace(wrist.CFrame.Position);
			armReady = upperLocal.Magnitude > 0.05 && foreLocal.Magnitude > 0.05;
		}
	}

	let playing = false;
	let destroyed = false;
	let time = 0;
	let frozen: number | undefined;
	let inSlash = false;
	let impacted = false;
	let pose = poseAt(0);
	let previousHand: CFrame | undefined;
	let offsetPrev = Vector3.zero; // world offset of the pelvis applied last frame
	// Total world rotation applied to each driven joint's child last frame; children use the change since then, because
	// their parent part's CFrame (read in PreSimulation) is still last frame's solve.
	const applied = new Map<string, CFrame>();

	function setSlash(active: boolean): void {
		if (active === inSlash) return;
		inSlash = active;
		opts.onSlash?.(active);
		if (active) opts.onBurst?.();
	}

	function syncImpact(): void {
		if (time < T_IMPACT) {
			impacted = false;
			return;
		}
		if (impacted) return;
		impacted = true;
		if (bodyRoot !== undefined && bodyRoot.IsA("BasePart")) opts.onImpact?.(bodyRoot.CFrame.LookVector, bodyRoot.CFrame.RightVector);
	}

	function finish(): void {
		playing = false;
		applied.clear();
		offsetPrev = Vector3.zero;
		previousHand = undefined;
		impacted = false;
		pose = poseAt(0);
		bladeWeld.C0 = holdFrame;
		setSlash(false);
	}

	/** Change of the total rotation applied at `name` since last frame (world space), remembering `now`. */
	function track(name: string, now: CFrame): CFrame {
		const before = applied.get(name) ?? new CFrame();
		applied.set(name, now);
		return now.mul(before.Inverse());
	}

	/**
	 * Add the world-space rotation `own` (about the joint) on top of the synced pose of `joint`; `parentStep` is this frame's
	 * change of the parent's applied rotation. `offsetWorld` translates the child (used for the pelvis only).
	 */
	function drive(joint: AnimationConstraint | undefined, own: CFrame, parentStep: CFrame, offsetWorld?: Vector3): void {
		if (joint?.Part0 === undefined || joint.Attachment0 === undefined) return;
		const parent = parentStep.mul(joint.Part0.CFrame.Rotation).mul(joint.Attachment0.CFrame.Rotation);
		const synced = joint.Transform;
		const shift = offsetWorld === undefined ? Vector3.zero : parent.VectorToObjectSpace(offsetWorld);
		joint.Transform = new CFrame(synced.Position.add(shift)).mul(parent.Inverse().mul(own).mul(parent).mul(synced.Rotation));
	}

	function apply(): void {
		if (!playing || destroyed || bodyRoot === undefined || !bodyRoot.IsA("BasePart") || hand === undefined) return;
		const rootCF = bodyRoot.CFrame;
		const forward = rootCF.LookVector;
		const right = rootCF.RightVector;
		const up = Vector3.yAxis;
		const basis = rootCF.Rotation;
		const inverse = basis.Inverse();
		const pitch = (angle: number): CFrame => basis.mul(CFrame.Angles(angle, 0, 0)).mul(inverse); // about the character's right axis
		const yaw = (angle: number): CFrame => basis.mul(CFrame.Angles(0, angle, 0)).mul(inverse); // about world up
		const roll = (angle: number): CFrame => basis.mul(CFrame.Angles(0, 0, angle)).mul(inverse); // about the forward axis
		const none = new CFrame();

		// Pelvis: crouch and push forward, twist with the hips.
		const offsetNow = forward.mul(pose.shift * unit).sub(up.mul(pose.drop * unit));
		const offsetStep = offsetNow.sub(offsetPrev);
		offsetPrev = offsetNow;
		const rHipYaw = yaw(pose.hipYaw);
		const stepLower = track("lower", rHipYaw);
		drive(rootJoint, rHipYaw, none, offsetNow);

		// Waist: twist and lean forward; neck counter-rotates so the head follows the slash.
		const rWaist = yaw(pose.waistYaw).mul(pitch(-pose.lean));
		const stepUpper = track("upper", rWaist.mul(rHipYaw));
		drive(waist, rWaist, stepLower);
		drive(neck, yaw(-0.5 * (pose.hipYaw + pose.waistYaw)).mul(pitch(0.6 * pose.lean + pose.neckTilt)), stepUpper);

		// Left arm counterbalances: swings back and out, elbow bent.
		const rLeftShoulder = pitch(pose.lShoulderPitch).mul(roll(pose.lShoulderOut));
		const stepLeftShoulder = track("lShoulder", rLeftShoulder.mul(rWaist).mul(rHipYaw));
		drive(leftShoulder, rLeftShoulder, stepUpper);
		drive(leftElbow, pitch(pose.lElbow), stepLeftShoulder);

		// Legs: left foot steps forward, right leg trails. The hip cancels the pelvis twist so the legs swing in the
		// character's own forward plane, and the ankle cancels hip + knee so the foot keeps its synced orientation.
		const legs: [AnimationConstraint | undefined, AnimationConstraint | undefined, AnimationConstraint | undefined, string, number, number][] = [
			[leftHip, leftKnee, leftAnkle, "left", pose.lHip, pose.lKnee],
			[rightHip, rightKnee, rightAnkle, "right", pose.rHip, pose.rKnee],
		];
		for (const [hipJoint, kneeJoint, ankleJoint, side, hipAngle, kneeAngle] of legs) {
			const rHipLeg = pitch(hipAngle).mul(yaw(-pose.hipYaw));
			const totalHip = rHipLeg.mul(rHipYaw);
			const stepHip = track(`${side}Hip`, totalHip);
			drive(hipJoint, rHipLeg, stepLower);
			const rKnee = pitch(-kneeAngle);
			const totalKnee = rKnee.mul(totalHip);
			const stepKnee = track(`${side}Knee`, totalKnee);
			drive(kneeJoint, rKnee, stepHip);
			drive(ankleJoint, totalKnee.Inverse(), stepKnee);
		}

		// Right arm: 2-bone IK toward a hand target on the sweep circle, blended onto the synced pose by `weight`.
		if (armReady && shoulder?.Part0 !== undefined && shoulder.Part1 !== undefined && shoulder.Attachment0 !== undefined
			&& shoulder.Attachment1 !== undefined && elbow?.Attachment0 !== undefined && elbow.Attachment1 !== undefined) {
			const upper = upperLocal.Magnitude;
			const fore = foreLocal.Magnitude;
			// The shoulder part still holds last frame's solve: carry its position forward by this frame's torso step.
			let shoulderPos = shoulder.Part1.CFrame.mul(shoulder.Attachment1.CFrame).Position;
			if (waist?.Part1 !== undefined && waist.Attachment1 !== undefined) {
				const pivot = waist.Part1.CFrame.mul(waist.Attachment1.CFrame).Position;
				shoulderPos = pivot.add(stepUpper.VectorToWorldSpace(shoulderPos.sub(pivot)));
			}
			shoulderPos = shoulderPos.add(offsetStep);
			const arm = upper + fore;
			const radial = forward.mul(math.cos(pose.arc)).add(right.mul(math.sin(pose.arc)));
			const toHand = radial.mul(pose.reach * arm).add(up.mul(pose.rise * arm));
			const dist = math.clamp(toHand.Magnitude, math.abs(upper - fore) + 0.1, arm * 0.995);
			const along = toHand.Unit;
			const pole = up.mul(-1).add(right.mul(0.45));
			const poleSide = pole.sub(along.mul(pole.Dot(along)));
			const side = poleSide.Magnitude > 0.001 ? poleSide.Unit : right;
			const cosA = math.clamp((upper * upper + dist * dist - fore * fore) / (2 * upper * dist), -1, 1);
			const upperDir = along.mul(cosA).add(side.mul(math.sqrt(1 - cosA * cosA)));
			const elbowPos = shoulderPos.add(upperDir.mul(upper));
			const foreDir = shoulderPos.add(along.mul(dist)).sub(elbowPos).Unit;

			// Shoulder: swing the synced upper arm onto upperDir (shortest arc keeps the animation's twist).
			const shoulderParent = stepUpper.mul(shoulder.Part0.CFrame.Rotation).mul(shoulder.Attachment0.CFrame.Rotation);
			const shoulderSynced = shoulder.Transform;
			const shoulderCurrent = shoulderParent.mul(shoulderSynced.Rotation);
			const shoulderTarget = shortestArc(shoulderCurrent.VectorToWorldSpace(upperLocal.Unit), upperDir).mul(shoulderCurrent);
			const shoulderFinal = shoulderCurrent.Lerp(shoulderTarget, pose.weight);
			shoulder.Transform = new CFrame(shoulderSynced.Position).mul(shoulderParent.Inverse().mul(shoulderFinal));

			// Elbow: same idea for the forearm, parented to the upper arm we just posed.
			const upperRot = shoulderFinal.mul(shoulder.Attachment1.CFrame.Rotation.Inverse());
			const elbowParent = upperRot.mul(elbow.Attachment0.CFrame.Rotation);
			const elbowSynced = elbow.Transform;
			const elbowCurrent = elbowParent.mul(elbowSynced.Rotation);
			const elbowTarget = shortestArc(elbowCurrent.VectorToWorldSpace(foreLocal.Unit), foreDir).mul(elbowCurrent);
			const elbowFinal = elbowCurrent.Lerp(elbowTarget, pose.weight);
			elbow.Transform = new CFrame(elbowSynced.Position).mul(elbowParent.Inverse().mul(elbowFinal));
		}

		// Blade: horizontal axis along `pose.blade`, edge leading the sweep, grip kept in the fist. The hand CFrame is the
		// previous solve's, so extrapolate it by its last step to cancel most of the one-frame lag.
		const handNow = hand.CFrame;
		const handPredicted = previousHand === undefined ? handNow : handNow.mul(previousHand.Inverse()).mul(handNow);
		previousHand = handNow;
		const bladeDir = forward.mul(math.cos(pose.blade)).add(right.mul(math.sin(pose.blade)));
		const edgeDir = forward.mul(-math.sin(pose.blade)).add(right.mul(math.cos(pose.blade)));
		const grip = CFrame.fromMatrix(handPredicted.mul(holdFrame).Position, bladeDir, edgeDir, bladeDir.Cross(edgeDir));
		bladeWeld.C0 = holdFrame.Lerp(handPredicted.Inverse().mul(grip), pose.weight);
	}

	const connection = RunService.PreSimulation.Connect(apply);

	function setTime(target: number): void {
		time = target;
		pose = poseAt(time);
		setSlash(time >= T_ANTICIPATION && time < T_FOLLOW_END);
		syncImpact();
	}

	return {
		play() {
			if (destroyed) return;
			playing = true;
			previousHand = undefined;
			impacted = false;
			setTime(0);
		},
		update(dt) {
			if (!playing || destroyed) return;
			const upcoming = frozen === undefined ? time + dt : math.min(frozen * ATTACK_TOTAL, ATTACK_TOTAL - 0.001);
			if (upcoming >= ATTACK_TOTAL) {
				finish();
				return;
			}
			setTime(upcoming);
		},
		setFreeze(phase) {
			if (destroyed) return;
			if (phase === undefined || phase < 0) {
				frozen = undefined;
				return;
			}
			frozen = math.clamp(phase, 0, 1);
			if (!playing) {
				playing = true;
				previousHand = undefined;
			}
			setTime(math.min(frozen * ATTACK_TOTAL, ATTACK_TOTAL - 0.001));
		},
		setVariant(_variant) {},
		isPlaying() {
			return playing;
		},
		impactAge() {
			return playing && time >= T_IMPACT ? time - T_IMPACT : math.huge;
		},
		destroy() {
			if (destroyed) return;
			destroyed = true;
			connection.Disconnect();
			playing = false;
			if (bladeWeld.Parent !== undefined) bladeWeld.C0 = holdFrame;
		},
	};
}

/** DebugAttackPhase value that freezes the animation at its ImpactTime. */
export const ATTACK_FREEZE_AT_IMPACT = 2;

const HITSTOP_SECONDS = 0.065;
const SLASH_BEFORE = 0.2; // trails on from ImpactTime - 0.2 ...
const SLASH_AFTER = 0.12; // ... to ImpactTime + 0.12
const BURST_BEFORE = 0.15;
const FADE_IN = 0.05;
const FADE_OUT = 0.15;

/**
 * Animation-driven attack: plays LookMeshes.inferno_anims.slash_<variant> on the LORD avatar's Animator (opts.lordAvatar)
 * at Action4 priority. The set parts (helmet, pauldrons...) are welded to the hidden lord body, so they move with it;
 * syncInfernoBody mirrors every playing lord track (priority, looped, TimePosition, weight, speed 0) onto the outfit body.
 */
export function createAnimBladeAttack(body: Model, _blade: BasePart, bladeWeld: Weld, asset: string, opts: BladeAttackOptions = {}): BladeAttack {
	const bodyRoot = body.FindFirstChild("HumanoidRootPart");
	const holdFrame = bladeWeld.C0;
	const animModel = opts.lordAvatar ?? body;
	const humanoid = animModel.FindFirstChildOfClass("Humanoid");
	const host: Instance = humanoid ?? animModel.FindFirstChildOfClass("AnimationController") ?? animModel;
	const animator = host.FindFirstChildOfClass("Animator") ?? new Instance("Animator", host);
	const animsFolder = game.GetService("ReplicatedStorage").FindFirstChild("LookMeshes")?.FindFirstChild("inferno_anims");
	const weaponTemplate = game.GetService("ReplicatedStorage").FindFirstChild("LookMeshes")?.FindFirstChild(asset);

	let variant: AttackVariant = "B";
	let speed = 1; // Speed attribute of the Animation (playback rate), read at play()
	const tracks = new Map<string, AnimationTrack>();
	let current: AnimationTrack | undefined;
	let impactTime = 0.7;
	let length = 0.967;
	let windupEnd = 0; // animation time where the wind-up ends and the forward swing begins
	let windupSpeed = 1; // playback multiplier for the wind-up, read at play()
	let windupActive = false;
	let playing = false;
	let destroyed = false;
	let frozen: number | undefined; // seconds
	let impacted = false;
	let burst = false;
	let inSlash = false;
	let hitstop = 0;
	let sinceImpact = math.huge;
	let holdRot: CFrame | undefined; // AttackHoldRot of the weapon template, read at play()

	function trackFor(name: AttackVariant): AnimationTrack | undefined {
		const cached = tracks.get(name);
		if (cached !== undefined) return cached;
		const anim = animsFolder?.FindFirstChild(`slash_${name}`);
		if (anim === undefined || !anim.IsA("Animation")) return undefined;
		const loaded = animator.LoadAnimation(anim);
		loaded.Priority = Enum.AnimationPriority.Action4;
		loaded.Looped = false;
		tracks.set(name, loaded);
		return loaded;
	}

	// Animation attributes: ImpactTime, Duration, Speed (playback rate), WindupEnd (optional, animation seconds; default 0.5 * ImpactTime), WindupSpeed (optional wind-up playback multiplier; default 2.5, 1 = original speed).
	function readTiming(): void {
		const anim = animsFolder?.FindFirstChild(`slash_${variant}`);
		const impactAttr = anim?.GetAttribute("ImpactTime");
		const durationAttr = anim?.GetAttribute("Duration");
		impactTime = typeIs(impactAttr, "number") ? impactAttr : 0.7;
		const speedAttr = anim?.GetAttribute("Speed");
		speed = typeIs(speedAttr, "number") && speedAttr > 0 ? speedAttr : 1;
		length = current !== undefined && current.Length > 0 ? current.Length : typeIs(durationAttr, "number") ? durationAttr : 0.967;
		const windupAttr = anim?.GetAttribute("WindupEnd");
		const windupWanted = typeIs(windupAttr, "number") ? windupAttr : 0.5 * impactTime;
		windupEnd = math.clamp(windupWanted, 0, math.max(impactTime - 0.05, 0));
		const windupSpeedAttr = anim?.GetAttribute("WindupSpeed");
		windupSpeed = typeIs(windupSpeedAttr, "number") && windupSpeedAttr > 0 ? windupSpeedAttr : 2.5;
		const rot = weaponTemplate?.GetAttribute("AttackHoldRot");
		holdRot = typeIs(rot, "Vector3") ? CFrame.Angles(math.rad(rot.X), math.rad(rot.Y), math.rad(rot.Z)) : undefined;
	}

	function setSlash(active: boolean): void {
		if (active === inSlash) return;
		inSlash = active;
		opts.onSlash?.(active);
	}

	function fireImpact(): void {
		impacted = true;
		sinceImpact = 0;
		if (bodyRoot !== undefined && bodyRoot.IsA("BasePart")) opts.onImpact?.(bodyRoot.CFrame.LookVector, bodyRoot.CFrame.RightVector);
	}

	/** Slash trails, burst and impact for the animation time `t` (not called for a QA freeze that jumps backwards, see setFreeze). */
	function syncEvents(t: number): void {
		setSlash(t >= impactTime - SLASH_BEFORE && t < impactTime + SLASH_AFTER);
		if (!burst && t >= impactTime - BURST_BEFORE) {
			burst = true;
			opts.onBurst?.();
		}
		if (!impacted && t >= impactTime) fireImpact();
	}

	function finish(): void {
		playing = false;
		windupActive = false;
		hitstop = 0;
		impacted = false;
		burst = false;
		sinceImpact = math.huge;
		setSlash(false);
		if (bladeWeld.Parent !== undefined) bladeWeld.C0 = holdFrame;
	}

	return {
		play() {
			if (destroyed) return;
			if (current !== undefined && current.IsPlaying) current.Stop(0);
			current = trackFor(variant);
			readTiming();
			if (current === undefined) return;
			frozen = undefined;
			impacted = false;
			burst = false;
			hitstop = 0;
			sinceImpact = math.huge;
			setSlash(false);
			current.Play(FADE_IN, 1, speed * windupSpeed);
			current.TimePosition = 0;
			current.AdjustSpeed(speed * windupSpeed);
			windupActive = windupEnd > 0;
			playing = true;
		},
		update(dt) {
			if (destroyed) return;
			const track = current;
			if (!playing || track === undefined) return;
			if (windupActive && track.TimePosition >= windupEnd) {
				// Wind-up done: swing at the normal Speed.
				windupActive = false;
				track.AdjustSpeed(speed);
			}
			if (bladeWeld.Parent !== undefined) {
				bladeWeld.C0 = holdRot === undefined ? holdFrame : holdFrame.Lerp(holdFrame.mul(holdRot), math.clamp(track.WeightCurrent, 0, 1));
			}
			if (frozen !== undefined) {
				sinceImpact = impacted ? math.max(0, frozen - impactTime) : math.huge;
				return;
			}
			if (impacted) sinceImpact += dt;
			if (hitstop > 0) {
				hitstop -= dt;
				if (hitstop <= 0) track.AdjustSpeed(speed);
				return;
			}
			const t = track.TimePosition;
			const wasImpacted = impacted;
			syncEvents(t);
			if (!wasImpacted && impacted) {
				// Impact frame reached this tick: hold the pose.
				hitstop = HITSTOP_SECONDS;
				track.AdjustSpeed(0);
				return;
			}
			if (t >= length - FADE_OUT || !track.IsPlaying) {
				track.Stop(FADE_OUT);
				finish();
			}
		},
		setFreeze(phase) {
			if (destroyed) return;
			const track = current ?? trackFor(variant);
			if (phase === undefined || phase < 0) {
				frozen = undefined;
				if (track !== undefined && playing) track.AdjustSpeed(speed);
				return;
			}
			if (track === undefined) return;
			current = track;
			readTiming();
			const t = phase === ATTACK_FREEZE_AT_IMPACT ? impactTime : math.clamp(phase, 0, 1) * length;
			frozen = math.min(t, length - 0.001);
			hitstop = 0;
			windupActive = false;
			if (!track.IsPlaying) track.Play(0, 1, 0);
			track.AdjustSpeed(0);
			track.TimePosition = frozen;
			playing = true;
			// Events as they would stand at this time; a freeze before the impact re-arms it.
			impacted = false;
			burst = false;
			syncEvents(frozen);
			sinceImpact = impacted ? frozen - impactTime : math.huge;
		},
		setVariant(choice) {
			variant = choice;
		},
		isPlaying() {
			return playing;
		},
		impactAge() {
			return playing ? sinceImpact : math.huge;
		},
		destroy() {
			if (destroyed) return;
			destroyed = true;
			for (const [_, track] of tracks) track.Stop(0);
			playing = false;
			if (bladeWeld.Parent !== undefined) bladeWeld.C0 = holdFrame;
		},
	};
}

/** `asset` is the blade's LookMeshes template name (warlordWeapons WeaponDef.asset); its Slash* attributes pick the attack. */
export function createBladeAttack(body: Model, blade: BasePart, bladeWeld: Weld, asset: string, opts: BladeAttackOptions = {}): BladeAttack {
	const weaponTemplate = game.GetService("ReplicatedStorage").FindFirstChild("LookMeshes")?.FindFirstChild(asset);
	const mode = weaponTemplate?.GetAttribute("SlashMode");
	if (mode === "anim") return createAnimBladeAttack(body, blade, bladeWeld, asset, opts);
	if (mode === "proc1" || opts.procedural === true) return createProceduralBladeAttack(body, blade, bladeWeld, opts);
	return createBladePose(body, blade, bladeWeld, weaponTemplate, opts);
}
