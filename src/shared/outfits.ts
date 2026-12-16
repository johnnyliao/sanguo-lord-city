// Outfits (套裝): a data table of the premium outfits, how each one is unlocked (a quest of steps, or a token count),
// the token rewards, and the save shape with its sanitizer. Pure data and helpers, shared by the server (profile load)
// and later the client (outfit page).

import type { LordWeapon } from "shared/net";

export type OutfitId = "inferno" | "lightning" | "gale";

export const OUTFIT_IDS: OutfitId[] = ["inferno", "lightning", "gale"];

export function parseOutfitId(v: unknown): OutfitId | undefined {
	if (v === "inferno" || v === "lightning" || v === "gale") return v;
	return undefined;
}

export type QuestStat = "wins" | "specials" | "goalsInMatch" | "clearedStage" | "level";

export interface QuestStep {
	stat: QuestStat;
	need: number;
	/** Traditional Chinese text shown to the player. */
	label: string;
}

export interface OutfitDef {
	id: OutfitId;
	name: string;
	unlock: { kind: "quest"; steps: QuestStep[] } | { kind: "tokens"; tokenName: string; need: number };
	/** Roblox Game Pass that also grants the outfit; 0 = not on sale yet (no buy button). */
	gamePassId: number;
	/** Price shown on the buy button (must match the Game Pass price on Roblox). */
	priceRobux: number;
}

export const OUTFITS: Record<OutfitId, OutfitDef> = {
	inferno: {
		id: "inferno",
		name: "烈火將軍",
		unlock: {
			kind: "quest",
			steps: [
				{ stat: "wins", need: 3, label: "贏得 3 場比賽" },
				{ stat: "specials", need: 10, label: "施放大招 10 次" },
				{ stat: "goalsInMatch", need: 2, label: "單場比賽主公進 2 球" },
				{ stat: "clearedStage", need: 8, label: "打通第一章" },
				{ stat: "level", need: 10, label: "主公升到 10 級" },
			],
		},
		gamePassId: 0,
		priceRobux: 120,
	},
	lightning: {
		id: "lightning",
		name: "閃電將軍",
		unlock: { kind: "tokens", tokenName: "雷紋令", need: 60 },
		gamePassId: 0,
		priceRobux: 80,
	},
	gale: {
		id: "gale",
		name: "虎風將軍",
		unlock: { kind: "tokens", tokenName: "虎風令", need: 60 },
		gamePassId: 0,
		priceRobux: 80,
	},
};

/** Weapon (normal attack) and special that come with each outfit. */
export const OUTFIT_GEAR: Record<OutfitId, { weapon: LordWeapon; special: "whirl" | "dragonspear" | "featherfan" }> = {
	inferno: { weapon: "sword", special: "whirl" },
	lightning: { weapon: "spear", special: "dragonspear" },
	gale: { weapon: "fan", special: "featherfan" },
};

/** Tokens earned per match (win / loss), and per goal scored by the lord (capped per match). */
export const TOKEN_WIN = 3;
export const TOKEN_LOSS = 1;
export const TOKEN_PER_GOAL = 1;
export const TOKEN_GOAL_CAP = 2;

/** Save data of outfits. quest: progress through each quest-unlocked outfit; tokens: count of each token-unlocked outfit. */
export interface OutfitsSave {
	owned: OutfitId[];
	wear?: OutfitId;
	quest: Partial<Record<OutfitId, { step: number; count: number }>>;
	tokens: Partial<Record<OutfitId, number>>;
}

export function defaultOutfitsSave(): OutfitsSave {
	return { owned: [], quest: {}, tokens: {} };
}

/** Returns v when it is a non-negative whole number, else undefined. */
function wholeNumber(v: unknown): number | undefined {
	if (typeIs(v, "number") && v === v && v >= 0 && v < math.huge && math.floor(v) === v) return v;
	return undefined;
}

/**
 * Keeps only what the save can hold: known outfit ids (owned deduped), wear only when owned, quest progress only for
 * quest outfits (step clamped to 0..number of steps), tokens only for token outfits. Unknown keys are dropped.
 * Never throws; a non-table input gives the default.
 */
export function sanitizeOutfits(raw: unknown): OutfitsSave {
	const out = defaultOutfitsSave();
	if (!typeIs(raw, "table")) return out;
	const r = raw as { [key: string]: unknown };
	if (typeIs(r.owned, "table")) {
		for (const x of r.owned as unknown[]) {
			const id = parseOutfitId(x);
			if (id !== undefined && !out.owned.includes(id)) out.owned.push(id);
		}
	}
	const wear = parseOutfitId(r.wear);
	if (wear !== undefined && out.owned.includes(wear)) out.wear = wear;
	const quest = typeIs(r.quest, "table") ? (r.quest as { [key: string]: unknown }) : {};
	const tokens = typeIs(r.tokens, "table") ? (r.tokens as { [key: string]: unknown }) : {};
	for (const id of OUTFIT_IDS) {
		const unlock = OUTFITS[id].unlock;
		if (unlock.kind === "quest") {
			const q = quest[id];
			if (typeIs(q, "table")) {
				const e = q as { [key: string]: unknown };
				const maxStep = unlock.steps.size();
				out.quest[id] = {
					step: math.min(wholeNumber(e.step) ?? 0, maxStep),
					count: wholeNumber(e.count) ?? 0,
				};
			}
		} else {
			const n = wholeNumber(tokens[id]);
			if (n !== undefined) out.tokens[id] = n;
		}
	}
	return out;
}

/** One finished story match, as seen by the outfit progress: the result, the lord's goals and specials in it, his level, and the cleared-stage check. */
export interface MatchProgressInput {
	won: boolean;
	goals: number;
	specials: number;
	level: number;
	hasCleared: (stageId: number) => boolean;
}

/**
 * Advances every outfit the player does not own yet by one finished match. Mutates save. Returns the outfits unlocked by
 * this match and the Traditional Chinese progress lines to show on the result screen.
 */
export function applyMatchProgress(save: OutfitsSave, m: MatchProgressInput): { unlocked: OutfitId[]; lines: string[] } {
	const unlocked: OutfitId[] = [];
	const lines: string[] = [];
	for (const id of OUTFIT_IDS) {
		if (save.owned.includes(id)) continue;
		const def = OUTFITS[id];
		const unlock = def.unlock;
		if (unlock.kind === "quest") {
			const steps = unlock.steps;
			const entry = save.quest[id] ?? { step: 0, count: 0 };
			let step = entry.step;
			let count = entry.count;
			while (step < steps.size()) {
				const st = steps[step];
				let done = false;
				if (st.stat === "wins") {
					count += m.won ? 1 : 0;
					done = count >= st.need;
				} else if (st.stat === "specials") {
					count += m.specials;
					done = count >= st.need;
				} else if (st.stat === "goalsInMatch") {
					done = m.goals >= st.need;
				} else if (st.stat === "clearedStage") {
					done = m.hasCleared(st.need);
				} else {
					done = m.level >= st.need;
				}
				if (!done) break;
				step++;
				count = 0;
			}
			save.quest[id] = { step, count };
			if (step >= steps.size()) {
				save.owned.push(id);
				unlocked.push(id);
				lines.push(`解鎖套裝：${def.name}！`);
			} else {
				const st = steps[step];
				const progress = st.stat === "wins" || st.stat === "specials" ? `（${count}/${st.need}）` : "";
				lines.push(`${def.name}試煉 第${step + 1}/${steps.size()}關：${st.label}${progress}`);
			}
		} else {
			const gain = (m.won ? TOKEN_WIN : TOKEN_LOSS) + math.min(m.goals, TOKEN_GOAL_CAP) * TOKEN_PER_GOAL;
			const tokens = math.min((save.tokens[id] ?? 0) + gain, unlock.need);
			save.tokens[id] = tokens;
			lines.push(`${unlock.tokenName} +${gain}（${tokens}/${unlock.need}）`);
			if (tokens >= unlock.need) {
				save.owned.push(id);
				unlocked.push(id);
				lines.push(`解鎖套裝：${def.name}！`);
			}
		}
	}
	return { unlocked, lines };
}
