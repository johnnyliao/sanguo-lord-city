// 點擊左上角主公頭像／等級條展開的「主公戰力」浮動卡片（不新增主畫面多餘按鈕、不擠壓手機 HUD）。
// 即時顯示目前等級與官階、血量／攻擊加成、全部 4 個官階里程碑解鎖狀態與下一個解鎖等級。
import { LORD_MAX_LEVEL, LORD_MILESTONES, lordCombatStats, lordLevelOf, rankFor, xpToNext } from "shared/rank";
import { OUTLINE, outlined } from "./hudArt";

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

export function mountLordStatsPanel(root: Frame, triggerParent: Frame): () => void {
	const me = Players.LocalPlayer;

	// 透明點擊區覆蓋在左上角主公頭像與血量／經驗條上，不增加任何額外主畫面按鈕。
	const hitArea = new Instance("TextButton");
	hitArea.Name = "LordStatsHit";
	hitArea.Size = UDim2.fromScale(1, 1);
	hitArea.BackgroundTransparency = 1;
	hitArea.Text = "";
	hitArea.ZIndex = 6;
	hitArea.Parent = triggerParent;

	const panel = new Instance("Frame");
	panel.Name = "LordStatsPanel";
	panel.Size = UDim2.fromOffset(296, 266);
	panel.Position = UDim2.fromOffset(12, 74);
	panel.BackgroundColor3 = BG;
	panel.BackgroundTransparency = 0.06;
	panel.BorderSizePixel = 0;
	panel.Visible = false;
	panel.ZIndex = 20;
	round(panel, 12);
	stroke(panel, Color3.fromRGB(182, 146, 83), 2);
	panel.Parent = root;

	const title = outlined(panel, "主公戰力", 18, UDim2.fromOffset(190, 24), UDim2.fromOffset(12, 8), GOLD);
	title.TextXAlignment = Enum.TextXAlignment.Left;
	title.ZIndex = 21;

	const closeBtn = new Instance("TextButton");
	closeBtn.Name = "Close";
	closeBtn.Size = UDim2.fromOffset(26, 26);
	closeBtn.Position = new UDim2(1, -34, 0, 7);
	closeBtn.BackgroundColor3 = Color3.fromRGB(54, 68, 92);
	closeBtn.Text = "✕";
	closeBtn.Font = Enum.Font.GothamBold;
	closeBtn.TextSize = 15;
	closeBtn.TextColor3 = WHITE;
	closeBtn.ZIndex = 22;
	round(closeBtn, 8);
	closeBtn.Parent = panel;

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

	const msHeader = outlined(panel, "官階被動里程碑", 14, new UDim2(1, -24, 0, 20), UDim2.fromOffset(12, 110), GOLD);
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

	function refresh(): void {
		const lv = lordLevelOf(me);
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
			: string.format("經驗：%d / %d（點頭像可收合）", xp, xpToNext(lv));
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
		const w = math.clamp(root.AbsoluteSize.X - 24, 240, 304);
		const topY = triggerParent.AbsolutePosition.Y - root.AbsolutePosition.Y + triggerParent.AbsoluteSize.Y + 8;
		panel.Size = UDim2.fromOffset(w, 266);
		panel.Position = UDim2.fromOffset(12, math.max(66, topY));
	}

	function toggle(): void {
		panel.Visible = !panel.Visible;
		if (panel.Visible) {
			fit();
			refresh();
		}
	}

	hitArea.Activated.Connect(toggle);
	closeBtn.Activated.Connect(() => { panel.Visible = false; });
	for (const attr of ["LordLevel", "LordXp", "CompanionChar"]) {
		me.GetAttributeChangedSignal(attr).Connect(() => {
			if (panel.Visible) refresh();
		});
	}
	root.GetPropertyChangedSignal("AbsoluteSize").Connect(() => {
		if (panel.Visible) fit();
	});
	return refresh;
}
