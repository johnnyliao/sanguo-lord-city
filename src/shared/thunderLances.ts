// The only table of timing and size of the spear ultimate (究極雷槍連鎖陣). Seconds and studs.

/** Centre of the array, ahead of the lord, fixed at the cast. */
export const LANCE_AHEAD = 13;
export const LANCE_RADIUS = 11;
/** The five lances finish forming. */
export const LANCE_FORM = 0.35;
/** When each lance strikes the ground; index 0 is the great centre one. */
export const LANCE_IMPACTS = [0.92, 0.5, 0.58, 0.66, 0.74];
export const LANCE_ERUPT = 1.3;
export const LANCE_TICK = 0.2;
export const LANCE_HITS = 11;
export const LANCE_SUSTAIN_END = 3.3;
export const LANCE_TIME = 3.9;
/** [right, ahead] of each socket from the centre: the centre and a slightly turned cross. Matches the baked seal. */
export const LANCE_OFFSETS: [number, number][] = [[0, 0], [-0.65, -7.35], [0.65, 7.35], [-7.35, 0.65], [7.35, -0.65]];

/** Push speed of one tick, away from the centre (a small stagger, never past the rim), and the throw of the last one. */
export const LANCE_PUSH = 8.25;
export const LANCE_FINISH_PUSH = 60;

export function lanceTickAt(i: number) {
	return LANCE_ERUPT + i * LANCE_TICK;
}

/** Damage of tick `tick` (0..10): the last one takes what is left, so the shares add up to `total`. */
export function lanceDamage(total: number, tick: number): number {
	const share = math.floor(total * 0.07);
	const last = LANCE_HITS - 1;
	return tick < last ? share : total - share * last;
}
