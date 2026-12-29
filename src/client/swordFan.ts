import { groundWake } from "./swordFanGround";
﻿import { fanMaterial } from "./swordFanTexture";
// 00GameDevs Energy Sword Wave 扇形參考，授權見 docs/THIRD-PARTY.md。
import { BUDDY_SWING } from "shared/companionCombat";
import { SWORD_FAN, fanDistance } from "shared/swordFan";
import { playBossTransformCharge, playHeavyImpactSound } from "./combatSfx";

const world = game.GetService("Workspace");
const run = game.GetService("RunService");
const violet = Color3.fromRGB(160, 64, 255);
function node(part: Part, pos: Vector3) {
	const a = new Instance("Attachment");
	a.Position = pos;
	a.Parent = part;
	return a;
}

function wave(base: CFrame) {
	const part = new Instance("Part");
	part.Name = "SwordCrescent";
	part.Size = Vector3.one.mul(0.1);
	part.Transparency = 1;
	part.Anchored = true;
	part.CanCollide = part.CanTouch = part.CanQuery = false;
	part.CFrame = base;
	const light = new Instance("PointLight");
	light.Color = violet;
	light.Range = 7;
	light.Brightness = 3;
	light.Parent = part;
	const material = fanMaterial(part, base);
	for (const y of [-2.65, -2.58]) {
		const a = node(part, new Vector3(0, y, 0.22));
		const t = new Instance("Trail");
		const width = y === -2.65 ? 0.85 : 0.16;
		a.Position = a.Position.sub(Vector3.xAxis.mul(width / 2));
		t.Attachment0 = a;
		t.Attachment1 = node(part, a.Position.add(Vector3.xAxis.mul(width)));
		t.FaceCamera = false;

		t.Lifetime = y === -2.65 ? 0.42 : 0.32;
		t.LightEmission = y === -2.65 ? 0 : 1;
		t.Color = y === -2.65 ? new ColorSequence(violet, Color3.fromRGB(26, 4, 41)) : new ColorSequence(Color3.fromRGB(255, 255, 255), violet);
		t.Transparency = new NumberSequence(0.07, 1);
		t.Parent = part;
	}
	part.Parent = world;
	const beams = part.GetChildren().filter((v): v is Beam => v.IsA("Beam")).map((beam) => {
		const points = beam.Transparency.Keypoints;
		return { beam, brightness: beam.Brightness, alpha: points[0].Value, tail: points[1].Value };
	});
	return { part, base, light, beams, ...material };
}

export function showSwordFan(model: Model, origin: CFrame) {
	const dist = world.CurrentCamera!.CFrame.Position.sub(origin.Position).Magnitude;
	if (dist > 120) return;
	const glow = new Instance("Highlight");
	glow.FillColor = violet;
	glow.OutlineColor = Color3.fromRGB(96, 230, 255);
	glow.FillTransparency = 0.55;
	glow.DepthMode = Enum.HighlightDepthMode.Occluded;
	glow.Adornee = model;
	glow.Parent = model;
	playBossTransformCharge(dist);
	task.delay(BUDDY_SWING.contact, () => {
		glow.Destroy();
		if (!model.Parent) return;
		playHeavyImpactSound(dist, 1.2);
		const waves = SWORD_FAN.lanes.map((deg) => wave(origin.mul(CFrame.Angles(0, math.rad(deg), 0))));
		const wake = groundWake(origin, waves.map((w) => w.base));
		let age = 0;
		let bladesGone = false;
		let lastFrame = -1;
		const conn = run.RenderStepped.Connect((dt) => {
			age += dt;
			const distance = fanDistance(age);
			if (wake(age, distance)) conn.Disconnect();
			if (bladesGone) return;
			const fade = math.clamp((age - SWORD_FAN.flight) / 0.16, 0, 1);
			const frame = math.floor(age * 24) % 4;
			for (const w of waves) {
				if (frame !== lastFrame) w.blade.Texture = "rbxassetid://" + w.blades[frame];
				w.stars.forEach((star, i) => {
					star.ImageTransparency = math.max(fade, i === 0 ? 0 : 0.36 + 0.35 * math.sin(i * 71 + age * 21));
				});
				w.part.CFrame = w.base.mul(new CFrame(0, 0, -distance));
				if (fade > 0) {
					w.light.Brightness = 3 * (1 - fade);
					for (const { beam, brightness, alpha, tail } of w.beams) {
						beam.Brightness = brightness * (1 - fade);
						beam.Transparency = new NumberSequence(alpha + (1 - alpha) * fade, tail + (1 - tail) * fade);
					}
				}
			}
			lastFrame = frame;
			if (fade >= 1) {
				bladesGone = true;
				for (const w of waves) w.part.Destroy();
			}
		});
	});
}
