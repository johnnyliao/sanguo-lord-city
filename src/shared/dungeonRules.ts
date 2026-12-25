// 黃巾試煉的純規則：不碰 Workspace，也不記狀態。
import {
	ARENA_COUNT, ARENA_RADIUS, arenaCentre, BOSS_HP_MULT, ENTRANCE_RANGE, GRADE_MAX_DEATHS, GRADE_REWARDS, HP_MULT, MAX_PLAYERS, REWARDS_PER_DAY,
	WAVES, type DungeonGrade,
} from "./dungeonConfig";

export type { DungeonGrade };

export interface WavePlan {
	normal: number;
	elite: number;
	boss: boolean;
	/** 這一波每個敵人的血量倍率（已含人數；關主也含關主倍率）。 */
	hpMult: number;
}

/** 波數含關主。 */
export const TOTAL_WAVES = WAVES.size() + 1;

export function hpMult(players: number): number {
	return HP_MULT[math.clamp(math.floor(players), 1, HP_MULT.size()) - 1];
}

/** 第 wave 波（從 1 起算）；沒有這一波就回傳 undefined。 */
export function waveFor(wave: number, players: number): WavePlan | undefined {
	if (wave < 1 || wave > TOTAL_WAVES || math.floor(wave) !== wave) return undefined;
	const scale = hpMult(players);
	if (wave === TOTAL_WAVES) return { normal: 0, elite: 0, boss: true, hpMult: scale * BOSS_HP_MULT };
	const [normal, elite] = WAVES[wave - 1];
	return { normal, elite, boss: false, hpMult: scale };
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
export function canEnter(s: EnterState): string | undefined {
	if (s.inDungeon) return "你已經在試煉中";
	if (!s.alive) return "現在不能進入試煉";
	if (!s.tutorialDone || s.inTutorial) return "完成新手教學後才能進入試煉";
	if (s.holding) return "搬運武將時不能進入試煉";
	if (s.capturing) return "捕捉中不能進入試煉";
	// 寫成否定式，NaN 距離也會被擋下。
	if (!(s.distance <= ENTRANCE_RANGE)) return "請站到試煉入口旁邊";
	return undefined;
}

export function rewardKey(runId: string, userId: number): string {
	return `${runId}:${userId}`;
}

/** paid 是已發過獎的 rewardKey。同一場每人只發一次，而且受每日上限限制。 */
export function canReward(runId: string, userId: number, timesToday: number, paid: ReadonlySet<string>): boolean {
	return timesToday < REWARDS_PER_DAY && !paid.has(rewardKey(runId, userId));
}

/** 本場死亡次數 -> 評級。 */
export function computeDungeonGrade(deaths: number): DungeonGrade {
	const n = deaths === deaths ? math.max(0, math.floor(deaths)) : 0;
	if (n <= GRADE_MAX_DEATHS.S) return "S";
	if (n <= GRADE_MAX_DEATHS.A) return "A";
	if (n <= GRADE_MAX_DEATHS.B) return "B";
	return "C";
}

export function getDungeonRewardForGrade(grade: DungeonGrade): { gold: number; shards: number } {
	return GRADE_REWARDS[grade];
}

/** 回傳錯誤清單，空的就是通過。 */
export function selfTestDungeonRules(): string[] {
	const fails: string[] = [];
	const expect = (ok: boolean, name: string) => {
		if (!ok) fails.push(name);
	};
	const near = (a: number, b: number) => math.abs(a - b) < 1e-6;

	const scales = [1, 1.7, 2.4, 3];
	scales.forEach((scale, i) => expect(near(hpMult(i + 1), scale), `hp for ${i + 1} players`));
	expect(near(hpMult(0), 1) && near(hpMult(9), 3), "hp clamps the player count");
	expect(HP_MULT.size() === MAX_PLAYERS, "one hp scale per team size");

	const counts = [[4, 0], [5, 1], [6, 2]];
	counts.forEach(([normal, elite], i) => {
		const plan = waveFor(i + 1, 2);
		expect(plan !== undefined && !plan.boss && plan.normal === normal && plan.elite === elite && near(plan.hpMult, 1.7), `wave ${i + 1}`);
	});
	const solo = waveFor(4, 1);
	const full = waveFor(4, 4);
	expect(solo !== undefined && solo.boss && solo.normal + solo.elite === 0 && near(solo.hpMult, 4), "boss alone, solo hp");
	expect(full !== undefined && full.boss && near(full.hpMult, 12), "boss hp for four");
	expect(waveFor(0, 1) === undefined && waveFor(5, 1) === undefined && waveFor(1.5, 1) === undefined, "no such wave");

	const ready: EnterState = {
		alive: true, distance: ENTRANCE_RANGE, tutorialDone: true, inTutorial: false, holding: false, capturing: false, inDungeon: false,
	};
	expect(canEnter(ready) === undefined, "ready player enters");
	expect(canEnter({ ...ready, distance: ENTRANCE_RANGE + 0.1 }) !== undefined, "too far");
	expect(canEnter({ ...ready, distance: 0 / 0 }) !== undefined, "NaN distance");
	expect(canEnter({ ...ready, alive: false }) !== undefined, "dead");
	expect(canEnter({ ...ready, tutorialDone: false }) !== undefined, "tutorial not done");
	expect(canEnter({ ...ready, inTutorial: true }) !== undefined, "in tutorial");
	expect(canEnter({ ...ready, holding: true }) !== undefined, "holding");
	expect(canEnter({ ...ready, capturing: true }) !== undefined, "capturing");
	expect(canEnter({ ...ready, inDungeon: true }) !== undefined, "already inside");

	const paid = new Set<string>();
	expect(canReward("a", 1, 0, paid) && canReward("a", 1, 2, paid), "reward under the limit");
	expect(!canReward("a", 1, 3, paid), "daily limit");
	paid.add(rewardKey("a", 1));
	expect(!canReward("a", 1, 1, paid), "paid once per run");
	expect(canReward("a", 2, 0, paid) && canReward("b", 1, 1, paid), "other player and other run still pay");

	const grades: [number, DungeonGrade, number, number][] = [
		[0, "S", 100, 4], [1, "A", 80, 3], [2, "A", 80, 3], [3, "B", 60, 2], [5, "B", 60, 2], [6, "C", 40, 1], [10, "C", 40, 1],
	];
	for (const [deaths, grade, gold, shards] of grades) {
		const got = computeDungeonGrade(deaths);
		const reward = getDungeonRewardForGrade(got);
		expect(got === grade && reward.gold === gold && reward.shards === shards, "grade for " + deaths + " deaths");
	}

	// 八角形場地最遠的角落。
	expect(ARENA_RADIUS / math.cos(math.pi / 8) < 45, "every corner inside the bandit leash");
	for (let i = 1; i < ARENA_COUNT; i++) {
		expect(arenaCentre(i).sub(arenaCentre(i - 1)).Magnitude > ARENA_RADIUS * 4, `arena ${i} apart`);
	}
	return fails;
}
