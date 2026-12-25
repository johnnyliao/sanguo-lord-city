// 客戶端：長槍步兵（spear_infantry）中華長槍「攔拿扎」四段發勁動作求值模組。
// 抽離自 enemyAnimController.client.ts，保持各檔 locals 充裕並共用單一每關節連續阻尼平滑底層：
// 1) 00–24% 攔拿起手＋壓彈簧蓄力（右側身蓄勢、槍尖極快小圓「攔拿」劃弧）
// 2) 24–44% 爆發扎槍＋左弓步腰胯發勁（easeOutQuart 非線性甩鞭彈刺＋大幅滑把前推）
// 3) 44–62% 滿刺急停「白蠟桿抖槍彈震」（弓步頂點定格＋29 Hz 阻尼上下彈震）
// 4) 62–100% 急速猛抽回寬距警戒架勢（絕不把槍停在外面，無頓點銜接警戒）
import { smootherstep, worldRot, type ApplyJointFn, type EnemyJointMap } from "./enemySkillPose";
import type { SpearGripTarget } from "./spearGripVisual";

export const SPEAR_THRUST_DURATION = 0.56;
/** 警戒狀態寬距握桿基準滑把位移（右手偏槍尾後段、左手扶前 1/3～中段）。 */
export const SPEAR_ALERT_BASE_SLIDE = 0.18;

export interface SpearLanNaZhaResult {
	readonly gripTarget: SpearGripTarget;
	readonly smoothRate: number;
}

function lerpNum(a: number, b: number, t: number): number {
	return a + (b - a) * t;
}

function easeOutQuart(t: number): number {
	const u = 1 - math.clamp(t, 0, 1);
	return 1 - u * u * u * u;
}

function easeOutCubic(t: number): number {
	const u = 1 - math.clamp(t, 0, 1);
	return 1 - u * u * u;
}

/** 評估單幀「攔拿扎」全身關節（含左弓步下半身）與長槍滑把／抖槍參數。 */
export function evalSpearLanNaZhaPose(
	j: EnemyJointMap,
	t: number,
	scale: number,
	basis: CFrame,
	inv: CFrame,
	applyOverride: ApplyJointFn,
): SpearLanNaZhaResult {
	let rootYaw = 0;
	let rootDip = 0;
	let lungeW = 0;
	let waistPitch = 0.04;
	let waistYaw = -0.36;
	let lsPitch = 0.96;
	let lsYaw = 0.24;
	const lsRoll = 0.12;
	let lePitch = 0.52;
	let rsPitch = 0.32;
	let rsYaw = -0.22;
	const rsRoll = -0.16;
	let rePitch = 0.96;

	let thrustSlide = SPEAR_ALERT_BASE_SLIDE;
	let lanNaYaw = 0;
	let lanNaPitch = 0;
	let whipPitch = 0;
	let smoothRate = 24;
	let responseRate = 28;

	if (t < 0.24) {
		// 階段 1（0~24%）：攔拿起手＋壓彈簧蓄力
		const u = t / 0.24;
		const k = smootherstep(u);
		rootYaw = lerpNum(0, -0.26, k);
		rootDip = lerpNum(0, -0.06, k) * scale;
		lungeW = lerpNum(0, 0.22, k);
		waistPitch = lerpNum(0.04, -0.1, k);
		waistYaw = -0.36; // Root(-0.26) + Waist(-0.36) = -0.62 rad 明顯右側身蓄勁
		lsPitch = lerpNum(0.96, 0.84, k);
		lsYaw = lerpNum(0.24, 0.34, k);
		lePitch = lerpNum(0.52, 0.72, k);
		rsPitch = lerpNum(0.32, 0.06, k);
		rsYaw = lerpNum(-0.22, -0.34, k);
		rePitch = lerpNum(0.96, 1.24, k);
		thrustSlide = lerpNum(SPEAR_ALERT_BASE_SLIDE, -0.34, k);

		// 槍尖極快小圓「攔拿」（先向右外微撥「攔」，再向左內扣壓「拿」蓄勢）
		const angle = u * math.pi * 2;
		const env = math.sin(u * math.pi);
		lanNaYaw = math.sin(angle) * 0.145 * env;
		lanNaPitch = (1 - math.cos(angle)) * 0.065 * env - 0.03 * env;
		smoothRate = 24;
		responseRate = 30;
	} else if (t < 0.44) {
		// 階段 2（24~44%）：爆發扎槍＋左弓步腰胯發勁（easeOutQuart 非線性彈射，絕不慢推）
		const u = (t - 0.24) / 0.2;
		const k = easeOutQuart(u);
		rootYaw = lerpNum(-0.26, 0.06, k);
		rootDip = lerpNum(-0.06, -0.22, k) * scale;
		lungeW = lerpNum(0.22, 1.0, k);
		waistPitch = lerpNum(-0.1, 0.26, k);
		waistYaw = lerpNum(-0.36, 0.12, k); // 總轉體從 -0.62 rad 猛甩至 +0.18 rad
		lsPitch = lerpNum(0.84, 1.18, k);
		lsYaw = lerpNum(0.34, 0.08, k);
		lePitch = lerpNum(0.72, 0.28, k);
		rsPitch = lerpNum(0.06, 1.32, k);
		rsYaw = lerpNum(-0.34, 0.14, k);
		rePitch = lerpNum(1.24, 0.1, k);
		// 大幅滑把前推：相對於警戒位（0.18）額外前推 +1.50*scale，槍桿急速滑過左手
		thrustSlide = lerpNum(-0.34, 1.68, k);
		smoothRate = 32;
		responseRate = 36;
	} else if (t < 0.62) {
		// 階段 3（44~62%）：滿刺急停「白蠟桿抖槍彈震」（弓步發勁頂點定格 ~0.10s）
		const u = (t - 0.44) / 0.18;
		const holdSec = u * (SPEAR_THRUST_DURATION * 0.18);
		const decay = math.exp(-u * 3.2) * (1 - u * 0.85);
		whipPitch = math.sin(holdSec * 29 * math.pi * 2) * 0.082 * decay;
		const armResonance = whipPitch * 0.16;

		rootYaw = 0.06;
		rootDip = -0.22 * scale;
		lungeW = 1.0;
		waistPitch = 0.26;
		waistYaw = 0.12;
		lsPitch = 1.18 + armResonance * 0.5;
		lsYaw = 0.08;
		lePitch = 0.28;
		rsPitch = 1.32 + armResonance;
		rsYaw = 0.14;
		rePitch = 0.1;
		thrustSlide = lerpNum(1.68, 1.62, u);
		smoothRate = 30;
		responseRate = 38;
	} else {
		// 階段 4（62~100%）：急速猛抽回寬距警戒架勢（槍身與右手優先加速抽回，絕不停在外面）
		const u = (t - 0.62) / 0.38;
		const kSnap = easeOutCubic(u);
		const kBody = smootherstep(u);
		rootYaw = lerpNum(0.06, 0, kBody);
		rootDip = lerpNum(-0.22, 0, kBody) * scale;
		lungeW = lerpNum(1.0, 0, kBody);
		waistPitch = lerpNum(0.26, 0.04, kBody);
		waistYaw = lerpNum(0.12, -0.36, kBody);
		lsPitch = lerpNum(1.18, 0.96, kBody);
		lsYaw = lerpNum(0.08, 0.24, kBody);
		lePitch = lerpNum(0.28, 0.52, kBody);
		rsPitch = lerpNum(1.32, 0.32, kSnap);
		rsYaw = lerpNum(0.14, -0.22, kSnap);
		rePitch = lerpNum(0.1, 0.96, kSnap);
		thrustSlide = lerpNum(1.62, SPEAR_ALERT_BASE_SLIDE, kSnap);
		smoothRate = 26;
		responseRate = 32;
	}

	const rootRot = worldRot(basis, inv, 0, rootYaw, 0);
	const rootInv = rootRot.Inverse();
	const waistWorld = worldRot(basis, inv, waistPitch, waistYaw, 0);
	const torsoInv = rootRot.mul(waistWorld).Inverse();

	// 下半身左弓步：左腳前跨屈胯屈膝、右腳後蹬支撐、Root 壓低重心
	applyOverride(j.root, new CFrame(0, rootDip, 0).mul(rootRot), 1);
	if (lungeW > 0.002) {
		const lHipWorld = worldRot(basis, inv, 0.6 * lungeW, 0, -0.1 * lungeW);
		const rHipWorld = worldRot(basis, inv, -0.44 * lungeW, 0, 0.12 * lungeW);
		applyOverride(j.leftHip, lHipWorld.mul(rootInv), lungeW);
		applyOverride(j.leftKnee, worldRot(basis, inv, -0.68 * lungeW, 0, 0), lungeW);
		applyOverride(j.rightHip, rHipWorld.mul(rootInv), lungeW);
		applyOverride(j.rightKnee, worldRot(basis, inv, -0.18 * lungeW, 0, 0), lungeW);
	}

	// 上半身與雙臂：全數乘上 torsoInv 抵銷 Root+Waist 側轉，確保頭部與長槍始終鎖定正前方目標
	applyOverride(j.waist, waistWorld, 1);
	applyOverride(j.neck, worldRot(basis, inv, 0.03, 0, 0).mul(torsoInv), 1);
	applyOverride(j.leftShoulder, worldRot(basis, inv, lsPitch, lsYaw, lsRoll).mul(torsoInv), 1);
	applyOverride(j.leftElbow, worldRot(basis, inv, lePitch, 0, 0), 1);
	applyOverride(j.rightShoulder, worldRot(basis, inv, rsPitch, rsYaw, rsRoll).mul(torsoInv), 1);
	applyOverride(j.rightElbow, worldRot(basis, inv, rePitch, 0, 0), 1);

	return {
		smoothRate,
		gripTarget: {
			combatBlend: 1,
			thrustSlide,
			aimLift: 0.072, // 槍身平齊胸腹、槍尖微挑敵人上胸（約 +4.1°）
			lanNaYaw,
			lanNaPitch,
			whipPitch,
			responseRate,
			handLineWeight: 0.1,
		},
	};
}
