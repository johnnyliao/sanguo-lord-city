// City defence rules (守城): the numbers and the siege state machine. Pure functions: callers pass `now` in seconds and store
// the returned state. A siege goes fight -> clear -> carry; siegeOver says when it ends without a delivery.

/** Generals that step down to fight. Beating them opens the city; the others stay on their stands. */
export const GARRISON_MAX = 2;
export const GARRISON = {
	hp: 150,
	damage: 8,
	/** Seconds between two swings of one general. */
	cooldown: 1.35,
	/** A general swings from this far (centre to centre) and still hits a little further out. */
	reach: 6,
	hitReach: 7.5,
	speed: 15,
	/** First swing after stepping down; the second general starts `stagger` later, so the two do not swing together. */
	firstSwing: 1.1,
	stagger: 0.65,
};
/** The lord of the city hits the invader before a general is taken. `gap`: least seconds between two hits that count, so an
 * ultimate with many ticks does not end the siege alone. */
export const LORD_BLOW = { damage: 10, gap: 0.35 };
/** Hold time of the 挑戰 prompt. */
export const CHALLENGE_HOLD = 0.6;
/** Longest fight, so nobody keeps a gate from closing. */
export const FIGHT_SECONDS = 90;
/** Time to take a general once the garrison is down. */
export const CLEAR_SECONDS = 20;
/** Out of the city for this long without a general: the siege is lost. */
export const LEAVE_SECONDS = 10;
/** After a lost siege the same lord waits this long before the same city. */
export const RETRY_SECONDS = 60;

export type Siege =
	| { kind: "fight"; until: number; standing: number }
	| { kind: "clear"; until: number }
	| { kind: "carry" };

export type SiegeLoss = "time" | "left" | "down";

export interface ChallengeInput {
	now: number;
	/** The city is already under siege. */
	busy: boolean;
	/** This lord is already besieging a city. */
	besieging: boolean;
	insideCity: boolean;
	gateLocked: boolean;
	/** Generals on the stands that can be stolen. */
	stealable: number;
	/** When this lord may challenge this city again. */
	retryAt?: number;
}

/** "ok", or the reason shown to the lord. */
export function canChallenge(input: ChallengeInput): string {
	if (input.busy) return "這座城正在交戰，等一下再來";
	if (input.besieging) return "先打完現在這一場";
	if (!input.insideCity || input.gateLocked) return "先進城才能挑戰";
	if (input.retryAt !== undefined && input.now < input.retryAt) return `守軍有防備，${math.ceil(input.retryAt - input.now)} 秒後再挑戰`;
	if (input.stealable <= 0) return "城裡沒有可以綁走的武將";
	return "ok";
}

export function startSiege(now: number, guards: number): Siege {
	const standing = math.min(guards, GARRISON_MAX);
	return standing > 0 ? { kind: "fight", until: now + FIGHT_SECONDS, standing } : { kind: "clear", until: now + CLEAR_SECONDS };
}

/** One general went down. */
export function knockDown(s: Siege, now: number): Siege {
	if (s.kind !== "fight") return s;
	return s.standing > 1 ? { kind: "fight", until: s.until, standing: s.standing - 1 } : { kind: "clear", until: now + CLEAR_SECONDS };
}

export function mayTake(s: Siege, now: number): boolean {
	return s.kind === "clear" && now < s.until;
}

/** Why the siege is lost now, or undefined. While a general is carried the escort rules (stealService.ts) decide instead. */
export function siegeOver(s: Siege, now: number, alive: boolean, outsideSince: number | undefined): SiegeLoss | undefined {
	if (s.kind === "carry") return undefined;
	if (!alive) return "down";
	if (now >= s.until) return "time";
	if (outsideSince !== undefined && now - outsideSince >= LEAVE_SECONDS) return "left";
	return undefined;
}

/** The arrow tower (防禦塔) inside a lord's gate. It shoots only a thief who leads a general of that city away, inside the city. */
export const TOWER = {
	cost: 2000,
	repair: 200,
	hp: 350,
	/** Seconds between two arrows, and from the first sight of the thief to the first arrow. */
	interval: 2,
	firstShot: 0.8,
	/** Seconds an arrow flies. */
	flight: 0.4,
	/** The thief walks at this share of their speed for slowSeconds. */
	slow: 0.8,
	slowSeconds: 1,
	knock: 15,
};
/** Place on the plot (local to plotCFrame): inside the gate beside the carpet, so an arrow never throws a thief out of the gate. */
export const TOWER_SPOT = new Vector3(-16, 0, -29);
/** Footprint and height of the collision box. */
export const TOWER_SIZE = new Vector3(6, 16, 6);
export const TOWER_PROMPT = "TowerPrompt";
/** CollectionService tag of the tower model. Attributes: TowerState (site / whole / broken), TowerHp, OwnerUserId. */
export const TOWER_TAG = "ArrowTower";
export type TowerState = "site" | "whole" | "broken";

export function towerState(hp: number | undefined): TowerState {
	return hp === undefined ? "site" : hp > 0 ? "whole" : "broken";
}

/** What the lord pays next: the tower, a repair, or nothing. */
export function towerPrice(hp: number | undefined): number | undefined {
	if (hp === undefined) return TOWER.cost;
	return hp < TOWER.hp ? TOWER.repair : undefined;
}

/** The new gold and health after paying, or the reason why not. */
export function payTower(hp: number | undefined, coins: number, busy: boolean): { coins: number; hp: number } | string {
	const price = towerPrice(hp);
	if (price === undefined) return "防禦塔完好，不用修理";
	if (busy) return "交戰中不能施工";
	if (coins < price) return `金幣不夠，還差 ${math.ceil(price - coins)}`;
	return { coins: coins - price, hp: TOWER.hp };
}

export function hurtTower(hp: number, damage: number): number {
	return math.clamp(hp - math.max(0, damage), 0, TOWER.hp);
}

/** Flat velocity of an arrow hit: away from the tower, never out through the gate. `out` is the flat unit direction to the gate. */
export function towerKnock(from: Vector3, victim: Vector3, out: Vector3): Vector3 {
	const away = new Vector3(victim.X - from.X, 0, victim.Z - from.Z);
	const kept = away.sub(out.mul(math.max(0, away.Dot(out))));
	return (kept.Magnitude > 0.05 ? kept.Unit : out.mul(-1)).mul(TOWER.knock);
}

/** Returns one message per failed check (an empty array means all passed). */
export function selfTestDefense(): string[] {
	const fails: string[] = [];
	const expect = (ok: boolean, name: string): void => {
		if (!ok) fails.push(name);
	};
	const base: ChallengeInput = { now: 100, busy: false, besieging: false, insideCity: true, gateLocked: false, stealable: 1 };
	expect(canChallenge(base) === "ok", "challenge: a visitor inside an open city");
	expect(canChallenge({ ...base, busy: true }) !== "ok", "challenge: one invader per city");
	expect(canChallenge({ ...base, besieging: true }) !== "ok", "challenge: one city per invader");
	expect(canChallenge({ ...base, insideCity: false }) !== "ok", "challenge: from outside");
	expect(canChallenge({ ...base, gateLocked: true }) !== "ok", "challenge: locked gate");
	expect(canChallenge({ ...base, stealable: 0 }) !== "ok", "challenge: nothing to steal");
	expect(canChallenge({ ...base, retryAt: 101 }) !== "ok" && canChallenge({ ...base, retryAt: 100 }) === "ok", "challenge: retry time");

	const two = startSiege(0, 3);
	expect(two.kind === "fight" && two.standing === 2 && two.until === FIGHT_SECONDS, "start: two of three fight");
	expect(startSiege(0, 0).kind === "clear", "start: no guards opens the city");
	expect(!mayTake(two, 1), "take: not while the garrison stands");
	const one = knockDown(two, 10);
	expect(one.kind === "fight" && one.standing === 1 && one.until === FIGHT_SECONDS, "down: one left, same deadline");
	const clear = knockDown(one, 30);
	expect(clear.kind === "clear" && clear.until === 50, "down: both, 20 s to take one");
	expect(mayTake(clear, 49) && !mayTake(clear, 50), "take: only before the deadline");
	expect(knockDown(clear, 40) === clear, "down: nothing left to beat");

	expect(siegeOver(two, 1, true, undefined) === undefined, "over: fight goes on");
	expect(siegeOver(two, 90, true, undefined) === "time", "over: 90 s");
	expect(siegeOver(two, 1, false, undefined) === "down", "over: invader down");
	expect(siegeOver(two, 19, true, 10) === undefined && siegeOver(two, 20, true, 10) === "left", "over: 10 s outside");
	expect(towerState(undefined) === "site" && towerState(0) === "broken" && towerState(1) === "whole", "tower: states");
	const built = payTower(undefined, 2000, false);
	expect(!typeIs(built, "string") && built.coins === 0 && built.hp === TOWER.hp, "tower: exact price");
	expect(typeIs(payTower(undefined, 1999, false), "string") && typeIs(payTower(0, 199, false), "string"), "tower: too little gold");
	expect(typeIs(payTower(0, 5000, true), "string") && typeIs(payTower(TOWER.hp, 5000, false), "string"), "tower: at war or whole");
	const fixed = payTower(0, 250, false);
	expect(!typeIs(fixed, "string") && fixed.coins === 50 && fixed.hp === TOWER.hp, "tower: repair");
	expect(hurtTower(200, 30) === 170 && hurtTower(5, 30) === 0 && hurtTower(5, -9) === 5, "tower: damage");
	const gateward = new Vector3(0, 0, -1);
	expect(towerKnock(Vector3.zero, new Vector3(5, 0, -8), gateward).Z >= 0 && towerKnock(Vector3.zero, new Vector3(5, 0, 8), gateward).Z > 0
		&& towerKnock(Vector3.zero, new Vector3(0, 0, -8), gateward).Z > 0, "tower: never knocks out of the gate");
	expect(siegeOver({ kind: "carry" }, 999, false, 0) === undefined, "over: a carry is judged by the escort");
	return fails;
}
