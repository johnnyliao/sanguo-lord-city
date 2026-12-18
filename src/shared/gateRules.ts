// City gate lock (城門上鎖) state machine. Pure functions: callers pass `now` in seconds and store the returned state.
// open -> tryLock -> locked -> (time up, or unlock) -> forcedOpen -> (time up) -> open.
// tick returns the same object when nothing changed, so callers can compare by reference.
import { AUTO_LOCK_SECONDS, FORCED_OPEN_SECONDS, LOCK_BASE_SECONDS, LOCK_MAX_SECONDS, LOCK_PER_LEVEL_SECONDS } from "shared/city";

export type GateState = { kind: "open" } | { kind: "locked"; until: number } | { kind: "forcedOpen"; until: number };

export const GATE_OPEN: GateState = { kind: "open" };

export interface GateResult {
	state: GateState;
	/** true when the call changed the gate. */
	ok: boolean;
}

/** Seconds a manual lock lasts at a city level: LOCK_BASE_SECONDS at level 1, LOCK_PER_LEVEL_SECONDS more per level, capped. */
export function lockSecondsFor(level: number): number {
	return math.min(LOCK_BASE_SECONDS + (level - 1) * LOCK_PER_LEVEL_SECONDS, LOCK_MAX_SECONDS);
}

/** Locks an open gate for `seconds`. Refused in any other state. */
export function tryLock(state: GateState, now: number, seconds: number): GateResult {
	if (state.kind !== "open") return { state, ok: false };
	return { state: { kind: "locked", until: now + seconds }, ok: true };
}

/** Manual unlock: a locked gate is forced open for FORCED_OPEN_SECONDS. Refused in any other state. */
export function unlock(state: GateState, now: number): GateResult {
	if (state.kind !== "locked") return { state, ok: false };
	return { state: { kind: "forcedOpen", until: now + FORCED_OPEN_SECONDS }, ok: true };
}

/** Advances timed transitions up to now: locked -> forcedOpen -> open. The forced-open time starts when the lock ran out. */
export function tick(state: GateState, now: number): GateState {
	let moved = state;
	if (moved.kind === "locked" && now >= moved.until) moved = { kind: "forcedOpen", until: moved.until + FORCED_OPEN_SECONDS };
	if (moved.kind === "forcedOpen" && now >= moved.until) moved = GATE_OPEN;
	return moved;
}

/** Runs the gate checks above. Returns one message per failed check (an empty array means all passed). */
export function selfTestGate(): string[] {
	const fails: string[] = [];
	const expect = (ok: boolean, name: string): void => {
		if (!ok) fails.push(name);
	};

	expect(lockSecondsFor(1) === 60, "lockSecondsFor: city level 1 locks for 60 s");
	expect(lockSecondsFor(2) === 70, "lockSecondsFor: city level 2 locks for 70 s");
	expect(lockSecondsFor(19) === 240, "lockSecondsFor: city level 19 locks for 240 s");
	expect(lockSecondsFor(20) === 250, "lockSecondsFor: city level 20 reaches the 250 s cap");
	expect(lockSecondsFor(30) === 250, "lockSecondsFor: the cap holds above level 20");

	const auto = tryLock(GATE_OPEN, 100, AUTO_LOCK_SECONDS);
	expect(auto.ok && auto.state.kind === "locked" && auto.state.until === 130, "tryLock: the automatic lock runs 30 s");
	expect(tryLock(GATE_OPEN, 100, 60).ok, "tryLock: an open gate locks");
	if (auto.state.kind === "locked") {
		expect(!tryLock(auto.state, 101, 60).ok, "tryLock: a locked gate cannot be locked again");
	}
	const forced = tick({ kind: "locked", until: 130 }, 130);
	expect(forced.kind === "forcedOpen" && forced.until === 145, "tick: the lock runs out into 15 s forced open");
	expect(tick(forced, 144).kind === "forcedOpen", "tick: forced open lasts until its time");
	expect(tick(forced, 145).kind === "open", "tick: forced open ends in open");

	return fails;
}
