// 客戶端：黃巾弓兵真實拉弦（動態 V 字雙段弦）＋搭弦箭矢＋滿弓箭尖蓄力亮光＋放箭弦震回彈。
// 由 enemyAnimController.client.ts 的單一 PreSimulation 管線呼叫，不另開 RunService 連線。
import type { BowVisualState } from "./enemySkillPose";

const Workspace = game.GetService("Workspace");

const COLORS = {
	bowString: Color3.fromRGB(245, 238, 214),
	shaft: Color3.fromRGB(196, 154, 92),
	head: Color3.fromRGB(214, 218, 224),
	fletch: Color3.fromRGB(238, 202, 64),
	glow: Color3.fromRGB(255, 192, 78),
};

const TWANG_DURATION = 0.16;
const FULL_DRAW_GLOW_THRESHOLD = 0.78;

interface BowVisualRig {
	bowString: BasePart;
	bowGrip: BasePart;
	rightHand?: BasePart;
	container: Model;
	upperStr: Part;
	lowerStr: Part;
	shaft: Part;
	head: Part;
	fletchA: Part;
	fletchB: Part;
	glow: Part;
	arrowVisible: boolean;
	stringSplit: boolean;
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

function findBowParts(model: Model): { bowString: BasePart; bowGrip: BasePart; rightHand?: BasePart } | undefined {
	const weapon = model.FindFirstChild("Weapon");
	if (!weapon) return undefined;
	const bowString = weapon.FindFirstChild("BowString", true);
	const bowGrip = weapon.FindFirstChild("BowGrip", true);
	if (!bowString?.IsA("BasePart") || !bowGrip?.IsA("BasePart")) return undefined;
	let rightHand: BasePart | undefined;
	for (const name of ["RightHand", "Right Arm"]) {
		const p = model.FindFirstChild(name);
		if (p?.IsA("BasePart")) {
			rightHand = p;
			break;
		}
	}
	return { bowString, bowGrip, rightHand };
}

function getOrCreateRig(model: Model): BowVisualRig | undefined {
	const existing = rigs.get(model);
	if (existing) {
		if (existing.bowString.Parent && existing.bowGrip.Parent && existing.container.Parent) {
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

	const rig: BowVisualRig = {
		bowString: parts.bowString,
		bowGrip: parts.bowGrip,
		rightHand: parts.rightHand,
		container,
		upperStr,
		lowerStr,
		shaft,
		head,
		fletchA,
		fletchB,
		glow,
		arrowVisible: false,
		stringSplit: false,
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

/** 依目前的拉弓狀態更新 V 字拉弦、搭弦箭矢、箭尖蓄力光暈與放箭弦震。 */
export function updateArcherBowVisual(model: Model, state: BowVisualState | undefined, now: number): void {
	if (!state) {
		if (rigs.has(model)) cleanupArcherBowVisual(model);
		return;
	}

	const rig = getOrCreateRig(model);
	if (!rig) return;

	const s = math.max(model.GetScale(), 0.1);
	const strCf = rig.bowString.CFrame;
	const halfLen = rig.bowString.Size.Y * 0.5;
	const topTip = strCf.PointToWorldSpace(new Vector3(0, halfLen, 0));
	const botTip = strCf.PointToWorldSpace(new Vector3(0, -halfLen, 0));
	const midTip = strCf.Position;
	// buildProceduralBow 中弓弦正面為 -Z（朝目標），+Z 為朝射手後方拉弦方向。
	const bowBackDir = strCf.LookVector.mul(-1);
	const strThick = 0.09 * s;

	if (state.phase === "recover") {
		setArrowVisible(rig, false);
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

	// windup 階段
	const draw = math.clamp(state.draw, 0, 1);
	const shouldSplit = draw > 0.02;

	// 計算拉弦點（結合理想弓軸向後拉距與右手實際位置，確保 V 字清晰俐落且貼合拉弓手勢）。
	const idealPull = 1.68 * s * draw;
	let nockPos = midTip.add(bowBackDir.mul(idealPull));
	if (shouldSplit && rig.rightHand && rig.rightHand.Parent) {
		const handRel = rig.rightHand.Position.sub(midTip);
		const alongBack = math.clamp(handRel.Dot(bowBackDir), 0.25 * s * draw, 2.05 * s);
		const lateral = handRel.sub(bowBackDir.mul(handRel.Dot(bowBackDir)));
		const latMag = lateral.Magnitude;
		const clampedLat = latMag > 0.32 * s ? lateral.Unit.mul(0.32 * s) : lateral;
		const handGuided = midTip.add(bowBackDir.mul(alongBack)).add(clampedLat.mul(0.45));
		nockPos = nockPos.Lerp(handGuided, 0.42);
	}

	if (shouldSplit) {
		setStringSplit(rig, true);
		placeSegment(rig.upperStr, topTip, nockPos, strThick);
		placeSegment(rig.lowerStr, botTip, nockPos, strThick);
	} else {
		setStringSplit(rig, false);
	}

	if (state.nocked) {
		setArrowVisible(rig, true);
		const gripPos = rig.bowGrip.Position.add(strCf.RightVector.mul(0.16 * s));
		const rawDir = gripPos.sub(nockPos);
		const arrowDir = rawDir.Magnitude > 0.05 ? rawDir.Unit : strCf.LookVector;
		const up = math.abs(arrowDir.Y) > 0.98 ? Vector3.xAxis : Vector3.yAxis;

		const shaftLen = 2.5 * s;
		const shaftCenter = nockPos.add(arrowDir.mul(shaftLen * 0.5));
		const shaftCf = CFrame.lookAt(shaftCenter, shaftCenter.add(arrowDir), up);

		rig.shaft.Size = new Vector3(0.14 * s, 0.14 * s, shaftLen);
		rig.shaft.CFrame = shaftCf;

		rig.head.Size = new Vector3(0.32 * s, 0.32 * s, 0.58 * s);
		rig.head.CFrame = shaftCf.mul(new CFrame(0, 0, -1.48 * s));

		rig.fletchA.Size = new Vector3(0.06 * s, 0.42 * s, 0.56 * s);
		rig.fletchA.CFrame = shaftCf.mul(new CFrame(0, 0, 0.98 * s));

		rig.fletchB.Size = new Vector3(0.06 * s, 0.42 * s, 0.56 * s);
		rig.fletchB.CFrame = shaftCf.mul(new CFrame(0, 0, 0.98 * s)).mul(CFrame.Angles(0, 0, math.pi * 0.5));

		if (draw >= FULL_DRAW_GLOW_THRESHOLD) {
			const pulse = 0.5 + 0.5 * math.sin(now * 26);
			const glowSize = (0.42 + 0.16 * pulse) * s;
			rig.glow.Size = new Vector3(glowSize, glowSize, glowSize);
			rig.glow.CFrame = shaftCf.mul(new CFrame(0, 0, -1.56 * s));
			rig.glow.Transparency = 0.38 - 0.16 * pulse;
		} else {
			rig.glow.Transparency = 1;
		}
	} else {
		setArrowVisible(rig, false);
	}
}

/** 敵人死亡、超距裁切、離開副本或移除時 100% 銷毀輔助件並還原原 BowString。 */
export function cleanupArcherBowVisual(model: Model): void {
	const rig = rigs.get(model);
	if (!rig) return;
	rigs.delete(model);
	if (rig.bowString.Parent) {
		rig.bowString.LocalTransparencyModifier = 0;
	}
	if (rig.container.Parent) {
		rig.container.Destroy();
	}
}

export function cleanupAllArcherBowVisuals(): void {
	const models: Model[] = [];
	for (const [m] of rigs) models.push(m);
	for (const m of models) cleanupArcherBowVisual(m);
}
