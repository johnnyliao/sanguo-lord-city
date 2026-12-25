// After a teleport the camera turns behind the lord once: it kept the direction of the fight before, so he was seen from the
// side or with the advisor in between. The default camera of a phone follows its own memory of the place before the jump and
// ignores a new look alone, so the camera is taken over for one frame, moved as a whole, and handed back in the next.
const run = game.GetService("RunService");
const player = game.GetService("Players").LocalPlayer;

/** Nobody walks, dashes or is thrown this far in one frame. */
const JUMP = 40;
/** The default camera looks at a point this far above the root. */
const FOCUS_UP = new Vector3(0, 1.5, 0);

let last: Vector3 | undefined;
let body: BasePart | undefined;
let taken: Camera | undefined;
let view = new CFrame();
let center = new CFrame();

run.BindToRenderStep("LandingView", Enum.RenderPriority.Camera.Value - 2, () => {
	// First of all, so that no early return can leave the camera locked.
	if (taken) {
		if (taken.CameraType === Enum.CameraType.Scriptable) taken.CameraType = Enum.CameraType.Custom;
		taken = undefined;
	}
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	if (!root || !root.IsA("BasePart")) {
		last = undefined;
		return;
	}
	const at = root.Position;
	const from = root === body ? last : undefined;
	body = root;
	last = at;
	if (from === undefined || at.sub(from).Magnitude < JUMP) return;
	const camera = game.Workspace.CurrentCamera;
	if (!camera || camera.CameraType !== Enum.CameraType.Custom) return;
	const distance = camera.CFrame.Position.sub(camera.Focus.Position).Magnitude;
	const pitch = math.asin(math.clamp(camera.CFrame.LookVector.Y, -1, 1));
	const want = root.CFrame.LookVector;
	center = new CFrame(at.add(FOCUS_UP));
	view = center
		.mul(CFrame.Angles(0, math.atan2(-want.X, -want.Z), 0))
		.mul(CFrame.Angles(pitch, 0, 0))
		.mul(new CFrame(0, 0, distance));
	camera.CameraType = Enum.CameraType.Scriptable;
	camera.CFrame = view;
	camera.Focus = center;
	taken = camera;
});

// The phone camera still writes its own view in that same frame: ours goes on top, and it carries on from there.
run.BindToRenderStep("LandingViewHold", Enum.RenderPriority.Camera.Value + 1, () => {
	if (!taken) return;
	taken.CFrame = view;
	taken.Focus = center;
});
