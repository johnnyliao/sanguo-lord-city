// Steal rules (偷竊、押送、掙脫): pure checks shared by the server and Studio self-test. No Roblox services, no clock.
import { NEW_PLAYER_PROTECTION_SECONDS, STRUGGLE_HITS, type OwnedGeneral } from "shared/city";

/** Name of the ProximityPrompt on a standing general (built by displayService, picked up by stealService). */
export const STEAL_PROMPT = "StealPrompt";

/** Where the general is right now: standing in the owner's city, or carried by a thief. */
export type StealStatus = "stand" | "carried";

export interface StealInput {
	thiefId: number;
	victimId: number;
	/** The owner is in the server right now. */
	victimOnline: boolean;
	victimPlaySeconds: number;
	disableProtectionInStudio?: boolean;
	/** The owner's general with the picked uid, or undefined when there is none. */
	general: OwnedGeneral | undefined;
	/** The general stands in one of the owner's city slots (a stock general is not). */
	inSlot: boolean;
	status: StealStatus;
	/** The thief has a city (a plot). */
	thiefHasCity: boolean;
	/** The thief is already carrying a general. */
	thiefHolding: boolean;
}

/** "ok" when the thief may pick the general up; otherwise the reason in Chinese (shown to the thief). */
export function canSteal(input: StealInput): string {
	if (input.thiefId === input.victimId) return "不能偷自己的武將";
	if (!input.victimOnline) return "原主不在線上，不能偷";
	const general = input.general;
	if (general === undefined) return "找不到這位武將";
	if (general.isStarter || general.bound) return "本命武將不能偷";
	if (!input.disableProtectionInStudio && input.victimPlaySeconds < NEW_PLAYER_PROTECTION_SECONDS) return "新手保護中";
	if (!input.inSlot) return "庫存中的武將偷不走";
	if (!input.thiefHasCity) return "你還沒有城池，不能偷";
	if (input.thiefHolding) return "你已經扛著一位武將了";
	if (input.status === "carried") return "這位武將正被抱走";
	return "ok";
}

/** The struggle cells left after one hit by the owner (never below 0). The general is freed when it reaches 0. */
export function struggleAfterHit(left: number): number {
	return left > 0 ? left - 1 : 0;
}

/**
 * Runs the steal rules over canSteal and struggleAfterHit. Returns one message per failed check (an empty
 * array means all passed). Needs no Roblox services.
 */
export function selfTestSteal(): string[] {
	const fails: string[] = [];
	const expect = (ok: boolean, name: string): void => {
		if (!ok) fails.push(name);
	};
	const general = (bound: boolean): OwnedGeneral => ({
		uid: "g1",
		instanceId: "g1",
		charId: "zhaoyun",
		mutationId: "normal",
		bound,
		isStarter: bound,
		gotAt: 0,
	});
	const base = (): StealInput => ({
		thiefId: 2,
		victimId: 1,
		victimOnline: true,
		victimPlaySeconds: NEW_PLAYER_PROTECTION_SECONDS,
		general: general(false),
		inSlot: true,
		status: "stand",
		thiefHasCity: true,
		thiefHolding: false,
	});

	expect(canSteal(base()) === "ok", "canSteal: a normal general standing in a city can be stolen");

	const newcomer = { ...base(), victimPlaySeconds: 599 };
	expect(canSteal(newcomer) === "新手保護中", "protection: 599 seconds");
	expect(canSteal({ ...newcomer, victimPlaySeconds: 600 }) === "ok", "protection: 600 seconds");
	expect(canSteal({ ...newcomer, general: general(true) }) === "本命武將不能偷", "protection: starter takes priority");
	const bypass = { ...newcomer, disableProtectionInStudio: true };
	expect(canSteal(bypass) === "ok", "protection: Studio opt-out");
	expect(canSteal({ ...bypass, general: general(true) }) === "本命武將不能偷", "protection: starter stays bound");

	const starter: StealInput = base();
	starter.general = { ...general(true), bound: false, isStarter: true };
	expect(canSteal(starter) !== "ok", "canSteal: a starter (本命) general cannot be stolen");
	const boundOnly: StealInput = base();
	boundOnly.general = general(true);
	expect(canSteal(boundOnly) !== "ok", "canSteal: a bound general cannot be stolen");

	const stock: StealInput = base();
	stock.inSlot = false;
	expect(canSteal(stock) !== "ok", "canSteal: a stock general (not in a city slot) cannot be stolen");

	const mine: StealInput = base();
	mine.thiefId = 1;
	expect(canSteal(mine) !== "ok", "canSteal: cannot steal from yourself");

	const holding: StealInput = base();
	holding.thiefHolding = true;
	expect(canSteal(holding) !== "ok", "canSteal: a thief already carrying a general cannot pick up another");

	const carried: StealInput = base();
	carried.status = "carried";
	expect(canSteal(carried) !== "ok", "canSteal: a general already carried by someone cannot be picked up");

	const noCity: StealInput = base();
	noCity.thiefHasCity = false;
	expect(canSteal(noCity) !== "ok", "canSteal: a thief without a city cannot steal");
	const offline: StealInput = base();
	offline.victimOnline = false;
	expect(canSteal(offline) !== "ok", "canSteal: an offline owner cannot be robbed");

	expect(STRUGGLE_HITS === 3, "struggle: a general takes 3 hits to free");
	expect(struggleAfterHit(3) === 2, "struggle: 3 cells, one hit, 2 left");
	expect(struggleAfterHit(2) === 1, "struggle: 2 cells, one hit, 1 left");
	expect(struggleAfterHit(1) === 0, "struggle: 1 cell, one hit, 0 left (freed)");
	expect(struggleAfterHit(0) === 0, "struggle: never below 0");


	return fails;
}
