// 頭像與左側「主公」共用戰力和稱號面板。
import { getProfileRemotes } from "shared/profileTypes";
import { HIDE_TITLE, PACK_ATTRIBUTE, STARTER_PACK, TITLE_ATTRIBUTE, canWearTitle } from "shared/starterPack";
import { menuEntry } from "./hudMenu";
// 即時顯示目前等級與官階、血量／攻擊加成、全部 4 個官階里程碑解鎖狀態與下一個解鎖等級。
import { RANKS, LORD_MAX_LEVEL, LORD_MILESTONES, lordCombatStats, lordLevelOf, rankFor, xpToNext } from "shared/rank";
import { TOY, OUTLINE, outlined } from "./hudArt";

const Players = game.GetService("Players");

const BG = Color3.fromRGB(20, 29, 46);
const CARD = Color3.fromRGB(30, 44, 68);
const GOLD = Color3.fromRGB(255, 215, 110);
const MINT = Color3.fromRGB(118, 240, 192);
const WHITE = Color3.fromRGB(245, 248, 255);
const MUTED = Color3.fromRGB(160, 174, 196);

function round(gui: GuiObject, radius: number): void {
	const c = new Instance("UICorner");
	c.CornerRadius = new UDim(0, radius);
	c.Parent = gui;
}

function stroke(gui: GuiObject, color: Color3, thickness: number): void {
	const s = new Instance("UIStroke");
	s.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
	s.Color = color;
	s.Thickness = thickness;
	s.Parent = gui;
}

export function mountLordStatsPanel(triggerParent: Frame): () => void {
	const me = Players.LocalPlayer;

	// 透明點擊區覆蓋在左上角主公頭像與血量／經驗條上，不增加任何額外主畫面按鈕。
	const hitArea = new Instance("TextButton");
	hitArea.Name = "LordStatsHit";
	hitArea.Size = UDim2.fromScale(1, 1);
	hitArea.BackgroundTransparency = 1;
	hitArea.Text = "";
	hitArea.ZIndex = 6;
	hitArea.Parent = triggerParent;

	const entry = menuEntry(3, "LordButton");
	entry.set("主公", "star", TOY.orange);
	const setTitle = getProfileRemotes().SetTitle;
	const gui = new Instance("ScreenGui");
	gui.Name = "LordMenu";
	gui.ResetOnSpawn = false;
	gui.DisplayOrder = 96; // 蓋過背包快捷列
	gui.Parent = me.WaitForChild("PlayerGui");

	const sheet = new Instance("Frame");
	sheet.Name = "Sheet";
	sheet.AnchorPoint = new Vector2(0.5, 0.5);
	sheet.Position = UDim2.fromScale(0.5, 0.5);
	sheet.BackgroundColor3 = BG;
	sheet.Active = true;
	sheet.Visible = false;
	round(sheet, 14);
	stroke(sheet, GOLD, 2);
	sheet.Parent = gui;
	const scale = new Instance("UIScale", sheet);

	const panel = new Instance("Frame");
	panel.Name = "LordStatsPanel";
	panel.Size = UDim2.fromOffset(308, 266);
	panel.BackgroundTransparency = 1;
	panel.Parent = sheet;

	const title = outlined(panel, "主公戰力", 18, UDim2.fromOffset(253, 24), UDim2.fromOffset(12, 8), GOLD);
	title.TextXAlignment = Enum.TextXAlignment.Left;
	title.ZIndex = 21;

	const closeBtn = new Instance("TextButton");
	closeBtn.Name = "Close";
	closeBtn.Size = UDim2.fromOffset(26, 26);
	closeBtn.Position = new UDim2(1, -34, 0, 7);
	closeBtn.BackgroundColor3 = Color3.fromRGB(54, 68, 92);
	closeBtn.Text = "X";
	closeBtn.Font = Enum.Font.GothamBold;
	closeBtn.TextSize = 15;
	closeBtn.TextColor3 = WHITE;
	closeBtn.ZIndex = 22;
	round(closeBtn, 8);
	closeBtn.Parent = sheet;

	const xpText = outlined(panel, "", 13, new UDim2(1, -24, 0, 18), UDim2.fromOffset(12, 34), MUTED);
	xpText.TextXAlignment = Enum.TextXAlignment.Left;
	xpText.ZIndex = 21;

	// 血量與攻擊兩個核心戰力膠囊
	const statRow = new Instance("Frame");
	statRow.Size = new UDim2(1, -24, 0, 46);
	statRow.Position = UDim2.fromOffset(12, 56);
	statRow.BackgroundTransparency = 1;
	statRow.ZIndex = 21;
	statRow.Parent = panel;

	function statCard(xScale: number, xOff: number): { main: TextLabel; sub: TextLabel } {
		const box = new Instance("Frame");
		box.Size = new UDim2(0.5, -4, 1, 0);
		box.Position = new UDim2(xScale, xOff, 0, 0);
		box.BackgroundColor3 = CARD;
		box.BorderSizePixel = 0;
		box.ZIndex = 21;
		round(box, 8);
		stroke(box, OUTLINE, 1);
		box.Parent = statRow;
		const main = outlined(box, "", 15, new UDim2(1, -8, 0, 22), UDim2.fromOffset(6, 4), MINT);
		main.TextXAlignment = Enum.TextXAlignment.Left;
		main.ZIndex = 22;
		const sub = outlined(box, "", 12, new UDim2(1, -8, 0, 16), UDim2.fromOffset(6, 26), MUTED);
		sub.TextXAlignment = Enum.TextXAlignment.Left;
		sub.ZIndex = 22;
		return { main, sub };
	}

	const hpCard = statCard(0, 0);
	const atkCard = statCard(0.5, 4);

	const msHeader = outlined(panel, "官階加成", 14, new UDim2(1, -24, 0, 20), UDim2.fromOffset(12, 110), GOLD);
	msHeader.TextXAlignment = Enum.TextXAlignment.Left;
	msHeader.ZIndex = 21;

	const msRows: TextLabel[] = [];
	for (let i = 0; i < LORD_MILESTONES.size(); i++) {
		const row = outlined(panel, "", 13, new UDim2(1, -24, 0, 22), UDim2.fromOffset(12, 134 + i * 24), WHITE);
		row.TextXAlignment = Enum.TextXAlignment.Left;
		row.ZIndex = 21;
		msRows.push(row);
	}

	const nextHint = outlined(panel, "", 13, new UDim2(1, -24, 0, 22), UDim2.fromOffset(12, 236), GOLD);
	nextHint.TextXAlignment = Enum.TextXAlignment.Left;
	nextHint.ZIndex = 21;

	const titles = new Instance("Frame");
	titles.Name = "Titles";
	titles.Size = UDim2.fromOffset(288, 266);
	titles.BackgroundColor3 = CARD;
	round(titles, 10);
	titles.Parent = sheet;
	const summary = outlined(titles, "", 16, UDim2.fromOffset(232, 24), UDim2.fromOffset(12, 6), GOLD);
	summary.TextXAlignment = Enum.TextXAlignment.Left;
	const choices = new Map<string, TextButton>();
	function choice(value: string, i: number): void {
		const hide = value === HIDE_TITLE;
		const button = new Instance("TextButton");
		button.Name = value;
		button.Size = UDim2.fromOffset(hide ? 264 : 129, 28);
		button.Position = UDim2.fromOffset(12 + (i % 2) * 135, 35 + math.floor(i / 2) * 33);
		button.Font = Enum.Font.GothamBold;
		button.TextSize = 14;
		round(button, 7);
		button.Parent = titles;
		button.Activated.Connect(() => {
			if (button.Interactable) setTitle.FireServer(value);
		});
		choices.set(value, button);
	}
	RANKS.forEach((rank, i) => choice(rank.name, i));
	choice(STARTER_PACK.title, RANKS.size());
	choice(HIDE_TITLE, RANKS.size() + 1);

	function refresh(): void {
		const lv = lordLevelOf(me);
		const active = me.GetAttribute(TITLE_ATTRIBUTE) ?? HIDE_TITLE;
		const pack = me.GetAttribute(PACK_ATTRIBUTE) === true;
		summary.Text = "頭頂稱號  ·  " + (active === HIDE_TITLE ? "隱藏中" : tostring(active));
		choices.forEach((button, value) => {
			const selected = active === value;
			const unlocked = canWearTitle(value, lv, pack);
			const rank = RANKS.find(r => r.name === value);
			const label = value === HIDE_TITLE ? "隱藏稱號" : value;
			const lock = rank ? "Lv." + rank.minLevel + " " : "新手包 · ";
			button.Text = (selected ? "✓ " : unlocked ? "" : lock) + label;
			button.Interactable = unlocked && !selected;
			button.BackgroundColor3 = selected ? GOLD : unlocked ? Color3.fromRGB(41, 102, 116) : BG;
			button.TextColor3 = selected ? BG : unlocked ? WHITE : MUTED;
		});
		const stats = lordCombatStats(lv);
		const rank = rankFor(lv);
		const xpRaw = me.GetAttribute("LordXp");
		const xp = typeIs(xpRaw, "number") ? xpRaw : 0;
		const hpPct = math.round((stats.hpMult - 1) * 100);
		const atkPct = math.round((stats.attackMult - 1) * 100);
		const hum = me.Character?.FindFirstChildOfClass("Humanoid");
		const liveMax = hum ? math.round(hum.MaxHealth) : math.round(100 * stats.hpMult);

		title.Text = string.format("主公 Lv.%d · %s", lv, rank.name);
		xpText.Text = lv >= LORD_MAX_LEVEL
			? "經驗：已達最高等級 Lv.30"
			: string.format("經驗：%d / %d", xp, xpToNext(lv));
		hpCard.main.Text = string.format("血量 +%d%%", hpPct);
		hpCard.sub.Text = string.format("上限 %d HP", liveMax);
		atkCard.main.Text = string.format("攻擊 +%d%%", atkPct);
		atkCard.sub.Text = string.format("倍率 %.2fx", stats.attackMult);

		for (let i = 0; i < LORD_MILESTONES.size(); i++) {
			const m = LORD_MILESTONES[i];
			const unlocked = lv >= m.level;
			msRows[i].Text = string.format("%s Lv.%d %s：%s", unlocked ? "✔" : "🔒", m.level, m.rankName, m.shortLabel);
			msRows[i].TextColor3 = unlocked ? MINT : MUTED;
		}
		if (stats.nextMilestone !== undefined) {
			nextHint.Text = string.format("▶ 下個解鎖：Lv.%d %s（%s）", stats.nextMilestone.level, stats.nextMilestone.rankName, stats.nextMilestone.shortLabel);
			nextHint.TextColor3 = GOLD;
		} else {
			nextHint.Text = "★ 全部官階被動已解鎖！";
			nextHint.TextColor3 = MINT;
		}
	}

	function fit(): void {
		const size = gui.AbsoluteSize;
		const tall = size.Y > size.X;
		const w = tall ? 308 : 602;
		const h = tall ? 542 : 278;
		panel.Position = UDim2.fromOffset(0, 6);
		titles.Position = tall ? UDim2.fromOffset(10, 270) : UDim2.fromOffset(308, 6);
		sheet.Size = UDim2.fromOffset(w, h);
		scale.Scale = math.clamp(math.min((size.X - 18) / w, (size.Y - 18) / h), 0.1, 1.15);
	}

	const hud = triggerParent.FindFirstAncestorOfClass("ScreenGui");
	hud?.GetPropertyChangedSignal("Enabled").Connect(() => {
		if (!hud.Enabled) sheet.Visible = false;
	});

	function toggle(): void {
		if (hud && !hud.Enabled) return;
		sheet.Visible = !sheet.Visible;
		if (sheet.Visible) {
			fit();
			refresh();
		}
	}

	entry.button.Activated.Connect(toggle);
	hitArea.Activated.Connect(toggle);
	closeBtn.Activated.Connect(() => { sheet.Visible = false; });
	for (const attr of ["LordLevel", "LordXp", "CompanionChar", TITLE_ATTRIBUTE, PACK_ATTRIBUTE]) {
		me.GetAttributeChangedSignal(attr).Connect(() => {
			if (sheet.Visible) refresh();
		});
	}
	gui.GetPropertyChangedSignal("AbsoluteSize").Connect(() => {
		if (sheet.Visible) fit();
	});
	return refresh;
}
