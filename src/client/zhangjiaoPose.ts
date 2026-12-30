// 客戶端：張角的待機、走路與施法動作。由 enemyAnimController.client.ts 的每幀管線驅動，本檔不另開連線。
// 事件（預警、命中）由 enemySkillFx.client.ts 轉進來；關鍵姿勢的角度在 zhangjiaoPoseData.ts。
import { BOSS_KIT_ATTR, ZHANGJIAO, ZHANGJIAO_KIT } from "shared/zhangjiaoConfig";
import type { EnemyImpactKind, EnemyTelegraphStyle } from "shared/enemySkillNet";
import type { EnemyJoint } from "./enemySkillPose";
import { MAGE_POSES, type MageJointName, type MagePoseName } from "./zhangjiaoPoseData";
import { warmZhangjiaoDemon } from "./zhangjiaoDemon";
import { chargeTalisman, makeTalisman } from "./zhangjiaoFx";

const JOINT_NAMES: MageJointName[] = [
	"Waist", "Neck", "LeftShoulder", "LeftElbow", "LeftWrist", "RightShoulder", "RightElbow", "RightWrist",
	"LeftHip", "LeftKnee", "LeftAnkle", "RightHip", "RightKnee", "RightAnkle",
];
const LEG_JOINTS = new Set<MageJointName>(["LeftHip", "LeftKnee", "LeftAnkle", "RightHip", "RightKnee", "RightAnkle"]);
/** 駝背姿勢時頭往前探（studs，體型 1 倍）。 */
const NECK_FORWARD = new Vector3(0, -0.03, -0.14);
/** 待機循環：前段駝背張望，後段搓手，最後偷笑。 */
const IDLE_CYCLE = 6.5;
const RUB_AT = 3;
const GIGGLE_AT = 5.2;
const STRIKE_TIME = 0.6;
const THROW_TIME = 0.34;
const RUN_REF_SPEED = 14;
/** 太平天雷時離地飄起的高度（studs，體型 1 倍）。 */
const FLOAT_HEIGHT = 1.7;

type CastKind = "thunder" | "seal" | "heal" | "stagger" | "snicker" | "transform" | "storm" | "stormEnd";

interface MageAnim {
	joints: Map<MageJointName, { joint: EnemyJoint; frame: CFrame }>;
	root?: { joint: EnemyJoint; frame: CFrame };
	cast?: CastKind;
	castUntil: number;
	strikeUntil: number;
	pulseAt: number;
	phase: number;
	stride: number;
	runWeight: number;
	paper?: Part;
}

const anims = new Map<Model, MageAnim>();

export function isMageModel(model: Model): boolean {
	return model.GetAttribute(BOSS_KIT_ATTR) === ZHANGJIAO_KIT;
}

function jointFrame(joint: EnemyJoint): CFrame {
	if (joint.IsA("Motor6D")) return joint.C0.Rotation;
	return joint.Attachment0?.CFrame.Rotation ?? CFrame.identity;
}

function animOf(model: Model): MageAnim {
	const known = anims.get(model);
	// 關節沒到齊（模型還在複製）就先用現有的，下次再補收。
	if (known && known.root && known.joints.size() === JOINT_NAMES.size()) return known;
	const a: MageAnim = known ?? { joints: new Map(), castUntil: 0, strikeUntil: 0, pulseAt: -10, phase: math.random() * IDLE_CYCLE, stride: 0, runWeight: 0 };
	for (const d of model.GetDescendants()) {
		if (!d.IsA("Motor6D") && !d.IsA("AnimationConstraint")) continue;
		if (d.Name === "Root") a.root = { joint: d, frame: jointFrame(d) };
		else if ((JOINT_NAMES as string[]).includes(d.Name)) a.joints.set(d.Name as MageJointName, { joint: d, frame: jointFrame(d) });
	}
	anims.set(model, a);
	warmZhangjiaoDemon(model);
	return a;
}

/** 控制器原本不追蹤手腕與腳踝；張角要用到，交給它一起平滑與歸還。 */
export function mageJoints(model: Model): EnemyJoint[] {
	const out: EnemyJoint[] = [];
	for (const [, j] of animOf(model).joints) out.push(j.joint);
	return out;
}

function dropPaper(a: MageAnim): void {
	a.paper?.Destroy();
	a.paper = undefined;
}

export function dropMageAnim(model: Model): void {
	const a = anims.get(model);
	if (!a) return;
	dropPaper(a);
	anims.delete(model);
}

function beginCast(a: MageAnim, cast: CastKind, seconds: number, now: number): void {
	a.cast = cast;
	a.castUntil = now + seconds;
	a.strikeUntil = 0;
}

/** 收到張角的預警：天雷舉杖、飛符捏符。爆符是妖風遁留下的，不算出手。 */
export function onMageTelegraph(model: Model, style: EnemyTelegraphStyle, duration: number): void {
	if (!isMageModel(model) || style === "seal" || style === "storm") return;
	const a = animOf(model);
	if (a.cast === "transform") return;
	const now = os.clock();
	const throwing = a.cast === "seal" ? a.strikeUntil : 0;
	beginCast(a, style === "thunder" ? "thunder" : "seal", duration, now);
	// 二階段連放兩輪：上一輪的甩手做完再捏下一把。
	if (style === "talisman") a.strikeUntil = throwing;
}

/** 收到張角的出招結果：推進甩手、下砸、喝符水、踉蹌與變身。 */
export function onMageImpact(model: Model, kind: EnemyImpactKind, duration?: number): void {
	if (!isMageModel(model)) return;
	const a = animOf(model);
	const now = os.clock();
	if (kind === "transform") beginCast(a, "transform", duration ?? 2, now);
	else if (kind === "enrage") {
		a.castUntil = now;
		a.strikeUntil = now + STRIKE_TIME;
	} else if (kind === "thunder") a.pulseAt = now;
	else if (kind === "projectile") a.strikeUntil = now + THROW_TIME;
	else if (kind === "smoke") beginCast(a, "snicker", 1.1, now);
	else if (kind === "stormStart") beginCast(a, "storm", duration ?? 8, now);
	else if (kind === "stormWave") a.pulseAt = now;
	else if (kind === "stormEnd") {
		beginCast(a, "stormEnd", ZHANGJIAO.storm.staggerSeconds, now);
		a.strikeUntil = now + STRIKE_TIME;
	} else if (kind === "stormBreak") a.cast = undefined;
	else if (kind === "healStart") beginCast(a, "heal", duration ?? ZHANGJIAO.heal.duration, now);
	else if (kind === "healDone") beginCast(a, "snicker", 0.9, now);
	else if (kind === "healBreak") beginCast(a, "stagger", ZHANGJIAO.heal.staggerSeconds, now);
}

function rad3(v: readonly [number, number, number]): CFrame {
	return CFrame.Angles(math.rad(v[0]), math.rad(v[1]), math.rad(v[2]));
}

function updatePaper(model: Model, a: MageAnim, shown: boolean): void {
	const hand = model.FindFirstChild("LeftHand");
	if (!shown || !hand?.IsA("BasePart")) {
		dropPaper(a);
		return;
	}
	const scale = model.GetScale();
	if (!a.paper) {
		a.paper = makeTalisman(model, 0.5 * scale);
		chargeTalisman(a.paper, scale);
	}
	a.paper.CFrame = hand.CFrame.mul(new CFrame(0, -0.55 * scale, 0)).mul(CFrame.Angles(math.rad(90), 0, 0));
}

/** 符水葫蘆平常是模型裡的隱形零件（焊在左手），喝的時候才露出來。 */
function updateGourd(model: Model, shown: boolean): void {
	const gourd = model.FindFirstChild("Gourd");
	if (gourd?.IsA("BasePart")) gourd.Transparency = shown ? 0 : 1;
}

/** 算出這一幀的目標姿勢並交給 set；回傳平滑速率（越大越俐落）。 */
export function stepMageAnim(
	model: Model,
	rootPart: BasePart,
	now: number,
	dt: number,
	flinch: number,
	set: (joint: EnemyJoint, transform: CFrame) => void,
): number {
	const a = animOf(model);
	const v = rootPart.AssemblyLinearVelocity;
	const speed = new Vector3(v.X, 0, v.Z).Magnitude;
	const wantRun = math.clamp((speed - 1.5) / 4, 0, 1);
	a.runWeight += (wantRun - a.runWeight) * (1 - math.exp(-dt * 9));
	a.stride += dt * 9 * math.clamp(speed / RUN_REF_SPEED, 0.6, 1.5);

	let from: MagePoseName = "idle";
	let to: MagePoseName = "idle";
	let k = 0;
	let rate = 9;
	let giggle = 0;
	let shake = 0;
	let rub = 0;
	let casting = true;
	let float = 0;
	const cast = a.cast;
	const striking = now < a.strikeUntil;
	if (cast === "transform" && (now < a.castUntil || striking)) {
		to = from = striking && now >= a.castUntil ? "thunderHit" : "transform";
		shake = striking ? 0 : 1;
		rate = striking ? 20 : 8;
	} else if (cast === "thunder" && now < a.castUntil + STRIKE_TIME) {
		// 每落一道雷，杖往下頓一下；最後一道收在下砸。
		from = "thunder";
		to = "thunderHit";
		k = now >= a.castUntil ? 1 : math.max(0, 1 - (now - a.pulseAt) / 0.2) * 0.45;
		rate = 16;
	} else if (cast === "storm" && now < a.castUntil + 0.4) {
		// 每一波落雷杖往下一頓；飄起時上下輕晃。
		from = "ascend";
		to = "thunderHit";
		k = math.max(0, 1 - (now - a.pulseAt) / 0.28) * 0.35;
		float = FLOAT_HEIGHT + math.sin(now * 3) * 0.12;
		shake = 0.3;
		rate = 9;
	} else if (cast === "stormEnd" && now < a.castUntil) {
		// 大雷砸下後虛脫，站都站不穩。
		to = from = striking ? "thunderHit" : "stagger";
		shake = striking ? 0 : 0.8;
		rate = striking ? 22 : 10;
	} else if (cast === "seal" && (now < a.castUntil || striking)) {
		to = from = striking ? "sealThrow" : "sealWind";
		rate = striking ? 24 : 12;
	} else if (cast === "heal" && now < a.castUntil) {
		to = from = "drink";
		rate = 10;
	} else if (cast === "stagger" && now < a.castUntil) {
		to = from = "stagger";
		shake = 0.8;
		rate = 14;
	} else if (cast === "snicker" && now < a.castUntil) {
		to = from = "rub";
		giggle = 1;
		rub = 1;
		rate = 11;
	} else {
		a.cast = undefined;
		casting = false;
		const t = (now + a.phase) % IDLE_CYCLE;
		if (t > RUB_AT) {
			rub = 1 - a.runWeight;
			giggle = t > GIGGLE_AT ? rub : 0;
		}
		from = rub > 0.5 ? "rub" : "idle";
		to = "walk";
		k = a.runWeight;
	}
	updatePaper(model, a, cast === "seal" && casting && !striking);
	updateGourd(model, cast === "heal" && casting);

	const poseA = MAGE_POSES[from];
	const poseB = MAGE_POSES[to];
	const scale = model.GetScale();
	const breath = math.sin(now * 2.1 + a.phase);
	const swing = math.sin(a.stride) * a.runWeight;
	const onLegs = casting || a.runWeight < 0.4;
	for (const [name, j] of a.joints) {
		if (LEG_JOINTS.has(name) && !onLegs) continue;
		let own = rad3(poseA.joints[name]);
		if (k > 0) own = own.Lerp(rad3(poseB.joints[name]), k);
		if (name === "Waist") {
			const pitch = breath * 1.3 + giggle * math.sin(now * 27) * 2.2 + shake * math.sin(now * 31) * 1.4 + (casting ? 0 : flinch * 12);
			own = own.mul(CFrame.Angles(math.rad(pitch), math.rad(casting ? 0 : swing * 6), 0));
		} else if (name === "Neck") {
			own = own.mul(CFrame.Angles(math.rad(-breath * 1.1 + giggle * math.sin(now * 27 + 1) * 3), math.rad(casting ? 0 : math.sin(now * 0.8) * 7 * (1 - a.runWeight)), 0));
			if (!casting) own = new CFrame(NECK_FORWARD.mul(scale)).mul(own);
		} else if (name === "LeftElbow" && rub > 0) {
			own = own.mul(CFrame.Angles(math.rad(math.sin(now * 7) * 7 * rub), math.rad(math.cos(now * 7) * 7 * rub), 0));
		}
		set(j.joint, j.frame.Inverse().mul(own).mul(j.frame));
	}
	if (a.root && onLegs) {
		const drop = poseA.drop + (poseB.drop - poseA.drop) * k;
		set(a.root.joint, new CFrame(a.root.frame.Inverse().mul(new Vector3(0, (float - drop) * scale, 0))));
	}
	return rate;
}
