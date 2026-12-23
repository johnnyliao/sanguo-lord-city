import { styleMenu } from "./battleHud";
import { outlined, toy, TOY } from "./hudArt";

const player = game.GetService("Players").LocalPlayer;
const remote = game.GetService("ReplicatedStorage").WaitForChild("LordCityGM") as RemoteFunction;
const [allowed, reply] = pcall(() => remote.InvokeServer("access") as unknown);


function mount(): void {
	const gui = new Instance("ScreenGui");
	gui.Name = "LordCityGM";
	gui.ResetOnSpawn = false;
	gui.DisplayOrder = 80;
	gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling;
	const gold = Color3.fromRGB(255, 216, 139);
	const ink = Color3.fromRGB(26, 30, 42);
	function button(parent: Instance, text: string, x: number, y: number, w: number, h = 40) {
		const b = new Instance("TextButton");
		b.Size = UDim2.fromOffset(w, h);
		b.Position = UDim2.fromOffset(x, y);
		b.Text = text;
		b.TextScaled = true;
		b.BackgroundColor3 = Color3.fromRGB(52, 56, 74);
		b.TextColor3 = gold;
		styleMenu(b);
		b.Parent = parent;
		return b;
	}
	// Small, in the right corner of the Roblox top bar, clear of every game control.
	const open = new Instance("TextButton", gui);
	open.Name = "Open";
	open.Text = "";
	open.BackgroundTransparency = 1;
	open.Size = UDim2.fromOffset(48, 44);
	open.AnchorPoint = new Vector2(1, 0);
	open.Position = new UDim2(1, 0, 0, -50);
	const face = new Instance("Frame", open);
	face.AnchorPoint = new Vector2(0.5, 0.5);
	face.Position = UDim2.fromScale(0.5, 0.5);
	face.Size = UDim2.fromOffset(34, 24);
	toy(face, TOY.grey, new UDim(0, 8), 2).Transparency = 0.75;
	face.BackgroundTransparency = 0.75;
	const word = outlined(face, "GM", 12, UDim2.fromScale(1, 0.9), UDim2.fromOffset(0, 0));
	word.TextTransparency = 0.45;
	const wordLine = word.FindFirstChildOfClass("UIStroke");
	if (wordLine) wordLine.Transparency = 0.75;
	const panel = new Instance("Frame");
	panel.Name = "Panel";
	panel.AnchorPoint = new Vector2(0.5, 0.5);
	panel.Position = UDim2.fromScale(0.5, 0.5);
	panel.Size = UDim2.fromOffset(372, 402);
	panel.BackgroundColor3 = ink;
	panel.Active = true;
	panel.Visible = false;
	panel.Parent = gui;
	const corner = new Instance("UICorner");
	corner.CornerRadius = new UDim(0, 14);
	corner.Parent = panel;
	const border = new Instance("UIStroke");
	border.Color = gold;
	border.Parent = panel;
	const scale = new Instance("UIScale");
	scale.Parent = panel;
	function resize() {
		scale.Scale = math.min(1, gui.AbsoluteSize.X / 390, gui.AbsoluteSize.Y / 416);
	}
	gui.GetPropertyChangedSignal("AbsoluteSize").Connect(resize);
	function label(y: number, text: string) {
		const l = new Instance("TextLabel");
		l.BackgroundTransparency = 1;
		l.Position = UDim2.fromOffset(16, y);
		l.Size = UDim2.fromOffset(340, 30);
		l.Font = Enum.Font.GothamBold;
		l.TextColor3 = gold;
		l.TextSize = 16;
		l.Text = text;
		l.Parent = panel;
		return l;
	}
	const title = label(10, game.GetService("RunService").IsStudio() ? "GM  ·  本機暫存" : "GM  ·  我的存檔");
	title.TextXAlignment = Enum.TextXAlignment.Left;
	const close = button(panel, "關閉", 292, 8, 64, 34);
	const options = [
		["add", "增加金幣"], ["set", "設定金幣"], ["level", "主公等級"],
		["common", "普通碎片"], ["rare", "稀有碎片"], ["legendary", "傳說碎片"],
		["potions", "增加藥水"], ["general", "解鎖武將"], ["reset", "重置存檔"],
		["pack", "新手主公包"],
	];
	const input = new Instance("TextBox");
	input.Name = "Value";
	input.Size = UDim2.fromOffset(340, 44);
	input.Position = UDim2.fromOffset(16, 250);
	input.ClearTextOnFocus = false;
	input.BackgroundColor3 = Color3.fromRGB(15, 18, 27);
	input.TextColor3 = Color3.fromRGB(255, 255, 255);
	input.TextSize = 18;
	input.Parent = panel;
	new Instance("UICorner").Parent = input;
	const status = label(300, "");
	const apply = button(panel, "", 16, 340, 340, 46);
	const tabs = new Array<TextButton>();
	let active = 0;
	let busy = false;
	function choose(i: number) {
		if (busy) return;
		active = i;
		const [key, name] = options[i];
		tabs.forEach((tab, index) => {
			tab.BackgroundColor3 = index === i ? Color3.fromRGB(144, 88, 31) : Color3.fromRGB(52, 56, 74);
		});
		input.Text = "";
		input.PlaceholderText = key === "general" ? "輸入武將姓名，例如趙雲" : key === "reset" ? "輸入「重置我的存檔」" : key === "level" ? "輸入等級 1～30" : key === "pack" ? "不用輸入" : "輸入整數";
		status.Text = key === "reset" ? "將清除個人進度並離線，無法復原" : key === "level" ? "設定後，該級經驗會歸零" : key === "set" ? "覆蓋目前金幣餘額" : key === "pack" ? "再按一次會取消資格，方便重測購買" : "只會修改你自己的存檔";
		apply.Text = key === "pack" ? "發放／取消新手主公包" : "確認" + (i >= 3 && i <= 5 ? "增加" : "") + name;
		apply.BackgroundColor3 = key === "reset" ? Color3.fromRGB(151, 45, 46) : Color3.fromRGB(33, 96, 86);
	}
	options.forEach((option, i) => {
		const tab = button(panel, option[1], 16 + (i % 3) * 116, 54 + math.floor(i / 3) * 48, 108);
		if (i === 8) tab.TextColor3 = Color3.fromRGB(255, 157, 146);
		tabs.push(tab);
		tab.Activated.Connect(() => choose(i));
	});
	apply.Activated.Connect(() => {
		if (busy) return;
		const key = options[active][0];
		const value = key === "pack" ? 0 : key === "general" || key === "reset" ? input.Text : tonumber(input.Text);
		if (value === undefined) { status.Text = "請先輸入數字"; return; }
		busy = true;
		status.Text = "處理中…";
		const [ok, result] = pcall(() => remote.InvokeServer(key, value) as unknown);
		status.Text = ok ? tostring(result) : "連線中斷，請先確認存檔";
		input.Text = "";
		busy = false;
	});
	open.Activated.Connect(() => { choose(0); gui.DisplayOrder = 110; panel.Visible = true; open.Visible = false; });
	close.Activated.Connect(() => { gui.DisplayOrder = 80; panel.Visible = false; open.Visible = true; });
	gui.Parent = player.WaitForChild("PlayerGui");
	resize();
}

if (allowed && reply === "ok") mount();
