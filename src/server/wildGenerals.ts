import { offerCapture, prepareCapture } from "./captureService";
import { finishFight } from "./contribution";
import { testCaptureRules } from "shared/captureRules";
import { bossCampPosition, WILD_GENERAL_RESPAWN, WILD_ZONES, type ZoneId } from "shared/mapLayout";
import { RAW_CHARACTERS } from "shared/combat/data";
import { selfTestMutation } from "shared/mutationRules";
import type { Country } from "shared/net";
import { EnemyDefeated, spawnBandit, spawnWildGeneral, withdrawGuard } from "./enemies";
const RunService = game.GetService("RunService");
if (RunService.IsStudio()) testCaptureRules();
const mutationFails = selfTestMutation();
print(`[mutation] self-test ${mutationFails.size() === 0 ? "passed" : "FAILED: " + mutationFails.join(", ")}`);
const ZONE_COUNTRY: Record<ZoneId, Country> = { xuchang: "wei", taoyuan: "shu", chibi: "wu" };
const WILD_TICK = 0.5;

interface WildCamp {
	zone: ZoneId;
	center: Vector3;
	guards: Model[];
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

function withdrawGuards(camp: WildCamp): void {
	for (const guard of camp.guards) withdrawGuard(guard);
	camp.guards.clear();
}

/** Builds a new random general of the camp's faction at the camp centre (the build yields; camp.general is set when it is ready). */
function spawnFor(camp: WildCamp): void {
	const country = ZONE_COUNTRY[camp.zone];
	const pool = RAW_CHARACTERS.filter((d) => d.country === country);
	const def = pool[math.random(0, pool.size() - 1)];
	camp.spawning = true;
	camp.charId = def.id;
	task.spawn(() => {
		prepareCapture(def.id);
		const model = spawnWildGeneral(camp.center, camp.center, def.id);
		camp.spawning = false;
		camp.general = model;
		campOf.set(model, camp);
		const count = math.random(3, 5);
		for (let i = 0; i < count; i++) {
			const angle = ((i + 0.5) * 2 * math.pi) / count;
			const post = camp.center.add(new Vector3(math.cos(angle) * 8, 0, math.sin(angle) * 8));
			// Each guard returns to its own post when the player leaves.
			const guard = spawnBandit(post, post);
			if (camp.general !== model) {
				withdrawGuard(guard);
				break;
			}
			// Keep the general readable in a crowd. The damage bar is a separate row.
			const plate = guard.FindFirstChild("Head")?.FindFirstChild("EnemyPlate");
			const nameRow = plate?.FindFirstChild("Plate");
			const hum = guard.FindFirstChildOfClass("Humanoid");
			if (plate?.IsA("BillboardGui") && nameRow?.IsA("Frame") && hum) {
				nameRow.Visible = false;
				// Empty plates would still take a row in battleHud.
				plate.Enabled = false;
				hum.HealthChanged.Once(() => (plate.Enabled = true));
			}
			camp.guards.push(guard);
		}
	});
}

function tickWild(): void {
	const now = os.clock();
	for (const camp of camps) {
		const g = camp.general;
		// A general removed without a death (dev cleanup) is treated as defeated, so its camp is not left empty for good.
		if (g !== undefined && g.Parent === undefined) {
			finishFight(g);
			campOf.delete(g);
			withdrawGuards(camp);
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
	camps.push({ zone: zone.id, center: bossCampPosition(zone.id), guards: [], general: undefined, charId: undefined, spawning: false, respawnAt: 0 });
}
tickWild();
task.spawn(() => {
	while (true) {
		task.wait(WILD_TICK);
		tickWild();
	}
});

EnemyDefeated.Event.Connect((model: Model) => {
	if (model.GetAttribute("EnemyKind") !== "general") return;
	const camp = campOf.get(model);
	if (camp === undefined) return;
	campOf.delete(model);
	withdrawGuards(camp);
	const charId = camp.charId;
	camp.general = undefined;
	camp.respawnAt = os.clock() + WILD_GENERAL_RESPAWN;
	const qualified = finishFight(model);
	if (charId === undefined) return;
	const root = model.FindFirstChild("HumanoidRootPart");
	const id = model.GetAttribute("BattleId");
	if (root?.IsA("BasePart") && typeIs(id, "string")) offerCapture(qualified, charId, root.Position, id);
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
