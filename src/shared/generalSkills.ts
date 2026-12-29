export const SKILLS = [
	{ id: "fierce", name: "蓄力斬擊三連", task: "擊敗野外武將", goal: 5 },
	{ id: "flying", name: "飛刃連斬", task: "偷回其他玩家的武將", goal: 3 },
	{ id: "fan", name: "劍氣縱橫", task: "副本通關獲得 A 或 S", goal: 5 },
] as const;
export type GeneralSkill = typeof SKILLS[number]["id"];
export type SkillQuests = Record<GeneralSkill, { count: number; claimed: boolean }>;

export function isGeneralSkill(v: unknown): v is GeneralSkill {
	return v === "fierce" || v === "flying" || v === "fan";
}

export function readSkillQuests(raw?: unknown): SkillQuests {
	const quests = {} as SkillQuests;
	for (const def of SKILLS) {
		const item = typeIs(raw, "table") ? (raw as Partial<SkillQuests>)[def.id] : undefined;
		const value = typeIs(item, "table") ? item.count : undefined;
		const count = typeIs(value, "number") && value >= 0 ? math.min(def.goal, math.floor(value)) : 0;
		quests[def.id] = { count, claimed: count === def.goal && item?.claimed === true };
	}
	return quests;
}

export function advanceSkill(quests: SkillQuests, id: GeneralSkill) {
	const def = SKILLS.find(s => s.id === id)!;
	if (quests[id].count < def.goal) quests[id].count++;
}

export function claimSkill(quests: SkillQuests, id: GeneralSkill) {
	const def = SKILLS.find(s => s.id === id)!;
	if (quests[id].count !== def.goal || quests[id].claimed) return false;
	quests[id].claimed = true;
	return true;
}
