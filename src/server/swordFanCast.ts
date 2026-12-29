import { SWORD_FAN, crossedByFan, fanDistance } from "shared/swordFan";
import { getFieldRemotes } from "shared/fieldNet";

const heartbeat = game.GetService("RunService").Heartbeat;
const swing = getFieldRemotes().BuddySwing;
// 用武將實例計時，換下再召回也不能重置冷卻。
const cooling = new Set<string>();

export function trySwordFan(id: string, caster: Model, origin: CFrame, contact: number,
	valid: () => boolean, targets: () => Model[], hit: (model: Model, hum: Humanoid) => void) {
	if (cooling.has(id)) return false;
	cooling.add(id);
	task.delay(SWORD_FAN.cooldown, () => { cooling.delete(id); });
	swing.FireAllClients(caster, origin, contact);
	task.delay(contact, () => {
		if (!valid()) return;
		// 發射時收集一次，飛行中依每幀位置判定。五道共用命中名單。
		const pending = new Map<Model, Humanoid>();
		for (const model of targets()) {
			const hum = model.FindFirstChildOfClass("Humanoid");
			if (hum?.RootPart) pending.set(model, hum);
		}
		let from = 0;
		let age = 0;
		while (age < SWORD_FAN.flight && pending.size() > 0) {
			age += heartbeat.Wait()[0];
			if (!caster.Parent || !valid()) return;
			const to = fanDistance(age);
			for (const [model, hum] of pending) {
				const root = hum.RootPart;
				if (!root || hum.Health <= 0 || !model.Parent) pending.delete(model);
				else if (crossedByFan(origin, root.Position, from, to)) {
					pending.delete(model);
					hit(model, hum);
				}
			}
			from = to;
		}
	});
	return true;
}
