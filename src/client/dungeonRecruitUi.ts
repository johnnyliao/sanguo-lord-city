// 黃巾試煉的召集與邀請畫面：入口面板上的「召集路人」「邀請好友」按鈕，以及收到召集時畫面上方中央的橫幅
//（「一鍵加入」直接送 join、「✕」關掉，約 12 秒後自動消失）。伺服器（dungeon.server.ts）決定誰能召集、誰能加入。
import { DUNGEON_NAME, MAX_PLAYERS } from "shared/dungeonConfig";
import { getDungeonRemotes, type DungeonOp, type LobbyView } from "shared/dungeonNet";
import { outlined, toy, TOY } from "./hudArt";
import { notify } from "./notice";
import { play as cue } from "./sfx";

const Players = game.GetService("Players");
const SocialService = game.GetService("SocialService");
const player = Players.LocalPlayer;
const remotes = getDungeonRemotes();

/** 和伺服器的召集冷卻一樣長：按下後按鈕顯示剩餘秒數。 */
const RECRUIT_COOLDOWN = 15;
/** 橫幅停留秒數。 */
const BANNER_SECONDS = 12;
const BANNER_HEIGHT = 60;
const MENUS = ["RosterOpen", "InventoryOpen", "ArmoryOpen", "DailyOpen", "StarterPackOpen", "FieldInputLocked"];

export interface RecruitMsg {
	leaderId: number;
	leaderName: string;
	count: number;
	max: number;
	startsAt: number;
}

function request(op: DungeonOp): void {
	cue("click");
	remotes.DungeonRequest.FireServer(op);
}

function button(parent: Instance, name: string, word: string, color: Color3, size: UDim2, pos: UDim2, textSize: number): { button: TextButton; word: TextLabel } {
	const b = new Instance("TextButton");
	b.Name = name;
	b.Text = "";
	b.AutoButtonColor = true;
	b.Size = size;
	b.Position = pos;
	toy(b, color, new UDim(0, 12));
	const label = outlined(b, word, textSize, new UDim2(1, -8, 1, -6), UDim2.fromOffset(4, 0));
	label.TextScaled = true;
	const limit = new Instance("UITextSizeConstraint", label);
	limit.MaxTextSize = textSize;
	b.Parent = parent;
	return { button: b, word: label };
}

// ---------- 召集橫幅 ----------

const gui = new Instance("ScreenGui");
gui.Name = "DungeonRecruitBanner";
gui.ResetOnSpawn = false;
gui.ScreenInsets = Enum.ScreenInsets.CoreUISafeInsets;
gui.DisplayOrder = 106;
gui.Enabled = false;
gui.Parent = player.WaitForChild("PlayerGui");

const banner = new Instance("Frame");
banner.Name = "Banner";
banner.Active = true;
banner.AnchorPoint = new Vector2(0.5, 0);
banner.Position = new UDim2(0.5, 0, 0, 8);
banner.Size = new UDim2(1, -24, 0, BANNER_HEIGHT);
toy(banner, TOY.violet, new UDim(0, 16), 3);
banner.Parent = gui;
const bannerLimit = new Instance("UISizeConstraint", banner);
bannerLimit.MaxSize = new Vector2(540, BANNER_HEIGHT);

const text = outlined(banner, "", 18, new UDim2(1, -190, 1, -10), UDim2.fromOffset(14, 2));
text.TextXAlignment = Enum.TextXAlignment.Left;
text.TextScaled = true;
text.TextWrapped = true;
const textLimit = new Instance("UITextSizeConstraint", text);
textLimit.MaxTextSize = 18;
const join = button(banner, "Join", "一鍵加入", TOY.green, UDim2.fromOffset(112, 46), new UDim2(1, -168, 0.5, -25), 19);
const dismiss = button(banner, "Dismiss", "✕", TOY.grey, UDim2.fromOffset(46, 46), new UDim2(1, -52, 0.5, -25), 22);

const state = {
	/** 橫幅顯示中的那支隊伍的出發時間；undefined 表示沒顯示。 */
	startsAt: undefined as number | undefined,
	shownAt: 0,
	/** 本地按下召集的時間，用來顯示冷卻倒數。 */
	recruitedAt: undefined as number | undefined,
};

function hideBanner(): void {
	state.startsAt = undefined;
	gui.Enabled = false;
}

join.button.Activated.Connect(() => {
	if (state.startsAt === undefined) return;
	hideBanner();
	request("join");
});
dismiss.button.Activated.Connect(() => {
	cue("click");
	hideBanner();
});

function busy(): boolean {
	if (player.GetAttribute("InDungeon") === true || player.GetAttribute("InTutorial") === true) return true;
	for (const name of MENUS) if (player.GetAttribute(name) === true) return true;
	return false;
}

// ---------- 入口面板上的按鈕 ----------

export interface LobbyButtons {
	/** 依目前隊伍狀態和入口面板是否開著更新按鈕；橫幅也順便檢查是否該收起。 */
	refresh(lobby: LobbyView | undefined, menuOpen: boolean, inRun: boolean): void;
}

/**
 * 在入口面板加上一排「召集路人」「邀請好友」，並把面板加高 extra 像素。
 * 面板原本的內容不動，新的一排接在原本底部下方。
 */
export function addLobbyButtons(panel: Frame, baseHeight: number, rowY: number, width: number): LobbyButtons {
	panel.Size = UDim2.fromOffset(width, baseHeight);
	const recruit = button(panel, "Recruit", "召集路人", TOY.blue, UDim2.fromOffset(184, 46), UDim2.fromOffset(18, rowY), 20);
	const invite = button(panel, "Invite", "邀請好友", TOY.orange, UDim2.fromOffset(184, 46), UDim2.fromOffset(width - 202, rowY), 20);
	recruit.button.Visible = false;

	recruit.button.Activated.Connect(() => {
		const now = os.clock();
		if (state.recruitedAt !== undefined && now - state.recruitedAt < RECRUIT_COOLDOWN) return;
		state.recruitedAt = now;
		request("recruit");
	});
	invite.button.Activated.Connect(() => {
		cue("click");
		task.spawn(() => {
			const [ok, can] = pcall(() => SocialService.CanSendGameInviteAsync(player));
			if (!ok || can !== true) {
				notify("reply", "目前無法開啟好友邀請（Studio 或帳號隱私設定可能不支援）");
				return;
			}
			const [prompted] = pcall(() => SocialService.PromptGameInvite(player));
			if (!prompted) notify("reply", "目前無法開啟好友邀請，請稍後再試");
		});
	});

	return {
		refresh(lobby, menuOpen, inRun) {
			const mine = lobby !== undefined && lobby.members.includes(player.UserId);
			recruit.button.Visible = mine;
			// 在隊伍裡時兩顆並排；否則「邀請好友」置中。
			invite.button.Position = UDim2.fromOffset(mine ? width - 202 : (width - 184) / 2, rowY);
			const left = state.recruitedAt === undefined ? 0 : RECRUIT_COOLDOWN - (os.clock() - state.recruitedAt);
			const cooling = left > 0;
			recruit.word.Text = cooling ? string.format("召集 (%ds)", math.ceil(left)) : "召集路人";
			recruit.button.BackgroundColor3 = cooling || (lobby !== undefined && lobby.members.size() >= MAX_PLAYERS) ? TOY.grey : TOY.blue;

			if (state.startsAt !== undefined) {
				const gone = lobby === undefined || lobby.startsAt !== state.startsAt || lobby.members.size() >= MAX_PLAYERS;
				if (gone || mine || inRun || menuOpen || busy() || os.clock() - state.shownAt >= BANNER_SECONDS) hideBanner();
			}
		},
	};
}

/** 收到伺服器的召集：自己不在隊伍、不在副本或選單中才顯示橫幅。 */
export function showRecruit(msg: RecruitMsg, lobby: LobbyView | undefined, menuOpen: boolean, inRun: boolean): void {
	if (inRun || menuOpen || busy()) return;
	if (lobby !== undefined && (lobby.members.includes(player.UserId) || lobby.members.size() >= msg.max)) return;
	if (msg.leaderId === player.UserId) return;
	state.startsAt = msg.startsAt;
	state.shownAt = os.clock();
	text.Text = string.format("「%s」召集《%s》（%d/%d）", msg.leaderName, DUNGEON_NAME, msg.count, msg.max);
	gui.Enabled = true;
	cue("knock");
}
