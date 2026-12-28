// [TEST ONLY test/spear-3way-compare] V6 mode, stroke 5: the spear head slams the ground.
// Ground burst: the project's boss dust shockwave (dustShockwaveFx.ts) at its smallest radius, on the floor under the spear tip.
// Feedback only for the local lord: a short decaying camera kick (cameraKick.ts, same scheme as fieldImpact.ts) and a phone haptic.
import { playDustShockwave } from "./dustShockwaveFx";
import { kickCamera } from "./cameraKick";

const Workspace = game.GetService("Workspace");
const Players = game.GetService("Players");
const Debris = game.GetService("Debris");
const RunService = game.GetService("RunService");
const GuiService = game.GetService("GuiService");

const SLAM_RADIUS = 5;
const SLAM_POWER = 0.8;
const SHAKE_SECONDS = 0.26;
const SHAKE_AMP = 0.075; // camera-space studs at the start, a bit stronger than the basic finisher kick (0.065)
const HAPTIC_SECONDS = 0.3;

const rayParams = new RaycastParams();
rayParams.FilterType = Enum.RaycastFilterType.Exclude;
rayParams.RespectCanCollide = true;

/** Floor under `at`: straight down, skipping characters and the shockwave folders. */
function floorUnder(at: Vector3, model: Model, fallbackY: number): Vector3 {
	const skip: Instance[] = [model];
	const fx = Workspace.FindFirstChild("DustShockwaveFx");
	if (fx) skip.push(fx);
	const from = new Vector3(at.X, math.max(at.Y, fallbackY) + 6, at.Z);
	for (let i = 0; i < 6; i++) {
		rayParams.FilterDescendantsInstances = skip;
		const hit = Workspace.Raycast(from, new Vector3(0, -80, 0), rayParams);
		if (!hit) break;
		const owner = hit.Instance.FindFirstAncestorOfClass("Model");
		if (owner?.FindFirstChildOfClass("Humanoid")) {
			skip.push(owner);
			continue;
		}
		return hit.Position;
	}
	return new Vector3(at.X, fallbackY, at.Z);
}

function spearTip(model: Model): Vector3 | undefined {
	const trail = model.FindFirstChild("Weapon")?.FindFirstChild("StrikeTrail", true);
	const tip = trail?.GetAttribute("Tip");
	const part = trail?.Parent;
	return typeIs(tip, "Vector3") && part?.IsA("BasePart") ? part.CFrame.PointToWorldSpace(tip) : undefined;
}

// Camera kick: one binding, only while a slam shake runs.
let shakeAt = -math.huge;
let bound = false;
function stepShake(): void {
	const age = os.clock() - shakeAt;
	const camera = Workspace.CurrentCamera;
	if (age >= SHAKE_SECONDS || !camera) {
		if (bound) RunService.UnbindFromRenderStep("SpearV6SlamShake");
		bound = false;
		return;
	}
	const kick = SHAKE_AMP * (1 - age / SHAKE_SECONDS) ** 2;
	const punch = kick * math.cos(age * 48);
	kickCamera(
		camera,
		new CFrame(punch * 2.2, -kick * 9, -punch * 12).mul(CFrame.Angles(-kick * math.abs(math.cos(age * 70)), punch * 0.35, punch * 0.3)),
	);
}

function cameraShake(): void {
	if (GuiService.ReducedMotionEnabled) return;
	shakeAt = os.clock();
	if (bound) return;
	bound = true;
	RunService.BindToRenderStep("SpearV6SlamShake", Enum.RenderPriority.Camera.Value + 2, stepShake);
}

function haptic(): void {
	const played = pcall(() => {
		const effect = new Instance("HapticEffect");
		effect.Type = Enum.HapticEffectType.GameplayExplosion;
		effect.Parent = Workspace;
		effect.Play();
		Debris.AddItem(effect, 2);
	});
	if (played[0]) return;
	pcall(() => {
		const haptics = game.GetService("HapticService");
		const pads = [Enum.UserInputType.Gamepad1, Enum.UserInputType.Touch];
		for (const pad of pads) {
			if (haptics.IsMotorSupported(pad, Enum.VibrationMotor.Large)) haptics.SetMotor(pad, Enum.VibrationMotor.Large, 1);
		}
		task.delay(HAPTIC_SECONDS, () => {
			pcall(() => {
				for (const pad of pads) {
					if (haptics.IsMotorSupported(pad, Enum.VibrationMotor.Large)) haptics.SetMotor(pad, Enum.VibrationMotor.Large, 0);
				}
			});
		});
	});
}

/** Called by spearPoseV6 when stroke 5 reaches its contact frame. */
export function playSpearV6Slam(model: Model): void {
	const root = model.FindFirstChild("HumanoidRootPart");
	if (!root?.IsA("BasePart")) return;
	const hum = model.FindFirstChildOfClass("Humanoid");
	const feetY = root.Position.Y - root.Size.Y / 2 - (hum?.HipHeight ?? 2);
	const look = new Vector3(root.CFrame.LookVector.X, 0, root.CFrame.LookVector.Z);
	const tip = spearTip(model) ?? root.Position.add(look.Magnitude > 0.01 ? look.Unit.mul(6) : Vector3.zero);
	// The tip may sit slightly behind or beside the body; keep the burst in front of the lord.
	playDustShockwave(floorUnder(tip, model, feetY), SLAM_RADIUS, SLAM_POWER);
	if (model === Players.LocalPlayer.Character) {
		cameraShake();
		haptic();
	}
}
