// 副本註冊表（資料驅動）：所有副本的靜態設定集中於此，核心引擎（server/dungeon.server.ts、client/dungeon.client.ts）
// 依 dungeonId 讀取對應 DungeonDef。未來新增其他副本（如虎牢關、赤壁）只需在此新增一筆定義，並視需要於
// server/dungeonArenaArt.ts 註冊新的 arenaTheme 工廠即可，無需複製配對／波次／復活／結算狀態機。

import { ZHANGJIAO_KIT } from "./zhangjiaoConfig";
import { ZHOUYU_KIT } from "./zhouyuConfig";

export type DungeonGrade = "S" | "A" | "B" | "C";
export type DungeonId = string;
export type ArenaThemeId = string;

export interface DungeonEntranceDef {
	position: Vector3;
	range: number;
	actionText: string;
	labelColor: Color3;
	accentColor: Color3;
}

export interface DungeonArenaDef {
	/** 此副本場地池的最大同時場次數。 */
	maxConcurrentRuns: number;
	/** 第 0 場地板頂面中心（需遠離主城與其他副本場地）。 */
	origin: Vector3;
	/** 相鄰兩場地板中心的位移向量。 */
	stride: Vector3;
	/** 地板中央到四面牆的距離（八角切角場地）。 */
	radius: number;
	/** 圍牆高度。 */
	wallHeight: number;
	/** 玩家進場位置相對於場地中心的 +Z 偏移。 */
	arriveOffset: number;
	/** 多人進場橫向間隔。 */
	arriveSpacing: number;
	/** 敵人圍成一圈出現的半徑。 */
	spawnRing: number;
	/** 場地美術主題 ID（對應 server/dungeonArenaArt.ts 的主題工廠）。 */
	theme: ArenaThemeId;
}

export interface DungeonWaveDef {
	normal: number;
	elite: number;
	/** 普通敵人是否混編遠程弓兵。 */
	ranged?: boolean;
	/** 遠程判定：i % rangedMod === rangedRemainder（預設 3 與 1）。 */
	rangedMod?: number;
	rangedRemainder?: number;
}

export interface DungeonBossDef {
	charId: string;
	title: string;
	chipText: string;
	hpMult: number;
	scale: number;
	mutationId?: string;
	/** 二階段增援角色清單。 */
	phase2Reinforcements?: ("melee" | "ranged")[];
	/** 預留：半血無敵魔化變身演出設定（供後續變身流程整合）。 */
	transformable?: boolean;
	phase2Scale?: number;
	phase2MutationId?: string;
	/** 二階段橫幅文字；沒填就用「○○ 魔化狂暴！」。 */
	phase2Label?: string;
	/** 專屬招式組：張角整套換成法術（zhangjiaoConfig.ts），周瑜是關主三招加大招（zhouyuConfig.ts）；沒填就用關主三招。 */
	skillKit?: string;
}

export interface DungeonAtmosphereDef {
	clockTime: number;
	minBrightness: number;
	brightnessScale: number;
	ambient: Color3;
	outdoorAmbient: Color3;
	colorShiftTop: Color3;
	colorShiftBottom: Color3;
	fogColor: Color3;
	minFogStart: number;
	minFogEnd: number;
	atmosphere: {
		Density: number;
		Offset: number;
		Color: Color3;
		Decay: Color3;
		Glare: number;
		Haze: number;
	};
	embers: {
		enabled: boolean;
		colorStart: Color3;
		colorEnd: Color3;
		rateDesktop: number;
		rateMobile: number;
	};
	bgm: {
		volume: number;
		speed: number;
		enragedVolume: number;
		enragedSpeed: number;
	};
}

export interface DungeonRewardsDef {
	/** 依本場死亡次數評級上限：S <= S、A <= A、B <= B、其餘 C。 */
	gradeMaxDeaths: { readonly S: number; readonly A: number; readonly B: number };
	gradeRewards: Record<DungeonGrade, { gold: number; shards: number; xp: number }>;
	/** 每人每日領獎上限（記在伺服器記憶體，不動存檔格式）。 */
	rewardsPerDay: number;
}

export interface DungeonDef {
	id: DungeonId;
	name: string;
	subtitle: string;
	tip: string;
	entrance: DungeonEntranceDef;
	arena: DungeonArenaDef;
	maxPlayers: number;
	lobbySeconds: number;
	/** 敵人血量倍率，依開場人數 1～maxPlayers。 */
	hpMult: number[];
	/** 各小怪波配置，全部清完後出關主。 */
	waves: DungeonWaveDef[];
	boss: DungeonBossDef;
	timeLimit: number;
	/** 進場後、兩波之間的喘息秒數。 */
	wavePause: number;
	/** 倒地到復活的秒數。 */
	respawnSeconds: number;
	/** 結算後停留幾秒才傳回原位。 */
	resultSeconds: number;
	atmosphere: DungeonAtmosphereDef;
	rewards: DungeonRewardsDef;
}

export const DEFAULT_DUNGEON_ID: DungeonId = "yellow_turban";

/** 張遼關主設定：黃巾試煉原本的關主（已由張角接手）。目前沒有副本使用，原封不動留給張遼的新副本，不要刪。 */
export const ZHANGLIAO_BOSS: DungeonBossDef = {
	charId: "zhangliao",
	title: "關主",
	chipText: "試煉",
	hpMult: 4,
	scale: 1.5,
	transformable: true,
	phase2Scale: 1.7,
	phase2MutationId: "demon",
	phase2Reinforcements: ["melee", "ranged"],
};

/** 張角關主設定：黃巾試煉的關主。 */
export const ZHANGJIAO_BOSS: DungeonBossDef = {
	charId: "zhangjiao",
	title: "天公將軍",
	chipText: "黃天",
	hpMult: 4,
	scale: 1.5,
	transformable: true,
	phase2Scale: 1.7,
	phase2MutationId: "demon",
	phase2Label: "蒼天已死，黃天當立！",
	phase2Reinforcements: ["melee", "melee"],
	skillKit: ZHANGJIAO_KIT,
};

const YELLOW_TURBAN: DungeonDef = {
	id: "yellow_turban",
	name: "黃巾試煉",
	subtitle: "打倒 3 波黃巾賊，再打敗關主！",
	tip: "建議先在主城升級裝備再挑戰，死亡越少評分越高",
	entrance: {
		position: new Vector3(30, 0, -40),
		range: 12,
		actionText: "挑戰",
		labelColor: Color3.fromRGB(255, 226, 150),
		accentColor: Color3.fromRGB(240, 186, 50),
	},
	arena: {
		maxConcurrentRuns: 3,
		origin: new Vector3(3000, 200, 0),
		stride: new Vector3(300, 0, 0),
		radius: 38,
		wallHeight: 26,
		arriveOffset: 28,
		arriveSpacing: 5,
		spawnRing: 14,
		theme: "yellow_turban",
	},
	maxPlayers: 4,
	lobbySeconds: 60,
	hpMult: [1, 1.7, 2.4, 3.0],
	waves: [
		{ normal: 4, elite: 0, ranged: false },
		{ normal: 5, elite: 1, ranged: true, rangedMod: 3, rangedRemainder: 1 },
		{ normal: 6, elite: 2, ranged: true, rangedMod: 3, rangedRemainder: 1 },
	],
	boss: ZHANGJIAO_BOSS,
	timeLimit: 360,
	wavePause: 3,
	respawnSeconds: 3,
	resultSeconds: 4,
	atmosphere: {
		clockTime: 17.6,
		minBrightness: 1.6,
		brightnessScale: 0.85,
		ambient: Color3.fromRGB(92, 76, 70),
		outdoorAmbient: Color3.fromRGB(118, 92, 78),
		colorShiftTop: Color3.fromRGB(255, 184, 112),
		colorShiftBottom: Color3.fromRGB(120, 70, 44),
		fogColor: Color3.fromRGB(176, 118, 82),
		minFogStart: 220,
		minFogEnd: 1400,
		atmosphere: {
			Density: 0.34,
			Offset: 0.1,
			Color: Color3.fromRGB(214, 160, 118),
			Decay: Color3.fromRGB(150, 92, 62),
			Glare: 0.3,
			Haze: 1.9,
		},
		embers: {
			enabled: true,
			colorStart: Color3.fromRGB(255, 170, 80),
			colorEnd: Color3.fromRGB(120, 100, 90),
			rateDesktop: 15,
			rateMobile: 8,
		},
		bgm: {
			volume: 0.278,
			speed: 1.08,
			enragedVolume: 0.364,
			enragedSpeed: 1.18,
		},
	},
	rewards: {
		gradeMaxDeaths: { S: 0, A: 2, B: 5 },
		gradeRewards: {
			S: { gold: 100, shards: 4, xp: 120 },
			A: { gold: 80, shards: 3, xp: 90 },
			B: { gold: 60, shards: 2, xp: 60 },
			C: { gold: 40, shards: 1, xp: 40 },
		},
		rewardsPerDay: 3,
	},
};

const CHIBI_FIRE: DungeonDef = {
	id: "chibi_fire",
	name: "赤壁火攻",
	subtitle: "突破 3 波江東火攻營，挑戰大都督周瑜！",
	tip: "遠程火弓手密集，善用走位與閃避；死亡越少評分越高",
	entrance: {
		position: new Vector3(-30, 0, -40),
		range: 12,
		actionText: "挑戰",
		labelColor: Color3.fromRGB(255, 206, 138),
		accentColor: Color3.fromRGB(224, 62, 36),
	},
	arena: {
		maxConcurrentRuns: 3,
		origin: new Vector3(3000, 200, 1200),
		stride: new Vector3(300, 0, 0),
		radius: 40,
		wallHeight: 26,
		arriveOffset: 30,
		arriveSpacing: 5,
		spawnRing: 15,
		theme: "chibi_fire",
	},
	maxPlayers: 4,
	lobbySeconds: 60,
	hpMult: [1.25, 2.0, 2.75, 3.4],
	waves: [
		{ normal: 5, elite: 0, ranged: true, rangedMod: 2, rangedRemainder: 1 },
		{ normal: 6, elite: 1, ranged: true, rangedMod: 2, rangedRemainder: 1 },
		{ normal: 7, elite: 2, ranged: true, rangedMod: 2, rangedRemainder: 1 },
	],
	boss: {
		charId: "zhouyu",
		title: "大都督",
		chipText: "赤壁",
		hpMult: 4.8,
		scale: 1.5,
		transformable: true,
		phase2Scale: 1.7,
		phase2MutationId: "demon",
		phase2Reinforcements: ["ranged", "ranged", "melee"],
		skillKit: ZHOUYU_KIT,
	},
	timeLimit: 360,
	wavePause: 3,
	respawnSeconds: 3,
	resultSeconds: 4,
	atmosphere: {
		clockTime: 22.5,
		minBrightness: 1.35,
		brightnessScale: 0.72,
		ambient: Color3.fromRGB(48, 38, 56),
		outdoorAmbient: Color3.fromRGB(72, 46, 54),
		colorShiftTop: Color3.fromRGB(255, 110, 52),
		colorShiftBottom: Color3.fromRGB(68, 28, 26),
		fogColor: Color3.fromRGB(118, 48, 34),
		minFogStart: 190,
		minFogEnd: 1150,
		atmosphere: {
			Density: 0.4,
			Offset: 0.12,
			Color: Color3.fromRGB(186, 86, 52),
			Decay: Color3.fromRGB(96, 36, 34),
			Glare: 0.42,
			Haze: 2.3,
		},
		embers: {
			enabled: true,
			colorStart: Color3.fromRGB(255, 116, 40),
			colorEnd: Color3.fromRGB(82, 72, 70),
			rateDesktop: 18,
			rateMobile: 9,
		},
		bgm: {
			volume: 0.305,
			speed: 1.12,
			enragedVolume: 0.39,
			enragedSpeed: 1.22,
		},
	},
	rewards: {
		gradeMaxDeaths: { S: 0, A: 2, B: 5 },
		gradeRewards: {
			S: { gold: 150, shards: 6, xp: 180 },
			A: { gold: 120, shards: 5, xp: 140 },
			B: { gold: 90, shards: 3, xp: 100 },
			C: { gold: 60, shards: 2, xp: 60 },
		},
		rewardsPerDay: 3,
	},
};

export const DUNGEONS: Record<DungeonId, DungeonDef> = {
	yellow_turban: YELLOW_TURBAN,
	chibi_fire: CHIBI_FIRE,
};

const DUNGEON_LIST: readonly DungeonDef[] = [YELLOW_TURBAN, CHIBI_FIRE];

/** 依序回傳所有已註冊副本（供伺服器建入口、雷達標地標、自測使用）。 */
export function listDungeons(): readonly DungeonDef[] {
	return DUNGEON_LIST;
}

/** 嚴格查詢副本定義；找不到回傳 undefined。 */
export function findDungeonDef(id?: unknown): DungeonDef | undefined {
	if (!typeIs(id, "string")) return undefined;
	return DUNGEONS[id];
}

/** 查詢副本定義；未提供或找不到時安全回退至預設副本（黃巾試煉）。 */
export function getDungeonDef(id?: unknown): DungeonDef {
	return findDungeonDef(id) ?? YELLOW_TURBAN;
}

/** 第 index 場地板頂面的中心點。 */
export function dungeonArenaCentre(def: DungeonDef, index: number): Vector3 {
	return def.arena.origin.add(def.arena.stride.mul(index));
}

/** 副本總波數（含最後一波關主）。 */
export function totalWavesOf(def: DungeonDef): number {
	return def.waves.size() + 1;
}
