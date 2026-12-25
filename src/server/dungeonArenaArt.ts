// 副本場地美術主題工廠：依 DungeonDef.arena.theme 分派至對應主題建造器。
// 預設內建 "yellow_turban"（黃巾祭壇／營盤）；未來新增「虎牢關」「赤壁」等副本時，
// 只需在此呼叫 registerArenaTheme("hulao", builder) 註冊即可，無需修改 dungeon.server.ts。
// 座標都是相對場地中心（地板頂面 y = 0），貼地裝飾一律 CanCollide／CanQuery／CanTouch = false。
import type { ArenaThemeId, DungeonDef } from "shared/dungeons";
import { buildChibiFireArena } from "./chibiFireArenaArt";

export type ArenaBuilder = (model: Model, centre: Vector3, radius: number, def?: DungeonDef) => void;

const WOOD = Color3.fromRGB(92, 60, 36);
const DARK_WOOD = Color3.fromRGB(58, 40, 28);
const STONE = Color3.fromRGB(128, 116, 100);
const STONE_DARK = Color3.fromRGB(96, 88, 78);
const IRON = Color3.fromRGB(46, 42, 40);
const TURBAN = Color3.fromRGB(240, 186, 50);
const OCHRE = Color3.fromRGB(214, 160, 56);
const CRIMSON = Color3.fromRGB(150, 34, 28);
const CHARCOAL = Color3.fromRGB(255, 132, 40);
const FIRE_LIGHT = Color3.fromRGB(255, 164, 82);

interface Opts {
	collide?: boolean;
	transparency?: number;
	cylinder?: boolean;
}

function part(parent: Instance, name: string, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material, opts: Opts = {}): Part {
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

/** 平放的圓盤：圓柱軸轉成垂直。 */
function disc(parent: Instance, name: string, diameter: number, thickness: number, at: Vector3, color: Color3, material: Enum.Material, transparency = 0): Part {
	return part(parent, name, new Vector3(thickness, diameter, diameter), new CFrame(at).mul(CFrame.Angles(0, 0, math.pi / 2)), color, material, {
		transparency,
		cylinder: true,
	});
}

/** 直立的圓柱。 */
function column(parent: Instance, name: string, diameter: number, height: number, cf: CFrame, color: Color3, material: Enum.Material, collide: boolean): Part {
	return part(parent, name, new Vector3(height, diameter, diameter), cf.mul(CFrame.Angles(0, 0, math.pi / 2)), color, material, { collide, cylinder: true });
}

/** 以中心為原點、朝向中心的座標：半徑 r、方位角 deg（0 = +Z 進場側，180 = -Z 關主祭壇側）。 */
function polar(r: number, deg: number, y: number): CFrame {
	const a = math.rad(deg);
	const pos = new Vector3(math.sin(a) * r, y, math.cos(a) * r);
	return CFrame.lookAt(pos, new Vector3(0, y, 0));
}

/** 貼地裝飾：頂面在 +0.01～+0.05 之間。 */
const FLAT_Y = 0.02;

function ritualFloor(model: Model): void {
	// 外圈石環（8 段）與內圈赭金環（8 段）
	const outerR = 10.5;
	const innerR = 6.2;
	for (let i = 0; i < 8; i++) {
		const a = (i * math.pi) / 4 + math.pi / 8;
		const segLen = 2 * outerR * math.tan(math.pi / 8) + 0.2;
		part(model, "RitualStoneRing", new Vector3(segLen, 0.04, 1.1), new CFrame(math.sin(a) * outerR, FLAT_Y, math.cos(a) * outerR).mul(CFrame.Angles(0, a, 0)), STONE_DARK, Enum.Material.Slate);
		const innerLen = 2 * innerR * math.tan(math.pi / 8) + 0.15;
		const b = (i * math.pi) / 4;
		part(model, "RitualGoldRing", new Vector3(innerLen, 0.04, 0.6), new CFrame(math.sin(b) * innerR, FLAT_Y + 0.005, math.cos(b) * innerR).mul(CFrame.Angles(0, b, 0)), OCHRE, Enum.Material.SmoothPlastic, { transparency: 0.15 });
	}
	// 中央風化石盤
	disc(model, "RitualMedallion", 9, 0.03, new Vector3(0, FLAT_Y - 0.005, 0), STONE, Enum.Material.Slate, 0.05);
	disc(model, "RitualCore", 3.2, 0.02, new Vector3(0, FLAT_Y + 0.02, 0), TURBAN, Enum.Material.Neon, 0.55);
	// 四方輻條（指向東南西北）與斜向短符線
	for (let i = 0; i < 4; i++) {
		const a = (i * math.pi) / 2;
		const mid = 8.3;
		part(model, "RitualSpoke", new Vector3(0.7, 0.02, 3.6), new CFrame(math.sin(a) * mid, FLAT_Y + 0.03, math.cos(a) * mid).mul(CFrame.Angles(0, a, 0)), OCHRE, Enum.Material.SmoothPlastic, { transparency: 0.1 });
	}
}

function brazier(model: Model, cf: CFrame, tall: boolean): void {
	const pedH = tall ? 4.2 : 2.4;
	part(model, "BrazierPedestal", new Vector3(1.8, pedH, 1.8), cf.mul(new CFrame(0, pedH / 2, 0)), STONE_DARK, Enum.Material.Slate, { collide: true });
	const bowl = column(model, "BrazierBowl", 3, 1, cf.mul(new CFrame(0, pedH + 0.5, 0)), IRON, Enum.Material.Metal, false);
	const core = column(model, "BrazierCharcoal", 2.3, 0.3, cf.mul(new CFrame(0, pedH + 1.05, 0)), CHARCOAL, Enum.Material.Neon, false);
	const fire = new Instance("Fire");
	fire.Size = tall ? 7 : 5;
	fire.Heat = 8;
	fire.Color = Color3.fromRGB(255, 150, 50);
	fire.SecondaryColor = Color3.fromRGB(190, 50, 20);
	fire.Parent = core;
	const light = new Instance("PointLight");
	light.Color = FIRE_LIGHT;
	light.Range = tall ? 36 : 32;
	light.Brightness = 1.6;
	light.Shadows = false;
	light.Parent = bowl;
	const ember = new Instance("ParticleEmitter");
	ember.Texture = "rbxasset://textures/particles/sparkles_main.dds";
	ember.Color = new ColorSequence(Color3.fromRGB(255, 190, 90), Color3.fromRGB(255, 90, 30));
	ember.Size = new NumberSequence(0.25, 0.05);
	ember.Transparency = new NumberSequence(0.2, 1);
	ember.Lifetime = new NumberRange(1.2, 2.2);
	ember.Rate = 6;
	ember.Speed = new NumberRange(2, 4);
	ember.SpreadAngle = new Vector2(18, 18);
	ember.Acceleration = new Vector3(0, 1.5, 0);
	ember.LightEmission = 0.8;
	ember.Parent = core;
}

function warBanner(model: Model, cf: CFrame): void {
	const h = 15;
	part(model, "BannerPole", new Vector3(0.6, h, 0.6), cf.mul(new CFrame(0, h / 2, 0)), DARK_WOOD, Enum.Material.Wood, { collide: true });
	part(model, "BannerCrossbar", new Vector3(4.6, 0.35, 0.35), cf.mul(new CFrame(1.9, h - 0.6, 0)), DARK_WOOD, Enum.Material.Wood);
	part(model, "BannerCloth", new Vector3(3.4, 7.5, 0.15), cf.mul(new CFrame(2.1, h - 4.6, 0)), TURBAN, Enum.Material.Fabric);
	part(model, "BannerTrim", new Vector3(3.6, 0.5, 0.2), cf.mul(new CFrame(2.1, h - 8.4, 0)), CRIMSON, Enum.Material.Fabric);
}

function warDrum(model: Model, cf: CFrame): void {
	part(model, "DrumStand", new Vector3(2.6, 1.2, 2.2), cf.mul(new CFrame(0, 0.6, 0)), DARK_WOOD, Enum.Material.Wood, { collide: true });
	const drum = column(model, "WarDrum", 3, 2.2, cf.mul(new CFrame(0, 2.3, 0)).mul(CFrame.Angles(math.pi / 2, 0, 0)), CRIMSON, Enum.Material.Wood, true);
	column(model, "DrumHead", 3.05, 0.12, drum.CFrame.mul(new CFrame(1.12, 0, 0)), Color3.fromRGB(222, 196, 150), Enum.Material.Fabric, false);
}

function palisade(model: Model, cf: CFrame, count: number): void {
	for (let i = 0; i < count; i++) {
		const x = (i - (count - 1) / 2) * 1.3;
		const h = 5.5 + ((i * 7) % 3) * 0.5;
		part(model, "PalisadeStake", new Vector3(1.1, h, 1.1), cf.mul(new CFrame(x, h / 2 - 0.3, 0)), WOOD, Enum.Material.Wood, { collide: true });
	}
}

function talismanPillar(model: Model, cf: CFrame): void {
	const h = 11;
	part(model, "PillarBase", new Vector3(3.2, 1, 3.2), cf.mul(new CFrame(0, 0.5, 0)), STONE_DARK, Enum.Material.Slate, { collide: true });
	part(model, "TalismanPillar", new Vector3(2.2, h, 2.2), cf.mul(new CFrame(0, 1 + h / 2, 0)), STONE, Enum.Material.Limestone, { collide: true });
	part(model, "PillarCap", new Vector3(3, 0.8, 3), cf.mul(new CFrame(0, 1 + h + 0.4, 0)), STONE_DARK, Enum.Material.Slate);
	// 朝向場中央的一面貼一條發光黃符
	const strip = part(model, "PillarTalisman", new Vector3(0.9, 5.5, 0.08), cf.mul(new CFrame(0, 1 + h * 0.6, -1.12)), TURBAN, Enum.Material.SmoothPlastic, { transparency: 0.1 });
	strip.CastShadow = false;
}

function altarText(banner: Part, face: Enum.NormalId): void {
	const gui = new Instance("SurfaceGui");
	gui.Face = face;
	gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
	gui.PixelsPerStud = 40;
	gui.LightInfluence = 0.4;
	gui.Parent = banner;
	const label = new Instance("TextLabel");
	label.Size = UDim2.fromScale(0.9, 0.9);
	label.Position = UDim2.fromScale(0.05, 0.05);
	label.BackgroundTransparency = 1;
	label.Text = "蒼天已死\n黃天當立";
	label.TextScaled = true;
	label.Font = Enum.Font.GothamBlack;
	label.TextColor3 = CRIMSON;
	label.Parent = gui;
}

/** -Z 盡頭的天公祭壇：木石牌坊＋兩側高火盆＋黃巾大旗，框住關主出現的方向。 */
function bossAltar(model: Model, radius: number): void {
	const z = -(radius - 4.5);
	for (const side of [-1, 1]) {
		part(model, "AltarPost", new Vector3(1.6, 17, 1.6), new CFrame(side * 7, 8.5, z), WOOD, Enum.Material.Wood, { collide: true });
		part(model, "AltarPostFoot", new Vector3(2.6, 1.2, 2.6), new CFrame(side * 7, 0.6, z), STONE_DARK, Enum.Material.Slate, { collide: true });
		brazier(model, new CFrame(side * 11.5, 0, z + 0.5), true);
	}
	part(model, "AltarBeam", new Vector3(18, 1.6, 2), new CFrame(0, 17.2, z), DARK_WOOD, Enum.Material.Wood);
	part(model, "AltarBeamTop", new Vector3(20, 0.8, 2.6), new CFrame(0, 18.4, z), CRIMSON, Enum.Material.Wood);
	const banner = part(model, "AltarBanner", new Vector3(10, 11, 0.2), new CFrame(0, 10.6, z + 0.2), TURBAN, Enum.Material.Fabric);
	altarText(banner, Enum.NormalId.Front);
	altarText(banner, Enum.NormalId.Back);
	part(model, "AltarDais", new Vector3(16, 0.04, 5), new CFrame(0, FLAT_Y, z + 3.5), STONE_DARK, Enum.Material.Slate);
}

/** 黃巾試煉主題（八角祭壇＋四符文石柱＋戰旗＋火盆＋戰鼓＋天公祭壇）。 */
function buildYellowTurbanArena(model: Model, centre: Vector3, radius: number): void {
	const art = new Instance("Model");
	art.Name = "YellowTurbanCamp";
	const before = model.GetDescendants().size();
	ritualFloor(art);
	const pillarR = radius * 0.55;
	for (const deg of [45, 135, 225, 315]) talismanPillar(art, polar(pillarR, deg, 0));
	for (const deg of [60, 120, 240, 300]) warBanner(art, polar(radius - 2.6, deg, 0));
	for (const deg of [22.5, 75, 112.5, 157.5, 202.5, 247.5, 285, 337.5]) brazier(art, polar(radius - 3.2, deg, 0), false);
	for (const deg of [14, 346]) palisade(art, polar(radius - 3, deg, 0), 4);
	for (const side of [-1, 1]) warDrum(art, new CFrame(side * 12.5, 0, radius - 4.5));
	bossAltar(art, radius);
	art.WorldPivot = new CFrame();
	art.PivotTo(new CFrame(centre));
	art.Parent = model;
	let parts = 0;
	for (const d of art.GetDescendants()) if (d.IsA("BasePart")) parts++;
	print(`[dungeon] arena art (yellow_turban): ${parts} parts (arena had ${before})`);
}

const ARENA_BUILDERS: Record<ArenaThemeId, ArenaBuilder> = {
	yellow_turban: buildYellowTurbanArena,
	chibi_fire: buildChibiFireArena,
};

/** 註冊新的副本場地美術主題（例如 "hulao"、"chibi"）。 */
export function registerArenaTheme(theme: ArenaThemeId, builder: ArenaBuilder): void {
	ARENA_BUILDERS[theme] = builder;
}

/** 依 theme 在已建好的場地模型上布置美術裝飾；未註冊主題時安全回退至 yellow_turban。 */
export function dressArena(model: Model, centre: Vector3, radius: number, theme: ArenaThemeId = "yellow_turban", def?: DungeonDef): void {
	const builder = ARENA_BUILDERS[theme] ?? buildYellowTurbanArena;
	builder(model, centre, radius, def);
}
