// 副本系統的遠端事件與訊息型別。伺服器決定一切，客戶端只送意圖、收畫面資料。
import type { DungeonGrade, DungeonId } from "./dungeons";
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const RunService = game.GetService("RunService");

export const DUNGEON_FOLDER = "DungeonNet";
/** 玩家屬性（伺服器設定）：正在副本中（所有既有系統依此判斷，保持 100% 向下相容）。 */
export const IN_DUNGEON = "InDungeon";
/** 玩家屬性（伺服器設定）：目前所在副本的 DungeonId，離開副本時清除。 */
export const DUNGEON_ID = "DungeonId";

/**
 * open 開隊伍（已經有隊伍就加入）、solo 單人、join 加入隊伍、leave 離開隊伍或副本、start 隊長提前出發、
 * recruit 隊員向同伺服器的其他玩家召集。
 */
export type DungeonOp = "open" | "solo" | "join" | "leave" | "start" | "recruit";

/** 結算排行的一列：這位成員本場對副本敵人造成的傷害、擊殺數與倒地次數。 */
export interface DungeonScoreRow {
	userId: number;
	name: string;
	damage: number;
	kills: number;
	deaths: number;
}

export interface LobbyView {
	members: number[];
	/** 出發時間（Workspace.GetServerTimeNow）。 */
	startsAt: number;
}

/** 時間都是伺服器時間，客戶端自己倒數，不必每秒傳訊息。dungeonId 皆為選填以維持向下相容（未填視為黃巾試煉）。 */
export type DungeonStateMsg =
	/** 站在入口按了互動鍵：打開面板。 */
	| { kind: "menu"; dungeonId?: DungeonId; lobby?: LobbyView; rewardsLeft: number }
	/** 等待中／倒數；沒有 lobby 表示目前沒有隊伍。 */
	| { kind: "lobby"; dungeonId?: DungeonId; lobby?: LobbyView }
	/** 戰鬥中。wave 0 是剛進場。members 是這一場目前的成員 UserId（選填），用來顯示隊友血量。 */
	| { kind: "run"; dungeonId?: DungeonId; wave: number; waves: number; boss: boolean; remaining: number; endsAt: number; members?: number[] }
	/** 結算。gold 和 shards 是實際發出的數量。grade、deaths、clearSeconds 是這位玩家本場的評級、死亡次數與通關秒數。 */
	| {
			kind: "result"; dungeonId?: DungeonId; won: boolean;
			/** 結束原因（選填）：cleared 通關、timeout 時間到、spawnFailed 生怪失敗、empty 所有人離開。 */
			reason?: "cleared" | "timeout" | "spawnFailed" | "empty";
			gold: number; shards: number; xp?: number; limited: boolean;
			grade: DungeonGrade; deaths: number; clearSeconds: number;
			/** 本場所有成員的戰績（選填）：依傷害、再依擊殺由高到低排。 */
			scoreboard?: DungeonScoreRow[];
	  }
	/** 隊伍召集同伺服器的玩家：橫幅顯示，按「一鍵加入」就送 join。 */
	| { kind: "recruit"; dungeonId?: DungeonId; leaderId: number; leaderName: string; count: number; max: number; startsAt: number }
	/** 已離開副本。 */
	| { kind: "idle" }
	| { kind: "notice"; message: string };

export interface DungeonRemotes {
	DungeonRequest: RemoteEvent; // client -> server: (op: DungeonOp, dungeonId?: DungeonId)
	DungeonState: RemoteEvent; // server -> client: (msg: DungeonStateMsg)
}

/** Server creates the folder + remotes; clients wait for them. */
export function getDungeonRemotes(): DungeonRemotes {
	if (RunService.IsServer()) {
		let folder = ReplicatedStorage.FindFirstChild(DUNGEON_FOLDER) as Folder | undefined;
		if (!folder) {
			folder = new Instance("Folder");
			folder.Name = DUNGEON_FOLDER;
			folder.Parent = ReplicatedStorage;
		}
		for (const name of ["DungeonRequest", "DungeonState"]) {
			if (!folder.FindFirstChild(name)) {
				const e = new Instance("RemoteEvent");
				e.Name = name;
				e.Parent = folder;
			}
		}
		return {
			DungeonRequest: folder.FindFirstChild("DungeonRequest") as RemoteEvent,
			DungeonState: folder.FindFirstChild("DungeonState") as RemoteEvent,
		};
	}
	const folder = ReplicatedStorage.WaitForChild(DUNGEON_FOLDER) as Folder;
	return {
		DungeonRequest: folder.WaitForChild("DungeonRequest") as RemoteEvent,
		DungeonState: folder.WaitForChild("DungeonState") as RemoteEvent,
	};
}
