// Plays the field spear combo: slices of one keyframed clip (spearClip.ts) on the lord's own joints, the spear held in the right
// hand only (no IK; the left arm does what the clip says). A stroke asked for while the one before it still runs goes on in the
// clip without a seam; its pace is nudged so that the blade still lands on the server's contact.
import { SPEAR_STROKES } from "shared/spearCombo";
import { CLIP_FPS, CLIP_FRAMES, CLIP_GRIP, CLIP_JOINTS, CLIP_SUB } from "./spearClip";
import { CARRY_JOINTS, carryGrip, overlayWeapon, type WeaponOverlay } from "./weaponPose";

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
const RATE_MAX = 1.6;
const RUN_SPEED = 2; // studs/s above which the legs belong to the run animation
/** How fast the legs pass between the clip and the run animation (share per second). */
const GATE_RATE = 10;

/** Clip frames the blade draws its ribbon in; `alpha` is the transparency at the blade, `inner` where the ribbon starts. */
const TRAILS: { from: number; to: number; alpha: number; inner: number; last?: boolean }[] = [
	{ from: 8.6, to: 12, alpha: 0.05, inner: 0.5 },
	{ from: 18.5, to: 23, alpha: 0.05, inner: 0.5 },
	{ from: 26.4, to: 30, alpha: 0.05, inner: 0.5 },
	{ from: 34.5, to: 38.5, alpha: 0.05, inner: 0.5 },
	{ from: 39, to: 49, alpha: 0.3, inner: 0.7, last: true },
	{ from: 50.5, to: 55, alpha: 0, inner: 0.35, last: true },
	{ from: 62, to: 66, alpha: 0.3, inner: 0.6, last: true },
];
const TRAIL_LIFE = 0.13;

const LAST_FRAME = (CLIP_FRAMES.size() - 1) / CLIP_SUB;
const SPEAR_JOINT = 3 + CLIP_JOINTS.size() * 4;
const rows = new Map<number, CFrame[]>();

function quat(row: number[], at: number): CFrame {
	return new CFrame(0, 0, 0, row[at], row[at + 1], row[at + 2], row[at + 3]);
}

/** Joint rotations of one row, then the spear's. */
function rowAt(i: number): CFrame[] {
	let made = rows.get(i);
	if (made === undefined) {
		const row = CLIP_FRAMES[i];
		made = CLIP_JOINTS.map((_, j) => quat(row, 3 + j * 4));
		made.push(quat(row, SPEAR_JOINT));
		rows.set(i, made);
	}
	return made;
}

function sample(frame: number): { turns: CFrame[]; offset: Vector3 } {
	const last = CLIP_FRAMES.size() - 1;
	const f = math.clamp(frame * CLIP_SUB, 0, last);
	const i = math.min(math.floor(f), last - 1);
	const t = f - i;
	const b = rowAt(i + 1);
	const turns = rowAt(i).map((a, j) => a.Lerp(b[j], t));
	const [p, q] = [CLIP_FRAMES[i], CLIP_FRAMES[i + 1]];
	return { turns, offset: new Vector3(p[0], p[1], p[2]).Lerp(new Vector3(q[0], q[1], q[2]), t) };
}

function smooth(t: number): number {
	const c = math.clamp(t, 0, 1);
	return c * c * (3 - 2 * c);
}

type Joint = Motor6D | AnimationConstraint;

/** What was on screen last frame, to blend from. */
interface Shown {
	joints: (CFrame | undefined)[];
	/** Spear in the hand's frame, and how far it was slid from the carry grip toward the clip's (0..1). */
	spear: CFrame | undefined;
	slide: number;
}

interface Playing {
	n: number;
	frame: number;
	rate: number;
	clock: () => number;
	last: number;
	/** Seconds since the stroke that did not follow on began. */
	age: number;
	/** Seconds the clip has been held at its end (undefined: still running). */
	held: number | undefined;
	from: Shown | undefined;
	/** Seconds into the clip clock: weight of the clip over the live animation. */
	weight: number;
	/** Axis of the turn from the carry to the clip while easing out, so that it does not change sides midway. */
	arc: Vector3 | undefined;
}

export interface SpearClipPose {
	/** Stroke `n` (1..5). `clock` is the swing's own time in seconds, so that a hit stop holds the clip. */
	play(n: number, clock: () => number): void;
	destroy(): void;
}

export function createSpearClipPose(model: Model): SpearClipPose {
	const joints = new Map<string, Joint>();
	for (const d of model.GetDescendants()) {
		if (d.IsA("AnimationConstraint")) joints.set(d.Name, d);
		else if (d.IsA("Motor6D") && !joints.get(d.Name)?.IsA("AnimationConstraint")) joints.set(d.Name, d);
	}

	// The spear: its ribbon, and where the clip's grip point lies on it compared with the carry grip (studs toward the tip).
	const held = model.FindFirstChild("Weapon");
	const ribbon = held?.FindFirstChild("StrikeTrail", true);
	const trail = ribbon?.IsA("Trail") ? ribbon : undefined;
	const [inner, outer] = [trail?.Attachment0, trail?.Attachment1];
	const home = trail !== undefined && inner !== undefined
		? {
			at: inner.Position,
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
	// Fetched ahead, so that the first swing already shows the lines.
	task.spawn(() => {
		const probe = new Instance("Decal");
		probe.Texture = LINES;
		ContentProvider.PreloadAsync([probe]);
		probe.Destroy();
	});
	let slideBy = 0;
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
	}

	let playing: Playing | undefined;
	let shown: Shown = { joints: [], spear: undefined, slide: 0 };
	let gate = 1;
	let ribbonOn: number | undefined;
	let saved: [Joint, CFrame][] = [];

	const restore = (): void => {
		for (let i = saved.size() - 1; i >= 0; i--) saved[i][0].Transform = saved[i][1];
		saved = [];
	};

	const drawRibbon = (index: number | undefined): void => {
		if (trail === undefined || inner === undefined || outer === undefined || home === undefined || index === ribbonOn) return;
		ribbonOn = index;
		if (index === undefined) {
			trail.Enabled = false;
			return;
		}
		const look = TRAILS[index];
		trail.Lifetime = TRAIL_LIFE;
		trail.Texture = LINES;
		trail.TextureMode = Enum.TextureMode.Stretch;
		trail.TextureLength = 1;
		trail.Color = new ColorSequence(Color3.fromRGB(255, 255, 255));
		trail.LightEmission = 0.3;
		trail.LightInfluence = 0;
		trail.Brightness = 1;
		trail.FaceCamera = false;
		// The texture thins its lines out itself; the ribbon only narrows a little and fades over its older half.
		trail.WidthScale = new NumberSequence(1, 0.7);
		trail.Transparency = new NumberSequence([
			new NumberSequenceKeypoint(0, look.alpha),
			new NumberSequenceKeypoint(0.5, look.alpha),
			new NumberSequenceKeypoint(1, 1),
		]);
		inner.Position = outer.Position.mul(look.inner);
		trail.Enabled = true;
	};

	const resetRibbon = (): void => {
		drawRibbon(undefined);
		if (trail === undefined || inner === undefined || home === undefined) return;
		trail.Lifetime = home.life;
		trail.Texture = home.texture;
		trail.TextureMode = home.mode;
		trail.TextureLength = home.length;
		trail.Transparency = home.seen;
		trail.Color = home.color;
		trail.LightEmission = home.glow;
		trail.LightInfluence = home.lit;
		trail.Brightness = home.bright;
		trail.FaceCamera = home.faces;
		trail.WidthScale = home.width;
		inner.Position = home.at;
	};

	/** Share of the blend from the shown pose into the slice. */
	const entered = (p: Playing): number => smooth(p.age / BLEND_IN);

	const overlay: WeaponOverlay = (hand, d, n) => {
		const p = playing;
		if (p === undefined) return $tuple(d, n, 0);
		const toHand = hand.Rotation.Inverse();
		const carry = CFrame.fromMatrix(Vector3.zero, toHand.VectorToWorldSpace(d), toHand.VectorToWorldSpace(n));
		const turn = sample(p.frame).turns[CLIP_JOINTS.size()];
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
		const world = hand.Rotation.mul(rel);
		return $tuple(world.RightVector, world.UpVector, slideBy * shown.slide);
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
			const contact = stroke.startFrame + stroke.contacts[0] * CLIP_FPS;
			let frame = p.frame + dt * CLIP_FPS * p.rate;
			if (p.rate !== 1 && frame >= contact) {
				frame = contact + (frame - contact) / p.rate;
				p.rate = 1;
			}
			const stop = p.n === SPEAR_STROKES.size() ? LAST_FRAME : stroke.startFrame + stroke.cooldown * CLIP_FPS + TAIL;
			if (frame >= stop) p.held = (frame - stop) / CLIP_FPS;
			p.frame = math.min(frame, stop);
		}
		const out = p.n === SPEAR_STROKES.size() ? FINISH_OUT : EASE_OUT;
		p.weight = p.held === undefined ? 1 : 1 - smooth(p.held / out);
	};

	const stopPlaying = (): void => {
		playing = undefined;
		shown = { joints: [], spear: undefined, slide: 0 };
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

		const { turns, offset } = sample(p.frame);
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
		drawRibbon(p.held === undefined && window >= 0 ? window : undefined);
	});

	return {
		play(n, clock) {
			const stroke = SPEAR_STROKES[n - 1];
			const p = playing;
			if (p !== undefined) {
				p.clock = clock;
				advance(p);
			}
			if (p !== undefined && p.held === undefined && n === p.n + 1) {
				// The clip simply goes on; only its pace changes so that the contact comes on time.
				const contact = stroke.startFrame + stroke.contacts[0] * CLIP_FPS;
				p.n = n;
				p.rate = p.frame < contact ? math.clamp((contact - p.frame) / (contact - stroke.startFrame), RATE_MIN, RATE_MAX) : 1;
				return;
			}
			const from = p !== undefined ? { joints: [...shown.joints], spear: shown.spear, slide: shown.slide } : undefined;
			// A stroke that interrupts keeps the share of the legs it had; a new one takes it from the movement.
			if (p === undefined) gate = 1;
			drawRibbon(undefined);
			playing = { n, frame: stroke.startFrame, rate: 1, clock, last: clock(), age: 0, held: undefined, from, weight: 1, arc: undefined };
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
