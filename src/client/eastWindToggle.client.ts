// Studio only: F7 in Play swaps the held fan between its normal model and 東風電風扇 (rebuilt by fieldWeapon.ts).
import { eastWindOn } from "./eastWind";

if (game.GetService("RunService").IsStudio()) {
	const context = new Instance("InputContext");
	context.Name = "FanLookInput";
	const action = new Instance("InputAction");
	action.Name = "ToggleFanLook";
	action.Parent = context;
	const key = new Instance("InputBinding");
	key.KeyCode = Enum.KeyCode.F7;
	key.Parent = action;
	context.Parent = game.GetService("Players").LocalPlayer.WaitForChild("PlayerGui");
	action.Pressed.Connect(() => {
		game.GetService("Workspace").SetAttribute("FanLook", eastWindOn() ? undefined : "eastwind");
	});
}
