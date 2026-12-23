// The hand and body of 一瞬千斬, played by bladePose.playStroke: one entry per cut of STORM_CUTS, its contact on the cut's `at`.
// A closed loop of four (flat right to left; high left to low right; low right to high left; flat left to right), twice and a half,
// then the overhead slam from low right, past the right side of the head. Each cut draws back deeper than the follow-through before
// it, then whips through: the strike takes 0.045 s and is fastest at the contact. The grip stays below the chin (beside the head only
// in the raise). Grip and blade keys: BladeStroke.
import { STORM_CUTS } from "shared/thousandSlashes";
import type { BladeStroke } from "./bladePose";

const v = (x: number, y: number, z = 0) => new Vector3(x, y, z);

type Times = BladeStroke["time"];
// Wind-up to 0.08 s, strike to the contact at 0.125, follow-through to 0.158, a short settle, and the next cut 0.2 s after this one.
const cutTime: Times = [0.08, 0.102, 0.125, 0.143, 0.2, 0.45];
// Raise (by SLAM's `raise`), a tiny hang, the fall from 0.095 to the contact, a dead stop, and held until the storm is over.
const slamTime: Times = [0.095, 0.145, 0.16, 0.49, 0.5, 0.7];

// A stroke starts on the first frame after its `start` and the pose is drawn a frame behind: started this much early, the
// blade crosses the front on the hit (measured).
const LEAD = 0.012;
const SLAM_LEAD = 0.012;

type Shape = Omit<BladeStroke, "id" | "time" | "cut">;

// The body swings right and left in turn (hips, chest, pelvis shift), the free arm goes the other way. Channels: wind-up, contact,
// follow-through; the pelvis loads back over the far foot and lands with the blade. Rising cuts stand up more than falling ones.
// The stance stays wide: the front foot holds.
const FLAT_LEFT: Shape = {
	grip: [v(0.95, -0.1, 0.42), v(0.55, -0.18, 0.85), v(-0.15, -0.24, 0.97), v(-0.75, -0.02, 0.6), v(-0.68, -0.05, 0.64)],
	blade: [v(120, 8), v(55, 2), v(-8, -2), v(-125, 0), v(-110, 6)],
	hipYaw: v(-23, 13, 29), waistYaw: v(-22, 19, 25), lean: v(-8, 24, 14),
	leftShoulder: v(25, 0, -20), leftElbow: v(30, 20, 35),
	step: 1.8, forward: 1.75, drop: 0.9,
	barrage: { elbow: [v(0.8, -0.6, -0.15), v(0.7, -0.65, 0), v(0.55, -0.75, 0.1), v(0.15, -0.9, 0.35), v(0.15, -0.9, 0.35)], leftOut: v(35, 50, 30), shift: v(0.22, -0.25, -0.3), level: [1, 2] },
};
const FALL_RIGHT: Shape = {
	grip: [v(-0.8, 0.02, 0.55), v(-0.45, -0.25, 0.85), v(0.35, -0.34, 0.95), v(0.72, -0.5, 0.4), v(0.68, -0.48, 0.47)],
	blade: [v(-125, 44), v(-65, 8), v(0, 0), v(100, -34), v(85, -30)],
	hipYaw: v(29, -11, -24), waistYaw: v(25, -15, -23), lean: v(10, 30, 26),
	leftShoulder: v(-20, 5, 15), leftElbow: v(35, 30, 30),
	step: 1.8, forward: 1.9, drop: 0.92,
	barrage: { elbow: [v(0.15, -0.9, 0.35), v(0.3, -0.9, 0.2), v(0.5, -0.85, 0.15), v(0.85, -0.5, -0.3), v(0.85, -0.5, -0.3)], leftOut: v(28, 42, 25), shift: v(-0.22, 0.25, 0.3), level: [0, 1, 2] },
};
const RISE_LEFT: Shape = {
	grip: [v(0.78, -0.52, 0.32), v(0.48, -0.4, 0.72), v(-0.05, -0.18, 0.98), v(-0.7, 0.02, 0.62), v(-0.62, 0, 0.66)],
	blade: [v(112, -26), v(50, -16), v(-8, 4), v(-112, 22), v(-97, 26)],
	hipYaw: v(-24, 10, 28), waistYaw: v(-23, 14, 26), lean: v(22, 4, -6),
	leftShoulder: v(25, 0, -20), leftElbow: v(30, 40, 35),
	step: 1.8, forward: 1.7, drop: 0.87,
	barrage: { elbow: [v(0.85, -0.5, -0.3), v(0.75, -0.65, 0), v(0.55, -0.75, 0.1), v(0.15, -0.9, 0.35), v(0.15, -0.9, 0.35)], leftOut: v(35, 48, 30), shift: v(0.22, -0.25, -0.3) },
};
const FLAT_RIGHT: Shape = {
	grip: [v(-0.76, 0.04, 0.56), v(-0.55, -0.14, 0.8), v(0.4, -0.2, 0.95), v(0.9, -0.1, 0.5), v(0.84, -0.11, 0.55)],
	blade: [v(-114, 40), v(-60, 18), v(8, 3), v(108, 6), v(93, 6)],
	hipYaw: v(28, -9, -23), waistYaw: v(26, -13, -22), lean: v(-10, 6, -4),
	leftShoulder: v(-20, 5, 25), leftElbow: v(35, 30, 30),
	step: 1.8, forward: 1.8, drop: 0.9,
	barrage: { elbow: [v(0.15, -0.9, 0.35), v(0.3, -0.9, 0.3), v(0.7, -0.7, 0), v(0.8, -0.6, -0.15), v(0.8, -0.6, -0.15)], leftOut: v(28, 40, 35), shift: v(-0.22, 0.25, 0.3), level: [1, 2, 3, 4] },
};
/** How much further the hips and the chest turn than the shapes above say. */
const TURN = 0.9;
const LOOP = [FLAT_LEFT, FALL_RIGHT, RISE_LEFT, FLAT_RIGHT];
// Grip height (arm lengths) and lean (degrees) of each pass through the loop, so the passes do not look copied.
const PASS_DROP = [0, -0.09, -0.04];
const PASS_LEAN = [0, 4, -3];

const SLAM: Shape = {
	grip: [v(0.72, -0.5, 0.4), v(0.2, 0.9, 0.1), v(0.19, -0.38, 0.865), v(0.17, -0.5, 0.81), v(0.27, -0.52, 0.66)],
	blade: [v(100, -34), v(0, 122), v(40, -39.2), v(41, -35.2), v(44, -18)],
	hipYaw: v(-24, 5, 8), waistYaw: v(-23, 6, 11), lean: v(-18, 38, 42),
	leftShoulder: v(40, 75, 60), leftElbow: v(30, 10, 10),
	step: 3.4, forward: 1.9, drop: 1.25,
	// maxYaw 0: the automatic solve may not turn the blade off the middle. The left hand comes in under the right one.
	barrage: { elbow: [v(0.85, -0.5, -0.3), v(0.8, -0.3, 0.55), v(0.75, -0.65, 0), v(0.7, -0.7, -0.1), v(0.7, -0.7, -0.1)], leftOut: v(30, -35, -25), shift: v(0.12, 0, 0), level: [2, 3], maxYaw: 0, raise: 0.09 },
};

function shaped(shape: Shape, id: string, time: Times, cut: Vector2, dy = 0, dLean = 0, turn = 1): BladeStroke {
	const lower = (key: Vector3) => key.add(v(0, dy, 0));
	const [w, m, i, f, r] = shape.grip;
	return {
		...shape, id, time, cut,
		grip: [lower(w), lower(m), lower(i), lower(f), lower(r)],
		lean: shape.lean.add(v(dLean, dLean, dLean)),
		hipYaw: shape.hipYaw.mul(turn), waistYaw: shape.waistYaw.mul(turn),
	};
}

/** In order of `start` (seconds after the cast). `arc`: the blade draws its arc for this entry. */
export const STORM_STROKES: { start: number; stroke: BladeStroke; arc: boolean }[] = STORM_CUTS.map((entry, i) => {
	const id = `storm${i + 1}`;
	if (i === STORM_CUTS.size() - 1) return { start: entry.at - slamTime[2] - SLAM_LEAD, stroke: shaped(SLAM, "stormSlam", slamTime, entry.cut), arc: true };
	const pass = math.floor(i / LOOP.size());
	const stroke = shaped(LOOP[i % LOOP.size()], id, cutTime, entry.cut, PASS_DROP[pass], PASS_LEAN[pass], TURN);
	return { start: entry.at - cutTime[2] - LEAD, stroke, arc: true };
});
