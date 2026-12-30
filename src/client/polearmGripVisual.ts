// 客戶端：重甲菁英（heavy_elite）與張遼（polearm_boss）共用長柄武器握點姿態控制器。
// 透過平滑插值調整 WeaponGrip（Weld.C0），在待機扛肩／斜拄地面、警戒雙手橫架、跑步斜拖、
// 衝鋒前指與揮擊原握點之間無縫切換；死亡、超距裁切、離開副本、移除模型或自訂 AnimationId 生效時
// 皆 100% 還原原始 origC0。

import { weaponTypeOf } from "shared/loadout";
import type { GripPlan } from "./spearGuardPose";

export type PolearmGripMode =
	| "orig"
	| "shoulderRest"
	| "chestGuard"
	| "lowDrag"
	| "bossIdle"
	| "bossGuard"
	| "bossRun"
	| "chargeForward";

interface PolearmGripRig {
	weld: Weld;
	hand: BasePart;
	leftHand?: BasePart;
	part: BasePart;
	root: BasePart;
	humanoid: Humanoid;
	origC0: CFrame;
	origC1: CFrame;
	inverseBasis: CFrame;
	gripLocal: Vector3;
	buttDist: number;
	currentC0: CFrame;
	cachedScale: number;
	initialized: boolean;
}

const rigs = new Map<Model, PolearmGripRig>();

function axisVec(i: number): Vector3 {
	if (i === 0) return Vector3.xAxis;
	if (i === 1) return Vector3.yAxis;
	return Vector3.zAxis;
}

function comp(v: Vector3, i: number): number {
	if (i === 0) return v.X;
	if (i === 1) return v.Y;
	return v.Z;
}

function unitOr(v: Vector3, fallback: Vector3): Vector3 {
	return v.Magnitude > 0.001 ? v.Unit : fallback;
}

function findPolearmRig(model: Model): PolearmGripRig | undefined {
	const weapon = model.FindFirstChild("Weapon");
	const root = model.FindFirstChild("HumanoidRootPart");
	const humanoid = model.FindFirstChildOfClass("Humanoid");
	if (!weapon || !root?.IsA("BasePart") || !humanoid) return undefined;

	let weld: Weld | undefined;
	let part: BasePart | undefined;
	let hand: BasePart | undefined;
	let gripAtt: Attachment | undefined;

	for (const d of weapon.GetDescendants()) {
		if (d.IsA("Weld") && d.Name === "WeaponGrip" && d.Part0?.IsA("BasePart") && d.Part1?.IsA("BasePart")) {
			weld = d;
			hand = d.Part0;
			part = d.Part1;
			break;
		}
	}
	if (!weld || !part || !hand) return undefined;

	const att = part.FindFirstChild("RightGrip") ?? part.FindFirstChild("LeftGrip");
	if (att?.IsA("Attachment")) gripAtt = att;

	const s = part.Size;
	let ai = 0;
	if (s.Y >= s.X && s.Y >= s.Z) ai = 1;
	else if (s.Z >= s.X && s.Z >= s.Y) ai = 2;

	let ni = -1;
	for (let i = 0; i < 3; i++) {
		if (i === ai) continue;
		if (ni < 0 || comp(s, i) < comp(s, ni)) ni = i;
	}

	const gripLocal = gripAtt ? gripAtt.Position : weld.C1.Position;
	const g = comp(gripLocal, ai);
	const sign = g > 0 ? -1 : 1;
	const tipAxisLocal = axisVec(ai).mul(sign);
	const flatNormalLocal = axisVec(ni);
	const inverseBasis = CFrame.fromMatrix(Vector3.zero, tipAxisLocal, flatNormalLocal).Inverse();
	const halfLen = comp(s, ai) * 0.5;
	const buttDist = halfLen + g * sign;

	const leftHandInst = model.FindFirstChild("LeftHand");
	const leftHand = leftHandInst?.IsA("BasePart") ? leftHandInst : undefined;

	const rig: PolearmGripRig = {
		weld,
		hand,
		leftHand,
		part,
		root,
		humanoid,
		origC0: weld.C0,
		origC1: weld.C1,
		inverseBasis,
		gripLocal,
		buttDist,
		currentC0: weld.C0,
		cachedScale: math.max(model.GetScale(), 0.1),
		initialized: false,
	};
	rigs.set(model, rig);
	return rig;
}

function computeTargetC0(rig: PolearmGripRig, mode: PolearmGripMode, scale: number): CFrame {
	if (mode === "orig") return rig.origC0;

	const rootCf = rig.root.CFrame;
	const F = unitOr(new Vector3(rootCf.LookVector.X, 0, rootCf.LookVector.Z), new Vector3(0, 0, -1));
	const U = Vector3.yAxis;
	const S = unitOr(F.Cross(U), Vector3.xAxis);
	const handGripWorldPos = rig.hand.CFrame.PointToWorldSpace(rig.origC0.Position);

	let desiredDir = U;
	let slide = 0;
	let shift = Vector3.zero;
	let preferUpNormal = false;

	if (mode === "shoulderRest") {
		// 重甲菁英待機：單手斜扛在右肩上，槍尖朝右後上方、槍柄穩靠右肩。
		desiredDir = unitOr(F.mul(-0.72).add(U.mul(0.64)).add(S.mul(0.18)), U);
		slide = 0.25 * scale;
		shift = U.mul(0.16 * scale).add(S.mul(0.08 * scale));
	} else if (mode === "chestGuard") {
		// 重甲菁英警戒：雙手斜橫架在胸前（槍頭朝左前上方、低重心壓迫感）。
		desiredDir = unitOr(F.mul(0.42).sub(S.mul(0.76)).add(U.mul(0.36)), F);
		if (rig.leftHand && rig.leftHand.Parent) {
			const toLeft = rig.leftHand.Position.sub(handGripWorldPos);
			if (toLeft.Magnitude > 0.35 * scale) {
				desiredDir = unitOr(desiredDir.Lerp(toLeft.Unit, 0.42), desiredDir);
			}
		}
		slide = 0.1 * scale;
		shift = F.mul(0.12 * scale).add(U.mul(0.06 * scale));
	} else if (mode === "lowDrag") {
		// 重甲菁英跑步：雙手把武器斜拖在身側後方壓進。
		desiredDir = unitOr(F.mul(-0.82).sub(U.mul(0.28)).add(S.mul(0.24)), F.mul(-1));
		slide = -0.15 * scale;
		shift = S.mul(0.12 * scale).sub(U.mul(0.08 * scale));
	} else if (mode === "bossIdle") {
		// 張遼待機：右手將長柄戰戟斜拄地面（戟刃朝上、柄尾貼地）。
		desiredDir = unitOr(U.mul(0.95).add(S.mul(0.24)).add(F.mul(0.12)), U);
		const floorY = rig.root.Position.Y - (rig.humanoid.HipHeight + rig.root.Size.Y * 0.5);
		const desiredButtY = floorY + 0.05 * scale;
		const currentButtY = handGripWorldPos.Y - rig.buttDist * desiredDir.Y;
		slide = math.clamp((desiredButtY - currentButtY) / math.max(0.5, desiredDir.Y), -2.6 * scale, 2.6 * scale);
		shift = S.mul(0.1 * scale);
	} else if (mode === "bossGuard") {
		// 張遼警戒：雙手橫戟架勢（一手握後柄、一手握中段，戟刃斜指前方）。
		desiredDir = unitOr(F.mul(0.68).sub(S.mul(0.58)).add(U.mul(0.28)), F);
		if (rig.leftHand && rig.leftHand.Parent) {
			const toLeft = rig.leftHand.Position.sub(handGripWorldPos);
			if (toLeft.Magnitude > 0.4 * scale) {
				desiredDir = unitOr(desiredDir.Lerp(toLeft.Unit, 0.38), desiredDir);
			}
		}
		slide = 0.25 * scale;
		shift = F.mul(0.08 * scale).sub(S.mul(0.08 * scale));
	} else if (mode === "bossRun") {
		// 張遼跑步：單手向後斜拖戰戟、大步前傾奔襲。
		desiredDir = unitOr(F.mul(-0.84).add(U.mul(0.32)).add(S.mul(0.26)), F.mul(-1));
		slide = -0.2 * scale;
		shift = S.mul(0.12 * scale);
	} else if (mode === "chargeForward") {
		// 衝鋒前指：壓低長柄武器筆直朝前猛撞／突刺。
		desiredDir = unitOr(F.add(U.mul(0.05)), F);
		slide = 0.35 * scale;
		shift = S.mul(-0.1 * scale);
		preferUpNormal = true;
	}

	const refAxis = preferUpNormal ? U : S;
	let normal = refAxis.sub(desiredDir.mul(refAxis.Dot(desiredDir)));
	if (normal.Magnitude < 0.08) {
		const alt = preferUpNormal ? S : U;
		normal = alt.sub(desiredDir.mul(alt.Dot(desiredDir)));
	}
	normal = unitOr(normal, S);

	const wb = CFrame.fromMatrix(Vector3.zero, desiredDir, normal);
	const desiredPartRot = wb.mul(rig.inverseBasis);
	const gripPos = handGripWorldPos.add(shift).add(desiredDir.mul(slide));
	const desiredPartPos = gripPos.sub(desiredPartRot.VectorToWorldSpace(rig.gripLocal));
	const desiredPartCf = new CFrame(desiredPartPos).mul(desiredPartRot);

	return rig.hand.CFrame.Inverse().mul(desiredPartCf).mul(rig.origC1);
}

/** 依反算好的雙手位置擺槍，槍一定穿過兩手。 */
function plannedC0(rig: PolearmGripRig, plan: GripPlan, slide: number): CFrame {
	const turn = rig.root.CFrame.Rotation;
	const handCf = new CFrame(rig.hand.Position).mul(turn).mul(plan.hand.Rotation);
	const shaft = turn.VectorToWorldSpace(plan.line);
	const side = turn.RightVector;
	const partRot = CFrame.fromMatrix(Vector3.zero, shaft, unitOr(side.sub(shaft.mul(side.Dot(shaft))), turn.UpVector)).mul(rig.inverseBasis);
	const at = handCf.PointToWorldSpace(rig.origC0.Position).add(shaft.mul(slide)).sub(partRot.VectorToWorldSpace(rig.gripLocal));
	return handCf.Inverse().mul(new CFrame(at).mul(partRot)).mul(rig.origC1);
}

/** 平滑更新重甲菁英／張遼的 WeaponGrip.C0。傳入 undefined 時立即還原 origC0。 */
export function updatePolearmGripVisual(model: Model, mode: PolearmGripMode | undefined, dt: number, hold?: { plan: GripPlan; slide: number; rate: number }): void {
	const charId = model.GetAttribute("CharId");
	if (!mode || (typeIs(charId, "string") && weaponTypeOf(charId) !== "polearm")) {
		if (rigs.has(model)) cleanupPolearmGripVisual(model);
		return;
	}

	let rig = rigs.get(model);
	if (rig && (!rig.weld.Parent || !rig.hand.Parent || !rig.part.Parent || !rig.root.Parent)) {
		cleanupPolearmGripVisual(model);
		rig = undefined;
	}
	if (!rig) {
		rig = findPolearmRig(model);
		if (!rig) return;
	}

	const scale = math.max(model.GetScale(), 0.1);
	if (math.abs(scale - rig.cachedScale) > 0.02) {
		const ratio = scale / rig.cachedScale;
		rig.origC0 = new CFrame(rig.origC0.Position.mul(ratio)).mul(rig.origC0.Rotation);
		rig.origC1 = new CFrame(rig.origC1.Position.mul(ratio)).mul(rig.origC1.Rotation);
		rig.currentC0 = new CFrame(rig.currentC0.Position.mul(ratio)).mul(rig.currentC0.Rotation);
		rig.gripLocal = rig.gripLocal.mul(ratio);
		rig.buttDist = rig.buttDist * ratio;
		rig.cachedScale = scale;
	}
	const targetC0 = hold ? plannedC0(rig, hold.plan, hold.slide * scale) : computeTargetC0(rig, mode, scale);
	const rate = hold ? hold.rate : mode === "orig" ? 16 : 13;
	const alpha = rig.initialized ? 1 - math.exp(-math.clamp(dt, 0, 0.1) * rate) : 1;
	rig.currentC0 = rig.currentC0.Lerp(targetC0, alpha);
	rig.initialized = true;
	rig.weld.C0 = rig.currentC0;
}

/** 還原指定敵人的原始 WeaponGrip.C0 並移除快取。 */
export function cleanupPolearmGripVisual(model: Model): void {
	const rig = rigs.get(model);
	if (!rig) return;
	rigs.delete(model);
	if (rig.weld.Parent) {
		rig.weld.C0 = rig.origC0;
	}
}

/** 批次還原所有長柄敵人的原始 WeaponGrip.C0（進出副本切換時使用）。 */
export function cleanupAllPolearmGripVisuals(): void {
	const models: Model[] = [];
	for (const [m] of rigs) models.push(m);
	for (const m of models) cleanupPolearmGripVisual(m);
}
