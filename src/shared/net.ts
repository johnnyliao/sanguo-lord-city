// Server <-> client contract shared by the lord's gear, effects and the fitting room.
// Football-only messages (Input, Command, Setup, Snapshot, StoryResult, Tutorial) were removed when this project was split off.
import type { LookMap } from "shared/cosmetics";
import type { GearPieces } from "shared/equipment";
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const RunService = game.GetService("RunService");

/** Studs per sim pixel. Sim x -> World X, sim y (depth) -> World Z, sim z (height) -> World Y. */
export const STUDS_PER_PX = 0.2;

/** Extra sim-px offset added to x and y before scaling. 0 = no offset. */
let simOffsetX = 0;
let simOffsetY = 0;

export function setSimOffset(xPx: number, yPx: number): void {
	simOffsetX = xPx;
	simOffsetY = yPx;
}

/** Sim pixel coords -> world position (ground at Y = 0). */
export function simToWorld(x: number, y: number, z: number): Vector3 {
	return new Vector3((x + simOffsetX) * STUDS_PER_PX, z * STUDS_PER_PX, (y + simOffsetY) * STUDS_PER_PX);
}

export const TICK_RATE = 60;

export type Country = "shu" | "wei" | "wu";

/** The lord's weapon (matches the sim's CharacterDef.weapon). */
export type LordWeapon = "sword" | "spear" | "fan";

// ---------- server -> client ----------

export interface SetupPlayer {
	idx: number;
	charId: string;
	name: string; // Chinese display name
	team: number; // 0 | 1
	role: string; // GK | DF | MF | FW
	size: string; // S | M | L
	radius: number; // sim px
	weapon?: LordWeapon; // only on the lord
	specialName?: string; // name of the special in use (the lord's equipped special, or a general's own)
	specialIcon?: string; // artIds SKILL_ICON key of that special (lord specials map to their weapon icon; general = charId)
	specialMode?: string; // sim mode of the special in use (e.g. "roar" for Zhang Fei, also when a lord equips it)
	lordLevel?: number; // only on the lord (story): level, for the title over his head
	rankTier?: number; // only on the lord (story): rank tier 1..11 (shared/rank.ts), drives the gear look and title
	lordClass?: string; // only on the lord (story): class (流派), drives the gear colours
	look?: LookMap; // only on the lord (story): the cosmetic parts worn (shared/cosmetics.ts resolveLook)
	gearPieces?: GearPieces; // only on a lord: collectible gear pieces worn per slot (shared/equipment.ts); never together with outfit
	outfit?: string; // Studio dev switch only (Workspace attribute DebugOutfit): full outfit "lightning" | "inferno" | "gale" worn by the human
}

/** Field effects drawn as simple shapes in R1a. r = radius in sim px (0 for non-area kinds). */
export interface SnapZone {
	k: "ice" | "gust" | "portal" | "eastwind" | "arrowship" | "rider" | "wave" | "whirl" | "spear" | "puff";
	x: number;
	y: number;
	r: number;
	team: number;
	dir: number; // arrowship dir / wave dirX sign; 0 otherwise
	dx?: number; // spear / puff unit direction (x, y); absent otherwise
	dy?: number;
	idx?: number; // whirl only: the spinning player's idx (the client starts / ends the spin from this zone)
}

export interface SimEventLite {
	type: string;
	[key: string]: unknown;
}

// ---------- remotes ----------

export const NET_FOLDER = "Net";
export const REMOTE_NAMES = ["SetOutfit"] as const;

export interface Remotes {
	SetOutfit: RemoteEvent; // client -> server: (outfit: "none" | outfit id | gear id); owned ones are saved as worn (profile.outfits.wear / gear.pieces)
}

/** Server creates the folder + remotes; clients wait for them. */
export function getRemotes(): Remotes {
	if (RunService.IsServer()) {
		let folder = ReplicatedStorage.FindFirstChild(NET_FOLDER) as Folder | undefined;
		if (!folder) {
			folder = new Instance("Folder");
			folder.Name = NET_FOLDER;
			folder.Parent = ReplicatedStorage;
		}
		for (const name of REMOTE_NAMES) {
			if (!folder.FindFirstChild(name)) {
				const r = new Instance("RemoteEvent");
				r.Name = name;
				r.Parent = folder;
			}
		}
		return { SetOutfit: folder.FindFirstChild("SetOutfit") as RemoteEvent };
	}
	const folder = ReplicatedStorage.WaitForChild(NET_FOLDER) as Folder;
	return { SetOutfit: folder.WaitForChild("SetOutfit") as RemoteEvent };
}
