// 黃巾試煉的畫面：入口面板（單人／組隊、倒數、準備提示）、螢幕上方的波數與倒數進度條、進度條旁的「離開副本」、
// 離開確認視窗（倒數 3 秒才能確認）、通關結算（S／A／B／C 評級）。副本中暫時隱藏主城導引和左側主城按鈕。
// 位置都由 hudLayout.ts 的矩形推算；伺服器（dungeon.server.ts）決定能不能進場和發不發獎。
import { DUNGEON_NAME, ENTRANCE, ENTRANCE_RANGE, MAX_PLAYERS, REWARDS_PER_DAY, TIME_LIMIT } from "shared/dungeonConfig";
import { getDungeonRemotes, type DungeonOp, type DungeonStateMsg, type LobbyView } from "shared/dungeonNet";
import { getDungeonRewardForGrade, type DungeonGrade } from "shared/dungeonRules";
import { GREEN, outlined, RED, slimBar, toy, TOY, WHITE, YELLOW } from "./hudArt";
import { EDGE, lordSize, onHudMoved, TOP, walletWidth } from "./hudLayout";
import { notify } from "./notice";
import { play as cue } from "./sfx";

const player = game.GetService("Players").LocalPlayer;
const Workspace = game.GetService("Workspace");
const remotes = getDungeonRemotes();

const WIDTH = 420;
const HEIGHT = 292;
const BAR_HEIGHT = 44;
const BAR_WIDTH = 230;
const LEAVE_WIDTH = 116;
const LEAVE_HEIGHT = 44;
const GAP = 8;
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

let run: Extract<DungeonStateMsg, { kind: "run" }> | undefined;
let result: Extract<DungeonStateMsg, { kind: "result" }> | undefined;
let lobby: LobbyView | undefined;
let rewardsLeft = REWARDS_PER_DAY;
/** 確認視窗打開的時間；undefined 表示沒開。 */
let confirmOpenedAt: number | undefined;

function request(op: DungeonOp): void {
	cue("click");
	remotes.DungeonRequest.FireServer(op);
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

const menu = screen("DungeonMenu", 28);
const panel = new Instance("Frame");
panel.Name = "Panel";
panel.Active = true;
panel.AnchorPoint = new Vector2(0.5, 0.5);
panel.Position = UDim2.fromScale(0.5, 0.5);
panel.Size = UDim2.fromOffset(WIDTH, HEIGHT);
toy(panel, TOY.violet, new UDim(0, 20), 4);
panel.Parent = menu;
const scale = new Instance("UIScale", panel);
outlined(panel, DUNGEON_NAME, 28, UDim2.fromOffset(240, 40), UDim2.fromOffset(18, 8), YELLOW).TextXAlignment = Enum.TextXAlignment.Left;
const close = toyButton(panel, "Close", "×", TOY.red, UDim2.fromOffset(46, 42), UDim2.fromOffset(WIDTH - 58, 8), 28);
outlined(panel, "打倒 3 波黃巾賊，再打敗關主！", 18, UDim2.fromOffset(WIDTH - 36, 26), UDim2.fromOffset(18, 56));
const rewardLine = outlined(panel, "通關獎勵依評分：", 17, UDim2.fromOffset(WIDTH - 36, 26), UDim2.fromOffset(18, 84), YELLOW);
rewardLine.RichText = true;
rewardLine.Text = "通關獎勵依評分：" + (["S", "A", "B", "C"] as DungeonGrade[])
	.map((g) => {
		const r = getDungeonRewardForGrade(g);
		return string.format('<font color="#%s">%s</font> %d金%d碎片', GRADE_COLORS[g].ToHex(), g, r.gold, r.shards);
	})
	.join("　");
outlined(panel, "建議先在主城升級裝備再挑戰，死亡越少評分越高", 16, UDim2.fromOffset(WIDTH - 36, 24), UDim2.fromOffset(18, 112), WHITE);
const info = outlined(panel, "", 17, UDim2.fromOffset(WIDTH - 36, 26), UDim2.fromOffset(18, 140));
const solo = toyButton(panel, "Solo", "單人挑戰", TOY.orange, UDim2.fromOffset(184, 66), UDim2.fromOffset(18, 204), 22);
const team = toyButton(panel, "Team", "組隊挑戰", TOY.green, UDim2.fromOffset(184, 66), UDim2.fromOffset(WIDTH - 202, 204), 22);

function inLobby(): boolean {
	return lobby !== undefined && lobby.members.includes(player.UserId);
}
function drawMenu(): void {
	const mine = inLobby();
	solo.button.Visible = !mine;
	team.button.BackgroundColor3 = mine ? TOY.grey : TOY.green;
	team.button.Position = UDim2.fromOffset(mine ? (WIDTH - 184) / 2 : WIDTH - 202, 204);
	const count = lobby !== undefined ? string.format("%d/%d", lobby.members.size(), MAX_PLAYERS) : "";
	team.word.Text = mine ? "離開隊伍" : lobby !== undefined ? "加入隊伍 " + count : "組隊挑戰";
	if (lobby !== undefined) {
		const left = math.max(0, math.ceil(lobby.startsAt - Workspace.GetServerTimeNow()));
		info.Text = mine ? string.format("隊伍 %s，%d 秒後出發", count, left) : string.format("有隊伍 %d 秒後出發", left);
		info.TextColor3 = GREEN;
	} else {
		info.Text = rewardsLeft > 0 ? string.format("今天還能領獎 %d 次", rewardsLeft) : "今天的獎勵領完了，還是可以挑戰";
		info.TextColor3 = WHITE;
	}
}
function showMenu(open: boolean): void {
	menu.Enabled = open;
	if (open) drawMenu();
}
function nearEntrance(): boolean {
	const at = player.Character?.GetPivot().Position;
	return at !== undefined && new Vector3(at.X - ENTRANCE.X, 0, at.Z - ENTRANCE.Z).Magnitude <= ENTRANCE_RANGE;
}

solo.button.Activated.Connect(() => request("solo"));
team.button.Activated.Connect(() => request(inLobby() ? "leave" : lobby !== undefined ? "join" : "open"));
close.button.Activated.Connect(() => {
	// 關掉面板就看不到倒數，所以同時退出隊伍。
	if (inLobby()) request("leave");
	else cue("click");
	showMenu(false);
});

// ---------- 進度條與離開 ----------

const hud = screen("DungeonHud", 22);
const strip = new Instance("Frame");
strip.Name = "Progress";
strip.BackgroundColor3 = Color3.fromRGB(19, 24, 38);
strip.BackgroundTransparency = 0.35;
strip.BorderSizePixel = 0;
new Instance("UICorner", strip).CornerRadius = new UDim(0, 12);
strip.Parent = hud;
const waveWord = outlined(strip, "", 18, new UDim2(0.66, -8, 0, 26), UDim2.fromOffset(10, 3));
waveWord.TextXAlignment = Enum.TextXAlignment.Left;
const timeWord = outlined(strip, "", 18, new UDim2(0.34, -8, 0, 26), new UDim2(0.66, 0, 0, 3), YELLOW);
timeWord.TextXAlignment = Enum.TextXAlignment.Right;
const timeBar = slimBar(strip, "Time", 7, YELLOW);
timeBar.rail.Position = new UDim2(0, 10, 1, -13);
timeBar.rail.Size = new UDim2(1, -20, 0, 7);
const leave = toyButton(hud, "Leave", "離開副本", TOY.red, UDim2.fromOffset(LEAVE_WIDTH, LEAVE_HEIGHT), UDim2.fromOffset(0, 0), 18);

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
banner.Size = UDim2.fromOffset(360, 210);
banner.Visible = false;
toy(banner, TOY.violet, new UDim(0, 20), 4);
banner.Parent = hud;
const bannerScale = new Instance("UIScale", banner);
const resultTitle = outlined(banner, "", 28, UDim2.fromOffset(320, 40), UDim2.fromOffset(20, 12), YELLOW);
const gradeWord = outlined(banner, "", 64, UDim2.fromOffset(120, 84), UDim2.fromOffset(20, 58));
const resultStats = outlined(banner, "", 20, UDim2.fromOffset(190, 60), UDim2.fromOffset(150, 66));
resultStats.TextXAlignment = Enum.TextXAlignment.Left;
const resultReward = outlined(banner, "", 20, UDim2.fromOffset(320, 32), UDim2.fromOffset(20, 160), YELLOW);

/** 目標血條目前的底部（相對 DungeonHud）；沒有目標回傳 0。 */
function targetBottom(): number {
	const target = hud.Parent?.FindFirstChild("FieldCombatHud")?.FindFirstChild("Target", true);
	if (target === undefined || !target.IsA("GuiObject") || !target.Visible) return 0;
	return target.AbsolutePosition.Y + target.AbsoluteSize.Y - hud.AbsolutePosition.Y;
}

function layout(): void {
	const size = hud.AbsoluteSize;
	if (size.X < 1) return;
	scale.Scale = math.min(1.15, (size.X - 20) / WIDTH, (size.Y - 16) / HEIGHT);
	dialogScale.Scale = math.min(1, (size.X - 20) / 380, (size.Y - 16) / 200);
	bannerScale.Scale = math.min(1.1, (size.X - 20) / 360, (size.Y - 16) / 210);
	// 上方中央：進度條置中，離開鈕在它右邊；右邊碰到金幣區就整組往左移。
	// 有目標血條時（打怪中）排在血條下方，仍然在螢幕上方，不會蓋住血條。
	const leftLimit = EDGE + lordSize(size).width + GAP;
	const rightLimit = size.X - EDGE - walletWidth(size) - GAP;
	const y = math.max(TOP + 4, targetBottom() + 6);
	const beside = rightLimit - leftLimit - LEAVE_WIDTH - GAP;
	if (beside >= 150) {
		// 橫向畫面：進度條置中，離開鈕在它右邊。
		const barW = math.min(BAR_WIDTH, beside);
		const groupW = barW + GAP + LEAVE_WIDTH;
		const x = math.floor(math.clamp(size.X / 2 - barW / 2, leftLimit, math.max(leftLimit, rightLimit - groupW)));
		strip.Position = UDim2.fromOffset(x, y);
		strip.Size = UDim2.fromOffset(barW, BAR_HEIGHT);
		leave.button.Position = UDim2.fromOffset(x + barW + GAP, y);
	} else {
		// 直向手機放不下並排：進度條置中在上，離開鈕在進度條正下方靠右，仍在螢幕上方。
		const barW = math.min(BAR_WIDTH, size.X - EDGE * 2);
		const x = math.floor(size.X / 2 - barW / 2);
		strip.Position = UDim2.fromOffset(x, y);
		strip.Size = UDim2.fromOffset(barW, BAR_HEIGHT);
		leave.button.Position = UDim2.fromOffset(x + barW - LEAVE_WIDTH, y + BAR_HEIGHT + 6);
	}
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
	timeBar.fill.Size = UDim2.fromScale(math.clamp(left / TIME_LIMIT, 0, 1), 1);
	drawConfirm();
}
function drawResult(): void {
	const r = result;
	banner.Visible = r !== undefined;
	if (r === undefined) return;
	if (!r.won) {
		resultTitle.Text = "挑戰失敗";
		gradeWord.Text = "";
		resultStats.Text = "時間到了，\n再試一次吧！";
		resultReward.Text = "本次沒有獎勵";
		resultReward.TextColor3 = WHITE;
		return;
	}
	resultTitle.Text = "通關！評級";
	gradeWord.Text = r.grade;
	gradeWord.TextColor3 = GRADE_COLORS[r.grade] ?? WHITE;
	resultStats.Text = string.format("死亡 %d 次\n通關時間 %s", r.deaths, clock(r.clearSeconds));
	resultReward.Text = r.limited ? "今天的獎勵已經領完了" : string.format("+%d 金幣 / +%d 碎片", r.gold, r.shards);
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
	strip.Visible = run !== undefined;
	leave.button.Visible = run !== undefined;
	if (run === undefined) confirmOpenedAt = undefined;
	syncHidden();
	drawResult();
	drawRun();
	drawConfirm();
	if (run !== undefined) layout();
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
hud.GetPropertyChangedSignal("AbsoluteSize").Connect(layout);
onHudMoved(layout);
for (const name of MENUS) player.GetAttributeChangedSignal(name).Connect(syncHud);
layout();

// ---------- 伺服器訊息 ----------

function receive(msg: DungeonStateMsg): void {
	if (msg.kind === "notice") {
		cue("knock");
		notify("reply", msg.message);
	} else if (msg.kind === "menu") {
		if (player.GetAttribute("InTutorial") === true) return;
		lobby = msg.lobby;
		rewardsLeft = msg.rewardsLeft;
		cue("click");
		showMenu(true);
	} else if (msg.kind === "lobby") {
		lobby = msg.lobby;
		if (menu.Enabled) drawMenu();
	} else if (msg.kind === "run") {
		if (run === undefined) confirmOpenedAt = undefined;
		run = msg;
		result = undefined;
		showMenu(false);
		syncHud();
	} else if (msg.kind === "result") {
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
}
