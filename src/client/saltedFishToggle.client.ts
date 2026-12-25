import { toggleFishSword } from "./saltedFish";

if (game.GetService("RunService").IsStudio()) {
	const context = new Instance("InputContext");
	context.Name = "SwordLookInput";
	const action = new Instance("InputAction");
	action.Name = "ToggleSwordLook";
	action.Parent = context;
	const key = new Instance("InputBinding");
	key.KeyCode = Enum.KeyCode.F8;
	key.Parent = action;
	context.Parent = game.GetService("Players").LocalPlayer.WaitForChild("PlayerGui");
	action.Pressed.Connect(toggleFishSword);
}
