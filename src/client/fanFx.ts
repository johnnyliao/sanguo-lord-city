/**
 * Gale outfit's feather fan (虎風 magic fan, right hand): faint green motes on the feathers, and a cast on every normal attack:
 * the procedural fan sweep (fanPose.ts), roaring pauldron tigers, and one qi shot (galeQi.ts). In a match (`nativeAttack`) the
 * sim's windpuff is the shot and lordFx draws it; the try-on flies its own.
 */
import { impactShake } from "./bladeAttack";
import { weaponRoot } from "./dragonBlade";
import { galeRoar } from "./galeFx";
import { createFanPose, FAN_RELEASE } from "./fanPose";
import { createQiBall, qiImpact, qiMuzzle, type QiBall } from "./galeQi";
import { carrierPart, groundSwirl, point, seq } from "./galeWind";
import { attachOn, GLOW_DOT } from "./lightningPreviewFx";
import { OUTFIT_BODY } from "./warlordRig";
import { attachWarlordWeapon, type WeaponDef } from "./warlordWeapons";
import type { WeaponFx } from "./weaponFx";

const FAN_COLOR = new ColorSequence([
	new ColorSequenceKeypoint(0, Color3.fromRGB(235, 255, 240)),
	new ColorSequenceKeypoint(1, Color3.fromRGB(90, 230, 150)),
]);
const MOTE_ALPHA = new NumberSequence([new NumberSequenceKeypoint(0, 0.3), new NumberSequenceKeypoint(1, 1)]);
const MOTE_SIZE = new NumberSequence([new NumberSequenceKeypoint(0, 0.3), new NumberSequenceKeypoint(1, 0.05)]);
const SWING_ALPHA = new NumberSequence([new NumberSequenceKeypoint(0, 0.5), new NumberSequenceKeypoint(1, 1)]);
/** Mote points along the feathers (fractions of the fan's Size.Y) and the idle rate per point (running doubles it). */
const MOTE_HEIGHTS = [0, 0.2, 0.4];
const MOTE_RATE = 1.5;
const MOTE_LIGHT_EMISSION = 0.6;
const BURST_EMIT = 12;
/** Seconds from the attack to the wind crescent leaving the chest. */
const CAST_DELAY = FAN_RELEASE;
/** Fan trail length of the swing, in seconds. */
const SWING_SECONDS = 0.35;
const SWING_LIFETIME = 0.25;
/** Try-on shot: flight distance (unit scale) and time. In a match the sim's windpuff is the shot (lordFx draws it). */
const SHOT_DISTANCE = 9;
const SHOT_SECONDS = 0.42;

/** Fan FX for the lord's right hand. `nativeAttack`: in a match, where the sim fires the shot. */
export function createFanFx(weapon: WeaponDef, avatar: Model, gear: Folder, parent: Instance, nativeAttack: boolean): WeaponFx | undefined {
	// Same as the other lord FX: the torso is always there on a rig (no narrowing needed inside the helper functions below).
	const torso = avatar.FindFirstChild("UpperTorso") as BasePart;
	const fan = attachWarlordWeapon(gear, weapon, "WarlordFan");
	if (fan === undefined) return undefined;

	const root = new Instance("Folder");
	root.Name = "WarlordFanEffects";
	root.Parent = parent;
	const owned: Instance[] = [weaponRoot(fan)];

	// Idle motes: faint green sparks on the feather span.
	const motes: ParticleEmitter[] = [];
	for (const height of MOTE_HEIGHTS) {
		const point = attachOn(fan, new Vector3(0, fan.Size.Y * height, 0), owned);
		const mote = new Instance("ParticleEmitter");
		mote.Name = "GaleFanMote";
		mote.Texture = GLOW_DOT;
		mote.Color = FAN_COLOR;
		mote.LightEmission = MOTE_LIGHT_EMISSION;
		mote.LightInfluence = 0;
		mote.Transparency = MOTE_ALPHA;
		mote.Size = MOTE_SIZE;
		mote.Lifetime = new NumberRange(0.5, 0.9);
		mote.Speed = new NumberRange(0.5, 1.5);
		mote.SpreadAngle = new Vector2(180, 180);
		mote.Rate = MOTE_RATE;
		mote.Parent = point;
		motes.push(mote);
	}

	// Swing trail on the fan's outer edge (enabled only during an attack).
	const edgeLeft = attachOn(fan, new Vector3(0, 0.42 * fan.Size.Y, 0), owned);
	const edgeRight = attachOn(fan, new Vector3(0, 0.5 * fan.Size.Y, 0), owned);
	const swing = new Instance("Trail");
	swing.Name = "GaleFanSwing";
	swing.Attachment0 = edgeLeft;
	swing.Attachment1 = edgeRight;
	swing.Color = FAN_COLOR;
	swing.Transparency = SWING_ALPHA;
	swing.LightEmission = MOTE_LIGHT_EMISSION;
	swing.LightInfluence = 0;
	swing.Lifetime = SWING_LIFETIME;
	swing.FaceCamera = true;
	swing.WidthScale = seq([0, 1], [1, 0]);
	swing.Enabled = false;
	swing.Parent = root;

	const u = math.clamp(torso.Size.X / 1.9, 0.4, 2.2);
	const body = gear.FindFirstChild(OUTFIT_BODY);
	const pose = body?.IsA("Model") ? createFanPose(gear, body, fan) : undefined;
	let shot: QiBall | undefined;
	let shotAge = 0;
	let hitAge = math.huge;
	// Cast shockwave on the ground under the lord.
	const castFloor = carrierPart(root, "GaleCastFloor");
	const castShock = groundSwirl(point(castFloor), 0, seq([0, 1.5 * u], [1, 9 * u]), 0.45, -500);
	let castOrigin = Vector3.zero;
	let castDir = new Vector3(0, 0, -1);

	let castIn = -1;
	let swingLeft = 0;
	let destroyed = false;

	/** The qi leaves the fan: muzzle flash, ground ring, and (try-on only) the shot itself. */
	function release(): void {
		const look = torso.CFrame.LookVector;
		const flat = new Vector3(look.X, 0, look.Z);
		castDir = flat.Magnitude > 0.01 ? flat.Unit : new Vector3(0, 0, -1);
		castOrigin = torso.Position.add(castDir.mul(3 * u));
		qiMuzzle(root, castOrigin, castDir, 0.8 * u);
		castFloor.CFrame = new CFrame(torso.Position.add(new Vector3(0, -3.95 * u, 0)));
		castShock.Emit(1);
		if (nativeAttack) return;
		shot?.destroy();
		shot = createQiBall(root, 0.8 * u);
		shotAge = 0;
	}

	function stepShot(dt: number): void {
		hitAge += dt;
		if (shot === undefined) return;
		shotAge += dt;
		const pos = castOrigin.add(castDir.mul(SHOT_DISTANCE * u * math.min(1, shotAge / SHOT_SECONDS)));
		shot.step(dt, pos, castDir);
		if (shotAge < SHOT_SECONDS) return;
		shot.destroy();
		shot = undefined;
		hitAge = 0;
		qiImpact(root, pos, castDir, 0.8 * u, torso.Position.Y - 4.05 * u);
	}

	return {
		kind: "fan",
		frame(dt, running) {
			if (destroyed) return;
			pose?.setRunning(running);
			const level = running ? 2 : 1;
			for (const mote of motes) mote.Rate = MOTE_RATE * level;
			if (castIn >= 0) {
				castIn -= dt;
				if (castIn < 0) {
					castIn = -1;
					release();
				}
			}
			if (swingLeft > 0) {
				swingLeft -= dt;
				if (swingLeft <= 0) {
					swing.Enabled = false;
					gear.SetAttribute("FanCasting", undefined);
				}
			}
			stepShot(dt);
		},
		entrance() {
			if (destroyed) return;
			for (const mote of motes) mote.Emit(BURST_EMIT);
		},
		goal() {
			if (destroyed) return;
			for (const mote of motes) mote.Emit(BURST_EMIT);
		},
		attack() {
			if (destroyed) return;
			pose?.cast();
			galeRoar(gear, 0.9);
			gear.SetAttribute("FanCasting", true);
			castIn = CAST_DELAY;
			swingLeft = SWING_SECONDS;
			swing.Enabled = true;
		},
		impactShake() {
			return impactShake(hitAge);
		},
		destroy() {
			if (destroyed) return;
			destroyed = true;
			pose?.destroy();
			shot?.destroy();
			for (const item of owned) item.Destroy();
			root.Destroy();
		},
	};
}
