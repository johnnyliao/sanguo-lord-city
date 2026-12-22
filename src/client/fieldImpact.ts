import type { LordWeapon } from "shared/net";
import { play } from "./sfx";
import { armImpact } from "./armoryFx";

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

run.BindToRenderStep("FieldImpact", Enum.RenderPriority.Camera.Value + 1, (dt) => {
	const now = os.clock();
	if (now >= freezeUntil) combatClock.time += dt;
	for (const [track, data] of paused) {
		if (now < data.resumeAt) continue;
		if (track.IsPlaying && track.Speed === 0) track.AdjustSpeed(data.speed);
		paused.delete(track);
	}
	const camera = world.CurrentCamera;
	const age = now - last;
	if (camera && age < 0.18 && camera.CameraType !== Enum.CameraType.Scriptable) {
		const kick = amplitude * (1 - age / 0.18) ** 2;
		const punch = kick * math.cos(age * 45);
		camera.CFrame = camera.CFrame.mul(new CFrame(direction*punch*3,0,-punch*15))
			.mul(CFrame.Angles(kick*math.cos(age*76), direction*punch*0.42, direction*punch*0.32));
	}
});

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
function flinch(target: Model, heavy: boolean, side: number, source?: Model) {
	const waist = target.FindFirstChild("Waist", true);
	const root = target.FindFirstChild("HumanoidRootPart");
	const attacker = source?.FindFirstChild("HumanoidRootPart");
	if (!(waist?.IsA("Motor6D") || waist?.IsA("AnimationConstraint")) || !root?.IsA("BasePart") || !attacker?.IsA("BasePart")) return;
	recoils.get(waist)?.();
	const offset = root.CFrame.PointToObjectSpace(attacker.Position);
	const angle = math.atan2(offset.X,-offset.Z);
	const bend = heavy ? 0.56 : 0.32;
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
export function impact(target: Model | undefined, point: Vector3, id: string | undefined, weapon: LordWeapon, count: number, kill: boolean, source?: Model) {
	const heavy = count === 0 || count === 4 || kill;
	const now = os.clock();
	const resumeAt = now + (kill ? 0.12 : heavy ? 0.115 : weapon === "spear" ? 0.092 : 0.071);
	const attacker = source ?? me.Character;
	freeze(attacker, resumeAt);
	if (attacker === me.Character || target === me.Character) freezeUntil = math.max(freezeUntil, resumeAt);
	if (now - last > 0.1 || (heavy && amplitude < 0.029)) {
		last = now;
		direction = count%2 === 1 ? 1 : -1;
		amplitude = heavy ? 0.029 : weapon === "spear" ? 0.018 : 0.012;
		if (attacker !== me.Character && target !== me.Character) amplitude *= 0.48;
		if (!source) armImpact(id, point, count === 0);
		if (count !== 0 && target !== me.Character) {
			if (!id) play(weapon === "spear" ? "armor" : "hit_" + weapon);
			play(heavy ? "heavy" : "punch");
		}
	}
	if (target && target.Parent) {
		freeze(target, resumeAt);
		flinch(target,heavy,direction,attacker);
		const flash = new Instance("Highlight");
		flash.DepthMode = Enum.HighlightDepthMode.Occluded;
		flash.FillColor = Color3.fromRGB(255,255,255);
		flash.FillTransparency = 0.14;
		flash.OutlineColor = palette[weapon];
		flash.Parent = target;
		tween.Create(flash,new TweenInfo(0.16),{ FillTransparency: 1, OutlineTransparency: 1 }).Play();
		debris.AddItem(flash,0.18);
	}
	sparks(point, palette[weapon], heavy);
	const star = new Instance("BillboardGui");
	star.Name = "FieldImpact";
	star.AlwaysOnTop = true;
	star.Size = UDim2.fromScale(heavy ? 8 : 5, heavy ? 8 : 5);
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
			new ColorSequenceKeypoint(0, palette[weapon]),
			new ColorSequenceKeypoint(0.5, Color3.fromRGB(255,255,255)),
			new ColorSequenceKeypoint(1, palette[weapon]),
		]);
		falloff.Parent = ray;
		ray.Parent = star;
		tween.Create(ray,new TweenInfo(0.19,Enum.EasingStyle.Quad,Enum.EasingDirection.In),{ Size: UDim2.fromScale(0.12,0), BackgroundTransparency: 1 }).Play();
	}
	if (count > 1) {
		const label = new Instance("TextLabel");
		label.BackgroundTransparency = 1;
		label.Size = UDim2.fromOffset(124,34);
		label.Position = new UDim2(0.5,15,0.5,-12);
		label.Text = count === 4 ? "四連擊！" : tostring(count) + " 連擊";
		label.TextSize = count === 4 ? 28 : 20;
		label.TextColor3 = Color3.fromRGB(255,209,57);
		label.TextStrokeTransparency = 0;
		label.Font = Enum.Font.GothamBlack;
		label.Parent = star;
		tween.Create(label,new TweenInfo(0.56,Enum.EasingStyle.Quad,Enum.EasingDirection.In),{ Position: new UDim2(0.5,20,0.5,-55), TextTransparency: 1, TextStrokeTransparency: 1 }).Play();
	}
	debris.AddItem(star,0.6);
}
