// Studio only: F6 in Play swaps 龍焰穿雲槍 between its two looks, so that they can be compared. The held spear is rebuilt by
// fieldWeapon.ts, which watches the same Workspace attribute (it can also be edited by hand).
import { spearLook } from "./spearLook";

if (game.GetService("RunService").IsStudio()) {
	const world = game.GetService("Workspace");
	const playerGui = game.GetService("Players").LocalPlayer.WaitForChild("PlayerGui");

	const context = new Instance("InputContext");
	context.Name = "SpearLookInput";
	const action = new Instance("InputAction");
	action.Name = "ToggleSpearLook";
	action.Parent = context;
	const key = new Instance("InputBinding");
	key.KeyCode = Enum.KeyCode.F6;
	key.Parent = action;
	context.Parent = playerGui;

	let shown: ScreenGui | undefined;
	action.Pressed.Connect(() => {
		const picked = spearLook() === "thunder" ? "fire" : "thunder";
		world.SetAttribute("SpearLook", picked);
		shown?.Destroy();
		const gui = new Instance("ScreenGui");
		gui.Name = "SpearLookNotice";
		gui.ResetOnSpawn = false;
		gui.DisplayOrder = 50;
		const label = new Instance("TextLabel");
		label.AnchorPoint = new Vector2(0.5, 0);
		label.Position = UDim2.fromScale(0.5, 0.18);
		label.Size = UDim2.fromOffset(320, 40);
		label.BackgroundTransparency = 1;
		label.Font = Enum.Font.GothamBold;
		label.TextSize = 24;
		label.TextColor3 = Color3.fromRGB(255, 255, 255);
		label.TextStrokeTransparency = 0.2;
		label.Text = picked === "thunder" ? "紅槍外型：雷電版" : "紅槍外型：火焰版";
		label.Parent = gui;
		gui.Parent = playerGui;
		shown = gui;
		game.GetService("Debris").AddItem(gui, 2);
	});
}
