// 黃巾試煉的畫面：入口面板（單人／組隊、倒數）、上方進度條、左側「離開副本」。結算用提示列。
// 位置都由 hudLayout.ts 的矩形推算；伺服器（dungeon.server.ts）決定能不能進場和發不發獎。
import { DUNGEON_NAME, ENTRANCE, ENTRANCE_RANGE, MAX_PLAYERS, REWARD_GOLD, REWARD_SHARDS, REWARDS_PER_DAY, TIME_LIMIT } from "shared/dungeonConfig";
import { getDungeonRemotes, type DungeonOp, type DungeonStateMsg, type LobbyView } from "shared/dungeonNet";
import { GREEN, outlined, RED, slimBar, toy, TOY, WHITE, YELLOW } from "./hudArt";
import { EDGE, entryRect, isPortrait, noticePlace, onHudMoved, targetPlace, TOP } from "./hudLayout";
import { notify } from "./notice";
import { play as cue } from "./sfx";

const player = game.GetService("Players").LocalPlayer;
const Workspace = game.GetService("Workspace");
const touch = game.GetService("UserInputService").TouchEnabled;
const remotes = getDungeonRemotes();

const WIDTH = 420;
const HEIGHT = 250;
/** 目標血條（38）、間隔（8）、提示列（40）之下：打怪時三者會同時出現。 */
const BAR_TOP = TOP + 38 + 8 + 40 + 4;
const BAR_HEIGHT = 36;
const LEAVE_WIDTH = 124;
const LEAVE_HEIGHT = 44;
/** 「離開副本」要按兩次，避免打鬥時誤觸。 */
const CONFIRM_SECONDS = 3;
const MENUS = ["RosterOpen", "InventoryOpen", "ArmoryOpen", "DailyOpen", "StarterPackOpen", "FieldInputLocked"];

let run: Extract<DungeonStateMsg, { kind: "run" }> | undefined;
let lobby: LobbyView | undefined;
let rewardsLeft = REWARDS_PER_DAY;
let confirmUntil = 0;

function request(op: DungeonOp): void {
	cue("click");
	remotes.DungeonRequest.FireServer(op);
}
function screen(name: string, order: number): ScreenGui {
	const gui = new Instance("ScreenGui");
	gui.Name = name;
	gui.ResetOnSpawn = false;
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
	return `${math.floor(s / 60)}:${string.format("%02d", s % 60)}`;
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
outlined(panel, "打倒 3 波黃巾賊，再打敗關主！", 18, UDim2.fromOffset(WIDTH - 36, 26), UDim2.fromOffset(18, 58));
outlined(panel, `通關獎勵：${REWARD_GOLD} 金、${REWARD_SHARDS} 個普通碎片`, 18, UDim2.fromOffset(WIDTH - 36, 26), UDim2.fromOffset(18, 86), YELLOW);
const info = outlined(panel, "", 17, UDim2.fromOffset(WIDTH - 36, 26), UDim2.fromOffset(18, 116));
const solo = toyButton(panel, "Solo", "單人挑戰", TOY.orange, UDim2.fromOffset(184, 66), UDim2.fromOffset(18, 162), 22);
const team = toyButton(panel, "Team", "組隊挑戰", TOY.green, UDim2.fromOffset(184, 66), UDim2.fromOffset(WIDTH - 202, 162), 22);

function inLobby(): boolean {
	return lobby !== undefined && lobby.members.includes(player.UserId);
}
function drawMenu(): void {
	const mine = inLobby();
	solo.button.Visible = !mine;
	team.button.BackgroundColor3 = mine ? TOY.grey : TOY.green;
	team.button.Position = UDim2.fromOffset(mine ? (WIDTH - 184) / 2 : WIDTH - 202, 162);
	const count = lobby !== undefined ? `${lobby.members.size()}/${MAX_PLAYERS}` : "";
	team.word.Text = mine ? "離開隊伍" : lobby !== undefined ? `加入隊伍 ${count}` : "組隊挑戰";
	if (lobby !== undefined) {
		const left = math.max(0, math.ceil(lobby.startsAt - Workspace.GetServerTimeNow()));
		info.Text = mine ? `隊伍 ${count}，${left} 秒後出發` : `有隊伍 ${left} 秒後出發`;
		info.TextColor3 = GREEN;
	} else {
		info.Text = rewardsLeft > 0 ? `今天還能領獎 ${rewardsLeft} 次` : "今天的獎勵領完了，還是可以挑戰";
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
strip.BackgroundTransparency = 1;
strip.Parent = hud;
const waveWord = outlined(strip, "", 18, UDim2.fromScale(0.68, 0.6), UDim2.fromOffset(0, 0));
waveWord.TextXAlignment = Enum.TextXAlignment.Left;
const timeWord = outlined(strip, "", 18, UDim2.fromScale(0.32, 0.6), UDim2.fromScale(0.68, 0), YELLOW);
timeWord.TextXAlignment = Enum.TextXAlignment.Right;
const timeBar = slimBar(strip, "Time", 8, YELLOW);
timeBar.rail.Position = new UDim2(0, 0, 1, -10);
const leave = toyButton(hud, "Leave", "離開副本", TOY.red, UDim2.fromOffset(LEAVE_WIDTH, LEAVE_HEIGHT), UDim2.fromOffset(0, 0), 18);

function layout(): void {
	const size = hud.AbsoluteSize;
	if (size.X < 1) return;
	scale.Scale = math.min(1.15, (size.X - 20) / WIDTH, (size.Y - 16) / HEIGHT);
	const portrait = isPortrait(size);
	const spot = targetPlace(size);
	if (portrait) {
		const line = noticePlace(size, touch, false);
		strip.Position = UDim2.fromOffset(line.x, line.y + line.h + 4);
		strip.Size = UDim2.fromOffset(line.w, BAR_HEIGHT);
	} else {
		strip.Position = UDim2.fromOffset(spot.x, BAR_TOP);
		strip.Size = UDim2.fromOffset(spot.w, BAR_HEIGHT);
	}
	// 手機放在左側按鈕正下方（直向多留一格給簽到），離搖桿和右下角按鍵都遠；放不下就移到按鈕右邊。
	const under = entryRect(size, portrait ? 4 : 3);
	const lowest = size.Y - LEAVE_HEIGHT - EDGE;
	const fits = under.y <= lowest;
	leave.button.Position = UDim2.fromOffset(fits ? EDGE : EDGE + under.side + 10, touch && fits ? under.y : lowest);
}

function drawRun(): void {
	if (run === undefined) return;
	const left = math.max(0, run.endsAt - Workspace.GetServerTimeNow());
	waveWord.Text = run.wave === 0 ? "準備開戰！"
		: run.remaining === 0 ? (run.boss ? "關主倒下！" : "下一波來了！")
		: run.boss ? "打敗關主！" : `第 ${run.wave} 波  剩 ${run.remaining} 人`;
	timeWord.Text = clock(left);
	timeWord.TextColor3 = left <= 30 ? RED : YELLOW;
	timeBar.fill.BackgroundColor3 = left <= 30 ? RED : YELLOW;
	timeBar.fill.Size = UDim2.fromScale(math.clamp(left / TIME_LIMIT, 0, 1), 1);
	leave.word.Text = os.clock() < confirmUntil ? "再按就離開" : "離開副本";
}
const hiddenGuides = new Set<string>();
function syncGuides(): void {
	const guiParent = hud.Parent;
	if (guiParent === undefined) return;
	for (const name of ["WorldGuide", "GuideTips"]) {
		const g = guiParent.FindFirstChild(name);
		if (g === undefined || !g.IsA("ScreenGui")) continue;
		if (run !== undefined) {
			if (g.Enabled) {
				hiddenGuides.add(name);
				g.Enabled = false;
			}
		} else if (hiddenGuides.has(name)) {
			hiddenGuides.delete(name);
			g.Enabled = true;
		}
	}
}
function syncHud(): void {
	const covered = MENUS.some((name) => player.GetAttribute(name) === true) || Workspace.GetAttribute("LookPreviewActive") === true;
	hud.Enabled = run !== undefined && !covered;
	syncGuides();
	drawRun();
}

leave.button.Activated.Connect(() => {
	if (os.clock() < confirmUntil) {
		confirmUntil = 0;
		request("leave");
	} else {
		confirmUntil = os.clock() + CONFIRM_SECONDS;
		cue("click");
	}
	drawRun();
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
		if (run === undefined) confirmUntil = 0;
		run = msg;
		showMenu(false);
		layout();
		syncHud();
	} else if (msg.kind === "result") {
		run = undefined;
		syncHud();
		if (msg.won) {
			cue("reward");
			notify("reply", msg.limited ? "通關！今天的獎勵已經領完了" : `通關！獲得 ${msg.gold} 金、${msg.shards} 個普通碎片`, GREEN);
		} else notify("reply", "時間到，挑戰失敗！再試一次吧");
	} else {
		run = undefined;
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
	if (run !== undefined) syncHud();
}
