import { toggleCarrotSpear } from "./carrotSpear";

if (game.GetService("RunService").IsStudio()) {
	const context = new Instance("InputContext");
	context.Name = "CarrotLookInput";
	const action = new Instance("InputAction");
	action.Name = "ToggleCarrotLook";
	action.Parent = context;
	const key = new Instance("InputBinding");
	key.KeyCode = Enum.KeyCode.F4;
	key.Parent = action;
	context.Parent = game.GetService("Players").LocalPlayer.WaitForChild("PlayerGui");
	action.Pressed.Connect(toggleCarrotSpear);
}
