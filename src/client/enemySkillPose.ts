// 客戶端：敵人技能前搖、衝鋒、拉弓與關主魔化變身姿勢狀態機與緩動求值。
// 由 enemyAnimController.client.ts 的單一 PreAnimation 歸還＋PreSimulation 套用管線驅動，
// 不另開 RunService 連線，避免多個系統互搶 Motor6D.Transform。
import { FLEET } from "shared/zhouyuConfig";
import { getModelAnimProfile, type EnemyAnimProfile, type EnemyAnimSlotName } from "shared/enemyAnimProfiles";

const GuiService = game.GetService("GuiService");
import type { EnemyImpactKind, EnemyTelegraphKind, EnemyTelegraphPayload } from "shared/enemySkillNet";

const CHARGE_MAX_SAFETY = 3.0;

export type EnemyJoint = Motor6D | AnimationConstraint;
export type ApplyJointFn = (joint: EnemyJoint | undefined, ownWorldRot: CFrame, weight: number) => void;

/** 關節到齊時的數量（下面 all 的長度）。 */
export const ENEMY_JOINT_COUNT = 15;

export interface EnemyJointMap {
	root?: EnemyJoint;
	waist?: EnemyJoint;
	neck?: EnemyJoint;
	leftShoulder?: EnemyJoint;
	leftElbow?: EnemyJoint;
	rightShoulder?: EnemyJoint;
	rightElbow?: EnemyJoint;
	leftHip?: EnemyJoint;
	leftKnee?: EnemyJoint;
	rightHip?: EnemyJoint;
	rightKnee?: EnemyJoint;
	leftAnkle?: EnemyJoint;
	rightAnkle?: EnemyJoint;
	leftWrist?: EnemyJoint;
	rightWrist?: EnemyJoint;
	all: EnemyJoint[];
}

export interface BowVisualState {
	readonly phase: "windup" | "recover";
	readonly nocked: boolean;
	readonly draw: number;
	readonly recoverSec: number;
	/** 翻弓橫斜角（rad）：0 = 完全垂直正對目標，>0 = 抽箭起手時於腰際斜橫持弓。 */
	readonly bowRoll?: number;
	/** 放箭殘心弓身向前下方點頭擺動角（rad）：>0 = 向前下方微傾釋放張力。 */
	readonly bowNodPitch?: number;
	/** 滿弓蓄力尾段聚氣微風環強度（0–1）。 */
	readonly windGather?: number;
}

/** 赤壁東風：舉劍喚風、每波揮劍下令、收尾後拄劍喘氣。 */
const COMMAND_TIME = 0.75;

type PosePhase = "windup" | "charging" | "strike" | "recover";
type PoseKind = EnemyTelegraphKind | "transform" | "eastwind";

interface PoseEntry {
	id: number;
	model: Model;
	kind: PoseKind;
	phase: PosePhase;
	startedAt: number;
	windupDur: number;
	phaseStartedAt: number;
	phaseDur: number;
}

interface SkillPoseHooks {
	onPoseStarted?: (model: Model) => void;
	onPoseReset?: (model: Model, resetIdentity: boolean) => void;
	onAllCleared?: () => void;
}

const posesByModel = new Map<Model, PoseEntry>();
const modelByTelegraphId = new Map<number, Model>();
let hooks: SkillPoseHooks = {};

export function setSkillPoseHooks(nextHooks: SkillPoseHooks): void {
	hooks = nextHooks;
}

function findJoint(model: Model, name: string): EnemyJoint | undefined {
	const inst = model.FindFirstChild(name, true);
	if (!inst) return undefined;
	if (inst.IsA("Motor6D") || inst.IsA("AnimationConstraint")) return inst;
	return undefined;
}

export function collectEnemyJoints(model: Model): EnemyJointMap {
	const root = findJoint(model, "Root");
	const waist = findJoint(model, "Waist");
	const neck = findJoint(model, "Neck");
	const leftShoulder = findJoint(model, "LeftShoulder");
	const leftElbow = findJoint(model, "LeftElbow");
	const rightShoulder = findJoint(model, "RightShoulder");
	const rightElbow = findJoint(model, "RightElbow");
	const leftHip = findJoint(model, "LeftHip");
	const leftKnee = findJoint(model, "LeftKnee");
	const rightHip = findJoint(model, "RightHip");
	const rightKnee = findJoint(model, "RightKnee");
	const leftAnkle = findJoint(model, "LeftAnkle");
	const rightAnkle = findJoint(model, "RightAnkle");
	const leftWrist = findJoint(model, "LeftWrist");
	const rightWrist = findJoint(model, "RightWrist");
	const all: EnemyJoint[] = [];
	for (const j of [
		root,
		waist,
		neck,
		leftShoulder,
		leftElbow,
		rightShoulder,
		rightElbow,
		leftHip,
		leftKnee,
		rightHip,
		rightKnee,
		leftAnkle,
		rightAnkle,
		leftWrist,
		rightWrist,
	]) {
		if (j) all.push(j);
	}
	return {
		root,
		waist,
		neck,
		leftShoulder,
		leftElbow,
		rightShoulder,
		rightElbow,
		leftHip,
		leftKnee,
		rightHip,
		rightKnee,
		leftAnkle,
		rightAnkle,
		leftWrist,
		rightWrist,
		all,
	};
}

export function easeOutCubic(t: number): number {
	const x = math.clamp(t, 0, 1);
	const inv = 1 - x;
	return 1 - inv * inv * inv;
}

export function easeOutQuad(t: number): number {
	const x = math.clamp(t, 0, 1);
	const inv = 1 - x;
	return 1 - inv * inv;
}

export function easeInOutQuad(t: number): number {
	const x = math.clamp(t, 0, 1);
	return x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) * (-2 * x + 2) * 0.5;
}

/** C2 連續五次平滑曲線（起終點一階與二階導數皆為 0），徹底消除分段交界折點與卡頓。 */
export function smootherstep(t: number): number {
	const x = math.clamp(t, 0, 1);
	return x * x * x * (x * (x * 6 - 15) + 10);
}

export function worldRot(basis: CFrame, inv: CFrame, pitch: number, yaw: number, roll: number): CFrame {
	return basis.mul(CFrame.Angles(pitch, yaw, roll)).mul(inv);
}

function lerpNum(a: number, b: number, t: number): number {
	return a + (b - a) * t;
}

/** 奧運反曲弓拉弦臂世界旋轉：Ry(yaw) * Rz(roll) * Ry(twist)，讓右肘維持高舉水平且前臂沿箭軸直收下巴。 */
function recurveDrawArmWorld(basis: CFrame, inv: CFrame, yaw: number, roll: number, twist: number): CFrame {
	return basis.mul(CFrame.Angles(0, yaw, 0)).mul(CFrame.Angles(0, 0, roll)).mul(CFrame.Angles(0, twist, 0)).mul(inv);
}

/** 套用奧運反曲弓 80° T 字側身與微屈膝下沉戰鬥弓步，回傳 UpperTorso 總旋轉逆矩陣供頭／肩抵銷。 */
function applyArcheryStance(
	j: EnemyJointMap,
	basis: CFrame,
	inv: CFrame,
	apply: ApplyJointFn,
	rootYaw: number,
	rootDip: number,
	waistPitch: number,
	waistYaw: number,
	stanceW: number,
	w: number,
): CFrame {
	const rootRot = worldRot(basis, inv, 0, rootYaw, 0);
	const rootInv = rootRot.Inverse();
	const waistWorld = worldRot(basis, inv, waistPitch, waistYaw, 0);
	const torsoWorld = rootRot.mul(waistWorld);

	apply(j.root, new CFrame(0, rootDip * stanceW, 0).mul(rootRot), w);
	apply(j.waist, waistWorld, w);

	if (stanceW > 0.002) {
		const hipW = w * stanceW;
		// 下半身在 LowerTorso 側轉座標系下微外開屈胯屈膝，形成穩固側身戰鬥弓步。
		const lHipLocal = worldRot(basis, inv, 0.26 * stanceW, 0, -0.22 * stanceW);
		const rHipLocal = worldRot(basis, inv, 0.18 * stanceW, 0, 0.24 * stanceW);
		apply(j.leftHip, rootRot.mul(lHipLocal).mul(rootInv), hipW);
		apply(j.leftKnee, worldRot(basis, inv, -0.36 * stanceW, 0, 0), hipW);
		apply(j.rightHip, rootRot.mul(rHipLocal).mul(rootInv), hipW);
		apply(j.rightKnee, worldRot(basis, inv, -0.3 * stanceW, 0, 0), hipW);
	}
	return torsoWorld.Inverse();
}

function evalAimLine(
	entry: PoseEntry,
	j: EnemyJointMap,
	profile: EnemyAnimProfile,
	now: number,
	basis: CFrame,
	inv: CFrame,
	apply: ApplyJointFn,
	skipProcedural: boolean,
): boolean {
	const cfg = profile.aimLine;
	const waistPitchBase = cfg.waistPitch ?? 0;
	const rootYawBase = cfg.rootYaw ?? -0.68;
	const rootDipBase = (cfg.rootDip ?? -0.16) * math.max(entry.model.GetScale(), 0.1);

	if (entry.phase === "windup") {
		const elapsed = now - entry.startedAt;
		const alpha = math.clamp(elapsed / math.max(0.15, entry.windupDur), 0, 1);

		if (!skipProcedural) {
			if (cfg.quiverDraw === true) {
				// 奧運反曲弓標準 T 字側身四段式射箭：
				// 1) 0~22% 背後高舉摸箭筒抽箭＋左手腰際斜橫起弓
				// 2) 22~42% 翻弓立直舉至肩高＋搭箭上弦＋微屈膝下沉開步展開 ~78° T 字側身
				// 3) 42~82% 左臂水平鎖定直指目標＋右臂高肘水平直拉至下巴定錨（箭尖→高右肘一直線）
				// 4) 82~100% 穩固瞄準定格＋滿弓聚氣微風環
				// 所有上半身子關節（Neck／LeftShoulder／RightShoulder）皆乘上 torsoInv 抵銷 Root+Waist 側轉。
				const w = smootherstep(alpha / 0.14);
				let rootYaw = rootYawBase;
				let waistYaw = cfg.waistYaw;
				let waistPitch = waistPitchBase;
				let stanceW = 0;
				let lsPitch = cfg.leftShoulderPitch;
				let lsRoll = 0.02;
				let lePitch = 0.03;
				let rYaw = -1.12;
				let rRoll = 1.66;
				let rTwist = -0.2;
				let rePitch = cfg.rightElbowBase + cfg.rightElbowDraw;

				if (alpha < 0.22) {
					// 第 1 段：右手高舉往右肩後側箭筒抽箭，左手在腰際斜橫起弓，軀幹開始側轉
					const k = smootherstep(alpha / 0.22);
					rootYaw = lerpNum(-0.14, rootYawBase * 0.42, k);
					waistYaw = lerpNum(-0.14, cfg.waistYaw * 0.42, k);
					waistPitch = 0;
					stanceW = lerpNum(0, 0.28, k);
					lsPitch = lerpNum(0.76, 1.12, k);
					lsRoll = lerpNum(0.06, 0.04, k);
					lePitch = lerpNum(0.26, 0.15, k);
					rYaw = lerpNum(-0.32, -0.95, k);
					rRoll = lerpNum(1.25, 2.42, k);
					rTwist = lerpNum(-0.22, -0.3, k);
					rePitch = lerpNum(1.1, 1.75, k);
				} else if (alpha < 0.42) {
					// 第 2 段：抽箭順勢搭上弓弦＋左手流暢把弓翻轉垂直舉至肩高＋下沉開步展開 T 字側身
					const k = smootherstep((alpha - 0.22) / 0.2);
					rootYaw = lerpNum(rootYawBase * 0.42, rootYawBase, k);
					waistYaw = lerpNum(cfg.waistYaw * 0.42, cfg.waistYaw, k);
					waistPitch = waistPitchBase;
					stanceW = lerpNum(0.28, 1, k);
					lsPitch = lerpNum(1.12, cfg.leftShoulderPitch, k);
					lsRoll = lerpNum(0.04, 0.02, k);
					lePitch = lerpNum(0.15, 0.03, k);
					rYaw = lerpNum(-0.95, 0.1, k);
					rRoll = lerpNum(2.42, 1.42, k);
					rTwist = lerpNum(-0.3, -0.25, k);
					rePitch = lerpNum(1.75, cfg.rightElbowBase, k);
				} else {
					// 第 3 段（42~82%）水平直線拉滿（高右肘＋下巴定錨）＋第 4 段（82~100%）穩固瞄準定格
					const pullT = smootherstep(math.clamp((alpha - 0.42) / 0.4, 0, 1));
					const tremorAmt = cfg.fullDrawTremor ?? 0.008;
					const canTremor = alpha >= 0.82 && !GuiService.ReducedMotionEnabled;
					const tremorGain = canTremor ? (alpha - 0.82) / 0.18 : 0;
					const tremor = canTremor ? math.sin(now * 38) * tremorAmt * tremorGain : 0;

					// 滿弓時再微微開胸 2–3°，使左肩更精準正對目標
					rootYaw = rootYawBase * (1 + 0.03 * pullT);
					waistYaw = cfg.waistYaw * (1 + 0.04 * pullT);
					waistPitch = waistPitchBase;
					stanceW = 1;
					lsPitch = cfg.leftShoulderPitch + tremor * 0.25;
					lsRoll = 0.02;
					lePitch = 0.03;
					rYaw = lerpNum(0.1, -1.12, pullT) + tremor * 0.5;
					rRoll = lerpNum(1.42, 1.66, pullT) + tremor * 0.35;
					rTwist = lerpNum(-0.25, -0.2, pullT);
					rePitch = cfg.rightElbowBase + cfg.rightElbowDraw * pullT + tremor * 0.5;
				}

				const torsoInv = applyArcheryStance(j, basis, inv, apply, rootYaw, rootDipBase, waistPitch, waistYaw, stanceW, w);
				apply(j.neck, worldRot(basis, inv, 0.02, 0, 0).mul(torsoInv), w);
				apply(j.leftShoulder, worldRot(basis, inv, lsPitch, 0, lsRoll).mul(torsoInv), w);
				apply(j.leftElbow, worldRot(basis, inv, lePitch, 0, 0), w);
				apply(j.rightShoulder, recurveDrawArmWorld(basis, inv, rYaw, rRoll, rTwist).mul(torsoInv), w);
				apply(j.rightElbow, worldRot(basis, inv, rePitch, 0, 0), w);
			} else {
				const w = easeOutCubic(elapsed / math.max(0.08, cfg.enterDuration));
				const draw = easeInOutQuad(elapsed / math.max(0.2, entry.windupDur));
				apply(j.waist, worldRot(basis, inv, waistPitchBase, cfg.waistYaw, 0), w);
				apply(j.leftShoulder, worldRot(basis, inv, cfg.leftShoulderPitch, 0.08, 0.1), w);
				apply(j.leftElbow, worldRot(basis, inv, 0.14, 0, 0), w);
				apply(j.rightShoulder, worldRot(basis, inv, cfg.rightShoulderPitch - 0.12 * draw, -0.18, 0.44 + 0.12 * draw), w);
				apply(j.rightElbow, worldRot(basis, inv, cfg.rightElbowBase + cfg.rightElbowDraw * draw, 0, 0), w);
			}
		}
		if (elapsed >= entry.windupDur + 0.05) {
			entry.phase = "recover";
			entry.phaseStartedAt = now;
			entry.phaseDur = cfg.recoverDuration;
		}
		return true;
	}
	const t = (now - entry.phaseStartedAt) / math.max(0.05, entry.phaseDur);
	if (t >= 1) return false;
	if (!skipProcedural) {
		if (cfg.quiverDraw === true) {
			// 放箭殘心與隨揮（0~45%）：右手沿下顎俐落向後彈開至右耳後／頸側（右肘維持高舉後移），
			// 左手臂維持前伸定格不垂下（搭配 archerBowVisual.ts 弓身向前下方微傾點頭擺動）；
			// 後 55%（45~100%）再以 smootherstep 平滑起身收弓回正。
			const recoilKick = cfg.recoilLeftPitch ?? 0.04;
			const ftRightRoll = cfg.followThroughRightRoll ?? 1.62;
			const ftRightElbow = cfg.followThroughRightElbow ?? 2.02;
			if (t < 0.45) {
				const k = smootherstep(t / 0.45);
				const kickCurve = math.sin(math.min(1, t / 0.22) * math.pi);
				const torsoInv = applyArcheryStance(
					j,
					basis,
					inv,
					apply,
					rootYawBase * 1.03,
					rootDipBase,
					waistPitchBase,
					cfg.waistYaw * 1.04,
					1,
					1,
				);
				apply(j.neck, worldRot(basis, inv, 0.02, 0, 0).mul(torsoInv), 1);
				// 左手臂維持筆直前伸定格，僅極微釋放張力反饋
				apply(j.leftShoulder, worldRot(basis, inv, cfg.leftShoulderPitch + recoilKick * kickCurve, 0, 0.02).mul(torsoInv), 1);
				apply(j.leftElbow, worldRot(basis, inv, 0.03, 0, 0), 1);
				// 右手沿下顎向後彈開至右耳後／頸側，右肘保持高舉並順勢後移
				const rYaw = lerpNum(-1.12, -1.48, k);
				const rRoll = lerpNum(1.66, ftRightRoll, k);
				const rTwist = lerpNum(-0.2, -0.15, k);
				const rePitch = lerpNum(cfg.rightElbowBase + cfg.rightElbowDraw, ftRightElbow, k);
				apply(j.rightShoulder, recurveDrawArmWorld(basis, inv, rYaw, rRoll, rTwist).mul(torsoInv), 1);
				apply(j.rightElbow, worldRot(basis, inv, rePitch, 0, 0), 1);
			} else {
				const w = 1 - smootherstep((t - 0.45) / 0.55);
				const torsoInv = applyArcheryStance(
					j,
					basis,
					inv,
					apply,
					rootYawBase * 1.03,
					rootDipBase,
					waistPitchBase,
					cfg.waistYaw * 1.04,
					w,
					w,
				);
				apply(j.neck, worldRot(basis, inv, 0.02, 0, 0).mul(torsoInv), w);
				apply(j.leftShoulder, worldRot(basis, inv, cfg.leftShoulderPitch, 0, 0.02).mul(torsoInv), w);
				apply(j.leftElbow, worldRot(basis, inv, 0.06, 0, 0), w);
				apply(j.rightShoulder, recurveDrawArmWorld(basis, inv, -1.48, ftRightRoll, -0.15).mul(torsoInv), w);
				apply(j.rightElbow, worldRot(basis, inv, ftRightElbow, 0, 0), w);
			}
		} else {
			const w = 1 - easeInOutQuad(t);
			apply(j.waist, worldRot(basis, inv, -0.03, cfg.waistYaw * 0.76, 0), w);
			apply(j.leftShoulder, worldRot(basis, inv, cfg.leftShoulderPitch - 0.06, 0.05, 0.08), w);
			apply(j.leftElbow, worldRot(basis, inv, 0.12, 0, 0), w);
			apply(j.rightShoulder, worldRot(basis, inv, 0.72, -0.25, 0.58), w);
			apply(j.rightElbow, worldRot(basis, inv, 0.65, 0, 0), w);
		}
	}
	return true;
}

/** 回傳弓兵目前拉弓／放箭的視覺狀態（供 archerBowVisual.ts 同步驅動 V 字拉弦、搭箭與回彈弦震）。 */
export function getAimLineBowState(model: Model, now: number): BowVisualState | undefined {
	const entry = posesByModel.get(model);
	if (!entry || entry.kind !== "aimLine") return undefined;
	const cfg = getModelAnimProfile(model).aimLine;
	if (entry.phase === "windup") {
		const alpha = math.clamp((now - entry.startedAt) / math.max(0.15, entry.windupDur), 0, 1);
		if (cfg.quiverDraw === true) {
			// 0~22% 腰際斜橫起弓（bowRoll ~60° = 1.05 rad），尚未搭箭
			if (alpha < 0.22) {
				const cant = lerpNum(0.75, 1.05, smootherstep(alpha / 0.22));
				return { phase: "windup", nocked: false, draw: 0, recoverSec: 0, bowRoll: cant, bowNodPitch: 0, windGather: 0 };
			}
			// 22~42% 翻弓立直（1.05 -> 0 rad）＋搭箭上弦
			if (alpha < 0.42) {
				const flipT = smootherstep((alpha - 0.22) / 0.2);
				const bowRoll = 1.05 * (1 - flipT);
				return { phase: "windup", nocked: alpha >= 0.36, draw: 0, recoverSec: 0, bowRoll, bowNodPitch: 0, windGather: 0 };
			}
			// 42~82% 水平拉滿，82~100% 穩固瞄準定格＋滿弓聚氣微風環
			const pullT = smootherstep(math.clamp((alpha - 0.44) / 0.38, 0, 1));
			const windGather = alpha >= 0.82 ? math.clamp((alpha - 0.82) / 0.18, 0, 1) : 0;
			return {
				phase: "windup",
				nocked: true,
				draw: pullT,
				recoverSec: 0,
				bowRoll: 0,
				bowNodPitch: 0,
				windGather,
			};
		}
		return { phase: "windup", nocked: true, draw: easeInOutQuad(alpha), recoverSec: 0 };
	}
	if (entry.phase === "recover") {
		const recoverSec = math.max(0, now - entry.phaseStartedAt);
		const t = math.clamp(recoverSec / math.max(0.05, entry.phaseDur), 0, 1);
		// 放箭瞬間弓身向前下方自然點頭擺動（約 21° = 0.37 rad，帶阻尼回正）
		let bowNodPitch = 0;
		if (cfg.quiverDraw === true) {
			if (t < 0.45) {
				const k = smootherstep(t / 0.26);
				const bounce = math.sin(math.min(1, t / 0.45) * math.pi * 1.5) * math.exp(-t * 3.2) * 0.05;
				bowNodPitch = math.max(0, 0.37 * k + bounce);
			} else {
				bowNodPitch = 0.37 * (1 - smootherstep((t - 0.45) / 0.55));
			}
		}
		return { phase: "recover", nocked: false, draw: 0, recoverSec, bowRoll: 0, bowNodPitch, windGather: 0 };
	}
	return undefined;
}

function evalHeavyWindup(
	entry: PoseEntry,
	j: EnemyJointMap,
	profile: EnemyAnimProfile,
	now: number,
	basis: CFrame,
	inv: CFrame,
	apply: ApplyJointFn,
	skipProcedural: boolean,
): boolean {
	const cfg = profile.skill;
	const isBossSector = profile.id === "polearm_boss" && entry.kind === "sector";
	const isOverheadHeavy = profile.id === "heavy_elite" || (profile.id === "polearm_boss" && entry.kind === "circle");

	if (entry.phase === "windup") {
		const elapsed = now - entry.startedAt;
		const alpha = math.clamp(elapsed / math.max(0.15, entry.windupDur), 0, 1);
		if (!skipProcedural) {
			if (isBossSector) {
				// 張遼扇形震波：低重心向右深度蓄勢拉滿，為 180° 暴力大橫掃蓄力。
				const ease = smootherstep(math.clamp(alpha / 0.82, 0, 1));
				const quiver = alpha > 0.78 ? math.sin(now * 44) * 0.025 * ((alpha - 0.78) / 0.22) : 0;
				const waistWorld = worldRot(basis, inv, 0.26 * ease, -0.92 * ease, 0);
				const waistInv = waistWorld.Inverse();
				apply(j.waist, waistWorld, ease);
				apply(j.neck, worldRot(basis, inv, 0.04, 0, 0).mul(waistInv), ease);
				apply(j.rightShoulder, worldRot(basis, inv, 1.05 * ease + quiver, -0.62 * ease, 0.64 * ease).mul(waistInv), ease);
				apply(j.rightElbow, worldRot(basis, inv, 0.42 * ease, 0, 0), ease);
				apply(j.leftShoulder, worldRot(basis, inv, 0.92 * ease, -0.52 * ease, -0.18 * ease).mul(waistInv), ease);
				apply(j.leftElbow, worldRot(basis, inv, 0.74 * ease, 0, 0), ease);
			} else if (isOverheadHeavy) {
				// 重甲菁英重擊／張遼紅圈砸地：0.0–0.78 雙手高舉過頭後仰 → 0.78–1.0 停頓一瞬蓄壓微震。
				const lift = smootherstep(math.clamp(alpha / 0.78, 0, 1));
				const holdTremor = alpha > 0.78 ? math.sin(now * 44) * 0.024 * ((alpha - 0.78) / 0.22) : 0;
				const waistWorld = worldRot(basis, inv, cfg.windupWaistPitch * lift, cfg.windupWaistYaw * lift, 0);
				const waistInv = waistWorld.Inverse();
				apply(j.waist, waistWorld, lift);
				apply(j.neck, worldRot(basis, inv, -0.12 * lift, 0, 0).mul(waistInv), lift);
				apply(j.rightShoulder, worldRot(basis, inv, cfg.windupRightPitch * lift + holdTremor, -0.16 * lift, cfg.windupRightRoll * lift).mul(waistInv), lift);
				apply(j.rightElbow, worldRot(basis, inv, cfg.windupRightElbow * lift, 0, 0), lift);
				apply(j.leftShoulder, worldRot(basis, inv, cfg.windupLeftPitch * lift + holdTremor, 0.22 * lift, cfg.windupLeftRoll * lift).mul(waistInv), lift);
				apply(j.leftElbow, worldRot(basis, inv, 0.48 * lift, 0, 0), lift);
			} else {
				const ease = easeOutCubic(alpha);
				const quiver = alpha > 0.76 ? math.sin(now * 40) * 0.028 * ((alpha - 0.76) / 0.24) : 0;
				apply(j.waist, worldRot(basis, inv, cfg.windupWaistPitch * ease, cfg.windupWaistYaw * ease, 0), ease);
				apply(j.rightShoulder, worldRot(basis, inv, cfg.windupRightPitch * ease + quiver, 0, cfg.windupRightRoll * ease), ease);
				apply(j.rightElbow, worldRot(basis, inv, cfg.windupRightElbow * ease, 0, 0), ease);
				apply(j.leftShoulder, worldRot(basis, inv, cfg.windupLeftPitch * ease, 0, cfg.windupLeftRoll * ease), ease);
				apply(j.leftElbow, worldRot(basis, inv, 0.66 * ease, 0, 0), ease);
			}
		}
		if (elapsed >= entry.windupDur + 0.06) {
			entry.phase = "strike";
			entry.phaseStartedAt = now;
			entry.phaseDur = cfg.strikeDuration;
		}
		return true;
	}

	const t = (now - entry.phaseStartedAt) / math.max(0.08, entry.phaseDur);
	if (t >= 1) return false;
	if (!skipProcedural) {
		if (isBossSector) {
			// 張遼扇形震波：低重心 180° 暴力大橫掃（-0.92 rad 狂掃至 +1.28 rad）→ 收勢。
			if (t < 0.36) {
				const k = smootherstep(t / 0.36);
				const waistWorld = worldRot(basis, inv, lerpNum(0.26, 0.3, k), lerpNum(-0.92, 1.28, k), 0);
				const waistInv = waistWorld.Inverse();
				apply(j.waist, waistWorld, 1);
				apply(j.neck, worldRot(basis, inv, 0, 0, 0).mul(waistInv), 1);
				apply(j.rightShoulder, worldRot(basis, inv, lerpNum(1.05, 1.24, k), lerpNum(-0.62, 0.88, k), lerpNum(0.64, -0.44, k)).mul(waistInv), 1);
				apply(j.rightElbow, worldRot(basis, inv, lerpNum(0.42, 0.18, k), 0, 0), 1);
				apply(j.leftShoulder, worldRot(basis, inv, lerpNum(0.92, 1.06, k), lerpNum(-0.52, 0.94, k), lerpNum(-0.18, -0.52, k)).mul(waistInv), 1);
				apply(j.leftElbow, worldRot(basis, inv, lerpNum(0.74, 0.24, k), 0, 0), 1);
			} else {
				const w = 1 - smootherstep((t - 0.36) / 0.64);
				const waistWorld = worldRot(basis, inv, 0.3, 1.28, 0);
				const waistInv = waistWorld.Inverse();
				apply(j.waist, waistWorld, w);
				apply(j.neck, worldRot(basis, inv, 0, 0, 0).mul(waistInv), w);
				apply(j.rightShoulder, worldRot(basis, inv, 1.24, 0.88, -0.44).mul(waistInv), w);
				apply(j.rightElbow, worldRot(basis, inv, 0.18, 0, 0), w);
				apply(j.leftShoulder, worldRot(basis, inv, 1.06, 0.94, -0.52).mul(waistInv), w);
				apply(j.leftElbow, worldRot(basis, inv, 0.24, 0, 0), w);
			}
		} else if (isOverheadHeavy) {
			// 重甲菁英重擊／張遼紅圈砸地：爆發下砸 → 短暫壓地停頓 → 沉穩收回。
			if (t < 0.26) {
				const k = easeOutCubic(t / 0.26);
				const waistWorld = worldRot(basis, inv, lerpNum(cfg.windupWaistPitch, cfg.strikeWaistPitch, k), lerpNum(cfg.windupWaistYaw, cfg.strikeWaistYaw, k), 0);
				const waistInv = waistWorld.Inverse();
				apply(j.waist, waistWorld, 1);
				apply(j.neck, worldRot(basis, inv, lerpNum(-0.12, 0.08, k), 0, 0).mul(waistInv), 1);
				apply(j.rightShoulder, worldRot(basis, inv, lerpNum(cfg.windupRightPitch, cfg.strikeRightPitch, k), lerpNum(-0.16, 0.28, k), lerpNum(cfg.windupRightRoll, cfg.strikeRightRoll, k)).mul(waistInv), 1);
				apply(j.rightElbow, worldRot(basis, inv, lerpNum(cfg.windupRightElbow, 0.2, k), 0, 0), 1);
				apply(j.leftShoulder, worldRot(basis, inv, lerpNum(cfg.windupLeftPitch, cfg.strikeLeftPitch, k), lerpNum(0.22, -0.14, k), lerpNum(cfg.windupLeftRoll, 0.16, k)).mul(waistInv), 1);
				apply(j.leftElbow, worldRot(basis, inv, lerpNum(0.48, 0.26, k), 0, 0), 1);
			} else if (t < 0.44) {
				// 砸地瞬間沉重定格。
				const waistWorld = worldRot(basis, inv, cfg.strikeWaistPitch, cfg.strikeWaistYaw, 0);
				const waistInv = waistWorld.Inverse();
				apply(j.waist, waistWorld, 1);
				apply(j.neck, worldRot(basis, inv, 0.08, 0, 0).mul(waistInv), 1);
				apply(j.rightShoulder, worldRot(basis, inv, cfg.strikeRightPitch, 0.28, cfg.strikeRightRoll).mul(waistInv), 1);
				apply(j.rightElbow, worldRot(basis, inv, 0.2, 0, 0), 1);
				apply(j.leftShoulder, worldRot(basis, inv, cfg.strikeLeftPitch, -0.14, 0.16).mul(waistInv), 1);
				apply(j.leftElbow, worldRot(basis, inv, 0.26, 0, 0), 1);
			} else {
				const w = 1 - smootherstep((t - 0.44) / 0.56);
				const waistWorld = worldRot(basis, inv, cfg.strikeWaistPitch, cfg.strikeWaistYaw, 0);
				const waistInv = waistWorld.Inverse();
				apply(j.waist, waistWorld, w);
				apply(j.neck, worldRot(basis, inv, 0.08, 0, 0).mul(waistInv), w);
				apply(j.rightShoulder, worldRot(basis, inv, cfg.strikeRightPitch, 0.28, cfg.strikeRightRoll).mul(waistInv), w);
				apply(j.rightElbow, worldRot(basis, inv, 0.2, 0, 0), w);
				apply(j.leftShoulder, worldRot(basis, inv, cfg.strikeLeftPitch, -0.14, 0.16).mul(waistInv), w);
				apply(j.leftElbow, worldRot(basis, inv, 0.26, 0, 0), w);
			}
		} else if (t < 0.28) {
			const k = easeOutCubic(t / 0.28);
			const wPitch = cfg.windupWaistPitch + (cfg.strikeWaistPitch - cfg.windupWaistPitch) * k;
			const wYaw = cfg.windupWaistYaw + (cfg.strikeWaistYaw - cfg.windupWaistYaw) * k;
			const rsPitch = cfg.windupRightPitch + (cfg.strikeRightPitch - cfg.windupRightPitch) * k;
			const rsRoll = cfg.windupRightRoll + (cfg.strikeRightRoll - cfg.windupRightRoll) * k;
			const lsPitch = cfg.windupLeftPitch + (cfg.strikeLeftPitch - cfg.windupLeftPitch) * k;
			apply(j.waist, worldRot(basis, inv, wPitch, wYaw, 0), 1);
			apply(j.rightShoulder, worldRot(basis, inv, rsPitch, 0, rsRoll), 1);
			apply(j.rightElbow, worldRot(basis, inv, cfg.windupRightElbow - 0.24 * k, 0, 0), 1);
			apply(j.leftShoulder, worldRot(basis, inv, lsPitch, 0, cfg.windupLeftRoll * (1 - k)), 1);
		} else {
			const w = 1 - easeInOutQuad((t - 0.28) / 0.72);
			apply(j.waist, worldRot(basis, inv, cfg.strikeWaistPitch, cfg.strikeWaistYaw, 0), w);
			apply(j.rightShoulder, worldRot(basis, inv, cfg.strikeRightPitch, 0, cfg.strikeRightRoll), w);
			apply(j.rightElbow, worldRot(basis, inv, 0.22, 0, 0), w);
			apply(j.leftShoulder, worldRot(basis, inv, cfg.strikeLeftPitch, 0, 0), w);
		}
	}
	return true;
}

function evalLaneCharge(
	entry: PoseEntry,
	j: EnemyJointMap,
	profile: EnemyAnimProfile,
	now: number,
	basis: CFrame,
	inv: CFrame,
	apply: ApplyJointFn,
	skipProcedural: boolean,
): boolean {
	const cfg = profile.skill;
	const isHeavy = profile.id === "heavy_elite";
	const isBoss = profile.id === "polearm_boss";
	if (entry.phase === "windup") {
		const elapsed = now - entry.startedAt;
		if (!skipProcedural) {
			const ease = smootherstep(elapsed / math.max(0.15, entry.windupDur));
			if (isHeavy || isBoss) {
				// 重甲菁英低頭壓低武器猛撞／張遼低重心直刺衝鋒蓄勢。
				const waistWorld = worldRot(basis, inv, cfg.chargeWindupLean * ease, -0.22 * ease, 0);
				const waistInv = waistWorld.Inverse();
				apply(j.waist, waistWorld, ease);
				apply(j.neck, worldRot(basis, inv, isHeavy ? 0.22 * ease : 0.06 * ease, 0, 0).mul(waistInv), ease);
				apply(j.rightShoulder, worldRot(basis, inv, 0.42 * ease, -0.22 * ease, 0.26 * ease).mul(waistInv), ease);
				apply(j.rightElbow, worldRot(basis, inv, 0.92 * ease, 0, 0), ease);
				apply(j.leftShoulder, worldRot(basis, inv, 0.94 * ease, 0.24 * ease, -0.28 * ease).mul(waistInv), ease);
				apply(j.leftElbow, worldRot(basis, inv, 0.72 * ease, 0, 0), ease);
			} else {
				apply(j.waist, worldRot(basis, inv, cfg.chargeWindupLean * ease, -0.14 * ease, 0), ease);
				apply(j.rightShoulder, worldRot(basis, inv, -0.58 * ease, 0, 0.28 * ease), ease);
				apply(j.rightElbow, worldRot(basis, inv, 0.55 * ease, 0, 0), ease);
				apply(j.leftShoulder, worldRot(basis, inv, 0.52 * ease, 0, 0.2 * ease), ease);
				apply(j.leftElbow, worldRot(basis, inv, 0.65 * ease, 0, 0), ease);
			}
		}
		if (elapsed >= entry.windupDur) {
			entry.phase = "charging";
			entry.phaseStartedAt = now;
			entry.phaseDur = CHARGE_MAX_SAFETY;
		}
		return true;
	}
	if (entry.phase === "charging") {
		const elapsed = now - entry.phaseStartedAt;
		if (elapsed >= entry.phaseDur) {
			entry.phase = "recover";
			entry.phaseStartedAt = now;
			entry.phaseDur = cfg.chargeRecoverDuration;
			return true;
		}
		if (!skipProcedural) {
			const enter = easeOutQuad(elapsed / 0.14);
			const lean = cfg.chargeWindupLean + (cfg.chargeLean - cfg.chargeWindupLean) * enter;
			const sway = math.sin(elapsed * 13) * cfg.chargeSwayAmp;
			if (isHeavy || isBoss) {
				const waistWorld = worldRot(basis, inv, lean, -0.18 + sway, 0);
				const waistInv = waistWorld.Inverse();
				apply(j.waist, waistWorld, 1);
				apply(j.neck, worldRot(basis, inv, isHeavy ? 0.26 : 0.04, 0, 0).mul(waistInv), 1);
				apply(j.rightShoulder, worldRot(basis, inv, 0.68, -0.18, 0.2).mul(waistInv), 1);
				apply(j.rightElbow, worldRot(basis, inv, 0.62, 0, 0), 1);
				apply(j.leftShoulder, worldRot(basis, inv, 1.18, 0.22, -0.22).mul(waistInv), 1);
				apply(j.leftElbow, worldRot(basis, inv, 0.44, 0, 0), 1);
			} else {
				apply(j.waist, worldRot(basis, inv, lean, sway, 0), 1);
				apply(j.rightShoulder, worldRot(basis, inv, -0.68, 0, 0.3), 1);
				apply(j.rightElbow, worldRot(basis, inv, 0.58, 0, 0), 1);
				apply(j.leftShoulder, worldRot(basis, inv, 0.82, 0, 0.18), 1);
				apply(j.leftElbow, worldRot(basis, inv, 0.85, 0, 0), 1);
			}
		}
		return true;
	}
	const t = (now - entry.phaseStartedAt) / math.max(0.05, entry.phaseDur);
	if (t >= 1) return false;
	if (!skipProcedural) {
		const w = 1 - smootherstep(t);
		if (isHeavy || isBoss) {
			const waistWorld = worldRot(basis, inv, cfg.chargeLean * 0.82, -0.12, 0);
			const waistInv = waistWorld.Inverse();
			apply(j.waist, waistWorld, w);
			apply(j.neck, worldRot(basis, inv, isHeavy ? 0.18 : 0.02, 0, 0).mul(waistInv), w);
			apply(j.rightShoulder, worldRot(basis, inv, 0.62, -0.14, 0.18).mul(waistInv), w);
			apply(j.rightElbow, worldRot(basis, inv, 0.56, 0, 0), w);
			apply(j.leftShoulder, worldRot(basis, inv, 1.04, 0.18, -0.18).mul(waistInv), w);
			apply(j.leftElbow, worldRot(basis, inv, 0.44, 0, 0), w);
		} else {
			apply(j.waist, worldRot(basis, inv, cfg.chargeLean * 0.84, 0, 0), w);
			apply(j.rightShoulder, worldRot(basis, inv, -0.5, 0, 0.22), w);
			apply(j.rightElbow, worldRot(basis, inv, 0.45, 0, 0), w);
			apply(j.leftShoulder, worldRot(basis, inv, 0.65, 0, 0.15), w);
			apply(j.leftElbow, worldRot(basis, inv, 0.65, 0, 0), w);
		}
	}
	return true;
}

/**
 * 關主半血魔化變身：
 * - 0.0s–1.1s：舉戟朝天、軀幹仰天後傾咆哮蓄氣，左手張開聚勢；
 * - 1.1s（放大至 1.7x 瞬間）：進一步張力爆發抬升；
 * - 2.0s 爆發（recover 階段）：順勢接一段霸氣 180° 大橫掃爆氣浪，再平滑回正進入二階段。
 */
function evalBossTransform(
	entry: PoseEntry,
	j: EnemyJointMap,
	profile: EnemyAnimProfile,
	now: number,
	basis: CFrame,
	inv: CFrame,
	apply: ApplyJointFn,
	skipProcedural: boolean,
): boolean {
	const cfg = profile.transform;
	if (entry.phase === "windup") {
		const elapsed = now - entry.startedAt;
		if (!skipProcedural) {
			const w = smootherstep(elapsed / math.max(0.12, cfg.enterDuration));
			const build = easeInOutQuad(elapsed / math.max(0.4, entry.windupDur));
			// 1.1s 放大至 1.7x 瞬間的額外仰天爆氣張力。
			const surge = math.exp(-(((elapsed - cfg.surgePeakSec) / 0.24) ** 2)) * 0.24;
			const postSurgeBoost = elapsed >= cfg.surgePeakSec ? 0.1 * smootherstep((elapsed - cfg.surgePeakSec) / 0.25) : 0;
			const quiver = elapsed > cfg.enterDuration ? math.sin(now * 38) * (0.018 + 0.032 * build) : 0;
			const waistWorld = worldRot(basis, inv, cfg.waistArch - surge - postSurgeBoost, -0.14 - 0.12 * build, quiver * 0.4);
			const waistInv = waistWorld.Inverse();
			apply(j.waist, waistWorld, w);
			apply(j.neck, worldRot(basis, inv, -0.38 - surge * 0.5, 0, 0).mul(waistInv), w);
			apply(j.rightShoulder, worldRot(basis, inv, cfg.rightRaisePitch + surge * 0.55 + quiver, -0.1, 0.28).mul(waistInv), w);
			apply(j.rightElbow, worldRot(basis, inv, 0.24, 0, 0), w);
			apply(j.leftShoulder, worldRot(basis, inv, cfg.leftSpreadPitch + surge * 0.55 + postSurgeBoost, -0.26, -0.58 - quiver).mul(waistInv), w);
			apply(j.leftElbow, worldRot(basis, inv, 0.48, 0, 0), w);
		}
		if (elapsed >= entry.windupDur - 0.08) {
			entry.phase = "recover";
			entry.phaseStartedAt = now;
			entry.phaseDur = cfg.recoverDuration;
		}
		return true;
	}

	const t = (now - entry.phaseStartedAt) / math.max(0.08, entry.phaseDur);
	if (t >= 1) return false;
	if (!skipProcedural) {
		if (t < 0.42) {
			// 2.0s 爆氣瞬間：從仰天舉戟順勢猛拉成霸氣 180° 大橫掃爆氣浪！
			const k = smootherstep(t / 0.42);
			const waistWorld = worldRot(basis, inv, lerpNum(cfg.waistArch, 0.24, k), lerpNum(-0.62, 1.18, k), 0);
			const waistInv = waistWorld.Inverse();
			apply(j.waist, waistWorld, 1);
			apply(j.neck, worldRot(basis, inv, lerpNum(-0.3, 0.02, k), 0, 0).mul(waistInv), 1);
			apply(j.rightShoulder, worldRot(basis, inv, lerpNum(cfg.rightRaisePitch, 1.18, k), lerpNum(-0.4, 0.84, k), lerpNum(0.32, -0.44, k)).mul(waistInv), 1);
			apply(j.rightElbow, worldRot(basis, inv, lerpNum(0.24, 0.16, k), 0, 0), 1);
			apply(j.leftShoulder, worldRot(basis, inv, lerpNum(cfg.leftSpreadPitch, 0.82, k), lerpNum(-0.26, -0.48, k), lerpNum(-0.58, -0.68, k)).mul(waistInv), 1);
			apply(j.leftElbow, worldRot(basis, inv, lerpNum(0.48, 0.28, k), 0, 0), 1);
		} else {
			// 平滑回正進入二階段戰鬥架勢。
			const w = 1 - smootherstep((t - 0.42) / 0.58);
			const waistWorld = worldRot(basis, inv, 0.24, 1.18, 0);
			const waistInv = waistWorld.Inverse();
			apply(j.waist, waistWorld, w);
			apply(j.neck, worldRot(basis, inv, 0.02, 0, 0).mul(waistInv), w);
			apply(j.rightShoulder, worldRot(basis, inv, 1.18, 0.84, -0.44).mul(waistInv), w);
			apply(j.rightElbow, worldRot(basis, inv, 0.16, 0, 0), w);
			apply(j.leftShoulder, worldRot(basis, inv, 0.82, -0.48, -0.68).mul(waistInv), w);
			apply(j.leftElbow, worldRot(basis, inv, 0.28, 0, 0), w);
		}
	}
	return true;
}

/** 赤壁東風。windup：舉劍喚風；strike：揮劍指向火船去的方向，做完自動回到舉劍；recover：放完彎腰喘氣。 */
function evalEastWind(entry: PoseEntry, j: EnemyJointMap, now: number, basis: CFrame, inv: CFrame, apply: ApplyJointFn): boolean {
	const since = now - entry.phaseStartedAt;
	// 結束訊息沒收到就照原定時間收掉。
	if (entry.phase === "recover" ? since > entry.phaseDur : now - entry.startedAt > entry.windupDur + 1) return false;
	const sway = math.sin(now * 2.6);
	let waist: [number, number] = [0.16 + sway * 0.03, 0]; // 正值是往後仰
	let neck = 0.18;
	let right: [number, number, number] = [2.05 + sway * 0.05, -0.1, 0.22];
	let rightElbow = 0.16;
	let left: [number, number, number] = [1.15 - sway * 0.08, -0.2, -0.85];
	let leftElbow = 0.35;
	if (entry.phase === "strike" && since < COMMAND_TIME) {
		// 0.14 秒揮下，停住，再慢慢舉回去。
		const k = since < 0.14 ? smootherstep(since / 0.14) : 1 - smootherstep((since - 0.4) / (COMMAND_TIME - 0.4));
		waist = [lerpNum(waist[0], -0.28, k), lerpNum(0, 0.4, k)];
		neck = lerpNum(neck, 0.12, k);
		right = [lerpNum(right[0], 0.55, k), lerpNum(right[1], 0.05, k), lerpNum(right[2], 0, k)];
		rightElbow = lerpNum(rightElbow, 0.05, k);
		left = [lerpNum(left[0], -0.5, k), left[1], lerpNum(left[2], -0.6, k)];
	} else if (entry.phase === "recover") {
		const breath = math.sin(now * 7) * 0.05;
		waist = [-0.6 + breath, 0.1];
		neck = -0.15 - breath;
		right = [-0.2 + breath, 0.1, 0.2];
		rightElbow = 0.2;
		left = [0.55 + breath, 0.2, -0.1];
		leftElbow = 0.6;
	}
	const waistWorld = worldRot(basis, inv, waist[0], waist[1], 0);
	const waistInv = waistWorld.Inverse();
	apply(j.waist, waistWorld, 1);
	apply(j.neck, worldRot(basis, inv, neck, 0, 0).mul(waistInv), 1);
	apply(j.rightShoulder, worldRot(basis, inv, right[0], right[1], right[2]).mul(waistInv), 1);
	apply(j.rightElbow, worldRot(basis, inv, rightElbow, 0, 0), 1);
	apply(j.leftShoulder, worldRot(basis, inv, left[0], left[1], left[2]).mul(waistInv), 1);
	apply(j.leftElbow, worldRot(basis, inv, leftElbow, 0, 0), 1);
	return true;
}

export function readSkillPhase(model: Model): Readonly<PoseEntry> | undefined {
	return posesByModel.get(model);
}

/** 回傳目前進行中技能的種類，供控制器決定長柄武器握點模式（例如衝鋒前指或揮擊原握點）。 */
export function activeSkillPoseKind(model: Model): PoseKind | undefined {
	return posesByModel.get(model)?.kind;
}

export function hasActiveSkillPose(model: Model): boolean {
	return posesByModel.has(model);
}

/** 回傳目前正在進行的技能動作槽位，供控制器檢查正式 AnimationId 優先播放。 */
export function activeSkillPoseSlot(model: Model): EnemyAnimSlotName | undefined {
	const entry = posesByModel.get(model);
	if (!entry) return undefined;
	if (entry.kind === "eastwind") return undefined;
	if (entry.kind === "transform") return "transform";
	if (entry.kind === "aimLine") return "aimLine";
	if (entry.kind === "lane") return entry.phase === "charging" ? "charge" : "skillWindup";
	return entry.phase === "strike" ? "skillStrike" : "skillWindup";
}

export function dropEnemySkillPose(model: Model): void {
	const entry = posesByModel.get(model);
	if (!entry) return;
	posesByModel.delete(model);
	if (modelByTelegraphId.get(entry.id) === model) {
		modelByTelegraphId.delete(entry.id);
	}
}

export function stepEnemySkillPose(
	model: Model,
	joints: EnemyJointMap,
	profile: EnemyAnimProfile,
	now: number,
	basis: CFrame,
	inv: CFrame,
	apply: ApplyJointFn,
	skipProcedural: boolean,
): boolean {
	const entry = posesByModel.get(model);
	if (!entry) return false;
	let alive: boolean;
	if (entry.kind === "transform") {
		alive = evalBossTransform(entry, joints, profile, now, basis, inv, apply, skipProcedural);
	} else if (entry.kind === "eastwind") {
		alive = evalEastWind(entry, joints, now, basis, inv, apply);
	} else if (entry.kind === "aimLine") {
		alive = evalAimLine(entry, joints, profile, now, basis, inv, apply, skipProcedural);
	} else if (entry.kind === "lane") {
		alive = evalLaneCharge(entry, joints, profile, now, basis, inv, apply, skipProcedural);
	} else {
		alive = evalHeavyWindup(entry, joints, profile, now, basis, inv, apply, skipProcedural);
	}
	if (!alive) dropEnemySkillPose(model);
	return alive;
}

/** 關主魔化變身起手：播放舉戟仰天蓄力姿勢。 */
export function startBossTransformPose(model: Model, duration: number): void {
	if (!model || !model.Parent) return;
	const hum = model.FindFirstChildOfClass("Humanoid");
	if (!hum || hum.Health <= 0) return;

	dropEnemySkillPose(model);
	const now = os.clock();
	const dur = math.max(0.4, duration);
	posesByModel.set(model, {
		id: -1,
		model,
		kind: "transform",
		phase: "windup",
		startedAt: now,
		windupDur: dur,
		phaseStartedAt: now,
		phaseDur: dur,
	});
	hooks.onPoseStarted?.(model);
}

/** 赤壁東風起手。duration：到外圈火環燒完為止。 */
export function startEastWindPose(model: Model, duration: number): void {
	const hum = model.FindFirstChildOfClass("Humanoid");
	if (!model.Parent || !hum || hum.Health <= 0) return;
	dropEnemySkillPose(model);
	const now = os.clock();
	posesByModel.set(model, { id: -1, model, kind: "eastwind", phase: "windup", startedAt: now, windupDur: duration, phaseStartedAt: now, phaseDur: duration });
	hooks.onPoseStarted?.(model);
}

/** 收到紅區預警時啟動對應骨架前搖姿勢。 */
export function startEnemySkillPose(payload: EnemyTelegraphPayload, lag: number): void {
	const model = payload.enemyModel;
	if (!model || !model.Parent) return;
	const hum = model.FindFirstChildOfClass("Humanoid");
	if (!hum || hum.Health <= 0) return;

	dropEnemySkillPose(model);
	const now = os.clock();
	const dur = math.max(0.08, payload.duration);
	const entry: PoseEntry = {
		id: payload.id,
		model,
		kind: payload.kind,
		phase: "windup",
		startedAt: now - lag,
		windupDur: dur,
		phaseStartedAt: now - lag,
		phaseDur: dur,
	};
	posesByModel.set(model, entry);
	modelByTelegraphId.set(payload.id, model);
	hooks.onPoseStarted?.(model);
}

/** 技能被中斷取消時立即還原姿勢。 */
export function cancelEnemySkillPose(telegraphId: number): void {
	const model = modelByTelegraphId.get(telegraphId);
	if (!model) return;
	dropEnemySkillPose(model);
	hooks.onPoseReset?.(model, true);
}

/** 收到出招／命中事件時推進到前劈下砸或平滑收招階段。 */
export function onEnemySkillImpactPose(kind: EnemyImpactKind, model: Model | undefined): void {
	if (!model) return;
	const entry = posesByModel.get(model);
	if (!entry) return;
	const now = os.clock();
	if (entry.kind === "eastwind") {
		if (kind === "fleetWave" || kind === "fleetEnd") {
			entry.phase = kind === "fleetWave" ? "strike" : "recover";
			entry.phaseStartedAt = now;
			entry.phaseDur = kind === "fleetWave" ? COMMAND_TIME : FLEET.staggerSeconds;
		} else if (kind === "fleetBreak") dropEnemySkillPose(model);
		return;
	}
	const profile = getModelAnimProfile(model);
	if (kind === "projectile" && entry.kind === "aimLine") {
		entry.phase = "recover";
		entry.phaseStartedAt = now;
		entry.phaseDur = profile.aimLine.recoverDuration;
		return;
	}
	if ((kind === "slam" || kind === "shockwave") && (entry.kind === "circle" || entry.kind === "sector")) {
		entry.phase = "strike";
		entry.phaseStartedAt = now;
		entry.phaseDur = profile.skill.strikeDuration;
		return;
	}
	if (kind === "chargeEnd" && entry.kind === "lane") {
		entry.phase = "recover";
		entry.phaseStartedAt = now;
		entry.phaseDur = profile.skill.chargeRecoverDuration;
		return;
	}
	if (kind === "enrage" && entry.kind === "transform") {
		entry.phase = "recover";
		entry.phaseStartedAt = now;
		entry.phaseDur = profile.transform.recoverDuration;
	}
}

/** 離開副本或重置時清除所有敵人技能姿勢並通知統一控制器歸還關節。 */
export function clearAllEnemySkillPoses(): void {
	const models: Model[] = [];
	for (const [m] of posesByModel) models.push(m);
	posesByModel.clear();
	modelByTelegraphId.clear();
	for (const m of models) hooks.onPoseReset?.(m, true);
	hooks.onAllCleared?.();
}
