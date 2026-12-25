// 主公等級血量上限集中管理：固定從基準血量 LORD_BASE_HP × lordHpMult(level) × 隨行武將（孫策 +10%）計算，
// 100% 冪等，無論進場、重生、GM 調等級、升級或切換隨行武將都絕不重複疊乘或漂移。
import { lordHpMult, lordLevelOf, selfTestLordCombatStats } from "shared/rank";

const Players = game.GetService("Players");

export const LORD_BASE_HP = 100;

export function computeLordMaxHealth(player: Player): number {
	const mult = lordHpMult(lordLevelOf(player));
	const sunceMult = player.GetAttribute("CompanionChar") === "sunce" ? 1.1 : 1;
	return math.round(LORD_BASE_HP * mult * sunceMult);
}

/**
 * 依目前主公等級與隨行武將刷新 Humanoid.MaxHealth。
 * - "full"：同步 MaxHealth 並回滿血（進場重生、升級瞬間）。
 * - "delta"：同步 MaxHealth，若上限提高則補齊新增血量差額；若降低則夾限當前血量（載入存檔、GM 調等級、隨行武將切換）。
 */
export function applyLordMaxHealth(player: Player, mode: "full" | "delta" = "delta"): void {
	const hum = player.Character?.FindFirstChildOfClass("Humanoid");
	if (!hum) return;
	const oldMax = hum.MaxHealth;
	const newMax = computeLordMaxHealth(player);
	if (hum.Health <= 0) {
		hum.MaxHealth = newMax;
		return;
	}
	hum.MaxHealth = newMax;
	if (mode === "full") {
		hum.Health = newMax;
	} else {
		const diff = newMax - oldMax;
		if (diff > 0) hum.Health = math.min(newMax, hum.Health + diff);
		else if (hum.Health > newMax) hum.Health = newMax;
	}
}

function bindPlayer(player: Player): void {
	const onChar = (char: Model) => {
		const hum = char.WaitForChild("Humanoid", 5);
		if (hum && hum.IsA("Humanoid") && player.Character === char) {
			applyLordMaxHealth(player, "full");
		}
	};
	player.CharacterAdded.Connect(onChar);
	if (player.Character) task.spawn(onChar, player.Character);
	player.GetAttributeChangedSignal("LordLevel").Connect(() => {
		applyLordMaxHealth(player, "delta");
	});
}

const statFails = selfTestLordCombatStats();
if (statFails.size() > 0) warn("[lordStats] self-test failed:", statFails.join("; "));

Players.PlayerAdded.Connect(bindPlayer);
for (const player of Players.GetPlayers()) bindPlayer(player);
