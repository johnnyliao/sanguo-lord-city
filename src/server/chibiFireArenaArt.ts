// 赤壁火攻副本場地美術：深夜赤壁連船甲板／木棧道＋船舷圍欄＋赤壁火盆＋吳國紅金戰旗＋帥台＋外圍暗江火船。
// 座標皆相對場地中心（地板頂面 y = 0）；貼地裝飾與外圍景觀全無碰撞無查詢無陰影，手機端零件精簡且不擋俯視鏡頭。
import type { DungeonDef } from "shared/dungeons";

const DECK_PLANK = Color3.fromRGB(68, 46, 30);
const DECK_SEAM = Color3.fromRGB(44, 30, 20);
const HULL_CHAR = Color3.fromRGB(48, 32, 24);
const RAIL_WOOD = Color3.fromRGB(84, 54, 34);
const IRON = Color3.fromRGB(42, 38, 38);
const WU_CRIMSON = Color3.fromRGB(178, 34, 28);
const WU_GOLD = Color3.fromRGB(238, 184, 62);
const EMBER_CORE = Color3.fromRGB(255, 118, 36);
const FIRE_LIGHT = Color3.fromRGB(255, 134, 58);
const RIVER_NIGHT = Color3.fromRGB(16, 26, 44);
const FLAT_Y = 0.02;

interface PartOpts {
	collide?: boolean;
	transparency?: number;
	cylinder?: boolean;
}

function makePart(
	parent: Instance,
	name: string,
	size: Vector3,
	cf: CFrame,
	color: Color3,
	material: Enum.Material,
	opts: PartOpts = {},
): Part {
	const p = new Instance("Part");
	p.Name = name;
	p.Anchored = true;
	const solid = opts.collide === true;
	p.CanCollide = solid;
	p.CanQuery = solid;
	p.CanTouch = false;
	p.CastShadow = solid;
	p.Size = size;
	p.CFrame = cf;
	p.Color = color;
	p.Material = material;
	p.Transparency = opts.transparency ?? 0;
	if (opts.cylinder === true) p.Shape = Enum.PartType.Cylinder;
	p.TopSurface = Enum.SurfaceType.Smooth;
	p.BottomSurface = Enum.SurfaceType.Smooth;
	p.Parent = parent;
	return p;
}

function disc(
	parent: Instance,
	name: string,
	diameter: number,
	thickness: number,
	at: Vector3,
	color: Color3,
	material: Enum.Material,
	transparency = 0,
): Part {
	return makePart(
		parent,
		name,
		new Vector3(thickness, diameter, diameter),
		new CFrame(at).mul(CFrame.Angles(0, 0, math.pi / 2)),
		color,
		material,
		{ transparency, cylinder: true },
	);
}

function column(
	parent: Instance,
	name: string,
	diameter: number,
	height: number,
	cf: CFrame,
	color: Color3,
	material: Enum.Material,
	collide: boolean,
): Part {
	return makePart(
		parent,
		name,
		new Vector3(height, diameter, diameter),
		cf.mul(CFrame.Angles(0, 0, math.pi / 2)),
		color,
		material,
		{ collide, cylinder: true },
	);
}

/** 以場地中心為原點、朝向中心的座標（0 = +Z 進場側，180 = -Z 周瑜帥台側）。 */
function polar(r: number, deg: number, y: number): CFrame {
	const a = math.rad(deg);
	const pos = new Vector3(math.sin(a) * r, y, math.cos(a) * r);
	return CFrame.lookAt(pos, new Vector3(0, y, 0));
}

function bannerGlyph(cloth: Part, glyph: string): void {
	for (const face of [Enum.NormalId.Front, Enum.NormalId.Back]) {
		const gui = new Instance("SurfaceGui");
		gui.Face = face;
		gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
		gui.PixelsPerStud = 24;
		gui.LightInfluence = 0.35;
		gui.Parent = cloth;
		const lbl = new Instance("TextLabel");
		lbl.Size = UDim2.fromScale(1, 0.72);
		lbl.Position = UDim2.fromScale(0, 0.14);
		lbl.BackgroundTransparency = 1;
		lbl.Text = glyph;
		lbl.TextColor3 = WU_GOLD;
		lbl.TextStrokeTransparency = 0.35;
		lbl.TextScaled = true;
		lbl.Font = Enum.Font.GothamBold;
		lbl.Parent = gui;
	}
}

/** 貼地連船木甲板縫線、橫樑鐵帶與中央江東火陣徽記。 */
function buildShipDeck(art: Model, radius: number): void {
	const octSpan = (offset: number) => 2 * math.min(radius - 1.2, radius * math.sqrt(2) - math.abs(offset) - 1.4);
	for (const x of [-24, -14, -5, 5, 14, 24]) {
		makePart(art, "DeckSeam", new Vector3(0.45, 0.03, octSpan(x)), new CFrame(x, FLAT_Y, 0), DECK_SEAM, Enum.Material.WoodPlanks);
	}
	for (const z of [-18, 0, 18]) {
		const beamLen = octSpan(z);
		makePart(art, "DeckBeam", new Vector3(beamLen, 0.035, 1.3), new CFrame(0, FLAT_Y + 0.006, z), HULL_CHAR, Enum.Material.Wood);
		makePart(art, "DeckIronBand", new Vector3(beamLen, 0.04, 0.28), new CFrame(0, FLAT_Y + 0.01, z), IRON, Enum.Material.Metal);
	}
	disc(art, "ChibiEmblemOuter", 12, 0.03, new Vector3(0, FLAT_Y + 0.012, 0), WU_CRIMSON, Enum.Material.SmoothPlastic, 0.22);
	disc(art, "ChibiEmblemRim", 9.6, 0.032, new Vector3(0, FLAT_Y + 0.016, 0), DECK_PLANK, Enum.Material.WoodPlanks, 0.05);
	disc(art, "ChibiEmblemGold", 6.2, 0.035, new Vector3(0, FLAT_Y + 0.02, 0), WU_GOLD, Enum.Material.SmoothPlastic, 0.28);
	disc(art, "ChibiEmblemCore", 3.0, 0.038, new Vector3(0, FLAT_Y + 0.024, 0), EMBER_CORE, Enum.Material.Neon, 0.55);
}

/** 船舷木圍欄與繫纜木樁（貼緊八角牆緣，低矮不擋俯視鏡頭）。 */
function buildGunwale(art: Model, radius: number): void {
	const sideLen = 2 * radius * math.tan(math.pi / 8) - 1.2;
	const railR = radius - 0.85;
	for (let i = 0; i < 8; i++) {
		const deg = i * 45;
		const cf = polar(railR, deg, 0);
		makePart(art, "GunwaleRail", new Vector3(sideLen, 0.55, 0.55), cf.mul(new CFrame(0, 2.7, 0)), RAIL_WOOD, Enum.Material.Wood);
		const postCf = polar(railR, deg + 22.5, 0);
		makePart(art, "GunwaleBollard", new Vector3(1.1, 3.4, 1.1), postCf.mul(new CFrame(0, 1.7, 0)), HULL_CHAR, Enum.Material.Wood);
	}
}

/** 赤壁鐵火盆（含火焰、無陰影暖紅點光與低開銷火星）。 */
function buildBrazier(art: Model, cf: CFrame, tall: boolean): void {
	const pedH = tall ? 4.0 : 2.3;
	makePart(art, "FireBrazierBase", new Vector3(1.7, pedH, 1.7), cf.mul(new CFrame(0, pedH / 2, 0)), IRON, Enum.Material.Metal, { collide: true });
	const bowl = column(art, "FireBrazierBowl", 3.0, 0.95, cf.mul(new CFrame(0, pedH + 0.45, 0)), IRON, Enum.Material.Metal, false);
	const core = column(art, "FireBrazierCore", 2.3, 0.3, cf.mul(new CFrame(0, pedH + 0.98, 0)), EMBER_CORE, Enum.Material.Neon, false);
	const fire = new Instance("Fire");
	fire.Size = tall ? 7.5 : 5.5;
	fire.Heat = 9;
	fire.Color = Color3.fromRGB(255, 118, 36);
	fire.SecondaryColor = Color3.fromRGB(184, 34, 18);
	fire.Parent = core;
	const light = new Instance("PointLight");
	light.Color = FIRE_LIGHT;
	light.Range = tall ? 38 : 34;
	light.Brightness = tall ? 1.85 : 1.55;
	light.Shadows = false;
	light.Parent = bowl;
	const ember = new Instance("ParticleEmitter");
	ember.Texture = "rbxasset://textures/particles/sparkles_main.dds";
	ember.Color = new ColorSequence(Color3.fromRGB(255, 148, 56), Color3.fromRGB(210, 48, 22));
	ember.Size = new NumberSequence(0.24, 0.05);
	ember.Transparency = new NumberSequence(0.2, 1);
	ember.Lifetime = new NumberRange(1.0, 1.9);
	ember.Rate = 5;
	ember.Speed = new NumberRange(2.2, 4.4);
	ember.SpreadAngle = new Vector2(20, 20);
	ember.Acceleration = new Vector3(0, 1.6, 0);
	ember.LightEmission = 0.85;
	ember.Parent = core;
}

/** 吳國紅金戰旗。 */
function buildWuBanner(art: Model, cf: CFrame): void {
	column(art, "WuBannerPole", 0.42, 12.5, cf.mul(new CFrame(0, 6.25, 0)), HULL_CHAR, Enum.Material.Wood, false);
	makePart(art, "WuBannerBar", new Vector3(3.4, 0.28, 0.28), cf.mul(new CFrame(0, 11.4, -0.35)), WU_GOLD, Enum.Material.Metal);
	const cloth = makePart(art, "WuBannerCloth", new Vector3(2.9, 6.8, 0.16), cf.mul(new CFrame(0, 7.9, -0.35)), WU_CRIMSON, Enum.Material.Fabric);
	makePart(art, "WuBannerTrim", new Vector3(3.05, 0.35, 0.2), cf.mul(new CFrame(0, 4.6, -0.35)), WU_GOLD, Enum.Material.SmoothPlastic);
	bannerGlyph(cloth, "吳");
}

/** -Z 端周瑜赤壁帥台。 */
function buildCommanderDais(art: Model, radius: number): void {
	const z = -(radius - 3.8);
	const cf = new CFrame(0, 0, z);
	makePart(art, "DaisCarpet", new Vector3(16, 0.04, 5.2), new CFrame(0, FLAT_Y + 0.015, z + 3.2), WU_CRIMSON, Enum.Material.Fabric);
	for (const side of [-1, 1]) {
		column(art, "DaisPillar", 1.1, 13.5, cf.mul(new CFrame(side * 5.8, 6.75, 0)), WU_CRIMSON, Enum.Material.Wood, false);
		buildBrazier(art, cf.mul(new CFrame(side * 8.4, 0, 2.2)), true);
	}
	makePart(art, "DaisBeam", new Vector3(14.5, 1.3, 1.4), cf.mul(new CFrame(0, 13.2, 0)), HULL_CHAR, Enum.Material.Wood);
	makePart(art, "DaisGoldCrest", new Vector3(12.2, 0.45, 1.55), cf.mul(new CFrame(0, 13.9, 0)), WU_GOLD, Enum.Material.Metal);
	const grandFlag = makePart(art, "DaisGrandBanner", new Vector3(5.6, 8.2, 0.2), cf.mul(new CFrame(0, 8.6, 0.35)), WU_CRIMSON, Enum.Material.Fabric);
	bannerGlyph(grandFlag, "吳");
}

/** 外圍深夜暗江水與遠景火船火光氛圍（全無碰撞無陰影）。 */
function buildNightRiverAndFireShips(art: Model, radius: number): void {
	makePart(art, "YangtzeNightRiver", new Vector3(260, 0.6, 260), new CFrame(0, -5.2, 0), RIVER_NIGHT, Enum.Material.Glass, { transparency: 0.08 });
	const shipR = radius + 34;
	for (const deg of [40, 140, 220, 320]) {
		const cf = polar(shipR, deg, -4.2);
		makePart(art, "FireShipHull", new Vector3(7, 3.2, 18), cf, HULL_CHAR, Enum.Material.WoodPlanks);
		const sail = makePart(art, "FireShipSail", new Vector3(0.4, 11, 8), cf.mul(new CFrame(0, 7.2, 0)), WU_CRIMSON, Enum.Material.Fabric);
		const glow = makePart(art, "FireShipBlaze", new Vector3(4.5, 2.2, 10), cf.mul(new CFrame(0, 2.2, 0)), EMBER_CORE, Enum.Material.Neon, { transparency: 0.15 });
		const light = new Instance("PointLight");
		light.Color = FIRE_LIGHT;
		light.Range = 46;
		light.Brightness = 1.7;
		light.Shadows = false;
		light.Parent = glow;
		const fire = new Instance("Fire");
		fire.Size = 11;
		fire.Heat = 10;
		fire.Color = Color3.fromRGB(255, 112, 34);
		fire.SecondaryColor = Color3.fromRGB(168, 28, 16);
		fire.Parent = sail;
	}
}

/** 赤壁火攻場地主題建造器（註冊於 dungeonArenaArt.ts）。 */
export function buildChibiFireArena(model: Model, centre: Vector3, radius: number, _def?: DungeonDef): void {
	// 將基底地板與圍牆改為深夜赤壁深木甲板與焦黑船舷色調，不額外增加零件數。
	for (const child of model.GetChildren()) {
		if (!child.IsA("BasePart")) continue;
		if (child.Name === "Floor") {
			child.Color = DECK_PLANK;
			child.Material = Enum.Material.WoodPlanks;
		} else if (child.Name === "Wall" || child.Name === "Corner") {
			child.Color = HULL_CHAR;
			child.Material = Enum.Material.WoodPlanks;
		} else if (child.Name === "Rail") {
			child.Color = RAIL_WOOD;
			child.Material = Enum.Material.Wood;
		}
	}

	const art = new Instance("Model");
	art.Name = "ChibiFireFleet";
	const before = model.GetDescendants().size();
	buildShipDeck(art, radius);
	buildGunwale(art, radius);
	for (const deg of [30, 90, 150, 210, 270, 330]) buildBrazier(art, polar(radius - 3.4, deg, 0), false);
	for (const deg of [55, 125, 235, 305]) buildWuBanner(art, polar(radius - 2.6, deg, 0));
	buildCommanderDais(art, radius);
	buildNightRiverAndFireShips(art, radius);

	art.WorldPivot = new CFrame();
	art.PivotTo(new CFrame(centre));
	art.Parent = model;

	let parts = 0;
	for (const d of art.GetDescendants()) if (d.IsA("BasePart")) parts++;
	print(`[dungeon] arena art (chibi_fire): ${parts} parts (arena had ${before})`);
}
