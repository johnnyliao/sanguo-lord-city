// Wild general recruit panel (野生武將被收服). Only the player who defeated the general gets it: the same 收服！ card as the
// tutorial, with the rolled version and the general's name (e.g. 黃金 趙雲) and where it went (已放上展示台 / 已放入武將庫 /
// 變異條 / 變異！ / 碎片). It closes on its button or after PANEL_SECONDS.
import { RAW_CHARACTERS } from "shared/combat/data";
import { getCityRemotes } from "shared/cityNet";
import { buildRecruitCard, panelRoot } from "./recruitCard";
import { button } from "./ui";

const Players = game.GetService("Players");

const player = Players.LocalPlayer;
const remotes = getCityRemotes();
const PANEL_SECONDS = 6;

const gui = new Instance("ScreenGui");
gui.Name = "RecruitShowUi";
gui.ResetOnSpawn = false;
gui.IgnoreGuiInset = true;
gui.DisplayOrder = 28;
gui.Parent = player.WaitForChild("PlayerGui");

let current: Frame | undefined;

remotes.RecruitShow.OnClientEvent.Connect((charId: string, mutationId: string, detail: string) => {
	current?.Destroy();
	const root = panelRoot(gui);
	current = root;
	const country = RAW_CHARACTERS.find((d) => d.id === charId)?.country ?? "shu";
	buildRecruitCard(root, charId, country, detail, mutationId);
	const ok = button(root, "好", UDim2.fromScale(0.2, 0.1), UDim2.fromScale(0.4, 0.84), Color3.fromRGB(40, 150, 70));
	ok.Name = "CloseButton";
	ok.Activated.Connect(() => root.Destroy());
	task.delay(PANEL_SECONDS, () => root.Destroy());
});
