import { fanStyle, fanElement, FanStyle } from "./swordFanElement";
import { groundWake } from "./swordFanGround";
import { fanMaterial, setFanTexture } from "./swordFanTexture";
// 00GameDevs Energy Sword Wave 扇形參考，授權見 docs/THIRD-PARTY.md。
import { BUDDY_SWING } from "shared/companionCombat";
import { SWORD_FAN, SWORD_WAVE, fanDistance } from "shared/swordFan";
import { playBossTransformCharge, playHeavyImpactSound } from "./combatSfx";

const world = game.GetService("Workspace");
const run = game.GetService("RunService");
function node(part: Part, pos: Vector3) {
	const a = new Instance("Attachment");
	a.Position = pos;
	a.Parent = part;
	return a;
}

function wave(base: CFrame, style: FanStyle) {
	const part = new Instance("Part");
	part.Name = "SwordCrescent";
	part.Size = Vector3.one.mul(0.1);
	part.Transparency = 1;
	part.Anchored = true;
	part.CanCollide = part.CanTouch = part.CanQuery = false;
	part.CFrame = base;
	const light = new Instance("PointLight");
	light.Color = style.light;
	light.Range = 7;
	light.Brightness = 3;
	light.Parent = part;
	const material = fanMaterial(part, base, style);
	const element = fanElement(part, style);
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
		t.Color = y === -2.65 ? new ColorSequence(style.light, style.metal?.shadow ?? (style.thunder ? Color3.fromRGB(3, 18, 63) : Color3.fromRGB(26, 4, 41))) : new ColorSequence(Color3.fromRGB(255, 255, 255), style.light);
		t.Transparency = new NumberSequence(0.07, 1);
		t.Parent = part;
	}
	part.Parent = world;
	const beams = part.GetChildren().filter((v): v is Beam => v.IsA("Beam")).map((beam) => {
		const points = beam.Transparency.Keypoints;
		return { beam, brightness: beam.Brightness, alpha: points[0].Value, tail: points[1].Value };
	});
	return { part, base, light, beams, element, ...material };
}

export function showSwordFan(model: Model, origin: CFrame, contact = BUDDY_SWING.contact) {
	const dist = world.CurrentCamera!.CFrame.Position.sub(origin.Position).Magnitude;
	if (dist > 120) return;
	const style = fanStyle(model);
	// 異變會拉高根部，從起手時的支撐腳對齊地面，不改伺服器命中線。
	let visualOrigin = origin;
	if (style.demon || style.thunder || style.metal) {
		const left = model.FindFirstChild("LeftFoot");
		const right = model.FindFirstChild("RightFoot");
		if (left?.IsA("BasePart") && right?.IsA("BasePart")) {
			const floor = math.min(left.Position.Y - left.Size.Y / 2, right.Position.Y - right.Size.Y / 2);
			visualOrigin = origin.add(Vector3.yAxis.mul(floor + 2.77 - origin.Position.Y));
		}
	}
	const glow = new Instance("Highlight");
	glow.FillColor = style.light;
	glow.OutlineColor = style.metal?.edge ?? Color3.fromRGB(96, 230, 255);
	glow.FillTransparency = 0.55;
	glow.DepthMode = Enum.HighlightDepthMode.Occluded;
	glow.Adornee = model;
	glow.Parent = model;
	playBossTransformCharge(dist);
	task.delay(contact, () => {
		glow.Destroy();
		if (!model.Parent) return;
		playHeavyImpactSound(dist, 1.2);
		const waves = SWORD_FAN.lanes.map((deg) => wave(visualOrigin.mul(CFrame.Angles(0, math.rad(deg), 0)), style));
		const wake = groundWake(visualOrigin, waves.map((w) => w.base), style);
		fly(waves, SWORD_FAN, wake);
	});
}

export function showSwordWave(base: CFrame, full: boolean) {
	if (world.CurrentCamera!.CFrame.Position.sub(base.Position).Magnitude > 120) return;
	const rgb = Color3.fromRGB;
	const scale = full ? 1.28 : 1.16;
	const light = full ? rgb(255, 189, 55) : rgb(65, 219, 255);
	const metal = {
		light, scale, edge: full ? rgb(255, 255, 204) : rgb(223, 255, 255),
		inner: full ? rgb(255, 226, 85) : rgb(47, 247, 255),
		outer: full ? rgb(255, 76, 15) : rgb(37, 73, 255),
		shadow: full ? rgb(96, 16, 54) : rgb(20, 17, 113),
	};
	fly([wave(base, { metal, light, scale, demon: false, thunder: false })], SWORD_WAVE);
}

function fly(waves: ReturnType<typeof wave>[], profile: { range: number; flight: number }, wake?: ReturnType<typeof groundWake>) {
	let age = 0;
	let bladesGone = false;
	let lastFrame = -1;
	const conn = run.RenderStepped.Connect((dt) => {
		age += dt;
		const distance = fanDistance(age, profile);
		if (wake?.(age, distance)) conn.Disconnect();
		if (bladesGone) return;
		const fade = math.clamp((age - profile.flight) / 0.16, 0, 1);
		const frame = math.floor(age * 24) % 4;
		for (const w of waves) {
			if (frame !== lastFrame) setFanTexture(w.blade, w.blades[frame]);
			w.stars.forEach((star, i) => {
				star.ImageTransparency = math.max(fade, i === 0 ? 0 : 0.36 + 0.35 * math.sin(i * 71 + age * 21));
			});
			w.part.CFrame = w.base.mul(new CFrame(0, 0, -distance));
			w.element?.(age, fade > 0);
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
			if (!wake) conn.Disconnect();
			bladesGone = true;
			for (const w of waves) w.part.Destroy();
		}
	});
}
