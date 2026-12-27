// 新手主公包: a one-time Game Pass with fixed contents and a title. Pure rules, shared by the server (which pays) and the client.
import { RANKS } from "./rank";
import { payGift, type DailyGift } from "./daily";
import type { Profile } from "./profileTypes";

export const STARTER_PACK = {
	name: "新手主公包",
	/** Shown above the lord's name, to everybody. */
	title: "開國主公",
	/** Game Pass id of 拐將城; 0 = not on sale yet (no buy button outside Studio). */
	gamePassId: 2130774734,
	/** Price shown on the buy button (must match the Game Pass price on Roblox). */
	priceRobux: 80,
};
export const STARTER_PACK_GIFT: DailyGift = { gold: 2000, shards: 60, items: { potion: 15, scroll: 8, guard: 10 } };

/** Player attribute with the title, set by the server. Clients draw it above the name. */
export const TITLE_ATTRIBUTE = "LordTitle";

export const PACK_ATTRIBUTE = "HasStarterPack";
export const HIDE_TITLE = "none";

export function canWearTitle(value: unknown, level: number, pack: boolean): value is string {
	return value === HIDE_TITLE || (pack && value === STARTER_PACK.title) ||
		RANKS.some(rank => rank.name === value && rank.minLevel <= level);
}

export function titleOf(p: Profile): string | undefined {
	if (p.selectedTitle === HIDE_TITLE) return undefined;
	if (canWearTitle(p.selectedTitle, p.lordLevel, p.starterPack)) return p.selectedTitle;
	return p.starterPack ? STARTER_PACK.title : undefined;
}

/** Pays the contents and marks them paid in the same change, so a repeated grant never pays twice. */
export function grantStarterPack(p: Profile): boolean {
	if (p.starterPack) return false;
	p.starterPack = true;
	payGift(p, STARTER_PACK_GIFT);
	return true;
}

/** Studio self-test. fresh() gives a new default profile. Returns one message per failed check. */
export function selfTestStarterPack(fresh: () => Profile): string[] {
	const fails = new Array<string>();
	const expect = (ok: boolean, name: string) => {
		if (!ok) fails.push(name);
	};
	const p = fresh();
	const paid = () => p.coins === 2005 && p.shards.common === 61 && p.armory.potions === 17 &&
		p.armory.items?.scroll === 8 && p.armory.items?.guard === 10 && p.armory.items?.swift === undefined;
	p.coins = 5;
	p.shards.common = 1;
	p.armory.potions = 2;
	expect(titleOf(p) === undefined, "no title before");
	expect(grantStarterPack(p) && paid(), "contents added to what was there");
	expect(titleOf(p) === "開國主公", "title");
	expect(!grantStarterPack(p) && paid(), "never paid twice");
	expect(!canWearTitle(STARTER_PACK.title, 30, false), "pack required");
	expect(!canWearTitle("自訂", 30, true) && !canWearTitle(1, 30, true), "invalid title");
	for (const rank of RANKS) {
		expect(!canWearTitle(rank.name, rank.minLevel - 1, false), "locked " + rank.name);
		p.lordLevel = rank.minLevel;
		p.selectedTitle = rank.name;
		expect(titleOf(p) === rank.name, "unlocked " + rank.name);
	}
	p.selectedTitle = HIDE_TITLE;
	expect(titleOf(p) === undefined, "hide owned title");
	return fails;
}
