// The basic attack of a companion general: one full, heavy swing (no combo). One table for the server's hit and the client's
// motion, trail and sound. Seconds from the BuddySwing remote, studs.
export const BUDDY_SWING = {
	/** End of the wind-up: the blade hangs behind the shoulder and the cut starts. */
	windUp: 0.3,
	/** The blade meets the target; the server deals the damage. */
	contact: 0.42,
	/** End of the follow-through. */
	follow: 0.66,
	/** Back at ease. */
	total: 1.05,
	/** Time between two swings. */
	cooldown: 1.35,
	/** Flat knockback passed to knockEnemy ("light"). */
	knockback: 32,
};

/** An enemy this close to the lord is attacked without waiting for the lord. */
export const BUDDY_AGGRO = 16;
/** A lord who neither moved nor fought for this long is away: the companion stops picking fights by itself. */
export const BUDDY_AFK = 30;

/** Attack speed per mutation tier: the whole swing and the time between swings run this many times faster. */
const TIER_SPEED: Record<string, number | undefined> = { normal: 1, silver: 1.2, gold: 1.5, thunder: 1.9, demon: 2.5 };

/** Attack speed of a companion from its model attribute MutationId (absent = normal); server and clients read the same value. */
export function buddySpeed(mutationId: unknown): number {
	return (typeIs(mutationId, "string") ? TIER_SPEED[mutationId] : undefined) ?? 1;
}

/** Damage of one swing from the general's power stat (1..10). */
export function buddyDamage(power: number): number {
	return 10 + power;
}
