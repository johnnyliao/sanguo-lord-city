// Server: one wild general per boss camp (許昌 魏, 桃園 蜀, 赤壁 吳). It fights on the bandit AI (enemies.ts, leashed to the boss
// camp centre) and whoever defeats it recruits it: into the city stand when one is free, else into the stock, else 50 gold.
// Each recruit rolls a mutation version (mutationRules.ts); a duplicate counts toward the 變異條 or becomes a fragment.
// A defeated general comes back as a new random general of the zone's faction WILD_GENERAL_RESPAWN seconds later.
import { bossCampPosition, WILD_GENERAL_RESPAWN, WILD_ZONES, type ZoneId } from "shared/mapLayout";
import { CITY_SLOTS, MAX_GENERALS, placeInSlot, WILD_FULL_GOLD } from "shared/city";
import { RAW_CHARACTERS } from "shared/combat/data";
import { getCityRemotes } from "shared/cityNet";
import { applyRecruit, MUTATIONS, mutationDef, rarityOf, rollMutation, selfTestMutation, type RecruitResult } from "shared/mutationRules";
import type { Country } from "shared/net";
import { EnemyDefeated, spawnWildGeneral } from "./enemies";
import { pushRoster, refreshCity } from "./displayService";
import { getProfile, isCarried, settleIncome, updateProfile } from "./profile";

const HttpService = game.GetService("HttpService");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");

const remotes = getCityRemotes();
/** Studio only: a mutation id here forces the roll of the next recruit (read, then cleared). */
const DEBUG_FORCE_ATTR = "DebugForceMutation";

const mutationFails = selfTestMutation();
print(`[mutation] self-test ${mutationFails.size() === 0 ? "passed" : "FAILED: " + mutationFails.join(", ")}`);
const ZONE_COUNTRY: Record<ZoneId, Country> = { xuchang: "wei", taoyuan: "shu", chibi: "wu" };
const WILD_TICK = 0.5;

interface WildCamp {
	zone: ZoneId;
	center: Vector3;
	/** The general standing here now (undefined while none is out). */
	general: Model | undefined;
	/** The charId of `general`. */
	charId: string | undefined;
	/** A new general is being built for this camp (the rig build yields). */
	spawning: boolean;
	/** os.clock() time when the next general is due; undefined when none is pending. */
	respawnAt: number | undefined;
}

const camps: WildCamp[] = [];
const campOf = new Map<Model, WildCamp>();

/** The roll for one recruit: the Studio debug attribute when it is set (then cleared), else a server draw (1..10000). */
function rollRecruit(): string {
	if (RunService.IsStudio()) {
		const forced = Workspace.GetAttribute(DEBUG_FORCE_ATTR);
		if (typeIs(forced, "string")) {
			Workspace.SetAttribute(DEBUG_FORCE_ATTR, undefined);
			if (MUTATIONS.some((v) => v.id === forced)) return forced;
			warn(`[mutation] ${DEBUG_FORCE_ATTR} ${forced} is not a version, ignored`);
		}
	}
	return rollMutation(new Random().NextInteger(1, 10000));
}

/** The line under the name on the 收服 card for one recruit result. placed: the general went onto a stand. */
function lineOf(result: RecruitResult, name: string, placed: boolean): string {
	switch (result.kind) {
		case "new":
			return placed ? "已放上展示台" : "已放入武將庫";
		case "full":
			return `庫存已滿，改得 ${WILD_FULL_GOLD} 金`;
		case "bar":
			return `變異條 ${result.value}/${result.threshold}（再收 ${result.threshold - result.value} 隻必定變異）`;
		case "upgraded":
			return `變異！${name} 升為 ${mutationDef(result.to).name}`;
		case "fragment":
			return `得到 ${name}碎片 ×1`;
	}
}

/** Recruits charId for the killer (rolled version, duplicate rule), then tells the killer what happened (RecruitShow). */
function recruit(killer: Player, charId: string): void {
	if (getProfile(killer) === undefined) {
		warn(`[wild] ${killer.Name} has no profile loaded; ${charId} was not recruited`);
		return;
	}
	const name = RAW_CHARACTERS.find((d) => d.id === charId)?.name ?? charId;
	// The gold up to now is paid first: an upgrade changes the income rate of a copy that may be standing in a slot.
	settleIncome(killer);
	let rolled = "normal";
	let line = "";
	updateProfile(killer, (p) => {
		const now = os.time();
		rolled = rollRecruit();
		const uid = HttpService.GenerateGUID(false);
		const got = applyRecruit(
			p.generals,
			p.mutationBars,
			p.fragments,
			charId,
			rolled,
			uid,
			now,
			rarityOf(charId),
			MAX_GENERALS,
			isCarried,
		);
		p.mutationBars = got.bars;
		p.fragments = got.fragments;
		if (got.result.kind === "full") {
			p.coins += WILD_FULL_GOLD;
			line = lineOf(got.result, name, false);
			return;
		}
		p.generals = got.generals;
		let placed = false;
		if (got.result.kind === "new" && p.city.slots.size() < CITY_SLOTS) {
			const change = placeInSlot(p.city, got.generals, uid, p.city.slots.size(), now);
			if (change !== undefined) {
				p.city = change.city;
				p.coins += change.gold;
				placed = true;
			}
		}
		line = lineOf(got.result, name, placed);
	});
	refreshCity(killer.UserId);
	pushRoster(killer);
	remotes.RecruitShow.FireClient(killer, charId, rolled, line);
}

/** Builds a new random general of the camp's faction at the camp centre (the build yields; camp.general is set when it is ready). */
function spawnFor(camp: WildCamp): void {
	const country = ZONE_COUNTRY[camp.zone];
	const pool = RAW_CHARACTERS.filter((d) => d.country === country);
	const def = pool[math.random(0, pool.size() - 1)];
	camp.spawning = true;
	camp.charId = def.id;
	task.spawn(() => {
		const model = spawnWildGeneral(camp.center, camp.center, def.id);
		camp.spawning = false;
		camp.general = model;
		campOf.set(model, camp);
	});
}

function tickWild(): void {
	const now = os.clock();
	for (const camp of camps) {
		const g = camp.general;
		// A general removed without a death (dev cleanup) is treated as defeated, so its camp is not left empty for good.
		if (g !== undefined && g.Parent === undefined) {
			campOf.delete(g);
			camp.general = undefined;
			camp.respawnAt = now + WILD_GENERAL_RESPAWN;
		}
		if (camp.general === undefined && !camp.spawning && camp.respawnAt !== undefined && now >= camp.respawnAt) {
			camp.respawnAt = undefined;
			spawnFor(camp);
		}
	}
}

for (const zone of WILD_ZONES) {
	camps.push({ zone: zone.id, center: bossCampPosition(zone.id), general: undefined, charId: undefined, spawning: false, respawnAt: 0 });
}
tickWild();
task.spawn(() => {
	while (true) {
		task.wait(WILD_TICK);
		tickWild();
	}
});

EnemyDefeated.Event.Connect((model: Model, killer: Player | undefined) => {
	if (model.GetAttribute("EnemyKind") !== "general") return;
	const camp = campOf.get(model);
	if (camp === undefined) return;
	campOf.delete(model);
	const charId = camp.charId;
	camp.general = undefined;
	camp.respawnAt = os.clock() + WILD_GENERAL_RESPAWN;
	if (killer === undefined || charId === undefined) return;
	recruit(killer, charId);
});

/**
 * The boss camp of a zone for the teleport menu: name = the general out now; else respawnIn = seconds until the next one
 * (undefined while it is about to appear, or when nothing is pending).
 */
export function wildCampStatus(zone: ZoneId): { name: string | undefined; respawnIn: number | undefined } {
	let camp: WildCamp | undefined;
	for (const c of camps) {
		if (c.zone === zone) camp = c;
	}
	if (camp === undefined) return { name: undefined, respawnIn: undefined };
	const charId = camp.charId;
	if (camp.general !== undefined && charId !== undefined) {
		return { name: RAW_CHARACTERS.find((d) => d.id === charId)?.name ?? charId, respawnIn: undefined };
	}
	const due = camp.respawnAt;
	if (due === undefined || due <= os.clock()) return { name: undefined, respawnIn: undefined };
	return { name: undefined, respawnIn: due - os.clock() };
}
