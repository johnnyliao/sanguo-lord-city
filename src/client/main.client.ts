import { styleMenu } from "./battleHud";
// Client entry: the 試衣間 button (or the P key) opens / closes the fitting room (previewUi). The world is empty for now.
// Not F8: in Studio F8 is the "Run" shortcut, so the game never sees it.
import { openLookPreview } from "./previewUi";
import "./cityUi";
import "./stealUi";

const Players = game.GetService("Players");
const UserInputService = game.GetService("UserInputService");

const playerGui = Players.LocalPlayer.WaitForChild("PlayerGui") as PlayerGui;
let closePreview: (() => void) | undefined;

function togglePreview(): void {
	if (closePreview !== undefined) {
		closePreview();
		return;
	}
	closePreview = openLookPreview(playerGui, () => {
		closePreview = undefined;
	});
}

const gui = new Instance("ScreenGui");
gui.Name = "LordCityMenu";
gui.ResetOnSpawn = false;
const button = new Instance("TextButton");
button.Size = new UDim2(0, 120, 0, 44);
button.Position = new UDim2(0, 9, 0, 68);
button.Text = "試衣間 (P)";
button.TextScaled = true;
button.BackgroundColor3 = Color3.fromRGB(40, 40, 48);
button.TextColor3 = Color3.fromRGB(255, 214, 120);
if (UserInputService.TouchEnabled) {
	button.Text = "試衣間";
	button.Size = UDim2.fromOffset(84, 44);
	button.Position = UDim2.fromOffset(8, 68);
}
styleMenu(button);
button.Parent = gui;
gui.Parent = playerGui;
button.Activated.Connect(togglePreview);

// Hidden during the first-minute tutorial (LocalPlayer attribute InTutorial, set by tutorialUi.client.ts); the P key is off too.
function inTutorial(): boolean {
	return Players.LocalPlayer.GetAttribute("InTutorial") === true;
}
button.Visible = !inTutorial();
Players.LocalPlayer.GetAttributeChangedSignal("InTutorial").Connect(() => {
	button.Visible = !inTutorial();
});

UserInputService.InputBegan.Connect((input, processed) => {
	if (processed || input.KeyCode !== Enum.KeyCode.P || inTutorial()) return;
	togglePreview();
});
