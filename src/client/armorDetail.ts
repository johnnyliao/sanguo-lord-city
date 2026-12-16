/** Chinese fantasy chest pieces fitted directly to the R15 UpperTorso. */
const rgb = Color3.fromRGB;
const fabric = Enum.Material.Fabric;
const leather = Enum.Material.Leather;
const metal = Enum.Material.Metal;
const neon = Enum.Material.Neon;
const block = Enum.PartType.Block;
const oval = Enum.PartType.Ball;
const disc = Enum.PartType.Cylinder;
const ink = rgb(38, 35, 41);
const bronze = rgb(133, 78, 38);
const gold = rgb(185, 126, 49);
const paleGold = rgb(227, 174, 85);
const silver = rgb(150, 176, 195);

type Mount = (name: string, shape: Enum.PartType, size: Vector3, offset: CFrame, color: Color3) => Part;
type Point = readonly [number, number];

const CLOUD_KEY: readonly Point[] = [[0, 0], [0.098, 0], [0.098, 0.10], [0.028, 0.10], [0.028, 0.044], [0.065, 0.044]];
const DRAGON_COIL: readonly Point[] = [
	[0.12, 0.14], [0.19, 0.035], [0.19, -0.075], [0.13, -0.176], [0.02, -0.225],
	[-0.098, -0.202], [-0.187, -0.116], [-0.21, -0.007], [-0.16, 0.091],
	[-0.075, 0.105], [-0.014, 0.051], [-0.02, -0.030], [-0.065, -0.067],
	[-0.106, -0.040], [-0.094, 0.007],
];

export function addChestDetail(torso: BasePart, id: string, main: Color3, mount: Mount, depth = 1.04, offsetY = 0): void {
	const size = torso.Size;
	const rags = id === "chest_rags";
	const hide = id === "chest_leather";
	const iron = id === "chest_iron";
	const dragon = id === "chest_dragon";
	const thunder = id === "chest_gold_thunder";
	const ceremonial = id === "chest_gold" || thunder || dragon;
	const gilt = id === "chest_silver_gold";
	const under = rags ? main.Lerp(rgb(88, 71, 54), 0.62)
		: hide ? rgb(85, 50, 34)
		: ceremonial ? rgb(65, 32, 34) : rgb(43, 53, 65);
	const plate = hide ? rgb(127, 77, 45)
		: iron ? rgb(88, 96, 108)
		: ceremonial ? gold : silver;
	const trim = ceremonial || gilt ? paleGold : plate.Lerp(rgb(214, 205, 176), 0.42);
	const cord = ceremonial ? rgb(143, 55, 42) : iron ? rgb(167, 111, 70) : hide ? rgb(186, 127, 75) : ink;
	const finish = hide ? leather : metal;
	const shine = hide || rags ? 0 : iron ? 0.06 : gilt ? 0.13 : 0.20;

	for (const face of [-1, 1]) {
		const frame = new CFrame(0, offsetY * size.Y, face * depth * size.Z / 2)
			.mul(CFrame.Angles(0, face === -1 ? math.pi : 0, 0));
		const fit = (x: number, y: number, z: number) => new Vector3(x, y, z).mul(size);
		const piece = (
			name: string, shape: Enum.PartType, color: Color3, material: Enum.Material,
			x: number, y: number, z: number, width: number, height: number, thickness: number, tilt = 0, pitch = 0,
		) => {
			const offset = frame.mul(new CFrame(fit(x, y, z))).mul(CFrame.Angles(pitch, 0, tilt));
			const part = mount(`Chest${face}_${name}`, shape, fit(width, height, thickness), offset, color);
			part.Material = material;
			if (material === metal) part.Reflectance = shine;
			return part;
		};
		const stroke = (name: string, color: Color3, material: Enum.Material, width: number, z: number, a: Point, b: Point) => {
			const start = fit(a[0], a[1], z);
			const finish = fit(b[0], b[1], z);
			const delta = finish.sub(start);
			const offset = frame.mul(new CFrame(start.Lerp(finish, 0.5))).mul(CFrame.Angles(0, 0, math.atan2(-delta.X, delta.Y)));
			const part = mount(`Chest${face}_${name}`, block, new Vector3(width * size.X, delta.Magnitude + width * size.X * 0.45, 0.025 * size.Z), offset, color);
			part.Material = material;
			if (material === metal) part.Reflectance = shine;
		};
		const boss = (name: string, x: number, y: number, z: number, radius: number, color: Color3, material: Enum.Material = metal) => {
			const offset = frame.mul(new CFrame(fit(x, y, z))).mul(CFrame.Angles(0, math.pi / 2, 0));
			const diameter = 2 * radius * size.Y;
			const part = mount(`Chest${face}_${name}`, disc, new Vector3(0.045 * size.Z, diameter, diameter), offset, color);
			part.Material = material;
			if (material === metal) part.Reflectance = shine;
			return part;
		};
		const cloudKey = (name: string, x: number, y: number, side: number, z: number, color: Color3, material: Enum.Material) => {
			for (let i = 1; i < CLOUD_KEY.size(); i++) {
				const a = CLOUD_KEY[i - 1];
				const b = CLOUD_KEY[i];
				stroke(`${name}${i}`, color, material, 0.014, z, [x + side * a[0], y + a[1]], [x + side * b[0], y + b[1]]);
			}
		};

		piece("Lining", block, under, rags ? fabric : leather, 0, -0.045, 0.015, 0.89, 0.82, 0.09);
		for (const side of [-1, 1]) {
			piece(`Yoke${side}`, block, under, fabric, side * 0.28, 0.27, 0.022, 0.30, 0.32, 0.092, side * -0.17);
		}
		if (face === -1) {
			const binding = rags ? rgb(157, 126, 88) : main.Lerp(trim, 0.35);
			stroke("CollarUnder", binding.Lerp(ink, 0.28), fabric, 0.070, 0.077, [0.27, 0.39], [-0.014, 0.16]);
			stroke("CollarWrap", binding, fabric, 0.080, 0.092, [-0.27, 0.39], [rags ? 0.37 : 0.23, rags ? -0.32 : 0.065]);
			if (rags) {
				stroke("InnerCollarHem", rgb(193, 162, 117), fabric, 0.013, 0.106, [-0.251, 0.403], [0.387, -0.305]);
				piece("MendedPatch", block, rgb(115, 106, 79), fabric, -0.25, -0.122, 0.077, 0.21, 0.22, 0.044, 0.11);
				for (let i = 0; i < 4; i++) {
					const x = -0.33 + i * 0.046;
					stroke(`Mend${i}`, rgb(176, 151, 110), fabric, 0.012, 0.107, [x, -0.178], [x + 0.012, -0.207]);
				}
			}
		}

		piece("WaistSash", block, rags ? main.Lerp(ink, 0.36) : under.Lerp(ink, 0.38), rags ? fabric : leather, 0, -0.395, 0.062, 0.89, 0.117, 0.056);
		stroke("SashHem", rags ? rgb(151, 117, 79) : trim, rags ? fabric : finish, 0.023, 0.102, [-0.43, -0.37], [0.43, -0.37]);
		if (rags) {
			const knot = face === -1 ? -0.34 : 0.30;
			piece("Knot", oval, main.Lerp(under, 0.38), fabric, knot, -0.391, 0.119, 0.15, 0.115, 0.08);
			piece("SashTail", block, under, fabric, knot + 0.045, -0.452, 0.12, 0.09, 0.16, 0.057, 0.20);
			continue;
		}

		const columns = hide ? 4 : iron || ceremonial ? 5 : 6;
		const rowCount = hide ? 2 : dragon ? 3 : 4;
		const spacing = 0.83 / columns;
		const top = hide ? 0.012 : dragon ? 0.19 : 0.153;
		const rowStep = hide ? 0.16 : dragon ? 0.173 : 0.123;
		for (let row = 0; row < rowCount; row++) {
			const stagger = !hide && !iron && row % 2 === 1;
			const rowY = top - row * rowStep;
			const rowZ = 0.133 - row * 0.012;
			const plateHeight = rowStep + 0.047;
			for (let col = 0; col < (stagger ? columns - 1 : columns); col++) {
				const x = (col - (columns - 1) / 2 + (stagger ? 0.5 : 0)) * spacing;
				const name = `${row}_${col}`;
				const shadow = (row + col) % 2 === 0 ? 0.08 : 0.18;
				const surface = plate.Lerp(under, ceremonial ? 0.34 + shadow : shadow);
				piece(`Lame${name}`, dragon ? oval : block, surface, finish, x, rowY, rowZ, spacing * 0.94, plateHeight, 0.076, dragon ? -x * 0.48 : 0, -0.16);
				stroke(`Lip${name}`, trim.Lerp(surface, 0.46), finish, 0.014, rowZ + 0.045,
					[x - spacing * 0.36, rowY - plateHeight * 0.35], [x + spacing * 0.36, rowY - plateHeight * 0.35]);
				stroke(`Lace${name}`, cord, fabric, 0.017, rowZ + 0.048,
					[x - spacing * 0.15, rowY + plateHeight * 0.31], [x + spacing * 0.09, rowY + plateHeight * 0.12]);
			}
			for (const side of [-1, 1]) {
				boss(`BorderStud${row}_${side}`, side * 0.425, rowY, 0.11, 0.022, trim);
			}
		}
		if (!hide && !iron) {
			for (const side of [-1, 1]) {
				cloudKey(`TopCloud${side}`, 0.224 * side, 0.245, side, 0.116, trim, metal);
				cloudKey(`HemCloud${side}`, 0.185 * side, -0.416, side, 0.118, trim, metal);
			}
		}
		if (face !== -1 || !ceremonial) continue;

		if (dragon) {
			boss("CoilGround", 0, -0.030, 0.205, 0.248, bronze);
			boss("CoilField", 0, -0.030, 0.233, 0.220, under);
			for (let i = 1; i < DRAGON_COIL.size(); i++) {
				const a = DRAGON_COIL[i - 1];
				const b = DRAGON_COIL[i];
				stroke(`DragonBody${i}`, i % 2 === 0 ? paleGold : gold, metal, i < 7 ? 0.038 : 0.025, 0.277, a, b);
			}
			piece("DragonHead", oval, gold, metal, 0.097, 0.143, 0.27, 0.14, 0.14, 0.077, 0.15);
			piece("DragonSnout", oval, paleGold, metal, 0.031, 0.121, 0.301, 0.107, 0.056, 0.060, -0.15);
			stroke("DragonHorn", paleGold, metal, 0.022, 0.299, [0.122, 0.167], [0.15, 0.235]);
			stroke("DragonWhisker", paleGold, metal, 0.014, 0.302, [0.047, 0.121], [-0.054, 0.178]);
			boss("DragonEye", 0.069, 0.165, 0.320, 0.017, rgb(255, 137, 50), neon);
			boss("DragonPearl", 0.054, -0.063, 0.269, 0.038, rgb(248, 152, 61), neon);
		} else {
			const xCenters = thunder ? [0] : [-0.174, 0.174];
			for (const x of xCenters) {
				const radius = thunder ? 0.165 : 0.112;
				boss(`MirrorRim${x}`, x, 0.111, 0.186, radius, paleGold);
				boss(`MirrorFace${x}`, x, 0.111, 0.222, radius * 0.80, bronze.Lerp(paleGold, 0.45));
				boss(`MirrorCenter${x}`, x, 0.111, 0.246, radius * 0.23, paleGold);
			}
			if (thunder) {
				const glow = rgb(106, 200, 225);
				for (const side of [-1, 1]) {
					cloudKey(`ThunderFlank${side}`, side * 0.246, -0.020, side, 0.194, glow, neon);
				}
			}
		}
	}
}
