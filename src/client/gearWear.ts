// Collectible gear worn by a lord (equipment, shared/equipment.ts): armour pieces welded to the lord's limbs from
// ReplicatedStorage.GearMeshes.<gearId>_set, and one weapon held in the right hand from GearMeshes.<gearId>_weapon.
// Client only. Studio QA: Workspace.DebugGear = a gear id puts every slot of that gear on the local lord (see debugGearPieces).
import type { LookMap } from "shared/cosmetics";
import { allPieces, gearById, GEAR_PIECE_SLOTS, parseGearId, type GearPieces, type GearPieceSlot } from "shared/equipment";
import { fitTemplate } from "./infernoArmor";
import { equipOrnate, equipOrnateWeapon, hasOrnateDesign, ornatePieceSlot, ornatePieceSlots } from "./gearOrnate";
import { addLegendArmourFx, addLegendWeaponFx, addWolfGoldGlints } from "./gearLegendFx";
import { hideHair } from "./rankGear";

const ReplicatedStorage = game.GetService("ReplicatedStorage");
const AssetService = game.GetService("AssetService");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");

const GEAR_BASE = "Gear";
/** Dark undersuit colour for the torso and legs under the armour. */
const UNDERSUIT = Color3.fromRGB(38, 36, 42);
const UNDERSUIT_PARTS = ["UpperTorso", "LowerTorso", "LeftUpperLeg", "LeftLowerLeg", "RightUpperLeg", "RightLowerLeg"];
/** Armour slots: the rank armour slots that a gear piece replaces. The look's effect slots stay. The weapon is not armour. */
type ArmourSlot = Exclude<GearPieceSlot, "weapon">;
const ARMOUR_SLOTS: ArmourSlot[] = ["helmet", "shoulder", "chest", "cape", "back"];

function gearMeshes(): Instance | undefined {
	return ReplicatedStorage.FindFirstChild("GearMeshes");
}

/** Every slot of the gear the Studio debug attribute asks for, or undefined outside Studio / when unset or unknown. */
export function debugGearPieces(): GearPieces | undefined {
	if (!RunService.IsStudio()) return undefined;
	const id = parseGearId(Workspace.GetAttribute("DebugGear"));
	return id === undefined ? undefined : allPieces(id);
}

/** True when some slot wears a gear piece (the weapon counts). */
export function hasGearPiece(pieces: GearPieces | undefined): boolean {
	if (pieces === undefined) return false;
	return GEAR_PIECE_SLOTS.some((slot) => pieces[slot] !== undefined);
}

/** True when some armour slot (the weapon not counted) wears a gear piece. */
export function hasArmourPiece(pieces: GearPieces | undefined): boolean {
	if (pieces === undefined) return false;
	return ARMOUR_SLOTS.some((slot) => pieces[slot] !== undefined);
}

/**
 * The look without the rank armour slots (helmet, shoulder, chest, cape, back) that a worn gear piece replaces. Slots without a
 * gear piece keep their look, and so do the other slots.
 */
export function withoutArmour(look: LookMap, pieces: GearPieces | undefined): LookMap {
	const out: LookMap = { ...look };
	if (pieces === undefined) return out;
	for (const slot of ARMOUR_SLOTS) {
		if (pieces[slot] !== undefined) out[slot] = undefined;
	}
	return out;
}

/**
 * The gear slot of a stored part of a set (GearMeshes.<id>_set). Cape: RuntimeCape, or any other part whose name contains "cape".
 * Helmet: Body "Head". Shoulder: Body "LeftUpperArm" or "RightUpperArm". Everything else is chest (RuntimeBuckle included).
 */
export function gearPieceSlot(part: Instance): GearPieceSlot {
	if (part.GetAttribute("RuntimeCape") === true) return "cape";
	if (part.GetAttribute("RuntimeBuckle") === true) return "chest";
	const name = string.lower(part.Name);
	if (name.find("cape", 1, true)[0] !== undefined) return "cape";
	const body = part.GetAttribute("Body");
	if (body === "Head") return "helmet";
	if (body === "LeftUpperArm" || body === "RightUpperArm") return "shoulder";
	return "chest";
}

/** Blanks the lord's shirt and pants and colours the torso and legs dark. Head, hands and arms keep their skin. */
function dyeUndersuit(avatar: Model): void {
	for (const d of avatar.GetDescendants()) {
		if (d.IsA("Shirt")) d.ShirtTemplate = "";
		else if (d.IsA("Pants")) d.PantsTemplate = "";
		else if (d.IsA("BodyColors")) d.Destroy(); // it would paint the skin colour back over the undersuit
	}
	for (const name of UNDERSUIT_PARTS) {
		const child = avatar.FindFirstChild(name);
		if (child?.IsA("BasePart")) child.Color = UNDERSUIT;
	}
}

/**
 * Puts the painted armour-clothing of GearMeshes.<gearId>_cloth on the limbs: one SurfaceAppearance (colour, normal, metalness,
 * roughness) per limb, painted over that limb's own UV layout. A template only applies to a limb whose MeshId matches its
 * "MeshId" attribute (other bodies keep the dark undersuit from dyeUndersuit). Head and hands are never touched.
 * Returns the number of limbs painted.
 */
function applyGearCloth(avatar: Model, gearId: string): number {
	const cloth = gearMeshes()?.FindFirstChild(`${gearId}_cloth`);
	if (cloth === undefined) return 0;
	let painted = 0;
	for (const tpl of cloth.GetChildren()) {
		if (!tpl.IsA("SurfaceAppearance")) continue;
		const limb = avatar.FindFirstChild(tpl.Name);
		if (limb === undefined || !limb.IsA("MeshPart")) continue;
		const want = tpl.GetAttribute("MeshId");
		if (typeIs(want, "string") && limb.MeshId.find(want, 1, true)[0] === undefined) continue;
		limb.FindFirstChildOfClass("SurfaceAppearance")?.Destroy();
		tpl.Clone().Parent = limb;
		limb.Color = Color3.fromRGB(255, 255, 255);
		painted++;
	}
	return painted;
}

/**
 * Puts the armour of the worn gear pieces on the lord model, slot by slot: a helmet of one item may go with the chest of another.
 * Each distinct gear id puts on only the parts of its own slots (gearPieceSlot / ornatePieceSlot). The painted cloth, the
 * undersuit and the armour fx come with the chest piece. The weapon is not armour (see attachGearWeapon). Returns false with a
 * warning when a piece's set is missing; the other pieces are still put on.
 */
export function equipGearPieces(avatar: Model, gear: Folder, pieces: GearPieces): boolean {
	const bySet = new Map<string, GearPieceSlot[]>();
	for (const slot of ARMOUR_SLOTS) {
		const id = pieces[slot];
		if (id === undefined) continue;
		const slots = bySet.get(id) ?? [];
		slots.push(slot);
		bySet.set(id, slots);
	}
	let ok = true;
	for (const [id, slots] of bySet) {
		if (!equipSlots(avatar, gear, id, slots)) ok = false;
	}
	return ok;
}

/** The whole item: every armour slot of gear `gearId` (its weapon not included). Same as equipGearPieces(allPieces(gearId)) without the weapon. */
export function equipGear(avatar: Model, gear: Folder, gearId: string): boolean {
	const pieces = allPieces(gearId);
	pieces.weapon = undefined;
	return equipGearPieces(avatar, gear, pieces);
}

/** Puts the parts of GearMeshes.<gearId>_set that belong to `slots` on the lord (see equipGearPieces). */
function equipSlots(avatar: Model, gear: Folder, gearId: string, slots: GearPieceSlot[]): boolean {
	const set = gearMeshes()?.FindFirstChild(`${gearId}_set`);
	if (set === undefined) {
		warn(`[${gearId}] 找不到 GearMeshes.${gearId}_set`);
		return false;
	}
	const chest = slots.includes("chest");
	if (chest) {
		dyeUndersuit(avatar);
		applyGearCloth(avatar, gearId);
	}
	let hide = false;
	const style = chest ? tierFxStyle(gearId) : undefined;
	const ornate = ornateOf(gearId);
	const keep = (name: string) => slots.includes(ornatePieceSlot(name));
	const replaced: MeshPart[] = [];
	for (const d of set.GetDescendants()) {
		if (!d.IsA("MeshPart")) continue;
		const slot = gearPieceSlot(d);
		if (!slots.includes(slot)) continue;
		// The hair goes only for a kept helmet part.
		if (slot === "helmet" && d.GetAttribute("HideHair") === true) hide = true;
		if (ornate !== undefined && d.GetAttribute("RuntimeCape") !== true) {
			replaced.push(d);
			continue;
		}
		// Run-time cloth cape and coiled-snake buckle (EditableMesh); the stored mesh is the fallback when building fails.
		if (d.GetAttribute("RuntimeCape") === true || d.GetAttribute("RuntimeBuckle") === true) {
			const template = d;
			task.spawn(() => {
				const ok = template.GetAttribute("RuntimeCape") === true ? buildGearCape(avatar, gear, template) : buildGearBuckle(avatar, gear, template);
				if (!ok) fitTemplate(template, avatar, gear, GEAR_BASE);
			});
			continue;
		}
		fitTemplate(d, avatar, gear, GEAR_BASE);
	}
	if (hide) hideHair(avatar);
	if (ornate !== undefined) {
		task.spawn(() => {
			if (!equipOrnate(avatar, gear, ornate.id, ornate.surface, keep)) for (const d of replaced) fitTemplate(d, avatar, gear, GEAR_BASE);
			if (style !== undefined && gear.Parent !== undefined) {
				// Only the gold wolf swaps the legend fx for the soft gold tier fx; every other ornate set is as before.
				// Restrained tier: only the subtle glints (and the weapon's gold swing trail).
				if (ornate.id === "wolf_gold") addWolfGoldGlints(gear, fxScale(avatar));
				else addLegendArmourFx(avatar, gear, fxScale(avatar));
			}
		});
	} else if (gearId === "tortoise_3") addWolfGoldGlints(gear, fxScale(avatar)); // gold tier of the tortoise: glints only (and the gold swing trail)
	else if (style !== undefined) addTierArmourFx(avatar, gear, style);
	return true;
}

const pieceCache = new Map<string, boolean>();

/**
 * Whether gear `gearId` has a piece for `slot`, for the UI (which slots a gear can fill). Chest: the set exists. Weapon: the weapon
 * mesh exists. Other slots: the set's stored parts of that slot, or the ornate design's pieces (the stored parts stand in only
 * for a failed ornate build, except the cape). Cached once the set is found.
 */
export function gearHasPiece(gearId: string, slot: GearPieceSlot): boolean {
	if (slot === "weapon") return gearWeaponTemplate(gearId) !== undefined;
	const key = `${gearId}/${slot}`;
	const hit = pieceCache.get(key);
	if (hit !== undefined) return hit;
	const set = gearMeshes()?.FindFirstChild(`${gearId}_set`);
	if (set === undefined) return false;
	const has = slotHasPiece(gearId, set, slot);
	pieceCache.set(key, has);
	return has;
}

function slotHasPiece(gearId: string, set: Instance, slot: GearPieceSlot): boolean {
	if (slot === "chest") return true;
	const ornate = ornateOf(gearId);
	if (ornate !== undefined && ornatePieceSlots(ornate.id).includes(slot)) return true;
	for (const d of set.GetDescendants()) {
		if (!d.IsA("MeshPart") || gearPieceSlot(d) !== slot) continue;
		if (ornate === undefined || d.GetAttribute("RuntimeCape") === true) return true;
	}
	return false;
}

/**
 * The procedural armour of the gear: set attribute Ornate = a gearOrnate.ts design, and the set's OrnateSurface atlas. It takes
 * the place of the stored pieces, which remain the fallback. Undefined for gear without it.
 */
function ornateOf(gearId: string): { id: string; surface: SurfaceAppearance } | undefined {
	const set = gearMeshes()?.FindFirstChild(`${gearId}_set`);
	const id = set?.GetAttribute("Ornate");
	const surface = set?.FindFirstChild("OrnateSurface");
	if (!hasOrnateDesign(id) || surface === undefined || !surface.IsA("SurfaceAppearance")) return undefined;
	return { id, surface };
}

/** The gear's weapon mesh (GearMeshes.<gearId>_weapon), or undefined when the place has none. */
export function gearWeaponTemplate(gearId: string): MeshPart | undefined {
	const template = gearMeshes()?.FindFirstChild(`${gearId}_weapon`);
	return template?.IsA("MeshPart") ? template : undefined;
}

/**
 * Holds the gear weapon in the lord's right hand, welded the same way as the lord weapon in weapons.ts: the weapon is a
 * Model named "Weapon" whose part has a RightGrip attachment, welded to the hand's RightGripAttachment. It replaces the
 * lord's default "Weapon". Returns false and leaves the default in place when the mesh has no RightGrip attachment.
 * factor is the avatar scale relative to its template (as in attachWeapons).
 */
export function attachGearWeapon(avatar: Model, template: MeshPart, factor: number): boolean {
	const weapon = new Instance("Model");
	template.Clone().Parent = weapon;
	weapon.Name = "Weapon";
	if (factor > 0 && factor !== 1) {
		weapon.ScaleTo(weapon.GetScale() * factor);
	}

	let welded = false;
	let gripPart: BasePart | undefined;
	for (const d of weapon.GetDescendants()) {
		if (!d.IsA("Attachment") || d.Name !== "RightGrip") continue;
		const part = d.Parent;
		if (part === undefined || !part.IsA("BasePart")) continue;
		const hand = avatar.FindFirstChild("RightHand");
		if (hand === undefined || !hand.IsA("BasePart")) continue;
		const grip = hand.FindFirstChild("RightGripAttachment");
		if (grip === undefined || !grip.IsA("Attachment")) continue;
		part.Massless = true;
		part.CanCollide = false;
		part.CanQuery = false;
		part.CanTouch = false;
		part.Anchored = false;
		const weld = new Instance("Weld");
		weld.Name = "WeaponGrip";
		weld.Part0 = hand;
		weld.Part1 = part;
		// GripRot (degrees, template attribute): turns the weapon about the grip so its shaft stays clear of the body and head.
		const rotAttr = template.GetAttribute("GripRot");
		const rot = typeIs(rotAttr, "Vector3") ? rotAttr : Vector3.zero;
		weld.C0 = grip.CFrame.mul(CFrame.Angles(math.rad(rot.X), math.rad(rot.Y), math.rad(rot.Z)));
		weld.C1 = d.CFrame;
		weld.Parent = part;
		gripPart = part;
		welded = true;
	}
	if (!welded) {
		weapon.Destroy();
		return false;
	}
	// Template name "<gearId>_weapon": the tier 3 and tier 4 glint goes on the weapon part.
	const gearId = string.sub(template.Name, 1, -8);
	const weaponStyle = tierFxStyle(gearId);
	if (gripPart !== undefined && weaponStyle !== undefined && ornateOf(gearId)?.id !== "wolf_gold" && ornateOf(gearId) !== undefined) addLegendWeaponFx(gripPart, fxScale(avatar));
	else if (gripPart !== undefined && weaponStyle !== undefined) addTierWeaponFx(gripPart, fxScale(avatar), weaponStyle);
	for (const d of weapon.GetDescendants()) {
		if (d.IsA("BasePart")) {
			d.CanCollide = false;
			d.CanQuery = false;
			d.CanTouch = false;
			d.Massless = true;
		}
	}
	avatar.FindFirstChild("Weapon")?.Destroy();
	weapon.Parent = avatar;
	const ornate = ornateOf(gearId);
	if (ornate !== undefined && gripPart !== undefined) {
		const blade = gripPart;
		task.spawn(() => equipOrnateWeapon(blade, ornate.id, ornate.surface));
	}
	return true;
}

// ---------------------------------------------------------------------------------------------------------------------
// Run-time cloth cape. A 16 x 16 double-sided grid (EditableMesh) with vertical pleats modelled in the geometry, skinned to a
// 4-bone chain down the centre (bones are authored in the mesh with row-blended weights). CreateMeshPartAsync does not expose
// the bones as Bone instances and AssetService:CreateAssetAsync is not available, so the same bone chain is evaluated on the
// CPU each frame (updateGearCape) and the vertex positions are written back with BatchSetValues.
// ---------------------------------------------------------------------------------------------------------------------
const CAPE_COLS = 16;
const CAPE_ROWS = 16;
const CAPE_BONES = 4;
const CAPE_TOP = 0.9; // collar line, studs above the UpperTorso centre at the reference size
const CAPE_H = 3.97; // collar to hem (mid-calf on the user avatar: hem world Y 0.47 at scale 1.6155)
const CAPE_THICK = 0.04;
const TORSO_REF_Y = 2.4593; // UpperTorso height the cape dimensions are given for
const LOWER_REF_Y = 0.8176;

interface CapeState {
	mesh: EditableMesh;
	ids: number[];
	bind: Vector3[];
	lo: number[];
	w: number[];
	bonePos: Vector3[];
	time: number;
	lift: number;
	wave: number;
	pos: Vector3[];
	/** Extra backward bend (rad per joint) that keeps the legs out of the cape; eased. */
	boost: number;
	/** Bone positions in the torso-local (uncentred) cape frame, reference units. */
	bu: Vector3[];
	legs: BasePart[];
	torso: BasePart;
	k: number;
	column: { p: Vector3; lo: number; weight: number }[];
}
const capes = new Map<Folder, CapeState>();

function capeHalfWidth(t: number): number {
	return 1 * (1 + 0.5 * t ** 1.2);
}
function capeBaseZ(t: number, xn: number): number {
	const edge = math.max(0, (math.abs(xn) - 0.75) / 0.25);
	return 0.86 + 0.2 * t ** 1.4 - 0.3 * (1 - t) * (1 - t) * edge * edge;
}
/** hem > 0 (template attribute CapeHem, studs): scalloped hem in four lobes that flares slightly out from the legs. */
function capePointAt(c: number, r: number, hem = 0, len = 1): Vector3 {
	const t = r / CAPE_ROWS;
	const xn = (c / CAPE_COLS) * 2 - 1;
	const z = capeBaseZ(t, xn) + 0.15 * t * math.cos(3 * math.pi * (xn + 1)) + hem * 0.9 * t ** 6;
	const notch = hem * (1 - math.abs(math.sin((math.pi * c) / 4))) * t ** 12;
	return new Vector3(xn * capeHalfWidth(t), CAPE_TOP - t * CAPE_H * len + notch, z);
}

/** Builds the cape and welds it to the UpperTorso. Returns false (nothing attached) when the engine refuses. */
function buildGearCape(avatar: Model, gear: Folder, template: MeshPart): boolean {
	const torso = avatar.FindFirstChild("UpperTorso");
	if (torso === undefined || !torso.IsA("BasePart")) return false;
	const hemAttr = template.GetAttribute("CapeHem");
	const hem = typeIs(hemAttr, "number") ? hemAttr : 0;
	// One fixed cape length for every set and tier (user decision 2026-12-16); the CapeLen attribute is ignored.
	const len = 0.92;
	const capePoint = (c: number, r: number) => capePointAt(c, r, hem, len);
	const [ok, result] = pcall(() => {
		const em = AssetService.CreateEditableMesh();
		const stride = CAPE_COLS + 1;
		const idx = (c: number, r: number) => r * stride + c;
		// Smooth normals from the surface tangents.
		const normals: Vector3[] = [];
		for (let r = 0; r <= CAPE_ROWS; r++) {
			for (let c = 0; c <= CAPE_COLS; c++) {
				const tc = capePoint(math.min(c + 1, CAPE_COLS), r).sub(capePoint(math.max(c - 1, 0), r));
				const tr = capePoint(c, math.min(r + 1, CAPE_ROWS)).sub(capePoint(c, math.max(r - 1, 0)));
				let n = tc.Cross(tr).Unit;
				if (n.Z < 0) n = n.mul(-1);
				normals[idx(c, r)] = n;
			}
		}
		// Centre the mesh on its bounding box (like a MeshPart origin).
		let mn = new Vector3(math.huge, math.huge, math.huge);
		let mx = new Vector3(-math.huge, -math.huge, -math.huge);
		for (let r = 0; r <= CAPE_ROWS; r++) {
			for (let c = 0; c <= CAPE_COLS; c++) {
				const p = capePoint(c, r);
				const q = p.sub(new Vector3(0, 0, CAPE_THICK));
				mn = new Vector3(math.min(mn.X, p.X, q.X), math.min(mn.Y, p.Y, q.Y), math.min(mn.Z, p.Z, q.Z));
				mx = new Vector3(math.max(mx.X, p.X, q.X), math.max(mx.Y, p.Y, q.Y), math.max(mx.Z, p.Z, q.Z));
			}
		}
		const centre = mn.add(mx).div(2);
		const size = mx.sub(mn);
		const outV: number[] = [];
		const inV: number[] = [];
		const ids: number[] = [];
		const bind: Vector3[] = [];
		for (let r = 0; r <= CAPE_ROWS; r++) {
			for (let c = 0; c <= CAPE_COLS; c++) {
				const p = capePoint(c, r).sub(centre);
				const q = p.sub(new Vector3(0, 0, CAPE_THICK));
				const a = em.AddVertex(p);
				const b = em.AddVertex(q);
				outV[idx(c, r)] = a;
				inV[idx(c, r)] = b;
				ids.push(a, b);
				bind.push(p, q);
			}
		}
		// Bones: a chain down the centre, CFrames in mesh space (ParentId chains them).
		const bonePos: Vector3[] = [];
		const boneIds: number[] = [];
		for (let b = 0; b < CAPE_BONES; b++) {
			const t = b / (CAPE_BONES - 1);
			bonePos[b] = new Vector3(0, CAPE_TOP - t * CAPE_H * len, capeBaseZ(t, 0) - CAPE_THICK / 2).sub(centre);
			boneIds[b] =
				b === 0
					? em.AddBone({ Name: `CapeBone${b + 1}`, Virtual: false, CFrame: new CFrame(bonePos[b]) })
					: em.AddBone({ Name: `CapeBone${b + 1}`, Virtual: false, ParentId: boneIds[b - 1], CFrame: new CFrame(bonePos[b].sub(bonePos[b - 1])) });
		}
		const lo: number[] = [];
		const w: number[] = [];
		for (let r = 0; r <= CAPE_ROWS; r++) {
			const f = (r / CAPE_ROWS) * (CAPE_BONES - 1);
			const l = math.min(math.floor(f), CAPE_BONES - 2);
			for (let c = 0; c <= CAPE_COLS; c++) {
				for (const id of [outV[idx(c, r)], inV[idx(c, r)]]) {
					em.SetVertexBones(id, [boneIds[l], boneIds[l + 1]]);
					em.SetVertexBoneWeights(id, [1 - (f - l), f - l]);
					lo.push(l);
					w.push(f - l);
				}
			}
		}
		const uvO: number[] = [];
		const uvI: number[] = [];
		const nO: number[] = [];
		const nI: number[] = [];
		for (let r = 0; r <= CAPE_ROWS; r++) {
			for (let c = 0; c <= CAPE_COLS; c++) {
				const k = idx(c, r);
				uvO[k] = em.AddUV(new Vector2(c / CAPE_COLS, r / CAPE_ROWS));
				uvI[k] = em.AddUV(new Vector2(1 - c / CAPE_COLS, r / CAPE_ROWS));
				nO[k] = em.AddNormal(normals[k]);
				nI[k] = em.AddNormal(normals[k].mul(-1));
			}
		}
		const tri = (a: number, b: number, c: number, ua: number, ub: number, uc: number, na: number, nb: number, nc: number) => {
			const f = em.AddTriangle(a, b, c);
			em.SetFaceUVs(f, [ua, ub, uc]);
			em.SetFaceNormals(f, [na, nb, nc]);
		};
		for (let r = 0; r < CAPE_ROWS; r++) {
			for (let c = 0; c < CAPE_COLS; c++) {
				const a = idx(c, r);
				const b = idx(c + 1, r);
				const c2 = idx(c + 1, r + 1);
				const d = idx(c, r + 1);
				tri(outV[a], outV[d], outV[c2], uvO[a], uvO[d], uvO[c2], nO[a], nO[d], nO[c2]);
				tri(outV[a], outV[c2], outV[b], uvO[a], uvO[c2], uvO[b], nO[a], nO[c2], nO[b]);
				tri(inV[a], inV[c2], inV[d], uvI[a], uvI[c2], uvI[d], nI[a], nI[c2], nI[d]);
				tri(inV[a], inV[b], inV[c2], uvI[a], uvI[b], uvI[c2], nI[a], nI[b], nI[c2]);
			}
		}
		// Edge strips close the thickness on the two sides and the hem.
		const strip = (k1: number, k2: number, flip: boolean, n: Vector3) => {
			const ne = em.AddNormal(n);
			const f1 = flip ? em.AddTriangle(outV[k1], inV[k1], inV[k2]) : em.AddTriangle(outV[k1], inV[k2], inV[k1]);
			const f2 = flip ? em.AddTriangle(outV[k1], inV[k2], outV[k2]) : em.AddTriangle(outV[k1], outV[k2], inV[k2]);
			em.SetFaceUVs(f1, [uvO[k1], uvO[k1], uvO[k2]]);
			em.SetFaceNormals(f1, [ne, ne, ne]);
			em.SetFaceUVs(f2, [uvO[k1], uvO[k2], uvO[k2]]);
			em.SetFaceNormals(f2, [ne, ne, ne]);
		};
		for (let r = 0; r < CAPE_ROWS; r++) {
			strip(idx(0, r), idx(0, r + 1), false, new Vector3(1, 0, 0));
			strip(idx(CAPE_COLS, r), idx(CAPE_COLS, r + 1), true, new Vector3(-1, 0, 0));
		}
		for (let c = 0; c < CAPE_COLS; c++) strip(idx(c, CAPE_ROWS), idx(c + 1, CAPE_ROWS), true, new Vector3(0, -1, 0));

		// A fixed-size copy (same vertex ids) books far less of the client's small EditableMesh budget than a growable mesh.
		const fixed = AssetService.CreateEditableMeshAsync(Content.fromObject(em), { FixedSize: true });
		em.Destroy();
		const part = AssetService.CreateMeshPartAsync(Content.fromObject(fixed));
		return { em: fixed, part, ids, bind, lo, w, bonePos, centre, size };
	});
	if (!ok) {
		warn(`[cape] EditableMesh 建立失敗：${result}`);
		return false;
	}
	const k = torso.Size.Y / TORSO_REF_Y;
	const part = result.part;
	part.Size = result.size.mul(k);
	part.Anchored = false;
	part.CanCollide = false;
	part.CanTouch = false;
	part.CanQuery = false;
	part.Massless = true;
	part.CastShadow = true;
	part.Material = Enum.Material.Fabric;
	part.Color = new Color3(1, 1, 1);
	const tex = template.GetAttribute("CapeTexture");
	if (typeIs(tex, "string")) part.TextureID = tex;
	const rel = new CFrame(result.centre.mul(k));
	part.CFrame = torso.CFrame.mul(rel);
	const weld = new Instance("Weld");
	weld.Part0 = torso;
	weld.Part1 = part;
	weld.C0 = rel;
	weld.Parent = part;
	part.Name = `${GEAR_BASE}Mesh_cape`;
	part.Parent = gear;
	capes.set(gear, {
		mesh: result.em,
		ids: result.ids,
		bind: result.bind,
		lo: result.lo,
		w: result.w,
		bonePos: result.bonePos,
		time: 0,
		lift: 0,
		wave: 0,
		pos: [...result.bind],
		boost: 0,
		bu: result.bonePos.map((b) => b.add(result.centre)),
		legs: LEG_PARTS.mapFiltered((n) => {
			const p = avatar.FindFirstChild(n);
			return p !== undefined && p.IsA("BasePart") ? p : undefined;
		}),
		torso,
		k,
		column: capeColumn(len),
	});
	return true;
}


const LEG_PARTS = ["RightUpperLeg", "RightLowerLeg", "LeftUpperLeg", "LeftLowerLeg", "RightFoot", "LeftFoot"];
const CAPE_BOOSTS = [0, 0.07, 0.14, 0.21, 0.28, 0.36, 0.45, 0.56, 0.68];

/** The bone chain's skinning transforms. bp = bone positions (centred for the mesh, torso-local for tests). */
function capeChain(bp: Vector3[], time: number, lift: number, wave: number, boost: number): CFrame[] {
	const tau = 2 * math.pi;
	const skin: CFrame[] = [];
	let world = new CFrame();
	for (let b = 0; b < CAPE_BONES; b++) {
		const rel = b === 0 ? bp[0] : bp[b].sub(bp[b - 1]);
		let pitch = 0;
		let roll = 0;
		if (b > 0) {
			const idle = 0.03 + 0.025 * math.sin(tau * 0.4 * time - b * 0.8);
			const w = 0.1 * wave * math.sin(tau * 2.4 * time - b * 1.2);
			pitch = math.max(0.01, idle + lift * 0.27 + w) + boost;
			roll = (0.03 + 0.05 * wave) * math.sin(tau * 0.3 * time + b * 0.6) * (b / 3);
		}
		world = world.mul(new CFrame(rel)).mul(CFrame.Angles(-pitch, 0, roll));
		skin[b] = world.mul(new CFrame(bp[b]).Inverse());
	}
	return skin;
}

/** Project eligible leg box corners into the torso YZ plane once for all bend trials. */
function legCorners(st: CapeState): Vector2[] {
	const out: Vector2[] = [];
	const torso = st.torso.CFrame;
	for (const leg of st.legs) {
		const h = leg.Size.div(2);
		const frame = leg.CFrame;
		for (let sx = -1; sx <= 1; sx += 2) {
			for (let sy = -1; sy <= 1; sy += 2) {
				for (let sz = -1; sz <= 1; sz += 2) {
					const q = torso.PointToObjectSpace(frame.PointToWorldSpace(new Vector3(h.X * sx, h.Y * sy, h.Z * sz))).div(st.k);
					if (math.abs(q.X) < 1.3) out.push(new Vector2(q.Y, q.Z));
				}
			}
		}
	}
	return out;
}

// The centre column's rest points and bone weights depend only on the cape length.
const COLUMNS = new Map<number, { p: Vector3; lo: number; weight: number }[]>();
function capeColumn(len: number): { p: Vector3; lo: number; weight: number }[] {
	const known = COLUMNS.get(len);
	if (known !== undefined) return known;
	const out: { p: Vector3; lo: number; weight: number }[] = [];
	for (let r = 0; r <= CAPE_ROWS; r++) {
		const f = (r / CAPE_ROWS) * (CAPE_BONES - 1);
		const lo = math.min(math.floor(f), CAPE_BONES - 2);
		out.push({ p: capePointAt(CAPE_COLS / 2, r, 0, len), lo, weight: f - lo });
	}
	COLUMNS.set(len, out);
	return out;
}

/** Deepest leg penetration. Bend trials can stop at the first corner that rules out the bend. */
function capeLegDepth(skin: CFrame[], corners: Vector2[], column: { p: Vector3; lo: number; weight: number }[], stopAbove?: number): number {
	let worst = -1e9;
	if (corners.size() === 0) return worst;
	let prev: Vector2 | undefined;
	for (const { p, lo, weight } of column) {
		const w = skin[lo].PointToWorldSpace(p).Lerp(skin[lo + 1].PointToWorldSpace(p), weight);
		const a = prev;
		prev = new Vector2(w.Y, w.Z);
		if (a === undefined) continue;
		const d = prev.sub(a);
		const lengthSq = d.Dot(d);
		if (lengthSq === 0) continue;
		let n = new Vector2(-d.Y, d.X).Unit;
		if (n.Y < 0) n = n.mul(-1);
		for (const q of corners) {
			const offset = q.sub(a);
			const u = offset.Dot(d) / lengthSq;
			if (u < -0.15 || u > 1.15) continue; // overlap closes the gaps at the bends
			// No small distance cut-off: a leg far behind the cape is the worst case, not a clear one.
			if (q.sub(a.add(d.mul(u))).Magnitude < 2.5) {
				worst = math.max(worst, offset.Dot(n) + CAPE_THICK);
				if (stopAbove !== undefined && worst > stopAbove) return worst;
			}
		}
	}
	return worst;
}

/** Studio QA: how far a leg corner reaches past the cape's front face right now (reference units; <= 0 is clear), and the eased extra bend. */
export function debugCapeState(gear: Folder): LuaTuple<[number, number]> | undefined {
	const st = capes.get(gear);
	if (st === undefined) return undefined;
	return $tuple(capeLegDepth(capeChain(st.bu, st.time, st.lift, st.wave, st.boost), legCorners(st), st.column), st.boost);
}

const CAPE_RUN_SPEED = 45; // studs/s of a full sprint (measured: run about 30, sprint about 50) for the cape lift
const CAPE_EASE = 5;

/**
 * Per frame: sways the cape at rest, lifts it back with speed and runs a flutter wave down the bone chain. Lift and wave are
 * eased; every joint stays at or behind the vertical (never swings forward into the legs). speed = studs/s of the lord.
 */
export function updateGearCape(gear: Folder, dt: number, speed: number): void {
	const st = capes.get(gear);
	if (st === undefined) return;
	if (gear.Parent === undefined) {
		st.mesh.Destroy();
		capes.delete(gear);
		return;
	}
	st.time += dt;
	const ease = math.min(1, dt * CAPE_EASE);
	const s = math.clamp(speed / CAPE_RUN_SPEED, 0, 1.3);
	st.lift += (s - st.lift) * (s > st.lift ? math.min(1, dt * 14) : ease);
	st.wave += (math.min(s, 1) - st.wave) * ease;
	// Chain: bone 1 (collar) stays put; joints 2..4 bend back by the eased lift plus idle sway and the travelling wave.
	// If a leg would reach the cape, the extra bend (boost) is raised until the centre line clears it, then eased in/out.
	const corners = legCorners(st);
	let want = 0;
	for (const trial of CAPE_BOOSTS) {
		want = trial;
		const clearance = -0.03;
		if (capeLegDepth(capeChain(st.bu, st.time, st.lift, st.wave, trial), corners, st.column, clearance) <= clearance) break;
	}
	st.boost = want > st.boost ? want : st.boost + (want - st.boost) * math.min(1, dt * 3);
	const skin = capeChain(st.bonePos, st.time, st.lift, st.wave, st.boost);
	if (RunService.IsStudio() && Workspace.GetAttribute("DebugCape") === true) {
		// Studio QA: the tester reads these from the gear folder (depth > 0 = a leg is through the cape).
		gear.SetAttribute("CapeDepth", capeLegDepth(capeChain(st.bu, st.time, st.lift, st.wave, st.boost), corners, st.column));
		gear.SetAttribute("CapeBoost", st.boost);
	}
	const pos = st.pos;
	for (let i = 0; i < st.ids.size(); i++) {
		const l = st.lo[i];
		const p = st.bind[i];
		pos[i] = skin[l].PointToWorldSpace(p).Lerp(skin[l + 1].PointToWorldSpace(p), st.w[i]);
	}
	st.mesh.BatchSetValues(st.ids, pos);
}

// ---------------------------------------------------------------------------------------------------------------------
// Belt buckle: a flat round plate with a raised, coiled snake ridge (two turns, head bump at the end).
// ---------------------------------------------------------------------------------------------------------------------
function buildGearBuckle(avatar: Model, gear: Folder, template: MeshPart): boolean {
	const body = avatar.FindFirstChild("LowerTorso");
	if (body === undefined || !body.IsA("BasePart")) return false;
	const [ok, result] = pcall(() => {
		const em = AssetService.CreateEditableMesh();
		const R = 0.34;
		const T = 0.05; // plate half thickness
		const SEG = 28;
		// The plate faces -Z (front of the lord). Front face at z = -T, back at z = +T.
		const vertex = (x: number, y: number, z: number) => em.AddVertex(new Vector3(x, y, z));
		const centre = vertex(0, 0, -T);
		const ringF: number[] = [];
		const ringB: number[] = [];
		for (let i = 0; i < SEG; i++) {
			const a = (i / SEG) * 2 * math.pi;
			ringF.push(vertex(R * math.cos(a), R * math.sin(a), -T));
			ringB.push(vertex(R * math.cos(a), R * math.sin(a), T));
		}
		const backC = vertex(0, 0, T);
		for (let i = 0; i < SEG; i++) {
			const j = (i + 1) % SEG;
			em.AddTriangle(centre, ringF[j], ringF[i]);
			em.AddTriangle(backC, ringB[i], ringB[j]);
			em.AddTriangle(ringF[i], ringF[j], ringB[j]);
			em.AddTriangle(ringF[i], ringB[j], ringB[i]);
		}
		// Raised rim ring and the coiled snake body (a triangular-section ridge along a spiral).
		const ridge = (points: Vector3[], half: number, height: number) => {
			let prevL = 0;
			let prevT = 0;
			let prevR = 0;
			for (let i = 0; i < points.size(); i++) {
				const p = points[i];
				const a = points[math.min(i + 1, points.size() - 1)].sub(points[math.max(i - 1, 0)]);
				const side = new Vector3(-a.Y, a.X, 0).Unit.mul(half);
				const l = vertex(p.X - side.X, p.Y - side.Y, -T);
				const top = vertex(p.X, p.Y, -T - height);
				const r = vertex(p.X + side.X, p.Y + side.Y, -T);
				if (i > 0) {
					em.AddTriangle(prevL, prevT, top);
					em.AddTriangle(prevL, top, l);
					em.AddTriangle(prevT, prevR, r);
					em.AddTriangle(prevT, r, top);
				}
				prevL = l;
				prevT = top;
				prevR = r;
			}
		};
		const rim: Vector3[] = [];
		for (let i = 0; i <= SEG; i++) {
			const a = (i / SEG) * 2 * math.pi;
			rim.push(new Vector3((R - 0.035) * math.cos(a), (R - 0.035) * math.sin(a), 0));
		}
		ridge(rim, 0.03, 0.025);
		const coil: Vector3[] = [];
		const N = 56;
		for (let i = 0; i <= N; i++) {
			const t = i / N;
			const a = t * 2 * math.pi * 2.1 + 0.6;
			const rad = 0.045 + t * 0.2;
			coil.push(new Vector3(rad * math.cos(a), rad * math.sin(a), 0));
		}
		ridge(coil, 0.035, 0.045);
		// Snake head: a small raised octagon at the outer end of the coil.
		const head = coil[N];
		const hc = vertex(head.X, head.Y, -T - 0.07);
		const hr: number[] = [];
		for (let i = 0; i < 8; i++) {
			const a = (i / 8) * 2 * math.pi;
			hr.push(vertex(head.X + 0.05 * math.cos(a), head.Y + 0.05 * math.sin(a), -T));
		}
		for (let i = 0; i < 8; i++) em.AddTriangle(hc, hr[i], hr[(i + 1) % 8]);
		const part = AssetService.CreateMeshPartAsync(Content.fromObject(em));
		return { em, part };
	});
	if (!ok) {
		warn(`[buckle] EditableMesh 建立失敗：${result}`);
		return false;
	}
	const k = body.Size.Y / LOWER_REF_Y;
	const part = result.part;
	part.Anchored = false;
	part.CanCollide = false;
	part.CanTouch = false;
	part.CanQuery = false;
	part.Massless = true;
	part.Material = Enum.Material.Metal;
	const tint = template.GetAttribute("BuckleColor");
	part.Color = typeIs(tint, "Color3") ? tint : Color3.fromRGB(196, 152, 54);
	part.Size = part.Size.mul(k * 1.15);
	const rel = new CFrame(0, 0.08 * body.Size.Y, -body.Size.Z / 2 - 0.02 * k);
	part.CFrame = body.CFrame.mul(rel);
	const weld = new Instance("Weld");
	weld.Part0 = body;
	weld.Part1 = part;
	weld.C0 = rel;
	weld.Parent = part;
	part.Name = `${GEAR_BASE}Mesh_${template.Name}`;
	part.Parent = gear;
	return true;
}

// ---------------------------------------------------------------------------------------------------------------------
// Tier 3 (高階) gold and tier 4 (red) shimmer: faint motes on the cuirass and pauldrons, a soft light on the cuirass, and a
// glint on the weapon. Tier 4 uses pale gold and runs about 1.5 times busier. Tiers 1-2 get nothing. Particles and light
// only, no flames, bolts or wind, so paid generals' fx stay far flashier. Every piece is named "GearFx" and
// parented under the part it decorates, so it is destroyed with the gear.

const FX_TEXTURE = "rbxasset://textures/particles/sparkles_main.dds";

/** Colour and strength of a tier's shimmer: rate scales the particle rates, light is the cuirass PointLight. */
interface TierFxStyle {
	readonly colors: ColorSequence;
	readonly rate: number;
	readonly light: Color3;
	readonly lightBrightness: number;
}

const GOLD_FX: TierFxStyle = {
	colors: new ColorSequence([
		new ColorSequenceKeypoint(0, Color3.fromRGB(255, 190, 70)),
		new ColorSequenceKeypoint(1, Color3.fromRGB(255, 150, 30)),
	]),
	rate: 1,
	light: Color3.fromRGB(255, 190, 90),
	lightBrightness: 0.5,
};

/** Gold fx on a steel-and-fur set: the same gold motes, but a faint pale light, since the strong orange one stains grey metal and fur. */
function goldSoftFx(): TierFxStyle {
	return { colors: GOLD_FX.colors, rate: 1, light: Color3.fromRGB(255, 238, 205), lightBrightness: 0.1 };
}

const RED_FX: TierFxStyle = {
	colors: new ColorSequence([
		new ColorSequenceKeypoint(0, Color3.fromRGB(255, 226, 150)),
		new ColorSequenceKeypoint(1, Color3.fromRGB(232, 196, 110)),
	]),
	rate: 1.5,
	light: Color3.fromRGB(255, 214, 150),
	lightBrightness: 0.7,
};

/** The shimmer style for the gear's tier: gold for tier 3, red for tier 4, undefined for tiers 1-2 (no fx). */
function tierFxStyle(gearId: string): TierFxStyle | undefined {
	const tier = gearById(gearId)?.tier;
	if (tier === 3) return GOLD_FX;
	if (tier === 4) return RED_FX;
	return undefined;
}

/** Avatar scale relative to the reference torso the fx sizes are given for (1 when the torso is missing). */
function fxScale(avatar: Model): number {
	const torso = avatar.FindFirstChild("UpperTorso");
	return torso?.IsA("BasePart") ? torso.Size.Y / TORSO_REF_Y : 1;
}

/** Tiny motes drifting up off the part's surface, in the tier's colour. */
function addTierMotes(part: BasePart, rate: number, k: number, style: TierFxStyle): void {
	const motes = new Instance("ParticleEmitter");
	motes.Name = "GearFx";
	motes.Texture = FX_TEXTURE;
	motes.Color = style.colors;
	motes.Rate = rate * style.rate;
	motes.Lifetime = new NumberRange(0.9, 1.5);
	motes.Size = new NumberSequence([
		new NumberSequenceKeypoint(0, 0),
		new NumberSequenceKeypoint(0.5, 0.16 * k),
		new NumberSequenceKeypoint(1, 0),
	]);
	motes.Transparency = new NumberSequence([
		new NumberSequenceKeypoint(0, 1),
		new NumberSequenceKeypoint(0.5, 0.25),
		new NumberSequenceKeypoint(1, 1),
	]);
	motes.Speed = new NumberRange(0.4, 0.9);
	motes.SpreadAngle = new Vector2(25, 25);
	motes.EmissionDirection = Enum.NormalId.Top;
	motes.Acceleration = new Vector3(0, 0.8, 0);
	motes.LightEmission = 0.35;
	motes.LightInfluence = 0;
	motes.LockedToPart = false;
	motes.Shape = Enum.ParticleEmitterShape.Box;
	motes.ShapeStyle = Enum.ParticleEmitterShapeStyle.Surface;
	motes.Parent = part;
}

/** Motes on the cuirass and both pauldrons, plus a soft light on the cuirass, in the tier's style. Missing parts are skipped. */
function addTierArmourFx(avatar: Model, gear: Folder, style: TierFxStyle): void {
	const k = fxScale(avatar);
	const cuirass = gear.FindFirstChild("GearMesh_cuirass");
	if (cuirass?.IsA("MeshPart")) {
		addTierMotes(cuirass, 4, k, style);
		const light = new Instance("PointLight");
		light.Name = "GearFx";
		light.Color = style.light;
		light.Brightness = style.lightBrightness;
		light.Range = 7 * k;
		light.Shadows = false;
		light.Parent = cuirass;
	}
	for (const name of ["GearMesh_pauldron_Right", "GearMesh_pauldron_Left"]) {
		const pauldron = gear.FindFirstChild(name);
		if (pauldron?.IsA("MeshPart")) addTierMotes(pauldron, 2, k, style);
	}
}

/** A slow glint on the weapon part itself, in the tier's colour. */
function addTierWeaponFx(part: BasePart, k: number, style: TierFxStyle): void {
	const glint = new Instance("ParticleEmitter");
	glint.Name = "GearFx";
	glint.Texture = FX_TEXTURE;
	glint.Color = style.colors;
	glint.Rate = 5 * style.rate;
	glint.Lifetime = new NumberRange(0.4, 0.8);
	glint.Size = new NumberSequence([
		new NumberSequenceKeypoint(0, 0),
		new NumberSequenceKeypoint(0.5, 0.12 * k),
		new NumberSequenceKeypoint(1, 0),
	]);
	glint.Speed = new NumberRange(0.1, 0.3);
	glint.LightEmission = 0.35;
	glint.LockedToPart = true;
	glint.Parent = part;
}
