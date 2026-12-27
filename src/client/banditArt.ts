import { strikeTrail } from "shared/strikeTrail";
import { pos, rot, troopRig, vec } from "./chibiTroopArt";

const hair = 0x281e1c, ink = 0x191518, skin = 0xf5ae73, hide = 0x54382b, fur = 0x947055;
const belt = 0x714532, iron = 0x544b4b, edge = 0xd5cabc, red = 0x993d31, tan = 0xc79961;
const wedge = Enum.PartType.Wedge;

export function makeBandit(kit: string, scale: number) {
	const { parts, offsets, joints, frames, folder, joint, head, body, waist, tail, weapon, guard, arrow } = troopRig(scale, "BanditOutfit");
	const knife = kit === "knife", bow = kit === "archer", boss = kit === "club", axe = kit === "axe";
	const coat = bow ? 0x424d30 : boss ? 0x392622 : 0x49332c;
	const sash = axe ? 0x767032 : bow ? belt : red;
	const wide = boss || axe, width = wide ? 1.81 : 1.52;
	head.box(skin, 1.34, 1.17, 1.2, pos(0, 0, -0.05));
	head.box(skin, 0.72, 0.45, 0.68, pos(0, -0.63, 0));
	head.box(axe ? fur : hair, 1.41, 1.12, 0.86, pos(0, 0.05, 0.23));
	const eyes = new Array<Part>();
	for (const s of [-1, 1]) {
		if (!knife || s < 0) eyes.push(head.box(ink, 0.106, 0.21, 0.049, pos(s * 0.27, -0.045, -0.66)));
		head.box(hair, 0.41, 0.104, 0.066, pos(s * 0.28, 0.13, -0.672).mul(rot(0, 0, s * 26)));
		if (!axe) head.box(hair, 0.17, 0.86, 0.46, pos(s * 0.645, 0.16, -0.38).mul(rot(-12, 0, 0)));
		head.box(hair, axe ? 0.41 : 0.81, 0.28, 1.32, pos(s * (axe ? 0.14 : 0.32), 0.57, -0.04).mul(rot(0, 0, s * 13)));
	}
	const mouth = head.box(ink, wide ? 0.47 : 0.32, wide ? 0.18 : 0.087, 0.05, pos(0, -0.322, -0.662).mul(rot(0, 0, knife ? -11 : 0)));
	head.box(edge, wide ? 0.36 : 0.24, 0.045, 0.03, pos(0, wide ? -0.26 : -0.30, -0.69).mul(rot(0, 0, knife ? -11 : 0)));
	if (bow) {
		for (let i = 0; i < 6; i++) head.disc(i === 3 ? coat : i % 2 === 0 ? tan : 0xb17a43, 0.55 + i * 0.13, 2.69 - i * 0.43, 0.16);
		for (let i = 0; i < 10; i++) head.box(tan, 0.053, 0.054, 1.32, rot(0, i * 36).mul(pos(0, 0.85, 0.62)).mul(rot(31)));
	} else {
		head.box(hair, 0.46, 0.53, 0.47, pos(0, 0.78, 0.19));
		if (!axe) head.disc(red, 0.91, 0.58, 0.135);
		for (let i = -1; i <= 1; i++) {
			head.box(hair, 0.4, 0.42, 0.88, pos(0.12 + i * 0.23, axe ? 0.86 : 1.14, 0.39).mul(rot(13, 28 + i * 23, 0)), wedge);
		}
	}
	if (knife || bow) {
		if (knife) {
			head.box(red, 1.57, 0.28, 1.45, pos(0, 0.47, 0).mul(rot(0, 0, -6)));
			head.box(hide, 1.59, 0.053, 1.46, pos(0, 0.42, 0).mul(rot(0, 0, -6)));
			head.box(ink, 0.39, 0.32, 0.1, pos(0.27, -0.02, -0.71).mul(rot(0, 0, -12)));
			head.rod(ink, vec(-0.23, 0.36, -0.7), vec(0.68, -0.33, -0.7), 0.055);
		}
		for (const a of [25, 58]) head.box(sash === red ? red : coat, 0.83, 0.19, 0.13, pos(0.97, 0.22, 0.52).mul(rot(0, 0, -a)));
	}
	body.box(coat, width, 1.39, 1.08, CFrame.identity);
	body.box(skin, 0.59, 0.53, 0.12, pos(0, 0.44, -0.53));
	for (const s of [-1, 1]) {
		body.box(coat, 0.43, 1.14, 0.18, pos(s * 0.37, 0.18, -0.56).mul(rot(0, 0, -s * 31)));
		waist.box(coat, width / 2, 0.64, 1.16, pos(s * width * 0.28, -0.34, 0).mul(rot(0, 0, s * 17)));
		waist.box(wide ? fur : coat, 0.45, 0.31, 1.18, pos(s * 0.68, -0.62, 0).mul(rot(0, 0, s * 24)), wedge);
		if (axe) for (let i = 0; i < 3; i++) body.box(fur, 0.42, 0.42, 1.27, pos(s * (0.69 + i * 0.21), 0.59 - i * 0.12, 0).mul(rot(0, 0, s * 34)));
	}
	body.box(bow ? belt : fur, 0.17, 1.78, 0.087, pos(0, 0, -0.68).mul(rot(0, 0, 39)));
	waist.box(sash, width + 0.16, 0.26, 1.44, CFrame.identity);
	waist.box(sash, 0.32, 0.32, 0.23, pos(0, 0, -0.75).mul(rot(0, 0, 35)));
	for (const s of [-1, 1]) waist.box(sash, 0.22, s > 0 ? 0.65 : 0.84, 0.1, pos(0.11 * s, -0.39, -0.76).mul(rot(0, 0, s * 10)));
	if (boss) {
		head.box(hair, 0.87, 0.22, 0.37, pos(0, -0.56, -0.55));
		for (const s of [-1, 1]) {
			head.box(hair, 0.13, 0.43, 0.11, pos(0.36 * s, -0.42, -0.67).mul(rot(0, 0, s * 12)));
			body.box(red, 0.98, 0.33, 1.48, pos(0.33 * s, 0.56, 0).mul(rot(0, 0, s * 18)));
			body.box(iron, 0.66, 0.15, 1.39, pos(-1.14, 0.49 + s * 0.12, 0).mul(rot(0, 0, 31)));
			body.box(0x918480, 0.09, 0.09, 0.09, pos(-1.14 + s * 0.2, 0.61 + s * 0.12, -0.71));
		}
		for (let i = -1; i <= 1; i++) body.box(0xffdda1, 0.16, 0.42, 0.16, pos(i * 0.3, 0.19 + math.abs(i) * 0.08, -0.8).mul(rot(180, 0, 12 * i)), wedge);
		body.box(hide, 1.05, 0.78, 1.4, pos(1.14, 0.59, -0.08).mul(rot(0, 0, -18)));
		for (const s of [-1, 1]) {
			body.box(hide, 0.29, 0.33, 0.27, pos(1.14 + s * 0.37, 0.97, -0.29).mul(rot(0, 0, 30 * s)));
			body.box(ink, 0.16, 0.074, 0.062, pos(1.14 + s * 0.22, 0.68, -0.79).mul(rot(0, 0, 22 * s)));
		}
		body.box(fur, 0.46, 0.34, 0.43, pos(1.14, 0.46, -0.93).mul(rot(-15)));
		body.box(ink, 0.24, 0.16, 0.14, pos(1.14, 0.47, -1.15));
		for (let i = 0; i < 4; i++) body.box(hide, 0.54, 1.64, 0.39, pos(1.34 - i * 0.47, -0.14, 0.66).mul(rot(0, 0, -17)), wedge);
	}
	const limbs = [-1, 1].map((s) => {
		const thigh = joint("Trousers"), boot = joint("Boot"), sleeve = joint("Sleeve"), arm = joint("Bracer"), hand = joint("Fist");
		thigh.box(bow ? 0x685446 : hair, wide ? 0.88 : 0.74, 0.99, 0.85, pos(0, -0.38, 0));
		if (knife && s > 0) {
			thigh.box(fur, 0.36, 0.32, 0.05, pos(0.09, -0.53, -0.43).mul(rot(0, 0, 13)));
			for (const x of [-0.08, 0.08]) thigh.box(hair, 0.025, 0.14, 0.04, pos(x + 0.1, -0.39, -0.46));
		}
		boot.box(fur, 0.58, 0.8, 0.66, pos(0, -0.35, 0));
		for (const y of [-0.23, -0.53]) boot.box(hide, 0.6, 0.087, 0.68, pos(0, y, 0));
		boot.box(hair, 0.71, 0.4, 1.04, pos(0, -0.79, -0.14));
		const upper = sleeve.box(bow ? coat : skin, wide ? 0.81 : 0.55, wide ? 0.81 : 0.55, 0.8, CFrame.identity);
		const lower = arm.box(hide, wide ? 0.72 : 0.53, wide ? 0.72 : 0.53, 0.77, CFrame.identity);
		for (const z of [-0.17, 0.16]) arm.box(hair, wide ? 0.74 : 0.55, wide ? 0.74 : 0.55, 0.094, pos(0, 0, z));
		hand.box(skin, wide ? 0.65 : 0.54, 0.56, 0.57, CFrame.identity);
		hand.box(skin, 0.23, 0.24, 0.28, pos(-s * 0.21, 0.11, -0.14));
		return { thigh, boot, sleeve, arm, hand, upper, lower };
	});
	let trail: Trail | undefined;
	if (bow) {
		waist.box(belt, 0.54, 0.52, 0.35, pos(0.71, -0.16, -0.69));
		waist.box(fur, 0.58, 0.19, 0.1, pos(0.71, -0.04, -0.87));
		waist.box(hide, 0.1, 0.21, 0.08, pos(0.71, -0.13, -0.94));
		body.box(hide, 0.49, 1.62, 0.46, pos(0.68, 0.34, 0.76).mul(rot(0, 0, -24)));
		for (let i = 0; i < 3; i++) {
			body.box(belt, 0.06, 0.74, 0.06, pos(0.95 + i * 0.16, 1.27, 0.76).mul(rot(0, 0, -24)));
			body.box(edge, 0.11, 0.35, 0.09, pos(1.07 + i * 0.16, 1.52, 0.76).mul(rot(0, 0, -24)));
		}
		for (const s of [-1, 1]) {
			weapon.rod(belt, vec(0, 0, 0), vec(0, s * 0.88, -0.17), 0.14);
			weapon.rod(belt, vec(0, s * 0.88, -0.17), vec(0, s * 1.69, 0.52), 0.13);
			weapon.box(tan, 0.16, 0.25, 0.2, pos(0, s * 0.86, -0.14));
		}
		for (const stringJoint of [guard, tail]) stringJoint.box(ink, 0.029, 0.029, 1.73, CFrame.identity);
		arrow.box(belt, 0.065, 0.065, 1.96, pos(0, 0, -0.98));
		arrow.box(edge, 0.13, 0.13, 0.27, pos(0, 0, -2), wedge);
	} else {
		const shaft = weapon.disc(belt, knife ? -0.08 : 0.53, boss ? 0.32 : 0.19, boss ? 3.58 : knife ? 0.94 : 2.76);
		if (boss) {
			weapon.disc(hide, 1.42, 0.65, 1.91);
			for (const y of [0.64, 1.46, 2.13]) {
				weapon.disc(iron, y, 0.74, 0.19);
				for (const z of [-0.37, 0.37]) weapon.box(0x95857a, 0.12, 0.12, 0.12, pos(0, y, z), Enum.PartType.Ball);
			}
		} else if (axe) {
			weapon.box(iron, 0.26, 0.81, 1.03, pos(0, 1.41, -0.32));
			for (const s of [-1, 1]) {
				const at = pos(0, 1.41 + s * 0.29, -0.82).mul(rot(-s * 16));
				weapon.box(iron, 0.24, 0.69, 0.48, at);
				weapon.box(edge, 0.18, 0.69, 0.14, at.mul(pos(0, 0, -0.26)));
			}
			for (const y of [-0.61, 0.72]) weapon.disc(fur, y, 0.24, 0.12);
		} else {
			weapon.disc(iron, 0.35, 0.63, 0.13);
			for (let i = 0; i < 3; i++) {
				const at = pos(0, 0.62 + i * 0.46, i * i * 0.065).mul(rot(i * 14));
				weapon.box(iron, 0.16, 0.59, 0.42, at);
				weapon.box(edge, 0.14, 0.56, 0.115, at.mul(pos(0, 0, -0.22)));
			}
			weapon.box(edge, 0.14, 0.46, 0.43, pos(0, 1.89, 0.45).mul(rot(26)), wedge);
		}
		trail = strikeTrail(shaft, vec(knife ? 0.52 : 0.24, 0, 0).mul(scale), vec(knife ? 2.07 : boss ? 1.81 : 1.43, 0, axe ? -1 : 0).mul(scale), Color3.fromRGB(255, 184, 103));
		trail.Lifetime = 0.085;
		trail.Transparency = new NumberSequence(0.6, 1);
	}
	return { trail, parts, offsets, joints, frames, folder, head, body, waist, weapon, guard, arrow, tail, limbs, eyes, mouth };
}
