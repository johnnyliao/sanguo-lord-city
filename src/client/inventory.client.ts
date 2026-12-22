import { play as cue } from "./sfx";
import { placeQuickSlots } from "./mobileControls";
import { updateGuideTips } from "./guideTips";
import { itemIcon } from "./inventoryIcons";
import {
	ARMS, ARMORY_RANGE, ITEMS, ITEM_IDS, QUICK_SLOTS, cleanQuick, itemCount, itemId, type Arm, type ArmorySave, type ItemId,
} from "shared/armory";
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
interface QuickSlot {
	button: TextButton;
	edge: UIStroke;
	icon?: ViewportFrame;
	count: TextLabel;
	id: string;
}
function quickSlot(parent: Instance, i: number, x: number, w: number, h: number): QuickSlot {
	const b = button(parent, "Slot" + (i + 1), "", x, 1, w, h, navy, "736549");
	const key = label(b, tostring(i + 1), 1, 1, 14, 16, 13, "D5DAE2");
	const amount = label(b, "", 0, 0, 0, 0, 15);
	amount.AnchorPoint = new Vector2(0, 1);
	amount.Position = UDim2.fromScale(0, 1);
	amount.Size = new UDim2(1, 0, 0, 17);
	amount.TextStrokeTransparency = 0.4;
	key.ZIndex = amount.ZIndex = 3;
	return { button: b, edge: b.FindFirstChildOfClass("UIStroke")!, count: amount, id: "?" };
}
const slots = new Array<QuickSlot>();
for (let i = 0; i < QUICK_SLOTS; i++) slots.push(quickSlot(bar, i, 86 + i * 59, 54, 56));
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
let ready: Partial<Record<ItemId, number>> = {};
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
// Quick bar editor: pick an item, then tap a slot. The same item again takes it off.
const row = box(new Instance("Frame"), panel, "QuickEdit", 14, 0, 0, 0);
const rowHint = label(row, "快捷列\n選道具，再點格子", 0, 0, 0, 0, 15, "D8E4F2");
rowHint.TextXAlignment = Enum.TextXAlignment.Left;
rowHint.TextWrapped = rowHint.TextScaled = true;
new Instance("UITextSizeConstraint", rowHint).MaxTextSize = 15;
const rowSlots = new Array<QuickSlot>();
for (let i = 0; i < QUICK_SLOTS; i++) rowSlots.push(quickSlot(row, i, 0, 46, 46));
const footer = box(new Instance("Frame"), panel, "Details", 14, 0, 0, 68, "25344B");
const detail = label(footer, "", 12, 5, 0, 26, 19);
const description = label(footer, "", 12, 32, 0, 32, 15, "D8E4F2");
detail.TextXAlignment = description.TextXAlignment = Enum.TextXAlignment.Left;
description.TextWrapped = description.TextScaled = true;
new Instance("UITextSizeConstraint", description).MaxTextSize = 16;
const action = button(footer, "Action", "", 0, 10, 108, 48, "A93141");
const cells = new Array<TextButton>();
const edges = new Array<UIStroke>();
const contents = new Array<Frame>();
let selected = "";
let previous = "";
function secondsLeft(id: ItemId) {
	return math.ceil((ready[id] ?? 0) - game.Workspace.GetServerTimeNow());
}
function updateAction() {
	const id = itemId(selected);
	const arm = ARMS.find((a) => a.id === selected);
	const equipped = arm !== undefined && arm.id === inventory.equipped;
	const wait = id ? secondsLeft(id) : 0;
	const none = id !== undefined && itemCount(inventory, id) < 1;
	const usable = shop !== undefined || (id ? wait <= 0 && !none : !equipped);
	action.Visible = id !== undefined || arm !== undefined;
	action.Interactable = action.AutoButtonColor = usable;
	action.Text = shop && id ? ITEMS[id].price + " 金幣購買" : id ? none ? "沒有了" : wait > 0 ? "冷卻 " + wait + " 秒" : "使用"
		: equipped ? "已裝備" : "換上";
	action.BackgroundColor3 = rgb(equipped ? "266058" : !usable ? "4A5262" : id ? "AE3549" : "DE9B41");
	action.TextColor3 = rgb(!id && !equipped ? "241C19" : "FFF6E6");
}
function updateSelection() {
	const arm = ARMS.find((a) => a.id === selected);
	const id = itemId(selected);
	const color = (name: string) => {
		const item = itemId(name);
		return item ? ITEMS[item].color : ARMS.find((a) => a.id === name)?.color;
	};
	detail.Text = id ? ITEMS[id].name + "  ×" + itemCount(inventory, id) : arm ? arm.name : "背包還是空的";
	detail.TextColor3 = rgb(color(selected) ?? gold);
	description.Text = id ? ITEMS[id].note + " · 冷卻 " + ITEMS[id].cooldown + " 秒"
		: arm ? arm.label + "  ·  攻擊力 +" + arm.bonus + "%" : "到主城兵器部或道具商店選購";
	updateAction();
	cells.forEach((cell, i) => {
		const on = selected !== "" && cell.Name === selected;
		edges[i].Thickness = on ? 3 : 1;
		edges[i].Color = rgb(on ? "FFDC80" : color(cell.Name) ?? "30435A");
	});
	for (const slot of rowSlots) {
		const on = slot.id !== "" && slot.id === selected;
		slot.edge.Thickness = on ? 3 : 1.5;
		slot.edge.Color = rgb(on ? "FFDC80" : color(slot.id) ?? "736549");
	}
}
/** Redraws a slot only when its item changes; counts and cooldowns are refreshed by updateCounts. */
function drawQuick() {
	const quick = cleanQuick(inventory.quick);
	for (const list of [slots, rowSlots]) {
		list.forEach((slot, i) => {
			if (slot.id === quick[i]) return;
			slot.id = quick[i];
			slot.icon?.Destroy();
			slot.icon = undefined;
			const id = itemId(slot.id);
			slot.button.BackgroundColor3 = rgb(id ? ITEMS[id].bg : navy);
			slot.button.BackgroundTransparency = id ? 0 : 0.15;
			slot.edge.Color = rgb(id ? ITEMS[id].color : "736549");
			if (!id) return;
			slot.icon = itemIcon(slot.button, id);
			slot.icon.Size = UDim2.fromScale(0.8, 0.8);
			slot.icon.Position = UDim2.fromScale(0.5, 0.4);
		});
	}
}
function updateCounts() {
	for (const list of [slots, rowSlots]) {
		for (const slot of list) {
			const id = itemId(slot.id);
			const wait = id ? secondsLeft(id) : 0;
			const n = id ? itemCount(inventory, id) : 0;
			slot.count.Text = !id ? "" : wait > 0 ? wait + "秒" : "×" + n;
			if (slot.icon) slot.icon.ImageTransparency = wait > 0 || n < 1 ? 0.6 : 0;
		}
	}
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
	const w = math.min(shop ? 560 : 812, width, math.max(460, math.floor(size.X * 0.82 / scale.Scale)));
	const gap = w < 500 ? 7 : 10;
	const usable = w - 28 - 2 * gap - 6;
	const columns = shop ? ITEM_IDS.size() : math.clamp(math.floor((usable + gap) / (size.Y < 430 ? 89 : 111)), 4, 6);
	const side = math.floor((usable + gap) / columns) - gap;
	const room = math.floor((size.Y - 22) / scale.Scale);
	const h = shop ? math.min(152 + side + 2 * gap, room) : math.min(654, room);
	const rowSide = w < 500 || size.Y < 430 ? 46 : 56;
	const rowSpace = shop ? 0 : rowSide + 10;
	const rowWidth = 5 * rowSide + 4 * 6;
	row.Size = UDim2.fromOffset(w - 28, rowSide + 2);
	row.Position = UDim2.fromOffset(14, h - 90 - rowSide);
	rowHint.Size = UDim2.fromOffset(w - 28 - rowWidth - 8, rowSide);
	rowSlots.forEach((slot, i) => {
		slot.button.Size = UDim2.fromOffset(rowSide, rowSide);
		slot.button.Position = UDim2.fromOffset(w - 28 - rowWidth + i * (rowSide + 6), 1);
	});
	panel.Size = UDim2.fromOffset(w, h);
	close.Position = UDim2.fromOffset(w - 82, 10);
	wallet.Position = UDim2.fromOffset(165, 10);
	wallet.Size = UDim2.fromOffset(w - 250, 40);
	wallet.TextScaled = true;
	footer.Position = UDim2.fromOffset(14, h - 80);
	footer.Size = UDim2.fromOffset(w - 28, 68);
	action.Position = UDim2.fromOffset(w - 146, 10);
	detail.Size = UDim2.fromOffset(w - 166, 26);
	description.Size = UDim2.fromOffset(w - 166, 32);
	grid.Size = UDim2.fromOffset(w - 28, h - 152 - rowSpace);
	grid.CanvasSize = UDim2.fromOffset(0, (shop ? 1 : math.ceil(capacity / columns)) * (side + gap) + gap);
	cells.forEach((cell, i) => {
		cell.Size = UDim2.fromOffset(side, side);
		cell.Position = UDim2.fromOffset(gap + i % columns * (side + gap), gap + math.floor(i / columns) * (side + gap));
	});
}
new Instance("UITextSizeConstraint", wallet).MaxTextSize = 18;
function render() {
	const owned = ARMS.filter((a) => inventory.owned.includes(a.id));
	const held = ITEM_IDS.filter((id) => itemCount(inventory, id) > 0);
	const list: (Arm | ItemId)[] = shop ? [...ITEM_IDS] : [...owned, ...held];
	const quick = cleanQuick(inventory.quick);
	row.Visible = !shop;
	heading.Text = shop ? "道具商店" : "主公背包";
	counter.Text = shop ? "主城市集" : "已用 " + list.size() + " / " + capacity + " 格";
	const chosen = itemId(selected);
	const valid = chosen ? shop !== undefined || held.includes(chosen) || quick.includes(chosen)
		: !shop && owned.some((a) => a.id === selected);
	if (!valid) selected = shop ? ITEM_IDS[0] : inventory.equipped ?? owned[0]?.id ?? held[0] ?? "";
	const signature = (shop ? "shop" : "bag") + inventory.owned.join(",") + ":" + (inventory.equipped ?? "") + ":" +
		ITEM_IDS.map((id) => tostring(itemCount(inventory, id))).join(",");
	if (signature !== previous) {
		previous = signature;
		cells.forEach((cell, i) => {
			const entry = list[i] as Arm | ItemId | undefined;
			const id = itemId(entry);
			const arm = id ? undefined : entry as Arm | undefined;
			const content = contents[i];
			const badgeText = id ? shop ? ITEMS[id].price + " 金" : "×" + itemCount(inventory, id)
				: arm && arm.id === inventory.equipped ? "裝備中" : undefined;
			const name = id ?? arm?.id;
			const key = name === undefined ? "empty" : name + (badgeText ?? "");
			cell.Visible = !shop || i < ITEM_IDS.size();
			if (content.GetAttribute("Item") === key) return;
			content.SetAttribute("Item", key);
			content.ClearAllChildren();
			cell.Active = cell.AutoButtonColor = name !== undefined;
			cell.Name = name ?? "Empty" + (i + 1);
			cell.BackgroundColor3 = rgb(id ? ITEMS[id].bg : arm ? ["334353", "183E60", "594124", "582638"][arm.tier - 1] : "182538");
			if (entry === undefined) return;
			const icon = itemIcon(content, entry);
			const iconScale = arm?.kind === "spear" ? 0.94 : 0.79;
			icon.Size = UDim2.fromScale(iconScale, iconScale);
			icon.Position = UDim2.fromScale(0.5, arm?.kind === "spear" ? 0.418 : 0.407);
			const title = label(content, id ? ITEMS[id].name : arm!.name, 0, 0, 0, 0, 16, id ? ITEMS[id].color : arm!.color);
			title.Size = UDim2.fromScale(0.94, 0.21);
			title.Position = UDim2.fromScale(0.03, 0.765);
			title.TextScaled = true;
			new Instance("UITextSizeConstraint", title).MaxTextSize = 17;
			if (badgeText !== undefined) {
				const badge = box(new Instance("Frame"), content, "Badge", 0, 0, 0, 0, id ? "101A2A" : "0D6959");
				badge.Position = UDim2.fromScale(0.02, 0.02);
				badge.Size = UDim2.fromScale(0.45, 0.21);
				const status = label(badge, badgeText, 0, 0, 0, 0, 14, "FFF9CF");
				status.Size = UDim2.fromScale(1, 1);
				status.TextScaled = true;
				new Instance("UITextSizeConstraint", status).MaxTextSize = 14;
			}
		});
	}
	drawQuick();
	updateSelection();
	fit();
}
action.Activated.Connect(() => {
	const id = itemId(selected);
	if (shop) {
		if (id) remote.FireServer("buy", id);
	} else if (id) {
		remote.FireServer("use", id);
		if (id !== "potion") show(false);
	} else if (selected !== "" && selected !== inventory.equipped) remote.FireServer("equip", selected);
});
rowSlots.forEach((slot, i) => slot.button.Activated.Connect(() => {
	const id = itemId(selected);
	if (id) remote.FireServer("quick", slot.id === id ? "" : id, i);
	else if (slot.id !== "") {
		selected = slot.id;
		updateSelection();
	}
}));
function blocked() {
	return !loaded || player.GetAttribute("InTutorial") === true || player.GetAttribute("RosterOpen") === true ||
		player.GetAttribute("ArmoryOpen") === true || player.GetAttribute("FieldInputLocked") === true ||
		game.Workspace.GetAttribute("LookPreviewActive") === true;
}
/** Hidden behind the open bag, and while the recruit card shows its buttons in the same place. */
function syncBar() {
	bar.Visible = !panel.Visible && player.GetAttribute("RecruitCardOpen") !== true;
}
function show(open: boolean, anchor?: Vector3) {
	if (panel.Visible !== open) cue("click");
	shop = anchor;
	panel.Visible = shade.Visible = open;
	syncBar();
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
player.GetAttributeChangedSignal("RecruitCardOpen").Connect(syncBar);
for (const key of ["InTutorial", "RosterOpen", "ArmoryOpen", "FieldInputLocked"]) player.GetAttributeChangedSignal(key).Connect(sync);
game.Workspace.GetAttributeChangedSignal("LookPreviewActive").Connect(sync);
gui.GetPropertyChangedSignal("AbsoluteSize").Connect(fit);
player.CharacterRemoving.Connect(() => show(false));
bag.Activated.Connect(toggle);
close.Activated.Connect(() => show(false));
shade.Activated.Connect(() => show(false));
function useSlot(i: number, tapped: boolean) {
	const id = slots[i].id;
	if (itemId(id)) remote.FireServer("use", id);
	else if (tapped) toggle();
}
slots.forEach((slot, i) => slot.button.Activated.Connect(() => useSlot(i, true)));
const keys = [Enum.KeyCode.One, Enum.KeyCode.Two, Enum.KeyCode.Three, Enum.KeyCode.Four, Enum.KeyCode.Five];
input.InputBegan.Connect((key, processed) => {
	if (processed || blocked()) return;
	if (key.KeyCode === Enum.KeyCode.B) toggle();
	const slot = keys.findIndex((k) => k === key.KeyCode);
	if (slot >= 0 && !panel.Visible) useSlot(slot, false);
});
remote.OnClientEvent.Connect((message: string, data: Partial<Record<ItemId, number>> | Vector3, sound?: string) => {
	if (typeIs(data, "Vector3")) {
		if (!blocked()) show(true, data);
		return;
	}
	cue(sound ?? "knock");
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
	updateCounts();
	if (panel.Visible && !shop) updateAction();
});
function apply(p: Profile) {
	updateGuideTips(p);
	loaded = p.lordClass !== undefined;
	inventory = p.armory;
	wallet.Text = "金幣　" + p.coins;
	drawQuick();
	sync();
	if (panel.Visible) render();
}
fit();
profiles.ProfileChanged.OnClientEvent.Connect((p: unknown) => apply(p as Profile));
const [ok, initial] = pcall(() => profiles.GetProfile.InvokeServer() as unknown);
if (ok && initial && !loaded) apply(initial as Profile);