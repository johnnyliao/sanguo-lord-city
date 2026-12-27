// 武將頭上的搞笑對話泡泡。只做畫面：看 Banter 標籤和屬性（shared/banter.ts），句子由伺服器時間決定，每個人看到的一樣。
import { ARMORY_RANGE } from "shared/armory";
import { BANTER_TAG, BANTER_TIME, lineAt, selfTestBanter, type Mood } from "shared/banter";
import { RAW_CHARACTERS } from "shared/combat/data";
import { getCityRemotes } from "shared/cityNet";
import { bubbles, startLabelPriority } from "./labelPriority";

const Workspace = game.GetService("Workspace");
const RunService = game.GetService("RunService");
const TweenService = game.GetService("TweenService");
const CollectionService = game.GetService("CollectionService");
const player = game.GetService("Players").LocalPlayer;
const playerGui = player.WaitForChild("PlayerGui");

const PAPER = Color3.fromRGB(255, 252, 240);
const INK = Color3.fromRGB(12, 8, 6);
const ANGRY = Color3.fromRGB(226, 58, 44);
const CALM = Color3.fromRGB(96, 74, 52);
const WIDTH = 232;
const HEIGHT = 58;
const TAIL = 11;
const TEXT = 17;
const CHIP_W = 66;
const CHIP_H = 21;
const CHIP_TEXT = 15;
/** 一行放得下幾個字。 */
const LINE_CHARS = 12;
const TICK = 0.1;
/** 泡泡上緣至少離畫面頂這麼多像素（避開頂端按鈕和目標血條）。 */
const TOP_MARGIN = 100;
/** 泡泡最多往鏡頭拉近幾 studs。 */
const PULL = 10;
/** 在野武將走近才開口；其他心情遠一點也看得到。 */
const WILD_RANGE = 45;
const FAR_RANGE = 90;

interface Speaker {
	shop?: (typeof shops)[number];
	gui: BillboardGui;
	/** 泡泡釘在這個世界座標點上。BillboardGui 的 WorldSpace 位移會跟著武將頭轉向，不能拿來往鏡頭拉。 */
	pin: Attachment;
	body: Frame;
	label: TextLabel;
	chip: TextLabel;
	stroke: UIStroke;
	tail: Frame;
	pop: UIScale;
	line: string | undefined;
	/** 挨打句蓋過原本的句子，到這個伺服器時間為止。 */
	hitAt: number | undefined;
	/** 泡泡目前在臉旁邊（頭上放不下）。 */
	side: boolean;
}
const speakers = new Map<Model, Speaker>();

function build(): Speaker {
	const gui = new Instance("BillboardGui");
	gui.Name = "BanterBubble";
	// 放在 PlayerGui 而不是模型裡：異變特效和押送會清理或隱藏模型裡的 BillboardGui。
	gui.ResetOnSpawn = false;
	// 不可用 AlwaysOnTop：實測遊戲擷取畫面拍不到，這功能就是要讓人拍的。改由 place 沿視線往鏡頭拉近，避免被旗桿、披風擋住。
	gui.AlwaysOnTop = false;
	gui.LightInfluence = 0;
	gui.Enabled = false;
	const pin = new Instance("Attachment");
	pin.Name = "BanterPin";
	pin.Parent = Workspace.Terrain;
	gui.Adornee = pin;
	const body = new Instance("Frame");
	body.Name = "Body";
	body.AnchorPoint = new Vector2(0.5, 1);
	body.Position = new UDim2(0.5, 0, 1, -TAIL);
	body.Size = UDim2.fromOffset(WIDTH, HEIGHT);
	body.BackgroundTransparency = 1;
	body.Parent = gui;
	const pop = new Instance("UIScale");
	pop.Parent = body;
	const tail = new Instance("Frame");
	tail.Name = "Tail";
	tail.AnchorPoint = new Vector2(0.5, 0.5);
	tail.Position = new UDim2(0.5, 0, 1, -1);
	tail.Size = UDim2.fromOffset(18, 18);
	tail.Rotation = 45;
	tail.BorderSizePixel = 0;
	tail.Parent = body;
	const label = new Instance("TextLabel");
	label.Name = "Line";
	label.Size = UDim2.fromScale(1, 1);
	label.BackgroundColor3 = PAPER;
	label.BorderSizePixel = 0;
	label.Font = Enum.Font.GothamBold;
	label.TextColor3 = INK;
	label.TextSize = TEXT;
	label.TextWrapped = true;
	label.ZIndex = 2;
	label.Parent = body;
	const corner = new Instance("UICorner");
	corner.CornerRadius = new UDim(0, 16);
	corner.Parent = label;
	const pad = new Instance("UIPadding");
	pad.PaddingLeft = pad.PaddingRight = new UDim(0, 8);
	pad.Parent = label;
	const stroke = new Instance("UIStroke");
	stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
	stroke.Thickness = 2.5;
	stroke.Parent = label;
	// 名字牌坐在左上角框線上，只壓進去一點點，不碰到兩行字：武將擠在一起時也知道是誰在罵。
	const chip = new Instance("TextLabel");
	chip.Name = "Speaker";
	chip.AnchorPoint = new Vector2(0, 0.8);
	chip.Position = UDim2.fromOffset(12, 0);
	chip.Size = UDim2.fromOffset(CHIP_W, CHIP_H);
	chip.BorderSizePixel = 0;
	chip.Font = Enum.Font.GothamBold;
	chip.TextColor3 = Color3.fromRGB(255, 255, 255);
	chip.TextSize = CHIP_TEXT;
	chip.ZIndex = 3;
	chip.Parent = body;
	const chipCorner = new Instance("UICorner");
	chipCorner.CornerRadius = new UDim(0, 8);
	chipCorner.Parent = chip;
	gui.Parent = playerGui;
	return { gui, pin, body, label, chip, stroke, tail, pop, line: undefined, hitAt: undefined, side: false };
}

/** 頭上的掙脫格、血條：頂端 studs、最低邊 studs（low），加上固定像素名牌的高度。說話時名牌會藏起來，泡泡直接坐在名牌的位置。 */
function clearance(head: BasePart): { studs: number; pixels: number; low: number } {
	let studs = head.Size.Y / 2 + 0.6;
	let pixels = 0;
	let low = math.huge;
	for (const d of head.GetChildren()) {
		if (!d.IsA("BillboardGui") || !d.Enabled || d.Name === "BadgeTag") continue;
		if (d.Name === "NameTag") {
			// 只取名牌下緣：異變版名牌抬高是為了讓開角和光環，泡泡也要讓。
			studs = math.max(studs, d.StudsOffset.Y - d.Size.Y.Scale / 2);
			continue;
		}
		studs = math.max(studs, d.StudsOffset.Y + d.StudsOffsetWorldSpace.Y + d.Size.Y.Scale / 2 + 0.2);
		if (d.Size.Y.Scale > 0) low = math.min(low, d.StudsOffset.Y + d.StudsOffsetWorldSpace.Y - d.Size.Y.Scale / 2);
		// battleHud 會用 SizeOffset 把擠在一起的名牌往上疊。
		pixels = math.max(pixels, d.Size.Y.Offset * (0.5 + math.max(0, d.SizeOffset.Y)));
	}
	return { studs, pixels, low };
}

function moodOf(model: Model): Mood | undefined {
	const mood = model.GetAttribute("BanterMood") as Mood | undefined;
	if (mood !== "wild") return mood;
	const hum = model.FindFirstChildOfClass("Humanoid");
	if (hum === undefined || hum.Health <= 0) return undefined;
	return hum.Health < hum.MaxHealth * 0.4 ? "hurt" : "wild";
}

// 招呼只看自己的主公。離開再回來才換句，避免在交談距離邊緣反覆觸發。
const shops = [
	{ stall: "Armory", npc: "軍械官", name: "石師傅", lines: [
		"鏘鏘！主公，來挑把好劍！",
		"主公！新打的劍，還熱著呢！",
		"寶劍等英雄，主公快來瞧！",
	] },
	{ stall: "ItemShop", npc: "道具商", name: "阿杏", lines: [
		"主公，出門帶瓶補血藥水吧！",
		"想跑得像風？來張神行符！",
		"回城路好遠？帶張回城卷軸！",
	] },
].map((shop) => ({ ...shop, model: undefined as Model | undefined, inside: false, index: -1, untilTime: 0 }));

function updateShops(now: number) {
	const world = Workspace.FindFirstChild("World");
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	for (const shop of shops) {
		const npc = world?.FindFirstChild(shop.stall)?.FindFirstChild(shop.npc);
		if (npc !== shop.model) {
			if (shop.model) drop(shop.model);
			shop.model = npc?.IsA("Model") ? npc : undefined;
			if (shop.model) speakers.set(shop.model, { ...build(), shop });
		}
		const head = shop.model?.FindFirstChild("Head");
		const distance = root?.IsA("BasePart") && head?.IsA("BasePart") ? root.Position.sub(head.Position).Magnitude : math.huge;
		if (distance > ARMORY_RANGE + 4) shop.inside = false;
		if (!shop.inside && distance <= ARMORY_RANGE + 1 && Workspace.GetAttribute("LookPreviewActive") !== true) {
			shop.inside = true;
			if (now >= shop.untilTime + 2) {
				shop.index = (shop.index + 1) % shop.lines.size();
				shop.untilTime = now + 4;
			}
		}
	}
}

function lineOf(model: Model, s: Speaker, head: BasePart, now: number): LuaTuple<[string | undefined, Mood | "shop" | undefined]> {
	const shop = s.shop;
	if (shop) {
		if (shop.inside && now < shop.untilTime) return $tuple(shop.lines[shop.index], "shop");
		return $tuple(undefined, undefined);
	}
	const mood = moodOf(model);
	const at = model.GetAttribute("BanterAt");
	const charId = model.GetAttribute("BanterChar");
	const camera = Workspace.CurrentCamera;
	if (mood === undefined || !typeIs(at, "number") || !typeIs(charId, "string") || camera === undefined) return $tuple(undefined, undefined);
	const wild = mood === "wild" || mood === "hurt";
	const from = wild ? (player.Character?.GetPivot().Position ?? camera.CFrame.Position) : camera.CFrame.Position;
	if (from.sub(head.Position).Magnitude > (wild ? WILD_RANGE : FAR_RANGE)) return $tuple(undefined, undefined);
	if (s.hitAt !== undefined) {
		if (now - s.hitAt < BANTER_TIME.hit.show) return $tuple(lineAt(charId, "hit", now - s.hitAt, 0), "hit");
		s.hitAt = undefined;
	}
	return $tuple(lineAt(charId, mood, now - at, at), mood);
}

function place(model: Model, s: Speaker, head: BasePart): void {
	const view = Workspace.CurrentCamera?.ViewportSize;
	const scale = view !== undefined && (view.Y < 440 || view.X < 800) ? 0.8 : 1;
	const { studs, pixels, low } = clearance(head);
	const w = WIDTH * scale + 20;
	const h = (HEIGHT + TAIL) * scale + 20;
	let anchor = head.Position.add(new Vector3(0, studs, 0));
	s.gui.Size = UDim2.fromOffset(w, h);
	// 泡泡底邊對齊名牌頂端，再往上讓出固定像素的名牌。
	let offset = new Vector2(0, 0.5 + pixels / h);
	const camera = Workspace.CurrentCamera;
	if (camera !== undefined && view !== undefined) {
		const [top] = camera.WorldToViewportPoint(anchor);
		// 靠太近時頭上放不下：移到臉旁邊。來回留 30 像素緩衝，免得邊界上跳來跳去。
		s.side = top.Y - pixels - h < (s.side ? TOP_MARGIN + 30 : TOP_MARGIN);
		if (s.side) {
			const [at] = camera.WorldToViewportPoint(head.Position);
			const pxPerStud = view.Y / (2 * math.tan(math.rad(camera.FieldOfView / 2)) * math.max(at.Z, 1));
			const shift = head.Size.X * pxPerStud * 0.8 + w / 2;
			const dir = at.X + shift + w / 2 > view.X ? -1 : 1;
			// 不超出畫面頂，也不壓到名牌下緣。
			const down = math.max(0, TOP_MARGIN + h / 2 - at.Y, h / 2 - low * pxPerStud);
			anchor = head.Position;
			offset = new Vector2((dir * shift) / w, -down / h);
		}
	}
	if (camera !== undefined) {
		const [spot] = camera.WorldToViewportPoint(anchor);
		const old = bubbles.get(model);
		const box = old ?? { body: s.body, x: 0, y: 0, w: 0, h: 0, dist: 0 };
		box.x = spot.X + offset.X * w;
		box.y = spot.Y - offset.Y * h;
		box.w = w / 2;
		box.h = h / 2;
		box.dist = head.Position.sub(camera.CFrame.Position).Magnitude;
		if (!old) bubbles.set(model, box);
		// 沿著視線移動，畫面上的位置不變，只是排到前面。
		const toward = camera.CFrame.Position.sub(anchor);
		if (toward.Magnitude > 1) anchor = anchor.add(toward.Unit.mul(math.min(toward.Magnitude * 0.6, PULL)));
	}
	s.pin.WorldPosition = anchor;
	// 在頭上時尾巴朝下；在旁邊時尾巴朝武將那側。
	s.tail.Position = s.side ? new UDim2(offset.X > 0 ? 0 : 1, offset.X > 0 ? 1 : -1, 0.5, 0) : new UDim2(0.5, 0, 1, -1);
	s.gui.SizeOffset = offset;
	s.body.Size = UDim2.fromOffset(WIDTH * scale, HEIGHT * scale);
	s.label.TextSize = math.floor(TEXT * scale + 0.5);
	s.chip.Size = UDim2.fromOffset(CHIP_W * scale, CHIP_H * scale);
	s.chip.TextSize = math.floor(CHIP_TEXT * scale + 0.5);
}

/** 太長就在最靠中間的標點後斷成兩行，免得最後一行只剩一個字；沒有合適標點就從中間斷。 */
function twoLines(line: string): string {
	const chars: string[] = [];
	for (const [first, last] of utf8.graphemes(line)) chars.push(line.sub(first, last));
	const n = chars.size();
	if (n <= LINE_CHARS) return line;
	let cut = math.ceil(n / 2);
	let best = math.huge;
	for (let i = 1; i < n; i++) {
		const longest = math.max(i, n - i);
		const mark = "，。！？、：；…".find(chars[i - 1])[0] !== undefined;
		const more = "，。！？、：；…」".find(chars[i])[0] !== undefined;
		if (mark && !more && longest <= LINE_CHARS && longest < best) {
			best = longest;
			cut = i;
		}
	}
	// 不讓標點跑到第二行開頭。
	if (best === math.huge && "，。！？、：；…".find(chars[cut])[0] !== undefined) cut++;
	return chars.filter((_, i) => i < cut).join("") + "\n" + chars.filter((_, i) => i >= cut).join("");
}

function show(s: Speaker, charId: unknown, line: string, mood: Mood | "shop"): void {
	const angry = mood === "carried" || mood === "hit" || mood === "bound" || mood === "hurt";
	const color = angry ? ANGRY : CALM;
	s.label.Text = twoLines(line);
	s.chip.Text = s.shop?.name ?? RAW_CHARACTERS.find((d) => d.id === charId)?.name ?? "武將";
	s.chip.BackgroundColor3 = color;
	s.stroke.Color = color;
	s.tail.BackgroundColor3 = color;
	s.pop.Scale = 0.3;
	s.body.Rotation = angry ? (line.size() % 2 === 0 ? 4 : -4) : 0;
	TweenService.Create(s.pop, new TweenInfo(0.28, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale: 1 }).Play();
	// 生氣時泡泡抖幾下再停正。
	if (angry) TweenService.Create(s.body, new TweenInfo(0.6, Enum.EasingStyle.Elastic, Enum.EasingDirection.Out), { Rotation: 0 }).Play();
}

function drop(model: Model): void {
	const s = speakers.get(model);
	s?.gui.Destroy();
	s?.pin.Destroy();
	speakers.delete(model);
	bubbles.delete(model);
}

function add(item: Instance): void {
	if (item.IsA("Model") && !speakers.has(item)) speakers.set(item, build());
}
CollectionService.GetInstanceAddedSignal(BANTER_TAG).Connect(add);
CollectionService.GetInstanceRemovedSignal(BANTER_TAG).Connect((item) => drop(item as Model));
for (const item of CollectionService.GetTagged(BANTER_TAG)) add(item);

// 原主打中小偷：被押著的武將也喊一句（只有正被那名小偷押著的）。
getCityRemotes().StealHit.OnClientEvent.Connect((userId: unknown, kind: unknown) => {
	if (kind !== "thief") return;
	for (const [model, s] of speakers) {
		if (model.GetAttribute("EscortHolderUserId") === userId) {
			s.hitAt = Workspace.GetServerTimeNow();
			s.line = undefined;
		}
	}
});

if (RunService.IsStudio()) {
	const fails = selfTestBanter();
	print(`[banter] self-test ${fails.size() === 0 ? "passed" : "FAILED: " + fails.join(", ")}`);
}

startLabelPriority();

// 鏡頭每格都在動，位置也每格算；只有正在說話的泡泡需要。
RunService.RenderStepped.Connect(() => {
	for (const [model, s] of speakers) {
		const head = model.FindFirstChild("Head");
		if (s.gui.Enabled && head !== undefined && head.IsA("BasePart")) place(model, s, head);
	}
});

task.spawn(() => {
	while (true) {
		const now = Workspace.GetServerTimeNow();
		updateShops(now);
		for (const [model, s] of speakers) {
			const head = model.FindFirstChild("Head");
			if (head === undefined || !head.IsA("BasePart") || Workspace.GetAttribute("LookPreviewActive") === true) {
				s.gui.Enabled = false;
				s.line = undefined;
				bubbles.delete(model);
				continue;
			}
			const [line, mood] = lineOf(model, s, head, now);
			if (line !== undefined && mood !== undefined) {
				// 押送中不產金，大名牌卡只會擋住泡泡；掙脫格和異變徽章保留。
				const tag = mood === "carried" ? head.FindFirstChild("NameTag") : undefined;
				if (tag !== undefined && tag.IsA("BillboardGui")) tag.Enabled = false;
				if (!s.gui.Enabled) place(model, s, head);
				if (line !== s.line) show(s, model.GetAttribute("BanterChar"), line, mood);
			}
			s.line = line;
			s.gui.Enabled = line !== undefined;
			if (line === undefined) bubbles.delete(model);
		}
		task.wait(TICK);
	}
});
