import { SKIN_OFFERS, skinById, ownsSkins, starterArm, type SkinOffer } from "shared/armory";
import { getProfileRemotes, type Profile } from "shared/profileTypes";
import { skinReady } from "./skinPreview";
import { play as cue } from "./sfx";
﻿import { ARMS, ARMORY_KINDS, ARMORY_RANGE, KIND_NAME, armById, type ArmorySave } from "shared/armory";
import { makeArm } from "./armoryModels";
import type { LordWeapon } from "shared/net";

const player = game.GetService("Players").LocalPlayer;
const remote = game.GetService("ReplicatedStorage").WaitForChild("ArmoryTalk") as RemoteEvent;
const gui = new Instance("ScreenGui");
gui.Name = "ArmoryGui";
gui.ResetOnSpawn = false;
gui.DisplayOrder = 120;
gui.Enabled = false;
gui.Parent = player.WaitForChild("PlayerGui");
const rgb = Color3.fromHex;
const gold = rgb("FFD780");
const ink = rgb("131B29");
const ivory = rgb("FFF1D1");
const shade = new Instance("TextButton");
shade.Text = "";
shade.AutoButtonColor = false;
shade.BackgroundColor3 = rgb("000000");
shade.BackgroundTransparency = 0.36;
shade.Size = UDim2.fromScale(1, 1);
shade.Parent = gui;
function finish(box: GuiObject, color: Color3, border?: Color3) {
	box.BorderSizePixel = 0;
	box.BackgroundColor3 = color;
	const corner = new Instance("UICorner");
	corner.CornerRadius = new UDim(0, 10);
	corner.Parent = box;
	if (border) {
		const line = new Instance("UIStroke");
		line.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
		line.Color = border;
		line.Thickness = 2;
		line.Parent = box;
	}
}
const panel = new Instance("Frame");
panel.Name = "Smith";
panel.AnchorPoint = new Vector2(0.5, 0.5);
panel.Position = UDim2.fromScale(0.5, 0.5);
panel.Size = UDim2.fromOffset(768, 422);
panel.Active = true;
finish(panel, ink, gold);
panel.Parent = gui;
const scale = new Instance("UIScale");
scale.Parent = panel;
function fit() {
	scale.Scale = math.min(1.25, (gui.AbsoluteSize.X - 22) / 768, (gui.AbsoluteSize.Y - 18) / 422);
}
gui.GetPropertyChangedSignal("AbsoluteSize").Connect(fit);
function text(parent: Instance, line: string, size: number, color: Color3, x: number, y: number, w: number, h: number) {
	const label = new Instance("TextLabel");
	label.Position = UDim2.fromOffset(x, y);
	label.Size = UDim2.fromOffset(w, h);
	label.BackgroundTransparency = 1;
	label.Font = Enum.Font.GothamBold;
	label.TextColor3 = color;
	label.TextSize = size;
	label.Text = line;
	label.Parent = parent;
	return label;
}
function button(name: string, label: string, x: number, y: number, w: number, h: number, bg: Color3, fg: Color3) {
	const b = new Instance("TextButton");
	b.Name = name;
	b.Text = label;
	b.Font = Enum.Font.GothamBold;
	b.TextColor3 = fg;
	b.TextSize = 22;
	b.Position = UDim2.fromOffset(x, y);
	b.Size = UDim2.fromOffset(w, h);
	finish(b, bg);
	b.Parent = panel;
	return b;
}

const title = text(panel, "兵 器 部", 29, gold, 14, 9, 144, 42);
const coins = text(panel, "", 21, gold, 485, 10, 211, 40);
coins.TextXAlignment = Enum.TextXAlignment.Right;
const close = button("Close", "×", 708, 8, 46, 43, rgb("542C34"), ivory);
const speech = text(panel, "", 19, ivory, 20, 362, 430, 44);
speech.TextXAlignment = Enum.TextXAlignment.Left;
const action = button("Action", "", 465, 358, 285, 49, gold, ink);
const tabs = ARMORY_KINDS.map((k, i) => button(k, KIND_NAME[k], 184 + i * 95, 9, 85, 42, ink, ivory));
const back = button("Back", "回兵器部", 14, 9, 144, 42, rgb("273447"), gold);
const shop = button("Skins", "外觀商城", 475, 9, 115, 42, rgb("56397A"), ivory);
shop.TextSize = 19;
const cards = new Array<TextButton>();
let inventory: ArmorySave = { owned: [] };
let money = 0;
let kind: LordWeapon = "sword";
let selected = 0;
let confirm = false;
let anchor = Vector3.zero;
let sent = -1;
const fxNames = { sword: "焚天劍焰", spear: "龍焰穿雲", fan: "鳳羽流火" };

const market = game.GetService("MarketplaceService");
const prices = new Map<string, number>();
let page: "shop" | LordWeapon | undefined;
let away = false;
let offset = 0;
const prev = button("Prev", "‹", 597, 9, 46, 42, ink, ivory);
const more = button("More", "›", 650, 9, 46, 42, ink, ivory);

function choices(): SkinOffer[] {
	if (!page || page === "shop") return SKIN_OFFERS;
	return [{ id: "", name: "原本外觀", color: "D7E3FA", contents: [""], gamePassId: 0 },
		...SKIN_OFFERS.filter(o => skinById(o.id)?.kind === page)];
}
function equipped(o: SkinOffer) {
	return page && page !== "shop" && (inventory.wearing?.[page] ?? "") === o.id;
}
function preview(parent: GuiObject, id: string, index: number, total: number) {
	const k = skinById(id)?.kind ?? kind;
	const item = armById(inventory.equipped);
	const model = makeArm(item?.kind === k ? item : starterArm(k), true, id);
	if (id !== "" && model.GetAttribute("SkinId") !== id) {
		model.Destroy();
		text(parent, "載入中", 14, ivory, index * 174 / total, 85, 174 / total, 25);
		return;
	}
	const view = new Instance("ViewportFrame");
	view.BackgroundTransparency = 1;
	const width = 168 / total;
	view.Size = UDim2.fromOffset(width, 139);
	view.Position = UDim2.fromOffset(4 + index * width, 31);
	view.Ambient = rgb("EEEEF6");
	view.LightColor = rgb("FFF1D0");
	view.LightDirection = new Vector3(-0.6, -0.7, -1);
	view.Parent = parent;
	model.Parent = view;
	const yaw = id === "saltedFish" ? -62 : id === "eastWind" ? 180 : 0;
	const tilt = total > 1 ? -5 : k === "fan" ? -12 : -28;
	model.PivotTo(CFrame.Angles(0, 0, math.rad(tilt)).mul(CFrame.Angles(0, math.rad(yaw), 0)));
	const [cf, size] = model.GetBoundingBox();
	const cam = new Instance("Camera");
	cam.FieldOfView = 28;
	const dist = math.max(size.Y, size.X * 139 / width) * 2.22 + size.Z / 2;
	cam.CFrame = new CFrame(cf.Position.add(new Vector3(0, 0, dist)));
	cam.Parent = view;
	view.CurrentCamera = cam;
}

function drawSkins(note: string) {
	const list = choices();
	prev.Visible = offset > 0;
	more.Visible = offset + 4 < list.size();
	const left = 18 + (4 - math.min(4, list.size() - offset)) * 92.5;
	list.forEach((o, i) => {
		if (i < offset || i >= offset + 4) return;
		const color = rgb(o.color);
		const b = button(o.id === "" ? "Original" : o.id, "", left + (i - offset) * 185, 65, 176, 278, i === selected ? rgb("354661") : rgb("202C40"), color);
		cards.push(b);
		const line = new Instance("UIStroke");
		line.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
		line.Thickness = i === selected ? 3 : 1;
		line.Color = i === selected ? color : rgb("46536B");
		line.Parent = b;
		const skin = skinById(o.id);
		const price = prices.get(o.id);
		text(b, skin ? KIND_NAME[skin.kind] + "・永久外觀" : o.id === "" ? "武器原貌" : "劍＋槍＋扇", 17, color, 0, 5, 176, 27);
		o.contents.forEach((id, j) => preview(b, id, j, o.contents.size()));
		text(b, o.name, 21, ivory, 0, 171, 176, 28);
		text(b, o.id === "" ? "隨兵器變化" : skin ? "專屬特效" : "一次解鎖三款", 17, color, 0, 202, 176, 30);
		const status = equipped(o) ? "使用中" : o.id === "" ? "免費" : ownsSkins(inventory, o) ? "已擁有"
			: o.gamePassId <= 0 ? "即將開賣" : price !== undefined ? "R$ " + price : "暫未開賣";
		text(b, status, 19, gold, 0, 239, 176, 28);
		b.Activated.Connect(() => { selected = i; confirm = false; render(); });
	});
	const pick = list[selected];
	const owned = pick.id === "" || ownsSkins(inventory, pick);
	const overlap = !owned && pick.contents.some(id => inventory.skins?.includes(id) === true);
	const price = prices.get(pick.id);
	action.Active = !equipped(pick) && (owned || price !== undefined);
	action.BackgroundColor3 = action.Active ? gold : rgb("8794A3");
	action.Text = equipped(pick) ? "使用中" : owned ? page === "shop" ? "前往換裝" : "套用" + pick.name
		: price === undefined ? "即將開賣" : (confirm ? "確認購買 R$ " : "購買 R$ ") + price;
	speech.Text = note !== "" ? note : (overlap ? "已有部分外觀，同捆包仍收全額。"
		: page === "shop" ? "只改外觀，不加攻擊力。買後可自由換裝。" : "適用所有" + KIND_NAME[kind] + "類兵器，隨時能換回原貌。");
}

function openPage(value: "shop" | LordWeapon) {
	page = value;
	if (value !== "shop") kind = value;
	selected = 0;
	offset = 0;
	confirm = false;
	render();
}
back.Activated.Connect(() => {
	page = undefined;
	selected = 0;
	confirm = false;
	render();
});
shop.Activated.Connect(() => openPage("shop"));
prev.Activated.Connect(() => { selected = offset -= 4; confirm = false; render(); });
more.Activated.Connect(() => { selected = offset += 4; confirm = false; render(); });
skinReady.Event.Connect(() => { if (gui.Enabled && page) render(); });
getProfileRemotes().ProfileChanged.OnClientEvent.Connect((data: unknown) => {
	const save = (data as Profile).armory;
	if (!gui.Enabled || !page || save.skins?.size() === inventory.skins?.size()) return;
	inventory = save;
	confirm = false;
	render("已解鎖！選擇武器分頁就能換裝。");
});
for (const o of SKIN_OFFERS) {
	if (o.gamePassId <= 0) continue;
	task.spawn(() => {
		const [ok, info] = pcall(() => market.GetProductInfoAsync(o.gamePassId, Enum.InfoType.GamePass) as { IsForSale: boolean; PriceInRobux?: number });
		if (ok && info.IsForSale && info.PriceInRobux !== undefined) {
			prices.set(o.id, info.PriceInRobux);
			if (gui.Enabled && page) render();
		}
	});
}

function render(note = "") {
	for (const b of cards) b.Destroy();
	cards.clear();
	back.Visible = page !== undefined && !away;
	title.Visible = !back.Visible;
	title.Text = page ? "武器外觀" : "兵 器 部";
	coins.Text = "金幣  " + money;
	coins.Position = UDim2.fromOffset(594, 10);
	coins.Size = UDim2.fromOffset(108, 40);
	coins.TextScaled = true;
	coins.Visible = !page;
	prev.Visible = more.Visible = false;
	shop.BackgroundColor3 = page === "shop" ? gold : rgb("56397A");
	shop.TextColor3 = page === "shop" ? ink : ivory;
	tabs.forEach((tab, i) => {
		const on = page !== "shop" && ARMORY_KINDS[i] === kind;
		tab.BackgroundColor3 = on ? gold : rgb("273447");
		tab.TextColor3 = on ? ink : ivory;
	});
	if (page) { drawSkins(note); return; }
	const list = ARMS.filter((a) => a.kind === kind);
	list.forEach((a, i) => {
		const color = rgb(a.color);
		const b = button(a.id, "", 18 + i * 185, 65, 176, 278, i === selected ? rgb("344056") : rgb("202C40"), color);
		cards.push(b);
		const line = new Instance("UIStroke");
		line.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
		line.Thickness = i === selected ? 3 : 1;
		line.Color = i === selected ? color : rgb("46536B");
		line.Parent = b;
		text(b, a.label + (a.tier === 4 ? "・" + fxNames[kind] : ""), 17, color, 0, 5, 176, 27);
		const view = new Instance("ViewportFrame");
		view.BackgroundTransparency = 1;
		view.Size = UDim2.fromOffset(168, 139);
		view.Position = UDim2.fromOffset(4, 31);
		view.Ambient = rgb("CBCBD6");
		view.LightColor = rgb("FFF1D0");
		view.LightDirection = new Vector3(-0.6, -0.7, -1);
		view.Parent = b;
		const model = makeArm(a, true);
		model.Parent = view;
		model.PivotTo(CFrame.Angles(0, 0, math.rad(kind === "fan" ? -10 : -39)));
		const [cf, size] = model.GetBoundingBox();
		const cam = new Instance("Camera");
		cam.FieldOfView = 28;
		const dist = math.max(size.Y, size.X / 1.2) * 2.14 + size.Z / 2;
		// Ellipsoid feathers extend beyond the physics bounds.
		cam.CFrame = kind === "fan"
			? new CFrame(0.12, 0.62 + 0.075 * a.tier, 5.85 + 0.36 * a.tier)
			: new CFrame(cf.Position.add(new Vector3(0, 0, dist)));
		cam.Parent = view;
		view.CurrentCamera = cam;
		text(b, a.name, 21, ivory, 0, 171, 176, 28);
		text(b, "攻擊力 +" + a.bonus + "%", 20, color, 0, 202, 176, 30);
		const price = inventory.equipped === a.id ? "裝備中" : inventory.owned.includes(a.id) ? "已擁有" : a.price + " 金幣";
		text(b, price, 19, gold, 0, 239, 176, 28);
		b.Activated.Connect(() => { selected = i; confirm = false; render(); });
	});
	const pick = list[selected];
	const owned = inventory.owned.includes(pick.id);
	const worn = inventory.equipped === pick.id;
	const short = pick.price - money;
	action.Text = worn ? "裝備中" : owned ? "裝備 " + pick.name : short > 0 ? "還差 " + short + " 金幣" : confirm ? "確認花 " + pick.price + " 金幣" : "購買並裝備";
	action.Active = !worn && (owned || short <= 0);
	action.BackgroundColor3 = action.Active ? gold : rgb("8794A3");
	speech.Text = "張飛　" + (note !== "" ? note : confirm ? "確定買下" + pick.name + "嗎？" : "普攻和必殺都會更強！");
}
tabs.forEach((tab, i) => tab.Activated.Connect(() => {
	if (page) return openPage(ARMORY_KINDS[i]);
	kind = ARMORY_KINDS[i];
	selected = 0;
	confirm = false;
	render();
}));
action.Activated.Connect(() => {
	if (!action.Active || os.clock() - sent < 0.35) return;
	if (page) {
		const pick = choices()[selected];
		if (pick.id === "" || ownsSkins(inventory, pick)) {
			if (page === "shop") {
				const target = skinById(pick.contents[0])!;
				openPage(target.kind);
				const i = choices().findIndex(o => o.id === target.id);
				if (i >= 0) {
					selected = i;
					offset = math.floor(i / 4) * 4;
					render();
				}
				return;
			}
			if (!equipped(pick)) remote.FireServer("wearSkin", page, pick.id);
		} else if (prices.has(pick.id)) {
			if (!confirm) { confirm = true; render(); return; }
			confirm = false;
			render();
			market.PromptGamePassPurchase(player, pick.gamePassId);
		}
		sent = os.clock();
		return;
	}
	const pick = ARMS.filter((a) => a.kind === kind)[selected];
	const buy = !inventory.owned.includes(pick.id);
	if (buy && !confirm) {
		confirm = true;
		render();
		return;
	}
	sent = os.clock();
	remote.FireServer(pick.id, buy);
});
function hide() {
	if (!gui.Enabled) return;
	gui.Enabled = false;
	cue("click");
	player.SetAttribute("ArmoryOpen", undefined);
	remote.FireServer("close");
}
close.Activated.Connect(hide);
shade.Activated.Connect(hide);
remote.OnClientEvent.Connect((note: string, coinsNow: number, save: ArmorySave, position: Vector3) => {
	if (note === "close") { hide(); return; }
	if (note.find("已購買並裝備 ", 1, true)[0] === 1) cue("coin");
	else if (note.find("已裝備 ", 1, true)[0] === 1) cue("equip");
	else cue(gui.Enabled ? "knock" : "click");
	inventory = save;
	money = coinsNow;
	anchor = position;
	if (!gui.Enabled) {
		away = note === "skins";
		page = away ? "shop" : undefined;
		offset = 0;
		if (away) note = "";
		const item = armById(save.equipped);
		kind = item?.kind ?? "sword";
		selected = away ? 0 : (item?.tier ?? 1) - 1;
		gui.Enabled = true;
		player.SetAttribute("ArmoryOpen", true);
		fit();
	}
	confirm = false;
	render(note);
});
game.GetService("RunService").Heartbeat.Connect(() => {
	if (!gui.Enabled) return;
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	if (!root?.IsA("BasePart") || (!away && root.Position.sub(anchor).Magnitude > ARMORY_RANGE)) hide();
});
