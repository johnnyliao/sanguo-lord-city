/** Generic weapon clone helper: a LookMeshes template welded to an outfit hand (blade and spear both use it, see warlordWeapons.ts). */
import { OUTFIT_WEAPON_WELD } from "./warlordRig";

const ReplicatedStorage = game.GetService("ReplicatedStorage");

function vectorAttr(source: Instance, name: string, fallback: Vector3): Vector3 {
	const value = source.GetAttribute(name);
	return typeIs(value, "Vector3") ? value : fallback;
}

/** Removes the component of `vector` along the unit vector `axis`, then normalises. */
function orthogonal(vector: Vector3, axis: Vector3): Vector3 {
	return vector.sub(axis.mul(vector.Dot(axis))).Unit;
}

/** Fallback template attributes used when the weapon template does not set them (blade-local axes, GripOffset as a fraction of Size). */
export interface WeaponShape {
	gripOffset: Vector3;
	bladeDir: Vector3;
	edgeDir: Vector3;
}

const INFERNO_SHAPE: WeaponShape = {
	gripOffset: new Vector3(0.3458, -0.3466, 0),
	bladeDir: new Vector3(-0.8184, 0.5747, -0.0003),
	edgeDir: new Vector3(-0.5746, -0.8183, 0.0138),
};

/**
 * Clones LookMeshes.`templateName` into `gear`, welded to `handName` so it follows the animated hand. Returns the clone's
 * frame part (so the caller can hang effects on it) or undefined when the template or the hand is missing. A Model template
 * is cloned whole; its PrimaryPart is the frame part and the rest of the Model rides on its own welds. Destroy the instance
 * from `weaponRoot(part)`, not the part alone.
 *
 * Template attributes (fractions of Size in part-local space): GripOffset, BladeDir (unit, grip to tip), EdgeDir (unit,
 * toward the cutting edge), BladeStart, BladeEnd. Tunables read on every equip: HoldOffset (studs, hand-local, default
 * (0,-0.05,0)) and HoldRot (degrees, extra rotation around the grip, default (0,0,0)).
 *
 * `defaultHoldDir` is the hand-local hold direction (default (0,-0.35,-1), blade forward and slightly down), and
 * `defaultHoldEdge` is the hand-local edge reference (default (0,-1,0), orthogonalised against the hold direction).
 * `shape` holds the fallbacks for GripOffset, BladeDir and EdgeDir when the template does not set them (default: the
 * dragon broadsword values).
 *
 * Hand-local axes assumption: the hand hangs along -Y and "forward" is -Z. If it looks off in Studio, tune HoldOffset /
 * HoldRot on the template.
 */
export function attachOutfitWeapon(
	gear: Instance,
	templateName: string,
	handName: string,
	cloneName: string,
	defaultHoldDir: Vector3 = new Vector3(0, -0.35, -1),
	defaultHoldEdge: Vector3 = new Vector3(0, -1, 0),
	shape: WeaponShape = INFERNO_SHAPE,
): BasePart | undefined {
	const template = ReplicatedStorage.FindFirstChild("LookMeshes")?.FindFirstChild(templateName);
	const hand = gear.FindFirstChild(handName, true);
	if (template === undefined || hand === undefined || !hand.IsA("BasePart")) return undefined;
	if (template.IsA("Model") && template.PrimaryPart === undefined) return undefined;
	if (!template.IsA("Model") && !template.IsA("BasePart")) return undefined;

	const root = template.Clone();
	root.Name = cloneName;
	let blade: BasePart;
	if (root.IsA("Model")) {
		const primary = root.PrimaryPart;
		if (primary === undefined) return undefined;
		blade = primary;
		for (const descendant of root.GetDescendants()) {
			if (descendant.IsA("BasePart")) setFloating(descendant);
		}
	} else if (root.IsA("BasePart")) {
		blade = root;
		blade.ClearAllChildren();
		setFloating(blade);
	} else {
		return undefined;
	}

	// Grip frame in blade-local space: origin at the grip centre, axes (blade direction, edge direction, their cross).
	const grip = blade.Size.mul(vectorAttr(blade, "GripOffset", shape.gripOffset));
	const bladeDir = vectorAttr(blade, "BladeDir", shape.bladeDir).Unit;
	const edgeDir = orthogonal(vectorAttr(blade, "EdgeDir", shape.edgeDir), bladeDir);
	const gripFrame = CFrame.fromMatrix(grip, bladeDir, edgeDir, bladeDir.Cross(edgeDir));

	// Hold frame in hand-local space: blade along the hold direction, edge toward the edge reference, then HoldRot around the grip.
	const holdDir = defaultHoldDir.Unit;
	const holdEdge = orthogonal(defaultHoldEdge, holdDir);
	const holdOffset = vectorAttr(template, "HoldOffset", new Vector3(0, -0.05, 0));
	const holdRot = vectorAttr(template, "HoldRot", Vector3.zero);
	const holdFrame = CFrame.fromMatrix(holdOffset, holdDir, holdEdge, holdDir.Cross(holdEdge))
		.mul(CFrame.Angles(math.rad(holdRot.X), math.rad(holdRot.Y), math.rad(holdRot.Z)));

	const target = hand.CFrame.mul(holdFrame).mul(gripFrame.Inverse());
	if (root.IsA("Model")) {
		root.PivotTo(target);
	} else {
		blade.CFrame = target;
	}
	const weld = new Instance("Weld");
	weld.Name = OUTFIT_WEAPON_WELD;
	weld.Part0 = hand;
	weld.Part1 = blade;
	weld.C0 = holdFrame;
	weld.C1 = gripFrame;
	weld.Parent = blade;
	root.Parent = gear;
	return blade;
}

/** Anchor-free, massless, non-colliding, non-query part used for the floating weapon. */
function setFloating(part: BasePart): void {
	part.Anchored = false;
	part.Massless = true;
	part.CanCollide = false;
	part.CanQuery = false;
	part.CanTouch = false;
}

/** The instance to destroy for a part returned by attachOutfitWeapon: its Model when the clone was a Model, otherwise the part itself. */
export function weaponRoot(part: BasePart): Instance {
	const parent = part.Parent;
	return parent !== undefined && parent.IsA("Model") && parent.PrimaryPart === part ? parent : part;
}
