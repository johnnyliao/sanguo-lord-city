import { BEAM_HITS } from "shared/chargedBeam";
import { isFinisher } from "shared/spearCombo";
import { beamStrike } from "./chargedBeamFx";
import { heldTier, ultimateLook } from "./ultimateTier";
import { beamHitSound, lanceHitSound } from "./armoryFx";
import type { LordWeapon } from "shared/net";
import { play } from "./sfx";
import { armImpact, barrageHitSound, blowSound } from "./armoryFx";
import { LANCE_HITS } from "shared/thunderLances";
import { STORM_HITS } from "shared/thousandSlashes";
import { burstFx } from "./burstFx";
import { hardLockCameraOwns } from "./fieldAim";

const run = game.GetService("RunService");
const world = game.GetService("Workspace");
const me = game.GetService("Players").LocalPlayer;
const tween = game.GetService("TweenService");
const debris = game.GetService("Debris");
export const palette = { sword: Color3.fromRGB(255,119,24), spear: Color3.fromRGB(78,155,255), fan: Color3.fromRGB(36,244,190) };
export const combatClock = { time: 0, speed: 1 };
let freezeUntil = 0;
let last = -1;
let amplitude = 0;
let direction = 1;
let flowUntil = 0;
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
		camera.CFrame = camera.CFrame.mul(new CFrame(direction*punch*3,0,-punch*15))
			.mul(CFrame.Angles(kick*math.cos(age*76), direction*punch*0.42, direction*punch*0.32));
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
const pool: { spark: ParticleEmitter; chip: ParticleEmitter }[] = [];
function sparks(point: Vector3, color: Color3, heavy: boolean) {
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
	emitter.Color = new ColorSequence(Color3.fromRGB(255,249,200), color);
	emitter.Brightness = 1;
	emitter.Speed = new NumberRange(10, heavy ? 39 : 24);
	emitter.Emit(heavy ? 36 : 17);
	item.chip.Emit(heavy ? 12 : 5);
	task.delay(0.4, () => {
		if (pool.size() < 12) pool.push(item);
		else emitter.Parent?.Destroy();
	});
}

// Animate only the visual waist joint. Never rotate or translate the physics root.
type Waist = Motor6D | AnimationConstraint;
const recoils = new Map<Waist, () => void>();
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
const flashes = new Map<Model, Highlight>();
function chestOf(root: BasePart): Vector3 {
	const torso = root.Parent?.FindFirstChild("UpperTorso");
	return torso?.IsA("BasePart") ? torso.Position : root.Position.add(new Vector3(0, 0.5, 0));
}

const PREDICT_WINDOW = 0.35;
const predictedHits = new Map<Model, number>();

/** Immediate client-side predicted feedback (flash, flinch, sparks, SFX) before server Hit arrives. Server remains 100% authoritative for HP/damage/kills. */
export function predictImpact(target: Model, point: Vector3, id: string | undefined, weapon: LordWeapon, count: number): void {
	if (!target.Parent) return;
	const now = os.clock();
	if (!predictedHits.has(target)) {
		target.Destroying.Once(() => predictedHits.delete(target));
	}
	predictedHits.set(target, now);
	const tint = palette[weapon];
	const heavy = isFinisher(weapon, count);
	if (now - last > 0.1 || (heavy && amplitude < 0.029)) {
		last = now;
		direction = count % 2 === 1 ? 1 : -1;
		amplitude = heavy ? 0.024 : weapon === "spear" ? 0.015 : 0.01;
		armImpact(id, point);
		blowSound(weapon, id, count);
	}
	flinch(target, heavy, direction, me.Character, 0.9);
	flashes.get(target)?.Destroy();
	const flash = new Instance("Highlight");
	flash.DepthMode = Enum.HighlightDepthMode.Occluded;
	flash.FillColor = Color3.fromRGB(255, 255, 255);
	flash.FillTransparency = heavy ? 0.08 : 0.18;
	flash.OutlineColor = tint;
	flash.Parent = target;
	flashes.set(target, flash);
	flash.Destroying.Once(() => {
		if (flashes.get(target) === flash) flashes.delete(target);
	});
	tween.Create(flash, new TweenInfo(0.15), { FillTransparency: 1, OutlineTransparency: 1 }).Play();
	debris.AddItem(flash, 0.17);
	sparks(point, tint, heavy);
}

/** `count`: 0 ultimate, 1..4 combo (spear: stroke 1..5), -10..-29 tick -count-10 of the sword ultimate, -30..-49 tick -count-30 of the fan beam, <= -50 tick -count-50 of the spear array (each gives its own full hit). */
export function impact(target: Model | undefined, point: Vector3, id: string | undefined, weapon: LordWeapon, count: number, kill: boolean, source?: Model) {
	const root = count <= -10 && source === undefined ? target?.FindFirstChild("HumanoidRootPart") : undefined;
	contact(target, root?.IsA("BasePart") ? chestOf(root) : point, id, weapon, count, kill, source);
}

// The camera, the hit-stop of the camera and the sound answer once per tick of the storm, however many it strikes.
let stormTick = -1;
let stormAt = 0;

function contact(target: Model | undefined, point: Vector3, id: string | undefined, weapon: LordWeapon, count: number, kill: boolean, source: Model | undefined) {
	const now = os.clock();
	const predAt = target !== undefined && source === undefined && count > 0 ? predictedHits.get(target) : undefined;
	const wasPredicted = predAt !== undefined && now - predAt <= PREDICT_WINDOW;
	if (wasPredicted && target !== undefined) predictedHits.delete(target);
	const attacker = source ?? me.Character;
	const lance = count <= -50 ? -count - 50 : undefined;
	const beam = count <= -30 && lance === undefined ? -count - 30 : undefined;
	const wave = count <= -10 && count > -30 ? -count - 10 : undefined;
	const tier = attacker ? heldTier(attacker) : 1;
	const tint = wave !== undefined || beam !== undefined || lance !== undefined ? ultimateLook(tier).main : palette[weapon];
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
		beamStrike(point, new Vector3(look.X, 0, look.Z).Unit, finisher, tier);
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
		armImpact(id, point);
	} else if (!wasPredicted && (now - last > 0.1 || (heavy && amplitude < 0.029))) {
		last = now;
		direction = count%2 === 1 ? 1 : -1;
		amplitude = heavy ? 0.029 : weapon === "spear" ? 0.018 : 0.012;
		if (attacker !== me.Character && target !== me.Character) amplitude *= 0.48;
		if (!source) armImpact(id, point);
		if (count !== 0 && target !== me.Character) {
			if (source) play(heavy ? "heavy" : "punch");
			else blowSound(weapon, id, count);
		}
	}
	if (target && target.Parent) {
		freeze(target, resumeAt);
		if (!wasPredicted || kill) {
			flinch(target,heavy,direction,attacker,wave !== undefined && !finisher ? 0.75 + wave * 0.04 : lance !== undefined && !finisher ? 0.8 : 1);
			// One highlight per model at a time, or a fading one hides the flash of the following hit.
			flashes.get(target)?.Destroy();
			const flash = new Instance("Highlight");
			flash.DepthMode = Enum.HighlightDepthMode.Occluded;
			flash.FillColor = beam !== undefined || lance !== undefined ? Color3.fromRGB(255,240,195) : Color3.fromRGB(255,255,255);
			flash.FillTransparency = finisher ? (wave === undefined ? 0 : 0.3) : wave !== undefined ? 0.82 : beam !== undefined || lance !== undefined ? 0.15 : 0.14;
			flash.OutlineColor = tint;
			flash.Parent = target;
			flashes.set(target, flash);
			flash.Destroying.Once(() => {
				if (flashes.get(target) === flash) flashes.delete(target);
			});
			tween.Create(flash,new TweenInfo(wave !== undefined ? 0.1 : 0.16),{ FillTransparency: 1, OutlineTransparency: 1 }).Play();
			debris.AddItem(flash,0.18);
		}
	}
	// The beam draws its own bursts and rings.
	if (beam !== undefined) return;
	if (wave === undefined) { if (!wasPredicted || kill) sparks(point, tint, heavy); }
	else streaks(point, finisher);
	// Ultimate hits (count 0) already sit inside the ultimate's own large bursts.
	if (count > 0) burstFx(weapon, point, heavy ? 8.5 : 4.5, heavy ? 0.4 : 0.3);
	const star = new Instance("BillboardGui");
	star.Name = "FieldImpact";
	star.AlwaysOnTop = true;
	const reach = wave === undefined ? (heavy ? 8 : 5) : finisher ? 11 : (heavy ? 7 : 4.2) + wave * 0.2;
	star.Size = UDim2.fromScale(reach, reach);
	if (wave !== undefined) {
		// the white-hot core: two frames, then the orange rays alone
		const core = new Instance("Frame");
		core.AnchorPoint = new Vector2(0.5,0.5);
		core.Position = UDim2.fromScale(0.5,0.5);
		core.Size = UDim2.fromScale(finisher ? 0.3 : 0.22, finisher ? 0.3 : 0.22);
		core.BorderSizePixel = 0;
		core.BackgroundColor3 = Color3.fromRGB(255,255,255);
		const round = new Instance("UICorner");
		round.CornerRadius = new UDim(0.5,0);
		round.Parent = core;
		core.Parent = star;
		debris.AddItem(core, 0.035);
	}
	const anchor = new Instance("Attachment");
	anchor.Parent = world.Terrain;
	const camera = world.CurrentCamera;
	anchor.WorldPosition = point.add(camera ? camera.CFrame.RightVector.mul(direction*0.65) : Vector3.zero);
	star.Adornee = anchor;
	debris.AddItem(anchor, 0.6);
	star.Parent = me.WaitForChild("PlayerGui");
	for (let i = 0; i < 3; i++) {
		const ray = new Instance("Frame");
		ray.AnchorPoint = new Vector2(0.5,0.5);
		ray.Position = UDim2.fromScale(0.5,0.5);
		ray.Size = UDim2.fromScale(i === 0 ? 1 : 0.62, i === 0 ? 0.05 : 0.032);
		ray.Rotation = direction * (-28 + i * 60);
		ray.BorderSizePixel = 0;
		ray.BackgroundColor3 = Color3.fromRGB(255,249,223);
		const falloff = new Instance("UIGradient");
		falloff.Transparency = new NumberSequence([
			new NumberSequenceKeypoint(0,1),new NumberSequenceKeypoint(0.36,0.12),
			new NumberSequenceKeypoint(0.5,0),new NumberSequenceKeypoint(0.64,0.12),
			new NumberSequenceKeypoint(1,1),
		]);
		falloff.Color = new ColorSequence([
			new ColorSequenceKeypoint(0, tint),
			new ColorSequenceKeypoint(0.5, Color3.fromRGB(255,255,255)),
			new ColorSequenceKeypoint(1, tint),
		]);
		falloff.Parent = ray;
		ray.Parent = star;
		tween.Create(ray,new TweenInfo(wave !== undefined && !finisher ? 0.12 : 0.19,Enum.EasingStyle.Quad,Enum.EasingDirection.In),{ Size: UDim2.fromScale(0.12,0), BackgroundTransparency: 1 }).Play();
	}
	if (count > 1) {
		const label = new Instance("TextLabel");
		label.BackgroundTransparency = 1;
		label.Size = UDim2.fromOffset(124,34);
		label.Position = new UDim2(0.5,15,0.5,-12);
		const last = isFinisher(weapon, count);
		label.Text = last ? (weapon === "spear" ? "五連擊！" : "四連擊！") : tostring(count) + " 連擊";
		label.TextSize = last ? 28 : 20;
		label.TextColor3 = Color3.fromRGB(255,209,57);
		label.TextStrokeTransparency = 0;
		label.Font = Enum.Font.GothamBlack;
		label.Parent = star;
		tween.Create(label,new TweenInfo(0.56,Enum.EasingStyle.Quad,Enum.EasingDirection.In),{ Position: new UDim2(0.5,20,0.5,-55), TextTransparency: 1, TextStrokeTransparency: 1 }).Play();
	}
	debris.AddItem(star,0.6);
}
