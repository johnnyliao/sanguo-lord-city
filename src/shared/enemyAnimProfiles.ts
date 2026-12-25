// 共用：全敵人動作模板（兵種動作配置＋正式 AnimationId 優先插槽）。
// 未來新副本或新敵人只需在模型上設定 AnimProfile 屬性或新增模板即可複用，不需改動控制器狀態機。

export const ANIM_PROFILE_ATTR = "AnimProfile";
export const FIELD_ENEMY_TAG = "FieldEnemy";
export const ANIM_PREVIEW_TAG = "AnimPreviewModel";
export const ENEMY_ALERT_ATTR = "EnemyAlert";
export const BOW_BASH_SEQ_ATTR = "BowBashSeq";
export const SPEAR_THRUST_SEQ_ATTR = "SpearThrustSeq";
export const HEAVY_CLEAVE_SEQ_ATTR = "HeavyCleaveSeq";
export const BOSS_COMBO_SEQ_ATTR = "BossComboSeq";
export const PREVIEW_RUN_SPEED_ATTR = "PreviewRunSpeed";
export const PREVIEW_FLINCH_SEQ_ATTR = "PreviewFlinchSeq";

export type EnemyAnimProfileId = "spear_infantry" | "bow_archer" | "heavy_elite" | "polearm_boss";

export type EnemyAnimSlotName =
	| "idle"
	| "run"
	| "basicAttack"
	| "hitFlinch"
	| "skillWindup"
	| "skillStrike"
	| "charge"
	| "aimLine"
	| "transform";

/** 單一動作槽位設定：若 animId 非空字串，客戶端自動播官方 AnimationTrack 並跳過該槽位的程式補間。 */
export interface EnemyAnimSlotConfig {
	readonly animId?: string;
	readonly fadeIn?: number;
	readonly fadeOut?: number;
	readonly speed?: number;
	readonly priority?: Enum.AnimationPriority;
	readonly looped?: boolean;
}

export interface EnemyIdleParams {
	readonly breathSpeed: number;
	readonly waistPitchAmp: number;
	readonly shoulderRollAmp: number;
	readonly rightArmHoldPitch: number;
	readonly leftArmHoldPitch: number;
}

export interface EnemyRunParams {
	readonly refSpeed: number;
	readonly minSpeed: number;
	readonly forwardLean: number;
	readonly waistTwistAmp: number;
	readonly leftSwingAmp: number;
	readonly rightSwingAmp: number;
	readonly elbowBend: number;
	readonly strideFreq: number;
	readonly blendInRate: number;
	readonly blendOutRate: number;
}

export interface EnemyHitFlinchParams {
	readonly duration: number;
	readonly cooldown: number;
	readonly waistBackPitch: number;
	readonly waistYaw: number;
	readonly rightShoulderKick: number;
	readonly leftShoulderKick: number;
}

export interface EnemySkillPoseParams {
	readonly windupWaistPitch: number;
	readonly windupWaistYaw: number;
	readonly windupRightPitch: number;
	readonly windupRightRoll: number;
	readonly windupRightElbow: number;
	readonly windupLeftPitch: number;
	readonly windupLeftRoll: number;
	readonly strikeDuration: number;
	readonly strikeWaistPitch: number;
	readonly strikeWaistYaw: number;
	readonly strikeRightPitch: number;
	readonly strikeRightRoll: number;
	readonly strikeLeftPitch: number;
	readonly chargeWindupLean: number;
	readonly chargeLean: number;
	readonly chargeSwayAmp: number;
	readonly chargeRecoverDuration: number;
}

export interface EnemyAimLineParams {
	readonly enterDuration: number;
	readonly rootYaw?: number;
	readonly rootDip?: number;
	readonly waistYaw: number;
	readonly waistPitch?: number;
	readonly neckCounterYaw?: number;
	readonly leftShoulderPitch: number;
	readonly rightShoulderPitch: number;
	readonly rightElbowBase: number;
	readonly rightElbowDraw: number;
	readonly recoverDuration: number;
	/** 啟用完整奧運反曲弓 T 字側身射箭流程：抽箭翻弓 → 下沉開步 80° T 字高右肘滿弓 → 聚氣定格 → 放箭點頭殘心隨揮。 */
	readonly quiverDraw?: boolean;
	readonly recoilLeftPitch?: number;
	readonly followThroughRightPitch?: number;
	readonly followThroughRightRoll?: number;
	readonly followThroughRightElbow?: number;
	readonly fullDrawTremor?: number;
}

export interface EnemyTransformParams {
	readonly enterDuration: number;
	readonly waistArch: number;
	readonly rightRaisePitch: number;
	readonly leftSpreadPitch: number;
	readonly surgePeakSec: number;
	readonly recoverDuration: number;
}

export interface EnemyAnimProfile {
	readonly id: EnemyAnimProfileId;
	readonly label: string;
	readonly slots: Record<EnemyAnimSlotName, EnemyAnimSlotConfig>;
	readonly idle: EnemyIdleParams;
	readonly run: EnemyRunParams;
	readonly hitFlinch: EnemyHitFlinchParams;
	readonly skill: EnemySkillPoseParams;
	readonly aimLine: EnemyAimLineParams;
	readonly transform: EnemyTransformParams;
}

function defaultSlots(): Record<EnemyAnimSlotName, EnemyAnimSlotConfig> {
	return {
		idle: { fadeIn: 0.2, fadeOut: 0.2, speed: 1, priority: Enum.AnimationPriority.Idle, looped: true },
		run: { fadeIn: 0.16, fadeOut: 0.18, speed: 1, priority: Enum.AnimationPriority.Movement, looped: true },
		basicAttack: { fadeIn: 0.08, fadeOut: 0.14, speed: 1, priority: Enum.AnimationPriority.Action, looped: false },
		hitFlinch: { fadeIn: 0.05, fadeOut: 0.12, speed: 1, priority: Enum.AnimationPriority.Action2, looped: false },
		skillWindup: { fadeIn: 0.12, fadeOut: 0.14, speed: 1, priority: Enum.AnimationPriority.Action3, looped: false },
		skillStrike: { fadeIn: 0.06, fadeOut: 0.16, speed: 1, priority: Enum.AnimationPriority.Action3, looped: false },
		charge: { fadeIn: 0.1, fadeOut: 0.16, speed: 1, priority: Enum.AnimationPriority.Action3, looped: true },
		aimLine: { fadeIn: 0.12, fadeOut: 0.16, speed: 1, priority: Enum.AnimationPriority.Action3, looped: false },
		transform: { fadeIn: 0.14, fadeOut: 0.2, speed: 1, priority: Enum.AnimationPriority.Action4, looped: false },
	};
}

export const ENEMY_ANIM_PROFILES: Record<EnemyAnimProfileId, EnemyAnimProfile> = {
	spear_infantry: {
		id: "spear_infantry",
		label: "近戰槍兵",
		slots: defaultSlots(),
		idle: {
			breathSpeed: 2.55,
			waistPitchAmp: 0.04,
			shoulderRollAmp: 0.03,
			rightArmHoldPitch: 0.26,
			leftArmHoldPitch: -0.02,
		},
		run: {
			refSpeed: 14,
			minSpeed: 1.4,
			forwardLean: 0.18,
			waistTwistAmp: 0.06,
			leftSwingAmp: 0.08,
			rightSwingAmp: 0.08,
			elbowBend: 0.32,
			strideFreq: 10.4,
			blendInRate: 9,
			blendOutRate: 7.5,
		},
		hitFlinch: {
			duration: 0.18,
			cooldown: 0.34,
			waistBackPitch: -0.26,
			waistYaw: 0.14,
			rightShoulderKick: -0.18,
			leftShoulderKick: -0.14,
		},
		skill: {
			windupWaistPitch: -0.24,
			windupWaistYaw: -0.18,
			windupRightPitch: 2.18,
			windupRightRoll: 0.2,
			windupRightElbow: 0.44,
			windupLeftPitch: 0.48,
			windupLeftRoll: 0.22,
			strikeDuration: 0.38,
			strikeWaistPitch: 0.32,
			strikeWaistYaw: 0.24,
			strikeRightPitch: 0.34,
			strikeRightRoll: -0.28,
			strikeLeftPitch: -0.34,
			chargeWindupLean: 0.2,
			chargeLean: 0.42,
			chargeSwayAmp: 0.11,
			chargeRecoverDuration: 0.26,
		},
		aimLine: {
			enterDuration: 0.18,
			waistYaw: 0.3,
			leftShoulderPitch: 1.36,
			rightShoulderPitch: 1.12,
			rightElbowBase: 1.24,
			rightElbowDraw: 0.2,
			recoverDuration: 0.26,
		},
		transform: {
			enterDuration: 0.35,
			waistArch: -0.3,
			rightRaisePitch: 2.45,
			leftSpreadPitch: 1.0,
			surgePeakSec: 1.1,
			recoverDuration: 0.36,
		},
	},
	bow_archer: {
		id: "bow_archer",
		label: "遠程弓兵",
		slots: defaultSlots(),
		idle: {
			breathSpeed: 1.65,
			waistPitchAmp: 0.022,
			shoulderRollAmp: 0.018,
			rightArmHoldPitch: 0,
			leftArmHoldPitch: 0.16,
		},
		run: {
			refSpeed: 14,
			minSpeed: 1.4,
			forwardLean: 0.17,
			waistTwistAmp: 0.05,
			leftSwingAmp: 0.055,
			rightSwingAmp: 0.36,
			elbowBend: 0.3,
			strideFreq: 9.2,
			blendInRate: 8.5,
			blendOutRate: 7.5,
		},
		hitFlinch: {
			duration: 0.19,
			cooldown: 0.36,
			waistBackPitch: -0.24,
			waistYaw: -0.1,
			rightShoulderKick: -0.2,
			leftShoulderKick: -0.16,
		},
		skill: {
			windupWaistPitch: -0.2,
			windupWaistYaw: -0.16,
			windupRightPitch: 2.05,
			windupRightRoll: 0.18,
			windupRightElbow: 0.42,
			windupLeftPitch: 0.44,
			windupLeftRoll: 0.18,
			strikeDuration: 0.36,
			strikeWaistPitch: 0.28,
			strikeWaistYaw: 0.2,
			strikeRightPitch: 0.36,
			strikeRightRoll: -0.24,
			strikeLeftPitch: -0.28,
			chargeWindupLean: 0.18,
			chargeLean: 0.38,
			chargeSwayAmp: 0.1,
			chargeRecoverDuration: 0.25,
		},
		aimLine: {
			enterDuration: 0.16,
			rootYaw: -0.68,
			rootDip: -0.16,
			waistYaw: -0.68,
			waistPitch: 0.0,
			neckCounterYaw: 1.36,
			leftShoulderPitch: 1.57,
			rightShoulderPitch: 1.25,
			rightElbowBase: 1.25,
			rightElbowDraw: 1.37,
			recoverDuration: 0.32,
			quiverDraw: true,
			recoilLeftPitch: 0.04,
			followThroughRightPitch: 0.0,
			followThroughRightRoll: 1.62,
			followThroughRightElbow: 2.02,
			fullDrawTremor: 0.008,
		},
		transform: {
			enterDuration: 0.35,
			waistArch: -0.28,
			rightRaisePitch: 2.35,
			leftSpreadPitch: 1.0,
			surgePeakSec: 1.1,
			recoverDuration: 0.36,
		},
	},
	heavy_elite: {
		id: "heavy_elite",
		label: "重裝精英",
		slots: defaultSlots(),
		idle: {
			breathSpeed: 1.25,
			waistPitchAmp: 0.052,
			shoulderRollAmp: 0.042,
			rightArmHoldPitch: 0.14,
			leftArmHoldPitch: 0.03,
		},
		run: {
			refSpeed: 15,
			minSpeed: 1.2,
			forwardLean: 0.28,
			waistTwistAmp: 0.08,
			leftSwingAmp: 0.2,
			rightSwingAmp: 0.12,
			elbowBend: 0.28,
			strideFreq: 6.8,
			blendInRate: 6.5,
			blendOutRate: 6,
		},
		hitFlinch: {
			duration: 0.15,
			cooldown: 0.4,
			waistBackPitch: -0.08,
			waistYaw: 0.05,
			rightShoulderKick: -0.06,
			leftShoulderKick: 0.05,
		},
		skill: {
			windupWaistPitch: -0.34,
			windupWaistYaw: -0.18,
			windupRightPitch: 2.62,
			windupRightRoll: 0.18,
			windupRightElbow: 0.42,
			windupLeftPitch: 2.24,
			windupLeftRoll: -0.18,
			strikeDuration: 0.5,
			strikeWaistPitch: 0.48,
			strikeWaistYaw: 0.26,
			strikeRightPitch: 0.16,
			strikeRightRoll: -0.22,
			strikeLeftPitch: 0.22,
			chargeWindupLean: 0.3,
			chargeLean: 0.56,
			chargeSwayAmp: 0.1,
			chargeRecoverDuration: 0.32,
		},
		aimLine: {
			enterDuration: 0.2,
			waistYaw: 0.32,
			leftShoulderPitch: 1.4,
			rightShoulderPitch: 1.15,
			rightElbowBase: 1.28,
			rightElbowDraw: 0.22,
			recoverDuration: 0.26,
		},
		transform: {
			enterDuration: 0.35,
			waistArch: -0.32,
			rightRaisePitch: 2.52,
			leftSpreadPitch: 1.06,
			surgePeakSec: 1.1,
			recoverDuration: 0.38,
		},
	},
	polearm_boss: {
		id: "polearm_boss",
		label: "長柄戰戟關主",
		slots: defaultSlots(),
		idle: {
			breathSpeed: 1.15,
			waistPitchAmp: 0.048,
			shoulderRollAmp: 0.036,
			rightArmHoldPitch: 0.16,
			leftArmHoldPitch: 0.04,
		},
		run: {
			refSpeed: 18,
			minSpeed: 1.2,
			forwardLean: 0.3,
			waistTwistAmp: 0.11,
			leftSwingAmp: 0.38,
			rightSwingAmp: 0.1,
			elbowBend: 0.26,
			strideFreq: 7.4,
			blendInRate: 7.5,
			blendOutRate: 6.5,
		},
		hitFlinch: {
			duration: 0.12,
			cooldown: 0.44,
			waistBackPitch: -0.04,
			waistYaw: 0.03,
			rightShoulderKick: -0.03,
			leftShoulderKick: 0.03,
		},
		skill: {
			windupWaistPitch: -0.4,
			windupWaistYaw: -0.22,
			windupRightPitch: 2.72,
			windupRightRoll: 0.2,
			windupRightElbow: 0.38,
			windupLeftPitch: 2.38,
			windupLeftRoll: -0.18,
			strikeDuration: 0.54,
			strikeWaistPitch: 0.5,
			strikeWaistYaw: 0.34,
			strikeRightPitch: 0.14,
			strikeRightRoll: -0.32,
			strikeLeftPitch: 0.18,
			chargeWindupLean: 0.28,
			chargeLean: 0.52,
			chargeSwayAmp: 0.12,
			chargeRecoverDuration: 0.32,
		},
		aimLine: {
			enterDuration: 0.18,
			waistYaw: 0.32,
			leftShoulderPitch: 1.42,
			rightShoulderPitch: 1.16,
			rightElbowBase: 1.3,
			rightElbowDraw: 0.22,
			recoverDuration: 0.26,
		},
		transform: {
			enterDuration: 0.38,
			waistArch: -0.38,
			rightRaisePitch: 2.76,
			leftSpreadPitch: 1.22,
			surgePeakSec: 1.1,
			recoverDuration: 0.72,
		},
	},
};

export function isEnemyAnimProfileId(value: unknown): value is EnemyAnimProfileId {
	return value === "spear_infantry" || value === "bow_archer" || value === "heavy_elite" || value === "polearm_boss";
}

/** 依模型屬性覆寫或 EnemyKind / EnemyRole / CharId 自動映射對應的兵種動作模板。 */
export function resolveEnemyAnimProfileId(
	kind: unknown,
	role: unknown,
	charId: unknown,
	override?: unknown,
): EnemyAnimProfileId {
	if (isEnemyAnimProfileId(override)) return override;
	if (role === "ranged") return "bow_archer";
	if (kind === "boss" || kind === "general" || charId === "zhangliao") return "polearm_boss";
	if (kind === "elite") return "heavy_elite";
	return "spear_infantry";
}

export function getEnemyAnimProfile(id: EnemyAnimProfileId): EnemyAnimProfile {
	return ENEMY_ANIM_PROFILES[id];
}

export function getModelAnimProfile(model: Model): EnemyAnimProfile {
	const id = resolveEnemyAnimProfileId(
		model.GetAttribute("EnemyKind"),
		model.GetAttribute("EnemyRole"),
		model.GetAttribute("CharId"),
		model.GetAttribute(ANIM_PROFILE_ATTR),
	);
	return ENEMY_ANIM_PROFILES[id];
}

export function hasCustomAnimId(slot: EnemyAnimSlotConfig): boolean {
	return slot.animId !== undefined && slot.animId.size() > 0;
}
