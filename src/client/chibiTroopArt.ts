import { strikeTrail } from "shared/strikeTrail";

// 江東軍。各部件以握點或關節為原點，尺寸以普通兵腳底至髖部 2.75 格為基準。
export const pos = (x: number, y: number, z: number) => new CFrame(x, y, z);
export const rot = (x = 0, y = 0, z = 0) => CFrame.Angles(math.rad(x), math.rad(y), math.rad(z));
export const vec = (x: number, y: number, z: number) => new Vector3(x, y, z);
const ink = 0x201b26, iron = 0x393749, rim = 0x80757a, navy = 0x3b4063, blue = 0x525982;
const gold = 0xe1ad64, darkGold = 0x976039, red = 0xb73629, wine = 0x76232a, ivory = 0xe2cbb6;
const skin = 0xffbc85, wood = 0x754332, oak = 0x985d40, steel = 0xbec1d1;

export function troopRig(scale: number, folderName: string) {
	const parts = new Array<Part>();
	const offsets = new Array<CFrame>();
	const joints = new Array<number>();
	const frames = new Array<CFrame>();
	const folder = new Instance("Folder");
	folder.Name = folderName;
	function joint(name: string) {
		const id = frames.size();
		frames.push(CFrame.identity);
		function box(c: number, x: number, y: number, z: number, at: CFrame, shape: Enum.PartType = Enum.PartType.Block) {
			const part = new Instance("Part");
			part.Name = name;
			part.Anchored = true;
			part.CanCollide = part.CanTouch = part.CanQuery = false;
			part.CastShadow = x * y * z > 0.12;
			part.Shape = shape;
			part.Size = vec(x, y, z).mul(scale);
			part.Color = Color3.fromHex(string.format("%06x", c));
			part.Material = c === gold || c === steel || c === rim ? Enum.Material.Metal : Enum.Material.SmoothPlastic;
			part.Parent = folder;
			parts.push(part);
			offsets.push(new CFrame(at.Position.mul(scale)).mul(at.Rotation));
			joints.push(id);
			return part;
		}
		const rod = (c: number, a: Vector3, b: Vector3, w: number, h = w) =>
			box(c, w, h, a.sub(b).Magnitude + 0.018, CFrame.lookAt(a.Lerp(b, 0.5), b));
		const disc = (c: number, y: number, d: number, h: number) =>
			box(c, h, d, d, pos(0, y, 0).mul(rot(0, 0, 90)), Enum.PartType.Cylinder);
		const rivet = (x: number, y: number, z: number, d = 0.09) =>
			box(gold, d, d, d, pos(x, y, z), Enum.PartType.Ball);
		return { id, box, rod, disc, rivet };
	}
	const head = joint("Helm"), body = joint("Coat"), waist = joint("Sash"), tail = joint("Mantle");
	const weapon = joint("Weapon"), guard = joint("Shield"), arrow = joint("Bolt");
	return { parts, offsets, joints, frames, folder, joint, head, body, waist, tail, weapon, guard, arrow };
}

export function makeTroop(kit: string, veteran: boolean, scale: number) {
	const shield = kit === "shield", bow = kit === "bow";
	const trim = veteran ? gold : rim;
	const { parts, offsets, joints, frames, folder, joint, head, body, waist, tail, weapon, guard, arrow } = troopRig(scale, "RiverArmor");
	const bare = shield && !veteran;
	head.box(skin, 1.31, 1.13, 1.18, pos(0, 0, -0.05));
	head.box(ink, 1.42, 1.15, 0.89, pos(0, 0.05, 0.22));
	head.box(skin, 0.745, 0.45, 0.683, pos(0, -0.646, 0));
	const eyes = new Array<Part>();
	for (const s of [-1, 1]) {
		eyes.push(head.box(ink, 0.106, 0.21, 0.049, pos(s * 0.255, -0.042, -0.65)));
		head.box(ink, 0.364, 0.091, 0.065, pos(s * 0.265, 0.108, -0.657).mul(rot(0, 0, 26 * s)));
		if (!bare) {
			const flap = pos(s * 0.736, -0.075, 0.06).mul(rot(0, 0, s * 12));
			head.box(iron, 0.23, 0.94, 1.21, flap);
			head.box(veteran ? gold : ink, 0.265, 0.085, 1.255, flap.mul(pos(0, -0.447, 0)));
		}
	}
	const mouth = head.box(0x4a2224, 0.29, 0.048, 0.05, pos(0, -0.315, -0.65));
	head.disc(bare ? navy : iron, 0.49, 1.867, 0.39);
	head.disc(bare ? navy : iron, 0.702, 1.695, 0.186);
	head.disc(bare ? navy : iron, 0.828, 1.43, 0.127);
	head.disc(bare ? navy : iron, 0.91, 1.08, 0.14);
	head.disc(bare ? blue : trim, 0.345, 1.91, 0.164);
	if (bare) {
		head.box(navy, 0.6, 0.42, 0.62, pos(0.45, 0.66, 0.65).mul(rot(5, 10, 23)));
		for (const a of [18, 50]) head.box(navy, 1.04, 0.23, 0.14, pos(0.92, 0.25 - a / 120, 0.77).mul(rot(0, -16, -a)));
	} else {
		head.disc(trim, 1, 0.32, 0.18);
		head.rod(veteran ? darkGold : rim, vec(0, 0.98, -0.22), vec(0, 0.4, -0.91), 0.15, 0.15);
		for (const s of [-1, 1]) head.rivet(0.52 * s, 0.35, -0.804);
		if (veteran) {
			head.box(gold, 0.34, 0.34, 0.104, pos(0, 0.42, -0.97).mul(rot(0, 0, 45)));
			head.box(darkGold, 0.2, 0.2, 0.12, pos(0, 0.42, -0.98).mul(rot(0, 0, 45)));
			head.rod(red, vec(0, 1.06, 0), vec(0.15, 1.39, 0.34), 0.3, 0.33);
			head.rod(red, vec(0.12, 1.39, 0.31), vec(0.53, 1.33, 0.94), 0.36, 0.31);
			head.rod(wine, vec(0.52, 1.35, 0.9), vec(0.85, 0.86, 1.31), 0.28, 0.24);
			head.rod(red, vec(0.83, 0.87, 1.3), vec(1.06, 0.79, 1.55), 0.23, 0.12);
		}
	}
	body.box(navy, 1.52, 1.46, 1.04, pos(0, 0, 0));
	body.box(ink, 1.6, 0.93, 1.09, pos(0, -0.175, 0));
	for (let i = -1; i <= 1; i++) for (const y of [-0.39, -0.055, 0.28])
		body.box(iron, 0.49, 0.292, 0.128, pos(i * 0.519, y, -0.56));
	for (const s of [-1, 1]) {
		body.box(ivory, 0.176, 0.8, 0.11, pos(s * 0.215, 0.53, -0.599).mul(rot(0, 0, -s * 46)));
		body.box(red, 0.23, 0.14, 0.12, pos(s * 0.105, 0.28, -0.733).mul(rot(0, 0, 26 * s)));
		if (veteran) {
			body.box(gold, 0.33, 0.063, 0.164, pos(s * 0.62, 0.237, -0.593).mul(rot(0, 0, -s * 13)));
			body.rivet(s * 0.697, -0.364, -0.634);
		}
		const skirt = pos(s * 0.49, -0.46, -0.08).mul(rot(7, 0, s * 13));
		waist.box(navy, 0.914, 0.78, 1.23, skirt);
		waist.box(veteran ? gold : blue, 0.927, 0.082, 1.25, skirt.mul(pos(0, -0.36, 0)));
		waist.box(red, 0.16, s > 0 ? 0.7 : 0.51, 0.113, pos(s * 0.129, -0.36, -0.83).mul(rot(10, 0, s * 13)));
	}
	body.box(red, 0.13, 0.39, 0.088, pos(0, 0.105, -0.709));
	waist.box(wine, 1.72, 0.253, 1.39, CFrame.identity);
	waist.box(red, 1.736, 0.136, 1.4, pos(0, 0.031, 0));
	waist.box(veteran ? gold : red, 0.38, 0.323, 0.18, pos(0, 0, -0.737));
	if (veteran) {
		waist.box(darkGold, 0.242, 0.195, 0.09, pos(0, 0, -0.806));
		waist.rivet(0, 0, -0.875);
		if (shield || bow) {
			tail.box(navy, 1.92, 2.51, 0.14, pos(0, -1.24, 0));
			tail.box(red, 1.95, 0.18, 0.18, pos(0, -2.44, 0));
			tail.box(wine, 1.95, 0.06, 0.18, pos(0, -2.21, 0));
		}
	}
	const limbs = [-1, 1].map((s) => {
		const thigh = joint("Trousers"), boot = joint("Boot"), sleeve = joint("Sleeve"), arm = joint("Bracer"), hand = joint("Fist");
		thigh.box(ink, 0.788, 0.98, 0.87, pos(0, -0.38, 0));
		boot.box(iron, 0.6, 0.81, 0.674, pos(0, -0.35, 0));
		for (const y of [-0.2, -0.51]) boot.box(ivory, 0.624, 0.123, 0.697, pos(0, y, 0));
		boot.box(ink, 0.73, 0.35, 1.067, pos(0, -0.78, -0.144));
		boot.box(0x171421, 0.752, 0.097, 1.09, pos(0, -0.949, -0.144));
		const upper = sleeve.box(navy, 0.68, 0.714, 0.78, pos(0, 0, 0));
		if (!bare) {
			sleeve.box(veteran ? iron : wood, 0.765, 0.858, 0.32, pos(0, 0, 0.258));
			sleeve.box(veteran ? gold : oak, 0.79, 0.88, 0.069, pos(0, 0, 0.088));
		}
		const lower = arm.box(bare ? skin : iron, 0.57, 0.562, 0.76, CFrame.identity);
		arm.box(ivory, 0.646, 0.647, 0.164, pos(0, 0, 0.235));
		if (veteran) arm.box(gold, 0.61, 0.61, 0.09, pos(0, 0, -0.246));
		hand.box(skin, 0.591, 0.564, 0.574, CFrame.identity);
		hand.box(skin, 0.237, 0.25, 0.338, pos(-s * 0.217, 0.105, -0.084));
		return { thigh, boot, sleeve, arm, hand, upper, lower };
	});
	let trail: Trail | undefined;
	const glow = Color3.fromRGB(255, 120, 55);
	if (shield) {
		guard.box(ink, 1.277, 2.367, 0.208, CFrame.identity);
		for (let i = -1; i <= 1; i++) guard.box(veteran ? navy : i === 0 ? wood : oak, 0.364, 2.21, 0.094, pos(0.375 * i, 0, -0.128));
		for (const s of [-1, 1]) {
			guard.box(trim, 0.114, 2.32, 0.27, pos(0.609 * s, 0, -0.084));
			guard.box(trim, 1.328, 0.175, 0.28, pos(0, s * 1.125, -0.09));
			for (const x of [-0.45, 0.45]) guard.rivet(x, s * 1.125, -0.253, 0.103);
		}
		if (veteran) {
			for (const y of [-0.21, 0.04, 0.29]) {
				for (let i = 0; i < 4; i++) {
					const wave = (j: number) => vec(-0.516 + j * 0.258, y + math.sin(j * math.pi / 2) * 0.126, -0.22);
					guard.rod(gold, wave(i), wave(i + 1), 0.082);
				}
			}
		} else guard.box(rim, 1.25, 0.14, 0.109, pos(0, 0, -0.19));
		weapon.box(wood, 0.168, 0.17, 0.91, CFrame.identity);
		weapon.box(gold, 0.124, 0.51, 0.51, pos(0, 0, -0.41).mul(rot(0, 90)), Enum.PartType.Cylinder);
		weapon.box(gold, 0.218, 0.23, 0.15, pos(0, 0, 0.46));
		const blade = weapon.box(steel, 0.122, 0.317, 1.524, pos(0, 0, -1.19));
		weapon.box(0xe6e7f8, 0.132, 0.062, 1.523, pos(0, -0.146, -1.19));
		weapon.rod(steel, vec(0, 0, -1.91), vec(0, 0.113, -2.38), 0.124, 0.321);
		weapon.box(steel, 0.117, 0.325, 0.54, pos(0, 0.202, -2.548).mul(rot(10, 0, 180)), Enum.PartType.Wedge);
		trail = strikeTrail(blade, vec(0, 0.07, -0.85).mul(scale), vec(0, 0.39, -1.58).mul(scale), glow);
	} else if (!bow) {
		const shaft = weapon.disc(wood, 0, 0.17, 6.34);
		trail = strikeTrail(shaft, vec(3.54, 0, 0).mul(scale), vec(4.39, 0, 0).mul(scale), glow);
		for (const y of [-3.11, -2.85, 2.74, 3.047]) weapon.disc(trim, y, 0.24, 0.126);
		weapon.disc(red, 2.89, 0.268, 0.189);
		for (const s of [-1, 1]) {
			weapon.box(red, 0.137, 0.812, 0.083, pos(0.191 * s, 2.53, 0).mul(rot(0, 0, 21 * s)));
			weapon.box(s === 1 ? steel : 0xe1dfee, 0.16, 0.267, 1.29, pos(0.131 * s, 3.765, 0).mul(rot(90)).mul(rot(0, 0, -90 * s)), Enum.PartType.Wedge);
		}
		weapon.disc(trim, 3.18, 0.284, 0.19);
	} else {
		const q = pos(0.92, 0.42, 0.82).mul(rot(0, 0, -22));
		body.box(wood, 0.552, 1.763, 0.46, q);
		body.box(darkGold, 0.594, 0.153, 0.5, q.mul(pos(0, 0.812, 0)));
		for (const i of [-1, 0, 1]) {
			body.box(oak, 0.068, 0.829, 0.068, q.mul(pos(0.156 * i, 1.18, 0)));
			body.box(ivory, 0.13, 0.315, 0.092, q.mul(pos(0.16 * i, 1.385, 0)).mul(rot(0, 0, 12)));
		}
		weapon.box(wood, 0.304, 0.305, 2.91, pos(0, 0, 0.145));
		weapon.box(gold, 0.332, 0.102, 2.84, pos(0, 0.12, 0.14));
		weapon.box(oak, 0.297, 0.504, 0.264, pos(0, -0.213, 0.69).mul(rot(17)));
		for (const s of [-1, 1]) {
			const tip = vec(1.264 * s, 0.095, -0.435);
			weapon.rod(iron, vec(0, 0, -1.09), vec(0.858 * s, 0.068, -0.86), 0.132, 0.191);
			weapon.rod(iron, vec(0.83 * s, 0.068, -0.87), tip, 0.099, 0.148);
			weapon.box(gold, 0.176, 0.206, 0.206, new CFrame(tip));
			weapon.rod(ivory, tip, vec(0, 0.189, 0.475), 0.034);
		}
		arrow.box(oak, 0.069, 0.07, 2.146, pos(0, 0.218, -0.58));
		arrow.box(steel, 0.138, 0.139, 0.328, pos(0, 0.218, -1.74), Enum.PartType.Wedge);
	}
	if (trail) {
		trail.Lifetime = 0.084;
		trail.Transparency = new NumberSequence(0.58, 1);
	}
	return { trail, parts, offsets, joints, frames, folder, head, body, waist, weapon, guard, arrow, tail, limbs, eyes, mouth };
}
