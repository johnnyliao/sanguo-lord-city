// Lord ranks (R3b-1, 主公階級): the lord's level maps to one of 11 ranks. A rank sets the lord's gear look (client
// rankGear.ts), the title over the head and the camp label. Also the lord's xp curve (xpToNext). Pure data and helpers,
// shared by the server (level-up loop, rank-up result) and the client (xp bars, title, gear).

export type HeadwearKind = "cloth" | "leather" | "iron" | "plume" | "phoenix" | "dragon";
export type MetalKind = "cloth" | "leather" | "iron" | "silver" | "gold";
export type CapeKind = "none" | "short" | "long" | "gold" | "dragon";

export interface RankDef {
	tier: number;
	minLevel: number;
	name: string;
	headwear: HeadwearKind;
	/** Metal parts (helmet, shoulder guards, chest plate). */
	metal: MetalKind;
	cape: CapeKind;
	/** Number of back flag poles. */
	backFlags: 0 | 1 | 2 | 4;
	/** Gold light and sparkles around the lord. */
	glow: boolean;
}

export const LORD_MAX_LEVEL = 30;
export const LORD_XP = { normal: 20, elite: 40, general: 80 };

export function addLordXp(p: { lordLevel: number; lordXp: number }, amount: number): boolean {
	const before = p.lordLevel;
	p.lordXp += amount;
	while (p.lordLevel < LORD_MAX_LEVEL && p.lordXp >= xpToNext(p.lordLevel)) {
		p.lordXp -= xpToNext(p.lordLevel);
		p.lordLevel++;
	}
	if (p.lordLevel >= LORD_MAX_LEVEL) p.lordXp = 0;
	return p.lordLevel > before;
}

export const RANKS: RankDef[] = [
	{ tier: 1, minLevel: 1, name: "小兵", headwear: "cloth", metal: "cloth", cape: "none", backFlags: 0, glow: false },
	{ tier: 2, minLevel: 3, name: "伍長", headwear: "leather", metal: "leather", cape: "none", backFlags: 0, glow: false },
	{ tier: 3, minLevel: 6, name: "什長", headwear: "leather", metal: "leather", cape: "short", backFlags: 0, glow: false },
	{ tier: 4, minLevel: 9, name: "百夫長", headwear: "iron", metal: "iron", cape: "long", backFlags: 0, glow: false },
	{ tier: 5, minLevel: 12, name: "校尉", headwear: "plume", metal: "iron", cape: "long", backFlags: 0, glow: false },
	{ tier: 6, minLevel: 15, name: "都尉", headwear: "plume", metal: "silver", cape: "long", backFlags: 0, glow: false },
	{ tier: 7, minLevel: 18, name: "偏將軍", headwear: "plume", metal: "silver", cape: "long", backFlags: 1, glow: false },
	{ tier: 8, minLevel: 21, name: "中郎將", headwear: "plume", metal: "silver", cape: "gold", backFlags: 2, glow: false },
	{ tier: 9, minLevel: 24, name: "鎮軍將軍", headwear: "phoenix", metal: "gold", cape: "gold", backFlags: 2, glow: false },
	{ tier: 10, minLevel: 27, name: "驃騎將軍", headwear: "phoenix", metal: "gold", cape: "gold", backFlags: 4, glow: true },
	{ tier: 11, minLevel: 30, name: "大將軍統領", headwear: "dragon", metal: "gold", cape: "dragon", backFlags: 4, glow: true },
];

/** The rank of a level: the highest tier whose minLevel is at or below it. */
export function rankFor(level: number): RankDef {
	let found = RANKS[0];
	for (const r of RANKS) {
		if (level >= r.minLevel) found = r;
	}
	return found;
}

/** The rank of a tier number (clamped to 1..11). */
export function rankByTier(tier: number): RankDef {
	return RANKS[math.clamp(tier, 1, RANKS.size()) - 1];
}

/** The next rank above a level, or undefined at the top rank. */
export function nextRank(level: number): RankDef | undefined {
	for (const r of RANKS) {
		if (r.minLevel > level) return r;
	}
	return undefined;
}

/** Xp needed to go from this level to the next one (60 + 20 × level). */
export function xpToNext(level: number): number {
	return 60 + 20 * level;
}

export interface LordMilestone {
	level: number;
	rankName: string;
	label: string;
	shortLabel: string;
}

export const LORD_MILESTONES: readonly LordMilestone[] = [
	{ level: 6, rankName: "什長", label: "閃避冷卻縮短 15%", shortLabel: "閃避冷卻 -15%" },
	{ level: 12, rankName: "校尉", label: "必殺技充能速度 +25%", shortLabel: "必殺充能 +25%" },
	{ level: 18, rankName: "偏將軍", label: "藥水／治療回復量 +25%", shortLabel: "治療回復 +25%" },
	{ level: 24, rankName: "鎮軍將軍", label: "受到傷害減免 10%", shortLabel: "受傷減免 10%" },
];

export interface LordCombatStats {
	level: number;
	hpMult: number;
	attackMult: number;
	dodgeCooldownMult: number;
	ultChargeMult: number;
	healMult: number;
	damageTakenMult: number;
	unlockedMilestones: LordMilestone[];
	nextMilestone: LordMilestone | undefined;
}

/** 血量上限倍率：Lv.1 = 1.00x，每級 +5%，Lv.30 = 2.45x。 */
export function lordHpMult(level: number): number {
	const lv = math.clamp(math.floor(level), 1, LORD_MAX_LEVEL);
	return 1 + (lv - 1) * 0.05;
}

/** 攻擊傷害倍率：Lv.1 = 1.00x，每級 +4%，Lv.30 = 2.16x。 */
export function lordAttackMult(level: number): number {
	const lv = math.clamp(math.floor(level), 1, LORD_MAX_LEVEL);
	return 1 + (lv - 1) * 0.04;
}

/** 回傳該等級的完整戰力倍率、已解鎖里程碑與下一個里程碑。 */
export function lordCombatStats(level: number): LordCombatStats {
	const lv = math.clamp(math.floor(level), 1, LORD_MAX_LEVEL);
	const unlockedMilestones: LordMilestone[] = [];
	let nextMilestone: LordMilestone | undefined;
	for (const m of LORD_MILESTONES) {
		if (lv >= m.level) unlockedMilestones.push(m);
		else if (nextMilestone === undefined) nextMilestone = m;
	}
	return {
		level: lv,
		hpMult: lordHpMult(lv),
		attackMult: lordAttackMult(lv),
		dodgeCooldownMult: lv >= 6 ? 0.85 : 1,
		ultChargeMult: lv >= 12 ? 1.25 : 1,
		healMult: lv >= 18 ? 1.25 : 1,
		damageTakenMult: lv >= 24 ? 0.9 : 1,
		unlockedMilestones,
		nextMilestone,
	};
}

/** 取得此次升級（beforeLevel -> afterLevel）新解鎖的所有官階里程碑。 */
export function newlyUnlockedMilestones(beforeLevel: number, afterLevel: number): LordMilestone[] {
	const before = math.clamp(math.floor(beforeLevel), 1, LORD_MAX_LEVEL);
	const after = math.clamp(math.floor(afterLevel), 1, LORD_MAX_LEVEL);
	const gained: LordMilestone[] = [];
	if (after <= before) return gained;
	for (const m of LORD_MILESTONES) {
		if (m.level > before && m.level <= after) gained.push(m);
	}
	return gained;
}

/** 從玩家屬性 LordLevel 讀取安全夾限後的主公等級（預設 1）。 */
export function lordLevelOf(player: Player): number {
	const raw = player.GetAttribute("LordLevel");
	return typeIs(raw, "number") ? math.clamp(math.floor(raw), 1, LORD_MAX_LEVEL) : 1;
}

/** 純函式邊界自測（Lv.0 / 1 / 6 / 10 / 12 / 18 / 20 / 24 / 30 / 99）。 */
export function selfTestLordCombatStats(): string[] {
	const fails: string[] = [];
	const near = (a: number, b: number, label: string) => {
		if (math.abs(a - b) > 1e-6) fails.push(label + ": got " + a + ", expected " + b);
	};
	near(lordHpMult(0), 1.0, "hp Lv.0");
	near(lordHpMult(1), 1.0, "hp Lv.1");
	near(lordHpMult(10), 1.45, "hp Lv.10");
	near(lordHpMult(20), 1.95, "hp Lv.20");
	near(lordHpMult(30), 2.45, "hp Lv.30");
	near(lordHpMult(99), 2.45, "hp Lv.99");
	near(lordAttackMult(0), 1.0, "atk Lv.0");
	near(lordAttackMult(1), 1.0, "atk Lv.1");
	near(lordAttackMult(10), 1.36, "atk Lv.10");
	near(lordAttackMult(20), 1.76, "atk Lv.20");
	near(lordAttackMult(30), 2.16, "atk Lv.30");
	near(lordAttackMult(99), 2.16, "atk Lv.99");
	const s5 = lordCombatStats(5);
	const s6 = lordCombatStats(6);
	const s12 = lordCombatStats(12);
	const s18 = lordCombatStats(18);
	const s24 = lordCombatStats(24);
	near(s5.dodgeCooldownMult, 1, "dodge Lv.5");
	near(s6.dodgeCooldownMult, 0.85, "dodge Lv.6");
	near(s12.ultChargeMult, 1.25, "ult Lv.12");
	near(s18.healMult, 1.25, "heal Lv.18");
	near(s24.damageTakenMult, 0.9, "dmgTaken Lv.24");
	if (s5.unlockedMilestones.size() !== 0 || s5.nextMilestone?.level !== 6) fails.push("milestones Lv.5");
	if (s24.unlockedMilestones.size() !== 4 || s24.nextMilestone !== undefined) fails.push("milestones Lv.24");
	if (newlyUnlockedMilestones(5, 12).size() !== 2) fails.push("newlyUnlocked 5->12");
	return fails;
}
