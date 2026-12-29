import { SKILLS } from "shared/generalSkills";
import { play as cue } from "./sfx";
import { openMerge, closeMerge } from "./mergeUi";
import { SUPPORT } from "shared/companionRules";
import { TOY } from "./hudArt";
import { menuEntry, menuGui, mountRosterDot } from "./hudMenu";
import { notify } from "./notice";
// 武將庫只預覽操作，金幣和武將狀態以伺服器回傳為準。
import { assignToSlot, CITY_SLOTS, FORCED_OPEN_SECONDS, FOURTH_SLOT_COST, goldPerMin, incomePerMin, landingIndex, recallFromSlot, type CitySave, type OwnedGeneral } from "shared/city";
import { COUNTRY_INFO, RAW_CHARACTERS } from "shared/combat/data";
import { getCityRemotes, type CityRoster } from "shared/cityNet";
import { factionColor } from "shared/factionColor";
import { portraitFor } from "./artIds";
import { MUTATIONS, mutationRates, mutationDef } from "shared/mutationRules";
import { button, frame, text } from "./ui";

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
const GOLD_TEXT = Color3.fromRGB(255, 214, 120);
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
type Page = "守城" | "隨行" | "異變" | "技能";
let skillUid: string | undefined;
let page: Page = "守城";
const AMBER = Color3.fromHex("ffca54");
const TEAL = Color3.fromHex("56e3ca");
const LILAC = Color3.fromHex("d7adff");
let choosing = false;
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
	return g !== undefined ? titleOf(g) : "?";
}

/** Stock: owned generals that are not standing in a slot. */
function stockOf(r: CityRoster): OwnedGeneral[] {
	return r.generals.filter((g) => !r.slots.includes(g.uid));
}

function setOpen(value: boolean): void {
	closeMerge();
	if (open !== value) cue("click");
	book = false;
	page = "守城";
	choosing = false;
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
	if (action.kind === "recall") return `${nameOfUid(r, action.uid)} 要回來休息嗎？`;
	const occupant = r.slots[action.slot] as string | undefined;
	const full = r.slots.size() >= r.slotCapacity && !r.slots.includes(action.uid);
	const swap = full && occupant !== undefined ? `（${nameOfUid(r, occupant)} 回來休息）` : "";
	const landing = landingIndex(cityOf(r).slots, action.uid, action.slot);
	return `${nameOfUid(r, action.uid)} 去第 ${landing + 1} 格守城？${swap}`;
}

function sendPending(action: Pending): void {
	if (action.kind === "unlock") remotes.UnlockFourth.FireServer();
	else if (action.kind === "assign") remotes.Assign.FireServer(action.uid, action.slot);
	else remotes.Recall.FireServer(action.uid);
	pending = undefined;
	selected = undefined;
	render();
}

function actionButton(parent: Instance, label: string, x: number, y: number, w: number, h: number, color: Color3) {
	const btn = command(parent, label, x, y, w, h, color, 19);
	btn.TextColor3 = INK;
	return btn;
}

function buildSlotCard(r: CityRoster, index: number): void {
	const w = slotWidth;
	const h = slotHeight;
	const locked = index >= r.slotCapacity;
	const uid = r.slots[index] as string | undefined;
	const g = uid ? generalOf(r, uid) : undefined;
	const pick = selected;
	const card = frame(panel, offset(w, h), offset(16 + index * (w + slotGap), slotTop), g ? CARD : INK, 0);
	trim(card, g ? pick ? MINT : BRASS : EDGE);
	const small = w < 122 || h < 110;
	if (g) {
		wash(card, Color3.fromHex("385779"), INK);
		if (!small) {
			const size = math.min(64, h - 60, math.floor(w * 0.4));
			portrait(card, g, 7, 7, size);
			caption(card, titleOf(g), size + 12, 9, w - size - 17, 21, GOLD_TEXT);
			caption(card, `+${goldPerMin(g.mutationId)} 金/分`, size + 12, 34, w - size - 17, 17, MINT);
			if (g.bound && h >= 130) caption(card, "本命", size + 12, 55, w - size - 17, 16, MUTED);
		} else {
			if (h >= 132) portrait(card, g, (w - 42) / 2, 4, 42);
			caption(card, titleOf(g) + (g.bound ? "・本命" : ""), 3, h - 84, w - 6, 18, GOLD_TEXT);
			caption(card, `+${goldPerMin(g.mutationId)} 金/分`, 3, h - 65, w - 6, 15, MINT);
		}
		const btn = pick ? actionButton(card, "換下", 4, h - 48, w - 8, 44, TEAL)
			: command(card, "收回", 4, h - 48, w - 8, 44, ROW);
		btn.Activated.Connect(() => {
			pending = pick ? { kind: "assign", uid: pick, slot: index } : { kind: "recall", uid: g.uid };
			selected = undefined;
			render();
		});
	} else if (locked) {
		caption(card, "第 4 格", 4, (h - 87) / 2, w - 8, 17, MUTED);
		caption(card, `${FOURTH_SLOT_COST} 金`, 3, (h - 87) / 2 + 19, w - 6, 19, GOLD_TEXT);
		command(card, "解鎖", 4, h - 48, w - 8, 44, Color3.fromHex("785029")).Activated.Connect(() => {
			selected = undefined;
			pending = { kind: "unlock" };
			render();
		});
	} else {
		caption(card, "+", 0, h / 2 - 34, w, 36, MUTED);
		caption(card, "選武將", 3, h / 2 + 6, w - 6, 18, MUTED);
		const add = command(card, "", 0, 0, w, h, INK);
		add.BackgroundTransparency = 1;
		add.Activated.Connect(() => {
			choosing = true;
			scrollTop = 0;
			render();
		});
	}
}

const expanded = new Set<string>();
function groupKey(r: CityRoster, g: OwnedGeneral) {
	const role = r.slots.includes(g.uid) ? "city" : g.instanceId === r.companionId ? "buddy" : "stock";
	return g.charId + ":" + g.mutationId + (g.bound ? ":bound:" : ":") + role;
}
function buildStock(r: CityRoster): void {
	const keys = new Array<string>();
	const groups = new Map<string, OwnedGeneral[]>();
	const earning = page === "守城";
	const battle = page === "隨行";
	const candidates = page === "異變" ? r.generals : stockOf(r);
	for (const g of candidates) {
		if (earning && g.instanceId === r.companionId) continue;
		const key = groupKey(r, g);
		const group = groups.get(key) ?? [];
		if (group.isEmpty()) keys.push(key);
		group.push(g);
		groups.set(key, group);
	}
	const stock = new Array<OwnedGeneral>();
	for (const key of keys) {
		const group = groups.get(key)!;
		if (expanded.has(key)) for (const g of group) stock.push(g);
		else stock.push(group[0]);
	}
	const activeIndex = stock.findIndex((g) => g.instanceId === r.companionId);
	if (activeIndex > 0) {
		const buddy = stock[activeIndex];
		stock.remove(activeIndex);
		stock.insert(0, buddy);
	}
	const scroll = new Instance("ScrollingFrame");
	scroll.Name = "Generals";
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
		const hint = earning && r.companionId ? "先到「隨行」收回夥伴，或出城收服武將" :
			battle && r.slots.size() > 0 ? "先到「守城」收回武將，就能讓他隨行" : "出城收服更多武將吧！";
		caption(scroll, hint, 6, 13, panelWidth - 52, 21, MUTED);
		return;
	}
	for (let i = 0; i < stock.size(); i++) {
		const g = stock[i];
		const def = charDef(g.charId);
		const country = def !== undefined ? COUNTRY_INFO[def.country].name : "";
		const active = g.instanceId === r.companionId;
		const w = panelWidth - 42;
		const line = frame(scroll, offset(w, rowHeight), offset(0, 0), active ? Color3.fromHex("16454c") : CARD, 0);
		line.LayoutOrder = i;
		const curve = new Instance("UICorner");
		curve.CornerRadius = new UDim(0, 9);
		curve.Parent = line;
		const bh = compact || short ? 44 : 48;
		const bw = compact ? 78 : 128;
		const y = (rowHeight - bh) / 2;
		const icon = math.min(64, rowHeight - 10);
		portrait(line, g, 7, (rowHeight - icon) / 2, icon);
		const start = icon + 18;
		const key = groupKey(r, g);
		const count = groups.get(key)!.size();
		const x = w - bw - 8;
		const space = x - start - (count > 1 ? 54 : 8);
		const title = titleOf(g) + (g.bound ? "・本命" : "") + (count > 1 ? expanded.has(key) ? " #" + g.uid.sub(1, 5) : " ×" + count : "");
		const status = active ? "隨行中" : r.slots.includes(g.uid) ? "守城中" : country;
		const detail = battle ? SUPPORT[g.charId] ?? "普攻協戰" : active ? "隨行時不賺錢" : `每分鐘 +${goldPerMin(g.mutationId)} 金`;
		caption(line, title, start, rowHeight / 2 - 22, space, 22, GOLD_TEXT, true);
		caption(line, `${status}  ·  ${detail}`, start, rowHeight / 2 + 2, space, 18, active ? MINT : MUTED, true);
		const label = earning ? r.slots.size() < r.slotCapacity ? "守城" : "換人" :
			battle ? active ? "收回" : r.companionId ? "換他上" : "隨行" : "查看";
		const btn = actionButton(line, label, x, y, bw, bh, earning ? AMBER : battle ? TEAL : LILAC);
		btn.Name = page === "異變" ? "Merge" : "Choose";
		btn.Activated.Connect(() => {
			if (earning) {
				choosing = false;
				if (r.slots.size() < r.slotCapacity) pending = { kind: "assign", uid: g.uid, slot: r.slots.size() };
				else selected = g.uid;
				render();
			} else if (battle) {
				scrollTop = 0;
				remotes.Companion.FireServer(g.uid);
			} else openMerge(area, g.uid, nameOfCharId(g.charId));
		});
		if (count > 1) {
			const toggle = command(line, expanded.has(key) ? "−" : "+", x - 50, y, 44, bh, ROW);
			toggle.Activated.Connect(() => {
				if (expanded.has(key)) expanded.delete(key);
				else expanded.add(key);
				render();
			});
		}
	}
}

function buildConfirm(r: CityRoster, action: Pending): void {
	const w = math.min(panelWidth - 32, 464);
	const g = action.kind === "unlock" ? undefined : generalOf(r, action.uid);
	const size = g ? math.clamp(stockHeight - 154, 0, 88) : 0;
	const extra = size >= 40 ? size + 12 : 0;
	const h = 138 + extra;
	const bar = frame(panel, offset(w, h), offset((panelWidth - w) / 2, stockTop + (stockHeight - h) / 2), ROW, 0);
	trim(bar, BRASS);
	if (g && extra > 0) portrait(bar, g, (w - size) / 2, 12, size);
	const preview = previewOf(r, action);
	caption(bar, confirmText(r, action), 8, extra + 10, w - 16, 24, GOLD_TEXT);
	const incomeLine = action.kind === "unlock"
		? (r.gold < FOURTH_SLOT_COST ? `還差 ${FOURTH_SLOT_COST - r.gold} 金` : `解鎖後剩下 ${r.gold - FOURTH_SLOT_COST} 金`)
		: preview.after !== undefined
			? `總收入：每分鐘 ${preview.before} → ${preview.after} 金`
			: `總收入：每分鐘 ${preview.before} 金（放不下，無法放入）`;
	caption(bar, incomeLine, 8, extra + 44, w - 16, 21, preview.after === undefined ? GOLD_TEXT : MINT);
	const bw = (w - 36) / 2;
	const back = preview.after === undefined;
	const cancel = command(bar, back ? "返回" : "取消", 12, extra + 80, back ? w - 24 : bw, 46, EDGE, 19);
	if (!back) {
		const label = action.kind === "assign" ? "守城" : action.kind === "recall" ? "收回" : "解鎖";
		actionButton(bar, label, bw + 24, extra + 80, bw, 46, AMBER).Activated.Connect(() => sendPending(action));
	}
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

function renderSkills(r: CityRoster, top: number) {
	const list = r.generals;
	const index = math.max(0, list.findIndex(g => g.uid === (skillUid ?? r.companionId)));
	const g = list[index];
	skillUid = g?.uid;
	const w = panelWidth - 32;
	const h = short ? 54 : 76;
	const chooser = frame(panel, offset(w, h), offset(16, top), INK, 0);
	trim(chooser, EDGE);
	if (g) {
		const icon = short || compact ? 40 : 58;
		portrait(chooser, g, 51, (h - icon) / 2, icon);
		const x = 59 + icon;
		const status = g.instanceId === r.companionId ? "隨行" : r.slots.includes(g.uid) ? "守城" : "待命";
		const equipped = SKILLS.find(s => s.id === g.skill)?.name ?? "只用普攻";
		caption(chooser, titleOf(g) + "  " + tostring(index + 1) + "/" + tostring(list.size()), x, h / 2 - 23, w - x - 52, 22, GOLD_TEXT, true);
		caption(chooser, status + " · " + equipped, x, h / 2 + 2, w - x - 52, 19, MINT, true);
		if (list.size() > 1) for (const delta of [-1, 1]) {
			const btn = command(chooser, delta < 0 ? "◀" : "▶", delta < 0 ? 4 : w - 48, (h - 44) / 2, 44, 44, ROW);
			btn.Activated.Connect(() => {
				skillUid = list[(index + delta + list.size()) % list.size()].uid;
				render();
			});
		}
	} else caption(chooser, "先收服武將，就能裝備一招", 6, 0, w - 12, h, GOLD_TEXT);

	const y = top + h + 8;
	const height = panel.Size.Y.Offset - y - 12;
	const row = math.clamp(math.floor(height / SKILLS.size()), 78, 112);
	const scroll = new Instance("ScrollingFrame");
	scroll.Name = "SkillQuests";
	scroll.Position = offset(16, y);
	scroll.Size = offset(w, height);
	scroll.CanvasSize = offset(0, row * SKILLS.size());
	scroll.BackgroundTransparency = 1;
	scroll.BorderSizePixel = 0;
	scroll.ScrollBarThickness = 5;
	scroll.ScrollBarImageColor3 = BRASS;
	scroll.Parent = panel;
	scroll.CanvasPosition = new Vector2(0, scrollTop);
	scroll.GetPropertyChangedSignal("CanvasPosition").Connect(() => { scrollTop = scroll.CanvasPosition.Y; });
	for (let i = 0; i < SKILLS.size(); i++) {
		const def = SKILLS[i];
		const q = r.skillQuests[def.id];
		const ready = q.count >= def.goal;
		const active = g?.skill === def.id;
		const color = i === 0 ? MINT : i === 1 ? LILAC : GOLD_TEXT;
		const card = frame(scroll, offset(w - 12, row - 10), offset(2, row * i + 2), active ? JADE : CARD, 0);
		trim(card, active ? MINT : EDGE);
		const bw = compact ? 74 : 120;
		const left = compact ? 10 : 20;
		const width = w - bw - left * 2 - 22;
		const mid = (row - 10) / 2;
		caption(card, def.name, left, mid - 28, width, 23, color, true);
		caption(card, def.task + "  " + tostring(q.count) + "/" + tostring(def.goal), left, mid - 2, width, 19, MUTED, true);
		const bar = frame(card, offset(width, 5), offset(left, mid + 22), INK, 0);
		if (q.count > 0) frame(bar, UDim2.fromScale(q.count / def.goal, 1), offset(0, 0), color, 0);
		const x = w - 12 - left - bw;
		if (!ready || (q.claimed && !g)) {
			caption(card, ready ? "已學會" : "未完成", x, mid - 12, bw, 24, ready ? MINT : MUTED);
			continue;
		}
		const btn = command(card, !q.claimed ? "領取" : active ? "卸下" : "裝備", x, mid - 22, bw, 44, !q.claimed ? AMBER : active ? ROW : TEAL);
		if (!active) btn.TextColor3 = INK;
		btn.Activated.Connect(() => remotes.GeneralSkill.FireServer(!q.claimed ? "claim" : active ? "remove" : "equip", def.id, g?.uid));
	}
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
	const head = small ? 44 : 58;
	caption(panel, book ? "武將圖鑑" : "我的武將", 16, (head - 26) / 2, compact ? 80 : 125, 26, GOLD_TEXT, true);
	const tab = command(panel, book ? "返回" : "圖鑑", panelWidth - 124, (head - 42) / 2, 72, 42, ROW);
	tab.Activated.Connect(() => { book = !book; entry = ""; render(); });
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

	const bankX = compact ? 100 : 154;
	const bankW = panelWidth - bankX - 132;
	caption(panel, `金幣 ${r.gold}`, bankX, (head - 21) / 2, compact ? bankW : bankW / 2, 21, GOLD_TEXT);
	if (!compact) caption(panel, `每分鐘 +${r.incomePerMin} 金`, bankX + bankW / 2, (head - 21) / 2, bankW / 2, 21, MINT);
	const tabs: Page[] = ["守城", "隨行", "異變", "技能"];
	const width = math.floor((panelWidth - 32 + 8) / tabs.size()) - 8;
	for (let i = 0; i < tabs.size(); i++) {
		const target = tabs[i];
		const fill = i === 0 ? AMBER : i === 1 ? TEAL : LILAC;
		const btn = command(panel, target, 16 + i * (width + 8), head, width, 44, page === target ? fill : ROW, 21);
		btn.TextColor3 = page === target ? INK : MUTED;
		btn.Activated.Connect(() => {
			page = target;
			selected = undefined;
			pending = undefined;
			choosing = false;
			scrollTop = 0;
			render();
		});
	}
	if (page === "技能") return renderSkills(r, head + 54);
	const earning = page === "守城";
	if (r.slots.size() < r.slotCapacity) selected = undefined;
	else choosing = false;
	const swap = selected;
	const showSlots = earning && !choosing && !pending;
	const top = head + 44;
	const gap = swap || choosing ? 48 : short ? 28 : 42;
	slotTop = top + gap;
	stockTop = showSlots ? slotTop + slotHeight + (short ? 6 : 14) : slotTop;
	stockHeight = panel.Size.Y.Offset - stockTop - (short ? 6 : 14);
	const rows = math.clamp(math.floor((stockHeight + 6) / 60), 1, 7);
	rowHeight = math.clamp(math.floor((stockHeight + 6) / rows) - 6, 54, 76);
	const hint = pending ? "確認安排" : choosing ? "選一位武將守城" : swap ? `${nameOfUid(r, swap)} 要換下誰？` :
		earning ? `守城  ${r.slots.size()}/${r.slotCapacity}` : page === "隨行" ? "選一位武將隨行，隨行時不賺錢" : "選武將查看異變或分解";
	caption(panel, hint, 17, top + (gap - 20) / 2, panelWidth - (swap || choosing ? 120 : 34), 20, swap ? MINT : MUTED, true);
	if (showSlots) {
		if (!swap) {
			const note = compact ? `每分鐘 +${r.incomePerMin} 金` : r.slots.size() < r.slotCapacity ? "守城的武將每分鐘都會賺金幣" : "守城滿了，可以換人";
			const tip = caption(panel, note, 124, top + (gap - 18) / 2, panelWidth - 142, 18, MINT);
			tip.TextXAlignment = Enum.TextXAlignment.Right;
		}
		for (let i = 0; i <= CITY_SLOTS; i++) buildSlotCard(r, i);
	}
	if (swap || choosing) {
		command(panel, "取消", panelWidth - 98, top + 1, 82, gap - 2, ROW).Activated.Connect(() => {
			selected = undefined;
			choosing = false;
			render();
		});
	}
	if (swap && stockHeight >= 68) {
		const incoming = generalOf(r, swap)!;
		const box = frame(panel, offset(panelWidth - 32, 68), offset(16, stockTop), CARD, 0);
		trim(box, BRASS);
		portrait(box, incoming, 8, 6, 56);
		caption(box, `${titleOf(incoming)}  ·  每分鐘 +${goldPerMin(incoming.mutationId)} 金`, 76, 10, panelWidth - 118, 22, GOLD_TEXT, true);
		caption(box, "換下的武將會回到列表", 76, 37, panelWidth - 118, 18, MUTED, true);
	}
	if (pending) buildConfirm(r, pending);
	else if (!swap) buildStock(r);
}

// Keep full-size touch targets and let the inventory use the remaining height.
function resizeRoster(): void {
	const size = area.AbsoluteSize;
	if (size.X <= 0 || size.Y <= 0) return;
	const factor = math.min(1, size.X / 320, size.Y / 296);
	scale.Scale = factor;
	panelWidth = math.min(736, math.floor(size.X / factor) - 12);
	const height = math.min(558, math.floor(size.Y / factor) - 12);
	compact = panelWidth < 556;
	short = height < 440;
	slotGap = compact ? 6 : 12;
	slotWidth = math.floor((panelWidth - 32 - CITY_SLOTS * slotGap) / (CITY_SLOTS + 1));
	slotHeight = short ? math.clamp(height - 244, 88, 138) : math.clamp(height - 336, 112, 144);
	panel.Size = UDim2.fromOffset(panelWidth, height);
	render();
}
area.GetPropertyChangedSignal("AbsoluteSize").Connect(resizeRoster);
resizeRoster();

const roster0 = menuEntry(0, "RosterButton", "G");
const menuButton = roster0.button;
roster0.set("武將", "general", TOY.blue);
mountRosterDot(menuButton);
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

// Gate entry (lord only). It shows the state: 鎖門 while open, a closed lock with the seconds left while locked, and a grey
// countdown while forced open. The state is read from the plot model attributes GateKind / GateUntil (server clock) that
// gateService writes; the server checks every press. Unlocking early costs protection, so it asks first.
const gateEntry = menuEntry(2, "GateButton");
const gateButton = gateEntry.button;
gateButton.Visible = false;

const askGui = new Instance("ScreenGui");
askGui.Name = "GateAsk";
askGui.ResetOnSpawn = false;
askGui.DisplayOrder = 60;
askGui.Enabled = false;
askGui.Parent = player.WaitForChild("PlayerGui");
const ask = frame(askGui, offset(320, 142), UDim2.fromScale(0.5, 0.5), PANEL_COLOR, 0.02);
ask.AnchorPoint = new Vector2(0.5, 0.5);
ask.Active = true;
trim(ask, BRASS, 12);
caption(ask, "要打開城門嗎？", 16, 12, 288, 26, GOLD_TEXT);
caption(ask, `解鎖後 ${FORCED_OPEN_SECONDS} 秒內不能再鎖！`, 16, 44, 288, 22, Color3.fromHex("ffe9c4"));
const keepLocked = command(ask, "繼續鎖著", 14, 80, 142, 50, JADE);
const openGate = command(ask, "打開城門", 164, 80, 142, 50, Color3.fromHex("9a3d37"));
keepLocked.Activated.Connect(() => { askGui.Enabled = false; });
openGate.Activated.Connect(() => {
	askGui.Enabled = false;
	if (ownPlotModel()?.GetAttribute("GateKind") === "locked") remotes.UnlockGate.FireServer();
});

gateButton.Activated.Connect(() => {
	const model = ownPlotModel();
	if (model === undefined) return;
	const kind = model.GetAttribute("GateKind");
	// GateKind is unset until the gate first changes, so anything but locked / forcedOpen counts as open.
	if (kind === "locked") askGui.Enabled = !askGui.Enabled;
	else if (kind === "forcedOpen") {
		cue("knock");
		notify("reply", "倒數結束後才能鎖門");
	} else remotes.LockGate.FireServer();
});

let previousGate: string | undefined;
function refreshGateButton(): void {
	const model = ownPlotModel();
	if (model === undefined || inTutorial()) {
		gateButton.Visible = false;
		askGui.Enabled = false;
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
	if (kind !== "locked") askGui.Enabled = false;
	if (kind === "locked") gateEntry.set(`${left}秒`, "gate", TOY.green);
	else if (kind === "forcedOpen") gateEntry.set(`${left}秒`, "gateOpen", TOY.grey, true);
	else gateEntry.set("鎖門", "gateOpen", TOY.orange);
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
	if (pending && pending.kind !== "unlock" && before &&
		(before.slots.join(",") !== roster.slots.join(",") || !generalOf(roster, pending.uid) ||
			(pending.kind === "assign" && generalOf(roster, pending.uid)?.instanceId === roster.companionId))) {
		pending = undefined;
	}
	if (pending?.kind === "unlock" && roster.slotCapacity > CITY_SLOTS) pending = undefined;
	if (typeIs(message, "string")) notify("reply", message);
	player.SetAttribute("HudIncome", roster.incomePerMin);
	player.SetAttribute("HudGold", roster.gold);
	render();
});

remotes.OfflineIncome.OnClientEvent.Connect((gold: unknown) => {
	if (typeIs(gold, "number") && gold > 0) cue("coin");
	if (typeIs(gold, "number")) notify("news", `離線期間收入 ${gold} 金`);
});

// Asks for the roster once at start: the server answers with it and with any offline income it kept for this player.
remotes.RequestRoster.FireServer();

task.spawn(() => {
	const merge = game.GetService("ReplicatedStorage").WaitForChild("CityMerge");
	const notice = merge.WaitForChild("Notice") as RemoteEvent;
	notice.OnClientEvent.Connect((message: string) => notify("reply", message));
});
game.GetService("ProximityPromptService").PromptTriggered.Connect((prompt, who) => {
	if (who === player && prompt.Name === "MutationAltar") setOpen(true);
});
const sky = game.GetService("Workspace");
function stormNotice() {
	const deadline = sky.GetAttribute("ThunderstormUntil");
	if (typeIs(deadline, "number") && deadline > sky.GetServerTimeNow()) notify("news", "雷暴降臨！雷霆機率 12%");
	else notify("news", "雷暴結束，捕捉機率已恢復");
}
sky.GetAttributeChangedSignal("ThunderstormUntil").Connect(stormNotice);
if (sky.GetAttribute("ThunderstormUntil") !== undefined) stormNotice();
