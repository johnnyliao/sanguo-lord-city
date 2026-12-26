// 赤兔胡蘿蔔槍。Studio F4 試戴，沿用原槍握點。
import { IMPORT_TURN, skinPart } from "./weaponSkinParts";

const world = game.GetService("Workspace");
const studio = game.GetService("RunService").IsStudio();
const centre = new CFrame(0.0225, 1.08, 0);
let drop: MeshPart | undefined;

/** The giant carrot of the ultimate, while the carrot spear is held. */
export function carrotDrop(held: Instance | undefined) {
	if (!held?.FindFirstChild("CarrotSpear")) return undefined;
	drop ??= skinPart("GiantCarrot");
	return drop;
}

export function carrotSpear(skin?: boolean) {
	if (!(skin ?? (studio && world.GetAttribute("CarrotLook") === true))) return;
	const part = skinPart("CarrotSpear");
	if (part) part.CFrame = centre.mul(IMPORT_TURN);
	return part;
}

export function toggleCarrotSpear() {
	if (!studio) return;
	world.SetAttribute("CarrotLook", world.GetAttribute("CarrotLook") === true ? undefined : true);
}

export function carrotTrail(ribbon: Trail) {
	ribbon.SetAttribute("CarrotLook", true);
	ribbon.Color = new ColorSequence(Color3.fromHex("FFF27D"), Color3.fromHex("FF7808"));
	for (const star of [true, false]) {
		const p = new Instance("ParticleEmitter");
		p.Name = star ? "Stars" : "Leaves";
		p.Texture = star ? "rbxassetid://121311639123543" : "rbxassetid://73011303706329";
		p.Color = new ColorSequence(Color3.fromHex(star ? "FFDB32" : "A0F322"));
		p.LightEmission = star ? 0.8 : 0.15;
		p.Size = new NumberSequence(star ? 0.32 : 0.46, 0);
		p.Speed = new NumberRange(2, 5);
		p.SpreadAngle = new Vector2(180, 180);
		p.RotSpeed = new NumberRange(-240, 240);
		p.Lifetime = new NumberRange(0.28, 0.52);
		p.Rate = 18;
		p.Enabled = false;
		p.Parent = star ? ribbon.Attachment1 : ribbon.Attachment0;
		ribbon.GetPropertyChangedSignal("Enabled").Connect(() => {
			p.Enabled = ribbon.Enabled;
			if (p.Enabled) p.Emit(3);
		});
	}
}
