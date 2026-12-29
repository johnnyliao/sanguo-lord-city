import { FLIGHT, bladeDistance } from "shared/flyingSlash";
import { MELEE_HEIGHT } from "shared/fieldCombat";
import { getFieldRemotes } from "shared/fieldNet";

const cooling = new Set<string>();
const run = game.GetService("RunService");

export function tryFlying(id: string, caster: Model, origin: CFrame, valid: () => boolean,
	targets: () => Model[], hit: (model: Model, hum: Humanoid, last: boolean, axis: Vector3) => void) {
	const tier = caster.GetAttribute("MutationId") ?? "normal";
	if (cooling.has(id)) return false;
	if (tier !== "normal" && tier !== "silver" && tier !== "gold" && tier !== "thunder" && tier !== "demon") return false;
	cooling.add(id);
	task.delay(FLIGHT.cooldown, () => { cooling.delete(id); });
	const net = getFieldRemotes();
	net.BuddySwing.FireAllClients(caster, origin, 0, "flying");
	task.spawn(() => {
		const assigned = new Map<Model, number>();
		const active = new Map<number, { target: Model; aim: CFrame }>();
		let launched = 0;
		let elapsed = 0;
		while (launched < FLIGHT.count || !active.isEmpty()) {
			const prev = elapsed;
			elapsed += run.Heartbeat.Wait()[0];
			if (!caster.Parent || !valid()) return;
			if (elapsed < FLIGHT.launch) continue;
			const nearby = new Map<Model, Humanoid>();
			for (const model of targets()) {
				const hum = model.FindFirstChildOfClass("Humanoid");
				if (!model.Parent || !hum?.RootPart || hum.Health <= 0) continue;
				const d = hum.RootPart.Position.sub(origin.Position);
				if (math.abs(d.Y) <= MELEE_HEIGHT && d.X * d.X + d.Z * d.Z <= FLIGHT.range ** 2) nearby.set(model, hum);
			}
			// 每次出刃優先分給本輪分到最少的存活敵人。已飛出的刃不轉彎。
			while (launched < FLIGHT.count && elapsed >= FLIGHT.launch + launched * FLIGHT.spacing) {
				const index = launched++;
				let target: Model | undefined;
				let fewest = math.huge;
				for (const [model] of nearby) {
					const count = assigned.get(model) ?? 0;
					if (count < fewest) {
						target = model;
						fewest = count;
					}
				}
				if (!target) continue;
				const point = nearby.get(target)!.RootPart!.Position;
				const flat = new Vector3(point.X, origin.Y, point.Z);
				const aim = flat.sub(origin.Position).Magnitude > 0.001 ? CFrame.lookAt(origin.Position, flat) : origin;
				assigned.set(target, fewest + 1);
				active.set(index, { target, aim });
				net.BuddySwing.FireAllClients(caster, aim, index, "blade");
			}
			for (const [i, shot] of active) {
				const start = FLIGHT.launch + i * FLIGHT.spacing;
				const hum = nearby.get(shot.target);
				if (elapsed >= start + FLIGHT.travel || !hum || hum.Health <= 0) active.delete(i);
				if (!hum?.RootPart || hum.Health <= 0) continue;
				const p = shot.aim.PointToObjectSpace(hum.RootPart.Position);
				if (math.abs(p.X) > FLIGHT.width || p.Z > 0) continue;
				if (-p.Z < bladeDistance(prev - start) - 1 || -p.Z > bladeDistance(elapsed - start)) continue;
				active.delete(i);
				net.BladeImpact.FireAllClients(hum.RootPart.Position, shot.aim.LookVector, i, tier);
				hit(shot.target, hum, i === FLIGHT.count - 1, shot.aim.LookVector);
			}
		}
	});
	return true;
}
