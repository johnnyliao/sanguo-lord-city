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
import { findJoint, findLeg, heelUp, hingeFrame, numberAttr, placeElbow, smooth, solveLeg, twistAbout } from "./warlordRig";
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
	/** Set only for combo strokes (playStroke); undefined keeps the original single-cut behaviour. */
	stroke?: BladeStroke;
}

/**
 * One cut of a combo. Grip keys are in arm lengths from the right shoulder (x right, y up, z forward), blade keys are yaw / pitch
 * degrees (yaw + = right). `cut` is the way the edge travels at the contact as seen from behind the lord (x right, y up).
 * Body channels hold their value at the end of the wind-up, at the contact and at the end of the follow-through.
 */
export interface BladeStroke {
	id: string;
	/** Seconds: end of wind-up, mid key, contact, end of follow-through, guard key, end. */
	time: [number, number, number, number, number, number];
	cut: Vector2;
	grip: [Vector3, Vector3, Vector3, Vector3, Vector3];
	blade: [Vector3, Vector3, Vector3, Vector3, Vector3];
	hipYaw: Vector3;
	waistYaw: Vector3;
	lean: Vector3;
	leftShoulder: Vector3;
	leftElbow: Vector3;
	step: number;
	forward: number;
	drop: number;
	/** Sink and shift back (studs at scale 1) on the rear leg through the wind-up of a single cut; default none. */
	loadDrop?: number;
	loadBack?: number;
	/** Most degrees the wrist may bend; the hand gives way and the blade follows it. Default unlimited. */
	wristMax?: number;
	/** Companion generals only: the elbows fold about the body's side axis (their rigs rest with a bend in another plane). */
	naturalElbow?: boolean;
	/** Follow the hand's twist from frame to frame, so the forearm roll cannot jump at +-180 degrees. */
	unwrapRoll?: boolean;
	/** Seconds the legs blend in and out; default 0.06. */
	legFade?: number;
	/** Share of the front foot's lift in the step and on the way back; default 1. */
	lift?: number;
	/** Use the animated stance under the current root, even across chained swings and turns. */
	followFeet?: boolean;
	/** Outward angle of the lead step, measured from the direction of aim. */
	strideAngle?: number;
	/** Hold the guard and planted stance until this time before returning to idle. */
	guardUntil?: number;
	/** One outward turn through the follow-through. Keep the aim and physical root fixed. */
	spin?: boolean;
	/** A return sweep can keep the grip of the previous cut while the hit mark reverses. */
	gripCut?: Vector2;
	/** Degrees the rear heel lifts in the step; default 40. */
	rearPush?: number;
	/** Extra body work of the sword ultimate's cuts; no other stroke sets it. */
	barrage?: BarrageBody;
	/* The fields below are set by the companion generals' swing only; left out, a stroke behaves as before. */
	/** Most degrees the key search may move the blade off the design (yaw, pitch) and roll it; default 40 / 30 / 60. */
	limit?: { yaw: number; pitch: number; roll: number };
	/** Way the right elbow points from the shoulder (x right, y up, z forward) at the keys W, M, I, F, R; default follows the hand. */
	elbow?: Vector3[];
	/** The follow-through reaches `share` of the way `at` seconds after the contact and creeps on from there (no overshoot). */
	settle?: { at: number; share: number };
	/** Share of the follow-through body twist given back between the follow key and the guard key; default 0.3. */
	unwind?: number;
	/** Seconds for the arms to take up the pose; default the wind-up. */
	rise?: number;
	/** Left arm: upper arm and forearm directions (x right, y up, z forward, turning with the chest) at wind-up, contact, follow, guard. */
	left?: { upper: Vector3[]; fore: Vector3[] };
}

export interface BarrageBody {
	/** Left arm held out from the side (degrees): wind-up, contact, follow-through. Its axes then turn with the torso. */
	leftOut: Vector3;
	/** Pelvis to the side (studs at scale 1): wind-up, contact, follow-through. */
	shift: Vector3;
	/** Keys (0 W, 1 M, 2 I, 3 F, 4 R) whose blade keeps the designed pitch. */
	level?: number[];
	/** Way the right elbow points from the shoulder (x right, y up, z forward) at the keys W, M, I, F, R. */
	elbow: Vector3[];
	/** The overhead slam: seconds at which the raise reaches the mid key; it hangs there until the wind-up ends and then falls. */
	raise?: number;
	/** Most degrees the automatic solve may move the blade's yaw off the design (the cut must land where it is aimed). */
	maxYaw?: number;
}

/** The right arm as it was last drawn by an ultimate cut, in the root's space: a chained cut starts exactly here. */
interface ArmState {
	grip: Vector3; // from the shoulder, studs
	blade: Vector3;
	edge: Vector3;
	elbow: Vector3;
	twist: number; // unwrapped hand twist about the forearm (radians)
	roll: number; // the forearm's part of it
}

function strokeCfg(base: Cfg, s: BladeStroke): Cfg {
	const [tW, tM, tI, tF, tR, tT] = s.time;
	return {
		...base,
		tW, tM, tI, tH: tI, tF, tR, tT,
		gripW: s.grip[0], gripM: s.grip[1], gripI: s.grip[2], gripF: s.grip[3], gripR: s.grip[4],
		bladeW: s.blade[0], bladeM: s.blade[1], bladeI: s.blade[2], bladeF: s.blade[3], bladeR: s.blade[4],
		hipYaw: s.hipYaw, waistYaw: s.waistYaw, lean: s.lean,
		step: s.step, lungeForward: s.forward, lungeDrop: s.drop,
		stroke: s,
	};
}

/** Start delay of the chest and the arm behind the hips. A combo cut is shorter, so its chain is tighter. */
function chestDelay(c: Cfg): number {
	return c.stroke !== undefined ? 0.2 * (c.tI - c.tW) : K.chestDelay;
}
function armDelay(c: Cfg): number {
	return c.stroke !== undefined ? 0.32 * (c.tI - c.tW) : K.armDelay;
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
function bodyChan(c: Cfg, kw: number, ki: number, kf: number, t: number, delay: number, startAt = 0, endAt?: number, chained = false, unwind = c.stroke?.unwind ?? 0.3): number {
	if (t < c.tW && chained) return kw;
	if (t < c.tW) return kw * smooth((t - startAt) / math.max(c.tW - startAt, 0.01));
	if (t < c.tI) return mix(kw, ki, easeStrike(math.clamp((t - c.tW - delay) / math.max(c.tI - c.tW - delay, 0.01), 0, 1)));
	if (t < c.tH) return ki;
	if (t < c.tF) return mix(ki, kf, easeOutBack((t - c.tH) / (c.tF - c.tH)));
	// A combo cut never freezes in its follow-through: the body starts to unwind at once, slowly.
	if (c.stroke !== undefined) kf *= 1 - unwind * math.clamp((t - c.tF) / (c.tR - c.tF), 0, 1);
	const release = c.stroke?.guardUntil ?? c.tR;
	return kf * (1 - smooth((t - release) / math.max((endAt ?? c.tT) - release, 0.01)));
}

function weightAt(c: Cfg, t: number, chained: boolean): number {
	// The first cut of the ultimate takes the arm up from idle over a few frames, not one.
	if (c.stroke?.barrage !== undefined && !chained && t < c.tI) return smooth(t / (c.tW + 0.01));
	if (t < c.tW) return chained ? 1 : smooth(math.min(t / (c.stroke?.rise ?? c.tW), 1));
	if (t < c.tR) return 1;
	const release = c.stroke?.guardUntil ?? c.tR;
	return 1 - smooth((t - release) / (c.tT - release));
}

interface PathState {
	a: number; // key index (0 W, 1 M, 2 I, 3 F, 4 R; ultimate: 0 = as the cut before left it, 5 = designed W) the path starts at
	b: number; // key index it runs to
	k: number; // progress along the path (may exceed 1 for the overshoot)
	bladeK: number; // blade direction progress (lags the hand during the strike)
}

/** Seconds the slam is at the bottom before its contact time, and stays there after it. */
const SLAM_SETTLE = 0.018;
const SLAM_SETTLE_AFTER = 0.02;

function pathAt(c: Cfg, t: number): PathState {
	const body = c.stroke?.barrage;
	if (body !== undefined && t < c.tI) {
		// An ultimate cut draws back, then strikes: the strike keeps speeding up, so the blade is fastest at the contact.
		const wind = (u: number) => 0.5 * u + 0.5 * smooth(u);
		// (The slam is down SLAM_SETTLE before its contact time, so the contact frame finds it level at any frame rate.)
		const fallEnd = body.raise !== undefined ? c.tI - SLAM_SETTLE : c.tI;
		const fall = math.pow(math.clamp((t - c.tW) / (fallEnd - c.tW), 0, 1), body.raise !== undefined ? 4 : 1.8);
		if (body.raise !== undefined) {
			if (t >= c.tW) return { a: 1, b: 2, k: fall, bladeK: fall };
			const k = wind(math.clamp(t / body.raise, 0, 1));
			return { a: 0, b: 1, k, bladeK: k };
		}
		if (t < c.tW) {
			const k = wind(t / c.tW);
			return { a: 0, b: 5, k, bladeK: k };
		}
		const first = fall < 0.45;
		const k = first ? fall / 0.45 : (fall - 0.45) / 0.55;
		return { a: first ? 5 : 1, b: first ? 1 : 2, k, bladeK: k };
	}
	if (body?.raise !== undefined && t < c.tF) {
		// The slam: to the bottom at once, a short dead stop, a small recoil, and held.
		const after = t - c.tI - SLAM_SETTLE_AFTER;
		let k = math.clamp(after / 0.025, 0, 1);
		if (after > 0.075 && after < 0.14) k = 1 - 0.07 * math.sin((math.pi * (after - 0.075)) / 0.065);
		return { a: 2, b: 3, k, bladeK: k };
	}
	if (body !== undefined && t >= c.tI && t < c.tF) {
		// No ease in after the contact: the blade leaves it at the speed it arrived with, and only brakes.
		const k = math.sin(((math.pi / 2) * (t - c.tI)) / (c.tF - c.tI));
		return { a: 2, b: 3, k, bladeK: k };
	}
	const lag = armDelay(c);
	if (t < c.tW + lag) return { a: 0, b: 1, k: 0, bladeK: 0 };
	if (t < c.tI) {
		const span = math.max(c.tI - c.tW - lag, 0.01);
		const e = easeStrike(math.clamp((t - c.tW - lag) / span, 0, 1));
		const eM = easeStrike(math.clamp((c.tM - c.tW - lag) / span, 0.05, 0.95));
		const first = e < eM;
		const k = first ? e / eM : (e - eM) / (1 - eM);
		return { a: first ? 0 : 1, b: first ? 1 : 2, k, bladeK: math.pow(k, c.lagPow) };
	}
	if (t < c.tH) return { a: 2, b: 3, k: 0, bladeK: 0 };
	if (t < c.tF) {
		const settle = c.stroke?.settle;
		let k = easeOutBack((t - c.tH) / (c.tF - c.tH));
		if (settle !== undefined) {
			const after = t - c.tH;
			const rest = math.max(c.tF - c.tH - settle.at, 0.01);
			k = after < settle.at
				? settle.share * (1 - math.pow(1 - after / settle.at, 2))
				: settle.share + (1 - settle.share) * math.sin((math.pi / 2) * ((after - settle.at) / rest));
		}
		return { a: 2, b: 3, k, bladeK: k };
	}
	if (t < c.tR) {
		// A combo cut hangs in its follow-through for a moment, so a chained cut starts from there and not from the guard.
		const k = math.pow(smooth((t - c.tF) / (c.tR - c.tF)), c.stroke !== undefined ? 1.25 : 1);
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

function findArm(body: Model, side: "Right" | "Left" = "Right"): Arm | undefined {
	const shoulder = findJoint(body, `${side}Shoulder`);
	const elbow = findJoint(body, `${side}Elbow`);
	const wrist = findJoint(body, `${side}Wrist`);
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
	turn: number; // twist of the whole hand about the forearm before the forearm takes its share (radians)
	roll: number; // the forearm's share of it
}

function wrapAngle(angle: number): number {
	return ((angle + math.pi) % (2 * math.pi)) - math.pi;
}

/** `edge` carried along as the blade turns from `from` to `to`. */
function carryEdge(edge: Vector3, from: Vector3, to: Vector3): Vector3 {
	const axis = from.Cross(to);
	if (axis.Magnitude < 1e-4) return edge;
	return CFrame.fromAxisAngle(axis.Unit, math.acos(math.clamp(from.Unit.Dot(to.Unit), -1, 1))).VectorToWorldSpace(edge);
}

/** 2-bone IK of shoulder + elbow so the wrist attachment reaches `wristGoal`; the elbow is a pure hinge, the wrist takes the leftover rotation. */
/** Ultimate cuts: the wrist bend eases off past SOFT and never passes CAP; the forearm rolls at most ROLL_RATE. */
const WRIST_SOFT = math.rad(45);
const WRIST_CAP = math.rad(60);
const ROLL_RATE = math.rad(32) * 60;
const CHEST_RATE = 9 * 60; // doubled from just before the strike

function solveArm(arm: Arm, shoulderBase: CFrame, wristGoal: CFrame, pole: Vector3, refTurn?: number, ease?: { roll?: number; step: number }, natural?: boolean): ArmSolve {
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
	const hingeUpper = natural !== true && restCross.Magnitude >= K.eps ? restCross.Unit : arm.upperToElbow.RightVector;
	const hingeElbow = arm.upperToElbow.Rotation.Inverse().mul(hingeUpper);
	const shoulderEnd = new CFrame(shoulderBase.Position).mul(hingeFrame(upperDir, hinge).mul(hingeFrame(restUpper, hingeUpper).Inverse()));
	const elbowBase = shoulderEnd.mul(arm.upperToElbow);
	const foreAxis = arm.elbowToWrist.Position.Unit;
	const bentElbow = new CFrame(elbowBase.Position).mul(hingeFrame(foreDir, hinge).mul(hingeFrame(foreAxis, hingeElbow).Inverse()));
	// Twist about the forearm axis beyond wristTwistFree is taken by the forearm (pronation) so the wrist stays in a sane range.
	const axisLocal = arm.elbowToWrist.Rotation.Inverse().mul(foreAxis);
	const handTurn = bentElbow.mul(arm.elbowToWrist).Rotation.ToObjectSpace(wristGoal.Rotation);
	const measured = twistAbout(handTurn, axisLocal);
	// With a reference the twist is followed past +-180 degrees, or the forearm would roll over in one frame.
	const twist0 = refTurn !== undefined ? refTurn + wrapAngle(measured - refTurn) : measured;
	let roll = twist0 - math.clamp(twist0, -K.wristTwistFree, K.wristTwistFree);
	// What the forearm cannot roll yet the wrist twists: the hand is where it was asked to be.
	if (ease?.roll !== undefined) roll = ease.roll + math.clamp(roll - ease.roll, -ease.step, ease.step);
	const elbowEnd = bentElbow.mul(CFrame.fromAxisAngle(foreAxis, roll));
	const wristBase = elbowEnd.mul(arm.elbowToWrist);
	let wristRot = wristBase.Rotation.ToObjectSpace(wristGoal.Rotation);
	let swing = math.acos(math.clamp(axisLocal.Dot(wristRot.VectorToWorldSpace(axisLocal)), -1, 1));
	if (ease !== undefined && swing > WRIST_SOFT) {
		const span = WRIST_CAP - WRIST_SOFT;
		const eased = WRIST_SOFT + span * (1 - math.exp((WRIST_SOFT - swing) / span));
		const side = axisLocal.Cross(wristRot.VectorToWorldSpace(axisLocal));
		if (side.Magnitude > K.eps) {
			wristRot = CFrame.fromAxisAngle(side.Unit, eased - swing).mul(wristRot);
			swing = eased;
		}
	}
	return {
		pose: [shoulderBase.ToObjectSpace(shoulderEnd), elbowBase.ToObjectSpace(elbowEnd), wristRot],
		swing,
		twist: twistAbout(wristRot, axisLocal),
		turn: twist0,
		roll,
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

/** Share of its lunge the pelvis of a light ultimate cut keeps while winding up. */
const STORM_LOAD = 0.75;
/** Share of its drop the pelvis of a light ultimate cut keeps while winding up: the weight stays down. */
const STORM_SIT = 0.5;
/** Heel-up (degrees) of the rear foot in the ultimate. */
const REAR_HEEL = 40;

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

/** The candidates inside a stroke's own limits, nearest first. */
function limited(limit: { yaw: number; pitch: number; roll: number }): Candidate[] {
	const steps = (most: number, step: number): number[] => {
		const list = [0];
		for (let v = step; v <= most; v += step) {
			list.push(v);
			list.push(-v);
		}
		return list;
	};
	const list: Candidate[] = [];
	for (const roll of steps(limit.roll, 10)) {
		for (const yaw of steps(limit.yaw, 5)) {
			for (const pitch of steps(limit.pitch, 5)) list.push({ roll, yaw, pitch });
		}
	}
	const cost = (cand: Candidate): number => math.abs(cand.roll) / 60 + math.abs(cand.yaw) / 40 + math.abs(cand.pitch) / 30;
	list.sort((x, y) => cost(x) < cost(y));
	return list;
}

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

/** A held strain laid over the drawn pose: `hold` 0..1 its weight, `shake` radians of tremble, `recoil` 0..1 of a kick. */
export interface Strain {
	hold: number;
	shake: number;
	recoil: number;
}

/** The path of the blade through one combo cut, known for any moment of it (root space, seconds from the start of the stroke). */
export interface BladeTrace {
	/** When the blade starts to cut and when the follow-through ends. */
	from: number;
	to: number;
	/** Grip (from where the shoulder holds it, see `drawn`), direction of the blade (BladeDir) and of its edge (EdgeDir). */
	line: (time: number) => [grip: Vector3, dir: Vector3, edge: Vector3];
	/** The moment of this cut that is on screen and what to add to `line`'s grip there; undefined once another stroke took over. */
	drawn: () => { time: number; shift: Vector3 } | undefined;
}

interface BladePose extends BladeAttack {
	/** The path of the stroke that playStroke just started. */
	trace(): BladeTrace | undefined;
	/** Asked every time the pose is written; undefined takes the strain off. */
	setStrain(strain: (() => Strain) | undefined): void;
	cancel(): void;
	playCombo(): void;
	/** Plays one cut of a combo. A cut that is still under way flows into it from the pose on screen. */
	playStroke(stroke: BladeStroke): void;
	/** Solves the key poses of `stroke` ahead of its first use. */
	prepare(stroke: BladeStroke): void;
	/** Largest wrist swing (degrees) among the solved keys, for QA. */
	keySwing(): number[];
	/** Studio QA only: advances by `dt` and writes the pose at once, so a probe can step the strokes without frames. */
	probe(dt: number): void;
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
	const offArm = findArm(body, "Left");
	const rightLeg = findLeg(body, "Right");
	const leftLeg = findLeg(body, "Left");
	const scale = body.GetScale();

	const jointList: AnimationConstraint[] = [];
	for (const joint of [rootJoint, waistJoint, neckJoint, leftShoulder, leftElbow, arm?.shoulder, arm?.elbow, arm?.wrist,
		rightLeg?.hip, rightLeg?.knee, rightLeg?.ankle, leftLeg?.hip, leftLeg?.knee, leftLeg?.ankle]) {
		if (joint !== undefined) jointList.push(joint);
	}
	const keyedJoints = new Set<AnimationConstraint>();
	for (const joint of [rootJoint, waistJoint, arm?.shoulder, arm?.elbow, arm?.wrist, rightLeg?.hip, rightLeg?.knee, rightLeg?.ankle, leftLeg?.hip, leftLeg?.knee, leftLeg?.ankle]) {
		if (joint !== undefined) keyedJoints.add(joint);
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
	const fish = blade.Parent?.FindFirstChild("SaltedFish");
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
	const cache = new Map<string, { blade: Vector3[]; rolls: number[]; swing: number[] }>();
	let lastSwing: number[] = [];
	let strainOf: (() => Strain) | undefined;
	/** Joints as last drawn, and the copy a chained cut blends away from. */
	const shown = new Map<AnimationConstraint, CFrame>();
	let carry: Map<AnimationConstraint, CFrame> | undefined;
	let carriedArm: ArmState | undefined;
	let shownArm: ArmState | undefined;
	// Body channels of an ultimate cut (hip yaw, chest yaw, lean, pelvis side, forward, drop): as last drawn, and where this cut took over.
	const shownBody = [0, 0, 0, 0, 0, 0];
	let fromBody = [0, 0, 0, 0, 0, 0];
	let drawing = false;
	/** Time the chest was last drawn at in this stroke. */
	let chestAt = 0;
	let edgeTurn: number | undefined;
	let edgeTurnKey = 0;
	/** Hand twist about the forearm in the last frame (strokes with unwrapRoll). */
	let lastTurn: number | undefined;
	/** Front foot travel (studs at scale 1): now, and where the current cut started from. */
	let stepNow = 0;
	let stepFrom = 0;
	const saved = new Map<AnimationConstraint, CFrame>();
	/** Counts the plays, so that a trace knows its own; the moment last written to the joints. */
	let playNo = 0;
	let written: { time: number; shift: Vector3 } | undefined;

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

	// The side axis made square to the forearm: positive folds it forward, whatever bend the rig rests in.
	let sideHinge = Vector3.xAxis;
	if (leftElbow?.Attachment1 !== undefined && leftWristAttach?.IsA("Attachment")) {
		const fore = leftElbow.Attachment1.CFrame.ToObjectSpace(leftWristAttach.CFrame).Position;
		if (fore.Magnitude > K.eps) sideHinge = Vector3.xAxis.sub(fore.Unit.mul(fore.Unit.X)).Unit;
	}

	// Body parts approximated as capsules for the blade-clearance check, and the cape part (QA only).
	const caps: Cap[] = [];
	for (const name of ["UpperTorso", "LowerTorso", "Head"]) {
		const part = body.FindFirstChild(name);
		if (part?.IsA("BasePart")) caps.push(makeCap(part));
	}
	let capePart: BasePart | undefined;
	// (A companion general stands in the Workspace itself: only its own model is searched then.)
	for (const d of (body.Parent === game.GetService("Workspace") ? body : body.Parent ?? body).GetDescendants()) {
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
	/** The edge leads the sweep: swing tangent = up x blade direction (right -> left is a positive turn about up). A combo cut turns about its own axis. */
	const edgeOf = (bladeDir: Vector3, r: Vector3, u: Vector3, stroke = cfg.stroke): Vector3 => {
		if (stroke !== undefined) {
			const cut = (stroke.gripCut ?? stroke.cut).Unit;
			const side = r.mul(cut.Y).sub(u.mul(cut.X)).Cross(bladeDir);
			return side.Magnitude > 0.05 ? side.Unit : r.mul(cut.X).add(u.mul(cut.Y));
		}
		const tangent = u.Cross(bladeDir);
		return tangent.Magnitude > 0.05 ? tangent.Unit : r.mul(-1);
	};

	/**
	 * Up to the contact the body of an ultimate cut runs from where it was to the wind-up value, then drives to the contact value,
	 * speeding up. It leads the blade: hips and pelvis start the strike 0.03 s before the arm, the chest 0.015 s before.
	 */
	function lead(c: Cfg, index: number, kw: number, ki: number, t: number, value: number): number {
		if (c.stroke?.barrage === undefined) return value;
		if (t < c.tI) {
			// (The slam: the body is down when the blade is, SLAM_SETTLE before the contact time.)
			const down = c.stroke.barrage.raise !== undefined ? c.tI - SLAM_SETTLE : c.tI;
			const go = math.max(c.tW - (index === 1 || index === 2 ? 0.015 : 0.03), 0.01);
			const load = math.clamp(t / go, 0, 1);
			value = t < go
				? mix(carry !== undefined ? fromBody[index] : 0, kw, 0.5 * load + 0.5 * smooth(load))
				: mix(kw, ki, math.pow(math.clamp((t - go) / (down - go), 0, 1), 1.7));
		}
		if (drawing) {
			// A chained cut of the ultimate turns the chest at a limited pace (degrees a second), or it jumps in one frame.
			if ((index === 1 || index === 2) && carry !== undefined) {
				const most = CHEST_RATE * (t >= c.tW - 0.02 ? 2 : 1) * math.max(t - chestAt, 0);
				value = shownBody[index] + math.clamp(value - shownBody[index], -most, most);
				if (index === 2) chestAt = t;
			}
			shownBody[index] = value;
		}
		return value;
	}

	/** Pelvis (Root joint) for time t: offset (scaled by `share`) and hip twist, on top of the synced Transform in `saved`. Zero while the leg layer fades. */
	function writeRoot(c: Cfg, t: number, share: number): void {
		const joint = rootJoint;
		const synced = joint !== undefined ? saved.get(joint) : undefined;
		if (root === undefined || joint?.Attachment0 === undefined || synced === undefined) return;
		const cf = root.CFrame;
		const parent = fkWorld(joint.Attachment0, 0);
		const [from, to] = [c.stroke !== undefined ? 0 : K.legFade, c.tT - K.legFade];
		// Inside a combo the weight only rocks back part of the way, it never returns to standing between two cuts.
		const chained = carry !== undefined;
		const extra = c.stroke?.barrage;
		// The ultimate can be walked: on the run the hips barely twist and do not shift, or the walking legs look broken.
		const [twist, sway] = extra !== undefined ? [0.22 + 0.78 * gate, gate] : [1, 1];
		const hipYaw = math.rad(lead(c, 0, c.hipYaw.X, c.hipYaw.Y, t, bodyChan(c, c.hipYaw.X, c.hipYaw.Y, c.hipYaw.Z, t, 0, from, to, chained))) * twist;
		// (The ultimate loads its weight in the wind-up: up and back over the far foot, and it lands with the blade.)
		const sideW = extra?.shift.X ?? K.sideShift;
		// (A light cut of the ultimate loads back less: the front leg, a long step out, must still reach the ground.)
		const forwardW = extra !== undefined ? (extra.raise !== undefined ? 0.55 : STORM_LOAD) * c.lungeForward : chained ? (c.stroke?.strideAngle !== undefined ? 0.76 : 0.42) * c.lungeForward : -(c.stroke?.loadBack ?? K.backShift);
		const dropW = extra !== undefined ? (extra.raise !== undefined ? 0 : STORM_SIT * c.lungeDrop) : chained ? 0.6 * c.lungeDrop : c.stroke?.loadDrop ?? 0;
		const side = lead(c, 3, sideW, extra?.shift.Y ?? 0, t, bodyChan(c, sideW, extra?.shift.Y ?? 0, extra?.shift.Z ?? 0, t, 0, from, to, chained)) * scale * sway;
		// A fan cast unwinds the chest while the stance is still open. Keep weight over the lead leg.
		const release = c.stroke?.strideAngle !== undefined ? 0.12 : undefined;
		const forward = lead(c, 4, forwardW, c.lungeForward, t, bodyChan(c, forwardW, c.lungeForward, c.lungeForward, t, 0, from, to, chained, release)) * scale;
		const drop = lead(c, 5, dropW, c.lungeDrop, t, bodyChan(c, dropW, c.lungeDrop, c.lungeDrop * (c.stroke !== undefined ? 0.85 : K.followDrop), t, 0, from, to, chained, release)) * scale;
		// On the run the legs are not bent for the lunge: no drop then, or the feet would sink into the ground.
		const [glide, sink] = c.stroke !== undefined ? [0.4 + 0.6 * gate, gate] : [1, 1];
		const offset = cf.RightVector.mul(side).add(cf.LookVector.mul(forward * glide)).sub(cf.UpVector.mul(drop * sink)).mul(share);
		joint.Transform = new CFrame(parent.VectorToObjectSpace(offset)).mul(inFrame(parent, CFrame.fromAxisAngle(cf.UpVector, hipYaw))).mul(synced);
	}

	/** Chest (Waist joint): twist after the hips plus lean, on top of the synced Transform in `saved`. */
	function writeWaist(c: Cfg, t: number): void {
		const joint = waistJoint;
		const synced = joint !== undefined ? saved.get(joint) : undefined;
		if (root === undefined || joint?.Attachment0 === undefined || synced === undefined) return;
		const cf = root.CFrame;
		const twistAngle = math.rad(lead(c, 1, c.waistYaw.X, c.waistYaw.Y, t, bodyChan(c, c.waistYaw.X, c.waistYaw.Y, c.waistYaw.Z, t, chestDelay(c), 0, undefined, carry !== undefined)));
		const lean = math.rad(lead(c, 2, c.lean.X, c.lean.Y, t, bodyChan(c, c.lean.X, c.lean.Y, c.lean.Z, t, chestDelay(c), 0, undefined, carry !== undefined)));
		const parent = fkWorld(joint.Attachment0, 0);
		const delta = CFrame.fromAxisAngle(cf.UpVector, twistAngle).mul(CFrame.fromAxisAngle(cf.RightVector, -lean));
		joint.Transform = inFrame(parent, delta).mul(synced);
	}

	/**
	 * Blade frame G -> hand -> wrist -> IK. The elbow goes to the point where the forearm would lie with a neutral wrist
	 * (wrist - foreLen * forearm axis in the goal hand frame), projected on the elbow circle by placeElbow: least wrist swing.
	 * Where that point is (almost) on the shoulder-wrist axis the elbow side blends toward `refPole` so it never flips.
	 */
	function aimArm(a: Arm, shoulderBase: CFrame, gripVec: Vector3, bladeDir: Vector3, edgeDir: Vector3, roll: number, refPole: Vector3, elbowDir?: Vector3, refTurn?: number, ease?: { roll?: number; step: number }): Aim {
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
		// An ultimate cut names where the elbow points: following the hand would let it change sides between two keys.
		const pole = elbowDir !== undefined ? elbowDir.Unit.mul(4 * upperLen) : perp;
		return { solved: solveArm(a, shoulderBase, wristGoal, shoulderBase.Position.add(pole), refTurn, ease, cfg.stroke?.naturalElbow), grip, clamp };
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
		const sig = `${scale}|${armLength}|${c.tW}|${c.tM}|${c.tI}|${c.tH}|${c.tF}|${c.tR}|${c.tT}|${c.gripW}|${c.gripM}|${c.gripI}|${c.gripF}|${c.gripR}|${c.bladeW}|${c.bladeM}|${c.bladeI}|${c.bladeF}|${c.bladeR}|${c.hipYaw}|${c.waistYaw}|${c.lean}|${c.lungeForward}|${c.lungeDrop}|${c.pole}|${tipLocal}|${c.stroke?.gripCut ?? c.stroke?.cut}|${c.stroke?.barrage?.shift}|${c.stroke?.barrage?.level?.join(",")}|${c.stroke?.barrage?.maxYaw}|${c.stroke?.barrage?.elbow.map((key) => tostring(key)).join(";")}|${c.stroke?.limit?.yaw},${c.stroke?.limit?.pitch},${c.stroke?.limit?.roll}|${c.stroke?.elbow?.map((key) => tostring(key)).join(";")}|${bladeWeld.C0.Rotation}|${bladeWeld.C1.Position}`;
		const known = cache.get(sig);
		if (known !== undefined) {
			bladeSol = known.blade;
			rolls = known.rolls;
			lastSwing = known.swing;
			if (IS_STUDIO) {
				for (let index = 0; index < 5; index++) body.SetAttribute(`SlashDbgKeySwing${names[index]}`, known.swing[index]);
			}
			return;
		}
		const cf = root.CFrame;
		const [fwd, rgt, upv] = [cf.LookVector, cf.RightVector, cf.UpVector];
		const times = [c.tW, c.tM, c.tI, c.tF, c.tR];
		const gripKeys = [c.gripW, c.gripM, c.gripI, c.gripF, c.gripR];
		const refPole = toWorldV(c.pole, fwd, rgt, upv).mul(scale);
		const limit = c.stroke?.limit;
		const all = limit !== undefined ? limited(limit) : candidates();
		const level = c.stroke?.barrage?.level;
		const flat = level !== undefined ? all.filter((cand) => cand.pitch === 0) : all;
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
			const pool = level !== undefined && level.includes(index) ? flat : all;
			const maxYaw = c.stroke?.barrage?.maxYaw;
			const list = maxYaw !== undefined ? pool.filter((cand) => math.abs(cand.yaw) <= maxYaw) : pool;
			const elbowKey = c.stroke?.barrage?.elbow[index] ?? c.stroke?.elbow?.[index];
			const elbowDir = elbowKey !== undefined ? toWorldV(elbowKey, fwd, rgt, upv) : undefined;
			let picked = list[0];
			let pickedSwing = math.huge;
			let found = false;
			let bestCand = list[0];
			let bestSwing = math.huge;
			for (const cand of list) {
				const key = new Vector3(design.X + cand.yaw, design.Y + cand.pitch, 0);
				const bladeDir = bladeAt(key, fwd, rgt, upv);
				const aim = aimArm(arm, shoulderBase, gripVec, bladeDir, edgeOf(bladeDir, rgt, upv), math.rad(cand.roll), refPole, elbowDir);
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
		lastSwing = resultSwing;
		cache.set(sig, { blade: resultBlade, rolls: resultRolls, swing: resultSwing });
	}

	function measure(stroke: BladeStroke | undefined): void {
		cfg = stroke !== undefined ? strokeCfg(readCfg(template), stroke) : readCfg(template);
		armLength = arm === undefined ? 0 : arm.upperToElbow.Position.Magnitude + arm.elbowToWrist.Position.Magnitude;
		handRel = arm !== undefined && bladeWeld.Part0 !== undefined ? arm.hand.CFrame.ToObjectSpace(bladeWeld.Part0.CFrame) : undefined;
		const tipAttr = template?.GetAttribute("BladeEnd");
		const size = blade.Size;
		tipLocal = typeIs(tipAttr, "Vector3")
			? new Vector3(tipAttr.X * size.X, tipAttr.Y * size.Y, tipAttr.Z * size.Z)
			: bladeWeld.C1.Position.add(vectorAttr(template, "BladeDir", new Vector3(-0.8184, 0.5747, -0.0003)).Unit.mul(math.max(size.X, size.Y, size.Z)));
	}

	function beginPlay(stroke?: BladeStroke): void {
		playing = true;
		if (fish) fish.SetAttribute("Swinging", true);
		playNo++;
		written = undefined;
		chestAt = 0;
		lastTurn = undefined;
		pinnedFoot = rightLeg?.foot.CFrame;
		gate = 1;
		lastRootPos = undefined;
		impacted = false;
		burst = false;
		measure(stroke);
		searchKeys();
	}

	function finish(): void {
		playing = false;
		if (fish) fish.SetAttribute("Swinging", undefined);
		written = undefined;
		comboTick = undefined;
		carry = undefined;
		carriedArm = undefined;
		shownArm = undefined;
		stepNow = 0;
		restore();
		pinnedFoot = undefined;
		handRel = undefined;
		impacted = false;
		burst = false;
		setSlash(false);
	}

	/** The free arm of a stroke that keys it: both bones point where the keys say, in the frame of the turned chest. */
	function poseLeft(c: Cfg, a: Arm, keys: { upper: Vector3[]; fore: Vector3[] }, t: number, weight: number): void {
		if (root === undefined) return;
		const cf = root.CFrame;
		const out = math.clamp((t - c.tW) / math.max(c.tI - c.tW, 0.01), 0, 1);
		const [from, to, k] = t < c.tI
			? [0, 1, easeStrike(out)]
			: t < c.tF
				? [1, 2, smooth((t - c.tI) / (c.tF - c.tI))]
				: [2, 3, smooth(math.clamp((t - c.tF) / math.max(c.tR - c.tF, 0.01), 0, 1))];
		const turn = math.rad(bodyChan(c, c.hipYaw.X, c.hipYaw.Y, c.hipYaw.Z, t, 0, 0, undefined, false)
			+ bodyChan(c, c.waistYaw.X, c.waistYaw.Y, c.waistYaw.Z, t, chestDelay(c), 0, undefined, false));
		const chest = CFrame.fromAxisAngle(cf.UpVector, turn);
		const bone = (list: Vector3[]): Vector3 =>
			chest.VectorToWorldSpace(slerpVec(toWorldV(list[from], cf.LookVector, cf.RightVector, cf.UpVector).Unit,
				toWorldV(list[to], cf.LookVector, cf.RightVector, cf.UpVector).Unit, k)).Unit;
		const shoulderBase = fkWorld(a.shoulderBase, 0);
		const elbow = shoulderBase.Position.add(bone(keys.upper).mul(a.upperToElbow.Position.Magnitude));
		const wrist = elbow.add(bone(keys.fore).mul(a.elbowToWrist.Position.Magnitude));
		// (No forearm roll: the hand keeps the side the hinge gives it.)
		const solved = solveArm(a, shoulderBase, new CFrame(wrist), elbow, undefined, { roll: 0, step: 0 }, c.stroke?.naturalElbow);
		a.shoulder.Transform = a.shoulder.Transform.Lerp(solved.pose[0], weight);
		a.elbow.Transform = a.elbow.Transform.Lerp(solved.pose[1], weight);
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
		const stroke = c.stroke;
		const chained = carry !== undefined;
		const weight = weightAt(c, t, chained);
		const settle = stroke !== undefined ? (stroke.guardUntil ?? c.tR) : c.tF;
		const recover = smooth((t - settle) / math.max(c.tT - K.legFade - settle, 0.02));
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
		// A moving combo can travel several strides before the leg layer fades back in.
		// Never carry a world-space foothold (or a lifted running foot) through that transition.
		if (stroke?.followFeet || pinnedFoot === undefined) pinnedFoot = rightSynced;

		// Leg goals: right foot = the current foothold, left foot steps forward (lands at stepLand) and back in the recovery.
		const plan: [Leg, CFrame, boolean][] = [];
		if (gate > 0.001) {
			// A combo cut plants the front foot on the contact: the weight arrives with the blade.
			const stepAt = stroke !== undefined ? 0.35 * c.tW : c.tW;
			const stepU = math.clamp((t - stepAt) / math.max((stroke !== undefined ? c.tI - (stroke.barrage !== undefined ? 0.015 : 0) : K.stepLand) - stepAt, 0.02), 0, 1);
			const stepped = 1 - (1 - stepU) * (1 - stepU);
			stepNow = mix(stepFrom, c.step, stepped) * (1 - recover);
			const stepAmount = c.step > 0 ? stepNow / c.step : 0;
			// (An ultimate cut that keeps the stance does not lift the foot at all.)
			const held = stroke?.barrage !== undefined && math.abs(c.step - stepFrom) < 0.05;
			const travel = held ? 0 : stroke !== undefined ? math.clamp(math.abs(c.step - stepFrom), 0.3, 1) : 1;
			const lift = (K.stepLift * travel * scale * math.sin(math.pi * stepU) + K.recoverLift * scale * math.sin(math.pi * recover)) * (stroke?.lift ?? 1);
			// Idle clips can put both feet ahead of the root. Open a split stance around the root
			// instead of adding the whole stride to that offset. Blend back as the feet recover.
			const stance = stroke?.strideAngle !== undefined ? math.clamp(stepNow / 1.1, 0, 1) : 0;
			const rear = pinnedFoot ?? rightSynced;
			const rightGoal = rear && stance > 0
				? rear.add(fwd.mul((-0.75 * scale - rear.Position.sub(rootCF.Position).Dot(fwd)) * stance))
				: rear;
			if (rightLeg !== undefined && rightGoal !== undefined) {
				const push = stroke !== undefined ? math.rad(stroke.rearPush ?? 40) * math.clamp(stepNow / 1.4, 0, 1) : 0;
				let goal = push > 0 ? heelUp(rightGoal, rightLeg.foot.Size, rgt, upv, push) : rightGoal;
				const look = rightGoal.LookVector;
				const flat = look.sub(upv.mul(look.Dot(upv)));
				if (stroke?.barrage !== undefined && flat.Magnitude > 0.1) {
					// The ultimate drives off the rear foot at a fixed heel-up measured from the whole sole, not from the raised synced foot.
					const at = rightGoal.Position;
					const size = rightLeg.foot.Size;
					const amount = math.clamp(stepNow, 0, 1);
					const ground = leftSynced !== undefined ? lowestY(leftSynced, size) : lowestY(rightGoal, size);
					const level = CFrame.lookAlong(new Vector3(at.X, ground + size.Y / 2, at.Z), flat.Unit, upv);
					goal = rightGoal.Lerp(heelUp(level, size, rgt, upv, math.rad(REAR_HEEL)), amount);
					// The toe corner of a tipped box reaches below the pivot: never under the ground.
					goal = goal.add(upv.mul(math.max(0, lowestY(level, size) - lowestY(goal, size))));
				}
				plan.push([rightLeg, goal, false]);
			}
			if (leftLeg !== undefined && leftSynced !== undefined) {
				let synced = leftSynced;
				if (stroke?.barrage !== undefined) {
					// The ultimate stands on the whole front foot: the heel comes down although the synced animation holds it up.
					const look = leftSynced.LookVector;
					const flat = look.sub(upv.mul(look.Dot(upv)));
					if (flat.Magnitude > 0.1) {
						const at = leftSynced.Position;
						const sole = lowestY(leftSynced, leftLeg.foot.Size) + leftLeg.foot.Size.Y / 2;
						synced = leftSynced.Lerp(CFrame.lookAlong(new Vector3(at.X, sole, at.Z), flat.Unit, upv), math.clamp(stepAmount, 0, 1));
					}
				}
				const stride = stroke?.strideAngle === undefined ? fwd : yawR(math.rad(stroke.strideAngle)).VectorToWorldSpace(fwd);
				const base = synced.Position.sub(fwd.mul((synced.Position.sub(rootCF.Position).Dot(fwd) + 0.38 * scale) * stance));
				const position = base.add(stride.mul(stepNow * scale)).add(upv.mul(lift));
				plan.push([leftLeg, new CFrame(position).mul(yawR(math.rad(K.stepOut) * math.min(stepAmount, 1))).mul(synced.Rotation), true]);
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
		// (A combo cut keeps its full lunge: with the front foot already out, a smaller offset is not easier to reach. The IK clamps the rest.)
		if (!reachable(1) && stroke === undefined) {
			let lo = 0;
			let hi = 1;
			for (let i = 0; i < 8; i++) {
				const mid = (lo + hi) / 2;
				if (reachable(mid)) lo = mid;
				else hi = mid;
			}
			share = lo;
		}
		drawing = true;
		writeRoot(c, t, share);
		writeWaist(c, t);
		drawing = false;

		// Left arm guards, then pulls back to the left hip. The elbow is *replaced* by a pure hinge about the oriented hinge axis
		// (idle bend + the added bend, never negative, so it always folds toward the front).
		const lSh = stroke?.leftShoulder ?? new Vector3(K.leftShoulder[0], K.leftShoulder[1], K.leftShoulder[2]);
		const lEl = stroke?.leftElbow ?? new Vector3(K.leftElbow[0], K.leftElbow[1], K.leftElbow[2]);
		// (The free arm of the ultimate is thrown with the hips, against the blade.)
		const leftDelay = stroke?.barrage !== undefined ? 0 : armDelay(c);
		const leftLift = math.rad(bodyChan(c, lSh.X, lSh.Y, lSh.Z, t, leftDelay, 0, undefined, chained));
		const leftBend = math.rad(bodyChan(c, lEl.X, lEl.Y, lEl.Z, t, leftDelay, 0, undefined, chained));
		const keyedLeft = stroke?.left;
		if (keyedLeft !== undefined && offArm !== undefined) {
			poseLeft(c, offArm, keyedLeft, t, weight);
		}
		if (keyedLeft === undefined && leftShoulder?.Attachment0 !== undefined) {
			let swung = pitchR(leftLift);
			const out = stroke?.barrage?.leftOut;
			if (out !== undefined) {
				const turned = yawR(math.rad(bodyChan(c, c.hipYaw.X, c.hipYaw.Y, c.hipYaw.Z, t, 0, 0, undefined, chained)
					+ bodyChan(c, c.waistYaw.X, c.waistYaw.Y, c.waistYaw.Z, t, chestDelay(c), 0, undefined, chained)));
				const spread = math.rad(bodyChan(c, out.X, out.Y, out.Z, t, leftDelay, 0, undefined, chained));
				swung = CFrame.fromAxisAngle(turned.VectorToWorldSpace(fwd), spread).mul(CFrame.fromAxisAngle(turned.VectorToWorldSpace(rgt), leftLift));
			}
			// The ultimate holds the left arm itself: the running clip's shoulder twist would turn the elbow over to the other side.
			const held = out !== undefined ? leftShoulder.Transform.Lerp(new CFrame(), weight) : leftShoulder.Transform;
			leftShoulder.Transform = inFrame(fkWorld(leftShoulder.Attachment0, 0), swung).mul(held);
		}
		if (keyedLeft === undefined && leftElbow?.Attachment0 !== undefined) {
			const idle = leftElbow.Transform;
			const hinge = stroke?.naturalElbow ? sideHinge : leftHinge;
			// (Kept a little bent in the ultimate: a straight arm has no elbow side.)
			const angle = math.max(stroke?.barrage !== undefined ? 0.3 : 0, twistAbout(idle.Rotation, hinge) + leftBend);
			leftElbow.Transform = idle.Lerp(CFrame.fromAxisAngle(hinge, angle), weight);
		}

		// Right arm.
		const path = pathAt(c, t);
		const gripKeys = [c.gripW, c.gripM, c.gripI, c.gripF, c.gripR];
		const extraArm = stroke?.barrage;
		// Key 0 of a chained ultimate cut is the arm as the cut before left it; key 5 is its own designed wind-up.
		const fromArm = extraArm !== undefined && carry !== undefined ? carriedArm : undefined;
		const designed = (i: number): number => (i === 5 ? 0 : i);
		const bladeKey = (i: number): Vector3 => (i === 0 && fromArm !== undefined ? rootCF.VectorToWorldSpace(fromArm.blade) : bladeAt(bladeSol[designed(i)], fwd, rgt, upv));
		const bladeDir = slerpVec(bladeKey(path.a), bladeKey(path.b), path.bladeK).Unit;
		let clampCount = 0;
		let swing = 0;
		let twist = 0;
		let clear = math.huge;
		let clearPart = "";
		let tipPoint = rootCF.Position.add(fwd.mul(K.headForward * scale));
		if (arm !== undefined && armLength > 0) {
			const shoulderBase = fkWorld(arm.shoulderBase, 0);
			const gripKey = (i: number): Vector3 =>
				i === 0 && fromArm !== undefined ? rootCF.VectorToWorldSpace(fromArm.grip) : toWorldV(gripKeys[designed(i)], fwd, rgt, upv).mul(armLength);
			const gripVec = slerpVec(gripKey(path.a), gripKey(path.b), path.k);
			const refPole = toWorldV(c.pole, fwd, rgt, upv).mul(scale);
			let aim: Aim;
			if (extraArm === undefined) {
				const roll = mix(rolls[path.a], rolls[path.b], path.bladeK);
				const keys = stroke?.elbow;
				const point = keys !== undefined
					? slerpVec(toWorldV(keys[path.a], fwd, rgt, upv), toWorldV(keys[path.b], fwd, rgt, upv), math.clamp(path.k, 0, 1))
					: undefined;
				aim = aimArm(arm, shoulderBase, gripVec, bladeDir, edgeOf(bladeDir, rgt, upv), roll, refPole, point, stroke?.unwrapRoll ? lastTurn : undefined);
				lastTurn = aim.solved.turn;
				const most = stroke?.wristMax !== undefined ? math.rad(stroke.wristMax) : undefined;
				if (most !== undefined && aim.solved.swing > most) {
					const axisLocal = arm.elbowToWrist.Rotation.Inverse().mul(arm.elbowToWrist.Position.Unit);
					const side = axisLocal.Cross(aim.solved.pose[2].VectorToWorldSpace(axisLocal));
					if (side.Magnitude > K.eps) aim.solved.pose[2] = CFrame.fromAxisAngle(side.Unit, most - aim.solved.swing).mul(aim.solved.pose[2]);
				}
			} else {
				const edgeKey = (i: number): Vector3 => {
					if (i === 0 && fromArm !== undefined) return rootCF.VectorToWorldSpace(fromArm.edge);
					const at = bladeKey(i);
					return CFrame.fromAxisAngle(at, rolls[designed(i)]).VectorToWorldSpace(edgeOf(at, rgt, upv));
				};
				const elbowKey = (i: number): Vector3 =>
					i === 0 && fromArm !== undefined ? rootCF.VectorToWorldSpace(fromArm.elbow) : toWorldV(extraArm.elbow[designed(i)], fwd, rgt, upv).Unit;
				// The blade turns about its own axis into the wind-up, then over to the cutting edge through the strike.
				const slam = extraArm.raise !== undefined;
				let [a, b] = [path.a, path.b];
				let share = math.clamp(path.k, 0, 1);
				if (slam && t < c.tI) {
					[a, b] = [0, 2];
					share = math.clamp(t / (0.92 * c.tI), 0, 1);
				} else if (t >= c.tW && t < c.tI) {
					[a, b] = [5, 2];
					share = math.clamp((t - c.tW) / (0.92 * (c.tI - c.tW)), 0, 1);
				}
				const ea = carryEdge(edgeKey(a), bladeKey(a), bladeDir);
				const eb = carryEdge(edgeKey(b), bladeKey(b), bladeDir);
				let turn = math.atan2(ea.Cross(eb).Dot(bladeDir), ea.Dot(eb));
				// Near half a turn the sign is noise: keep turning the way it began.
				if (edgeTurn !== undefined && edgeTurnKey === a) turn = edgeTurn + wrapAngle(turn - edgeTurn);
				edgeTurn = turn;
				edgeTurnKey = a;
				const edge = CFrame.fromAxisAngle(bladeDir, turn * share).VectorToWorldSpace(ea);
				const elbowDir = slerpVec(elbowKey(path.a), elbowKey(path.b), math.clamp(path.k, 0, 1)).Unit;
				aim = aimArm(arm, shoulderBase, gripVec, bladeDir, edge, 0, refPole, elbowDir, carry !== undefined || t > c.tW ? shownArm?.twist : undefined, {
					roll: carry !== undefined || t > c.tW ? shownArm?.roll : undefined,
					step: ROLL_RATE * gateDt,
				});
				shownArm = {
					grip: rootCF.VectorToObjectSpace(gripVec),
					blade: rootCF.VectorToObjectSpace(bladeDir),
					edge: rootCF.VectorToObjectSpace(edge),
					elbow: rootCF.VectorToObjectSpace(elbowDir),
					twist: aim.solved.turn,
					roll: aim.solved.roll,
				};
			}
			written = { time: t, shift: rootCF.PointToObjectSpace(aim.grip.Position).sub(rootCF.VectorToObjectSpace(gripVec)) };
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
			// The idle clip looks around now and then: a combo cut starts from a straight neck, or the face would miss the target.
			if (stroke !== undefined) neckJoint.Transform = neckJoint.Transform.Lerp(new CFrame(), weight);
			const neckBase = fkWorld(neckJoint.Attachment0, 0);
			const head = fkWorld(headPart, 0);
			const front = neckBase.Position.add(fwd.mul(K.headForward * scale));
			const target = front.Lerp(tipPoint, (stroke !== undefined ? 0.06 : K.headTipMix) * smooth((t - c.tI) / 0.05));
			const want = target.sub(neckBase.Position).Unit;
			const look = head.LookVector;
			const axis = look.Cross(want);
			if (axis.Magnitude >= K.eps) {
				const angle = math.min(math.acos(math.clamp(look.Dot(want), -1, 1)), math.rad(stroke !== undefined ? 75 : c.headMax));
				const posed = inFrame(neckBase, CFrame.fromAxisAngle(axis.Unit, angle)).mul(neckJoint.Transform);
				neckJoint.Transform = neckJoint.Transform.Lerp(posed, weight);
			}
		}

		// Legs: IK to the goals (pinned right foot), the animated pose only blends in / out through legWeight (fade 0.06 s each end, run gate).
		const fade = stroke?.legFade ?? K.legFade;
		const legWeight = gate * (chained ? 1 : smooth(t / fade)) * (1 - smooth((t - (c.tT - fade)) / fade));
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

		// Flow out of the previous cut: every joint leaves the pose that was on screen and arrives in this wind-up together.
		if (carry !== undefined && t < c.tW) {
			const k = smooth(t / c.tW);
			// (The ultimate's pelvis, chest, sword arm and legs are already keyed from where they were: blending twice would rush them.)
			const keyed = stroke?.barrage !== undefined;
			for (const [joint, from] of carry) {
				if (keyed && keyedJoints.has(joint)) continue;
				joint.Transform = from.Lerp(joint.Transform, k);
			}
		}
		// Rotate the solved rig as a unit so the grip, feet and head follow the same pivot.
		if (stroke?.spin && rootJoint?.Attachment0 !== undefined && t < c.tF) {
			// Ease angular speed only at the ends. At contact the last ninth of the turn remains.
			const ramp = math.clamp(2 * (8 * c.tF - 9 * c.tI) / 7, 0.001, c.tF / 2);
			const edge = math.min(t, c.tF - t);
			const distance = edge < ramp ? edge * edge / (2 * ramp) : edge - ramp / 2;
			const progress = distance / (c.tF - ramp);
			const angle = -2 * math.pi * (t < c.tF / 2 ? progress : 1 - progress);
			const pivot = fkWorld(rootJoint.Attachment0, 0);
			const pose = rootJoint.Transform;
			rootJoint.Transform = new CFrame(pose.Position).mul(inFrame(pivot, yawR(angle))).mul(pose.Rotation);
		}
		if (strainOf !== undefined) {
			const { hold, shake, recoil } = strainOf();
			// Turns a joint about an axis of the world; positive about the lord's right swings a limb forward and up.
			const turn = (joint: AnimationConstraint | undefined, axis: Vector3, angle: number) => {
				if (joint?.Attachment0 === undefined) return;
				joint.Transform = inFrame(fkWorld(joint.Attachment0, 0), CFrame.fromAxisAngle(axis, angle)).mul(joint.Transform);
			};
			turn(arm?.shoulder, rgt, shake - math.rad(7) * recoil);
			turn(arm?.elbow, rgt, math.rad(9) * recoil);
			turn(arm?.wrist, upv, -shake * 0.8);
			// The left arm is braced back and a little out.
			if (leftShoulder?.Attachment0 !== undefined) {
				const braced = inFrame(fkWorld(leftShoulder.Attachment0, 0), CFrame.fromAxisAngle(rgt, math.rad(-42) - math.rad(6) * recoil)
					.mul(CFrame.fromAxisAngle(fwd, math.rad(-22))));
				leftShoulder.Transform = leftShoulder.Transform.Lerp(braced, hold);
			}
			if (leftElbow !== undefined) leftElbow.Transform = leftElbow.Transform.Lerp(CFrame.fromAxisAngle(leftHinge, math.rad(30)), hold);
		}
		for (const joint of jointList) shown.set(joint, joint.Transform);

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
		setStrain(strain) {
			strainOf = strain;
		},
		cancel() {
			if (playing) finish();
		},
		prepare(stroke) {
			if (destroyed || playing) return;
			measure(stroke);
			searchKeys();
		},
		trace() {
			if (!playing || cfg.stroke === undefined || cfg.stroke.barrage !== undefined || armLength <= 0) return undefined;
			const [c, blades, turned, reach, mine] = [cfg, [...bladeSol], [...rolls], armLength, playNo];
			const [f, r, u] = [new Vector3(0, 0, -1), Vector3.xAxis, Vector3.yAxis];
			const grips = [c.gripW, c.gripM, c.gripI, c.gripF, c.gripR].map((g) => toWorldV(g, f, r, u).mul(reach));
			return {
				from: c.tW + armDelay(c),
				to: c.tF,
				line: (at) => {
					const p = pathAt(c, at);
					const dir = slerpVec(bladeAt(blades[p.a], f, r, u), bladeAt(blades[p.b], f, r, u), p.bladeK).Unit;
					const side = edgeOf(dir, r, u, c.stroke);
					const edge = CFrame.fromAxisAngle(dir, mix(turned[p.a], turned[p.b], p.bladeK)).VectorToWorldSpace(side.sub(dir.mul(side.Dot(dir))).Unit);
					return [slerpVec(grips[p.a], grips[p.b], p.k), dir, edge];
				},
				drawn: () => (mine === playNo ? written : undefined),
			};
		},
		keySwing() {
			return lastSwing;
		},
		probe(dt) {
			if (!IS_STUDIO) return;
			lastClock = os.clock() - dt;
			api.update(dt);
			apply();
		},
		playStroke(stroke) {
			if (destroyed) return;
			const chain = playing && shown.size() > 0;
			const [legBlend, foot] = [gate, pinnedFoot];
			carry = undefined;
			stepFrom = chain ? stepNow : 0;
			setSlash(false);
			// The search reads the body through the plain (not chained) channels, so `carry` is set after it.
			carriedArm = chain ? shownArm : undefined;
			fromBody = [...shownBody];
			shownArm = carriedArm;
			edgeTurn = undefined;
			beginPlay(stroke);
			comboTick = undefined;
			if (chain) {
				carry = new Map<AnimationConstraint, CFrame>();
				for (const [joint, value] of shown) carry.set(joint, value);
				gate = legBlend;
				// A lord who ran on has left the old foothold behind.
				if (legBlend > 0.99) pinnedFoot = foot;
			}
			time = 0;
		},
		playCombo() {
			if (destroyed) return;
			carry = undefined;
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
			carry = undefined;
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
			// Never skip the contact pose of a combo cut on a slow frame.
			const contact = cfg.stroke !== undefined && dt > 0.025 && time < cfg.tI && upcoming >= cfg.tI && upcoming < cfg.tI + 0.03;
			setTime(contact ? cfg.tI : upcoming);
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
			if (fish?.Parent) fish.SetAttribute("Swinging", undefined);
			restore();
			setSlash(false);
		},
	};
	return api;
}
