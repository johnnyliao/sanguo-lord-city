import type { Arm } from "shared/armory";
import { ATTACKS } from "shared/fieldCombat";
import { STREAK } from "./galeWind";
import { getTimeScale } from "./fx";
import type { PreviewAttackClock } from "./avatars";

const run = game.GetService("RunService");
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const rgb = Color3.fromHex;
const tau = 2 * math.pi;
const forward = v(0, 0, -1);
const radial = (a: number) => v(math.cos(a), math.sin(a), 0);
const clamp = (n: number) => math.clamp(n, 0, 1);

// Bright edge, saturated body, secondary colour. Rarity is also encoded by silhouette.
const colors = {
	sword: [
		["F8E7BB", "62CBBF", "41888E"], ["B7FBFF", "239AFF", "6F44EA"],
		["FFE791", "F49A25", "21DFBD"], ["FFE37D", "FF5F12", "E41255"],
	],
	spear: [
		["D8FBF5", "55ADC6", "3C799C"], ["96FFF6", "0FCAA7", "1278CE"],
		["FFEBA6", "FF9D25", "D54419"], ["FFE08A", "FF6A10", "D81A08"],
	],
};
/** The tier-4 spear in its lightning look (the table above holds its fire colours). */
const THUNDER_SPEAR = ["73F6FF", "3878FF", "9345FF"];

/** One reusable set per equipped weapon. Local attachments follow movement and turns without a one-frame camera lag. */
export function createArmoryStrike(root: BasePart, item: Arm, clock?: PreviewAttackClock) {
	const tier = item.tier;
	const sword = item.kind === "sword";
	const range = ATTACKS[item.kind].range;
	const thunder = !sword && tier === 4; // in the field these strokes only go with the ultimate, which is lightning in both looks
	const [edge, body, accent] = (thunder ? THUNDER_SPEAR : colors[sword ? "sword" : "spear"][tier - 1]).map((hex) => rgb(hex));
	const host = new Instance("Attachment");
	host.Name = "ArmStrike_" + item.id;
	const steps: ((age: number) => void)[] = [];
	let conn: RBXScriptConnection | undefined;

	// A tapered Bezier strip. Control vectors specify both tangent and curvature.
	function strip(c0: Color3, c1: Color3, textured = false) {
		const a = new Instance("Attachment");
		const b = new Instance("Attachment");
		a.Parent = b.Parent = host;
		const beam = new Instance("Beam");
		beam.Name = "StrikeEdge";
		beam.Attachment0 = a;
		beam.Attachment1 = b;
		beam.Color = new ColorSequence(c0, c1);
		beam.FaceCamera = true;
		beam.LightInfluence = 0;
		beam.LightEmission = textured ? 0.58 : 0.25;
		beam.Brightness = textured ? 1.65 : 1.22;
		beam.Transparency = new NumberSequence(textured ? 0.16 : 0.05);
		beam.Segments = 14;
		if (textured) {
			beam.Texture = STREAK;
			beam.TextureSpeed = 2.2;
		}
		beam.Enabled = false;
		beam.Parent = host;
		return (from: Vector3, to: Vector3, width: number, tail: number, start?: Vector3, finish?: Vector3) => {
			beam.Enabled = width > 0.005;
			if (!beam.Enabled) return;
			a.Position = from;
			b.Position = to;
			beam.Width0 = width;
			beam.Width1 = tail;
			if (start && finish) {
				a.Axis = start.Unit;
				b.Axis = finish.Unit;
				beam.CurveSize0 = start.Magnitude;
				beam.CurveSize1 = finish.Magnitude;
			}
		};
	}

	function crescent(delay: number, tilt: number, scale: number, tint: Color3, echo: boolean) {
		const across = radial(tilt);
		const up = radial(tilt + math.pi / 2);
		for (const sign of [-1, 1]) {
			const face = strip(tint, accent);
			const rim = strip(edge, tint);
			const silk = strip(tint, accent, true);
			const outer = !echo && tier >= 3 ? strip(accent, edge) : undefined;
			steps.push((age) => {
				const t = clamp((age - delay) / (echo ? 0.225 : 0.302));
				const progress = 1 - (1 - t) ** 2;
				const pulse = clamp(t * 7) * clamp((1 - t) * 2.7);
				const span = (2.2 + 1.95 * progress) * scale;
				const width = (0.42 + tier * 0.068) * pulse * scale;
				const center = v(0, 0.14, -1.6 - (range - 1.6) * progress).sub(across.mul(sign * 0.035));
				const tip = center.add(across.mul(sign * span)).sub(forward.mul(0.64 * span));
				const out = across.mul(sign * span * 0.51);
				const tangent = across.mul(sign * span * 0.12).sub(forward.mul(span * 0.32));
				face(center, tip, width, 0.012, out, tangent);
				const lip = forward.mul(width * 0.45);
				rim(center.add(lip), tip, width * 0.24, 0.012, out, tangent);
				silk(center.sub(lip), tip, width * 1.36, 0.025, out, tangent);
				if (outer) {
					const shift = up.mul(0.36 * pulse).sub(forward.mul(0.65));
					outer(center.add(shift), tip.add(shift.mul(1.6)), width * 0.16, 0.008, out, tangent);
				}
			});
		}
	}

	function shockRing(delay: number, distance: number, color: Color3, radius: number) {
		for (let i = 0; i < 4; i++) {
			const segment = strip(color, edge);
			steps.push((age) => {
				const t = clamp((age - delay) / 0.15);
				const r = radius * (0.25 + 0.8 * (1 - (1 - t) ** 2));
				const c = forward.mul(distance + 1.1 * t);
				const angle = i * tau / 4 + t * 2.2;
				const u = radial(angle);
				const w = radial(angle + 1.48);
				const s = 0.53 * r;
				segment(c.add(u.mul(r)), c.add(w.mul(r)), 0.19 * clamp(t * 7) * (1 - t), 0.018,
					radial(angle + math.pi / 2).mul(s), radial(angle + 1.48 + math.pi / 2).mul(s));
			});
		}
	}

	if (sword) {
		crescent(0.025, tier === 4 ? 0.48 : 0.26, 1, body, false);
		if (tier >= 2) crescent(0.108, tier === 4 ? -0.48 : 0.19, tier === 4 ? 1 : 0.82, accent, true);
	} else {
		// A lance projects beyond the physical point. Rings make even a head-on thrust readable.
		const core = strip(body, edge);
		const tip = strip(edge, body);
		const wake = strip(accent, body, true);
		// Two tapered ribbons corkscrew around the point. Their thin ends trail back over the blade.
		const ribbons = [strip(edge, body), strip(tier === 1 ? body : accent, edge)];
		const wisps = tier >= 2 ? [strip(body, accent, true), strip(accent, body, true)] : [];
		const wings = new Array<ReturnType<typeof strip>>();
		if (tier >= 3) for (let i = 0; i < 4; i++) wings.push(strip(i % 2 === 0 ? edge : accent, body));
		// Staggered, short-lived sparks break away from the first pressure ring.
		for (let i = 0; i < 3 + tier * 2; i++) {
			const spark = strip(i % 3 === 0 ? accent : edge, body);
			const side = radial(i * 2.4);
			const drift = side.mul(1.12 + tier * 0.18 + (i % 3) * 0.24).sub(forward.mul(0.7 + (i % 4) * 0.38));
			steps.push((age) => {
				const t = clamp((age - 0.084 - (i % 4) * 0.014) / 0.134);
				const power = 4 * t * (1 - t);
				const head = forward.mul(0.62).add(drift.mul(1 - (1 - t) ** 2));
				spark(head, head.sub(drift.mul(power * 0.48)), power * (0.06 + tier * 0.011), 0.002);
			});
		}
		const forks = new Array<ReturnType<typeof strip>>();
		if (tier === 4) for (let i = 0; i < 10; i++) forks.push(strip(i % 2 === 0 ? edge : accent, body));
		steps.push((age) => {
			const t = clamp((age - 0.075) / 0.19);
			const pulse = clamp(t * 6) * clamp((1 - t) * 2.5);
			const drive = 1 - (1 - clamp(t * 2.3)) ** 3;
			const start = forward.mul(-0.15);
			const point = forward.mul(0.4 + (range - 6.6) * drive * clamp((1 - t) * 2.2));
			const neck = start.Lerp(point, 0.7);
			const w = (0.32 + 0.062 * tier) * pulse;
			core(neck, start, w, 0.022);
			tip(neck, point, w, 0.008);
			wake(neck, start, w * 2.05, 0.1);
			for (let i = 0; i < 2; i++) {
				const angle = i * math.pi + t * (tier === 1 ? 2 : 6.4);
				const side = radial(angle);
				const curl = radial(angle + math.pi / 2);
				const radius = (0.52 + tier * 0.18) * pulse;
				const crest = start.Lerp(point, 0.46).add(side.mul(radius));
				const tail = start.sub(forward.mul(1.3)).sub(side.mul(radius * 0.7));
				const tangent = forward.mul(1.18).add(curl.mul(radius * 1.65));
				ribbons[i](crest, tail, w * 0.49, 0.008, tangent.mul(-1), curl.mul(radius).sub(forward));
				if (tier >= 2) wisps[i](crest, point, w * 0.86, 0.008, tangent, forward.add(side.mul(0.42)));
			}
			for (let i = 0; i < wings.size(); i++) {
				const side = radial(i * tau / 4 + t * 2);
				const sweep = side.mul((tier === 4 ? 1.35 : 0.94) * pulse);
				const barb = neck.add(sweep).sub(forward.mul(0.76));
				wings[i](neck, barb, w * 0.6, 0.008, sweep.mul(0.52), forward.mul(-0.84));
			}
			for (let i = 0; i < forks.size(); i++) {
				const j = i % 5;
				const side = i < 5 ? -1 : 1;
				// Fire: two smooth swirling tongues, thick at the root and thin at the end. Thunder: two jagged forks.
				const swing = (n: number) => thunder
					? (n === 5 ? 0 : n % 2 === 0 ? 1.54 : 0.84)
					: 1.25 * math.sin(math.pi * n / 5);
				const pos = (n: number) => start.Lerp(point, n / 5).add(
					radial(0.5 + t * 4 + n * (thunder ? 0.23 : 0.6)).mul(side * swing(n) * pulse));
				forks[i](pos(j), pos(j + 1), thunder ? w * 0.16 : w * 0.3 * (1 - j / 6), thunder ? w * 0.07 : w * 0.3 * (1 - (j + 1) / 6));
			}
		});
		shockRing(0.078, 0, body, 1.18);
		if (tier >= 2) shockRing(0.096, 1.32, accent, 1.44);
		if (tier >= 3) shockRing(0.114, 2.64, body, 1.68);
	}

	function cancel() {
		conn?.Disconnect();
		conn = undefined;
		host.Parent = undefined;
	}
	return {
		/** `roll` turns the sword wave into the plane of the cut, `lead` (s) holds it back until the blade is on its way. */
		play(roll = 0, lead = 0) {
			cancel();
			let anchor = root;
			if (sword) host.CFrame = CFrame.Angles(0, 0, roll);
			else {
				const weapon = root.Parent?.FindFirstChild("Weapon");
				const shaft = weapon?.FindFirstChild("Shaft");
				const blade = weapon?.FindFirstChild("Blade");
				const link = blade?.FindFirstChildOfClass("Weld");
				if (!shaft?.IsA("BasePart") || !blade?.IsA("BasePart") || link?.Part0 !== shaft) return;
				// The two blade wedges meet on the shaft's +Y axis. Read the weld even before physics settles.
				const tip = link.C0.Position.Y + blade.Size.Y / 2;
				host.CFrame = new CFrame(0, tip, 0).mul(CFrame.Angles(math.pi / 2, 0, 0));
				anchor = shaft;
			}
			const begin = clock?.time ?? 0;
			let age = 0;
			for (const step of steps) step(0);
			host.Parent = anchor;
			conn = run.RenderStepped.Connect((dt) => {
				age = clock ? clock.time - begin : age + dt * getTimeScale();
				if (!root.Parent || !anchor.Parent || age - lead >= (sword ? 0.34 : 0.265)) {
					cancel();
					return;
				}
				for (const step of steps) step(age - lead);
			});
		},
		cancel() { cancel(); },
		destroy() {
			cancel();
			host.Destroy();
		},
	};
}
