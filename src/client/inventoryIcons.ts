import type { Arm, ItemId } from "shared/armory";
import { makeArm } from "./armoryModels";

const rgb = Color3.fromHex;
const gold = "FFBD4A";
const light = "FFF0A2";
/** Drawn from parts here; weapons come from armoryModels. */
export type IconName = ItemId | "bag" | "general" | "locked" | "unlocked";

function accessory(kind: IconName) {
	const model = new Instance("Model");
	function piece(color: string, x: number, y: number, z: number, w: number, h: number, d: number, angle = 0, shape: boolean | "roll" = false) {
		const part = new Instance("Part");
		part.Anchored = true;
		part.CanCollide = false;
		part.Material = Enum.Material.SmoothPlastic;
		part.Shape = shape === "roll" ? Enum.PartType.Cylinder : shape ? Enum.PartType.Ball : Enum.PartType.Block;
		part.Color = rgb(color);
		part.Size = new Vector3(w, h, d);
		part.CFrame = new CFrame(x, y, z).mul(CFrame.Angles(0, 0, math.rad(angle)));
		part.Parent = model;
	}
	if (kind === "bag") {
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
	} else if (kind === "general") {
		// A general's face under a gold-rimmed helmet with a red plume.
		piece("F03A2E", 0, 2.05, -0.1, 0.66, 1.3, 0.66, 0, true);
		piece("FF7A4A", 0.1, 2.25, 0.16, 0.34, 0.8, 0.36, 0, true);
		piece(gold, 0, 1.45, 0, 0.62, 0.4, 0.62);
		piece("F5BE91", 0, -0.35, 0.1, 2.5, 2.7, 2.2, 0, true);
		piece("3E6FA8", 0, 0.62, -0.08, 2.96, 1.9, 2.6, 0, true);
		piece(gold, 0, 0.36, 0.5, 3.06, 0.4, 1.9);
		piece(light, 0, 0.5, 1.46, 3, 0.1, 0.1);
		piece(gold, 0, 0.78, 1.36, 0.74, 0.74, 0.3, 45);
		piece("E63A35", 0, 0.78, 1.54, 0.42, 0.42, 0.16, 45);
		for (const s of [-1, 1]) {
			piece("315A8C", s * 1.3, -0.62, 0.15, 0.5, 1.7, 1.5, s * 7);
			piece(gold, s * 1.3, -1.42, 0.2, 0.54, 0.2, 1.54, s * 7);
			piece("2A1A18", s * 0.48, -0.36, 1.2, 0.3, 0.42, 0.2, 0, true);
			piece("2A1A18", s * 0.5, -0.02, 1.2, 0.66, 0.16, 0.2, s * 14);
			piece("2A1A18", s * 0.32, -0.98, 1.12, 0.7, 0.2, 0.2, s * -16);
		}
		piece("2A1A18", 0, -1.62, 0.72, 0.8, 1.1, 0.6, 0, true);
	} else if (kind === "locked" || kind === "unlocked") {
		// Locked: brass and shut. Open: green, and the shackle is lifted and swung clear of its right hole.
		const open = kind === "unlocked";
		const metal = open ? "DCE6F0" : "F3F6FA";
		const lift = open ? 0.5 : 0;
		const turn = open ? 30 : 0;
		// The shackle swings about its left foot.
		const place = (x: number, y: number, w: number, angle: number) => {
			const a = math.rad(turn);
			const dx = x + 0.86;
			const dy = y - 0.2;
			piece(metal, dx * math.cos(a) - dy * math.sin(a) - 0.86, dx * math.sin(a) + dy * math.cos(a) + 0.2 + lift, 0, w, 0.42, 0.42, angle + turn, "roll");
		};
		place(-0.86, 0.62, 1.1, 90);
		place(0.86, 0.62, 1.1, 90);
		for (let i = 0; i < 8; i++) {
			const mid = math.rad(22.5 * (i + 0.5));
			place(0.86 * math.cos(mid), 1.12 + 0.86 * math.sin(mid), 0.46, 22.5 * (i + 0.5) + 90);
		}
		piece(open ? "1E6B3A" : "8A5A14", 0, -0.92, -0.1, 3.02, 2.5, 1.2);
		piece(open ? "4FC777" : gold, 0, -0.9, 0.1, 2.82, 2.3, 1.2);
		piece(open ? "B9FFCB" : light, 0, 0.12, 0.72, 2.6, 0.16, 0.08);
		piece(open ? "2C8A4C" : "B87A1E", 0, -1.92, 0.72, 2.6, 0.16, 0.08);
		piece("3A2410", 0, -0.7, 0.74, 0.72, 0.72, 0.16, 0, true);
		piece("3A2410", 0, -1.2, 0.76, 0.3, 0.8, 0.12);
	} else if (kind === "scroll") {
		// An open scroll: gold-capped rollers, warm paper, ink lines and a red city seal.
		piece("F6E3B4", 0, 0, 0, 2.7, 3, 0.16);
		piece("D9B878", -1.22, 0, 0.05, 0.16, 3, 0.16);
		piece("D9B878", 1.22, 0, 0.05, 0.16, 3, 0.16);
		for (const y of [-1.65, 1.65]) {
			piece("EACB8A", 0, y, 0.1, 2.8, 0.72, 0.72, 0, "roll");
			piece("8A2B22", 0, y, 0.1, 3.3, 0.5, 0.5, 0, "roll");
			for (const s of [-1, 1]) piece(gold, s * 1.75, y, 0.1, 0.3, 0.78, 0.78, 0, "roll");
		}
		// The seal is a small city gate.
		piece("D4322B", 0, 0.05, 0.14, 1.7, 1.7, 0.1);
		piece(light, 0, 0.5, 0.22, 1.3, 0.24, 0.1);
		piece(light, 0, 0.24, 0.22, 0.98, 0.16, 0.1);
		for (const s of [-1, 1]) piece(light, s * 0.36, -0.24, 0.22, 0.26, 0.86, 0.1);
	} else if (kind === "swift") {
		// A yellow talisman with a red frame and three upward chevrons.
		piece("B8301F", 0, 0, 0, 2.5, 4.1, 0.16);
		piece("FFD34D", 0, 0, 0.08, 2.16, 3.76, 0.14);
		piece("B8301F", 0, 1.55, 0.18, 1.5, 0.2, 0.08);
		[0.75, -0.15, -1.05].forEach((y, i) => {
			const ink = ["D8261A", "E8482A", "F0743A"][i];
			for (const s of [-1, 1]) piece(ink, s * 0.35, y, 0.18, 1.1, 0.34, 0.1, -s * 42);
		});
		for (const s of [-1, 1]) {
			piece("8DFFD6", s * 1.65, 0.45, 0, 0.2, 1.7, 0.12);
			piece("D8FFF0", s * 2, -0.35, 0, 0.16, 1.2, 0.12);
		}
	} else if (kind === "guard") {
		// Blue flask behind a gold shield.
		piece("153C8F", 0, -0.5, 0, 3.06, 3.04, 2.85, 0, true);
		piece("2F7BEB", 0, -0.36, 0.21, 2.92, 2.74, 2.77, 0, true);
		piece("66AEFF", 0, 0.96, 0, 1.14, 0.93, 1.08);
		piece("9C5023", 0, 1.75, 0, 1, 0.59, 0.86);
		piece("F8AD56", 0, 2.02, 0, 1.1, 0.21, 1);
		piece(gold, 0, 1.47, 0, 1.67, 0.38, 1.37);
		piece(light, 0, 1.6, 0.69, 1.66, 0.11, 0.08);
		piece(gold, 0, 0.8, 0, 1.94, 0.24, 1.62);
		piece(gold, 0, -0.1, 1.62, 1.56, 1.1, 0.12);
		piece(gold, 0, -0.65, 1.62, 1.1, 1.1, 0.12, 45);
		piece("FFF6DA", 0, -0.12, 1.72, 1.16, 0.8, 0.1);
		piece("FFF6DA", 0, -0.6, 1.72, 0.8, 0.8, 0.1, 45);
		piece("2F7BEB", 0, -0.4, 1.8, 0.24, 1.3, 0.08);
		piece("2F7BEB", 0, -0.2, 1.8, 0.96, 0.24, 0.08);
		piece("DCEBFF", -0.98, 0.45, 1.05, 0.28, 0.64, 0.16, -42, true);
	} else {
		piece(kind === "speedPotion" ? "126653" : "860D3A", 0, -0.5, 0, 3.06, 3.04, 2.85, 0, true);
		piece(kind === "speedPotion" ? "11CC98" : "F02045", 0, -0.36, 0.21, 2.92, 2.74, 2.77, 0, true);
		piece(kind === "speedPotion" ? "73FFBD" : "FB4862", 0, 0.96, 0, 1.14, 0.93, 1.08);
		piece("9C5023", 0, 1.75, 0, 1, 0.59, 0.86);
		piece("F8AD56", 0, 2.02, 0, 1.1, 0.21, 1);
		piece(gold, 0, 1.47, 0, 1.67, 0.38, 1.37);
		piece(light, 0, 1.6, 0.69, 1.66, 0.11, 0.08);
		piece(gold, 0, 0.8, 0, 1.94, 0.24, 1.62);
		// Silver diamond for medium, winged gold diamond and crown for advanced.
		if (kind === "medium" || kind === "advanced") {
			const royal = kind === "advanced";
			const trim = royal ? gold : "A6D7F6";
			const shine = royal ? light : "F0FCFF";
			for (const s of [-1, 1]) {
				piece(trim, s * 0.92, -0.68, 1.13, 0.84, 0.18, 0.12, s * 24);
				if (royal) {
					piece(trim, s * 1.38, 0.1, 0.88, 1.1, 0.34, 0.18, s * 28);
					piece(light, s * 1.32, -0.23, 1.02, 0.86, 0.2, 0.15, s * 22);
					piece(gold, s * 0.53, 1.75, 0.84, 0.46, 0.74, 0.18, -s * 30);
				}
			}
			piece(trim, 0, 1.42, 0.84, 1.62, 0.32, 0.18);
			piece(shine, 0, 1.51, 0.95, 1.62, 0.08, 0.06);
			if (royal) {
				piece(light, 0, 1.8, 0.99, 0.63, 0.63, 0.12, 45);
				piece("E61938", 0, 1.78, 1.08, 0.31, 0.31, 0.08, 45);
			}
			piece(trim, 0, -0.43, 1.42, 1.66, 1.66, 0.11, 45);
			piece("B7082D", 0, -0.43, 1.51, 1.34, 1.34, 0.06, 45);
		}
		if (kind === "speedPotion") {
			for (const y of [-0.72, -0.13]) for (const s of [-1, 1]) piece(light, s * 0.33, y, 1.61, 0.92, 0.24, 0.1, -s * 35);
		} else {
			piece("FFF6DA", 0, -0.43, 1.6, 0.42, 1.49, 0.1);
			piece("FFF6DA", 0, -0.43, 1.61, 1.49, 0.42, 0.1);
		}
		piece("FFDFDD", -0.86, 0.3, 1.19, 0.28, 0.64, 0.16, -42, true);
		piece("FF9B99", 0.88, -1.18, 1.04, 0.19, 0.64, 0.18, -42, true);
	}
	return model;
}

// A square viewport works at any inventory cell size, without publishing textures.
export function itemIcon(parent: Instance, item: Arm | IconName) {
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
	const model = arm ? makeArm(arm, true) : accessory(item as IconName);
	model.Parent = view;
	if (arm) {
		model.PivotTo(CFrame.Angles(0, 0, math.rad(arm.kind === "fan" ? -12 : -44)));
		const [cf, size] = model.GetBoundingBox();
		cam.CFrame = arm.kind === "fan" ? new CFrame(0.12, 0.62 + 0.075 * arm.tier, 6.9 + 0.43 * arm.tier)
			: new CFrame(cf.Position.add(new Vector3(0, 0, math.max(size.Y, size.X) * 2.12 + size.Z / 2)));
	} else {
		cam.CFrame = item === "bag" ? CFrame.lookAt(new Vector3(3, 3.2, 8.9), Vector3.zero)
			: item === "general" ? new CFrame(0, 0.26, 10.6) : item === "locked" ? new CFrame(0, 0, 9.6)
			: item === "unlocked" ? new CFrame(0, 0.3, 11.6) : new CFrame(0, 0, 9.4);
	}
	view.CurrentCamera = cam;
	return view;
}