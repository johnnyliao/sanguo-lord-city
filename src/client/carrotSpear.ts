// 赤兔胡蘿蔔槍。Studio F4 試戴，沿用原槍握點。
import { previewMesh, skinPreview, skinReady } from "./skinPreview";

const world = game.GetService("Workspace");
const studio = game.GetService("RunService").IsStudio();
let template: MeshPart | undefined;
let loading = false;
let drop: MeshPart | undefined;

export function carrotDrop(held: Instance | undefined) {
	return held?.FindFirstChild("CarrotSpear") ? drop : undefined;
}

export function carrotSpear(skin?: boolean) {
	if (!(skin ?? (studio && world.GetAttribute("CarrotLook") === true))) return;
	if (!template && !loading) task.defer(loadSkin);
	return template?.Clone();
}

function buildPreview() {
	const data = script.Parent!.WaitForChild("CarrotSpearPreview") as StringValue;
	const source = game.GetService("HttpService").JSONDecode(data.Value) as { mesh: string; drop: string; pixels: string; center: number[] };
	const { part } = skinPreview(source, 512, "CarrotSpear");
	drop = previewMesh(source.drop, part.TextureContent, "GiantCarrot").part;
	part.CFrame = new CFrame(source.center[0], source.center[1], source.center[2]);
	return part;
}

function loadSkin() {
	if (loading || template) return;
	loading = true;
	const [ok, result] = pcall(buildPreview);
	loading = false;
	if (!ok) {
		warn("[CarrotSpear] " + tostring(result));
		return;
	}
	template = result;
	skinReady.Fire("spear");
}

export function toggleCarrotSpear() {
	if (!studio || loading) return;
	loadSkin();
	if (!template) return;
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
