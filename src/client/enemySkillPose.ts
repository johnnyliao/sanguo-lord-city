// 客戶端：敵人技能前搖、衝鋒、拉弓與關主魔化變身姿勢狀態機與緩動求值。
// 由 enemyAnimController.client.ts 的單一 PreAnimation 歸還＋PreSimulation 套用管線驅動，
// 不另開 RunService 連線，避免多個系統互搶 Motor6D.Transform。
import { getModelAnimProfile, type EnemyAnimProfile, type EnemyAnimSlotName } from "shared/enemyAnimProfiles";
import type { EnemyImpactKind, EnemyTelegraphKind, EnemyTelegraphPayload } from "shared/enemySkillNet";

const CHARGE_MAX_SAFETY = 3.0;

export type EnemyJoint = Motor6D | AnimationConstraint;
export type ApplyJointFn = (joint: EnemyJoint | undefined, ownWorldRot: CFrame, weight: number) => void;

export interface EnemyJointMap {
	waist?: EnemyJoint;
	leftShoulder?: EnemyJoint;
	leftElbow?: EnemyJoint;
	rightShoulder?: EnemyJoint;
	rightElbow?: EnemyJoint;
	all: EnemyJoint[];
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
	const leftShoulder = findJoint(model, "LeftShoulder");
	const leftElbow = findJoint(model, "LeftElbow");
	const rightShoulder = findJoint(model, "RightShoulder");
	const rightElbow = findJoint(model, "RightElbow");
	const all: EnemyJoint[] = [];
	for (const j of [waist, leftShoulder, leftElbow, rightShoulder, rightElbow]) {
		if (j) all.push(j);
	}
	return { waist, leftShoulder, leftElbow, rightShoulder, rightElbow, all };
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

export function worldRot(basis: CFrame, inv: CFrame, pitch: number, yaw: number, roll: number): CFrame {
	return basis.mul(CFrame.Angles(pitch, yaw, roll)).mul(inv);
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
	if (entry.phase === "windup") {
		const elapsed = now - entry.startedAt;
		if (!skipProcedural) {
			const w = easeOutCubic(elapsed / math.max(0.08, cfg.enterDuration));
			const draw = easeInOutQuad(elapsed / math.max(0.2, entry.windupDur));
			apply(j.waist, worldRot(basis, inv, -0.05, cfg.waistYaw, 0), w);
			apply(j.leftShoulder, worldRot(basis, inv, cfg.leftShoulderPitch, 0.08, 0.1), w);
			apply(j.leftElbow, worldRot(basis, inv, 0.14, 0, 0), w);
			apply(j.rightShoulder, worldRot(basis, inv, cfg.rightShoulderPitch - 0.12 * draw, -0.18, 0.44 + 0.12 * draw), w);
			apply(j.rightElbow, worldRot(basis, inv, cfg.rightElbowBase + cfg.rightElbowDraw * draw, 0, 0), w);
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
		const w = 1 - easeInOutQuad(t);
		apply(j.waist, worldRot(basis, inv, -0.03, cfg.waistYaw * 0.76, 0), w);
		apply(j.leftShoulder, worldRot(basis, inv, cfg.leftShoulderPitch - 0.06, 0.05, 0.08), w);
		apply(j.leftElbow, worldRot(basis, inv, 0.12, 0, 0), w);
		apply(j.rightShoulder, worldRot(basis, inv, 0.72, -0.25, 0.58), w);
		apply(j.rightElbow, worldRot(basis, inv, 0.65, 0, 0), w);
	}
	return true;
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
