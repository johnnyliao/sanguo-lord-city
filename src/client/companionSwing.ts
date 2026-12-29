import { FLIGHT } from "shared/flyingSlash";
import { flyingEffect, flyingPose } from "./flyingSlash";
// The companion generals' basic attack: one full, heavy swing. Pose (bladePose), flowing arc, dust, 3D sound and hit feel.
// The arc takes after 00GameDevs "weapon smear" and "azure sweep" (MIT, docs/THIRD-PARTY.md).
import { FIERCE } from "shared/fierceSlash";
import { fierceEffect, fiercePose } from "./fierceSlash";
import { BUDDY_SWING, buddySpeed } from "shared/companionCombat";
import { weaponTypeOf } from "shared/loadout";
import type { WeaponType } from "shared/loadout";
import { createBladePose } from "./bladePose";
import type { BladeStroke } from "./bladePose";
import { buddyImpact } from "./fieldImpact";
import { soundTemplate } from "./sfx";
import { findJoint, findLeg } from "./warlordRig";

const run = game.GetService("RunService");
const world = game.GetService("Workspace");
const debris = game.GetService("Debris");
const IS_STUDIO = run.IsStudio();

const ARC_TEXTURE = "rbxassetid://113628769700851";
const ARC_PARTS = 6;
const ARC_FROM = 0.31;
const ARC_WINDOW = 0.11;
const ARC_CATCH = 0.12;
const FAR = 120;
const HIT_STOP = 0.11;
const HIT_EASE = 0.1;
const SWING_SOUND_AT = 0.31;
const MAX_VOICES = 6;

/** Weapon mesh axis towards the tip and the cutting edge, per general (read from the weapon meshes). */
const BLADES: Record<string, [tip: Vector3, edge: Vector3]> = {
	caocao: [new Vector3(0, -1, 0), new Vector3(1, 0, 0)],
	sunquan: [new Vector3(0, -1, 0), new Vector3(1, 0, 0)],
	zhouyu: [new Vector3(0, -1, 0), new Vector3(1, 0, 0)],
	zhangfei: [new Vector3(0, 1, 0), new Vector3(1, 0, 0)],
	zhaoyun: [new Vector3(0, 1, 0), new Vector3(1, 0, 0)],
	machao: [new Vector3(0, 1, 0), new Vector3(1, 0, 0)],
	guanyu: [new Vector3(0, 1, 0), new Vector3(-1, 0, 0)],
	zhangliao: [new Vector3(0, 1, 0), new Vector3(1, 0, 0)],
	sunce: [new Vector3(0, 1, 0), new Vector3(1, 0, 0)],
	xuchu: [new Vector3(0, 0.866, -0.5), new Vector3(1, 0, 0)],
	zhugeliang: [new Vector3(0, 1, 0), new Vector3(1, 0, 0)],
	simayi: [new Vector3(-1, 0, 0), new Vector3(0, 1, 0)],
	daqiao: [new Vector3(-1, 0, 0), new Vector3(0, 1, 0)],
	xiaoqiao: [new Vector3(-1, 0, 0), new Vector3(0, 1, 0)],
	zhenji: [new Vector3(0, 0, 1), new Vector3(1, 0, 0)],
};

interface Layer {
	sound: string;
	volume: number;
	start: number;
}

interface Style {
	color: Color3;
	edge: Color3;
	swing: Layer[];
	hit: Layer[];
}

const layer = (sound: string, volume: number, start = 0): Layer => ({ sound, volume, start });
const METAL_HIT = [layer("punch", 0.22, 0.2), layer("pow_clang2", 0.26)];
const STYLES: Record<WeaponType, Style> = {
	sword: {
		color: Color3.fromRGB(255, 120, 30), edge: Color3.fromRGB(255, 120, 30),
		swing: [layer("swing_sword", 0.26), layer("pow_rush", 0.24, 0.03)], hit: METAL_HIT,
	},
	polearm: {
		color: Color3.fromRGB(80, 160, 255), edge: Color3.fromRGB(80, 160, 255),
		swing: [layer("pole_air", 0.28, 0.068), layer("pow_rush2", 0.24)], hit: [layer("hit_glaive", 0.32, 0.075), layer("pow_clang2", 0.22)],
	},
	fan: {
		color: Color3.fromRGB(40, 235, 200), edge: Color3.fromRGB(40, 235, 200),
		swing: [layer("swing_fan", 0.22, 1.12), layer("xiaoqiao_gust", 0.26, 0.31)], hit: [layer("hit_fan", 0.3), layer("heavy", 0.2)],
	},
	heavy: {
		color: Color3.fromRGB(255, 90, 30), edge: Color3.fromRGB(255, 215, 110),
		swing: [layer("swing_glaive", 0.28, 0.95), layer("pow_rush2", 0.26)], hit: METAL_HIT,
	},
};

let voices = 0;
function sound(at: BasePart, entry: Layer): void {
	const template = soundTemplate(entry.sound);
	if (!template || voices >= MAX_VOICES) return;
	const s = template.Clone();
	s.Volume = entry.volume;
	s.PlaybackSpeed = 0.95 + math.random() * 0.1;
	s.RollOffMode = Enum.RollOffMode.InverseTapered;
	s.RollOffMinDistance = 12;
	s.RollOffMaxDistance = 60;
	s.TimePosition = entry.start;
	s.Parent = at;
	voices++;
	let open = true;
	const done = () => {
		if (!open) return;
		open = false;
		voices--;
		s.Destroy();
	};
	s.Ended.Once(done);
	task.delay(0.9, done);
	s.Play();
}

function near(point: Vector3): boolean {
	const camera = world.CurrentCamera;
	return !camera || camera.CFrame.Position.sub(point).Magnitude <= FAR;
}

/**
 * The general holds the weapon square to the forearm and the wrist bends 45 degrees at most, so for the swing the hold is tilted
 * towards the forearm's line, about the grip point (weld C0): degrees at wind-up and at contact, blended in and back out.
 */
const TILT_WINDUP = 35;
const TILT_CONTACT = 45;
/**
 * Long shafts that would pass through the torso behind the hand: for the swing the hand slides to near the butt, leaving this
 * many studs of shaft behind it (as the lord's spear is held).
 */
const BUTT: Record<string, number> = { guanyu: 0.45, zhangfei: 0.45, machao: 0.45, zhaoyun: 0.45, zhangliao: 0.05 };
/** A grip that differs from the server's for the model's whole life, in weapon size proportions (x, z). */
const REGRIP: Record<string, Vector2> = { xuchu: new Vector2(0.156, 0.34) };
/** Tip point of weapons whose blade does not end on the mesh axis, in weapon size proportions. */
const BLADE_END: Record<string, Vector3> = {
	xuchu: new Vector3(0.15, 0.34, -0.235),
	// The halberd's spear tip stands 1.45 studs above its 8 stud shaft part.
	zhangliao: new Vector3(0, 0.68, 0),
};

function blend(u: number): number {
	const x = math.clamp(u, 0, 1);
	return x * x * (3 - 2 * x);
}

/** Share of the slid hold at swing time t. */
function holdShare(t: number): number {
	return blend(t / 0.17) * (1 - blend((t - 0.8) / 0.22));
}

/** The same for the slide of the hands, which comes in sooner and leaves later than the tilt (the shaft stays off the torso). */
function slideShare(t: number): number {
	return blend(t / 0.13) * (1 - blend((t - 0.86) / 0.19));
}

/**
 * Offsets on top of the swing below, searched per body in Studio so the weapon stays clear of the head, torso, face and ground.
 * g1..g5 x/y/z = grip keys (arm lengths); b1..b5 y/p = blade yaw / pitch (degrees); e1..e5 x/y/z = elbow way; hw/hi/hf,
 * ww/wi/wf = hip and chest yaw, lnx/lni/lnf = lean (degrees, at wind-up / contact / follow); tw, ti = hold tilt at wind-up /
 * contact; stepK, dropK, fwdK = share added to the lunge; back, fade, push = loadBack, legFade, rearPush; u1/u2, f1/f2 x/y/z = left upper arm / forearm way at wind-up / after; liftK = share added to the foot lift;
 * sl = slide of the hands along the shaft, + = towards the blade (share of the length).
 */
const TUNE: Record<string, Record<string, number>> = {
	caocao: {
		b1y: -4.724, b2p: 10.892, b3p: -1.544, b5p: -5.586, dropK: -0.033, e1z: -0.136, e2x: -0.189, e2z: -0.029,
		e3x: -0.204, e3y: 0.016, e5x: -0.168, f1x: -0.169, f1y: 0.005, f1z: 0.178, f2y: 0.177, f2z: -0.123,
		fade: -0.009, g1y: -0.039, g1z: 0.015, g2x: 0.373, g2y: 0.144, g3x: -0.039, g3y: -0.232, g3z: 0.126,
		g4x: -0.074, g4y: 0.013, g4z: 0.159, g5x: 0.158, g5z: 0.028, hf: 7.123, hw: 4.972, lnf: 6, stepK: 0.005,
		ti: -2.008, u1x: -0.084, u1y: -0.021, u1z: -0.032, wi: -5.315, ww: 1.439,
	},
	sunquan: {
		b2y: 0.303, b3p: 2.895, e1z: 0.151, e2z: -0.005, e5z: 0.572, g1x: 0.018, g1y: 0.191, g1z: 0.168, g2x: 0.073,
		g2y: -0.16, g3y: -0.103, g3z: 0.101, g4x: -0.007, g4z: 0.004, g5x: -0.016, lni: 0.526, ti: 0.374, tw: 16.324,
	},
	zhouyu: {
		b1y: -0.435, b2p: 16.527, b2y: -0.479, b3p: -6, b3y: -2.034, b4y: 0.539, b5p: 0.246, b5y: 6.389,
		dropK: 0.017, e1y: -0.02, e2y: 0.023, e2z: -0.113, e3x: 0.01, e4x: 0.068, e4y: -0.109, e4z: -0.084,
		f1x: -0.066, f1y: -0.041, f1z: 0.275, f2y: 0.081, f2z: 0.036, fade: -0.009, g1z: -0.194, g2x: 0.139,
		g2y: -0.067, g2z: -0.309, g3x: 0.021, g3y: -0.5, g3z: 0.138, g4x: -0.102, g5x: -0.177, g5z: 0.387, hf: 0.854,
		hi: 7.998, hw: 12, lnf: 3.117, ti: -3.476, tw: 0.395, u1x: -0.116, u1y: 0.035, u2y: -0.059, wf: 0.034,
		wi: -2.122,
	},
	guanyu: {
		b1p: -14.341, b1y: 8.387, b2p: 16.786, b2y: -18.233, b3p: -9.134, b3y: 4.617, b4p: 15.55, b4y: 2.014,
		b5p: 14.115, b5y: -9.498, dropK: -0.7, e1x: -0.005, e2x: -0.027, e3x: -0.049, e3y: 0.553, e3z: -0.29,
		e4x: 0.012, e4z: -0.02, e5x: -0.6, e5y: 0.6, e5z: 0.6, f1x: -0.131, g1x: 0.694, g1y: -0.002, g1z: -0.021,
		g2x: -0.216, g2y: 0.7, g2z: -0.371, g3x: 0.376, g3y: -0.6, g3z: 0.032, g4x: -0.27, g4y: -0.489, g4z: -0.023,
		g5y: -0.076, g5z: 0.419, hi: -10, hw: -8.975, lni: 0.104, push: -7.62, sl: -0.018, ti: 5.065, tw: -3.134,
		wf: -7.256, wi: -4.576,
	},
	zhangfei: {
		b1p: -5.891, b1y: 35, b2p: 15.327, b2y: 24.51, b3p: -12.084, b3y: -6, b4p: -8.949, b4y: 6, b5y: -21.539,
		dropK: -0.685, g1x: 0.005, g1y: 0.371, g1z: 0.698, g2x: 0.7, g2y: -0.6, g2z: 0.615, g3x: -0.525, g3y: -0.6,
		g3z: 0.595, g4x: -0.6, g4y: 0.145, g4z: 0.447, g5x: 0.184, g5z: 0.487, hf: -2.363, hi: -10, hw: 4.677,
		lnf: 2.565, sl: 0.011, stepK: -0.002, ti: 12.121, wi: -1.101,
	},
	zhaoyun: {
		b2p: 12.777, b3y: -1.045, b4y: -6, e3x: -0.153, e3y: 0.027, f1x: -0.608, g2x: 0.099, g2z: 0.028, g3x: 0.046,
		g3y: -0.193, g4x: -0.3, g4y: 0.416, g4z: 0.167, hf: 12, hw: 5.234, lnf: 6, sl: 0.021, ti: -6.563,
		u1x: -0.136, ww: 12,
	},
	machao: {
		b2p: 13.963, b3p: -3.164, b3y: 0.149, b4p: 0.144, b4y: -6, b5p: 15.013, e1x: 0.012, e1z: -0.167, e3x: -0.153,
		e5z: 0.6, f1x: -0.165, g1x: 0.331, g1z: 0.4, g3x: 0.046, g3y: -0.193, g4x: -0.028, g4y: 0.462, g4z: 0.092,
		g5x: -0.061, g5y: -0.265, g5z: 0.232, hf: 12, hw: 2.234, lnf: 2.824, push: -7.087, sl: -0.011, ti: -4.912,
		tw: -13.395, ww: 1.995,
	},
	zhugeliang: {
		e2x: 0.003, e3x: 0.493, e3z: 0.009, e5x: -0.003, g1z: 0.014, g2x: -0.026, g2y: -0.01, g2z: 0.025, g3x: 0.276,
		g3z: 0.089, g4x: 0.174, g4y: -0.5, g4z: -0.497, hf: 0.332, hi: -6.076, hw: 2.507, lnf: 6, push: -3.52,
		ti: 7.584, u1x: -0.031, u1y: 0.16, u1z: -0.293, wf: 0.367, ww: 3.212,
	},
	simayi: {
		b4y: -0.221, dropK: 0.007, e2z: 0.031, e5y: 0.397, e5z: 0.539, f1x: -0.11, f1z: 0.119, fade: -0.01,
		g1x: 0.231, g1y: -0.001, g2x: 0.08, g2y: 0.002, g2z: -0.003, g3x: 0.267, g3z: 0.267, g4x: 0.257, g4y: -0.264,
		g4z: -0.304, g5y: 0.065, g5z: 0.302, hf: 4.548, hi: -3.766, lnf: 6, lni: 0.112, push: -2.399, stepK: -0.291,
		u1y: 0.017,
	},
	daqiao: {
		b1y: 0.314, b2p: 10.487, b4p: -2.646, e2y: 0.015, e3x: 0.025, e4x: 0.043, e4y: -0.164, e4z: -0.077,
		f1x: -0.502, f1y: -0.043, f1z: 0.151, g3x: 0.061, g3y: -0.177, g4x: 0.189, g4y: -0.17, g4z: -0.08,
		g5z: 0.091, hf: 12, hw: 3.283, lnf: 6, stepK: -0.141, ti: -0.533, u1x: -0.318, u1y: 0.074, ww: 6.182,
	},
	xiaoqiao: {
		b2p: 6.793, b2y: 15.861, b3p: -0.164, b3y: -3.669, e3x: 0.014, e3y: -0.261, f1x: -0.627, f1z: -0.063,
		g1x: 0.387, g2x: 0.367, g2y: -0.157, g2z: 0.384, g3x: 0.096, g3y: -0.244, g3z: 0.055, g4y: -0.109, ti: 3.79,
		u1x: -0.222, u1z: -0.025, ww: 3.947,
	},
	zhenji: {
		b1p: 3.542, b1y: 5.789, b2y: -0.611, b3y: 0.102, b5p: -3.256, dropK: -0.015, e1x: -0.292, e1y: 0.036,
		e2x: -0.038, e2z: -0.04, e3x: -0.022, e3y: 0.077, e3z: -0.047, e4z: 0.041, f1y: -0.076, f1z: 0.61,
		f2y: -0.112, f2z: -0.091, fwdK: 0.001, g1x: 0.376, g1y: -0.01, g2x: 0.494, g2y: -0.308, g2z: -0.338,
		g3y: -0.454, g4x: -0.051, g5x: 0.163, g5y: 0.331, g5z: 0.382, hf: -0.134, hi: -1.577, push: -0.761,
		stepK: 0.041, u1x: -0.566, u1z: -0.161, u2y: -0.084, u2z: 0.145, wf: -4.349, wi: 0.038, ww: 11.617,
	},
	xuchu: {
		b4p: 1.827, back: -0.19, dropK: -0.88, f1x: -0.103, f1z: 0.523, fwdK: -0.8, g1z: 0.008, g3x: 0.039,
		g3y: -0.5, g3z: 0.179, g4x: 0.044, g4y: -0.5, g4z: -0.331, hf: -4.446, hi: 9.063, hw: 11.815, liftK: -0.8,
		lnf: 6, push: -20, stepK: -0.55, u1x: -0.023, u1y: 0.19, u1z: -0.034, wi: 0.64,
	},
	sunce: {
		b2p: 8.786, b3y: -0.179, b4y: 0.078, b5p: 0.835, e1x: 0.093, e4z: -0.035, f1x: -0.033, f1y: 0.107,
		f2z: 0.109, g2y: -0.024, g2z: 0.087, g3y: -0.155, g3z: 0.034, g4x: -0.074, g5z: 0.041, hi: -0.74,
		lnf: -0.803, u1x: -0.45, u2z: 0.019, ww: 0.914,
	},
	zhangliao: {
		b3y: 0.201, b4p: -1.277, b5y: -5.661, e4y: -0.071, e4z: -0.011, e5x: -0.087, e5y: 0.017, f1x: -0.327,
		f1y: -0.665, f1z: 0.38, f2y: -0.502, g1x: 0.155, g2x: 0.467, g2z: 0.053, g3x: 0.067, g3y: -0.127,
		g4y: -0.015, g5x: -0.046, g5z: 0.126, hf: 3.796, hi: 0.136, ti: -13.858, u1y: 0.234, u1z: -0.463,
		u2y: -0.248, gy: 1.1,
	},
};

/** The one swing, right-high to left-low. Grip keys in arm lengths, blade keys yaw / pitch degrees (W, M, I, F, R). */
const GRIP = [
	new Vector3(0.7, 0.12, -0.1), new Vector3(0.65, 0.15, 0.45), new Vector3(-0.1, -0.1, 0.95),
	new Vector3(-0.75, -0.55, 0.35), new Vector3(-0.15, -0.5, 0.6),
];
const BLADE_KEYS = [new Vector2(140, 50), new Vector2(85, 28), new Vector2(2, -5), new Vector2(-60, -30), new Vector2(-15, 5)];
const ELBOW = [
	new Vector3(0.9, -0.45, -0.1), new Vector3(0.9, -0.45, 0), new Vector3(0.4, -0.9, 0),
	new Vector3(0.4, -0.6, 0.6), new Vector3(0.6, -0.8, 0),
];
/** Left arm at wind-up, contact, follow, guard. */
const LEFT_UPPER = [
	new Vector3(-0.35, -0.57, 0.74), new Vector3(-0.3, -0.72, -0.63), new Vector3(-0.3, -0.75, -0.55), new Vector3(-0.2, -0.95, 0.2),
];
const LEFT_FORE = [
	new Vector3(0.75, 0.35, 0.56), new Vector3(0.1, -0.2, 0.97), new Vector3(0.1, -0.25, 0.96), new Vector3(0, -0.55, 0.83),
];

/** The swing sized to the body and the weapon. */
function strokeFor(model: Model, id: string, kind: WeaponType, tipLength: number): BladeStroke | undefined {
	const leg = findLeg(model, "Left");
	const shoulder = findJoint(model, "RightShoulder");
	const elbowJoint = findJoint(model, "RightElbow");
	const wrist = findJoint(model, "RightWrist");
	const foot = model.FindFirstChild("LeftFoot");
	const a1 = shoulder?.Attachment1;
	const b0 = elbowJoint?.Attachment0;
	const b1 = elbowJoint?.Attachment1;
	const c0 = wrist?.Attachment0;
	if (!leg || !shoulder?.Attachment0 || !a1 || !b0 || !b1 || !c0 || !foot?.IsA("BasePart")) return undefined;
	const scale = model.GetScale();
	const legLength = (leg.upperToKnee.Position.Magnitude + leg.kneeToAnkle.Position.Magnitude) / scale;
	const armLength = a1.CFrame.ToObjectSpace(b0.CFrame).Position.Magnitude + b1.CFrame.ToObjectSpace(c0.CFrame).Position.Magnitude;
	const step = math.min(1.2, 0.6 * legLength);
	const forward = math.min(0.7, 0.35 * legLength);
	const drop = math.min(0.35, 0.16 * legLength);

	const tune = TUNE[id];
	const t = (key: string) => tune?.[key] ?? 0;
	const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
	const wide = kind === "heavy" ? 1.15 : 1;
	const grip = GRIP.map((g, i) => v((g.X + t(`g${i + 1}x`)) * wide, g.Y + t(`g${i + 1}y`), g.Z + t(`g${i + 1}z`)));
	const blade = BLADE_KEYS.map((b, i) => v(b.X + t(`b${i + 1}y`), b.Y + t(`b${i + 1}p`), 0));
	const elbow = ELBOW.map((e, i) => e.add(v(t(`e${i + 1}x`), t(`e${i + 1}y`), t(`e${i + 1}z`))));
	const sink = 1 + t("dropK");
	// The tip must not dig into the ground at the end of the follow-through (`gy`: extra room for a long weapon, as the body leans in).
	const shoulderY = shoulder.Attachment0.WorldPosition.Y - (foot.Position.Y - foot.Size.Y / 2);
	const height = shoulderY - drop * scale + grip[3].Y * armLength;
	const lowest = -math.deg(math.asin(math.clamp((height - 0.3 - t("gy")) / math.max(tipLength, 0.5), 0, 1)));
	blade[3] = v(blade[3].X, math.max(blade[3].Y, lowest), 0);

	return {
		id: "buddy",
		time: [BUDDY_SWING.windUp, 0.375, BUDDY_SWING.contact, BUDDY_SWING.follow, 0.78, BUDDY_SWING.total],
		cut: new Vector2(-1, -0.7),
		grip: grip as BladeStroke["grip"],
		blade: blade as BladeStroke["blade"],
		hipYaw: v(-25 + t("hw"), 14 + t("hi"), 30 + t("hf")),
		waistYaw: v(-36 + t("ww"), 18 + t("wi"), 40 + t("wf")),
		lean: v(-6 + t("lnx"), 15 + t("lni"), 17 + t("lnf")),
		leftShoulder: v(60, -5, -10),
		leftElbow: v(30, 55, 60),
		step: step * (1 + t("stepK")),
		forward: forward * (1.25 + t("fwdK")),
		drop: drop * sink,
		loadDrop: drop * 0.7 * sink,
		loadBack: 0.25 + t("back"),
		wristMax: 45,
		naturalElbow: true,
		unwrapRoll: true,
		legFade: 0.14 + t("fade"),
		rearPush: 40 + t("push"),
		lift: 1 + t("liftK"),
		limit: { yaw: 0, pitch: 0, roll: 90 },
		elbow,
		settle: { at: 0.1, share: 0.88 },
		unwind: 0.55,
		rise: 0.17,
		left: {
			upper: LEFT_UPPER.map((way, i) => (i === 3 ? way : way.add(v(t(`u${math.min(i + 1, 2)}x`), t(`u${math.min(i + 1, 2)}y`), t(`u${math.min(i + 1, 2)}z`))))),
			fore: LEFT_FORE.map((way, i) => (i === 3 ? way : way.add(v(t(`f${math.min(i + 1, 2)}x`), t(`f${math.min(i + 1, 2)}y`), t(`f${math.min(i + 1, 2)}z`))))),
		},
	};
}

interface Sample {
	t: number;
	tip: Vector3;
	dir: Vector3;
}

/** A chain of camera-facing beams along the tip's real path: body with flow lines, glow edge and a near-white rim. */
function createArc(root: BasePart, bladeLength: number, style: Style) {
	const made: Instance[] = [];
	const layers = [
		{ back: 0.32, width: 0.65 * bladeLength, color: style.color, opacity: 0.85, texture: ARC_TEXTURE, z: 0, emission: 0.85 },
		{ back: 0.04, width: 0.7, color: style.edge, opacity: 0.8, texture: "", z: 0.06, emission: 1 },
		{ back: 0, width: 0.25, color: style.color.Lerp(new Color3(1, 1, 1), 0.85), opacity: 1, texture: "", z: 0.12, emission: 1 },
	].map((spec) => {
		const ends: Attachment[] = [];
		for (let i = 0; i <= ARC_PARTS; i++) {
			const a = new Instance("Attachment");
			a.Name = "BuddyArc";
			a.Parent = root;
			ends.push(a);
			made.push(a);
		}
		const beams: Beam[] = [];
		for (let i = 0; i < ARC_PARTS; i++) {
			const b = new Instance("Beam");
			b.Attachment0 = ends[i];
			b.Attachment1 = ends[i + 1];
			b.Color = new ColorSequence(spec.color);
			b.Texture = spec.texture;
			b.TextureMode = Enum.TextureMode.Stretch;
			b.TextureLength = 1;
			b.TextureSpeed = 0;
			b.FaceCamera = true;
			b.Segments = 20;
			b.LightEmission = spec.emission;
			b.LightInfluence = 0;
			b.Brightness = 2;
			b.ZOffset = spec.z;
			b.Enabled = false;
			b.Parent = ends[i];
			beams.push(b);
		}
		return { spec, ends, beams };
	});
	// A speck that is always drawn keeps the texture loaded, or the first swing shows white blocks.
	const k0 = new Instance("Attachment");
	const k1 = new Instance("Attachment");
	k1.Position = new Vector3(0, 0.02, 0);
	const keep = new Instance("Beam");
	keep.Texture = ARC_TEXTURE;
	keep.Transparency = new NumberSequence(0.99);
	keep.Width0 = 0.02;
	keep.Width1 = 0.02;
	keep.Attachment0 = k0;
	keep.Attachment1 = k1;
	for (const item of [k0, k1, keep]) {
		item.Parent = root;
		made.push(item);
	}

	let samples: Sample[] = [];

	function at(time: number): [Vector3, Vector3] {
		const n = samples.size();
		let i = 1;
		while (i < n - 1 && samples[i].t < time) i++;
		const p1 = samples[i - 1];
		const p2 = samples[i];
		const p0 = samples[math.max(i - 2, 0)];
		const p3 = samples[math.min(i + 1, n - 1)];
		const u = math.clamp((time - p1.t) / math.max(p2.t - p1.t, 1e-4), 0, 1);
		const spline = (a: Vector3, b: Vector3, c: Vector3, d: Vector3) =>
			b.mul(2).add(c.sub(a).mul(u)).add(a.mul(2).sub(b.mul(5)).add(c.mul(4)).sub(d).mul(u * u))
				.add(b.mul(3).sub(a).sub(c.mul(3)).add(d).mul(u * u * u)).mul(0.5);
		const dir = spline(p0.dir, p1.dir, p2.dir, p3.dir);
		return [spline(p0.tip, p1.tip, p2.tip, p3.tip), dir.Magnitude > 1e-3 ? dir.Unit : p2.dir];
	}

	function hide(): void {
		for (const l of layers) for (const b of l.beams) b.Enabled = false;
	}

	return {
		clear(): void {
			samples = [];
			hide();
		},
		/** `time` is the swing clock; a held clock adds no sample, so the arc holds with it. */
		update(time: number, tip: Vector3, dir: Vector3): void {
			const last = samples[samples.size() - 1];
			if (!last || time > last.t + 1e-3) {
				samples.push({ t: time, tip, dir });
				if (samples.size() > 40) samples.shift();
			}
			const catching = math.clamp((time - BUDDY_SWING.follow) / ARC_CATCH, 0, 1);
			const head = math.min(time, BUDDY_SWING.follow);
			const tail = math.max(ARC_FROM, head - ARC_WINDOW * (1 - catching), samples[0]?.t ?? 0);
			if (time < ARC_FROM || catching >= 1 || head - tail < 0.005 || samples.size() < 3) {
				hide();
				return;
			}
			const points: [Vector3, Vector3][] = [];
			for (let i = 0; i <= ARC_PARTS; i++) points.push(at(tail + ((head - tail) * i) / ARC_PARTS));
			const fade = 1 - 0.5 * catching;
			for (const l of layers) {
				const spots = points.map(([p, d]) => p.sub(d.mul(l.spec.back * bladeLength)));
				const handles: number[] = [];
				for (let i = 0; i <= ARC_PARTS; i++) {
					const before = spots[math.max(i - 1, 0)];
					const after = spots[math.min(i + 1, ARC_PARTS)];
					const way = after.sub(before);
					const x = way.Magnitude > 1e-3 ? way.Unit : Vector3.xAxis;
					const side = math.abs(x.Y) < 0.95 ? x.Cross(Vector3.yAxis).Unit : Vector3.zAxis;
					l.ends[i].CFrame = CFrame.fromMatrix(spots[i], x, side.Cross(x));
				}
				for (let i = 0; i < ARC_PARTS; i++) handles.push(spots[i + 1].sub(spots[i]).Magnitude / 3);
				for (let i = 0; i < ARC_PARTS; i++) {
					const u0 = i / ARC_PARTS;
					const u1 = (i + 1) / ARC_PARTS;
					const wide = (u: number) => l.spec.width * (0.12 + 0.88 * math.pow(u, 0.8)) * (1 - 0.55 * math.max(0, (u - 0.85) / 0.15));
					const clearAt = (u: number) => 1 - l.spec.opacity * math.pow(u, 1.2) * fade;
					const b = l.beams[i];
					b.CurveSize0 = handles[i];
					b.CurveSize1 = handles[i];
					b.Width0 = wide(u0);
					b.Width1 = wide(u1);
					b.Transparency = new NumberSequence(clearAt(u0), clearAt(u1));
					b.Enabled = handles[i] > 0.002;
				}
			}
		},
		destroy(): void {
			for (const item of made) item.Destroy();
		},
	};
}

/** A small puff where the front foot lands. */
function dust(foot: BasePart): void {
	const anchor = new Instance("Attachment");
	anchor.Name = "BuddyDust";
	anchor.Parent = world.Terrain;
	anchor.WorldPosition = foot.Position.sub(new Vector3(0, foot.Size.Y / 2 - 0.1, 0));
	const p = new Instance("ParticleEmitter");
	p.Enabled = false;
	p.Texture = "rbxasset://textures/particles/smoke_main.dds";
	p.Color = new ColorSequence(Color3.fromRGB(196, 176, 146));
	p.Size = new NumberSequence(0.35, 1.1);
	p.Transparency = new NumberSequence(0.45, 1);
	p.Lifetime = new NumberRange(0.22, 0.4);
	p.Speed = new NumberRange(3, 7);
	p.Drag = 6;
	p.SpreadAngle = new Vector2(180, 8);
	p.EmissionDirection = Enum.NormalId.Right;
	p.Parent = anchor;
	p.Emit(9);
	debris.AddItem(anchor, 0.6);
}

interface State {
	play(fierce?: boolean, flight?: CFrame): void;
	hit(): void;
	step(dt: number): void;
	sample(): void;
	destroy(): void;
	style: Style;
}

const states = new Map<Model, State>();
let stepping = false;

function create(model: Model): State | undefined {
	const id = model.GetAttribute("CharId");
	if (!typeIs(id, "string")) return undefined;
	const root = model.FindFirstChild("HumanoidRootPart");
	const hum = model.FindFirstChildOfClass("Humanoid");
	const weapon = model.FindFirstChild("Weapon");
	const foot = model.FindFirstChild("LeftFoot");
	const axes = BLADES[id];
	if (!root?.IsA("BasePart") || !hum || !weapon || !foot?.IsA("BasePart") || !axes) return undefined;
	// A general with two weapons swings the one in the right hand.
	const weld = weapon.GetDescendants().find((d) => d.IsA("Weld") && d.Name === "WeaponGrip" && d.Part0?.Name === "RightHand") as Weld | undefined;
	const blade = weld?.Part1;
	if (!weld || !blade) return undefined;
	const [axis, edge] = axes;
	const template = new Instance("Configuration");
	template.SetAttribute("BladeDir", axis);
	template.SetAttribute("EdgeDir", edge);
	const bladeEnd = BLADE_END[id] ?? axis.mul(0.5);
	template.SetAttribute("BladeEnd", bladeEnd);
	const tipLocal = bladeEnd.mul(blade.Size);
	const serverC1 = weld.C1;
	const regrip = REGRIP[id];
	const baseC1 = regrip
		? new CFrame(regrip.X * blade.Size.X, serverC1.Y, regrip.Y * blade.Size.Z).mul(serverC1.Rotation)
		: serverC1;
	const behind = BUTT[id];
	const choke = behind !== undefined ? behind * model.GetScale() - 0.5 * blade.Size.Y - baseC1.Position.Dot(axis) : 0;
	const slide = axis.mul(choke + (TUNE[id]?.["sl"] ?? 0) * blade.Size.Y);
	const slidC1 = new CFrame(slide).mul(baseC1);
	const tipLength = tipLocal.sub(slidC1.Position).Magnitude;
	const kind = weaponTypeOf(id) ?? "polearm";
	const stroke = strokeFor(model, id, kind, tipLength);
	if (!stroke) return undefined;
	const restC0 = weld.C0;
	const elbowJoint = findJoint(model, "RightElbow");
	const wristJoint = findJoint(model, "RightWrist");
	const forearmFrom = elbowJoint?.Attachment1;
	const wristTop = wristJoint?.Attachment0;
	const wristBottom = wristJoint?.Attachment1;
	if (!forearmFrom || !wristTop || !wristBottom) return undefined;
	// The tilt turns the blade from where the hand holds it towards the forearm's line (bodies rest with arms down or spread).
	const forearm = wristBottom.CFrame.VectorToWorldSpace(wristTop.CFrame.VectorToObjectSpace(wristTop.Position.sub(forearmFrom.Position))).Unit;
	const inHand = restC0.mul(baseC1.Inverse()).VectorToWorldSpace(axis).Unit;
	const tiltAxis = inHand.Cross(forearm);
	const tiltWindUp = TILT_WINDUP + (TUNE[id]?.["tw"] ?? 0);
	const tiltContact = TILT_CONTACT + (TUNE[id]?.["ti"] ?? 0);
	const tilted = (degrees: number) =>
		tiltAxis.Magnitude > 0.05
			? new CFrame(restC0.Position).mul(CFrame.fromAxisAngle(tiltAxis.Unit, math.rad(degrees))).mul(restC0.Rotation)
			: restC0;
	/** The hold at swing time t. */
	const hold = (t: number) => {
		const degrees = (tiltWindUp + (tiltContact - tiltWindUp) * blend((t - 0.3) / 0.1)) * holdShare(t);
		weld.C0 = tilted(degrees);
		weld.C1 = new CFrame(slide.mul(slideShare(t))).mul(baseC1);
	};
	/** The hold of the contact pose: key poses are solved with it. */
	const holdContact = () => {
		weld.C0 = tilted(tiltContact);
		weld.C1 = slidC1;
	};
	const release = () => {
		weld.C0 = restC0;
		weld.C1 = baseC1;
	};
	release();
	const style = STYLES[kind];
	const pose = createBladePose(model, blade, weld, template);
	const arc = createArc(root, math.min(tipLength, 3.2 * model.GetScale()), style);

	let time = -1; // swing clock; < 0 when idle
	let stopLeft = 0;
	let stopPending = false;
	let easeAge = math.huge;
	let sounded = false;
	let landed = false;
	let held = false;
	let flying = false;
	let combo = -1;
	let effect: ReturnType<typeof fierceEffect> | undefined;

	const cancel = () => {
		combo = -1;
		flying = false;
		effect?.destroy();
		effect = undefined;
		time = -1;
		stopLeft = 0;
		stopPending = false;
		pose.cancel();
		arc.clear();
		release();
	};
	const begin = () => {
		cancel();
		if (model.GetAttribute("Dropped") || hum.Health <= 0) return;
		time = 0;
		easeAge = math.huge;
		sounded = false;
		landed = false;
		holdContact();
		pose.playStroke(stroke);
		hold(0);
	};
	const advance = (dt: number) => {
		hold(time + dt);
		pose.update(dt);
		time += dt;
		if (!sounded && time >= SWING_SOUND_AT) {
			sounded = true;
			if (near(root.Position)) for (const entry of style.swing) sound(root, entry);
		}
		if (!landed && time >= BUDDY_SWING.contact) {
			landed = true;
			if (near(root.Position)) dust(foot);
		}
		if (time >= BUDDY_SWING.total) cancel();
	};

	const connections = [
		hum.Died.Connect(cancel),
		model.GetAttributeChangedSignal("Dropped").Connect(() => {
			if (model.GetAttribute("Dropped")) cancel();
		}),
	];
	task.defer(() => {
		if (model.Parent === undefined || time >= 0) return;
		holdContact();
		pose.prepare(stroke);
		release();
	});

	return {
		style,
		play(fierce, flight) {
			begin();
			if (flight && time >= 0) {
				flying = true;
				combo = 0;
				if (near(root.Position)) effect = flyingEffect(flight, model);
			} else if (fierce && time >= 0) {
				combo = 0;
				if (near(root.Position)) effect = fierceEffect(root, model);
			}
		},
		hit() {
			if (combo >= 0) return;
			if (time < 0) return;
			if (time < BUDDY_SWING.contact) stopPending = true;
			else if (time < BUDDY_SWING.follow) stopLeft = HIT_STOP;
		},
		step(frame) {
			if (combo >= 0) {
				const prev = combo;
				combo += frame;
				if (combo >= (flying ? FLIGHT.duration : FIERCE.duration)) return cancel();
				const at = flying ? flyingPose(combo) : fiercePose(combo);
				hold(at);
				pose.update(at - time);
				time = at;
				effect?.step(combo);
				if (flying) {
					if (prev < FLIGHT.launch && combo >= FLIGHT.launch && near(root.Position)) {
						for (const entry of style.swing) sound(root, entry);
						dust(foot);
					}
					return;
				}
				for (const cut of FIERCE.cuts) {
					if (!near(root.Position)) continue;
					if (prev < cut.at - 0.09 && combo >= cut.at - 0.09)
						for (const entry of style.swing) sound(root, entry);
					if (prev < cut.at && combo >= cut.at) dust(foot);
				}
				return;
			}
			// The whole swing, hit stop included, runs at the tier's attack speed.
			const dt = frame * buddySpeed(model.GetAttribute("MutationId"));
			// Studio QA only: attribute BuddyFreeze = seconds holds the swing at that time.
			const freeze = IS_STUDIO ? model.GetAttribute("BuddyFreeze") : undefined;
			if (typeIs(freeze, "number") && freeze >= 0) {
				const goal = math.min(freeze, BUDDY_SWING.total - 0.01);
				if (!held || time < 0 || time > goal + 1e-4) {
					held = true;
					begin();
					return;
				}
				// Walk there frame by frame so the arc gets its path, then stay.
				advance(math.min(goal - time, 1 / 60));
				return;
			}
			if (held) {
				held = false;
				cancel();
			}
			if (time < 0) return;
			if (stopPending && time + dt >= BUDDY_SWING.contact) {
				stopPending = false;
				advance(math.max(BUDDY_SWING.contact - time, 0));
				stopLeft = HIT_STOP;
				return;
			}
			if (stopLeft > 0) {
				stopLeft -= dt;
				if (stopLeft <= 0) easeAge = 0;
				advance(0);
				return;
			}
			const speed = 0.4 + 0.6 * math.clamp(easeAge / HIT_EASE, 0, 1);
			easeAge += dt;
			advance(dt * speed);
		},
		sample() {
			if (combo >= 0) return;
			if (time < 0) return;
			if (!near(root.Position)) {
				arc.clear();
				return;
			}
			const tip = root.CFrame.PointToObjectSpace(blade.CFrame.PointToWorldSpace(tipLocal));
			const dir = root.CFrame.VectorToObjectSpace(blade.CFrame.VectorToWorldSpace(axis));
			arc.update(time, tip, dir);
		},
		destroy() {
			cancel();
			for (const c of connections) c.Disconnect();
			pose.destroy();
			weld.C0 = restC0;
			weld.C1 = serverC1;
			arc.destroy();
			template.Destroy();
		},
	};
}

function ensure(model: Model): State | undefined {
	let state = states.get(model);
	if (state) return state;
	if (model.Parent === undefined) return undefined;
	state = create(model);
	if (!state) return undefined;
	states.set(model, state);
	const left = model.AncestryChanged.Connect(() => {
		if (model.IsDescendantOf(world)) return;
		left.Disconnect();
		states.get(model)?.destroy();
		states.delete(model);
	});
	if (!stepping) {
		stepping = true;
		run.RenderStepped.Connect((dt) => {
			for (const [, item] of states) item.step(dt);
		});
		run.Heartbeat.Connect(() => {
			for (const [, item] of states) item.sample();
		});
	}
	return state;
}

/** Gets a general that just appeared ready, so the first swing does not have to solve its key poses. */
export function watchCompanion(model: Model): void {
	task.spawn(() => {
		for (let attempt = 0; attempt < 8 && model.Parent !== undefined; attempt++) {
			task.wait(1);
			if (ensure(model)) return;
		}
	});
}

export function playCompanionSwing(model: Model, fierce = false, flight?: CFrame): void {
	ensure(model)?.play(fierce, flight);
}

/** A swing of `source` landed on `target`. */
export function companionHit(target: Model | undefined, point: Vector3, kill: boolean, source: Model): void {
	const id = source.GetAttribute("CharId");
	const kind = (typeIs(id, "string") ? weaponTypeOf(id) : undefined) ?? "polearm";
	const style = STYLES[kind];
	states.get(source)?.hit();
	buddyImpact(target, point, kind, style.color, kill, source);
	const root = source.FindFirstChild("HumanoidRootPart");
	if (root?.IsA("BasePart") && near(root.Position)) for (const entry of style.hit) sound(root, entry);
}
