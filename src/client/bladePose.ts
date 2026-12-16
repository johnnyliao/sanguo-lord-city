/**
 * Procedural full-body forehand slash for a one-hand blade (the dragon-flame broadsword today) on the R15+ outfit body.
 * The blade leads and the hand follows ("blade carries hand, hand carries arm"): every frame a grip frame G is built in world
 * space from a grip point and the wanted blade / edge directions, the hand part is placed at G * C0^-1 (the blade weld C0 / C1
 * are never touched, so the blade is always really in the fist), the wrist pivot follows from the hand, and a 2-bone IK
 * solves shoulder and elbow (pure hinge). The wrist takes the remaining rotation.
 *
 * Timeline (seconds, defaults; every value can be overridden by a Slash* attribute on the weapon template passed in, read per play()):
 *   WINDUP   0.000-0.160  (phase 0.000-0.235)  key W: blade behind the right shoulder, torso twisted right, left arm guards
 *   STRIKE   0.160-0.260  (phase 0.235-0.382)  accelerating forehand sweep W -> M (0.21, grip in front of the right shoulder) -> I;
 *                                              hips, chest, arm in a delayed chain, left foot steps forward (lands 0.22), right foot is locked
 *   HITSTOP  0.260-0.325  (phase 0.382-0.478)  the whole pose is frozen at the impact frame, key I (onImpact fires at 0.26)
 *   FOLLOW   0.325-0.455  (phase 0.478-0.669)  ease-out-back follow-through to key F
 *   RECOVER  0.455-0.535  (phase 0.669-0.787)  key F -> key R (blade lifted in front of the chest), then the weight fades to idle until 0.68
 * The key blade orientations (yaw / pitch / roll) are searched at play() around the design values: least wrist swing and a
 * blade that stays clear of the body; the result is cached while the inputs do not change.
 * onBurst fires at WINDUP - 0.05 s, onSlash(true) at WINDUP, onSlash(false) at FOLLOW end.
 * QA: OutfitBody attribute SlashFreeze (0..1 holds that phase, < 0 or absent = normal), SlashPlayNonce (a new value plays),
 * debug output on OutfitBody: SlashDbgPhase, SlashDbgClamp, SlashDbgWristSwing, SlashDbgWristTwist.
 *
 * Joints are driven by writing `Transform` in RunService.PreSimulation (after the Animator wrote the synced pose, before the
 * constraints are solved); the synced values are restored in PreAnimation. While the root moves faster than 2 studs/s the
 * leg layer is off (upper body only) so feet are not locked while running.
 */
import type { BladeAttack, BladeAttackOptions } from "./bladeAttack";
import { LORD_SWORD_ACTIVE_FROM, LORD_SWORD_ACTIVE_TO, LORD_SWORD_SECOND_DELAY, TICK_HZ } from "shared/combat/constants";
import { findJoint, findLeg, hingeFrame, numberAttr, placeElbow, smooth, solveLeg, twistAbout } from "./warlordRig";
import type { Leg } from "./warlordRig";

const RunService = game.GetService("RunService");
const IS_STUDIO = RunService.IsStudio();

const DEF = { windupEnd: 0.16, mid: 0.21, impact: 0.26, hitstopEnd: 0.325, followEnd: 0.455, recoverKey: 0.08, total: 0.68 };
export const SLASH_PHASE_WINDUP_END = DEF.windupEnd / DEF.total;
export const SLASH_PHASE_IMPACT = DEF.impact / DEF.total;
export const SLASH_PHASE_FOLLOW_END = DEF.followEnd / DEF.total;

const K = {
	eps: 0.001,
	freezeAtImpact: 2, // same value as ATTACK_FREEZE_AT_IMPACT in bladeAttack.ts (not imported: that would be a require cycle)
	overshoot: 1.5, // ease-out-back strength; about 8% overshoot
	reachLimit: 0.97, // wrist may be at most this fraction of the arm length from the shoulder
	chestDelay: 0.02,
	armDelay: 0.04,
	burstBefore: 0.05,
	runSpeed: 2, // studs/s above which the leg layer is off
	gateSeconds: 0.1, // leg layer fade time when the run state changes
	wristTwistFree: math.rad(60), // twist the wrist keeps; the forearm takes the rest
	stepLand: 0.22,
	stepOut: 10, // degrees, left foot turns outward
	stepLift: 0.25,
	recoverLift: 0.2,
	sideShift: 0.15,
	backShift: 0.1,
	legFade: 0.06, // leg layer fade in / out time (s); the pelvis offset is zero during it
	swingGoal: 25, // degrees: key search target for the wrist swing
	maxReach: 0.98, // leg reach (hip to ankle goal / leg length) above this shrinks the pelvis offset
	followDrop: 0.5, // pelvis drop in the follow-through as a fraction of the impact drop (keeps the cape off the floor)
	headForward: 8,
	headTipMix: 0.3,
	leftShoulder: [50, -35, -35],
	leftElbow: [25, 60, 60],
};

interface Cfg {
	tW: number;
	tM: number;
	tI: number;
	tH: number;
	tF: number;
	tR: number;
	tT: number;
	gripW: Vector3;
	gripI: Vector3;
	gripF: Vector3;
	gripM: Vector3;
	gripR: Vector3;
	bladeW: Vector3;
	bladeI: Vector3;
	bladeF: Vector3;
	bladeM: Vector3;
	bladeR: Vector3;
	hipYaw: Vector3;
	waistYaw: Vector3;
	lean: Vector3;
	step: number;
	lungeForward: number;
	lungeDrop: number;
	pole: Vector3;
	lagPow: number;
	headMax: number;
}

function vectorAttr(source: Instance | undefined, name: string, fallback: Vector3): Vector3 {
	const value = source?.GetAttribute(name);
	return typeIs(value, "Vector3") ? value : fallback;
}

function readCfg(template: Instance | undefined): Cfg {
	const tW = numberAttr(template, "SlashWindupEnd", DEF.windupEnd);
	const tI = math.max(numberAttr(template, "SlashImpact", DEF.impact), tW + 0.05);
	const tH = math.max(numberAttr(template, "SlashHitstopEnd", DEF.hitstopEnd), tI);
	const tF = math.max(numberAttr(template, "SlashFollowEnd", DEF.followEnd), tH + 0.02);
	const tM = math.clamp(numberAttr(template, "SlashMid", DEF.mid), tW + K.armDelay + 0.02, tI - 0.02);
	const tR = tF + math.max(numberAttr(template, "SlashRecoverKey", DEF.recoverKey), 0.02);
	const tT = math.max(numberAttr(template, "SlashTotal", DEF.total), tR + 0.05);
	return {
		tW, tM, tI, tH, tF, tR, tT,
		gripW: vectorAttr(template, "SlashGripW", new Vector3(0.35, 0.15, -0.45)),
		gripI: vectorAttr(template, "SlashGripI", new Vector3(-0.35, -0.15, 0.8)),
		gripF: vectorAttr(template, "SlashGripF", new Vector3(-0.85, -0.15, 0.3)),
		gripM: vectorAttr(template, "SlashGripM", new Vector3(0.45, 0, 0.55)),
		gripR: vectorAttr(template, "SlashGripR", new Vector3(-0.2, 0, 0.6)),
		bladeW: vectorAttr(template, "SlashBladeW", new Vector3(160, 20, 0)),
		bladeI: vectorAttr(template, "SlashBladeI", new Vector3(0, 0, 0)),
		bladeF: vectorAttr(template, "SlashBladeF", new Vector3(-120, -5, 0)),
		bladeM: vectorAttr(template, "SlashBladeM", new Vector3(100, 5, 0)),
		bladeR: vectorAttr(template, "SlashBladeR", new Vector3(-30, 30, 0)),
		hipYaw: vectorAttr(template, "SlashHipYaw", new Vector3(-15, 15, 30)),
		waistYaw: vectorAttr(template, "SlashWaistYaw", new Vector3(-25, 20, 40)),
		lean: vectorAttr(template, "SlashLean", new Vector3(-3, 10, 5)),
		step: numberAttr(template, "SlashStep", 1.1),
		lungeForward: numberAttr(template, "SlashLungeForward", 0.6),
		lungeDrop: numberAttr(template, "SlashLungeDrop", 0.3),
		pole: vectorAttr(template, "SlashElbowPole", new Vector3(1, -1, 0)),
		lagPow: numberAttr(template, "SlashBladeLagPow", 1.3),
		headMax: numberAttr(template, "SlashHeadMax", 60),
	};
}

function mix(from: number, to: number, t: number): number {
	return from + (to - from) * t;
}

function easeStrike(u: number): number {
	return 0.15 * u + 0.85 * u * u;
}

function easeOutBack(u: number): number {
	const s = u - 1;
	return 1 + (K.overshoot + 1) * s * s * s + K.overshoot * s * s;
}

/**
 * Body channel over the whole timeline (0 at both ends): key values at the end of wind-up, impact and follow-through.
 * `delay` = start delay of the strike; the wind-up eases in from `startAt`, the final fade (after key R) ends at `endAt`.
 */
function bodyChan(c: Cfg, kw: number, ki: number, kf: number, t: number, delay: number, startAt = 0, endAt?: number): number {
	if (t < c.tW) return kw * smooth((t - startAt) / math.max(c.tW - startAt, 0.01));
	if (t < c.tI) return mix(kw, ki, easeStrike(math.clamp((t - c.tW - delay) / math.max(c.tI - c.tW - delay, 0.01), 0, 1)));
	if (t < c.tH) return ki;
	if (t < c.tF) return mix(ki, kf, easeOutBack((t - c.tH) / (c.tF - c.tH)));
	return kf * (1 - smooth((t - c.tR) / math.max((endAt ?? c.tT) - c.tR, 0.01)));
}

function weightAt(c: Cfg, t: number): number {
	if (t < c.tW) return smooth(t / c.tW);
	if (t < c.tR) return 1;
	return 1 - smooth((t - c.tR) / (c.tT - c.tR));
}

interface PathState {
	a: number; // key index (0 W, 1 M, 2 I, 3 F, 4 R) the path starts at
	b: number; // key index it runs to
	k: number; // progress along the path (may exceed 1 for the overshoot)
	bladeK: number; // blade direction progress (lags the hand during the strike)
}

function pathAt(c: Cfg, t: number): PathState {
	if (t < c.tW + K.armDelay) return { a: 0, b: 1, k: 0, bladeK: 0 };
	if (t < c.tI) {
		const span = math.max(c.tI - c.tW - K.armDelay, 0.01);
		const e = easeStrike(math.clamp((t - c.tW - K.armDelay) / span, 0, 1));
		const eM = easeStrike(math.clamp((c.tM - c.tW - K.armDelay) / span, 0.05, 0.95));
		const first = e < eM;
		const k = first ? e / eM : (e - eM) / (1 - eM);
		return { a: first ? 0 : 1, b: first ? 1 : 2, k, bladeK: math.pow(k, c.lagPow) };
	}
	if (t < c.tH) return { a: 2, b: 3, k: 0, bladeK: 0 };
	if (t < c.tF) {
		const k = easeOutBack((t - c.tH) / (c.tF - c.tH));
		return { a: 2, b: 3, k, bladeK: k };
	}
	if (t < c.tR) {
		const k = smooth((t - c.tF) / (c.tR - c.tF));
		return { a: 3, b: 4, k, bladeK: k };
	}
	return { a: 3, b: 4, k: 1, bladeK: 1 };
}

/** Arc from vector a to vector b: the direction turns along the shortest arc about the origin, the length is lerped (no straight line through the body). */
function slerpVec(a: Vector3, b: Vector3, t: number): Vector3 {
	const mag = mix(a.Magnitude, b.Magnitude, t);
	if (a.Magnitude < K.eps || b.Magnitude < K.eps) return a.Lerp(b, t);
	const da = a.Unit;
	const db = b.Unit;
	const axis = da.Cross(db);
	if (axis.Magnitude < 1e-4) return da.mul(mag);
	const angle = math.acos(math.clamp(da.Dot(db), -1, 1)) * t;
	return CFrame.fromAxisAngle(axis.Unit, angle).VectorToWorldSpace(da).mul(mag);
}

/** Rotation by `delta` (world space) expressed in the joint frame whose parent attachment world frame is `parent`. */
function inFrame(parent: CFrame, delta: CFrame): CFrame {
	return parent.Rotation.Inverse().mul(delta).mul(parent.Rotation);
}

interface Arm {
	shoulder: AnimationConstraint;
	elbow: AnimationConstraint;
	wrist: AnimationConstraint;
	shoulderBase: Attachment;
	wristEnd: Attachment;
	hand: BasePart;
	upperToElbow: CFrame;
	elbowToWrist: CFrame;
}

function findArm(body: Model): Arm | undefined {
	const shoulder = findJoint(body, "RightShoulder");
	const elbow = findJoint(body, "RightElbow");
	const wrist = findJoint(body, "RightWrist");
	if (shoulder === undefined || elbow === undefined || wrist === undefined) return undefined;
	const shoulderBase = shoulder.Attachment0;
	const shoulderEnd = shoulder.Attachment1;
	const elbowBase = elbow.Attachment0;
	const elbowEnd = elbow.Attachment1;
	const wristBase = wrist.Attachment0;
	const wristEnd = wrist.Attachment1;
	const hand = wristEnd?.Parent;
	if (shoulderBase === undefined || shoulderEnd === undefined || elbowBase === undefined || elbowEnd === undefined
		|| wristBase === undefined || wristEnd === undefined || !hand?.IsA("BasePart")) return undefined;
	const upperToElbow = shoulderEnd.CFrame.ToObjectSpace(elbowBase.CFrame);
	const elbowToWrist = elbowEnd.CFrame.ToObjectSpace(wristBase.CFrame);
	if (upperToElbow.Position.Magnitude < K.eps || elbowToWrist.Position.Magnitude < K.eps) return undefined;
	return { shoulder, elbow, wrist, shoulderBase, wristEnd, hand, upperToElbow, elbowToWrist };
}

interface ArmSolve {
	pose: [shoulder: CFrame, elbow: CFrame, wrist: CFrame];
	swing: number; // radians
	twist: number; // radians
}

/** 2-bone IK of shoulder + elbow so the wrist attachment reaches `wristGoal`; the elbow is a pure hinge, the wrist takes the leftover rotation. */
function solveArm(arm: Arm, shoulderBase: CFrame, wristGoal: CFrame, pole: Vector3): ArmSolve {
	const upper = arm.upperToElbow.Position.Magnitude;
	const lower = arm.elbowToWrist.Position.Magnitude;
	const placement = placeElbow(shoulderBase, wristGoal.Position, pole, upper, lower);
	const upperDir = placement.elbow.sub(shoulderBase.Position).Unit;
	const foreDir = placement.wrist.sub(placement.elbow).Unit;
	// Hinge axis: normal of the shoulder-elbow-wrist plane; near a straight arm it blends toward the pole side.
	const geo = upperDir.Cross(foreDir);
	const toPole = pole.sub(placement.elbow);
	const poleSide = toPole.sub(upperDir.mul(toPole.Dot(upperDir)));
	const poleHinge = poleSide.Magnitude >= K.eps ? upperDir.Cross(poleSide.Unit.mul(-1)) : geo;
	const weight = math.clamp(geo.Magnitude / 0.2, 0, 1);
	const blended = (geo.Magnitude >= K.eps ? geo.Unit.mul(weight) : Vector3.zero).add(poleHinge.mul(1 - weight));
	const hinge = blended.Magnitude >= K.eps ? blended.Unit : poleHinge;
	// Rest hinge axis from the rig's own rest pose.
	const restUpper = arm.upperToElbow.Position.Unit;
	const restFore = arm.upperToElbow.Rotation.mul(arm.elbowToWrist.Position.Unit);
	const restCross = restUpper.Cross(restFore);
	const hingeUpper = restCross.Magnitude >= K.eps ? restCross.Unit : arm.upperToElbow.RightVector;
	const hingeElbow = arm.upperToElbow.Rotation.Inverse().mul(hingeUpper);
	const shoulderEnd = new CFrame(shoulderBase.Position).mul(hingeFrame(upperDir, hinge).mul(hingeFrame(restUpper, hingeUpper).Inverse()));
	const elbowBase = shoulderEnd.mul(arm.upperToElbow);
	const foreAxis = arm.elbowToWrist.Position.Unit;
	const bentElbow = new CFrame(elbowBase.Position).mul(hingeFrame(foreDir, hinge).mul(hingeFrame(foreAxis, hingeElbow).Inverse()));
	// Twist about the forearm axis beyond wristTwistFree is taken by the forearm (pronation) so the wrist stays in a sane range.
	const axisLocal = arm.elbowToWrist.Rotation.Inverse().mul(foreAxis);
	const handTurn = bentElbow.mul(arm.elbowToWrist).Rotation.ToObjectSpace(wristGoal.Rotation);
	const twist0 = twistAbout(handTurn, axisLocal);
	const roll = twist0 - math.clamp(twist0, -K.wristTwistFree, K.wristTwistFree);
	const elbowEnd = bentElbow.mul(CFrame.fromAxisAngle(foreAxis, roll));
	const wristBase = elbowEnd.mul(arm.elbowToWrist);
	const wristRot = wristBase.Rotation.ToObjectSpace(wristGoal.Rotation);
	const swing = math.acos(math.clamp(axisLocal.Dot(wristRot.VectorToWorldSpace(axisLocal)), -1, 1));
	return {
		pose: [shoulderBase.ToObjectSpace(shoulderEnd), elbowBase.ToObjectSpace(elbowEnd), wristRot],
		swing,
		twist: twistAbout(wristRot, axisLocal),
	};
}

interface Cap {
	part: BasePart;
	axis: Vector3; // capsule axis in the part's frame (its longest side)
	half: number; // half length of the axis segment
	radius: number;
}

/** Capsule approximation of a part: axis along the longest side, radius = 0.9 * half of the mean of the two shorter sides. */
function makeCap(part: BasePart): Cap {
	const size = part.Size;
	const longest = math.max(size.X, size.Y, size.Z);
	const shortest = math.min(size.X, size.Y, size.Z);
	const radius = 0.9 * 0.5 * ((size.X + size.Y + size.Z - longest) / 2);
	const axis = size.X >= longest ? Vector3.xAxis : size.Y >= longest ? Vector3.yAxis : Vector3.zAxis;
	return { part, axis, half: math.max(0, longest / 2 - radius), radius: math.max(radius, shortest * 0.1) };
}

/** Smallest distance between segments p1-q1 and p2-q2. */
function segDist(p1: Vector3, q1: Vector3, p2: Vector3, q2: Vector3): number {
	const d1 = q1.sub(p1);
	const d2 = q2.sub(p2);
	const r = p1.sub(p2);
	const a = d1.Dot(d1);
	const e = d2.Dot(d2);
	const f = d2.Dot(r);
	let s = 0;
	let u = 0;
	if (a <= K.eps && e <= K.eps) return r.Magnitude;
	if (a <= K.eps) {
		u = math.clamp(f / e, 0, 1);
	} else {
		const c = d1.Dot(r);
		if (e <= K.eps) {
			s = math.clamp(-c / a, 0, 1);
		} else {
			const b = d1.Dot(d2);
			const denom = a * e - b * b;
			s = denom > K.eps ? math.clamp((b * f - c * e) / denom, 0, 1) : 0;
			u = (b * s + f) / e;
			if (u < 0) {
				u = 0;
				s = math.clamp(-c / a, 0, 1);
			} else if (u > 1) {
				u = 1;
				s = math.clamp((b - c) / a, 0, 1);
			}
		}
	}
	return p1.add(d1.mul(s)).sub(p2.add(d2.mul(u))).Magnitude;
}

/** Lowest world Y of an oriented box. */
function lowestY(frame: CFrame, size: Vector3): number {
	let low = math.huge;
	for (const sx of [-1, 1]) {
		for (const sy of [-1, 1]) {
			for (const sz of [-1, 1]) {
				low = math.min(low, frame.PointToWorldSpace(new Vector3(sx * size.X / 2, sy * size.Y / 2, sz * size.Z / 2)).Y);
			}
		}
	}
	return low;
}

interface Candidate {
	roll: number;
	yaw: number;
	pitch: number;
}

let candidateList: Candidate[] | undefined;

/** Blade orientation offsets (degrees) around the design value, nearest first: roll +-60 (5), yaw +-40 (10), pitch +-30 (10). */
function candidates(): Candidate[] {
	if (candidateList !== undefined) return candidateList;
	const list: Candidate[] = [];
	for (let roll = -60; roll <= 60; roll += 5) {
		for (let yaw = -40; yaw <= 40; yaw += 10) {
			for (let pitch = -30; pitch <= 30; pitch += 10) list.push({ roll, yaw, pitch });
		}
	}
	const cost = (cand: Candidate): number => math.abs(cand.roll) / 60 + math.abs(cand.yaw) / 40 + math.abs(cand.pitch) / 30;
	list.sort((x, y) => cost(x) < cost(y));
	candidateList = list;
	return list;
}

interface Aim {
	solved: ArmSolve;
	grip: CFrame;
	clamp: number; // 1 when the grip had to be pulled back to the reach limit
}

interface BladePose extends BladeAttack {
	cancel(): void;
	playCombo(): void;
}

// Gear swords traverse the fitted IK keys out and back. Keep the original single-cut
// timeline (and its attributes) intact for outfits, tackles and the Studio pose tools.
const FIRST = (LORD_SWORD_ACTIVE_FROM + LORD_SWORD_ACTIVE_TO) / 2;
const SECOND = LORD_SWORD_ACTIVE_FROM + LORD_SWORD_SECOND_DELAY;
const TURN = (FIRST + SECOND) / 2;
const RELEASE = SECOND + 4;
const REST = RELEASE + 11;

function comboTime(c: Cfg, start: number, tick: number): number {
	// A short pause on each contact. Rush through the wind-up, then use the
	// calibrated mid key so the cut spans several frames even at full speed.
	if (tick < 1.5) return mix(start, c.tW, tick / 1.5);
	if (tick < FIRST - 1) return mix(c.tW, c.tM, (tick - 1.5) / (FIRST - 2.5));
	if (tick < FIRST) return mix(c.tM, c.tI, tick - FIRST + 1);
	if (tick < FIRST + 1) return c.tI;
	if (tick < TURN) return mix(c.tH, c.tF, (tick - FIRST - 1) / (TURN - FIRST - 1));
	if (tick < SECOND) return mix(c.tF, c.tH, (tick - TURN) / (SECOND - TURN));
	if (tick < SECOND + 1) return c.tI;
	if (tick < SECOND + 2) return mix(c.tI, c.tM, tick - SECOND - 1);
	if (tick < RELEASE) return mix(c.tM, c.tW, (tick - SECOND - 2) / 2);
	return c.tW * (REST - tick) / (REST - RELEASE);
}

/** `template` is the weapon's LookMeshes entry (Slash*, BladeDir, EdgeDir, BladeEnd attributes); the caller picks it. */
export function createBladePose(body: Model, blade: BasePart, bladeWeld: Weld, template: Instance | undefined, opts: BladeAttackOptions = {}): BladePose {
	const rootPart = body.FindFirstChild("HumanoidRootPart");
	const root = rootPart?.IsA("BasePart") ? rootPart : undefined;
	const rootJoint = findJoint(body, "Root");
	const waistJoint = findJoint(body, "Waist");
	const neckJoint = findJoint(body, "Neck");
	const leftShoulder = findJoint(body, "LeftShoulder");
	const leftElbow = findJoint(body, "LeftElbow");
	const arm = findArm(body);
	const rightLeg = findLeg(body, "Right");
	const leftLeg = findLeg(body, "Left");
	const scale = body.GetScale();

	const jointList: AnimationConstraint[] = [];
	for (const joint of [rootJoint, waistJoint, neckJoint, leftShoulder, leftElbow, arm?.shoulder, arm?.elbow, arm?.wrist,
		rightLeg?.hip, rightLeg?.knee, rightLeg?.ankle, leftLeg?.hip, leftLeg?.knee, leftLeg?.ankle]) {
		if (joint !== undefined) jointList.push(joint);
	}
	// Joint driving each body part (keyed by its Attachment1 parent), for forward kinematics from the root.
	const drivers = new Map<Instance, AnimationConstraint>();
	for (const d of body.GetDescendants()) {
		if (d.IsA("AnimationConstraint") && d.Attachment1?.Parent !== undefined) drivers.set(d.Attachment1.Parent, d);
	}
	/** World frame of a part / attachment / bone from the root through the *current* joint Transforms (WorldCFrame lags a physics step). */
	const fkWorld = (part: Instance, depth: number): CFrame => {
		const joint = drivers.get(part);
		const a0 = joint?.Attachment0;
		const a1 = joint?.Attachment1;
		if (joint === undefined || a0 === undefined || a1 === undefined || a0.Parent === undefined || depth > 12) {
			if (part.IsA("Bone") && part.Parent !== undefined && depth <= 12) return fkWorld(part.Parent, depth + 1).mul(part.CFrame).mul(part.Transform);
			if (part.IsA("Attachment") && part.Parent !== undefined && depth <= 12) return fkWorld(part.Parent, depth + 1).mul(part.CFrame);
			return part.IsA("BasePart") ? part.CFrame : new CFrame();
		}
		return fkWorld(a0.Parent, depth + 1).mul(a0.CFrame).mul(joint.Transform).mul(a1.CFrame.Inverse());
	};

	let cfg = readCfg(template);
	let playing = false;
	let destroyed = false;
	let time = 0;
	let comboTick: number | undefined;
	let comboStart = 0;
	let frozen: number | undefined;
	let inSlash = false;
	let impacted = false;
	let burst = false;
	let armLength = 0;
	let handRel: CFrame | undefined; // bladeWeld.Part0 relative to the real hand (rigid), measured when a play starts
	let pinnedFoot: CFrame | undefined; // right foot (actual RightFoot at play start), locked in the world
	let gate = 1; // leg layer gate: 0 while running
	let lastRootPos: Vector3 | undefined;
	let lastClock = 0;
	let lastNonce = IS_STUDIO ? body.GetAttribute("SlashPlayNonce") : undefined;
	let tipLocal = Vector3.zero; // blade tip in the blade part's own frame
	// Key blade orientation (yaw, pitch in degrees) and roll (radians) at W, M, I, F, R: searched at play() (cached), constant afterwards.
	let bladeSol: Vector3[] = [cfg.bladeW, cfg.bladeM, cfg.bladeI, cfg.bladeF, cfg.bladeR];
	let rolls = [0, 0, 0, 0, 0];
	let cacheSig = "";
	let cacheBlade: Vector3[] = [];
	let cacheRolls: number[] = [];
	let cacheSwing: number[] = [];
	const saved = new Map<AnimationConstraint, CFrame>();

	// Left elbow hinge axis (in the elbow's parent attachment frame) from the rig's rest pose, oriented so that a positive turn folds the forearm forward.
	let leftHinge = Vector3.xAxis;
	const leftWristAttach = leftElbow?.Part1?.FindFirstChild("LeftWristRigAttachment");
	if (leftShoulder?.Attachment1 !== undefined && leftElbow?.Attachment0 !== undefined && leftElbow.Attachment1 !== undefined
		&& leftWristAttach?.IsA("Attachment")) {
		const upperToElbow = leftShoulder.Attachment1.CFrame.ToObjectSpace(leftElbow.Attachment0.CFrame);
		const elbowToWrist = leftElbow.Attachment1.CFrame.ToObjectSpace(leftWristAttach.CFrame);
		if (upperToElbow.Position.Magnitude > K.eps && elbowToWrist.Position.Magnitude > K.eps) {
			const cross = upperToElbow.Position.Unit.Cross(upperToElbow.Rotation.mul(elbowToWrist.Position.Unit));
			if (cross.Magnitude >= 0.05) leftHinge = upperToElbow.Rotation.Inverse().mul(cross.Unit);
			if (root !== undefined) {
				const frontLocal = leftElbow.Attachment0.WorldCFrame.VectorToObjectSpace(root.CFrame.LookVector);
				if (leftHinge.Cross(elbowToWrist.Position.Unit).Dot(frontLocal) < 0) leftHinge = leftHinge.mul(-1);
			}
		}
	}

	// Body parts approximated as capsules for the blade-clearance check, and the cape part (QA only).
	const caps: Cap[] = [];
	for (const name of ["UpperTorso", "LowerTorso", "Head"]) {
		const part = body.FindFirstChild(name);
		if (part?.IsA("BasePart")) caps.push(makeCap(part));
	}
	let capePart: BasePart | undefined;
	for (const d of (body.Parent ?? body).GetDescendants()) {
		if (d.IsA("BasePart") && d.Name.lower().find("cape", 1, true)[0] !== undefined) {
			capePart = d;
			break;
		}
	}

	function setSlash(active: boolean): void {
		if (active === inSlash) return;
		inSlash = active;
		opts.onSlash?.(active);
	}

	function restore(): void {
		if (body.Parent !== undefined) for (const [joint, value] of saved) joint.Transform = value;
		saved.clear();
	}

	function snapshot(): void {
		saved.clear();
		for (const joint of jointList) saved.set(joint, joint.Transform);
	}

	function syncEvents(): void {
		// Include the far endpoint so even at 15 fps both cuts get two ribbon samples.
		setSlash(comboTick !== undefined
			? comboTick >= 1.5 && comboTick <= RELEASE
			: time >= cfg.tW && time < cfg.tF);
		if (time < cfg.tW - K.burstBefore) burst = false;
		else if (!burst) {
			burst = true;
			opts.onBurst?.();
		}
		if (time < cfg.tI) {
			impacted = false;
			return;
		}
		if (impacted) return;
		impacted = true;
		if (root !== undefined) opts.onImpact?.(root.CFrame.LookVector, root.CFrame.RightVector);
	}

	function setTime(target: number): void {
		time = target;
		syncEvents();
	}

	const toWorldV = (v: Vector3, f: Vector3, r: Vector3, u: Vector3): Vector3 => r.mul(v.X).add(u.mul(v.Y)).add(f.mul(v.Z));
	const bladeAt = (key: Vector3, f: Vector3, r: Vector3, u: Vector3): Vector3 => {
		const yaw = math.rad(key.X);
		const pitch = math.rad(key.Y);
		return f.mul(math.cos(pitch) * math.cos(yaw)).add(r.mul(math.cos(pitch) * math.sin(yaw))).add(u.mul(math.sin(pitch)));
	};
	/** The edge leads the sweep: swing tangent = up x blade direction (right -> left is a positive turn about up). */
	const edgeOf = (bladeDir: Vector3, r: Vector3, u: Vector3): Vector3 => {
		const tangent = u.Cross(bladeDir);
		return tangent.Magnitude > 0.05 ? tangent.Unit : r.mul(-1);
	};

	/** Pelvis (Root joint) for time t: offset (scaled by `share`) and hip twist, on top of the synced Transform in `saved`. Zero while the leg layer fades. */
	function writeRoot(c: Cfg, t: number, share: number): void {
		const joint = rootJoint;
		const synced = joint !== undefined ? saved.get(joint) : undefined;
		if (root === undefined || joint?.Attachment0 === undefined || synced === undefined) return;
		const cf = root.CFrame;
		const parent = fkWorld(joint.Attachment0, 0);
		const [from, to] = [K.legFade, c.tT - K.legFade];
		const hipYaw = math.rad(bodyChan(c, c.hipYaw.X, c.hipYaw.Y, c.hipYaw.Z, t, 0, from, to));
		const side = bodyChan(c, K.sideShift, 0, 0, t, 0, from, to) * scale;
		const forward = bodyChan(c, -K.backShift, c.lungeForward, c.lungeForward, t, 0, from, to) * scale;
		const drop = bodyChan(c, 0, c.lungeDrop, c.lungeDrop * K.followDrop, t, 0, from, to) * scale;
		const offset = cf.RightVector.mul(side).add(cf.LookVector.mul(forward)).sub(cf.UpVector.mul(drop)).mul(share);
		joint.Transform = new CFrame(parent.VectorToObjectSpace(offset)).mul(inFrame(parent, CFrame.fromAxisAngle(cf.UpVector, hipYaw))).mul(synced);
	}

	/** Chest (Waist joint): twist after the hips plus lean, on top of the synced Transform in `saved`. */
	function writeWaist(c: Cfg, t: number): void {
		const joint = waistJoint;
		const synced = joint !== undefined ? saved.get(joint) : undefined;
		if (root === undefined || joint?.Attachment0 === undefined || synced === undefined) return;
		const cf = root.CFrame;
		const twistAngle = math.rad(bodyChan(c, c.waistYaw.X, c.waistYaw.Y, c.waistYaw.Z, t, K.chestDelay));
		const lean = math.rad(bodyChan(c, c.lean.X, c.lean.Y, c.lean.Z, t, K.chestDelay));
		const parent = fkWorld(joint.Attachment0, 0);
		const delta = CFrame.fromAxisAngle(cf.UpVector, twistAngle).mul(CFrame.fromAxisAngle(cf.RightVector, -lean));
		joint.Transform = inFrame(parent, delta).mul(synced);
	}

	/**
	 * Blade frame G -> hand -> wrist -> IK. The elbow goes to the point where the forearm would lie with a neutral wrist
	 * (wrist - foreLen * forearm axis in the goal hand frame), projected on the elbow circle by placeElbow: least wrist swing.
	 * Where that point is (almost) on the shoulder-wrist axis the elbow side blends toward `refPole` so it never flips.
	 */
	function aimArm(a: Arm, shoulderBase: CFrame, gripVec: Vector3, bladeDir: Vector3, edgeDir: Vector3, roll: number, refPole: Vector3): Aim {
		const bladeLocal = vectorAttr(template, "BladeDir", new Vector3(-0.8184, 0.5747, -0.0003)).Unit;
		const edgeRaw = vectorAttr(template, "EdgeDir", new Vector3(-0.5746, -0.8183, 0.0138));
		const c1 = bladeWeld.C1.Rotation;
		const bladeInG = c1.VectorToObjectSpace(bladeLocal).Unit;
		const edgeInGRaw = c1.VectorToObjectSpace(edgeRaw);
		const edgeInG = edgeInGRaw.sub(bladeInG.mul(edgeInGRaw.Dot(bladeInG))).Unit;
		const edgeWorld = edgeDir.sub(bladeDir.mul(edgeDir.Dot(bladeDir))).Unit;
		const rolled = CFrame.fromAxisAngle(bladeDir, roll).VectorToWorldSpace(edgeWorld);
		const gripRot = CFrame.fromMatrix(Vector3.zero, bladeDir, rolled).mul(CFrame.fromMatrix(Vector3.zero, bladeInG, edgeInG).Inverse());
		let grip = new CFrame(shoulderBase.Position.add(gripVec)).mul(gripRot);
		// Hand = G * C0^-1 (the blade weld is never changed), real hand and wrist pivot follow rigidly.
		const relToHand = handRel ?? new CFrame();
		let wristGoal = grip.mul(bladeWeld.C0.Inverse()).mul(relToHand.Inverse()).mul(a.wristEnd.CFrame);
		const toWrist = wristGoal.Position.sub(shoulderBase.Position);
		const limit = armLength * K.reachLimit;
		let clamp = 0;
		if (toWrist.Magnitude > limit) {
			const shift = toWrist.Unit.mul(limit).sub(toWrist);
			grip = new CFrame(shift).mul(grip);
			wristGoal = new CFrame(shift).mul(wristGoal);
			clamp = 1;
		}
		const upperLen = a.upperToElbow.Position.Magnitude;
		const neutralFore = wristGoal.Rotation.VectorToWorldSpace(a.elbowToWrist.Rotation.Inverse().mul(a.elbowToWrist.Position.Unit));
		const along = wristGoal.Position.sub(shoulderBase.Position).Unit;
		const idealElbow = wristGoal.Position.sub(neutralFore.mul(a.elbowToWrist.Position.Magnitude)).sub(shoulderBase.Position);
		let perp = idealElbow.sub(along.mul(idealElbow.Dot(along)));
		const refPerp = refPole.sub(along.mul(refPole.Dot(along)));
		const refDir = refPerp.Magnitude > K.eps ? refPerp.Unit : along.Cross(Vector3.xAxis).Unit;
		const keep = smooth(perp.Magnitude / (0.3 * upperLen));
		perp = perp.add(refDir.mul(0.3 * upperLen * (1 - keep)));
		return { solved: solveArm(a, shoulderBase, wristGoal, shoulderBase.Position.add(perp)), grip, clamp };
	}

	/** Body part frames (through the current joint Transforms) for the clearance check. */
	function capFrames(): [Cap, CFrame][] {
		const frames: [Cap, CFrame][] = [];
		for (const cap of caps) frames.push([cap, fkWorld(cap.part, 0)]);
		return frames;
	}

	/** Smallest distance from the blade segment (grip -> tip) to the body capsules, minus their radius (< 0 = the blade is inside the body). */
	function clearance(g: CFrame, frames: [Cap, CFrame][]): [number, string] {
		const tip = g.mul(bladeWeld.C1.Inverse()).mul(tipLocal);
		let best = math.huge;
		let name = "";
		for (const [cap, frame] of frames) {
			const axis = frame.VectorToWorldSpace(cap.axis);
			const center = frame.Position;
			const distance = segDist(g.Position, tip, center.sub(axis.mul(cap.half)), center.add(axis.mul(cap.half))) - cap.radius;
			if (distance < best) {
				best = distance;
				name = cap.part.Name;
			}
		}
		return [best, name];
	}

	/**
	 * At play(): for the keys W, M, I, F, R search roll (+-60 degrees, 5 degree steps) x blade yaw (+-40, step 10) x pitch (+-30, step 10) for
	 * the candidate nearest to the design values with wrist swing <= swingGoal and the blade clear of the body; if none exists the
	 * least-swing candidate is used. The result is cached while the inputs (attributes, scale, arm) stay the same.
	 */
	function searchKeys(): void {
		restore();
		const c = cfg;
		bladeSol = [c.bladeW, c.bladeM, c.bladeI, c.bladeF, c.bladeR];
		rolls = [0, 0, 0, 0, 0];
		if (arm === undefined || root === undefined || armLength <= 0) return;
		const names = ["W", "M", "I", "F", "R"];
		const sig = `${scale}|${armLength}|${c.tW}|${c.tM}|${c.tI}|${c.tH}|${c.tF}|${c.tR}|${c.tT}|${c.gripW}|${c.gripM}|${c.gripI}|${c.gripF}|${c.gripR}|${c.bladeW}|${c.bladeM}|${c.bladeI}|${c.bladeF}|${c.bladeR}|${c.hipYaw}|${c.waistYaw}|${c.lean}|${c.lungeForward}|${c.lungeDrop}|${c.pole}|${tipLocal}`;
		if (sig === cacheSig) {
			bladeSol = cacheBlade;
			rolls = cacheRolls;
			if (IS_STUDIO) {
				for (let index = 0; index < 5; index++) body.SetAttribute(`SlashDbgKeySwing${names[index]}`, cacheSwing[index]);
			}
			return;
		}
		const cf = root.CFrame;
		const [fwd, rgt, upv] = [cf.LookVector, cf.RightVector, cf.UpVector];
		const times = [c.tW, c.tM, c.tI, c.tF, c.tR];
		const gripKeys = [c.gripW, c.gripM, c.gripI, c.gripF, c.gripR];
		const refPole = toWorldV(c.pole, fwd, rgt, upv).mul(scale);
		const list = candidates();
		const resultBlade: Vector3[] = [];
		const resultRolls: number[] = [];
		const resultSwing: number[] = [];
		snapshot();
		for (let index = 0; index < 5; index++) {
			writeRoot(c, times[index], 1);
			writeWaist(c, times[index]);
			const shoulderBase = fkWorld(arm.shoulderBase, 0);
			const frames = capFrames();
			const gripVec = toWorldV(gripKeys[index], fwd, rgt, upv).mul(armLength);
			const design = [c.bladeW, c.bladeM, c.bladeI, c.bladeF, c.bladeR][index];
			let picked = list[0];
			let pickedSwing = math.huge;
			let found = false;
			let bestCand = list[0];
			let bestSwing = math.huge;
			for (const cand of list) {
				const key = new Vector3(design.X + cand.yaw, design.Y + cand.pitch, 0);
				const bladeDir = bladeAt(key, fwd, rgt, upv);
				const aim = aimArm(arm, shoulderBase, gripVec, bladeDir, edgeOf(bladeDir, rgt, upv), math.rad(cand.roll), refPole);
				const swing = math.deg(aim.solved.swing);
				if (swing < bestSwing) {
					bestSwing = swing;
					bestCand = cand;
				}
				if (swing <= K.swingGoal && clearance(aim.grip, frames)[0] >= 0) {
					picked = cand;
					pickedSwing = swing;
					found = true;
					break;
				}
			}
			if (!found) {
				picked = bestCand;
				pickedSwing = bestSwing;
			}
			resultBlade.push(new Vector3(design.X + picked.yaw, design.Y + picked.pitch, 0));
			resultRolls.push(math.rad(picked.roll));
			resultSwing.push(pickedSwing);
			if (IS_STUDIO) {
				body.SetAttribute(`SlashDbgKeySwing${names[index]}`, pickedSwing);
				body.SetAttribute(`SlashDbgKeyPick${names[index]}`, new Vector3(picked.yaw, picked.pitch, picked.roll));
			}
		}
		restore();
		bladeSol = resultBlade;
		rolls = resultRolls;
		cacheSig = sig;
		cacheBlade = resultBlade;
		cacheRolls = resultRolls;
		cacheSwing = resultSwing;
	}

	function beginPlay(): void {
		cfg = readCfg(template);
		playing = true;
		pinnedFoot = rightLeg?.foot.CFrame;
		gate = 1;
		lastRootPos = undefined;
		impacted = false;
		burst = false;
		armLength = arm === undefined ? 0 : arm.upperToElbow.Position.Magnitude + arm.elbowToWrist.Position.Magnitude;
		handRel = arm !== undefined && bladeWeld.Part0 !== undefined ? arm.hand.CFrame.ToObjectSpace(bladeWeld.Part0.CFrame) : undefined;
		const tipAttr = template?.GetAttribute("BladeEnd");
		const size = blade.Size;
		tipLocal = typeIs(tipAttr, "Vector3")
			? new Vector3(tipAttr.X * size.X, tipAttr.Y * size.Y, tipAttr.Z * size.Z)
			: bladeWeld.C1.Position.add(vectorAttr(template, "BladeDir", new Vector3(-0.8184, 0.5747, -0.0003)).Unit.mul(math.max(size.X, size.Y, size.Z)));
		searchKeys();
	}

	function finish(): void {
		playing = false;
		comboTick = undefined;
		restore();
		pinnedFoot = undefined;
		handRel = undefined;
		impacted = false;
		burst = false;
		setSlash(false);
	}

	function apply(): void {
		if (!playing || destroyed || root === undefined) return;
		restore(); // never snapshot our own previous write (PreSimulation can run twice between two animation steps)
		const c = cfg;
		const t = time;
		snapshot();
		const rootCF = root.CFrame;
		const fwd = rootCF.LookVector;
		const rgt = rootCF.RightVector;
		const upv = rootCF.UpVector;
		const weight = weightAt(c, t);
		const recover = smooth((t - c.tF) / math.max(c.tT - K.legFade - c.tF, 0.02));
		const yawR = (angle: number): CFrame => CFrame.fromAxisAngle(upv, angle);
		const pitchR = (angle: number): CFrame => CFrame.fromAxisAngle(rgt, angle);

		// Run gate for the leg layer (root horizontal speed from velocity or measured displacement).
		const clock = os.clock();
		const velocity = root.AssemblyLinearVelocity;
		let speed = new Vector3(velocity.X, 0, velocity.Z).Magnitude;
		const gateDt = math.clamp(clock - lastClock, 0, 0.1);
		if (lastRootPos !== undefined && gateDt > 0) {
			const moved = root.Position.sub(lastRootPos);
			speed = math.max(speed, new Vector3(moved.X, 0, moved.Z).Magnitude / gateDt);
		}
		lastRootPos = root.Position;
		lastClock = clock;
		const gateStep = gateDt / K.gateSeconds;
		gate += math.clamp((speed > K.runSpeed ? 0 : 1) - gate, -gateStep, gateStep);

		// Feet as the synced animation has them, read before the pelvis moves.
		const rightSynced = rightLeg !== undefined ? fkWorld(rightLeg.foot, 0) : undefined;
		const leftSynced = leftLeg !== undefined ? fkWorld(leftLeg.foot, 0) : undefined;
		if (pinnedFoot === undefined && rightSynced !== undefined) pinnedFoot = rightSynced;

		// Leg goals: right foot = the pinned world frame (always), left foot steps forward (lands at stepLand) and back in the recovery.
		const plan: [Leg, CFrame, boolean][] = [];
		if (gate > 0.001) {
			const stepU = math.clamp((t - c.tW) / math.max(K.stepLand - c.tW, 0.02), 0, 1);
			const stepAmount = (1 - (1 - stepU) * (1 - stepU)) * (1 - recover);
			const lift = K.stepLift * scale * math.sin(math.pi * stepU) + K.recoverLift * scale * math.sin(math.pi * recover);
			const rightGoal = pinnedFoot ?? rightSynced;
			if (rightLeg !== undefined && rightGoal !== undefined) plan.push([rightLeg, rightGoal, false]);
			if (leftLeg !== undefined && leftSynced !== undefined) {
				const position = leftSynced.Position.add(fwd.mul(c.step * scale * stepAmount)).add(upv.mul(lift));
				plan.push([leftLeg, new CFrame(position).mul(yawR(math.rad(K.stepOut) * stepAmount)).mul(leftSynced.Rotation), true]);
			}
		}

		// Pelvis: weight onto the right foot while winding up, forward and down in the strike. If a leg could not reach its
		// foot (reach > maxReach) the pelvis offset is shrunk (bisection from fixed bounds, so the pose depends on t only).
		const reachable = (share: number): boolean => {
			writeRoot(c, t, share);
			for (const [leg, goal] of plan) {
				if (leg.hip.Attachment0 === undefined) continue;
				const hipPos = fkWorld(leg.hip.Attachment0, 0).Position;
				const ankleGoal = goal.mul(leg.ankle.Attachment1!.CFrame).Position;
				if (hipPos.sub(ankleGoal).Magnitude / (leg.upperToKnee.Position.Magnitude + leg.kneeToAnkle.Position.Magnitude) > K.maxReach) return false;
			}
			return true;
		};
		let share = 1;
		if (!reachable(1)) {
			let lo = 0;
			let hi = 1;
			for (let i = 0; i < 8; i++) {
				const mid = (lo + hi) / 2;
				if (reachable(mid)) lo = mid;
				else hi = mid;
			}
			share = lo;
		}
		writeRoot(c, t, share);
		writeWaist(c, t);

		// Left arm guards, then pulls back to the left hip. The elbow is *replaced* by a pure hinge about the oriented hinge axis
		// (idle bend + the added bend, never negative, so it always folds toward the front).
		const leftLift = math.rad(bodyChan(c, K.leftShoulder[0], K.leftShoulder[1], K.leftShoulder[2], t, K.armDelay));
		const leftBend = math.rad(bodyChan(c, K.leftElbow[0], K.leftElbow[1], K.leftElbow[2], t, K.armDelay));
		if (leftShoulder?.Attachment0 !== undefined) {
			leftShoulder.Transform = inFrame(fkWorld(leftShoulder.Attachment0, 0), pitchR(leftLift)).mul(leftShoulder.Transform);
		}
		if (leftElbow?.Attachment0 !== undefined) {
			const idle = leftElbow.Transform;
			const angle = math.max(0, twistAbout(idle.Rotation, leftHinge) + leftBend);
			leftElbow.Transform = idle.Lerp(CFrame.fromAxisAngle(leftHinge, angle), weight);
		}

		// Right arm.
		const path = pathAt(c, t);
		const gripKeys = [c.gripW, c.gripM, c.gripI, c.gripF, c.gripR];
		const bladeDir = slerpVec(bladeAt(bladeSol[path.a], fwd, rgt, upv), bladeAt(bladeSol[path.b], fwd, rgt, upv), path.bladeK).Unit;
		let clampCount = 0;
		let swing = 0;
		let twist = 0;
		let clear = math.huge;
		let clearPart = "";
		let tipPoint = rootCF.Position.add(fwd.mul(K.headForward * scale));
		if (arm !== undefined && armLength > 0) {
			const shoulderBase = fkWorld(arm.shoulderBase, 0);
			const gripVec = slerpVec(toWorldV(gripKeys[path.a], fwd, rgt, upv).mul(armLength), toWorldV(gripKeys[path.b], fwd, rgt, upv).mul(armLength), path.k);
			const roll = mix(rolls[path.a], rolls[path.b], path.bladeK);
			const aim = aimArm(arm, shoulderBase, gripVec, bladeDir, edgeOf(bladeDir, rgt, upv), roll, toWorldV(c.pole, fwd, rgt, upv).mul(scale));
			if (IS_STUDIO) {
				clampCount = aim.clamp;
				[clear, clearPart] = clearance(aim.grip, capFrames());
			}
			tipPoint = aim.grip.Position.add(bladeDir.mul(math.max(blade.Size.X, blade.Size.Y, blade.Size.Z)));
			arm.shoulder.Transform = arm.shoulder.Transform.Lerp(aim.solved.pose[0], weight);
			arm.elbow.Transform = arm.elbow.Transform.Lerp(aim.solved.pose[1], weight);
			arm.wrist.Transform = arm.wrist.Transform.Lerp(aim.solved.pose[2], weight);
			if (IS_STUDIO) {
				// Swing / twist of the wrist Transform that is actually applied.
				const axisLocal = arm.elbowToWrist.Rotation.Inverse().mul(arm.elbowToWrist.Position.Unit);
				const applied = arm.wrist.Transform.Rotation;
				swing = math.acos(math.clamp(axisLocal.Dot(applied.VectorToWorldSpace(axisLocal)), -1, 1));
				twist = twistAbout(applied, axisLocal);
			}
		}

		// Head: looks at the front target before the impact, then follows the blade tip by 30%; yaw limited.
		const headPart = neckJoint?.Attachment1?.Parent;
		if (neckJoint?.Attachment0 !== undefined && headPart?.IsA("BasePart")) {
			const neckBase = fkWorld(neckJoint.Attachment0, 0);
			const head = fkWorld(headPart, 0);
			const front = neckBase.Position.add(fwd.mul(K.headForward * scale));
			const target = front.Lerp(tipPoint, K.headTipMix * smooth((t - c.tI) / 0.05));
			const want = target.sub(neckBase.Position).Unit;
			const look = head.LookVector;
			const axis = look.Cross(want);
			if (axis.Magnitude >= K.eps) {
				const angle = math.min(math.acos(math.clamp(look.Dot(want), -1, 1)), math.rad(c.headMax));
				const posed = inFrame(neckBase, CFrame.fromAxisAngle(axis.Unit, angle)).mul(neckJoint.Transform);
				neckJoint.Transform = neckJoint.Transform.Lerp(posed, weight);
			}
		}

		// Legs: IK to the goals (pinned right foot), the animated pose only blends in / out through legWeight (fade 0.06 s each end, run gate).
		const legWeight = gate * smooth(t / K.legFade) * (1 - smooth((t - (c.tT - K.legFade)) / K.legFade));
		let footErr = 0;
		let reachR = 0;
		if (legWeight > 0.001) {
			for (const [leg, goal, isLeft] of plan) {
				if (leg.hip.Attachment0 === undefined) continue;
				const hipBase = fkWorld(leg.hip.Attachment0, 0);
				const legPole = hipBase.Position.add(fwd.mul(4 * scale)).add(rgt.mul((isLeft ? -0.5 : 0.5) * scale));
				const posed = solveLeg(leg, hipBase, goal, legPole);
				leg.hip.Transform = leg.hip.Transform.Lerp(posed[0], legWeight);
				leg.knee.Transform = leg.knee.Transform.Lerp(posed[1], legWeight);
				leg.ankle.Transform = leg.ankle.Transform.Lerp(posed[2], legWeight);
				if (IS_STUDIO && !isLeft && leg.ankle.Attachment0 !== undefined) {
					const ankleGoal = goal.mul(leg.ankle.Attachment1!.CFrame).Position;
					footErr = fkWorld(leg.ankle.Attachment0, 0).Position.sub(ankleGoal).Magnitude;
					reachR = hipBase.Position.sub(ankleGoal).Magnitude / (leg.upperToKnee.Position.Magnitude + leg.kneeToAnkle.Position.Magnitude);
				}
			}
		}

		// Debug output.
		if (!IS_STUDIO) return;
		const flex = (shoulderAttach: Attachment | undefined, elbowAttach: Attachment | undefined, wristAttach: Instance | undefined): [number, number] => {
			if (shoulderAttach === undefined || elbowAttach === undefined || wristAttach === undefined) return [0, 0];
			const shoulderPos = fkWorld(shoulderAttach, 0).Position;
			const elbowPos = fkWorld(elbowAttach, 0).Position;
			const wristPos = fkWorld(wristAttach, 0).Position;
			const upperDir = elbowPos.sub(shoulderPos).Unit;
			const foreDir = wristPos.sub(elbowPos).Unit;
			const side = foreDir.sub(upperDir.mul(foreDir.Dot(upperDir))).Dot(fwd) >= 0 ? 1 : -1;
			return [math.deg(math.acos(math.clamp(upperDir.mul(-1).Dot(foreDir), -1, 1))), side];
		};
		const [leftFlex, leftSide] = flex(leftShoulder?.Attachment0, leftElbow?.Attachment0, leftWristAttach);
		const [rightFlex] = flex(arm?.shoulderBase, arm?.elbow.Attachment0, arm?.wrist.Attachment0);
		body.SetAttribute("SlashDbgPhase", t / c.tT);
		body.SetAttribute("SlashDbgClamp", clampCount);
		body.SetAttribute("SlashDbgWristSwing", weight > 0.001 ? math.deg(swing) : undefined);
		body.SetAttribute("SlashDbgWristTwist", weight > 0.001 ? math.deg(twist) : undefined);
		body.SetAttribute("SlashDbgFootErrR", footErr);
		body.SetAttribute("SlashDbgLegReachR", reachR);
		body.SetAttribute("SlashDbgLElbowFlex", leftFlex);
		body.SetAttribute("SlashDbgRElbowFlex", rightFlex);
		body.SetAttribute("SlashDbgLElbowSide", leftSide);
		body.SetAttribute("SlashDbgBladeClear", clear === math.huge ? undefined : clear);
		body.SetAttribute("SlashDbgBladeClearPart", clearPart);
		if (capePart !== undefined && rightLeg !== undefined && pinnedFoot !== undefined) {
			body.SetAttribute("SlashDbgCapeClear", lowestY(capePart.CFrame, capePart.Size) - lowestY(pinnedFoot, rightLeg.foot.Size));
		}
	}

	const beforeAnimation = RunService.PreAnimation.Connect(restore);
	const afterAnimation = RunService.PreSimulation.Connect(apply);

	function freezeTime(phase: number): number {
		const wanted = phase === K.freezeAtImpact ? cfg.tI : math.clamp(phase, 0, 1) * cfg.tT;
		return math.min(wanted, cfg.tT - 0.001);
	}

	const api: BladePose = {
		cancel() {
			if (playing) finish();
		},
		playCombo() {
			if (destroyed) return;
			// A repeat can land before the arm has settled. Pick up from the
			// current pose and keep the running leg blend across that transition.
			comboStart = playing ? time : 0;
			const legBlend = playing ? gate : 1;
			beginPlay();
			gate = legBlend;
			comboTick = 0;
			setSlash(false);
			time = comboStart;
		},
		play() {
			if (destroyed) return;
			comboTick = undefined;
			beginPlay();
			setTime(0);
		},
		update(dt) {
			if (destroyed) return;
			const nonce = IS_STUDIO ? body.GetAttribute("SlashPlayNonce") : undefined;
			if (typeIs(nonce, "number") && nonce !== lastNonce) {
				lastNonce = nonce;
				api.play();
			}
			const freezeAttr = IS_STUDIO ? body.GetAttribute("SlashFreeze") : undefined;
			const hold = typeIs(freezeAttr, "number") && freezeAttr >= 0 ? freezeAttr : frozen;
			if (hold !== undefined) {
				if (!playing) beginPlay();
				setTime(freezeTime(hold));
				return;
			}
			if (!playing) return;
			if (comboTick !== undefined) {
				if (dt <= 0) return;
				const prev = comboTick;
				comboTick += dt * TICK_HZ;
				if (comboTick >= REST) {
					finish();
					return;
				}
				// Split the two ribbons even if a frame skipped the turnaround.
				if (prev <= TURN && comboTick > TURN) setSlash(false);
				// Display a skipped contact for one frame without delaying subsequent beats.
				const contact = prev < FIRST && comboTick >= FIRST && comboTick < TURN
					|| prev < SECOND && comboTick >= SECOND && comboTick < RELEASE;
				setTime(contact ? cfg.tI : comboTime(cfg, comboStart, comboTick));
				return;
			}
			const upcoming = time + dt;
			if (upcoming >= cfg.tT) {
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
			frozen = phase;
			if (!playing) beginPlay();
			setTime(freezeTime(phase));
		},
		setVariant(_variant) {},
		isPlaying() {
			return playing;
		},
		impactAge() {
			return playing && time >= cfg.tI ? time - cfg.tI : math.huge;
		},
		destroy() {
			if (destroyed) return;
			destroyed = true;
			beforeAnimation.Disconnect();
			afterAnimation.Disconnect();
			playing = false;
			restore();
			setSlash(false);
		},
	};
	return api;
}
