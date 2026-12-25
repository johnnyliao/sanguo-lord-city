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

text(panel, "兵 器 部", 29, gold, 14, 9, 144, 42);
const coins = text(panel, "", 21, gold, 485, 10, 211, 40);
coins.TextXAlignment = Enum.TextXAlignment.Right;
const close = button("Close", "×", 708, 8, 46, 43, rgb("542C34"), ivory);
const speech = text(panel, "", 19, ivory, 20, 362, 430, 44);
speech.TextXAlignment = Enum.TextXAlignment.Left;
const action = button("Action", "", 465, 358, 285, 49, gold, ink);
const tabs = ARMORY_KINDS.map((k, i) => button(k, KIND_NAME[k], 184 + i * 95, 9, 85, 42, ink, ivory));
const cards = new Array<TextButton>();
let inventory: ArmorySave = { owned: [] };
let money = 0;
let kind: LordWeapon = "sword";
let selected = 0;
let confirm = false;
let anchor = Vector3.zero;
let sent = -1;
const fxNames = { sword: "焚天劍焰", spear: "龍焰穿雲", fan: "鳳羽流火" };

function render(note = "") {
	for (const b of cards) b.Destroy();
	cards.clear();
	coins.Text = "金幣  " + money;
	tabs.forEach((tab, i) => {
		const on = ARMORY_KINDS[i] === kind;
		tab.BackgroundColor3 = on ? gold : rgb("273447");
		tab.TextColor3 = on ? ink : ivory;
	});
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
	kind = ARMORY_KINDS[i];
	selected = 0;
	confirm = false;
	render();
}));
action.Activated.Connect(() => {
	if (!action.Active || os.clock() - sent < 0.35) return;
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
		const item = armById(save.equipped);
		kind = item?.kind ?? "sword";
		selected = (item?.tier ?? 1) - 1;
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
	if (!root?.IsA("BasePart") || root.Position.sub(anchor).Magnitude > ARMORY_RANGE) hide();
});
