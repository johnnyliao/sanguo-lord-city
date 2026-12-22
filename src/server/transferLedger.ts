// Server: transfer ledgers (武將交易紀錄) in DataStore. One key per lord ("xf_<userId>", store LordCityTransfers_v1) holds that lord's
// Ledger from shared/transferRules.ts. Studio uses the simulated store of stores.ts. update() runs its
// transform inside UpdateAsync: the transform must not yield, and it must not keep state between runs (it can run again on a
// conflict).
import type { Profile } from "shared/profileTypes";
import type { OwnedGeneral } from "shared/city";
import {
	accountTransfers,
	addIn,
	applyLedger,
	claimKept,
	claimOut,
	dropPending,
	type Ledger,
	type LedgerEntry,
	markHold,
	parseLedger,
	selfTestTransfer,
	settleOnLoad,
	type TransferInfo,
} from "shared/transferRules";
import { openStore } from "./stores";

export const LEDGER_STORE = "LordCityTransfers_v1";
const ATTEMPTS = 3;
const RETRY_WAIT = 1;

export type LedgerResult = { kind: "ok"; ledger: Ledger } | { kind: "failed"; err: string };

export function ledgerKey(userId: number): string {
	return "xf_" + tostring(userId);
}

/**
 * Reads, transforms and writes one lord's ledger. transform gets the current ledger and returns the new one, or undefined to
 * write nothing. Returns the ledger as it now stands (the transform's result, or the current one when nothing was written).
 */
function checkedLedger(raw: unknown): Ledger {
	if (raw === undefined) return {};
	assert(typeIs(raw, "table"), "invalid ledger");
	const ledger = parseLedger(raw);
	for (const [key] of pairs(raw as Record<string, unknown>))
		assert(typeIs(key, "string") && ledger[key] !== undefined, "invalid transfer record");
	return ledger;
}

// Share the exact UpdateAsync callback with Studio. A dictionary must be returned as one value.
function ledgerCallback(transform: (old: Ledger) => Ledger | undefined, observe: (ledger: Ledger) => void) {
	return (old: unknown) => {
		const cur = checkedLedger(old);
		const nxt = transform(cur);
		observe(nxt ?? cur);
		return $tuple(nxt);
	};
}

export function update(userId: number, transform: (old: Ledger) => Ledger | undefined): LedgerResult {
	let latest: Ledger = {};
	const callback = ledgerCallback(transform, (value) => { latest = value; });
	let lastErr = "";
	for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
		const [ok, res] = pcall(() => {
			openStore(LEDGER_STORE).UpdateAsync(ledgerKey(userId), callback);
		});
		if (ok) return { kind: "ok", ledger: latest };
		lastErr = tostring(res);
		if (attempt < ATTEMPTS) task.wait(RETRY_WAIT);
	}
	return { kind: "failed", err: lastErr };
}

/** Use UpdateAsync with a cancelled write so a quick rejoin never consults a cached GetAsync. */
export function read(userId: number): LedgerResult {
	return update(userId, () => undefined);
}

/** Writes the owner's hold for a carry the owner has left. Returns true when the hold is on record. */
export function writeHold(ownerId: number, instanceId: string, tid: string, now: number, holdEnd: number, info: TransferInfo): boolean {
	const r = update(ownerId, (l) => os.time() < holdEnd ? markHold(l, instanceId, tid, now, holdEnd, info) : undefined);
	if (r.kind !== "ok") return false;
	const entry = r.ledger[instanceId];
	return entry?.dir === "hold" && entry.tid === tid && entry.to === info.to && entry.holdUntil === holdEnd;
}

/** Removes the thief's pending receipt of tid (the owner refused). Returns true when the write went through. */
export function writeDropPending(thiefId: number, instanceId: string, tid: string): boolean {
	const r = update(thiefId, (l) => {
		const nxt = dropPending(l, instanceId, tid);
		return nxt === l ? undefined : nxt;
	});
	return r.kind === "ok";
}

export type TransferOutcome =
	/** The general moved. out / received: the entries the two saves must account for. */
	| { kind: "moved"; out: LedgerEntry; received: LedgerEntry }
	/** The thief's receipt could not be written: nothing moved, the same tid may be tried again. */
	| { kind: "retry" }
	/** The thief's ledger is waiting for another transfer of this general. */
	| { kind: "receiptRefused" }
	/** The owner's ledger says no (they came back, or it went to someone else). */
	| { kind: "refused" }
	/** The owner's claim may or may not be on record: only a new login of both can tell. */
	| { kind: "uncertain"; err: string };

/**
 * The ledger writes of one delivery, all with the same tid: the thief's pending receipt, the owner's claim (it decides, one
 * winner), the thief's receipt done. No claim is written later than `timeout` seconds after `started`. Yields.
 */
export function commitTransfer(uid: string, tid: string, info: TransferInfo, started: number, timeout: number, offline: boolean): TransferOutcome {
	const now = os.time();
	let refused = false;
	const receipt = update(info.to, (l) => {
		if (os.time() - started >= timeout) {
			refused = true;
			return undefined;
		}
		const r = addIn(l, uid, tid, "pending", now, info);
		refused = !r.ok;
		return r.ok ? r.ledger : undefined;
	});
	if (receipt.kind !== "ok") return { kind: "retry" };
	if (refused) return { kind: "receiptRefused" };

	let won = false;
	const claim = update(info.from, (l) => {
		const at = os.time();
		if (at - started >= timeout && !(l[uid]?.dir === "out" && l[uid].tid === tid)) error("transfer timed out");
		const r = claimOut(l, uid, tid, at, info, offline);
		won = r.ok;
		return r.ok ? r.ledger : undefined;
	});
	if (claim.kind !== "ok") return { kind: "uncertain", err: claim.err };
	if (!won) {
		writeDropPending(info.to, uid, tid);
		return { kind: "refused" };
	}

	const done = update(info.to, (l) => {
		if (l[uid]?.dir !== "in" || l[uid].tid !== tid) error("receipt replaced");
		return addIn(l, uid, tid, "done", now, info).ledger;
	});
	if (done.kind !== "ok") warn(`[steal] receipt of ${uid} not marked done; the thief's next load settles it`);
	const received: LedgerEntry = done.kind === "ok" ? done.ledger[uid] : { ...info, tid, dir: "in", at: now, stage: "done" };
	return { kind: "moved", out: claim.ledger[uid], received };
}

/**
 * Settles a save as it loads (before it is cached): holds still unexpired become kept, pending receipts are confirmed against
 * the givers' ledgers, the saves' general list follows the ledger. Returns false when a ledger could not be read or written
 * (the caller makes the profile read-only).
 */
export function settleOnJoin(player: Player, p: Profile): boolean {
	const userId = player.UserId;
	const now = os.time();
	const mine = read(userId);
	if (mine.kind !== "ok") return false;
	if (next(mine.ledger)[0] === undefined) {
		accountTransfers(p, {}, now);
		return true;
	}
	const confirmed = new Map<string, string>();
	const givers = new Map<number, Ledger>();
	for (const [id, v] of pairs(mine.ledger)) {
		const e = v as LedgerEntry;
		if (e.dir !== "in" || e.stage !== "pending") continue;
		let giver = givers.get(e.from);
		if (giver === undefined) {
			const r = read(e.from);
			if (r.kind !== "ok") return false;
			giver = r.ledger;
			givers.set(e.from, giver);
		}
		const g = giver[id as string];
		if (e.to !== userId) return false;
		if (g?.dir === "out" && g.tid === e.tid && g.from === e.from && g.to === userId && g.charId === e.charId)
			confirmed.set(id as string, e.tid);
	}
	const settled = update(userId, (old) => {
		const valid: Record<string, boolean> = {};
		for (const [uid, tid] of confirmed) if (old[uid]?.tid === tid) valid[uid] = true;
		return settleOnLoad(old, now, valid, p.receipts);
	});
	if (settled.kind !== "ok") return false;
	const active = new Set<string>();
	for (const [, entry] of pairs(settled.ledger)) active.add((entry as LedgerEntry).tid);
	for (const [tid] of pairs(p.receipts)) if (!active.has(tid as string)) delete p.receipts[tid as string];
	accountTransfers(p, settled.ledger, now);
	if (!p.generals.some((g) => g.instanceId === p.companionId)) p.companionId = undefined;
	const kept = p.generals;
	p.city = { slots: p.city.slots.filter((s) => kept.some((g) => g.uid === s.uid)) };
	return true;
}



/**
 * Studio check of the transfer protocol on plain in-memory saves (no DataStore). It mirrors the pure part of
 * stealService.deliver: claims, the thief's receipt, the cache step (skipped when the save "crashed") and the load settle.
 * Prints "[xfer] debug test passed" or the failures, and returns them.
 */
export function debugTransferTest(): string[] {
	const fails: string[] = [];
	const expect = (ok: boolean, name: string): void => {
		if (!ok) fails.push(name);
	};
	const ID = "g1";
	const OWNER = 1;
	const THIEF = 2;
	const OTHER = 3;
	const info: TransferInfo = { charId: "zhaoyun", from: OWNER, to: THIEF, mutationId: "normal" };
	const gen: OwnedGeneral = { uid: ID, instanceId: ID, charId: "zhaoyun", mutationId: "normal", bound: false, isStarter: false, gotAt: 0 };

	interface Acct {
		gens: OwnedGeneral[];
		ledger: Ledger;
	}
	const newOwner = (): Acct => ({ gens: [gen], ledger: {} });
	const newThief = (): Acct => ({ gens: [], ledger: {} });
	const copies = (a: Acct[]): number => {
		let n = 0;
		for (const x of a) n += x.gens.filter((g) => g.instanceId === ID).size();
		return n;
	};
	const dupes = (a: Acct[]): boolean => a.some((x) => x.gens.filter((g) => g.instanceId === ID).size() > 1);

	/** The pure part of stealService.deliver. saveThief = false: the thief's save did not get the general (a crash). */
	const deliverSim = (owner: Acct, thief: Acct, tid: string, now: number, saveThief: boolean): boolean => {
		const pend = addIn(thief.ledger, ID, tid, "pending", now, info);
		if (!pend.ok) return false;
		thief.ledger = pend.ledger;
		const claim = claimOut(owner.ledger, ID, tid, now, info);
		if (!claim.ok) {
			thief.ledger = dropPending(thief.ledger, ID, tid);
			return false;
		}
		owner.ledger = claim.ledger;
		thief.ledger = addIn(thief.ledger, ID, tid, "done", now, info).ledger;
		owner.gens = applyLedger(owner.gens, owner.ledger);
		if (saveThief) thief.gens = applyLedger(thief.gens, thief.ledger);
		return true;
	};
	/** A load: the giver's ledger confirms pending receipts, then the save follows the ledger. */
	const loadSim = (acct: Acct, giver: Acct | undefined, now: number): void => {
		const confirmed: Record<string, boolean> = {};
		for (const [id, v] of pairs(acct.ledger)) {
			const e = v as LedgerEntry;
			if (e.dir !== "in" || e.stage !== "pending" || giver === undefined) continue;
			const g = giver.ledger[id as string];
			if (g !== undefined && g.dir === "out" && g.tid === e.tid) confirmed[id as string] = true;
		}
		acct.ledger = settleOnLoad(acct.ledger, now, confirmed);
		acct.gens = applyLedger(acct.gens, acct.ledger);
	};

	// 1. A resend of the same tid: the second delivery changes nothing.
	{
		const o = newOwner();
		const t = newThief();
		expect(deliverSim(o, t, "t1", 100, true), "debug: first delivery succeeds");
		expect(deliverSim(o, t, "t1", 101, true), "debug: resend of the same tid is accepted");
		expect(copies([o, t]) === 1 && !dupes([o, t]), "debug: resend: the general is in exactly one save, once");
	}
	// 2. Two thieves race for one general: one delivery wins, the other gets nothing.
	{
		const o = newOwner();
		const t = newThief();
		const u = newThief();
		expect(deliverSim(o, t, "tA", 100, true), "debug: race: the first thief delivers");
		expect(!deliverSim(o, u, "tB", 100, true), "debug: race: the second thief is refused");
		expect(copies([o, t, u]) === 1 && !dupes([o, t, u]) && u.gens.size() === 0, "debug: race: exactly one save has the general");
	}
	// 3. Owner offline, delivery inside the hold, then the owner loads.
	{
		const o = newOwner();
		const t = newThief();
		o.ledger = markHold(o.ledger, ID, "t1", 100, 160, info);
		expect(deliverSim(o, t, "t1", 130, true), "debug: offline owner: delivery inside the hold succeeds");
		loadSim(o, undefined, 200);
		loadSim(t, o, 200);
		expect(copies([o, t]) === 1 && !dupes([o, t]) && t.gens.size() === 1, "debug: offline owner: the general moved once");
	}
	// 4. Owner comes back (kept), then a late delivery fails and the owner keeps the general.
	{
		const o = newOwner();
		const t = newThief();
		o.ledger = markHold(o.ledger, ID, "t1", 100, 160, info);
		o.ledger = claimKept(o.ledger, ID, 120).ledger;
		expect(!deliverSim(o, t, "t1", 130, true), "debug: kept: the late delivery is refused");
		loadSim(o, undefined, 140);
		loadSim(t, o, 140);
		expect(copies([o, t]) === 1 && o.gens.size() === 1 && t.gens.size() === 0, "debug: kept: the owner keeps the only copy");
	}
	// 5. Delivery, then a crash before the thief's save: the reload adds the general once.
	{
		const o = newOwner();
		const t = newThief();
		expect(deliverSim(o, t, "t1", 100, false), "debug: crash: delivery writes the ledgers");
		loadSim(t, o, 110);
		loadSim(o, undefined, 110);
		expect(copies([o, t]) === 1 && !dupes([o, t]) && t.gens.size() === 1, "debug: crash after delivery: reload gives one copy");
	}
	// 6. Crash between the thief's pending receipt and the owner's claim: the owner's out confirms the receipt on reload.
	{
		const o = newOwner();
		const t = newThief();
		const pend = addIn(t.ledger, ID, "t1", "pending", 100, info);
		t.ledger = pend.ledger;
		o.ledger = claimOut(o.ledger, ID, "t1", 100, info).ledger;
		o.gens = applyLedger(o.gens, o.ledger);
		loadSim(t, o, 110);
		expect(copies([o, t]) === 1 && !dupes([o, t]), "debug: pending confirmed by the owner's out: one copy");
	}

	if (fails.size() === 0) print("[xfer] debug test passed");
	else print("[xfer] debug test FAILED: " + fails.join(", "));
	return fails;
}

const transferFails = selfTestTransfer();
print(`[xfer] self-test ${transferFails.size() === 0 ? "passed" : "FAILED: " + transferFails.join(", ")}`);
