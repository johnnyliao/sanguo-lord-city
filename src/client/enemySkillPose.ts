// 客戶端：敵人技能前搖、衝鋒、拉弓與關主魔化變身姿勢狀態機與緩動求值。
// 由 enemyAnimController.client.ts 的單一 PreAnimation 歸還＋PreSimulation 套用管線驅動，
// 不另開 RunService 連線，避免多個系統互搶 Motor6D.Transform。
import { getModelAnimProfile, type EnemyAnimProfile, type EnemyAnimSlotName } from "shared/enemyAnimProfiles";

const GuiService = game.GetService("GuiService");
import type { EnemyImpactKind, EnemyTelegraphKind, EnemyTelegraphPayload } from "shared/enemySkillNet";

const CHARGE_MAX_SAFETY = 3.0;

export type EnemyJoint = Motor6D | AnimationConstraint;
export type ApplyJointFn = (joint: EnemyJoint | undefined, ownWorldRot: CFrame, weight: number) => void;

export interface EnemyJointMap {
	waist?: EnemyJoint;
	neck?: EnemyJoint;
	leftShoulder?: EnemyJoint;
	leftElbow?: EnemyJoint;
	rightShoulder?: EnemyJoint;
	rightElbow?: EnemyJoint;
	all: EnemyJoint[];
}

export interface BowVisualState {
	readonly phase: "windup" | "recover";
	readonly nocked: boolean;
	readonly draw: number;
	readonly recoverSec: number;
}

type PosePhase = "windup" | "charging" | "strike" | "recover";
type PoseKind = EnemyTelegraphKind | "transform";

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
	const waist = findJoint(model, "Waist");
	const neck = findJoint(model, "Neck");
	const leftShoulder = findJoint(model, "LeftShoulder");
	const leftElbow = findJoint(model, "LeftElbow");
	const rightShoulder = findJoint(model, "RightShoulder");
	const rightElbow = findJoint(model, "RightElbow");
	const all: EnemyJoint[] = [];
	for (const j of [waist, neck, leftShoulder, leftElbow, rightShoulder, rightElbow]) {
		if (j) all.push(j);
	}
	return { waist, neck, leftShoulder, leftElbow, rightShoulder, rightElbow, all };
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
	const waistPitchBase = cfg.waistPitch ?? -0.05;
	const neckYawBase = cfg.neckCounterYaw ?? 0;

	if (entry.phase === "windup") {
		const elapsed = now - entry.startedAt;
		const alpha = math.clamp(elapsed / math.max(0.15, entry.windupDur), 0, 1);

		if (!skipProcedural) {
			if (cfg.quiverDraw === true) {
				// 四段式真實射箭：1) 0~24% 背後抽箭  2) 24~44% 搭箭上弦  3) 44~100% 側身拉滿蓄勁（尾段微抖）
				// 所有子關節（Neck／LeftShoulder／RightShoulder）先乘上 waistWorld.Inverse() 抵銷腰部側轉，
				// 確保左手持弓在世界空間中精準筆直指向角色正前方（攻擊方向），絕不跟著腰歪向側邊。
				const w = smootherstep(alpha / 0.16);
				let waistPitch = waistPitchBase * 0.5;
				let waistYaw = cfg.waistYaw * 0.55;
				let lsPitch = cfg.leftShoulderPitch * 0.66;
				let lsYaw = 0;
				let lsRoll = 0.02;
				let lePitch = 0.18;
				let rsPitch = 2.38;
				let rsYaw = -0.16;
				let rsRoll = -0.24;
				let rePitch = 1.52;

				if (alpha < 0.24) {
					// 第 1 段：右手反手伸向右肩後側箭筒抽箭，左手同步平舉正對目標
					const k = smootherstep(alpha / 0.24);
					waistPitch = lerpNum(0.02, waistPitchBase * 0.55, k);
					waistYaw = lerpNum(-0.24, cfg.waistYaw * 0.6, k);
					lsPitch = lerpNum(0.74, cfg.leftShoulderPitch * 0.82, k);
					lePitch = lerpNum(0.24, 0.16, k);
					rsPitch = lerpNum(0.78, 2.38, k);
					rsYaw = lerpNum(-0.1, -0.16, k);
					rsRoll = lerpNum(0.24, -0.24, k);
					rePitch = lerpNum(0.95, 1.52, k);
				} else if (alpha < 0.44) {
					// 第 2 段：把箭從右肩後帶到弓前搭上弓弦，左手伸直正對目標、腰部完全側身就位
					const k = smootherstep((alpha - 0.24) / 0.2);
					waistPitch = lerpNum(waistPitchBase * 0.55, waistPitchBase, k);
					waistYaw = lerpNum(cfg.waistYaw * 0.6, cfg.waistYaw, k);
					lsPitch = lerpNum(cfg.leftShoulderPitch * 0.82, cfg.leftShoulderPitch, k);
					lsYaw = 0;
					lsRoll = lerpNum(0.02, 0.02, k);
					lePitch = lerpNum(0.16, 0.05, k);
					rsPitch = lerpNum(2.38, 1.48, k);
					rsYaw = lerpNum(-0.16, 0.18, k);
					rsRoll = lerpNum(-0.24, 0.34, k);
					rePitch = lerpNum(1.52, cfg.rightElbowBase, k);
				} else {
					// 第 3 段：穩定開弓拉滿（44~78%）＋滿弓蓄勁微抖動（78~100%）
					const pullT = smootherstep(math.clamp((alpha - 0.44) / 0.34, 0, 1));
					const tremorAmt = cfg.fullDrawTremor ?? 0.02;
					const canTremor = alpha >= 0.78 && !GuiService.ReducedMotionEnabled;
					const tremorGain = canTremor ? (alpha - 0.78) / 0.22 : 0;
					const tremor = canTremor ? math.sin(now * 46) * tremorAmt * tremorGain : 0;

					waistPitch = waistPitchBase;
					waistYaw = cfg.waistYaw * (1 + 0.06 * pullT);
					lsPitch = cfg.leftShoulderPitch + tremor * 0.25;
					lsYaw = 0;
					lsRoll = 0.02;
					lePitch = 0.04;
					rsPitch = lerpNum(1.48, cfg.rightShoulderPitch, pullT) + tremor;
					rsYaw = lerpNum(0.18, -0.18, pullT);
					rsRoll = lerpNum(0.34, 0.68, pullT) + tremor * 0.5;
					rePitch = cfg.rightElbowBase + cfg.rightElbowDraw * pullT + tremor * 0.6;
				}

				const waistWorld = worldRot(basis, inv, waistPitch, waistYaw, 0);
				const waistInv = waistWorld.Inverse();
				apply(j.waist, waistWorld, w);
				// 頭部與左右肩皆以角色世界正前方為基準，自動反向抵銷腰部側轉。
				apply(j.neck, worldRot(basis, inv, 0.02, 0, 0).mul(waistInv), w);
				apply(j.leftShoulder, worldRot(basis, inv, lsPitch, lsYaw, lsRoll).mul(waistInv), w);
				apply(j.leftElbow, worldRot(basis, inv, lePitch, 0, 0), w);
				apply(j.rightShoulder, worldRot(basis, inv, rsPitch, rsYaw, rsRoll).mul(waistInv), w);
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
			// 第 4 段：放箭瞬間左手微揚後座力、右手沿臉側向後下方鬆弦隨揮，再以 smootherstep 平滑回正
			const recoilKick = cfg.recoilLeftPitch ?? 0.14;
			const ftRightPitch = cfg.followThroughRightPitch ?? 0.52;
			const ftRightRoll = cfg.followThroughRightRoll ?? 0.78;
			const ftRightElbow = cfg.followThroughRightElbow ?? 0.56;
			if (t < 0.32) {
				const k = smootherstep(t / 0.32);
				const kickCurve = math.sin(k * math.pi);
				const waistWorld = worldRot(basis, inv, waistPitchBase * (1 - 0.35 * k), lerpNum(cfg.waistYaw * 1.06, cfg.waistYaw * 0.72, k), 0);
				const waistInv = waistWorld.Inverse();
				apply(j.waist, waistWorld, 1);
				apply(j.neck, worldRot(basis, inv, 0.02, 0, 0).mul(waistInv), 1);
				apply(j.leftShoulder, worldRot(basis, inv, cfg.leftShoulderPitch + recoilKick * kickCurve, 0, 0.02 + 0.04 * kickCurve).mul(waistInv), 1);
				apply(j.leftElbow, worldRot(basis, inv, 0.04 + 0.1 * k, 0, 0), 1);
				apply(j.rightShoulder, worldRot(basis, inv, lerpNum(cfg.rightShoulderPitch, ftRightPitch, k), lerpNum(-0.18, -0.34, k), lerpNum(0.68, ftRightRoll, k)).mul(waistInv), 1);
				apply(j.rightElbow, worldRot(basis, inv, lerpNum(cfg.rightElbowBase + cfg.rightElbowDraw, ftRightElbow, k), 0, 0), 1);
			} else {
				const w = 1 - smootherstep((t - 0.32) / 0.68);
				const waistWorld = worldRot(basis, inv, waistPitchBase * 0.65, cfg.waistYaw * 0.72, 0);
				const waistInv = waistWorld.Inverse();
				apply(j.waist, waistWorld, w);
				apply(j.neck, worldRot(basis, inv, 0.02, 0, 0).mul(waistInv), w);
				apply(j.leftShoulder, worldRot(basis, inv, cfg.leftShoulderPitch, 0, 0.02).mul(waistInv), w);
				apply(j.leftElbow, worldRot(basis, inv, 0.14, 0, 0), w);
				apply(j.rightShoulder, worldRot(basis, inv, ftRightPitch, -0.34, ftRightRoll).mul(waistInv), w);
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
			if (alpha < 0.24) {
				return { phase: "windup", nocked: false, draw: 0, recoverSec: 0 };
			}
			if (alpha < 0.44) {
				const nocked = alpha >= 0.28;
				const preDraw = nocked ? easeInOutQuad((alpha - 0.28) / 0.16) * 0.12 : 0;
				return { phase: "windup", nocked, draw: preDraw, recoverSec: 0 };
			}
			const pullT = easeInOutQuad(math.clamp((alpha - 0.44) / 0.34, 0, 1));
			return { phase: "windup", nocked: true, draw: 0.12 + 0.88 * pullT, recoverSec: 0 };
		}
		return { phase: "windup", nocked: true, draw: easeInOutQuad(alpha), recoverSec: 0 };
	}
	if (entry.phase === "recover") {
		return { phase: "recover", nocked: false, draw: 0, recoverSec: math.max(0, now - entry.phaseStartedAt) };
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
	if (entry.phase === "windup") {
		const elapsed = now - entry.startedAt;
		const alpha = math.clamp(elapsed / math.max(0.15, entry.windupDur), 0, 1);
		if (!skipProcedural) {
			const ease = easeOutCubic(alpha);
			const quiver = alpha > 0.76 ? math.sin(now * 40) * 0.028 * ((alpha - 0.76) / 0.24) : 0;
			apply(j.waist, worldRot(basis, inv, cfg.windupWaistPitch * ease, cfg.windupWaistYaw * ease, 0), ease);
			apply(j.rightShoulder, worldRot(basis, inv, cfg.windupRightPitch * ease + quiver, 0, cfg.windupRightRoll * ease), ease);
			apply(j.rightElbow, worldRot(basis, inv, cfg.windupRightElbow * ease, 0, 0), ease);
			apply(j.leftShoulder, worldRot(basis, inv, cfg.windupLeftPitch * ease, 0, cfg.windupLeftRoll * ease), ease);
			apply(j.leftElbow, worldRot(basis, inv, 0.66 * ease, 0, 0), ease);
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
		if (t < 0.28) {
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
	if (entry.phase === "windup") {
		const elapsed = now - entry.startedAt;
		if (!skipProcedural) {
			const ease = easeOutCubic(elapsed / math.max(0.15, entry.windupDur));
			apply(j.waist, worldRot(basis, inv, cfg.chargeWindupLean * ease, -0.14 * ease, 0), ease);
			apply(j.rightShoulder, worldRot(basis, inv, -0.58 * ease, 0, 0.28 * ease), ease);
			apply(j.rightElbow, worldRot(basis, inv, 0.55 * ease, 0, 0), ease);
			apply(j.leftShoulder, worldRot(basis, inv, 0.52 * ease, 0, 0.2 * ease), ease);
			apply(j.leftElbow, worldRot(basis, inv, 0.65 * ease, 0, 0), ease);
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
			apply(j.waist, worldRot(basis, inv, lean, sway, 0), 1);
			apply(j.rightShoulder, worldRot(basis, inv, -0.68, 0, 0.3), 1);
			apply(j.rightElbow, worldRot(basis, inv, 0.58, 0, 0), 1);
			apply(j.leftShoulder, worldRot(basis, inv, 0.82, 0, 0.18), 1);
			apply(j.leftElbow, worldRot(basis, inv, 0.85, 0, 0), 1);
		}
		return true;
	}
	const t = (now - entry.phaseStartedAt) / math.max(0.05, entry.phaseDur);
	if (t >= 1) return false;
	if (!skipProcedural) {
		const w = 1 - easeInOutQuad(t);
		apply(j.waist, worldRot(basis, inv, cfg.chargeLean * 0.84, 0, 0), w);
		apply(j.rightShoulder, worldRot(basis, inv, -0.5, 0, 0.22), w);
		apply(j.rightElbow, worldRot(basis, inv, 0.45, 0, 0), w);
		apply(j.leftShoulder, worldRot(basis, inv, 0.65, 0, 0.15), w);
		apply(j.leftElbow, worldRot(basis, inv, 0.65, 0, 0), w);
	}
	return true;
}

/** 關主半血魔化變身：右手高舉戰戟、軀幹仰天後傾、左手張開聚勢，爆發後平滑還原。 */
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
			const w = easeOutCubic(elapsed / math.max(0.12, cfg.enterDuration));
			const build = easeInOutQuad(elapsed / math.max(0.4, entry.windupDur));
			const surge = math.exp(-(((elapsed - cfg.surgePeakSec) / 0.22) ** 2)) * 0.18;
			const quiver = elapsed > cfg.enterDuration ? math.sin(now * 36) * (0.018 + 0.028 * build) : 0;
			apply(j.waist, worldRot(basis, inv, cfg.waistArch - surge, -0.1, quiver * 0.5), w);
			apply(j.rightShoulder, worldRot(basis, inv, cfg.rightRaisePitch + surge * 0.6 + quiver, 0, 0.24), w);
			apply(j.rightElbow, worldRot(basis, inv, 0.34, 0, 0), w);
			apply(j.leftShoulder, worldRot(basis, inv, cfg.leftSpreadPitch + surge * 0.5, -0.22, -0.46 - quiver), w);
			apply(j.leftElbow, worldRot(basis, inv, 0.55, 0, 0), w);
		}
		if (elapsed >= entry.windupDur - 0.15) {
			entry.phase = "recover";
			entry.phaseStartedAt = now;
			entry.phaseDur = cfg.recoverDuration;
		}
		return true;
	}
	const t = (now - entry.phaseStartedAt) / math.max(0.08, entry.phaseDur);
	if (t >= 1) return false;
	if (!skipProcedural) {
		const w = 1 - easeInOutQuad(t);
		apply(j.waist, worldRot(basis, inv, 0.14, 0.08, 0), w);
		apply(j.rightShoulder, worldRot(basis, inv, 1.45, 0, 0.48), w);
		apply(j.rightElbow, worldRot(basis, inv, 0.3, 0, 0), w);
		apply(j.leftShoulder, worldRot(basis, inv, 0.65, -0.35, -0.62), w);
		apply(j.leftElbow, worldRot(basis, inv, 0.35, 0, 0), w);
	}
	return true;
}

export function hasActiveSkillPose(model: Model): boolean {
	return posesByModel.has(model);
}

/** 回傳目前正在進行的技能動作槽位，供控制器檢查正式 AnimationId 優先播放。 */
export function activeSkillPoseSlot(model: Model): EnemyAnimSlotName | undefined {
	const entry = posesByModel.get(model);
	if (!entry) return undefined;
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
