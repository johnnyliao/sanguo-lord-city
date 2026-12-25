// 伺服器：星紋之門（傳送陣懸浮符文石環＋中央深紫星空底盤＋兩層反向慢轉星紋光環）。
// 立在傳送陣背向主城的外側邊緣，不擋玩家站位或走道，全件 Anchored=true、無碰撞無查詢無陰影。
// 只掛在野外傳送陣：市集傳送陣外側緊鄰異變祭壇（MutationAltar），不可在那裡立門（見 teleportService.buildPad）。
// 主城四象限重排後異變祭壇已移到西側，但市集傳送陣仍維持不掛星紋之門。
import { GROUND_Y } from "shared/mapLayout";
import { CITY_PROPS_GROUP } from "./collisionGroups";

const CollectionService = game.GetService("CollectionService");

export const STAR_GATE_TAG = "StarGatePortal";

const SPARKLE_TEXTURE = "rbxasset://textures/particles/sparkles_main.dds";
const STONE_DARK = Color3.fromRGB(52, 48, 66);
const STONE_TRIM = Color3.fromRGB(68, 62, 86);
const RUNE_PURPLE = Color3.fromRGB(198, 156, 255);
const RUNE_WHITE = Color3.fromRGB(238, 228, 255);
const VOID_DEEP = Color3.fromRGB(24, 12, 48);
const VOID_CORE = Color3.fromRGB(108, 68, 204);
const RING_OUTER_COLOR = Color3.fromRGB(186, 132, 255);
const RING_INNER_COLOR = Color3.fromRGB(224, 212, 255);

function gatePart(
	parent: Instance,
	name: string,
	shape: Enum.PartType,
	size: Vector3,
	cf: CFrame,
	color: Color3,
	material: Enum.Material,
	trans: number,
): Part {
	const p = new Instance("Part");
	p.Name = name;
	p.Shape = shape;
	p.Anchored = true;
	p.CanCollide = false;
	p.CanQuery = false;
	p.CanTouch = false;
	p.CastShadow = false;
	p.Size = size;
	p.CFrame = cf;
	p.Color = color;
	p.Material = material;
	p.Transparency = trans;
	p.TopSurface = Enum.SurfaceType.Smooth;
	p.BottomSurface = Enum.SurfaceType.Smooth;
	p.CollisionGroup = CITY_PROPS_GROUP;
	p.Parent = parent;
	return p;
}

function buildStarRing(
	parent: Folder,
	prefix: string,
	origin: CFrame,
	radius: number,
	count: number,
	thickness: number,
	zOffset: number,
	color: Color3,
	trans: number,
): void {
	const arc = ((math.pi * 2 * radius) / count) * 0.86;
	for (let i = 0; i < count; i++) {
		const a = (i * math.pi * 2) / count;
		const localCF = new CFrame(math.cos(a) * radius, math.sin(a) * radius, zOffset).mul(CFrame.Angles(0, 0, a));
		const seg = gatePart(
			parent,
			`${prefix}${i + 1}`,
			Enum.PartType.Block,
			new Vector3(thickness, arc, thickness),
			origin.mul(localCF),
			color,
			Enum.Material.Neon,
			trans,
		);
		seg.SetAttribute("RingAngle", a);
		seg.SetAttribute("RingRadius", radius);
		seg.SetAttribute("RingZ", zOffset);
	}
}

/** 在既有傳送陣 Model 的後方邊緣掛上一座懸浮星紋之門（若已存在則略過，不改動既有圓盤與 Prompt）。 */
export function attachStarGate(padModel: Model, padPos: Vector3, padRadius: number, isMarket: boolean): void {
	if (padModel.FindFirstChild("StarGate") !== undefined) return;

	const flatOut = new Vector3(padPos.X, 0, padPos.Z);
	const outward = flatOut.Magnitude > 0.01 ? flatOut.Unit : new Vector3(0, 0, 1);

	const gateR = isMarket ? 6.2 : 4.5;
	const backOffset = padRadius + (isMarket ? 1.55 : 1.2);
	const centerY = GROUND_Y + gateR + (isMarket ? 1.35 : 1.1);
	const centerPos = new Vector3(padPos.X + outward.X * backOffset, centerY, padPos.Z + outward.Z * backOffset);
	// 門面朝向傳送陣圓盤中心（主城／進場側）
	const origin = CFrame.lookAt(centerPos, new Vector3(padPos.X, centerY, padPos.Z));

	const gate = new Instance("Model");
	gate.Name = "StarGate";
	gate.SetAttribute("GateOrigin", origin);
	gate.SetAttribute("GateRadius", gateR);
	gate.Parent = padModel;

	// 1. 靜態石環與中央星空底盤（由客戶端帶微幅呼吸浮動）
	const staticFolder = new Instance("Folder");
	staticFolder.Name = "StaticParts";
	staticFolder.Parent = gate;

	const stoneCount = isMarket ? 18 : 16;
	const arcLen = ((math.pi * 2 * gateR) / stoneCount) * 0.88;
	const stoneW = isMarket ? 1.15 : 0.9;
	const stoneD = isMarket ? 1.25 : 0.95;

	for (let i = 0; i < stoneCount; i++) {
		const a = (i * math.pi * 2) / stoneCount;
		const localStone = new CFrame(math.cos(a) * gateR, math.sin(a) * gateR, 0).mul(CFrame.Angles(0, 0, a));
		const isAccent = i % 2 === 0;
		gatePart(
			staticFolder,
			`Stone${i + 1}`,
			Enum.PartType.Block,
			new Vector3(stoneW, arcLen, stoneD),
			origin.mul(localStone),
			isAccent ? STONE_DARK : STONE_TRIM,
			Enum.Material.Slate,
			0,
		);

		// 內側＋正面發光符文細條紋（淺紫／白交錯）
		const runeColor = isAccent ? RUNE_PURPLE : RUNE_WHITE;
		const innerOffset = new CFrame(-stoneW * 0.52, 0, 0);
		gatePart(
			staticFolder,
			`RuneIn${i + 1}`,
			Enum.PartType.Block,
			new Vector3(0.14, arcLen * 0.62, stoneD * 0.44),
			origin.mul(localStone).mul(innerOffset),
			runeColor,
			Enum.Material.Neon,
			0.08,
		);
		const faceOffset = new CFrame(0, 0, -stoneD * 0.52);
		gatePart(
			staticFolder,
			`RuneFace${i + 1}`,
			Enum.PartType.Block,
			new Vector3(stoneW * 0.24, arcLen * 0.52, 0.12),
			origin.mul(localStone).mul(faceOffset),
			runeColor,
			Enum.Material.Neon,
			0.12,
		);
	}

	// 中央深紫星空底盤（Cylinder 的軸是 X，繞 Y 轉 90 度對齊門面 Z 軸）
	const discD = gateR * 1.66;
	const voidDisc = gatePart(
		staticFolder,
		"VoidDisc",
		Enum.PartType.Cylinder,
		new Vector3(0.18, discD, discD),
		origin.mul(CFrame.Angles(0, math.pi / 2, 0)),
		VOID_DEEP,
		Enum.Material.Neon,
		0.24,
	);

	const coreD = gateR * 0.92;
	gatePart(
		staticFolder,
		"VoidCore",
		Enum.PartType.Cylinder,
		new Vector3(0.24, coreD, coreD),
		origin.mul(CFrame.Angles(0, math.pi / 2, 0)),
		VOID_CORE,
		Enum.Material.Neon,
		0.58,
	);

	// 少量星點粒子
	const dust = new Instance("ParticleEmitter");
	dust.Name = "StarDust";
	dust.Texture = SPARKLE_TEXTURE;
	dust.Color = new ColorSequence([
		new ColorSequenceKeypoint(0, RUNE_WHITE),
		new ColorSequenceKeypoint(0.55, RUNE_PURPLE),
		new ColorSequenceKeypoint(1, VOID_CORE),
	]);
	dust.Size = new NumberSequence([
		new NumberSequenceKeypoint(0, 0.22),
		new NumberSequenceKeypoint(0.6, 0.3),
		new NumberSequenceKeypoint(1, 0),
	]);
	dust.Transparency = new NumberSequence([
		new NumberSequenceKeypoint(0, 0.15),
		new NumberSequenceKeypoint(1, 1),
	]);
	dust.LightEmission = 1;
	dust.Rate = isMarket ? 8 : 5;
	dust.Lifetime = new NumberRange(1.5, 2.6);
	dust.Speed = new NumberRange(0.5, 1.5);
	dust.SpreadAngle = new Vector2(180, 180);
	dust.Parent = voidDisc;

	// 2. 兩層反向慢轉星紋光環（客戶端驅動旋轉）
	const outerRing = new Instance("Folder");
	outerRing.Name = "OuterStarRing";
	outerRing.Parent = gate;
	buildStarRing(outerRing, "OuterSeg_", origin, gateR * 0.78, 12, isMarket ? 0.16 : 0.13, -0.22, RING_OUTER_COLOR, 0.12);

	const innerRing = new Instance("Folder");
	innerRing.Name = "InnerStarRing";
	innerRing.Parent = gate;
	buildStarRing(innerRing, "InnerSeg_", origin, gateR * 0.54, 8, isMarket ? 0.14 : 0.11, -0.34, RING_INNER_COLOR, 0.14);

	CollectionService.AddTag(gate, STAR_GATE_TAG);
}
