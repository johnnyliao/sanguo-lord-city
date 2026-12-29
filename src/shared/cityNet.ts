import { type SkillQuests } from "shared/generalSkills";
// Remotes of the lord city panel (武將庫). The client only sends intents (put a stock general into a slot, recall a slot
// general, ask for the roster); the server checks every one and answers with the roster.
import type { RevengeToken, OwnedGeneral } from "shared/city";
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const RunService = game.GetService("RunService");

export const CITY_NET_FOLDER = "CityNet";

/** Server -> client: the lord's generals, the slot order (uids, 0 = first slot), the total income per minute and the gold. */
export interface CityRoster {
	skillQuests: SkillQuests;
	generals: OwnedGeneral[];
	discovered: string[];
	revenge: RevengeToken[];
	slots: string[];
	companionId?: string;
	slotCapacity: number;
	incomePerMin: number;
	gold: number;
}

export interface CityRemotes {
	UnlockFourth: RemoteEvent;
	GeneralSkill: RemoteEvent;
	Companion: RemoteEvent;
	Assign: RemoteEvent; // client -> server: (uid: string, slotIndex: number) 0-based
	Recall: RemoteEvent; // client -> server: (uid: string)
	RequestRoster: RemoteEvent; // client -> server: ()
	Roster: RemoteEvent; // server -> client: (roster: CityRoster)
	OfflineIncome: RemoteEvent; // server -> client: (gold: number, seconds: number) income earned while the player was away
	LockGate: RemoteEvent; // client -> server: () lock the lord's own gate (gateService checks everything)
	UnlockGate: RemoteEvent; // client -> server: () unlock the lord's own gate
	StealAlert: RemoteEvent; // server -> client: (tone: string, text: string, track: string) steal notice; track: "" clears the arrow, "-" keeps it, "gate" = own gate, else a general uid
	StealHit: RemoteEvent; // server -> all clients: (victimUserId: number, kind: string, knockVelocity: Vector3) a steal hit; kind "owner" = a lord hit by a thief, "thief" = a thief hit by the lord
	TowerShot: RemoteEvent; // server -> all clients: (tower: Model, victimUserId: number, flight: number) an arrow leaves the tower and lands after `flight` seconds
	Capture: RemoteEvent;
	Reclaim: RemoteEvent;
	CaptureProgress: RemoteEvent; // server -> contributor (model, fraction)
	RecruitShow: RemoteEvent; // server -> each qualified player: (charId: string, mutationId: string, detail: string) a wild general recruited; mutationId is the rolled version, detail the line shown under the name
}

const NAMES = ["GeneralSkill", "Reclaim", "UnlockFourth", "Companion", "Assign", "Recall", "RequestRoster", "Roster", "OfflineIncome", "LockGate", "UnlockGate", "StealAlert", "StealHit", "TowerShot", "Capture", "CaptureProgress", "RecruitShow"] as const;

export function getCityRemotes(): CityRemotes {
	const server = RunService.IsServer();
	let folder = ReplicatedStorage.FindFirstChild(CITY_NET_FOLDER) as Folder | undefined;
	if (server) {
		if (!folder) {
			folder = new Instance("Folder");
			folder.Name = CITY_NET_FOLDER;
			folder.Parent = ReplicatedStorage;
		}
		for (const name of NAMES) {
			if (!folder.FindFirstChild(name)) {
				const r = new Instance("RemoteEvent");
				r.Name = name;
				r.Parent = folder;
			}
		}
	} else {
		folder = ReplicatedStorage.WaitForChild(CITY_NET_FOLDER) as Folder;
	}
	const get = (n: string): RemoteEvent => (server ? folder!.FindFirstChild(n) : folder!.WaitForChild(n)) as RemoteEvent;
	return {
		GeneralSkill: get("GeneralSkill"),
		UnlockFourth: get("UnlockFourth"),
		Companion: get("Companion"),
		Assign: get("Assign"),
		Recall: get("Recall"),
		RequestRoster: get("RequestRoster"),
		Roster: get("Roster"),
		OfflineIncome: get("OfflineIncome"),
		LockGate: get("LockGate"),
		UnlockGate: get("UnlockGate"),
		StealAlert: get("StealAlert"),
		StealHit: get("StealHit"),
		TowerShot: get("TowerShot"),
		Capture: get("Capture"),
		Reclaim: get("Reclaim"),
		CaptureProgress: get("CaptureProgress"),
		RecruitShow: get("RecruitShow"),
	};
}
