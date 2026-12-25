// Server: procedural long-handled 戟 for 張遼 (the dungeon boss 關主, and any other 張遼 NPC that gets an enemy weapon).
// ServerStorage.Weapons.zhangliao is a pair of short axes (WeaponR / WeaponL, 2.6 studs); this replaces them with a
// distinctive halberd: dark shaft, steel spear tip, crescent side blade, gold collar and red tassel.
// Weapon space: origin at the grip point, +Y toward the tip. The RightGrip attachment uses the same rotation as the
// stored polearm grips (CFrame.Angles(0, -90°, 0)), so the shaft sits in the hand exactly like the other generals' weapons.
import { strikeTrail } from "shared/strikeTrail";

const SHAFT = Color3.fromRGB(46, 32, 26);
const IRON = Color3.fromRGB(58, 60, 68);
const STEEL = Color3.fromRGB(214, 220, 230);
const GOLD = Color3.fromRGB(226, 178, 64);
const TASSEL = Color3.fromRGB(196, 24, 32);

// Layout along Y (studs, unscaled).
const BUTT_Y = -2.3;
const SHAFT_TOP = 5.7;
/** Centre of the shaft part, seen from the grip point. */
const SHAFT_MID = (SHAFT_TOP + BUTT_Y) / 2;
const GRIP_ROT = CFrame.Angles(0, -math.rad(90), 0);

function prep(p: BasePart): void {
	p.Anchored = false;
	p.CanCollide = false;
	p.CanQuery = false;
	p.CanTouch = false;
	p.Massless = true;
	p.CastShadow = false;
	p.TopSurface = Enum.SurfaceType.Smooth;
	p.BottomSurface = Enum.SurfaceType.Smooth;
}

interface Piece {
	part: BasePart;
	offset: CFrame;
}

function piece(weapon: Model, list: Piece[], name: string, size: Vector3, offset: CFrame, color: Color3, material: Enum.Material, s: number, shape?: Enum.PartType): Part {
	const p = new Instance("Part");
	p.Name = name;
	p.Shape = shape ?? Enum.PartType.Block;
	p.Size = size.mul(s);
	p.Color = color;
	p.Material = material;
	prep(p);
	p.Parent = weapon;
	list.push({ part: p, offset });
	return p;
}

/** Spear point: two wedges back to back. WedgePart is tall at +Z and tapers to an edge at -Z, so Z is the length. */
function spearTip(weapon: Model, list: Piece[], s: number): void {
	const len = 1.5;
	const width = 0.62;
	const base = SHAFT_TOP - 0.05;
	for (const side of [1, -1]) {
		const w = new Instance("WedgePart");
		w.Name = "HalberdSpearTip";
		w.Size = new Vector3(0.16, width, len).mul(s);
		w.Color = STEEL;
		w.Material = Enum.Material.Metal;
		w.Reflectance = 0.1;
		prep(w);
		// Turn local -Z (the thin edge) to +Y; the other half is mirrored so the two flat faces meet on the centre plane.
		const rot = side > 0 ? CFrame.Angles(math.pi / 2, 0, 0) : CFrame.Angles(0, math.pi, 0).mul(CFrame.Angles(math.pi / 2, 0, 0));
		w.Parent = weapon;
		list.push({ part: w, offset: new CFrame(0, base + len / 2, (side * width) / 2).mul(rot) });
	}
}

/** Crescent side blade on +X: an arc of steel segments bowing outward, joined to the shaft by a short branch. */
function crescent(weapon: Model, list: Piece[], s: number): void {
	const cy = 5.05;
	const n = 6;
	const a0 = math.rad(-125);
	const a1 = math.rad(125);
	let prev: Vector3 | undefined;
	for (let i = 0; i <= n; i++) {
		const a = a0 + ((a1 - a0) * i) / n;
		// Arc opens toward the shaft (-X): ends point back to the shaft, belly bulges outward.
		const p = new Vector3(0.42 + 0.95 * math.cos(a), cy + 1.25 * math.sin(a), 0);
		if (prev !== undefined) {
			const mid = prev.add(p).mul(0.5);
			const d = p.sub(prev);
			const len = d.Magnitude;
			const blade = piece(weapon, list, "HalberdCrescent", new Vector3(0.1, len + 0.08, 0.42 - 0.04 * math.abs(i - n / 2 - 0.5)), new CFrame(), STEEL, Enum.Material.Metal, s);
			// Long axis Y along the segment.
			const angle = math.atan2(-d.X, d.Y);
			list[list.size() - 1].offset = new CFrame(mid).mul(CFrame.Angles(0, 0, angle));
			blade.Reflectance = 0.08;
		}
		prev = p;
	}
	// Branch from the shaft to the crescent belly.
	piece(weapon, list, "HalberdBranch", new Vector3(1.36, 0.16, 0.16), new CFrame(0.66, cy, 0), IRON, Enum.Material.Metal, s);
}

function build(weapon: Model, s: number): BasePart {
	const list: Piece[] = [];
	const shaftLen = SHAFT_TOP - BUTT_Y;
	const shaft = piece(weapon, list, "HalberdShaft", new Vector3(0.24, shaftLen, 0.24), new CFrame(0, SHAFT_MID, 0), SHAFT, Enum.Material.Wood, s);
	// Wrapped grip around the hand position.
	piece(weapon, list, "HalberdGripWrap", new Vector3(0.3, 1.1, 0.3), new CFrame(0, 0, 0), IRON, Enum.Material.Leather, s);
	// Metal butt cap (鐓).
	piece(weapon, list, "HalberdButtCap", new Vector3(0.32, 0.42, 0.32), new CFrame(0, BUTT_Y + 0.1, 0), IRON, Enum.Material.Metal, s);
	piece(weapon, list, "HalberdButtBand", new Vector3(0.34, 0.1, 0.34), new CFrame(0, BUTT_Y + 0.36, 0), GOLD, Enum.Material.Metal, s);

	spearTip(weapon, list, s);
	crescent(weapon, list, s);

	// Gold collar under the head, plus a small gold socket.
	piece(weapon, list, "HalberdSocket", new Vector3(0.32, 0.5, 0.32), new CFrame(0, SHAFT_TOP - 0.2, 0), IRON, Enum.Material.Metal, s);
	piece(weapon, list, "HalberdGoldCollar", new Vector3(0.4, 0.26, 0.4), new CFrame(0, SHAFT_TOP - 0.62, 0), GOLD, Enum.Material.Metal, s);
	piece(weapon, list, "HalberdGoldRing", new Vector3(0.36, 0.1, 0.36), new CFrame(0, SHAFT_TOP - 1.0, 0), GOLD, Enum.Material.Metal, s);

	// Red tassel: a gold knot and hanging strands that flare slightly.
	piece(weapon, list, "HalberdTasselKnot", new Vector3(0.34, 0.22, 0.34), new CFrame(0, SHAFT_TOP - 1.2, 0), TASSEL, Enum.Material.Fabric, s);
	const strands = 6;
	for (let i = 0; i < strands; i++) {
		const a = (i / strands) * math.pi * 2;
		const ox = math.cos(a);
		const oz = math.sin(a);
		const len = 1.25;
		const top = new Vector3(ox * 0.12, SHAFT_TOP - 1.3, oz * 0.12);
		const bottom = new Vector3(ox * 0.3, SHAFT_TOP - 1.3 - len, oz * 0.3);
		const mid = top.add(bottom).mul(0.5);
		const d = top.sub(bottom);
		const strand = piece(weapon, list, "HalberdTassel", new Vector3(0.09, d.Magnitude, 0.09), new CFrame(), TASSEL, Enum.Material.Fabric, s);
		list[list.size() - 1].offset = CFrame.lookAt(mid, mid.add(d), math.abs(d.Unit.Y) > 0.99 ? Vector3.zAxis : Vector3.yAxis).mul(CFrame.Angles(math.pi / 2, 0, 0));
		strand.Transparency = 0;
	}

	// Stash local offsets on the parts for placement.
	for (const pc of list) pc.part.SetAttribute("HalberdLocal", pc.offset);
	return shaft;
}

function place(weapon: Model, frame: CFrame, s: number): void {
	for (const d of weapon.GetChildren()) {
		if (!d.IsA("BasePart")) continue;
		const offset = d.GetAttribute("HalberdLocal");
		if (typeIs(offset, "CFrame")) d.CFrame = frame.mul(new CFrame(offset.Position.mul(s)).mul(offset.Rotation));
		d.SetAttribute("HalberdLocal", undefined);
	}
}

/** Right hand (R15) or right arm (R6), with the grip frame in world space. */
function rightGrip(model: Model): [BasePart, CFrame] | undefined {
	for (const name of ["RightHand", "Right Arm"]) {
		const hand = model.FindFirstChild(name);
		if (!hand?.IsA("BasePart")) continue;
		const att = hand.FindFirstChild("RightGripAttachment");
		if (att?.IsA("Attachment")) return [hand, att.WorldCFrame];
		// R6 default tool grip.
		return [hand, hand.CFrame.mul(new CFrame(0, -1, 0).mul(CFrame.Angles(-math.pi / 2, 0, 0)))];
	}
	return undefined;
}

/**
 * The complete halberd at scale `s`, placed so that its grip frame sits at `handGrip`. The head and fittings are welded to the
 * shaft, which holds the RightGrip attachment at the wrapped grip (not at the shaft's middle).
 */
export function createHalberd(s: number, handGrip = new CFrame()): Model {
	const weapon = new Instance("Model");
	weapon.Name = "Weapon";
	const shaft = build(weapon, s);
	place(weapon, handGrip.mul(GRIP_ROT.Inverse()), s);

	const grip = new Instance("Attachment");
	grip.Name = "RightGrip";
	grip.CFrame = new CFrame(0, -SHAFT_MID * s, 0).mul(GRIP_ROT);
	grip.Parent = shaft;
	weapon.PrimaryPart = shaft;

	for (const d of weapon.GetChildren()) {
		if (!d.IsA("BasePart") || d === shaft) continue;
		const w = new Instance("Weld");
		w.Name = "HalberdJoint";
		w.Part0 = shaft;
		w.Part1 = d;
		w.C0 = shaft.CFrame.ToObjectSpace(d.CFrame);
		w.Parent = d;
	}
	return weapon;
}

/** Builds the halberd and welds it into 張遼's right hand. Returns false when the model has no right hand. */
export function attachZhangliaoHalberd(model: Model): boolean {
	const grip = rightGrip(model);
	if (grip === undefined) return false;
	const [hand, handGrip] = grip;
	model.FindFirstChild("Weapon")?.Destroy();

	const s = math.max(model.GetScale(), 0.05);
	const weapon = createHalberd(s, handGrip);
	const shaft = weapon.PrimaryPart!;
	weapon.Parent = model;

	const weld = new Instance("Weld");
	weld.Name = "WeaponGrip";
	weld.Part0 = hand;
	weld.Part1 = shaft;
	weld.C0 = hand.CFrame.Inverse().mul(handGrip);
	weld.C1 = (shaft.FindFirstChild("RightGrip") as Attachment).CFrame;
	weld.Parent = shaft;

	// Swing ribbon along the spear head and crescent area; npcSweep finds it by name and toggles it.
	const headBase = SHAFT_TOP - 1.0 - SHAFT_MID;
	const headTop = SHAFT_TOP + 1.45 - SHAFT_MID;
	strikeTrail(shaft, new Vector3(0, headBase * s, 0), new Vector3(0, headTop * s, 0), Color3.fromRGB(255, 120, 55));

	return true;
}
