// The five cuts of the lord's sword combo: the one timing table. The clip (client/swordClip.ts) is one loop of 21 rows per cut; how
// fast it plays follows from these numbers alone. The server reads the same two times as SWORD_CONTACT and ATTACKS.sword.cooldown,
// which shared/fieldCombat.ts takes from here: change the speed here only.
export const SWORD_CONTACT_TIME = 0.12;
export const SWORD_COOLDOWN = 0.35;

export interface SwordStroke {
	/** Clip rows: the cut starts, lands, and the following one may start. */
	start: number;
	contact: number;
	ready: number;
	contactTime: number;
	cooldown: number;
}

const cut = (start: number, contact: number, ready: number): SwordStroke => ({ start, contact, ready, contactTime: SWORD_CONTACT_TIME, cooldown: SWORD_COOLDOWN });

export const SWORD_STROKES: SwordStroke[] = [cut(0, 7, 21), cut(21, 28, 42), cut(42, 49, 63), cut(63, 70, 84), cut(84, 91, 105)];

export const SWORD_FINISHER = SWORD_STROKES.size();
