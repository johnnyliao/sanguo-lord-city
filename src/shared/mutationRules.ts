// Mutations (異變) of owned generals: five versions (normal, gold, thunder, holy, demon), each with its own income rate, stand
// size and name badge. A recruit rolls a version. A duplicate of a version the lord already owns counts toward the 變異條
// (bar) of that general, and a full bar upgrades the lord's lowest copy one step; a duplicate of a holy or higher copy gives
// a fragment instead. Pure: nothing here reads the clock or Roblox services. The server draws the roll
// (Random.new():NextInteger(1, 10000)) and passes it in. Functions never mutate their inputs.
import type { OwnedGeneral } from "shared/city";

export type Rarity = "common" | "rare" | "legendary";

/** One version. badge is the name badge colour (RGB 0..255); undefined for the normal version (no badge). */
export interface MutationDef {
	id: string;
	name: string;
	/** Income units a second (city.ts UNITS_PER_GOLD units make 1 gold). */
	unitsPerSec: number;
	/** Stand and escort model size (Model:ScaleTo). */
	scale: number;
	badge: [number, number, number] | undefined;
}

/** The versions, lowest first. */
export const MUTATIONS: MutationDef[] = [
	{ id: "normal", name: "一般", unitsPerSec: 10, scale: 1.0, badge: undefined },
	{ id: "gold", name: "黃金", unitsPerSec: 15, scale: 1.04, badge: [255, 200, 60] },
	{ id: "thunder", name: "雷霆", unitsPerSec: 20, scale: 1.08, badge: [120, 200, 255] },
	{ id: "holy", name: "神聖", unitsPerSec: 30, scale: 1.12, badge: [255, 255, 220] },
	{ id: "demon", name: "魔化", unitsPerSec: 50, scale: 1.18, badge: [200, 40, 40] },
];

/** Index of holy in MUTATIONS: a copy this version or higher is never upgraded by bars. */
const HOLY_INDEX = 3;

/** Bars that upgrade a copy one step (normal to gold, gold to thunder, thunder to holy), by rarity. */
const BAR_THRESHOLDS: Record<Rarity, number[]> = {
	common: [10, 20, 40],
	rare: [5, 10, 20],
	legendary: [3, 5, 10],
};

/** Rarity by charId. Every current general is common; a rarer one is added here. */
const RARITY_OF: Record<string, Rarity | undefined> = {};

/** What a recruit did to the lord's generals and counters. */
export type RecruitResult =
	| { kind: "new"; uid: string; mutationId: string }
	| { kind: "full" }
	| { kind: "bar"; value: number; threshold: number }
	| { kind: "upgraded"; uid: string; from: string; to: string }
	| { kind: "fragment"; count: number };

export interface RecruitOutcome {
	generals: OwnedGeneral[];
	bars: Record<string, number>;
	fragments: Record<string, number>;
	result: RecruitResult;
}

/** Index of a version in MUTATIONS. An unknown id counts as normal (0). */
export function versionIndex(mutationId: string): number {
	for (let i = 0; i < MUTATIONS.size(); i++) {
		if (MUTATIONS[i].id === mutationId) return i;
	}
	return 0;
}

// Cosmetic preview only. Keep the existing roll table, bar indices and saved versions intact.
const SILVER: MutationDef = { id: "silver", name: "白銀", unitsPerSec: MUTATIONS[0].unitsPerSec, scale: 1.05, badge: [210, 224, 238] };

/** The version of an id (an unknown id is normal). */
export function mutationDef(mutationId: string): MutationDef {
	return mutationId === "silver" ? SILVER : MUTATIONS[versionIndex(mutationId)];
}

/** Income units a second of a general of this version. */
export function incomeUnitsPerSec(mutationId: string): number {
	return mutationDef(mutationId).unitsPerSec;
}

/** Rarity of a general (common unless listed in RARITY_OF). */
export function rarityOf(charId: string): Rarity {
	return RARITY_OF[charId] ?? "common";
}

/** Bars that upgrade a copy of this version one step, by rarity. undefined from holy up (bars never upgrade those). */
export function upgradeThreshold(rarity: Rarity, mutationId: string): number | undefined {
	const i = versionIndex(mutationId);
	if (i >= HOLY_INDEX) return undefined;
	return BAR_THRESHOLDS[rarity][i];
}

/** The server's roll: n is an integer 1..10000. */
export function rollMutation(n: number): string {
	if (n <= 8500) return "normal";
	if (n <= 9500) return "gold";
	if (n <= 9900) return "thunder";
	if (n <= 9990) return "holy";
	return "demon";
}

/**
 * The lowest-version copy of a charId (owned is not empty): a copy that is not being carried first, then the oldest
 * (smallest gotAt), so the choice does not depend on list order.
 */
function lowestCopy(owned: OwnedGeneral[], isCarried: (uid: string) => boolean): OwnedGeneral {
	let low = versionIndex(owned[0].mutationId);
	for (const g of owned) low = math.min(low, versionIndex(g.mutationId));
	const lowest = owned.filter((g) => versionIndex(g.mutationId) === low);
	const free = lowest.filter((g) => !isCarried(g.uid));
	const pool = free.size() > 0 ? free : lowest;
	let best = pool[0];
	for (const g of pool) {
		if (g.gotAt < best.gotAt) best = g;
	}
	return best;
}

/**
 * Applies one recruit of charId rolled as rolledMutation (uid is the id for a new general).
 * - A copy of the same version already owned: no new general. The lowest copy of charId takes the progress. If it is holy
 *   or higher, the recruit is a fragment. Otherwise bars[charId] goes up by one; at the threshold of that copy's version
 *   the copy is upgraded one step and the bar resets to 0. Bars belong to charId, not to a general.
 * - Otherwise a new general with rolledMutation is added, unless there are already cap generals (full).
 * Inputs are not changed. cap is MAX_GENERALS (city.ts) from the caller.
 */
export function applyRecruit(
	generals: OwnedGeneral[],
	bars: Record<string, number>,
	fragments: Record<string, number>,
	charId: string,
	rolledMutation: string,
	uid: string,
	now: number,
	rarity: Rarity,
	cap: number,
	isCarried: (uid: string) => boolean,
): RecruitOutcome {
	const owned = generals.filter((g) => g.charId === charId);
	if (owned.some((g) => g.mutationId === rolledMutation)) {
		const low = lowestCopy(owned, isCarried);
		const lowIndex = versionIndex(low.mutationId);
		if (lowIndex >= HOLY_INDEX) {
			const count = (fragments[charId] ?? 0) + 1;
			return { generals, bars, fragments: { ...fragments, [charId]: count }, result: { kind: "fragment", count } };
		}
		const threshold = BAR_THRESHOLDS[rarity][lowIndex];
		const value = (bars[charId] ?? 0) + 1;
		if (value < threshold) {
			return { generals, bars: { ...bars, [charId]: value }, fragments, result: { kind: "bar", value, threshold } };
		}
		const to = MUTATIONS[lowIndex + 1].id;
		return {
			generals: generals.map((g) => (g.uid === low.uid ? { ...g, mutationId: to } : g)),
			bars: { ...bars, [charId]: 0 },
			fragments,
			result: { kind: "upgraded", uid: low.uid, from: MUTATIONS[lowIndex].id, to },
		};
	}
	if (generals.size() >= cap) return { generals, bars, fragments, result: { kind: "full" } };
	const general: OwnedGeneral = {
		uid,
		instanceId: uid,
		charId,
		mutationId: rolledMutation,
		bound: false,
		isStarter: false,
		gotAt: now,
	};
	return {
		generals: [...generals, general],
		bars,
		fragments,
		result: { kind: "new", uid, mutationId: rolledMutation },
	};
}

/**
 * Runs the mutation checks: roll bounds, versions, bar increments, the upgrade at the threshold (reset to 0), the lowest
 * copy and the carried one passed over, fragments, a new general for another version, full storage, rarity thresholds and
 * that the inputs are not changed. Returns one message per failed check (an empty array means all passed). Pure.
 */
export function selfTestMutation(): string[] {
	const fails: string[] = [];
	const expect = (ok: boolean, name: string): void => {
		if (!ok) fails.push(name);
	};
	const never = (_uid: string): boolean => false;
	const mk = (uid: string, mutationId: string, gotAt: number): OwnedGeneral => ({
		uid,
		instanceId: uid,
		charId: "zhaoyun",
		mutationId,
		bound: false,
		isStarter: false,
		gotAt,
	});

	// Roll bounds
	const bounds: [number, string][] = [
		[1, "normal"],
		[8500, "normal"],
		[8501, "gold"],
		[9500, "gold"],
		[9501, "thunder"],
		[9900, "thunder"],
		[9901, "holy"],
		[9990, "holy"],
		[9991, "demon"],
		[10000, "demon"],
	];
	for (const [n, id] of bounds) {
		expect(rollMutation(n) === id, `roll: ${n} gives ${id}`);
	}

	// Versions and rarity
	expect(MUTATIONS.size() === 5 && MUTATIONS[1].id === "gold" && MUTATIONS[4].id === "demon", "versions: five versions in order");
	expect(
		incomeUnitsPerSec("normal") === 10 && incomeUnitsPerSec("gold") === 15 && incomeUnitsPerSec("holy") === 30 && incomeUnitsPerSec("demon") === 50,
		"versions: income units a second are 10/15/20/30/50",
	);
	expect(incomeUnitsPerSec("nope") === 10, "versions: an unknown id earns as normal");
	expect(MUTATIONS[3].scale === 1.12 && MUTATIONS[4].scale === 1.18, "versions: scales are 1.00/1.04/1.08/1.12/1.18");
	expect(MUTATIONS[0].badge === undefined && MUTATIONS[1].badge !== undefined, "versions: only non-normal versions have a badge");
	expect(rarityOf("zhaoyun") === "common", "rarity: a general without an entry is common");
	expect(
		upgradeThreshold("common", "normal") === 10 &&
			upgradeThreshold("common", "gold") === 20 &&
			upgradeThreshold("common", "thunder") === 40 &&
			upgradeThreshold("rare", "normal") === 5 &&
			upgradeThreshold("legendary", "thunder") === 10,
		"thresholds: common 10/20/40, rare 5/10/20, legendary 3/5/10",
	);
	expect(upgradeThreshold("common", "holy") === undefined, "thresholds: holy has no bar threshold");

	// Bar increment: a duplicate adds no general and counts one bar
	const owned = [mk("a", "normal", 1)];
	const inputBars: Record<string, number> = {};
	const b1 = applyRecruit(owned, inputBars, {}, "zhaoyun", "normal", "x1", 50, "common", 30, never);
	expect(b1.result.kind === "bar" && b1.result.value === 1 && b1.result.threshold === 10, "bar: first duplicate gives bar 1/10");
	expect(b1.generals.size() === 1 && b1.bars["zhaoyun"] === 1, "bar: a duplicate adds no general and counts one bar");
	expect(inputBars["zhaoyun"] === undefined && owned.size() === 1 && owned[0].mutationId === "normal", "bar: the inputs are not changed");

	// Upgrade at the threshold resets the bar
	const at10 = applyRecruit(owned, { zhaoyun: 9 }, {}, "zhaoyun", "normal", "x2", 50, "common", 30, never);
	expect(
		at10.result.kind === "upgraded" && at10.bars["zhaoyun"] === 0 && at10.generals.size() === 1 && at10.generals[0].mutationId === "gold",
		"upgrade: the 10th bar upgrades the copy to gold and resets the bar to 0",
	);

	// Upgrade picks the lowest copy (oldest of the lowest), and passes over a carried one
	const mixed = [mk("gold1", "gold", 1), mk("norm1", "normal", 5), mk("norm2", "normal", 3)];
	const pick = applyRecruit(mixed, { zhaoyun: 9 }, {}, "zhaoyun", "gold", "x3", 50, "common", 30, never);
	expect(
		pick.result.kind === "upgraded" && pick.result.uid === "norm2" && pick.result.from === "normal" && pick.result.to === "gold",
		"upgrade: the lowest copy is upgraded, the oldest one when tied",
	);
	expect(
		pick.generals.some((g) => g.uid === "gold1" && g.mutationId === "gold") && pick.generals.some((g) => g.uid === "norm1" && g.mutationId === "normal"),
		"upgrade: the other copies are unchanged",
	);
	const passed = applyRecruit(mixed, { zhaoyun: 9 }, {}, "zhaoyun", "gold", "x4", 50, "common", 30, (uid) => uid === "norm2");
	expect(passed.result.kind === "upgraded" && passed.result.uid === "norm1", "upgrade: a carried copy is passed over when a free one is as low");

	// Rarity: a rare general needs 5 bars
	const rare = applyRecruit(owned, { zhaoyun: 4 }, {}, "zhaoyun", "normal", "x5", 50, "rare", 30, never);
	expect(rare.result.kind === "upgraded", "rarity: a rare general upgrades on the 5th bar");
	const commonFour = applyRecruit(owned, { zhaoyun: 4 }, {}, "zhaoyun", "normal", "x6", 50, "common", 30, never);
	expect(commonFour.result.kind === "bar" && commonFour.result.threshold === 10, "rarity: a common general still needs 10 bars");

	// Holy or higher copy: a duplicate is a fragment
	const holy = applyRecruit([mk("h1", "holy", 1)], {}, {}, "zhaoyun", "holy", "x7", 50, "common", 30, never);
	expect(
		holy.result.kind === "fragment" && holy.result.count === 1 && holy.fragments["zhaoyun"] === 1 && holy.generals.size() === 1,
		"fragment: a holy duplicate gives a fragment and no new general",
	);
	expect(holy.bars["zhaoyun"] === undefined, "fragment: a fragment does not count a bar");
	const again = applyRecruit([mk("h1", "holy", 1)], {}, holy.fragments, "zhaoyun", "holy", "x8", 50, "common", 30, never);
	expect(again.result.kind === "fragment" && again.result.count === 2, "fragment: fragments add up per charId");

	// Another version is a new general (bars untouched)
	const other = applyRecruit(owned, {}, {}, "zhaoyun", "gold", "x9", 77, "common", 30, never);
	expect(
		other.result.kind === "new" &&
			other.generals.size() === 2 &&
			other.generals[1].uid === "x9" &&
			other.generals[1].mutationId === "gold" &&
			other.generals[1].gotAt === 77 &&
			other.generals[1].bound === false,
		"new: a different version is a new general",
	);
	expect(other.bars["zhaoyun"] === undefined, "new: a new general does not touch the bars");

	// Full storage
	const full = applyRecruit([mk("a", "normal", 1), mk("b", "normal", 2)], {}, {}, "guanyu", "gold", "x10", 0, "common", 2, never);
	expect(
		full.result.kind === "full" && full.generals.size() === 2 && full.bars["guanyu"] === undefined,
		"full: at the cap a new general gives full and changes nothing",
	);

	return fails;
}
