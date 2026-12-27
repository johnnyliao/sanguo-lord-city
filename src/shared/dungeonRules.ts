// 副本的純規則：不碰 Workspace，也不記狀態；全部支援傳入 DungeonDef（預設為黃巾試煉以保持相容）。
import {
	DEFAULT_DUNGEON_ID, dungeonArenaCentre, getDungeonDef, listDungeons, totalWavesOf,
	type DungeonDef, type DungeonGrade,
} from "./dungeons";

import type { ItemId } from "./armory";

export type { DungeonGrade };

export const DUNGEON_ITEMS: Record<DungeonGrade, { id: ItemId; count: number }[]> = {
	S: [{ id: "advanced", count: 2 }, { id: "guard", count: 1 }, { id: "swift", count: 1 }],
	A: [{ id: "advanced", count: 1 }, { id: "medium", count: 1 }, { id: "scroll", count: 1 }],
	B: [{ id: "medium", count: 1 }, { id: "swift", count: 1 }],
	C: [{ id: "potion", count: 1 }],
};

const DEFAULT_DEF = getDungeonDef(DEFAULT_DUNGEON_ID);

export interface WavePlan {
	normal: number;
	elite: number;
	boss: boolean;
	/** 這一波每個敵人的血量倍率（已含人數；關主也含關主倍率）。 */
	hpMult: number;
	/** 普通敵人是否混編遠程弓兵。 */
	ranged: boolean;
	rangedMod: number;
	rangedRemainder: number;
}

/** 預設副本總波數（含關主），保留供舊呼叫端相容。 */
export const TOTAL_WAVES = totalWavesOf(DEFAULT_DEF);

export function hpMult(players: number, def: DungeonDef = DEFAULT_DEF): number {
	const mults = def.hpMult;
	return mults[math.clamp(math.floor(players), 1, mults.size()) - 1];
}

/** 第 wave 波（從 1 起算）；沒有這一波就回傳 undefined。 */
export function waveFor(wave: number, players: number, def: DungeonDef = DEFAULT_DEF): WavePlan | undefined {
	const total = totalWavesOf(def);
	if (wave < 1 || wave > total || math.floor(wave) !== wave) return undefined;
	const scale = hpMult(players, def);
	if (wave === total) {
		return { normal: 0, elite: 0, boss: true, hpMult: scale * def.boss.hpMult, ranged: false, rangedMod: 1, rangedRemainder: 0 };
	}
	const w = def.waves[wave - 1];
	return {
		normal: w.normal,
		elite: w.elite,
		boss: false,
		hpMult: scale,
		ranged: w.ranged === true,
		rangedMod: w.rangedMod ?? 3,
		rangedRemainder: w.rangedRemainder ?? 1,
	};
}

export interface EnterState {
	alive: boolean;
	/** 到入口的水平距離。 */
	distance: number;
	tutorialDone: boolean;
	inTutorial: boolean;
	holding: boolean;
	capturing: boolean;
	inDungeon: boolean;
}

/** 不能進場的原因（直接給玩家看）；可以進場回傳 undefined。 */
export function canEnter(s: EnterState, def: DungeonDef = DEFAULT_DEF): string | undefined {
	if (s.inDungeon) return "你已經在試煉中";
	if (!s.alive) return "現在不能進入試煉";
	if (!s.tutorialDone || s.inTutorial) return "完成新手教學後才能進入試煉";
	if (s.holding) return "搬運武將時不能進入試煉";
	if (s.capturing) return "捕捉中不能進入試煉";
	// 寫成否定式，NaN 距離也會被擋下。
	if (!(s.distance <= def.entrance.range)) return "請站到試煉入口旁邊";
	return undefined;
}

export function rewardKey(runId: string, userId: number): string {
	return `${runId}:${userId}`;
}

/** paid 是已發過獎的 rewardKey。同一場每人只發一次，而且受每日上限限制。 */
export function canReward(runId: string, userId: number, timesToday: number, paid: ReadonlySet<string>, def: DungeonDef = DEFAULT_DEF): boolean {
	return timesToday < def.rewards.rewardsPerDay && !paid.has(rewardKey(runId, userId));
}

/** 本場死亡次數 -> 評級。 */
export function computeDungeonGrade(deaths: number, def: DungeonDef = DEFAULT_DEF): DungeonGrade {
	const n = deaths === deaths ? math.max(0, math.floor(deaths)) : 0;
	const max = def.rewards.gradeMaxDeaths;
	if (n <= max.S) return "S";
	if (n <= max.A) return "A";
	if (n <= max.B) return "B";
	return "C";
}

export function getDungeonRewardForGrade(grade: DungeonGrade, def: DungeonDef = DEFAULT_DEF): { gold: number; shards: number; xp: number } {
	return def.rewards.gradeRewards[grade];
}

/** 回傳錯誤清單，空的就是通過。 */
export function selfTestDungeonRules(): string[] {
	const fails: string[] = [];
	const expect = (ok: boolean, name: string) => {
		if (!ok) fails.push(name);
	};
	const near = (a: number, b: number) => math.abs(a - b) < 1e-6;

	// 1. 驗證預設副本（黃巾試煉）零迴歸
	const scales = [1, 1.7, 2.4, 3];
	scales.forEach((scale, i) => expect(near(hpMult(i + 1), scale), `hp for ${i + 1} players`));
	expect(near(hpMult(0), 1) && near(hpMult(9), 3), "hp clamps the player count");
	expect(DEFAULT_DEF.hpMult.size() === DEFAULT_DEF.maxPlayers, "one hp scale per team size");

	const counts = [[4, 0], [5, 1], [6, 2]];
	counts.forEach(([normal, elite], i) => {
		const plan = waveFor(i + 1, 2);
		expect(plan !== undefined && !plan.boss && plan.normal === normal && plan.elite === elite && near(plan.hpMult, 1.7), `wave ${i + 1}`);
	});
	const solo = waveFor(4, 1);
	const full = waveFor(4, 4);
	expect(solo !== undefined && solo.boss && solo.normal + solo.elite === 0 && near(solo.hpMult, 4), "boss alone, solo hp");
	expect(full !== undefined && full.boss && near(full.hpMult, 12), "boss hp for four");
	expect(waveFor(0, 1) === undefined && waveFor(5, 1) === undefined && waveFor(1.5, 1) === undefined, "invalid waves rejected");

	const okEnter: EnterState = { alive: true, distance: 0, tutorialDone: true, inTutorial: false, holding: false, capturing: false, inDungeon: false };
	expect(canEnter(okEnter) === undefined, "valid player can enter");
	expect(canEnter({ ...okEnter, distance: DEFAULT_DEF.entrance.range + 0.1 }) !== undefined, "too far blocked");
	expect(canEnter({ ...okEnter, distance: 0 / 0 }) !== undefined, "NaN distance blocked");
	expect(canEnter({ ...okEnter, tutorialDone: false }) !== undefined, "tutorial unfinished blocked");
	expect(canEnter({ ...okEnter, inTutorial: true }) !== undefined, "in tutorial blocked");
	expect(canEnter({ ...okEnter, holding: true }) !== undefined, "holding blocked");
	expect(canEnter({ ...okEnter, capturing: true }) !== undefined, "capturing blocked");
	expect(canEnter({ ...okEnter, inDungeon: true }) !== undefined, "already in dungeon blocked");

	const paid = new Set<string>();
	expect(canReward("r1", 7, 0, paid), "first reward allowed");
	paid.add(rewardKey("r1", 7));
	expect(!canReward("r1", 7, 0, paid), "same run cannot pay twice");
	expect(!canReward("r2", 7, DEFAULT_DEF.rewards.rewardsPerDay, new Set()), "daily cap enforced");

	expect(computeDungeonGrade(0) === "S", "0 deaths is S");
	expect(computeDungeonGrade(1) === "A" && computeDungeonGrade(2) === "A", "1-2 deaths is A");
	expect(computeDungeonGrade(3) === "B" && computeDungeonGrade(5) === "B", "3-5 deaths is B");
	expect(computeDungeonGrade(6) === "C" && computeDungeonGrade(99) === "C", "6+ deaths is C");

	let previousCount = 0;
	for (const grade of ["C", "B", "A", "S"] as DungeonGrade[]) {
		let count = 0;
		for (const item of DUNGEON_ITEMS[grade]) count += item.count;
		expect(count > previousCount, grade + " increases item reward");
		previousCount = count;
	}

	// 2. 驗證所有已註冊副本的結構一致性（含未來新增副本）
	const all = listDungeons();
	expect(all.size() >= 1, "at least one dungeon registered");
	for (const def of all) {
		expect(def.hpMult.size() === def.maxPlayers, `${def.id}: hpMult matches maxPlayers`);
		expect(def.waves.size() >= 1, `${def.id}: has waves`);
		expect(def.arena.maxConcurrentRuns >= 1, `${def.id}: has arenas`);
		for (let i = 0; i < def.arena.maxConcurrentRuns; i++) {
			for (let j = i + 1; j < def.arena.maxConcurrentRuns; j++) {
				const dist = dungeonArenaCentre(def, i).sub(dungeonArenaCentre(def, j)).Magnitude;
				expect(dist > def.arena.radius * 2 + 20, `${def.id}: arenas ${i} and ${j} do not overlap`);
			}
		}
	}
	return fails;
}
