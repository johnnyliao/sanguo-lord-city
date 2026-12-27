// Standalone market characters. Coordinates are local to the stall, facing -Z.
export function placeShopkeeper(shop: Model, facing: CFrame, trade: "smith" | "herbalist") {
	const smith = trade === "smith";
	const model = new Instance("Model");
	model.Name = smith ? "軍械官" : "道具商";
	const skin = smith ? "D68B59" : "FFD3AC";
	const hair = smith ? "30202A" : "432538";
	const gold = "FFC457";
	const jade = "29AE98";
	const cream = "FFF1C8";
	const red = "E23B2B";
	const leather = "763D2C";
	const base = facing.mul(new CFrame(0, 0, -0.25));

	function piece(name: string, color: string, x: number, y: number, z: number, w: number, h: number, d: number, angle = 0, shape: Enum.PartType = Enum.PartType.Ball) {
		const p = new Instance("Part");
		p.Name = name;
		p.Anchored = true;
		p.CanCollide = p.CanTouch = p.CanQuery = false;
		p.Shape = Enum.PartType.Block;
		p.Size = new Vector3(w, h, d);
		// A Ball part forces equal axes. Sphere meshes preserve the drawn proportions.
		if (shape === Enum.PartType.Ball) {
			const mesh = new Instance("SpecialMesh");
			mesh.MeshType = Enum.MeshType.Sphere;
			mesh.Parent = p;
		}
		p.Color = Color3.fromHex(color);
		p.Material = Enum.Material.SmoothPlastic;
		p.CFrame = base.mul(new CFrame(x, y, z)).mul(CFrame.Angles(0, 0, math.rad(angle)));
		p.Parent = model;
		return p;
	}
	const box = Enum.PartType.Block;
	const root = piece("HumanoidRootPart", hair, 0, 2.94, 0, 1, 1, 1, 0, box);
	root.Transparency = 1;
	model.PrimaryPart = root;
	piece("Coat", smith ? "39374A" : jade, 0, 2.3, 0, smith ? 2.75 : 1.97, 2.93, 1.5);
	piece("Neck", skin, 0, 3.45, 0, 1, 1, 1);
	piece("Hair", hair, 0, 4.56, 0.12, 2.67, 2.38, 2.08);
	piece("Head", skin, 0, 4.34, -0.18, 2.48, 2.13, 1.97);
	for (const s of [-1, 1]) {
		piece("Boot", hair, s * 0.51, 0.86, -0.1, 0.89, 1.24, 1.1);
		piece("Ear", skin, s * 1.18, 4.22, -0.22, 0.43, 0.54, 0.39);
		piece("Eye", "2D1925", s * 0.49, 4.34, -1.078, 0.29, smith ? 0.35 : 0.44, 0.16);
		piece("Spark", "FFFFFF", s * 0.49 + 0.045, 4.42, -1.156, 0.096, 0.096, 0.052);
		piece("Brow", hair, s * 0.5, 4.69, -1.04, 0.57, smith ? 0.19 : 0.09, 0.16, s * (smith ? 14 : -8));
		piece("Smile", "862F32", s * 0.103, 3.89, -1.083, 0.26, 0.072, 0.08, s * 22);
	}
	if (smith) {
		piece("Topknot", hair, 0, 5.63, 0.19, 0.97, 0.77, 0.96);
		piece("Headband", red, 0, 5.06, -0.17, 2.73, 0.69, 2.17);
		piece("Badge", gold, 0, 5.08, -1.25, 0.32, 0.32, 0.09, 45, box);
		piece("Knot", red, -1.18, 5.03, 0, 0.52, 0.5, 0.54);
		piece("Tie", red, -1.55, 4.87, 0, 0.97, 0.31, 0.25, 22);
		piece("Apron", leather, 0, 2.3, -0.67, 1.98, 1.59, 0.28, 0, box);
		piece("Pocket", "B65E34", 0, 2.58, -0.84, 1.22, 0.52, 0.12, 0, box);
		piece("Chin", hair, 0, 3.48, -0.6, 1.52, 0.73, 0.74);
		for (const s of [-1, 1]) {
			piece("Beard", hair, s * 0.81, 3.81, -0.65, 0.57, 1.03, 0.48, -s * 34);
			piece("Moustache", hair, s * 0.32, 4.05, -1.14, 0.82, 0.23, 0.23, -s * 13);
			piece("Strap", "AB5934", s * 0.8, 3.17, -0.64, 0.3, 0.96, 0.24, -s * 18, box);
			piece("Stud", gold, s * 0.75, 2.96, -0.84, 0.17, 0.17, 0.1);
			piece("Arm", skin, s * 1.37, 2.98, -0.22, 0.96, 1.33, 1.02, s * 34);
			piece("Bracer", leather, s * 1.57, 2.71, -0.73, 0.91, 0.83, 0.85);
			piece("Fist", skin, s * 1.69, 2.72, -1.09, 0.78, 0.73, 0.75);
		}
		piece("Handle", "AA5124", 1.99, 3.34, -1.09, 0.23, 2.22, 0.24, -24, box);
		piece("Hammer", "465773", 2.44, 4.36, -1.09, 1.48, 0.78, 0.76, -16, box);
		for (const s of [-1, 1]) {
			piece("Steel", "ABCCE0", 2.44 + s * 0.65, 4.36 - s * 0.19, -1.09, 0.22, 0.87, 0.85, -16, box);
		}
		piece("Rivet", gold, 2.44, 4.36, -1.49, 0.32, 0.32, 0.08, 29, box);
	} else {
		for (const s of [-1, 1]) {
			piece("Blush", "FF9986", s * 0.77, 4.08, -0.93, 0.36, 0.16, 0.1);
			piece("Fringe", hair, s * 0.64, 5.17, -0.71, 1.58, 0.75, 0.81, -s * 24);
			piece("Lock", hair, s * 1.13, 4.41, -0.61, 0.33, 1.5, 0.4, s * 6);
			piece("Pearl", gold, s * 1.18, 3.76, -0.68, 0.19, 0.27, 0.19);
			piece("Bun", hair, s * 1.02, 5.45, 0.05, 1.03, 1.04, 1.03);
			piece("Leaf", jade, s * 1.49, 5.48, -0.45, 0.6, 0.26, 0.23, s * 32);
			for (let j = 0; j < 5; j++) {
				const a = j * math.pi * 0.4;
				piece("Petal", "FF7387", s * 1.29 + 0.19 * math.sin(a), 5.34 + 0.19 * math.cos(a), -0.94, 0.28, 0.28, 0.21);
			}
			piece("Flower", gold, s * 1.29, 5.34, -1.08, 0.23, 0.23, 0.15);
			piece("Collar", cream, s * 0.31, 3.03, -0.65, 0.25, 1.1, 0.16, -s * 39, box);
			piece("Sleeve", jade, s * 1, 2.96, -0.19, 0.91, 1.37, 0.93, s * 38);
			piece("Cuff", cream, s * 1.12, 2.69, -0.77, 0.81, 0.79, 0.64);
			piece("Hand", skin, s * 1.08, 2.63, -1.16, 0.62, 0.52, 0.55);
		}
		piece("Brooch", gold, 0, 2.64, -0.8, 0.32, 0.32, 0.14, 45, box);
		piece("Elixir", "34D8FF", 1.12, 3.15, -1.16, 0.74, 0.69, 0.74);
		piece("NeckGlass", "7FEFFF", 1.12, 3.47, -1.16, 0.32, 0.21, 0.32, 0, box);
		piece("Stopper", gold, 1.12, 3.61, -1.16, 0.43, 0.19, 0.41, 0, box);
		piece("Glint", "D9FFFF", 1.24, 3.27, -1.48, 0.12, 0.17, 0.08, -24);
	}
	model.Parent = shop;
	return root;
}
