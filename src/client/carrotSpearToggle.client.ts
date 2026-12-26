import { armById } from "shared/armory";
import { toggleFishSword } from "./saltedFish";
import { toggleEastWind } from "./eastWind";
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
	action.Pressed.Connect(() => {
		const held = game.GetService("Players").LocalPlayer.Character?.GetAttribute("FieldWeapon");
		const kind = armById(held)?.kind;
		if (kind === "sword") toggleFishSword();
		else if (kind === "fan") toggleEastWind();
		else if (kind === "spear") toggleCarrotSpear();
	});
}
