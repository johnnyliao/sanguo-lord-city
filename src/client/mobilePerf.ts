// Mobile overheating: phones that are touch-only skip the expensive full-screen post effects (Bloom, SunRays).
// PC and keyboard devices keep every effect unchanged.
const input = game.GetService("UserInputService");
if (input.TouchEnabled && !input.KeyboardEnabled) {
	const lighting = game.GetService("Lighting");
	const disableHeavy = (child: Instance): void => {
		if (child.IsA("BloomEffect") || child.IsA("SunRaysEffect")) child.Enabled = false;
	};
	// Effects added later at runtime (preview scenes, ultimates) are switched off as they appear.
	lighting.ChildAdded.Connect(disableHeavy);
	lighting.GetChildren().forEach(disableHeavy);
}
