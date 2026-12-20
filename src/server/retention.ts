import type { OwnedGeneral } from "shared/city";

const analytics = game.GetService("AnalyticsService");
const studio = game.GetService("RunService").IsStudio();
const DAY = 86400;
const CHASE_SECONDS = 60;
const EXIT_SECONDS = 120;
const CHASE_DISTANCE = 6;
const MAX_SAMPLE_DISTANCE = 10;
const MIN_ALIGNMENT = 0.65;

type Cohort = "new" | "returning" | "unknown";
type EventName = "GeneralTaken" | "Chase60s" | "GeneralRecovered" | "Exit120s" | "FourthSlotDays";

// The permanently bound starter is the earliest reliable timestamp in v5.
function age(generals: OwnedGeneral[], now: number) {
	const start = generals.find((g) => g.isStarter)?.gotAt;
	return start !== undefined && start > 0 && start <= now ? now - start : undefined;
}

function log(player: Player, event: EventName, group: Cohort, value = 1) {
	if (studio) {
		print(`[retention] ${event} ${group} ${value}`);
		return;
	}
	const [ok, err] = pcall(() => analytics.LogCustomEvent(player, event, value, {
		[Enum.AnalyticsCustomFieldKeys.CustomField01.Name]: group,
	}));
	if (!ok) warn(`[retention] ${event} failed: ${err}`);
}

// Call after a successful capacity upgrade. Occupied stands can decrease and are never an unlock.
export function recordSlotUpgrade(player: Player, generals: OwnedGeneral[], before: number, after: number, now = os.time()) {
	if (before >= 4 || after < 4) return;
	const seconds = age(generals, now);
	if (seconds !== undefined) log(player, "FourthSlotDays", seconds < DAY ? "new" : "returning", seconds / DAY);
}

// Keep each exit window independent, even if delivery or recovery finishes first.
const pending = new Set<TheftObservation>();

export function recordDeparture(player: Player, now = os.clock()) {
	for (const entry of pending) {
		if (entry.owner !== player) continue;
		pending.delete(entry);
		if (now - entry.started <= EXIT_SECONDS) log(player, "Exit120s", entry.group);
	}
}

export class TheftObservation {
	readonly group: Cohort;
	private chased = false;
	private recovered = false;
	private last?: Vector3;
	private distance = 0;

	constructor(readonly owner: Player, generals: OwnedGeneral[], readonly started = os.clock()) {
		const seconds = age(generals, os.time());
		this.group = seconds === undefined ? "unknown" : seconds < DAY ? "new" : "returning";
		pending.add(this);
		task.delay(EXIT_SECONDS, () => pending.delete(this));
		log(owner, "GeneralTaken", this.group);
	}

	private chase(now: number) {
		if (this.chased || now - this.started > CHASE_SECONDS) return;
		this.chased = true;
		log(this.owner, "Chase60s", this.group);
	}

	// Project only the owner's own horizontal movement. A thief approaching a stationary owner does not count.
	sample(position: Vector3 | undefined, target: Vector3, now = os.clock()) {
		if (this.chased || this.recovered || now - this.started > CHASE_SECONDS) return;
		const previous = this.last;
		this.last = position;
		if (!previous || !position) {
			this.distance = 0;
			return;
		}
		const movement = position.sub(previous).mul(new Vector3(1, 0, 1));
		const toward = target.sub(previous).mul(new Vector3(1, 0, 1));
		const advance = toward.Magnitude > 0 ? movement.Dot(toward.Unit) : 0;
		if (movement.Magnitude > MAX_SAMPLE_DISTANCE || advance <= movement.Magnitude * MIN_ALIGNMENT) {
			this.distance = 0;
			return;
		}
		this.distance += advance;
		if (this.distance >= CHASE_DISTANCE) this.chase(now);
	}

	hit(freed: boolean, now = os.clock()) {
		if (this.recovered) return;
		this.chase(now);
		if (!freed) return;
		this.recovered = true;
		log(this.owner, "GeneralRecovered", this.group);
	}
}
