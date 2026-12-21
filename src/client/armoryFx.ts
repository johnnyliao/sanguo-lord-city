import type { LordWeapon } from "shared/net";
import { ULT_OPENING, ULT_SWORD_DELAY, ULT_SPEAR_WINDUP, ULT_SPEAR_SPEED, ULT_FAN_BURST, ULTIMATES } from "shared/fieldCombat";
import { armById, type Arm } from "shared/armory";
import { soundTemplate } from "./sfx";

const audio = game.GetService("SoundService");
const debris = game.GetService("Debris");
const tween = game.GetService("TweenService");
const rng = new Random();
const localPlayer = game.GetService("Players").LocalPlayer;
const palette = {
	sword: Color3.fromRGB(255, 57, 14),
	spear: Color3.fromRGB(153, 105, 255),
	fan: Color3.fromRGB(255, 143, 32),
};
const layers = {
	sword: {
		cut: ["swing_sword", "swing_whip", "swing_glaive", "caocao_wave"],
		hit: ["hit_sword", "zhenji_pulse", "hit_hammer", "simayi_land"],
		idle: "caocao_wave",
	},
	spear: {
		cut: ["swing", "sunquan_volley", "zhaoyun_lunge", "zhenji_ice"],
		hit: ["armor", "hit_whip", "punch", "zhenji_pulse"],
		idle: "zhugeliang_charge",
	},
	fan: {
		cut: ["swing_fan", "xiaoqiao_gust", "zhouyu_wind", "daqiao_summon"],
		hit: ["hit_fan", "swing", "caocao_wave", "zhouyu_wind"],
		idle: "daqiao_portal",
	},
};

// Seconds to skip and gain trim, based on Studio PlaybackLoudness samples.
// Several files have more lead-in than a complete attack window.
const trim: Record<string, [number, number]> = {
	hit_glaive: [0.075, 1], hit_axe: [0.075, 1],
	swing_sword: [0, 0.52], swing_fan: [1.12, 2.2], swing: [0.09, 1.45],
	swing_glaive: [0.83, 1.15], sunquan_volley: [0.89, 1.8], xiaoqiao_gust: [0.31, 0.7],
	zhaoyun_lunge: [0.05, 0.48], zhenji_ice: [0.24, 0.4], zhenji_pulse: [0.09, 0.92],
	caocao_wave: [0.72, 0.72], zhouyu_wind: [0.23, 1.1], hit_hammer: [0, 0.37],
	simayi_land: [0, 3.2], punch: [0.16, 1], heavy: [0, 1.05], daqiao_summon: [0.075, 0.85], zhugeliang_hit: [0, 0.8],
};

function note(key: string, gain: number, pitch: number, duration: number, tag: string) {
	const sound = soundTemplate(key)?.Clone();
	if (!sound) return;
	sound.Name = tag + "_" + key;
	const adjust = trim[key];
	sound.Volume *= gain * (adjust?.[1] ?? 1);
	sound.TimePosition = adjust?.[0] ?? 0;
	sound.PlaybackSpeed = pitch;
	sound.Parent = audio;
	sound.Play();
	task.delay(duration, () => {
		if (sound.Parent) tween.Create(sound, new TweenInfo(0.11), { Volume: 0 }).Play();
	});
	debris.AddItem(sound, duration + 0.15);
}

type Cue = [number, string, number, number, number];
// Offset from cast, sample, gain, playback speed and audible duration.
// Timings account for the trimmed attack of each source, not just its file start.
const ultimateScore: Record<LordWeapon, Cue[]> = {
	sword: [
		[0, "swing_glaive", 0.78, 1.16, 0.31],
		[ULT_OPENING, "hit_sword", 0.66, 1.24, 0.21],
		[ULT_SWORD_DELAY-0.15, "zhaoyun_lunge", 0.47, 0.94, 0.28],
		[ULT_SWORD_DELAY, "zhenji_pulse", 0.83, 0.81, 0.59],
		[ULT_SWORD_DELAY, "heavy", 0.72, 0.76, 0.48],
	],
	spear: [
		[0, "zhangfei_roar", 0.55, 0.87, 0.54],
		[ULT_SPEAR_WINDUP-0.12, "zhenji_ice", 0.21, 1.28, 0.31],
	],
	fan: [
		[0, "daqiao_summon", 0.74, 0.8, 0.6],
		[0.21, "xiaoqiao_gust", 0.56, 1.23, 0.35],
		[ULT_FAN_BURST-0.17, "caocao_wave", 0.91, 0.88, 0.6],
		[ULT_FAN_BURST, "heavy", 0.49, 1.16, 0.25],
		[ULT_FAN_BURST, "zhugeliang_hit", 0.77, 1.19, 0.82],
	],
};
for (const i of [1,3,5]) {
	const at = ULT_SPEAR_WINDUP + ULTIMATES.spear.length*i/5/ULT_SPEAR_SPEED;
	ultimateScore.spear.push([at, i === 3 ? "hit_sword" : "armor", 0.67, 1.35-i*0.11, 0.24]);
	if (i === 5) ultimateScore.spear.push([at, "heavy", 0.95, 0.68, 0.62]);
}

export function playUltimateScore(kind: LordWeapon) {
	for (const [at, key, gain, pitch, duration] of ultimateScore[kind]) {
		const strike = () => note(key, gain, pitch, duration, "Ultimate_" + kind);
		if (at > 0) task.delay(at, strike);
		else strike();
	}
}

// One impact mix per cluster of enemies. Individual targets still get their own sparks.
let lastImpact = -1;
function mix(item: Arm, hit: boolean) {
	const now = os.clock();
	if (hit && now - lastImpact < 0.105) return;
	if (hit) lastImpact = now;
	const t = item.tier;
	const bank = layers[item.kind];
	const cues = hit ? bank.hit : bank.cut;
	const speed = rng.NextNumber(0.96, 1.04);
	const tag = (hit ? "Impact_" : "Swing_") + item.id;
	note(cues[0], t === 1 ? 0.75 : 0.64, speed * [1.05, 1.19, 0.94, 0.87][t - 1], 0.27, tag);
	if (t >= 2) note(cues[t - 1], 0.54, speed * (t === 2 ? 1.22 : 0.93), t === 4 ? 0.55 : 0.34, tag);
	if (t >= 3) {
		if (hit) note("heavy", t === 4 ? 0.5 : 0.34, speed * (t === 4 ? 0.78 : 0.95), 0.32, tag);
		else if (t === 4) note(bank.cut[2], 0.39, speed * 0.77, 0.44, tag);
	}
}

export function armReady(item: Arm, part: BasePart) {
	const bank = layers[item.kind];
	for (const [, key] of ultimateScore[item.kind]) soundTemplate(key);
	// Prime only this weapon's samples. Never attach a loop to a shop preview or another player.
	for (const key of [bank.cut[0], bank.hit[0], bank.cut[item.tier - 1], bank.hit[item.tier - 1]]) soundTemplate(key);
	if (item.tier >= 3) soundTemplate("heavy");
	if (item.tier !== 4) return;
	soundTemplate(bank.cut[2]);
	const idle = soundTemplate(bank.idle)?.Clone();
	if (!idle) return;
	idle.Name = "ArmIdle";
	idle.Volume = item.kind === "sword" ? 0.022 : 0.038;
	idle.Looped = true;
	idle.PlaybackSpeed = 0.65;
	idle.RollOffMinDistance = 8;
	idle.RollOffMaxDistance = 26;
	idle.Parent = part;
	idle.Play();
}

export function armSwing(model: Model, special: boolean) {
	const item = armById(model.GetAttribute("FieldWeapon"));
	if (!item) return;
	if (!special && localPlayer.Character === model) mix(item, false);
	// Basic swords and spears have a travelling wave. Keep the wide trail off the character.
	if (item.tier !== 4 || item.kind === "spear" || (item.kind === "sword" && !special)) return;
	const held = model.FindFirstChild("Weapon");
	if (!held) return;
	for (const fx of held.GetDescendants()) {
		if (fx.IsA("ParticleEmitter") && fx.Name === "ArmBurst") fx.Emit(special ? 14 : 7);
		if (fx.IsA("Trail") && fx.Name === "ArmTrail") {
			fx.Enabled = true;
			task.delay(special ? 0.85 : 0.31, () => {
				if (fx.Parent) fx.Enabled = false;
			});
		}
	}
}

let lastFrame = -1;
let bursts = 0;
export function armImpact(id: string | undefined, point: Vector3, special = false) {
	const item = armById(id);
	if (!item) return;
	if (!special) mix(item, true);
	if (item.tier !== 4) return;
	const now = os.clock();
	if (now - lastFrame > 0.09) {
		lastFrame = now;
		bursts = 0;
	}
	bursts++;
	if (bursts > 5) return;
	const kind = item.kind;
	const color = palette[kind];
	const flash = new Instance("Part");
	flash.Name = "ArmImpact_" + kind;
	flash.Anchored = true;
	flash.CanCollide = flash.CanTouch = flash.CanQuery = flash.CastShadow = false;
	flash.Transparency = 1;
	flash.Size = Vector3.one.mul(0.1);
	flash.Position = point;
	flash.Parent = game.Workspace;
	debris.AddItem(flash, 0.65);
	const sparks = new Instance("ParticleEmitter");
	sparks.Rate = 0;
	sparks.Texture = kind === "spear" ? "rbxasset://textures/particles/sparkles_main.dds" : "rbxasset://textures/particles/fire_main.dds";
	sparks.Color = new ColorSequence(Color3.fromRGB(255, 240, 186), color);
	sparks.LightEmission = 0.8;
	sparks.Size = new NumberSequence(0.95, 0);
	sparks.Transparency = new NumberSequence(0.05, 1);
	sparks.Lifetime = new NumberRange(0.23, 0.47);
	sparks.Speed = new NumberRange(5, 12);
	sparks.SpreadAngle = new Vector2(180, 180);
	sparks.Drag = 3;
	sparks.Parent = flash;
	sparks.Emit(16);

	// Orient the burst toward the camera so even a side hit reads clearly.
	const view = game.Workspace.CurrentCamera?.CFrame ?? CFrame.identity;
	const plane = new CFrame(point).mul(view.Rotation).mul(new CFrame(0, 0, 1.65));
	flash.Position = plane.Position;
	const count = kind === "fan" ? 7 : kind === "sword" ? 2 : 5;
	for (let i = 0; i < count; i++) {
		const angle = kind === "fan" ? (i - 3) * 23 : kind === "sword" ? (i === 0 ? 51 : -51) : i * 72 + rng.NextNumber(-14, 14);
		const axis = plane.mul(CFrame.Angles(0, 0, math.rad(angle)));
		const segments = kind === "spear" ? 3 : 1;
		let start = new Instance("Attachment");
		start.Position = axis.UpVector.mul(kind === "sword" ? -2.15 : kind === "fan" ? 0.44 : 0);
		start.Parent = flash;
		for (let j = 1; j <= segments; j++) {
			const offset = segments > 1 ? (j % 2 === 0 ? -0.27 : 0.27) : 0;
			const finish = new Instance("Attachment");
			finish.Position = axis.VectorToWorldSpace(new Vector3(offset, 2.35 * j / segments, 0));
			finish.Parent = flash;
			const ray = new Instance("Beam");
			ray.Attachment0 = start;
			ray.Attachment1 = finish;
			ray.FaceCamera = true;
			ray.Width0 = kind === "fan" ? 0.32 : kind === "sword" ? 0.29 : 0.13;
			ray.Width1 = j === segments ? 0.018 : 0.11;
			ray.Color = new ColorSequence(color, Color3.fromRGB(255, 241, 208));
			ray.LightEmission = 0.68;
			ray.LightInfluence = 0;
			ray.Transparency = new NumberSequence(0.06);
			ray.Parent = flash;
			const life = new TweenInfo(kind === "fan" ? 0.39 : 0.25, Enum.EasingStyle.Sine, Enum.EasingDirection.In);
			tween.Create(ray, life, { Width0: 0, Width1: 0 }).Play();
			if (kind === "fan") {
				for (const tip of [start, finish]) tween.Create(tip, life, { Position: tip.Position.add(axis.UpVector.mul(1.6)) }).Play();
			}
			start = finish;
		}
	}
}
