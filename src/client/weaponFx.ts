/**
 * Weapon FX: the outfit's weapon with its pose, attack and weapon fire, separate from the armour look (infernoPreviewFx /
 * lightningPreviewFx). Blade: the dragon blade's fire, slash trails, whirl and the blade attack (bladePose). Spear: the spear's
 * sparks and arcs, the two-hand spear pose (spearPose) and the thrust clip. Try-on and match create it next to the outfit FX.
 */
import { CHAR_ANIMS } from "./animIds";
import { createBladeAttack, createImpactFx, impactShake, type AttackVariant, type BladeAttack, type ImpactFx } from "./bladeAttack";
import { weaponRoot } from "./dragonBlade";
import { ARC_FLIP, attachOn, BURST_EMIT, BURST_SECONDS, FADE_SECONDS, sparkEmitter } from "./lightningPreviewFx";
import { createFanFx } from "./fanFx";
import { createSpearImpact, type SpearImpact } from "./spearImpactFx";
import { createSpearPose } from "./spearPose";
import { attachWarlordWeapon, type WeaponDef, type WeaponKind } from "./warlordWeapons";
import { OUTFIT_BODY, OUTFIT_WEAPON_WELD } from "./warlordRig";
import { flipbookEmitter, grow, rand, type Rated as SpearRated } from "./lightningTextures";
import {
	attachment, bodyColor, coal, coreColor, emberAlpha, emberColor, emitter, FIRE4, flameSize, flipbook, noise, part, tipAlpha, tipColor, warmLight,
	type Rated,
} from "./infernoPreviewFx";
import { LORD_WHIRL_TICKS } from "shared/combat/constants";
import { TICK_RATE } from "shared/net";

const ReplicatedStorage = game.GetService("ReplicatedStorage");

/** How long the lord's 旋風斬 (whirl) spins, in seconds. */
const WHIRL_SECONDS = LORD_WHIRL_TICKS / TICK_RATE;

/** Lightning spear (right hand): blue-white light, sparks and arcs on the spearhead span. */
const SPEAR_COLOR = Color3.fromRGB(120, 190, 255);
const SPEAR_SPARK_COLOR = new ColorSequence([
	new ColorSequenceKeypoint(0, Color3.fromRGB(245, 250, 255)),
	new ColorSequenceKeypoint(0.5, SPEAR_COLOR),
	new ColorSequenceKeypoint(1, Color3.fromRGB(40, 110, 255)),
]);
/** Attachments spread evenly from BladeStart to BladeEnd (inclusive); the light sits on the middle one. */
const SPEAR_POINTS = 5;
/** Per point: 16 sparks in total across the 5 points (was 8 on one). */
const SPEAR_SPARK_RATE = 3.2;
/** Per point: 10 arcs in total across the 5 points (was 5 on one). */
const SPEAR_ARC_RATE = 2;
/** Arc size multiplier for the lower points (the first half, nearer BladeStart). */
const SPEAR_LOWER_ARC_SCALE = 1.25;
/** Spear thrust crossfade time. */
const SPEAR_FADE = 0.15;
/** Default thrust duration; keep equal to THRUST_SECONDS in spearPose.ts. */
const SPEAR_THRUST_SECONDS = 0.5;
/** Two-handed spear pose (spearPose.ts). Off: the spear stays on the normal hand weld and the spear animations play alone. */
const SPEAR_TWO_HAND = true;

/** Thrust hold for the spear weld (hand-local): blade along the forearm (-Y), edge toward -Z. Same HoldOffset / HoldRot as the template, then ThrustHoldRot (degrees). */
function thrustHoldC0(template: Instance | undefined): CFrame {
	const offsetAttr = template?.GetAttribute("HoldOffset");
	const holdOffset = typeIs(offsetAttr, "Vector3") ? offsetAttr : new Vector3(0, -0.05, 0);
	const rotAttr = template?.GetAttribute("HoldRot");
	const holdRot = typeIs(rotAttr, "Vector3") ? rotAttr : Vector3.zero;
	const thrustAttr = template?.GetAttribute("ThrustHoldRot");
	const thrustRot = typeIs(thrustAttr, "Vector3") ? thrustAttr : Vector3.zero;
	const dir = new Vector3(0, -1, 0);
	const edge = new Vector3(0, 0, -1);
	return CFrame.fromMatrix(holdOffset, dir, edge, dir.Cross(edge))
		.mul(CFrame.Angles(math.rad(holdRot.X), math.rad(holdRot.Y), math.rad(holdRot.Z)))
		.mul(CFrame.Angles(math.rad(thrustRot.X), math.rad(thrustRot.Y), math.rad(thrustRot.Z)));
}

/** Spear clip on the lord's Animator: Action priority so it overrides the native idle / run; the Animation instance lives under `parent`. */
function loadSpearThrust(animator: Animator, parent: Instance, id: string): AnimationTrack {
	const anim = new Instance("Animation");
	anim.AnimationId = id;
	anim.Parent = parent;
	const track = animator.LoadAnimation(anim);
	track.Priority = Enum.AnimationPriority.Action;
	track.Looped = false;
	return track;
}


/** One weapon's FX and pose for the lord (try-on preview or match). */
export interface WeaponFx {
	readonly kind: WeaponKind;
	/** Once per frame. `running` drives the faster fire (blade) and the spear's run hold. */
	frame(dt: number, running: boolean): void;
	/** Kickoff entrance burst. */
	entrance(): void;
	/** Goal burst. */
	goal(): void;
	/** Normal attack: blade slash, spear thrust or fan cast. */
	attack(): void;
	/** A special just started (mode = the sim's specialMode). Only the blade reacts ("whirl"). */
	special?(mode: string): void;
	/** QA: hold the blade attack at phase 0..1; undefined (or negative) resumes. */
	freezeAttack?(phase?: number): void;
	/** Blade attack keyframe variant "A" | "B" | "C". */
	attackVariant?(variant: AttackVariant): void;
	/** Camera shake of the blade's impact this frame (camera-space offset in studs, roll in radians); undefined when idle. */
	impactShake?(): { offset: Vector3; roll: number } | undefined;
	destroy(): void;
}

/** Camera kick only for the human's lord: in a match its model carries a gold ring; the try-on stage has none. */
function isLocalLord(avatar: Model): boolean {
	const ring = avatar.FindFirstAncestorOfClass("Model")?.FindFirstChild("Ring");
	return !ring?.IsA("BasePart") || ring.Color === Color3.fromRGB(255, 215, 0);
}

/**
 * Creates the FX of `weapon` held by `avatar` (its outfit `gear`); undefined when the weapon template or hand is missing.
 * `nativeAttack`: the lord's own attack clip plays on attacks (match, non-blade weapons), so a fan does not load its cast clip.
 */
export function createWeaponFx(weapon: WeaponDef, avatar: Model, gear: Folder, parent: Instance, nativeAttack = false): WeaponFx | undefined {
	if (weapon.kind === "blade") return createBladeFx(weapon, avatar, gear, parent);
	if (weapon.kind === "fan") return createFanFx(weapon, avatar, gear, parent, nativeAttack);
	return createSpearFx(weapon, avatar, gear, parent);
}

/** Match: hides the lord's own weapon while an outfit weapon stands in for it (its swing trails stay). */
export function hideNativeWeapon(avatar: Model): void {
	const weapon = avatar.FindFirstChild("Weapon");
	if (weapon === undefined) return;
	for (const d of weapon.GetDescendants()) {
		if (!d.IsA("BasePart")) continue;
		d.Transparency = 1;
		d.CastShadow = false;
	}
}

function createBladeFx(weapon: WeaponDef, avatar: Model, gear: Folder, parent: Instance): WeaponFx | undefined {
	// Dragon flame broadsword: flame layers, swirling ribbons, embers and a light, all riding on the blade.
	const blade = attachWarlordWeapon(gear, weapon, "WarlordBlade");
	if (blade === undefined) return undefined;
	const root = new Instance("Folder");
	root.Name = "WarlordBladeEffects";
	root.Parent = parent;
	const owned: Instance[] = [];
	let time = 0;
	let burstAge = math.huge;
	let destroyed = false;
	let updateBladeSwirl = (_dt: number): void => {};
	let attackControl: BladeAttack | undefined;
	let bladeLight: PointLight | undefined;
	let slashAge = math.huge;
	let impactFx: ImpactFx | undefined;
	// Whirl: seconds since the spin began (huge = none); the blade's fire emitters; the whirl trail switch (blade only).
	let whirlAge = math.huge;
	const bladeRated: Rated[] = [];
	let whirlTrailOn = (_on: boolean): void => {};
	if (blade !== undefined) {
		owned.push(weaponRoot(blade));
		const startAttr = blade.GetAttribute("BladeStart");
		const endAttr = blade.GetAttribute("BladeEnd");
		const startFrac = typeIs(startAttr, "Vector3") ? startAttr : new Vector3(0.146, -0.2575, 0);
		const endFrac = typeIs(endAttr, "Vector3") ? endAttr : new Vector3(-0.498, 0.4987, 0.061);
		const bladeStart = blade.Size.mul(startFrac);
		const bladeEnd = blade.Size.mul(endFrac);
		const along = bladeEnd.sub(bladeStart);
		const length = along.Magnitude;
		const axis = along.Unit;
		const radialA = axis.Cross(Vector3.zAxis).Unit; // in the blade's XY plane, perpendicular to the axis
		const radialB = axis.Cross(radialA).Unit;

		// Invisible strip along the cutting length, welded to the blade.
		const strip = part(blade, "InfernoBladeFireStrip", new Vector3(0.3, length, 0.2), coal, Enum.PartType.Block, Enum.Material.SmoothPlastic);
		strip.Anchored = false;
		strip.Transparency = 1;
		const stripPose = CFrame.fromMatrix(bladeStart.add(bladeEnd).div(2), radialA, axis, radialB);
		strip.CFrame = blade.CFrame.mul(stripPose);
		const stripWeld = new Instance("Weld");
		stripWeld.Part0 = blade;
		stripWeld.Part1 = strip;
		stripWeld.C0 = stripPose;
		stripWeld.Parent = strip;

		const bladeCore = emitter(strip, "InfernoBladeCore", FIRE4, 15, bladeRated);
		flipbook(bladeCore, Enum.ParticleFlipbookLayout.Grid4x4);
		bladeCore.Color = coreColor;
		bladeCore.Brightness = 4;
		bladeCore.Shape = Enum.ParticleEmitterShape.Box;
		bladeCore.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume;
		bladeCore.EmissionDirection = Enum.NormalId.Front;
		bladeCore.Acceleration = new Vector3(0, 5, 0);
		bladeCore.Size = flameSize(0.15, 0.3);
		bladeCore.Lifetime = new NumberRange(0.2, 0.35);
		bladeCore.Speed = new NumberRange(0.2, 0.6);
		bladeCore.ZOffset = -1.2;

		const bladeBody = emitter(strip, "InfernoBladeFire", FIRE4, 45, bladeRated);
		flipbook(bladeBody, Enum.ParticleFlipbookLayout.Grid4x4);
		bladeBody.Color = bodyColor;
		bladeBody.Brightness = 3;
		bladeBody.LightEmission = 0.8;
		bladeBody.Shape = Enum.ParticleEmitterShape.Box;
		bladeBody.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume;
		bladeBody.EmissionDirection = Enum.NormalId.Front;
		bladeBody.Acceleration = new Vector3(0, 5, 0);
		bladeBody.SpreadAngle = new Vector2(20, 20);
		bladeBody.Size = flameSize(0.25, 0.5);
		bladeBody.Lifetime = new NumberRange(0.3, 0.5);
		bladeBody.Speed = new NumberRange(0.5, 1.2);
		bladeBody.ZOffset = -1.2;

		const bladeTips = emitter(strip, "InfernoBladeTips", FIRE4, 14, bladeRated);
		flipbook(bladeTips, Enum.ParticleFlipbookLayout.Grid4x4);
		bladeTips.Color = tipColor;
		bladeTips.Transparency = tipAlpha;
		bladeTips.Brightness = 3;
		bladeTips.LightEmission = 0.3;
		bladeTips.Shape = Enum.ParticleEmitterShape.Box;
		bladeTips.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume;
		bladeTips.EmissionDirection = Enum.NormalId.Front;
		bladeTips.Acceleration = new Vector3(0, 5, 0);
		bladeTips.SpreadAngle = new Vector2(20, 20);
		bladeTips.Size = flameSize(0.3, 0.6);
		bladeTips.Lifetime = new NumberRange(0.4, 0.55);
		bladeTips.Speed = new NumberRange(0.8, 1.4);
		bladeTips.ZOffset = -1.2;

		const bladeEmbers = emitter(strip, "InfernoBladeEmbers", FIRE4, 10, bladeRated);
		flipbook(bladeEmbers, Enum.ParticleFlipbookLayout.Grid4x4);
		bladeEmbers.Color = emberColor;
		bladeEmbers.Transparency = emberAlpha;
		bladeEmbers.Brightness = 4;
		bladeEmbers.Shape = Enum.ParticleEmitterShape.Box;
		bladeEmbers.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume;
		bladeEmbers.EmissionDirection = Enum.NormalId.Front;
		bladeEmbers.Size = new NumberSequence([new NumberSequenceKeypoint(0, 0.07), new NumberSequenceKeypoint(1, 0.04)]);
		bladeEmbers.Lifetime = new NumberRange(0.6, 1.1);
		bladeEmbers.Speed = new NumberRange(0.8, 1.6);
		bladeEmbers.SpreadAngle = new Vector2(30, 30);
		bladeEmbers.Acceleration = new Vector3(0, 3, 0);
		bladeEmbers.ZOffset = -1.2;

		bladeLight = warmLight(strip, "InfernoBladeLight", 5, 1.2);

		// Slash arc: a wide fire trail from the guard to the tip plus a narrow white-hot core trail, enabled only from the
		// strike to the end of the follow-through.
		const slashTrail = new Instance("Trail");
		slashTrail.Name = "InfernoSlashTrail";
		slashTrail.Attachment0 = attachment(blade, "InfernoSlashA", new CFrame(bladeStart.add(along.mul(0.02))));
		slashTrail.Attachment1 = attachment(blade, "InfernoSlashB", new CFrame(bladeEnd));
		slashTrail.Color = new ColorSequence([
			new ColorSequenceKeypoint(0, Color3.fromRGB(255, 250, 200)),
			new ColorSequenceKeypoint(0.35, Color3.fromRGB(255, 170, 50)),
			new ColorSequenceKeypoint(0.7, Color3.fromRGB(255, 80, 20)),
			new ColorSequenceKeypoint(1, Color3.fromRGB(150, 20, 8)),
		]);
		slashTrail.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.1), new NumberSequenceKeypoint(1, 1)]);
		slashTrail.WidthScale = new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(1, 0.35)]);
		slashTrail.Lifetime = 0.18;
		slashTrail.LightEmission = 1;
		slashTrail.LightInfluence = 0;
		slashTrail.FaceCamera = true;
		slashTrail.Enabled = false;
		slashTrail.Parent = blade;
		const slashCore = new Instance("Trail");
		slashCore.Name = "InfernoSlashCore";
		slashCore.Attachment0 = attachment(blade, "InfernoSlashCoreA", new CFrame(bladeStart.add(along.mul(0.35))));
		slashCore.Attachment1 = attachment(blade, "InfernoSlashCoreB", new CFrame(bladeEnd));
		slashCore.Color = new ColorSequence([
			new ColorSequenceKeypoint(0, Color3.fromRGB(255, 255, 240)),
			new ColorSequenceKeypoint(1, Color3.fromRGB(255, 215, 120)),
		]);
		slashCore.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0), new NumberSequenceKeypoint(1, 1)]);
		slashCore.WidthScale = new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(1, 0.2)]);
		slashCore.Lifetime = 0.18;
		slashCore.LightEmission = 1;
		slashCore.LightInfluence = 0;
		slashCore.FaceCamera = true;
		slashCore.Enabled = false;
		slashCore.Parent = blade;

		// Whirl trail: the blade's outer half leaves a wide fire band as the lord spins, so the trail draws a ring of flame.
		// Enabled only while a whirl runs (see frame()).
		const whirlTrail = new Instance("Trail");
		whirlTrail.Name = "InfernoWhirlTrail";
		whirlTrail.Attachment0 = attachment(blade, "InfernoWhirlA", new CFrame(bladeStart.add(along.mul(0.5))));
		whirlTrail.Attachment1 = attachment(blade, "InfernoWhirlB", new CFrame(bladeEnd));
		whirlTrail.Color = new ColorSequence([
			new ColorSequenceKeypoint(0, Color3.fromRGB(255, 250, 200)),
			new ColorSequenceKeypoint(0.4, Color3.fromRGB(255, 150, 40)),
			new ColorSequenceKeypoint(1, Color3.fromRGB(170, 30, 10)),
		]);
		whirlTrail.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.05), new NumberSequenceKeypoint(1, 1)]);
		whirlTrail.WidthScale = new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(1, 0.2)]);
		whirlTrail.Lifetime = 0.45;
		whirlTrail.LightEmission = 1;
		whirlTrail.LightInfluence = 0;
		whirlTrail.FaceCamera = true;
		whirlTrail.Enabled = false;
		whirlTrail.Parent = blade;
		whirlTrailOn = (on: boolean): void => {
			whirlTrail.Enabled = on;
		};

		const impact = createImpactFx(root);
		impactFx = impact;
		const bladeWeld = blade.FindFirstChild(OUTFIT_WEAPON_WELD);
		const bodyModel = gear.FindFirstChild(OUTFIT_BODY);
		if (bladeWeld !== undefined && bladeWeld.IsA("Weld") && bodyModel !== undefined && bodyModel.IsA("Model")) {
			attackControl = createBladeAttack(bodyModel, blade, bladeWeld, weapon.asset, {
				lordAvatar: avatar,
				onSlash: (active) => {
					slashTrail.Enabled = active;
					slashCore.Enabled = active;
					if (active) slashAge = 0;
				},
				onBurst: () => {
					for (const entry of bladeRated) {
						if (entry.emitter.Parent === strip) entry.emitter.Emit(25);
					}
				},
				// Impact flash, sparks and shock ring at the blade's front sweep point (about 65% along the cutting edge).
				onImpact: (_forward, right) => {
					impact.trigger(blade.CFrame.PointToWorldSpace(bladeStart.add(along.mul(0.65))), right);
				},
			});
		}

		// Two flame ribbons wrapping the blade in a helix (180 degrees apart), travelling start -> tip and wrapping.
		const ribbonColor = new ColorSequence([
			new ColorSequenceKeypoint(0, Color3.fromRGB(255, 230, 110)),
			new ColorSequenceKeypoint(0.5, Color3.fromRGB(255, 130, 30)),
			new ColorSequenceKeypoint(1, Color3.fromRGB(190, 35, 10)),
		]);
		const ribbonTaper = new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(1, 0)]);
		const ribbons: { a0: Attachment; a1: Attachment; trail: Trail; phase: number; lastFrac: number }[] = [];
		for (let i = 0; i < 2; i++) {
			const a0 = attachment(blade, `InfernoBladeSwirl${i}A`);
			const a1 = attachment(blade, `InfernoBladeSwirl${i}B`);
			const trail = new Instance("Trail");
			trail.Name = `InfernoBladeRibbon${i}`;
			trail.Attachment0 = a0;
			trail.Attachment1 = a1;
			trail.Color = ribbonColor;
			trail.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0), new NumberSequenceKeypoint(1, 1)]);
			trail.WidthScale = ribbonTaper;
			trail.Lifetime = 0.25;
			trail.LightEmission = 1;
			trail.LightInfluence = 0;
			trail.FaceCamera = true;
			trail.Parent = blade;
			ribbons.push({ a0, a1, trail, phase: i * math.pi, lastFrac: 0 });
		}
		const swirlRadius = 0.25;
		const swirlSpin = 10; // rad/s
		const swirlTravel = 0.85; // blade lengths per second
		updateBladeSwirl = (_dt: number): void => {
			for (const ribbon of ribbons) {
				const frac = (time * swirlTravel + ribbon.phase / (2 * math.pi)) % 1;
				const angle = time * swirlSpin + ribbon.phase;
				const radial = radialA.mul(math.cos(angle)).add(radialB.mul(math.sin(angle)));
				const centre = bladeStart.add(along.mul(frac));
				ribbon.a0.CFrame = new CFrame(centre.add(radial.mul(swirlRadius)));
				ribbon.a1.CFrame = new CFrame(centre.add(radial.mul(swirlRadius + 0.2)));
				if (frac < ribbon.lastFrac) ribbon.trail.Clear(); // wrapped back to the grip: no streak along the blade
				ribbon.lastFrac = frac;
			}
		};
	}

	const burstSeconds = 1.2;
	const fadeSeconds = 0.4;
	return {
		kind: "blade",
		frame(dt, running) {
			if (destroyed) return;
			time += dt;
			burstAge += dt;
			slashAge += dt;
			whirlAge += dt;
			attackControl?.update(dt);
			impactFx?.update(attackControl?.impactAge() ?? math.huge);
			updateBladeSwirl(dt);

			// Three intensity levels: idle 1x, running 2x, burst 4x (eases back over the last 0.4 s of the burst window).
			const target = running ? 2 : 1;
			const fade = math.clamp((burstSeconds + fadeSeconds - burstAge) / fadeSeconds, 0, 1);
			const multiplier = target + (4 - target) * fade;
			for (const entry of bladeRated) entry.emitter.Rate = entry.base * multiplier;
			// Whirl: the blade burns at 3x its usual fire and its fire trail is on for the whole spin (the blade turns with the body).
			const whirling = whirlAge < WHIRL_SECONDS;
			whirlTrailOn(whirling);
			if (whirling) {
				for (const entry of bladeRated) entry.emitter.Rate = entry.base * multiplier * 3;
			}
			if (bladeLight !== undefined) {
				// Flicker: +-25% smooth noise; the slash flares the light for 0.5 s, the whirl doubles it.
				bladeLight.Brightness = 1.2 * (1 + 0.25 * noise(time, 7));
				bladeLight.Brightness *= 1 + 2.5 * math.clamp(1 - slashAge / 0.5, 0, 1);
				if (whirling) bladeLight.Brightness *= 2;
			}
		},
		entrance() {
			if (destroyed) return;
			burstAge = 0;
			for (const entry of bladeRated) entry.emitter.Emit(25);
		},
		goal() {
			if (destroyed) return;
			burstAge = 0;
			for (const entry of bladeRated) entry.emitter.Emit(12);
		},
		attack() {
			if (destroyed) return;
			attackControl?.play();
		},
		special(mode) {
			if (destroyed || mode !== "whirl") return;
			whirlAge = 0;
			for (const entry of bladeRated) entry.emitter.Emit(25);
		},
		freezeAttack(phase) {
			if (destroyed) return;
			attackControl?.setFreeze(phase);
		},
		attackVariant(variant) {
			attackControl?.setVariant(variant);
		},
		impactShake() {
			return attackControl === undefined ? undefined : impactShake(attackControl.impactAge());
		},
		destroy() {
			if (destroyed) return;
			destroyed = true;
			attackControl?.destroy();
			impactFx?.destroy();
			root.Destroy();
			for (const item of owned) item.Destroy();
		},
	};
}

function createSpearFx(weapon: WeaponDef, avatar: Model, gear: Folder, parent: Instance): WeaponFx | undefined {

	const torso = avatar.FindFirstChild("UpperTorso") as BasePart;
	const scale = math.clamp(torso.Size.X / 1.9, 0.52, 1.6);
	const root = new Instance("Folder");
	root.Name = "WarlordSpearEffects";
	root.Parent = parent;
	const owned: Instance[] = [];
	const spearRated: SpearRated[] = [];
	let burstAge = math.huge;
	let flickerClock = 0;
	let destroyed = false;
	// Lightning spear in the right hand: a blue-white light, sparks and arcs along the spearhead span (BladeStart..BladeEnd, fractions of Size).
	const spearLights: PointLight[] = [];
	let spearImpact: SpearImpact | undefined;
	const spear = attachWarlordWeapon(gear, weapon, "WarlordSpear");
	if (spear === undefined) {
		root.Destroy();
		return undefined;
	}
	if (spear !== undefined) {
		owned.push(weaponRoot(spear));
		const startAttr = spear.GetAttribute("BladeStart");
		const endAttr = spear.GetAttribute("BladeEnd");
		const startFrac = typeIs(startAttr, "Vector3") ? startAttr : new Vector3(0, 0.3, 0);
		const endFrac = typeIs(endAttr, "Vector3") ? endAttr : new Vector3(0, 0.5, 0);
		const spearStart = spear.Size.mul(startFrac);
		const spearEnd = spear.Size.mul(endFrac);
		const spearPoints: Attachment[] = [];
		for (let i = 0; i < SPEAR_POINTS; i++) {
			spearPoints.push(attachOn(spear, spearStart.Lerp(spearEnd, i / (SPEAR_POINTS - 1)), owned));
		}
		const spearMid = spearPoints[math.floor(SPEAR_POINTS / 2)];
		const thrustSecondsAttr = ReplicatedStorage.FindFirstChild("LookMeshes")?.FindFirstChild(weapon.asset)?.GetAttribute("ThrustSeconds");
		// Same duration as spearPose's thrust clock (template ThrustSeconds); the FX timeline uses its u breakpoints.
		spearImpact = createSpearImpact(spear, spearStart, spearEnd, scale, typeIs(thrustSecondsAttr, "number") ? thrustSecondsAttr : SPEAR_THRUST_SECONDS, root, owned);

		const spearLight = new Instance("PointLight");
		spearLight.Name = "LightningSpearLight";
		spearLight.Color = SPEAR_COLOR;
		spearLight.Range = 8;
		spearLight.Shadows = false;
		spearLight.Brightness = 2;
		spearLight.Parent = spearMid;
		spearLights.push(spearLight);

		spearPoints.forEach((point, i) => {
			const sparks = sparkEmitter(point, SPEAR_SPARK_RATE);
			sparks.Name = "LightningSpearSpark";
			sparks.Color = SPEAR_SPARK_COLOR;
			spearRated.push({ emitter: sparks, base: SPEAR_SPARK_RATE });

			const arc = flipbookEmitter(point, "LightningSpearArc", ARC_FLIP, Enum.ParticleFlipbookMode.OneShot, SPEAR_SPARK_COLOR, spearRated, SPEAR_ARC_RATE);
			const sizeScale = i < math.floor(SPEAR_POINTS / 2) ? SPEAR_LOWER_ARC_SCALE : 1;
			arc.Size = grow(sizeScale * scale, 2.2 * sizeScale * scale);
			arc.Lifetime = new NumberRange(0.12, 0.25);
			arc.Speed = new NumberRange(0, 1);
			arc.SpreadAngle = new Vector2(180, 180);
		});
	}

	const outfitBody = gear.FindFirstChild(OUTFIT_BODY);
	const spearTemplate = ReplicatedStorage.FindFirstChild("LookMeshes")?.FindFirstChild(weapon.asset);
	const spearPose = spear !== undefined && outfitBody?.IsA("Model") && SPEAR_TWO_HAND ? createSpearPose(gear, outfitBody, spear, spearTemplate) : undefined;

	// The outfit body mirrors the thrust on the lord's own Animator.
	const animHost: Instance = avatar.FindFirstChildOfClass("Humanoid") ?? avatar;
	const animator = animHost.FindFirstChildOfClass("Animator") ?? new Instance("Animator", animHost);
	const spearThrust = loadSpearThrust(animator, root, CHAR_ANIMS.zhaoyun?.attack ?? "");
	// Normal hold stored once at equip; the thrust hold is swapped in while the attack track plays. The hand weld is never disabled.
	const gripWeld = spear?.FindFirstChild(OUTFIT_WEAPON_WELD);
	const idleGrip = gripWeld?.IsA("Weld") ? gripWeld.C0 : undefined;
	const thrustGrip = thrustHoldC0(spearTemplate);
	let holdingThrust = false;

	return {
		kind: "spear",
		frame(dt, running) {
			if (destroyed) return;
			spearPose?.setIdle(!running);

			// Fallback only (no spear pose): thrust hold while the attack track plays; the normal hold returns once it stops (state compare, so no per-frame writes).
			if (spearPose === undefined && gripWeld?.IsA("Weld") && idleGrip !== undefined) {
				const thrusting = spearThrust.IsPlaying;
				if (thrusting !== holdingThrust) {
					holdingThrust = thrusting;
					gripWeld.C0 = thrusting ? thrustGrip : idleGrip;
				}
			}
			spearImpact?.frame(dt);
			burstAge += dt;
			// Three intensity levels: idle 1x, running 2x, burst 4x (eases back over the last 0.4 s of the burst window).
			const target = running ? 2 : 1;
			const fade = math.clamp((BURST_SECONDS + FADE_SECONDS - burstAge) / FADE_SECONDS, 0, 1);
			const level = target + (4 - target) * fade;
			for (const entry of spearRated) entry.emitter.Rate = entry.base * level;
			flickerClock -= dt;
			if (flickerClock <= 0) {
				flickerClock = rand(0.03, 0.08);
				for (const light of spearLights) light.Brightness = rand(1.5, 2.5);
			}
		},
		entrance() {
			if (destroyed) return;
			burstAge = 0;
			for (const entry of spearRated) entry.emitter.Emit(BURST_EMIT);
		},
		goal() {
			if (destroyed) return;
			burstAge = 0;
			for (const entry of spearRated) entry.emitter.Emit(BURST_EMIT);
		},
		attack() {
			if (destroyed) return;
			if (spearPose !== undefined) {
				spearPose.thrust();
				spearImpact?.trigger(isLocalLord(avatar));
				return;
			}
			spearThrust.Stop(0);
			spearThrust.Play(SPEAR_FADE);
		},
		destroy() {
			if (destroyed) return;
			destroyed = true;
			spearImpact?.destroy();
			spearPose?.destroy();
			spearThrust.Stop(0);
			for (const item of owned) item.Destroy();
			root.Destroy();
		},
	};
}
