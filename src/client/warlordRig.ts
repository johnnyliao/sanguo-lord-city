/**
 * Rig helpers shared by the warlord pose modules (spearPose, bladePose): joint lookup, two-bone IK for legs,
 * elbow placement and rotation split. The instance names below are generic to every outfit (the outfit picks the look,
 * the weapon picks the actions); the helpers themselves take the names from their callers.
 */

/** Visible outfit body rig (clone of LookMeshes.<id>_body) in the outfit gear folder. */
export const OUTFIT_BODY = "OutfitBody";
/** Visible hands of the outfit body (weapons grip these). */
export const OUTFIT_HAND_RIGHT = "OutfitHandRight";
export const OUTFIT_HAND_LEFT = "OutfitHandLeft";
/** Weld that holds a warlord weapon in the right hand (created by attachOutfitWeapon). */
export const OUTFIT_WEAPON_WELD = "OutfitWeaponWeld";
/** Second weld on a spear, used while the two-hand idle grip is active. */
export const OUTFIT_WEAPON_IDLE_WELD = "OutfitWeaponIdleWeld";

const EPSILON = 0.001;

export function findJoint(body: Model, name: string): AnimationConstraint | undefined {
	const joint = body.FindFirstChild(name, true);
	return joint?.IsA("AnimationConstraint") ? joint : undefined;
}

export function numberAttr(source: Instance | undefined, name: string, fallback: number): number {
	const value = source?.GetAttribute(name);
	return typeIs(value, "number") ? value : fallback;
}

export function smooth(t: number): number {
	const c = math.clamp(t, 0, 1);
	return c * c * (3 - 2 * c);
}

export function placeElbow(shoulder: CFrame, target: Vector3, pole: Vector3, upper: number, lower: number): { elbow: Vector3; wrist: Vector3 } {
	const toWrist = target.sub(shoulder.Position);
	const distance = math.clamp(toWrist.Magnitude, math.abs(upper - lower) + EPSILON, upper + lower - EPSILON);
	const along = toWrist.Magnitude >= EPSILON ? toWrist.Unit : shoulder.LookVector;
	const toPole = pole.sub(shoulder.Position);
	const bend = toPole.sub(along.mul(toPole.Dot(along)));
	const fallback = math.abs(along.X) < 0.9 ? Vector3.xAxis : Vector3.yAxis;
	const outward = bend.Magnitude >= EPSILON ? bend.Unit : fallback.sub(along.mul(fallback.Dot(along))).Unit;
	const cosBend = math.clamp((upper * upper + distance * distance - lower * lower) / (2 * upper * distance), -1, 1);
	const upperDir = along.mul(cosBend).add(outward.mul(math.sqrt(1 - cosBend * cosBend)));
	return {
		elbow: shoulder.Position.add(upperDir.mul(upper)),
		wrist: shoulder.Position.add(along.mul(distance)),
	};
}

/** Signed twist angle (radians) of a rotation about a unit axis (swing-twist split). */
export function twistAbout(rotation: CFrame, axis: Vector3): number {
	const [rotAxis, angle] = rotation.ToAxisAngle();
	const along = rotAxis.Dot(axis) * math.sin(angle / 2);
	return 2 * math.atan2(along, math.cos(angle / 2));
}

/** Rotation whose first axis is `limb` and second axis is `axis` made orthogonal to it. */
export function hingeFrame(limb: Vector3, axis: Vector3): CFrame {
	const side = axis.sub(limb.mul(axis.Dot(limb)));
	const second = side.Magnitude >= EPSILON ? side.Unit : (math.abs(limb.X) < 0.9 ? Vector3.xAxis : Vector3.yAxis).Cross(limb).Unit;
	return CFrame.fromMatrix(Vector3.zero, limb, second);
}

export interface Leg {
	hip: AnimationConstraint;
	knee: AnimationConstraint;
	ankle: AnimationConstraint;
	foot: BasePart;
	upperToKnee: CFrame;
	kneeToAnkle: CFrame;
}

/** Foot frame rolled up onto its toes by `angle` (radians): the rear foot pushes off instead of dragging a flat sole. */
export function heelUp(foot: CFrame, size: Vector3, right: Vector3, up: Vector3, angle: number): CFrame {
	const toe = foot.Position.add(up.Cross(right).mul(size.Z * 0.35)).sub(up.mul(size.Y / 2));
	return new CFrame(toe).mul(CFrame.fromAxisAngle(right, -angle)).mul(new CFrame(toe).Inverse()).mul(foot);
}

export type LegPose = [hip: CFrame, knee: CFrame, ankle: CFrame];

export function findLeg(body: Model, side: "Right" | "Left"): Leg | undefined {
	const hip = findJoint(body, `${side}Hip`);
	const knee = findJoint(body, `${side}Knee`);
	const ankle = findJoint(body, `${side}Ankle`);
	const foot = ankle?.Attachment1?.Parent;
	if (hip === undefined || knee === undefined || ankle === undefined || !foot?.IsA("BasePart")) return undefined;
	const [hipEnd, kneeBase, kneeEnd, ankleBase] = [hip.Attachment1, knee.Attachment0, knee.Attachment1, ankle.Attachment0];
	if (hipEnd === undefined || kneeBase === undefined || kneeEnd === undefined || ankleBase === undefined || ankle.Attachment1 === undefined) return undefined;
	const upperToKnee = hipEnd.CFrame.ToObjectSpace(kneeBase.CFrame);
	const kneeToAnkle = kneeEnd.CFrame.ToObjectSpace(ankleBase.CFrame);
	if (upperToKnee.Position.Magnitude < EPSILON || kneeToAnkle.Position.Magnitude < EPSILON) return undefined;
	return { hip, knee, ankle, foot, upperToKnee, kneeToAnkle };
}

/** Two-bone leg IK: the ankle reaches footGoal's ankle point, the knee is a pure hinge pointing at the pole, and the foot keeps footGoal's rotation. */
export function solveLeg(leg: Leg, hipBase: CFrame, footGoal: CFrame, pole: Vector3): LegPose {
	const upper = leg.upperToKnee.Position.Magnitude;
	const lower = leg.kneeToAnkle.Position.Magnitude;
	const ankleAttach = leg.ankle.Attachment1!.CFrame;
	const ankleGoal = footGoal.mul(ankleAttach);
	const placement = placeElbow(hipBase, ankleGoal.Position, pole, upper, lower);
	const upperDir = placement.elbow.sub(hipBase.Position).Unit;
	const lowerDir = placement.wrist.sub(placement.elbow).Unit;
	const geo = upperDir.Cross(lowerDir);
	const toPole = pole.sub(placement.elbow);
	const poleSide = toPole.sub(upperDir.mul(toPole.Dot(upperDir)));
	const poleHinge = poleSide.Magnitude >= EPSILON ? upperDir.Cross(poleSide.Unit.mul(-1)) : geo;
	const weight = math.clamp(geo.Magnitude / 0.2, 0, 1);
	const blended = (geo.Magnitude >= EPSILON ? geo.Unit.mul(weight) : Vector3.zero).add(poleHinge.mul(1 - weight));
	const hinge = blended.Magnitude >= EPSILON ? blended.Unit : poleHinge;
	// Rest legs are nearly straight, so the rest hinge falls back to the attachment's -X (a knee bends the shin backward).
	const restUpper = leg.upperToKnee.Position.Unit;
	const restLower = leg.upperToKnee.Rotation.mul(leg.kneeToAnkle.Position.Unit);
	const restCross = restUpper.Cross(restLower);
	const hingeUpper = restCross.Magnitude >= 0.05 ? restCross.Unit : leg.upperToKnee.RightVector.mul(-1);
	const hingeKnee = leg.upperToKnee.Rotation.Inverse().mul(hingeUpper);
	const hipEnd = new CFrame(hipBase.Position).mul(hingeFrame(upperDir, hinge).mul(hingeFrame(restUpper, hingeUpper).Inverse()));
	const kneeBase = hipEnd.mul(leg.upperToKnee);
	const kneeEnd = new CFrame(kneeBase.Position).mul(hingeFrame(lowerDir, hinge).mul(hingeFrame(leg.kneeToAnkle.Position.Unit, hingeKnee).Inverse()));
	const ankleBase = kneeEnd.mul(leg.kneeToAnkle);
	return [hipBase.ToObjectSpace(hipEnd), kneeBase.ToObjectSpace(kneeEnd), ankleBase.Rotation.ToObjectSpace(ankleGoal.Rotation)];
}
