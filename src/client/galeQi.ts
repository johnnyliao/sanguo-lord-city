/** The fan's qi shot (小氣功): a spinning wind ball with a crescent bow wave, spiral tails and feathers, and its impact burst. */
import { BLADE, carrierPart, DASH, featherEmitter, GOLD_COLOR, groundSwirl, point, seq, shapeArc, SWIRL, WIND_COLOR, windArc, windEmitter, WISP } from "./galeWind";
import { GLOW_DOT } from "./lightningPreviewFx";

const JADE = Color3.fromRGB(110, 255, 170);

export interface QiBall {
	/** Places the ball at `pos` flying along `dir` (unit). */
	step(dt: number, pos: Vector3, dir: Vector3): void;
	/** Ends the shot; its tails fade out. */
	destroy(): void;
}

/** Flash, light and wind thrown along `dir` as the shot leaves the fan. `s` = ball radius in studs. */
export function qiMuzzle(parent: Instance, pos: Vector3, dir: Vector3, s: number): void {
	const host = carrierPart(parent, "GaleQiMuzzle");
	host.CFrame = CFrame.lookAt(pos, pos.add(dir));
	const mouth = point(host, CFrame.Angles(-math.pi / 2, 0, 0)); // +Y (Top) along the shot
	const ring = windEmitter(mouth, "Ring", SWIRL, WIND_COLOR, 0, 0.8);
	ring.Orientation = Enum.ParticleOrientation.VelocityPerpendicular;
	ring.Speed = new NumberRange(3 * s, 3 * s);
	ring.SpreadAngle = Vector2.zero;
	ring.Size = seq([0, s], [1, 2.8 * s]);
	ring.Transparency = seq([0, 0], [1, 1]);
	ring.Lifetime = new NumberRange(0.22, 0.22);
	ring.RotSpeed = new NumberRange(700, 700);
	const dash = windEmitter(mouth, "Dash", DASH, WIND_COLOR, 0, 0.7);
	dash.Orientation = Enum.ParticleOrientation.VelocityParallel;
	dash.Rotation = new NumberRange(90, 90);
	dash.Speed = new NumberRange(12 * s, 22 * s);
	dash.SpreadAngle = new Vector2(22, 22);
	dash.Size = seq([0, 1.6 * s], [1, 0.4 * s]);
	dash.Lifetime = new NumberRange(0.12, 0.25);
	ring.Emit(1);
	dash.Emit(5);
	task.delay(0.6, () => host.Destroy());
}

export function createQiBall(parent: Instance, s: number): QiBall {
	const host = carrierPart(parent, "GaleQiBall");
	const core = new Instance("Part");
	core.Name = "GaleQiCore";
	core.Shape = Enum.PartType.Ball;
	core.Size = Vector3.one.mul(0.42 * s);
	core.Color = Color3.fromRGB(80, 245, 145);
	core.Material = Enum.Material.Neon;
	core.Anchored = true;
	core.CanCollide = false;
	core.CanQuery = false;
	core.CanTouch = false;
	core.CastShadow = false;
	core.Parent = host;
	const light = new Instance("PointLight");
	light.Color = JADE;
	light.Range = 7 * s;
	light.Brightness = 2.5;
	light.Shadows = false;
	light.Parent = core;

	const glow = windEmitter(host, "Glow", GLOW_DOT, new ColorSequence(JADE), 24, 1);
	glow.LockedToPart = true;
	glow.Speed = new NumberRange(0, 0);
	glow.Lifetime = new NumberRange(0.16, 0.16);
	glow.Size = seq([0, 3.4 * s], [1, 2.6 * s]);
	glow.Transparency = seq([0, 0.5], [1, 0.8]);
	const swirl = windEmitter(host, "Swirl", SWIRL, WIND_COLOR, 18, 0.8);
	swirl.LockedToPart = true;
	swirl.Speed = new NumberRange(0, 0);
	swirl.Lifetime = new NumberRange(0.22, 0.22);
	swirl.RotSpeed = new NumberRange(800, 800);
	swirl.Size = seq([0, 2.2 * s], [1, 3 * s]);
	swirl.Transparency = seq([0, 0.6], [0.3, 0.1], [1, 1]);
	swirl.Brightness = 2;
	const wake = windEmitter(host, "Wake", DASH, WIND_COLOR, 45, 0.6);
	wake.EmissionDirection = Enum.NormalId.Back;
	wake.Orientation = Enum.ParticleOrientation.VelocityParallel;
	wake.Rotation = new NumberRange(90, 90);
	wake.Speed = new NumberRange(4 * s, 9 * s);
	wake.SpreadAngle = new Vector2(14, 14);
	wake.Size = seq([0, 1.4 * s], [1, 0.5 * s]);
	wake.Transparency = seq([0, 0.2], [1, 1]);
	wake.Lifetime = new NumberRange(0.15, 0.3);
	const feathers = featherEmitter(host, 16, s);

	// Bow wave: a crescent sprite in front of the ball (the texture bulges toward Attachment0).
	const bow = new Instance("Beam");
	bow.Attachment0 = point(host, new CFrame(0, 0, -1.5 * s));
	bow.Attachment1 = point(host, new CFrame(0, 0, 1.7 * s));
	bow.Texture = BLADE;
	bow.TextureMode = Enum.TextureMode.Stretch;
	bow.TextureLength = 1;
	bow.TextureSpeed = 0;
	bow.Color = WIND_COLOR;
	bow.LightEmission = 0.8;
	bow.LightInfluence = 0;
	bow.Brightness = 2;
	bow.FaceCamera = true;
	bow.Segments = 1;
	bow.Width0 = 3.2 * s;
	bow.Width1 = 3.2 * s;
	bow.Parent = host;

	// Two rings spinning round the flight axis, and spiral tails from their rims.
	const spinner = carrierPart(parent, "GaleQiSpinner");
	for (let i = 0; i < 2; i++) shapeArc(windArc(spinner, i * math.pi, math.rad(130), i === 0 ? WIND_COLOR : GOLD_COLOR), 1.15 * s, 0.5 * s, 0.6 * s);
	for (let i = 0; i < 3; i++) {
		const turn = CFrame.Angles(0, (i * 2 * math.pi) / 3, 0);
		const trail = new Instance("Trail");
		trail.Attachment0 = point(spinner, turn.mul(new CFrame(0.75 * s, 0, 0)));
		trail.Attachment1 = point(spinner, turn.mul(new CFrame(1.05 * s, 0, 0)));
		trail.Color = i === 0 ? GOLD_COLOR : WIND_COLOR;
		trail.Transparency = seq([0, 0.1], [1, 1]);
		trail.WidthScale = seq([0, 1], [1, 0.1]);
		trail.Lifetime = 0.28;
		trail.LightEmission = 0.7;
		trail.LightInfluence = 0;
		trail.FaceCamera = true;
		trail.Parent = spinner;
	}

	let angle = 0;
	let dead = false;
	return {
		step(dt, pos, dir) {
			if (dead) return;
			angle += dt * 24;
			const look = CFrame.lookAt(pos, pos.add(dir));
			host.CFrame = look;
			core.CFrame = look;
			spinner.CFrame = look.mul(CFrame.Angles(-math.pi / 2, 0, 0)).mul(CFrame.Angles(0, angle, 0));
		},
		destroy() {
			if (dead) return;
			dead = true;
			core.Destroy();
			bow.Destroy();
			for (const d of host.GetDescendants()) if (d.IsA("ParticleEmitter")) d.Enabled = false;
			for (const d of spinner.GetDescendants()) if (d.IsA("Beam")) d.Enabled = false;
			task.delay(1.2, () => {
				host.Destroy();
				spinner.Destroy();
			});
		},
	};
}

/** The shot lands on one enemy: white-green flash, shock rings along the flight, a cross of wind cuts, radial streaks, gold sparks, feathers, ground swirl. */
export function qiImpact(parent: Instance, pos: Vector3, dir: Vector3, s: number, groundY?: number): void {
	const host = carrierPart(parent, "GaleQiImpact");
	host.CFrame = CFrame.lookAt(pos, pos.add(dir));
	const mouth = point(host, CFrame.Angles(-math.pi / 2, 0, 0));
	const light = new Instance("PointLight");
	light.Color = JADE;
	light.Range = 12 * s;
	light.Brightness = 6;
	light.Shadows = false;
	light.Parent = host;
	game.GetService("TweenService").Create(light, new TweenInfo(0.25), { Brightness: 0 }).Play();

	const flash = windEmitter(host, "Flash", SWIRL, new ColorSequence(Color3.fromRGB(120, 255, 170)), 0, 0.6);
	flash.Speed = new NumberRange(0, 0);
	flash.Lifetime = new NumberRange(0.16, 0.16);
	flash.Size = seq([0, 1.4 * s], [0.4, 3 * s], [1, 3.6 * s]);
	flash.Transparency = seq([0, 0.1], [1, 1]);
	const ring = windEmitter(mouth, "Ring", SWIRL, WIND_COLOR, 0, 0.9);
	ring.Orientation = Enum.ParticleOrientation.VelocityPerpendicular;
	ring.Speed = new NumberRange(1.5 * s, 7 * s);
	ring.SpreadAngle = Vector2.zero;
	ring.Size = seq([0, 1.2 * s], [0.3, 4 * s], [1, 5 * s]);
	ring.Transparency = seq([0, 0], [0.4, 0.35], [1, 1]);
	ring.Lifetime = new NumberRange(0.35, 0.35);
	ring.RotSpeed = new NumberRange(500, 500);
	ring.Brightness = 1.3;
	const streaks = windEmitter(mouth, "Streak", DASH, WIND_COLOR, 0, 0.4);
	streaks.Orientation = Enum.ParticleOrientation.VelocityParallel;
	streaks.Rotation = new NumberRange(90, 90);
	streaks.Speed = new NumberRange(14 * s, 26 * s);
	streaks.SpreadAngle = new Vector2(75, 75);
	streaks.Drag = 5;
	streaks.Size = seq([0, 2.2 * s], [1, 0.3 * s]);
	streaks.Lifetime = new NumberRange(0.2, 0.38);
	const sparks = windEmitter(mouth, "Gold", GLOW_DOT, GOLD_COLOR, 0, 1);
	sparks.Speed = new NumberRange(8 * s, 18 * s);
	sparks.SpreadAngle = new Vector2(60, 60);
	sparks.Drag = 3;
	sparks.Acceleration = new Vector3(0, -14, 0);
	sparks.Size = seq([0, 0.28 * s], [1, 0]);
	sparks.Lifetime = new NumberRange(0.35, 0.7);
	const puff = windEmitter(mouth, "Puff", WISP, WIND_COLOR, 0, 0.35);
	puff.Speed = new NumberRange(2 * s, 6 * s);
	puff.SpreadAngle = new Vector2(70, 70);
	puff.Drag = 4;
	puff.Size = seq([0, 1.2 * s], [1, 3.6 * s]);
	puff.Transparency = seq([0, 0.25], [1, 1]);
	puff.Lifetime = new NumberRange(0.4, 0.7);
	puff.RotSpeed = new NumberRange(-200, 200);
	const feathers = featherEmitter(mouth, 0, s);
	feathers.Speed = new NumberRange(5 * s, 11 * s);
	feathers.Drag = 3;

	// Drawn in front of the ground, so no sprite is sliced flat by it.
	for (const e of [flash, streaks, puff, sparks]) e.ZOffset = 2.5 * s;
	flash.Emit(1);
	ring.Emit(3);
	streaks.Emit(10);
	sparks.Emit(16);
	puff.Emit(8);
	feathers.Emit(12);
	if (groundY !== undefined) {
		const floor = carrierPart(parent, "GaleQiFloor");
		floor.CFrame = new CFrame(pos.X, groundY + 0.15, pos.Z);
		groundSwirl(point(floor), 0, seq([0, 2 * s], [1, 8 * s]), 0.45, -500).Emit(1);
		task.delay(1, () => floor.Destroy());
	}
	task.delay(2.2, () => host.Destroy());
}
