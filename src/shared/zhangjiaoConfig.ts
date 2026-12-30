// 張角（只當 BOSS，法術型）：四招數值與純幾何。手感和難度只要改這裡，不必動 server/zhangjiaoSkills.ts。
// 這是第一個副本的關主，單下傷害刻意低於張遼（28～30）。

/** DungeonBossDef.skillKit 與模型屬性 BossSkillKit 的值。 */
export const ZHANGJIAO_KIT = "zhangjiao";
export const BOSS_KIT_ATTR = "BossSkillKit";

export const ZHANGJIAO = {
	/** 超過這個距離就走近，走進來就站定施法（不後退，近戰玩家才打得到）。 */
	holdRange: 24,
	castRange: 34,
	/** 兩招之間的空檔；二階段乘 phase2CdMult。 */
	cooldown: 2.8,
	phase2CdMult: 0.75,

	/** 五雷咒：每 interval 秒對一位玩家腳下放一個圈，windup 秒後落雷。 */
	thunder: { count: 5, phase2Count: 8, interval: 0.55, phase2Interval: 0.42, windup: 0.9, radius: 6, damage: 14, knock: 14 },

	/** 飛符：一把扇形。同一輪每人最多中一張。二階段再補一輪，角度錯開半格。 */
	talisman: {
		count: 5, stepDeg: 18, windup: 0.85, range: 32, speed: 48, hitRadius: 1.3, laneWidth: 2.6,
		damage: 16, knock: 14, volleys: 1, phase2Volleys: 2, volleyWindup: 0.7,
	},

	/** 妖風遁：玩家貼近就化煙換位，原地留一張爆符。 */
	blink: { triggerRange: 9, cooldown: 10, windup: 0.4, minMove: 14, ringMin: 8, ringMax: 24, sealWindup: 1.2, sealRadius: 8, sealDamage: 18, sealKnock: 24 },

	/** 符水：喝完才回血；期間累積掉血達 breakRatio 就中斷並出現 staggerSeconds 的破綻。 */
	heal: { hpBelow: 0.8, duration: 3, healRatio: 0.08, breakRatio: 0.03, cooldown: 20, maxUses: 3, staggerSeconds: 1.6 },
} as const;

/** 扇形各張符相對正前方的角度（度）。shifted：整體偏半格，剛好打在上一輪的空隙。 */
export function fanAngles(count: number, stepDeg: number, shifted = false): number[] {
	const out: number[] = [];
	const n = shifted ? count - 1 : count;
	for (let i = 0; i < n; i++) out.push((i - (n - 1) / 2) * stepDeg);
	return out;
}

/** 符水是否已被打斷。 */
export function healBroken(startHp: number, hp: number, maxHp: number): boolean {
	return startHp - hp >= maxHp * ZHANGJIAO.heal.breakRatio;
}
