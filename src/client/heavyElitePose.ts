// 客戶端：重甲菁英的扛肩、持槍架勢、普攻重劈、紅區重擊與衝鋒。
// 做法同槍兵：指定槍和雙手的位置再反算關節（見 spearGuardPose.ts），不要手寫手臂角度。
import type { EnemyJointMap, readSkillPhase } from "./enemySkillPose";
import { applyKey, mixKeys, playKeys, type ApplyLocalFn, type GripPlan, type PoseKey } from "./spearGuardPose";

type SkillEntry = NonNullable<ReturnType<typeof readSkillPhase>>;

/** 兩手間距，固定不變，手才不會在錘柄上滑。後手位置由武器的 RightGrip 決定。 */
const GAP = 1.1;
export const HEAVY_GRIP_SLIDE = 0;
/** 重擊砸地時，錘頭中心離腳下多遠（studs，菁英實際大小）。 */
export const HEAVY_SLAM_REACH = 6.3;

/** 待機：右手把槍扛在肩上，左手自然垂下。 */
const CARRY: PoseKey = {
	at: 0, pelvis: Vector3.zero, pelvisYaw: 0, yaw: -0.06, lean: 0.02,
	hand: new Vector3(1.15, -0.05, -1.05), aim: new Vector3(0.12, 0.62, 0.8),
	front: Vector3.zero, back: Vector3.zero, heel: 0, freeLeft: 1, left: new Vector3(-1.35, -1.25, -0.35),
};
/** 警戒：槍斜架在胸前。 */
const GUARD: PoseKey = {
	at: 0, pelvis: new Vector3(0, -0.12, 0), pelvisYaw: -0.15, yaw: -0.3, lean: 0.1,
	hand: new Vector3(0.95, -0.6, -1), aim: new Vector3(-0.6, 0.5, -0.65),
	front: new Vector3(-0.12, 0, -0.25), back: new Vector3(0.15, 0, 0.25), heel: 0,
};
const RUN: PoseKey = { ...GUARD, lean: 0.12, hand: new Vector3(1, -0.7, -0.95), aim: new Vector3(-0.62, 0.34, -0.72) };

/** 舉：整個人後仰，槍過頭往背後倒。 */
const RAISED: PoseKey = {
	at: 0.18, pelvis: new Vector3(0, -0.06, 0.16), pelvisYaw: -0.2, yaw: -0.32, lean: -0.2,
	hand: new Vector3(0.5, 1.25, -0.85), aim: new Vector3(-0.2, 0.75, 0.55),
	front: new Vector3(-0.12, 0.28, -0.3), back: new Vector3(0.18, 0, 0.25), heel: 0, flare: 1,
};
const TOP: PoseKey = { ...RAISED, at: 0.24, lean: -0.25, hand: new Vector3(0.5, 1.38, -0.75), aim: new Vector3(-0.18, 0.6, 0.75) };
/** 劈到一半：槍立在頭頂前方，前腳跨出去。 */
const FALLING: PoseKey = {
	at: 0.3, pelvis: new Vector3(0, -0.22, -0.3), pelvisYaw: -0.05, yaw: -0.05, lean: 0.12,
	hand: new Vector3(0.4, 0.7, -1), aim: new Vector3(-0.12, 0.9, -0.4),
	front: new Vector3(-0.14, 0.1, -0.85), back: new Vector3(0.2, 0, 0.28), heel: 0.05, flare: 0.8, ease: "fall",
};
/** 劈到底。伺服器在 0.35 秒結算傷害。 */
const HIT: PoseKey = {
	at: 0.35, pelvis: new Vector3(0, -0.5, -0.55), pelvisYaw: 0.08, yaw: 0.16, lean: 0.46,
	hand: new Vector3(0.3, -0.4, -1.5), aim: new Vector3(-0.1, -0.24, -1),
	front: new Vector3(-0.16, 0, -1.15), back: new Vector3(0.2, 0.1, 0.3), heel: 0.18, flare: 0.7, ease: "land",
};
const HELD: PoseKey = { ...HIT, at: 0.52, pelvis: new Vector3(0, -0.56, -0.58), lean: 0.5 };
const LIFTING: PoseKey = {
	at: 0.7, pelvis: new Vector3(0, -0.28, -0.2), pelvisYaw: -0.05, yaw: -0.1, lean: 0.24,
	hand: new Vector3(0.7, -0.5, -1.3), aim: new Vector3(-0.4, 0.16, -0.9),
	front: new Vector3(-0.14, 0.12, -0.6), back: new Vector3(0.18, 0, 0.28), heel: 0, flare: 0.35,
};
const CLEAVE = [GUARD, RAISED, TOP, FALLING, HIT, HELD, LIFTING, { ...GUARD, at: 0.88 }];
export const HEAVY_CLEAVE_SEC = 0.88;

/** 紅區重擊：舉得更久，槍頭砸到地上。at 改成「離砸下還有幾秒」。 */
const SLAMMED: PoseKey = {
	...HIT, pelvis: new Vector3(0, -0.72, -0.55), lean: 0.7,
	hand: new Vector3(0.3, -0.95, -1.38), aim: new Vector3(-0.1, -0.38, -1), front: new Vector3(-0.2, 0, -1.3),
};

/** 衝鋒：槍夾在腰側，槍尖對準前方。 */
const COUCHED: PoseKey = {
	at: 0, pelvis: new Vector3(0, -0.42, 0.2), pelvisYaw: -0.3, yaw: -0.65, lean: 0.3,
	hand: new Vector3(1.1, -0.55, -0.45), aim: new Vector3(-0.42, 0.04, -1),
	front: new Vector3(-0.12, 0, -0.5), back: new Vector3(0.18, 0, 0.55), heel: 0.15,
};
const CHARGING: PoseKey = { ...COUCHED, yaw: -0.45, lean: 0.62, hand: new Vector3(0.95, -0.5, -0.95), aim: new Vector3(-0.34, 0.02, -1) };

/** 待機、警戒、跑步。combat：備戰程度；run：跑步程度。 */
export function applyHeavyAmbient(model: Model, j: EnemyJointMap, combat: number, run: number, tilt: number, sway: number, apply: ApplyLocalFn): GripPlan | undefined {
	const key = mixKeys(mixKeys(CARRY, GUARD, combat), RUN, run);
	return applyKey(model, j, { ...key, yaw: key.yaw + sway }, GAP, 0, 1, tilt, apply);
}

export function applyHeavyCleave(model: Model, j: EnemyJointMap, elapsed: number, apply: ApplyLocalFn): GripPlan | undefined {
	return playKeys(model, j, CLEAVE, elapsed, GAP, apply);
}

/** 紅區重擊與衝鋒，跟著伺服器的預警時間走。 */
export function applyHeavySkill(model: Model, j: EnemyJointMap, entry: SkillEntry, now: number, apply: ApplyLocalFn): GripPlan | undefined {
	const since = now - entry.phaseStartedAt;
	if (entry.kind === "lane") {
		if (entry.phase === "windup") {
			const w = math.clamp((now - entry.startedAt) / math.max(entry.windupDur, 0.2), 0, 1);
			const k = math.clamp(w / 0.6, 0, 1);
			// 起跑前把腳交還給跑步動畫。
			const legs = math.clamp(math.min(w * 5, (1 - w) * 6), 0, 1);
			return applyKey(model, j, mixKeys(GUARD, COUCHED, k * k * (3 - 2 * k)), GAP, legs, 1, 0, apply);
		}
		if (entry.phase === "charging") {
			const key = mixKeys(COUCHED, CHARGING, math.clamp(since / 0.14, 0, 1));
			return applyKey(model, j, { ...key, yaw: key.yaw + math.sin(since * 13) * 0.06 }, GAP, 0, 1, 0, apply);
		}
		const k = math.clamp(since / entry.phaseDur, 0, 1);
		return applyKey(model, j, mixKeys(CHARGING, GUARD, k * k * (3 - 2 * k)), GAP, 0, 1, 0, apply);
	}
	if (entry.phase === "windup") {
		const total = math.max(entry.windupDur, 0.3);
		const keys: PoseKey[] = [
			GUARD, { ...RAISED, at: total * 0.5 }, { ...TOP, at: total - 0.13 },
			{ ...FALLING, at: total - 0.06 }, { ...SLAMMED, at: total },
			{ ...SLAMMED, at: total + 10 },
		];
		return playKeys(model, j, keys, now - entry.startedAt, GAP, apply);
	}
	const total = entry.phaseDur;
	const keys: PoseKey[] = [{ ...SLAMMED, at: 0 }, { ...SLAMMED, at: total * 0.4, lean: 0.74 }, { ...LIFTING, at: total * 0.7 }, { ...GUARD, at: total }];
	return playKeys(model, j, keys, since, GAP, apply, false);
}
