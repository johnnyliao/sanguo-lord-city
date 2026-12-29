import { BEAM_HITS } from "shared/chargedBeam";
import { isFinisher } from "shared/spearCombo";
import { kickCamera } from "./cameraKick";
import { beamStrike } from "./chargedBeamFx";
import { windColors } from "./eastWindTornado";
import { heldTier, ultimateLook } from "./ultimateTier";
import { beamHitSound, lanceHitSound } from "./armoryFx";
import type { LordWeapon } from "shared/net";
import { play } from "./sfx";
import { armImpact, barrageHitSound, blowSound } from "./armoryFx";
import { LANCE_HITS } from "shared/thunderLances";
import { STORM_HITS } from "shared/thousandSlashes";
import { burstFx, oldHitFx } from "./burstFx";
import { spearLook, type SpearLook } from "./spearLook";
import { hitAccent, hitMark, hitRing, markColour, THUNDER_ICE, type AccentLook } from "./hitMarks";
import { armById } from "shared/armory";
import { hardLockCameraOwns } from "./fieldAim";

const run = game.GetService("RunService");
const world = game.GetService("Workspace");
const me = game.GetService("Players").LocalPlayer;
const tween = game.GetService("TweenService");
const debris = game.GetService("Debris");
export const palette = { sword: Color3.fromRGB(255,119,24), spear: Color3.fromRGB(78,155,255), fan: Color3.fromRGB(36,244,190) };
// Hits of the tier-4 spear by look: target tint and flash, the rays of the hit star and the burst sheet.
const SPEAR_HITS: Record<SpearLook, { tint: Color3; flash: Color3; fill: number; ray: Color3; core: Color3; sheet: LordWeapon }> = {
	fire: {
		tint: Color3.fromRGB(255,96,24), flash: Color3.fromRGB(255,150,50), fill: 0.45,
		ray: Color3.fromRGB(255,170,60), core: Color3.fromRGB(255,170,60), sheet: "sword",
	},
	thunder: {
		tint: Color3.fromRGB(78,155,255), flash: Color3.fromRGB(255,255,255), fill: 0.14,
		ray: Color3.fromRGB(255,249,223), core: Color3.fromRGB(255,255,255), sheet: "spear",
	},
};
export const combatClock = { time: 0, speed: 1 };
let freezeUntil = 0;
let last = -1;
let amplitude = 0;
let direction = 1;
let flowUntil = 0;
// A companion general's own small camera kick, apart from the lord's.
let buddyKickAt = -1;
const paused = new Map<AnimationTrack, { speed: number; resumeAt: number }>();
function freeze(model: Model | undefined, resumeAt: number) {
	const animator = model?.FindFirstChildOfClass("Humanoid")?.FindFirstChildOfClass("Animator");
	if (!animator) return;
	for (const track of animator.GetPlayingAnimationTracks()) {
		const prev = paused.get(track);
		if (prev) prev.resumeAt = math.max(prev.resumeAt, resumeAt);
		else if (track.Speed !== 0) {
			paused.set(track, { speed: track.Speed, resumeAt });
			track.AdjustSpeed(0);
		}
	}
}

/**
 * For `seconds`, the local lord's own hits never stop his swing (hand and sword waves would drift apart): the combat clock runs
 * at full speed and only the enemies freeze and flinch. Any stop under way is lifted.
 */
export function holdFlow(seconds: number) {
	const now = os.clock();
	flowUntil = now + seconds;
	freezeUntil = 0;
	const animator = me.Character?.FindFirstChildOfClass("Humanoid")?.FindFirstChildOfClass("Animator");
	if (!animator) return;
	for (const track of animator.GetPlayingAnimationTracks()) {
		const data = paused.get(track);
		if (data) data.resumeAt = now;
	}
}

run.BindToRenderStep("FieldImpact", Enum.RenderPriority.Camera.Value + 1, (dt) => {
	const now = os.clock();
	// Out of the hit stop the swing drags for a moment before it is up to speed again: the blade bites, then cuts through.
	if (now < flowUntil) combatClock.time += dt;
	else if (now >= freezeUntil) combatClock.time += dt * math.clamp(0.4 + (now - freezeUntil) / 0.12, 0, 1);
	for (const [track, data] of paused) {
		if (now < data.resumeAt) continue;
		if (track.IsPlaying && track.Speed === 0) track.AdjustSpeed(data.speed);
		paused.delete(track);
	}
	const camera = world.CurrentCamera;
	const age = now - last;
	// the finisher's kick is the largest, and as short as any
	// 硬鎖鏡頭也是 Scriptable，但受擊震動仍要疊在上面；只有捕捉演出等其他腳本鏡頭才跳過。
	if (camera && age < 0.18 && (camera.CameraType !== Enum.CameraType.Scriptable || hardLockCameraOwns())) {
		const kick = amplitude * (1 - age / 0.18) ** 2;
		const punch = kick * math.cos(age * 45);
		kickCamera(camera, new CFrame(direction*punch*3,0,-punch*15)
			.mul(CFrame.Angles(kick*math.cos(age*76), direction*punch*0.42, direction*punch*0.32)));
	}
	const buddyAge = now - buddyKickAt;
	if (camera && buddyAge < 0.15 && age >= 0.18 && camera.CameraType !== Enum.CameraType.Scriptable) {
		const kick = 0.009 * (1 - buddyAge / 0.15) ** 2;
		const punch = kick * math.cos(buddyAge * 45);
		kickCamera(camera, new CFrame(punch*3,0,-punch*15).mul(CFrame.Angles(kick*math.cos(buddyAge*76), punch*0.42, punch*0.32)));
	}
});

const STORM_SPARK = Color3.fromRGB(255,110,0);
const STREAK = "rbxasset://textures/particles/sparkles_main.dds";
const streakPool: ParticleEmitter[] = [];
/** Long thin orange streaks, gone at once: a cut of the sword ultimate struck. */
function streaks(point: Vector3, heavy: boolean) {
	let emitter = streakPool.pop();
	if (!emitter) {
		const a = new Instance("Attachment");
		a.Name = "FieldStreaks";
		a.Parent = world.Terrain;
		emitter = new Instance("ParticleEmitter");
		emitter.Enabled = false;
		emitter.Texture = STREAK;
		emitter.Color = new ColorSequence(STORM_SPARK);
		emitter.Brightness = 1.3;
		emitter.LightEmission = 0;
		emitter.ZOffset = 2.5;
		emitter.LightInfluence = 0;
		emitter.Orientation = Enum.ParticleOrientation.VelocityParallel;
		emitter.Squash = new NumberSequence(1);
		emitter.SpreadAngle = new Vector2(180,180);
		emitter.Lifetime = new NumberRange(0.08,0.15);
		emitter.Speed = new NumberRange(28,55);
		emitter.Drag = 6;
		emitter.Size = new NumberSequence(2,0.8);
		emitter.Parent = a;
	}
	const item = emitter;
	(item.Parent as Attachment).WorldPosition = point;
	item.Emit(heavy ? 18 : 9);
	task.delay(0.2, () => {
		if (streakPool.size() < 12) streakPool.push(item);
		else item.Parent?.Destroy();
	});
}
// Basic hits of one stroke of one attacker share a few hit marks and one shockwave ring.
const STROKE_BURSTS = 3;
const STROKE_WINDOW = 0.15;
/** `kind`, `size`, `life`, `tint`: the old explosion (DebugOldHitFx). The rest shapes the hit mark; `swing` is the lord's combo stroke, else 0. */
interface StrokeHit {
	kind: LordWeapon; point: Vector3; size: number; life: number; big: boolean; kill: boolean; tint: Color3;
	weapon: LordWeapon; colour: Color3; dir: Vector3 | undefined; swing: number; accent?: AccentLook; tip?: Vector3;
}
interface Stroke { count: number; at: number; used: number; ringed: boolean; queue: StrokeHit[] }
const strokes = new Map<Model, Stroke>();

function facing(model: Model | undefined): Vector3 | undefined {
	const root = model?.FindFirstChild("HumanoidRootPart");
	return root?.IsA("BasePart") ? root.CFrame.LookVector : undefined;
}

/** World place of the spear tip held by `model` right now (spearClipPose.ts keeps its rest place on the ribbon). */
function spearTip(model: Model | undefined): Vector3 | undefined {
	const trail = model?.FindFirstChild("Weapon")?.FindFirstChild("StrikeTrail", true);
	const tip = trail?.GetAttribute("Tip");
	const part = trail?.Parent;
	return typeIs(tip, "Vector3") && part?.IsA("BasePart") ? part.CFrame.PointToWorldSpace(tip) : undefined;
}

/** `main`: the first mark of the stroke, the only one that carries the tier-4 accent. */
function strike(hit: StrokeHit, main: boolean) {
	if (oldHitFx()) {
		burstFx(hit.kind, hit.point, hit.size, hit.life, false, true, !hit.big);
		return;
	}
	const scale = hit.big ? "heavy" : "light";
	hitMark(hit.weapon, hit.point, hit.dir, hit.swing, scale, hit.colour);
	if (main && hit.accent) hitAccent(hit.accent, hit.weapon, hit.point, hit.dir, hit.swing, scale, hit.colour);
}

/** The first hit of the stroke (the main target) is marked first, then the kills, then the others. */
function flushStroke(stroke: Stroke) {
	const queue = stroke.queue;
	stroke.queue = [];
	const main = stroke.used === 0 ? queue.shift() : undefined;
	const ordered = [...queue.filter((h) => h.kill), ...queue.filter((h) => !h.kill)];
	if (main) ordered.unshift(main);
	const killed = ordered.some((h) => h.kill);
	for (const hit of ordered) {
		if (!stroke.ringed && hit.big) {
			stroke.ringed = true;
			hitRing(hit.weapon, hit.point, hit.dir, hit.swing, oldHitFx() ? hit.tint : hit.colour, killed, hit.tip);
		}
		if (stroke.used >= STROKE_BURSTS) continue;
		stroke.used++;
		strike(hit, stroke.used === 1);
	}
}

/** Collects the hits that arrive together, so a kill later in the list still gets one of the marks. */
function basicBurst(attacker: Model | undefined, count: number, hit: StrokeHit) {
	if (!attacker) {
		strike(hit, true);
		return;
	}
	const now = os.clock();
	let stroke = strokes.get(attacker);
	if (!stroke || stroke.count !== count || now - stroke.at > STROKE_WINDOW) {
		const fresh: Stroke = { count, at: now, used: 0, ringed: false, queue: [] };
		stroke = fresh;
		strokes.set(attacker, fresh);
		task.delay(STROKE_WINDOW + 0.1, () => {
			if (strokes.get(attacker) === fresh) strokes.delete(attacker);
		});
	}
	const current = stroke;
	current.queue.push(hit);
	if (current.queue.size() === 1) task.defer(() => flushStroke(current));
}

const pool: { spark: ParticleEmitter; chip: ParticleEmitter }[] = [];
function sparks(point: Vector3, color: Color3, heavy: boolean, basic: boolean, fan = false) {
	let pair = pool.pop();
	if (!pair) {
		const a = new Instance("Attachment");
		a.Name = "FieldSparks";
		a.Parent = world.Terrain;
		const p = new Instance("ParticleEmitter");
		p.Enabled = false;
		p.Texture = "rbxasset://textures/particles/sparkles_main.dds";
		p.LightEmission = 0.85;
		p.LightInfluence = 0;
		p.SpreadAngle = new Vector2(180,180);
		p.Lifetime = new NumberRange(0.16,0.34);
		p.Size = new NumberSequence(0.88,0);
		p.Acceleration = new Vector3(0,-48,0);
		p.Parent = a;
		const chip = p.Clone();
		chip.Texture = "rbxasset://textures/particles/smoke_main.dds";
		chip.LightEmission = 0;
		chip.Size = new NumberSequence(0.32, 0.08);
		chip.Color = new ColorSequence(Color3.fromRGB(249, 188, 98), Color3.fromRGB(78, 47, 35));
		chip.Speed = new NumberRange(7, 18);
		chip.RotSpeed = new NumberRange(-320, 320);
		chip.Acceleration = new Vector3(0, -75, 0);
		chip.Parent = a;
		pair = { spark: p, chip };
	}
	const item = pair;
	const emitter = item.spark;
	(emitter.Parent as Attachment).WorldPosition = point;
	const phoenix = color === markColour("fan", 4);
	emitter.Color = new ColorSequence(phoenix ? Color3.fromRGB(255,179,71) : Color3.fromRGB(255,249,200), color);
	emitter.Brightness = 1;
	// Basic hits throw a few short sparks and no smoke chips. Set on every use, the emitters are pooled.
	const clean = basic && !oldHitFx();
	const crisp = clean || !heavy;
	emitter.Lifetime = crisp ? new NumberRange(0.09,0.18) : new NumberRange(0.16,0.34);
	emitter.Size = new NumberSequence(crisp ? 0.66 : 0.88,0);
	emitter.Speed = crisp ? new NumberRange(16, clean && heavy ? 40 : 30) : new NumberRange(10, 39);
	emitter.Emit(clean ? (heavy ? 12 : 9) : heavy ? 36 : 12);
	if (!clean) item.chip.Emit(heavy ? 12 : 3);
	else if (fan) item.chip.Emit(heavy ? 5 : 2);
	task.delay(0.4, () => {
		if (pool.size() < 12) pool.push(item);
		else emitter.Parent?.Destroy();
	});
}

// Animate only the visual waist joint. Never rotate or translate the physics root.
type Waist = Motor6D | AnimationConstraint;
const recoils = new Map<Waist, () => void>();
/** A struck enemy's own weapon ribbon goes at once: with the body frozen or thrown it is left as a bent line. */
function hushTrail(target: Model) {
	if (target.GetAttribute("EnemyKind") === undefined) return;
	const trail = target.FindFirstChild("Weapon")?.FindFirstChild("StrikeTrail", true);
	if (!trail?.IsA("Trail")) return;
	trail.Enabled = false;
	trail.Clear();
}

function flinch(target: Model, heavy: boolean, side: number, source?: Model, strength = 1) {
	const waist = target.FindFirstChild("Waist", true);
	const root = target.FindFirstChild("HumanoidRootPart");
	const attacker = source?.FindFirstChild("HumanoidRootPart");
	if (!(waist?.IsA("Motor6D") || waist?.IsA("AnimationConstraint")) || !root?.IsA("BasePart") || !attacker?.IsA("BasePart")) return;
	recoils.get(waist)?.();
	const offset = root.CFrame.PointToObjectSpace(attacker.Position);
	const angle = math.atan2(offset.X,-offset.Z);
	const bend = (heavy ? 0.56 : 0.32) * strength;
	const start = os.clock();
	let saved: CFrame | undefined;
	function restore(joint: Waist) {
		if (saved && joint.Parent) joint.Transform = saved;
		saved = undefined;
	}
	// Restore before Animator evaluation, then layer the recoil onto this frame's pose.
	const before = run.PreAnimation.Connect(() => restore(waist));
	const after = run.PreSimulation.Connect(() => {
		const age = os.clock()-start;
		const t = math.clamp((age-(heavy ? 0.09 : 0.06))/(heavy ? 0.25 : 0.16),0,1);
		if (!waist.Parent || t >= 1) { stop(); return; }
		restore(waist);
		saved = waist.Transform;
		const amount = bend*(1-t)**2*math.cos(t*2.8);
		const pitch = CFrame.Angles(amount*math.cos(angle),side*amount*0.42,amount*math.sin(angle));
		const basis = waist.IsA("Motor6D") ? waist.C0.Rotation : waist.Attachment0?.CFrame.Rotation ?? CFrame.identity;
		waist.Transform = basis.Inverse().mul(pitch).mul(basis).mul(saved);
	});
	const stop = () => {
		before.Disconnect();
		after.Disconnect();
		restore(waist);
		recoils.delete(waist);
	};
	recoils.set(waist,stop);
}
// One Highlight per target, restarted on every hit (two would hide each other) and switched off in between.
interface Flash { glow: Highlight; ends: number; fades: Map<string, Tween[]>; watch: RBXScriptConnection }
const flashes = new Map<Model, Flash>();
const FLASH_TIME = 0.18;
function dropFlash(target: Model) {
	const entry = flashes.get(target);
	if (!entry) return;
	flashes.delete(target);
	entry.watch.Disconnect();
	entry.glow.Destroy();
}
function flashOf(target: Model): Flash {
	const old = flashes.get(target);
	if (old && old.glow.Parent === target) return old;
	dropFlash(target);
	const glow = new Instance("Highlight");
	glow.DepthMode = Enum.HighlightDepthMode.Occluded;
	glow.Enabled = false;
	glow.Parent = target;
	const watch = target.AncestryChanged.Connect(() => {
		if (!target.IsDescendantOf(game)) dropFlash(target);
	});
	const made: Flash = { glow, ends: 0, fades: new Map(), watch };
	flashes.set(target, made);
	glow.Destroying.Once(() => {
		if (flashes.get(target) !== made) return;
		flashes.delete(target);
		made.watch.Disconnect();
	});
	return made;
}
function flashTarget(target: Model, fill: Color3, fillTransparency: number, outline: Color3, seconds: number, fillSeconds = seconds) {
	const entry = flashOf(target);
	const glow = entry.glow;
	for (const [, pair] of entry.fades) for (const fade of pair) fade.Cancel();
	glow.FillColor = fill;
	glow.FillTransparency = fillTransparency;
	glow.OutlineColor = outline;
	glow.OutlineTransparency = 0;
	glow.Enabled = true;
	const key = `${seconds}/${fillSeconds}`;
	let pair = entry.fades.get(key);
	if (!pair) {
		pair = [
			tween.Create(glow, new TweenInfo(fillSeconds), { FillTransparency: 1 }),
			tween.Create(glow, new TweenInfo(seconds), { OutlineTransparency: 1 }),
		];
		entry.fades.set(key, pair);
	}
	for (const fade of pair) fade.Play();
	const ends = os.clock() + FLASH_TIME;
	entry.ends = ends;
	task.delay(FLASH_TIME, () => {
		if (entry.ends === ends) glow.Enabled = false;
	});
}

// The star of the ultimates and the combo text of the basic hits, pooled.
interface Ray { frame: Frame; falloff: UIGradient; quick: Tween; slow: Tween }
interface Star { gui: BillboardGui; anchor: Attachment; core: Frame; rays: Ray[]; label: TextLabel; rise: Tween; use: number }
const stars: Star[] = [];
/** The combo text on show of each attacker: the following one takes its place at once. */
const comboShown = new Map<Model, { star: Star; use: number }>();
const STAR_POOL = 24;
const LABEL_AT = new UDim2(0.5,15,0.5,-12);
function createStar(): Star {
	const gui = new Instance("BillboardGui");
	gui.Name = "FieldImpact";
	gui.AlwaysOnTop = true;
	gui.ResetOnSpawn = false;
	const anchor = new Instance("Attachment");
	anchor.Parent = world.Terrain;
	gui.Adornee = anchor;
	// the white-hot core of the storm: two frames, then the orange rays alone
	const core = new Instance("Frame");
	core.AnchorPoint = new Vector2(0.5,0.5);
	core.Position = UDim2.fromScale(0.5,0.5);
	core.BorderSizePixel = 0;
	core.BackgroundColor3 = Color3.fromRGB(255,255,255);
	const round = new Instance("UICorner");
	round.CornerRadius = new UDim(0.5,0);
	round.Parent = core;
	core.Parent = gui;
	const rays = [0, 1, 2].map((i): Ray => {
		const frame = new Instance("Frame");
		frame.AnchorPoint = new Vector2(0.5,0.5);
		frame.Position = UDim2.fromScale(0.5,0.5);
		frame.BorderSizePixel = 0;
		const falloff = new Instance("UIGradient");
		falloff.Transparency = new NumberSequence([
			new NumberSequenceKeypoint(0,1),new NumberSequenceKeypoint(0.36,0.12),
			new NumberSequenceKeypoint(0.5,0),new NumberSequenceKeypoint(0.64,0.12),
			new NumberSequenceKeypoint(1,1),
		]);
		falloff.Parent = frame;
		frame.Parent = gui;
		const shrink = (seconds: number) => tween.Create(frame, new TweenInfo(seconds, Enum.EasingStyle.Quad, Enum.EasingDirection.In), {
			Size: UDim2.fromScale(0.12,0), BackgroundTransparency: 1,
		});
		return { frame, falloff, quick: shrink(0.12), slow: shrink(0.19) };
	});
	const label = new Instance("TextLabel");
	label.BackgroundTransparency = 1;
	label.Size = UDim2.fromOffset(124,34);
	label.TextColor3 = Color3.fromRGB(255,209,57);
	label.Font = Enum.Font.GothamBlack;
	label.Parent = gui;
	const rise = tween.Create(label, new TweenInfo(0.56, Enum.EasingStyle.Quad, Enum.EasingDirection.In), {
		Position: new UDim2(0.5,20,0.5,-55), TextTransparency: 1, TextStrokeTransparency: 1,
	});
	gui.Parent = me.WaitForChild("PlayerGui");
	return { gui, anchor, core, rays, label, rise, use: 0 };
}
/** A star with everything hidden, gone again after 0.6 s. */
function takeStar(): Star {
	let star = stars.pop();
	if (star && !star.gui.Parent) {
		star.anchor.Destroy();
		star = undefined;
	}
	const item = star ?? createStar();
	const use = ++item.use;
	item.core.Visible = false;
	item.label.Visible = false;
	item.rise.Cancel();
	for (const ray of item.rays) {
		ray.quick.Cancel();
		ray.slow.Cancel();
		ray.frame.Visible = false;
	}
	item.gui.Enabled = true;
	task.delay(0.6, () => {
		if (item.use !== use) return;
		item.gui.Enabled = false;
		if (stars.size() < STAR_POOL) stars.push(item);
		else {
			item.gui.Destroy();
			item.anchor.Destroy();
		}
	});
	return item;
}
function chestOf(root: BasePart): Vector3 {
	const torso = root.Parent?.FindFirstChild("UpperTorso");
	return torso?.IsA("BasePart") ? torso.Position : root.Position.add(new Vector3(0, 0.5, 0));
}

/** A companion general's swing lands: stop, flinch, flash and sparks; never the lord's combat clock or camera kick. */
export function buddyImpact(target: Model | undefined, fallback: Vector3, kind: "sword" | "polearm" | "fan" | "heavy", tint: Color3, kill: boolean, source: Model) {
	const root = target?.FindFirstChild("HumanoidRootPart");
	const point = root?.IsA("BasePart") ? chestOf(root) : fallback;
	const resumeAt = os.clock() + 0.11;
	freeze(source, resumeAt);
	if (!game.GetService("GuiService").ReducedMotionEnabled) buddyKickAt = os.clock();
	if (target && target.Parent) {
		freeze(target, resumeAt);
		flinch(target, kill, 1, source, 1.3);
		hushTrail(target);
		// A companion never cuts off a flash that is still up.
		if ((flashes.get(target)?.ends ?? 0) <= os.clock()) flashTarget(target, Color3.fromRGB(255,255,255), 0.6, tint, 0.16, 0.08);
	}
	sparks(point, tint, true, true);
	const sheet = kind === "fan" ? "fan" : kind === "polearm" ? "spear" : "sword";
	basicBurst(source, 1, {
		kind: sheet, point, size: kill ? 7 : 3.6, life: kill ? 0.3 : 0.22, big: kill, kill, tint,
		weapon: sheet, colour: tint, dir: facing(source), swing: 0,
	});
}

const SHIELD_BLUE = Color3.fromRGB(184,228,255);
let shieldGui: BillboardGui | undefined;
let shieldPulseListener: ((lord: Model) => void) | undefined;
/** 註冊織光護盾受擊脈衝回呼，由 aegisShieldFx.client.ts 掛載。 */
export function onShieldFlash(fn: (lord: Model) => void) {
	shieldPulseListener = fn;
}
/** The lord's shield took (part of) a blow: a short blue-white hexagon around him and a light tick. No flinch, flash or burst. */
export function shieldFlash(lord: Model) {
	shieldPulseListener?.(lord);
	const root = lord.FindFirstChild("HumanoidRootPart");
	if (!root?.IsA("BasePart")) return;
	shieldGui?.Destroy();
	const gui = new Instance("BillboardGui");
	shieldGui = gui;
	gui.Name = "FieldShield";
	gui.AlwaysOnTop = true;
	gui.Size = UDim2.fromScale(7, 7);
	gui.Adornee = root;
	const hex = new Instance("Frame");
	hex.AnchorPoint = new Vector2(0.5,0.5);
	hex.Position = UDim2.fromScale(0.5,0.5);
	hex.Size = UDim2.fromScale(0.82,0.82);
	hex.BackgroundTransparency = 1;
	const fade = new TweenInfo(0.3,Enum.EasingStyle.Quad,Enum.EasingDirection.In);
	for (let i = 0; i < 6; i++) {
		const angle = math.rad(i * 60);
		const edge = new Instance("Frame");
		edge.AnchorPoint = new Vector2(0.5,0.5);
		edge.Position = UDim2.fromScale(0.5 + 0.39 * math.cos(angle), 0.5 + 0.39 * math.sin(angle));
		edge.Size = UDim2.fromScale(0.46,0.028);
		edge.Rotation = i * 60 + 90;
		edge.BorderSizePixel = 0;
		edge.BackgroundColor3 = SHIELD_BLUE;
		edge.Parent = hex;
		tween.Create(edge,fade,{ BackgroundTransparency: 1 }).Play();
	}
	hex.Parent = gui;
	gui.Parent = me.WaitForChild("PlayerGui");
	tween.Create(hex,new TweenInfo(0.3,Enum.EasingStyle.Quad,Enum.EasingDirection.Out),{ Size: UDim2.fromScale(1,1) }).Play();
	debris.AddItem(gui,0.32);
	play("armor");
}

const PREDICT_WINDOW = 0.35;
const predictedHits = new Map<Model, number>();

function hasEastWind(model?: Model) {
	return model?.FindFirstChild("Weapon")?.FindFirstChild("EastWindBody") !== undefined;
}

/** Colours of a basic (combo) hit; the predicted and the confirmed hit share them. */
function basicLook(id: string | undefined, weapon: LordWeapon, tier: number) {
	if (weapon === "fan" && hasEastWind(me.Character)) return { tint: windColors.main, colour: windColors.main, fill: windColors.core };
	const red = id === "spear_4" ? SPEAR_HITS[spearLook()] : undefined;
	// The phoenix fan's basic hits are orange-red throughout.
	const phoenix = weapon === "fan" && armById(id)?.tier === 4;
	return {
		tint: phoenix ? markColour("fan", 4) : red?.tint ?? palette[weapon],
		colour: red === SPEAR_HITS.thunder ? THUNDER_ICE : red?.tint ?? markColour(weapon, tier),
		// Basic hits keep eyes and clothes visible: a light, short fill, pale warm for the fire weapons.
		fill: phoenix || red === SPEAR_HITS.fire ? Color3.fromRGB(255,222,185) : red?.flash ?? Color3.fromRGB(255,255,255),
	};
}

/** Immediate client-side predicted feedback (flash, flinch, sparks, SFX) before server Hit arrives; the hit mark waits for the server. Server remains 100% authoritative for HP/damage/kills. */
export function predictImpact(target: Model, point: Vector3, id: string | undefined, weapon: LordWeapon, count: number): void {
	if (!target.Parent) return;
	const now = os.clock();
	if (!predictedHits.has(target)) {
		target.Destroying.Once(() => predictedHits.delete(target));
	}
	predictedHits.set(target, now);
	const look = basicLook(id, weapon, me.Character ? heldTier(me.Character) : 1);
	const heavy = isFinisher(weapon, count);
	if (now - last > 0.1 || (heavy && amplitude < 0.029)) {
		last = now;
		direction = count % 2 === 1 ? 1 : -1;
		amplitude = heavy ? 0.024 : weapon === "spear" ? 0.015 : 0.01;
		if (oldHitFx() && !hasEastWind(me.Character)) armImpact(id, point, me.Character);
		blowSound(weapon, id, count);
	}
	flinch(target, heavy, direction, me.Character, 0.9);
	flashTarget(target, look.fill, heavy ? 0.55 : 0.6, look.tint, 0.16, 0.08);
	hushTrail(target);
	sparks(point, oldHitFx() ? look.tint : look.colour, heavy, true);
}

/** `count`: 0 ultimate, 1..5 combo, -10..-29 tick -count-10 of the sword ultimate, -30..-49 tick -count-30 of the fan beam, <= -50 tick -count-50 of the spear array (each gives its own full hit). */
export function impact(target: Model | undefined, point: Vector3, id: string | undefined, weapon: LordWeapon, count: number, kill: boolean, source?: Model, blows?: number) {
	const root = count <= -10 && source === undefined ? target?.FindFirstChild("HumanoidRootPart") : undefined;
	contact(target, root?.IsA("BasePart") ? chestOf(root) : point, id, weapon, count, kill, source, blows);
}

// The camera, the hit-stop of the camera and the sound answer once per tick of the storm, however many it strikes.
let stormTick = -1;
let stormAt = 0;

function contact(target: Model | undefined, point: Vector3, id: string | undefined, weapon: LordWeapon, count: number, kill: boolean, source: Model | undefined, blows?: number) {
	const now = os.clock();
	const fanHit = weapon === "fan" && count > 0;
	const piercing = weapon === "sword" && blows !== undefined;
	const predAt = !piercing && !fanHit && target !== undefined && source === undefined && count > 0 ? predictedHits.get(target) : undefined;
	const wasPredicted = predAt !== undefined && now - predAt <= PREDICT_WINDOW;
	if (wasPredicted && target !== undefined) predictedHits.delete(target);
	const attacker = source ?? me.Character;
	const lance = count <= -50 ? -count - 50 : undefined;
	const beam = count <= -30 && lance === undefined ? -count - 30 : undefined;
	const wave = count <= -10 && count > -30 ? -count - 10 : undefined;
	const tier = attacker ? heldTier(attacker) : 1;
	const red = id === "spear_4" ? SPEAR_HITS[lance !== undefined ? "thunder" : spearLook()] : undefined;
	// The phoenix fan's basic hits are orange-red throughout.
	const eastWind = weapon === "fan" && hasEastWind(attacker);
	const phoenix = !eastWind && count > 0 && weapon === "fan" && armById(id)?.tier === 4;
	const tint = eastWind ? windColors.main : wave !== undefined || beam !== undefined || lance !== undefined ? ultimateLook(tier).main
		: phoenix ? markColour("fan", 4) : red?.tint ?? palette[weapon];
	const finisher = wave === STORM_HITS - 1 || beam === BEAM_HITS - 1 || lance === LANCE_HITS - 1;
	// The storm cuts in quick succession and never stops the lord: a light camera kick for each tick, the full one for the last.
	const flowing = wave !== undefined || beam !== undefined || lance !== undefined || (now < flowUntil && attacker === me.Character);
	const heavy = wave !== undefined || beam !== undefined || lance !== undefined ? finisher || kill : count === 0 || isFinisher(weapon, count) || kill;
	// The finisher holds the enemy the longest; every hold ends before the next cut, 0.2 s later.
	const resumeAt = now + (finisher ? 0.125 : beam !== undefined || lance !== undefined ? 0.075 : kill ? 0.12 : heavy ? 0.115 : wave !== undefined ? 0.045 + wave * 0.003 : weapon === "spear" ? 0.092 : 0.071);
	if (!flowing) freeze(attacker, resumeAt);
	if (!flowing && (attacker === me.Character || target === me.Character)) freezeUntil = math.max(freezeUntil, resumeAt);
	if (lance !== undefined) {
		// The array shakes the camera itself (thunderLancesFx.ts).
		lanceHitSound(lance);
	} else if (beam !== undefined) {
		beamHitSound(beam);
		// One directional kick per tick, for the caster only.
		if (source === undefined && (beam !== stormTick || now - stormAt > 0.15)) {
			stormTick = beam;
			stormAt = now;
			last = now;
			direction = beam % 2 === 0 ? 1 : -1;
			amplitude = game.GetService("GuiService").ReducedMotionEnabled ? 0 : finisher ? 0.065 : 0.031;
		}
		const from = attacker?.FindFirstChild("HumanoidRootPart");
		const look = from?.IsA("BasePart") ? from.CFrame.LookVector : Vector3.zAxis;
		beamStrike(point, new Vector3(look.X, 0, look.Z).Unit, finisher, tier, eastWind);
	} else if (wave !== undefined) {
		const first = wave !== stormTick || now - stormAt > 0.15;
		if (first) {
			stormTick = wave;
			stormAt = now;
			barrageHitSound(wave);
		}
		if (first || (kill && amplitude < 0.029)) {
			last = now;
			direction = wave % 2 === 0 ? 1 : -1;
			amplitude = finisher ? 0.05 : kill ? 0.029 : 0.01;
		}
		armImpact(id, point, attacker);
	} else if (!wasPredicted && (now - last > 0.1 || (heavy && amplitude < 0.029))) {
		last = now;
		direction = count%2 === 1 ? 1 : -1;
		amplitude = heavy ? 0.029 : weapon === "spear" ? 0.018 : 0.012;
		if (attacker !== me.Character && target !== me.Character) amplitude *= 0.48;
		// Basic hits draw their own tier-4 accent with the mark (strike), without the flames.
		if (!piercing && !eastWind && !source && (count <= 0 || oldHitFx())) armImpact(id, point, attacker);
		if (count !== 0 && target !== me.Character) {
			if (source) play(heavy ? "heavy" : "punch");
			else blowSound(weapon, id, count);
		}
	}
	if (target && target.Parent) {
		freeze(target, resumeAt);
		if (!wasPredicted || kill) {
			flinch(target,heavy,direction,attacker,wave !== undefined && !finisher ? 0.75 + wave * 0.04 : lance !== undefined && !finisher ? 0.8 : 1);
			const basicHit = count > 0;
			// Basic hits keep eyes and clothes visible: a light, short fill, pale warm for the fire weapons.
			const warm = basicHit && (phoenix || red === SPEAR_HITS.fire);
			const fill = eastWind ? windColors.core : beam !== undefined || lance !== undefined ? Color3.fromRGB(255,240,195) : warm ? Color3.fromRGB(255,222,185) : red?.flash ?? Color3.fromRGB(255,255,255);
			// Basic finishers and kills keep the target's shape readable.
			const through = basicHit ? (heavy ? 0.55 : 0.6) : finisher ? (wave === undefined ? 0 : 0.3) : wave !== undefined ? 0.82 : beam !== undefined || lance !== undefined ? 0.15 : red?.fill ?? 0.14;
			flashTarget(target, fill, through, tint, wave !== undefined ? 0.1 : 0.16, basicHit ? 0.08 : undefined);
		}
		hushTrail(target);
	}
	// The beam draws its own bursts and rings.
	if (piercing || beam !== undefined) return;
	const basic = count > 0;
	const colour = eastWind ? windColors.main : red === SPEAR_HITS.thunder ? THUNDER_ICE : red?.tint ?? markColour(weapon, tier);
	if (wave === undefined) { if (!wasPredicted || kill) sparks(point, basic && !oldHitFx() ? colour : tint, heavy, basic, fanHit); }
	else streaks(point, finisher);
	// Ultimate hits (count 0) already sit inside the ultimate's own large bursts.
	if (basic) {
		let accent: AccentLook | undefined;
		if (!eastWind && !source && armById(id)?.tier === 4) accent = id !== "spear_4" ? "streaks" : spearLook() === "fire" ? "embers" : "arcs";
		basicBurst(attacker, count, {
			kind: red?.sheet ?? weapon, point, size: heavy ? 8.5 : 3.6, life: heavy ? 0.4 : 0.22, big: heavy, kill, tint,
			weapon, colour, dir: facing(attacker), swing: source ? 0 : count, accent,
			tip: weapon === "spear" && count === 5 && !source ? spearTip(attacker) : undefined,
		});
	}
	// A small glint at the centre of the fan mark. Keep the combo label at its usual size.
	const glint = fanHit && !oldHitFx();
	const rays = basic && !glint && !oldHitFx() ? 0 : 3;
	if (rays === 0 && (blows ?? count) <= 1) return;
	const star = takeStar();
	const reach = wave === undefined ? (heavy ? 8 : 5) : finisher ? 11 : (heavy ? 7 : 4.2) + wave * 0.2;
	star.gui.Size = UDim2.fromScale(reach, reach);
	const camera = world.CurrentCamera;
	star.anchor.WorldPosition = point.add(camera && !glint ? camera.CFrame.RightVector.mul(direction*0.65) : Vector3.zero);
	if (wave !== undefined) {
		const core = star.core;
		core.Size = UDim2.fromScale(finisher ? 0.3 : 0.22, finisher ? 0.3 : 0.22);
		core.Visible = true;
		const use = star.use;
		task.delay(0.035, () => {
			if (star.use === use) core.Visible = false;
		});
	}
	for (let i = 0; i < rays; i++) {
		const { frame, falloff, quick, slow } = star.rays[i];
		frame.Size = UDim2.fromScale((i === 0 ? 1 : 0.62) * (glint ? 0.43 : 1), i === 0 ? 0.05 : 0.032);
		frame.Rotation = direction * (-28 + i * 60);
		frame.BackgroundTransparency = 0;
		frame.BackgroundColor3 = red?.ray ?? Color3.fromRGB(255,249,223);
		falloff.Color = new ColorSequence([
			new ColorSequenceKeypoint(0, tint),
			new ColorSequenceKeypoint(0.5, red?.core ?? Color3.fromRGB(255,255,255)),
			new ColorSequenceKeypoint(1, tint),
		]);
		frame.Visible = true;
		(glint || (wave !== undefined && !finisher) ? quick : slow).Play();
	}
	if ((blows ?? count) > 1) {
		if (attacker) {
			const before = comboShown.get(attacker);
			// A star taken again since then has hidden its text already.
			if (before && before.star !== star && before.star.use === before.use) {
				before.star.rise.Cancel();
				before.star.label.Visible = false;
			}
			comboShown.set(attacker, { star, use: star.use });
		}
		const label = star.label;
		const last = isFinisher(weapon, count);
		label.Text = last && blows === undefined ? (count === 5 ? "五連擊！" : "四連擊！") : tostring(blows ?? count) + " 連擊";
		label.TextSize = last ? 28 : 20;
		label.Position = LABEL_AT;
		label.TextTransparency = 0;
		label.TextStrokeTransparency = 0;
		label.Visible = true;
		star.rise.Play();
	}
}
