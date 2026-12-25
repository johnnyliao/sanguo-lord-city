// 客戶端：重甲菁英（heavy_elite）與張遼（polearm_boss）細雕動作求值模組。
// 抽離自 enemyAnimController.client.ts，保持各檔 locals 充裕並共用單一每關節連續阻尼平滑底層。
import type { EnemyAnimProfile } from "shared/enemyAnimProfiles";
import { smootherstep, worldRot, type ApplyJointFn, type EnemyJointMap } from "./enemySkillPose";
import type { PolearmGripMode } from "./polearmGripVisual";

export const HEAVY_CLEAVE_DURATION = 0.68;
export const BOSS_COMBO_DURATION = 0.65;

export interface AmbientPoseResult {
	readonly smoothRate: number;
	readonly gripMode: PolearmGripMode;
}

function lerpNum(a: number, b: number, t: number): number {
	return a + (b - a) * t;
}

/**
 * 重甲菁英普攻（HeavyCleaveSeq）：
 * 0.00–0.36 慢蓄力高舉 → 0.36–0.50 停頓半拍（重量頓蓄微震）→ 0.50–0.74 雙手重劈砍／橫掃 → 0.74–1.00 沉穩收勢。
 */
export function evalHeavyCleavePose(
	j: EnemyJointMap,
	t: number,
	now: number,
	basis: CFrame,
	inv: CFrame,
	applyOverride: ApplyJointFn,
): void {
	if (t < 0.36) {
		const k = smootherstep(t / 0.36);
		const wYaw = lerpNum(-0.2, -0.52, k);
		const wPitch = lerpNum(0.12, -0.3, k);
		const waistWorld = worldRot(basis, inv, wPitch, wYaw, 0);
		const waistInv = waistWorld.Inverse();
		applyOverride(j.waist, waistWorld, 1);
		applyOverride(j.neck, worldRot(basis, inv, 0.04, 0, 0).mul(waistInv), 1);
		applyOverride(j.rightShoulder, worldRot(basis, inv, lerpNum(0.86, 2.48, k), lerpNum(-0.18, -0.32, k), lerpNum(0.18, 0.32, k)).mul(waistInv), 1);
		applyOverride(j.rightElbow, worldRot(basis, inv, lerpNum(0.88, 0.52, k), 0, 0), 1);
		applyOverride(j.leftShoulder, worldRot(basis, inv, lerpNum(0.92, 2.12, k), lerpNum(0.28, 0.36, k), lerpNum(-0.34, -0.26, k)).mul(waistInv), 1);
		applyOverride(j.leftElbow, worldRot(basis, inv, lerpNum(0.94, 0.62, k), 0, 0), 1);
	} else if (t < 0.5) {
		// 停頓半拍：高舉頂點微震蓄力，拉滿重量感。
		const tremor = math.sin(now * 42) * 0.022;
		const waistWorld = worldRot(basis, inv, -0.32 + tremor * 0.4, -0.54, 0);
		const waistInv = waistWorld.Inverse();
		applyOverride(j.waist, waistWorld, 1);
		applyOverride(j.neck, worldRot(basis, inv, 0.06, 0, 0).mul(waistInv), 1);
		applyOverride(j.rightShoulder, worldRot(basis, inv, 2.52 + tremor, -0.34, 0.34).mul(waistInv), 1);
		applyOverride(j.rightElbow, worldRot(basis, inv, 0.5, 0, 0), 1);
		applyOverride(j.leftShoulder, worldRot(basis, inv, 2.16 + tremor, 0.36, -0.28).mul(waistInv), 1);
		applyOverride(j.leftElbow, worldRot(basis, inv, 0.6, 0, 0), 1);
	} else if (t < 0.74) {
		const k = smootherstep((t - 0.5) / 0.24);
		const waistWorld = worldRot(basis, inv, lerpNum(-0.32, 0.44, k), lerpNum(-0.54, 0.48, k), 0);
		const waistInv = waistWorld.Inverse();
		applyOverride(j.waist, waistWorld, 1);
		applyOverride(j.neck, worldRot(basis, inv, -0.06, 0, 0).mul(waistInv), 1);
		applyOverride(j.rightShoulder, worldRot(basis, inv, lerpNum(2.52, 0.22, k), lerpNum(-0.34, 0.42, k), lerpNum(0.34, -0.36, k)).mul(waistInv), 1);
		applyOverride(j.rightElbow, worldRot(basis, inv, lerpNum(0.5, 0.24, k), 0, 0), 1);
		applyOverride(j.leftShoulder, worldRot(basis, inv, lerpNum(2.16, 0.3, k), lerpNum(0.36, -0.18, k), lerpNum(-0.28, 0.22, k)).mul(waistInv), 1);
		applyOverride(j.leftElbow, worldRot(basis, inv, lerpNum(0.6, 0.36, k), 0, 0), 1);
	} else {
		const k = smootherstep((t - 0.74) / 0.26);
		const waistWorld = worldRot(basis, inv, lerpNum(0.44, 0.12, k), lerpNum(0.48, -0.2, k), 0);
		const waistInv = waistWorld.Inverse();
		applyOverride(j.waist, waistWorld, 1);
		applyOverride(j.neck, worldRot(basis, inv, 0.02, 0, 0).mul(waistInv), 1);
		applyOverride(j.rightShoulder, worldRot(basis, inv, lerpNum(0.22, 0.86, k), lerpNum(0.42, -0.18, k), lerpNum(-0.36, 0.18, k)).mul(waistInv), 1);
		applyOverride(j.rightElbow, worldRot(basis, inv, lerpNum(0.24, 0.88, k), 0, 0), 1);
		applyOverride(j.leftShoulder, worldRot(basis, inv, lerpNum(0.3, 0.92, k), lerpNum(-0.18, 0.28, k), lerpNum(0.22, -0.34, k)).mul(waistInv), 1);
		applyOverride(j.leftElbow, worldRot(basis, inv, lerpNum(0.36, 0.94, k), 0, 0), 1);
	}
}

/**
 * 張遼普攻（BossComboSeq）：奇偶交替大開大合雙手長戟「橫掃」與「斜劈」，帶明顯轉腰發力與收勢。
 */
export function evalBossComboPose(
	j: EnemyJointMap,
	t: number,
	comboSeq: number,
	basis: CFrame,
	inv: CFrame,
	applyOverride: ApplyJointFn,
): void {
	const isSweep = comboSeq % 2 === 1;
	if (isSweep) {
		// 第一段：大開大合雙手長戟橫掃（右後方拉開蓄勢 → 轉腰橫掃 140° → 霸氣收勢）
		if (t < 0.3) {
			const k = smootherstep(t / 0.3);
			const waistWorld = worldRot(basis, inv, lerpNum(0.08, 0.14, k), lerpNum(-0.28, -0.78, k), 0);
			const waistInv = waistWorld.Inverse();
			applyOverride(j.waist, waistWorld, 1);
			applyOverride(j.neck, worldRot(basis, inv, 0.02, 0, 0).mul(waistInv), 1);
			applyOverride(j.rightShoulder, worldRot(basis, inv, lerpNum(0.84, 1.08, k), lerpNum(-0.18, -0.56, k), lerpNum(0.18, 0.58, k)).mul(waistInv), 1);
			applyOverride(j.rightElbow, worldRot(basis, inv, lerpNum(0.76, 0.42, k), 0, 0), 1);
			applyOverride(j.leftShoulder, worldRot(basis, inv, lerpNum(1.06, 0.96, k), lerpNum(0.24, -0.44, k), lerpNum(-0.28, -0.14, k)).mul(waistInv), 1);
			applyOverride(j.leftElbow, worldRot(basis, inv, lerpNum(0.56, 0.72, k), 0, 0), 1);
		} else if (t < 0.66) {
			const k = smootherstep((t - 0.3) / 0.36);
			const waistWorld = worldRot(basis, inv, lerpNum(0.14, 0.2, k), lerpNum(-0.78, 0.86, k), 0);
			const waistInv = waistWorld.Inverse();
			applyOverride(j.waist, waistWorld, 1);
			applyOverride(j.neck, worldRot(basis, inv, 0, 0, 0).mul(waistInv), 1);
			applyOverride(j.rightShoulder, worldRot(basis, inv, lerpNum(1.08, 1.18, k), lerpNum(-0.56, 0.64, k), lerpNum(0.58, -0.34, k)).mul(waistInv), 1);
			applyOverride(j.rightElbow, worldRot(basis, inv, lerpNum(0.42, 0.24, k), 0, 0), 1);
			applyOverride(j.leftShoulder, worldRot(basis, inv, lerpNum(0.96, 1.02, k), lerpNum(-0.44, 0.74, k), lerpNum(-0.14, -0.46, k)).mul(waistInv), 1);
			applyOverride(j.leftElbow, worldRot(basis, inv, lerpNum(0.72, 0.32, k), 0, 0), 1);
		} else {
			const k = smootherstep((t - 0.66) / 0.34);
			const waistWorld = worldRot(basis, inv, lerpNum(0.2, 0.08, k), lerpNum(0.86, -0.28, k), 0);
			const waistInv = waistWorld.Inverse();
			applyOverride(j.waist, waistWorld, 1);
			applyOverride(j.neck, worldRot(basis, inv, 0.02, 0, 0).mul(waistInv), 1);
			applyOverride(j.rightShoulder, worldRot(basis, inv, lerpNum(1.18, 0.84, k), lerpNum(0.64, -0.18, k), lerpNum(-0.34, 0.18, k)).mul(waistInv), 1);
			applyOverride(j.rightElbow, worldRot(basis, inv, lerpNum(0.24, 0.76, k), 0, 0), 1);
			applyOverride(j.leftShoulder, worldRot(basis, inv, lerpNum(1.02, 1.06, k), lerpNum(0.74, 0.24, k), lerpNum(-0.46, -0.28, k)).mul(waistInv), 1);
			applyOverride(j.leftElbow, worldRot(basis, inv, lerpNum(0.32, 0.56, k), 0, 0), 1);
		}
		return;
	}

	// 第二段：大開大合雙手長戟斜劈（右上高舉蓄力 → 斜劈左下斬落 → 轉腰收勢）
	if (t < 0.32) {
		const k = smootherstep(t / 0.32);
		const waistWorld = worldRot(basis, inv, lerpNum(0.08, -0.24, k), lerpNum(-0.28, -0.62, k), 0);
		const waistInv = waistWorld.Inverse();
		applyOverride(j.waist, waistWorld, 1);
		applyOverride(j.neck, worldRot(basis, inv, 0.04, 0, 0).mul(waistInv), 1);
		applyOverride(j.rightShoulder, worldRot(basis, inv, lerpNum(0.84, 2.38, k), lerpNum(-0.18, -0.36, k), lerpNum(0.18, 0.42, k)).mul(waistInv), 1);
		applyOverride(j.rightElbow, worldRot(basis, inv, lerpNum(0.76, 0.46, k), 0, 0), 1);
		applyOverride(j.leftShoulder, worldRot(basis, inv, lerpNum(1.06, 1.98, k), lerpNum(0.24, 0.28, k), lerpNum(-0.28, -0.18, k)).mul(waistInv), 1);
		applyOverride(j.leftElbow, worldRot(basis, inv, lerpNum(0.56, 0.62, k), 0, 0), 1);
	} else if (t < 0.66) {
		const k = smootherstep((t - 0.32) / 0.34);
		const waistWorld = worldRot(basis, inv, lerpNum(-0.24, 0.38, k), lerpNum(-0.62, 0.64, k), 0);
		const waistInv = waistWorld.Inverse();
		applyOverride(j.waist, waistWorld, 1);
		applyOverride(j.neck, worldRot(basis, inv, -0.04, 0, 0).mul(waistInv), 1);
		applyOverride(j.rightShoulder, worldRot(basis, inv, lerpNum(2.38, 0.16, k), lerpNum(-0.36, 0.52, k), lerpNum(0.42, -0.42, k)).mul(waistInv), 1);
		applyOverride(j.rightElbow, worldRot(basis, inv, lerpNum(0.46, 0.2, k), 0, 0), 1);
		applyOverride(j.leftShoulder, worldRot(basis, inv, lerpNum(1.98, 0.28, k), lerpNum(0.28, -0.22, k), lerpNum(-0.18, 0.24, k)).mul(waistInv), 1);
		applyOverride(j.leftElbow, worldRot(basis, inv, lerpNum(0.62, 0.3, k), 0, 0), 1);
	} else {
		const k = smootherstep((t - 0.66) / 0.34);
		const waistWorld = worldRot(basis, inv, lerpNum(0.38, 0.08, k), lerpNum(0.64, -0.28, k), 0);
		const waistInv = waistWorld.Inverse();
		applyOverride(j.waist, waistWorld, 1);
		applyOverride(j.neck, worldRot(basis, inv, 0.02, 0, 0).mul(waistInv), 1);
		applyOverride(j.rightShoulder, worldRot(basis, inv, lerpNum(0.16, 0.84, k), lerpNum(0.52, -0.18, k), lerpNum(-0.42, 0.18, k)).mul(waistInv), 1);
		applyOverride(j.rightElbow, worldRot(basis, inv, lerpNum(0.2, 0.76, k), 0, 0), 1);
		applyOverride(j.leftShoulder, worldRot(basis, inv, lerpNum(0.28, 1.06, k), lerpNum(-0.22, 0.24, k), lerpNum(0.24, -0.28, k)).mul(waistInv), 1);
		applyOverride(j.leftElbow, worldRot(basis, inv, lerpNum(0.3, 0.56, k), 0, 0), 1);
	}
}

/**
 * 重甲菁英（heavy_elite）待機／警戒／跑步／受擊統一姿勢。
 * - 待機：深沉慢呼吸，右手抬肩將武器斜扛在右肩上，左手自然垂放。
 * - 警戒：重心壓低，武器放下雙手斜橫架在胸前，頸部微補償盯緊目標。
 * - 跑步：沉重大步前傾，雙手把武器斜拖在身側後方壓進。
 * - 受擊：輕微縮肩微震（0.15s），雙手武器架勢不散。
 */
export function evalHeavyEliteAmbient(
	j: EnemyJointMap,
	profile: EnemyAnimProfile,
	now: number,
	phaseOffset: number,
	runWeight: number,
	alertWeight: number,
	stridePhase: number,
	flinchWeight: number,
	basis: CFrame,
	inv: CFrame,
	applyOverride: ApplyJointFn,
): AmbientPoseResult {
	const breath = math.sin(now * profile.idle.breathSpeed + phaseOffset);
	const combatW = math.clamp(math.max(alertWeight, runWeight), 0, 1);
	const runW = math.clamp(runWeight, 0, 1);
	const guardW = math.clamp(combatW * (1 - runW), 0, 1);
	const idleW = math.clamp(1 - combatW, 0, 1);

	const stride = math.sin(stridePhase);
	const heavyBob = math.abs(math.cos(stridePhase)) * 0.045;

	// 混合目標角：待機扛肩 ↔ 警戒胸前斜架 ↔ 跑步身側斜拖
	const flinchPitch = profile.hitFlinch.waistBackPitch * flinchWeight;
	const flinchYaw = profile.hitFlinch.waistYaw * flinchWeight;

	const wPitch =
		idleW * (-0.03 + breath * profile.idle.waistPitchAmp) +
		guardW * (0.14 + breath * 0.022) +
		runW * (profile.run.forwardLean + heavyBob) +
		flinchPitch;
	const wYaw =
		idleW * -0.06 +
		guardW * -0.22 +
		runW * (-0.18 + stride * profile.run.waistTwistAmp) +
		flinchYaw;

	const rPitch =
		idleW * (1.28 + breath * 0.03) +
		guardW * (0.86 + breath * 0.015) +
		runW * (-0.42 + stride * 0.08) +
		profile.hitFlinch.rightShoulderKick * flinchWeight;
	const rYaw = idleW * 0.14 + guardW * -0.18 + runW * -0.24;
	const rRoll =
		idleW * (0.26 + breath * profile.idle.shoulderRollAmp) +
		guardW * 0.18 +
		runW * 0.34;
	const rElbow = idleW * 1.48 + guardW * 0.88 + runW * 0.44 + 0.08 * flinchWeight;

	const lPitch =
		idleW * (0.04 - breath * 0.02) +
		guardW * (0.92 + breath * 0.015) +
		runW * (0.26 - stride * 0.1) +
		profile.hitFlinch.leftShoulderKick * flinchWeight;
	const lYaw = idleW * 0 + guardW * 0.28 + runW * 0.44;
	const lRoll =
		idleW * (-0.1 - breath * profile.idle.shoulderRollAmp * 0.7) +
		guardW * -0.34 +
		runW * -0.36;
	const lElbow = idleW * 0.16 + guardW * 0.94 + runW * 0.62 + 0.08 * flinchWeight;

	const waistWorld = worldRot(basis, inv, wPitch, wYaw, 0);
	const waistInv = waistWorld.Inverse();
	applyOverride(j.waist, waistWorld, 1);
	applyOverride(j.neck, worldRot(basis, inv, 0.02 - 0.08 * flinchWeight, 0, 0).mul(waistInv), 1);
	applyOverride(j.rightShoulder, worldRot(basis, inv, rPitch, rYaw, rRoll).mul(waistInv), 1);
	applyOverride(j.rightElbow, worldRot(basis, inv, rElbow, 0, 0), 1);
	applyOverride(j.leftShoulder, worldRot(basis, inv, lPitch, lYaw, lRoll).mul(waistInv), 1);
	applyOverride(j.leftElbow, worldRot(basis, inv, lElbow, 0, 0), 1);

	let gripMode: PolearmGripMode = "shoulderRest";
	if (runW > 0.45) gripMode = "lowDrag";
	else if (combatW > 0.45) gripMode = "chestGuard";

	return {
		smoothRate: flinchWeight > 0.02 ? 22 : runW > 0.2 ? 14 : 10,
		gripMode,
	};
}

/**
 * 張遼（polearm_boss）待機／警戒／跑步／受擊統一姿勢。
 * - 待機：從容霸氣慢呼吸，右手將長柄戰戟斜拄地面（戟刃朝上），左手負背。
 * - 警戒：雙手橫戟架勢（右手握後柄、左手握中段、戟刃斜指前方），微側身鎖定。
 * - 跑步：單手（右手）向後斜拖戰戟、大步前傾奔襲，左手自然前平衡。
 * - 受擊：霸體感最強（0.12s），幾乎不後仰、僅微震肩頸，戰戟不動如山。
 */
export function evalPolearmBossAmbient(
	j: EnemyJointMap,
	profile: EnemyAnimProfile,
	now: number,
	phaseOffset: number,
	runWeight: number,
	alertWeight: number,
	stridePhase: number,
	flinchWeight: number,
	basis: CFrame,
	inv: CFrame,
	applyOverride: ApplyJointFn,
): AmbientPoseResult {
	const breath = math.sin(now * profile.idle.breathSpeed + phaseOffset);
	const combatW = math.clamp(math.max(alertWeight, runWeight), 0, 1);
	const runW = math.clamp(runWeight, 0, 1);
	const guardW = math.clamp(combatW * (1 - runW), 0, 1);
	const idleW = math.clamp(1 - combatW, 0, 1);

	const stride = math.sin(stridePhase);
	const shudder = flinchWeight > 0.01 ? math.sin(now * 58) * 0.022 * flinchWeight : 0;

	const wPitch =
		idleW * (-0.04 + breath * profile.idle.waistPitchAmp) +
		guardW * (0.08 + breath * 0.02) +
		runW * (profile.run.forwardLean + math.abs(stride) * 0.03) +
		profile.hitFlinch.waistBackPitch * flinchWeight;
	const wYaw =
		idleW * 0.08 +
		guardW * -0.28 +
		runW * (-0.22 + stride * profile.run.waistTwistAmp) +
		profile.hitFlinch.waistYaw * flinchWeight;

	// 右手：待機穩拄戰戟 / 警戒握後柄 / 跑步向後斜拖戰戟
	const rPitch =
		idleW * (0.58 + breath * 0.025) +
		guardW * (0.84 + breath * 0.015) +
		runW * (-0.68 + stride * 0.06) +
		profile.hitFlinch.rightShoulderKick * flinchWeight;
	const rYaw = idleW * 0.1 + guardW * -0.18 + runW * -0.22;
	const rRoll =
		idleW * (0.28 + breath * profile.idle.shoulderRollAmp) +
		guardW * 0.18 +
		runW * 0.34 +
		shudder;
	const rElbow = idleW * 0.48 + guardW * 0.76 + runW * 0.32;

	// 左手：待機負背（手背貼後腰）/ 警戒前握中段 / 跑步前擺平衡
	const lPitch =
		idleW * (-0.42 - breath * 0.015) +
		guardW * (1.06 + breath * 0.015) +
		runW * (0.52 - stride * profile.run.leftSwingAmp) +
		profile.hitFlinch.leftShoulderKick * flinchWeight;
	const lYaw = idleW * -0.34 + guardW * 0.24 + runW * 0.08;
	const lRoll =
		idleW * (-0.24 - breath * profile.idle.shoulderRollAmp * 0.5) +
		guardW * -0.28 +
		runW * -0.18 -
		shudder;
	const lElbow = idleW * 1.18 + guardW * 0.56 + runW * (0.48 + math.max(0, -stride) * 0.22);

	const waistWorld = worldRot(basis, inv, wPitch, wYaw, 0);
	const waistInv = waistWorld.Inverse();
	applyOverride(j.waist, waistWorld, 1);
	applyOverride(j.neck, worldRot(basis, inv, 0.02 - 0.04 * flinchWeight, shudder * 0.8, 0).mul(waistInv), 1);
	applyOverride(j.rightShoulder, worldRot(basis, inv, rPitch, rYaw, rRoll).mul(waistInv), 1);
	applyOverride(j.rightElbow, worldRot(basis, inv, rElbow, 0, 0), 1);
	applyOverride(j.leftShoulder, worldRot(basis, inv, lPitch, lYaw, lRoll).mul(waistInv), 1);
	applyOverride(j.leftElbow, worldRot(basis, inv, lElbow, 0, 0), 1);

	let gripMode: PolearmGripMode = "bossIdle";
	if (runW > 0.45) gripMode = "bossRun";
	else if (combatW > 0.45) gripMode = "bossGuard";

	return {
		smoothRate: flinchWeight > 0.02 ? 24 : runW > 0.2 ? 15 : 11,
		gripMode,
	};
}
