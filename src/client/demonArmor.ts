import { armorPlate } from "./goldArmor";
import { shadeWarriorHead } from "./demonHead";
// The carved armour and the luminous channels are separate, pre-baked meshes.
// Fit both from the same local frame so the lines always sit in the engraving.
import { equipDemonHeart } from "./demonHeart";
import { equipDemonDragon } from "./demonDragon";
import { demonPulse } from "./demonPulse";
import { equipDemonLegArmor } from "./demonLegArmor";
import type { Build, Rig } from "./mutationLooks";

const storage = game.GetService("ReplicatedStorage");
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const rgb = (r: number, g: number, b: number) => Color3.fromRGB(r, g, b);

function mount(b: Build, mesh: MeshPart, limb: BasePart, cf: CFrame): void {
	mesh.Anchored = false;
	mesh.CanCollide = false;
	mesh.CanTouch = false;
	mesh.CanQuery = false;
	mesh.CastShadow = false;
	mesh.Massless = true;
	mesh.CFrame = cf;
	const joint = new Instance("WeldConstraint");
	joint.Part0 = limb;
	joint.Part1 = mesh;
	joint.Parent = mesh;
	mesh.Parent = b.folder;
}

// The hat, face and beard share one atlas. Cover only the cap above the brow.
function guanCrown(b: Build, r: Rig): void {
	const h = r.head;
	const unit = h.Size.Y / 3.79;
	const frame = CFrame.lookAt(h.Position, h.Position.add(r.look));
	const layer = (name: string, shape: Enum.PartType, size: Vector3, pos: Vector3, color: Color3, mat: Enum.Material, rot = new CFrame()) =>
		b.part(name, shape, size.mul(unit), frame.mul(new CFrame(pos.mul(unit))).mul(rot), h, color, mat);
	const ink = rgb(23, 15, 37);
	const violet = rgb(76, 40, 117);
	const ball = Enum.PartType.Ball;
	const metal = Enum.Material.Metal;
	layer("CrownSilk", ball, v(2.09, 1.66, 2.25), v(0, 1.01, 0.04), ink, Enum.Material.Fabric);
	layer("CrownKnot", ball, v(1.43, 1.18, 1.24), v(0, 1.43, 0.57), violet, Enum.Material.Fabric);
	const turn = CFrame.Angles(0, 0, math.pi / 2);
	const slope = CFrame.Angles(0.32, 0, 0).mul(turn);
	layer("CrownWrap", Enum.PartType.Cylinder, v(0.58, 2.07, 2.25), v(0, 0.535, 0.04), ink, Enum.Material.Fabric, slope);
	layer("CrownTrim", Enum.PartType.Cylinder, v(0.065, 2.09, 2.27), v(0, 0.265, -0.05), violet, metal, slope);
	layer("CrownNape", ball, v(2.03, 1.42, 1.35), v(0, 0.19, 0.46), ink, Enum.Material.Fabric);
	layer("CrownBand", Enum.PartType.Cylinder, v(0.32, 2.13, 2.34), v(0, 0.76, 0.03), violet, metal, turn);
	layer("CrownEdge", Enum.PartType.Cylinder, v(0.072, 2.14, 2.35), v(0, 0.61, 0.03), ink, metal, turn);
	layer("CrownCollar", ball, v(2.32, 0.58, 1.37), v(0, -0.68, 0.11), ink, Enum.Material.Fabric);
	const tilt = CFrame.Angles(0, 0, math.pi / 4);
	layer("CrownSetting", Enum.PartType.Block, v(0.36, 0.36, 0.09), v(0, 0.81, -1.1), ink, metal, tilt);
	layer("CrownStone", Enum.PartType.Block, v(0.22, 0.22, 0.08), v(0, 0.81, -1.16), rgb(155, 49, 245), Enum.Material.Neon, tilt);
}

function horns(b: Build, r: Rig): void {
	const assets = storage.FindFirstChild("LookMeshes")?.FindFirstChild("inferno_set");
	const left = assets?.FindFirstChild("helmet_hornL");
	const right = assets?.FindFirstChild("helmet_hornR");
	if (!left?.IsA("MeshPart") || !right?.IsA("MeshPart")) return;
	const head = r.head;
	const id = r.model.GetAttribute("CharId");
	const guan = id === "guanyu";
	const zhang = id === "zhangfei";
	if (guan) guanCrown(b, r);
	const tiger = r.model.GetAttribute("CharId") === "xuchu" || (head.IsA("MeshPart") && head.MeshId === "rbxassetid://133787127484449");
	// The old exposed arc measured about 80% of the pair's width in front view.
	const oldWidth = math.max(head.Size.X, head.Size.Z) * (tiger ? 1.77 : 1.41);
	const length = oldWidth * 0.4;
	// Root just inside each temple. TigerPelt's forehead sits above the rig head.
	const brow = head.Position.add(v(0, head.Size.Y * (guan ? 0.194 : zhang ? 0.135 : tiger ? 0.365 : 0.012), 0))
		.add(r.look.mul(head.Size.X * (guan || zhang ? 0.26 : tiger ? 0.23 : 0.148)));
	for (const side of [-1, 1]) {
		const source = side < 0 ? left : right;
		// Measured at 15% of the height, where the flared base sits under the helmet.
		const base = source.Size.mul(v(-side * 0.085, -0.35, 0.005));
		const scale = length / (source.Size.Y * 0.85);
		const horn = source.Clone();
		horn.ClearAllChildren();
		horn.TextureID = "";
		horn.Material = Enum.Material.Metal;
		horn.Color = rgb(69, 39, 105);
		horn.Size = source.Size.mul(scale);
		const root = brow.add(r.right.mul(side * head.Size.X * (guan ? 0.33 : zhang ? 0.34 : tiger ? 0.253 : 0.29)));
		const frame = CFrame.lookAt(root, root.add(r.look));
		mount(b, horn, head, frame.mul(new CFrame(base.mul(-scale))));
	}
}
// Keep the embroidered sleeves and skirt visible on the robe models.
const robes = new Set(["zhugeliang", "simayi", "daqiao", "xiaoqiao", "zhenji", "zhouyu", "zhangjiao"]);

export function wearsDemonRobes(r: Rig): boolean {
	const id = r.model.GetAttribute("CharId");
	return typeIs(id, "string") && robes.has(id);
}

function mantleCloth(b: Build, r: Rig, frame: CFrame, span: number, depth: number): void {
	const source = storage.FindFirstChild("LookMeshes")?.FindFirstChild("inferno_set")?.FindFirstChild("cape");
	if (!source?.IsA("MeshPart")) return;
	const lift = span * 0.11;
	const drop = math.max(1, frame.Y - r.sole) * 0.94 + lift;
	const cape = source.Clone();
	cape.ClearAllChildren();
	cape.Name = "DemonCape";
	cape.TextureID = "";
	cape.Color = rgb(19, 13, 29);
	cape.Material = Enum.Material.Fabric;
	cape.Size = v(span * 2.32, drop, depth * 0.57);
	const id = r.model.GetAttribute("CharId");
	const back = depth * (id === "xuchu" || id === "caocao" ? 0.58 : id === "zhangfei" ? 0.62 : 0.5);
	const pivot = frame.mul(new CFrame(0, lift, back)).mul(CFrame.Angles(-0.23, 0, 0));
	// Folded cloth bridges the cape and shoulder plates, even on a shallow cuirass.
	b.part("DemonYoke", Enum.PartType.Ball, v(span * 1.2, span * 0.25, depth * 0.64),
		frame.mul(new CFrame(0, lift * 0.35, back - depth * 0.19)), r.upper, rgb(20, 12, 31), Enum.Material.Fabric);
	mount(b, cape, r.upper, pivot.mul(new CFrame(0, -drop / 2, 0)));
}

export function equipDemonArmor(b: Build, r: Rig): void {
	horns(b, r);
	const plated = new Set<BasePart>();
	for (const part of r.model.GetChildren()) {
		if (part.IsA("MeshPart") && armorPlate(b, part, "demon")) plated.add(part);
	}
	if (!wearsDemonRobes(r)) shadeWarriorHead(b, r);
	const gear = storage.FindFirstChild("GearMeshes");
	if (!gear) return;
	const pieces = gear.FindFirstChild("wolf_red_baked")?.FindFirstChild("pieces");
	if (!pieces) return;
	const atlas = gear.FindFirstChild("wolf_4_set")?.FindFirstChild("OrnateSurface");
	const shoulders = gear.FindFirstChild("wolf_gold_baked")?.FindFirstChild("pieces");
	const breast = gear.FindFirstChild("tortoise_blue_baked")?.FindFirstChild("pieces");
	const breastAtlas = gear.FindFirstChild("tortoise_2_set")?.FindFirstChild("OrnateSurface");
	// Tier 2 has single-layer panels, plain boots and no tail.
	const legs = gear.FindFirstChild("wolf_blue_baked")?.FindFirstChild("pieces");
	const legAtlas = gear.FindFirstChild("wolf_2_set")?.FindFirstChild("OrnateSurface");
	const channels: MeshPart[] = [];
	// Darken exposed limbs as well as the garment behind a fitted plate. Preserve both texture
	// paths and restore the exact original tint when leaving the FX radius.
	const lined = new Set<BasePart>();
	const id = r.model.GetAttribute("CharId");
	const guan = id === "guanyu";
	const zhang = id === "zhangfei";
	const cao = id === "caocao";
	function conceal(part: BasePart): void {
		const old = part.LocalTransparencyModifier;
		part.LocalTransparencyModifier = 1;
		b.restore.push(() => { part.LocalTransparencyModifier = old; });
	}
	function line(limb: BasePart): void {
		if (plated.has(limb) || lined.has(limb)) return;
		lined.add(limb);
		const surface = limb.FindFirstChildOfClass("SurfaceAppearance");
		const tint = surface ?? limb;
		const old = tint.Color;
		if (!surface && limb.IsA("MeshPart") && limb.TextureID !== "") {
			const texture = limb.TextureID;
			limb.TextureID = "";
			b.restore.push(() => { limb.TextureID = texture; });
		}
		tint.Color = rgb(10, 8, 15);
		b.restore.push(() => { tint.Color = old; });
	}
	function fit(name: string, limb: BasePart, frame: CFrame, scale: Vector3, lowerBody = false): void {
		for (const glow of [false, true]) {
			const isChest = name === "cuirass";
			if ((isChest || lowerBody) && glow) continue;
			const material = isChest ? breastAtlas : lowerBody ? legAtlas : atlas;
			const isShoulder = name === "crests" || name === "pauldron_Left" || name === "pauldron_Right";
			const source = (isChest ? breast : isShoulder ? shoulders : lowerBody ? legs : pieces)?.FindFirstChild("GearMesh_" + (glow ? "inlay_" : "") + name);
			if (!source?.IsA("MeshPart")) continue;
			const centre = source.GetAttribute("Centre");
			const size = source.GetAttribute("PieceSize");
			if (!typeIs(centre, "Vector3") || !typeIs(size, "Vector3")) continue;
			const mesh = source.Clone();
			mesh.Size = size.mul(scale);
			if (glow) {
				mesh.Material = Enum.Material.Neon;
				mesh.Color = rgb(155, 67, 255);
				channels.push(mesh);
			} else {
				mesh.Material = Enum.Material.Metal;
				if (limb === r.lua || limb === r.rua || limb === r.lla || limb === r.rla ||
					limb === r.lower || limb === r.lll || limb === r.rll || limb === r.lf || limb === r.rf || limb.Name === "LeftUpperLeg" || limb.Name === "RightUpperLeg") line(limb);
				if (material?.IsA("SurfaceAppearance")) {
					const finish = material.Clone();
					finish.Color = lowerBody ? rgb(60, 36, 104) : rgb(82, 45, 139);
					finish.Parent = mesh;
				} else {
					mesh.Color = rgb(40, 23, 68);
				}
			}
			mount(b, mesh, limb, frame.mul(new CFrame(centre.mul(scale))));
		}
	}

	// Some UpperTorso bounds include the headdress, and LowerTorso includes
	// the entire skirt. Fit to the skeletal landmarks instead of those bounds.
	const joint = (name: string, fallback: Vector3) => {
		const a = r.upper.FindFirstChild(name + "RigAttachment");
		return a?.IsA("Attachment") ? a.WorldPosition : fallback;
	};
	const leftShoulder = joint("LeftShoulder", r.shoulderL);
	const rightShoulder = joint("RightShoulder", r.shoulderR);
	const original = leftShoulder.Lerp(rightShoulder, 0.5);
	const mid = original.sub(v(0, guan ? 0.38 : zhang ? 0.53 : 0, 0));
	const span = rightShoulder.sub(leftShoulder).Magnitude;
	const neck = joint("Neck", mid.add(v(0, span * 0.15, 0)));
	const waist = joint("Waist", mid.sub(v(0, span * 0.72, 0)));
	const height = math.max(0.6, neck.Y - waist.Y);
	const facing = CFrame.lookAt(mid, mid.add(r.look));
	const tiger = r.model.GetAttribute("CharId") === "xuchu" || r.model.FindFirstChild("TigerPelt") !== undefined;
	const width = math.clamp(r.upper.Size.X, span, span * 1.24) * (guan ? 0.76 : zhang ? 0.86 : tiger ? 1.115 : 1.03);
	const depth = guan ? span * 0.42 : math.clamp(r.upper.Size.Z, width * 0.7, width * 0.95) * (tiger ? 1.115 : 1);
	if (wearsDemonRobes(r)) {
		// TextureID ignores the part tint. Use the same mesh and UVs with a vertex tint.
		for (const limb of r.model.GetChildren()) {
			if (!limb.IsA("MeshPart") || plated.has(limb) || limb.Name === "Head" || limb.Name === "HumanoidRootPart" || limb.Name === "BuckTeeth" || limb.Name === "Gourd") continue;
			// These two hand meshes also contain the ends of the sleeves.
			const hand = limb.Name === "LeftHand" || limb.Name === "RightHand";
			if (hand && id !== "zhouyu" && id !== "daqiao") continue;
			const surface = limb.FindFirstChildOfClass("SurfaceAppearance");
			if (surface) {
				const base = limb.Color;
				limb.Color = rgb(30, 14, 50);
				b.restore.push(() => { limb.Color = base; });
				const originalColor = surface.Color;
				surface.Color = rgb(61, 27, 100);
				b.restore.push(() => { surface.Color = originalColor; });
			} else if (limb.TextureID !== "" && math.min(limb.MeshSize.X, limb.MeshSize.Y, limb.MeshSize.Z) > 0) {
				const shell = b.part("DemonSilk", Enum.PartType.Block, limb.Size, limb.CFrame, limb, rgb(255, 255, 255), Enum.Material.SmoothPlastic);
				const cloth = new Instance("SpecialMesh");
				cloth.MeshType = Enum.MeshType.FileMesh;
				cloth.MeshId = limb.MeshId;
				cloth.TextureId = limb.TextureID;
				cloth.Scale = limb.Size.div(limb.MeshSize);
				cloth.VertexColor = v(0.125, 0.038, 0.215);
				cloth.Parent = shell;
				conceal(limb);
			} else line(limb);
		}
		// Robe bounds include hair and trailing fabric. Probe only the front of the bodice.
		// 張角的鬍子垂到胸口，魔眼往下放才不會蓋住嘴。
		const probe = mid.sub(Vector3.yAxis.mul(height * (id === "zhangjiao" ? 0.72 : 0.31)));
		const only = new RaycastParams();
		only.FilterType = Enum.RaycastFilterType.Include;
		only.FilterDescendantsInstances = [r.upper];
		const hit = game.Workspace.Raycast(probe.add(r.look.mul(span * 2)), r.look.mul(-span * 4), only);
		const surface = hit?.Position ?? probe.add(r.look.mul(depth * 0.34));
		const clasp = CFrame.lookAt(surface, surface.add(r.look));
		equipDemonHeart(b, r, clasp, v(span * 0.46, 0, 0), height * 1.08);
		return;
	}
	// Many avatars have sleeves, skirt and skin baked into a single mesh.
	// Hide the bulky torso locally and bridge the armour with a fitted black lining.
	conceal(r.upper);
	conceal(r.lower);
	for (const limb of [r.lua, r.rua, r.lla, r.rla, r.lll, r.rll, r.lf, r.rf]) line(limb);
	for (const side of ["Left", "Right"]) {
		const thigh = r.model.FindFirstChild(side + "UpperLeg");
		if (thigh?.IsA("BasePart")) line(thigh);
	}
	const core = waist.Lerp(mid, 0.35);
	b.part("DemonLining", Enum.PartType.Ball, v(width * 0.87, height * (guan || zhang ? 1.72 : 1.46), depth * 0.87),
		CFrame.lookAt(core, core.add(r.look)), r.upper, rgb(10, 8, 15), Enum.Material.Fabric);
	mantleCloth(b, r, facing, span, depth);
	// Baked collar top +1.408, hem -1.278. Keep the tiger collar at the
	// bottom of the pelt, with extra depth for the projecting breast.
	const chest = v(width / 1.87, height / (tiger ? 2.72 : 2.5), depth / 1.55);
	const centre = waist.Lerp(neck, tiger ? 0.37 : 0.45).add(r.look.mul(tiger ? 0.28 : 0));
	const cuirass = CFrame.lookAt(centre, centre.add(r.look));
	fit("cuirass", r.upper, cuirass, chest);
	if (guan) {
		// Keep the front of the breastplate behind the beard. Move the iris to the belt.
		const buckle = waist.sub(v(0, height * 0.22, 0)).add(r.look.mul(width * 0.5));
		equipDemonHeart(b, r, CFrame.lookAt(buckle, buckle.add(r.look)), v(width * 0.32, 0, 0.1), height);
	} else equipDemonHeart(b, r, cuirass, chest, height);
	fit("hide", r.upper, cuirass, chest);
	// Tier 3 shares the wolf atlas and joints, but omits the tier 4 wolf heads
	// and side medallions. Keep the hooked shoulder plates behind the dragons.
	const scale = v(span / (guan ? 2.1 : 1.76), height / (tiger ? 1.65 : 1.89), math.min(chest.Z * 1.13, 1.92));
	const mantle = facing.mul(new CFrame(0, tiger ? 0.15 : 0.03, tiger ? -0.13 : 0));
	fit("crests", r.upper, mantle.mul(new CFrame(v(0, -0.78, -0.08).mul(scale))), scale);
	// Both heads belong to the shoulder yoke. Arm animation only moves the outer plates.
	const armSize = r.lua.Size.Lerp(r.rua.Size, 0.5);
	const gauntlets = guan || zhang || cao;
	const dragonWidth = cao ? span * 0.81 : math.max(armSize.X, span * 0.54);
	const dragonX = cao ? span * 1.02 : guan ? span * 0.81 : span * 0.5 + math.max(armSize.X * 0.88, span * 0.47);
	const dragonZ = armSize.Z * (tiger ? 0.19 : 0.1);
	for (const side of [-1, 1]) {
		const left = side < 0;
		const suffix = left ? "_Left" : "_Right";
		const arm = left ? r.lua : r.rua;
		const wrist = left ? r.lla : r.rla;
		const pos = gauntlets ? mid.add(r.right.mul(side * span * 0.5)) : left ? leftShoulder : rightShoulder;
		const k = cao ? v(span * 0.59, span * 0.58, span * 0.57) : guan ? v(1.14, 0.85, 1.04) : v(arm.Size.X / 0.99, arm.Size.Y / 1.47, arm.Size.Z / (tiger ? 0.78 : 0.98));
		const socket = CFrame.lookAt(pos, pos.add(r.look)).mul(new CFrame(v(side * 0.26, tiger ? -0.31 : -0.42, tiger ? -0.08 : 0.02).mul(k)));
		fit("pauldron" + suffix, gauntlets ? r.upper : arm, socket, k);
		const dragonCenter = facing.mul(new CFrame(side * dragonX, cao ? span * 0.12 : armSize.Y * 0.15, -dragonZ));
		equipDemonDragon(b, r.upper, dragonCenter, dragonWidth, side);
		const prefix = left ? "Left" : "Right";
		const elbow = wrist.FindFirstChild(prefix + "ElbowRigAttachment");
		const hand = wrist.FindFirstChild(prefix + "WristRigAttachment");
		if (elbow?.IsA("Attachment") && hand?.IsA("Attachment")) {
			// The folded sleeves and splayed palms on these three models extend past the cuff.
			// Use a matching pair of armoured fists in the display pose.
			const reach = span * (cao ? 0.62 : 0.39);
			const wristPoint = gauntlets ? facing.PointToWorldSpace(v(side * (cao ? 1.03 : 0.8) * span, -reach * 1.49, -reach * 0.41)) : hand.WorldPosition;
			const axis = gauntlets ? Vector3.yAxis.sub(r.right.mul(side * 0.27)).Unit.mul(reach * 0.8) : elbow.WorldPosition.sub(wristPoint);
			if (axis.Magnitude < 0.1 || math.abs(axis.Unit.Dot(r.look)) > 0.98) continue;
			const up = axis.Unit;
			// Align the diagonal authored cuff axis, not the mesh bounding box.
			// Roll each cuff so the three engraved claws face the viewer.
			const forward = up.Cross(r.look.Cross(up)).Unit;
			const frame = CFrame.fromMatrix(wristPoint, forward.Cross(up).Unit, up)
				.mul(CFrame.Angles(0, side * 0.83, 0));
			const girth = gauntlets ? reach * 0.83 : wrist.Size.Z / (tiger ? 1.06 : 0.81);
			if (gauntlets) {
				const glove = r.model.FindFirstChild(prefix + "Hand");
				if (glove?.IsA("BasePart")) {
					conceal(arm);
					conceal(wrist);
					conceal(glove);
					const joint = wristPoint.add(axis);
					const shoulder = pos.add(r.right.mul(side * girth * 0.22));
					b.part("DemonSleeve", Enum.PartType.Ball, v(girth * 0.87, girth * 0.87, joint.sub(shoulder).Magnitude + girth * 0.48),
						CFrame.lookAt(shoulder.Lerp(joint, 0.5), joint), r.upper, rgb(18, 12, 29), Enum.Material.Fabric);
					const socket = CFrame.fromMatrix(wristPoint.sub(up.mul(girth * 0.26)), forward.Cross(up).Unit, up);
					const fist = (size: Vector3, offset: Vector3, color: Color3) =>
						b.part("DemonGlove", Enum.PartType.Ball, size.mul(girth), socket.mul(new CFrame(offset.mul(girth))), r.upper, color, Enum.Material.Metal);
					const palm = fist(v(0.66, 0.76, 0.64), v(0, -0.18, 0), rgb(29, 21, 46));
					palm.Name = prefix + "DemonPalm";
					for (let i = -1; i <= 1; i++) fist(v(0.21, 0.42, 0.29), v(i * 0.19, -0.33, -0.25), rgb(98, 78, 139));
					fist(v(0.26, 0.41, 0.3), v(-side * 0.29, -0.19, -0.14), rgb(53, 37, 81));
				}
			}
			const size = v(girth, axis.Magnitude / (gauntlets ? 1.02 : 0.88), girth);
			const from = v(side * 0.08, -0.6, -0.23).mul(size);
			const to = v(-side * 0.16, 0.39, 0).mul(size);
			const y = to.sub(from).Unit;
			const x = Vector3.xAxis.sub(y.mul(y.X)).Unit;
			const pivot = CFrame.fromMatrix(from, x, y).mul(new CFrame(0, 0, 0.11 * girth));
			fit("bracer" + suffix, gauntlets ? r.upper : wrist, frame.mul(pivot.Inverse()), size);
		}
	}
	equipDemonLegArmor(b, r, (name, limb, frame, scale) => fit(name, limb, frame, scale, true));
	const dim = rgb(74, 24, 131);
	const bright = rgb(155, 66, 235);
	b.anim.push((t) => {
		const violet = dim.Lerp(bright, demonPulse(t).surge);
		for (const channel of channels) channel.Color = violet;
	});
}
