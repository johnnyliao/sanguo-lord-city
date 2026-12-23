// 一瞬千斬: the sword ultimate, a storm of slashes around the lord. This file is the only source of its timing, reach and cut
// directions: the hand (client), the arcs (client thousandSlashesFx.ts) and the damage (server) all read it. No Instances here.

/** Seconds the storm lasts. It follows the lord, who may walk but not use a basic attack. */
export const STORM_TIME = 2.5;
/** Every enemy whose centre is within this flat distance (studs) of the lord at a tick is hit. */
export const STORM_RADIUS = 15;
/** Damage ticks: the first one, the gap and how many. */
export const STORM_FIRST = 0.15;
export const STORM_EVERY = 0.2;
export const STORM_HITS = 11;
/** Push speed of one tick, away from the lord: about half a stud (measured), a small stagger, never a throw. */
export const STORM_KNOCKBACK = 8.25;

export const stormTickAt = (tick: number) => STORM_FIRST + STORM_EVERY * tick;

export interface StormCut {
	/** Seconds after the cast at which the blade crosses the front. */
	at: number;
	/** The way the blade travels as seen from behind the lord (x right, y up). */
	cut: Vector2;
	/** The damage tick that falls on this cut: every cut is a hit. */
	tick: number;
}

// A closed loop of four cuts, each starting where the one before it ended.
const LOOP = [new Vector2(-1, -0.1).Unit, new Vector2(1, -0.55).Unit, new Vector2(-0.9, 0.6).Unit, new Vector2(1, -0.1).Unit];

/** Every cut is a damage tick; the last one is the overhead finisher. */
export const STORM_CUTS: StormCut[] = [];
for (let i = 0; i < STORM_HITS; i++) {
	const last = i === STORM_HITS - 1;
	STORM_CUTS.push({ at: stormTickAt(i), cut: last ? new Vector2(-0.1, -1).Unit : LOOP[i % LOOP.size()], tick: i });
}

/** The great arcs that fly by themselves, two between each pair of cuts (one before the finisher). The effect and its sound read it. */
export const STORM_AUTO_AT: number[] = [];
for (let i = 0; i < STORM_CUTS.size() - 1; i++) {
	const from = STORM_CUTS[i].at;
	const gap = STORM_CUTS[i + 1].at - from;
	STORM_AUTO_AT.push(from + gap / 3);
	if (i < STORM_CUTS.size() - 2) STORM_AUTO_AT.push(from + (gap * 2) / 3);
}
