import { findJoint } from "./warlordRig";

const run = game.GetService("RunService");
interface FanCarry {
	release: () => void;
	attacking?: () => boolean;
	originalGrip: CFrame;
}
const carries = new Map<Instance, FanCarry>();

// WeaponGrip follows RightGripAttachment. The R15 palm points down at rest.
const shoulderPose = CFrame.Angles(0, math.rad(-8), 0).mul(CFrame.Angles(math.rad(19), 0, 0));
const elbowPose = CFrame.Angles(math.rad(47), 0, 0);
const wristPose = CFrame.Angles(math.rad(8), 0, math.rad(-5));

export function startFanIdle(model: Model, held: Instance): void {
	const grip = held.FindFirstChild("WeaponGrip", true);
	if (!grip?.IsA("Weld")) return;
	const hum = model.FindFirstChildOfClass("Humanoid");
	const root = model.FindFirstChild("HumanoidRootPart");
	const shoulder = findJoint(model, "RightShoulder");
	const elbow = findJoint(model, "RightElbow");
	const wrist = findJoint(model, "RightWrist");
	if (!hum || hum.RigType !== Enum.HumanoidRigType.R15 || !root?.IsA("BasePart") || !shoulder || !elbow || !wrist) return;

	const originalGrip = grip.C0;
	const upright = originalGrip.mul(CFrame.Angles(math.rad(16), 0, 0));
	let weight = 0;
	let saved: [CFrame, CFrame, CFrame] | undefined;
	const restore = () => {
		if (!saved) return;
		[shoulder.Transform, elbow.Transform, wrist.Transform] = saved;
		saved = undefined;
	};
	const carry: FanCarry = {
		originalGrip,
		release: () => {
			restore();
			if (weight > 0) grip.C0 = originalGrip;
			weight = 0;
		},
	};
	carries.set(held, carry);
	const before = run.PreAnimation.Connect(restore);
	const after = run.PreSimulation.Connect((dt) => {
		restore();
		const v = root.AssemblyLinearVelocity;
		if (carry.attacking?.() || hum.GetState() !== Enum.HumanoidStateType.Running ||
			hum.MoveDirection.Magnitude > 0.01 || v.X * v.X + v.Z * v.Z > 0.25) {
			carry.release();
			return;
		}
		if (weight < 1) {
			weight = math.min(1, weight + dt / 0.18);
			grip.C0 = originalGrip.Lerp(upright, weight);
		}
		saved = [shoulder.Transform, elbow.Transform, wrist.Transform];
		shoulder.Transform = saved[0].Lerp(shoulderPose, weight);
		elbow.Transform = saved[1].Lerp(elbowPose, weight);
		wrist.Transform = saved[2].Lerp(wristPose, weight);
	});
	held.Destroying.Once(() => {
		before.Disconnect();
		after.Disconnect();
		restore();
		carries.delete(held);
	});
}

export function fanIdleFor(held: Instance) {
	return carries.get(held);
}
