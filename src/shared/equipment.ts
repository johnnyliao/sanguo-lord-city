// Equipment (裝備): 9 gear sets x 4 tiers = 36 collectible looks (one body + one weapon each), the tier info, the stage
// drop tables, and the save shape with its sanitizer. Pure data and helpers; nothing calls it yet.

import type { LordWeapon } from "shared/net";
import { getStages, LAST_STAGE_ID } from "shared/story";

export type GearTier = 1 | 2 | 3 | 4;

export const GEAR_TIERS: GearTier[] = [1, 2, 3, 4];

export interface GearTierInfo {
	/** Traditional Chinese tier name shown to the player. */
	name: string;
	color: Color3;
	/** Whether the tier gets the extra effect (fx) on its look. */
	hasFx: boolean;
}

export const TIER_INFO: Record<GearTier, GearTierInfo> = {
	1: { name: "初階", color: Color3.fromRGB(240, 240, 240), hasFx: false },
	2: { name: "中階", color: Color3.fromRGB(64, 140, 255), hasFx: false },
	3: { name: "高階", color: Color3.fromRGB(255, 196, 48), hasFx: true },
	4: { name: "傳說", color: Color3.fromRGB(255, 56, 56), hasFx: true },
};

export type GearSetId =
	| "tortoise"
	| "wolf"
	| "bloodmoon"
	| "phoenix"
	| "scale"
	| "cavalry"
	| "crane"
	| "star"
	| "bamboo";

export interface GearSetDef {
	id: GearSetId;
	/** Traditional Chinese set name. */
	name: string;
	/** The weapon kind of every item in this set. */
	weapon: LordWeapon;
}

export const GEAR_SETS: GearSetDef[] = [
	{ id: "tortoise", name: "玄武", weapon: "sword" },
	{ id: "wolf", name: "蒼狼", weapon: "sword" },
	{ id: "bloodmoon", name: "血月", weapon: "sword" },
	{ id: "phoenix", name: "白鳳", weapon: "spear" },
	{ id: "scale", name: "龍鱗", weapon: "spear" },
	{ id: "cavalry", name: "鐵騎", weapon: "spear" },
	{ id: "crane", name: "鶴羽", weapon: "fan" },
	{ id: "star", name: "星宿", weapon: "fan" },
	{ id: "bamboo", name: "墨竹", weapon: "fan" },
];

export interface GearDef {
	/** `${setId}_${tier}`, e.g. "tortoise_4". */
	id: string;
	setId: GearSetId;
	tier: GearTier;
	weapon: LordWeapon;
	/** Traditional Chinese display name, e.g. "玄武・傳說". */
	name: string;
	bodyAsset: string;
	weaponAsset: string;
}

/** Every item: the sets in GEAR_SETS order, each with tiers 1..4. */
export const GEAR: GearDef[] = [];
const GEAR_BY_ID: { [id: string]: GearDef | undefined } = {};
for (const set of GEAR_SETS) {
	for (const tier of GEAR_TIERS) {
		const id = `${set.id}_${tier}`;
		const def: GearDef = {
			id,
			setId: set.id,
			tier,
			weapon: set.weapon,
			name: `${set.name}・${TIER_INFO[tier].name}`,
			bodyAsset: `${id}_body`,
			weaponAsset: `${id}_weapon`,
		};
		GEAR.push(def);
		GEAR_BY_ID[id] = def;
	}
}

/** Returns the item with this id, or undefined when there is no such item. */
export function gearById(id: string): GearDef | undefined {
	return GEAR_BY_ID[id];
}

/** Returns v when it is the id of a known item, else undefined. */
export function parseGearId(v: unknown): string | undefined {
	if (typeIs(v, "string") && GEAR_BY_ID[v] !== undefined) return v;
	return undefined;
}

/** Tier weights in percent, index 0 = tier 1 .. index 3 = tier 4. Each row sums to 100. */
export type TierWeights = [number, number, number, number];

/** Chance that a win on a normal stage drops one item. */
export const DROP_CHANCE = 0.35;
/** Chance that a win on the last stage of a chapter drops one item. */
export const DROP_CHANCE_CHAPTER_END = 1;

/** Tier weights for each quarter of the stage list (quarter 1 = earliest stages). */
export const QUARTER_WEIGHTS: TierWeights[] = [
	[85, 15, 0, 0],
	[50, 42, 8, 0],
	[20, 50, 27, 3],
	[5, 40, 45, 10],
];

// Stage order comes from getStages(); the order does not depend on the country or starter, so any valid pair works.
const STAGES = getStages("shu", "guanyu");
const STAGE_COUNT = STAGES.size();

export interface StageDrop {
	chance: number;
	weights: TierWeights;
}

const STAGE_DROPS: { stageId: number; drop: StageDrop }[] = [];
for (let i = 0; i < STAGE_COUNT; i++) {
	const stage = STAGES[i];
	if (stage.id === 0) continue; // the tutorial drops nothing
	// i is 0-based; the quarter is floor((order - 1) * 4 / count) with order = i + 1, so quarters are 0..3.
	const quarter = math.floor((i * 4) / STAGE_COUNT);
	const chance = stage.id === LAST_STAGE_ID ? DROP_CHANCE_CHAPTER_END : DROP_CHANCE;
	STAGE_DROPS.push({ stageId: stage.id, drop: { chance, weights: QUARTER_WEIGHTS[quarter] } });
}

/** Drop chance and tier weights of a stage, or undefined for an unknown stage id. */
export function stageDropInfo(stageId: number): StageDrop | undefined {
	for (const entry of STAGE_DROPS) {
		if (entry.stageId === stageId) return { chance: entry.drop.chance, weights: entry.drop.weights };
	}
	return undefined;
}

/**
 * Rolls one drop for a win on a stage. rand returns a number in [0, 1) and is injected. Order of the rolls: the chance,
 * then the tier by weight, then a uniform pick among the items of that tier the player does not own. Returns undefined
 * when there is no drop or when every item the stage can drop is already owned.
 */
export function rollDrop(stageId: number, owned: string[], rand: () => number): GearDef | undefined {
	const info = stageDropInfo(stageId);
	if (info === undefined) return undefined;
	if (rand() >= info.chance) return undefined;

	const roll = rand() * 100;
	let tier: GearTier = 4;
	let acc = 0;
	for (const t of GEAR_TIERS) {
		acc += info.weights[t - 1];
		if (roll < acc) {
			tier = t;
			break;
		}
	}

	// A fully owned tier falls back to the other tiers this stage can drop, highest first.
	let pool = GEAR.filter((g) => g.tier === tier && !owned.includes(g.id));
	for (let t = 4; t >= 1 && pool.size() === 0; t--) {
		if (info.weights[t - 1] > 0) pool = GEAR.filter((g) => g.tier === t && !owned.includes(g.id));
	}
	if (pool.size() === 0) return undefined;
	const idx = math.min(math.floor(rand() * pool.size()), pool.size() - 1);
	return pool[idx];
}

/** The slots a collectible gear piece can go in: five cosmetic slots (same names as the cosmetic parts) plus the weapon. */
export type GearPieceSlot = "helmet" | "shoulder" | "chest" | "cape" | "back" | "weapon";

export const GEAR_PIECE_SLOTS: GearPieceSlot[] = ["helmet", "shoulder", "chest", "cape", "back", "weapon"];

/** Worn gear pieces per slot; the value is a gear id. The weapon slot only changes the weapon's look. */
export type GearPieces = Partial<Record<GearPieceSlot, string>>;

/** Returns v when it is one of the gear piece slots, else undefined. */
export function parseGearPieceSlot(v: unknown): GearPieceSlot | undefined {
	for (const slot of GEAR_PIECE_SLOTS) {
		if (v === slot) return slot;
	}
	return undefined;
}

/** Every slot wears the same gear item (the whole-item wear). */
export function allPieces(gearId: string): GearPieces {
	const out: GearPieces = {};
	for (const slot of GEAR_PIECE_SLOTS) {
		out[slot] = gearId;
	}
	return out;
}

/** Save data of equipment: owned item ids, and the worn pieces per slot (not required to be owned; the match checks). */
export interface GearSave {
	owned: string[];
	pieces?: GearPieces;
}

export function emptyGear(): GearSave {
	return { owned: [], pieces: {} };
}

/**
 * Keeps only what the save can hold: known item ids (owned deduped), known piece slots with known gear ids. A legacy
 * save with only the old whole-item wear gets that item on every slot. Unknown keys are dropped.
 * Never throws; a non-table input gives the empty save.
 */
export function sanitizeGear(v: unknown): GearSave {
	const out = emptyGear();
	if (!typeIs(v, "table")) return out;
	const r = v as { [key: string]: unknown };
	if (typeIs(r.owned, "table")) {
		for (const x of r.owned as unknown[]) {
			const id = parseGearId(x);
			if (id !== undefined && !out.owned.includes(id)) out.owned.push(id);
		}
	}
	const pieces: GearPieces = {};
	let count = 0;
	if (typeIs(r.pieces, "table")) {
		const pk = r.pieces as { [key: string]: unknown };
		for (const slot of GEAR_PIECE_SLOTS) {
			const id = parseGearId(pk[slot]);
			if (id !== undefined) {
				pieces[slot] = id;
				count++;
			}
		}
	}
	const legacy = parseGearId(r.wear);
	if (count === 0 && legacy !== undefined) {
		out.pieces = allPieces(legacy);
	} else {
		out.pieces = pieces;
	}
	return out;
}
