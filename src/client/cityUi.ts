import { play as cue } from "./sfx";
import { openMerge, closeMerge } from "./mergeUi";
import { SUPPORT } from "shared/companionRules";
import { styleMenu } from "./battleHud";
// 武將庫 (lord city panel): the roster button (or the G key) opens it. Top: 4 slot cards where the generals stand.
// Bottom: the stock. Pick a stock general, then press a slot to put it there (a full city swaps the one in that slot back
// to the stock); press 收回 on a slot general to take it back. Every change first shows 總收入：每分鐘 X → Y 金 and waits
// for 確定. The client only sends intents (CityNet); the roster the server sends back is the truth.
import { assignToSlot, CITY_SLOTS, FOURTH_SLOT_COST, goldPerMin, incomePerMin, landingIndex, recallFromSlot, type CitySave, type OwnedGeneral } from "shared/city";
import { COUNTRY_INFO, RAW_CHARACTERS } from "shared/combat/data";
import { getCityRemotes, type CityRoster } from "shared/cityNet";
import { factionColor } from "shared/factionColor";
import { portraitFor } from "./artIds";
import { MUTATIONS, mutationRates, mutationDef } from "shared/mutationRules";
import { button, frame, GREY, text } from "./ui";

const Players = game.GetService("Players");
const UserInputService = game.GetService("UserInputService");
const Workspace = game.GetService("Workspace");

/** Panel size in pixels; the slot cards and the stock box are laid out inside it. */
let short = false;
let compact = false;
let panelWidth = 600;
let slotWidth = 184;
let slotGap = 10;
let slotTop = 84;
let slotHeight = 150;
let stockTop = 270;
let stockHeight = 118;
let rowHeight = 30;
const TOGGLE_KEY = Enum.KeyCode.G;
/** Seconds the offline-income notice stays on screen. */
const TOAST_SECONDS = 4;

const PANEL_COLOR = Color3.fromHex("112238");
const CARD = Color3.fromHex("203951");
const ROW = Color3.fromHex("233e57");
const INK = Color3.fromHex("0b192b");
const EDGE = Color3.fromHex("42617c");
const MUTED = Color3.fromHex("b7cee1");
const MINT = Color3.fromHex("72efc6");
const BRASS = Color3.fromHex("b69253");
const JADE = Color3.fromHex("167d73");
function offset(x: number, y: number) { return UDim2.fromOffset(x, y); }

function trim(box: GuiObject, color: Color3, radius = 9) {
	const corner = new Instance("UICorner");
	corner.CornerRadius = new UDim(0, radius);
	corner.Parent = box;
	const border = new Instance("UIStroke");
	border.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
	border.Color = color;
	border.Parent = box;
}
function wash(box: GuiObject, top: Color3, bottom: Color3) {
	box.BackgroundColor3 = Color3.fromRGB(255, 255, 255);
	const grad = new Instance("UIGradient");
	grad.Color = new ColorSequence(top, bottom);
	grad.Rotation = 90;
	grad.Parent = box;
}
function caption(parent: Instance, value: string, x: number, y: number, w: number, h: number, color: Color3, left = false) {
	const t = text(parent, value, offset(w, h), offset(x, y));
	t.TextColor3 = color;
	t.TextStrokeTransparency = 1;
	if (left) t.TextXAlignment = Enum.TextXAlignment.Left;
	return t;
}
function command(parent: Instance, title: string, x: number, y: number, w: number, h: number, color: Color3, size = 17) {
	const btn = button(parent, title, offset(w, h), offset(x, y), color);
	btn.BackgroundTransparency = 0;
	const cap = new Instance("UITextSizeConstraint");
	cap.MaxTextSize = size;
	cap.Parent = btn;
	return btn;
}
function portrait(parent: Instance, g: OwnedGeneral, x: number, y: number, size: number) {
	const country = charDef(g.charId)?.country;
	const hue = country ? factionColor(country) : BRASS;
	const icon = new Instance("ImageLabel");
	icon.Size = offset(size, size);
	icon.Position = offset(x, y);
	icon.Image = portraitFor(g.charId) ?? "";
	icon.ScaleType = Enum.ScaleType.Crop;
	icon.BackgroundColor3 = INK.Lerp(hue, 0.36);
	icon.BorderSizePixel = 0;
	icon.Parent = parent;
	trim(icon, hue.Lerp(GOLD_TEXT, 0.36), math.floor(size / 4));
}
function titleOf(g: OwnedGeneral) {
	const rank = g.mutationId === "normal" ? "" : mutationDef(g.mutationId).name;
	return rank + nameOfCharId(g.charId);
}
const BUTTON = Color3.fromRGB(40, 40, 48);
const GOLD_TEXT = Color3.fromRGB(255, 214, 120);
const CONFIRM = Color3.fromRGB(60, 110, 60);
const CANCEL = Color3.fromRGB(110, 60, 60);

/** A change waiting for 確定. */
type Pending = { kind: "unlock" } | { kind: "assign"; uid: string; slot: number } | { kind: "recall"; uid: string };

const player = Players.LocalPlayer;
const remotes = getCityRemotes();

const gui = new Instance("ScreenGui");
gui.Name = "CityUi";
gui.ResetOnSpawn = false;
gui.DisplayOrder = 25;
gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling;
gui.Parent = player.WaitForChild("PlayerGui");

const area = frame(gui, UDim2.fromScale(1, 1), UDim2.fromOffset(0, 0), PANEL_COLOR, 1);
area.Name = "RosterArea";
area.BackgroundColor3 = Color3.fromHex("050c17");
const panel = frame(area, UDim2.fromOffset(600, 400), UDim2.fromScale(0.5, 0.5), PANEL_COLOR, 0.05);
panel.AnchorPoint = new Vector2(0.5, 0.5);
panel.Visible = false;
panel.Active = true;
panel.BackgroundTransparency = 0;
const scale = new Instance("UIScale");
scale.Parent = panel;

let open = false;
let roster: CityRoster | undefined;
let selected: string | undefined;
let pending: Pending | undefined;
let scrollTop = 0;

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
	closeMerge();
	if (open !== value) cue("click");
	book = false;
	open = value;
	scrollTop = 0;
	area.BackgroundTransparency = open ? 0.38 : 1;
	area.Active = open;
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
	if (action.kind === "unlock") return { before: r.incomePerMin, after: r.gold >= FOURTH_SLOT_COST ? r.incomePerMin : undefined };
	const city = cityOf(r);
	const after = action.kind === "assign" ? assignToSlot(city, r.generals, action.uid, action.slot, 0, r.slotCapacity) : recallFromSlot(city, r.generals, action.uid, 0);
	return { before: incomePerMin(city, r.generals), after: after !== undefined ? incomePerMin(after.city, r.generals) : undefined };
}

function confirmText(r: CityRoster, action: Pending): string {
	if (action.kind === "unlock") return `花 ${FOURTH_SLOT_COST} 金永久解鎖第 4 格？`;
	if (action.kind === "recall") return `${nameOfUid(r, action.uid)} 收回庫存`;
	const occupant = r.slots[action.slot] as string | undefined;
	const full = r.slots.size() >= r.slotCapacity && !r.slots.includes(action.uid);
	const swap = full && occupant !== undefined ? `（${nameOfUid(r, occupant)} 回庫存）` : "";
	const landing = landingIndex(cityOf(r).slots, action.uid, action.slot);
	return `${nameOfUid(r, action.uid)} 放到第 ${landing + 1} 格${swap}`;
}

function sendPending(action: Pending): void {
	if (action.kind === "unlock") remotes.UnlockFourth.FireServer();
	else if (action.kind === "assign") remotes.Assign.FireServer(action.uid, action.slot);
	else remotes.Recall.FireServer(action.uid);
	pending = undefined;
	selected = undefined;
	render();
}

function buildSlotCard(r: CityRoster, index: number): void {
	const x = 16 + index * (slotWidth + slotGap);
	const card = frame(panel, offset(slotWidth, slotHeight), offset(x, slotTop), CARD, 0);
	const locked = index >= r.slotCapacity;
	const uid = r.slots[index] as string | undefined;
	const general = uid !== undefined ? generalOf(r, uid) : undefined;
	const w = slotWidth;
	const h = slotHeight;
	const small = compact || short;
	const bh = small ? 44 : 36;
	const by = h - bh - (small ? 3 : 8);
	trim(card, locked ? BRASS : selected ? MINT : general ? GOLD_TEXT : EDGE);
	wash(card, locked ? Color3.fromHex("493b33") : general ? Color3.fromHex("365677") : CARD, INK);
	if (locked) {
		caption(card, "第 4 格", 4, small ? 4 : 14, w - 8, small ? 17 : 20, GOLD_TEXT);
		caption(card, `${FOURTH_SLOT_COST} 金`, 4, small ? 26 : math.floor(by / 2), w - 8, small ? 20 : 27, GOLD_TEXT);
		command(card, "解鎖", 4, by, w - 8, bh, Color3.fromHex("956023")).Activated.Connect(() => {
			pending = { kind: "unlock" };
			render();
		});
		return;
	}
	if (general) {
		const size = math.min(w - 14, by - 55, 80);
		if (size >= 32) {
			portrait(card, general, math.floor((w - size) / 2), 5, size);
			const country = charDef(general.charId)?.country;
			if (country && w >= 122) {
				const flag = frame(card, offset(26, 26), offset(6, 6), factionColor(country).Lerp(INK, 0.36), 0);
				trim(flag, BRASS, 6);
				caption(flag, COUNTRY_INFO[country].name, 1, 3, 24, 19, GOLD_TEXT);
			}
		}
		caption(card, titleOf(general) + (general.bound ? "・本命" : ""), 3, by - 46, w - 6, 21, GOLD_TEXT);
		caption(card, `+${goldPerMin(general.mutationId)} 金/分`, 3, by - 23, w - 6, 16, MINT);
	} else {
		caption(card, `第 ${index + 1} 格`, 3, small ? 4 : 14, w - 6, 17, MUTED);
		if (by > 78) {
			const mark = frame(card, offset(32, 32), offset(w / 2 - 16, by / 2 - 10), INK, 0.15);
			trim(mark, EDGE, 5);
			mark.Rotation = 45;
			const plus = caption(mark, "+", 1, 1, 30, 28, MUTED);
			plus.Rotation = -45;
		}
	}
	const pick = selected;
	let label = "";
	let action: (() => void) | undefined;
	if (pick !== undefined) {
		label = general !== undefined ? "替換" : "放入";
		action = () => {
			pending = { kind: "assign", uid: pick, slot: index };
			render();
		};
	} else if (general !== undefined) {
		label = "收回";
		action = () => {
			pending = { kind: "recall", uid: general.uid };
			render();
		};
	}
	if (!action) {
		caption(card, "空位", 2, by + 7, w - 4, 20, MUTED);
		return;
	}
	const split = general !== undefined;
	if (general) {
		const evolve = command(card, "異變", w / 2 + 1, by, w / 2 - 4, bh, Color3.fromHex("80499c"));
		evolve.Activated.Connect(() => openMerge(area, general.uid, nameOfCharId(general.charId)));
	}
	const btn = command(card, label, 4, by, split ? w / 2 - 5 : w - 8, bh, pick ? JADE : ROW);
	btn.Activated.Connect(action);
}

const expanded = new Set<string>();
function buildStock(r: CityRoster): void {
	const groups = new Map<string, OwnedGeneral[]>();
	for (const g of stockOf(r)) {
		const key = g.charId + ":" + g.mutationId;
		const group = groups.get(key) ?? [];
		group.push(g);
		groups.set(key, group);
	}
	const stock = new Array<OwnedGeneral>();
	for (const [key, group] of groups) {
		if (expanded.has(key)) for (const g of group) stock.push(g);
		else stock.push(group.find(g => g.instanceId === r.companionId || g.uid === selected) ?? group[0]);
	}
	const activeIndex = stock.findIndex((g) => g.instanceId === r.companionId);
	if (activeIndex > 0) {
		const buddy = stock[activeIndex];
		stock.remove(activeIndex);
		stock.insert(0, buddy);
	}
	const scroll = new Instance("ScrollingFrame");
	scroll.Size = UDim2.fromOffset(panelWidth - 32, stockHeight);
	scroll.Position = UDim2.fromOffset(16, stockTop);
	scroll.BackgroundColor3 = CARD;
	scroll.BackgroundTransparency = 1;
	scroll.ScrollBarImageColor3 = BRASS;
	scroll.BorderSizePixel = 0;
	scroll.ScrollBarThickness = 6;
	const total = math.max(0, stock.size() * (rowHeight + 6) - 6);
	scroll.CanvasSize = offset(0, total);
	scroll.Parent = panel;
	scroll.CanvasPosition = new Vector2(0, math.clamp(scrollTop, 0, math.max(0, total - stockHeight)));
	scroll.GetPropertyChangedSignal("CanvasPosition").Connect(() => { scrollTop = scroll.CanvasPosition.Y; });
	const layout = new Instance("UIListLayout");
	layout.Padding = new UDim(0, 6);
	layout.SortOrder = Enum.SortOrder.LayoutOrder;
	layout.Parent = scroll;

	if (stock.size() === 0) {
		caption(scroll, "暫無庫存武將，可收回駐城武將或出城收服", 6, 13, panelWidth - 52, 20, MUTED);
		return;
	}
	for (let i = 0; i < stock.size(); i++) {
		const g = stock[i];
		const def = charDef(g.charId);
		const country = def !== undefined ? COUNTRY_INFO[def.country].name : "";
		const active = g.instanceId === r.companionId;
		const w = panelWidth - 42;
		const chosen = selected === g.uid;
		const line = frame(scroll, offset(w, rowHeight), offset(0, 0), chosen ? Color3.fromHex("55452e") : active ? Color3.fromHex("16454c") : CARD, 0);
		line.LayoutOrder = i;
		const bh = 44;
		const bw = compact ? math.clamp(math.floor((w - 120) / 3), 42, 60) : 76;
		const y = (rowHeight - bh) / 2;
		const icon = rowHeight - 12;
		portrait(line, g, 6, 6, icon);
		const start = icon + 15;
		const space = w - start - 3 * bw - 24;
		const key = g.charId + ":" + g.mutationId;
		const count = groups.get(key)!.size();
		const title = titleOf(g) + (g.bound ? "・本命" : "") + (count > 1 ? expanded.has(key) ? " #" + g.uid.sub(1, 5) : " ×" + count : "");
		caption(line, title, start, 5, space, compact ? 18 : 21, GOLD_TEXT, true);
		const detail = SUPPORT[g.charId] ?? "普攻協戰";
		caption(line, compact ? detail : active ? `${country}  ·  ${detail}  ·  不產金` : `${country}  ·  +${goldPerMin(g.mutationId)} 金/分   |   隨行：${detail}`, start, rowHeight - 24, space, 17, MUTED, true);
		const bx = w - 2 * bw - 14;
		const mx = bx - bw - 6;
		const evolve = command(line, "異變/拆", mx, y, bw, bh, Color3.fromHex("80499c"));
		evolve.Name = "Merge";
		evolve.Activated.Connect(() => openMerge(area, g.uid, nameOfCharId(g.charId)));
		if (active) caption(line, "隨行中", bx, y + 12, bw, 19, MINT);
		else {
			const pick = () => {
				selected = selected === g.uid ? undefined : g.uid;
				pending = undefined;
				render();
			};
			command(line, chosen ? "取消" : "駐城", bx, y, bw, bh, chosen ? CANCEL : Color3.fromHex("395e89")).Activated.Connect(pick);
			const pickArea = command(line, "", 0, 0, mx - 2, rowHeight, CARD);
			pickArea.BackgroundTransparency = 1;
			pickArea.Activated.Connect(pick);
		}
		if (count > 1) {
			const toggle = command(line, expanded.has(key) ? "−" : "+", 4, y, 40, bh, ROW);
			toggle.BackgroundTransparency = 0.35;
			toggle.Activated.Connect(() => {
				if (expanded.has(key)) expanded.delete(key);
				else expanded.add(key);
				render();
			});
		}
		const follow = command(line, active ? "收回" : r.companionId ? "換將" : "隨行", w - bw - 7, y, bw, bh, active ? ROW : JADE);
		follow.Activated.Connect(() => {
			selected = undefined;
			pending = undefined;
			scrollTop = 0;
			remotes.Companion.FireServer(g.uid);
		});
	}
}

function buildConfirm(r: CityRoster, action: Pending): void {
	const compact = stockHeight < 133 || panelWidth < 550;
	const bar = frame(panel, offset(panelWidth - 32, stockHeight), offset(16, stockTop), ROW, 0);
	trim(bar, BRASS);
	bar.ZIndex = 2;
	const preview = previewOf(r, action);
	text(bar, confirmText(r, action), UDim2.fromOffset(panelWidth - 48, compact ? 21 : 28), UDim2.fromOffset(8, compact ? 1 : 8)).ZIndex = 3;
	const incomeLine = action.kind === "unlock"
		? (r.gold < FOURTH_SLOT_COST ? `還差 ${FOURTH_SLOT_COST - r.gold} 金` : `解鎖後剩下 ${r.gold - FOURTH_SLOT_COST} 金`)
		: preview.after !== undefined
			? `總收入：每分鐘 ${preview.before} → ${preview.after} 金`
			: `總收入：每分鐘 ${preview.before} 金（放不下，無法放入）`;
	text(bar, incomeLine, UDim2.fromOffset(panelWidth - 48, compact ? 21 : 30), UDim2.fromOffset(8, compact ? 24 : 44)).ZIndex = 3;
	const confirmSize = compact ? UDim2.fromOffset(panelWidth / 2 - 28, 44) : UDim2.fromOffset(180, 36);
	const ok = button(bar, "確定", confirmSize, UDim2.fromOffset(compact ? 8 : panelWidth / 2 - 204, compact ? 48 : 78), preview.after !== undefined ? CONFIRM : GREY);
	ok.ZIndex = 3;
	const cancel = button(bar, "取消", confirmSize, UDim2.fromOffset(compact ? panelWidth / 2 - 12 : panelWidth / 2 - 16, compact ? 48 : 78), CANCEL);
	cancel.ZIndex = 3;
	if (preview.after !== undefined) ok.Activated.Connect(() => sendPending(action));
	cancel.Activated.Connect(() => {
		pending = undefined;
		render();
	});
}

let book = false;
let entry = "";
function renderBook(r: CityRoster, head: number) {
	const list = new Instance("ScrollingFrame");
	list.Name = "Collection";
	list.Size = offset(panelWidth - 24, panel.Size.Y.Offset - head - 52);
	list.Position = offset(12, head + 44);
	list.BackgroundTransparency = 1;
	list.ScrollBarThickness = 5;
	list.BorderSizePixel = 0;
	list.CanvasSize = offset(0, RAW_CHARACTERS.size() * 50);
	list.Parent = panel;
	const width = math.floor((panelWidth - 114) / 5);
	const held = new Set(r.generals.map(g => g.charId + ":" + g.mutationId));
	const discovered = new Set(r.discovered);
	let count = 0;
	for (let i = 0; i < RAW_CHARACTERS.size(); i++) {
		const d = RAW_CHARACTERS[i];
		caption(list, d.name, 0, i * 50 + 10, 73, 23, GOLD_TEXT);
		for (let j = 0; j < 5; j++) {
			const tier = MUTATIONS[j];
			const key = d.id + ":" + tier.id;
			const known = discovered.has(key);
			if (known) count++;
			const cell = command(list, (held.has(key) ? "有" : known ? "曾" : "？") + tier.name,
				76 + j * width, 50 * i, width - 4, 44, held.has(key) ? JADE : known ? Color3.fromHex("795d32") : ROW);
			cell.Activated.Connect(() => {
				const zone = d.country === "wei" ? "許昌" : d.country === "wu" ? "赤壁" : "桃園";
				const storm = (game.GetService("Workspace").GetAttribute("ThunderstormUntil") as number ?? 0) > game.GetService("Workspace").GetServerTimeNow();
				entry = `${zone} · ${tier.name}${d.name} · 捕捉成功後 ${mutationRates(storm)[j] / 100}%`;
				const info = panel.FindFirstChild("BookHint") as TextLabel;
				info.Text = entry;
			});
		}
	}
	caption(panel, entry !== "" ? entry : `圖鑑 ${count}/${RAW_CHARACTERS.size()*5}  ·  有＝持有　曾＝曾取得　點格子看出沒地`, 12, head + 8, panelWidth - 24, 24, MINT).Name = "BookHint";
}

function render(): void {
	for (const child of panel.GetChildren()) {
		if (child !== scale) child.Destroy();
	}
	panel.Visible = open;
	if (!open) return;

	trim(panel, BRASS, 14);
	wash(panel, Color3.fromHex("192f49"), INK);
	const small = compact || short;
	const head = small ? 44 : 66;
	const titleW = small ? 65 : 124;
	const tab = command(panel, book ? "回武將庫" : "圖鑑", 10, (head - 40) / 2, titleW + 10, 40, ROW);
	tab.Activated.Connect(() => { book = !book; entry = ""; render(); });
	frame(panel, offset(panelWidth - 32, 1), offset(16, head), BRASS, 0.25);
	const close = command(panel, "×", panelWidth - 48, (head - 44) / 2, 44, 44, ROW, 25);
	close.BackgroundTransparency = 1;
	close.Activated.Connect(() => setOpen(false));

	const r = roster;
	if (r === undefined) {
		text(panel, "讀取中…", UDim2.fromOffset(panelWidth - 32, 40), UDim2.fromOffset(16, compact ? 100 : 180));
		return;
	}
	if (book) return renderBook(r, head);
	if (selected !== undefined && generalOf(r, selected) === undefined) selected = undefined;
	if (selected !== undefined && (r.slots.includes(selected) || generalOf(r, selected)?.instanceId === r.companionId)) selected = undefined;

	const bankW = small ? math.min(256, panelWidth - 138) : 345;
	const bank = frame(panel, offset(bankW, small ? 29 : 38), offset(panelWidth - bankW - 54, small ? 7 : 13), INK, 0);
	trim(bank, EDGE, 18);
	const half = math.floor(bankW / 2);
	const ty = small ? 6 : 8;
	const th = small ? 16 : 21;
	caption(bank, `金幣 ${r.gold}`, 5, ty, half - 10, th, GOLD_TEXT);
	frame(bank, offset(1, th), offset(half, ty), EDGE, 0);
	caption(bank, `+${r.incomePerMin} 金/分`, half + 5, ty, half - 10, th, MINT);
	if (!small) {
		caption(panel, `駐城武將   ${r.slots.size()}/${r.slotCapacity}`, 17, 75, 143, 20, MUTED, true);
		caption(panel, "駐城賺金幣，隨行幫你打怪", panelWidth - 232, 76, 216, 17, MUTED);
	}
	for (let i = 0; i <= CITY_SLOTS; i++) buildSlotCard(r, i);
	const hint = pending ? "確認調整" : selected ? `請為${nameOfUid(r, selected)}選擇上方格子` : "隨行不產金";
	caption(panel, "武將列表", 16, stockTop - (small ? 22 : 32), small ? 74 : 96, small ? 17 : 21, GOLD_TEXT, true);
	const tip = caption(panel, hint, 104, stockTop - (small ? 22 : 30), panelWidth - 124, 17, selected ? MINT : MUTED);
	tip.TextXAlignment = Enum.TextXAlignment.Right;
	if (pending !== undefined) buildConfirm(r, pending);
	else buildStock(r);
}

// Keep full-size touch targets and let the inventory use the remaining height.
function resizeRoster(): void {
	const size = area.AbsoluteSize;
	if (size.X <= 0 || size.Y <= 0) return;
	const factor = math.min(1, size.X / 320, size.Y / 288);
	scale.Scale = factor;
	panelWidth = math.min(736, math.floor(size.X / factor) - 12);
	const height = math.min(558, math.floor(size.Y / factor) - 12);
	compact = panelWidth < 556;
	short = height < 440;
	slotGap = compact ? 6 : 12;
	slotWidth = math.floor((panelWidth - 32 - CITY_SLOTS * slotGap) / (CITY_SLOTS + 1));
	slotTop = compact || short ? 51 : 105;
	slotHeight = short ? math.min(142, height - 179) : math.clamp(height - slotTop - 226, 137, 187);
	stockTop = slotTop + slotHeight + (compact || short ? 27 : 44);
	stockHeight = height - stockTop - (short ? 6 : 14);
	rowHeight = compact || short ? 52 : math.clamp(math.floor((stockHeight - 12) / 3), 52, 64);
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
if (UserInputService.TouchEnabled) {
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

let previousGate: string | undefined;
function refreshGateButton(): void {
	const model = ownPlotModel();
	if (model === undefined || inTutorial()) {
		gateButton.Visible = false;
		return;
	}
	gateButton.Visible = true;
	const kind = model.GetAttribute("GateKind");
	const gate = typeIs(kind, "string") ? kind : "open";
	if (previousGate !== undefined && gate !== previousGate) cue(gate === "forcedOpen" ? "alarm" : gate === "locked" ? "chain" : "knock");
	previousGate = gate;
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
remotes.Roster.OnClientEvent.Connect((r: unknown, message: unknown) => {
	const before = roster;
	roster = r as CityRoster;
	if (before) {
		if (roster.slotCapacity > before.slotCapacity) cue("reward");
		else if (before.companionId !== roster.companionId || before.slots.join(",") !== roster.slots.join(",")) cue("equip");
		else if (roster.gold > before.gold && open) cue("coin");
		else if (message !== undefined) cue("knock");
	}
	if (pending?.kind === "unlock" && roster.slotCapacity > CITY_SLOTS) pending = undefined;
	if (typeIs(message, "string")) showToast(message);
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
function showToast(message: string) {
	toastSeq++;
	const seq = toastSeq;
	toast.Text = message;
	toast.Visible = true;
	task.delay(TOAST_SECONDS, () => {
		if (seq === toastSeq) toast.Visible = false;
	});
}
remotes.OfflineIncome.OnClientEvent.Connect((gold: unknown) => {
	if (typeIs(gold, "number") && gold > 0) cue("coin");
	if (typeIs(gold, "number")) showToast(`離線期間收入 ${gold} 金`);
});

// Asks for the roster once at start: the server answers with it and with any offline income it kept for this player.
remotes.RequestRoster.FireServer();

task.spawn(() => {
	const merge = game.GetService("ReplicatedStorage").WaitForChild("CityMerge");
	const notice = merge.WaitForChild("Notice") as RemoteEvent;
	notice.OnClientEvent.Connect((message: string) => showToast(message));
});
game.GetService("ProximityPromptService").PromptTriggered.Connect((prompt, who) => {
	if (who === player && prompt.Name === "MutationAltar") setOpen(true);
});
const sky = game.GetService("Workspace");
function stormNotice() {
	const deadline = sky.GetAttribute("ThunderstormUntil");
	if (typeIs(deadline, "number") && deadline > sky.GetServerTimeNow()) showToast("雷暴降臨！雷霆機率 12% · 剩 " + tostring(math.ceil(deadline - sky.GetServerTimeNow())) + " 秒");
	else showToast("雷暴結束，捕捉機率已恢復");
}
sky.GetAttributeChangedSignal("ThunderstormUntil").Connect(stormNotice);
if (sky.GetAttribute("ThunderstormUntil") !== undefined) stormNotice();
