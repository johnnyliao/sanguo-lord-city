// General data that is only data: rarity and the starter 本命 per faction. Pure; no Roblox services.
import type { Country } from "shared/net";

export type GeneralRarity = "common" | "rare" | "legend";

/** Rarity by charId. All 15 existing generals are common; rare and legend ones are new generals added later (none yet). */
export const GENERAL_RARITY: Record<string, GeneralRarity> = {
	guanyu: "common",
	zhangfei: "common",
	zhaoyun: "common",
	zhugeliang: "common",
	machao: "common",
	caocao: "common",
	zhangliao: "common",
	xuchu: "common",
	simayi: "common",
	zhenji: "common",
	sunquan: "common",
	zhouyu: "common",
	sunce: "common",
	daqiao: "common",
	xiaoqiao: "common",
};

/** Rarity of a general; an unknown charId counts as common. */
export function rarityOf(charId: string): GeneralRarity {
	return GENERAL_RARITY[charId] ?? "common";
}

/** The first (本命) general every new lord of a faction gets in the tutorial. */
export const START_GENERAL: Record<Country, string> = {
	wei: "zhangliao",
	shu: "zhaoyun",
	wu: "sunce",
};
