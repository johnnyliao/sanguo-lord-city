// Daily login reward (每日簽到): seven gifts in a fixed order, one a day. A missed day never resets the cycle: the next
// login just takes the next gift. Pure rules, shared by the server (which pays) and the client (which only shows).
import { addItem, type ItemId } from "./armory";
import type { Profile } from "./profileTypes";
import { clearedKey, TUTORIAL_STAGE_ID } from "./story";

/** The day changes at UTC 00:00 (08:00 in Taiwan), like the daily steal limit. */
const DAY_SECONDS = 86400;

export interface DailySave {
	/** Day number (UTC) of the last claim, 0 = never. */
	day: number;
	/** Gifts claimed in total. The next one is claimed % 7. */
	claimed: number;
}

export interface DailyGift {
	gold?: number;
	/** 普通碎片. Every general is common for now. */
	shards?: number;
	items?: Partial<Record<ItemId, number>>;
}

/** Day 3 alone pays one 一般 -> 白銀 upgrade without copies (14 shards, merge.ts). */
export const DAILY_GIFTS: DailyGift[] = [
	{ gold: 200 },
	{ items: { potion: 3 } },
	{ shards: 14 },
	{ gold: 400 },
	{ items: { swift: 2, guard: 2 } },
	{ items: { scroll: 3 } },
	{ gold: 1000, shards: 20 },
];

export const DAILY_REMOTE = "DailyReward";

export function emptyDaily(): DailySave {
	return { day: 0, claimed: 0 };
}

export function sanitizeDaily(raw: unknown): DailySave {
	const data = typeIs(raw, "table") ? raw as Partial<Record<keyof DailySave, unknown>> : {};
	const whole = (v: unknown) => typeIs(v, "number") && v >= 0 && v < math.huge && math.floor(v) === v ? v : 0;
	return { day: whole(data.day), claimed: whole(data.claimed) };
}

function dayOf(now: number): number {
	return math.floor(now / DAY_SECONDS);
}

/** Open once the tutorial is done. */
export function dailyUnlocked(p: Profile): boolean {
	return p.lordClass !== undefined && p.cleared.includes(clearedKey(TUTORIAL_STAGE_ID));
}

/** A clock that went backwards never opens a second claim. */
export function dailyReady(p: Profile, now: number): boolean {
	return dailyUnlocked(p) && dayOf(now) > p.daily.day;
}

export function secondsToNextDay(now: number): number {
	return (dayOf(now) + 1) * DAY_SECONDS - now;
}

/** How many of the seven cards are ticked: all of them for the rest of the day after the seventh claim. */
export function dailyTicked(p: Profile, now: number): number {
	const done = p.daily.claimed % DAILY_GIFTS.size();
	return done === 0 && p.daily.claimed > 0 && !dailyReady(p, now) ? DAILY_GIFTS.size() : done;
}

export function payGift(p: Profile, gift: DailyGift): void {
	p.coins += gift.gold ?? 0;
	p.shards.common += gift.shards ?? 0;
	for (const [id, amount] of pairs(gift.items ?? {})) addItem(p.armory, id, amount);
}

/** Pays the next gift and marks the day in the same change. Returns the gift's index, or undefined when nothing is due. */
export function claimDaily(p: Profile, now: number): number | undefined {
	if (!dailyReady(p, now)) return undefined;
	const index = p.daily.claimed % DAILY_GIFTS.size();
	p.daily = { day: dayOf(now), claimed: p.daily.claimed + 1 };
	payGift(p, DAILY_GIFTS[index]);
	return index;
}

/** Studio self-test. fresh() gives a new default profile. Returns one message per failed check. */
export function selfTestDaily(fresh: () => Profile): string[] {
	const fails = new Array<string>();
	const expect = (ok: boolean, name: string) => {
		if (!ok) fails.push(name);
	};
	const start = 20000 * DAY_SECONDS;
	const p = fresh();
	expect(claimDaily(p, start) === undefined && p.coins === 0, "locked before the tutorial is done");
	p.lordClass = "sword" as Profile["lordClass"];
	p.cleared.push(clearedKey(TUTORIAL_STAGE_ID));
	expect(claimDaily(p, start) === 0 && p.coins === 200, "first gift");
	expect(claimDaily(p, start + DAY_SECONDS - 1) === undefined && p.coins === 200, "one a day");
	expect(claimDaily(p, start - DAY_SECONDS) === undefined, "clock moved back");
	expect(claimDaily(p, start + DAY_SECONDS) === 1 && p.armory.potions === 3, "opens at UTC midnight");
	expect(claimDaily(p, start + 30 * DAY_SECONDS) === 2 && p.shards.common === 14, "missed days keep the place");
	for (let i = 3; i < 7; i++) expect(claimDaily(p, start + (30 + i) * DAY_SECONDS) === i, "gift " + (i + 1));
	const lastDay = start + 36 * DAY_SECONDS;
	expect(p.coins === 1600 && p.shards.common === 34 && p.armory.items?.swift === 2 && p.armory.items?.guard === 2 &&
		p.armory.items?.scroll === 3, "week total");
	expect(dailyTicked(p, lastDay) === 7 && dailyTicked(p, lastDay + DAY_SECONDS) === 0, "cards after the seventh gift");
	expect(claimDaily(p, lastDay + DAY_SECONDS) === 0, "second week starts over");
	const read = sanitizeDaily(p.daily);
	expect(read.day === p.daily.day && read.claimed === 8, "save round trip");
	const bad = sanitizeDaily({ day: -1, claimed: 0 / 0 });
	expect(bad.day === 0 && bad.claimed === 0 && sanitizeDaily(undefined).claimed === 0, "bad or missing save");
	return fails;
}
