// Scheduled world events (主公城池): 黃巾之亂 (rebel), 名將降臨 (general), 雷暴降臨 (storm). Pure: `now` is unix seconds
// (Workspace.GetServerTimeNow) passed in by the caller. server/worldEvents.ts runs them.
import { CAMP_RADIUS, polarAt, WILD_ZONES, type WildZone } from "shared/mapLayout";
import { STORM_SECONDS } from "shared/mutationRules";

export type WorldEventId = "rebel" | "general" | "storm";
export const WORLD_EVENT_IDS: WorldEventId[] = ["rebel", "general", "storm"];
export const WORLD_EVENT_NAMES: Record<WorldEventId, string> = { rebel: "黃巾之亂", general: "名將降臨", storm: "雷暴降臨" };

export interface WorldEventOccurrence {
	id: WorldEventId;
	slot: number;
	startsAt: number;
	endsAt: number;
}

const REBEL_PERIOD = 600;
const REBEL_OFFSET = 0;
const REBEL_SECONDS = 180;
const GENERAL_PERIOD = 900;
const GENERAL_OFFSET = 240;
const GENERAL_SECONDS = 300;
const STORM_PERIOD = 1800;
const STORM_MIN_OFFSET = 300;
const STORM_MAX_OFFSET = 1500;
/** How long each kind of event lasts, in seconds. */
export const WORLD_EVENT_SECONDS: Record<WorldEventId, number> = { rebel: REBEL_SECONDS, general: GENERAL_SECONDS, storm: STORM_SECONDS };

function periodic(id: WorldEventId, period: number, offset: number, seconds: number, now: number): WorldEventOccurrence {
	let slot = math.floor((now - offset) / period);
	if (now >= offset + slot * period + seconds) slot++;
	const startsAt = offset + slot * period;
	return { id, slot, startsAt, endsAt: startsAt + seconds };
}

/** The storm of window `window` (window = floor(now / 1800)); its start is seeded by the window index. */
function stormWindow(window: number): WorldEventOccurrence {
	const startsAt = window * STORM_PERIOD + new Random(window).NextInteger(STORM_MIN_OFFSET, STORM_MAX_OFFSET);
	return { id: "storm", slot: window, startsAt, endsAt: startsAt + STORM_SECONDS };
}

/** The occurrence active at `now`, or else the next one to start. */
export function occurrence(id: WorldEventId, now: number): WorldEventOccurrence {
	if (id === "rebel") return periodic(id, REBEL_PERIOD, REBEL_OFFSET, REBEL_SECONDS, now);
	if (id === "general") return periodic(id, GENERAL_PERIOD, GENERAL_OFFSET, GENERAL_SECONDS, now);
	const window = math.floor(now / STORM_PERIOD);
	const current = stormWindow(window);
	return now >= current.endsAt ? stormWindow(window + 1) : current;
}

/** Zone of an occurrence. General is shifted by one so it differs from rebel in the same slot. */
export function zoneOf(id: WorldEventId, slot: number): WildZone {
	const shift = id === "general" ? 1 : 0;
	return WILD_ZONES[(slot + shift) % WILD_ZONES.size()];
}

/** Centre of a rebel or general event in its zone (rebel on the zone's 50 degree line, general on 70). */
export function eventPosition(id: "rebel" | "general", zone: WildZone): Vector3 {
	return polarAt(CAMP_RADIUS, zone.startDeg + (id === "rebel" ? 50 : 70));
}

/** Failure labels of the schedule rules; empty when all pass. */
export function selfTestWorldEvents(): string[] {
	const failures = new Array<string>();
	const check = (ok: boolean, label: string) => {
		if (!ok) failures.push(label);
	};

	const rebelStart = 1000 * REBEL_PERIOD;
	check(occurrence("rebel", rebelStart).startsAt === rebelStart, "rebel start");
	check(occurrence("rebel", rebelStart + REBEL_SECONDS - 1).startsAt === rebelStart, "rebel last second");
	check(occurrence("rebel", rebelStart + REBEL_SECONDS).startsAt === rebelStart + REBEL_PERIOD, "rebel at endsAt");
	check(occurrence("rebel", rebelStart + REBEL_PERIOD - 1).startsAt === rebelStart + REBEL_PERIOD, "rebel before next");
	check(occurrence("rebel", rebelStart - 1).startsAt === rebelStart, "rebel just before start");
	for (let k = 0; k < 50; k++) {
		const at = k * REBEL_PERIOD + REBEL_OFFSET;
		check(occurrence("rebel", at).startsAt === at, `rebel periodic ${k}`);
		check(occurrence("rebel", at + REBEL_SECONDS).startsAt === at + REBEL_PERIOD, `rebel next ${k}`);
	}

	const generalStart = 1000 * GENERAL_PERIOD + GENERAL_OFFSET;
	check(occurrence("general", generalStart).startsAt === generalStart, "general start");
	check(occurrence("general", generalStart + GENERAL_SECONDS - 1).startsAt === generalStart, "general last second");
	check(occurrence("general", generalStart + GENERAL_SECONDS).startsAt === generalStart + GENERAL_PERIOD, "general at endsAt");
	check(occurrence("general", generalStart + GENERAL_PERIOD - 1).startsAt === generalStart + GENERAL_PERIOD, "general before next");
	check(occurrence("general", generalStart - 1).startsAt === generalStart, "general just before start");
	for (let k = 0; k < 50; k++) {
		const at = k * GENERAL_PERIOD + GENERAL_OFFSET;
		check(occurrence("general", at).startsAt === at, `general periodic ${k}`);
		check(occurrence("general", at + GENERAL_SECONDS).startsAt === at + GENERAL_PERIOD, `general next ${k}`);
	}

	for (let w = 0; w < 200; w++) {
		const base = w * STORM_PERIOD;
		const occ = occurrence("storm", base);
		check(occ.slot === w, `storm slot ${w}`);
		check(occ.startsAt >= base + STORM_MIN_OFFSET && occ.startsAt <= base + STORM_MAX_OFFSET, `storm offset ${w}`);
		check(occ.endsAt - occ.startsAt === STORM_SECONDS, `storm length ${w}`);
		check(occ.endsAt <= base + STORM_PERIOD, `storm inside window ${w}`);
		check(occurrence("storm", base).startsAt === occ.startsAt, `storm deterministic ${w}`);
		check(occurrence("storm", occ.startsAt).startsAt === occ.startsAt, `storm start ${w}`);
		check(occurrence("storm", occ.endsAt - 1).startsAt === occ.startsAt, `storm last second ${w}`);
		check(occurrence("storm", occ.endsAt).slot === w + 1, `storm at endsAt ${w}`);
		check(occurrence("storm", base + STORM_PERIOD - 1).slot === w + 1, `storm one per window ${w}`);
	}

	for (let slot = 0; slot < 6; slot++) {
		for (const id of WORLD_EVENT_IDS) {
			const zone = zoneOf(id, slot);
			check(zone.id === "xuchang" || zone.id === "taoyuan" || zone.id === "chibi", `zone ${id} ${slot}`);
		}
		check(zoneOf("rebel", slot).id !== zoneOf("general", slot).id, `zone differs ${slot}`);
	}
	return failures;
}
