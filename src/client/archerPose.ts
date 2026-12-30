// 客戶端：黃巾弓兵的持弓、弓打人與射箭姿勢。作法同 spearGuardPose.ts：先定雙手位置，再反算關節。
// 座標：以 HumanoidRootPart 為原點，x 右、y 上、-z 前，單位是縮放 1 的 studs。
import type { EnemyJointMap } from "./enemySkillPose";
import { applyFists } from "./handFist";
import { type ApplyLocalFn, type BodyKey, easeKey, mixBody, poseArm, poseBody, poseLegs } from "./spearGuardPose";

interface BowKey extends BodyKey {
	/** 左手握弓的位置；弓的上端與弓背各朝哪裡。 */
	left: Vector3; up: Vector3; face: Vector3;
	/** 右手位置與手肘凸出方向。 */
	right: Vector3; elbow: Vector3;
	/** 右手改抓弓臂下段（雙手揮弓）的程度。 */
	both: number;
	/** 右手捏弦的程度。 */
	hook: number;
}

/** 弓跟著算好的雙手走；位置與方向都以角色為準（已乘縮放）。 */
export interface BowPlan {
	hand: CFrame; grip: Vector3; up: Vector3; face: Vector3; nock: Vector3;
}

/** 雙手揮弓時，右手抓在握把下方多遠。 */
const LIMB_GAP = 0.8;
/** 弓弦離握把多遠（同伺服器建的弓）。 */
const STRING_BACK = 0.42;
const FULL_DRAW = 1.2;
const UP = new Vector3(0, 1, 0);
const AHEAD = new Vector3(0, 0, -1);
const ELBOW_DOWN = new Vector3(0.6, -0.8, 0.7);
const LEFT_ELBOW = new Vector3(-0.55, -1, 0.1);

const GUARD: BowKey = {
	at: 0, pelvis: new Vector3(0, -0.08, 0), pelvisYaw: -0.3, yaw: -0.55, lean: 0.08,
	left: new Vector3(-0.42, 0.05, -1.5), up: new Vector3(0.22, 1, -0.12), face: new Vector3(-0.05, 0, -1),
	right: new Vector3(0.42, -0.08, -0.95), elbow: ELBOW_DOWN, both: 0, hook: 0.35,
	front: new Vector3(0, 0, -0.2), back: new Vector3(0, 0, 0.18), heel: 0,
};
const RUN: BowKey = {
	...GUARD, yaw: -0.3, lean: 0.24,
	left: new Vector3(-0.8, -0.2, -1.05), up: new Vector3(0.25, 0.75, -1), face: new Vector3(-0.2, -0.8, -0.6),
	right: new Vector3(0.95, -0.15, -0.55), hook: 0.6,
};

/** 收：雙手把弓扛到右肩上，前腳離地。 */
const RAISED: BowKey = {
	at: 0.2, pelvis: new Vector3(0.04, -0.12, 0.16), pelvisYaw: -0.45, yaw: -0.9, lean: -0.06,
	left: new Vector3(0.98, 1, -0.45), up: new Vector3(0.12, 1, 0.3), face: new Vector3(-0.35, 0.3, -1),
	right: new Vector3(0.9, 0.3, -0.9), elbow: ELBOW_DOWN, both: 1, hook: 1,
	front: new Vector3(0, 0.24, -0.12), back: new Vector3(0, 0, 0.2), heel: 0,
};
const COILED: BowKey = { ...RAISED, at: 0.25, yaw: -0.98, up: new Vector3(0.16, 1, 0.42) };
/** 劈：踏一大步，弓從右上斜劈到正前方。伺服器在 0.35 秒結算傷害。 */
const SMASHED: BowKey = {
	at: 0.35, pelvis: new Vector3(0, -0.34, -0.42), pelvisYaw: 0.05, yaw: 0.3, lean: 0.4,
	left: new Vector3(-0.1, -0.1, -1.75), up: new Vector3(-0.2, -0.16, -1), face: new Vector3(-0.35, -1, 0),
	right: new Vector3(0.05, 0, -0.95), elbow: ELBOW_DOWN, both: 1, hook: 1,
	front: new Vector3(0, 0, -1.05), back: new Vector3(0, 0.1, 0.2), heel: 0.16, ease: "strike",
};
const FOLLOWED: BowKey = {
	...SMASHED, at: 0.47, ease: undefined, pelvis: new Vector3(0, -0.39, -0.46), yaw: 0.42, lean: 0.46,
	left: new Vector3(-0.22, -0.24, -1.72), up: new Vector3(-0.32, -0.34, -1),
};
const LIFTING: BowKey = {
	at: 0.61, pelvis: new Vector3(0, -0.2, -0.14), pelvisYaw: -0.12, yaw: -0.15, lean: 0.2,
	left: new Vector3(-0.32, 0, -1.55), up: new Vector3(0, 0.75, -0.8), face: new Vector3(-0.1, -0.7, -0.8),
	right: new Vector3(0.35, -0.1, -0.95), elbow: ELBOW_DOWN, both: 0.25, hook: 0.6,
	front: new Vector3(0, 0.12, -0.5), back: new Vector3(0, 0, 0.18), heel: 0,
};
const BASH = [GUARD, RAISED, COILED, SMASHED, FOLLOWED, LIFTING, { ...GUARD, at: 0.76 }];
export const BOW_BASH_SEC = 0.76;

/** 手往右肩後的箭筒抽箭。 */
const REACHING: BowKey = {
	at: 0.24, pelvis: new Vector3(0, -0.1, 0.04), pelvisYaw: -0.45, yaw: -0.7, lean: 0,
	left: new Vector3(0, 0.3, -1.55), up: new Vector3(0.55, 1, 0), face: AHEAD,
	right: new Vector3(1.08, 1.3, 0.45), elbow: new Vector3(0.2, 0.3, -1), both: 0, hook: 0,
	front: new Vector3(0, 0.08, -0.35), back: new Vector3(0, 0, 0.3), heel: 0,
};
/** 手從身側繞過去，不從肩膀中間穿過，否則手臂會瞬間翻轉。 */
const SWEEPING: BowKey = { ...REACHING, at: 0.13, yaw: -0.6, left: new Vector3(-0.2, 0.2, -1.55), right: new Vector3(1.55, 0.55, -0.35), elbow: new Vector3(0.1, -1, 0) };
const RETURNING: BowKey = { ...REACHING, at: 0.34, yaw: -0.75, right: new Vector3(1.4, 1.05, -0.45), elbow: new Vector3(0.3, -0.8, -0.2) };
const LINE = new Vector3(0.52, 0.72, -1.68);
/** 搭箭：右手捏到弦上。弓和右手一定在同一條直線，箭才會直。 */
const NOCKED: BowKey = {
	at: 0.44, pelvis: new Vector3(0, -0.2, 0.02), pelvisYaw: -0.6, yaw: -0.8, lean: 0,
	left: LINE, up: UP, face: AHEAD, right: LINE.add(new Vector3(0, 0, STRING_BACK)), elbow: new Vector3(1, 0.1, 0.3), both: 0, hook: 1,
	front: new Vector3(0, 0, -0.5), back: new Vector3(0.1, 0, 0.45), heel: 0,
};
const DRAWN: BowKey = {
	...NOCKED, at: 0.82, yaw: -0.88, pelvis: new Vector3(0, -0.24, 0.08),
	right: LINE.add(new Vector3(0, 0, STRING_BACK + FULL_DRAW)), elbow: new Vector3(1, 0.45, 0.5),
};
/** 放箭：右手順勢彈到耳後，弓往前點一下。 */
const LOOSED: BowKey = { ...DRAWN, at: 0.2, yaw: -0.98, right: new Vector3(1, 0.95, 0.5), hook: 0, up: new Vector3(0, 1, -0.32), ease: "strike" };

function mixBow(a: BowKey, b: BowKey, k: number): BowKey {
	return {
		...mixBody(a, b, k),
		left: a.left.Lerp(b.left, k), up: a.up.Unit.Lerp(b.up.Unit, k), face: a.face.Unit.Lerp(b.face.Unit, k),
		right: a.right.Lerp(b.right, k), elbow: a.elbow.Lerp(b.elbow, k),
		both: a.both + (b.both - a.both) * k, hook: a.hook + (b.hook - a.hook) * k,
	};
}

function applyBow(model: Model, j: EnemyJointMap, key: BowKey, legs: number, weight: number, tilt: number, apply: ApplyLocalFn): BowPlan | undefined {
	const body = poseBody(model, j, key, legs, weight, tilt, apply);
	if (!body) return undefined;
	const up = key.up.Unit;
	const face = key.face.sub(up.mul(key.face.Dot(up))).Unit;
	const left = poseArm(body, j, 0, key.left, up, LEFT_ELBOW, 0, weight, apply);
	// 左手搆不到時，右手跟著實際的弓走，才不會離開弓臂。
	const right = poseArm(body, j, 1, key.right.Lerp(left.at.sub(up.mul(LIMB_GAP)), key.both), up, key.elbow, 1 - key.hook, weight, apply);
	// 弓的握把比槍桿粗，手指扣到七成剛好貼住，再緊會插進去。
	applyFists(model, weight * 0.7, weight * key.hook);
	poseLegs(body, j, key, legs, apply);
	return { hand: left.turn, grip: left.at.mul(body.scale), up, face, nock: right.at.mul(body.scale) };
}

function playBow(model: Model, j: EnemyJointMap, keys: BowKey[], elapsed: number, blendIn: number, blendOut: number, apply: ApplyLocalFn): BowPlan | undefined {
	let i = 1;
	while (i < keys.size() - 1 && elapsed > keys[i].at) i++;
	const a = keys[i - 1];
	const b = keys[i];
	const k = easeKey(b.ease, math.clamp((elapsed - a.at) / math.max(b.at - a.at, 0.001), 0, 1));
	const legs = math.clamp(math.min(blendIn > 0 ? elapsed / blendIn : 1, blendOut > 0 ? (keys[keys.size() - 1].at - elapsed) / blendOut : 1), 0, 1);
	return applyBow(model, j, mixBow(a, b, k), legs, 1, 0, apply);
}

/** 警戒與跑步（上半身）。 */
export function applyBowAmbient(model: Model, j: EnemyJointMap, weight: number, run: number, tilt: number, sway: number, apply: ApplyLocalFn): BowPlan | undefined {
	const key = mixBow(GUARD, RUN, run);
	return applyBow(model, j, { ...key, yaw: key.yaw + sway }, 0, weight, tilt, apply);
}

/** 貼身時雙手揮弓劈下去。 */
export function applyBowBash(model: Model, j: EnemyJointMap, elapsed: number, apply: ApplyLocalFn): BowPlan | undefined {
	return playBow(model, j, BASH, elapsed, 0.1, 0.14, apply);
}

/** 射箭。windup：elapsed 從 0 到 total 拉滿；放箭後 elapsed 重新從 0 算。 */
export function applyBowShot(model: Model, j: EnemyJointMap, phase: "windup" | "recover", elapsed: number, total: number, apply: ApplyLocalFn): BowPlan | undefined {
	const keys = phase === "windup"
		? [GUARD, SWEEPING, REACHING, RETURNING, NOCKED, DRAWN, { ...DRAWN, at: 10 }]
		: [{ ...DRAWN, at: 0 }, LOOSED, { ...LOOSED, at: 0.5, ease: undefined }, { ...GUARD, at: 1 }];
	return playBow(model, j, keys.map((key) => ({ ...key, at: key.at * total })), elapsed, phase === "windup" ? 0.1 : 0, phase === "windup" ? 0 : 0.14, apply);
}
