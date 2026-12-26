import { strikeTrail } from "shared/strikeTrail";
import { mountArmIdle } from "./armoryIdle";
import { armReady } from "./armoryFx";
import type { Arm } from "shared/armory";
import { gearWeaponTemplate } from "./gearWear";
import { dragonSpearMeshes } from "./dragonSpear";
import { DRAGON_SPEAR_TIP } from "./dragonSpearData";
import { carrotSpear, carrotTrail } from "./carrotSpear";
import { spearLook } from "./spearLook";
import { startFishIdle } from "./saltedFishPose";
import { saltedFishSword, startFishMouth } from "./saltedFish";
import { eastWindFan, eastWindOn } from "./eastWind";

const rgb = Color3.fromHex;
const metal = Enum.Material.Metal;
const neon = Enum.Material.Neon;
// Inlay, lacquer and blade colours are independent of the inventory badge.
// On swords the light shade gently tints the existing textured mesh.
function finish(trim: string, lacquer: string, accent: string, light: string, shadow: string) {
	return { trim: rgb(trim), lacquer: rgb(lacquer), accent: rgb(accent), light: rgb(light), shadow: rgb(shadow) };
}
const finishes = {
	sword: [
		finish("B78959", "483028", "648579", "FFF2DC", "90663B"),
		finish("CDDFF7", "243365", "41D6E3", "B9EBFF", "4E61A8"),
		finish("EBA445", "12433F", "35E3B6", "FFE9BB", "167169"),
		finish("F29A40", "25172F", "E31043", "FFE0CA", "571728"),
	],
	spear: [
		finish("AD754C", "804E35", "A4512F", "DFE3DA", "819598"),
		finish("A5E4DF", "15404E", "31D9AF", "D2FCFA", "3C8999"),
		finish("E9A84C", "521F2A", "ED5426", "FFEDB3", "B86C29"),
		finish("DC9C46", "201C52", "4788FF", "DDEFFF", "5544C9"),
	],
	fan: [
		finish("C19865", "274847", "439984", "FFF1CE", "A2CABC"),
		finish("C8DDFE", "1A2551", "80E8FB", "7BCFF3", "5455AA"),
		finish("F3BE53", "13373E", "3DE5B6", "0F9E8D", "155063"),
		finish("FFA944", "31163E", "FFD579", "D91456", "622377"),
	],
};
const ember = rgb("FF3724");
const bone = rgb("FFF0BD");
const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
const at = (x: number, y: number, z = 0) => new CFrame(x, y, z);
const turn = (a: number) => CFrame.Angles(0, 0, math.rad(a));

function socket(root: BasePart, pos: Vector3) {
	const point = new Instance("Attachment");
	point.Position = pos;
	point.Parent = root;
	return point;
}

// Socket positions are local to the weapon, so changing or destroying it also removes every effect.
function legendary(root: BasePart, item: Arm, tips: Vector3[], base: Vector3) {
	mountArmIdle(root, item.kind);
	if (item.kind === "spear") return;
	const color = item.kind === "fan" ? rgb("FF832C") : ember;
	const start = socket(root, base);
	for (const pos of tips) {
		const tip = socket(root, pos);
		const flame = new Instance("ParticleEmitter");
		flame.Name = "ArmBurst";
		flame.Texture = "rbxasset://textures/particles/fire_main.dds";
		flame.Color = new ColorSequence(item.kind === "fan" ? rgb("FFB347") : bone, item.kind === "fan" ? rgb("FF5A1E") : color);
		flame.LightEmission = 0.85;
		flame.Lifetime = new NumberRange(0.22, 0.45);
		flame.Rate = 0; // Manually emitted by armSwing only.
		flame.Speed = new NumberRange(0.75, 2.5);
		flame.Acceleration = V(0, 4, 0);
		flame.SpreadAngle = new Vector2(40, 40);
		flame.RotSpeed = new NumberRange(-80, 80);
		flame.Size = new NumberSequence(item.kind === "fan" ? 0.78 : 1.18, 0);
		flame.Transparency = new NumberSequence(0.12, 1);
		flame.Parent = tip;
		const trail = new Instance("Trail");
		trail.Name = "ArmTrail";
		trail.Enabled = false;
		trail.Attachment0 = start;
		trail.Attachment1 = tip;
		trail.Lifetime = 0.19;
		trail.LightEmission = 0.75;
		trail.Color = new ColorSequence(bone, color);
		trail.Transparency = new NumberSequence(0.32, 1);
		trail.FaceCamera = true;
		trail.Parent = root;
	}
}

export function makeArm(item: Arm, preview = false, skin?: string): Model {
	const model = new Instance("Model");
	model.Name = "Weapon";
	const t = item.tier;
	const red = t === 4;
	const { trim, lacquer, accent, light, shadow } = finishes[item.kind][t - 1];
	const tips: Vector3[] = [];
	let base = Vector3.zero;
	function piece(name: string, size: Vector3, cf: CFrame, color: Color3, mat: Enum.Material = metal, oval = false) {
		const p = new Instance("Part");
		p.Name = name;
		// A Ball can render at its smallest diameter on a static rig. Keep the authored axes of each oval.
		if (oval) {
			const ellipsoid = new Instance("SpecialMesh");
			ellipsoid.MeshType = Enum.MeshType.Sphere;
			ellipsoid.Parent = p;
		}
		p.Size = size;
		p.Color = color;
		p.Material = mat;
		p.CFrame = cf;
		p.Parent = model;
		return p;
	}
	let main: BasePart;
	let gripY = 0;
	const mesh = item.kind === "sword" ? gearWeaponTemplate("tortoise_" + t) : undefined;
	const carrot = item.kind === "spear" ? carrotSpear(skin !== undefined || preview ? skin === "carrotSpear" : undefined) : undefined;
	const dragon = item.kind === "spear" && red && !carrot ? dragonSpearMeshes(spearLook()) : undefined;
	const eastWind = item.kind === "fan" && (skin === "eastWind" || (!skin && !preview && eastWindOn())) ? eastWindFan(-0.27) : undefined;
	const fish = item.kind === "sword" ? saltedFishSword(skin !== undefined || preview ? skin === "saltedFish" : undefined) : undefined;
	if (fish || carrot || eastWind) model.SetAttribute("SkinId", fish ? "saltedFish" : carrot ? "carrotSpear" : "eastWind");
	if (fish) {
		main = piece("Blade", V(0.3, 4.9, 0.1), at(0, 0), trim);
		main.Transparency = 1;
		// WeaponGrip.C1 uses RightGrip in blade space. The blue wrap spans rows 729..852,
		// while the mesh origin was placed using row 804 (185 pixels per stud).
		gripY = -1.5 + (804 - (729 + 852) / 2) / 185;
		// Roll the fish around the handle, keeping the attack rig's +Y blade and +X edge.
		fish.CFrame = CFrame.Angles(0, math.rad(62), 0).mul(fish.CFrame);
		fish.Parent = model;
		base = V(0, -0.76, 0);
		tips.push(V(0, 2.62, 0));
	} else if (item.kind === "sword") {
		main = mesh?.Clone() ?? piece("Blade", V(0.3, 4.5, 0.1), at(0, 0), trim);
		main.CFrame = at(0, 0);
		main.Parent = model;
		gripY = -1.5;
		if (mesh) main.Color = light;
		if (t >= 3) {
			// The upper two blades share a curved mesh. Layer a narrow metal fuller over each face.
			const k = main.Size.Y / 4.8972;
			for (const side of [-1, 1]) {
				piece("Fuller", V(0.17, 2.14, 0.043).mul(k), at(0.024 * k, 0.31 * k, side * 0.054 * k), lacquer, metal, true);
				piece("Filigree", V(0.034, 1.89, 0.022).mul(k), at(0.024 * k, 0.31 * k, side * 0.074 * k), trim, metal, true);
				piece("Inlay", V(0.105, 0.39, 0.04).mul(k), at(0.024 * k, -0.39 * k, side * 0.085 * k), accent, metal, true);
			}
		}
		if (t === 3) {
			for (const side of [-1, 1]) {
				piece("Guard", V(0.17, 0.66, 0.26), at(0.34 * side, -1.04).mul(turn(-side * 57)), trim, metal, true);
				piece("Jade", V(0.2, 0.32, 0.11), at(0, -0.99, side * 0.285), accent, metal, true);
			}
		}
		const y = main.Size.Y * 0.5;
		base = V(0, -y * 0.46, 0);
		tips.push(V(0, y, 0));
		if (red) {
			for (const sign of [-1, 1]) {
				piece("FlameGuard", V(0.16, 1.06, 0.22), at(sign * 0.43, -0.89).mul(turn(-sign * 46)), trim, metal, true);
				piece("FireEdge", V(0.09, 0.91, 0.14), at(sign * 0.49, -0.77).mul(turn(-sign * 36)), ember, neon, true);
				piece("Bezel", V(0.38, 0.53, 0.105), at(0, -1.04, sign * 0.31), trim, metal, true);
				piece("Ruby", V(0.27, 0.41, 0.111), at(0, -1.04, sign * 0.346), accent, Enum.Material.SmoothPlastic, true);
				piece("RubyCut", V(0.067, 0.22, 0.038), at(0, -1.04, sign * 0.396), ember, neon, true);
			}
		}
	} else if (carrot || dragon) {
		// The visible shaft is off centre, so an invisible root at the weapon origin carries the grip and the effects.
		main = piece("Shaft", V(0.135, 5.25, 0.12), at(0, 0), lacquer);
		main.Transparency = 1;
		gripY = -1.05;
		if (carrot) carrot.Parent = model;
		else if (dragon) for (const part of dragon) part.Parent = model;
		tips.push(V(0, DRAGON_SPEAR_TIP, 0));
	} else if (item.kind === "spear") {
		main = piece("Shaft", V(0.135, 5.25, 0.12), at(0, 0), lacquer, t === 1 ? Enum.Material.Wood : metal);
		gripY = -1.05;
		for (const y of [-2.56, -1.36, -0.74, 2.2, 2.48]) piece("Ferrule", V(0.18, 0.12, 0.16), at(0, y), trim);
		if (t >= 2) {
			piece("ButtCap", V(0.205, 0.46, 0.2), at(0, -2.58), shadow, metal, true);
			piece("GripWrap", V(0.158, 0.47, 0.146), at(0, 1.76), shadow);
			for (const y of [1.52, 1.99]) piece("Band", V(0.183, 0.05, 0.17), at(0, y), trim);
		}
		const length = 1.12 + t * 0.18;
		const width = 0.175 + t * 0.04;
		for (const sign of [-1, 1]) {
			const edge = new Instance("WedgePart");
			edge.Name = "Blade";
			edge.Size = V(0.12, length, width);
			edge.CFrame = at(sign * width / 2, 2.56 + length / 2).mul(CFrame.Angles(0, -sign * math.pi / 2, 0));
			edge.Material = metal;
			edge.Color = sign > 0 ? shadow : light;
			edge.Parent = model;
			if (t >= 2) {
				piece("Tassel", V(0.14, 0.78, 0.15), at(sign * 0.17, 2.1).mul(turn(sign * 17)), accent, Enum.Material.Fabric, true);
				piece("Spine", V(0.1, length * 0.86, 0.04), at(0, 2.5 + length * 0.4, sign * 0.065), accent, red ? neon : metal, true);
			}
			if (t >= 3) {
				piece("Wing", V(0.16, 0.86, 0.21), at(sign * 0.31, 2.73).mul(turn(-sign * 45)), trim, metal, true);
				piece("Fang", V(0.11, red ? 1.05 : 0.56, 0.14), at(sign * 0.53, 3.12).mul(turn(sign * 12)), red ? light : trim, metal, true);
				piece("CollarGem", V(0.16, 0.24, 0.07), at(0, 2.51, sign * 0.13), accent, red ? neon : metal, true);
				if (red) {
					piece("StormStripe", V(0.064, 0.93, 0.17), at(sign * 0.53, 3.12).mul(turn(sign * 12)), accent, neon, true);
					piece("ShaftInlay", V(0.045, 1.97, 0.02), at(0, 0.35, sign * 0.06), shadow, metal, true);
				}
			}
		}
		piece("Collar", V(0.28, 0.36, 0.28), at(0, 2.51), trim, metal, true);
		tips.push(V(0, 2.56 + length, 0));
	} else if (eastWind !== undefined) {
		// As above: an invisible root keeps the grip of the normal fan.
		main = piece("Fan", V(0.155, 1.18, 0.12), at(0, 0), lacquer);
		main.Transparency = 1;
		gripY = -0.27;
		base = V(0, 0.17, 0);
		for (const part of eastWind.parts) part.Parent = model;
		tips.push(eastWind.tip);
	} else {
		main = piece("Fan", V(0.155, 1.18, 0.12), at(0, 0), lacquer);
		gripY = -0.27;
		base = V(0, 0.17, 0);
		const count = 3 + t;
		for (let i = -count; i <= count; i++) {
			const axis = at(0, 0.16, -math.abs(i) * 0.014).mul(turn(i * 59 / count));
			const length = 1.42 + t * 0.15 + (i % 2 === 0 ? 0.14 : 0);
			const tint = i % 2 === 0 ? light : shadow;
			piece("Plume", V(0.48, length, 0.09), axis.mul(at(0, length / 2)), tint, Enum.Material.SmoothPlastic, true);
			piece("Rib", V(0.044, length * 0.88, 0.12), axis.mul(at(0, length * 0.44)), trim, metal, true);
			if (t >= 3) {
				piece("Eye", V(0.24, 0.39, 0.13), axis.mul(at(0, length - 0.31)), trim, metal, true);
				piece("Jewel", V(0.115, 0.22, 0.15), axis.mul(at(0, length - 0.31)), i % 2 === 0 ? lacquer : accent, metal, true);
				if (red && i % 2 === 0) {
					piece("Pearl", V(0.067, 0.12, 0.17), axis.mul(at(0, length - 0.31)), accent, neon, true);
				}
			}
			if (i === 0 || math.abs(i) === count) tips.push(axis.mul(at(0, length)).Position);
		}
		piece("Pivot", V(0.36, 0.36, 0.26), at(0, 0.19), trim, metal, true);
		if (t >= 3) piece("Enamel", V(0.258, 0.258, 0.29), at(0, 0.19), lacquer, metal, true);
		piece("Pin", V(0.17, 0.17, 0.31), at(0, 0.19), accent, red ? neon : metal, true);
	}
	model.PrimaryPart = main;
	if (!main.FindFirstChild("RightGrip")) socket(main, V(0, gripY, 0)).Name = "RightGrip";
	for (const p of model.GetDescendants()) {
		if (!p.IsA("BasePart")) continue;
		p.Anchored = preview;
		p.CanCollide = p.CanTouch = p.CanQuery = p.CastShadow = false;
		p.Massless = true;
		if (p !== main && !preview) {
			const link = new Instance("Weld");
			link.C0 = main.CFrame.ToObjectSpace(p.CFrame);
			link.Part0 = main;
			link.Part1 = p;
			link.Parent = p;
		}
	}
	if (!preview) {
		const tip = tips[math.floor(tips.size() / 2)];
		const tint = item.kind === "spear" ? rgb(red && spearLook() === "fire" ? "FF6A14" : "63BCFF") : item.kind === "fan" ? rgb("3EFFCA") : rgb("FF972D");
		const ribbon = strikeTrail(main, tip.mul(0.72), tip, tint);
		if (carrot) carrotTrail(ribbon);
	}
	eastWind?.spin();
	if (red && !preview && !carrot && !eastWind && !fish) legendary(main, item, tips, base);
	return model;
}

export function attachArm(avatar: Model, item: Arm): boolean {
	const hand = avatar.FindFirstChild("RightHand");
	const grip = hand?.FindFirstChild("RightGripAttachment");
	if (!hand?.IsA("BasePart") || !grip?.IsA("Attachment")) return false;
	const player = game.GetService("Players").GetPlayerFromCharacter(avatar);
	const skin = player?.GetAttribute("FieldSkin");
	const model = makeArm(item, false, typeIs(skin, "string") ? skin : undefined);
	const part = model.PrimaryPart!;
	const weld = new Instance("Weld");
	weld.Name = "WeaponGrip";
	weld.Part0 = hand;
	weld.Part1 = part;
	weld.C0 = grip.CFrame;
	weld.C1 = (part.FindFirstChild("RightGrip") as Attachment).CFrame;
	weld.Parent = part;
	model.Parent = avatar;
	const fish = item.kind === "sword" ? model.FindFirstChild("SaltedFish") : undefined;
	if (fish?.IsA("MeshPart")) {
		startFishIdle(avatar, fish);
		startFishMouth(avatar, fish);
	}
	if (avatar === game.GetService("Players").LocalPlayer.Character) armReady(item, part);
	return true;
}
