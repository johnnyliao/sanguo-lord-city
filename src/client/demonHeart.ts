import type { Build, Rig } from "./mutationLooks";
import { demonPulse } from "./demonPulse";
import { eyeImages } from "./demonIris";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const rgb = (r: number, g: number, b: number) => Color3.fromRGB(r, g, b);
const metal = Enum.Material.Metal;

/** Recessed, circular eye in the breastplate. Keep the iris round on wide torsos. */
export function equipDemonHeart(b: Build, r: Rig, cuirass: CFrame, chest: Vector3, torsoHeight: number): void {
	const unit = math.min(chest.X * 0.92, torsoHeight * 0.45);
	const socket = cuirass.mul(new CFrame(0, 0.405 * chest.Y, -0.91 * chest.Z));
	const set = (name: string, shape: Enum.PartType, size: Vector3, cf: CFrame, c: Color3, material: Enum.Material) =>
		b.part("Dragon" + name, shape, size, socket.mul(cf), r.upper, c, material);

	// Cylinders run along local X. Face their circular caps towards the viewer.
	const disc = (name: string, diameter: number, back: number, front: number, color: Color3) =>
		set(name, Enum.PartType.Cylinder, v(front - back, diameter, diameter).mul(unit),
			new CFrame(0, 0, -(back + front) * unit / 2).mul(CFrame.Angles(0, math.pi / 2, 0)), color, metal);
	disc("Socket", 1.055, -0.14, 0.108, rgb(29, 16, 47));
	disc("Rim", 0.997, 0.102, 0.14, rgb(177, 163, 202));
	disc("Recess", 0.955, 0.134, 0.149, rgb(8, 4, 16));

	const veins: Part[] = [];
	for (const side of [-1, 1]) {
		for (const up of [-1, 1]) {
			// Four narrow talons taper to a point just outside the iris.
			const outer = v(side * 0.61, up * 0.428, 0.016).mul(unit);
			const tip = v(side * 0.376, up * 0.281, -0.164).mul(unit);
			const z = outer.sub(tip).Unit;
			const y = Vector3.zAxis.Cross(z).Unit.mul(side * up);
			const height = 0.097 * unit;
			const midpoint = outer.Lerp(tip, 0.5).add(y.mul(height / 2));
			set("Talon", Enum.PartType.Wedge, v(0.086 * unit, height, outer.sub(tip).Magnitude),
				CFrame.fromMatrix(midpoint, y.Cross(z), y, z), rgb(98, 84, 133), metal);
			if (up > 0) {
				const lift = v(0, 0, -0.055 * unit);
				const a = tip.Lerp(outer, 0.09).add(lift);
				const c = outer.add(y.mul(height * 0.48)).add(lift);
				veins.push(set("Vein", Enum.PartType.Block, v(0.019 * unit, 0.019 * unit, c.sub(a).Magnitude),
					CFrame.lookAt(a.Lerp(c, 0.5), c), rgb(69, 28, 119), Enum.Material.Neon));
			}
		}
	}

	const plane = set("Iris", Enum.PartType.Block, v(0.93 * unit, 0.93 * unit, 0.012),
		new CFrame(0, 0, -0.153 * unit), rgb(0, 0, 0), Enum.Material.SmoothPlastic);
	plane.Transparency = 1;
	const gui = new Instance("SurfaceGui");
	gui.Face = Enum.NormalId.Front;
	gui.SizingMode = Enum.SurfaceGuiSizingMode.FixedSize;
	gui.CanvasSize = new Vector2(384, 384);
	gui.LightInfluence = 0;
	gui.Brightness = 1.17;
	gui.Parent = plane;

	function layer(name: string, z: number): ImageLabel {
		const img = new Instance("ImageLabel");
		img.Name = name;
		img.AnchorPoint = new Vector2(0.5, 0.5);
		img.Position = UDim2.fromScale(0.5, 0.5);
		img.Size = UDim2.fromScale(1, 1);
		img.BackgroundTransparency = 1;
		img.ZIndex = z;
		img.Parent = gui;
		return img;
	}
	const iris = layer("Iris", 1);
	const pupil = layer("DragonPupil", 2);
	const images = eyeImages();
	if (images !== undefined) {
		iris.ImageContent = images.iris;
		pupil.ImageContent = images.pupil;
	} else {
		// Keep a readable eye even if the client has no EditableImage budget.
		iris.BackgroundTransparency = 0;
		iris.BackgroundColor3 = rgb(63, 13, 122);
		const rounded = new Instance("UICorner");
		rounded.CornerRadius = new UDim(0.5, 0);
		rounded.Parent = iris;
		iris.Image = "rbxassetid://81149831794444";
		iris.ImageColor3 = rgb(215, 56, 255);
		pupil.Image = "rbxassetid://94717367928553";
		pupil.ImageColor3 = rgb(0, 0, 0);
		pupil.Rotation = 90;
	}
	const dim = rgb(69, 28, 119);
	const hot = rgb(168, 76, 255);
	b.anim.push((t) => {
		const { beat, surge } = demonPulse(t);
		const contraction = 1 - beat * 0.32;
		pupil.Size = images !== undefined ? UDim2.fromScale(contraction, 1) : UDim2.fromScale(1, contraction);
		gui.Brightness = 1.17 + beat * 0.55 + surge * 0.12;
		const glow = dim.Lerp(hot, math.min(1, surge * 0.64 + beat * 0.46));
		for (const line of veins) line.Color = glow;
	});
}
