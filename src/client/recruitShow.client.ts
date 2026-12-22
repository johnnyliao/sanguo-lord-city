import { play as cue } from "./sfx";
import { goldPerMin } from "shared/city";
import { RAW_CHARACTERS } from "shared/combat/data";
import { getCityRemotes } from "shared/cityNet";
import { buildRecruitCard, panelRoot } from "./recruitCard";
import { button, text } from "./ui";

const Players = game.GetService("Players");

const player = Players.LocalPlayer;
const remotes = getCityRemotes();
const PANEL_SECONDS = 15;

const gui = new Instance("ScreenGui");
gui.Name = "RecruitShowUi";
gui.ResetOnSpawn = false;
gui.IgnoreGuiInset = true;
gui.DisplayOrder = 28;
gui.Parent = player.WaitForChild("PlayerGui");

let current: Frame | undefined;

remotes.Capture.OnClientEvent.Connect((action: string) => {
	if (action === "start") current?.Destroy();
});

remotes.RecruitShow.OnClientEvent.Connect((charId: string, mutationId: string, detail: string, uid?: string) => {
	current?.Destroy();
	cue("reward");
	const root = panelRoot(gui);
	current = root;
	// The quick bar sits over the card's buttons, so inventory.client.ts hides it meanwhile.
	player.SetAttribute("RecruitCardOpen", true);
	root.Destroying.Connect(() => {
		if (current === root) player.SetAttribute("RecruitCardOpen", undefined);
	});
	const country = RAW_CHARACTERS.find((d) => d.id === charId)?.country ?? "shu";
	buildRecruitCard(root, charId, country, detail + "  每分鐘 +" + goldPerMin(mutationId) + " 金", mutationId);
	const rate = text(root, "異變機率　一般 85%　白銀 10%　黃金 4%　雷霆 0.9%　魔化 0.1%",
		UDim2.fromScale(0.65, 0.052), UDim2.fromScale(0.175, 0.812));
	rate.TextColor3 = Color3.fromRGB(255, 232, 174);
	const later = button(root, "稍後安排", UDim2.fromScale(0.18, 0.089), UDim2.fromScale(0.31, 0.88), Color3.fromRGB(48, 62, 86));
	later.Activated.Connect(() => root.Destroy());
	const assign = button(root, "派駐", UDim2.fromScale(0.18, 0.089), UDim2.fromScale(0.51, 0.88), Color3.fromRGB(27, 137, 93));
	assign.Activated.Connect(() => {
		if (uid) remotes.Assign.FireServer(uid, "vacant");
		root.Destroy();
	});
	task.delay(PANEL_SECONDS, () => root.Destroy());
});
