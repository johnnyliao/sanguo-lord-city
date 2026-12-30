// 周瑜（赤壁火攻關主）大招「赤壁東風」：火船衝陣的數值與純幾何，伺服器判定與客戶端畫面共用。
// 平常仍用關主三招；大招只在魔化後放。

/** DungeonBossDef.skillKit 與模型屬性 BossSkillKit 的值。 */
export const ZHOUYU_KIT = "zhouyu";

export const FLEET = {
	cooldown: 26,
	channel: 1.9,
	/** 三波火船，每波風向轉 90 度。 */
	waves: 3,
	lanes: 8,
	laneWidth: 10,
	/** 場地中心到牆面的距離（八角形，牆面對齊 X、Z 軸）。 */
	reach: 40,
	windup: 1.5,
	gap: 0.3,
	speed: 80,
	shipHalfLength: 6.5,
	/** 判定與紅光水道的半寬；幾乎填滿整條水道，兩船之間沒有縫可以站。 */
	shipHalfWidth: 4.8,
	damage: 26,
	knock: 26,
	/** 收尾：火從外圈往內燒，只有周瑜身邊 ringInner 以內安全。 */
	ringInner: 13,
	ringWindup: 2.2,
	ringDamage: 32,
	ringKnock: 16,
	/** 放完會喘，是給玩家的輸出時間。 */
	staggerSeconds: 2.4,
} as const;

/** 每組是一波的空水道；任何一條火船水道旁邊至少有一條空的，最多只要跑一條的距離。 */
const SAFE_LANES = [[1, 4, 6], [1, 3, 6], [1, 4, 7], [0, 3, 6]];

/** 風向的右手邊（水道往這個方向排列）。 */
export function laneAxis(dir: Vector3): Vector3 {
	return new Vector3(dir.Z, 0, -dir.X);
}

export function laneOffset(lane: number): number {
	return (lane - (FLEET.lanes - 1) / 2) * FLEET.laneWidth;
}

/** 離中線 offset 的水道，從中間到牆面有多長（靠邊的水道會被八角斜牆切短）。 */
export function laneHalf(offset: number): number {
	return math.min(FLEET.reach, FLEET.reach * math.sqrt(2) - math.abs(offset));
}

/** 挑一組會撞到 lateral 這個位置的火船水道；站著不動一定要躲。 */
export function pickShipLanes(lateral: number, roll: number): number[] {
	const mine = math.clamp(math.floor(lateral / FLEET.laneWidth + FLEET.lanes / 2), 0, FLEET.lanes - 1);
	const sets = SAFE_LANES.filter((s) => !s.includes(mine));
	const safe = sets[math.floor(roll * sets.size()) % sets.size()];
	const out: number[] = [];
	for (let i = 0; i < FLEET.lanes; i++) if (!safe.includes(i)) out.push(i);
	return out;
}

/** 各船錯開一點點出發，看起來不像一堵牆。 */
export function shipDelay(lane: number): number {
	return ((lane * 3) % 5) * 0.06;
}

/** 出發 elapsed 秒後船中心在水道上的位置（0 = 場地中線）；船從牆外開進來，撞上對面的牆停住。 */
export function shipAlong(lane: number, elapsed: number): number {
	const half = laneHalf(laneOffset(lane));
	return math.clamp(-half - 7 + math.max(0, elapsed - shipDelay(lane)) * FLEET.speed, -half - 7, half - 4);
}

/** 一整波從出發到全部撞牆的秒數。 */
export const FLEET_RUN = (FLEET.reach * 2 + 3) / FLEET.speed + 0.24;
