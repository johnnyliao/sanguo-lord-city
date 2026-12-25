/**
 * Camera kicks that give the angle back. Roblox's camera script starts every frame from the look the camera already has, so a
 * turn written on top of it stays for good: many hits tilted the view up toward the sky.
 */
const run = game.GetService("RunService");

let before: CFrame | undefined;
let after = new CFrame();

/** Moves and turns the camera for this frame only. Call it after the camera script (RenderPriority.Camera + 1 or later). */
export function kickCamera(camera: Camera, offset: CFrame) {
	const pose = camera.CFrame;
	if (before === undefined) before = pose;
	camera.CFrame = pose.mul(offset);
	after = camera.CFrame;
}

run.BindToRenderStep("CameraKickBack", Enum.RenderPriority.Camera.Value - 5, () => {
	const pose = before;
	before = undefined;
	const camera = game.Workspace.CurrentCamera;
	if (!pose || !camera || camera.CameraType === Enum.CameraType.Scriptable) return;
	// Someone else has set a new look since: leave it.
	const now = camera.CFrame;
	if (now.LookVector.FuzzyEq(after.LookVector, 1e-3) && now.UpVector.FuzzyEq(after.UpVector, 1e-3)) camera.CFrame = pose;
});
