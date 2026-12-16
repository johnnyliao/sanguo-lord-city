/**
 * Lightning spear thrust impact FX: charge at the tip, release streak and bolt, impact burst at full reach (soft spark ring,
 * cone sparks, flash, camera kick) and a few sparks that drop while the spear comes back. Timeline follows spearPose.thrust()
 * (same os.clock, same u breakpoints). Everything is pooled: parts and emitters are created once and reused, so nothing is left
 * behind after a thrust. No untextured solid block is visible: hosts are invisible, every glow is a textured emitter / trail.
 */
import { shake } from "./camera";
import { createBoltPool, type BoltPool } from "./boltFx";
import { getTimeScale } from "./fx";
import { BEAM_1, GLOW_DOT } from "./lightningPreviewFx";

/** Thrust u breakpoints from spearPose.ts thrustOffset(): wind-up ends / full reach reached / spear starts to return. */
const U_RELEASE = 0.27;
const U_PEAK = 0.47;
const U_RETURN = 0.6;
/** Charge window before the release (seconds). */
const CHARGE_SECONDS = 0.08;
const FLASH_SECONDS = 0.1;
const FLASH_BRIGHTNESS = 9;
const CHARGE_BRIGHTNESS = 6;
const TRAIL_SECONDS = 0.11;
const SHAKE_AMP = 0.28;
const SHAKE_SECONDS = 0.14;

const CORE = Color3.fromRGB(235, 245, 255);
const BLUE = Color3.fromRGB(110, 185, 255);
const SPARK_COLOR = new ColorSequence([
	new ColorSequenceKeypoint(0, Color3.fromRGB(245, 250, 255)),
	new ColorSequenceKeypoint(0.5, BLUE),
	new ColorSequenceKeypoint(1, Color3.fromRGB(40, 110, 255)),
]);

export interface SpearImpact {
	/** Starts a thrust timeline now (os.clock). `localPlayer`: the camera kick only plays for the local lord. */
	trigger(localPlayer: boolean): void;
	frame(dt: number): void;
	destroy(): void;
}

/** Invisible anchored host for emitters / lights (never seen itself). */
function host(name: string, parent: Instance, size: Vector3): Part {
	const p = new Instance("Part");
	p.Name = name;
	p.Size = size;
	p.Anchored = true;
	p.CanCollide = false;
	p.CanTouch = false;
	p.CanQuery = false;
	p.CastShadow = false;
	p.Massless = true;
	p.Transparency = 1;
	p.Parent = parent;
	return p;
}

function sprite(parent: Instance, name: string): ParticleEmitter {
	const e = new Instance("ParticleEmitter");
	e.Name = name;
	e.Texture = GLOW_DOT;
	e.Color = SPARK_COLOR;
	e.LightEmission = 1;
	e.LightInfluence = 0;
	e.Transparency = new NumberSequence(0, 1);
	e.Rate = 0;
	e.Parent = parent;
	return e;
}

/** `spear` is the weapon part; spearStart / spearEnd the spearhead span in its local space; `scale` the avatar scale; `seconds` the thrust duration. */
export function createSpearImpact(spear: BasePart, spearStart: Vector3, spearEnd: Vector3, scale: number, seconds: number, parent: Instance, owned: Instance[]): SpearImpact {
	const folder = new Instance("Folder");
	folder.Name = "SpearImpactFx";
	folder.Parent = parent;
	const bolts: BoltPool = createBoltPool(folder);
	const axisLocal = spearEnd.sub(spearStart).Magnitude > 0.001 ? spearEnd.sub(spearStart).Unit : new Vector3(0, 1, 0);

	// Tip-bound pieces (ride on the spear): charge cloud with inward sparks + light, thin streak trail, drop sparks.
	const tip = new Instance("Part");
	tip.Name = "SpearImpactTip";
	tip.Size = new Vector3(2.4, 2.4, 2.4).mul(scale);
	tip.Transparency = 1;
	tip.CanCollide = false;
	tip.CanTouch = false;
	tip.CanQuery = false;
	tip.CastShadow = false;
	tip.Massless = true;
	tip.CFrame = spear.CFrame.mul(new CFrame(spearEnd));
	const tipWeld = new Instance("Weld");
	tipWeld.Part0 = spear;
	tipWeld.Part1 = tip;
	tipWeld.C0 = new CFrame(spearEnd);
	tipWeld.Parent = tip;
	tip.Parent = spear;
	owned.push(tip);

	const chargeSparks = sprite(tip, "SpearChargeSparks");
	chargeSparks.Shape = Enum.ParticleEmitterShape.Sphere;
	chargeSparks.ShapeStyle = Enum.ParticleEmitterShapeStyle.Surface;
	chargeSparks.ShapeInOut = Enum.ParticleEmitterShapeInOut.Inward;
	chargeSparks.Size = new NumberSequence(0.35 * scale, 0.1 * scale);
	chargeSparks.Lifetime = new NumberRange(0.06, 0.09);
	chargeSparks.Speed = new NumberRange(14 * scale, 22 * scale);
	chargeSparks.SpreadAngle = new Vector2(0, 0);

	const chargeLight = new Instance("PointLight");
	chargeLight.Name = "SpearChargeLight";
	chargeLight.Color = BLUE;
	chargeLight.Range = 9;
	chargeLight.Shadows = false;
	chargeLight.Brightness = 0;
	chargeLight.Enabled = false;
	chargeLight.Parent = tip;

	const dropSparks = sprite(tip, "SpearDropSparks");
	dropSparks.Size = new NumberSequence(0.3 * scale, 0.1 * scale);
	dropSparks.Lifetime = new NumberRange(0.45, 0.75);
	dropSparks.Speed = new NumberRange(1, 5);
	dropSparks.SpreadAngle = new Vector2(180, 180);
	dropSparks.Drag = 1;
	dropSparks.Acceleration = new Vector3(0, -32, 0);

	// Streak: a thin textured ribbon. Both attachments sit at the tip, a small gap apart ACROSS the shaft (not along it), so the
	// swept ribbon is a bright line behind the tip, not a flat sheet along the thrust direction.
	let across = axisLocal.Cross(Vector3.xAxis);
	if (across.Magnitude < 0.1) across = axisLocal.Cross(Vector3.zAxis);
	across = across.Unit;
	const trailA = new Instance("Attachment");
	trailA.Position = spearEnd.add(across.mul(0.12 * scale));
	trailA.Parent = spear;
	const trailB = new Instance("Attachment");
	trailB.Position = spearEnd.sub(across.mul(0.12 * scale));
	trailB.Parent = spear;
	owned.push(trailA, trailB);
	const trail = new Instance("Trail");
	trail.Name = "SpearThrustTrail";
	trail.Texture = BEAM_1;
	trail.TextureMode = Enum.TextureMode.Stretch;
	trail.Attachment0 = trailA;
	trail.Attachment1 = trailB;
	trail.Lifetime = TRAIL_SECONDS;
	trail.MinLength = 0.02;
	trail.LightEmission = 1;
	trail.LightInfluence = 0;
	trail.FaceCamera = true;
	trail.Color = new ColorSequence(CORE, BLUE);
	trail.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.3), new NumberSequenceKeypoint(1, 1)]);
	trail.Enabled = false;
	trail.Parent = spear;
	owned.push(trail);

	// World-space impact hosts, placed at the tip at the peak. Y axis = thrust direction.
	const anchor = host("SpearImpactAnchor", folder, new Vector3(0.2, 0.2, 0.2));
	const cone = sprite(anchor, "SpearImpactCone");
	cone.Size = new NumberSequence(0.4 * scale, 0.1 * scale);
	cone.Lifetime = new NumberRange(0.15, 0.3);
	cone.Speed = new NumberRange(24 * scale, 46 * scale);
	cone.SpreadAngle = new Vector2(22, 22);
	cone.EmissionDirection = Enum.NormalId.Top;
	cone.Drag = 2;
	const flashDot = sprite(anchor, "SpearImpactFlashDot");
	flashDot.Size = new NumberSequence(6 * scale, 0);
	flashDot.Lifetime = new NumberRange(0.08, 0.08);
	flashDot.Speed = new NumberRange(0, 0);
	flashDot.Color = new ColorSequence(CORE);
	flashDot.Transparency = new NumberSequence(0, 0.6);
	const flash = new Instance("PointLight");
	flash.Name = "SpearImpactFlash";
	flash.Color = CORE;
	flash.Range = 16;
	flash.Shadows = false;
	flash.Brightness = 0;
	flash.Enabled = false;
	flash.Parent = anchor;

	// Ring: a disc emitter (disc plane = host XZ plane, i.e. perpendicular to the thrust) bursting soft glow dots outward.
	const ringHost = host("SpearImpactRingHost", folder, new Vector3(1.4 * scale, 0.2, 1.4 * scale));
	const ring = sprite(ringHost, "SpearImpactRing");
	ring.Shape = Enum.ParticleEmitterShape.Disc;
	ring.ShapeStyle = Enum.ParticleEmitterShapeStyle.Surface;
	ring.ShapeInOut = Enum.ParticleEmitterShapeInOut.Outward;
	ring.Size = new NumberSequence(0.55 * scale, 0.15 * scale);
	ring.Lifetime = new NumberRange(0.15, 0.2);
	ring.Speed = new NumberRange(34 * scale, 42 * scale);
	ring.SpreadAngle = new Vector2(0, 0);
	ring.Drag = 4;

	let start = -math.huge;
	let step = 0;
	let flashAge = math.huge;
	let localLord = false;
	let destroyed = false;
	let lastTimeScale = 1;

	const tipWorld = (): Vector3 => spear.CFrame.PointToWorldSpace(spearEnd);
	const forwardWorld = (): Vector3 => spear.CFrame.VectorToWorldSpace(axisLocal);
	const stamp = (name: string): void => {
		folder.SetAttribute(name, os.clock() - start);
	};

	function place(fwd: Vector3, pos: Vector3): CFrame {
		let side = fwd.Cross(Vector3.yAxis);
		if (side.Magnitude < 0.01) side = Vector3.xAxis;
		side = side.Unit;
		return CFrame.fromMatrix(pos, side, fwd, side.Cross(fwd));
	}

	return {
		trigger(localPlayer) {
			if (destroyed) return;
			start = os.clock();
			step = 0;
			localLord = localPlayer;
			chargeLight.Enabled = false;
			trail.Enabled = false;
		},
		frame(realDt) {
			if (destroyed) return;
			// QA slow motion (fx.setTimeScale, shared with the blade FX): the FX clocks and emitters slow down with it.
			const timeScale = getTimeScale();
			const dt = realDt * timeScale;
			if (timeScale !== lastTimeScale) {
				lastTimeScale = timeScale;
				for (const e of [chargeSparks, dropSparks, cone, flashDot, ring]) e.TimeScale = timeScale;
			}
			bolts.update(dt);
			if (flashAge !== math.huge) {
				flashAge += dt;
				const k = 1 - flashAge / FLASH_SECONDS;
				if (k <= 0) {
					flash.Brightness = 0;
					flash.Enabled = false;
					flashAge = math.huge;
				} else {
					flash.Brightness = FLASH_BRIGHTNESS * k;
				}
			}
			if (step >= 5) return;
			const t = os.clock() - start;
			const release = U_RELEASE * seconds;
			const peak = U_PEAK * seconds;
			const chargeAt = math.max(release - CHARGE_SECONDS, 0);
			if (step === 0 && t >= chargeAt) {
				step = 1;
				chargeLight.Enabled = true;
				chargeSparks.Emit(10);
				stamp("FxCharge");
			}
			if (step === 1) {
				chargeLight.Brightness = CHARGE_BRIGHTNESS * math.clamp((t - chargeAt) / CHARGE_SECONDS, 0, 1);
				if (t >= chargeAt + 0.04 && t < release) chargeSparks.Emit(1);
			}
			// Release: thin streak and forward bolts.
			if (step === 1 && t >= release) {
				step = 2;
				chargeLight.Enabled = false;
				chargeLight.Brightness = 0;
				trail.Enabled = true;
				const fwd = forwardWorld();
				const at = tipWorld();
				bolts.bolt(at.sub(fwd.mul(0.6 * scale)), at.add(fwd.mul(8 * scale)), { core: 0.09 * scale, life: 0.1, segments: 8, forks: 1 });
				bolts.bolt(at, at.add(fwd.mul(11 * scale)), { core: 0.07 * scale, life: 0.08, segments: 10, forks: 0 });
				stamp("FxRelease");
			}
			// Impact at full reach.
			if (step === 2 && t >= peak) {
				step = 3;
				const fwd = forwardWorld();
				const at = tipWorld();
				anchor.CFrame = place(fwd, at);
				ringHost.CFrame = place(fwd, at);
				cone.Emit(18);
				flashDot.Emit(1);
				ring.Emit(46);
				flash.Enabled = true;
				flash.Brightness = FLASH_BRIGHTNESS;
				flashAge = 0;
				if (localLord) shake(SHAKE_AMP, SHAKE_SECONDS);
				folder.SetAttribute("FxPeakTip", at);
				stamp("FxPeak");
			}
			// Trail off once the ribbon has swept the thrust.
			if (step >= 3 && trail.Enabled && t >= peak + 0.05) trail.Enabled = false;
			// Sparks fall off the tip as the spear returns.
			if (step === 3 && t >= U_RETURN * seconds) {
				step = 4;
				dropSparks.Emit(6);
				stamp("FxDrop1");
			}
			if (step === 4 && t >= (U_RETURN + 0.16) * seconds) {
				step = 5;
				dropSparks.Emit(4);
				stamp("FxDrop2");
			}
		},
		destroy() {
			if (destroyed) return;
			destroyed = true;
			bolts.destroy();
			folder.Destroy();
		},
	};
}
