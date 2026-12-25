import type { LordWeapon } from "shared/net";
import { FIRE4 } from "./infernoPreviewFx";
import { ARC_FLIP, GLOW_DOT } from "./lightningPreviewFx";
import { FEATHER, STREAK } from "./galeWind";
import { spearLook } from "./spearLook";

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

// Fetched ahead: only the lightning spear uses this sheet, and its first arcs must not be blank cards.
task.spawn(() => {
	const probe = new Instance("Decal");
	probe.Texture = ARC_FLIP;
	pcall(() => game.GetService("ContentProvider").PreloadAsync([probe]));
	probe.Destroy();
});

/** Outline of the BladeEdge mesh from the neck to the tip, one row for each side (+X first); without the meshes, the old blade. */
function spearRows(dragon: boolean) {
	return dragon
		? [
			[v(0.18, 2.97), v(0.25, 3.4), v(0.4, 3.41), v(0.235, 3.66), v(0.235, 3.97), v(0.37, 3.98), v(0.11, 4.5), v(0.104, 4.83)],
			[v(-0.145, 2.98), v(-0.18, 3.49), v(-0.4, 3.54), v(-0.14, 3.73), v(-0.082, 4), v(-0.23, 4), v(0.104, 4.83)],
		]
		: [[v(0.34, 2.58), v(0.17, 3.48), v(0, 4.4)], [v(-0.34, 2.58), v(-0.17, 3.48), v(0, 4.4)]];
}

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
	function sparks(p: Attachment, tint: Color3, rate: number, from = hot) {
		const s = sprite(p, GLOW_DOT, from, tint, rate, 0.115, 0.72);
		s.Speed = new NumberRange(0.9, 2.6);
		s.SpreadAngle = new Vector2(65, 65);
		s.Acceleration = v(0, 2);
		s.Brightness = 3.5;
		s.LockedToPart = false;
		return s;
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
	} else if (kind === "spear" && spearLook() === "thunder") {
		// 龍焰穿雲槍, lightning look: an ice and violet edge light, and arcs that jump from the notches of the blade to its tip.
		const dragon = root.Parent?.FindFirstChild("DragonShaft") !== undefined;
		const rows = spearRows(dragon);
		const rng = new Random();
		rows.forEach((row, side) => {
			const shade = (i: number) => violet.Lerp(ice, i / (row.size() - 1));
			let prev = pin(row[0]);
			for (let i = 1; i < row.size(); i++) {
				const p = pin(row[i]);
				const line = ribbon(prev, p, shade(i - 1), shade(i), 0.04, i === row.size() - 1 ? 0.008 : 0.036);
				line.Segments = 2;
				anim.push((t) => { line.Width0 = 0.038 + 0.016 * math.sin(t * tau / 1.6 - i * 0.6 + side); });
				prev = p;
			}
		});
		const tipPos = rows[0][rows[0].size() - 1];
		const notches = dragon ? [[rows[0][2], rows[0][5]], [rows[1][2], rows[1][5]]] : [[rows[0][0], rows[0][1]], [rows[1][0], rows[1][1]]];
		// Three forked bolts: each strikes from a notch, flickers once or twice, rests and strikes elsewhere.
		for (let k = 0; k < 3; k++) {
			const nodes = [pin(tipPos), pin(tipPos), pin(tipPos), pin(tipPos), pin(tipPos)];
			const forkEnd = pin(tipPos);
			const tint = k === 2 ? rgb("B48CFF") : ice;
			function bolt(a: Attachment, b: Attachment, to: Color3) {
				const line = ribbon(a, b, tint, to, 0, 0);
				line.Segments = 1;
				line.LightEmission = 0.6;
				line.Brightness = 1.7;
				return line;
			}
			const cores = [0, 1, 2, 3].map((j) => bolt(nodes[j], nodes[j + 1], rgb("E5F9FF")));
			// A wider, faint blue-violet glow around the thin white core.
			const halos = [0, 1, 2, 3].map((j) => {
				const halo = bolt(nodes[j], nodes[j + 1], violet);
				halo.Transparency = new NumberSequence(0.72);
				halo.LightEmission = 1;
				return halo;
			});
			const fork = bolt(nodes[2], forkEnd, violet);
			let strikeAt = 0;
			let litUntil = 0;
			let jitterAt = 0;
			let out = 1;
			let from = tipPos;
			let to = tipPos;
			anim.push((t) => {
				if (t >= strikeAt) {
					const side = rng.NextInteger(0, 1);
					const low = rng.NextInteger(0, 1);
					out = side === 0 ? 1 : -1;
					from = notches[side][low];
					to = low === 0 && rng.NextNumber() < 0.35 ? notches[side][1] : tipPos;
					litUntil = t + rng.NextNumber(0.1, 0.19);
					strikeAt = litUntil + rng.NextNumber(0.05, 0.3);
					jitterAt = 0;
				}
				if (t >= litUntil) {
					for (const line of [...cores, ...halos, fork]) line.Width0 = line.Width1 = 0;
					return;
				}
				if (t < jitterAt) return;
				jitterAt = t + rng.NextNumber(0.05, 0.09);
				nodes[0].Position = from;
				nodes[4].Position = to;
				for (let j = 1; j < 4; j++) {
					const x = out * (j === 2 ? rng.NextNumber(-0.04, 0.09) : rng.NextNumber(0.06, 0.22));
					nodes[j].Position = from.Lerp(to, j / 4).add(v(x * 0.7, rng.NextNumber(-0.05, 0.05), rng.NextNumber(-0.08, 0.08)));
				}
				forkEnd.Position = nodes[2].Position.add(v(out * rng.NextNumber(0.14, 0.3), rng.NextNumber(0.12, 0.32), rng.NextNumber(-0.14, 0.14)));
				const size = rng.NextNumber(0.011, 0.019);
				// Pointed at both ends.
				const taper = [0, 0.85, 1, 0.75, 0];
				for (let j = 0; j < 4; j++) {
					cores[j].Width0 = size * taper[j];
					cores[j].Width1 = size * taper[j + 1];
					halos[j].Width0 = size * taper[j] * 3.5;
					halos[j].Width1 = size * taper[j + 1] * 3.5;
				}
				fork.Width0 = size * 0.62;
				fork.Width1 = 0.004;
			});
		}
		for (const side of notches) sprite(pin(side[0]), ARC_FLIP, violet, ice, 2, 0.5, 0.3);
		const tip = pin(tipPos);
		sprite(tip, ARC_FLIP, ice, violet, 3, 0.55, 0.32);
		sprite(tip, glint, ice, violet, 1.5, 0.4, 0.5);
		sparks(pin(v(0, dragon ? 3.7 : 3.3)), violet, 5, ice);
		if (dragon) {
			// Slow breathing glow, 1.6 s a cycle.
			const pulse = (s: ParticleEmitter, base: number, swing: number) =>
				anim.push((t) => { s.Brightness = base + swing * math.sin(t * tau / 1.6); });
			for (const side of [-1, 1]) {
				const eye = pin(v(-0.03, 2.955, side * 0.315));
				const glow = sprite(eye, GLOW_DOT, rgb("8FE9FF"), rgb("3878FF"), 3, 0.42, 0.8);
				glow.LightEmission = 0.35;
				// Just behind the pupil's face, so the pupil is never covered.
				glow.ZOffset = -0.05;
				pulse(glow, 2.3, 1.4);
				const from = pin(v(-0.1, 2.975, side * 0.318));
				const to = pin(v(-0.55, 3.08, side * 0.36));
				const wisp = ribbon(from, to, ice, violet, 0.06, 0.004, STREAK);
				wisp.Transparency = new NumberSequence(0.3);
				wisp.Brightness = 1.5;
				let jitterAt = 0;
				anim.push((t) => {
					if (t < jitterAt) return;
					jitterAt = t + rng.NextNumber(0.06, 0.12);
					to.Position = v(rng.NextNumber(-0.64, -0.48), rng.NextNumber(3, 3.16), side * 0.36);
					wisp.CurveSize0 = rng.NextNumber(-0.13, 0.13);
				});
				const gem = sprite(pin(v(0, -2.44, side * 0.235)), GLOW_DOT, rgb("9A6BFF"), rgb("4B22B8"), 2.5, 0.26, 0.9);
				gem.LightEmission = 0.3;
				gem.ZOffset = 0.03;
				pulse(gem, 1.6, 0.6);
			}
			sprite(pin(v(0, -2.8)), ARC_FLIP, ice, violet, 4, 0.4, 0.3);
			const butt = pin(v(0, -2.76));
			butt.CFrame = new CFrame(0, -2.76, 0).mul(CFrame.Angles(0, 0, math.pi));
			const drops = sparks(butt, violet, 3, ice);
			drops.Acceleration = v(0, -1);
			drops.Speed = new NumberRange(0.3, 0.9);
		}
	} else if (kind === "spear") {
		// 龍焰穿雲槍 (its meshes are in the model), or the older tier-4 spear while they are missing: the same fire on its blade.
		const dragon = root.Parent?.FindFirstChild("DragonShaft") !== undefined;
		const amber = rgb("FFB22E");
		const rows = spearRows(dragon);
		rows.forEach((row, side) => {
			let prev = pin(row[0]);
			for (let i = 1; i < row.size(); i++) {
				const p = pin(row[i]);
				const line = ribbon(prev, p, fire, amber, 0.045, i === row.size() - 1 ? 0.008 : 0.042);
				line.Segments = 2;
				anim.push((t) => { line.Width0 = 0.043 + 0.018 * math.sin(t * 7 - i * 1.3 + side * 2); });
				prev = p;
			}
		});
		// Tongues leave the notches and stream up towards the tip (the emitter's Y axis points at it).
		const tipPos = rows[0][rows[0].size() - 1];
		const notches = dragon ? [rows[0][2], rows[0][5], rows[1][2], rows[1][5]] : [rows[0][0], rows[0][1], rows[1][0], rows[1][1]];
		for (const notch of notches) {
			const p = pin(notch);
			const to = tipPos.sub(notch);
			p.CFrame = new CFrame(notch).mul(CFrame.Angles(0, 0, math.atan2(-to.X, to.Y)));
			const flame = sprite(p, FIRE4, rgb("FF8A16"), ruby, 7, 0.6, 0.55);
			flame.Speed = new NumberRange(0.7, 1.15);
			flame.LightEmission = 0.3;
			flame.Brightness = 1.7;
			flame.Rotation = new NumberRange(-18, 18);
			// Behind the blade, so the red core stays readable.
			flame.ZOffset = -0.14;
		}
		// Two long licks outside the outline that flow into the tip.
		for (const side of [-1, 1]) {
			const from = pin(v(side * 0.42, dragon ? 3.45 : 2.9));
			const to = pin(tipPos);
			const lick = ribbon(from, to, ruby, fire, 0.13, 0.008, STREAK);
			lick.Brightness = 1.4;
			lick.LightEmission = 0.5;
			anim.push((t) => {
				lick.CurveSize0 = side * (0.12 + 0.07 * math.sin(t * 5 + side));
				lick.CurveSize1 = -side * 0.09 * math.cos(t * 4 + side);
				lick.Width0 = 0.12 + 0.035 * math.sin(t * 8 + side * 2);
			});
		}
		sparks(pin(v(0, dragon ? 3.7 : 3.3)), fire, 4);
		if (dragon) {
			// Slow breathing glow, 1.6 s a cycle.
			const pulse = (s: ParticleEmitter, base: number, swing: number) =>
				anim.push((t) => { s.Brightness = base + swing * math.sin(t * tau / 1.6); });
			for (const side of [-1, 1]) {
				const eye = pin(v(-0.03, 2.955, side * 0.315));
				const glow = sprite(eye, GLOW_DOT, rgb("FF9A1E"), rgb("FF4A0A"), 3, 0.42, 0.8);
				glow.LightEmission = 0.35;
				// Just behind the pupil's face, so the yellow pupil is never covered.
				glow.ZOffset = -0.05;
				pulse(glow, 2.3, 1.4);
				const from = pin(v(-0.1, 2.975, side * 0.318));
				const to = pin(v(-0.6, 3.08, side * 0.36));
				const wisp = ribbon(from, to, rgb("FF8A16"), ruby, 0.065, 0.004, STREAK);
				wisp.Transparency = new NumberSequence(0.38);
				wisp.Brightness = 1.4;
				anim.push((t) => {
					to.Position = v(-0.58 + 0.07 * math.sin(t * 5.3 + side), 3.07 + 0.055 * math.sin(t * 7.1 + side * 2), side * 0.36);
					wisp.CurveSize0 = 0.11 * math.sin(t * 6.2 + side);
				});
				const gem = sprite(pin(v(0, -2.44, side * 0.235)), GLOW_DOT, rgb("FF3B1E"), rgb("C40012"), 2.5, 0.26, 0.9);
				gem.LightEmission = 0.2;
				gem.ZOffset = 0.03;
				pulse(gem, 1.5, 0.55);
			}
			const butt = pin(v(0, -2.76));
			butt.CFrame = new CFrame(0, -2.76, 0).mul(CFrame.Angles(0, 0, math.pi));
			const drip = sprite(butt, FIRE4, rgb("FF8A16"), ruby, 9, 0.3, 0.38);
			drip.Speed = new NumberRange(0.4, 0.75);
			drip.LightEmission = 0.3;
			drip.Brightness = 1.6;
			drip.Rotation = new NumberRange(165, 195);
			const stem = pin(v(0, -2.76));
			const low = pin(v(0, -3.22));
			const tail = ribbon(stem, low, fire, ruby, 0.18, 0.004, STREAK);
			tail.Brightness = 1.35;
			tail.LightEmission = 0.3;
			anim.push((t) => {
				low.Position = v(0.06 * math.sin(t * 5.7), -3.2 + 0.07 * math.sin(t * 8.3), 0.04 * math.cos(t * 4.9));
			});
			const coalsAt = pin(v(0, -2.75));
			coalsAt.CFrame = new CFrame(0, -2.75, 0).mul(CFrame.Angles(0, 0, math.pi));
			const coals = sparks(coalsAt, fire, 3);
			coals.Acceleration = v(0, -1);
			coals.Speed = new NumberRange(0.3, 0.9);
		}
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
