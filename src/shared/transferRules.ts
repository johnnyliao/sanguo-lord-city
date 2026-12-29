import { advanceSkill } from "shared/generalSkills";
// Transfer ledger (武將交易紀錄): pure rules that move a general from one lord's save to another without duplicating or
// losing it. Every save keeps a ledger keyed by the general's instanceId. The owner's ledger decides who may take the general
// (claimOut / claimKept: one winner); the thief's ledger records what it received (addIn). Pure functions only: no Roblox
// services, no clock. `now` (unix seconds) is passed in. Functions never mutate their inputs; they return new values.
import type { Profile } from "./profileTypes";
import { standardSalvage, type OwnedGeneral } from "shared/city";

/** in: received by this save. out: given away. hold: the owner left while carried. kept: the owner came back in time. */
export type LedgerDir = "in" | "out" | "hold" | "kept";
export type LedgerStage = "pending" | "done";

export interface LedgerEntry {
	tid: string;
	dir: LedgerDir;
	charId: string;
	/** Owner's UserId. */
	from: number;
	/** Thief's UserId (for a hold: the thief carrying the general). */
	to: number;
	/** Unix second of the last change of this entry. */
	at: number;
	stage: LedgerStage;
	/** Unix second when a hold runs out. */
	holdUntil?: number;
	mutationId?: string;
	value?: number;
	reclaim?: boolean;
}

/** Both live delivery and recovery must preserve the same provenance. */
export function receivedGeneral(uid: string, charId: string, mutationId: string, from: number, at: number, value = standardSalvage(mutationId), reclaim = false): OwnedGeneral {
	return {
		uid, instanceId: uid, charId, mutationId, bound: false, isStarter: false, gotAt: at,
		acquiredAt: at, acquiredSource: "steal", previousOwnerId: from, stolenAt: at,
		mergeUnlockAt: reclaim ? undefined : at + 600,
		preTheftSalvageValue: reclaim ? undefined : value,
		salvageValue: reclaim ? value : math.min(value, math.floor(standardSalvage(mutationId) / 2)),
	};
}

export type Ledger = Record<string, LedgerEntry>;

/** The fields a new entry takes from the transfer. */
export interface TransferInfo {
	charId: string;
	from: number;
	to: number;
	mutationId?: string;
	value?: number;
	reclaim?: boolean;
}

/** Entries older than this are dropped by prune. */
export const LEDGER_KEEP_SECONDS = 7 * 24 * 60 * 60;
/** A pending receipt younger than this is kept even when the owner's record does not confirm it (the owner's claim may be in flight). */
export const PENDING_GRACE_SECONDS = 120;

/** Result of a claim: ok = the claim won; ledger = the new ledger (the same object when nothing changed). */
export interface LedgerClaim {
	ok: boolean;
	ledger: Ledger;
}

const DIRS: LedgerDir[] = ["in", "out", "hold", "kept"];

/** Copy of a ledger with every entry copied too. */
export function copyLedger(l: Ledger): Ledger {
	const out: Ledger = {};
	for (const [k, v] of pairs(l)) out[k as string] = { ...(v as LedgerEntry) };
	return out;
}

function setEntry(l: Ledger, instanceId: string, entry: LedgerEntry): Ledger {
	const out = copyLedger(l);
	out[instanceId] = entry;
	return out;
}

function infoFields(info: TransferInfo): TransferInfo {
	return { charId: info.charId, from: info.from, to: info.to, mutationId: info.mutationId, value: info.value, reclaim: info.reclaim };
}

/**
 * The owner gives the general away with transfer tid. Wins when there is no entry, when the entry is a received general
 * (in, done), when it is a hold (the owner left and has not come back in time), or when it is already out with the same tid
 * (a resend). Loses when the owner came back (kept), when it went out with another tid, or when a receipt is still pending.
 */
export function claimOut(ownerLedger: Ledger, instanceId: string, tid: string, now: number, info: TransferInfo, offline = false): LedgerClaim {
	const cur = ownerLedger[instanceId];
	const matching = cur !== undefined && cur.tid === tid && cur.from === info.from && cur.to === info.to && cur.charId === info.charId;
	if (cur?.dir === "out") return { ok: matching, ledger: ownerLedger };
	const held = cur?.dir === "hold" && matching && now < (cur.holdUntil ?? 0);
	const available = !offline && (!cur || (cur.dir === "in" && cur.stage === "done") || (cur.dir === "kept" && cur.tid !== tid));
	if (held || available) {
		const entry: LedgerEntry = { ...infoFields(info), tid, dir: "out", at: now, stage: "done" };
		return { ok: true, ledger: setEntry(ownerLedger, instanceId, entry) };
	}
	return { ok: false, ledger: ownerLedger };
}

/**
 * The owner left while the general was carried: a hold ending at `holdEnd`. An out or a pending receipt is left as it is (the
 * general has already gone on). Any other entry is replaced.
 */
export function markHold(ledger: Ledger, instanceId: string, tid: string, now: number, holdEnd: number, info: TransferInfo): Ledger {
	const cur = ledger[instanceId];
	if (cur !== undefined && (cur.dir === "out" || cur.dir === "hold" || (cur.dir === "kept" && cur.tid === tid))) return ledger;
	if (cur !== undefined && cur.dir === "in" && cur.stage === "pending") return ledger;
	const entry: LedgerEntry = { ...infoFields(info), tid, dir: "hold", at: now, stage: "done", holdUntil: holdEnd };
	return setEntry(ledger, instanceId, entry);
}

/**
 * The owner came back before the hold ran out: the hold becomes kept, so a late delivery loses. Wins (ok) when the hold is
 * unexpired (or already kept). Loses when there is no hold, the hold has expired, or the general already went out.
 */
export function claimKept(ledger: Ledger, instanceId: string, now: number): LedgerClaim {
	const cur = ledger[instanceId];
	if (cur === undefined) return { ok: false, ledger };
	if (cur.dir === "kept") return { ok: true, ledger };
	if (cur.dir === "hold" && cur.holdUntil !== undefined && now < cur.holdUntil) {
		const nxt: LedgerEntry = { ...cur, dir: "kept", at: now };
		delete nxt.holdUntil;
		return { ok: true, ledger: setEntry(ledger, instanceId, nxt) };
	}
	return { ok: false, ledger };
}

/**
 * The thief's receipt of the general under transfer tid. Idempotent by tid: the same tid again changes nothing, except that
 * a pending receipt becomes done. A pending receipt with another tid blocks the add (ok false). Anything else is replaced.
 */
export function addIn(thiefLedger: Ledger, instanceId: string, tid: string, stage: LedgerStage, now: number, info: TransferInfo): LedgerClaim {
	const cur = thiefLedger[instanceId];
	if (cur !== undefined && cur.dir === "in" && cur.tid === tid) {
		if (cur.from !== info.from || cur.to !== info.to || cur.charId !== info.charId) return { ok: false, ledger: thiefLedger };
		if (cur.stage === "pending" && stage === "done") {
			const nxt: LedgerEntry = { ...cur, stage: "done", at: now };
			return { ok: true, ledger: setEntry(thiefLedger, instanceId, nxt) };
		}
		return { ok: true, ledger: thiefLedger };
	}
	if (cur !== undefined && cur.dir === "in" && cur.stage === "pending") return { ok: false, ledger: thiefLedger };
	const entry: LedgerEntry = { ...infoFields(info), tid, dir: "in", at: now, stage };
	return { ok: true, ledger: setEntry(thiefLedger, instanceId, entry) };
}

/** Removes the pending receipt of tid (after the owner refused). Any other entry is left alone. */
export function dropPending(ledger: Ledger, instanceId: string, tid: string): Ledger {
	const cur = ledger[instanceId];
	if (cur === undefined || cur.dir !== "in" || cur.stage !== "pending" || cur.tid !== tid) return ledger;
	const out = copyLedger(ledger);
	delete out[instanceId];
	return out;
}

/** Removes a kept entry (the owner's general is being stolen again, so the old answer no longer applies). */
export function dropKept(ledger: Ledger, instanceId: string): Ledger {
	const cur = ledger[instanceId];
	if (cur === undefined || cur.dir !== "kept") return ledger;
	const out = copyLedger(ledger);
	delete out[instanceId];
	return out;
}

/**
 * The saves' general list after the ledger: generals whose entry is out are removed; a general whose entry is in and done
 * is added when it is not in the list. Pending entries are left for the caller. Applying it twice gives the same list.
 */
export function applyLedger(generals: OwnedGeneral[], ledger: Ledger): OwnedGeneral[] {
	const out: OwnedGeneral[] = [];
	for (const g of generals) {
		const e = ledger[g.instanceId];
		if (e !== undefined && e.dir === "out") continue;
		out.push(g);
	}
	const ids: string[] = [];
	for (const [id] of pairs(ledger)) ids.push(id as string);
	ids.sort();
	for (const id of ids) {
		const e = ledger[id];
		if (e.dir !== "in" || e.stage !== "done") continue;
		if (out.some((g) => g.instanceId === id)) continue;
		out.push(receivedGeneral(id, e.charId, e.mutationId ?? "normal", e.from, e.at, e.value, e.reclaim));
	}
	return out;
}

/** Drops entries older than LEDGER_KEEP_SECONDS, except "out": the giver's save may still hold the general until they log in again. */
export function prune(ledger: Ledger, now: number, receipts: Record<string, number> = {}): Ledger {
	const out: Ledger = {};
	for (const [k, v] of pairs(ledger)) {
		const e = v as LedgerEntry;
		if (e.dir === "out" || (e.dir === "in" && receipts[e.tid] === undefined) || now - e.at <= LEDGER_KEEP_SECONDS) out[k as string] = { ...e };
	}
	return out;
}

/**
 * Runs when a save is loaded, on the ledger of that save. Holds still unexpired become kept. A pending receipt becomes done
 * when `confirmed` says the giver's ledger shows the same tid as out; otherwise it is dropped once PENDING_GRACE_SECONDS have
 * passed. Then old entries are pruned. `confirmed` is keyed by instanceId.
 */
export function settleOnLoad(ledger: Ledger, now: number, confirmed: Record<string, boolean>, receipts: Record<string, number> = {}): Ledger {
	let out = ledger;
	for (const [id, v] of pairs(ledger)) {
		const e = v as LedgerEntry;
		if (e.dir === "hold") {
			const kept = claimKept(out, id as string, now);
			out = kept.ok ? kept.ledger : setEntry(out, id as string, { ...e, dir: "kept", holdUntil: undefined, at: now });
		}
	}
	const res: Ledger = {};
	for (const [id, v] of pairs(out)) {
		const key = id as string;
		const e = v as LedgerEntry;
		if (e.dir === "in" && e.stage === "pending") {
			if (confirmed[key] === true) {
				res[key] = { ...e, stage: "done" };
			} else if (now - e.at < PENDING_GRACE_SECONDS) {
				res[key] = { ...e };
			}
			continue;
		}
		res[key] = { ...e };
	}
	return prune(res, now, receipts);
}

/** Reads a raw DataStore value as a Ledger. Entries with a wrong shape are dropped. */
export function parseLedger(raw: unknown): Ledger {
	const out: Ledger = {};
	if (!typeIs(raw, "table")) return out;
	for (const [k, v] of pairs(raw as Record<string, unknown>)) {
		if (!typeIs(v, "table")) continue;
		const e = v as Record<string, unknown>;
		const tid = e.tid;
		const dir = e.dir;
		const charId = e.charId;
		const from = e.from;
		const to = e.to;
		const at = e.at;
		const stage = e.stage;
		if (!typeIs(tid, "string") || !typeIs(charId, "string") || !typeIs(dir, "string")) continue;
		if (!typeIs(from, "number") || !typeIs(to, "number") || !typeIs(at, "number")) continue;
		if (stage !== "pending" && stage !== "done") continue;
		if (!DIRS.includes(dir as LedgerDir)) continue;
		const entry: LedgerEntry = { tid, dir: dir as LedgerDir, charId, from, to, at, stage };
		if (typeIs(e.holdUntil, "number")) entry.holdUntil = e.holdUntil;
		if (typeIs(e.value, "number") && e.value >= 0) entry.value = e.value;
		if (e.reclaim === true) entry.reclaim = true;
		if (typeIs(e.mutationId, "string")) entry.mutationId = e.mutationId;
		out[k as string] = entry;
	}
	return out;
}

export function canDeliver(p: Profile, charId: string, tier: string, now: number, reclaim = false) {
	return reclaim || (p.thefts[theftKey(charId, tier, now)] ?? 0) < 3;
}

export function theftKey(charId: string, tier: string, now: number) {
	return `${math.floor(now / 86400)}:${charId}:${tier}`;
}

// Save receipt acknowledgement together with the inventory. Consumed copies must never be granted again.
export function accountTransfers(p: Profile, ledger: Ledger, now: number, npc = false) {
	const replay: Ledger = {};
	const today = tostring(math.floor(now / 86400)) + ":";
	for (const [key] of pairs(p.thefts)) if ((key as string).sub(1, today.size()) !== today) delete p.thefts[key as string];
	// Only settleOnJoin sees the full ledger and can safely retire acknowledged receipts.
	p.revenge = p.revenge.filter(t => t.at + 600 > now);
	for (const [key, raw] of pairs(ledger)) {
		const e = raw as LedgerEntry;
		const uid = key as string;
		if (e.dir === "out" && !e.reclaim && e.at + 600 > now && !p.revenge.some(t => t.generalUid === uid && t.at === e.at))
			p.revenge.push({ thiefId: e.to, thiefName: tostring(e.to), generalUid: uid, charId: e.charId, at: e.at });
		if (e.dir === "in" && e.stage === "done") {
			if (p.receipts[e.tid] !== undefined) continue;
			p.receipts[e.tid] = e.at;
			if (!npc && !e.reclaim) advanceSkill(p.skillQuests, "flying");
			if (e.reclaim) p.revenge = p.revenge.filter(t => t.generalUid !== uid);
			else if (math.floor(e.at / 86400) === math.floor(now / 86400)) {
				const k = theftKey(e.charId, e.mutationId ?? "normal", e.at);
				p.thefts[k] = (p.thefts[k] ?? 0) + 1;
			}
		}
		replay[uid] = e;
	}
	p.generals = applyLedger(p.generals, replay);
}

export function selfTestTransfer(): string[] {
	const fails: string[] = [];
	const expect = (ok: boolean, name: string): void => {
		if (!ok) fails.push(name);
	};
	const info: TransferInfo = { charId: "zhaoyun", from: 1, to: 2, mutationId: "normal" };
	const gen: OwnedGeneral = { uid: "g1", instanceId: "g1", charId: "zhaoyun", mutationId: "normal", bound: false, isStarter: false, gotAt: 0 };
	const empty: Ledger = {};

	const first = claimOut(empty, "g1", "t1", 100, info);
	expect(first.ok, "claimOut: no entry, the first claim wins");
	expect(claimOut(first.ledger, "g1", "t1", 101, info).ok, "claimOut: the same tid again (resend) is ok");
	expect(!claimOut(first.ledger, "g1", "t2", 101, info).ok, "claimOut: a different tid is rejected");

	const held = markHold(empty, "g1", "t1", 100, 160, info);
	const kept = claimKept(held, "g1", 120);
	expect(kept.ok && kept.ledger["g1"].dir === "kept", "claimKept: an unexpired hold becomes kept when the owner comes back");
	expect(!claimOut(kept.ledger, "g1", "t1", 130, info).ok, "kept beats a late delivery");

	expect(!claimOut(held, "g1", "t1", 160, info, true).ok, "expired hold");
	expect(!claimOut(held, "g1", "other", 110, info, true).ok, "foreign hold");
	expect(!claimOut(empty, "g1", "t1", 110, info, true).ok, "missing hold");
	const returned = settleOnLoad(held, 161, {});
	expect(!claimOut(returned, "g1", "t1", 162, info, true).ok && claimOut(returned, "g1", "new", 162, info).ok, "rejoin fences previous carry");
	const delivered = claimOut(held, "g1", "t1", 130, info);
	expect(delivered.ok, "hold: a delivery inside the hold wins");
	expect(!claimKept(delivered.ledger, "g1", 131).ok, "delivery beats a late kept");
	expect(!claimKept(held, "g1", 200).ok, "claimKept: an expired hold does not become kept");

	const receivedDone = addIn(empty, "g1", "t1", "done", 130, info).ledger;
	expect(prune(receivedDone, LEDGER_KEEP_SECONDS + 200).g1 !== undefined, "unacknowledged delivery survives long absence");
	const once = applyLedger([], receivedDone);
	const twice = applyLedger(once, receivedDone);
	expect(once.size() === 1 && twice.size() === 1 && twice[0].instanceId === "g1", "applyLedger: a done receipt adds the general once; applying again changes nothing");
	const ownerAfter = applyLedger([gen], delivered.ledger);
	expect(ownerAfter.size() === 0 && applyLedger(ownerAfter, delivered.ledger).size() === 0, "applyLedger: an out entry removes the general; applying again changes nothing");
	const receivedPending = addIn(empty, "g1", "t1", "pending", 130, info).ledger;
	expect(applyLedger([], receivedPending).size() === 0, "applyLedger: a pending receipt is not added");
	expect(addIn(receivedPending, "g1", "t1", "pending", 131, info).ok, "addIn: the same tid again is idempotent");
	expect(!addIn(receivedPending, "g1", "t2", "pending", 131, info).ok, "addIn: a pending receipt blocks a different tid");
	expect(addIn(receivedPending, "g1", "t1", "done", 131, info).ledger["g1"].stage === "done", "addIn: the same tid marked done");

	const pruned = prune(
		{
			g1: { ...first.ledger["g1"], dir: "in", at: 0 },
			g2: { ...first.ledger["g1"], dir: "in", at: 1000000 },
			g3: { ...first.ledger["g1"], dir: "out", at: 0 },
		} as Ledger,
		LEDGER_KEEP_SECONDS + 100, { t1: 0 },
	);
	expect(pruned["g1"] === undefined && pruned["g2"] !== undefined && pruned["g3"] !== undefined, "prune: old entries dropped except out, newer kept");

	const pendingOld = addIn(empty, "g1", "t1", "pending", 0, info).ledger;
	const settledNoConfirm = settleOnLoad(pendingOld, PENDING_GRACE_SECONDS + 1, {});
	expect(settledNoConfirm["g1"] === undefined, "settleOnLoad: an old pending receipt the giver does not confirm is dropped");
	const settledConfirm = settleOnLoad(pendingOld, PENDING_GRACE_SECONDS + 1, { g1: true });
	expect(settledConfirm["g1"] !== undefined && settledConfirm["g1"].stage === "done", "settleOnLoad: a confirmed pending receipt becomes done");
	const settledYoung = settleOnLoad(pendingOld, 10, {});
	expect(settledYoung["g1"] !== undefined && settledYoung["g1"].stage === "pending", "settleOnLoad: a young pending receipt is kept");

	return fails;
}
