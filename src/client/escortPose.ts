// Client: the arms of an escorted general are bound (綁手). While a general is carried (its model in the StealGenerals folder has
// StealState "carried"), its shoulders and elbows are set every frame: the upper arms lie against the body, pulled a little back,
// and the elbows are bent. The walk clip keeps driving the legs. The joints may be AnimationConstraint or Motor6D (both have
// Transform). The Animator writes its values in the animation step: PreAnimation hands back the values it had before we bound them,
// and PreSimulation (after that step, before the constraints are solved) writes the bound pose, so nothing builds up frame to frame.
const Workspace = game.GetService("Workspace");
const RunService = game.GetService("RunService");

/** Must match CARRY_FOLDER in src/server/stealService.ts. */
const CARRY_FOLDER = "StealGenerals";
/**
 * Angles in the character's own frame (as in bladeAttack.ts): + pitch swings an arm forward, - back; + roll swings the left arm
 * inward (toward the body) and the right arm outward, so the right arm takes the negated roll.
 */
const SHOULDER_PITCH = -0.05;
const SHOULDER_IN = 0.85;
const ELBOW_BEND = 0.03;

type Joint = AnimationConstraint | Motor6D;

/** Values the Animator wrote into each bound joint, to hand back in PreAnimation. */
const synced = new Map<Joint, CFrame>();

function jointOf(model: Model, name: string): Joint | undefined {
	const found = model.FindFirstChild(name, true);
	if (found === undefined) return undefined;
	if (found.IsA("AnimationConstraint") || found.IsA("Motor6D")) return found;
	return undefined;
}

/** Rotation of the joint's parent frame: Part0 with C0 (Motor6D) or with Attachment0 (AnimationConstraint). */
function parentFrameOf(joint: Joint): CFrame | undefined {
	const part = joint.Part0;
	if (part === undefined) return undefined;
	if (joint.IsA("Motor6D")) return part.CFrame.Rotation.mul(joint.C0.Rotation);
	const attachment = joint.Attachment0;
	return attachment === undefined ? undefined : part.CFrame.Rotation.mul(attachment.CFrame.Rotation);
}

/** Writes the joint so that its child is turned from its rest pose by the world rotation `own` (the Animator's value is saved first). */
export function bind(model: Model, name: string, own: CFrame): void {
	const joint = jointOf(model, name);
	if (joint === undefined) return;
	const parent = parentFrameOf(joint);
	if (parent === undefined) return;
	if (!synced.has(joint)) synced.set(joint, joint.Transform);
	joint.Transform = parent.Inverse().mul(own).mul(parent);
}

export function bindArms(model: Model): void {
	const root = model.FindFirstChild("HumanoidRootPart");
	if (root === undefined || !root.IsA("BasePart")) return;
	const basis = root.CFrame.Rotation;
	const inverse = basis.Inverse();
	const pitch = (angle: number): CFrame => basis.mul(CFrame.Angles(angle, 0, 0)).mul(inverse);
	const roll = (angle: number): CFrame => basis.mul(CFrame.Angles(0, 0, angle)).mul(inverse);
	bind(model, "LeftShoulder", pitch(SHOULDER_PITCH).mul(roll(SHOULDER_IN)));
	bind(model, "LeftElbow", pitch(ELBOW_BEND));
	bind(model, "RightShoulder", pitch(SHOULDER_PITCH).mul(roll(-SHOULDER_IN)));
	bind(model, "RightElbow", pitch(ELBOW_BEND));
}

/** PreAnimation: hands the joints back to the Animator (the values it wrote before we bound them). */
function restore(): void {
	for (const [joint, value] of synced) joint.Transform = value;
	synced.clear();
}

/** PreSimulation: binds the arms of every general that is carried right now. A general no longer carried is left to the Animator. */
function bindCarried(): void {
	const folder = Workspace.FindFirstChild(CARRY_FOLDER);
	if (folder === undefined) return;
	for (const m of folder.GetChildren()) {
		if (m.IsA("Model") && m.GetAttribute("StealState") === "carried") bindArms(m);
	}
}

RunService.PreAnimation.Connect(restore);
RunService.PreSimulation.Connect(bindCarried);
