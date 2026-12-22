// Server: opens the DataStores. Live servers get the real one. Studio gets a stand-in that never touches live data but behaves like
// it: calls yield, values are stored as JSON, and tests can make a call fail before or after its write (planFaults).
// Callers must use this instead of DataStoreService, so that Studio runs the same save code as a live server.
const DataStoreService = game.GetService("DataStoreService");
const HttpService = game.GetService("HttpService");

/** none: normal. before: fails, nothing written. after: written, but the caller sees an error. conflict: the transform runs twice. */
export type Fault = "none" | "before" | "after" | "conflict";
type Transform = (old: unknown) => LuaTuple<[newValue?: unknown]>;
export interface Store {
	UpdateAsync(key: string, transform: Transform): void;
}

export const SIMULATED = game.GetService("RunService").IsStudio();
const LATENCY = 0.1;

const rows = new Map<string, string>();
const faults = new Map<string, Fault[]>();

/** Tests only: the outcome of the next calls on one key, in order. Later calls are normal. */
export function planFaults(store: string, key: string, plan: Fault[]): void {
	assert(SIMULATED, "studio only");
	faults.set(store + "/" + key, [...plan]);
}

class SimulatedStore implements Store {
	constructor(private name: string) {}

	private decode(id: string): unknown {
		const raw = rows.get(id);
		return raw === undefined ? undefined : HttpService.JSONDecode(raw);
	}

	UpdateAsync(key: string, transform: Transform): void {
		const id = this.name + "/" + key;
		const fault = faults.get(id)?.shift() ?? "none";
		task.wait(LATENCY);
		if (fault === "before") error("simulated: request failed");
		if (fault === "conflict") transform(this.decode(id));
		const [value] = transform(this.decode(id));
		if (value !== undefined) rows.set(id, HttpService.JSONEncode(value));
		if (fault === "after") error("simulated: timeout after write");
	}
}

export function openStore(name: string): Store {
	if (SIMULATED) return new SimulatedStore(name);
	const live = DataStoreService.GetDataStore(name);
	return {
		UpdateAsync(key, transform) {
			live.UpdateAsync<unknown, unknown>(key, transform as never);
		},
	};
}
