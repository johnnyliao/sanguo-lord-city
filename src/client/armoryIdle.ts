import type { LordWeapon } from "shared/net";
import { FIRE4 } from "./infernoPreviewFx";
import { ARC_FLIP, GLOW_DOT } from "./lightningPreviewFx";
import { FEATHER, STREAK } from "./galeWind";

const v = (x: number, y: number, z = 0) => new Vector3(x, y, z);
const rgb = Color3.fromHex;
const hot = rgb("FFE77A");
const ruby = rgb("FF1905");
const fire = rgb("FF7208");
const violet = rgb("743BFF");
const ice = rgb("66EDFF");
const glint = "rbxassetid://104116837907912";

const tau = 2 * math.pi;
const fade = new NumberSequence([
	new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.18, 0.08),
	new NumberSequenceKeypoint(0.58, 0.17), new NumberSequenceKeypoint(1, 1),
]);

/** The whole effect lives on the grip part. Coordinates use the unscaled weapon, including its actual curved tip. */
export function mountArmIdle(root: BasePart, kind: LordWeapon) {
	const beams: Beam[] = [];
	const sprites: ParticleEmitter[] = [];
	const anim: ((t: number) => void)[] = [];
	const seed = math.random() * tau;
	function pin(pos: Vector3) {
		const p = new Instance("Attachment");
		p.Name = "IdleSocket";
		p.Position = pos;
		p.Parent = root;
		return p;
	}
	function ribbon(a: Attachment, b: Attachment, from: Color3, to: Color3, width: number, tip: number, texture = "") {
		const beam = new Instance("Beam");
		beam.Name = "IdleRibbon";
		beam.Attachment0 = a;
		beam.Attachment1 = b;
		beam.FaceCamera = true;
		beam.Width0 = width;
		beam.Width1 = tip;
		beam.Color = new ColorSequence(from, to);
		beam.LightInfluence = 0;
		beam.LightEmission = texture === "" ? 0.42 : 0.78;
		beam.Brightness = texture === "" ? 1.35 : 2.2;
		beam.Transparency = new NumberSequence(texture === "" ? 0.1 : 0.02);
		beam.Segments = 10;
		beam.Texture = texture;
		beam.TextureMode = Enum.TextureMode.Stretch;
		beam.TextureLength = 1;
		beam.TextureSpeed = texture === STREAK ? 1.6 : 0;
		beam.Parent = a;
		beams.push(beam);
		return beam;
	}
	function sprite(p: Attachment, texture: string, from: Color3, to: Color3, rate: number, size: number, life: number) {
		const s = new Instance("ParticleEmitter");
		s.Name = "IdleEmber";
		s.Texture = texture;
		s.Size = new NumberSequence([
			new NumberSequenceKeypoint(0, size * 0.4), new NumberSequenceKeypoint(0.26, size),
			new NumberSequenceKeypoint(1, size * 0.15),
		]);
		s.Color = new ColorSequence(from, to);
		s.Transparency = fade;
		s.Rate = rate;
		s.Lifetime = new NumberRange(life * 0.72, life);
		s.LightEmission = 0.62;
		s.LightInfluence = 0;
		s.Brightness = 2;
		s.Speed = new NumberRange(0);
		s.LockedToPart = true;
		if (texture === FIRE4 || texture === ARC_FLIP) {
			s.FlipbookLayout = Enum.ParticleFlipbookLayout.Grid4x4;
			s.FlipbookMode = Enum.ParticleFlipbookMode.OneShot;
		}
		s.Parent = p;
		sprites.push(s);
		return s;
	}
	function sparks(p: Attachment, tint: Color3, rate: number) {
		const s = sprite(p, GLOW_DOT, hot, tint, rate, 0.115, 0.72);
		s.Speed = new NumberRange(0.9, 2.6);
		s.SpreadAngle = new Vector2(65, 65);
		s.Acceleration = v(0, 2);
		s.Brightness = 3.5;
		s.LockedToPart = false;
	}

	if (kind === "sword") {
		// Left and right edge samples from the tortoise_4 blade. Fire travels from the guard to the tip.
		const edges = [v(-0.12, -0.63), v(-0.12, 0), v(-0.17, 0.75), v(-0.22, 1.5), v(-0.31, 2.03), v(-0.39, 2.45)];
		const spine = [v(0.16, -0.63), v(0.125, 0), v(0.24, 0.75), v(0.16, 1.5), v(0.01, 2.03), v(-0.39, 2.45)];
		for (const row of [edges, spine]) {
			let prev = pin(row[0]);
			for (let i = 1; i < row.size(); i++) {
				const p = pin(row[i]);
				const line = ribbon(prev, p, fire, hot, 0.05, 0.038);
				anim.push((t) => { line.Width0 = 0.046 + 0.023 * math.sin(t * 6 - i); });
				if (row === spine && i === 5) continue;
				const flame = sprite(p, FIRE4, rgb("FF8A16"), ruby, 5, i === 5 ? 0.88 : 0.82, 0.41);
				flame.LightEmission = 0.29;
				flame.Brightness = 1.7;
				flame.Acceleration = v(0, 3.8);
				flame.Rotation = new NumberRange(-20, 20);
				flame.ZOffset = row === spine ? -0.08 : 0.025;
				prev = p;
			}
		}
		for (const side of [-1, 1]) {
			const a = pin(v(0.06, -0.86, side * 0.14));
			const b = pin(v(-0.39, 2.45));
			const silk = ribbon(a, b, ruby, fire, 0.32, 0.09, STREAK);
			silk.Brightness = 1.25;
			silk.CurveSize0 = 0.94 * side;
			silk.CurveSize1 = 0.79 * side;
			anim.push((t) => {
				const phase = t * 3.6;
				a.Axis = v(math.cos(phase), 0, math.sin(phase));
				b.Axis = v(math.cos(phase + 0.72), 0, math.sin(phase + 0.72));
			});
			sparks(pin(v(side * 0.55, -0.65)), ruby, 5);
		}
		const flare = pin(v(0, 0));
		sprite(flare, glint, hot, fire, 6, 0.56, 0.33);
		sparks(flare, fire, 9);
		for (const side of [-1, 1]) {
			const guard = pin(v(side * 0.61, -0.69, 0.02));
			sprite(guard, glint, hot, ruby, 2, 0.4, 0.54);
		}
		anim.push((t) => {
			const u = (t * 0.73) % 1;
			flare.Position = v(-0.09 - 0.29 * u * u, -0.76 + 3.18 * u, 0.09);
		});
	} else if (kind === "spear") {
		// Tapered filaments branch at the prongs. Reuse the same nodes for each pulse.
		const rng = new Random();
		function arc(a: Attachment, b: Attachment, bend: number, width: number) {
			const nodes = [a, pin(Vector3.zero), pin(Vector3.zero), pin(Vector3.zero), b];
			const lines: Beam[] = [];
			for (let j = 0; j < 4; j++) {
				const core = ribbon(nodes[j], nodes[j + 1], ice, rgb("E5F9FF"), 0.05, 0.033);
				core.Segments = 1;
				core.LightEmission = 0.58;
				core.Brightness = 1.65;
				lines.push(core);
			}
			const halo = ribbon(a, b, violet, rgb("2970FF"), 0.33 * width, 0.18 * width, STREAK);
			halo.CurveSize0 = bend * 0.6;
			halo.CurveSize1 = -bend * 0.6;
			halo.Brightness = 1.4;
			let updateAt = 0;
			anim.push((t) => {
				if (t < updateAt) return;
				updateAt = t + rng.NextNumber(0.058, 0.112);
				const size = rng.NextNumber(0.029, 0.066) * width;
				for (let j = 1; j < 4; j++) {
					const x = bend * (j === 2 ? -0.12 : 0.44) + rng.NextNumber(-0.099, 0.099);
					nodes[j].Position = a.Position.Lerp(b.Position, j / 4).add(v(x, rng.NextNumber(-0.1, 0.1), rng.NextNumber(-0.13, 0.13)));
				}
				for (const line of lines) {
					line.Width0 = size;
					line.Width1 = size * 0.64;
				}
			});
		}
		const collar = pin(v(0, 2.43));
		const tip = pin(v(0, 4.43));
		sprite(collar, ARC_FLIP, violet, ice, 6, 1.46, 0.36);
		for (const side of [-1, 1]) {
			const fang = pin(v(0.48 * side, 3.57, 0.04));
			const orbit = pin(v(0, 0));
			arc(collar, orbit, side * 0.52, 0.86);
			arc(orbit, tip, side * 0.46, 0.89);
			arc(fang, tip, side * 0.32, 0.67);
			arc(pin(v(0, 1.05)), collar, side * 0.35, 0.54);
			sprite(fang, ARC_FLIP, ice, violet, 5, 0.95, 0.35);
			sprite(orbit, glint, ice, violet, 6, 0.44, 0.32);
			const trail = ribbon(collar, orbit, violet, ice, 0.095, 0.13, STREAK);
			anim.push((t) => {
				const a = t * 4.4;
				orbit.Position = v(side * 0.91 * math.cos(a), 3.23 + 0.24 * math.sin(a * 2), side * 0.71 * math.sin(a));
				trail.CurveSize0 = side * 0.65 * math.sin(a);
				trail.CurveSize1 = -side * 0.45 * math.cos(a);
			});
		}
		sprite(tip, ARC_FLIP, ice, violet, 6, 1.1, 0.36);
		sprite(tip, glint, ice, violet, 3, 0.6, 0.52);
		sparks(collar, ice, 9);
	} else {
		// Staggered crest: a luminous quill follows each of the 15 fan ribs, then curls up past the rim.
		const hub = pin(v(0, 0.17));
		for (let i = -7; i <= 7; i++) {
			const angle = math.rad(i * 59 / 7);
			const dir = v(-math.sin(angle), math.cos(angle));
			const origin = v(0, 0.16, -math.abs(i) * 0.014);
			const len = 2.02 + (i % 2 === 0 ? 0.14 : 0);
			const eye = pin(origin.add(dir.mul(len - 0.29)).add(v(0, 0, 0.068)));
			const crest = pin(origin.add(dir.mul(len)));
			const plume = ribbon(eye, crest, fire, rgb("FF1043"), 0.34, 0.018, STREAK);
			plume.Brightness = 1.5;
			plume.LightEmission = 0.46;
			const gold = ribbon(eye, crest, hot, fire, 0.083, 0.005);
			if (i % 2 === 0) {
				const ash = sprite(crest, FEATHER, hot, ruby, 1.4, 0.48, 0.97);
				ash.Speed = new NumberRange(0.38, 1.3);
				ash.RotSpeed = new NumberRange(-95, 95);
				ash.Rotation = new NumberRange(-50, 50);
				ash.Acceleration = v(0, 1.6);
				ash.LockedToPart = false;
				sprite(eye, glint, hot, fire, 1.8, 0.44, 0.45);
				const line = ribbon(hub, eye, ruby, hot, 0.035, 0.1, STREAK);
				line.TextureSpeed = 1.1;
			}
			anim.push((t) => {
				const wave = (1 + math.sin(4.2 * t - math.abs(i) * 0.81)) / 2;
				const lift = 0.21 + 0.36 * wave + (i % 2 === 0 ? 0.2 : 0);
				crest.Position = origin.add(dir.mul(len + lift)).add(v(0.055 * math.sin(t * 5 + i), 0, 0.19 + 0.4 * wave));
				plume.Width0 = 0.29 + 0.22 * wave;
				gold.Width0 = 0.043 + 0.056 * wave;
				plume.CurveSize0 = gold.CurveSize0 = 0.19 * math.sin(t * 4 - i);
				plume.CurveSize1 = gold.CurveSize1 = 0.16 * math.cos(t * 4 - i);
			});
		}
		sparks(hub, ruby, 6);
	}

	let elapsed = 0;
	let visible = true;
	const conn = game.GetService("RunService").Heartbeat.Connect((dt) => {
		elapsed += dt;
		const camera = game.Workspace.CurrentCamera;
		if (!camera || elapsed < (visible ? 1 / 30 : 0.35)) return;
		const distance = camera.CFrame.Position.sub(root.Position).Magnitude;
		if (distance > 38 && elapsed < 0.1) return;
		elapsed = 0;
		const show = distance < 85;
		if (show !== visible) {
			visible = show;
			for (const b of beams) b.Enabled = show;
			for (const s of sprites) s.Enabled = show;
		}
		if (show) {
			const t = os.clock() + seed;
			for (const fn of anim) fn(t);
		}
	});
	root.Destroying.Once(() => conn.Disconnect());
}
