// 黃巾試煉（預設副本）數值的向下相容匯出層：實際資料集中在 shared/dungeons.ts。
// 新模組請直接從 shared/dungeons.ts 使用 getDungeonDef / listDungeons。
import { DEFAULT_DUNGEON_ID, dungeonArenaCentre, getDungeonDef, type DungeonGrade } from "./dungeons";

export type { DungeonGrade };

const DEFAULT = getDungeonDef(DEFAULT_DUNGEON_ID);

export const DUNGEON_NAME = DEFAULT.name;

// ---------- 場地 ----------
export const ARENA_COUNT = DEFAULT.arena.maxConcurrentRuns;
export const ARENA_RADIUS = DEFAULT.arena.radius;
export const ARENA_WALL_HEIGHT = DEFAULT.arena.wallHeight;
export function arenaCentre(index: number): Vector3 {
	return dungeonArenaCentre(DEFAULT, index);
}
export const ARRIVE_OFFSET = DEFAULT.arena.arriveOffset;
export const ARRIVE_SPACING = DEFAULT.arena.arriveSpacing;
export const SPAWN_RING = DEFAULT.arena.spawnRing;

// ---------- 入口 ----------
export const ENTRANCE = DEFAULT.entrance.position;
export const ENTRANCE_RANGE = DEFAULT.entrance.range;

// ---------- 隊伍 ----------
export const MAX_PLAYERS = DEFAULT.maxPlayers;
export const LOBBY_SECONDS = DEFAULT.lobbySeconds;

// ---------- 戰鬥 ----------
export const HP_MULT = DEFAULT.hpMult;
export const WAVES: [number, number][] = DEFAULT.waves.map((w) => [w.normal, w.elite]);
export const BOSS_CHAR = DEFAULT.boss.charId;
export const BOSS_HP_MULT = DEFAULT.boss.hpMult;
export const TIME_LIMIT = DEFAULT.timeLimit;
export const WAVE_PAUSE = DEFAULT.wavePause;
export const RESPAWN_SECONDS = DEFAULT.respawnSeconds;
export const RESULT_SECONDS = DEFAULT.resultSeconds;

// ---------- 獎勵 ----------
export const REWARD_GOLD = DEFAULT.rewards.gradeRewards.A.gold;
export const REWARD_SHARDS = DEFAULT.rewards.gradeRewards.A.shards;
export const GRADE_MAX_DEATHS = DEFAULT.rewards.gradeMaxDeaths;
export const GRADE_REWARDS = DEFAULT.rewards.gradeRewards;
export const REWARDS_PER_DAY = DEFAULT.rewards.rewardsPerDay;
