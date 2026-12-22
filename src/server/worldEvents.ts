// Scheduled world events (shared/worldEvents.ts): 黃巾之亂 (rebel) and 名將降臨 (general) at their zone, 雷暴降臨 (storm)
// starts the thunderstorm through captureService. Each slot runs at most once per server. Rebel and general publish
// Workspace attributes Event_<id>_Until and Event_<id>_Zone for the HUD (client/worldEvent.client.ts).
import { getCityRemotes } from "shared/cityNet";
import { RAW_CHARACTERS } from "shared/combat/data";
import { eventPosition, occurrence, selfTestWorldEvents, WORLD_EVENT_IDS, WORLD_EVENT_SECONDS, zoneOf, type WorldEventId, type WorldEventOccurrence } from "shared/worldEvents";
import { offerCapture, prepareCapture } from "./captureService";
import { pushRoster } from "./displayService";
import { finishFight } from "./contribution";
import { EnemyDefeated, spawnBandit, spawnWildGeneral, withdrawGuard, type EnemyKind } from "./enemies";
import { getProfile, updateProfile } from "./profile";

const Workspace = game.GetService("Workspace");
const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const remotes = getCityRemotes();

const selfTestFails = selfTestWorldEvents();
print(`[worldEvents] self-test ${selfTestFails.size() === 0 ? "passed" : "FAILED: " + selfTestFails.join(", ")}`);

const TICK = 1;
/** A server starting mid-event joins a rebel or general event only with at least this many seconds left. */
const JOIN_MIN_REMAINING = 60;
/** A server starting mid-storm joins only this early (the storm always runs its full length). */
const STORM_JOIN_ELAPSED = 5;
const REBEL_WAVES = 3;
const REBEL_WAVE_SIZE = 8;
const REBEL_ELITES = 2;
const REBEL_WAVE_SECONDS = 45;
const REBEL_RING = 14;
const REBEL_MIN_KILLS = 3;
const REBEL_REWARD = 50;
const GENERAL_HP_MULT = 3;
const GENERAL_EXTENSION = 60;
const PILLAR_HEIGHT = 200;
const PILLAR_WIDTH = 10;
const PILLAR_TRANSPARENCY = 0.4;
/** Gap under the beam, so it never hides the general or the fight at the centre. */
const PILLAR_LIFT = 20;
const PILLAR_COLOR = { rebel: Color3.fromRGB(255, 170, 40), general: Color3.fromRGB(200, 140, 255) };

type RunId = "rebel" | "general";

interface Run {
	id: RunId;
	centre: Vector3;
	endsAt: number;
	extended: boolean;
	pillar: Model;
	// rebel: waves launched so far, the current wave's living count, bandits still being built, living bandits -> wave.
	wave: number;
	waveStart: number;
	waveLeft: number;
	pending: number;
	living: Map<Model, number>;
	kills: Map<Player, number>;
	// general: the wild general out now.
	model: Model | undefined;
	charId: string;
}

/** The active run of each kind. */
const runs = new Map<RunId, Run>();
/** Enemies of active runs (the general, every rebel bandit) back to their run. */
const runOf = new Map<Model, Run>();
/** Slots already started (`id:slot`). */
const started = new Set<string>();

function runKind(value: unknown): RunId | undefined {
	if (value === "rebel" || value === "general") return value;
	return undefined;
}

/** The light pillar, in a persistent model so it also reaches players too far away to stream that area in. */
function makePillar(id: RunId, centre: Vector3): Model {
	const model = new Instance("Model");
	model.Name = "WorldEventPillar";
	model.ModelStreamingMode = Enum.ModelStreamingMode.Persistent;
	const pillar = new Instance("Part");
	pillar.Name = "Beam";
	pillar.Shape = Enum.PartType.Cylinder;
	pillar.Anchored = true;
	pillar.CanCollide = false;
	pillar.CanTouch = false;
	pillar.CanQuery = false;
	pillar.CastShadow = false;
	pillar.Material = Enum.Material.Neon;
	pillar.Color = PILLAR_COLOR[id];
	pillar.Transparency = PILLAR_TRANSPARENCY;
	pillar.Size = new Vector3(PILLAR_HEIGHT, PILLAR_WIDTH, PILLAR_WIDTH);
	// The cylinder's axis is X; a 90 degree roll stands it up.
	pillar.CFrame = new CFrame(centre.add(new Vector3(0, PILLAR_LIFT + PILLAR_HEIGHT / 2, 0))).mul(CFrame.Angles(0, 0, math.pi / 2));
	pillar.Parent = model;
	model.Parent = Workspace;
	return model;
}

/** Ends a run now: clears its attributes and pillar, and withdraws every enemy still out. */
function endRun(run: Run): void {
	if (runs.get(run.id) !== run) return;
	runs.delete(run.id);
	Workspace.SetAttribute(`Event_${run.id}_Until`, undefined);
	Workspace.SetAttribute(`Event_${run.id}_Zone`, undefined);
	run.pillar.Destroy();
	for (const [model] of run.living) {
		runOf.delete(model);
		withdrawGuard(model);
	}
	run.living.clear();
	const general = run.model;
	if (general !== undefined) {
		run.model = undefined;
		runOf.delete(general);
		withdrawGuard(general);
	}
}

function startRun(id: RunId, slot: number, endsAt: number): void {
	const zone = zoneOf(id, slot);
	const centre = eventPosition(id, zone);
	const run: Run = {
		id,
		centre,
		endsAt,
		extended: false,
		pillar: makePillar(id, centre),
		wave: 0,
		waveStart: 0,
		waveLeft: 0,
		pending: 0,
		living: new Map(),
		kills: new Map(),
		model: undefined,
		charId: "",
	};
	runs.set(id, run);
	Workspace.SetAttribute(`Event_${id}_Zone`, zone.id);
	Workspace.SetAttribute(`Event_${id}_Until`, endsAt);
	if (id === "general") spawnGeneral(run);
}

function launchWave(run: Run, now: number): void {
	run.wave++;
	run.waveStart = now;
	run.waveLeft = REBEL_WAVE_SIZE;
	const wave = run.wave;
	for (let i = 0; i < REBEL_WAVE_SIZE; i++) {
		const angle = ((i + wave * 0.5) * 2 * math.pi) / REBEL_WAVE_SIZE;
		const post = run.centre.add(new Vector3(math.cos(angle) * REBEL_RING, 0, math.sin(angle) * REBEL_RING));
		const kind: EnemyKind = wave === REBEL_WAVES && i >= REBEL_WAVE_SIZE - REBEL_ELITES ? "elite" : "normal";
		run.pending++;
		task.spawn(() => {
			// Home is the own post: a shared home would pile idle bandits up at the centre.
			const bandit = spawnBandit(post, post, undefined, kind);
			run.pending--;
			if (runs.get(run.id) !== run) {
				withdrawGuard(bandit);
				return;
			}
			run.living.set(bandit, wave);
			runOf.set(bandit, run);
		});
	}
}

function spawnGeneral(run: Run): void {
	const def = RAW_CHARACTERS[math.random(0, RAW_CHARACTERS.size() - 1)];
	run.charId = def.id;
	task.spawn(() => {
		prepareCapture(def.id);
		const model = spawnWildGeneral(run.centre, run.centre, def.id, { hpMult: GENERAL_HP_MULT, title: "名將" });
		if (runs.get(run.id) !== run) {
			withdrawGuard(model);
			return;
		}
		run.model = model;
		runOf.set(model, run);
	});
}

function rewardRebelWin(run: Run): void {
	for (const player of Players.GetPlayers()) {
		if ((run.kills.get(player) ?? 0) < REBEL_MIN_KILLS || getProfile(player) === undefined) continue;
		updateProfile(player, (p) => {
			p.coins += REBEL_REWARD;
		});
		pushRoster(player);
		remotes.StealAlert.FireClient(player, "info", `黃巾之亂平定！獎勵 ${REBEL_REWARD} 金`, "-");
	}
}

function updateRun(run: Run, now: number): void {
	if (run.id === "rebel") {
		if (run.wave < REBEL_WAVES && (run.wave === 0 || run.waveLeft <= 1 || now >= run.waveStart + REBEL_WAVE_SECONDS)) {
			launchWave(run, now);
		}
		if (run.wave >= REBEL_WAVES && run.pending === 0 && run.living.size() === 0) {
			rewardRebelWin(run);
			endRun(run);
			return;
		}
	} else {
		const general = run.model;
		// A general removed without a death ends the event (no capture).
		if (general !== undefined && general.Parent === undefined) {
			endRun(run);
			return;
		}
	}
	if (now < run.endsAt) return;
	const general = run.model;
	if (run.id === "general" && general !== undefined && !run.extended) {
		const hum = general.FindFirstChildOfClass("Humanoid");
		if (hum !== undefined && hum.Health < hum.MaxHealth) {
			run.extended = true;
			run.endsAt += GENERAL_EXTENSION;
			Workspace.SetAttribute(`Event_${run.id}_Until`, run.endsAt);
			return;
		}
	}
	endRun(run);
}

/** Starts the occurrence of `id` at `now` when it is active and not yet started, following the join rules. */
function startScheduled(id: WorldEventId, now: number): void {
	const occ: WorldEventOccurrence = occurrence(id, now);
	const key = `${id}:${occ.slot}`;
	if (started.has(key) || now < occ.startsAt || now >= occ.endsAt) return;
	if (id === "storm") {
		if (now - occ.startsAt > STORM_JOIN_ELAPSED) return;
		started.add(key);
		Workspace.SetAttribute("StartThunderstorm", true);
		return;
	}
	if (occ.endsAt - now < JOIN_MIN_REMAINING || runs.has(id)) return;
	started.add(key);
	startRun(id, occ.slot, occ.endsAt);
}

function tick(): void {
	const now = Workspace.GetServerTimeNow();
	const active: Run[] = [];
	for (const [, run] of runs) active.push(run);
	for (const run of active) updateRun(run, now);
	for (const id of WORLD_EVENT_IDS) startScheduled(id, now);
}

// One module-level connection: enemies of active runs map back to their run.
EnemyDefeated.Event.Connect((model: Model, killer: Player | undefined) => {
	const run = runOf.get(model);
	if (run === undefined) return;
	runOf.delete(model);
	if (run.id === "general") {
		run.model = undefined;
		const qualified = finishFight(model);
		const root = model.FindFirstChild("HumanoidRootPart");
		const battleId = model.GetAttribute("BattleId");
		if (root?.IsA("BasePart") && typeIs(battleId, "string")) offerCapture(qualified, run.charId, root.Position, battleId, true);
		endRun(run);
		return;
	}
	const wave = run.living.get(model);
	if (wave === undefined) return;
	run.living.delete(model);
	if (wave === run.wave) run.waveLeft--;
	if (killer !== undefined) run.kills.set(killer, (run.kills.get(killer) ?? 0) + 1);
});

if (RunService.IsStudio()) {
	// DevWorldEvent starts an event with its full duration; DevWorldEventEnd ends a rebel or general as if timed out.
	Workspace.GetAttributeChangedSignal("DevWorldEvent").Connect(() => {
		const value = Workspace.GetAttribute("DevWorldEvent");
		if (!typeIs(value, "string")) return;
		Workspace.SetAttribute("DevWorldEvent", undefined);
		const now = Workspace.GetServerTimeNow();
		const kind = runKind(value);
		if (kind !== undefined) {
			// The slot only picks the zone for a dev start.
			if (!runs.has(kind)) startRun(kind, math.floor(now / 600), now + WORLD_EVENT_SECONDS[kind]);
		} else if (value === "storm") {
			const stormEnd = Workspace.GetAttribute("ThunderstormUntil");
			if (!typeIs(stormEnd, "number") || stormEnd <= now) Workspace.SetAttribute("StartThunderstorm", true);
		}
	});
	Workspace.GetAttributeChangedSignal("DevWorldEventEnd").Connect(() => {
		const value = Workspace.GetAttribute("DevWorldEventEnd");
		if (!typeIs(value, "string")) return;
		Workspace.SetAttribute("DevWorldEventEnd", undefined);
		const kind = runKind(value);
		const run = kind === undefined ? undefined : runs.get(kind);
		if (run !== undefined) endRun(run);
	});
}

tick();
task.spawn(() => {
	while (true) {
		task.wait(TICK);
		tick();
	}
});
