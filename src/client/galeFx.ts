/**
 * Gale outfit (虎風將軍) armour FX, used by the fitting-room preset and the match: a cyclone of curved wind ribbons round the
 * body, a swirl on the ground, drifting feathers and gold dust, roaring pauldron tigers (galeTiger.ts), glowing eyes, speed
 * streaks while running and a swaying cape. Kickoff and goal raise a full tornado. The weapon is in fanFx.ts.
 */
import { createTigerHead, type TigerHead } from "./galeTiger";
import { carrierPart, DASH, featherEmitter, GOLD_COLOR, groundSwirl, point, seq, shapeArc, WIND_COLOR, windArc, windEmitter, WISP, type WindArc } from "./galeWind";
import { releaseInfernoBody, syncInfernoBody } from "./infernoArmor";
import type { InfernoPreviewFx } from "./infernoPreviewFx";
import { OUTFIT_HAND_LEFT, OUTFIT_HAND_RIGHT } from "./warlordRig";
import { eyePart, CAPE_IDLE_SWAY, CAPE_RUN_FLUTTER, CAPE_RUN_LIFT, GLOW_DOT } from "./lightningPreviewFx";

const EYE_CORE = Color3.fromRGB(20, 235, 60);
const EYE_GLOW = Color3.fromRGB(10, 255, 70);
/** Cyclone tiers from the feet up (studs at unit scale): height from the torso centre (fraction of the torso-to-ground distance), radius, spin (rad/s), ribbon width, rise, ribbon count. */
const TIERS = [
	{ y: -0.84, r: 1.5, spin: 3.6, width: 1.0, rise: 0.5, arcs: 2 },
	{ y: -0.5, r: 1.85, spin: 3.0, width: 1.15, rise: 0.8, arcs: 2 },
	{ y: -0.1, r: 2.25, spin: 2.5, width: 0.95, rise: 0.9, arcs: 1 },
	{ y: 0.3, r: 2.6, spin: 2.1, width: 0.85, rise: 0.7, arcs: 1 },
];
const BURST_SECONDS = 1.6;
const FEATHER_RATE = 2.5;
const DUST_RATE = 5;
/** Cape sway (same tuning as the lightning cape). */
const CAPE_IDLE_HZ = 0.5;
const CAPE_FLUTTER_HZ = 3;
const CAPE_EASE = 3;

interface Tier {
	part: Part;
	arcs: WindArc[];
	angle: number;
	index: number;
}

function findPart(parent: Instance, name: string): BasePart | undefined {
	const child = parent.FindFirstChild(name);
	return child?.IsA("BasePart") ? child : undefined;
}

export interface GaleFx extends InfernoPreviewFx {
	/** Both pauldron tigers roar (1 = full roar, below 1 = growl). */
	roar(strength: number): void;
}

/** Roar hooks by gear folder, so the fan's attack can make the tigers roar. */
const roarByGear = new Map<Folder, (strength: number) => void>();
export function galeRoar(gear: Folder, strength: number): void {
	roarByGear.get(gear)?.(strength);
}

export function createGaleFx(avatar: Model, gear: Folder, parent: Instance): GaleFx {
	const torso = avatar.FindFirstChild("UpperTorso") as BasePart;
	const u = math.clamp(torso.Size.X / 1.9, 0.4, 2.2);
	const root = new Instance("Folder");
	root.Name = "GaleFxEffects";
	root.Parent = parent;

	// Glowing eyes: neon slits welded on the helmet mask. EyeInner / EyeOuter (Vector3 fractions of helmet Size, x mirrored)
	// are the two ends of each slit on the mask surface; the helmet template carries them.
	const helmet = findPart(gear, "OutfitMesh_helmet");
	const inner = helmet?.GetAttribute("EyeInner");
	const outer = helmet?.GetAttribute("EyeOuter");
	const eyeLights: PointLight[] = [];
	if (helmet !== undefined && typeIs(inner, "Vector3") && typeIs(outer, "Vector3")) {
		const hs = helmet.Size;
		const depth = 0.02 * hs.Z;
		for (const side of [-1, 1]) {
			const from = new Vector3(side * inner.X, inner.Y, inner.Z).mul(hs);
			const to = new Vector3(side * outer.X, outer.Y, outer.Z).mul(hs);
			const along = to.sub(from).Unit;
			const flat = new Vector3(0, 0, 1);
			const normal = flat.sub(along.mul(flat.Dot(along))).Unit;
			const slit = CFrame.fromMatrix(from.Lerp(to, 0.5), along, normal.Cross(along), normal);
			const length = to.sub(from).Magnitude;
			const eye = eyePart(helmet, root, "GaleEye", slit, new Vector3(length, 0.05 * hs.Y, depth), EYE_CORE, 0);
			eyePart(helmet, root, "GaleEyeHalo", slit.mul(new CFrame(0, 0, 0.002)), new Vector3(length * 1.15, 0.06 * hs.Y, depth), EYE_GLOW, 0.65);
			const light = new Instance("PointLight");
			light.Name = "GaleEyeLight";
			light.Color = EYE_GLOW;
			light.Range = 1.5;
			light.Brightness = 1.5;
			light.Shadows = false;
			light.Parent = eye;
			eyeLights.push(light);
		}
	}

	// Antique gold gauntlets: the hands must read against the black armour and the fan.
	for (const name of [OUTFIT_HAND_LEFT, OUTFIT_HAND_RIGHT]) {
		const hand = gear.FindFirstChild(name, true);
		if (hand?.IsA("BasePart")) hand.Color = Color3.fromRGB(186, 144, 58);
	}

	// Pauldron tigers.
	const tigers: TigerHead[] = [];
	["OutfitMesh_shoulder_left", "OutfitMesh_shoulder_right"].forEach((name, i) => {
		const shoulder = findPart(gear, name);
		if (shoulder !== undefined) tigers.push(createTigerHead(shoulder, i * 0.8));
	});
	const roar = (strength: number): void => {
		for (const tiger of tigers) tiger.roar(strength);
	};
	roarByGear.set(gear, roar);

	// Cyclone: one spinning carrier per tier with its ribbons and, on two tiers, feathers thrown off the rim.
	const feathers: ParticleEmitter[] = [];
	const tiers: Tier[] = TIERS.map((tier, index) => {
		const part = carrierPart(root, "GaleCyclone");
		const arcs: WindArc[] = [];
		for (let i = 0; i < tier.arcs; i++) {
			arcs.push(windArc(part, (i * 2 * math.pi) / tier.arcs, math.rad(125), index === 1 && i === 1 ? GOLD_COLOR : WIND_COLOR));
		}
		if (index === 0 || index === 2) {
			feathers.push(featherEmitter(point(part, new CFrame(tier.r * u, 0, 0)), FEATHER_RATE, u));
		}
		return { part, arcs, angle: index * 1.7, index };
	});

	// Ground: the swirl disc, gold dust lifting off it, and low wisps while running.
	const floor = carrierPart(root, "GaleFloor");
	const floorPoint = point(floor);
	const swirl = groundSwirl(floorPoint, 2, seq([0, 2.6 * u], [1, 5.2 * u]), 1.3, -200);
	const shock = groundSwirl(floorPoint, 0, seq([0, 2 * u], [1, 15 * u]), 0.7, -420);
	shock.LightEmission = 0.8;
	const dust = windEmitter(floor, "GaleGoldDust", GLOW_DOT, GOLD_COLOR, DUST_RATE, 1);
	floor.Size = new Vector3(3.2 * u, 0.2, 3.2 * u);
	dust.Size = seq([0, 0], [0.2, 0.09 * u], [1, 0]);
	dust.Lifetime = new NumberRange(1, 1.8);
	dust.Speed = new NumberRange(1.2 * u, 2.6 * u);
	dust.EmissionDirection = Enum.NormalId.Top;
	const wisps = windEmitter(floor, "GaleRunWisp", WISP, WIND_COLOR, 0, 0.3);
	wisps.Size = seq([0, 0.6 * u], [1, 2.2 * u]);
	wisps.Transparency = seq([0, 1], [0.2, 0.55], [1, 1]);
	wisps.Lifetime = new NumberRange(0.4, 0.7);
	wisps.Speed = new NumberRange(0.5 * u, 1.2 * u);
	wisps.RotSpeed = new NumberRange(-200, 200);
	// Speed streaks: thin wind lines blown backwards past the body while running (the carrier looks along the facing).
	const wake = carrierPart(root, "GaleWake");
	wake.Size = new Vector3(2.6 * u, 4 * u, 0.2);
	const streaks = windEmitter(wake, "GaleSpeedStreak", DASH, WIND_COLOR, 0, 0.6);
	streaks.EmissionDirection = Enum.NormalId.Back;
	streaks.Orientation = Enum.ParticleOrientation.VelocityParallel;
	streaks.Rotation = new NumberRange(90, 90);
	streaks.Size = seq([0, 0.6 * u], [1, 1.3 * u]);
	streaks.Transparency = seq([0, 1], [0.2, 0.35], [1, 1]);
	streaks.Lifetime = new NumberRange(0.25, 0.4);
	streaks.Speed = new NumberRange(10 * u, 16 * u);
	streaks.SpreadAngle = new Vector2(3, 3);

	// Cape: swings about its top edge like the lightning cape (optional, nothing happens when the clone is missing).
	const cape = findPart(gear, "OutfitMesh_cape");
	const capeWeld = cape?.FindFirstChildWhichIsA("Weld");
	const capeBase = capeWeld?.C0;
	const capeHalf = cape !== undefined ? cape.Size.Y / 2 : 0;

	let burstAge = math.huge;
	let calm = 0;
	let time = 0;
	let capeLift = 0;
	let capeBlend = 0;
	let runBlend = 0;
	let destroyed = false;

	/** Kickoff / goal: roar, shockwave, feather storm, and the cyclone swells into a tornado for BURST_SECONDS. */
	function burst(): void {
		burstAge = 0;
		roar(1);
		shock.Emit(2);
		dust.Emit(30);
		for (const feather of feathers) feather.Emit(18);
	}

	return {
		roar(power) {
			roar(power);
		},
		frame(dt, foot, facing, running) {
			if (destroyed) return;
			syncInfernoBody(gear);
			time += dt;
			burstAge += dt;
			runBlend += ((running ? 1 : 0) - runBlend) * math.min(1, dt * 5);
			const b = math.clamp(burstAge / BURST_SECONDS, 0, 1);
			const boost = b < 1 ? math.clamp(b / 0.15, 0, 1) * (1 - b) * (1 - b) * 1.4 : 0;
			// While the fan is swung (gear attribute FanCasting) the cyclone thins out so the pose reads.
			const casting = gear.GetAttribute("FanCasting") === true;
			calm += ((casting ? 1 : 0) - calm) * math.min(1, dt * (casting ? 30 : 4));
			const center = torso.Position;
			const stand = math.clamp(center.Y - foot.Y, 2 * u, 6 * u);
			for (const tier of tiers) {
				const def = TIERS[tier.index];
				tier.angle += def.spin * (1 + 0.6 * runBlend + 2 * boost) * dt;
				const pulse = 1 + 0.06 * math.sin(time * 1.7 + tier.index * 1.3);
				const radius = def.r * u * pulse * (1 + boost * (0.35 + 0.3 * tier.index));
				for (const arc of tier.arcs) {
					shapeArc(arc, radius, def.rise * u * (1 + boost), def.width * u * (1 + 1.2 * boost) * (1 - 0.6 * calm));
					arc.beam.Brightness = 3 - 2.2 * calm;
				}
				const tilt = 0.12 * math.sin(time * 1.1 + tier.index * 2);
				tier.part.CFrame = new CFrame(center.add(new Vector3(0, def.y * stand * (1 + 0.25 * boost), 0)))
					.mul(CFrame.Angles(tilt, 0, 0.1 - tilt * 0.6))
					.mul(CFrame.Angles(0, -tier.angle, 0));
			}
			floor.CFrame = new CFrame(center.add(new Vector3(0, 0.12 - stand, 0)));
			const ahead = facing.Magnitude > 0.01 ? facing : torso.CFrame.LookVector;
			wake.CFrame = CFrame.lookAt(center.add(ahead.Unit.mul(1.2 * u)), center.add(ahead.Unit.mul(3 * u)));
			swirl.Rate = 2 + 2 * runBlend + 5 * boost;
			wisps.Rate = 14 * runBlend + 20 * boost;
			streaks.Rate = running ? 16 : 0;
			for (const feather of feathers) feather.Rate = FEATHER_RATE * (1 + runBlend + 6 * boost);
			for (const tiger of tigers) tiger.frame(dt);
			for (const light of eyeLights) light.Brightness = 1.5 + 0.4 * math.sin(time * 9) + 2 * boost;

			// Cape: the same idle sway and running lift / flutter as the lightning cape, eased so it never snaps.
			if (capeWeld !== undefined && capeBase !== undefined) {
				const ease = math.min(1, dt * CAPE_EASE);
				capeLift += ((running ? CAPE_RUN_LIFT : 0) - capeLift) * ease;
				capeBlend += ((running ? 1 : 0) - capeBlend) * ease;
				const flutter = CAPE_RUN_FLUTTER * capeBlend * math.sin(time * 2 * math.pi * CAPE_FLUTTER_HZ);
				const sway = CAPE_IDLE_SWAY * math.sin(time * 2 * math.pi * CAPE_IDLE_HZ);
				const hinge = new CFrame(0, capeHalf, 0);
				const capeShift = gear.GetAttribute("CapeShift");
				const shift = typeIs(capeShift, "Vector3") ? new CFrame(capeShift) : new CFrame();
				const lungeLift = gear.GetAttribute("CapeLift");
				const extraLift = typeIs(lungeLift, "number") ? lungeLift : 0;
				capeWeld.C0 = shift.mul(capeBase).mul(hinge).mul(CFrame.Angles(-(capeLift + flutter + extraLift), 0, sway)).mul(hinge.Inverse());
			}
		},
		entrance() {
			if (destroyed) return;
			burst();
		},
		goal() {
			if (destroyed) return;
			burst();
		},
		destroy() {
			if (destroyed) return;
			destroyed = true;
			roarByGear.delete(gear);
			for (const tiger of tigers) tiger.destroy();
			releaseInfernoBody(gear);
			root.Destroy();
		},
	};
}
