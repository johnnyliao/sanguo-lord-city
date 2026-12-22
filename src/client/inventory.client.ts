import { play as cue } from "./sfx";
import { placeQuickSlots } from "./mobileControls";
import { updateGuideTips } from "./guideTips";
import { itemIcon } from "./inventoryIcons";
import { ARMS, ARMORY_RANGE, POTION, type ArmorySave } from "shared/armory";
import { getProfileRemotes, type Profile } from "shared/profileTypes";

const player = game.GetService("Players").LocalPlayer;
const input = game.GetService("UserInputService");
const remote = game.GetService("ReplicatedStorage").WaitForChild("LordInventory") as RemoteEvent;
const profiles = getProfileRemotes();
const gui = new Instance("ScreenGui");
gui.Name = "InventoryGui";
gui.DisplayOrder = 95;
gui.ResetOnSpawn = false;
gui.Parent = player.WaitForChild("PlayerGui");
const gold = "FFD784";
const navy = "182233";
const rgb = Color3.fromHex;
function box<T extends GuiObject>(obj: T, parent: Instance, name: string, x: number, y: number, w: number, h: number, bg?: string, border?: string) {
	obj.Name = name;
	obj.Size = UDim2.fromOffset(w, h);
	obj.Position = UDim2.fromOffset(x, y);
	obj.BorderSizePixel = 0;
	if (bg) {
		obj.BackgroundColor3 = rgb(bg);
		new Instance("UICorner", obj).CornerRadius = new UDim(0, 9);
	} else obj.BackgroundTransparency = 1;
	if (border) {
		const edge = new Instance("UIStroke", obj);
		edge.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
		edge.Color = rgb(border);
		edge.Thickness = 1.5;
	}
	obj.Parent = parent;
	return obj;
}
function label(parent: Instance, line: string, x: number, y: number, w: number, h: number, size: number, color = gold) {
	const l = box(new Instance("TextLabel"), parent, "Caption", x, y, w, h);
	l.Font = Enum.Font.GothamBold;
	l.TextSize = size;
	l.TextColor3 = rgb(color);
	l.Text = line;
	return l;
}
function button(parent: Instance, name: string, line: string, x: number, y: number, w: number, h: number, bg: string, border?: string) {
	const b = box(new Instance("TextButton"), parent, name, x, y, w, h, bg, border);
	b.Text = line;
	b.Font = Enum.Font.GothamBold;
	b.TextSize = 18;
	b.TextColor3 = rgb("FFF2D3");
	return b;
}
const bar = box(new Instance("Frame"), gui, "QuickSlots", 0, 0, 376, 60);
bar.AnchorPoint = new Vector2(0.5, 1);
bar.Position = new UDim2(0.5, 0, 1, -10);
const barScale = new Instance("UIScale", bar);
const bag = button(bar, "Bag", "", 0, 1, 76, 56, "583429", gold);
const satchel = itemIcon(bag, "bag");
satchel.Position = UDim2.fromOffset(33, 28);
satchel.Size = UDim2.fromOffset(56, 56);
if (!input.TouchEnabled) label(bag, "B", 56, 2, 18, 18, 14);
const drink = button(bar, "Slot1", "", 86, 1, 54, 56, "45273B", "FD8A80");
const bottle = itemIcon(drink, "potion");
bottle.Position = UDim2.fromOffset(27, 22);
bottle.Size = UDim2.fromOffset(45, 45);
label(drink, "1", 1, 1, 14, 16, 13);
const count = label(drink, "", 0, 38, 54, 17, 15);
for (let i = 2; i <= 5; i++) {
	const slot = box(new Instance("Frame"), bar, "Slot" + i, 86 + (i - 1) * 59, 1, 54, 56, navy, "736549");
	slot.BackgroundTransparency = 0.15;
	label(slot, tostring(i), 1, 1, 14, 16, 13, "B2B7C0");
}
const shade = button(gui, "Shade", "", 0, 0, 0, 0, "070C17");
shade.Size = UDim2.fromScale(1, 1);
shade.BackgroundTransparency = 0.32;
shade.AutoButtonColor = false;
const panel = box(new Instance("Frame"), gui, "Panel", 0, 0, 564, 444, navy, gold);
panel.AnchorPoint = new Vector2(0.5, 0.5);
panel.Position = UDim2.fromScale(0.5, 0.5);
panel.Active = true;
const scale = new Instance("UIScale", panel);
const close = button(panel, "Close", "關閉", 474, 12, 74, 40, "703444");
const heading = label(panel, "", 56, 6, 112, 28, 22);
heading.TextXAlignment = Enum.TextXAlignment.Left;
const wallet = label(panel, "", 220, 10, 240, 44, 18);
const toast = label(gui, "", 0, 0, 280, 34, 17);
toast.AnchorPoint = new Vector2(0.5, 0);
toast.Position = new UDim2(0.5, 0, 0, 6);
toast.BackgroundColor3 = rgb(navy);
toast.BackgroundTransparency = 0.04;
new Instance("UICorner", toast);
toast.Visible = false;
let toastEnd = 0;
let ready = 0;
let shop: Vector3 | undefined;
let inventory: ArmorySave = { owned: [] };
let loaded = false;
const capacity = 30;
const grid = box(new Instance("ScrollingFrame"), panel, "Items", 14, 62, 0, 0, "0C1422");
grid.ScrollingDirection = Enum.ScrollingDirection.Y;
grid.ScrollBarThickness = 6;
grid.ScrollBarImageColor3 = rgb(gold);
grid.ElasticBehavior = Enum.ElasticBehavior.WhenScrollable;
const counter = label(panel, "", 56, 32, 124, 20, 14, "A1B7CC");
counter.TextXAlignment = Enum.TextXAlignment.Left;
const titleIcon = itemIcon(panel, "bag");
titleIcon.Size = UDim2.fromOffset(44, 44);
titleIcon.Position = UDim2.fromOffset(31, 30);
const stand = box(new Instance("Frame"), panel, "ShopItem", 0, 56, 112, 112, "492437", "EF8266");
itemIcon(stand, "potion");
const footer = box(new Instance("Frame"), panel, "Details", 14, 0, 0, 68, "25344B");
const detail = label(footer, "", 12, 5, 0, 26, 19);
const description = label(footer, "", 12, 32, 0, 32, 15, "D8E4F2");
detail.TextXAlignment = description.TextXAlignment = Enum.TextXAlignment.Left;
description.TextWrapped = true;
const action = button(footer, "Action", "", 0, 10, 108, 48, "A93141");
const cells = new Array<TextButton>();
const edges = new Array<UIStroke>();
const contents = new Array<Frame>();
let selected = "";
let previous = "";
function updateSelection() {
	const arm = ARMS.find((a) => a.id === selected);
	const qty = inventory.potions ?? 0;
	const equipped = !shop && arm !== undefined && arm.id === inventory.equipped;
	const potion = shop !== undefined || selected === "potion";
	detail.Text = potion ? "補血藥水  ×" + qty : arm ? arm.name : "背包還是空的";
	detail.TextColor3 = rgb(potion ? "FFACA2" : arm?.color ?? gold);
	description.Text = potion ? "立即回復 " + POTION.heal * 100 + "% 生命 · 冷卻 " + POTION.cooldown + " 秒"
		: arm ? arm.label + "  ·  攻擊力 +" + arm.bonus + "%" : "到主城兵器部或道具商店選購";
	action.Interactable = !equipped;
	action.Visible = potion || arm !== undefined;
	action.Text = shop ? POTION.price + " 金幣購買" : potion ? "使用" : equipped ? "已裝備" : "換上";
	action.BackgroundColor3 = rgb(equipped ? "266058" : potion ? "AE3549" : "DE9B41");
	action.TextColor3 = rgb(!potion && !equipped ? "241C19" : "FFF6E6");
	action.AutoButtonColor = !equipped;
	cells.forEach((cell, i) => {
		const on = selected !== "" && cell.Name === selected;
		edges[i].Thickness = on ? 3 : 1;
		edges[i].Color = rgb(on ? "FFDC80" : cell.Name === "potion" ? "D15B72" : ARMS.find((a) => a.id === cell.Name)?.color ?? "30435A");
	});
}
for (let i = 0; i < capacity; i++) {
	const cell = button(grid, "Empty", "", 0, 0, 0, 0, "182538", "30435A");
	const gradient = new Instance("UIGradient", cell);
	gradient.Rotation = 75;
	gradient.Color = new ColorSequence(rgb("FFFFFF"), rgb("A0B3CC"));
	cells.push(cell);
	edges.push(cell.FindFirstChildOfClass("UIStroke")!);
	contents.push(box(new Instance("Frame"), cell, "Content", 0, 0, 0, 0));
	contents[i].Size = UDim2.fromScale(1, 1);
	cell.Activated.Connect(() => {
		if (!cell.Active) return;
		selected = cell.Name;
		updateSelection();
	});
}
function fit() {
	const size = gui.AbsoluteSize;
	if (size.X < 1 || size.Y < 1) return;
	placeQuickSlots(size, input.TouchEnabled, bar, barScale);
	scale.Scale = math.min(1, (size.X - 16) / 362, (size.Y - 12) / 285);
	const width = math.floor((size.X - 16) / scale.Scale);
	const w = math.min(shop ? 456 : 812, width, math.max(460, math.floor(size.X * 0.82 / scale.Scale)));
	const h = shop ? 264 : math.min(654, math.floor((size.Y - 22) / scale.Scale));
	panel.Size = UDim2.fromOffset(w, h);
	close.Position = UDim2.fromOffset(w - 82, 10);
	wallet.Position = UDim2.fromOffset(165, 10);
	wallet.Size = UDim2.fromOffset(w - 250, 40);
	wallet.TextScaled = true;
	stand.Position = UDim2.fromOffset(w / 2 - 56, 60);
	footer.Position = UDim2.fromOffset(14, h - 80);
	footer.Size = UDim2.fromOffset(w - 28, 68);
	action.Position = UDim2.fromOffset(w - 146, 10);
	detail.Size = UDim2.fromOffset(w - 166, 26);
	description.Size = UDim2.fromOffset(w - 166, 32);
	description.TextSize = w < 420 ? 13 : 16;
	const gap = w < 500 ? 7 : 10;
	const usable = w - 28 - 2 * gap - 6;
	const columns = math.clamp(math.floor((usable + gap) / (size.Y < 430 ? 89 : 111)), 4, 6);
	const side = math.floor((usable + gap) / columns) - gap;
	grid.Size = UDim2.fromOffset(w - 28, h - 152);
	grid.CanvasSize = UDim2.fromOffset(0, math.ceil(capacity / columns) * (side + gap) + gap);
	cells.forEach((cell, i) => {
		cell.Size = UDim2.fromOffset(side, side);
		cell.Position = UDim2.fromOffset(gap + i % columns * (side + gap), gap + math.floor(i / columns) * (side + gap));
	});
}
new Instance("UITextSizeConstraint", wallet).MaxTextSize = 18;
function render() {
	const owned = ARMS.filter((a) => inventory.owned.includes(a.id));
	const qty = inventory.potions ?? 0;
	const used = owned.size() + (qty > 0 ? 1 : 0);
	grid.Visible = !shop;
	stand.Visible = shop !== undefined;
	heading.Text = shop ? "道具商店" : "主公背包";
	counter.Text = shop ? "主城市集" : "已用 " + used + " / " + capacity + " 格";
	if (!owned.some((a) => a.id === selected) && !(qty > 0 && selected === "potion")) {
		selected = inventory.equipped ?? owned[0]?.id ?? (qty > 0 ? "potion" : "");
	}
	const signature = inventory.owned.join(",") + ":" + (inventory.equipped ?? "") + ":" + qty;
	if (!shop && signature !== previous) {
		previous = signature;
		cells.forEach((cell, i) => {
			const arm = owned[i];
			const potion = i === owned.size() && qty > 0;
			const content = contents[i];
			const key = arm ? arm.id + (arm.id === inventory.equipped ? "-active" : "") : potion ? "potion" + qty : "empty";
			if (content.GetAttribute("Item") === key) return;
			content.SetAttribute("Item", key);
			content.ClearAllChildren();
			cell.Active = cell.AutoButtonColor = arm !== undefined || potion;
			cell.Name = arm?.id ?? (potion ? "potion" : "Empty" + (i + 1));
			cell.BackgroundColor3 = rgb(potion ? "51273B" : arm ? ["334353", "183E60", "594124", "582638"][arm.tier - 1] : "182538");
			if (!cell.Active) return;
			const icon = itemIcon(content, arm ?? "potion");
			const iconScale = arm?.kind === "spear" ? 0.94 : 0.79;
			icon.Size = UDim2.fromScale(iconScale, iconScale);
			icon.Position = UDim2.fromScale(0.5, arm?.kind === "spear" ? 0.418 : 0.407);
			const name = label(content, arm?.name ?? "補血藥水", 0, 0, 0, 0, 16, arm?.color ?? "FFD3C9");
			name.Size = UDim2.fromScale(0.94, 0.21);
			name.Position = UDim2.fromScale(0.03, 0.765);
			name.TextScaled = true;
			new Instance("UITextSizeConstraint", name).MaxTextSize = 17;
			if (potion || arm?.id === inventory.equipped) {
				const badge = box(new Instance("Frame"), content, "Badge", 0, 0, 0, 0, potion ? "811732" : "0D6959");
				badge.Position = UDim2.fromScale(0.02, 0.02);
				badge.Size = UDim2.fromScale(0.45, 0.21);
				const status = label(badge, potion ? "×" + qty : "裝備中", 0, 0, 0, 0, 14, "FFF9CF");
				status.Size = UDim2.fromScale(1, 1);
				status.TextScaled = true;
				new Instance("UITextSizeConstraint", status).MaxTextSize = 14;
			}
		});
	}
	updateSelection();
	fit();
}
action.Activated.Connect(() => {
	if (shop) remote.FireServer("buy");
	else if (selected === "potion") remote.FireServer("drink");
	else if (selected !== "" && selected !== inventory.equipped) remote.FireServer("equip", selected);
});
function blocked() {
	return !loaded || player.GetAttribute("InTutorial") === true || player.GetAttribute("RosterOpen") === true ||
		player.GetAttribute("ArmoryOpen") === true || player.GetAttribute("FieldInputLocked") === true ||
		game.Workspace.GetAttribute("LookPreviewActive") === true;
}
function show(open: boolean, anchor?: Vector3) {
	if (panel.Visible !== open) cue("click");
	shop = anchor;
	panel.Visible = shade.Visible = open;
	bar.Visible = !open;
	player.SetAttribute("InventoryOpen", open);
	if (open) {
		grid.CanvasPosition = Vector2.zero;
		selected = "";
		render();
	}
}
function toggle() {
	if (!blocked()) show(!panel.Visible);
}
function sync() {
	gui.Enabled = !blocked();
	if (!gui.Enabled) show(false);
}
show(false);
sync();
for (const key of ["InTutorial", "RosterOpen", "ArmoryOpen", "FieldInputLocked"]) player.GetAttributeChangedSignal(key).Connect(sync);
game.Workspace.GetAttributeChangedSignal("LookPreviewActive").Connect(sync);
gui.GetPropertyChangedSignal("AbsoluteSize").Connect(fit);
player.CharacterRemoving.Connect(() => show(false));
bag.Activated.Connect(toggle);
close.Activated.Connect(() => show(false));
shade.Activated.Connect(() => show(false));
drink.Activated.Connect(() => remote.FireServer("drink"));
input.InputBegan.Connect((key, processed) => {
	if (processed || blocked()) return;
	if (key.KeyCode === Enum.KeyCode.B) toggle();
	if (key.KeyCode === Enum.KeyCode.One && !panel.Visible) remote.FireServer("drink");
});
remote.OnClientEvent.Connect((message: string, data: number | Vector3) => {
	if (typeIs(data, "Vector3")) {
		if (!blocked()) show(true, data);
		return;
	}
	if (message === "已使用補血藥水") cue("heal");
	else if (message === "補血藥水 +1") cue("coin");
	else if (message.find("已裝備 ", 1, true)[0] === 1) cue("equip");
	else cue("knock");
	ready = data;
	toast.Text = message;
	toast.Visible = true;
	toastEnd = os.clock() + 1.6;
});
game.GetService("RunService").Heartbeat.Connect(() => {
	if (!gui.Enabled) return;
	if (shop) {
		const root = player.Character?.FindFirstChild("HumanoidRootPart");
		if (!root?.IsA("BasePart") || root.Position.sub(shop).Magnitude > ARMORY_RANGE) show(false);
	}
	if (toast.Visible && os.clock() >= toastEnd) toast.Visible = false;
	const seconds = math.ceil(ready - game.Workspace.GetServerTimeNow());
	if (panel.Visible && !shop && selected === "potion") {
		action.Text = seconds > 0 ? "冷卻 " + seconds + " 秒" : "使用";
		action.Interactable = seconds <= 0;
	}
	count.Text = seconds > 0 ? seconds + "秒" : "×" + (inventory.potions ?? 0);
});
function apply(p: Profile) {
	updateGuideTips(p);
	loaded = p.lordClass !== undefined;
	inventory = p.armory;
	wallet.Text = "金幣　" + p.coins;
	sync();
	if (panel.Visible) render();
}
fit();
profiles.ProfileChanged.OnClientEvent.Connect((p: unknown) => apply(p as Profile));
const [ok, initial] = pcall(() => profiles.GetProfile.InvokeServer() as unknown);
if (ok && initial && !loaded) apply(initial as Profile);