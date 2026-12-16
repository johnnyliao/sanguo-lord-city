import { SLOTS, type LookMap } from "shared/cosmetics";
import type { LordClass } from "shared/combat/data";
import { drawAvatar, makeAvatar, type AvatarView } from "./avatars";
import { createLordPunch, initMatchWeapon, setMatchTrails, type LordPunch } from "./lordWeapons";
import { shakeOffset } from "./fx";
import { equipInfernoArmor, refitInfernoArmor } from "./infernoArmor";
import type { AttackVariant } from "./bladeAttack";
import { createInfernoPreviewFx, type InfernoPreviewFx } from "./infernoPreviewFx";
import { createLightningPreviewFx } from "./lightningPreviewFx";
import { createGaleFx } from "./galeFx";
import { handModeFor, weaponFor } from "./warlordWeapons";
import { createWeaponFx, type WeaponFx } from "./weaponFx";
import { createLookFx, type LookFx } from "./lookFx";
import { applyLook } from "./rankGear";
import { allPieces, gearById, GEAR_PIECE_SLOTS, type GearDef, type GearPieces } from "shared/equipment";
import type { LordWeapon } from "shared/net";
import { createGearSwing, equipWeaponSkin, standOnFeet } from "./gearSwing";
import { equipGearPieces, hasArmourPiece, hasGearPiece, updateGearCape, withoutArmour } from "./gearWear";

const Lighting = game.GetService("Lighting");
const Players = game.GetService("Players");
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");
const STEP = "LookPreviewCamera";
const ACTIVE = "LookPreviewActive";
const CENTER = new Vector3(0, 190, 620);
const FACING = new Vector3(0, 0, -1);
const LORD_HEIGHT = 8.8;
const FOV = 42;
const VIEW_ANGLE = { front: 0, side: math.pi / 2, back: math.pi };

type View = keyof typeof VIEW_ANGLE;

type Effect = "entrance" | "goal" | "attack";
type Fit = { id: string; depth: number; offsetY: number };
export type Outfit = "none" | "inferno" | "lightning" | "gale";

export interface PreviewStage {
	setLook(look: LookMap, lordClass: LordClass, fit?: Fit): void;
	setInferno(active: boolean): void;
	setOutfit(outfit: Outfit): void;
	/**
	 * Wears collectible gear pieces (shared/equipment.ts, slot by slot) on the base lord; no pieces takes it off. lordWeapon = the lord's
	 * camp weapon kind: a gear weapon shows only when its kind matches it. Replaces any outfit.
	 */
	setGearPieces(pieces: GearPieces | undefined, lordWeapon?: LordWeapon): void;
	/** Wears every piece of one collectible gear item (shared/equipment.ts id, the fitting room) on the base lord; undefined takes it off. Replaces any outfit. */
	setGear(id: string | undefined): void;
	/** Keep collectible armour. A matching collectible weapon replaces the native one. */
	setAttackWeapon(kind: LordWeapon): void;
	/** Local ordinary lord attacks only, including a strike already in progress. */
	setAttackSpeed(speed: number): void;
	/** QA: weapon override (a warlordWeapons id such as "thunder_spear"); undefined restores the outfit's own weapon. Re-applies the outfit. */
	setWeapon(id: string | undefined): void;
	getOutfit(): Outfit;
	getOutfitGear(): Folder | undefined;
	getOutfitTemplates(): MeshPart[];
	refitOutfit(): void;
	setView(view: View): void;
	/** Moves the lord to this fraction of the screen width (0.5 = centre, e.g. 0.42 for a window left of centre); undefined restores the default framing. */
	setScreenOffset(fractionX: number | undefined): void;
	rotate(deltaX: number): void;
	zoom(delta: number): void;
	setRunning(running: boolean): void;
	play(effect: Effect): void;
	/** QA: hold the outfit's attack animation at phase 0..1; undefined (or negative) resumes. */
	freezeAttack(phase?: number): void;
	/** Select the attack keyframe animation (outfits with one). */
	attackVariant(variant: AttackVariant): void;
	destroy(): void;
}

/** Changes only the preview clone's underclothes and hides its existing props. */
function applyInfernoBase(avatar: Model, outfit: Outfit): () => void {
	const restore: (() => void)[] = [];
	const weapon = avatar.FindFirstChild("Weapon");
	for (const child of avatar.GetDescendants()) {
		const attached = (weapon !== undefined && (child === weapon || child.IsDescendantOf(weapon)))
			|| child.FindFirstAncestorWhichIsA("Accoutrement") !== undefined;
		if (attached && (child.IsA("ParticleEmitter") || child.IsA("Trail") || child.IsA("Beam")
			|| child.IsA("Light") || child.IsA("SurfaceGui") || child.IsA("BillboardGui"))) {
			const enabled = child.Enabled;
			child.Enabled = false;
			restore.push(() => { child.Enabled = enabled; });
		} else if (attached && child.IsA("Decal")) {
			const transparency = child.Transparency;
			child.Transparency = 1;
			restore.push(() => { child.Transparency = transparency; });
		} else if (child.IsA("Shirt")) {
			const template = child.ShirtTemplate;
			child.ShirtTemplate = "";
			restore.push(() => { child.ShirtTemplate = template; });
		} else if (child.IsA("Pants")) {
			const template = child.PantsTemplate;
			child.PantsTemplate = "";
			restore.push(() => { child.PantsTemplate = template; });
		} else if (child.IsA("ShirtGraphic")) {
			const graphic = child.Graphic;
			child.Graphic = "";
			restore.push(() => { child.Graphic = graphic; });
		} else if (child.IsA("BasePart")) {
			if (attached) {
				const transparency = child.LocalTransparencyModifier;
				child.LocalTransparencyModifier = 1;
				restore.push(() => { child.LocalTransparencyModifier = transparency; });
			} else if (child.Parent === avatar && child.Name !== "Head" && child.Name !== "HumanoidRootPart") {
				// Black-iron under-suit so gaps between armour plates read as armour, not bare skin.
				const color = child.Color;
				const material = child.Material;
				const hand = child.Name === "LeftHand" || child.Name === "RightHand";
				child.Color = hand ? Color3.fromRGB(18, 16, 18) : Color3.fromRGB(72, 18, 16);
				child.Material = Enum.Material.Metal;
				restore.push(() => { child.Color = color; child.Material = material; });
			}
		}
	}
	// Hide hair, hats and other accessories (the weapon stays visible).
	for (const child of avatar.GetChildren()) {
		if (!child.IsA("Accoutrement") || child === weapon) continue;
		const handle = child.FindFirstChild("Handle");
		if (handle !== undefined && handle.IsA("BasePart")) {
			const transparency = handle.Transparency;
			handle.Transparency = 1;
			restore.push(() => { handle.Transparency = transparency; });
		}
	}
	// Warm, low-key stage light so the red armour reads as lava instead of pink plastic.
	const stage = avatar.Parent;
	// Inferno gets a fiery orange rig; the lightning outfit a cold electric blue-violet one (warm light turns it peach); gale a jade green one.
	const rig = outfit === "lightning"
		? [
			["KeyLight", 1.1, Color3.fromRGB(200, 215, 255)],
			["FillLight", 0.5, Color3.fromRGB(70, 70, 150)],
			["RimLight", 2.2, Color3.fromRGB(130, 110, 255)],
		] as const
		: outfit === "gale"
		? [
			["KeyLight", 1.1, Color3.fromRGB(250, 250, 240)],
			["FillLight", 0.5, Color3.fromRGB(120, 135, 130)],
			["RimLight", 1, Color3.fromRGB(200, 255, 220)],
		] as const
		: [
			["KeyLight", 1.1, Color3.fromRGB(255, 170, 120)],
			["FillLight", 0.5, Color3.fromRGB(120, 60, 60)],
			["RimLight", 2.2, Color3.fromRGB(255, 120, 40)],
		] as const;
	for (const [name, brightness, color] of rig) {
		const host = stage?.FindFirstChild(name);
		const light = host?.FindFirstChild("PointLight");
		if (light !== undefined && light.IsA("PointLight")) {
			const previous = light.Brightness;
			const previousColor = light.Color;
			light.Brightness = brightness;
			light.Color = color;
			restore.push(() => { light.Brightness = previous; light.Color = previousColor; });
		}
	}
	const Lighting = game.GetService("Lighting");
	const ambient = Lighting.Ambient;
	const outdoor = Lighting.OutdoorAmbient;
	Lighting.Ambient = outfit === "lightning" ? Color3.fromRGB(50, 52, 80)
		: outfit === "gale" ? Color3.fromRGB(70, 74, 72)
		: Color3.fromRGB(70, 50, 50);
	Lighting.OutdoorAmbient = Lighting.Ambient;
	restore.push(() => { Lighting.Ambient = ambient; Lighting.OutdoorAmbient = outdoor; });
	return () => restore.forEach((restoreProperty) => restoreProperty());
}

/** The same look slot by slot (a missing slot and an undefined one count as the same). */
function sameLook(a: LookMap, b: LookMap): boolean {
	return SLOTS.every((slot) => a[slot] === b[slot]);
}

/** The same fitting-room fit (two undefined fits are the same). */
function sameFit(a: Fit | undefined, b: Fit | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	return a.id === b.id && a.depth === b.depth && a.offsetY === b.offsetY;
}

function isRig(instance: Instance | undefined): instance is Model {
	return instance?.IsA("Model") === true && instance.FindFirstChildOfClass("Humanoid")?.RigType === Enum.HumanoidRigType.R15
		&& instance.FindFirstChild("HumanoidRootPart")?.IsA("BasePart") === true && instance.FindFirstChild("UpperTorso")?.IsA("BasePart") === true;
}

function findTemplate(id: string): Model | undefined {
	const deadline = os.clock() + 3;
	const folder = ReplicatedStorage.FindFirstChild("Avatars") ?? ReplicatedStorage.WaitForChild("Avatars", 1);
	const own = folder?.FindFirstChild(id) ?? folder?.WaitForChild(id, math.max(0.1, deadline - os.clock()));
	if (isRig(own)) return own;
	const generic = folder?.FindFirstChild("zhaoyun");
	return isRig(generic) ? generic : undefined;
}

function part(parent: Instance, name: string, shape: Enum.PartType, cf: CFrame, size: Vector3, color: Color3): Part {
	const result = new Instance("Part");
	result.Name = name;
	result.Shape = shape;
	result.Anchored = true;
	result.CanCollide = false;
	result.CanTouch = false;
	result.CanQuery = false;
	result.CastShadow = false;
	result.Color = color;
	result.Size = size;
	result.CFrame = cf;
	result.Parent = parent;
	return result;
}

function createSet(): Folder {
	const folder = new Instance("Folder");
	folder.Name = "LookPreviewStage";
	const flat = CFrame.Angles(0, 0, math.pi / 2);
	const disc = (name: string, y: number, thickness: number, diameter: number, color: Color3) =>
		part(folder, name, Enum.PartType.Cylinder, new CFrame(CENTER.add(new Vector3(0, y, 0))).mul(flat), new Vector3(thickness, diameter, diameter), color);
	disc("Floor", -2.25, 1, 130, Color3.fromRGB(30, 31, 35)).Material = Enum.Material.Fabric;
	disc("TurntableBase", -1.15, 1.7, 13, Color3.fromRGB(44, 46, 51)).Material = Enum.Material.Concrete;
	disc("TurntableTrim", -0.32, 0.3, 13.2, Color3.fromRGB(96, 85, 69)).Material = Enum.Material.Metal;
	disc("TurntableTop", -0.14, 0.28, 12.6, Color3.fromRGB(71, 73, 77)).Material = Enum.Material.Fabric;

	const backdropTarget = CENTER.add(new Vector3(0, 19, 0));
	for (let i = 0; i < 12; i++) {
		const angle = (i / 12) * 2 * math.pi;
		const pos = backdropTarget.add(new Vector3(math.cos(angle) * 55, 0, math.sin(angle) * 55));
		const panel = part(folder, "Backdrop", Enum.PartType.Block, CFrame.lookAt(pos, backdropTarget), new Vector3(30, 46, 1), Color3.fromRGB(45, 46, 50));
		panel.Material = Enum.Material.Fabric;
	}
	for (const [name, offset, brightness, range, color] of [
		["KeyLight", new Vector3(-8, 11, -10), 1.05, 24, Color3.fromRGB(255, 250, 243)],
		["FillLight", new Vector3(10, 6, -4), 0.5, 22, Color3.fromRGB(246, 250, 255)],
		["RimLight", new Vector3(3, 10, 10), 0.85, 23, Color3.fromRGB(240, 246, 255)],
	] as const) {
		const host = part(folder, name, Enum.PartType.Block, new CFrame(CENTER.add(offset)), Vector3.one, color);
		host.Transparency = 1;
		const light = new Instance("PointLight");
		light.Color = color;
		light.Brightness = brightness;
		light.Range = range;
		light.Parent = host;
	}
	folder.Parent = Workspace;
	return folder;
}

let closeActiveStage: (() => void) | undefined;

export function createPreviewStage(): PreviewStage {
	closeActiveStage?.();
	const player = Players.LocalPlayer;
	const charId = `lord_${player.UserId}`;
	const folder = createSet();
	const bannerInstances = new Set<Instance>();
	const previousActive = Workspace.GetAttribute(ACTIVE);
	Workspace.SetAttribute(ACTIVE, true);
	const cameras = new Map<Camera, { type: Enum.CameraType; pose: CFrame; focus: CFrame; fov: number }>();
	let avatar: AvatarView | undefined;
	let fxModel: Model | undefined;
	let lookFx: LookFx | undefined;
	let outfit: Outfit = "none";
	let outfitGear: Folder | undefined;
	// Collectible gear (裝備): the worn pieces, the camp weapon kind they are judged against, and the "GearWear" folder on the current base avatar.
	let gearPieces: GearPieces | undefined;
	let gearWeapon: LordWeapon | undefined;
	let gearFolder: Folder | undefined;
	// Normal attack with gear on: the match's own clip, weapon swing and trails.
	let gearTrails: Trail[] = [];
	let lordPunch: LordPunch | undefined;
	const attackClock = { time: 0, speed: 1 };
	let attackTrails: Trail[] = [];
	let trailUntil = 0;
	// The lord template the base avatar is cloned from (rebuilt on every gear change); baseOwned = a default rig we made.
	let baseTemplate: Model | undefined;
	let baseOwned = false;
	let outfitFx: InfernoPreviewFx | undefined;
	let weaponFx: WeaponFx | undefined;
	let attackVariant: AttackVariant = "B";
	let weaponOverride: string | undefined;
	let restoreBase: (() => void) | undefined;
	let look: LookMap = {};
	let lordClass: LordClass | undefined;
	let fit: Fit | undefined;
	let pending: Effect | undefined;
	let destroyed = false;
	let running = false;
	let elapsed = 0;
	let azimuth = 0;
	let distance = 21;
	/** Screen fraction for the lord (see setScreenOffset); undefined keeps the default framing. */
	let screenX: number | undefined;
	const savedBrightness = Lighting.Brightness;
	const savedExposure = Lighting.ExposureCompensation;
	const savedAmbient = Lighting.Ambient;
	const savedOutdoorAmbient = Lighting.OutdoorAmbient;
	const savedDiffuse = Lighting.EnvironmentDiffuseScale;
	const savedSpecular = Lighting.EnvironmentSpecularScale;
	const savedEffects = new Map<PostEffect, boolean>();
	const lightingConnections: RBXScriptConnection[] = [];

	function disablePostEffect(child: Instance): void {
		if (destroyed) return;
		if (!child.IsA("BloomEffect") && !child.IsA("ColorCorrectionEffect") && !child.IsA("SunRaysEffect") && !child.IsA("DepthOfFieldEffect")) return;
		if (!savedEffects.has(child)) savedEffects.set(child, child.Enabled);
		child.Enabled = false;
	}

	function watchEffects(parent: Instance): void {
		lightingConnections.push(parent.ChildAdded.Connect(disablePostEffect));
		parent.GetChildren().forEach(disablePostEffect);
	}

	function clearOutfit(): void {
		outfitFx?.destroy();
		outfitFx = undefined;
		weaponFx?.destroy();
		weaponFx = undefined;
		outfitGear?.Destroy();
		outfitGear = undefined;
		restoreBase?.();
		restoreBase = undefined;
	}

	/** Removes the worn gear folder; the cape state is dropped too (a destroyed folder is cleaned up by updateGearCape). */
	function dropGear(): void {
		const old = gearFolder;
		gearFolder = undefined;
		gearTrails = [];
		attackTrails = [];
		lordPunch?.destroy();
		lordPunch = undefined;
		trailUntil = 0;
		if (old === undefined) return;
		old.Destroy();
		updateGearCape(old, 0, 0);
	}

	/** Throws away the base avatar and clones a fresh one from the lord template (the gear dyes the rig, so it cannot be undone). */
	function buildBase(): void {
		dropGear();
		avatar?.model.Destroy();
		avatar = undefined;
		if (destroyed || baseTemplate === undefined) return;
		avatar = makeAvatar(baseTemplate, folder, LORD_HEIGHT, charId, undefined, gearWeapon);
		// Put the stock spear in its match stance before the first swing.
		if (gearPieces === undefined && gearWeapon === "spear") ensureLordPunch();
	}

	/** The same worn pieces slot by slot (two undefined counts as the same). */
	function samePieces(a: GearPieces | undefined, b: GearPieces | undefined): boolean {
		if (a === undefined || b === undefined) return a === b;
		return GEAR_PIECE_SLOTS.every((slot) => a[slot] === b[slot]);
	}

	/** Wears the pieces (no pieces = take it off) with the camp weapon kind lordWeapon, and drops any outfit. */
	function applyGearPieces(pieces: GearPieces | undefined, lordWeapon?: LordWeapon): void {
		if (destroyed) return;
		const wanted = hasGearPiece(pieces) ? pieces : undefined;
		if (outfit === "none" && samePieces(wanted, gearPieces) && lordWeapon === gearWeapon) return;
		clearOutfit();
		outfit = "none";
		gearPieces = wanted;
		gearWeapon = lordWeapon;
		buildBase();
		refreshLook();
	}

	function destroy(): void {
		if (destroyed) return;
		destroyed = true;
		closeActiveStage = undefined;
		RunService.UnbindFromRenderStep(STEP);
		for (const connection of lightingConnections) connection.Disconnect();
		Lighting.Brightness = savedBrightness;
		Lighting.ExposureCompensation = savedExposure;
		Lighting.Ambient = savedAmbient;
		Lighting.OutdoorAmbient = savedOutdoorAmbient;
		Lighting.EnvironmentDiffuseScale = savedDiffuse;
		Lighting.EnvironmentSpecularScale = savedSpecular;
		for (const [effect, enabled] of savedEffects) effect.Enabled = enabled;
		Workspace.SetAttribute(ACTIVE, previousActive);
		for (const [camera, saved] of cameras) {
			if (camera.Parent === undefined) continue;
			camera.FieldOfView = saved.fov;
			camera.CFrame = saved.pose;
			camera.Focus = saved.focus;
			camera.CameraType = saved.type;
		}
		for (const banner of bannerInstances) banner.Destroy();
		clearOutfit();
		dropGear();
		if (baseOwned) baseTemplate?.Destroy();
		baseTemplate = undefined;
		folder.Destroy();
		avatar = undefined;
		lookFx = undefined;
	}

	function ensureLordPunch(skin?: GearDef): void {
		if (avatar === undefined || lordPunch !== undefined || outfit !== "none") return;
		avatar.previewAttackClock = attackClock;
		gearTrails = initMatchWeapon(avatar.model, charId, avatar.root, gearWeapon);
		const swing = skin !== undefined ? createGearSwing(avatar, skin, gearTrails) : undefined;
		lordPunch = createLordPunch(avatar, swing);
		attackTrails = gearTrails;
		for (const trail of attackTrails) trail.Lifetime /= attackClock.speed;
		if (swing !== undefined) gearTrails = []; // The slash drives its own trails.
	}

	function refreshLook(): void {
		if (destroyed || avatar === undefined) return;
		if (outfit !== "none") {
			if (outfitGear !== undefined || lordClass === undefined) return;
			fxModel?.Destroy();
			fxModel = undefined;
			lookFx = undefined;
			for (const banner of bannerInstances) banner.Destroy();
			bannerInstances.clear();
			applyLook(avatar.model, {}, lordClass);
			restoreBase = applyInfernoBase(avatar.model, outfit);
			const gear = new Instance("Folder");
			gear.Name = outfit === "inferno" ? "InfernoArmor" : outfit === "gale" ? "GaleArmor" : "LightningArmor";
			gear.Parent = avatar.model;
			outfitGear = gear;
			equipInfernoArmor(avatar.model, gear, outfit, handModeFor(outfit, weaponOverride));
			outfitFx = outfit === "inferno"
				? createInfernoPreviewFx(avatar.model, gear, folder)
				: outfit === "gale"
				? createGaleFx(avatar.model, gear, folder)
				: createLightningPreviewFx(avatar.model, gear, folder);
			const weapon = weaponFor(outfit, weaponOverride);
			// Try-on: no native attack clip plays on the preview, so the fan's own cast clip is loaded (nativeAttack false).
			weaponFx = weapon === undefined ? undefined : createWeaponFx(weapon, avatar.model, gear, folder);
			weaponFx?.attackVariant?.(attackVariant);
			outfitFx.frame(0, CENTER, FACING, running);
			weaponFx?.frame(0, running);
			return;
		}
		if (gearPieces !== undefined && gearFolder !== undefined) return;
		clearOutfit();
		if (lordClass === undefined) return;
		// Worn gear replaces only the rank armour slots its pieces cover. The look goes on first and the gear after it (the look must
		// not re-run later, it would unhide the gear's hair).
		const shown = withoutArmour(look, gearPieces);
		applyLook(avatar.model, shown, lordClass, fit);
		if (gearPieces !== undefined) {
			const gear = new Instance("Folder");
			gear.Name = "GearWear";
			gear.Parent = avatar.model;
			gearFolder = gear;
			if (hasArmourPiece(gearPieces)) equipGearPieces(avatar.model, gear, gearPieces);
			standOnFeet(avatar);
			ensureLordPunch(equipWeaponSkin(avatar, gearPieces.weapon, baseTemplate));
		}
		fxModel?.Destroy();
		fxModel = new Instance("Model");
		fxModel.Name = "LookPreviewEffects";
		fxModel.Parent = folder;
		const head = avatar.model.FindFirstChild("Head");
		const height = head?.IsA("BasePart")
			? avatar.footOffset + head.Position.Y - avatar.root.Position.Y + head.Size.Y / 2
			: LORD_HEIGHT;
		lookFx = createLookFx(fxModel, shown, lordClass, true, player.DisplayName, height);
		lookFx.frame(0, CENTER, FACING);
	}

	function applyOutfit(nextOutfit: Outfit): void {
		if (destroyed || (nextOutfit === outfit && gearPieces === undefined)) return;
		clearOutfit();
		outfit = nextOutfit;
		pending = undefined;
		if (gearPieces !== undefined || gearWeapon !== undefined || lordPunch !== undefined) {
			// An outfit replaces the gear: the base avatar is cloned again without it (and without the camp weapon kind).
			gearPieces = undefined;
			gearWeapon = undefined;
			buildBase();
		}
		refreshLook();
	}

	function playEffect(effect: Effect): void {
		if (destroyed) return;
		if (effect === "attack") {
			if (avatar === undefined) {
				pending = effect;
				return;
			}
			ensureLordPunch();
			if (lordPunch !== undefined) {
				const duration = lordPunch.play();
				trailUntil = attackClock.time + duration;
				setMatchTrails(gearTrails, duration > 0);
				return;
			}
			weaponFx?.attack();
			return;
		}
		if (outfitFx !== undefined || weaponFx !== undefined) {
			if (effect === "entrance") {
				outfitFx?.entrance();
				weaponFx?.entrance();
			} else {
				outfitFx?.goal();
				weaponFx?.goal();
			}
			return;
		}
		if (lookFx === undefined) {
			pending = effect;
			return;
		}
		if (effect === "entrance") {
			const gui = player.FindFirstChildOfClass("PlayerGui");
			const before = new Set(gui?.GetChildren() ?? []);
			lookFx.entrance();
			for (const child of gui?.GetChildren() ?? []) {
				if (child.Name === "LookFxBanner" && !before.has(child)) bannerInstances.add(child);
			}
		} else {
			const right = new Vector3(math.cos(azimuth), 0, -math.sin(azimuth));
			lookFx.goal(CENTER.sub(right.mul(11)), CENTER.add(right.mul(11)));
		}
	}

	RunService.BindToRenderStep(STEP, Enum.RenderPriority.Camera.Value + 3, (dt) => {
		elapsed += dt;
		attackClock.time += dt * attackClock.speed;
		if (avatar !== undefined) {
			const now = os.clock();
			// Give the existing gait controller a steady foot speed without moving the avatar off the turntable.
			avatar.lastFoot = running ? CENTER.sub(FACING.mul(7 * (now - avatar.lastClock))) : CENTER;
			drawAvatar(avatar, CENTER, FACING.X, FACING.Z, "normal", now);
			if (trailUntil > 0 && attackClock.time >= trailUntil) {
				trailUntil = 0;
				setMatchTrails(gearTrails, false);
			}
		}
		// Sweep the existing trail emitters behind the runner so Roblox can draw a trail from their motion.
		const trailFoot = running ? CENTER.sub(FACING.mul(0.95 + 0.75 * math.sin(elapsed * 9))) : CENTER;
		lookFx?.frame(dt, trailFoot, FACING);
		outfitFx?.frame(dt, CENTER, FACING, running);
		weaponFx?.frame(dt, running);
		if (gearFolder !== undefined) updateGearCape(gearFolder, dt, running ? 30 : 0);

		const camera = Workspace.CurrentCamera;
		if (camera === undefined) return;
		if (!cameras.has(camera)) {
			cameras.set(camera, { type: camera.CameraType, pose: camera.CFrame, focus: camera.Focus, fov: camera.FieldOfView });
			watchEffects(camera);
		}
		const hasBeast = look.beast !== undefined && look.beast !== "none";
		const armored = outfit !== "none";
		let cameraDistance = distance + (armored ? 0.25 : hasBeast ? 2 : 0);
		let focus = CENTER.add(new Vector3(0, armored ? 5.35 : hasBeast ? 5.6 : 4.5, 0));
		// QA close-up: Workspace attribute PreviewCloseup = name of a part under the preview (e.g. "OutfitMesh_helmet").
		const closeName = Workspace.GetAttribute("PreviewCloseup");
		const closePart = typeIs(closeName, "string") && closeName !== "" ? avatar?.model.Parent?.FindFirstChild(closeName, true) : undefined;
		if (closePart?.IsA("BasePart")) {
			focus = closePart.Position;
			cameraDistance = 0.6 + closePart.Size.Magnitude * 0.75;
		}
		const eye = focus.add(new Vector3(-math.sin(azimuth) * cameraDistance, cameraDistance * 0.18, -math.cos(azimuth) * cameraDistance));
		const cameraPose = CFrame.lookAt(eye, focus);
		const aspect = camera.ViewportSize.X / math.max(1, camera.ViewportSize.Y);
		// Sideways camera shift that puts the lord at screenX (0.5 = centre). Default: 0 when armoured, else the fitting room's 0.34 framing.
		const shift = screenX !== undefined ? (0.5 - screenX) * 2 : armored ? 0 : 0.32;
		const offset = cameraPose.RightVector.mul(cameraDistance * math.tan(math.rad(FOV / 2)) * aspect * shift);
		camera.CameraType = Enum.CameraType.Scriptable;
		camera.FieldOfView = FOV;
		let finalPose = cameraPose.add(offset).add(shakeOffset(dt));
		// Attack impact: short high-frequency kick (offset in camera space + a little roll) on top of the preview camera.
		const impact = weaponFx?.impactShake?.();
		if (impact !== undefined) finalPose = finalPose.mul(new CFrame(impact.offset)).mul(CFrame.Angles(0, 0, impact.roll));
		camera.CFrame = finalPose;
		camera.Focus = new CFrame(focus);
	});

	closeActiveStage = destroy;
	lightingConnections.push(folder.AncestryChanged.Connect(() => {
		if (!folder.IsDescendantOf(Workspace)) destroy();
	}));
	const [lightingReady, lightingError] = pcall(() => {
		Lighting.Brightness = 0;
		Lighting.ExposureCompensation = -0.25;
		Lighting.Ambient = Color3.fromRGB(112, 112, 112);
		Lighting.OutdoorAmbient = Lighting.Ambient;
		Lighting.EnvironmentDiffuseScale = 0;
		Lighting.EnvironmentSpecularScale = 0.25;
		watchEffects(Lighting);
	});
	if (!lightingReady) {
		destroy();
		error(lightingError);
	}

	task.spawn(() => {
		let template = findTemplate(charId);
		if (destroyed) return;
		let owned = false;
		if (template === undefined) {
			const description = new Instance("HumanoidDescription");
			const [ok, defaultRig] = pcall(() => Players.CreateHumanoidModelFromDescriptionAsync(description, Enum.HumanoidRigType.R15));
			description.Destroy();
			if (ok) {
				template = defaultRig;
				owned = true;
			}
		}
		if (template !== undefined && isRig(template) && !destroyed) {
			baseTemplate = template;
			baseOwned = owned;
			buildBase();
			refreshLook();
			if (pending !== undefined) {
				playEffect(pending);
				pending = undefined;
			}
		} else {
			if (!destroyed) warn("[試衣間] 無法載入 R15 主公模型");
			if (owned) template?.Destroy();
		}
	});

	return {
		setLook(nextLook, nextClass, nextFit) {
			// Identical look, class and fit: nothing to redraw (re-renders of the camp page do not flicker).
			if (sameLook(look, nextLook) && nextClass === lordClass && sameFit(fit, nextFit)) return;
			look = nextLook;
			lordClass = nextClass;
			fit = nextFit;
			// Worn gear dyes and hides parts of the base avatar, so the new look goes on a fresh base (as applyGearPieces does).
			if (gearPieces !== undefined) buildBase();
			refreshLook();
		},
		setInferno(active) {
			applyOutfit(active ? "inferno" : "none");
		},
		setOutfit(nextOutfit) {
			applyOutfit(nextOutfit);
		},
		setGearPieces(pieces, lordWeapon) {
			applyGearPieces(pieces, lordWeapon);
		},
		setGear(id) {
			const wanted = id !== undefined ? gearById(id) : undefined;
			applyGearPieces(wanted !== undefined ? allPieces(wanted.id) : undefined, wanted?.weapon);
		},
		setAttackWeapon(kind) {
			applyGearPieces(gearPieces, kind);
		},
		setAttackSpeed(speed) {
			const rate = speed === 0.25 || speed === 0.5 ? speed : 1;
			if (destroyed || rate === attackClock.speed) return;
			// Roblox fades trail segments in wall time even when the pose is in slow motion.
			for (const trail of attackTrails) trail.Lifetime *= attackClock.speed / rate;
			attackClock.speed = rate;
		},
		setWeapon(id) {
			if (destroyed || id === weaponOverride) return;
			weaponOverride = id;
			const current = outfit;
			if (current === "none") return;
			applyOutfit("none");
			applyOutfit(current);
		},
		getOutfit() {
			return outfit;
		},
		getOutfitGear() {
			return outfitGear;
		},
		getOutfitTemplates() {
			const templates: MeshPart[] = [];
			const set = ReplicatedStorage.FindFirstChild("LookMeshes")?.FindFirstChild(`${outfit}_set`);
			if (set !== undefined) {
				for (const descendant of set.GetDescendants()) {
					if (descendant.IsA("MeshPart")) templates.push(descendant);
				}
			}
			return templates.sort((a, b) => a.Name < b.Name);
		},
		refitOutfit() {
			const current = outfit;
			if (destroyed || avatar === undefined || current === "none" || outfitGear === undefined) return;
			refitInfernoArmor(avatar.model, outfitGear, current, handModeFor(current, weaponOverride));
			// FX modules hold references to the old gear clones (helmet, pauldrons, cape): rebuild them too.
			applyOutfit("none");
			applyOutfit(current);
		},
		setView(view) {
			azimuth = VIEW_ANGLE[view];
		},
		setScreenOffset(fractionX) {
			screenX = fractionX;
		},
		rotate(deltaX) {
			azimuth = (azimuth + deltaX * 0.008) % (2 * math.pi);
		},
		zoom(delta) {
			distance = math.clamp(distance - delta * 2, 10, 38);
		},
		setRunning(value) {
			running = value;
		},
		play(effect) {
			playEffect(effect);
		},
		freezeAttack(phase) {
			weaponFx?.freezeAttack?.(phase);
		},
		attackVariant(variant) {
			attackVariant = variant;
			weaponFx?.attackVariant?.(variant);
		},
		destroy() {
			destroy();
		},
	};
}
