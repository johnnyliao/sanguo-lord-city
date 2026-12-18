// City gate lock (城門上鎖) state machine. Pure functions: callers pass `now` in seconds and store the returned state.
// open -> tryLock -> locked -> (time up, or unlock) -> forcedOpen -> (time up) -> open.
// tick returns the same object when nothing changed, so callers can compare by reference.
import { FORCED_OPEN_SECONDS, LOCK_SECONDS } from "shared/city";

export type GateState = { kind: "open" } | { kind: "locked"; until: number } | { kind: "forcedOpen"; until: number };

export const GATE_OPEN: GateState = { kind: "open" };

export interface GateResult {
	state: GateState;
	/** true when the call changed the gate. */
	ok: boolean;
}

/** Locks an open gate for LOCK_SECONDS. Refused in any other state. */
export function tryLock(state: GateState, now: number): GateResult {
	if (state.kind !== "open") return { state, ok: false };
	return { state: { kind: "locked", until: now + LOCK_SECONDS }, ok: true };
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
