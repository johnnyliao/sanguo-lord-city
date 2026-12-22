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
	{ id: "silver", name: "白銀", unitsPerSec: 15, scale: 1.04, badge: [210, 224, 238] },
	{ id: "gold", name: "黃金", unitsPerSec: 20, scale: 1.08, badge: [255, 200, 60] },
	{ id: "thunder", name: "雷霆", unitsPerSec: 30, scale: 1.12, badge: [120, 200, 255] },
	{ id: "demon", name: "魔化", unitsPerSec: 50, scale: 1.18, badge: [200, 40, 40] },
];

/** Rarity by charId. Every current general is common; a rarer one is added here. */
const RARITY_OF: Record<string, Rarity | undefined> = {};

/** Index of a version in MUTATIONS. An unknown id counts as normal (0). */
export function versionIndex(mutationId: string): number {
	for (let i = 0; i < MUTATIONS.size(); i++) {
		if (MUTATIONS[i].id === mutationId) return i;
	}
	return 0;
}

/** The version of an id (an unknown id is normal). */
export function mutationDef(mutationId: string): MutationDef {
	return MUTATIONS[versionIndex(mutationId)];
}

/** Income units a second of a general of this version. */
export function incomeUnitsPerSec(mutationId: string): number {
	return mutationDef(mutationId).unitsPerSec;
}

/** Rarity of a general (common unless listed in RARITY_OF). */
export function rarityOf(charId: string): Rarity {
	return RARITY_OF[charId] ?? "common";
}

// Rates are ten-thousandths in MUTATIONS order. The event preserves the silver and demon rolls.
export const STORM_SECONDS = 180;
export function mutationRates(storm: boolean) {
	return storm ? [7700, 1000, 90, 1200, 10] : [8500, 1000, 400, 90, 10];
}
export function rollMutation(n: number, storm = false): string {
	const weights = mutationRates(storm);
	for (let i = 0; i < weights.size(); i++) {
		n -= weights[i];
		if (n <= 0) return MUTATIONS[i].id;
	}
	return "demon";
}
export function selfTestMutation(): string[] {
	const failures = new Array<string>();
	for (const storm of [false, true]) {
		const counts = [0, 0, 0, 0, 0];
		for (let i = 1; i <= 10000; i++) counts[versionIndex(rollMutation(i, storm))]++;
		const expected = storm ? "7700,1000,90,1200,10" : "8500,1000,400,90,10";
		if (counts.join(",") !== expected) failures.push(counts.join(","));
	}
	return failures;
}
