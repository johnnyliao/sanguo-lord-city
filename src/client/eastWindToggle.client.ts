import { toggleEastWind } from "./eastWind";

if (game.GetService("RunService").IsStudio()) {
	const input = game.GetService("UserInputService");
	input.InputBegan.Connect((key) => {
		if (key.KeyCode === Enum.KeyCode.F7 && !input.GetFocusedTextBox()) toggleEastWind();
	});
}
