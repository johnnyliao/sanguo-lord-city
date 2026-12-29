// Studio 靶場入口。只由伺服器啟動，沒有玩家端施法請求。
import { getFieldRemotes } from "shared/fieldNet";
import { BUDDY_SWING } from "shared/companionCombat";
import { SWORD_FAN, crossedByFan, fanDistance } from "shared/swordFan";

const run = game.GetService("RunService");

export function cast(caster: Model, targets: Model[]) {
	if (!run.IsStudio()) return false;
	const root = caster.FindFirstChild("HumanoidRootPart");
	if (!root?.IsA("BasePart")) return false;
	const now = game.GetService("Workspace").GetServerTimeNow();
	const ready = caster.GetAttribute("SwordFanReady");
	if (typeIs(ready, "number") && now < ready) return false;
	caster.SetAttribute("SwordFanReady", now + SWORD_FAN.cooldown);
	const origin = root.CFrame;
	getFieldRemotes().BuddySwing.FireAllClients(caster, origin);
	task.delay(BUDDY_SWING.contact, () => {
		const hit = new Set<Model>();
		let from = 0;
		let age = 0;
		while (age < SWORD_FAN.flight && caster.Parent) {
			age += run.Heartbeat.Wait()[0];
			const to = fanDistance(age);
			for (const target of targets) {
				const hum = target.FindFirstChildOfClass("Humanoid");
				if (!hum?.RootPart || hum.Health <= 0 || hit.has(target)) continue;
				if (!crossedByFan(origin, hum.RootPart.Position, from, to)) continue;
				hit.add(target);
				hum.TakeDamage(SWORD_FAN.damage);
			}
			from = to;
		}
	});
	return true;
}
