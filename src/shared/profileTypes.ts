import { readSkillQuests, type SkillQuests } from "shared/generalSkills";
// Persistent player profile (save data) shared shape and remotes. Server owns the data; clients read it via GetProfile.
import type { LordClass } from "shared/combat/data";
import type { LordWeapon } from "shared/net";
import type { CosmeticsSave } from "shared/cosmetics";
import { emptyGear, type GearSave } from "shared/equipment";
import { defaultOutfitsSave, type OutfitsSave } from "shared/outfits";
import { emptyDaily, type DailySave } from "shared/daily";
import { CITY_SLOTS, type CitySave, type OwnedGeneral, type RaidEntry, type RevengeToken } from "shared/city";
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const RunService = game.GetService("RunService");

export type Country = "shu" | "wei" | "wu";

/** Version 2: lord classes, owned items and loadout (version 1 saves are migrated on load, see loadout.ts settleLoadout).
 *  Version 3: outfits (套裝) ownership, wearing and progress. Older saves read the field as the default.
 *  Version 4: lord city (城池): owned generals, city slots, revenge tokens and raid log. A v3 save with no generals gets
 *  its recruited charIds converted to unbound generals (see profile.ts sanitizeProfile).
 *  Version 5: generals get instanceId, mutationId and isStarter; city slots are CitySlot (settledAt, remainder) and lastCollect
 *  is gone; playSeconds (online time). Gold is the existing coins field. Converted by profile.ts migrateV4toV5.
 *  Version 6: collection, capture progress, general provenance and universal shards. */
export const PROFILE_VERSION = 6;

/** Items the lord owns: weapon ids (lord_* or a general charId) and special ids (whirl / dragonspear / featherfan or a general charId). */
export interface OwnedItems {
	weapons: string[];
	specials: string[];
}

/** Equipped items. Undefined only before the lord has a class. */
export interface Loadout {
	weapon?: string;
	special?: string;
}

export const GUIDE_TIPS = ["rescue", "heal", "second", "duplicate", "full", "weapon"] as const;
export type GuideTip = typeof GUIDE_TIPS[number];

export interface Profile {
	seenTips?: GuideTip[];
	armory: import("shared/armory").ArmorySave;
	version: number;
	country?: Country;
	starter?: string;
	lordLevel: number;
	lordXp: number;
	/** Gold (金幣). The field keeps its old name coins. */
	coins: number;
	recruited: string[];
	cleared: string[];
	/** The lord's class (流派). Undefined until chosen. */
	lordClass?: LordClass;
	owned: OwnedItems;
	loadout: Loadout;
	/** Lord cosmetic parts (R3b-2): per-slot picks and the auto flag. Undefined in old saves (read as auto with no picks). */
	cosmetics?: CosmeticsSave;
	/** Outfits (套裝): owned, worn, and progress toward unowned ones. */
	outfits: OutfitsSave;
	/** Collectible gear (裝備): owned item ids and the worn one. */
	gear: GearSave;
	/** Owned generals (城池): each one may be bound (本命, never stolen). */
	skillQuests: SkillQuests;
	generals: OwnedGeneral[];
	/** Ever obtained, keyed by charId:mutationId. */
	discovered: string[];
	companionId?: string;
	capturePity: Record<string, number>;
	nextLegendaryCaptureAt: number;
	dailyStealCount: number;
	/** Daily login reward (daily.ts). */
	daily: DailySave;
	/** 新手主公包 has been paid (starterPack.ts). Also gives the title. */
	starterPack: boolean;
	selectedTitle?: string; // 舊存檔沿用新手包預設稱號
	receipts: Record<string, number>;
	thefts: Record<string, number>;
	shards: Record<import("shared/mutationRules").Rarity, number>;
	/** The lord city: up to 3 general slots that produce gold. */
	slotCapacity: number;
	city: CitySave;
	/** The arrow tower (防禦塔): its health, 0 = broken. Undefined = not built (also every older save). */
	tower?: { hp: number };
	/** Legacy counters, read only to migrate old saves. */
	mutationBars: Record<string, number>;
	/** Fragments per charId: duplicates of a thunder or higher general (mutationRules.ts). */
	fragments: Record<string, number>;
	/** Online play time in seconds (counted at each settle; offline time is never counted). */
	playSeconds: number;
	/** The tutorial's one-time gold (TUTORIAL_GOLD) has been paid. Own flag, so debug quick start's cleared stages never block it. */
	tutorialGoldPaid: boolean;
	/** Revenge tokens against thieves (latest 5). */
	revenge: RevengeToken[];
	/** Raid log (latest 10). */
	raids: RaidEntry[];
	/** Old save field (version 1). Read only by the migration; nothing writes it any more. */
	lordWeapon?: LordWeapon;
}

/** Returns v when it is one of the three lord weapons, else undefined. */
export function parseLordWeapon(v: unknown): LordWeapon | undefined {
	if (v === "sword" || v === "spear" || v === "fan") return v;
	return undefined;
}

export function defaultProfile(): Profile {
	return {
		version: PROFILE_VERSION,
		armory: { owned: [], items: { speedPotion: 3 }, quick: ["potion", "scroll", "swift", "guard", "speedPotion"] },
		lordLevel: 1,
		lordXp: 0,
		coins: 0,
		recruited: [],
		cleared: [],
		owned: { weapons: [], specials: [] },
		loadout: {},
		cosmetics: { auto: true, picks: {} },
		outfits: defaultOutfitsSave(),
		gear: emptyGear(),
		skillQuests: readSkillQuests(),
		generals: [],
		discovered: [],
		capturePity: {},
		nextLegendaryCaptureAt: 0,
		daily: emptyDaily(),
		starterPack: false,
		dailyStealCount: 0, receipts: {}, thefts: {},
		shards: { common: 0, rare: 0, legendary: 0 },
		city: { slots: [] },
		mutationBars: {},
		fragments: {},
		slotCapacity: CITY_SLOTS,
		playSeconds: 0,
		tutorialGoldPaid: false,
		revenge: [],
		raids: [],
	};
}

// ---------- remotes ----------

export const PROFILE_FOLDER = "ProfileNet";

export interface ProfileRemotes {
	SetTitle: RemoteEvent;
	TipSeen: RemoteEvent;
	GetProfile: RemoteFunction; // client -> server: () => Profile
	ProfileChanged: RemoteEvent; // server -> client: (profile: Profile)
}

/** Server creates the folder + remotes; clients wait for them. */
export function getProfileRemotes(): ProfileRemotes {
	if (RunService.IsServer()) {
		let folder = ReplicatedStorage.FindFirstChild(PROFILE_FOLDER) as Folder | undefined;
		if (!folder) {
			folder = new Instance("Folder");
			folder.Name = PROFILE_FOLDER;
			folder.Parent = ReplicatedStorage;
		}
		if (!folder.FindFirstChild("GetProfile")) {
			const f = new Instance("RemoteFunction");
			f.Name = "GetProfile";
			f.Parent = folder;
		}
		if (!folder.FindFirstChild("SetTitle")) {
			const event = new Instance("RemoteEvent");
			event.Name = "SetTitle";
			event.Parent = folder;
		}
		if (!folder.FindFirstChild("TipSeen")) {
			const tip = new Instance("RemoteEvent");
			tip.Name = "TipSeen";
			tip.Parent = folder;
		}
		if (!folder.FindFirstChild("ProfileChanged")) {
			const e = new Instance("RemoteEvent");
			e.Name = "ProfileChanged";
			e.Parent = folder;
		}
		return {
			SetTitle: folder.FindFirstChild("SetTitle") as RemoteEvent,
			TipSeen: folder.FindFirstChild("TipSeen") as RemoteEvent,
			GetProfile: folder.FindFirstChild("GetProfile") as RemoteFunction,
			ProfileChanged: folder.FindFirstChild("ProfileChanged") as RemoteEvent,
		};
	}
	const folder = ReplicatedStorage.WaitForChild(PROFILE_FOLDER) as Folder;
	return {
		SetTitle: folder.WaitForChild("SetTitle") as RemoteEvent,
		TipSeen: folder.WaitForChild("TipSeen") as RemoteEvent,
		GetProfile: folder.WaitForChild("GetProfile") as RemoteFunction,
		ProfileChanged: folder.WaitForChild("ProfileChanged") as RemoteEvent,
	};
}
