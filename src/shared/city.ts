// City (主公城池): save shapes and pure rules for owned generals, the city slots that produce gold, revenge tokens and the
// raid log. Pure functions only: nothing here reads the clock or Roblox services; callers pass `now` (unix seconds).
// Functions never mutate their inputs; they return new values.
import { RAW_CHARACTERS } from "shared/combat/data";

/** A general the lord owns. bound = 本命: it can never be stolen. */
export interface OwnedGeneral {
	uid: string;
	charId: string;
	bound: boolean;
	gotAt: number;
}

/** The lord's city. slots holds up to CITY_SLOTS general uids standing in the city, in order. lastCollect is unix seconds (0 = not started). */
export interface CitySave {
	slots: string[];
	lastCollect: number;
}

/** Left on the victim's side after a steal: the thief's uid and the general taken. Chronological, latest kept. */
export interface RevengeToken {
	thiefId: number;
	thiefName: string;
	generalUid: string;
	charId: string;
	at: number;
}

export type RaidKind = "stolen" | "stole" | "defended" | "revenged";

/** One line of the raid log. Chronological, latest kept. */
export interface RaidEntry {
	kind: RaidKind;
	otherId: number;
	otherName: string;
	charId: string;
	at: number;
}

export const CITY_SLOTS = 3;
export const GOLD_PER_GENERAL_PER_MIN = 5;
export const OFFLINE_CAP_SECONDS = 8 * 3600;
export const MAX_GENERALS = 30;
export const MAX_REVENGE = 5;
export const MAX_RAIDS = 10;

export interface GeneralTransfer {
	fromList: OwnedGeneral[];
	fromCity: CitySave;
	toList: OwnedGeneral[];
}

/** True when id is a general in the character list. */
export function isCharId(id: string): boolean {
	return RAW_CHARACTERS.some((d) => d.id === id);
}

/** Gold earned by the city since lastCollect (0 = not started, so no gold yet). Elapsed time is capped at OFFLINE_CAP_SECONDS. */
export function collectGold(city: CitySave, now: number): { gold: number; city: CitySave } {
	const last = city.lastCollect === 0 ? now : city.lastCollect;
	const elapsed = math.max(0, math.min(now - last, OFFLINE_CAP_SECONDS));
	const gold = math.floor((city.slots.size() * GOLD_PER_GENERAL_PER_MIN * elapsed) / 60);
	return { gold, city: { slots: [...city.slots], lastCollect: now } };
}

/** Adds a general to the end of the list. undefined when the list is already at MAX_GENERALS. */
export function addGeneral(
	list: OwnedGeneral[],
	charId: string,
	uid: string,
	now: number,
	bound: boolean,
): OwnedGeneral[] | undefined {
	if (list.size() >= MAX_GENERALS) return undefined;
	return [...list, { uid, charId, bound, gotAt: now }];
}

/** A general can be stolen unless it is bound (本命). */
export function canSteal(general: OwnedGeneral): boolean {
	return !general.bound;
}

/**
 * Steals a general: removed from the victim's list and city slots, added unbound to the thief's list.
 * undefined when the uid is not in fromList, the general is bound, or the thief's list is full.
 */
export function transferGeneral(
	fromList: OwnedGeneral[],
	fromCity: CitySave,
	toList: OwnedGeneral[],
	uid: string,
	now: number,
): GeneralTransfer | undefined {
	const general = fromList.find((g) => g.uid === uid);
	if (general === undefined || !canSteal(general)) return undefined;
	if (toList.size() >= MAX_GENERALS) return undefined;
	return {
		fromList: fromList.filter((g) => g.uid !== uid),
		fromCity: { slots: fromCity.slots.filter((s) => s !== uid), lastCollect: fromCity.lastCollect },
		toList: [...toList, { uid, charId: general.charId, bound: false, gotAt: now }],
	};
}

/**
 * Puts a general (must be in list) into the city at slotIndex (0-based, insert semantics: the generals at and after
 * that index move back). A general already in the city is moved. undefined when the uid is not in list, the index is
 * not a whole number in 0..CITY_SLOTS-1 or past the end of the current slots, or the city would hold more than CITY_SLOTS.
 */
export function placeInSlot(city: CitySave, list: OwnedGeneral[], uid: string, slotIndex: number): CitySave | undefined {
	if (list.find((g) => g.uid === uid) === undefined) return undefined;
	if (slotIndex !== math.floor(slotIndex) || slotIndex < 0 || slotIndex >= CITY_SLOTS) return undefined;
	const rest = city.slots.filter((s) => s !== uid);
	if (slotIndex > rest.size()) return undefined;
	const slots = [...rest.filter((_, i) => i < slotIndex), uid, ...rest.filter((_, i) => i >= slotIndex)];
	if (slots.size() > CITY_SLOTS) return undefined;
	return { slots, lastCollect: city.lastCollect };
}

/** Gold per minute the city earns now: every general standing in a slot earns GOLD_PER_GENERAL_PER_MIN. */
export function incomePerMin(city: CitySave): number {
	return city.slots.size() * GOLD_PER_GENERAL_PER_MIN;
}

/** Takes a general out of the city slots (it stays owned: it goes back to the stock). undefined when uid is not in the slots. */
export function recallFromSlot(city: CitySave, uid: string): CitySave | undefined {
	if (!city.slots.includes(uid)) return undefined;
	return { slots: city.slots.filter((s) => s !== uid), lastCollect: city.lastCollect };
}

/**
 * Puts a general (must be in list) into slotIndex with replace semantics: when the city is full and uid is not in it
 * yet, the general standing in slotIndex goes back to the stock first. Otherwise it is placeInSlot (insert, or move
 * when uid is already in the city). undefined when the index is not a whole number in 0..CITY_SLOTS-1 or placeInSlot refuses.
 */
export function assignToSlot(city: CitySave, list: OwnedGeneral[], uid: string, slotIndex: number): CitySave | undefined {
	if (slotIndex !== math.floor(slotIndex) || slotIndex < 0 || slotIndex >= CITY_SLOTS) return undefined;
	let base = city;
	const occupant = city.slots[slotIndex] as string | undefined;
	if (city.slots.size() >= CITY_SLOTS && !city.slots.includes(uid) && occupant !== undefined) {
		base = recallFromSlot(city, occupant) ?? city;
	}
	return placeInSlot(base, list, uid, slotIndex);
}

/** Returns a new array with item appended; when over cap, the oldest entries are dropped so the length is cap. */
export function pushCapped<T extends defined>(arr: T[], item: T, cap: number): T[] {
	const out = [...arr, item];
	return out.size() > cap ? out.filter((_, i) => i >= out.size() - cap) : out;
}

/**
 * Runs about 16 rule checks over the pure functions above. Returns one message per failed check (an empty array means
 * all passed). Needs no Roblox services, so it can run in Studio.
 */
export function selfTestCity(): string[] {
	const fails: string[] = [];
	const expect = (ok: boolean, name: string): void => {
		if (!ok) fails.push(name);
	};
	const mk = (uid: string, bound: boolean): OwnedGeneral => ({ uid, charId: "guanyu", bound, gotAt: 0 });

	// collectGold
	const two: CitySave = { slots: ["a", "b"], lastCollect: 1000 };
	const r1 = collectGold(two, 1600);
	expect(r1.gold === 100 && r1.city.lastCollect === 1600, "collectGold: 2 slots x 600s should give 100 gold");
	expect(two.lastCollect === 1000 && two.slots.size() === 2, "collectGold: must not mutate the input city");
	const fresh = collectGold({ slots: ["a"], lastCollect: 0 }, 5000);
	expect(fresh.gold === 0 && fresh.city.lastCollect === 5000, "collectGold: lastCollect 0 means not started, gives 0 gold");
	const capped = collectGold({ slots: ["a", "b", "c"], lastCollect: 1 }, 1 + 100 * 3600);
	expect(capped.gold === 7200, "collectGold: elapsed time must be capped at 8 hours (3 slots = 7200 gold)");
	const tiny = collectGold({ slots: ["a"], lastCollect: 1000 }, 1010);
	expect(tiny.gold === 0, "collectGold: gold is floored (1 slot x 10s = 0)");
	const empty = collectGold({ slots: [], lastCollect: 1000 }, 2000);
	expect(empty.gold === 0, "collectGold: no slots gives no gold");

	// addGeneral
	const added = addGeneral([], "zhangfei", "u1", 50, true);
	expect(
		added !== undefined && added.size() === 1 && added[0].bound === true && added[0].gotAt === 50,
		"addGeneral: adds to an empty list with bound and gotAt set",
	);
	let full: OwnedGeneral[] = [];
	for (let i = 0; i < MAX_GENERALS; i++) full = [...full, mk("f" + i, false)];
	expect(addGeneral(full, "guanyu", "x", 0, false) === undefined, "addGeneral: full list (30) returns undefined");

	// canSteal
	expect(canSteal(mk("s1", false)) === true, "canSteal: unbound general can be stolen");
	expect(canSteal(mk("s2", true)) === false, "canSteal: bound general cannot be stolen");

	// transferGeneral
	const victim = [mk("v1", false), mk("v2", false)];
	const vCity: CitySave = { slots: ["v1", "v2"], lastCollect: 0 };
	const thief: OwnedGeneral[] = [mk("t1", false)];
	const moved = transferGeneral(victim, vCity, thief, "v1", 777);
	expect(
		moved !== undefined &&
			moved.fromList.size() === 1 &&
			moved.fromList[0].uid === "v2" &&
			moved.fromCity.slots.size() === 1 &&
			moved.fromCity.slots[0] === "v2" &&
			moved.toList.size() === 2 &&
			moved.toList[1].uid === "v1" &&
			moved.toList[1].bound === false &&
			moved.toList[1].gotAt === 777,
		"transferGeneral: removes from victim list and slots, adds unbound to thief list",
	);
	expect(victim.size() === 2 && vCity.slots.size() === 2, "transferGeneral: must not mutate the inputs");
	const boundVictim = [mk("b1", true)];
	expect(
		transferGeneral(boundVictim, { slots: ["b1"], lastCollect: 0 }, [], "b1", 0) === undefined,
		"transferGeneral: bound general returns undefined",
	);
	expect(transferGeneral(victim, vCity, thief, "nope", 0) === undefined, "transferGeneral: unknown uid returns undefined");
	let thiefFull: OwnedGeneral[] = [];
	for (let i = 0; i < MAX_GENERALS; i++) thiefFull = [...thiefFull, mk("t" + i, false)];
	expect(transferGeneral(victim, vCity, thiefFull, "v1", 0) === undefined, "transferGeneral: full thief list returns undefined");

	// placeInSlot
	const owned = [mk("p1", false), mk("p2", false), mk("p3", false), mk("p4", false)];
	const placed = placeInSlot({ slots: [], lastCollect: 9 }, owned, "p1", 0);
	expect(placed !== undefined && placed.slots.size() === 1 && placed.slots[0] === "p1" && placed.lastCollect === 9, "placeInSlot: places a general in an empty city");
	const placed2 = placeInSlot({ slots: ["p1", "p2"], lastCollect: 0 }, owned, "p3", 1);
	expect(
		placed2 !== undefined && placed2.slots.size() === 3 && placed2.slots[1] === "p3" && placed2.slots[2] === "p2",
		"placeInSlot: insert at index moves later generals back",
	);
	expect(placeInSlot({ slots: [], lastCollect: 0 }, owned, "zz", 0) === undefined, "placeInSlot: uid not in list returns undefined");
	expect(placeInSlot({ slots: [], lastCollect: 0 }, owned, "p1", 3) === undefined, "placeInSlot: index 3 returns undefined");
	expect(placeInSlot({ slots: ["p1", "p2", "p3"], lastCollect: 0 }, owned, "p4", 0) === undefined, "placeInSlot: full city returns undefined");

	// pushCapped
	const base = [1, 2];
	const capd = pushCapped(base, 3, 2);
	expect(capd.size() === 2 && capd[0] === 2 && capd[1] === 3, "pushCapped: drops the oldest entry over cap");
	expect(base.size() === 2 && base[0] === 1, "pushCapped: must not mutate the input array");

	// incomePerMin / recallFromSlot / assignToSlot
	expect(incomePerMin({ slots: ["a", "b"], lastCollect: 0 }) === 2 * GOLD_PER_GENERAL_PER_MIN, "incomePerMin: 2 slots give 2 x GOLD_PER_GENERAL_PER_MIN");
	expect(incomePerMin({ slots: [], lastCollect: 0 }) === 0, "incomePerMin: empty city gives 0");
	const recalled = recallFromSlot({ slots: ["a", "b", "c"], lastCollect: 5 }, "b");
	expect(
		recalled !== undefined && recalled.slots.size() === 2 && recalled.slots[0] === "a" && recalled.slots[1] === "c" && recalled.lastCollect === 5,
		"recallFromSlot: removes the uid and keeps the order and lastCollect",
	);
	expect(recallFromSlot({ slots: ["a"], lastCollect: 0 }, "zz") === undefined, "recallFromSlot: uid not in slots returns undefined");
	const cityFull: CitySave = { slots: ["p1", "p2", "p3"], lastCollect: 0 };
	const swapped = assignToSlot(cityFull, owned, "p4", 1);
	expect(
		swapped !== undefined && swapped.slots.size() === 3 && swapped.slots[0] === "p1" && swapped.slots[1] === "p4" && swapped.slots[2] === "p3",
		"assignToSlot: full city replaces the general in that slot",
	);
	const movedIn = assignToSlot(cityFull, owned, "p3", 0);
	expect(
		movedIn !== undefined && movedIn.slots.size() === 3 && movedIn.slots[0] === "p3" && movedIn.slots[1] === "p1" && movedIn.slots[2] === "p2",
		"assignToSlot: a general already in the city is moved, nobody is kicked out",
	);
	const roomy = assignToSlot({ slots: ["p1"], lastCollect: 0 }, owned, "p2", 0);
	expect(roomy !== undefined && roomy.slots.size() === 2 && roomy.slots[0] === "p2" && roomy.slots[1] === "p1", "assignToSlot: a city with room inserts at the index");
	expect(assignToSlot(cityFull, owned, "p4", 3) === undefined, "assignToSlot: index 3 returns undefined");
	expect(assignToSlot(cityFull, owned, "p4", 1.5) === undefined, "assignToSlot: fractional index returns undefined");
	expect(assignToSlot(cityFull, owned, "zz", 1) === undefined, "assignToSlot: uid not in list returns undefined");

	return fails;
}
