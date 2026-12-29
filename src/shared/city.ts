import { type GeneralSkill } from "shared/generalSkills";
// City (主公城池): save shapes and pure rules for owned generals, the city slots that produce gold, revenge tokens and the
// raid log. Pure functions only: nothing here reads the clock or Roblox services; callers pass `now` (unix seconds).
// Functions never mutate their inputs; they return new values.
import { RAW_CHARACTERS } from "shared/combat/data";
import { incomeUnitsPerSec } from "shared/mutationRules";

/** A general the lord owns. bound = 本命: it can never be stolen. isStarter mirrors bound (save version 5). */
export interface OwnedGeneral {
	skill?: GeneralSkill;
	uid: string;
	/** The general's entity id: the same as uid for now. */
	instanceId: string;
	charId: string;
	/** Mutation (異變) id: a version in mutationRules.ts MUTATIONS ("normal" when unknown). */
	mutationId: string;
	bound: boolean;
	isStarter: boolean;
	gotAt: number;
	// Optional on legacy inputs. The profile boundary fills in the v6 defaults.
	acquiredAt?: number;
	acquiredSource?: "starter" | "capture" | "steal" | "merge" | "legacy";
	previousOwnerId?: number;
	stolenAt?: number;
	mergeUnlockAt?: number;
	salvageValue?: number;
	preTheftSalvageValue?: number;
	isLocked?: boolean;
}

const SALVAGE_VALUES: Record<string, number> = { normal: 1, silver: 10, gold: 50, thunder: 250, demon: 1250 };

export function standardSalvage(mutationId: string): number {
	return SALVAGE_VALUES[mutationId] ?? 1;
}

/**
 * A general standing in the city. settledAt is the unix second up to which its income is counted; remainder is the
 * income units not yet a whole gold (0..UNITS_PER_GOLD-1).
 */
export interface CitySlot {
	uid: string;
	settledAt: number;
	remainder: number;
}

/** The lord's city. slots holds up to the unlocked number of general slots, in order. */
export interface CitySave {
	slots: CitySlot[];
}

/** Left on the victim's side after a steal: the thief's uid and the general taken. Chronological, latest kept. */
export interface RevengeToken {
	thiefId: number;
	thiefName: string;
	usedPass?: boolean;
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
export const FOURTH_SLOT_COST = 5000;

export function buyFourthSlot(capacity: number, coins: number) {
	if (capacity !== CITY_SLOTS || coins < FOURTH_SLOT_COST) return undefined;
	return { capacity: CITY_SLOTS + 1, coins: coins - FOURTH_SLOT_COST };
}
export const GOLD_PER_GENERAL_PER_MIN = 5;
/** Income is counted in units: UNITS_PER_GOLD units make 1 gold. A normal general makes UNITS_PER_SEC_NORMAL units a second. */
export const UNITS_PER_GOLD = 120;
export const UNITS_PER_SEC_NORMAL = 10;
/** Income counts at most this many seconds for one settle (the offline cap, 8 hours). */
export const OFFLINE_CAP_SEC = 8 * 3600;
/** Online income is settled this often (seconds). */
export const SETTLE_INTERVAL_SEC = 30;
/** Gold paid once for finishing the tutorial (recruit, then back to the city). */
export const TUTORIAL_GOLD = 150;
/** Gold paid to the player who defeats a camp 黃巾賊 (tutorial bandits pay nothing). */
export const BANDIT_GOLD = 5;
/** Gold paid to the player who defeats a camp 黃巾精英賊 (EnemyKind "elite"). */
export const ELITE_GOLD = 10;
/** Gold paid instead of a wild general when the lord's stock is full (MAX_GENERALS). */
export const WILD_FULL_GOLD = 50;
/**
 * City gate: a manual lock lasts lockSecondsFor(city level) (gateRules.ts: LOCK_BASE_SECONDS, plus LOCK_PER_LEVEL_SECONDS per
 * level above 1, at most LOCK_MAX_SECONDS). A lord's gate is locked once for AUTO_LOCK_SECONDS when the plot is handed out.
 * After a lock the gate is forced open for FORCED_OPEN_SECONDS (no new lock).
 */
export const LOCK_BASE_SECONDS = 60;
export const LOCK_PER_LEVEL_SECONDS = 10;
export const LOCK_MAX_SECONDS = 250;
export const AUTO_LOCK_SECONDS = 30;
export const FORCED_OPEN_SECONDS = 15;
/** Stealing (偷竊): hold time to pick a general up, and the thief's speed factor while carrying. */
export const NEW_PLAYER_PROTECTION_SECONDS = 10 * 60;
export const STEAL_HOLD_SECONDS = 1.5;
export const CARRY_SPEED_MULT = 0.65;
/** The owner's hits that free a carried general (one swing, ultimate or shot counts once). */
export const STRUGGLE_HITS = 3;
/** A thief's hit on the owner stuns the owner for this long: no attack, no ultimate, no walking. */
export const OWNER_STUN_SECONDS = 1;
export const MAX_GENERALS = 100;
export const MAX_REVENGE = 5;
export const MAX_RAIDS = 10;

/** Result of a settle: the gold it gives and the settled slot. */
export interface SettledSlot {
	gold: number;
	slot: CitySlot;
}

/** A city change: the gold settled on the way (goes to the lord's gold) and the new city. */
export interface CityChange {
	gold: number;
	city: CitySave;
}

export interface GeneralTransfer {
	fromList: OwnedGeneral[];
	fromCity: CitySave;
	toList: OwnedGeneral[];
	/** Gold the victim's slot earned up to now (the victim's gold). */
	fromGold: number;
}

/** True when id is a general in the character list. */
export function isCharId(id: string): boolean {
	return RAW_CHARACTERS.some((d) => d.id === id);
}

/**
 * Settles one slot up to now at unitsPerSec (the general's version rate, see slotUnitsPerSec). Elapsed time is capped at
 * OFFLINE_CAP_SEC. A clock that went backwards gives no gold and leaves the slot as it is.
 */
export function settleSlot(slot: CitySlot, now: number, unitsPerSec: number): SettledSlot {
	if (now < slot.settledAt) return { gold: 0, slot: { uid: slot.uid, settledAt: slot.settledAt, remainder: slot.remainder } };
	const elapsed = math.min(now - slot.settledAt, OFFLINE_CAP_SEC);
	const units = slot.remainder + elapsed * unitsPerSec;
	return {
		gold: math.floor(units / UNITS_PER_GOLD),
		slot: { uid: slot.uid, settledAt: now, remainder: units % UNITS_PER_GOLD },
	};
}

/** Income units a second of the slot's general: its version rate (UNITS_PER_SEC_NORMAL when uid is not in list). */
export function slotUnitsPerSec(list: OwnedGeneral[], uid: string): number {
	const g = list.find((x) => x.uid === uid);
	return g === undefined ? UNITS_PER_SEC_NORMAL : incomeUnitsPerSec(g.mutationId);
}

/** Settles every slot of the city up to now, each at its general's version rate (list holds the generals). */
export function settleCity(city: CitySave, now: number, list: OwnedGeneral[]): CityChange {
	let gold = 0;
	const slots: CitySlot[] = [];
	for (const s of city.slots) {
		const r = settleSlot(s, now, slotUnitsPerSec(list, s.uid));
		gold += r.gold;
		slots.push(r.slot);
	}
	return { gold, city: { slots } };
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
	return [...list, { uid, instanceId: uid, charId, mutationId: "normal", bound, isStarter: bound, gotAt: now }];
}

/** A general can be stolen unless it is bound (本命). */
export function canSteal(general: OwnedGeneral): boolean {
	return !general.bound;
}

/**
 * Steals a general: removed from the victim's list and city slots (the victim's slot is settled first, its gold is
 * returned as fromGold), added unbound to the thief's list. undefined when the uid is not in fromList, the general is
 * bound, or the thief's list is full.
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
	let fromGold = 0;
	const slots: CitySlot[] = [];
	for (const s of fromCity.slots) {
		if (s.uid === uid) fromGold = settleSlot(s, now, slotUnitsPerSec(fromList, uid)).gold;
		else slots.push(s);
	}
	return {
		fromList: fromList.filter((g) => g.uid !== uid),
		fromCity: { slots },
		toList: [
			...toList,
			{
				uid,
				instanceId: uid,
				charId: general.charId,
				mutationId: general.mutationId,
				bound: false,
				isStarter: false,
				gotAt: now,
			},
		],
		fromGold,
	};
}

/**
 * Inserts uid into slots at slotIndex (insert semantics: the slots at and after that index move back). A uid already in
 * slots is moved and gets a fresh settle time (its old remainder is dropped). undefined when the uid is not in list, the
 * index is not a whole number in 0..capacity-1 or past the end of the other slots, or there would be more than capacity.
 */
function insertSlot(slots: CitySlot[], list: OwnedGeneral[], uid: string, slotIndex: number, now: number, capacity = CITY_SLOTS): CitySlot[] | undefined {
	if (list.find((g) => g.uid === uid) === undefined) return undefined;
	if (slotIndex !== math.floor(slotIndex) || slotIndex < 0 || slotIndex >= capacity) return undefined;
	const rest = slots.filter((s) => s.uid !== uid);
	if (slotIndex > rest.size()) return undefined;
	const fresh: CitySlot = { uid, settledAt: now, remainder: 0 };
	const out = [...rest.filter((_, i) => i < slotIndex), fresh, ...rest.filter((_, i) => i >= slotIndex)];
	if (out.size() > capacity) return undefined;
	return out;
}

/**
 * Puts a general (must be in list) into the city at slotIndex (0-based, insert semantics). The city is settled to now
 * first. undefined when insertSlot refuses.
 */
export function placeInSlot(city: CitySave, list: OwnedGeneral[], uid: string, slotIndex: number, now: number, capacity = CITY_SLOTS): CityChange | undefined {
	const base = settleCity(city, now, list);
	const slots = insertSlot(base.city.slots, list, uid, slotIndex, now, capacity);
	if (slots === undefined) return undefined;
	return { gold: base.gold, city: { slots } };
}

/** Gold per minute of a general of this version (a minute of its income units, UNITS_PER_GOLD units make 1 gold). */
export function goldPerMin(mutationId: string): number {
	return (incomeUnitsPerSec(mutationId) * 60) / UNITS_PER_GOLD;
}

/**
 * Gold per minute the city earns now: each general standing in a slot earns its version rate (list holds the generals; a
 * slot uid not in list earns as normal).
 */
export function incomePerMin(city: CitySave, list: OwnedGeneral[]): number {
	let total = 0;
	for (const s of city.slots) total += (slotUnitsPerSec(list, s.uid) * 60) / UNITS_PER_GOLD;
	return total;
}

/**
 * Takes a general out of the city slots (it stays owned: it goes back to the stock). The city is settled to now first,
 * so the general's income up to now is in gold, and its remainder is dropped. undefined when uid is not in the slots.
 */
export function recallFromSlot(city: CitySave, list: OwnedGeneral[], uid: string, now: number): CityChange | undefined {
	const base = settleCity(city, now, list);
	if (!base.city.slots.some((s) => s.uid === uid)) return undefined;
	return { gold: base.gold, city: { slots: base.city.slots.filter((s) => s.uid !== uid) } };
}

/**
 * The 0-based card a general really lands on when it is put at slotIndex. The city has no gaps: a card past the last filled
 * one (slotIndex above the other generals' count) lands on the first empty card instead.
 */
export function landingIndex(slots: CitySlot[], uid: string, slotIndex: number): number {
	const others = slots.filter((s) => s.uid !== uid).size();
	return math.min(slotIndex, others);
}

/**
 * Puts a general (must be in list) into slotIndex with replace semantics: when the city is full and uid is not in it
 * yet, the general standing in slotIndex goes back to the stock first (settled, remainder dropped). Otherwise it is
 * placeInSlot (insert, or move when uid is already in the city). undefined when the index is not a whole number in
 * 0..capacity-1 or insertSlot refuses.
 */
export function assignToSlot(city: CitySave, list: OwnedGeneral[], uid: string, slotIndex: number, now: number, capacity = CITY_SLOTS): CityChange | undefined {
	if (slotIndex !== math.floor(slotIndex) || slotIndex < 0 || slotIndex >= capacity) return undefined;
	const base = settleCity(city, now, list);
	let slots = base.city.slots;
	const occupant = slots[slotIndex] as CitySlot | undefined;
	if (slots.size() >= capacity && !slots.some((s) => s.uid === uid) && occupant !== undefined) {
		slots = slots.filter((s) => s.uid !== occupant.uid);
	}
	const placed = insertSlot(slots, list, uid, landingIndex(slots, uid, slotIndex), now, capacity);
	if (placed === undefined) return undefined;
	return { gold: base.gold, city: { slots: placed } };
}

/** Returns a new array with item appended; when over cap, the oldest entries are dropped so the length is cap. */
export function pushCapped<T extends defined>(arr: T[], item: T, cap: number): T[] {
	const out = [...arr, item];
	return out.size() > cap ? out.filter((_, i) => i >= out.size() - cap) : out;
}

/**
 * Runs the rule checks over the pure functions above. Returns one message per failed check (an empty array means
 * all passed). Needs no Roblox services, so it can run in Studio.
 */
export function selfTestCity(): string[] {
	const fails: string[] = [];
	const expect = (ok: boolean, name: string): void => {
		if (!ok) fails.push(name);
	};
	const mk = (uid: string, bound: boolean): OwnedGeneral => ({
		uid,
		instanceId: uid,
		charId: "guanyu",
		mutationId: "normal",
		bound,
		isStarter: bound,
		gotAt: 0,
	});
	const slotsOf = (ids: string[]): CitySlot[] => ids.map((id) => ({ uid: id, settledAt: 0, remainder: 0 }));

	// settleSlot (the income rules are checked in selfTestIncome)
	const one = settleSlot({ uid: "a", settledAt: 1000, remainder: 0 }, 1060, UNITS_PER_SEC_NORMAL);
	expect(one.gold === 5 && one.slot.settledAt === 1060, "settleSlot: 60s of a normal general is 5 gold");
	const bigGap = settleSlot({ uid: "a", settledAt: 1, remainder: 0 }, 1 + 100 * 3600, UNITS_PER_SEC_NORMAL);
	expect(bigGap.gold === 2400, "settleSlot: elapsed time is capped at 8 hours (one general = 2400 gold)");

	// addGeneral
	const added = addGeneral([], "zhangfei", "u1", 50, true);
	expect(
		added !== undefined &&
			added.size() === 1 &&
			added[0].bound === true &&
			added[0].isStarter === true &&
			added[0].instanceId === "u1" &&
			added[0].mutationId === "normal" &&
			added[0].gotAt === 50,
		"addGeneral: adds to an empty list with bound, isStarter, instanceId, mutationId and gotAt set",
	);
	let full: OwnedGeneral[] = [];
	for (let i = 0; i < MAX_GENERALS; i++) full = [...full, mk("f" + i, false)];
	expect(addGeneral(full, "guanyu", "x", 0, false) === undefined, "addGeneral: full list (30) returns undefined");

	// canSteal
	expect(canSteal(mk("s1", false)) === true, "canSteal: unbound general can be stolen");
	expect(canSteal(mk("s2", true)) === false, "canSteal: bound general cannot be stolen");

	// transferGeneral: victim v1 settled 777s at 10 units a second = 7770 units = 64 gold
	const victim = [mk("v1", false), mk("v2", false)];
	const vCity: CitySave = { slots: slotsOf(["v1", "v2"]) };
	const thief: OwnedGeneral[] = [mk("t1", false)];
	const moved = transferGeneral(victim, vCity, thief, "v1", 777);
	expect(
		moved !== undefined &&
			moved.fromList.size() === 1 &&
			moved.fromList[0].uid === "v2" &&
			moved.fromCity.slots.size() === 1 &&
			moved.fromCity.slots[0].uid === "v2" &&
			moved.fromGold === 64 &&
			moved.toList.size() === 2 &&
			moved.toList[1].uid === "v1" &&
			moved.toList[1].bound === false &&
			moved.toList[1].isStarter === false &&
			moved.toList[1].gotAt === 777,
		"transferGeneral: removes from victim list and slots, adds unbound to thief list, pays the victim's settled gold",
	);
	expect(victim.size() === 2 && vCity.slots.size() === 2, "transferGeneral: must not mutate the inputs");
	const boundVictim = [mk("b1", true)];
	expect(
		transferGeneral(boundVictim, { slots: slotsOf(["b1"]) }, [], "b1", 0) === undefined,
		"transferGeneral: bound general returns undefined",
	);
	expect(transferGeneral(victim, vCity, thief, "nope", 0) === undefined, "transferGeneral: unknown uid returns undefined");
	let thiefFull: OwnedGeneral[] = [];
	for (let i = 0; i < MAX_GENERALS; i++) thiefFull = [...thiefFull, mk("t" + i, false)];
	expect(transferGeneral(victim, vCity, thiefFull, "v1", 0) === undefined, "transferGeneral: full thief list returns undefined");

	// placeInSlot
	const owned = [mk("p1", false), mk("p2", false), mk("p3", false), mk("p4", false)];
	const placed = placeInSlot({ slots: [] }, owned, "p1", 0, 9);
	expect(
		placed !== undefined &&
			placed.gold === 0 &&
			placed.city.slots.size() === 1 &&
			placed.city.slots[0].uid === "p1" &&
			placed.city.slots[0].settledAt === 9 &&
			placed.city.slots[0].remainder === 0,
		"placeInSlot: places a general in an empty city with settledAt = now",
	);
	const placed2 = placeInSlot({ slots: slotsOf(["p1", "p2"]) }, owned, "p3", 1, 0);
	expect(
		placed2 !== undefined && placed2.city.slots.size() === 3 && placed2.city.slots[1].uid === "p3" && placed2.city.slots[2].uid === "p2",
		"placeInSlot: insert at index moves later generals back",
	);
	expect(placeInSlot({ slots: [] }, owned, "zz", 0, 0) === undefined, "placeInSlot: uid not in list returns undefined");
	expect(placeInSlot({ slots: [] }, owned, "p1", 3, 0) === undefined, "placeInSlot: index 3 returns undefined");
	expect(placeInSlot({ slots: slotsOf(["p1", "p2", "p3"]) }, owned, "p4", 0, 0) === undefined, "placeInSlot: full city returns undefined");

	// pushCapped
	const base = [1, 2];
	const capd = pushCapped(base, 3, 2);
	expect(capd.size() === 2 && capd[0] === 2 && capd[1] === 3, "pushCapped: drops the oldest entry over cap");
	expect(base.size() === 2 && base[0] === 1, "pushCapped: must not mutate the input array");

	// incomePerMin / recallFromSlot / assignToSlot
	expect(
		incomePerMin({ slots: slotsOf(["a", "b"]) }, [mk("a", false), mk("b", false)]) === 2 * GOLD_PER_GENERAL_PER_MIN,
		"incomePerMin: 2 normal slots give 2 x GOLD_PER_GENERAL_PER_MIN",
	);
	const silverOne: OwnedGeneral = { ...mk("gm", false), mutationId: "silver" };
	expect(incomePerMin({ slots: slotsOf(["gm"]) }, [silverOne]) === 7.5, "incomePerMin: a silver general gives 7.5 gold a minute");
	expect(
		incomePerMin({ slots: slotsOf(["gm", "zz"]) }, [silverOne]) === 12.5,
		"incomePerMin: a silver general plus a slot not in the list (normal) gives 12.5",
	);
	expect(goldPerMin("normal") === 5 && goldPerMin("silver") === 7.5 && goldPerMin("gold") === 10 &&
		goldPerMin("thunder") === 15 && goldPerMin("demon") === 25, "goldPerMin: all five tiers");
	expect(incomePerMin({ slots: [] }, []) === 0, "incomePerMin: empty city gives 0");
	const recalled = recallFromSlot({ slots: slotsOf(["a", "b", "c"]) }, owned, "b", 0);
	expect(
		recalled !== undefined && recalled.city.slots.size() === 2 && recalled.city.slots[0].uid === "a" && recalled.city.slots[1].uid === "c",
		"recallFromSlot: removes the uid and keeps the order",
	);
	expect(recallFromSlot({ slots: slotsOf(["a"]) }, owned, "zz", 0) === undefined, "recallFromSlot: uid not in slots returns undefined");
	const cityFull: CitySave = { slots: slotsOf(["p1", "p2", "p3"]) };
	const upgrade = buyFourthSlot(3, 5000);
	expect(buyFourthSlot(3, 4999) === undefined && buyFourthSlot(4, 9000) === undefined, "fourth: insufficient or duplicate");
	expect(upgrade?.coins === 0 && upgrade.capacity === 4, "fourth: exact price");
	const four = assignToSlot(cityFull, owned, "p4", 3, 0, 4);
	expect(four?.city.slots.size() === 4 && settleCity(four.city, 60, owned).gold === 20, "fourth: income");
	expect(placeInSlot(cityFull, owned, "p4", 3, 0, 4)?.city.slots.size() === 4, "fourth: auto place");
	expect(assignToSlot(cityFull, owned, "p4", 4, 0, 4) === undefined, "fourth: no fifth");
	const swapped = assignToSlot(cityFull, owned, "p4", 1, 0);
	expect(
		swapped !== undefined &&
			swapped.city.slots.size() === 3 &&
			swapped.city.slots[0].uid === "p1" &&
			swapped.city.slots[1].uid === "p4" &&
			swapped.city.slots[2].uid === "p3",
		"assignToSlot: full city replaces the general in that slot",
	);
	const movedIn = assignToSlot(cityFull, owned, "p3", 0, 0);
	expect(
		movedIn !== undefined &&
			movedIn.city.slots.size() === 3 &&
			movedIn.city.slots[0].uid === "p3" &&
			movedIn.city.slots[1].uid === "p1" &&
			movedIn.city.slots[2].uid === "p2",
		"assignToSlot: a general already in the city is moved, nobody is kicked out",
	);
	const roomy = assignToSlot({ slots: slotsOf(["p1"]) }, owned, "p2", 0, 0);
	expect(
		roomy !== undefined && roomy.city.slots.size() === 2 && roomy.city.slots[0].uid === "p2" && roomy.city.slots[1].uid === "p1",
		"assignToSlot: a city with room inserts at the index",
	);
	expect(assignToSlot(cityFull, owned, "p4", 3, 0) === undefined, "assignToSlot: index 3 returns undefined");
	expect(assignToSlot(cityFull, owned, "p4", 1.5, 0) === undefined, "assignToSlot: fractional index returns undefined");
	expect(assignToSlot(cityFull, owned, "zz", 1, 0) === undefined, "assignToSlot: uid not in list returns undefined");
	const gapped = assignToSlot({ slots: [] }, owned, "p1", 2, 0);
	expect(
		gapped !== undefined && gapped.city.slots.size() === 1 && gapped.city.slots[0].uid === "p1",
		"assignToSlot: a card past the last filled one lands on the first empty card",
	);

	return fails;
}

/**
 * Income rules: 1 gold = 120 units, 10 units a second per normal general, settle on move/recall, the offline cap, a
 * backwards clock, no double payment. Returns one message per failed check (an empty array means all passed). Pure:
 * runs in Studio with require.
 */
export function selfTestIncome(): string[] {
	const fails: string[] = [];
	const expect = (ok: boolean, name: string): void => {
		if (!ok) fails.push(name);
	};
	const mk = (uid: string): OwnedGeneral => ({
		uid,
		instanceId: uid,
		charId: "guanyu",
		mutationId: "normal",
		bound: false,
		isStarter: false,
		gotAt: 0,
	});
	const list = [mk("g1"), mk("g2"), mk("g3"), mk("g4")];
	const zero = (uid: string): CitySlot => ({ uid, settledAt: 0, remainder: 0 });

	expect(
		UNITS_PER_SEC_NORMAL * 60 === UNITS_PER_GOLD * GOLD_PER_GENERAL_PER_MIN,
		"constants: a normal general makes GOLD_PER_GENERAL_PER_MIN gold a minute",
	);

	// Park 60s -> recall -> 60s out -> park again -> 60s later settle: 10 gold in total.
	const parked1 = assignToSlot({ slots: [] }, list, "g1", 0, 1000);
	expect(parked1 !== undefined && parked1.gold === 0, "income: parking an empty city gives 0 gold");
	const recalled = parked1 !== undefined ? recallFromSlot(parked1.city, list, "g1", 1060) : undefined;
	expect(
		recalled !== undefined && recalled.gold === 5 && recalled.city.slots.size() === 0,
		"income: 60s parked then recalled gives 5 gold and an empty city",
	);
	const parked2 = recalled !== undefined ? assignToSlot(recalled.city, list, "g1", 0, 1120) : undefined;
	expect(parked2 !== undefined && parked2.gold === 0, "income: 60s out of the city gives no gold");
	const settled2 = parked2 !== undefined ? settleCity(parked2.city, 1180, list) : undefined;
	expect(settled2 !== undefined && settled2.gold === 5, "income: parked again for 60s gives 5 more gold (total 10)");

	// Three generals offline for 9 hours: capped at 8 hours = 7200 gold.
	const three: CitySave = { slots: [zero("g1"), zero("g2"), zero("g3")] };
	const offline = settleCity(three, 9 * 3600, list);
	expect(offline.gold === 7200, "income: 3 generals offline 9 hours give 7200 gold (8 hour cap)");
	expect(
		offline.city.slots.every((s) => s.settledAt === 9 * 3600 && s.remainder === 0),
		"income: after the settle every slot is at now with remainder 0",
	);

	// Half gold kept: 30s = 300 units = 2 gold + 60 kept; then 6s = 60 + 60 = 120 units = 1 gold, remainder 0.
	const a = settleSlot(zero("g1"), 30, UNITS_PER_SEC_NORMAL);
	expect(a.gold === 2 && a.slot.remainder === 60, "income: 30s gives 2 gold and keeps 60 units");
	const b = settleSlot(a.slot, 36, UNITS_PER_SEC_NORMAL);
	expect(b.gold === 1 && b.slot.remainder === 0, "income: then 6s gives 1 more gold and remainder 0");

	// Version rate: a silver general makes 15 units a second, so 60s = 900 units = 7 gold and 60 units kept (7.5 gold);
	// a general missing from the list (or with an unknown mutation) earns as normal.
	const silverGeneral: OwnedGeneral = { ...mk("gg"), mutationId: "silver" };
	const silverSettle = settleCity({ slots: [zero("gg")] }, 60, [silverGeneral]);
	expect(silverSettle.gold === 7 && silverSettle.city.slots[0].remainder === 60, "income: a silver general 60s = 900 units = 7 gold and 60 kept");
	const oddSettle = settleCity({ slots: [zero("g1")] }, 60, [{ ...mk("g1"), mutationId: "unknown" }]);
	expect(oddSettle.gold === 5, "income: an unknown mutation earns as normal (5 gold in 60s)");

	// Clock went backwards: no gold, settledAt and remainder unchanged.
	const back = settleSlot({ uid: "g1", settledAt: 100, remainder: 50 }, 90, UNITS_PER_SEC_NORMAL);
	expect(
		back.gold === 0 && back.slot.settledAt === 100 && back.slot.remainder === 50,
		"income: a clock that went backwards gives no gold and keeps the slot",
	);

	// Same now twice: the second settle gives nothing.
	const once = settleCity({ slots: [zero("g1")] }, 600, list);
	expect(once.gold === 50, "income: 600s of one general is 50 gold");
	const twice = settleCity(once.city, 600, list);
	expect(twice.gold === 0, "income: a second settle at the same now gives 0 gold");

	// Swap into a full city: the general swapped out is settled first (its gold is paid), the newcomer starts at now.
	const full: CitySave = { slots: [zero("g1"), zero("g2"), zero("g3")] };
	const swapIn = assignToSlot(full, list, "g4", 0, 120);
	expect(swapIn !== undefined && swapIn.gold === 30, "income: 120s x 3 generals = 30 gold paid on a swap");
	expect(
		swapIn !== undefined &&
			swapIn.city.slots.size() === 3 &&
			swapIn.city.slots[0].uid === "g4" &&
			swapIn.city.slots[0].settledAt === 120,
		"income: the swapped-in general starts at now",
	);
	expect(swapIn !== undefined && !swapIn.city.slots.some((s) => s.uid === "g1"), "income: the general swapped out is no longer in the city");

	// Recalling a uid that is not in the city pays nothing.
	expect(recallFromSlot(full, list, "nope", 500) === undefined, "income: recalling a uid not in the city returns undefined");

	return fails;
}
