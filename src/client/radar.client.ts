// 客戶端：輕量 2D 雷達小地圖。純 2D 圓盤（不用 ViewportFrame），圓點在啟動時一次建好重複使用，每 0.08 秒更新一次。
// 位置：主公頭像下方那一排的右邊（避開左側 武將／背包／城門 與 簽到 按鈕；副本組隊時避開左上的隊友面板）。
// 方向：以鏡頭水平朝向為「上」，中央白色箭頭永遠朝上；外圈「北」跟著鏡頭轉。
// 範圍：大地圖 160 格、副本 120 格；超出範圍的重要目標（副本入口、關主／精英、隊友）貼在圓盤邊緣顯示方向。
// 點一下雷達收成「雷達」小膠囊，再點展開。任何選單或外觀預覽打開時整個隱藏。
import { listDungeons } from "shared/dungeons";
import { IN_DUNGEON } from "shared/dungeonNet";
import { marketPadPosition, SPAWN_POSITION } from "shared/mapLayout";
import { EDGE, entryRect, giftRect, isCompact, isPortrait, lordSize, shownGuideCard, TOP } from "./hudLayout";

const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");
const UserInputService = game.GetService("UserInputService");
const CollectionService = game.GetService("CollectionService");

const player = Players.LocalPlayer;
const MENUS = ["RosterOpen", "InventoryOpen", "ArmoryOpen", "DailyOpen", "StarterPackOpen", "FieldInputLocked"];

const UPDATE_STEP = 0.08;
const RANGE_FIELD = 160;
const RANGE_DUNGEON = 120;
const PHONE_DIAMETER = 100;
const DESKTOP_DIAMETER = 124;
const PILL_HEIGHT = 44;
const PILL_WIDTH = 76;
const ENEMY_DOTS = 24;
const PLAYER_DOTS = 12;
const LANDMARK_DOTS = math.max(6, listDungeons().size() + 5);
/** 副本隊友面板：寬 176，手機縮 0.9（dungeon.client.ts 的 PARTY_WIDTH）。 */
const PARTY_RIGHT = EDGE + 176;

const COLOR = {
	disc: Color3.fromRGB(16, 20, 32),
	ring: Color3.fromRGB(206, 170, 92),
	line: Color3.fromRGB(150, 160, 185),
	selfMark: Color3.fromRGB(255, 255, 255),
	enemy: Color3.fromRGB(255, 77, 77),
	boss: Color3.fromRGB(255, 165, 0),
	player: Color3.fromRGB(77, 184, 255),
	mate: Color3.fromRGB(74, 222, 128),
	landmark: Color3.fromRGB(255, 209, 102),
	ink: Color3.fromRGB(20, 22, 30),
};

const gui = new Instance("ScreenGui");
gui.Name = "RadarMinimap";
gui.ResetOnSpawn = false;
gui.ScreenInsets = Enum.ScreenInsets.CoreUISafeInsets;
gui.DisplayOrder = 6;
gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling;
gui.Parent = player.WaitForChild("PlayerGui");

function circle(parent: Instance, name: string): Frame {
	const f = new Instance("Frame");
	f.Name = name;
	f.BorderSizePixel = 0;
	new Instance("UICorner", f).CornerRadius = new UDim(0.5, 0);
	f.Parent = parent;
	return f;
}

// ---------- 展開的雷達圓盤 ----------
const disc = new Instance("TextButton");
disc.Name = "Radar";
disc.Text = "";
disc.AutoButtonColor = false;
disc.BackgroundColor3 = COLOR.disc;
disc.BackgroundTransparency = 0.38;
disc.BorderSizePixel = 0;
disc.ClipsDescendants = true;
new Instance("UICorner", disc).CornerRadius = new UDim(0.5, 0);
const rim = new Instance("UIStroke", disc);
rim.Color = COLOR.ring;
rim.Thickness = 2;
rim.Transparency = 0.2;
disc.Parent = gui;

function line(name: string, size: UDim2): Frame {
	const f = new Instance("Frame");
	f.Name = name;
	f.AnchorPoint = new Vector2(0.5, 0.5);
	f.Position = UDim2.fromScale(0.5, 0.5);
	f.Size = size;
	f.BackgroundColor3 = COLOR.line;
	f.BackgroundTransparency = 0.65;
	f.BorderSizePixel = 0;
	f.Parent = disc;
	return f;
}
line("CrossH", new UDim2(1, -10, 0, 1));
line("CrossV", new UDim2(0, 1, 1, -10));
const inner = circle(disc, "RangeRing");
inner.AnchorPoint = new Vector2(0.5, 0.5);
inner.Position = UDim2.fromScale(0.5, 0.5);
inner.Size = UDim2.fromScale(0.5, 0.5);
inner.BackgroundTransparency = 1;
const innerStroke = new Instance("UIStroke", inner);
innerStroke.Color = COLOR.line;
innerStroke.Transparency = 0.6;
innerStroke.Thickness = 1;

// ---------- 圓點池（啟動時建好，之後只切 Visible） ----------
interface Dot {
	frame: Frame;
	stroke: UIStroke;
}
function makeDot(name: string, size: number, diamond: boolean, z: number): Dot {
	const frame = circle(disc, name);
	frame.AnchorPoint = new Vector2(0.5, 0.5);
	frame.Size = UDim2.fromOffset(size, size);
	frame.BorderSizePixel = 0;
	frame.Visible = false;
	frame.ZIndex = z;
	if (diamond) {
		frame.Rotation = 45;
		const corner = frame.FindFirstChildOfClass("UICorner");
		if (corner) corner.CornerRadius = new UDim(0.15, 0);
	}
	const stroke = new Instance("UIStroke", frame);
	stroke.Color = COLOR.ink;
	stroke.Thickness = 1;
	stroke.Transparency = 0.25;
	frame.Parent = disc;
	return { frame, stroke };
}
const enemyDots: Dot[] = [];
for (let i = 0; i < ENEMY_DOTS; i++) enemyDots.push(makeDot("Enemy" + (i + 1), 8, false, 3));
const playerDots: Dot[] = [];
for (let i = 0; i < PLAYER_DOTS; i++) playerDots.push(makeDot("Player" + (i + 1), 9, false, 4));
const landmarkDots: Dot[] = [];
for (let i = 0; i < LANDMARK_DOTS; i++) {
	const dot = makeDot("Landmark" + (i + 1), 8, true, 2);
	dot.frame.BackgroundColor3 = COLOR.landmark;
	landmarkDots.push(dot);
}

function label(name: string, word: string, size: number): TextLabel {
	const t = new Instance("TextLabel");
	t.Name = name;
	t.BackgroundTransparency = 1;
	t.AnchorPoint = new Vector2(0.5, 0.5);
	t.Size = UDim2.fromOffset(16, 16);
	t.Font = Enum.Font.GothamBold;
	t.TextSize = size;
	t.Text = word;
	t.TextColor3 = COLOR.ring;
	t.ZIndex = 5;
	const s = new Instance("UIStroke", t);
	s.Color = COLOR.ink;
	s.Thickness = 1.5;
	t.Parent = disc;
	return t;
}
const north = label("North", "北", 12);

const selfMark = new Instance("TextLabel");
selfMark.Name = "Self";
selfMark.BackgroundTransparency = 1;
selfMark.AnchorPoint = new Vector2(0.5, 0.5);
selfMark.Position = UDim2.fromScale(0.5, 0.5);
selfMark.Size = UDim2.fromOffset(18, 18);
selfMark.Font = Enum.Font.GothamBold;
selfMark.TextSize = 18;
selfMark.Text = "▲";
selfMark.TextColor3 = COLOR.selfMark;
selfMark.ZIndex = 6;
const selfStroke = new Instance("UIStroke", selfMark);
selfStroke.Color = COLOR.ink;
selfStroke.Thickness = 1.5;
selfMark.Parent = disc;

// ---------- 收合後的小膠囊 ----------
const pill = new Instance("TextButton");
pill.Name = "RadarPill";
pill.Size = UDim2.fromOffset(PILL_WIDTH, PILL_HEIGHT);
pill.BackgroundColor3 = COLOR.disc;
pill.BackgroundTransparency = 0.3;
pill.BorderSizePixel = 0;
pill.AutoButtonColor = false;
pill.Font = Enum.Font.GothamBold;
pill.TextSize = 16;
pill.Text = "◎ 雷達";
pill.TextColor3 = COLOR.ring;
new Instance("UICorner", pill).CornerRadius = new UDim(0.5, 0);
const pillStroke = new Instance("UIStroke", pill);
pillStroke.Color = COLOR.ring;
pillStroke.Thickness = 1.5;
pillStroke.Transparency = 0.25;
pill.Visible = false;
pill.Parent = gui;

let collapsed = false;
// 手機小螢幕：軍師說明卡出現時先收成膠囊，卡片消失後回到玩家自己的選擇。卡片開著時點開只維持到卡片消失。
let cardUp = false;
let peeked = false;
function folded(): boolean {
	return cardUp ? !peeked : collapsed;
}
/** 很矮的手機：說明卡長到膠囊的位置時，膠囊先讓開。 */
function pillBlocked(): boolean {
	const card = cardUp ? shownGuideCard(gui.Parent) : undefined;
	if (card === undefined) return false;
	const at = card.AbsolutePosition;
	const mine = pill.AbsolutePosition;
	return mine.X < at.X + card.AbsoluteSize.X && mine.X + PILL_WIDTH > at.X && mine.Y < at.Y + card.AbsoluteSize.Y && mine.Y + PILL_HEIGHT > at.Y;
}
function syncShape(): void {
	disc.Visible = !folded();
	pill.Visible = folded() && !pillBlocked();
}
disc.Activated.Connect(() => {
	if (cardUp) peeked = false;
	else collapsed = true;
	syncShape();
});
pill.Activated.Connect(() => {
	if (cardUp) peeked = true;
	else collapsed = false;
	syncShape();
});

// ---------- 位置：主公頭像下方那排的右邊 ----------
function shown(inst: Instance | undefined): boolean {
	if (inst === undefined || !inst.IsA("GuiObject") || !inst.Visible) return false;
	const screen = inst.FindFirstAncestorOfClass("ScreenGui");
	return screen === undefined || screen.Enabled;
}
function place(): void {
	const size = gui.AbsoluteSize;
	if (size.X < 1) return;
	const compact = isCompact(size);
	const diameter = compact ? PHONE_DIAMETER : DESKTOP_DIAMETER;
	const pg = gui.Parent;
	const cityMenu = pg?.FindFirstChild("CityMenu");
	let left = EDGE;
	// 左側直排按鈕還在時，從它們右邊開始；旁邊有簽到禮物（直立手機時禮物在直排下方）也避開。
	const cityShown = cityMenu !== undefined && cityMenu.IsA("ScreenGui") && cityMenu.Enabled;
	if (cityShown && shown(cityMenu?.FindFirstChild("RosterButton"))) {
		const entry = entryRect(size, 0);
		const lord = entryRect(size, 3);
		left = math.max(entry.x + entry.side, lord.x + lord.side);
		if (!isPortrait(size) && shown(cityMenu?.FindFirstChild("DailyGift"))) {
			const gift = giftRect(size);
			left = math.max(left, gift.x + gift.side);
		}
	}
	const party = pg?.FindFirstChild("DungeonHud")?.FindFirstChild("Party");
	if (shown(party)) left = math.max(left, PARTY_RIGHT);
	const x = left + 10;
	const y = TOP + lordSize(size).face + (compact ? 10 : 18);
	disc.Position = UDim2.fromOffset(x, y);
	disc.Size = UDim2.fromOffset(diameter, diameter);
	pill.Position = UDim2.fromOffset(x, y);
}
gui.GetPropertyChangedSignal("AbsoluteSize").Connect(place);

// ---------- 大地圖地標（座標都來自共用設定或 Workspace 裡實際的模型） ----------
interface Landmark {
	pos: Vector3;
	important: boolean;
}
const landmarks: Landmark[] = [
	...listDungeons().map((d): Landmark => ({ pos: d.entrance.position, important: true })),
	{ pos: SPAWN_POSITION, important: false },
	{ pos: marketPadPosition(), important: false },
];
function addWorldLandmark(name: string): boolean {
	const model = Workspace.FindFirstChild("World")?.FindFirstChild(name);
	if (model === undefined || !model.IsA("Model")) return false;
	landmarks.push({ pos: model.GetPivot().Position, important: false });
	return true;
}
let armoryFound = false;
let itemShopFound = false;
let altarFound = false;
function findShops(): void {
	if (!armoryFound) armoryFound = addWorldLandmark("Armory");
	if (!itemShopFound) itemShopFound = addWorldLandmark("ItemShop");
	// 異變祭壇由 merge.server.ts 直接放在 Workspace 底下（不在 World 裡）。
	if (!altarFound) {
		const altar = Workspace.FindFirstChild("MutationAltar");
		if (altar !== undefined && altar.IsA("Model")) {
			landmarks.push({ pos: altar.GetPivot().Position, important: false });
			altarFound = true;
		}
	}
}
findShops();

// ---------- 更新 ----------
const enemies = CollectionService.GetTagged("FieldEnemy");
let enemyCacheAt = -1;

function hideFrom(pool: Dot[], from: number): void {
	for (let i = from; i < pool.size(); i++) pool[i].frame.Visible = false;
}

/** 把世界座標畫到圓盤上；超出範圍時 clamp 為 true 就貼邊，否則不畫。回傳是否畫了。 */
function plot(
	dot: Dot,
	delta: Vector3,
	right: Vector3,
	forward: Vector3,
	range: number,
	radius: number,
	clamp: boolean,
): boolean {
	let x = delta.Dot(right) / range;
	let y = -delta.Dot(forward) / range;
	const d = math.sqrt(x * x + y * y);
	if (d > 1) {
		if (!clamp) return false;
		x /= d;
		y /= d;
	}
	dot.frame.Position = new UDim2(0.5, math.floor(x * radius + 0.5), 0.5, math.floor(y * radius + 0.5));
	dot.frame.Visible = true;
	return true;
}

function liveRoot(model: Model | undefined): BasePart | undefined {
	if (model === undefined) return undefined;
	const hum = model.FindFirstChildOfClass("Humanoid");
	const root = model.FindFirstChild("HumanoidRootPart") ?? model.PrimaryPart;
	if (hum === undefined || hum.Health <= 0 || root === undefined || !root.IsA("BasePart")) return undefined;
	return root;
}

function update(): void {
	const camera = Workspace.CurrentCamera;
	const root = liveRoot(player.Character);
	if (camera === undefined || root === undefined) {
		hideFrom(enemyDots, 0);
		hideFrom(playerDots, 0);
		hideFrom(landmarkDots, 0);
		return;
	}
	place();
	const diameter = disc.Size.X.Offset;
	const radius = diameter / 2 - 8;
	const inDungeon = player.GetAttribute(IN_DUNGEON) === true;
	const range = inDungeon ? RANGE_DUNGEON : RANGE_FIELD;
	const origin = root.Position;

	let look = camera.CFrame.LookVector;
	let flat = new Vector3(look.X, 0, look.Z);
	if (flat.Magnitude < 0.05) {
		look = root.CFrame.LookVector;
		flat = new Vector3(look.X, 0, look.Z);
	}
	const forward = flat.Magnitude > 0.001 ? flat.Unit : new Vector3(0, 0, -1);
	const right = new Vector3(-forward.Z, 0, forward.X);

	// 北（世界 -Z）在圓盤邊緣的位置。
	const northR = diameter / 2 - 9;
	const nx = new Vector3(0, 0, -1).Dot(right);
	const ny = -new Vector3(0, 0, -1).Dot(forward);
	north.Position = new UDim2(0.5, math.floor(nx * northR + 0.5), 0.5, math.floor(ny * northR + 0.5));

	// 敵人：紅點；精英與關主（EnemyKind elite／general）是較大的橘金點，超出範圍也貼邊。
	const now = os.clock();
	if (now - enemyCacheAt > 0.5) {
		enemyCacheAt = now;
		const tagged = CollectionService.GetTagged("FieldEnemy");
		enemies.clear();
		for (const m of tagged) enemies.push(m);
	}
	let e = 0;
	// 先畫重要的（精英／關主），點不夠時普通敵人讓位。
	for (let pass = 0; pass < 2; pass++) {
		for (const inst of enemies) {
			if (e >= ENEMY_DOTS) break;
			if (!inst.IsA("Model") || !inst.IsDescendantOf(Workspace)) continue;
			const kind = inst.GetAttribute("EnemyKind");
			const big = kind === "elite" || kind === "general";
			if (big !== (pass === 0)) continue;
			const owner = inst.GetAttribute("TutorialOwner") ?? inst.GetAttribute("RaidOwner");
			if (owner !== undefined && owner !== player.UserId) continue;
			const target = liveRoot(inst);
			if (target === undefined) continue;
			const delta = target.Position.sub(origin);
			const dot = enemyDots[e];
			if (!plot(dot, delta, right, forward, range, radius, big)) continue;
			const side = big ? 12 : 8;
			dot.frame.Size = UDim2.fromOffset(side, side);
			dot.frame.BackgroundColor3 = big ? COLOR.boss : COLOR.enemy;
			e++;
		}
	}
	hideFrom(enemyDots, e);

	// 其他玩家：亮藍；自己在副本時，同樣在副本裡的隊友是綠色，超出範圍也貼邊。
	let p = 0;
	for (const other of Players.GetPlayers()) {
		if (p >= PLAYER_DOTS) break;
		if (other === player) continue;
		const target = other.Character?.FindFirstChild("HumanoidRootPart");
		if (target === undefined || !target.IsA("BasePart")) continue;
		const mate = inDungeon && other.GetAttribute(IN_DUNGEON) === true;
		const dot = playerDots[p];
		if (!plot(dot, target.Position.sub(origin), right, forward, range, radius, mate)) continue;
		dot.frame.BackgroundColor3 = mate ? COLOR.mate : COLOR.player;
		p++;
	}
	hideFrom(playerDots, p);

	// 大地圖地標：金色菱形；副本入口超出範圍也貼邊。
	let l = 0;
	if (!inDungeon) {
		findShops();
		for (const mark of landmarks) {
			if (l >= LANDMARK_DOTS) break;
			if (plot(landmarkDots[l], mark.pos.sub(origin), right, forward, range, radius, mark.important)) l++;
		}
	}
	hideFrom(landmarkDots, l);
}

function covered(): boolean {
	return MENUS.some((name) => player.GetAttribute(name) === true) || Workspace.GetAttribute("LookPreviewActive") === true;
}
function syncVisible(): void {
	gui.Enabled = !covered();
	syncShape();
	if (gui.Enabled) place();
}
for (const name of MENUS) player.GetAttributeChangedSignal(name).Connect(syncVisible);
Workspace.GetAttributeChangedSignal("LookPreviewActive").Connect(syncVisible);
syncVisible();

let acc = 0;
RunService.Heartbeat.Connect((dt) => {
	acc += dt;
	if (acc < UPDATE_STEP) return;
	acc = 0;
	const up = UserInputService.TouchEnabled && isCompact(gui.AbsoluteSize) && shownGuideCard(gui.Parent) !== undefined;
	if (up !== cardUp) {
		cardUp = up;
		peeked = false;
		syncShape();
		place();
	}
	if (cardUp || pill.Visible !== folded()) syncShape();
	if (!gui.Enabled || folded()) return;
	update();
});
