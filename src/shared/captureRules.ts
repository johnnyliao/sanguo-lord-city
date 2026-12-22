import type { Rarity } from "./mutationRules";

export const CAPTURE_PERCENT: Record<Rarity, number> = { common: 10, rare: 8, legendary: 5 };
export const SUPPORT_WEIGHT = 0.5;

export function captureProgress(rarity: Rarity, maxHp: number, score: number): number {
	return maxHp > 0 ? math.clamp(score * 100 / (maxHp * CAPTURE_PERCENT[rarity]), 0, 1) : 0;
}

export function effectiveHeal(restored: number, wounds: number): number {
	return math.max(0, math.min(restored, wounds));
}

export const CAPTURE = { window: 30, duration: 3, range: 12, cooldown: 3600 };
export const odds: Record<Rarity, { percent: number; guarantee: number; label: string }> = {
	common: { percent: 100, guarantee: 1, label: "普通" },
	rare: { percent: 30, guarantee: 5, label: "稀有" },
	legendary: { percent: 10, guarantee: 10, label: "傳說" },
};
export interface CaptureOffer {
	id: string;
	charId: string;
	position: Vector3;
	rarity: Rarity;
	storm?: boolean;
	expires: number;
}

export function caught(rarity: Rarity, failures: number, roll: number) {
	return failures + 1 >= odds[rarity].guarantee || roll <= odds[rarity].percent;
}

export function testCaptureRules(): void {
	assert(caught("common", 0, 100) && caught("rare", 0, 30) && !caught("rare", 0, 31));
	assert(caught("legendary", 0, 10) && !caught("legendary", 0, 11));
	assert(caught("rare", 4, 100) && caught("legendary", 9, 100));
	for (const [rarity, threshold] of pairs(CAPTURE_PERCENT)) {
		assert(captureProgress(rarity, 1000, threshold * 10) === 1);
		assert(captureProgress(rarity, 1000, threshold * 10 - 0.01) < 1);
	}
	assert(effectiveHeal(50, 6) * SUPPORT_WEIGHT === 3);
	assert(effectiveHeal(50, 0) === 0);
	assert(effectiveHeal(2, 6) === 2);
}
