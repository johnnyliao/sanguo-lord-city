// The carved armour and the luminous channels are separate, pre-baked meshes.
// Fit both from the same local frame so the lines always sit in the engraving.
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

function horns(b: Build, r: Rig): void {
	const assets = storage.FindFirstChild("LookMeshes")?.FindFirstChild("inferno_set");
	const left = assets?.FindFirstChild("helmet_hornL");
	const right = assets?.FindFirstChild("helmet_hornR");
	if (!left?.IsA("MeshPart") || !right?.IsA("MeshPart")) return;
	const head = r.head;
	const tiger = r.model.GetAttribute("CharId") === "xuchu" || (head.IsA("MeshPart") && head.MeshId === "rbxassetid://133787127484449");
	// The old exposed arc measured about 80% of the pair's width in front view.
	const oldWidth = math.max(head.Size.X, head.Size.Z) * (tiger ? 1.77 : 1.41);
	const length = oldWidth * 0.4;
	// Root just inside each temple. TigerPelt's forehead sits above the rig head.
	const brow = head.Position.add(v(0, head.Size.Y * (tiger ? 0.365 : 0.012), 0))
		.add(r.look.mul(head.Size.X * (tiger ? 0.23 : 0.148)));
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
		const root = brow.add(r.right.mul(side * head.Size.X * (tiger ? 0.253 : 0.29)));
		const frame = CFrame.lookAt(root, root.add(r.look));
		mount(b, horn, head, frame.mul(new CFrame(base.mul(-scale))));
	}
}
export function equipDemonArmor(b: Build, r: Rig): void {
	horns(b, r);
	const gear = storage.FindFirstChild("GearMeshes");
	if (!gear) return;
	const pieces = gear.FindFirstChild("wolf_red_baked")?.FindFirstChild("pieces");
	if (!pieces) return;
	const atlas = gear.FindFirstChild("wolf_4_set")?.FindFirstChild("OrnateSurface");
	const channels: MeshPart[] = [];
	// Only darken the base garment behind a fitted plate. Preserve both texture
	// paths and restore the exact original tint when leaving the FX radius.
	const lined = new Set<BasePart>();
	function line(limb: BasePart): void {
		if (lined.has(limb)) return;
		lined.add(limb);
		const surface = limb.FindFirstChildOfClass("SurfaceAppearance");
		const tint = surface ?? limb;
		const old = tint.Color;
		tint.Color = new Color3(old.R * 0.22, old.G * 0.14, old.B * 0.37);
		b.restore.push(() => { tint.Color = old; });
	}
	function fit(name: string, limb: BasePart, frame: CFrame, scale: Vector3): void {
		for (const glow of [false, true]) {
			const source = pieces?.FindFirstChild("GearMesh_" + (glow ? "inlay_" : "") + name);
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
				if (atlas?.IsA("SurfaceAppearance")) {
					const finish = atlas.Clone();
					finish.Color = rgb(122, 87, 179);
					finish.Parent = mesh;
				} else {
					mesh.Color = rgb(58, 46, 83);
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
	const mid = leftShoulder.Lerp(rightShoulder, 0.5);
	const span = rightShoulder.sub(leftShoulder).Magnitude;
	const neck = joint("Neck", mid.add(v(0, span * 0.15, 0)));
	const waist = joint("Waist", mid.sub(v(0, span * 0.72, 0)));
	const height = math.max(0.6, neck.Y - waist.Y);
	const facing = CFrame.lookAt(mid, mid.add(r.look));
	const tiger = r.model.GetAttribute("CharId") === "xuchu" || r.model.FindFirstChild("TigerPelt") !== undefined;
	const width = math.clamp(r.upper.Size.X, span, span * 1.24) * (tiger ? 1.115 : 1.03);
	const depth = math.clamp(r.upper.Size.Z, width * 0.7, width * 0.95) * (tiger ? 1.115 : 1);
	// Baked collar top +1.408, hem -1.278. Keep the tiger collar at the
	// bottom of the pelt, with extra depth for the projecting breast.
	const chest = v(width / 1.87, height / (tiger ? 2.22 : 2.5), depth / 1.55);
	const centre = waist.Lerp(neck, tiger ? 0.465 : 0.45).add(r.look.mul(tiger ? 0.28 : 0));
	const cuirass = CFrame.lookAt(centre, centre.add(r.look));
	fit("cuirass", r.upper, cuirass, chest);
	fit("hide", r.upper, cuirass, chest);
	// The baked pair has shoulder centres at +/-0.94, with hooked blades
	// and a matching glowing rim. Wrap it around the tiger mantle.
	const scale = v(span / 1.76, height / (tiger ? 1.65 : 1.89), math.min(chest.Z * 1.13, 1.92));
	const mantle = facing.mul(new CFrame(0, tiger ? 0.15 : 0.03, tiger ? -0.13 : 0));
	fit("crests", r.upper, mantle.mul(new CFrame(v(0, -0.78, -0.08).mul(scale))), scale);
	for (const side of [-1, 1]) {
		const left = side < 0;
		const suffix = left ? "_Left" : "_Right";
		const arm = left ? r.lua : r.rua;
		const wrist = left ? r.lla : r.rla;
		const pos = left ? leftShoulder : rightShoulder;
		const k = v(arm.Size.X / 0.99, arm.Size.Y / 1.47, arm.Size.Z / (tiger ? 0.78 : 0.98));
		const socket = CFrame.lookAt(pos, pos.add(r.look)).mul(new CFrame(v(side * 0.26, tiger ? -0.31 : -0.42, tiger ? -0.08 : 0.02).mul(k)));
		fit("pauldron" + suffix, arm, socket, k);
		const prefix = left ? "Left" : "Right";
		const elbow = wrist.FindFirstChild(prefix + "ElbowRigAttachment");
		const hand = wrist.FindFirstChild(prefix + "WristRigAttachment");
		if (elbow?.IsA("Attachment") && hand?.IsA("Attachment")) {
			const axis = elbow.WorldPosition.sub(hand.WorldPosition);
			if (axis.Magnitude < 0.1 || math.abs(axis.Unit.Dot(r.look)) > 0.98) continue;
			const up = axis.Unit;
			// Align the diagonal authored cuff axis, not the mesh bounding box.
			// Roll each cuff so the three engraved claws face the viewer.
			const forward = up.Cross(r.look.Cross(up)).Unit;
			const frame = CFrame.fromMatrix(hand.WorldPosition, forward.Cross(up).Unit, up)
				.mul(CFrame.Angles(0, side * 0.83, 0));
			const girth = wrist.Size.Z / (tiger ? 1.06 : 0.81);
			const size = v(girth, axis.Magnitude / 0.88, girth);
			const from = v(side * 0.08, -0.6, -0.23).mul(size);
			const to = v(-side * 0.16, 0.39, 0).mul(size);
			const y = to.sub(from).Unit;
			const x = Vector3.xAxis.sub(y.mul(y.X)).Unit;
			const pivot = CFrame.fromMatrix(from, x, y).mul(new CFrame(0, 0, 0.11 * girth));
			fit("bracer" + suffix, wrist, frame.mul(pivot.Inverse()), size);
		}
	}
	equipDemonLegArmor(r, fit);
	const dim = rgb(124, 42, 230);
	const bright = rgb(197, 104, 255);
	b.anim.push((t) => {
		const violet = dim.Lerp(bright, 0.5 + 0.5 * math.sin(t * 2.4));
		for (const channel of channels) channel.Color = violet;
	});
}
