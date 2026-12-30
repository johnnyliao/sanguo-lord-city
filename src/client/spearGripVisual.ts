// 客戶端：長槍步兵（spear_infantry）長槍握持與「攔拿扎」滑把／抖槍控制器。
// 透過平滑調整 WeaponGrip（Weld.C0）支援：
// 1) 待機垂直撐地（槍尾貼地、槍尖朝上）；
// 2) 警戒／跑步／受擊雙手寬距水平前指（右手握槍尾、左手扶前中段、槍頭微挑朝前）；
// 3) 刺槍術「攔拿」槍尖小圓劃弧、「滑把扎槍」沿槍軸急速前推與急抽回握、滿刺白蠟桿高頻「抖槍彈震」。
// 不停用 Weld、不設 Anchored，並在死亡／超距裁切／離開副本／模型移除時完整還原原始 C0。

const GuiService = game.GetService("GuiService");

interface SpearGripRig {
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
	shaftLen: number;
	buttDist: number;
	combatBlend: number;
	currentSlide: number;
	currentShaft: Vector3;
}

const rigs = new Map<Model, SpearGripRig>();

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

function findSpearRig(model: Model): SpearGripRig | undefined {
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
	const shaftLen = comp(s, ai);
	const halfLen = shaftLen * 0.5;
	const buttDist = halfLen + g * sign;

	const leftHandInst = model.FindFirstChild("LeftHand");
	const leftHand = leftHandInst?.IsA("BasePart") ? leftHandInst : undefined;

	const rig: SpearGripRig = {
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
		shaftLen,
		buttDist,
		combatBlend: 0,
		currentSlide: 0,
		currentShaft: Vector3.yAxis,
	};
	rigs.set(model, rig);
	return rig;
}

export interface SpearGripTarget {
	/** 0 = 待機垂直撐地；1 = 警戒／跑步／刺槍術／受擊雙手水平前指。 */
	readonly combatBlend: number;
	/** 沿槍身軸向位移（studs，正值朝槍尖前推滑把、負值後拉蓄力）。 */
	readonly thrustSlide: number;
	/** 戰鬥姿態基礎仰角（弧度，正值槍頭微上挑瞄準敵人上胸，預設 +0.075 ≈ +4.3°）。 */
	readonly aimLift?: number;
	/** 額外仰角微調（弧度，受擊或跑步微幅起伏）。 */
	readonly pitchBias?: number;
	/** 攔拿起手槍尖水平小圓偏擺（弧度，正值右撥「攔」、負值左扣「拿」）。 */
	readonly lanNaYaw?: number;
	/** 攔拿起手槍尖上下小圓偏擺（弧度）。 */
	readonly lanNaPitch?: number;
	/** 滿刺急停白蠟桿「抖槍彈震」高頻上下角偏移（弧度，遵守 ReducedMotionEnabled）。 */
	readonly whipPitch?: number;
	/** 姿態與滑把追隨阻尼速率（預設 14；爆發扎槍／急抽可拉高至 30–38 確保甩鞭俐落）。 */
	readonly responseRate?: number;
	/** 雙手連線貼合權重（預設 0.30；攔拿與滑把扎槍時調低至 0.10 確保槍尖軌跡精準）。 */
	readonly handLineWeight?: number;
	/** 槍桿直接穿過左右手的握點，雙手一定都握在槍上（手的位置由 spearGuardPose.ts 算好）。 */
	readonly twoHanded?: boolean;
	/** 本幀預定的右手旋轉與槍桿方向（都相對 HumanoidRootPart）。快動作用它，槍才不會比手慢一格。 */
	readonly plan?: { readonly hand: CFrame; readonly line: Vector3 };
}

/** 依目前長槍兵狀態平滑更新 WeaponGrip.C0。 */
export function updateSpearGripVisual(model: Model, target: SpearGripTarget | undefined, dt: number): void {
	if (!target) {
		if (rigs.has(model)) cleanupSpearGripVisual(model);
		return;
	}

	let rig = rigs.get(model);
	if (rig && (!rig.weld.Parent || !rig.hand.Parent || !rig.part.Parent || !rig.root.Parent)) {
		cleanupSpearGripVisual(model);
		rig = undefined;
	}
	if (!rig) {
		rig = findSpearRig(model);
		if (!rig) return;
	}

	const clampedDt = math.clamp(dt, 0, 0.1);
	const blendAlpha = 1 - math.exp(-clampedDt * 12);
	const respAlpha = 1 - math.exp(-clampedDt * (target.responseRate ?? 14));
	rig.combatBlend = rig.combatBlend + (math.clamp(target.combatBlend, 0, 1) - rig.combatBlend) * blendAlpha;

	const rootCf = rig.root.CFrame;
	const F = unitOr(new Vector3(rootCf.LookVector.X, 0, rootCf.LookVector.Z), new Vector3(0, 0, -1));
	const U = Vector3.yAxis;
	const S = unitOr(F.Cross(U), Vector3.xAxis);
	const scale = math.max(model.GetScale(), 0.1);

	// 1) 待機垂直撐地：槍身近乎垂直（微朝右前方傾斜 4° 避開右肩），槍尾貼地不浮空不插地。
	const idleDir = unitOr(U.mul(0.992).add(F.mul(0.06)).add(S.mul(0.06)), U);
	const plan = target.plan;
	const handCf = plan
		? new CFrame(rig.hand.Position).mul(rootCf.Rotation).mul(plan.hand.Rotation)
		: rig.hand.CFrame;
	const handGripWorldPos = handCf.PointToWorldSpace(rig.origC0.Position);
	const floorY = rig.root.Position.Y - (rig.humanoid.HipHeight + rig.root.Size.Y * 0.5);
	const desiredButtY = floorY + 0.06 * scale;
	const currentButtY = handGripWorldPos.Y - rig.buttDist * idleDir.Y;
	const idleSlide = math.clamp((desiredButtY - currentButtY) / math.max(0.5, idleDir.Y), -2.4 * scale, 2.4 * scale);

	// 2) 雙手水平前指：槍頭筆直朝向攻擊方向 F（微挑瞄準敵人上胸）並疊加攔拿小圓偏擺。
	const reduced = GuiService.ReducedMotionEnabled;
	const aimLift = target.aimLift ?? 0.075;
	const pitchBias = target.pitchBias ?? 0;
	const lanNaYaw = (target.lanNaYaw ?? 0) * (reduced ? 0.45 : 1);
	const lanNaPitch = (target.lanNaPitch ?? 0) * (reduced ? 0.45 : 1);
	let combatDir = unitOr(F.add(U.mul(aimLift + pitchBias + lanNaPitch)).add(S.mul(-0.04 + lanNaYaw)), F);

	const handLineWeight = target.twoHanded ? 0 : (target.handLineWeight ?? 0.3);
	if (handLineWeight > 0.01 && rig.leftHand && rig.leftHand.Parent) {
		const toLeft = rig.leftHand.Position.sub(handGripWorldPos);
		if (toLeft.Magnitude > 0.35 * scale) {
			const handLine = toLeft.Unit;
			if (handLine.Dot(F) > 0.55) {
				combatDir = unitOr(combatDir.Lerp(handLine, handLineWeight), combatDir);
			}
		}
	}

	const cb = rig.combatBlend;
	const twoHanded = target.twoHanded === true;
	if (plan) combatDir = rootCf.VectorToWorldSpace(plan.line);
	else if (twoHanded && rig.leftHand && rig.leftHand.Parent) {
		const leftGrip = rig.leftHand.FindFirstChild("LeftGripAttachment");
		const leftAt = leftGrip?.IsA("Attachment") ? leftGrip.WorldPosition : rig.leftHand.Position;
		const line = leftAt.sub(handGripWorldPos);
		if (line.Magnitude > 0.2 * scale && line.Unit.Dot(F) > 0.4) combatDir = line.Unit;
	}
	const desiredShaft = unitOr(idleDir.Lerp(combatDir, cb), combatDir);
	// 限制滑把上限不超出槍尾端點（保留至少 0.10*scale 握距），避免槍尾脫手浮空。
	const maxCombatSlide = math.max(rig.buttDist - 0.1 * scale, 1.45 * scale);
	const minCombatSlide = -math.max(rig.shaftLen * 0.32, 0.8 * scale);
	const clampedCombatSlide = math.clamp(target.thrustSlide * scale, minCombatSlide, maxCombatSlide);
	const desiredSlide = idleSlide * (1 - cb) + clampedCombatSlide * cb;

	rig.currentShaft = unitOr(rig.currentShaft.Lerp(desiredShaft, math.max(respAlpha, twoHanded ? cb : 0.28)), desiredShaft);
	rig.currentSlide = rig.currentSlide + (desiredSlide - rig.currentSlide) * math.max(respAlpha, 0.32);

	// 滿刺「抖槍彈震」直接疊加在最終槍軸上（不經低通平滑衰減），確保 28–30 Hz 白蠟桿急停彈抖俐落分明。
	const whipPitch = reduced ? 0 : (target.whipPitch ?? 0) * cb;
	const finalShaft =
		math.abs(whipPitch) > 0.0005
			? unitOr(rig.currentShaft.add(U.mul(whipPitch)), rig.currentShaft)
			: rig.currentShaft;

	// 計算穩定的平面法線（避免槍頭翻轉）
	let normal = S.sub(finalShaft.mul(S.Dot(finalShaft)));
	if (normal.Magnitude < 0.05) normal = U.sub(finalShaft.mul(U.Dot(finalShaft)));
	normal = unitOr(normal, S);

	const wb = CFrame.fromMatrix(Vector3.zero, finalShaft, normal);
	const desiredPartRot = wb.mul(rig.inverseBasis);
	// 雙手持槍時微微往身體中線收攏，讓後手與前手穩穩夾住槍桿不穿右臂。
	const inwardShift = twoHanded ? Vector3.zero : S.mul(-0.12 * scale * cb).add(U.mul(0.06 * scale * cb));
	const gripPos = handGripWorldPos.add(inwardShift).add(finalShaft.mul(rig.currentSlide));
	const desiredPartPos = gripPos.sub(desiredPartRot.VectorToWorldSpace(rig.gripLocal));
	const desiredPartCf = new CFrame(desiredPartPos).mul(desiredPartRot);

	rig.weld.C0 = handCf.Inverse().mul(desiredPartCf).mul(rig.origC1);
}

/** 還原指定長槍兵的原始 WeaponGrip.C0 並移除快取。 */
export function cleanupSpearGripVisual(model: Model): void {
	const rig = rigs.get(model);
	if (!rig) return;
	rigs.delete(model);
	if (rig.weld.Parent) {
		rig.weld.C0 = rig.origC0;
	}
}

/** 批次還原所有長槍兵的原始 WeaponGrip.C0（進出副本切換時使用）。 */
export function cleanupAllSpearGripVisuals(): void {
	const models: Model[] = [];
	for (const [m] of rigs) models.push(m);
	for (const m of models) cleanupSpearGripVisual(m);
}
