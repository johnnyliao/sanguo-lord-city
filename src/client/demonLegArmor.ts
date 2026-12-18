import type { Rig } from "./mutationLooks";

type Fit = (name: string, limb: BasePart, frame: CFrame, scale: Vector3) => void;
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

function joint(part: BasePart, name: string, fallback: Vector3): Vector3 {
	const attachment = part.FindFirstChild(name + "RigAttachment");
	return attachment?.IsA("Attachment") ? attachment.WorldPosition : fallback;
}

/** Frames use the sculpt's origin, not its bounding-box centre. fit offsets each
 * shell and its luminous inlay by their own baked Centre in the same frame. */
export function equipDemonLegArmor(r: Rig, fit: Fit): void {
	const waist = joint(r.lower, "Waist", r.lower.Position.add(v(0, r.lower.Size.Y * 0.4, 0)));
	const hipL = joint(r.lower, "LeftHip", r.lower.Position.sub(r.right.mul(r.lower.Size.X * 0.24)));
	const hipR = joint(r.lower, "RightHip", r.lower.Position.add(r.right.mul(r.lower.Size.X * 0.24)));
	const mid = hipL.Lerp(hipR, 0.5);
	const spread = math.max(0.4, hipR.sub(hipL).Magnitude);
	const width = math.clamp(r.lower.Size.X, spread * 1.84, spread * 2.34);
	const depth = math.clamp(r.lower.Size.Z, width * 0.74, width);
	const rise = math.clamp(waist.Y - mid.Y, spread * 0.45, spread * 0.85);
	const frame = (p: Vector3) => CFrame.lookAt(p, p.add(r.look));

	// wolfWaist's actual band runs from -0.19 to +0.21. The long tail and
	// dangling medallion account for the rest of its otherwise misleading height.
	// Raise the band over the original buckle. Broader waists also need
	// clearance for the projecting abdomen. Limit vertical scale for the tail.
	const broad = math.clamp((width - 1.85) / 1.55, 0, 1);
	const lift = 0.07 + 0.15 * broad;
	const bandY = math.min(rise * 1.92, 1.57);
	const belt = waist.add(r.look.mul(depth * 0.105)).add(v(0, lift, 0));
	fit("belt", r.lower, frame(belt), v(width / 1.7, bandY, depth / 1.19));
	const skirtTop = belt.Y - bandY * 0.116;
	for (const left of [true, false]) {
		const side = left ? "Left" : "Right";
		const thigh = r.model.FindFirstChild(side + "UpperLeg");
		const shin = left ? r.lll : r.rll;
		const foot = left ? r.lf : r.rf;
		const hip = left ? hipL : hipR;
		const knee = joint(shin, side + "Knee", shin.Position.add(v(0, shin.Size.Y * 0.5, 0)));
		const ankle = joint(foot, side + "Ankle", foot.Position.add(v(0, foot.Size.Y * 0.4, 0)));

		if (thigh?.IsA("BasePart")) {
			// Some thighs contain the entire skirt. Size the pair from the hips,
			// bringing the two front edges together under the belt's hanging crest.
			const top = skirtTop;
			const sy = math.max(0.18, (top - knee.Y) / 1.78);
			const origin = mid.Lerp(hip, 0.9);
			const skirt = v(origin.X, top - sy * 0.98, origin.Z).add(r.look.mul(depth * 0.035));
			const skirtDepth = math.clamp(thigh.Size.Z, depth, depth * 1.13);
			fit("tasset_" + side, thigh, frame(skirt), v(width / 1.55, sy, skirtDepth / 1.14));
		}

		// Keep both calves symmetric even if the original tunic protrudes further
		// over one shin. The sculpt is open at the back to allow knee motion.
		const calf = math.clamp(math.max(r.lll.Size.X, r.rll.Size.X), spread * 0.58, spread * 0.8);
		const length = math.max(0.1, knee.Y - ankle.Y);
		const shinDepth = math.clamp(foot.Size.Z * 0.77, calf, calf * 1.32);
		fit("greave_" + side, shin, frame(knee.Lerp(ankle, 0.5)), v(calf / 0.84, length / 0.72, shinDepth));

		// wolfBoot's sole is at -0.49 and its cuff at +0.26. Match the floor and
		// overlap the bottom of the greave so no daylight appears at the ankle.
		const bootHeight = math.max(foot.Size.Y, ankle.Y - r.sole) + length * 0.19;
		const sy = bootHeight / 0.75;
		const footCentre = foot.Position.Lerp(ankle, 0.14);
		const boot = v(footCentre.X, r.sole + 0.49 * sy, footCentre.Z);
		const bootWidth = math.max(calf * 0.96, foot.Size.X * 1.06);
		fit("boot_" + side, foot, frame(boot), v(bootWidth / 0.85, sy, foot.Size.Z / 1.38));
	}
}
