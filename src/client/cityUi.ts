import { styleMenu } from "./battleHud";
// 武將庫 (lord city panel): the button next to 試衣間 (or the G key) opens it. Top: 3 slot cards where the generals stand.
// Bottom: the stock. Pick a stock general, then press a slot to put it there (a full city swaps the one in that slot back
// to the stock); press 收回 on a slot general to take it back. Every change first shows 總收入：每分鐘 X → Y 金 and waits
// for 確定. The client only sends intents (CityNet); the roster the server sends back is the truth.
import { assignToSlot, CITY_SLOTS, goldPerMin, incomePerMin, landingIndex, recallFromSlot, type CitySave, type OwnedGeneral } from "shared/city";
import { COUNTRY_INFO, RAW_CHARACTERS } from "shared/combat/data";
import { getCityRemotes, type CityRoster } from "shared/cityNet";
import { factionColor } from "shared/factionColor";
import { BLACK, button, frame, GREY, text } from "./ui";

const Players = game.GetService("Players");
const UserInputService = game.GetService("UserInputService");
const Workspace = game.GetService("Workspace");

/** Panel size in pixels; the slot cards and the stock box are laid out inside it. */
const touch = UserInputService.TouchEnabled;
let compact = false;
let panelWidth = 600;
let slotWidth = 184;
const SLOT_GAP = 10;
let slotTop = 84;
let slotHeight = 150;
let stockTop = 270;
let stockHeight = 118;
let rowHeight = 30;
const TOGGLE_KEY = Enum.KeyCode.G;
/** Seconds the offline-income notice stays on screen. */
const TOAST_SECONDS = 4;

const PANEL_COLOR = Color3.fromRGB(26, 24, 32);
const CARD = Color3.fromRGB(34, 30, 40);
const ROW = Color3.fromRGB(52, 48, 60);
const ROW_SELECTED = Color3.fromRGB(122, 94, 38);
const BUTTON = Color3.fromRGB(40, 40, 48);
const GOLD_TEXT = Color3.fromRGB(255, 214, 120);
const CONFIRM = Color3.fromRGB(60, 110, 60);
const CANCEL = Color3.fromRGB(110, 60, 60);

/** A change waiting for 確定. */
type Pending = { kind: "assign"; uid: string; slot: number } | { kind: "recall"; uid: string };

const player = Players.LocalPlayer;
const remotes = getCityRemotes();

const gui = new Instance("ScreenGui");
gui.Name = "CityUi";
gui.ResetOnSpawn = false;
gui.DisplayOrder = 25;
gui.Parent = player.WaitForChild("PlayerGui");

const area = frame(gui, UDim2.fromScale(1, 1), UDim2.fromOffset(0, 0), PANEL_COLOR, 1);
area.Name = "RosterArea";
const panel = frame(area, UDim2.fromOffset(600, 400), UDim2.fromScale(0.5, 0.5), PANEL_COLOR, 0.05);
panel.AnchorPoint = new Vector2(0.5, 0.5);
panel.Visible = false;
panel.Active = true;
const scale = new Instance("UIScale");
scale.Parent = panel;

let open = false;
let roster: CityRoster | undefined;
let selected: string | undefined;
let pending: Pending | undefined;

function charDef(charId: string) {
	return RAW_CHARACTERS.find((d) => d.id === charId);
}

function nameOfCharId(charId: string): string {
	return charDef(charId)?.name ?? charId;
}

function generalOf(r: CityRoster, uid: string): OwnedGeneral | undefined {
	return r.generals.find((g) => g.uid === uid);
}

function nameOfUid(r: CityRoster, uid: string): string {
	const g = generalOf(r, uid);
	return g !== undefined ? nameOfCharId(g.charId) : "?";
}

/** Stock: owned generals that are not standing in a slot. */
function stockOf(r: CityRoster): OwnedGeneral[] {
	return r.generals.filter((g) => !r.slots.includes(g.uid));
}

function setOpen(value: boolean): void {
	open = value;
	player.SetAttribute("RosterOpen", open);
	selected = undefined;
	pending = undefined;
	if (open) remotes.RequestRoster.FireServer();
	render();
}

/** The city as the roster shows it. The client does not know the settle times: it only previews income, so they are 0. */
function cityOf(r: CityRoster): CitySave {
	return { slots: r.slots.map((uid) => ({ uid, settledAt: 0, remainder: 0 })) };
}

/** Income before and after a pending change; after is undefined when the change cannot be made. */
function previewOf(r: CityRoster, action: Pending): { before: number; after: number | undefined } {
	const city = cityOf(r);
	const after = action.kind === "assign" ? assignToSlot(city, r.generals, action.uid, action.slot, 0) : recallFromSlot(city, r.generals, action.uid, 0);
	return { before: incomePerMin(city, r.generals), after: after !== undefined ? incomePerMin(after.city, r.generals) : undefined };
}

function confirmText(r: CityRoster, action: Pending): string {
	if (action.kind === "recall") return `${nameOfUid(r, action.uid)} 收回庫存`;
	const occupant = r.slots[action.slot] as string | undefined;
	const full = r.slots.size() >= CITY_SLOTS && !r.slots.includes(action.uid);
	const swap = full && occupant !== undefined ? `（${nameOfUid(r, occupant)} 回庫存）` : "";
	const landing = landingIndex(cityOf(r).slots, action.uid, action.slot);
	return `${nameOfUid(r, action.uid)} 放到第 ${landing + 1} 格${swap}`;
}

function sendPending(action: Pending): void {
	if (action.kind === "assign") remotes.Assign.FireServer(action.uid, action.slot);
	else remotes.Recall.FireServer(action.uid);
	pending = undefined;
	selected = undefined;
	render();
}

function buildSlotCard(r: CityRoster, index: number): void {
	const x = 16 + index * (slotWidth + SLOT_GAP);
	const card = frame(panel, UDim2.fromOffset(slotWidth, slotHeight), UDim2.fromOffset(x, slotTop), CARD, 0.05);
	const uid = r.slots[index] as string | undefined;
	const general = uid !== undefined ? generalOf(r, uid) : undefined;
	if (!compact) text(card, `第 ${index + 1} 格`, UDim2.fromOffset(slotWidth - 16, 22), UDim2.fromOffset(8, 6));

	if (general === undefined) {
		text(card, compact ? `第 ${index + 1} 格` : "空位", UDim2.fromOffset(slotWidth - 16, compact ? 26 : 46), UDim2.fromOffset(8, compact ? 2 : 34));
	} else {
		const def = charDef(general.charId);
		const stroke = new Instance("UIStroke");
		stroke.Color = def !== undefined ? factionColor(def.country) : BLACK;
		stroke.Thickness = 2;
		stroke.Parent = card;
		text(card, nameOfCharId(general.charId), UDim2.fromOffset(slotWidth - 16, compact ? 26 : 46), UDim2.fromOffset(8, compact ? 2 : 34));
		const country = def !== undefined ? COUNTRY_INFO[def.country].name : "";
		text(card, `${country}${general.bound ? "・本命" : ""}　每分鐘 ${goldPerMin(general.mutationId)} 金`, UDim2.fromOffset(slotWidth - 16, 22), UDim2.fromOffset(8, compact ? 28 : 84));
	}

	const pick = selected;
	let label = "空位";
	let color = GREY;
	let action: (() => void) | undefined;
	if (pick !== undefined) {
		label = general !== undefined ? "換成這位" : "放到這格";
		color = general !== undefined ? BUTTON : CONFIRM;
		action = () => {
			pending = { kind: "assign", uid: pick, slot: index };
			render();
		};
	} else if (general !== undefined) {
		label = "收回";
		color = BUTTON;
		action = () => {
			pending = { kind: "recall", uid: general.uid };
			render();
		};
	}
	const actionButton = button(card, label, UDim2.fromOffset(slotWidth - 16, compact ? 44 : 30), UDim2.fromOffset(8, compact ? 52 : 110), color);
	actionButton.TextColor3 = GOLD_TEXT;
	if (action !== undefined) actionButton.Activated.Connect(action);
}

function buildStock(r: CityRoster): void {
	const stock = stockOf(r);
	const scroll = new Instance("ScrollingFrame");
	scroll.Size = UDim2.fromOffset(panelWidth - 32, stockHeight);
	scroll.Position = UDim2.fromOffset(16, stockTop);
	scroll.BackgroundColor3 = CARD;
	scroll.BackgroundTransparency = 0.05;
	scroll.BorderSizePixel = 0;
	scroll.ScrollBarThickness = 6;
	scroll.CanvasSize = new UDim2(0, 0, 0, 0);
	scroll.AutomaticCanvasSize = Enum.AutomaticSize.Y;
	scroll.Parent = panel;
	const layout = new Instance("UIListLayout");
	layout.Padding = new UDim(0, 4);
	layout.SortOrder = Enum.SortOrder.LayoutOrder;
	layout.Parent = scroll;

	if (stock.size() === 0) {
		text(scroll, "庫存沒有武將", UDim2.fromOffset(panelWidth - 32, rowHeight), UDim2.fromOffset(0, 0));
		return;
	}
	for (let i = 0; i < stock.size(); i++) {
		const g = stock[i];
		const def = charDef(g.charId);
		const country = def !== undefined ? COUNTRY_INFO[def.country].name : "";
		const row = button(
			scroll,
			`${nameOfCharId(g.charId)}（${country}）${g.bound ? "・本命" : ""}`,
			UDim2.fromOffset(panelWidth - 44, rowHeight),
			UDim2.fromOffset(0, 0),
			selected === g.uid ? ROW_SELECTED : ROW,
		);
		row.LayoutOrder = i;
		row.Activated.Connect(() => {
			selected = selected === g.uid ? undefined : g.uid;
			pending = undefined;
			render();
		});
	}
}

function buildConfirm(r: CityRoster, action: Pending): void {
	const bar = frame(panel, UDim2.fromOffset(panelWidth - 32, stockHeight), UDim2.fromOffset(16, stockTop), ROW, 0);
	bar.ZIndex = 2;
	const preview = previewOf(r, action);
	text(bar, confirmText(r, action), UDim2.fromOffset(panelWidth - 48, compact ? 21 : 28), UDim2.fromOffset(8, compact ? 1 : 8)).ZIndex = 3;
	const incomeLine =
		preview.after !== undefined
			? `總收入：每分鐘 ${preview.before} → ${preview.after} 金`
			: `總收入：每分鐘 ${preview.before} 金（放不下，無法放入）`;
	text(bar, incomeLine, UDim2.fromOffset(panelWidth - 48, compact ? 21 : 30), UDim2.fromOffset(8, compact ? 24 : 44)).ZIndex = 3;
	const confirmSize = compact ? UDim2.fromOffset(panelWidth / 2 - 28, 44) : UDim2.fromOffset(180, 36);
	const ok = button(bar, "確定", confirmSize, UDim2.fromOffset(compact ? 8 : 120, compact ? 48 : 78), preview.after !== undefined ? CONFIRM : GREY);
	ok.ZIndex = 3;
	const cancel = button(bar, "取消", confirmSize, UDim2.fromOffset(compact ? panelWidth / 2 - 12 : 308, compact ? 48 : 78), CANCEL);
	cancel.ZIndex = 3;
	if (preview.after !== undefined) ok.Activated.Connect(() => sendPending(action));
	cancel.Activated.Connect(() => {
		pending = undefined;
		render();
	});
}

function render(): void {
	for (const child of panel.GetChildren()) {
		if (child !== scale) child.Destroy();
	}
	panel.Visible = open;
	if (!open) return;

	text(panel, "武將庫", UDim2.fromOffset(compact ? 76 : 200, compact ? 24 : 34), UDim2.fromOffset(16, compact ? 12 : 8));
	const close = button(panel, "×", compact ? UDim2.fromOffset(44, 44) : UDim2.fromOffset(36, 34), UDim2.fromOffset(panelWidth - 52, compact ? 2 : 8), BUTTON);
	close.Activated.Connect(() => setOpen(false));

	const r = roster;
	if (r === undefined) {
		text(panel, "讀取中…", UDim2.fromOffset(panelWidth - 32, 40), UDim2.fromOffset(16, compact ? 100 : 180));
		return;
	}
	if (selected !== undefined && generalOf(r, selected) === undefined) selected = undefined;
	if (selected !== undefined && r.slots.includes(selected)) selected = undefined;

	const income = incomePerMin(cityOf(r), r.generals);
	if (compact) text(panel, `每分鐘 ${income} 金`, UDim2.fromOffset(panelWidth - 164, 20), UDim2.fromOffset(98, 25));
	else text(panel, `總收入：每分鐘 ${income} 金`, UDim2.fromOffset(panelWidth - 32, 26), UDim2.fromOffset(16, 46));
	const goldLabel = text(panel, `金幣 ${r.gold}`, UDim2.fromOffset(compact ? panelWidth - 164 : 200, compact ? 21 : 34), compact ? UDim2.fromOffset(98, 3) : UDim2.fromOffset(332, 8));
	goldLabel.TextColor3 = GOLD_TEXT;
	goldLabel.TextXAlignment = Enum.TextXAlignment.Right;
	for (let i = 0; i < CITY_SLOTS; i++) buildSlotCard(r, i);
	text(panel, compact ? (pending ? "確認調整" : selected ? "點格子放入武將" : "先選武將，再點格子") : "庫存（先點一位武將，再點上方的格子放入）", UDim2.fromOffset(panelWidth - 32, 22), UDim2.fromOffset(16, stockTop - 26));
	if (pending !== undefined) buildConfirm(r, pending);
	else buildStock(r);
}

// Keep full-size touch targets and let the inventory use the remaining height.
function resizeRoster(): void {
	const size = area.AbsoluteSize;
	if (size.X <= 0 || size.Y <= 0) return;
	compact = touch || size.X < 616 || size.Y < 416;
	const factor = math.min(1, size.X / 320, size.Y / 288);
	scale.Scale = factor;
	panelWidth = math.min(600, math.floor(size.X / factor) - 12);
	const height = compact ? math.min(400, math.floor(size.Y / factor) - 12) : 400;
	slotWidth = math.floor((panelWidth - 32 - 2 * SLOT_GAP) / 3);
	slotTop = compact ? 48 : 84;
	slotHeight = compact ? 100 : 150;
	stockTop = compact ? 176 : 270;
	stockHeight = height - stockTop - (compact ? 6 : 12);
	rowHeight = compact ? 44 : 30;
	panel.Size = UDim2.fromOffset(panelWidth, height);
	render();
}
area.GetPropertyChangedSignal("AbsoluteSize").Connect(resizeRoster);
resizeRoster();

const menuGui = new Instance("ScreenGui");
menuGui.Name = "CityMenu";
menuGui.ResetOnSpawn = false;
menuGui.Parent = player.WaitForChild("PlayerGui");
const menuButton = button(menuGui, "武將庫 (G)", UDim2.fromOffset(120, 44), UDim2.fromOffset(137, 68), BUTTON);
menuButton.Name = "RosterButton";
menuButton.TextColor3 = GOLD_TEXT;
menuButton.Activated.Connect(() => setOpen(!open));

// Hidden during the first-minute tutorial (LocalPlayer attribute InTutorial, set by tutorialUi.client.ts); G and 鎖門 are off too.
function inTutorial(): boolean {
	return player.GetAttribute("InTutorial") === true;
}
menuButton.Visible = !inTutorial();

/** The plot model whose OwnerUserId is this player, or undefined. */
function ownPlotModel(): Model | undefined {
	const world = Workspace.FindFirstChild("World");
	if (world === undefined) return undefined;
	for (const child of world.GetChildren()) {
		if (child.IsA("Model") && child.GetAttribute("OwnerUserId") === player.UserId) return child;
	}
	return undefined;
}

// 鎖門 button (lord only): lock when open, 解鎖 while locked, a dim countdown while forced open. The state is read from
// the plot model attributes GateKind / GateUntil (server clock) that gateService writes; the server checks every press.
const gateButton = button(menuGui, "鎖門", UDim2.fromOffset(120, 44), UDim2.fromOffset(265, 68), CONFIRM);
if (touch) {
	menuButton.Text = "武將庫";
	menuButton.Size = UDim2.fromOffset(84, 44);
	menuButton.Position = UDim2.fromOffset(100, 68);
	gateButton.Size = UDim2.fromOffset(112, 44);
	gateButton.Position = UDim2.fromOffset(192, 68);
}
styleMenu(menuButton);
styleMenu(gateButton);
gateButton.TextColor3 = GOLD_TEXT;
gateButton.Visible = false;
gateButton.Activated.Connect(() => {
	const model = ownPlotModel();
	if (model === undefined) return;
	const kind = model.GetAttribute("GateKind");
	// GateKind is unset until the gate first changes, so anything but locked / forcedOpen counts as open.
	if (kind === "locked") remotes.UnlockGate.FireServer();
	else if (kind !== "forcedOpen") remotes.LockGate.FireServer();
});

function refreshGateButton(): void {
	const model = ownPlotModel();
	if (model === undefined || inTutorial()) {
		gateButton.Visible = false;
		return;
	}
	gateButton.Visible = true;
	const kind = model.GetAttribute("GateKind");
	const rawUntil = model.GetAttribute("GateUntil");
	const endsAt = typeIs(rawUntil, "number") ? rawUntil : 0;
	const left = math.max(0, math.ceil(endsAt - Workspace.GetServerTimeNow()));
	if (kind === "locked") {
		gateButton.Text = `解鎖 ${left}`;
		gateButton.BackgroundColor3 = CANCEL;
	} else if (kind === "forcedOpen") {
		gateButton.Text = `${left} 秒後可再鎖`;
		gateButton.BackgroundColor3 = GREY;
	} else {
		gateButton.Text = "鎖門";
		gateButton.BackgroundColor3 = CONFIRM;
	}
}

task.spawn(() => {
	while (true) {
		refreshGateButton();
		task.wait(0.25);
	}
});
player.GetAttributeChangedSignal("InTutorial").Connect(() => {
	menuButton.Visible = !inTutorial();
	refreshGateButton();
});

UserInputService.InputBegan.Connect((input, processed) => {
	if (processed || input.KeyCode !== TOGGLE_KEY || inTutorial()) return;
	setOpen(!open);
});

// Roster pushes (the server also pushes one when online income lands) keep a pending confirmation: sendPending clears it.
remotes.Roster.OnClientEvent.Connect((r: unknown) => {
	roster = r as CityRoster;
	player.SetAttribute("HudIncome", roster.incomePerMin);
	player.SetAttribute("HudGold", roster.gold);
	render();
});

// Offline income notice: a short line at the top that goes away after TOAST_SECONDS.
const toastGui = new Instance("ScreenGui");
toastGui.Name = "CityToast";
toastGui.ResetOnSpawn = false;
toastGui.DisplayOrder = 26;
toastGui.Parent = player.WaitForChild("PlayerGui");
const toast = text(toastGui, "", new UDim2(0.65, 0, 0, 32), new UDim2(0.5, 0, 0, 118), new Vector2(0.5, 0));
toast.BackgroundColor3 = PANEL_COLOR;
toast.BackgroundTransparency = 0.2;
toast.TextColor3 = GOLD_TEXT;
toast.Visible = false;
let toastSeq = 0;
remotes.OfflineIncome.OnClientEvent.Connect((gold: unknown) => {
	const amount = typeIs(gold, "number") ? gold : 0;
	toastSeq++;
	const seq = toastSeq;
	toast.Text = `離線期間收入 ${amount} 金`;
	toast.Visible = true;
	task.delay(TOAST_SECONDS, () => {
		if (seq === toastSeq) toast.Visible = false;
	});
});

// Asks for the roster once at start: the server answers with it and with any offline income it kept for this player.
remotes.RequestRoster.FireServer();
