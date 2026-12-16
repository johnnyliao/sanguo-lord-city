/**
 * Gale pauldron tigers: the lower jaw (MeshPart child "jaw" of each shoulder template) swings on a hinge. They breathe with a
 * half-closed mouth, growl every few seconds, and roar (wide open, wind blast, ring, shake) on demand.
 * Shoulder local axes: snout toward -X, up +Y. Template attributes on the jaw, fractions of the shoulder Size: JawOffset, JawSize, JawHinge.
 */
import { DASH, GOLD_COLOR, point, seq, SWIRL, WIND_COLOR, windEmitter, WISP } from "./galeWind";

const CLOSED = -9;
const BREATH = 2.5;
const GROWL_OPEN = 12;
const ROAR_OPEN = 30;
const GROWL_SECONDS = 0.9;
const ROAR_SECONDS = 1.3;

export interface TigerHead {
	frame(dt: number): void;
	roar(strength: number): void;
	destroy(): void;
}

function vec(source: Instance, name: string): Vector3 {
	const value = source.GetAttribute(name);
	return typeIs(value, "Vector3") ? value : Vector3.zero;
}

export function createTigerHead(shoulder: BasePart, phase: number): TigerHead {
	const size = shoulder.Size;
	const u = size.X;
	const owned: Instance[] = [];
	const found = shoulder.FindFirstChild("jaw");
	const jaw = found?.IsA("BasePart") ? found : undefined;
	const hinge = jaw !== undefined ? vec(jaw, "JawHinge").mul(size) : Vector3.zero;
	const offset = jaw !== undefined ? vec(jaw, "JawOffset").mul(size) : Vector3.zero;
	let weld: Weld | undefined;
	if (jaw !== undefined) {
		jaw.Size = vec(jaw, "JawSize").mul(size);
		jaw.Anchored = false;
		jaw.CanCollide = false;
		jaw.CanQuery = false;
		jaw.CanTouch = false;
		jaw.Massless = true;
		weld = new Instance("Weld");
		weld.Part0 = shoulder;
		weld.Part1 = jaw;
		weld.C1 = new CFrame(hinge.sub(offset));
		weld.C0 = new CFrame(hinge);
		weld.Parent = jaw;
		owned.push(weld);
	}
	// The pauldron's own weld is nudged while roaring (recoil and shake).
	const mount = shoulder.FindFirstChildWhichIsA("Weld");
	const mountBase = mount?.C0;

	// Mouth: +Y of the attachment (the emitters' Top) points out of the snout.
	const mouth = point(shoulder, CFrame.fromMatrix(new Vector3(-0.36, -0.2, 0).mul(size), new Vector3(0, 1, 0), new Vector3(-1, 0, 0)));
	owned.push(mouth);
	const glow = new Instance("PointLight");
	glow.Color = Color3.fromRGB(70, 255, 150);
	glow.Range = 2.5 * u;
	glow.Brightness = 0;
	glow.Shadows = false;
	glow.Parent = mouth;

	const breath = windEmitter(mouth, "GaleTigerBreath", WISP, WIND_COLOR, 0, 0.45);
	breath.Size = seq([0, 0.15 * u], [1, 1.3 * u]);
	breath.Transparency = seq([0, 0.6], [0.15, 0.05], [1, 1]);
	breath.Lifetime = new NumberRange(0.35, 0.7);
	breath.Speed = new NumberRange(3 * u, 6 * u);
	breath.SpreadAngle = new Vector2(16, 16);
	breath.RotSpeed = new NumberRange(-120, 120);
	breath.Drag = 2.5;
	breath.Brightness = 2;

	const jet = windEmitter(mouth, "GaleTigerJet", DASH, WIND_COLOR, 0, 0.7);
	jet.Orientation = Enum.ParticleOrientation.VelocityParallel;
	jet.Rotation = new NumberRange(90, 90);
	jet.Size = seq([0, 0.5 * u], [1, 1.9 * u]);
	jet.Transparency = seq([0, 0.4], [0.3, 0.1], [1, 1]);
	jet.Lifetime = new NumberRange(0.22, 0.4);
	jet.Speed = new NumberRange(7 * u, 11 * u);
	jet.SpreadAngle = new Vector2(14, 14);
	jet.Drag = 2;
	jet.Brightness = 2;

	// Roar rings: swirl discs facing out of the mouth, growing as they fly off.
	const ring = windEmitter(mouth, "GaleRoarRing", SWIRL, WIND_COLOR, 0, 0.7);
	ring.Orientation = Enum.ParticleOrientation.VelocityPerpendicular;
	ring.Size = seq([0, 0.3 * u], [1, 3.2 * u]);
	ring.Transparency = seq([0, 0.1], [0.5, 0.45], [1, 1]);
	ring.Lifetime = new NumberRange(0.5, 0.5);
	ring.Speed = new NumberRange(4.5 * u, 4.5 * u);
	ring.SpreadAngle = Vector2.zero;
	ring.RotSpeed = new NumberRange(360, 360);

	const sparks = windEmitter(mouth, "GaleRoarGold", "rbxassetid://73499325856149", GOLD_COLOR, 0, 1);
	sparks.Size = seq([0, 0.12 * u], [1, 0]);
	sparks.Lifetime = new NumberRange(0.4, 0.8);
	sparks.Speed = new NumberRange(4 * u, 8 * u);
	sparks.SpreadAngle = new Vector2(28, 28);
	sparks.Drag = 3;

	let time = phase;
	let idle = 2 + phase * 1.7;
	let age = math.huge;
	let strength = 0;
	let nextRing = 0;
	let open = CLOSED;
	let speed = 0;

	function roar(power: number): void {
		if (age < (strength >= 1 ? ROAR_SECONDS : GROWL_SECONDS) && power < strength) return;
		age = 0;
		strength = power;
		nextRing = 0.12;
		idle = 3.5 + math.random() * 2.5;
	}

	return {
		frame(dt) {
			time += dt;
			age += dt;
			idle -= dt;
			if (idle <= 0) roar(0.4);
			const seconds = strength >= 1 ? ROAR_SECONDS : GROWL_SECONDS;
			const u01 = age / seconds;
			const active = u01 < 1;
			// Envelope: fast open, hold with a throat tremble, ease shut.
			const env = active ? math.clamp(u01 / 0.12, 0, 1) * math.clamp((1 - u01) / 0.3, 0, 1) : 0;
			// 0.4 = idle growl; toward 1 the mouth opens as wide as a roar, without the roar's wind blast.
			const peak = GROWL_OPEN + (ROAR_OPEN - GROWL_OPEN) * math.clamp((strength - 0.4) / 0.6, 0, 1);
			const tremble = env * (strength >= 1 ? 3.5 : 1.2) * math.sin(time * 46);
			const target = CLOSED + BREATH * (0.5 + 0.5 * math.sin(time * 1.9)) + env * (peak - CLOSED) + tremble;
			// Damped spring toward the target: the jaw snaps open with a little overshoot. Sub-stepped so a slow frame stays stable.
			const step = math.min(dt, 0.1) / 4;
			for (let i = 0; i < 4; i++) {
				speed += ((target - open) * 420 - speed * 26) * step;
				open += speed * step;
			}
			if (weld !== undefined) weld.C0 = new CFrame(hinge).mul(CFrame.Angles(0, 0, math.rad(open)));
			if (mount !== undefined && mountBase !== undefined) {
				const kick = strength >= 1 ? env : 0;
				mount.C0 = mountBase.mul(CFrame.Angles(0, kick * 0.02 * math.sin(time * 61), kick * -0.13 + kick * 0.02 * math.sin(time * 53)));
			}
			breath.Rate = active ? (strength >= 1 ? 40 : 12) * env : 0;
			jet.Rate = active && strength >= 1 ? 45 * env : 0;
			glow.Brightness = env * 3 * strength;
			if (active && strength >= 1 && age >= nextRing && u01 < 0.65) {
				ring.Emit(1);
				sparks.Emit(5);
				nextRing = age + 0.16;
			}
		},
		roar(power) {
			roar(power);
		},
		destroy() {
			for (const item of owned) item.Destroy();
		},
	};
}
