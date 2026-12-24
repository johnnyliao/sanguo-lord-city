// 黃巾試煉（副本）的所有數值。規則在 dungeonRules.ts，流程在 server/dungeon.server.ts。
export const DUNGEON_NAME = "黃巾試煉";

// ---------- 場地 ----------
export const ARENA_COUNT = 3;
/** 地板中央到四面牆的距離。四個角另外切掉，讓每個位置都在黃巾賊的追擊範圍（45 格）內。 */
export const ARENA_RADIUS = 38;
export const ARENA_WALL_HEIGHT = 26;
/** 第 n 場地板頂面的中心。離大地圖和教學場地都很遠。 */
export function arenaCentre(index: number): Vector3 {
	return new Vector3(3000 + index * 300, 200, 0);
}
/** 玩家進場的位置（場地中心往 +Z）和彼此間隔。 */
export const ARRIVE_OFFSET = 28;
export const ARRIVE_SPACING = 5;
/** 敵人圍成一圈出現的半徑。 */
export const SPAWN_RING = 14;

// ---------- 入口 ----------
export const ENTRANCE = new Vector3(35, 0, 55);
export const ENTRANCE_RANGE = 12;

// ---------- 隊伍 ----------
export const MAX_PLAYERS = 4;
export const LOBBY_SECONDS = 15;

// ---------- 戰鬥 ----------
/** 敵人血量倍率，依開場人數 1～4 人。 */
export const HP_MULT = [1, 1.7, 2.4, 3.0];
/** 每波的 [普通, 精英] 數量，之後是關主。 */
export const WAVES: [number, number][] = [[4, 0], [5, 1], [6, 2]];
export const BOSS_CHAR = "zhangliao";
export const BOSS_HP_MULT = 4;
export const TIME_LIMIT = 360;
/** 進場後、兩波之間的喘息秒數。 */
export const WAVE_PAUSE = 3;
/** 倒地到復活的秒數。 */
export const RESPAWN_SECONDS = 3;
/** 結算後停留幾秒才傳回原位。 */
export const RESULT_SECONDS = 4;

// ---------- 獎勵 ----------
/** A 級（死亡 1～2 次）的基準獎勵；各評級的獎勵在 GRADE_REWARDS。 */
export const REWARD_GOLD = 80;
export const REWARD_SHARDS = 3;
export type DungeonGrade = "S" | "A" | "B" | "C";
/** 依本場死亡次數評級：S 0 次、A 1～2 次、B 3～5 次、C 6 次以上。 */
export const GRADE_MAX_DEATHS = { S: 0, A: 2, B: 5 } as const;
export const GRADE_REWARDS: Record<DungeonGrade, { gold: number; shards: number }> = {
	S: { gold: 100, shards: 4 },
	A: { gold: REWARD_GOLD, shards: REWARD_SHARDS },
	B: { gold: 60, shards: 2 },
	C: { gold: 40, shards: 1 },
};
/** 每人每日領獎上限（只記在這台伺服器的記憶體）。 */
export const REWARDS_PER_DAY = 3;
