// Studio only, run by tools/qa-transfer.py: real ledger and session code against the simulated store, with a failure injected at every write of
// a theft. After both lords log in again, exactly one of them must own the general. Not loaded by the game.
import type { OwnedGeneral } from "shared/city";
import { defaultProfile, type Profile } from "shared/profileTypes";
import { accountTransfers, type LedgerEntry, type TransferInfo } from "shared/transferRules";
import { checkedProfile, claimOnce, writeSession } from "./profile";
import { planFaults, SIMULATED, type Fault } from "./stores";
import { commitTransfer, LEDGER_STORE, ledgerKey, read, settleOnJoin, writeHold } from "./transferLedger";

const UID = "g1";
// Simulated store only, so these ids never meet a real save. Positive: saves drop records that name a negative id.
let nextId = 880000000000;

interface Lord {
	id: number;
	key: string;
	server: string;
	p: Profile;
}

function login(id: number, server: string): Lord | undefined {
	const key = "u_" + tostring(id);
	const claim = claimOnce(key, server);
	if (claim.kind !== "ok" || claim.busy) return undefined;
	const lord = { id, key, server, p: checkedProfile(key, claim.value) };
	assert(settleOnJoin({ UserId: id } as Player, lord.p), "settle failed");
	assert(save(lord, false), "save after settle failed");
	return lord;
}

function save(lord: Lord, release: boolean): boolean {
	const w = writeSession(lord.key, lord.server, checkedProfile(lord.key, lord.p), release);
	return !w.locked && w.result.kind === "ok";
}

const owns = (l: Lord): number => l.p.generals.filter((g) => g.uid === UID).size();

function pair(): [Lord, Lord, TransferInfo] {
	nextId += 2;
	// Read before the first yield: the cases run at the same time.
	const id = nextId;
	const owner = login(id, "A")!;
	const thief = login(id + 1, "A")!;
	const gen: OwnedGeneral = {
		uid: UID, instanceId: UID, charId: "zhaoyun", mutationId: "gold", bound: false, isStarter: false, gotAt: 1,
	};
	owner.p.generals.push(gen);
	assert(save(owner, false) && save(thief, false), "setup save failed");
	return [owner, thief, { charId: "zhaoyun", from: owner.id, to: thief.id, mutationId: "gold", value: 37 }];
}

/** Both leave server A (their last save is the one from before the theft when `crash`) and log in on server B, twice. */
function rejoin(owner: Lord, thief: Lord, crash: boolean): [Lord, Lord] {
	if (crash) {
		// The crashed server never saves again; its lock is released here instead of waiting for it to expire.
		for (const l of [owner, thief]) {
			const old = claimOnce(l.key, "A");
			assert(old.kind === "ok", "crash setup");
			l.p = checkedProfile(l.key, old.value);
		}
	}
	assert(login(owner.id, "B") === undefined, "server B loaded a save that server A still holds");
	assert(save(owner, true) && save(thief, true), "release failed");
	for (const server of ["B", "C"]) {
		owner = login(owner.id, server)!;
		thief = login(thief.id, server)!;
		assert(save(owner, true) && save(thief, true), "second release failed");
	}
	return [owner, thief];
}

const PLANS: [string, Fault[]][] = [
	["fail once", ["before"]],
	["lost reply", ["after"]],
	["conflict", ["conflict"]],
	["dead", ["before", "before", "before"]],
	["written but always failing", ["after", "after", "after"]],
];

export function runTransferTest(): { cases: number; moved: number; fails: string[] } {
	assert(SIMULATED, "studio only");
	const fails: string[] = [];
	let cases = 0;
	let moved = 0;
	let running = 0;
	const run = (name: string, body: () => void): void => {
		cases++;
		running++;
		task.spawn(() => {
			const [ok, err] = pcall(body);
			if (!ok) fails.push(`${name}: ${tostring(err)}`);
			running--;
		});
	};

	for (const step of ["receipt", "claim", "done"])
		for (const [planName, plan] of PLANS)
			for (const offline of [false, true])
				for (const crash of [false, true])
					run(`${step}/${planName}/${offline ? "owner left" : "owner here"}/${crash ? "crash" : "leave"}`, () => {
						let [owner, thief, info] = pair();
						const now = os.time();
						if (offline) assert(writeHold(owner.id, UID, "t1", now, now + 60, info), "hold not written");
						if (step === "claim") planFaults(LEDGER_STORE, ledgerKey(owner.id), plan);
						else planFaults(LEDGER_STORE, ledgerKey(thief.id), step === "done" ? ["none", ...plan] : plan);
						const r = commitTransfer(UID, "t1", info, now, 90, offline);
						if (r.kind === "moved") {
							moved++;
							accountTransfers(owner.p, { [UID]: r.out }, now);
							accountTransfers(thief.p, { [UID]: r.received }, now);
						}
						assert(r.kind === "moved" || (plan.size() === 3 && step !== "done"), "should have been delivered, got " + r.kind);
						[owner, thief] = rejoin(owner, thief, crash);
						assert(owns(owner) + owns(thief) === 1, `copies: owner ${owns(owner)}, thief ${owns(thief)}`);
						if (r.kind === "moved") assert(owns(thief) === 1 && owner.p.revenge.size() === 1, "thief copy or revenge token wrong");
						const count = thief.p.thefts;
						let stolen = 0;
						for (const [, n] of pairs(count)) stolen += n;
						assert(stolen === owns(thief), "daily theft count wrong");
					});

	run("owner returns first", () => {
		let [owner, thief, info] = pair();
		const now = os.time();
		assert(writeHold(owner.id, UID, "t1", now, now + 60, info) && save(owner, true), "leave failed");
		owner = login(owner.id, "B")!;
		assert(commitTransfer(UID, "t1", info, now, 90, true).kind === "refused", "late delivery accepted");
		const left = read(thief.id);
		assert(left.kind === "ok" && left.ledger[UID] === undefined, "refused receipt left behind");
		assert(owns(owner) === 1 && owns(thief) === 0, "owner lost the general");
	});

	run("owner returns during delivery", () => {
		const [owner, thief, info] = pair();
		const now = os.time();
		assert(writeHold(owner.id, UID, "t1", now, now + 60, info) && save(owner, true), "leave failed");
		let result: string | undefined;
		task.spawn(() => {
			result = commitTransfer(UID, "t1", info, now, 90, true).kind;
		});
		const back = login(owner.id, "B")!;
		while (result === undefined) task.wait();
		assert(save(thief, true), "thief release failed");
		const other = login(thief.id, "B")!;
		assert(owns(back) + owns(other) === 1 && (result === "moved") === (owns(other) === 1), "race duplicated or lost the general");
	});

	run("used revenge pass survives rejoin", () => {
		let [owner, thief, info] = pair();
		// Delivery starts one second before the owner's record is written, as on a live server.
		const now = os.time();
		planFaults(LEDGER_STORE, ledgerKey(owner.id), ["before", "before"]);
		const r = commitTransfer(UID, "t1", info, now, 90, false);
		if (r.kind !== "moved") error("not delivered");
		assert((r.out as LedgerEntry).at > now, "setup: clock did not move");
		accountTransfers(owner.p, { [UID]: r.out }, now);
		accountTransfers(thief.p, { [UID]: r.received }, now);
		owner.p.revenge[0].usedPass = true;
		[owner, thief] = rejoin(owner, thief, false);
		assert(owner.p.revenge.size() === 1 && owner.p.revenge[0].usedPass === true, `tokens ${owner.p.revenge.size()}`);
	});

	while (running > 0) task.wait();
	return { cases, moved, fails };
}
