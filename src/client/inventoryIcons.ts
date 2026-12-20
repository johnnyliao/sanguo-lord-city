import type { Arm } from "shared/armory";
import { makeArm } from "./armoryModels";

const rgb = Color3.fromHex;
const gold = "FFBD4A";
const light = "FFF0A2";

function accessory(bag: boolean) {
	const model = new Instance("Model");
	function piece(color: string, x: number, y: number, z: number, w: number, h: number, d: number, angle = 0, round = false) {
		const part = new Instance("Part");
		part.Anchored = true;
		part.CanCollide = false;
		part.Material = Enum.Material.SmoothPlastic;
		part.Shape = round ? Enum.PartType.Ball : Enum.PartType.Block;
		part.Color = rgb(color);
		part.Size = new Vector3(w, h, d);
		part.CFrame = new CFrame(x, y, z).mul(CFrame.Angles(0, 0, math.rad(angle)));
		part.Parent = model;
	}
	if (bag) {
		// Leather satchel with a raised jade clasp and twin brass buckles.
		piece("7E3519", 0, 1.32, 0, 1.48, 0.94, 0.4);
		piece(gold, 0, 1.72, 0, 1.54, 0.2, 0.46);
		piece("392239", 0, 1.33, 0.02, 0.94, 0.42, 0.48);
		piece("773522", 0, -0.27, 0, 3.34, 2.62, 1.28);
		piece("C06228", 0, -0.29, 0.51, 3.12, 2.36, 0.46);
		piece("F59A3F", 0, 0.62, 0.55, 3.46, 1.24, 0.66);
		piece(gold, 0, 0.03, 0.93, 3.46, 0.14, 0.12);
		for (const s of [-1, 1]) {
			piece("722A1B", s * 1.08, -0.13, 0.93, 0.34, 2.8, 0.16);
			piece(gold, s * 1.08, -0.6, 1.02, 0.52, 0.54, 0.14);
			piece("8E4125", s * 1.08, -0.6, 1.1, 0.27, 0.24, 0.08);
		}
		piece(gold, 0, 0, 1, 0.95, 0.95, 0.17, 45);
		piece("009784", 0, 0, 1.12, 0.65, 0.65, 0.18, 45);
		piece("95FFCB", -0.08, 0.1, 1.23, 0.24, 0.24, 0.08, 45);
	} else {
		piece("860D3A", 0, -0.5, 0, 3.06, 3.04, 2.85, 0, true);
		piece("F02045", 0, -0.36, 0.21, 2.92, 2.74, 2.77, 0, true);
		piece("FB4862", 0, 0.96, 0, 1.14, 0.93, 1.08);
		piece("9C5023", 0, 1.75, 0, 1, 0.59, 0.86);
		piece("F8AD56", 0, 2.02, 0, 1.1, 0.21, 1);
		piece(gold, 0, 1.47, 0, 1.67, 0.38, 1.37);
		piece(light, 0, 1.6, 0.69, 1.66, 0.11, 0.08);
		piece(gold, 0, 0.8, 0, 1.94, 0.24, 1.62);
		piece("FFF6DA", 0, -0.43, 1.6, 0.42, 1.49, 0.1);
		piece("FFF6DA", 0, -0.43, 1.61, 1.49, 0.42, 0.1);
		piece("FFDFDD", -0.86, 0.3, 1.19, 0.28, 0.64, 0.16, -42, true);
		piece("FF9B99", 0.88, -1.18, 1.04, 0.19, 0.64, 0.18, -42, true);
	}
	return model;
}

// A square viewport works at any inventory cell size, without publishing textures.
export function itemIcon(parent: Instance, item: Arm | "bag" | "potion") {
	const view = new Instance("ViewportFrame");
	view.Name = "Icon";
	view.BackgroundTransparency = 1;
	view.Ambient = rgb("D9DBEC");
	view.LightColor = rgb("FFE6B9");
	view.LightDirection = new Vector3(0.6, -0.8, -0.9);
	view.AnchorPoint = new Vector2(0.5, 0.5);
	view.Position = UDim2.fromScale(0.5, 0.5);
	view.Size = UDim2.fromScale(1, 1);
	view.Parent = parent;
	const cam = new Instance("Camera", view);
	cam.FieldOfView = 28;
	const arm = typeIs(item, "string") ? undefined : item;
	const model = arm ? makeArm(arm, true) : accessory(item === "bag");
	model.Parent = view;
	if (arm) {
		model.PivotTo(CFrame.Angles(0, 0, math.rad(arm.kind === "fan" ? -12 : -44)));
		const [cf, size] = model.GetBoundingBox();
		cam.CFrame = arm.kind === "fan" ? new CFrame(0.12, 0.62 + 0.075 * arm.tier, 6.9 + 0.43 * arm.tier)
			: new CFrame(cf.Position.add(new Vector3(0, 0, math.max(size.Y, size.X) * 2.12 + size.Z / 2)));
	} else {
		cam.CFrame = item === "bag" ? CFrame.lookAt(new Vector3(3, 3.2, 8.9), Vector3.zero) : new CFrame(0, 0, 9.4);
	}
	view.CurrentCamera = cam;
	return view;
}