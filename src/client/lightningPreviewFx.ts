/** Violet lightning outfit for the fitting-room preset: textured arcs, bolts and beams focused on the lion mouths, the cape hem and the soles, a sky strike at the feet on bursts, glowing eyes, and a cape that flutters. */
import { releaseInfernoBody, syncInfernoBody } from "./infernoArmor";
import type { InfernoPreviewFx } from "./infernoPreviewFx";
import { createAimedBeams, createBeam, flipbookEmitter, grow, rand, rerollBeam, spriteEmitter } from "./lightningTextures";
import type { AimedBeam, BeamSlots, Rated } from "./lightningTextures";

export type LightningPreviewFx = InfernoPreviewFx;

const ReplicatedStorage = game.GetService("ReplicatedStorage");

/** Lightning textures (Image assets, glow in alpha; used with LightEmission 1). */
export const BOLT_FLIP = "rbxassetid://115066300272871";
export const ARC_FLIP = "rbxassetid://136745086023195";
export const BEAM_1 = "rbxassetid://133439931134593";
export const BEAM_2 = "rbxassetid://74685967278862";
export const BEAM_3 = "rbxassetid://139532164070831";
export const GROUND = "rbxassetid://123917128764892";
export const GLOW_DOT = "rbxassetid://73499325856149";
const BEAM_TEXTURES = [BEAM_1, BEAM_2, BEAM_3];

/** Legacy eye spot as a fraction of the helmet clone's Size. Not used by the visor strips; kept so existing references still work. */
export const EYE_OFFSET = new Vector3(0.11, -0.12, -0.6);
/** Legacy eye glow diameter in studs. Not used by the visor strips; kept so existing references still work. */
export const EYE_SIZE = 0.35;
/** Visor strip defaults (helmet template attributes EyeY, EyeInner, EyeOuter, EyeTilt, EyeHeight, EyeFront override them). */
/** Strip height as a fraction of the helmet's Size.Y from its centre (negative = below centre). */
export const EYE_Y = -0.14;
/** Inner end of each strip as a fraction of Size.X from the centre. */
export const EYE_INNER = 0.02;
/** Outer end of each strip as a fraction of Size.X from the centre. */
export const EYE_OUTER = 0.28;
/** How far the outer end sits above the inner end, as a fraction of Size.Y (V shape). */
export const EYE_TILT = 0.02;
/** Strip thickness in studs. */
export const EYE_HEIGHT = 0.09;
/** Studs the strip is pushed in front of the visor surface. */
export const EYE_FRONT = 0.03;
/** Unused since the visor eyes became solid neon parts. Kept so existing references still work. */
export const EYE_IMAGE = GLOW_DOT;
const EYE_PULSE_HZ = 1.5;
/** Max transparency of the eye slit during its 1.5 Hz breathing (0 to this value). */
const EYE_PULSE_DEPTH = 0.15;

/** Lion mouth on each pauldron clone: a fraction of the clone's Size (the mouth faces the pauldron's local -Z, outward). */
export const MOUTH_OFFSET = new Vector3(0, -0.15, -0.5);
/** Cape hem: attachments run along the bottom edge from -CAPE_EDGE_SPAN to +CAPE_EDGE_SPAN of Size.X. */
const CAPE_EDGE_COUNT = 5;
const CAPE_EDGE_SPAN = 0.45;
/** Cape flutter in radians: gentle idle side sway, running back lift, and running flutter on top of the lift. */
export const CAPE_IDLE_SWAY = (3 * math.pi) / 180;
export const CAPE_RUN_LIFT = (30 * math.pi) / 180;
export const CAPE_RUN_FLUTTER = (6 * math.pi) / 180;
const CAPE_IDLE_HZ = 0.5;
const CAPE_FLUTTER_HZ = 3;
/** How fast the cape eases toward its idle or running pose (per second, exponential). */
const CAPE_EASE = 3;
/** Helmet plume flutter in radians: softer and lighter than the cape. Idle side sway plus a small twist, running back lift and jitter. */
const PLUME_IDLE_SWAY = (8 * math.pi) / 180;
const PLUME_IDLE_TWIST = (4 * math.pi) / 180;
/** Always-on backward lift so the plume floats away from the helmet back (same direction as the cape's run lift). */
const PLUME_BASE_LIFT = (20 * math.pi) / 180;
/** Idle vertical bob about X, added to the lift. */
const PLUME_BOB = (5 * math.pi) / 180;
const PLUME_RUN_LIFT = (35 * math.pi) / 180;
const PLUME_RUN_JITTER = (8 * math.pi) / 180;
const PLUME_IDLE_HZ = 0.5;
const PLUME_TWIST_HZ = 0.8;
const PLUME_BOB_HZ = 0.7;
const PLUME_JITTER_HZ = 3.5;

const VIOLET = Color3.fromRGB(160, 80, 255);
const FLASH_COLOR = Color3.fromRGB(190, 160, 255);
/** Visor slit colours: near-white cyan core, cyan glow for the tip, halo and light, and a near-black backing. */
const EYE_CORE_COLOR = Color3.fromRGB(200, 245, 255);
const EYE_GLOW_COLOR = Color3.fromRGB(60, 190, 255);
const EYE_BACK_COLOR = Color3.fromRGB(12, 14, 20);
/** Thickness of the eye slit parts (studs, along the visor normal). Thin so the slit has no visible side walls. */
const EYE_DEPTH = 0.015;
/** Slit body height as a fraction of EyeHeight (about 55% of the old 0.6 body). */
const EYE_BODY_RATIO = 0.33;
/** Pointed outer tip: a diamond of this size (fraction of body height) rotated 45 degrees. */
const EYE_TIP_RATIO = 1.1;
/** Soft halo behind the core: slightly larger than the slit, very transparent. */
const EYE_HALO_TRANSPARENCY = 0.7;
const EYE_HALO_RATIO = 2.4;
/** Dark backing plate behind the slit: slightly longer than the slit, hidden inside the recess. */
const EYE_BACK_LENGTH = 1.35;
const EYE_BACK_RATIO = 5;
const sparkColor = new ColorSequence([
	new ColorSequenceKeypoint(0, Color3.fromRGB(235, 245, 255)),
	new ColorSequenceKeypoint(0.5, Color3.fromRGB(120, 220, 255)),
	new ColorSequenceKeypoint(1, VIOLET),
]);
const BEAM_COLOR = new ColorSequence(Color3.fromRGB(245, 235, 255), VIOLET);
const GROUND_COLOR = new ColorSequence(Color3.fromRGB(200, 240, 255), VIOLET);
const sparkSize = new NumberSequence(0.3, 0.15);
const GROUND_OFFSET = 0.05;
const STRIKE_HEIGHT = 40;
const STRIKE_SECONDS = 0.18;
const STRIKE_SWAPS = 3;
const STRIKE_WIDTH = new Vector2(2.5, 3.5);
const STRIKE_CURVE = 3;
const FLASH_SECONDS = 0.15;
const FLASH_BRIGHTNESS = 4;
export const BURST_SECONDS = 1;
export const FADE_SECONDS = 0.4;
export const BURST_EMIT = 12;
/** Textured beams: each focus spot has its own pool. About half are shown at idle, all at running and burst. */
const BEAM_CURVE = 1.5;
const BEAM_WIDTH = new Vector2(0.6, 1.4);
const MOUTH_BEAMS = 3;
const CAPE_BEAMS = 4;
const FOOT_BEAMS = 2;
/** Rates at idle (multiplied by the intensity level). */
const MOUTH_ARC_RATE = 14;
const MOUTH_BOLT_RATE = 3;
const MOUTH_GLOW_RATE = 20;
const CAPE_ARC_RATE = 8;
const CAPE_SPARK_RATE = 4;
const FOOT_ARC_RATE = 12;
const FOOT_CRACK_RATE = 10;
const FOOT_SPARK_RATE = 6;
interface Eye {
	/** Bright neon slit: a full-length tapered body plus a tip over the outer half. */
	mains: BasePart[];
	halo: BasePart;
	light: PointLight;
}

interface EyeTuning {
	y: number;
	inner: number;
	outer: number;
	tilt: number;
	height: number;
	front: number;
}

interface Foot {
	part: BasePart;
	pad: Part;
}

interface FocusBeams {
	slots: BeamSlots;
	count: number;
}

function findPart(parent: Instance, name: string): BasePart | undefined {
	const child = parent.FindFirstChild(name);
	return child?.IsA("BasePart") ? child : undefined;
}

/** Anchored, non-colliding, invisible part that carries a crack emitter, a light or beam endpoints. */
function hiddenPart(parent: Instance, name: string): Part {
	const result = new Instance("Part");
	result.Name = name;
	result.Size = Vector3.one;
	result.Transparency = 1;
	result.Anchored = true;
	result.CanCollide = false;
	result.CanTouch = false;
	result.CanQuery = false;
	result.CastShadow = false;
	result.Parent = parent;
	return result;
}

export function attachOn(host: BasePart, offset: Vector3, owned: Instance[]): Attachment {
	const handle = new Instance("Attachment");
	handle.Position = offset;
	handle.Parent = host;
	owned.push(handle);
	return handle;
}

function helmetNumber(helmet: Instance | undefined, name: string, fallback: number): number {
	const value = helmet?.GetAttribute(name);
	return typeIs(value, "number") ? value : fallback;
}

/** Visor tunables from LookMeshes.lightning_set.helmet: EyeY, EyeInner, EyeOuter, EyeTilt, EyeHeight, EyeFront (numbers). */
function eyeTunables(): EyeTuning {
	const helmet = ReplicatedStorage.FindFirstChild("LookMeshes")?.FindFirstChild("lightning_set")?.FindFirstChild("helmet");
	return {
		y: helmetNumber(helmet, "EyeY", EYE_Y),
		inner: helmetNumber(helmet, "EyeInner", EYE_INNER),
		outer: helmetNumber(helmet, "EyeOuter", EYE_OUTER),
		tilt: helmetNumber(helmet, "EyeTilt", EYE_TILT),
		height: helmetNumber(helmet, "EyeHeight", EYE_HEIGHT),
		front: helmetNumber(helmet, "EyeFront", EYE_FRONT),
	};
}

/** Object-space Z of the helmet's front surface above (x, y), pushed `front` studs out. Falls back to -0.55 * Size.Z when the ray misses. */
function visorZ(host: BasePart, x: number, y: number, front: number): number {
	const hs = host.Size;
	const params = new RaycastParams();
	params.FilterType = Enum.RaycastFilterType.Include;
	params.FilterDescendantsInstances = [host];
	const wasQuery = host.CanQuery;
	host.CanQuery = true;
	const origin = host.CFrame.PointToWorldSpace(new Vector3(x, y, -hs.Z));
	const hit = game.Workspace.Raycast(origin, host.CFrame.VectorToWorldSpace(new Vector3(0, 0, hs.Z * 2)), params);
	host.CanQuery = wasQuery;
	if (hit === undefined) return -0.55 * hs.Z;
	return host.CFrame.PointToObjectSpace(hit.Position).Z - front;
}

/** Neon eye part welded to `host` at the host-space offset `localCF`. Massless, non-colliding, parented under `root`. */
export function eyePart(host: BasePart, root: Instance, name: string, localCF: CFrame, size: Vector3, color: Color3, transparency: number): Part {
	const part = new Instance("Part");
	part.Name = name;
	part.Size = size;
	part.Color = color;
	part.Material = Enum.Material.Neon;
	part.Transparency = transparency;
	part.Anchored = false;
	part.CanCollide = false;
	part.CanTouch = false;
	part.CanQuery = false;
	part.CastShadow = false;
	part.Massless = true;
	part.CFrame = host.CFrame.mul(localCF);
	const weld = new Instance("Weld");
	weld.Part0 = host;
	weld.Part1 = part;
	weld.C0 = localCF;
	weld.Parent = part;
	part.Parent = root;
	return part;
}

/** No-op: the visor eyes are solid neon parts with no glow texture. Kept so existing callers still compile. */
export function setEyeImage(_id: string): void {}

/** Tiny falling glow sparks with the white, cyan and violet ramp. The caller sets its rate and burst values. */
export function sparkEmitter(parent: Instance, rate: number): ParticleEmitter {
	const result = new Instance("ParticleEmitter");
	result.Name = "LightningSpark";
	result.Texture = GLOW_DOT;
	result.Color = sparkColor;
	result.LightEmission = 1;
	result.LightInfluence = 0;
	result.Size = sparkSize;
	result.Transparency = new NumberSequence(0, 1);
	result.Lifetime = new NumberRange(0.2, 0.4);
	result.Speed = new NumberRange(8, 14);
	result.SpreadAngle = new Vector2(180, 180);
	result.Drag = 3;
	result.Acceleration = new Vector3(0, -20, 0);
	result.Rate = rate;
	result.Parent = parent;
	return result;
}

/** Random point on the ground around the pad's centre, between `near` and `far` studs out. */
function aimGround(target: Attachment, near: number, far: number): void {
	const angle = rand(0, 2 * math.pi);
	const reach = rand(near, far);
	target.Position = new Vector3(math.cos(angle) * reach, 0, math.sin(angle) * reach);
}

/** Cape hem neighbour of edge index `index` (never the same point). */
function neighbourIndex(index: number): number {
	if (index <= 0) return 1;
	if (index >= CAPE_EDGE_COUNT - 1) return CAPE_EDGE_COUNT - 2;
	return index + (math.random() < 0.5 ? -1 : 1);
}

export function createLightningPreviewFx(avatar: Model, gear: Folder, stage: Instance): LightningPreviewFx {
	const torso = avatar.FindFirstChild("UpperTorso") as BasePart;
	const head = findPart(avatar, "Head");
	const scale = math.clamp(torso.Size.X / 1.9, 0.52, 1.6);
	const root = new Instance("Folder");
	root.Name = "LightningPreviewEffects";
	root.Parent = stage;

	// Avatar-attached instances are tracked here so destroy() removes them even if the avatar is reused.
	const owned: Instance[] = [];
	const rated: Rated[] = [];
	const focusBeams: FocusBeams[] = [];
	const bloom = new Instance("BloomEffect");
	bloom.Name = "LightningBloom";
	bloom.Intensity = 0.35;
	bloom.Size = 18;
	bloom.Threshold = 0.98;
	bloom.Parent = game.GetService("Lighting");

	// Violet ambient light on the torso, flickering.
	const ambient = new Instance("PointLight");
	ambient.Name = "LightningFx_Light";
	ambient.Color = VIOLET;
	ambient.Range = 6 * scale;
	ambient.Shadows = false;
	ambient.Brightness = 1.5;
	ambient.Parent = torso;
	owned.push(ambient);

	// Sky-strike flash (burst only): an invisible anchor carrying the PointLight, the impact sprites and the impact sparks.
	const flash = hiddenPart(root, "LightningFlash");
	const flashLight = new Instance("PointLight");
	flashLight.Color = FLASH_COLOR;
	flashLight.Range = 40;
	flashLight.Brightness = 0;
	flashLight.Shadows = false;
	flashLight.Parent = flash;
	const impactSparks = sparkEmitter(flash, 0);
	impactSparks.Speed = new NumberRange(12, 20);
	impactSparks.Lifetime = new NumberRange(0.3, 0.5);
	// Strike-only sprites: emitted by strike() and kept out of the rated list so bursts do not stack them.
	const strikeOnly: Rated[] = [];
	const flashBolt = flipbookEmitter(flash, "LightningStrikeBolt", BOLT_FLIP, Enum.ParticleFlipbookMode.Random, sparkColor, strikeOnly, 0);
	flashBolt.Size = grow(14, 10);
	flashBolt.Lifetime = new NumberRange(0.15, 0.2);
	flashBolt.Speed = new NumberRange(0, 0);
	const flashGlow = spriteEmitter(flash, "LightningStrikeGlow", GLOW_DOT, sparkColor, strikeOnly, 0);
	flashGlow.Size = grow(18, 18);
	flashGlow.Lifetime = new NumberRange(0.12, 0.12);
	flashGlow.Speed = new NumberRange(0, 0);
	flashGlow.Brightness = 3;

	// Sky-strike beam: anchored top point (set per strike) to the impact attachment on the flash anchor (2 studs below it).
	const strikeTop = hiddenPart(root, "LightningStrikeTop");
	const strikeTopPoint = attachOn(strikeTop, Vector3.zero, owned);
	const strikeImpact = attachOn(flash, new Vector3(0, -2, 0), owned);
	const strikeBeam = createBeam(root, BEAM_COLOR, strikeTopPoint, strikeImpact);

	// Lion mouths: each pauldron clone carries an Attachment at MOUTH_OFFSET with arcs, bolts spitting outward, a glow core, a light and beams.
	const mouthLights: PointLight[] = [];
	for (const side of [-1, 1]) {
		const host = findPart(gear, side < 0 ? "OutfitMesh_shoulder_left" : "OutfitMesh_shoulder_right");
		if (host === undefined) continue;
		const size = host.Size;
		const mouthPos = new Vector3(MOUTH_OFFSET.X * size.X, MOUTH_OFFSET.Y * size.Y, MOUTH_OFFSET.Z * size.Z);
		const mouth = attachOn(host, mouthPos, owned);

		const arc = flipbookEmitter(mouth, "LightningMouthArc", ARC_FLIP, Enum.ParticleFlipbookMode.OneShot, sparkColor, rated, MOUTH_ARC_RATE);
		arc.Size = grow(1.5 * scale, 3 * scale);
		arc.Lifetime = new NumberRange(0.12, 0.25);
		arc.Speed = new NumberRange(0, 1);
		arc.SpreadAngle = new Vector2(180, 180);

		const bolt = flipbookEmitter(mouth, "LightningMouthBolt", BOLT_FLIP, Enum.ParticleFlipbookMode.Random, sparkColor, rated, MOUTH_BOLT_RATE);
		bolt.Size = grow(4 * scale, 8 * scale);
		bolt.Lifetime = new NumberRange(0.12, 0.2);
		bolt.Speed = new NumberRange(4, 8);
		bolt.SpreadAngle = new Vector2(15, 15);
		bolt.EmissionDirection = Enum.NormalId.Front;

		const core = spriteEmitter(mouth, "LightningMouthGlow", GLOW_DOT, sparkColor, rated, MOUTH_GLOW_RATE);
		core.Size = grow(0.9 * scale, 0.9 * scale);
		core.Lifetime = new NumberRange(0.08, 0.15);
		core.Speed = new NumberRange(0, 0);

		const light = new Instance("PointLight");
		light.Name = "LightningMouthLight";
		light.Color = VIOLET;
		light.Range = 3.5;
		light.Shadows = false;
		light.Brightness = 2;
		light.Parent = mouth;
		mouthLights.push(light);

		// Beams from the mouth out and down, 1.5 to 3.5 studs away (outward is -Z in the pauldron's local space).
		const specs: AimedBeam[] = [];
		for (let i = 0; i < MOUTH_BEAMS; i++) {
			specs.push({
				from: mouth,
				to: attachOn(host, mouthPos, owned),
				aim: (target) => {
					target.Position = mouthPos.add(new Vector3(rand(-1, 1), -rand(0, 1.5), -rand(1.5, 3.5)));
				},
			});
		}
		focusBeams.push({ slots: createAimedBeams(root, specs, BEAM_TEXTURES, BEAM_COLOR, BEAM_WIDTH, BEAM_CURVE), count: MOUTH_BEAMS });
	}

	// Ground cracks and feet: one invisible pad under each foot carries the flat crack sprite; the sole carries arcs, sparks and beams.
	const feet: Foot[] = [];
	for (const name of ["LeftFoot", "RightFoot"]) {
		const part = findPart(avatar, name);
		if (part === undefined) continue;
		const pad = hiddenPart(root, "LightningFootPad");
		const cracks = spriteEmitter(pad, "LightningGroundCrack", GROUND, GROUND_COLOR, rated, FOOT_CRACK_RATE);
		cracks.Brightness = 3;
		cracks.Orientation = Enum.ParticleOrientation.VelocityPerpendicular;
		cracks.EmissionDirection = Enum.NormalId.Top;
		cracks.Speed = new NumberRange(0.01, 0.01);
		cracks.Size = grow(5 * scale, 8 * scale);
		cracks.Lifetime = new NumberRange(0.12, 0.12);
		feet.push({ part, pad });

		const sole = attachOn(part, new Vector3(0, -0.5 * part.Size.Y, 0), owned);
		const arc = flipbookEmitter(sole, "LightningFootArc", ARC_FLIP, Enum.ParticleFlipbookMode.OneShot, sparkColor, rated, FOOT_ARC_RATE);
		arc.Size = grow(1.5 * scale, 3 * scale);
		arc.Lifetime = new NumberRange(0.12, 0.25);
		arc.Speed = new NumberRange(0, 1);
		arc.SpreadAngle = new Vector2(180, 180);
		rated.push({ emitter: sparkEmitter(sole, FOOT_SPARK_RATE), base: FOOT_SPARK_RATE });

		const specs: AimedBeam[] = [];
		for (let i = 0; i < FOOT_BEAMS; i++) {
			specs.push({
				from: sole,
				to: attachOn(pad, Vector3.zero, owned),
				aim: (target) => aimGround(target, 1.5, 4),
			});
		}
		focusBeams.push({ slots: createAimedBeams(root, specs, BEAM_TEXTURES, BEAM_COLOR, BEAM_WIDTH, BEAM_CURVE), count: FOOT_BEAMS });
	}

	// Cape hem: five attachments along the bottom edge carry arcs and sparks; beams hop between neighbours or drop to the ground.
	const capePad = hiddenPart(root, "LightningCapePad");
	const cape = findPart(gear, "OutfitMesh_cape");
	const capeWeld = cape?.FindFirstChildWhichIsA("Weld");
	const capeBase = capeWeld?.C0;
	const capeHalf = cape !== undefined ? cape.Size.Y / 2 : 0;
	// Helmet plume: swings about its top edge like the cape (optional, nothing happens when the clone is missing).
	const plume = findPart(gear, "OutfitMesh_helmet_plume");
	const plumeWeld = plume?.FindFirstChildWhichIsA("Weld");
	const plumeBase = plumeWeld?.C0;
	const plumeHalf = plume !== undefined ? plume.Size.Y / 2 : 0;
	if (cape !== undefined) {
		const edge: Attachment[] = [];
		for (let i = 0; i < CAPE_EDGE_COUNT; i++) {
			const t = i / (CAPE_EDGE_COUNT - 1);
			const x = (-CAPE_EDGE_SPAN + 2 * CAPE_EDGE_SPAN * t) * cape.Size.X;
			const point = attachOn(cape, new Vector3(x, -0.5 * cape.Size.Y, 0), owned);
			edge.push(point);
			const arc = flipbookEmitter(point, "LightningCapeArc", ARC_FLIP, Enum.ParticleFlipbookMode.OneShot, sparkColor, rated, CAPE_ARC_RATE);
			arc.Size = grow(1 * scale, 2.2 * scale);
			arc.Lifetime = new NumberRange(0.12, 0.25);
			arc.Speed = new NumberRange(0, 1);
			arc.SpreadAngle = new Vector2(180, 180);
			rated.push({ emitter: sparkEmitter(point, CAPE_SPARK_RATE), base: CAPE_SPARK_RATE });
		}
		const specs: AimedBeam[] = [];
		for (let k = 0; k < CAPE_BEAMS; k++) {
			const index = (k * 2) % CAPE_EDGE_COUNT;
			const from = edge[index];
			if (k % 2 === 0) {
				// Hop to a neighbouring edge point.
				specs.push({
					from,
					to: attachOn(cape, Vector3.zero, owned),
					aim: (target) => {
						target.Position = edge[neighbourIndex(index)].Position;
					},
				});
			} else {
				// Drop from the edge to a ground point near the character.
				specs.push({
					from,
					to: attachOn(capePad, Vector3.zero, owned),
					aim: (target) => aimGround(target, 1.5, 4),
				});
			}
		}
		focusBeams.push({ slots: createAimedBeams(root, specs, BEAM_TEXTURES, BEAM_COLOR, BEAM_WIDTH, BEAM_CURVE), count: CAPE_BEAMS });
	}

	// Visor eyes: one cyan neon slit per side fills the helmet's eye slit, from the centre out to the outer end (optional V tilt).
	// The slit is a thin slash: a blunt full-length body plus a diamond tip at the outer end (pointed), with a soft halo behind it
	// and a dark backing plate in the recess. Each side has a small PointLight. Tunables come from the helmet template.
	const eyeTuning = eyeTunables();
	const eyes: Eye[] = [];
	const helmetClone = gear.FindFirstChild("OutfitMesh_helmet");
	const eyeHost = helmetClone?.IsA("BasePart") ? helmetClone : head;
	// Helmet attribute EyeNeon = false: the eyes are painted into the helmet texture instead (like the inferno helmet).
	const helmetTemplate = ReplicatedStorage.FindFirstChild("LookMeshes")?.FindFirstChild("lightning_set")?.FindFirstChild("helmet");
	const neonEyes = helmetTemplate?.GetAttribute("EyeNeon") !== false;
	// EyeBacking (Vector3, fractions of helmet Size: x = |centre x| of each eye, y = centre, z = depth behind the visor)
	// + EyeBackingSize (Vector3 fractions: width, height, thickness): a glowing plate hidden behind each cut-out eye slit,
	// so the light shows through exactly in the slit's own shape.
	const backing = helmetTemplate?.GetAttribute("EyeBacking");
	const backingSize = helmetTemplate?.GetAttribute("EyeBackingSize");
	const hasBacking = typeIs(backing, "Vector3") && typeIs(backingSize, "Vector3");
	// Without these attributes the default per-eye backing below is used instead.
	if (helmetClone?.IsA("BasePart") && typeIs(backing, "Vector3") && typeIs(backingSize, "Vector3")) {
		const hs = helmetClone.Size;
		for (const side of [-1, 1]) {
			const plate = new Instance("Part");
			plate.Name = "LightningEyeBacking";
			plate.Size = backingSize.mul(hs);
			plate.Color = EYE_BACK_COLOR;
			plate.Material = Enum.Material.SmoothPlastic;
			plate.CanCollide = false;
			plate.CanTouch = false;
			plate.CanQuery = false;
			plate.CastShadow = false;
			plate.Massless = true;
			// EyeBackingTilt (degrees): outer end raised, following the angry V of the slits.
			const tiltAttr = helmetTemplate?.GetAttribute("EyeBackingTilt");
			const tilt = math.rad(typeIs(tiltAttr, "number") ? tiltAttr : 0);
			const plateAt = new CFrame(side * backing.X * hs.X, backing.Y * hs.Y, backing.Z * hs.Z).mul(CFrame.Angles(0, 0, side * tilt));
			plate.CFrame = helmetClone.CFrame.mul(plateAt);
			const weld = new Instance("Weld");
			weld.Part0 = helmetClone;
			weld.Part1 = plate;
			weld.C0 = plateAt;
			weld.Parent = plate;
			plate.Parent = root;
		}
	}
	if (eyeHost !== undefined && neonEyes) {
		const hs = eyeHost.Size;
		const onHelmet = eyeHost !== head;
		const normal = new Vector3(0, 0, 1);
		for (const side of [-1, 1]) {
			const innerX = side * eyeTuning.inner * hs.X;
			const innerY = eyeTuning.y * hs.Y;
			const outerX = side * eyeTuning.outer * hs.X;
			const outerY = (eyeTuning.y + eyeTuning.tilt) * hs.Y;
			// Snap both ends onto the visor surface so the slit is never buried inside the helmet mesh.
			const innerZ = onHelmet ? visorZ(eyeHost, innerX, innerY, eyeTuning.front) : -0.55 * hs.Z;
			const outerZ = onHelmet ? visorZ(eyeHost, outerX, outerY, eyeTuning.front) : -0.55 * hs.Z;
			const innerPos = new Vector3(innerX, innerY, innerZ);
			const outerPos = new Vector3(outerX, outerY, outerZ);
			const length = outerPos.sub(innerPos).Magnitude;
			const mid = innerPos.Lerp(outerPos, 0.5);
			// Slit axes: along the slit, across it in the visor plane (height), and the visor normal (depth).
			const along = outerPos.sub(innerPos).Unit;
			const across = new Vector3(-along.Y, along.X, 0);
			const slash = CFrame.fromMatrix(mid, along, across, normal);
			// Pointed outer end: a small square turned 45 degrees about the visor normal, centred on the outer end.
			const tipCF = CFrame.fromMatrix(outerPos, along, across, normal).mul(CFrame.Angles(0, 0, math.rad(45)));
			const bodyHeight = eyeTuning.height * EYE_BODY_RATIO;

			const body = eyePart(eyeHost, root, "LightningEye", slash, new Vector3(length, bodyHeight, EYE_DEPTH), EYE_CORE_COLOR, 0);
			const tip = eyePart(eyeHost, root, "LightningEyeTip", tipCF, new Vector3(bodyHeight * EYE_TIP_RATIO, bodyHeight * EYE_TIP_RATIO, EYE_DEPTH), EYE_GLOW_COLOR, 0);
			// Soft halo just behind the core: a little longer and taller than the slit, very transparent, in the glow colour.
			const halo = eyePart(
				eyeHost,
				root,
				"LightningEyeHalo",
				slash.mul(new CFrame(0, 0, 0.006)),
				new Vector3(length * 1.08, bodyHeight * EYE_HALO_RATIO, EYE_DEPTH),
				EYE_GLOW_COLOR,
				EYE_HALO_TRANSPARENCY,
			);
			// Dark backing hidden in the recess behind the slit, so nothing light shows around it. Skipped when EyeBacking attributes exist.
			if (onHelmet && !hasBacking) {
				const back = eyePart(
					eyeHost,
					root,
					"LightningEyeBacking",
					slash.mul(new CFrame(0, 0, 0.012)),
					new Vector3(length * EYE_BACK_LENGTH, bodyHeight * EYE_BACK_RATIO, 0.012),
					EYE_BACK_COLOR,
					0,
				);
				back.Material = Enum.Material.SmoothPlastic;
			}

			const eyeLight = new Instance("PointLight");
			eyeLight.Name = "LightningEyeLight";
			eyeLight.Color = EYE_GLOW_COLOR;
			eyeLight.Range = 1.2;
			eyeLight.Brightness = 1.5;
			eyeLight.Shadows = false;
			eyeLight.Parent = body;
			eyes.push({ mains: [body, tip], halo, light: eyeLight });
		}
	}

	let level = 1;
	let burstAge = math.huge;
	let flashAge = FLASH_SECONDS;
	let strikeAge = math.huge;
	let strikeSwaps = 0;
	let flickerClock = 0;
	let eyeClock = 0;
	let time = 0;
	let capeLift = 0;
	let capeBlend = 0;
	let lastGround = Vector3.zero;
	let destroyed = false;

	/** Sky strike aimed at the feet: a textured beam from high above, an impact flash and sparks. */
	function strike(impact: Vector3): void {
		strikeTop.Position = impact.add(new Vector3(rand(-3, 3), STRIKE_HEIGHT, rand(-3, 3)));
		strikeAge = 0;
		strikeSwaps = 0;
		flash.Position = impact.add(new Vector3(0, 2, 0));
		flashAge = 0;
		impactSparks.Emit(30);
		flashBolt.Emit(1);
		flashGlow.Emit(1);
	}

	/** Entrance/goal burst: a sky strike on the feet and an emit from every rated emitter. */
	function burst(): void {
		burstAge = 0;
		strike(lastGround);
		for (const entry of rated) entry.emitter.Emit(BURST_EMIT);
	}

	return {
		frame(dt, foot, _facing, running) {
			if (destroyed) return;
			syncInfernoBody(gear);
			time += dt;
			burstAge += dt;
			flashAge += dt;
			strikeAge += dt;
			const groundAt = new Vector3(foot.X, foot.Y + GROUND_OFFSET, foot.Z);
			lastGround = groundAt;
			for (const entry of feet) entry.pad.Position = new Vector3(entry.part.Position.X, groundAt.Y, entry.part.Position.Z);
			capePad.Position = groundAt;

			// Cape flutter: the cape mesh swings about its top edge. Idle is a gentle side sway; running lifts it back and adds a 3 Hz flutter.
			// Both values ease toward their targets, so the cape never snaps between idle and running.
			if (capeWeld !== undefined && capeBase !== undefined) {
				const ease = math.min(1, dt * CAPE_EASE);
				capeLift += ((running ? CAPE_RUN_LIFT : 0) - capeLift) * ease;
				capeBlend += ((running ? 1 : 0) - capeBlend) * ease;
				const flutter = CAPE_RUN_FLUTTER * capeBlend * math.sin(time * 2 * math.pi * CAPE_FLUTTER_HZ);
				const sway = CAPE_IDLE_SWAY * math.sin(time * 2 * math.pi * CAPE_IDLE_HZ);
				const hinge = new CFrame(0, capeHalf, 0);
				// The two-hand spear lunge moves the outfit's pelvis; the cape hangs from the hidden base torso, so it is shifted by the same amount (CapeShift, root space).
				const capeShift = gear.GetAttribute("CapeShift");
				const shift = typeIs(capeShift, "Vector3") ? new CFrame(capeShift) : new CFrame();
				// CapeLift (radians): the lunge swings the cape back about its top edge so the hem clears the floor and trails behind the rear leg.
				const lungeLift = gear.GetAttribute("CapeLift");
				const extraLift = typeIs(lungeLift, "number") ? lungeLift : 0;
				capeWeld.C0 = shift.mul(capeBase).mul(hinge).mul(CFrame.Angles(-(capeLift + flutter + extraLift), 0, sway)).mul(hinge.Inverse());
			}

			// Helmet plume: same top-edge pivot as the cape, lighter amplitudes. Reuses the cape's eased run blend (capeBlend).
			if (plumeWeld !== undefined && plumeBase !== undefined) {
				const jitter = PLUME_RUN_JITTER * capeBlend * math.sin(time * 2 * math.pi * PLUME_JITTER_HZ);
				const lift = PLUME_BASE_LIFT + PLUME_RUN_LIFT * capeBlend;
				const bob = PLUME_BOB * (1 - capeBlend) * math.sin(time * 2 * math.pi * PLUME_BOB_HZ);
				const sway = PLUME_IDLE_SWAY * math.sin(time * 2 * math.pi * PLUME_IDLE_HZ);
				const twist = PLUME_IDLE_TWIST * math.sin(time * 2 * math.pi * PLUME_TWIST_HZ);
				const hinge = new CFrame(0, plumeHalf, 0);
				plumeWeld.C0 = plumeBase.mul(hinge).mul(CFrame.Angles(-(lift + jitter + bob), twist, sway)).mul(hinge.Inverse());
			}

			// Three intensity levels: idle 1x, running 2x, burst 4x (eases back over the last 0.4 s of the burst window).
			const target = running ? 2 : 1;
			const fade = math.clamp((BURST_SECONDS + FADE_SECONDS - burstAge) / FADE_SECONDS, 0, 1);
			level = target + (4 - target) * fade;
			for (const entry of rated) entry.emitter.Rate = entry.base * level;
			for (const focus of focusBeams) {
				focus.slots.update(dt, math.min(focus.count, math.floor((focus.count * level) / 2 + 0.5)));
			}

			flashLight.Brightness = flashAge < FLASH_SECONDS ? FLASH_BRIGHTNESS * (1 - flashAge / FLASH_SECONDS) : 0;

			// Strike beam: three re-rolls spread over its 0.18 s, then hidden.
			if (strikeAge < STRIKE_SECONDS) {
				const due = math.min(STRIKE_SWAPS, math.floor(strikeAge / (STRIKE_SECONDS / STRIKE_SWAPS)) + 1);
				if (due > strikeSwaps) {
					strikeSwaps = due;
					rerollBeam(strikeBeam, BEAM_TEXTURES, STRIKE_WIDTH, STRIKE_CURVE);
				}
			}
			strikeBeam.Enabled = strikeAge < STRIKE_SECONDS;

			flickerClock -= dt;
			if (flickerClock <= 0) {
				flickerClock = rand(0.03, 0.08);
				ambient.Brightness = rand(0.4, 0.8);
				for (const light of mouthLights) light.Brightness = rand(0.6, 1.4);
			}

			// Eyes: slow 1.5 Hz breathing between solid and 0.15 transparency (never blown out); during the burst and for a moment
			// after each sky strike they go fully solid and the light brightens.
			eyeClock += dt;
			const breathe = EYE_PULSE_DEPTH * (0.5 + 0.5 * math.sin(eyeClock * 2 * math.pi * EYE_PULSE_HZ));
			const surge = burstAge < BURST_SECONDS ? 1 : math.max(0, 1 - flashAge / FLASH_SECONDS);
			for (const eye of eyes) {
				for (const part of eye.mains) part.Transparency = breathe * (1 - surge);
				eye.light.Brightness = 1.5 + 1.5 * surge;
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
			releaseInfernoBody(gear);
			for (const item of owned) item.Destroy();
			root.Destroy();
			bloom.Destroy();
		},
	};
}
