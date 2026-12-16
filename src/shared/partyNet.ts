// 組隊（party）的遠端事件與訊息型別。伺服器擁有隊伍狀態，客戶端只送指令、收畫面資料。
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const RunService = game.GetService("RunService");

export const PARTY_FOLDER = "PartyNet";

/** 客戶端送給伺服器的指令。target 為對方的 UserId（invite／accept／decline／kick 需要）。 */
export type PartyOp = "invite" | "accept" | "decline" | "leave" | "kick";

export interface PartyCommandMsg {
	op: PartyOp;
	target?: number;
}

export interface PartyMemberView {
	userId: number;
	name: string;
	level: number;
	className?: string;
	isLeader: boolean;
}

export interface PartyInviteView {
	from: number;
	fromName: string;
	expiresIn: number;
}

/** members 為空表示不在隊伍中。 */
export interface PartyUpdateMsg {
	members: PartyMemberView[];
	invites: PartyInviteView[];
}

export interface PartyRemotes {
	PartyCommand: RemoteEvent; // client -> server: (msg: PartyCommandMsg)
	PartyUpdate: RemoteEvent; // server -> client: (msg: PartyUpdateMsg)
	PartyNotice: RemoteEvent; // server -> client: (message: string)
}

/** Server creates the folder + remotes; clients wait for them. */
export function getPartyRemotes(): PartyRemotes {
	if (RunService.IsServer()) {
		let folder = ReplicatedStorage.FindFirstChild(PARTY_FOLDER) as Folder | undefined;
		if (!folder) {
			folder = new Instance("Folder");
			folder.Name = PARTY_FOLDER;
			folder.Parent = ReplicatedStorage;
		}
		for (const name of ["PartyCommand", "PartyUpdate", "PartyNotice"]) {
			if (!folder.FindFirstChild(name)) {
				const e = new Instance("RemoteEvent");
				e.Name = name;
				e.Parent = folder;
			}
		}
		return {
			PartyCommand: folder.FindFirstChild("PartyCommand") as RemoteEvent,
			PartyUpdate: folder.FindFirstChild("PartyUpdate") as RemoteEvent,
			PartyNotice: folder.FindFirstChild("PartyNotice") as RemoteEvent,
		};
	}
	const folder = ReplicatedStorage.WaitForChild(PARTY_FOLDER) as Folder;
	return {
		PartyCommand: folder.WaitForChild("PartyCommand") as RemoteEvent,
		PartyUpdate: folder.WaitForChild("PartyUpdate") as RemoteEvent,
		PartyNotice: folder.WaitForChild("PartyNotice") as RemoteEvent,
	};
}
