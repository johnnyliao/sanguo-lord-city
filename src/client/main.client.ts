// Client entry: F8 opens / closes the fitting room (previewUi). The world is empty for now.
import { openLookPreview } from "./previewUi";

const Players = game.GetService("Players");
const UserInputService = game.GetService("UserInputService");

const playerGui = Players.LocalPlayer.WaitForChild("PlayerGui") as PlayerGui;
let closePreview: (() => void) | undefined;

UserInputService.InputBegan.Connect((input, processed) => {
	if (processed || input.KeyCode !== Enum.KeyCode.F8) return;
	if (closePreview !== undefined) {
		closePreview();
		return;
	}
	closePreview = openLookPreview(playerGui, () => {
		closePreview = undefined;
	});
});
