// Horizontal adaptation of 00GameDevs Energy Tornado (MIT, docs/THIRD-PARTY.md).
import { BEAM_LENGTH, BEAM_WIDTH } from "shared/chargedBeam";
import { carrierPart, point, seq, STREAK, windEmitter } from "./galeWind";

export const windColors = {
	core: Color3.fromHex("FFFFFF"),
	pale: Color3.fromHex("CAFFDE"),
	main: Color3.fromHex("28FF6E"),
	deep: Color3.fromHex("00863E"),
};
const { core, pale, main } = windColors;

// Energy Tornado V6 profile, with a wider crown to compensate for the view along -Z.
function radius(t: number) {
	const h = math.clamp(t, 0, 1);
	const root = 0.26 * math.exp(-7.2 * h);
	const waist = 0.66 + 0.16 * math.sin(h * math.pi) - 0.14 * math.exp(-(((h - 0.36) / 0.17) ** 2));
	const flare = 2 * math.max(0, (h - 0.24) / 0.76) ** 1.34;
	const roll = 0.34 * math.max(0, (h - 0.72) / 0.28) ** 1.55;
	return BEAM_WIDTH * (0.23 + 0.37 * h) * (root + waist + flare - roll);
}

const ink = Color3.fromHex("031A16");
export function eastWindTornado(parent: Instance, glow: string) {
	const root = carrierPart(parent, "EastWindTornado");
	const eye = carrierPart(root, "Eye");
	const gusts = carrierPart(root, "Shear");
	const bands: { beam: Beam; start: number; w0: number; w1: number }[] = [];

	// Each cut wraps partway around the axis. Its two tangents carry the axial rise
	// as well as the spin so that even the foreshortened edges have a pointed tip.
	function cut(host: Part, h: number, angle: number, span: number, rise: number, scale: number, width: number, color: Color3, texture = "", opacity = 1) {
		const handle = (4 / 3) * math.tan(span / 4);
		function anchor(t: number, a: number) {
			const r = radius(t) * scale;
			const bend = 0.38 * math.sin(t * 10) + 0.34 * math.sin(t * 17);
			const radial = new Vector3(math.cos(a), math.sin(a), 0);
			const tangent = new Vector3(-radial.Y, radial.X, 0);
			const pos = radial.mul(r).add(new Vector3(bend, 0, -t * BEAM_LENGTH));
			const v = tangent.mul(r * handle).sub(Vector3.zAxis.mul(rise * BEAM_LENGTH / 3));
			const at = point(host, CFrame.fromMatrix(pos, v.Unit, v.Cross(radial).Unit));
			return { at, size: v.Magnitude };
		}
		const a = anchor(h, angle);
		const b = anchor(h + rise, angle + span);
		const beam = new Instance("Beam");
		beam.Attachment0 = a.at;
		beam.Attachment1 = b.at;
		beam.CurveSize0 = a.size;
		beam.CurveSize1 = b.size;
		beam.Segments = 14;
		beam.FaceCamera = true;
		beam.Texture = texture;
		beam.TextureMode = Enum.TextureMode.Stretch;
		beam.TextureSpeed = 0;
		beam.LightInfluence = 0;
		beam.LightEmission = color === ink ? 0 : texture === glow ? 1 : 0.18;
		beam.Brightness = color === core ? 2 : 1;
		beam.Color = new ColorSequence(color);
		beam.Transparency = seq([0, 1], [0.1, 1 - opacity], [0.68, 1 - opacity], [1, 1]);
		beam.Enabled = false;
		beam.Parent = host;
		bands.push({ beam, start: h, w0: 0.015, w1: width });
	}
	// Break the helix into swept crescents with a dark underside and a white cutting edge.
	for (let i = 0; i < 33; i++) {
		const h = (i + 0.4 * math.sin(i * 1.31)) / 36;
		const a = i * 2.31 + 0.6 * math.sin(i * 4);
		const span = 2.81 + 0.24 * math.sin(i);
		const rise = 0.067 + 0.026 * math.cos(i * 1.7);
		const w = 0.92 + 0.33 * radius(h);
		cut(root, h, a, span, rise, 1, w * 0.95, ink, "", 0.84);
		cut(root, h + 0.008, a + 0.1, span, rise, 1.045, w * 1.13, main, "", 0.87);
		cut(root, h + 0.015, a + 0.22, span, rise, 1.065, w * 0.52, core);
		cut(eye, h, a, span, rise, 0.67, w * 3.6, main, glow, 0.8);
	}
	// Detached, fast-moving slivers describe the outside of the funnel.
	for (let i = 0; i < 24; i++) {
		const h = (i / 25) ** 0.85;
		const a = i * 3.83;
		const scale = 1.14 + 0.58 * (0.5 + 0.5 * math.sin(i * 3.5));
		cut(gusts, h, a, 2.18 + 0.77 * math.cos(i), 0.022 + 0.063 * math.sin(i), scale, 0.16 + h * 0.34, i % 3 === 0 ? main : core);
		cut(eye, h, a + 1, 2.8, 0.087, 0.91 + 0.2 * math.sin(i), 2.2 + h, core, STREAK);
	}
	for (let i = 0; i < 6; i++) {
		cut(eye, i * 0.004, i * 2.4, 2.9, 0.011, 0.42 + 0.21 * i, 0.19, i % 2 === 0 ? core : main);
	}
	// Tangential spray leaves the rotating wall. The stars drift independently after release.
	const stars: ParticleEmitter[] = [];
	for (let i = 0; i < 12; i++) {
		const h = (i + 0.5) / 12;
		const a = i * 2.4;
		const at = point(gusts, new CFrame(0, 0, -BEAM_LENGTH * h).mul(CFrame.Angles(0, 0, a)).mul(new CFrame(1.32 * radius(h), 0, 0)));
		const spark = windEmitter(at, "WindStar", "rbxassetid://104116837907912", new ColorSequence(core, pale), 24, 0.85);
		spark.Enabled = false;
		spark.Brightness = 3;
		spark.Size = seq([0, 0], [0.18, 1.1 + h], [0.54, 0.5], [1, 0]);
		spark.Speed = new NumberRange(11, 25);
		spark.SpreadAngle = new Vector2(24, 35);
		spark.Lifetime = new NumberRange(0.32, 0.64);
		stars.push(spark);
		cut(gusts, h, a, 2.2, -0.038, 1.23 + 0.15 * math.sin(i), 0.36 + h * 0.64, ink);
		cut(eye, h, a + 0.3, 2.6, 0.049, 1.28 + 0.14 * math.cos(i), 0.22 + h * 0.4, core);
	}
	let last = -1;
	return {
		draw(frame: CFrame, age: number, length: number, strength: number) {
			const spin = -age * 1.875;
			root.CFrame = frame.mul(CFrame.Angles(0, 0, spin * 7));
			eye.CFrame = frame.mul(CFrame.Angles(0, 0, spin * 11));
			gusts.CFrame = frame.mul(CFrame.Angles(0, 0, spin * 5));
			const reach = length / BEAM_LENGTH;
			if (last === strength && (reach === 1 || strength === 0)) return;
			last = reach === 1 ? strength : -1;
			for (const spark of stars) spark.Enabled = reach === 1 && strength >= 1;
			for (const band of bands) {
				const b = band.beam;
				b.Enabled = strength > 0.01 && reach > band.start;
				b.Width0 = band.w0 * strength;
				b.Width1 = band.w1 * strength;
			}
		},
		hide() {
			for (const spark of stars) {
				spark.Enabled = false;
				spark.Clear();
			}
			for (const band of bands) band.beam.Enabled = false;
			last = -1;
		},
	};
}
