// R15 idle for the fish skin. Yield all three joints throughout a stroke,
// independent of the order in which PreSimulation callbacks run.
type Joint = AnimationConstraint | Motor6D;
const run = game.GetService("RunService");
const targets = [
	CFrame.Angles(math.rad(-5), math.rad(-6), math.rad(6)),
	CFrame.Angles(math.rad(45), 0, 0),
	CFrame.Angles(math.rad(3), math.rad(-11), 0),
];

export function startFishIdle(avatar: Model, fish: Instance): void {
	const human = avatar.FindFirstChildOfClass("Humanoid");
	const root = avatar.FindFirstChild("HumanoidRootPart");
	if (!human || human.RigType !== Enum.HumanoidRigType.R15 || !root?.IsA("BasePart")) return;
	const joints = new Array<Joint>();
	for (const name of ["RightShoulder", "RightElbow", "RightWrist"]) {
		const joint = avatar.FindFirstChild(name, true);
		if (!joint || !(joint.IsA("AnimationConstraint") || joint.IsA("Motor6D"))) return;
		joints.push(joint);
	}

	let blend = 0;
	const saved = new Array<CFrame>();
	function restore() {
		saved.forEach((pose, i) => (joints[i].Transform = pose));
		saved.clear();
	}
	const before = run.PreAnimation.Connect(restore);
	const after = run.PreSimulation.Connect((dt) => {
		restore();
		if (fish.GetAttribute("Swinging") === true) {
			blend = 0;
			return;
		}
		const velocity = root.AssemblyLinearVelocity;
		const still = human.GetState() === Enum.HumanoidStateType.Running && human.MoveDirection.Magnitude < 0.05
			&& velocity.X ** 2 + velocity.Z ** 2 < 0.25;
		blend = math.clamp(blend + (still ? 6 : -12) * dt, 0, 1);
		if (blend === 0) return;
		joints.forEach((joint, i) => {
			saved.push(joint.Transform);
			joint.Transform = joint.Transform.Lerp(targets[i], blend);
		});
	});
	fish.Destroying.Once(() => {
		before.Disconnect();
		after.Disconnect();
		restore();
	});
}
