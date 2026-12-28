// [TEST ONLY test/spear-3way-compare] V6 mode, stroke 5: the spear head slams the ground.
// Ground burst: the project's boss dust shockwave (dustShockwaveFx.ts) at its smallest radius, on the floor under the spear tip.
// Feedback only for the local lord: the heavy haptic and camera shake of combatHaptics.ts (shared with the confirmed finisher hit).
import { playDustShockwave } from "./dustShockwaveFx";
import { heavyFinisherFeedback } from "./combatHaptics";

const Workspace = game.GetService("Workspace");
const Players = game.GetService("Players");

const SLAM_RADIUS = 5;
const SLAM_POWER = 0.8;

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
	if (model === Players.LocalPlayer.Character) heavyFinisherFeedback();
}
