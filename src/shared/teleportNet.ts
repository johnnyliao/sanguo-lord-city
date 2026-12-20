// Remotes of the teleport pads (傳送陣). The client only sends intents (open a pad's menu, go to a destination id); the server
// decides every destination, checks every rule and answers with the menu entries or a toast line.
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const RunService = game.GetService("RunService");

export const TELEPORT_NET_FOLDER = "TeleportNet";

/** One line of a pad's menu. status: the live line under the button ("" = none). */
export interface TeleportEntry {
	id: string;
	label: string;
	status: string;
}

export interface TeleportRemotes {
	RequestMenu: RemoteEvent; // client -> server: (padId: string) the menu of a pad; asked again every second while the panel is open
	Menu: RemoteEvent; // server -> client: (padId: string, entries: TeleportEntry[]) empty entries = the pad cannot be used now
	Go: RemoteEvent; // client -> server: (padId: string, destId: string) the chosen destination
	Toast: RemoteEvent; // server -> client: (text: string) a refusal or a cancelled channel
}

const NAMES = ["RequestMenu", "Menu", "Go", "Toast"] as const;

/** Slack (studs, flat) past a pad's radius: the server accepts a Go and keeps a channel up while within radius + this. */
export const PAD_STAND_SLACK = 2;
/** Slack past a pad's radius for the menu: the server answers a menu within radius + this, the client closes past it. */
export const PAD_MENU_SLACK = 4;

export function getTeleportRemotes(): TeleportRemotes {
	const server = RunService.IsServer();
	let folder = ReplicatedStorage.FindFirstChild(TELEPORT_NET_FOLDER) as Folder | undefined;
	if (server) {
		if (!folder) {
			folder = new Instance("Folder");
			folder.Name = TELEPORT_NET_FOLDER;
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
		folder = ReplicatedStorage.WaitForChild(TELEPORT_NET_FOLDER) as Folder;
	}
	const get = (n: string): RemoteEvent => (server ? folder!.FindFirstChild(n) : folder!.WaitForChild(n)) as RemoteEvent;
	return {
		RequestMenu: get("RequestMenu"),
		Menu: get("Menu"),
		Go: get("Go"),
		Toast: get("Toast"),
	};
}
