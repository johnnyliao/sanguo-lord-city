// 扇必殺「蓄力光炮」, ported from 00GameDevs "Charged Light Cannon" (MIT, docs/THIRD-PARTY.md). Textures:
// tools/make-beam-textures.mjs. Timing and reach come from shared/chargedBeam. One rig per lord, pooled: out of the DataModel when idle.
import { BEAM_CHARGE, BEAM_FADE, BEAM_HEIGHT, BEAM_HITS, BEAM_LENGTH, BEAM_LOCK, BEAM_START, BEAM_TIME, beamTickAt } from "shared/chargedBeam";
import { eastWindTornado, windColors } from "./eastWindTornado";
import { beamSound } from "./armoryFx";
import { kickCamera } from "./cameraKick";
import { ultimateLook } from "./ultimateTier";

const RunService = game.GetService("RunService");
// Tier 3 has its gold baked into the textures; the other tiers tint grey copies of them.
const GOLD_TEXTURES = {
	core: "rbxassetid://100744305418703", body: "rbxassetid://136983515031914", streak: "rbxassetid://123760981906574",
	glow: "rbxassetid://83944859385082", flare: "rbxassetid://115616508545169", ring: "rbxassetid://120399116796264",
	mote: "rbxassetid://72047648601806",
};
const GREY_TEXTURES: typeof GOLD_TEXTURES = {
	core: "rbxassetid://119587686347677", body: "rbxassetid://73959174204700", streak: "rbxassetid://110063352924711",
	glow: "rbxassetid://112958470098124", flare: "rbxassetid://126047942426803", ring: "rbxassetid://115202249648687",
	mote: "rbxassetid://82705988521659",
};

const GOLD = Color3.fromRGB(247, 199, 108);
const WARM = Color3.fromRGB(255, 232, 170);
const WHITE = Color3.fromRGB(255, 255, 248);
const DEEP = Color3.fromRGB(255, 160, 50);

/** Textures, tints and shares of one cast. */
function skinOf(tier: number, eastWind = false) {
	const look = eastWind ? { ...ultimateLook(2), ...windColors } : ultimateLook(tier);
	const baked = !eastWind && tier === 3;
	return {
		tex: baked ? GOLD_TEXTURES : GREY_TEXTURES,
		white: baked ? WHITE : look.core,
		warm: baked ? WARM : look.pale,
		gold: baked ? GOLD : look.main,
		deep: baked ? DEEP : look.deep,
		// Where the baked textures carry the colour themselves.
		body: baked ? WHITE : look.main,
		flare: baked ? WHITE : look.main,
		heart: baked ? WHITE : look.core,
		width: look.width,
		amount: look.amount,
		glow: look.glow,
	};
}
type Skin = ReturnType<typeof skinOf>;
const share = (count: number, amount: number) => math.round(count * amount);

function paint(s: Strip, texture: string, color: Color3, brightness: number) {
	s.beam.Texture = texture;
	s.beam.Color = new ColorSequence(color);
	s.beam.Brightness = brightness;
}

function tint(e: ParticleEmitter, texture: string, from: Color3, to: Color3) {
	e.Texture = texture;
	e.Color = new ColorSequence(from, to);
}

/** Outer widths of the layers, studs. */
const CORE_W = 2.8;
const BODY_W = 6.2;
const CROSS_W = 5.4;
const GLOW_W = 12;
/** Seconds the beam takes to reach its length, its width overshoot and how long that lasts; the swell of each tick. */
const SHOOT = 0.08;
const OVERSHOOT = 0.3;
const SETTLE = 0.2;
const PULSE = 0.22;
/** Smoothing of the direction, seconds. */
const TURN = 0.08;
const STRANDS = 3;
const SEGMENTS = 24;
const STRAND_RADIUS = 2.5;

function part(name: string, parent: Instance | undefined, size = new Vector3(0.2, 0.2, 0.2)): Part {
	const p = new Instance("Part");
	p.Name = name;
	p.Anchored = true;
	p.CanCollide = p.CanTouch = p.CanQuery = p.CastShadow = false;
	p.Transparency = 1;
	p.Size = size;
	p.Parent = parent;
	return p;
}

function strip(host: BasePart, facing = true) {
	const a0 = new Instance("Attachment");
	const a1 = new Instance("Attachment");
	a0.Parent = a1.Parent = host;
	const beam = new Instance("Beam");
	beam.Attachment0 = a0;
	beam.Attachment1 = a1;
	beam.TextureMode = Enum.TextureMode.Stretch;
	beam.TextureSpeed = 0;
	beam.FaceCamera = facing;
	beam.Segments = 2;
	beam.LightEmission = 1;
	beam.LightInfluence = 0;
	beam.Enabled = false;
	beam.Parent = host;
	return { a0, a1, beam, shown: -1 };
}
type Strip = ReturnType<typeof strip>;

function draw(s: Strip, from: Vector3, to: Vector3, width: number, alpha: number) {
	const on = width > 0.02 && alpha > 0.02;
	s.beam.Enabled = on;
	if (!on) return;
	s.a0.WorldPosition = from;
	s.a1.WorldPosition = to;
	s.beam.Width0 = s.beam.Width1 = width;
	// A sequence is only remade when the fade has moved.
	const step = math.floor(alpha * 20);
	if (step !== s.shown) {
		s.shown = step;
		s.beam.Transparency = new NumberSequence(1 - step / 20);
	}
}

/** A glow that always faces the camera (studs). */
function flare(host: BasePart) {
	const at = new Instance("Attachment");
	at.Parent = host;
	const gui = new Instance("BillboardGui");
	gui.Adornee = at;
	gui.LightInfluence = 0;
	gui.Brightness = 3;
	gui.Enabled = false;
	const image = new Instance("ImageLabel");
	image.Size = UDim2.fromScale(1, 1);
	image.BackgroundTransparency = 1;
	image.Parent = gui;
	gui.Parent = at;
	const draw = (pos: Vector3, size: number, alpha: number, turn = 0) => {
		gui.Enabled = size > 0.05 && alpha > 0.02;
		if (!gui.Enabled) return;
		at.WorldPosition = pos;
		gui.Size = UDim2.fromScale(size, size);
		image.ImageTransparency = 1 - math.clamp(alpha, 0, 1);
		image.Rotation = turn;
	};
	const skin = (texture: string, color: Color3) => {
		image.Image = texture;
		image.ImageColor3 = color;
	};
	return { draw, skin };
}

function emitter(parent: Instance, size: [number, number], life: [number, number], speed: [number, number]) {
	const e = new Instance("ParticleEmitter");
	e.Rate = 0;
	e.Lifetime = new NumberRange(life[0], life[1]);
	e.Speed = new NumberRange(speed[0], speed[1]);
	e.Size = new NumberSequence(size[0], size[1]);
	e.Transparency = new NumberSequence(0, 1);
	e.LightEmission = 1;
	e.LightInfluence = 0;
	e.Brightness = 3;
	e.Parent = parent;
	return e;
}

/** A burst point: sparks all round and a ring that lies across `axis`. */
function burstPoint(host: BasePart) {
	const at = new Instance("Attachment");
	at.Parent = host;
	const ringAt = new Instance("Attachment");
	ringAt.Parent = host;
	const sparks = emitter(at, [0.7, 0], [0.14, 0.32], [14, 34]);
	sparks.SpreadAngle = new Vector2(180, 180);
	sparks.Drag = 5;
	const ring = emitter(ringAt, [1, 9], [0.22, 0.22], [0.01, 0.01]);
	ring.Orientation = Enum.ParticleOrientation.VelocityPerpendicular;
	ring.EmissionDirection = Enum.NormalId.Top;
	let width = 1;
	let amount = 1;
	const fire = (pos: Vector3, axis: Vector3, size: number, count: number) => {
		at.WorldPosition = pos;
		// The ring's emission direction is the attachment's up.
		const side = math.abs(axis.Y) > 0.9 ? Vector3.xAxis : axis.Cross(Vector3.yAxis).Unit;
		ringAt.WorldCFrame = CFrame.fromMatrix(pos, side, axis);
		ring.Size = new NumberSequence(size * width * 0.15, size * width);
		ring.Emit(1);
		if (share(count, amount) > 0) sparks.Emit(share(count, amount));
	};
	const skin = (look: Skin) => {
		width = look.width;
		amount = look.amount;
		tint(sparks, look.tex.mote, look.warm, look.deep);
		tint(ring, look.tex.ring, look.warm, look.deep);
	};
	return { fire, skin };
}

/** Flecks thrown out of the Front face of `parent`: streaks along their flight. */
function flecks(parent: Instance, life: [number, number], speed: [number, number], spread: number) {
	const e = emitter(parent, [0.5, 0], life, speed);
	e.EmissionDirection = Enum.NormalId.Front;
	e.SpreadAngle = new Vector2(spread, spread);
	e.Size = new NumberSequence([new NumberSequenceKeypoint(0, 0.55, 0.3), new NumberSequenceKeypoint(1, 0)]);
	e.Orientation = Enum.ParticleOrientation.VelocityParallel;
	e.Squash = new NumberSequence(1.2);
	e.Brightness = 4;
	return e;
}

// Bursts on the enemies the server reports: a small pool shared by every beam.
let strikeHost: Part | undefined;
function strikeRig(host: BasePart) {
	const sprayAt = new Instance("Attachment");
	sprayAt.Parent = host;
	return { burst: burstPoint(host), glow: flare(host), heart: flare(host), sprayAt, spray: flecks(sprayAt, [0.14, 0.34], [35, 75], 30) };
}
const strikes: ReturnType<typeof strikeRig>[] = [];
let strikeNext = 0;
/** One tick of the beam (flying along `dir`) struck an enemy at `point`; the last one is bigger. */
export function beamStrike(point: Vector3, dir: Vector3, finisher: boolean, tier: number, eastWind = false) {
	if (!strikeHost) {
		strikeHost = part("ChargedBeamStrikes", game.Workspace);
		for (let i = 0; i < 10; i++) strikes.push(strikeRig(strikeHost));
	}
	const s = strikes[strikeNext++ % strikes.size()];
	const look = skinOf(tier, eastWind);
	s.burst.skin(look);
	s.glow.skin(look.tex.flare, look.flare);
	s.heart.skin(look.tex.mote, look.heart);
	tint(s.spray, look.tex.mote, look.white, look.gold);
	s.burst.fire(point, dir, finisher ? 30 : 14, finisher ? 48 : 16);
	s.sprayAt.WorldCFrame = CFrame.lookAt(point, point.add(dir));
	s.spray.Emit(share(finisher ? 55 : 22, look.amount));
	// The last one also throws a shock ring over the ground.
	if (finisher) s.burst.fire(point.sub(Vector3.yAxis.mul(2.6)), Vector3.yAxis, 36, 0);
	const born = os.clock();
	const life = finisher ? 0.34 : 0.14;
	let conn: RBXScriptConnection | undefined = undefined;
	conn = RunService.RenderStepped.Connect(() => {
		const t = (os.clock() - born) / life;
		s.glow.draw(point, (finisher ? 20 : 9.6) * look.width * (0.6 + 0.4 * t), (1 - t * t) * look.glow, born * 90);
		s.heart.draw(point, (finisher ? 9 : 4.5) * look.width * (1 - 0.5 * t), 1 - t * t * t);
		if (t >= 1) conn?.Disconnect();
	});
}

function makeRig() {
	const host = part("ChargedBeam", undefined);
	const core = strip(host);
	const body = strip(host);
	const cross = [strip(host, false), strip(host, false)];
	const glow = strip(host);
	// The textures flow down the beam.
	for (const [s, length, speed] of [[body, 14, 2.6], [cross[0], 11, 4], [cross[1], 17, 3]] as [Strip, number, number][]) {
		s.beam.TextureMode = Enum.TextureMode.Wrap;
		s.beam.TextureLength = length;
		s.beam.TextureSpeed = speed;
	}
	const ground = [strip(host, false), strip(host, false)];
	const strands: Strip[] = [];
	for (let i = 0; i < STRANDS * SEGMENTS; i++) strands.push(strip(host));
	// Solid rods inside the beam: they keep it round when seen along its length.
	const rod = () => {
		const p = part("Rod", host);
		p.Shape = Enum.PartType.Cylinder;
		p.Material = Enum.Material.Neon;
		return p;
	};
	const rods = [rod(), rod()];
	const orb = flare(host);
	const orbCore = flare(host);
	const muzzle = flare(host);
	const tip = flare(host);
	const pulse = flare(host);
	const burst = burstPoint(host);
	// Motes stream inward through the charge.
	const well = part("Well", host, new Vector3(7, 7, 7));
	const motes = emitter(well, [0.15, 0.6], [0.26, 0.26], [13, 13]);
	motes.Shape = Enum.ParticleEmitterShape.Sphere;
	motes.ShapeStyle = Enum.ParticleEmitterShapeStyle.Surface;
	motes.ShapeInOut = Enum.ParticleEmitterShapeInOut.Inward;
	motes.Transparency = new NumberSequence(0.4, 0);
	// Sparks thrown off the sides, along the whole length.
	const sheath = part("Sheath", host, new Vector3(3, 3, BEAM_LENGTH));
	const sparks = emitter(sheath, [0.45, 0], [0.2, 0.45], [6, 16]);
	sparks.Shape = Enum.ParticleEmitterShape.Box;
	sparks.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume;
	sparks.SpreadAngle = new Vector2(180, 180);
	sparks.Drag = 3;
	// Bright flecks racing down the beam (they start in its first 60%, so they die before the far end) and slow ones drifting off.
	const race = part("Race", host, new Vector3(2.6, 2.6, BEAM_LENGTH * 0.6));
	const stream = flecks(race, [0.2, 0.34], [40, 65], 5);
	stream.Shape = Enum.ParticleEmitterShape.Box;
	stream.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume;
	const drift = emitter(sheath, [0.35, 0], [0.6, 1.1], [1.5, 5]);
	drift.Size = new NumberSequence([new NumberSequenceKeypoint(0, 0.4, 0.25), new NumberSequenceKeypoint(1, 0)]);
	drift.Shape = Enum.ParticleEmitterShape.Box;
	drift.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume;
	drift.SpreadAngle = new Vector2(180, 180);
	// Thin wisps from the tip of the fan to the start of the beam.
	const wisps: Strip[] = [];
	for (let i = 0; i < 9; i++) wisps.push(strip(host));
	// A rig is shared between tiers: everything that differs is set here on every cast.
	const skin = (look: Skin) => {
		const { tex, width, glow: dim } = look;
		paint(core, tex.core, look.white, 6);
		paint(body, tex.body, look.body, 3);
		for (const s of cross) paint(s, tex.streak, look.warm, 4 * dim);
		paint(glow, tex.glow, look.gold, 1.6 * dim);
		paint(ground[0], tex.glow, look.deep, 1.5 * dim);
		paint(ground[1], tex.glow, look.warm, 3 * dim);
		const shown = math.floor(STRANDS * look.amount);
		strands.forEach((s, i) => paint(s, tex.core, i < SEGMENTS ? look.white : look.gold, 3 * dim));
		wisps.forEach((s, i) => paint(s, tex.core, i < 3 ? look.white : look.warm, 3 * dim));
		rods[0].Color = look.white;
		rods[1].Color = look.gold;
		for (const f of [orb, muzzle, tip, pulse]) f.skin(tex.flare, look.flare);
		orbCore.skin(tex.mote, look.heart);
		burst.skin(look);
		tint(motes, tex.mote, look.warm, look.deep);
		tint(sparks, tex.mote, look.warm, look.deep);
		tint(drift, tex.mote, look.warm, look.deep);
		tint(stream, tex.mote, look.white, look.gold);
		sheath.Size = new Vector3(3 * width, 3 * width, BEAM_LENGTH);
		race.Size = new Vector3(2.6 * width, 2.6 * width, BEAM_LENGTH * 0.6);
		return shown;
	};
	let vortex: ReturnType<typeof eastWindTornado> | undefined;
	const wind = () => vortex ??= eastWindTornado(host, GREY_TEXTURES.glow);
	return { wind, skin, race, stream, drift, wisps, host, core, body, cross, glow, ground, strands, rods, orb, orbCore, muzzle, tip, pulse, burst, well, motes, sheath, sparks, busy: false };
}
type Rig = ReturnType<typeof makeRig>;
const rigs: Rig[] = [];

const smooth = (a: number, b: number, x: number) => {
	const t = math.clamp((x - a) / (b - a), 0, 1);
	return t * t * (3 - 2 * t);
};

/** Own cast only: a FOV punch and a shake of the camera, on top of whatever the camera does. */
function cameraKicks() {
	let amp = 0;
	let at = 0;
	let applied = 0;
	const reduced = game.GetService("GuiService").ReducedMotionEnabled;
	const name = "ChargedBeamCamera";
	let done = false;
	RunService.BindToRenderStep(name, Enum.RenderPriority.Camera.Value + 2, () => {
		const camera = game.Workspace.CurrentCamera;
		if (!camera) return;
		const age = os.clock() - at;
		const k = reduced ? 0 : amp * math.max(0, 1 - age / 0.3) ** 2;
		const fov = k * 260;
		const before = camera.FieldOfView;
		const wanted = before + fov - applied;
		const clamped = math.clamp(wanted, 40, 80);
		camera.FieldOfView = clamped;
		applied += clamped - before;
		const rumble = done || reduced ? 0 : 0.0025;
		kickCamera(camera, new CFrame(0, 0, k * 22 * math.cos(age * 30))
			.mul(CFrame.Angles(k * math.cos(age * 55) * 0.7 + rumble * math.noise(age * 31, 0), rumble * math.noise(0, age * 27), 0)));
		if (done && k === 0) RunService.UnbindFromRenderStep(name);
	});
	return {
		kick(strength: number) {
			amp = strength;
			at = os.clock();
		},
		stop() {
			done = true;
		},
	};
}

/** Draws one cast, following `root`. `stop` ends it at once (an interrupt). */
export function startBeam(model: Model, root: BasePart, own: boolean, tier: number, eastWind = false): { stop(): void } {
	let rig = rigs.find((r) => !r.busy);
	if (!rig) {
		rig = makeRig();
		rigs.push(rig);
	}
	const r = rig;
	r.busy = true;
	r.host.Parent = game.Workspace;
	const look = skinOf(tier, eastWind);
	const tornado = eastWind ? r.wind() : undefined;
	if (tornado) {
		// A pooled rig may still have visible strips after an interrupted cast.
		for (const s of [r.core, r.body, r.glow, ...r.cross, ...r.strands, ...r.ground]) s.beam.Enabled = false;
		for (const rod of r.rods) rod.Transparency = 1;
	}
	const { width, amount, glow: dim } = look;
	const strandCount = r.skin(look);
	const wispCount = math.max(1, share(3, amount));
	const humanoid = model.FindFirstChildOfClass("Humanoid");
	const feet = humanoid ? humanoid.HipHeight + root.Size.Y / 2 : 3;
	const flat = () => new Vector3(root.CFrame.LookVector.X, 0, root.CFrame.LookVector.Z);
	let dir = flat().Magnitude > 0.01 ? flat().Unit : Vector3.zAxis.mul(-1);
	const camera = own ? cameraKicks() : undefined;
	const hush = beamSound();
	const began = os.clock();
	let age = 0;
	let stoppedAt: number | undefined;
	let released = false;
	let finished = false;
	let ticks = 0;
	let tickTime = -1;
	let nextEnd = 0;
	let conn: RBXScriptConnection | undefined = undefined;
	const dispose = () => {
		conn?.Disconnect();
		camera?.stop();
		tornado?.hide();
		r.motes.Rate = r.sparks.Rate = r.stream.Rate = r.drift.Rate = 0;
		r.stream.Clear();
		r.drift.Clear();
		r.motes.Clear();
		r.sparks.Clear();
		r.host.Parent = undefined;
		r.busy = false;
	};
	conn = RunService.RenderStepped.Connect((dt) => {
		age = os.clock() - began;
		if (stoppedAt === undefined && root.Parent === model) {
			const want = flat();
			if (want.Magnitude > 0.01) {
				const turned = dir.Lerp(want.Unit, 1 - math.exp(-dt / TURN));
				dir = turned.Magnitude > 0.05 ? turned.Unit : want.Unit;
			}
		}
		const origin = root.Position.add(dir.mul(BEAM_START)).add(new Vector3(0, BEAM_HEIGHT, 0));
		// The host faces down the beam, so anything reading it knows the direction.
		r.host.CFrame = CFrame.lookAt(origin, origin.add(dir));
		const side = dir.Cross(Vector3.yAxis).Unit;
		const up = Vector3.yAxis;

		// The charge: the orb swells, dims a moment before the release.
		const charge = math.clamp(age / BEAM_CHARGE, 0, 1);
		const charging = age < BEAM_CHARGE && stoppedAt === undefined;
		const dip = 1 - 0.65 * smooth(BEAM_CHARGE - 0.09, BEAM_CHARGE - 0.02, age);
		const flicker = 0.92 + 0.08 * math.sin(age * 70);
		r.orb.draw(origin, charging ? (1.2 + 4 * charge) * width * dip * flicker : 0, 0.85 * dip * dim, age * 140);
		r.orbCore.draw(origin, charging ? (0.8 + 1.6 * charge) * width * dip : 0, 1);
		r.well.CFrame = new CFrame(origin);
		r.motes.Rate = charging && age < BEAM_CHARGE - 0.12 ? 135 * amount : 0;
		if (charging && ticks === 0) {
			ticks = -1;
			r.burst.fire(origin.sub(up.mul(feet + BEAM_HEIGHT - 0.2)), up, 3, 0);
			tickTime = age;
		} else if (charging && age - tickTime > 0.13) {
			tickTime = age;
			r.burst.fire(origin.sub(up.mul(feet + BEAM_HEIGHT - 0.2)), up, 11 - 8 * charge, 0);
		}
		if (!released && age >= BEAM_CHARGE && stoppedAt === undefined) {
			released = true;
			ticks = 0;
			tickTime = -1;
			r.motes.Clear();
			r.burst.fire(origin, dir, 15, 34);
			camera?.kick(0.035 * dim);
		}
		while (stoppedAt === undefined && ticks >= 0 && ticks < BEAM_HITS && age >= beamTickAt(ticks)) {
			tickTime = age;
			ticks++;
			if (ticks === BEAM_HITS) {
				r.burst.fire(origin.add(dir.mul(BEAM_LENGTH)), dir, 20, 40);
				r.burst.fire(origin, dir, 13, 20);
				camera?.kick(0.045 * dim);
			}
		}

		const lit = released ? age - BEAM_CHARGE : -1;
		// 0..BEAM_FADE once the beam is over.
		const fade = stoppedAt !== undefined ? BEAM_FADE : math.max(0, age - BEAM_CHARGE - BEAM_TIME);
		const alive = released && fade < BEAM_FADE;
		const length = BEAM_LENGTH * smooth(0, SHOOT, lit);
		const finisher = ticks === BEAM_HITS;
		const swell = 1 + OVERSHOOT * math.max(0, 1 - lit / SETTLE)
			+ (ticks > 0 ? (finisher ? 0.45 : PULSE) * math.max(0, 1 - (age - tickTime) / 0.12) : 0)
			+ 0.025 * math.sin(age * 53);
		// The outer layers go first: the beam thins from the outside inwards.
		const wGlow = alive ? swell * (1 - smooth(0, 0.14, fade)) : 0;
		const wBody = alive ? swell * (1 - smooth(0.04, 0.27, fade)) : 0;
		const wCore = alive ? swell * (1 - smooth(0.14, BEAM_FADE, fade)) : 0;
		const to = origin.add(dir.mul(length));
		if (tornado) {
			tornado.draw(r.host.CFrame, lit, length, alive ? (1 - smooth(0, BEAM_FADE, fade)) * (finisher ? 1.25 : 1) : 0);
		} else {
			draw(r.core, origin, to, CORE_W * width * wCore, 1);
			draw(r.body, origin, to, BODY_W * width * wBody, 0.95);
			draw(r.glow, origin.sub(dir.mul(0.4)), to.add(dir.mul(2)), GLOW_W * width * wGlow, 0.6 * dim);
			for (let i = 0; i < 2; i++) {
				// Two flat layers crossed at 45 degrees: the attachment's up is the way the width lies.
				const lie = i === 0 ? side.add(up).Unit : side.sub(up).Unit;
				const s = r.cross[i];
				draw(s, origin, to, CROSS_W * width * wBody, 0.8 * dim);
				const normal = dir.Cross(lie);
				s.a0.WorldCFrame = CFrame.fromMatrix(origin, dir, lie, normal);
				s.a1.WorldCFrame = CFrame.fromMatrix(to, dir, lie, normal);
			}
			const widths = [1.1 * width * wCore, 3 * width * wBody];
			for (let i = 0; i < 2; i++) {
				const p = r.rods[i];
				const transparency = i === 0 ? 0.05 : 1 - 0.28 * dim;
				const w = widths[i];
				p.Transparency = w > 0.02 && length > 1 ? transparency : 1;
				p.Size = new Vector3(math.max(length, 0.1), w, w);
				p.CFrame = CFrame.fromMatrix(origin.add(dir.mul(length / 2)), dir, up);
			}
			for (let n = 0; n < STRANDS; n++) {
				const shown = n < strandCount;
				const at = (j: number) => {
					const h = j / SEGMENTS;
					const angle = (n / math.max(1, strandCount)) * math.pi * 2 + h * 24 - age * 15;
					const radius = STRAND_RADIUS * width * (0.35 + 0.65 * math.min(1, h * 7)) * swell;
					return origin.add(dir.mul(h * length)).add(side.mul(math.cos(angle) * radius)).add(up.mul(math.sin(angle) * radius));
				};
				let from = at(0);
				for (let j = 0; j < SEGMENTS; j++) {
					const till = at(j + 1);
					draw(r.strands[n * SEGMENTS + j], from, till, shown ? 0.55 * width * wBody : 0, 0.85 * dim);
					from = till;
				}
			}
			// Light on the ground under the beam; it outlasts the beam a little.
			const floor = origin.sub(up.mul(feet + BEAM_HEIGHT - 0.15));
			const groundAlpha = released && stoppedAt === undefined ? 1 - smooth(0, BEAM_FADE + 0.25, fade) : 0;
			for (let i = 0; i < 2; i++) {
				const s = r.ground[i];
				draw(s, floor, floor.add(dir.mul(length)), (i === 0 ? 9 : 3) * width * swell, (i === 0 ? 0.7 : 0.45) * groundAlpha * dim);
				const normal = dir.Cross(side);
				s.a0.WorldCFrame = CFrame.fromMatrix(floor, dir, side, normal);
				s.a1.WorldCFrame = CFrame.fromMatrix(floor.add(dir.mul(length)), dir, side, normal);
			}
		}
		// The ends. The first frames after the release are a white flash at the muzzle.
		const flash = lit >= 0 && lit < 0.05;
		r.muzzle.draw(origin, tornado ? 0 : (flash ? 15 : 5 * wBody * flicker) * width, (flash ? 1 : 0.9) * dim, age * 200);
		r.tip.draw(to, tornado ? 0 : 9 * width * wBody * flicker, 0.9 * dim, -age * 170);
		if (!tornado && alive && fade === 0 && age >= nextEnd) {
			nextEnd = age + 0.1;
			r.burst.fire(to, dir, 9, 7);
			r.burst.fire(origin.add(dir.mul(1)), dir, 6, 3);
		}
		// The last pulse runs down the line.
		r.pulse.draw(origin.add(dir.mul(BEAM_LENGTH * math.clamp(fade / 0.22, 0, 1))), fade > 0 && alive ? 8 * width : 0, (1 - smooth(0.18, 0.3, fade)) * dim);
		r.sheath.CFrame = CFrame.lookAt(origin.add(dir.mul(BEAM_LENGTH / 2)), to.add(dir));
		r.sparks.Rate = alive && fade === 0 ? (tornado ? 40 : 220) * amount : 0;
		r.race.CFrame = CFrame.lookAt(origin.add(dir.mul(BEAM_LENGTH * 0.3)), origin.add(dir.mul(BEAM_LENGTH)));
		r.stream.Rate = !tornado && alive && fade === 0 ? 210 * amount : 0;
		r.drift.Rate = alive && fade === 0 ? 70 * amount : 0;
		// The wisps flicker across the gap between the fan and the beam.
		const trail = model.FindFirstChild("Weapon")?.FindFirstChild("StrikeTrail", true);
		const t0 = trail?.IsA("Trail") ? trail.Attachment0 : undefined;
		const t1 = trail?.IsA("Trail") ? trail.Attachment1 : undefined;
		const wispAlpha = stoppedAt === undefined && (charging || (alive && fade === 0)) ? 0.85 : 0;
		for (let n = 0; n < 3; n++) {
			const fanTip = t0 && t1 ? t0.WorldPosition.Lerp(t1.WorldPosition, n / 2) : origin;
			const at = (j: number) => {
				const h = j / 3;
				const wobble = math.sin(h * math.pi) * (0.55 + 0.25 * math.sin(age * 31 + n * 2));
				const angle = age * 11 + n * 2.1 + h * 3;
				return fanTip.Lerp(origin, h).add(side.mul(math.cos(angle) * wobble)).add(up.mul(math.sin(angle) * wobble));
			};
			for (let j = 0; j < 3; j++) draw(r.wisps[n * 3 + j], at(j), at(j + 1), (tornado ? 0.08 : 0.22) * width, t0 && n < wispCount ? wispAlpha * dim : 0);
		}
		if (!finished && released && fade > 0 && stoppedAt === undefined) {
			finished = true;
			// Embers along the line, and the roar dies with the beam.
			r.sparks.Emit(share(90, amount));
			hush(BEAM_FADE);
		}
		if (stoppedAt !== undefined || age >= BEAM_LOCK + BEAM_FADE + 0.4) dispose();
	});
	return {
		stop() {
			if (stoppedAt !== undefined || !conn?.Connected) return;
			stoppedAt = age;
			hush(0);
			dispose();
		},
	};
}

/** The first draw of a texture takes seconds: fetch them and build one rig ahead of the first cast. */
/** stormPreload draws these once. */
export const BEAM_TEXTURES: string[] = [];
for (const t of [GOLD_TEXTURES, GREY_TEXTURES]) BEAM_TEXTURES.push(t.core, t.body, t.streak, t.glow, t.flare, t.ring, t.mote);

export function beamPreload(): void {
	if (rigs.size() > 0) return;
	rigs.push(makeRig());
}
