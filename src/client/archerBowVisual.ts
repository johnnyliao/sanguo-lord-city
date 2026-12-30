// 客戶端：黃巾弓兵弓身正對攻擊方向（WeaponGrip.C0 對齊）＋真實拉弦（動態 V 字雙段弦）＋搭弦箭矢＋滿弓蓄力亮光＋放箭弦震。
// 由 enemyAnimController.client.ts 的單一 PreSimulation 管線呼叫，不另開 RunService 連線。
import type { BowPlan } from "./archerPose";
import type { BowVisualState } from "./enemySkillPose";

const Workspace = game.GetService("Workspace");
const GuiService = game.GetService("GuiService");

const COLORS = {
	bowString: Color3.fromRGB(245, 238, 214),
	shaft: Color3.fromRGB(196, 154, 92),
	head: Color3.fromRGB(214, 218, 224),
	fletch: Color3.fromRGB(238, 202, 64),
	glow: Color3.fromRGB(255, 192, 78),
	windOuter: Color3.fromRGB(210, 245, 255),
	windInner: Color3.fromRGB(255, 232, 168),
};

const TWANG_DURATION = 0.16;
const FULL_DRAW_GLOW_THRESHOLD = 0.78;
const WIND_SEGS_PER_RING = 4;

interface BowVisualRig {
	root: BasePart;
	bowString: BasePart;
	bowGrip: BasePart;
	gripWeld?: Weld;
	gripHand?: BasePart;
	origC0?: CFrame;
	origC1?: CFrame;
	rightHand?: BasePart;
	container: Model;
	upperStr: Part;
	lowerStr: Part;
	shaft: Part;
	head: Part;
	fletchA: Part;
	fletchB: Part;
	glow: Part;
	windOuter: Part[];
	windInner: Part[];
	windVisible: boolean;
	arrowVisible: boolean;
	stringSplit: boolean;
	alignBlend: number;
}

let fxFolder: Folder | undefined;
const rigs = new Map<Model, BowVisualRig>();

function ensureFolder(): Folder {
	if (fxFolder && fxFolder.Parent) return fxFolder;
	const existing = Workspace.FindFirstChild("ArcherBowVisualFx");
	if (existing && existing.IsA("Folder")) {
		fxFolder = existing;
		return existing;
	}
	const f = new Instance("Folder");
	f.Name = "ArcherBowVisualFx";
	f.Parent = Workspace;
	fxFolder = f;
	return f;
}

function makeVisualPart(name: string, parent: Instance, color: Color3, material: Enum.Material): Part {
	const p = new Instance("Part");
	p.Name = name;
	p.Anchored = true;
	p.CanCollide = false;
	p.CanQuery = false;
	p.CanTouch = false;
	p.CastShadow = false;
	p.Color = color;
	p.Material = material;
	p.Transparency = 1;
	p.Size = new Vector3(0.08, 0.08, 0.08);
	p.Parent = parent;
	return p;
}

function findBowParts(model: Model): {
	root: BasePart;
	bowString: BasePart;
	bowGrip: BasePart;
	gripWeld?: Weld;
	gripHand?: BasePart;
	rightHand?: BasePart;
} | undefined {
	const root = model.FindFirstChild("HumanoidRootPart");
	const weapon = model.FindFirstChild("Weapon");
	if (!root?.IsA("BasePart") || !weapon) return undefined;
	const bowString = weapon.FindFirstChild("BowString", true);
	const bowGrip = weapon.FindFirstChild("BowGrip", true);
	if (!bowString?.IsA("BasePart") || !bowGrip?.IsA("BasePart")) return undefined;

	let gripWeld: Weld | undefined;
	let gripHand: BasePart | undefined;
	const w = bowGrip.FindFirstChild("WeaponGrip");
	if (w?.IsA("Weld") && w.Part0?.IsA("BasePart")) {
		gripWeld = w;
		gripHand = w.Part0;
	}

	let rightHand: BasePart | undefined;
	for (const name of ["RightHand", "Right Arm"]) {
		const p = model.FindFirstChild(name);
		if (p?.IsA("BasePart")) {
			rightHand = p;
			break;
		}
	}
	return { root, bowString, bowGrip, gripWeld, gripHand, rightHand };
}

function getOrCreateRig(model: Model): BowVisualRig | undefined {
	const existing = rigs.get(model);
	if (existing) {
		if (existing.root.Parent && existing.bowString.Parent && existing.bowGrip.Parent && existing.container.Parent) {
			return existing;
		}
		cleanupArcherBowVisual(model);
	}
	const parts = findBowParts(model);
	if (!parts) return undefined;

	const container = new Instance("Model");
	container.Name = "BowDrawFx";
	container.Parent = ensureFolder();

	const upperStr = makeVisualPart("BowStringUpper", container, COLORS.bowString, Enum.Material.SmoothPlastic);
	const lowerStr = makeVisualPart("BowStringLower", container, COLORS.bowString, Enum.Material.SmoothPlastic);
	const shaft = makeVisualPart("NockArrowShaft", container, COLORS.shaft, Enum.Material.Wood);
	const head = makeVisualPart("NockArrowHead", container, COLORS.head, Enum.Material.Metal);
	const fletchA = makeVisualPart("NockArrowFletchA", container, COLORS.fletch, Enum.Material.SmoothPlastic);
	const fletchB = makeVisualPart("NockArrowFletchB", container, COLORS.fletch, Enum.Material.SmoothPlastic);
	const glow = makeVisualPart("NockArrowGlow", container, COLORS.glow, Enum.Material.Neon);
	glow.Shape = Enum.PartType.Ball;

	const windOuter: Part[] = [];
	const windInner: Part[] = [];
	for (let i = 0; i < WIND_SEGS_PER_RING; i++) {
		windOuter.push(makeVisualPart(`WindGatherOuter_${i}`, container, COLORS.windOuter, Enum.Material.Neon));
		windInner.push(makeVisualPart(`WindGatherInner_${i}`, container, COLORS.windInner, Enum.Material.Neon));
	}

	const rig: BowVisualRig = {
		root: parts.root,
		bowString: parts.bowString,
		bowGrip: parts.bowGrip,
		gripWeld: parts.gripWeld,
		gripHand: parts.gripHand,
		origC0: parts.gripWeld ? parts.gripWeld.C0 : undefined,
		origC1: parts.gripWeld ? parts.gripWeld.C1 : undefined,
		rightHand: parts.rightHand,
		container,
		upperStr,
		lowerStr,
		shaft,
		head,
		fletchA,
		fletchB,
		glow,
		windOuter,
		windInner,
		windVisible: false,
		arrowVisible: false,
		stringSplit: false,
		alignBlend: 0,
	};
	rigs.set(model, rig);
	return rig;
}

function setArrowVisible(rig: BowVisualRig, visible: boolean): void {
	if (rig.arrowVisible === visible) return;
	rig.arrowVisible = visible;
	const tr = visible ? 0 : 1;
	rig.shaft.Transparency = tr;
	rig.head.Transparency = tr;
	rig.fletchA.Transparency = tr;
	rig.fletchB.Transparency = tr;
	if (!visible) rig.glow.Transparency = 1;
}

function setWindVisible(rig: BowVisualRig, visible: boolean): void {
	if (rig.windVisible === visible) return;
	rig.windVisible = visible;
	if (!visible) {
		for (const p of rig.windOuter) p.Transparency = 1;
		for (const p of rig.windInner) p.Transparency = 1;
	}
}

/** 滿弓尾段在弓前／箭尖周圍呈現 2 道極細半透明聚氣微風環（向箭尖收束並柔順淡出）。 */
function updateWindGatherRings(
	rig: BowVisualRig,
	centerCf: CFrame,
	windGather: number,
	now: number,
	s: number,
): void {
	if (windGather <= 0.01 || GuiService.ReducedMotionEnabled) {
		setWindVisible(rig, false);
		return;
	}
	setWindVisible(rig, true);
	const fade = math.sin(math.clamp(windGather, 0, 1) * math.pi);
	const outerRadius = (1.35 - 0.72 * windGather) * s;
	const innerRadius = (0.95 - 0.56 * windGather) * s;
	const outerTr = math.clamp(0.88 - 0.48 * fade, 0.32, 0.96);
	const innerTr = math.clamp(0.84 - 0.52 * fade, 0.26, 0.96);
	const spinOuter = now * 7.5;
	const spinInner = -now * 10.5;
	const step = (math.pi * 2) / WIND_SEGS_PER_RING;

	for (let i = 0; i < WIND_SEGS_PER_RING; i++) {
		const a0 = spinOuter + i * step;
		const segLenO = math.max(0.18 * s, outerRadius * 1.08);
		const pO = rig.windOuter[i];
		pO.Size = new Vector3(segLenO, 0.045 * s, 0.045 * s);
		pO.CFrame = centerCf
			.mul(new CFrame(0, 0, -0.35 * s * (1 - windGather)))
			.mul(CFrame.Angles(0, 0, a0))
			.mul(new CFrame(0, outerRadius, 0));
		pO.Transparency = outerTr;

		const a1 = spinInner + i * step + 0.4;
		const segLenI = math.max(0.14 * s, innerRadius * 1.02);
		const pI = rig.windInner[i];
		pI.Size = new Vector3(segLenI, 0.038 * s, 0.038 * s);
		pI.CFrame = centerCf
			.mul(new CFrame(0, 0, -0.18 * s * (1 - windGather)))
			.mul(CFrame.Angles(0, 0, a1))
			.mul(new CFrame(0, innerRadius, 0));
		pI.Transparency = innerTr;
	}
}

function setStringSplit(rig: BowVisualRig, split: boolean): void {
	if (rig.stringSplit === split) return;
	rig.stringSplit = split;
	if (rig.bowString.Parent) {
		rig.bowString.LocalTransparencyModifier = split ? 1 : 0;
	}
	const tr = split ? 0 : 1;
	rig.upperStr.Transparency = tr;
	rig.lowerStr.Transparency = tr;
}

function placeSegment(part: Part, a: Vector3, b: Vector3, thickness: number): void {
	const delta = b.sub(a);
	const len = math.max(0.05, delta.Magnitude);
	const dir = delta.Magnitude > 0.001 ? delta.Unit : Vector3.zAxis;
	const up = math.abs(dir.Y) > 0.98 ? Vector3.xAxis : Vector3.yAxis;
	part.Size = new Vector3(thickness, thickness, len);
	part.CFrame = CFrame.lookAt(a.add(b).mul(0.5), b, up);
}

/** 計算角色水平正前方攻擊方向（與實際射出箭矢方向一致）。 */
function resolveAimDir(root: BasePart): Vector3 {
	const lv = root.CFrame.LookVector;
	const flat = new Vector3(lv.X, 0, lv.Z);
	return flat.Magnitude > 0.01 ? flat.Unit : new Vector3(0, 0, -1);
}

/**
 * 將弓身整體透過 WeaponGrip.C0 對齊攻擊正前方（弓背朝前、弓弦朝射手），
 * 並支援抽箭起手腰際翻弓（bowRoll）與放箭瞬間殘心點頭＋阻尼微震（bowNodPitch）。
 */
function applyBowAlignment(
	rig: BowVisualRig,
	aimDir: Vector3,
	targetWeight: number,
	dt: number,
	s: number,
	bowRoll = 0,
	bowNodPitch = 0,
	plan?: BowPlan,
): CFrame {
	const smoothAlpha = 1 - math.exp(-math.clamp(dt, 0, 0.1) * 16);
	rig.alignBlend = rig.alignBlend + (math.clamp(targetWeight, 0, 1) - rig.alignBlend) * smoothAlpha;
	if (rig.alignBlend < 0.003) rig.alignBlend = 0;

	if (!rig.gripWeld || !rig.gripWeld.Parent || !rig.gripHand || !rig.gripHand.Parent || !rig.origC0 || !rig.origC1) {
		return rig.bowGrip.CFrame;
	}

	if (rig.alignBlend <= 0) {
		rig.gripWeld.C0 = rig.origC0;
		return rig.bowGrip.CFrame;
	}

	if (plan) {
		// 弓握在掌心、方向照算好的走；不讀手的現在位置，因為那是上一格的。
		const palm = rig.gripHand.FindFirstChild("LeftGripAttachment");
		const nod = CFrame.Angles(-bowNodPitch, 0, 0);
		const turn = CFrame.fromMatrix(Vector3.zero, plan.face.Cross(plan.up), plan.up, plan.face.mul(-1)).mul(nod);
		const planned = new CFrame(palm?.IsA("Attachment") ? palm.Position : Vector3.zero).mul(plan.hand.Rotation.Inverse()).mul(turn).mul(rig.origC1);
		rig.gripWeld.C0 = rig.origC0.Lerp(planned, rig.alignBlend);
		return rig.root.CFrame.mul(new CFrame(plan.grip)).mul(turn);
	}

	const gripPos = rig.gripHand.Position.add(aimDir.mul(0.22 * s));
	const desiredGripCf = CFrame.lookAt(gripPos, gripPos.add(aimDir), Vector3.yAxis)
		.mul(CFrame.Angles(0, 0, -bowRoll))
		.mul(CFrame.Angles(-bowNodPitch, 0, 0));
	const targetC0 = rig.gripHand.CFrame.Inverse().mul(desiredGripCf).mul(rig.origC1);
	rig.gripWeld.C0 = rig.origC0.Lerp(targetC0, rig.alignBlend);
	return rig.gripHand.CFrame.mul(rig.gripWeld.C0).mul(rig.origC1.Inverse());
}

/**
 * 依目前的拉弓與警戒狀態更新弓身對齊、V 字拉弦、搭弦箭矢、箭尖蓄力光暈與放箭弦震。
 * alignWeight：0 = 待機自然垂放，1 = 警戒／拉弓正對攻擊方向。
 */
export function updateArcherBowVisual(
	model: Model,
	state: BowVisualState | undefined,
	now: number,
	dt = 0.016,
	alignWeight = 0,
	plan?: BowPlan,
): void {
	const effectiveAlign = state ? 1 : alignWeight;
	if (!state && effectiveAlign <= 0.003) {
		if (rigs.has(model)) cleanupArcherBowVisual(model);
		return;
	}

	const rig = getOrCreateRig(model);
	if (!rig) return;

	const s = math.max(model.GetScale(), 0.1);
	const aimDir = resolveAimDir(rig.root);
	let bowVib = 0;
	if (state && state.phase === "recover" && state.recoverSec < TWANG_DURATION && !GuiService.ReducedMotionEnabled) {
		const vt = state.recoverSec / TWANG_DURATION;
		bowVib = math.sin(vt * math.pi * 5) * math.exp(-vt * 4.5) * 0.055;
	}
	const gripCf = applyBowAlignment(
		rig,
		aimDir,
		effectiveAlign,
		dt,
		s,
		state?.bowRoll ?? 0,
		(plan ? 0 : state?.bowNodPitch ?? 0) + bowVib,
		plan,
	);

	if (!state) {
		setArrowVisible(rig, false);
		setStringSplit(rig, false);
		setWindVisible(rig, false);
		return;
	}

	// 用對齊後的 gripCf 推算本幀弓弦上下端點與中點（弓弦在 BowGrip 局部空間為 (0, ±halfLen, 0.42*s)），
	// 避免在 Physics 解算前讀到上一幀的 BowString.CFrame 產生延遲偏移。
	const halfLen = rig.bowString.Size.Y * 0.5;
	const stringOffsetZ = 0.42 * s;
	const topTip = gripCf.PointToWorldSpace(new Vector3(0, halfLen, stringOffsetZ));
	const botTip = gripCf.PointToWorldSpace(new Vector3(0, -halfLen, stringOffsetZ));
	const midTip = gripCf.PointToWorldSpace(new Vector3(0, 0, stringOffsetZ));
	const bowBackDir = aimDir.mul(-1);
	const rightVec = gripCf.RightVector;
	const strThick = 0.09 * s;

	if (state.phase === "recover") {
		setArrowVisible(rig, false);
		setWindVisible(rig, false);
		if (state.recoverSec < TWANG_DURATION) {
			const twangT = state.recoverSec / TWANG_DURATION;
			const osc = math.sin(twangT * math.pi * 3.5) * math.exp(-twangT * 4.5) * 0.32 * s;
			const nockPos = midTip.add(bowBackDir.mul(osc));
			setStringSplit(rig, true);
			placeSegment(rig.upperStr, topTip, nockPos, strThick);
			placeSegment(rig.lowerStr, botTip, nockPos, strThick);
		} else {
			setStringSplit(rig, false);
		}
		return;
	}

	// windup 階段：V 字拉弦點嚴格沿 -aimDir（正後方）拉開，絕不偏離攻擊線。
	const draw = math.clamp(state.draw, 0, 1);
	const shouldSplit = draw > 0.02;
	const idealPull = 1.62 * s * draw;
	// 弦拉到右手實際捏住的地方。
	const nockPos = plan ? rig.root.CFrame.PointToWorldSpace(plan.nock) : midTip.add(bowBackDir.mul(idealPull));

	if (shouldSplit) {
		setStringSplit(rig, true);
		placeSegment(rig.upperStr, topTip, nockPos, strThick);
		placeSegment(rig.lowerStr, botTip, nockPos, strThick);
	} else {
		setStringSplit(rig, false);
	}

	if (state.nocked) {
		setArrowVisible(rig, true);
		// 箭矢嚴格沿著攻擊方向 aimDir 筆直向前，箭尾落在 V 字拉弦點，箭身貼靠弓握把內側（+rightVec * 0.14*s）。
		const arrowStart = nockPos.add(rightVec.mul(0.14 * s));
		const shaftLen = 2.55 * s;
		const shaftCenter = arrowStart.add(aimDir.mul(shaftLen * 0.5));
		const shaftCf = CFrame.lookAt(shaftCenter, shaftCenter.add(aimDir), Vector3.yAxis);

		rig.shaft.Size = new Vector3(0.14 * s, 0.14 * s, shaftLen);
		rig.shaft.CFrame = shaftCf;

		rig.head.Size = new Vector3(0.32 * s, 0.32 * s, 0.58 * s);
		rig.head.CFrame = shaftCf.mul(new CFrame(0, 0, -1.5 * s));

		rig.fletchA.Size = new Vector3(0.06 * s, 0.42 * s, 0.56 * s);
		rig.fletchA.CFrame = shaftCf.mul(new CFrame(0, 0, 1.0 * s));

		rig.fletchB.Size = new Vector3(0.06 * s, 0.42 * s, 0.56 * s);
		rig.fletchB.CFrame = shaftCf.mul(new CFrame(0, 0, 1.0 * s)).mul(CFrame.Angles(0, 0, math.pi * 0.5));

		if (draw >= FULL_DRAW_GLOW_THRESHOLD) {
			const pulse = 0.5 + 0.5 * math.sin(now * 26);
			const glowSize = (0.42 + 0.16 * pulse) * s;
			rig.glow.Size = new Vector3(glowSize, glowSize, glowSize);
			rig.glow.CFrame = shaftCf.mul(new CFrame(0, 0, -1.58 * s));
			rig.glow.Transparency = 0.38 - 0.16 * pulse;
		} else {
			rig.glow.Transparency = 1;
		}
		updateWindGatherRings(rig, shaftCf.mul(new CFrame(0, 0, -1.2 * s)), state.windGather ?? 0, now, s);
	} else {
		setArrowVisible(rig, false);
		setWindVisible(rig, false);
	}
}

/** 清理單一弓兵的動態拉弦、搭箭模型並還原 BowString 顯示與 WeaponGrip.C0。 */
export function cleanupArcherBowVisual(model: Model): void {
	const rig = rigs.get(model);
	if (!rig) return;
	rigs.delete(model);
	if (rig.bowString.Parent) {
		rig.bowString.LocalTransparencyModifier = 0;
	}
	if (rig.gripWeld && rig.gripWeld.Parent && rig.origC0) {
		rig.gripWeld.C0 = rig.origC0;
	}
	if (rig.container.Parent) {
		rig.container.Destroy();
	}
}

/** 批次清理所有弓兵動態拉弦（進出副本切換或控制器重置時使用）。 */
export function cleanupAllArcherBowVisuals(): void {
	const models: Model[] = [];
	for (const [m] of rigs) models.push(m);
	for (const m of models) cleanupArcherBowVisual(m);
}
