// 扇必殺「蓄力光炮」: a charged beam ported from 00GameDevs "Charged Light Cannon" (MIT, docs/THIRD-PARTY.md). This file is the
// only source of its timing, reach and push; the client effect (chargedBeamFx.ts) and the server damage both read it.

/** Seconds of the charge, of the beam and of its fade. */
export const BEAM_CHARGE = 0.5;
export const BEAM_TIME = 2.4;
export const BEAM_FADE = 0.35;
/** The lord cannot use a basic attack during the charge and the beam. */
export const BEAM_LOCK = BEAM_CHARGE + BEAM_TIME;
/** Damage ticks: the first one, the gap and how many. */
export const BEAM_FIRST = BEAM_CHARGE;
export const BEAM_EVERY = 0.2;
export const BEAM_HITS = 12;
/** The visible beam: it starts BEAM_START studs ahead of the lord, BEAM_HEIGHT above his root, and is BEAM_LENGTH long. */
export const BEAM_START = 6.4;
export const BEAM_HEIGHT = 0.5;
export const BEAM_LENGTH = 56;
export const BEAM_WIDTH = 6;
/** Push speed of one tick along the beam (28 measured 3.9 studs; 17 is about 1.8) and of the last one (a throw). */
export const BEAM_PUSH = 17;
export const BEAM_FINISH_PUSH = 60;

export const beamTickAt = (tick: number) => BEAM_FIRST + BEAM_EVERY * tick;

/** Damage of tick `tick` (0..11): whole shares, the last takes what is left, so they add up to `total`. */
export function beamDamage(total: number, tick: number): number {
	const share = math.floor(total / BEAM_HITS);
	return tick < BEAM_HITS - 1 ? share : total - share * (BEAM_HITS - 1);
}
