import { FAN_STROKES } from "shared/spearCombo";
import { ATTACKS } from "shared/fieldCombat";
import { FAN_FRAMES } from "./fanClip";

const run = game.GetService("RunService");
const names = [
	"Root", "Waist", "Neck", "LeftShoulder", "LeftElbow", "LeftWrist", "RightShoulder", "RightElbow", "RightWrist",
	"LeftHip", "LeftKnee", "LeftAnkle", "RightHip", "RightKnee", "RightAnkle",
];
const duration = ATTACKS.fan.cooldown;
type Joint = Motor6D | AnimationConstraint;

// Evaluate the same attachment chain as the animator before physics moves the parts.
function child(parent: CFrame, joint: Joint) {
	if (joint.IsA("Motor6D")) return parent.mul(joint.C0).mul(joint.Transform).mul(joint.C1.Inverse());
	const a = joint.Attachment0;
	const b = joint.Attachment1;
	return a && b ? parent.mul(a.CFrame).mul(joint.Transform).mul(b.CFrame.Inverse()) : parent;
}

function rotation(row: number[], index: number) {
	const i = 3 + index * 4;
	return new CFrame(0, 0, 0, row[i], row[i + 1], row[i + 2], row[i + 3]);
}

// Roll the wrist around the character's forward axis at the held pose to clear the eyes.
const loadChest = CFrame.Angles(math.rad(-9), math.rad(16), math.rad(7));
const heldPose = FAN_FRAMES[80];
const heldForearm = loadChest.mul(rotation(heldPose, 0)).mul(rotation(heldPose, 1))
	.mul(rotation(heldPose, 6)).mul(rotation(heldPose, 7));
const wristAxis = heldForearm.VectorToObjectSpace(Vector3.zAxis);

export function createFanClipPose(model: Model, root: BasePart, weld: Weld, ribbon: (active: boolean) => void) {
	const joints = new Map<string, Joint>();
	for (const joint of model.GetDescendants()) {
		if (joint.IsA("AnimationConstraint")) joints.set(joint.Name, joint);
		else if (joint.IsA("Motor6D") && !joints.has(joint.Name)) joints.set(joint.Name, joint);
	}
	const hum = model.FindFirstChildOfClass("Humanoid");
	const base = joints.get("Root");
	const soles = ["Left", "Right"].map((side) => {
		const hip = joints.get(side + "Hip");
		const knee = joints.get(side + "Knee");
		const ankle = joints.get(side + "Ankle");
		const foot = model.FindFirstChild(side + "Foot");
		if (!hip || !knee || !ankle || !foot?.IsA("BasePart")) return undefined;
		return (body: CFrame) => {
			const cf = child(child(child(body, hip), knee), ankle);
			const h = foot.Size.mul(0.5);
			return cf.Y - math.abs(cf.RightVector.Y) * h.X - math.abs(cf.UpVector.Y) * h.Y - math.abs(cf.LookVector.Y) * h.Z;
		};
	});
	const saved = new Map<Joint, CFrame>();
	const from = new Map<Joint, CFrame>();
	let home = weld.C0;
	let grip = home;
	let stroke = -1;
	let age = 0;
	let facing = CFrame.identity;
	const waist = joints.get("Waist");
	const neck = joints.get("Neck");
	let gate = 1;
	const restore = () => {
		for (const [joint, value] of saved) joint.Transform = value;
		saved.clear();
	};
	const cancel = () => {
		if (stroke < 0) return;
		stroke = -1;
		restore();
		weld.C0 = home;
		ribbon(false);
	};
	const before = run.PreAnimation.Connect(restore);
	const after = run.PreSimulation.Connect((dt) => {
		if (stroke < 0) return;
		restore();
		if (!weld.IsDescendantOf(model) || (hum && hum.Health <= 0) || age >= duration + 0.23) {
			cancel();
			return;
		}
		const { start, strike, release } = FAN_STROKES[stroke];
		const lastFrame = FAN_STROKES[stroke + 1]?.start ?? FAN_FRAMES.size() - 1;
		let row = age < release
			? start + (strike - start) * age / release
			: strike + (lastFrame - strike) * math.min(1, (age - release) / (duration - release));
		// Third sweep: load on the left foot, hold, then accelerate through the release.
		let load = 0;
		if (stroke === 2) {
			const wind = math.min(1, age / 0.14);
			const swing = math.clamp((age - (release - 0.1)) / 0.1, 0, 1);
			const settle = release + 0.065;
			const ease = wind * wind * (3 - 2 * wind);
			load = ease * (1 - swing * swing * (3 - 2 * swing));
			if (age < release) row = start + (80 - start) * ease + (strike - 80) * swing;
			else if (age < settle) row = strike + (96 - strike) * (age - release) / (settle - release);
			else row = 96 + (lastFrame - 96) * math.min(1, (age - settle) / (duration - settle));
		}
		const i = math.floor(row);
		const a = FAN_FRAMES[i];
		const b = FAN_FRAMES[math.min(i + 1, FAN_FRAMES.size() - 1)];
		const turn = (j: number) => rotation(a, j).Lerp(rotation(b, j), row - i);
		const blend = math.min(age / 0.065, 1);
		const weight = math.min(1, (duration + 0.23 - age) / 0.23);
		const v = root.AssemblyLinearVelocity;
		gate += math.clamp((v.X * v.X + v.Z * v.Z > 4 ? 0 : 1) - gate, -dt * 10, dt * 10);
		const pelvis = turn(0);
		const hips = CFrame.identity.Lerp(pelvis, gate);
		// Keep the travelling spin close to the physical root, and let locomotion own the legs on the run.
		const pos = new Vector3(a[0], a[1], a[2]).Lerp(new Vector3(b[0], b[1], b[2]), row - i);
		const shift = new Vector3(pos.X, (pos.Y - 1.12) * 2, pos.Z).mul(model.GetScale() * gate);
		for (let j = 0; j < names.size(); j++) {
			const joint = joints.get(names[j]);
			if (!joint) continue;
			const live = joint.Transform;
			saved.set(joint, live);
			let goal = turn(j);
			if (j === 0) goal = new CFrame(shift).mul(hips).mul(CFrame.identity.Lerp(live, 1 - gate));
			if (j === 1) {
				let chest = pelvis.mul(goal);
				if (load > 0) chest = CFrame.identity.Lerp(loadChest, load).mul(chest);
				goal = hips.Inverse().mul(chest);
			}
			if (j === 8 && load > 0) goal = CFrame.fromAxisAngle(wristAxis, math.rad(54 * load)).mul(goal);
			joint.Transform = live.Lerp((from.get(joint) ?? live).Lerp(goal, blend), weight * (j >= 9 ? gate : 1));
		}
		// Cancel the actual blended torso rotation in neck attachment space, even while running.
		if (base && waist && neck) {
			const chest = child(child(root.CFrame, base), waist);
			const socket = neck.IsA("Motor6D") ? neck.C1 : neck.Attachment1?.CFrame;
			if (socket) {
				const head = child(chest, neck);
				const correction = socket.Rotation.Inverse().mul(head.Rotation.Inverse()).mul(facing).mul(socket.Rotation);
				neck.Transform = neck.Transform.mul(CFrame.identity.Lerp(correction, weight));
			}
		}
		// This clip always has a supporting foot. Compensate for R15 body proportions, including tilted soles.
		if (base && hum && gate > 0 && soles[0] && soles[1]) {
			const body = child(CFrame.identity, base);
			const floor = math.min(soles[0](body), soles[1](body));
			const lift = -hum.HipHeight - root.Size.Y / 2 - floor;
			base.Transform = base.Transform.add(Vector3.yAxis.mul(lift * gate));
		}
		const target = new CFrame(home.Position).mul(turn(names.size())).mul(weld.C1.Rotation);
		weld.C0 = home.Lerp(grip.Lerp(target, blend), weight);
		// Stop before the wrist turns back, or the fan tip draws a second edge.
		ribbon(age >= release - 0.105 && age <= release + 0.055);
	});
	return {
		active: () => stroke >= 0,
		play(n: number, direction?: Vector3) {
			facing = direction && direction.Magnitude > 0.001 ? CFrame.lookAt(Vector3.zero, direction) : root.CFrame.Rotation;
			if (stroke < 0) {
				home = weld.C0;
				const v = root.AssemblyLinearVelocity;
				gate = v.X * v.X + v.Z * v.Z > 4 ? 0 : 1;
			}
			grip = weld.C0;
			from.clear();
			for (const [, joint] of joints) from.set(joint, joint.Transform);
			stroke = n - 1;
			age = 0;
		},
		update(dt: number) {
			if (stroke >= 0) age += dt;
		},
		cancel,
		destroy() {
			cancel();
			before.Disconnect();
			after.Disconnect();
		},
	};
}
