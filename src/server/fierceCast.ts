import { FIERCE } from "shared/fierceSlash";
import { MELEE_HEIGHT } from "shared/fieldCombat";
import { getFieldRemotes } from "shared/fieldNet";

const cooling = new Set<string>();

export function tryFierce(id: string, caster: Model, origin: CFrame, valid: () => boolean,
	targets: () => Model[], hit: (model: Model, hum: Humanoid, cut: typeof FIERCE.cuts[number], axis: Vector3) => void) {
	const tier = caster.GetAttribute("MutationId") ?? "normal";
	if (cooling.has(id)) return false;
	if (tier !== "normal" && tier !== "silver" && tier !== "gold" && tier !== "thunder" && tier !== "demon") return false;
	cooling.add(id);
	task.delay(FIERCE.cooldown, () => { cooling.delete(id); });
	const start = os.clock();
	getFieldRemotes().BuddySwing.FireAllClients(caster, origin, 0, true);
	task.spawn(() => {
		for (const cut of FIERCE.cuts) {
			task.wait(math.max(0, start + cut.at - os.clock()));
			if (!caster.Parent || !valid()) return;
			for (const model of targets()) {
				const hum = model.FindFirstChildOfClass("Humanoid");
				const root = hum?.RootPart;
				if (!hum || !root || hum.Health <= 0 || !model.Parent) continue;
				const d = root.Position.sub(origin.Position);
				const flat = new Vector3(d.X, 0, d.Z);
				if (math.abs(d.Y) > MELEE_HEIGHT || flat.Magnitude > cut.radius) continue;
				const axis = flat.Magnitude > 0.01 ? flat.Unit : origin.LookVector;
				if (axis.Dot(origin.LookVector) >= -0.5) hit(model, hum, cut, axis);
			}
		}
	});
	return true;
}
