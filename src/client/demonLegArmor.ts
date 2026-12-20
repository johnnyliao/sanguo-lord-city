import type { Build, Rig } from "./mutationLooks";

type Fit = (name: string, limb: BasePart, frame: CFrame, scale: Vector3) => void;
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

function joint(part: BasePart, name: string, fallback: Vector3): Vector3 {
	const attachment = part.FindFirstChild(name + "RigAttachment");
	return attachment?.IsA("Attachment") ? attachment.WorldPosition : fallback;
}

/** Frames use the sculpt's origin, not its bounding-box centre. fit offsets each
 * shell and its luminous inlay by their own baked Centre in the same frame. */
export function equipDemonLegArmor(b: Build, r: Rig, fit: Fit): void {
	const waist = joint(r.lower, "Waist", r.lower.Position.add(v(0, r.lower.Size.Y * 0.4, 0)));
	const hipL = joint(r.lower, "LeftHip", r.lower.Position.sub(r.right.mul(r.lower.Size.X * 0.24)));
	const hipR = joint(r.lower, "RightHip", r.lower.Position.add(r.right.mul(r.lower.Size.X * 0.24)));
	const mid = hipL.Lerp(hipR, 0.5);
	const spread = math.max(0.4, hipR.sub(hipL).Magnitude);
	const width = math.clamp(r.lower.Size.X, spread * 1.84, spread * 2.34);
	const depth = math.clamp(r.lower.Size.Z, width * 0.74, width);
	const rise = math.clamp(waist.Y - mid.Y, spread * 0.45, spread * 0.85);
	const frame = (p: Vector3) => CFrame.lookAt(p, p.add(r.look));

	// Lift the fang belt over the original buckle on broad waists.
	const broad = math.clamp((width - 1.85) / 1.55, 0, 1);
	const lift = 0.07 + 0.15 * broad;
	const bandY = math.min(rise * 1.92, 1.57);
	const belt = waist.add(r.look.mul(depth * 0.105)).add(v(0, lift, 0));
	fit("belt", r.lower, frame(belt), v(width / 1.7, bandY, depth / 1.26));
	const skirtTop = belt.Y - bandY * 0.09;

	// A tapered centre guard bridges the gap without covering the knees.
	const kneeLine = (joint(r.lll, "LeftKnee", r.lll.Position).Y + joint(r.rll, "RightKnee", r.rll.Position).Y) / 2;
	const drop = math.max(0.3, skirtTop - kneeLine);
	// Seat the top inside the belt and rake the point over the tunic.
	const guard = frame(belt).mul(new CFrame(0, -bandY * 0.08, -depth * 0.565))
		.mul(CFrame.Angles(math.rad(7), 0, 0)).mul(new CFrame(0, -drop * 0.23, 0));
	const kite = (radius: number, up: number, down: number, front: number, color: Color3, glow = false) => {
		for (const sign of [-1, 1]) {
			const y = Vector3.xAxis.mul(sign);
			for (const upper of [true, false]) {
				const z = Vector3.yAxis.mul(upper ? -1 : 1);
				const h = (upper ? up : down) * drop;
				const w = radius * width;
				const cf = CFrame.fromMatrix(v(sign * w / 2, (upper ? h : -h) / 2, -front * width), y.Cross(z), y, z);
				b.part("DemonGuard", Enum.PartType.Wedge, v(width * 0.022, w, h), guard.mul(cf), r.lower,
					color, glow ? Enum.Material.Neon : Enum.Material.Metal);
			}
		}
	};
	kite(0.154, 0.31, 0.54, 0, Color3.fromRGB(143, 119, 187));
	kite(0.135, 0.28, 0.48, 0.008, Color3.fromRGB(36, 23, 66));
	kite(0.042, 0.11, 0.22, 0.016, Color3.fromRGB(116, 42, 198), true);

	for (const left of [true, false]) {
		const side = left ? "Left" : "Right";
		const thigh = r.model.FindFirstChild(side + "UpperLeg");
		const shin = left ? r.lll : r.rll;
		const foot = left ? r.lf : r.rf;
		const hip = left ? hipL : hipR;
		const knee = joint(shin, side + "Knee", shin.Position.add(v(0, shin.Size.Y * 0.5, 0)));
		const ankle = joint(foot, side + "Ankle", foot.Position.add(v(0, foot.Size.Y * 0.4, 0)));

		if (thigh?.IsA("BasePart")) {
			// The single row starts at +0.98 and ends at +0.12. Leave the
			// knee clear and tilt the panel away from the centre seam.
			const sy = math.max(0.18, (skirtTop - knee.Y) * 0.73);
			const anchor = mid.Lerp(hip, 0.96).add(r.look.mul(depth * 0.055));
			const top = frame(v(anchor.X, skirtTop, anchor.Z));
			const skirt = top.mul(CFrame.Angles(0, 0, math.rad(left ? -9 : 9))).mul(new CFrame(0, -sy * 0.98, 0));
			const skirtDepth = math.clamp(thigh.Size.Z, depth, depth * 1.13);
			fit("tasset_" + side, thigh, skirt, v(width / 1.89, sy, skirtDepth / 1.19));
		}

		// Keep both calves symmetric even if the original tunic protrudes further
		// over one shin. The sculpt is open at the back to allow knee motion.
		const calf = math.clamp(math.max(r.lll.Size.X, r.rll.Size.X), spread * 0.58, spread * 0.8);
		const length = math.max(0.1, knee.Y - ankle.Y);
		const shinDepth = math.clamp(foot.Size.Z * 0.77, calf, calf * 1.32);
		fit("greave_" + side, shin, frame(knee.Lerp(ankle, 0.5)), v(calf / 0.91, length / 0.78, shinDepth));

		// wolfBoot's sole is at -0.49 and its cuff at +0.26. Match the floor and
		// overlap the bottom of the greave so no daylight appears at the ankle.
		const bootHeight = math.max(foot.Size.Y, ankle.Y - r.sole) + length * 0.13;
		const sy = bootHeight / 0.75;
		const footCentre = foot.Position.Lerp(ankle, 0.14);
		const boot = v(footCentre.X, r.sole + 0.49 * sy, footCentre.Z);
		const bootWidth = math.max(calf * 0.96, foot.Size.X * 1.01);
		fit("boot_" + side, foot, frame(boot), v(bootWidth / 0.85, sy, foot.Size.Z / 1.38));
	}
}
