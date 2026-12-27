// 副本畫面（資料驅動）：入口面板（單人／組隊、倒數、準備提示）、Roblox 頂列（和 GM 同一排、在 GM 左邊）的波數與倒數進度條和「離開副本」、
// 離開確認視窗（倒數 3 秒才能確認）、通關結算（S／A／B／C 評級）。副本中暫時隱藏主城導引和左側主城按鈕。
// 伺服器（dungeon.server.ts）決定能不能進場和發不發獎。
import { DEFAULT_DUNGEON_ID, getDungeonDef, listDungeons, type DungeonDef, type DungeonId } from "shared/dungeons";
import { getDungeonRemotes, type DungeonOp, type DungeonScoreRow, type DungeonStateMsg, type LobbyView } from "shared/dungeonNet";
import { EDGE, lordSize, TOP } from "./hudLayout";
import { ITEMS } from "shared/armory";
import { DUNGEON_ITEMS, getDungeonRewardForGrade, type DungeonGrade } from "shared/dungeonRules";
import { commas, GREEN, outlined, RED, slimBar, toy, TOY, WHITE, YELLOW } from "./hudArt";
import { addLobbyButtons, showRecruit } from "./dungeonRecruitUi";
import { notify } from "./notice";
import "./dungeonCameraClamp";
import { play as cue } from "./sfx";

const Players = game.GetService("Players");
const player = Players.LocalPlayer;
const TweenService = game.GetService("TweenService");
const Workspace = game.GetService("Workspace");
const RunService = game.GetService("RunService");
const remotes = getDungeonRemotes();

const WIDTH = 420;
const HEIGHT = 292;
/** 面板底部多加一排「召集路人」「邀請好友」的高度（含間距）。 */
const EXTRA_ROW = 54;
const BAR_WIDTH = 230;
const LEAVE_WIDTH = 116;
/** 頂列裡波數條和離開鈕的高度上限；頂列比較矮時跟著縮小。 */
const TOPBAR_ITEM_HEIGHT = 36;
const TOPBAR_GAP = 8;
/** GM 鈕的點擊範圍寬 48、貼齊右邊，再留 8 的空隙，所以整組靠右停在離右邊 56 的地方。 */
const GM_RESERVED = 56;
/** 「確認離開」要等幾秒才能按。 */
const CONFIRM_SECONDS = 3;
const MENUS = ["RosterOpen", "InventoryOpen", "ArmoryOpen", "DailyOpen", "StarterPackOpen", "FieldInputLocked"];
/** 副本中要暫時隱藏的主城畫面：導引，以及左側按鈕（武將、背包、鎖門、簽到都在 CityMenu 裡）。 */
const HIDE_IN_RUN = ["WorldGuide", "GuideTips", "CityMenu"];
const GRADE_COLORS: Record<DungeonGrade, Color3> = {
	S: Color3.fromRGB(255, 205, 64),
	A: Color3.fromRGB(186, 120, 255),
	B: GREEN,
	C: Color3.fromRGB(190, 190, 190),
};

let activeDungeonId: DungeonId = DEFAULT_DUNGEON_ID;
let run: Extract<DungeonStateMsg, { kind: "run" }> | undefined;
let result: Extract<DungeonStateMsg, { kind: "result" }> | undefined;
const lobbies = new Map<DungeonId, LobbyView | undefined>();
let rewardsLeft = getDungeonDef(DEFAULT_DUNGEON_ID).rewards.rewardsPerDay;
/** 確認視窗打開的時間；undefined 表示沒開。 */
let confirmOpenedAt: number | undefined;

function currentDef(): DungeonDef {
	return getDungeonDef(activeDungeonId);
}
function currentLobby(): LobbyView | undefined {
	return lobbies.get(activeDungeonId);
}
function request(op: DungeonOp): void {
	cue("click");
	remotes.DungeonRequest.FireServer(op, activeDungeonId);
}
function screen(name: string, order: number): ScreenGui {
	const gui = new Instance("ScreenGui");
	gui.Name = name;
	gui.ResetOnSpawn = false;
	gui.ScreenInsets = Enum.ScreenInsets.CoreUISafeInsets;
	gui.DisplayOrder = order;
	gui.Enabled = false;
	gui.Parent = player.WaitForChild("PlayerGui");
	return gui;
}
function toyButton(parent: Instance, name: string, word: string, color: Color3, size: UDim2, pos: UDim2, textSize: number): { button: TextButton; word: TextLabel } {
	const button = new Instance("TextButton");
	button.Name = name;
	button.Text = "";
	button.Size = size;
	button.Position = pos;
	toy(button, color, new UDim(0, 14));
	const label = outlined(button, word, textSize, new UDim2(1, 0, 1, -6), UDim2.fromOffset(0, 0));
	button.Parent = parent;
	return { button, word: label };
}
function clock(seconds: number): string {
	const s = math.max(0, math.ceil(seconds));
	return string.format("%d:%02d", math.floor(s / 60), s % 60);
}

// ---------- 入口面板 ----------

const menu = screen("DungeonMenu", 105);
const panel = new Instance("Frame");
panel.Name = "Panel";
panel.Active = true;
panel.AnchorPoint = new Vector2(0.5, 0.5);
panel.Position = UDim2.fromScale(0.5, 0.5);
panel.Size = UDim2.fromOffset(WIDTH, HEIGHT + EXTRA_ROW);
toy(panel, TOY.violet, new UDim(0, 20), 4);
panel.Parent = menu;
const scale = new Instance("UIScale", panel);
const menuTitle = outlined(panel, "", 28, UDim2.fromOffset(240, 40), UDim2.fromOffset(18, 8), YELLOW);
menuTitle.TextXAlignment = Enum.TextXAlignment.Left;
const close = toyButton(panel, "Close", "×", TOY.red, UDim2.fromOffset(46, 42), UDim2.fromOffset(WIDTH - 58, 8), 28);
const menuSubtitle = outlined(panel, "", 18, UDim2.fromOffset(WIDTH - 36, 26), UDim2.fromOffset(18, 56));
const rewardLine = outlined(panel, "通關獎勵依評分：", 17, UDim2.fromOffset(WIDTH - 36, 26), UDim2.fromOffset(18, 84), YELLOW);
rewardLine.RichText = true;
const menuTip = outlined(panel, "", 16, UDim2.fromOffset(WIDTH - 36, 24), UDim2.fromOffset(18, 112), WHITE);
const info = outlined(panel, "", 17, UDim2.fromOffset(WIDTH - 36, 26), UDim2.fromOffset(18, 140));
// 隊員名單：在隊伍裡（或看到有隊伍）時顯示，隊長標成黃色。
const roster = outlined(panel, "", 16, UDim2.fromOffset(WIDTH - 36, 24), UDim2.fromOffset(18, 168), WHITE);
roster.TextTruncate = Enum.TextTruncate.AtEnd;
roster.Visible = false;
const solo = toyButton(panel, "Solo", "單人挑戰", TOY.orange, UDim2.fromOffset(184, 66), UDim2.fromOffset(18, 204), 22);
const team = toyButton(panel, "Team", "組隊挑戰", TOY.green, UDim2.fromOffset(184, 66), UDim2.fromOffset(WIDTH - 202, 204), 22);
// 隊長專用：不等倒數直接出發。
const start = toyButton(panel, "Start", "立即出發", TOY.green, UDim2.fromOffset(184, 66), UDim2.fromOffset(WIDTH - 202, 204), 22);
start.button.Visible = false;
// 最下面一排：在隊伍裡顯示「召集路人」＋「邀請好友」，否則只有置中的「邀請好友」。
const lobbyButtons = addLobbyButtons(panel, HEIGHT + EXTRA_ROW, HEIGHT - 14, WIDTH);

/** 隊員名字；不在這台伺服器上（剛離線）就不列。 */
function memberName(userId: number): string | undefined {
	const other = Players.GetPlayerByUserId(userId);
	if (other === undefined) return undefined;
	return other.DisplayName !== "" ? other.DisplayName : other.Name;
}

function inLobby(): boolean {
	const lobby = currentLobby();
	return lobby !== undefined && lobby.members.includes(player.UserId);
}
let drawnMenuDungeonId: DungeonId | undefined;
function drawMenu(): void {
	const def = currentDef();
	const lobby = currentLobby();
	if (drawnMenuDungeonId !== def.id) {
		drawnMenuDungeonId = def.id;
		menuTitle.Text = def.name;
		menuSubtitle.Text = def.subtitle;
		menuTip.Text = def.tip;
		rewardLine.Text = "通關獎勵依評分：" + (["S", "A", "B", "C"] as DungeonGrade[])
			.map((g) => {
				const r = getDungeonRewardForGrade(g, def);
				return string.format('<font color="#%s">%s</font> %d金%d碎%d經', GRADE_COLORS[g].ToHex(), g, r.gold, r.shards, r.xp);
			})
			.join("　");
	}
	const mine = inLobby();
	// 隊長是開隊伍的人（members[0]）；隊長離開後下一位自動接任。
	const leader = mine && lobby !== undefined && lobby.members[0] === player.UserId;
	solo.button.Visible = !mine;
	start.button.Visible = leader;
	team.button.BackgroundColor3 = mine ? TOY.grey : TOY.green;
	// 隊長：左邊「離開隊伍」、右邊「立即出發」並排；其他人維持原本的位置。
	team.button.Position = UDim2.fromOffset(leader ? 18 : mine ? (WIDTH - 184) / 2 : WIDTH - 202, 204);
	const count = lobby !== undefined ? string.format("%d/%d", lobby.members.size(), def.maxPlayers) : "";
	team.word.Text = mine ? "離開隊伍" : lobby !== undefined ? "加入隊伍 " + count : "組隊挑戰";
	roster.Visible = lobby !== undefined;
	if (lobby !== undefined) {
		const names: string[] = [];
		lobby.members.forEach((id, index) => {
			const name = memberName(id);
			if (name !== undefined) names.push(index === 0 ? string.format('<font color="#%s">隊長 %s</font>', YELLOW.ToHex(), name) : name);
		});
		roster.RichText = true;
		roster.Text = "隊員：" + names.join("、");
	}
	if (lobby !== undefined) {
		const left = math.max(0, math.ceil(lobby.startsAt - Workspace.GetServerTimeNow()));
		info.Text = !mine ? string.format("有隊伍 %d 秒後出發", left)
			: leader ? string.format("隊伍 %s，%d 秒後出發，可按「立即出發」", count, left)
			: string.format("隊伍 %s，%d 秒後出發 · 等待隊長出發…", count, left);
		info.TextColor3 = GREEN;
	} else {
		info.Text = rewardsLeft > 0 ? string.format("今天還能領獎 %d 次", rewardsLeft) : "今天的獎勵領完了，還是可以挑戰";
		info.TextColor3 = WHITE;
	}
	lobbyButtons.refresh(lobby, menu.Enabled, run !== undefined || result !== undefined, def, lobbies);
}
function showMenu(open: boolean): void {
	menu.Enabled = open;
	if (open) drawMenu();
	else lobbyButtons.refresh(currentLobby(), false, run !== undefined || result !== undefined, currentDef(), lobbies);
}
function nearEntrance(): boolean {
	const at = player.Character?.GetPivot().Position;
	const ent = currentDef().entrance;
	return at !== undefined && new Vector3(at.X - ent.position.X, 0, at.Z - ent.position.Z).Magnitude <= ent.range;
}

solo.button.Activated.Connect(() => request("solo"));
start.button.Activated.Connect(() => {
	const lobby = currentLobby();
	if (!inLobby() || lobby === undefined || lobby.members[0] !== player.UserId) return;
	request("start");
});
team.button.Activated.Connect(() => request(inLobby() ? "leave" : currentLobby() !== undefined ? "join" : "open"));
close.button.Activated.Connect(() => {
	// 關掉面板就看不到倒數，所以同時退出隊伍。
	if (inLobby()) request("leave");
	else cue("click");
	showMenu(false);
});

// ---------- 進度條與離開 ----------

const hud = screen("DungeonHud", 105);
// 波數條和「離開副本」放在 Roblox 頂列那一排（TopbarSafeInsets：左邊 Roblox 按鈕到右邊安全區之間），
// 靠右排在 GM 左邊。確認視窗和結算仍留在 CoreUISafeInsets 的 DungeonHud，置中在整個畫面。
const topbar = new Instance("ScreenGui");
topbar.Name = "DungeonTopbar";
topbar.ResetOnSpawn = false;
topbar.ScreenInsets = Enum.ScreenInsets.TopbarSafeInsets;
topbar.DisplayOrder = 22;
topbar.ZIndexBehavior = Enum.ZIndexBehavior.Sibling;
topbar.Enabled = false;
topbar.Parent = player.WaitForChild("PlayerGui");
const strip = new Instance("Frame");
strip.Name = "Progress";
strip.BackgroundColor3 = Color3.fromRGB(19, 24, 38);
strip.BackgroundTransparency = 0.35;
strip.BorderSizePixel = 0;
new Instance("UICorner", strip).CornerRadius = new UDim(0, 12);
strip.Parent = topbar;
const waveWord = outlined(strip, "", 18, new UDim2(0.66, -8, 0, 26), UDim2.fromOffset(10, 3));
waveWord.TextXAlignment = Enum.TextXAlignment.Left;
const timeWord = outlined(strip, "", 18, new UDim2(0.34, -8, 0, 26), new UDim2(0.66, 0, 0, 3), YELLOW);
timeWord.TextXAlignment = Enum.TextXAlignment.Right;
const timeBar = slimBar(strip, "Time", 7, YELLOW);
timeBar.rail.Position = new UDim2(0, 10, 1, -13);
timeBar.rail.Size = new UDim2(1, -20, 0, 7);
// 頂列比較窄時，文字跟著框縮小，不會超出或疊到旁邊。
for (const label of [waveWord, timeWord]) {
	label.TextScaled = true;
	const limit = new Instance("UITextSizeConstraint", label);
	limit.MaxTextSize = 18;
}
const leave = toyButton(topbar, "Leave", "離開副本", TOY.red, UDim2.fromOffset(LEAVE_WIDTH, TOPBAR_ITEM_HEIGHT), UDim2.fromOffset(0, 0), 18);
leave.word.TextScaled = true;
new Instance("UITextSizeConstraint", leave.word).MaxTextSize = 18;

// 離開確認視窗
const shade = new Instance("TextButton");
shade.Name = "LeaveShade";
shade.Text = "";
shade.AutoButtonColor = false;
shade.BackgroundColor3 = Color3.fromRGB(0, 0, 0);
shade.BackgroundTransparency = 0.5;
shade.Size = UDim2.fromScale(1, 1);
shade.Visible = false;
shade.ZIndex = 5;
shade.Parent = hud;
const dialog = new Instance("Frame");
dialog.Name = "LeaveConfirm";
dialog.Active = true;
dialog.AnchorPoint = new Vector2(0.5, 0.5);
dialog.Position = UDim2.fromScale(0.5, 0.5);
dialog.Size = UDim2.fromOffset(380, 200);
dialog.ZIndex = 6;
dialog.Visible = false;
toy(dialog, TOY.violet, new UDim(0, 20), 4);
dialog.Parent = hud;
const dialogScale = new Instance("UIScale", dialog);
outlined(dialog, "確定要離開副本嗎？", 26, UDim2.fromOffset(340, 40), UDim2.fromOffset(20, 18), YELLOW).ZIndex = 7;
outlined(dialog, "離開後本次挑戰不會獲得獎勵", 18, UDim2.fromOffset(340, 28), UDim2.fromOffset(20, 66)).ZIndex = 7;
const stay = toyButton(dialog, "Stay", "繼續戰鬥", TOY.green, UDim2.fromOffset(160, 56), UDim2.fromOffset(20, 124), 22);
const confirm = toyButton(dialog, "ConfirmLeave", "確認離開 (3)", TOY.grey, UDim2.fromOffset(160, 56), UDim2.fromOffset(200, 124), 22);
for (const b of [stay.button, confirm.button]) {
	b.ZIndex = 7;
	b.FindFirstChildOfClass("TextLabel")!.ZIndex = 8;
}

// 結算畫面
const banner = new Instance("Frame");
banner.Name = "Result";
banner.AnchorPoint = new Vector2(0.5, 0.5);
banner.Position = UDim2.fromScale(0.5, 0.42);
banner.Size = UDim2.fromOffset(360, 240);
banner.Visible = false;
toy(banner, TOY.violet, new UDim(0, 20), 4);
banner.Parent = hud;
const bannerScale = new Instance("UIScale", banner);
const resultTitle = outlined(banner, "", 28, UDim2.fromOffset(320, 40), UDim2.fromOffset(20, 12), YELLOW);
const gradeWord = outlined(banner, "", 64, UDim2.fromOffset(120, 84), UDim2.fromOffset(20, 58));
const resultStats = outlined(banner, "", 20, UDim2.fromOffset(190, 60), UDim2.fromOffset(150, 66));
resultStats.TextXAlignment = Enum.TextXAlignment.Left;
const resultReward = outlined(banner, "", 20, UDim2.fromOffset(320, 32), UDim2.fromOffset(20, 160), YELLOW);

const resultItems = outlined(banner, "", 16, UDim2.fromOffset(320, 24), UDim2.fromOffset(20, 194), Color3.fromRGB(169, 255, 204));
resultItems.TextScaled = true;
new Instance("UITextSizeConstraint", resultItems).MaxTextSize = 16;

function layout(): void {
	// 入口面板在自己的畫面裡，用那個畫面的大小；沒開啟的畫面大小可能是舊的。
	const own = menu.AbsoluteSize;
	if (own.X >= 1) scale.Scale = math.min(1.15, (own.X - 20) / WIDTH, (own.Y - 16) / (HEIGHT + EXTRA_ROW));
	const size = hud.AbsoluteSize;
	if (size.X < 1) return;
	dialogScale.Scale = math.min(1, (size.X - 20) / 380, (size.Y - 16) / 200);
	bannerScale.Scale = math.min(1.1, (size.X - 20) / banner.Size.X.Offset, (size.Y - 16) / banner.Size.Y.Offset);
}

/** 頂列：〔波數條〕〔離開副本〕並排，靠右停在 GM 左邊，垂直置中在頂列那一排。 */
function layoutTopbar(): void {
	const size = topbar.AbsoluteSize;
	if (size.X < 1 || size.Y < 1) return;
	const h = math.clamp(size.Y - 8, 24, TOPBAR_ITEM_HEIGHT);
	const y = math.floor((size.Y - h) / 2);
	// 左邊留 6，右邊留給 GM。窄螢幕（例如直向手機）放不下時，兩個一起按比例縮小。
	const avail = size.X - GM_RESERVED - 6 - TOPBAR_GAP;
	let barW = BAR_WIDTH;
	let leaveW = LEAVE_WIDTH;
	if (barW + leaveW > avail) {
		// 先保住離開鈕至少 76 寬（好按、字看得清楚），剩下給波數條；再不夠就兩個一起縮。
		const fit = avail / (BAR_WIDTH + LEAVE_WIDTH);
		leaveW = math.max(76, math.floor(LEAVE_WIDTH * fit));
		barW = math.max(60, math.floor(avail - leaveW));
		if (barW + leaveW > avail) {
			leaveW = math.max(52, math.floor(avail * 0.4));
			barW = math.max(40, avail - leaveW);
		}
	}
	const leaveX = size.X - GM_RESERVED - leaveW;
	strip.Position = UDim2.fromOffset(leaveX - TOPBAR_GAP - barW, y);
	strip.Size = UDim2.fromOffset(barW, h);
	leave.button.Position = UDim2.fromOffset(leaveX, y);
	leave.button.Size = UDim2.fromOffset(leaveW, h);
	// 進度條跟著高度調整，矮的時候不會壓到文字。
	const railH = h >= 34 ? 7 : 5;
	timeBar.rail.Position = new UDim2(0, 10, 1, -(railH + 4));
	timeBar.rail.Size = new UDim2(1, -20, 0, railH);
	const textH = h - railH - 6;
	waveWord.Size = new UDim2(0.66, -8, 0, textH);
	waveWord.Position = UDim2.fromOffset(10, 2);
	timeWord.Size = new UDim2(0.34, -8, 0, textH);
	timeWord.Position = new UDim2(0.66, 0, 0, 2);
}

function confirmLeft(): number {
	return confirmOpenedAt === undefined ? 0 : math.max(0, CONFIRM_SECONDS - (os.clock() - confirmOpenedAt));
}
function drawConfirm(): void {
	const open = confirmOpenedAt !== undefined && run !== undefined;
	shade.Visible = open;
	dialog.Visible = open;
	if (!open) return;
	const left = confirmLeft();
	const ready = left <= 0;
	confirm.word.Text = ready ? "確認離開" : string.format("確認離開 (%d)", math.ceil(left));
	confirm.button.BackgroundColor3 = ready ? TOY.red : TOY.grey;
	confirm.word.TextTransparency = ready ? 0 : 0.35;
}
function closeConfirm(): void {
	confirmOpenedAt = undefined;
	drawConfirm();
}

function drawRun(): void {
	if (run === undefined) return;
	const left = math.max(0, run.endsAt - Workspace.GetServerTimeNow());
	waveWord.Text = run.wave === 0 ? "準備開戰！"
		: run.remaining === 0 ? (run.boss ? "關主倒下！" : "下一波來了！")
		: run.boss ? "打敗關主！" : string.format("第 %d 波  剩 %d 人", run.wave, run.remaining);
	timeWord.Text = clock(left);
	timeWord.TextColor3 = left <= 30 ? RED : YELLOW;
	timeBar.fill.BackgroundColor3 = left <= 30 ? RED : YELLOW;
	const limit = getDungeonDef(run.dungeonId ?? activeDungeonId).timeLimit;
	timeBar.fill.Size = UDim2.fromScale(math.clamp(left / limit, 0, 1), 1);
	drawConfirm();
}
function drawResult(): void {
	const r = result;
	banner.Visible = r !== undefined;
	if (r === undefined) return;
	drawScoreboard(r.scoreboard);
	resultItems.Text = r.won && !r.limited ? DUNGEON_ITEMS[r.grade].map((item) => ITEMS[item.id].name + "×" + item.count).join("  ") : "";
	if (!r.won) {
		resultTitle.Text = "挑戰失敗";
		gradeWord.Text = "";
		// 沒帶原因的舊伺服器照舊寫「時間到了」；生怪失敗不是時間到。
		resultStats.Text = r.reason === "spawnFailed" ? "敵人沒有出現，\n再試一次吧！" : "時間到了，\n再試一次吧！";
		resultReward.Text = "本次沒有獎勵";
		resultReward.TextColor3 = WHITE;
		return;
	}
	resultTitle.Text = "通關！評級";
	gradeWord.Text = r.grade;
	gradeWord.TextColor3 = GRADE_COLORS[r.grade] ?? WHITE;
	resultStats.Text = string.format("死亡 %d 次\n通關時間 %s", r.deaths, clock(r.clearSeconds));
	const xpSuffix = (r.xp ?? 0) > 0 ? string.format(" / +%d 經驗", r.xp!) : "";
	resultReward.Text = r.limited ? "今天的獎勵已經領完了" : string.format("+%d 金幣 / +%d 碎片%s", r.gold, r.shards, xpSuffix);
	resultReward.TextColor3 = r.limited ? WHITE : YELLOW;
}

const hiddenBefore = new Map<string, boolean>();
function syncHidden(): void {
	const guiParent = hud.Parent;
	if (guiParent === undefined) return;
	for (const name of HIDE_IN_RUN) {
		const g = guiParent.FindFirstChild(name);
		if (g === undefined || !g.IsA("ScreenGui")) continue;
		if (run !== undefined || result !== undefined) {
			if (g.Enabled) {
				hiddenBefore.set(name, true);
				g.Enabled = false;
			}
		} else if (hiddenBefore.has(name)) {
			hiddenBefore.delete(name);
			g.Enabled = true;
		}
	}
}
function syncHud(): void {
	const covered = MENUS.some((name) => player.GetAttribute(name) === true) || Workspace.GetAttribute("LookPreviewActive") === true;
	hud.Enabled = (run !== undefined || result !== undefined) && !covered;
	topbar.Enabled = run !== undefined && !covered;
	strip.Visible = run !== undefined;
	leave.button.Visible = run !== undefined;
	if (run === undefined) confirmOpenedAt = undefined;
	syncHidden();
	drawResult();
	drawRun();
	drawConfirm();
	if (run !== undefined) layoutTopbar();
	syncParty();
	syncPointers();
}

leave.button.Activated.Connect(() => {
	if (run === undefined || confirmOpenedAt !== undefined) return;
	cue("click");
	confirmOpenedAt = os.clock();
	drawConfirm();
});
stay.button.Activated.Connect(() => {
	cue("click");
	closeConfirm();
});
confirm.button.Activated.Connect(() => {
	if (confirmOpenedAt === undefined || run === undefined || confirmLeft() > 0) return;
	closeConfirm();
	request("leave");
});
hud.GetPropertyChangedSignal("AbsoluteSize").Connect(() => {
	layout();
	layoutParty();
});
topbar.GetPropertyChangedSignal("AbsoluteSize").Connect(layoutTopbar);
topbar.GetPropertyChangedSignal("Enabled").Connect(layoutTopbar);
for (const name of MENUS) player.GetAttributeChangedSignal(name).Connect(syncHud);
for (const key of ["AbsoluteSize", "Enabled"] as const) menu.GetPropertyChangedSignal(key).Connect(layout);
layout();
layoutTopbar();

// ---------- 隊友狀態欄（組隊副本） ----------
// 放在左上角主公血條下方：副本中左側主城按鈕已隱藏，這裡不會壓到主公、金幣、目標條、搖桿或技能鈕。

const PARTY_WIDTH = 176;
const PARTY_HEAD = 24;
const PARTY_ROW = 36;
const PARTY_PAD = 6;
let MAX_PARTY_SIZE = 4;
for (const d of listDungeons()) if (d.maxPlayers > MAX_PARTY_SIZE) MAX_PARTY_SIZE = d.maxPlayers;
const PARTY_MAX = MAX_PARTY_SIZE - 1;

const party = new Instance("Frame");
party.Name = "Party";
party.Active = false;
party.BackgroundColor3 = Color3.fromRGB(19, 24, 38);
party.BackgroundTransparency = 0.35;
party.BorderSizePixel = 0;
party.Visible = false;
new Instance("UICorner", party).CornerRadius = new UDim(0, 12);
party.Parent = hud;
const partyScale = new Instance("UIScale", party);
const partyTitle = outlined(party, "隊友", 15, new UDim2(1, -16, 0, 20), UDim2.fromOffset(8, 3), YELLOW);
partyTitle.TextXAlignment = Enum.TextXAlignment.Left;

interface PartyRow {
	box: Frame;
	name: TextLabel;
	hp: TextLabel;
	fill: Frame;
	userId: number | undefined;
	conns: RBXScriptConnection[];
	/** 上次畫的內容，沒變就不重寫屬性。 */
	shown: string;
	shownRatio: number;
}

function makeRow(index: number): PartyRow {
	const box = new Instance("Frame");
	box.Name = "Mate" + (index + 1);
	box.BackgroundTransparency = 1;
	box.Position = UDim2.fromOffset(8, PARTY_HEAD + index * PARTY_ROW);
	box.Size = new UDim2(1, -16, 0, PARTY_ROW);
	box.Visible = false;
	box.Parent = party;
	const name = outlined(box, "", 15, new UDim2(0.62, 0, 0, 20), UDim2.fromOffset(0, 0));
	name.TextXAlignment = Enum.TextXAlignment.Left;
	name.TextTruncate = Enum.TextTruncate.AtEnd;
	const hp = outlined(box, "", 14, new UDim2(0.38, 0, 0, 20), UDim2.fromScale(0.62, 0));
	hp.TextXAlignment = Enum.TextXAlignment.Right;
	// 「倒地復活中」比數字長，縮放塞進右側，不會蓋到名字。
	hp.TextScaled = true;
	const hpLimit = new Instance("UITextSizeConstraint", hp);
	hpLimit.MaxTextSize = 14;
	const bar = slimBar(box, "Health", 8, GREEN);
	bar.rail.Position = UDim2.fromOffset(0, 23);
	bar.rail.Size = new UDim2(1, 0, 0, 8);
	return { box, name, hp, fill: bar.fill, userId: undefined, conns: [], shown: "", shownRatio: -1 };
}
const partyRows: PartyRow[] = [];
for (let i = 0; i < PARTY_MAX; i++) partyRows.push(makeRow(i));

function hpColor(ratio: number): Color3 {
	return ratio > 0.5 ? YELLOW.Lerp(GREEN, (ratio - 0.5) * 2) : RED.Lerp(YELLOW, ratio * 2);
}

function mateHumanoid(userId: number): Humanoid | undefined {
	const other = Players.GetPlayerByUserId(userId);
	return other?.Character?.FindFirstChildOfClass("Humanoid");
}

function drawRow(row: PartyRow): void {
	if (row.userId === undefined) return;
	const hum = mateHumanoid(row.userId);
	const down = hum === undefined || hum.Health <= 0;
	const key = down ? "down" : string.format("%d/%d", math.ceil(hum!.Health), math.ceil(hum!.MaxHealth));
	if (key === row.shown) return;
	const first = row.shown === "";
	row.shown = key;
	const ratio = down ? 0 : math.clamp(hum!.Health / math.max(1, hum!.MaxHealth), 0, 1);
	if (down) {
		row.hp.Text = "倒地復活中";
		row.hp.TextColor3 = RED;
		row.name.TextTransparency = 0.35;
	} else {
		row.hp.Text = key;
		row.hp.TextColor3 = WHITE;
		row.name.TextTransparency = 0;
	}
	if (math.abs(ratio - row.shownRatio) > 0.001 || first) {
		row.shownRatio = ratio;
		const goal = { Size: UDim2.fromScale(ratio, 1), BackgroundColor3: down ? RED : hpColor(ratio) };
		if (first) {
			row.fill.Size = goal.Size;
			row.fill.BackgroundColor3 = goal.BackgroundColor3;
		} else {
			TweenService.Create(row.fill, new TweenInfo(0.2, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), goal).Play();
		}
	}
}

function unbindRow(row: PartyRow): void {
	for (const conn of row.conns) conn.Disconnect();
	row.conns = [];
	row.userId = undefined;
	row.shown = "";
	row.shownRatio = -1;
	row.box.Visible = false;
}

function bindRow(row: PartyRow, userId: number): void {
	if (row.userId === userId) {
		drawRow(row);
		return;
	}
	unbindRow(row);
	row.userId = userId;
	const other = Players.GetPlayerByUserId(userId);
	row.name.Text = other === undefined ? "隊友" : other.DisplayName !== "" ? other.DisplayName : other.Name;
	row.box.Visible = true;
	const refresh = () => drawRow(row);
	if (other !== undefined) {
		const watchHumanoid = (character: Model) => {
			task.spawn(() => {
				const hum = character.WaitForChild("Humanoid", 10);
				if (row.userId !== userId || other.Character !== character || hum === undefined || !hum.IsA("Humanoid")) return;
				row.conns.push(hum.HealthChanged.Connect(refresh), hum.GetPropertyChangedSignal("MaxHealth").Connect(refresh));
				refresh();
			});
		};
		row.conns.push(
			other.CharacterAdded.Connect((character) => {
				refresh();
				watchHumanoid(character);
			}),
			other.CharacterRemoving.Connect(() => task.defer(refresh)),
		);
		if (other.Character !== undefined) watchHumanoid(other.Character);
	}
	drawRow(row);
}

/** 這一場除了自己以外的隊友；單人或舊伺服器（沒有 members）時是空的。 */
function partyMates(): number[] {
	const members = run?.members;
	if (members === undefined || members.size() <= 1) return [];
	return members.filter((id) => id !== player.UserId).filter((_, i) => i < PARTY_MAX);
}

function layoutParty(): void {
	const size = hud.AbsoluteSize;
	if (size.X < 1) return;
	const compact = size.Y < 440 || size.X < 800;
	partyScale.Scale = compact ? 0.9 : 1;
	// 主公頭像下方留 10。
	party.Position = UDim2.fromOffset(EDGE, TOP + lordSize(size).face + 10);
}

function syncParty(): void {
	const mates = hud.Enabled ? partyMates() : [];
	party.Visible = mates.size() > 0;
	if (mates.size() === 0) {
		for (const row of partyRows) if (row.userId !== undefined) unbindRow(row);
		return;
	}
	party.Size = UDim2.fromOffset(PARTY_WIDTH, PARTY_HEAD + mates.size() * PARTY_ROW + PARTY_PAD);
	partyTitle.Text = "隊友 " + mates.size();
	layoutParty();
	partyRows.forEach((row, i) => {
		const id = mates[i];
		if (id === undefined) {
			if (row.userId !== undefined) unbindRow(row);
		} else bindRow(row, id);
	});
}

// 隊友離線：直接顯示倒地／離線，不必等伺服器訊息。
Players.PlayerRemoving.Connect((leaving) => {
	for (const row of partyRows) if (row.userId === leaving.UserId) drawRow(row);
});

// ---------- 結算排行（組隊副本） ----------
// 結算卡下方加一張小表：主公／傷害／擊殺／倒地，依傷害排序；兩人以上時傷害最高的標金色 MVP。

const SCORE = { width: 400, top: 230, head: 22, row: 24, pad: 12, baseWidth: 360, baseHeight: 240 };
const MVP_GOLD = Color3.fromRGB(255, 205, 64);

interface ScoreRowUi {
	box: Frame;
	rank: TextLabel;
	name: TextLabel;
	damage: TextLabel;
	kills: TextLabel;
	deaths: TextLabel;
	mvp: TextLabel;
}

const score = (() => {
	const box = new Instance("Frame");
	box.Name = "Scoreboard";
	box.BackgroundColor3 = Color3.fromRGB(19, 24, 38);
	box.BackgroundTransparency = 0.35;
	box.BorderSizePixel = 0;
	box.Position = UDim2.fromOffset(12, SCORE.top);
	box.Size = new UDim2(1, -24, 0, SCORE.head);
	box.Visible = false;
	new Instance("UICorner", box).CornerRadius = new UDim(0, 10);
	box.Parent = banner;
	const cell = (parent: Instance, text: string, x: number, w: number, y: number, h: number, align: Enum.TextXAlignment, color = WHITE) => {
		const label = outlined(parent, text, 15, new UDim2(w, -4, 0, h), new UDim2(x, 2, 0, y), color);
		label.TextXAlignment = align;
		label.TextTruncate = Enum.TextTruncate.AtEnd;
		return label;
	};
	// 欄位比例：名次 0.08、主公 0.40、傷害 0.22、擊殺 0.15、倒地 0.15。
	const cols: Array<[string, number, number, Enum.TextXAlignment]> = [
		["", 0, 0.08, Enum.TextXAlignment.Center],
		["主公", 0.08, 0.4, Enum.TextXAlignment.Left],
		["傷害", 0.48, 0.22, Enum.TextXAlignment.Right],
		["擊殺", 0.7, 0.15, Enum.TextXAlignment.Right],
		["倒地", 0.85, 0.15, Enum.TextXAlignment.Right],
	];
	for (const [text, x, w, align] of cols) cell(box, text, x, w, 1, SCORE.head - 2, align, YELLOW);
	const rows: ScoreRowUi[] = [];
	for (let i = 0; i < MAX_PARTY_SIZE; i++) {
		const row = new Instance("Frame");
		row.Name = "Row" + (i + 1);
		row.BackgroundColor3 = WHITE;
		row.BackgroundTransparency = 1;
		row.BorderSizePixel = 0;
		row.Position = UDim2.fromOffset(4, SCORE.head + i * SCORE.row);
		row.Size = new UDim2(1, -8, 0, SCORE.row - 2);
		row.Visible = false;
		new Instance("UICorner", row).CornerRadius = new UDim(0, 6);
		row.Parent = box;
		const y = 1;
		const h = SCORE.row - 4;
		rows.push({
			box: row,
			rank: cell(row, "", 0, 0.08, y, h, Enum.TextXAlignment.Center),
			name: cell(row, "", 0.08, 0.4, y, h, Enum.TextXAlignment.Left),
			damage: cell(row, "", 0.48, 0.22, y, h, Enum.TextXAlignment.Right, YELLOW),
			kills: cell(row, "", 0.7, 0.15, y, h, Enum.TextXAlignment.Right),
			deaths: cell(row, "", 0.85, 0.15, y, h, Enum.TextXAlignment.Right),
			mvp: cell(row, "MVP", 0, 0.08, y, h, Enum.TextXAlignment.Center, MVP_GOLD),
		});
	}
	return { box, rows };
})();

/** 依 scoreboard 畫排行並調整結算卡大小；沒有（舊伺服器）或只有一位成員時維持原本的結算卡。 */
function drawScoreboard(rows: DungeonScoreRow[] | undefined): void {
	const list = rows !== undefined ? rows.filter((_, i) => i < MAX_PARTY_SIZE) : [];
	const show = list.size() >= 2;
	score.box.Visible = show;
	if (!show) {
		banner.Size = UDim2.fromOffset(SCORE.baseWidth, SCORE.baseHeight);
		banner.Position = UDim2.fromScale(0.5, 0.42);
		layout();
		return;
	}
	const tableH = SCORE.head + list.size() * SCORE.row + 6;
	score.box.Size = new UDim2(1, -24, 0, tableH);
	banner.Size = UDim2.fromOffset(SCORE.width, SCORE.top + tableH + SCORE.pad);
	banner.Position = UDim2.fromScale(0.5, 0.5);
	// 第一名有傷害或擊殺才算 MVP。
	const top = list[0];
	const hasMvp = top !== undefined && (top.damage > 0 || top.kills > 0);
	score.rows.forEach((ui, i) => {
		const entry = list[i];
		ui.box.Visible = entry !== undefined;
		if (entry === undefined) return;
		const mine = entry.userId === player.UserId;
		const mvp = hasMvp && i === 0;
		ui.box.BackgroundTransparency = mine ? 0.82 : 1;
		ui.box.BackgroundColor3 = mine ? YELLOW : WHITE;
		ui.mvp.Visible = mvp;
		ui.rank.Visible = !mvp;
		ui.rank.Text = tostring(i + 1);
		ui.name.Text = (mine ? "▶ " : "") + entry.name;
		ui.name.TextColor3 = mvp ? MVP_GOLD : WHITE;
		ui.damage.Text = commas(entry.damage);
		ui.kills.Text = tostring(entry.kills);
		ui.deaths.Text = tostring(entry.deaths);
		ui.deaths.TextColor3 = entry.deaths > 0 ? RED : WHITE;
	});
	layout();
}

// ---------- 隊友方向指示（組隊副本） ----------
// 隊友在畫面外時，在螢幕邊緣顯示指向他的箭頭與「名字 距離」；血少變橘色，倒地時紅色閃爍並標「倒地」。
// 放在獨立的 ScreenGui（不受頂列內縮影響），座標才和 WorldToViewportPoint 一致。

const POINTER = {
	max: MAX_PARTY_SIZE - 1,
	/** 離隊友這麼近就不顯示。 */
	nearDist: 12,
	/** 箭頭離左右與下緣的距離。 */
	margin: 44,
	/** 上緣多留空間給 Roblox 頂列與副本波數條。 */
	topMargin: 96,
	size: 34,
};
const POINTER_COLORS = {
	ok: Color3.fromRGB(72, 214, 196),
	low: Color3.fromRGB(255, 150, 48),
	down: Color3.fromRGB(255, 64, 56),
};

interface PointerUi {
	box: Frame;
	arrow: TextLabel;
	label: TextLabel;
}

const pointers = (() => {
	const gui = new Instance("ScreenGui");
	gui.Name = "DungeonPointers";
	gui.ResetOnSpawn = false;
	gui.ScreenInsets = Enum.ScreenInsets.None;
	gui.DisplayOrder = 21;
	gui.Enabled = false;
	gui.Parent = player.WaitForChild("PlayerGui");
	const items: PointerUi[] = [];
	for (let i = 0; i < POINTER.max; i++) {
		const box = new Instance("Frame");
		box.Name = "Pointer" + (i + 1);
		box.AnchorPoint = new Vector2(0.5, 0.5);
		box.Size = UDim2.fromOffset(POINTER.size, POINTER.size);
		box.BackgroundTransparency = 1;
		box.Visible = false;
		box.Parent = gui;
		const arrow = outlined(box, "▲", 30, UDim2.fromScale(1, 1), UDim2.fromScale(0, 0), POINTER_COLORS.ok);
		const label = outlined(box, "", 14, UDim2.fromOffset(140, 18), new UDim2(0.5, -70, 1, 0));
		label.TextTruncate = Enum.TextTruncate.AtEnd;
		items.push({ box, arrow, label });
	}
	return { gui, items, conn: undefined as RBXScriptConnection | undefined };
})();

function hidePointers(): void {
	for (const item of pointers.items) item.box.Visible = false;
}

function updatePointers(): void {
	const camera = Workspace.CurrentCamera;
	const mates = partyMates();
	const me = player.Character?.FindFirstChild("HumanoidRootPart");
	if (camera === undefined || mates.size() === 0) return hidePointers();
	const vp = camera.ViewportSize;
	const cx = vp.X / 2;
	const cy = vp.Y / 2;
	const halfW = math.max(20, cx - POINTER.margin);
	const halfH = math.max(20, cy - POINTER.margin);
	const topLimit = math.min(vp.Y - POINTER.margin, POINTER.topMargin);
	const pulse = 0.3 * (1 + math.sin(os.clock() * 7));
	mates.forEach((id, i) => {
		const item = pointers.items[i];
		if (item === undefined) return;
		const other = Players.GetPlayerByUserId(id);
		const character = other?.Character;
		const root = character?.FindFirstChild("HumanoidRootPart");
		if (other === undefined || character === undefined || root === undefined || !root.IsA("BasePart")) {
			item.box.Visible = false;
			return;
		}
		const dist = me?.IsA("BasePart") ? me.Position.sub(root.Position).Magnitude : math.huge;
		const [point, onScreen] = camera.WorldToViewportPoint(root.Position);
		if ((onScreen && point.Z > 0) || dist <= POINTER.nearDist) {
			item.box.Visible = false;
			return;
		}
		// 在鏡頭後方時投影會左右顛倒，翻回來才會指向正確方向。
		let dx = point.X - cx;
		let dy = point.Y - cy;
		if (point.Z <= 0) {
			dx = -dx;
			dy = -dy;
		}
		if (math.abs(dx) < 0.01 && math.abs(dy) < 0.01) dy = 1;
		// 從畫面中心往隊友方向射出，碰到安全邊框就停。
		const sx = math.abs(dx) > 0.001 ? halfW / math.abs(dx) : math.huge;
		const up = dy < 0 ? cy - topLimit : halfH;
		const sy = math.abs(dy) > 0.001 ? up / math.abs(dy) : math.huge;
		const k = math.min(sx, sy);
		const x = cx + dx * k;
		const y = cy + dy * k;
		item.box.Position = UDim2.fromOffset(math.floor(x), math.floor(y));
		// ▲ 預設朝上；Roblox 的 Rotation 是順時針。
		item.arrow.Rotation = math.deg(math.atan2(dx, -dy));

		const hum = character.FindFirstChildOfClass("Humanoid");
		const down = hum === undefined || hum.Health <= 0;
		const low = !down && hum !== undefined && hum.Health / math.max(1, hum.MaxHealth) < 0.35;
		item.arrow.TextColor3 = down ? POINTER_COLORS.down : low ? POINTER_COLORS.low : POINTER_COLORS.ok;
		item.arrow.TextTransparency = down ? pulse : 0;
		item.label.TextColor3 = down ? POINTER_COLORS.down : low ? POINTER_COLORS.low : WHITE;
		const name = other.DisplayName !== "" ? other.DisplayName : other.Name;
		const metres = dist < math.huge ? ` ${math.floor(dist + 0.5)}m` : "";
		item.label.Text = `${name}${metres}${down ? " 倒地" : ""}`;
		// 標籤放在箭頭朝畫面內的一側，不會被螢幕邊緣切掉。
		item.label.Position = y < cy ? new UDim2(0.5, -70, 1, 2) : new UDim2(0.5, -70, 0, -20);
		// 靠左右邊緣時把標籤往畫面內推，不被切掉。
		const labelX = math.clamp(x, 74, math.max(74, vp.X - 74));
		item.label.Position = new UDim2(0.5, math.floor(labelX - x) - 70, item.label.Position.Y.Scale, item.label.Position.Y.Offset);
		item.box.Visible = true;
	});
	for (let i = mates.size(); i < pointers.items.size(); i++) pointers.items[i].box.Visible = false;
}

/** 組隊副本進行中才開方向指示；單人、結算、離開或選單蓋住時關掉並斷開 RenderStepped。 */
function syncPointers(): void {
	const active = run !== undefined && hud.Enabled && partyMates().size() > 0;
	pointers.gui.Enabled = active;
	if (active && pointers.conn === undefined) {
		pointers.conn = RunService.RenderStepped.Connect(updatePointers);
	} else if (!active && pointers.conn !== undefined) {
		pointers.conn.Disconnect();
		pointers.conn = undefined;
		hidePointers();
	}
}

// ---------- 伺服器訊息 ----------

function receive(msg: DungeonStateMsg): void {
	if (msg.kind === "notice") {
		cue("knock");
		notify("reply", msg.message);
	} else if (msg.kind === "menu") {
		if (player.GetAttribute("InTutorial") === true) return;
		activeDungeonId = msg.dungeonId ?? DEFAULT_DUNGEON_ID;
		lobbies.set(activeDungeonId, msg.lobby);
		rewardsLeft = msg.rewardsLeft;
		cue("click");
		showMenu(true);
	} else if (msg.kind === "lobby") {
		const id = msg.dungeonId ?? DEFAULT_DUNGEON_ID;
		lobbies.set(id, msg.lobby);
		if (menu.Enabled && id === activeDungeonId) drawMenu();
		else lobbyButtons.refresh(currentLobby(), menu.Enabled, run !== undefined || result !== undefined, currentDef(), lobbies);
	} else if (msg.kind === "recruit") {
		const id = msg.dungeonId ?? DEFAULT_DUNGEON_ID;
		showRecruit(msg, lobbies.get(id), menu.Enabled, run !== undefined || result !== undefined);
	} else if (msg.kind === "run") {
		if (run === undefined) confirmOpenedAt = undefined;
		if (msg.dungeonId !== undefined) activeDungeonId = msg.dungeonId;
		run = msg;
		result = undefined;
		showMenu(false);
		syncHud();
	} else if (msg.kind === "result") {
		if (msg.dungeonId !== undefined) activeDungeonId = msg.dungeonId;
		run = undefined;
		confirmOpenedAt = undefined;
		result = msg;
		if (msg.won) cue("reward");
		syncHud();
	} else {
		run = undefined;
		result = undefined;
		confirmOpenedAt = undefined;
		syncHud();
	}
}
remotes.DungeonState.OnClientEvent.Connect((msg: unknown) => receive(msg as DungeonStateMsg));

while (true) {
	task.wait(0.2);
	if (menu.Enabled) {
		if (nearEntrance()) drawMenu();
		else showMenu(false);
	}
	if (run !== undefined || result !== undefined) syncHud();
	lobbyButtons.refresh(currentLobby(), menu.Enabled, run !== undefined || result !== undefined, currentDef(), lobbies);
}
