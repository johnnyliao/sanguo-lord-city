// [TEST ONLY test/spear-3way-compare] Flying Dragon V6 spear combo (origin/feat/flying-dragon-v6-preview 382f3ba), unchanged apart from the stroke table and export name.
// Plays the field spear combo: slices of one keyframed two-handed clip (spearClip.ts) on the lord's own joints. A stroke asked for while the one before it still runs goes on in the
// clip without a seam; its pace is nudged so that the blade still lands on the server's contact.
import { V6_FPS, V6_SPEAR_STROKES as SPEAR_STROKES } from "shared/spearTestMode";
import { playSpearV6Slam } from "./spearV6SlamFx";
import { CLIP_FPS, CLIP_FRAMES, CLIP_GRIP, CLIP_JOINTS, CLIP_SUB } from "./spearClip";
import { FLYING_DRAGON_V6_FRAMES } from "./flyingDragonV6Clip";
import { CARRY_JOINTS, carryGrip, overlayWeapon, type WeaponOverlay } from "./weaponPose";
import { spearLook, strikeColour, type SpearLook } from "./spearLook";
import { DASH } from "./galeWind";
import { arcTint, swingArc } from "./hitMarks";
import { armById } from "shared/armory";

const ContentProvider = game.GetService("ContentProvider");
const RunService = game.GetService("RunService");

/** Thin parallel white lines along the ribbon (tools/make-spear-trail-texture.mjs). */
const LINES = "rbxassetid://116808874602517";

/** The clip runs this far past the frame the following stroke could start at, then eases back to the carry. */
const TAIL = 2;
const EASE_OUT = 0.3;
const FINISH_OUT = 0.15;
/** Blend from the shown pose into a slice that does not follow on. */
const BLEND_IN = 0.08;
/** Limits of the pace that brings a chained stroke onto its contact. */
const RATE_MIN = 0.75;
const RATE_MAX = 2.3; // stroke 4 follows the hit-stop of 3 and has 0.12 s to its contact: 1.6 came late and was frozen before its arc
const RUN_SPEED = 2; // studs/s above which the legs belong to the run animation
/** How fast the legs pass between the clip and the run animation (share per second). */
const GATE_RATE = 10;

/** Clip frames the blade draws its ribbon in; `alpha` is the transparency at the blade, `inner` where the ribbon starts. */
const TRAILS: { from: number; to: number; alpha: number; inner: number; last?: boolean }[] = [
	{ from: 4.8, to: 8.5, alpha: 0.05, inner: 0.5 },
	{ from: 15.5, to: 19.5, alpha: 0.05, inner: 0.5 },
	{ from: 27.0, to: 31.0, alpha: 0.05, inner: 0.5 },
	{ from: 35.8, to: 43.8, alpha: 0.05, inner: 0.42 },
	// Stroke 5: one ribbon over the whole one-handed 360° horizontal sweep (47..61), fading in through the release.
	{ from: 53.0, to: 61.0, alpha: 0, inner: 0.35, last: true },
];
const TRAIL_LIFE = 0.13;
/** Stroke 5's tip ribbon: a little longer than the ordinary strokes', so the big circle stays readable, still gone quickly. */
const FINISH_LIFE = 0.16;
/**
 * Strokes 1..4 draw a wide crescent round the lord instead of the blade's ribbon (the first four TRAILS serve the ultimate only).
 * The head runs from clip frame `at` to `done`; azimuths in degrees (+ right); heights as SwingShape.
 */
const ARCS: { at: number; done: number; from: number; to: number; lift: number; front: number; roll: number; radius?: number }[] = [
	{ at: 5.0, done: 8.2, from: 75, to: -85, lift: 0.4, front: 1.2, roll: -0.65 },
	{ at: 15.8, done: 19.0, from: -85, to: 75, lift: 0.15, front: 1.3, roll: 0.15 },
	{ at: 27.2, done: 30.5, from: 65, to: -85, lift: -0.35, front: 1.5, roll: -0.35 },
	{ at: 38.8, done: 42.0, from: -85, to: 75, lift: 0.45, front: 1.2, roll: 0.85 },
];
/**
 * Stroke 5: the one-handed 360° sweep gets the same crescent, wider (radius share of ARC_RADIUS), in three crescents that
 * hand over to each other, since one Beam curve cannot bend past about half a turn. Angles follow the tip: from the right
 * (+35° at 46) back round the left and behind, to the right (+90° at 57) and on to the front-right (+23° at 60).
 */
const FINISH_ARCS = [
	{ at: 47.0, done: 51.5, from: 15, to: -140, lift: 0.6, front: 0.3, roll: 0, radius: 1.18 },
	{ at: 51.5, done: 56.0, from: -140, to: -245, lift: 0.3, front: 0.2, roll: 0, radius: 1.18 },
	{ at: 56.0, done: 60.5, from: -245, to: -340, lift: 0.1, front: 0.2, roll: 0, radius: 1.18 },
];
const ARC_RADIUS = 8.6;
/** Crescent radius follows the bigger V6 swings (+12%). */
const ARC_AMP = 1.12;
/** The red spear's flame ribbon runs this much past the tip, so that it reaches what the 13-stud hit reaches. Looks only. */
const FLAME_REACH = 1.53;
function ribbonColors(head: string, middle: string, tail: string) {
	return new ColorSequence([
		new ColorSequenceKeypoint(0, Color3.fromHex(head)),
		new ColorSequenceKeypoint(0.45, Color3.fromHex(middle)),
		new ColorSequenceKeypoint(1, Color3.fromHex(tail)),
	]);
}
/** Ribbon colours of the red spear by look, from the newest part of the ribbon to the oldest. */
const RED_RIBBON: Record<SpearLook, ColorSequence> = {
	fire: ribbonColors("FFB02E", "FF6410", "C41206"),
	thunder: ribbonColors("8FDCFF", "3C8CFF", "5A28E0"),
};


const LAST_FRAME = (CLIP_FRAMES.size() - 1) / CLIP_SUB;
const SPEAR_JOINT = 3 + CLIP_JOINTS.size() * 4;
const rows = new Map<number, CFrame[]>();

function quat(row: number[], at: number): CFrame {
	return new CFrame(0, 0, 0, row[at], row[at + 1], row[at + 2], row[at + 3]);
}

/** Joint rotations of one row, then the spear's. */
function rowAt(i: number, ultimate: boolean): CFrame[] {
	const frames = ultimate ? CLIP_FRAMES : FLYING_DRAGON_V6_FRAMES;
	const key = i + (ultimate ? 0 : CLIP_FRAMES.size());
	let made = rows.get(key);
	if (made === undefined) {
		const row = frames[i];
		made = CLIP_JOINTS.map((_, j) => quat(row, 3 + j * 4));
		made.push(quat(row, SPEAR_JOINT));
		rows.set(key, made);
	}
	return made;
}

const GRIP_SHIFT = SPEAR_JOINT + 4;

function sample(frame: number, ultimate: boolean): { turns: CFrame[]; offset: Vector3; gripShift: number } {
	const frames = ultimate ? CLIP_FRAMES : FLYING_DRAGON_V6_FRAMES;
	const last = frames.size() - 1;
	const f = math.clamp(frame * CLIP_SUB, 0, last);
	const i = math.min(math.floor(f), last - 1);
	const t = f - i;
	const b = rowAt(i + 1, ultimate);
	const turns = rowAt(i, ultimate).map((a, j) => a.Lerp(b[j], t));
	const [p, q] = [frames[i], frames[i + 1]];
	const shift = (p[GRIP_SHIFT] ?? 0) + ((q[GRIP_SHIFT] ?? 0) - (p[GRIP_SHIFT] ?? 0)) * t;
	return { turns, offset: new Vector3(p[0], p[1], p[2]).Lerp(new Vector3(q[0], q[1], q[2]), t), gripShift: shift };
}

function smooth(t: number): number {
	const c = math.clamp(t, 0, 1);
	return c * c * (3 - 2 * c);
}

// [TEST ONLY] V6 basic strokes play bigger: joint turns scaled about the rest pose, root travel scaled horizontally.
/** Root X/Z travel. */
const AMP_ROOT_MOVE = 1.2;
/** Pelvis turn (Root rotation) and waist / neck. */
const AMP_TORSO = 1.18;
/** Shoulders, elbows, wrists. */
const AMP_ARMS = 1.22;
/** Hips, knees, ankles: modest, so the soles stay near the floor. */
const AMP_LEGS = 1.1;
/** Upward root travel (jumps); downward sink is left as authored so the feet do not sink into the floor. */
const AMP_ROOT_UP = 1.12;
/** Never scale a turn past this, so a joint near 180° cannot flip to the other side. */
const AMP_MAX_ANGLE = math.rad(176);
const AMP_JOINT = [AMP_TORSO, AMP_TORSO, AMP_TORSO, AMP_ARMS, AMP_ARMS, AMP_ARMS, AMP_ARMS, AMP_ARMS, AMP_ARMS, AMP_LEGS, AMP_LEGS, AMP_LEGS, AMP_LEGS, AMP_LEGS, AMP_LEGS];

/** Scales a rotation's angle from identity by `k`, keeping its axis; capped below 180°. */
function amplifyTurn(cf: CFrame, k: number): CFrame {
	const [axis, angle] = cf.ToAxisAngle();
	if (axis !== axis || angle !== angle || axis.Magnitude < 0.5 || angle < 1e-4) return cf;
	const scaled = math.min(angle * k, math.max(angle, AMP_MAX_ANGLE));
	return CFrame.fromAxisAngle(axis.Unit, scaled);
}

function amplifyPose(turns: CFrame[], offset: Vector3): { turns: CFrame[]; offset: Vector3 } {
	return {
		turns: turns.map((cf, j) => (j < AMP_JOINT.size() ? amplifyTurn(cf, AMP_JOINT[j]) : cf)),
		offset: new Vector3(offset.X * AMP_ROOT_MOVE, offset.Y > 0 ? offset.Y * AMP_ROOT_UP : offset.Y, offset.Z * AMP_ROOT_MOVE),
	};
}

type Joint = Motor6D | AnimationConstraint;

/** What was on screen last frame, to blend from. */
interface Shown {
	joints: (CFrame | undefined)[];
	/** Spear in the hand's frame, and how far it was slid from the carry grip toward the clip's (0..1). */
	spear: CFrame | undefined;
	slide: number;
	/** Stroke 5: share of the spear length the grip is slid toward the butt (0 = the clip's usual grip). */
	gripShift: number;
}

interface Playing {
	n: number;
	/** The lance thrust of the ultimate: thunder ribbon whatever the look. */
	ultimate: boolean;
	frame: number;
	rate: number;
	clock: () => number;
	last: number;
	/** Seconds since the stroke that did not follow on began. */
	age: number;
	/** Seconds the clip has been held at its end (undefined: still running). */
	held: number | undefined;
	from: Shown | undefined;
	/** Stroke 5: the ground slam has been played for this stroke. */
	slammed?: boolean;
	/** Crescents of stroke `arcedFor` already started, as bits (stroke 5 draws three). */
	arced?: number;
	arcedFor?: number;
	/** Seconds into the clip clock: weight of the clip over the live animation. */
	weight: number;
	/** Axis of the turn from the carry to the clip while easing out, so that it does not change sides midway. */
	arc: Vector3 | undefined;
}

export interface SpearClipPose {
	/** Stroke `n` (1..5). `clock` is the swing's own time in seconds, so that a hit stop holds the clip. */
	play(n: number, clock: () => number, ultimate?: boolean): void;
	destroy(): void;
}

export function createSpearClipPoseV6(model: Model): SpearClipPose {
	const joints = new Map<string, Joint>();
	for (const d of model.GetDescendants()) {
		if (d.IsA("AnimationConstraint")) joints.set(d.Name, d);
		else if (d.IsA("Motor6D") && !joints.get(d.Name)?.IsA("AnimationConstraint")) joints.set(d.Name, d);
	}

	// The spear: its ribbon, and where the clip's grip point lies on it compared with the carry grip (studs toward the tip).
	const held = model.FindFirstChild("Weapon");
	const ribbon = held?.FindFirstChild("StrikeTrail", true);
	const trail = ribbon?.IsA("Trail") ? ribbon : undefined;
	const carrot = trail?.GetAttribute("CarrotLook") === true;
	const [inner, outer] = [trail?.Attachment0, trail?.Attachment1];
	const home = trail !== undefined && inner !== undefined && outer !== undefined
		? {
			at: inner.Position,
			tip: outer.Position,
			life: trail.Lifetime,
			texture: trail.Texture,
			mode: trail.TextureMode,
			length: trail.TextureLength,
			seen: trail.Transparency,
			color: trail.Color,
			glow: trail.LightEmission,
			lit: trail.LightInfluence,
			bright: trail.Brightness,
			faces: trail.FaceCamera,
			width: trail.WidthScale,
		}
		: undefined;
	// The ribbon's end is stretched during a swing: where the tip really is stays readable on it (fieldImpact.ts).
	if (home !== undefined && trail?.GetAttribute("Tip") === undefined) trail?.SetAttribute("Tip", home.tip);
	// Fetched ahead, so that the first swing already shows the lines.
	task.spawn(() => {
		const probes = [LINES, DASH].map((texture) => {
			const probe = new Instance("Decal");
			probe.Texture = texture;
			return probe;
		});
		ContentProvider.PreloadAsync(probes);
		for (const probe of probes) probe.Destroy();
	});
	const red = model.GetAttribute("FieldWeapon") === "spear_4";
	const reach = red ? FLAME_REACH : 1;
	let slideBy = 0;
	/** Length of the held spear from butt to tip (studs), to turn the clip's grip shift (a share of it) into studs. */
	let spearLength = 0;
	const grip = held?.FindFirstChild("RightGrip", true);
	const shaft = grip?.Parent;
	if (grip?.IsA("Attachment") && shaft?.IsA("BasePart") && held !== undefined) {
		let [butt, tip] = [-shaft.Size.Y / 2, shaft.Size.Y / 2];
		for (const d of held.GetDescendants()) {
			if (!d.IsA("BasePart")) continue;
			const rel = shaft.CFrame.ToObjectSpace(d.CFrame);
			const half = d.Size.div(2);
			const reach = math.abs(rel.RightVector.Y) * half.X + math.abs(rel.UpVector.Y) * half.Y + math.abs(rel.LookVector.Y) * half.Z;
			butt = math.min(butt, rel.Y - reach);
			tip = math.max(tip, rel.Y + reach);
		}
		slideBy = grip.Position.Y - (butt + CLIP_GRIP * (tip - butt));
		spearLength = tip - butt;
	}

	let playing: Playing | undefined;
	let shown: Shown = { joints: [], spear: undefined, slide: 0, gripShift: 0 };
	let gate = 1;
	let ribbonOn: number | undefined;
	let saved: [Joint, CFrame][] = [];

	const restore = (): void => {
		for (let i = saved.size() - 1; i >= 0; i--) saved[i][0].Transform = saved[i][1];
		saved = [];
	};

	const drawRibbon = (index: number | undefined): void => {
		if (trail === undefined || inner === undefined || outer === undefined || home === undefined || index === ribbonOn) return;
		const finishing = ribbonOn !== undefined && TRAILS[ribbonOn].last === true;
		ribbonOn = index;
		if (index === undefined) {
			trail.Enabled = false;
			if (finishing) trail.Clear();
			return;
		}
		const look = TRAILS[index];
		trail.Lifetime = look.last ? FINISH_LIFE : TRAIL_LIFE;
		// The red spear's is one soft streak, faded toward both its edges; the lines of the others read as a comb on it.
		trail.Texture = red ? DASH : LINES;
		trail.TextureMode = Enum.TextureMode.Stretch;
		trail.TextureLength = 1;
		// The ultimate is thunder in both looks.
		trail.Color = carrot ? home.color : red ? RED_RIBBON[playing?.ultimate ? "thunder" : spearLook()] : new ColorSequence(Color3.fromRGB(255, 255, 255));
		trail.LightEmission = red ? 0.85 : 0.3;
		trail.LightInfluence = 0;
		trail.Brightness = red ? 2.2 : 1;
		trail.FaceCamera = false;
		// The texture thins its lines out itself; the ribbon only narrows a little and fades over its older half.
		trail.WidthScale = new NumberSequence(1, 0.7);
		// Stroke 5 in thunder: half as opaque, or its old end hangs behind the butt as a blue clump.
		const dim = !carrot && red && look.last === true && !playing?.ultimate && spearLook() === "thunder" ? 0.5 : 1;
		const veil = (t: number) => 1 - (1 - t) * dim;
		trail.Transparency = new NumberSequence([
			new NumberSequenceKeypoint(0, veil(red ? math.max(look.alpha, 0.1) : look.alpha)),
			// The red ribbon starts to fade sooner, so that its long outer end has no hard edge.
			new NumberSequenceKeypoint(0.5, veil(red ? look.alpha + (1 - look.alpha) * 0.35 : look.alpha)),
			new NumberSequenceKeypoint(1, 1),
		]);
		inner.Position = home.tip.mul(red ? math.min(look.inner, 0.25) : look.inner);
		outer.Position = home.tip.mul(reach);
		trail.Enabled = true;
	};

	const resetRibbon = (): void => {
		drawRibbon(undefined);
		if (trail === undefined || inner === undefined || outer === undefined || home === undefined) return;
		outer.Position = home.tip;
		trail.Lifetime = home.life;
		trail.Texture = home.texture;
		trail.TextureMode = home.mode;
		trail.TextureLength = home.length;
		trail.Transparency = home.seen;
		const ends = trail.GetAttribute("ThunderUntil");
		trail.Color = typeIs(ends, "number") && os.clock() < ends ? strikeColour("thunder") : home.color;
		trail.LightEmission = home.glow;
		trail.LightInfluence = home.lit;
		trail.Brightness = home.bright;
		trail.FaceCamera = home.faces;
		trail.WidthScale = home.width;
		inner.Position = home.at;
	};

	const startArc = (p: Playing, root: BasePart): void => {
		const n = p.n;
		if (p.ultimate || p.held !== undefined) return;
		// V6 sweeps 2/3 keep their crescents; the thrust, whirl and overhead slam follow the blade ribbon.
		const arcs = n === 2 ? [{ ...ARCS[0], at: 15.8, done: 19.0 }] : n === 3 ? [{ ...ARCS[3], at: 27.2, done: 30.5 }] : [];
		for (let i = 0; i < arcs.size(); i++) {
			const arc = arcs[i];
			const bit = 2 ** i;
			const started = p.arcedFor === n ? (p.arced ?? 0) : 0;
			if ((math.floor(started / bit) % 2) === 1 || p.frame < arc.at) continue;
			p.arced = started + bit;
			p.arcedFor = n;
			if (i === 0 && carrot) {
				for (const socket of [inner, outer]) {
					const burst = socket?.FindFirstChildOfClass("ParticleEmitter");
					burst?.Emit(5);
				}
			}
			const tier = armById(model.GetAttribute("FieldWeapon"))?.tier ?? 1;
			const size = model.GetScale();
			const radius = ARC_RADIUS * size * (arc.radius ?? 1) * ARC_AMP;
			swingArc(
				root,
				{ from: arc.from, to: arc.to, radius, lift: arc.lift, front: arc.front, roll: arc.roll, width: tier >= 3 ? 1.1 : 1 },
				carrot
					? { edge: Color3.fromHex("FFF27D"), body: Color3.fromHex("FFAC12"), deep: Color3.fromHex("FF6708") }
					: arcTint("spear", tier, red ? spearLook() : undefined),
				model === game.GetService("Players").LocalPlayer.Character,
				// Eased out: the blade is fastest at first. Gone (another stroke, or let go) leaves the sweep where it is.
				() => playing === p && p.n === n && p.held === undefined
					? 1 - (1 - math.clamp((p.frame - arc.at) / (arc.done - arc.at), 0, 1)) ** 1.7
					: undefined,
				() => p.clock(),
			);
		}
	};

	/** Share of the blend from the shown pose into the slice. */
	const entered = (p: Playing): number => smooth(p.age / BLEND_IN);

	const overlay: WeaponOverlay = (hand, d, n) => {
		const p = playing;
		if (p === undefined) return $tuple(d, n, 0);
		const toHand = hand.Rotation.Inverse();
		const carry = CFrame.fromMatrix(Vector3.zero, toHand.VectorToWorldSpace(d), toHand.VectorToWorldSpace(n));
		const turn = sample(p.frame, p.ultimate).turns[CLIP_JOINTS.size()];
		let clip = CFrame.fromMatrix(Vector3.zero, turn.VectorToWorldSpace(new Vector3(0, 0, -1)), turn.VectorToWorldSpace(Vector3.yAxis));
		const b = entered(p);
		if (b < 1) clip = (p.from?.spear ?? carry).Lerp(clip, b);
		// A plain Lerp takes the short way anew each frame and flips the spear when the two come to be opposite.
		let [axis, angle] = carry.ToObjectSpace(clip).ToAxisAngle();
		// The two are the same on the first tick of a swing: no axis then.
		if (axis !== axis || angle !== angle || axis.Magnitude < 0.5) [axis, angle] = [p.arc ?? Vector3.yAxis, 0];
		if (p.arc !== undefined && axis.Dot(p.arc) < 0) [axis, angle] = [axis.mul(-1), 2 * math.pi - angle];
		p.arc = p.weight < 1 ? axis : undefined;
		const rel = carry.mul(CFrame.fromAxisAngle(axis, angle * p.weight));
		const from = p.from?.slide ?? 0;
		shown.spear = rel;
		shown.slide = (from + (1 - from) * b) * p.weight;
		// Stroke 5 slides the whole weapon toward its tip, so the fist holds the rear section; it rides the same blend in,
		// ease out and weight as the grip slide, so letting go, switching or interrupting puts the grip back.
		const shiftFrom = p.from?.gripShift ?? 0;
		shown.gripShift = (shiftFrom + (sample(p.frame, p.ultimate).gripShift - shiftFrom) * b) * p.weight;
		const world = hand.Rotation.mul(rel);
		return $tuple(world.RightVector, world.UpVector, slideBy * shown.slide + shown.gripShift * spearLength);
	};

	/** Moves the clip on to the clock's time. */
	const advance = (p: Playing): void => {
		const now = p.clock();
		const dt = math.max(now - p.last, 0);
		p.last = now;
		p.age += dt;
		if (p.held !== undefined) {
			p.held += dt;
		} else {
			const stroke = SPEAR_STROKES[p.n - 1];
			// Basic strokes play at 0.56x (16.8 fps), so seconds of the V6 table map back to the same clip frames.
			// The ultimate keeps the original lance clip at 30 fps; its table seconds are 0.56x too, so undo that.
			const fps = p.ultimate ? CLIP_FPS : V6_FPS;
			const tableFps = V6_FPS; // the V6 table is 0.56x for basics and for the ultimate alike
			const contact = stroke.startFrame + stroke.contacts[0] * tableFps;
			let frame = p.frame + dt * fps * p.rate;
			if (p.rate !== 1 && frame >= contact) {
				frame = contact + (frame - contact) / p.rate;
				p.rate = 1;
			}
			const stop = p.n === SPEAR_STROKES.size() ? LAST_FRAME : stroke.startFrame + stroke.cooldown * tableFps + TAIL;
			if (frame >= stop) p.held = (frame - stop) / fps;
			p.frame = math.min(frame, stop);
			// Stroke 5 lands the spear head on the ground at its contact frame (57): slam burst, camera and phone shake.
			if (!p.ultimate && p.n === SPEAR_STROKES.size() && !p.slammed && p.frame >= contact) {
				p.slammed = true;
				playSpearV6Slam(model);
			}
		}
		const out = p.n === SPEAR_STROKES.size() ? FINISH_OUT : EASE_OUT;
		p.weight = p.held === undefined ? 1 : 1 - smooth(p.held / out);
	};

	const stopPlaying = (): void => {
		playing = undefined;
		shown = { joints: [], spear: undefined, slide: 0, gripShift: 0 };
		overlayWeapon(model, undefined);
		resetRibbon();
	};

	const before = RunService.PreAnimation.Connect(restore);
	// PreSimulation runs after the Animator has written this frame's Transforms; they are restored again in PreAnimation.
	const after = RunService.PreSimulation.Connect((dt) => {
		const p = playing;
		if (p === undefined) return;
		restore();
		advance(p);
		const root = model.FindFirstChild("HumanoidRootPart");
		// At ease the fist already closes around the carried spear: that, not the bare animation, is what the clip leaves and returns to.
		const fit = carryGrip(model, (name) => joints.get(name)?.Transform);
		if (p.weight <= 0 || !root?.IsA("BasePart")) {
			stopPlaying();
			// weaponPose takes over from the next frame on.
			CARRY_JOINTS.forEach((name, i) => {
				const joint = joints.get(name);
				if (joint === undefined || fit === undefined) return;
				saved.push([joint, joint.Transform]);
				joint.Transform = fit[i];
			});
			return;
		}
		overlayWeapon(model, overlay);
		const velocity = root.AssemblyLinearVelocity;
		const moving = new Vector3(velocity.X, 0, velocity.Z).Magnitude > RUN_SPEED;
		gate += math.clamp((moving ? 0 : 1) - gate, -dt * GATE_RATE, dt * GATE_RATE);

		const sampled = sample(p.frame, p.ultimate);
		// The ultimate keeps the original lance clip as authored.
		const { turns, offset } = p.ultimate ? sampled : amplifyPose(sampled.turns, sampled.offset);
		const tall = model.FindFirstChildOfClass("Humanoid")?.FindFirstChild("BodyHeightScale");
		const scale = model.GetScale() * (tall?.IsA("NumberValue") ? tall.Value : 1);
		// Walking, the legs and the hips stay with the run animation: the clip's turn of the pelvis goes into the waist instead.
		const pelvis = turns[0];
		const hips = new CFrame().Lerp(pelvis, gate);
		const keep = 0.35 + 0.65 * gate;
		const b = entered(p);
		for (let j = 0; j < CLIP_JOINTS.size(); j++) {
			const name = CLIP_JOINTS[j];
			const joint = joints.get(name);
			if (joint === undefined) continue;
			const bare = joint.Transform;
			const live = fit?.[CARRY_JOINTS.indexOf(name)] ?? bare;
			let goal = turns[j];
			let weight = p.weight;
			if (name === "Root") {
				const shift = new Vector3(offset.X * keep, offset.Y * gate, offset.Z * keep).mul(scale);
				goal = new CFrame(shift).mul(hips).mul(new CFrame().Lerp(live, 1 - gate));
			} else if (name === "Waist") {
				goal = hips.Inverse().mul(pelvis).mul(goal);
			} else if (j >= 9) {
				weight *= gate;
			}
			if (b < 1) goal = (p.from?.joints[j] ?? live).Lerp(goal, b);
			const value = live.Lerp(goal, weight);
			shown.joints[j] = value;
			saved.push([joint, bare]);
			joint.Transform = value;
		}

		const last = p.n === SPEAR_STROKES.size();
		const window = TRAILS.findIndex((t) => p.frame >= t.from && p.frame <= t.to && (t.last !== true || last));
		startArc(p, root);
		drawRibbon(p.held === undefined && window >= 0 && (p.ultimate || p.n === 1 || p.n === 4 || TRAILS[window].last === true) ? window : undefined);
	});

	return {
		play(n, clock, ultimate) {
			const stroke = SPEAR_STROKES[n - 1];
			const p = playing;
			if (p !== undefined) {
				p.clock = clock;
				advance(p);
			}
			if (p !== undefined && !p.ultimate && ultimate !== true && p.held === undefined && n === p.n + 1) {
				// The clip simply goes on; only its pace changes so that the contact comes on time.
				const contact = stroke.startFrame + stroke.contacts[0] * V6_FPS;
				p.n = n;
				p.ultimate = false;
				p.rate = p.frame < contact ? math.clamp((contact - p.frame) / (contact - stroke.startFrame), RATE_MIN, RATE_MAX) : 1;
				return;
			}
			const from = p !== undefined ? { joints: [...shown.joints], spear: shown.spear, slide: shown.slide, gripShift: shown.gripShift } : undefined;
			// A stroke that interrupts keeps the share of the legs it had; a new one takes it from the movement.
			if (p === undefined) gate = 1;
			drawRibbon(undefined);
			playing = { n, ultimate: ultimate === true, frame: stroke.startFrame, rate: 1, clock, last: clock(), age: 0, held: undefined, from, weight: 1, arc: undefined };
			overlayWeapon(model, overlay);
		},
		destroy() {
			before.Disconnect();
			after.Disconnect();
			restore();
			stopPlaying();
		},
	};
}
