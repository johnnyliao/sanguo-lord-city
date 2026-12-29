import type { FanStyle } from "./swordFanElement";
// 蒼刃連爆已上傳材質，取自 12/23 備份。曲線與尾流取自 00GameDevs Energy Sword Wave。
const blades = ["99352231049142", "77086535443105", "83566193790659", "105364194758358"];
const baseId = "125069881385939";
const glowId = "112692632876424";
const edgeId = "140720600060589";
const content = game.GetService("ContentProvider");
// 貼圖尚未載入時 Beam 會顯示整張白板。先預載，慢連線只顯示已就緒的層。
task.spawn(() => {
	const probes = [baseId, glowId, edgeId, ...blades].map(id => {
		const probe = new Instance("Beam");
		probe.Texture = "rbxassetid://" + id;
		return probe;
	});
	pcall(() => content.PreloadAsync(probes));
	for (const probe of probes) probe.Destroy();
});

export function setFanTexture(beam: Beam, id: string) {
	beam.Texture = "rbxassetid://" + id;
	beam.Enabled = content.GetAssetFetchStatus(beam.Texture) === Enum.AssetFetchStatus.Success;
}

const white = Color3.fromRGB(255, 239, 255);
const purple = Color3.fromRGB(188, 45, 255);
const pink = Color3.fromRGB(255, 205, 255);

// 放大時固定白刃接地點，避免刀尖往地下延伸。
function scaled(scale: number, x: number, y: number, z: number) {
	return new Vector3(x * scale, (y + 2.69) * scale - 2.69, z * scale);
}

function layer(part: Part, id: string, tint: Color3, strength: number, opacity: number, turn: number, scale: number) {
	const b = new Instance("Beam");
	const plane = CFrame.Angles(0, turn, 0);
	function endpoint(y: number) {
		const p = new Instance("Attachment");
		p.CFrame = plane.mul(CFrame.fromMatrix(scaled(scale, 0, y, 3.78), Vector3.yAxis, Vector3.zAxis.mul(-1)));
		p.Parent = part;
		return p;
	}
	b.Attachment0 = endpoint(-3.95);
	b.Attachment1 = endpoint(3.75);
	b.Width0 = b.Width1 = 9.2 * scale;
	setFanTexture(b, id);
	b.TextureMode = Enum.TextureMode.Stretch;
	b.TextureLength = 1;
	b.TextureSpeed = 0;
	b.Color = new ColorSequence(tint);
	b.LightInfluence = 0;
	b.LightEmission = strength === 0 ? 0 : 1;
	b.Brightness = math.max(1, strength);
	b.Transparency = new NumberSequence(1 - opacity);
	b.Parent = part;
	return b;
}

export function fanMaterial(part: Part, base: CFrame, style: FanStyle) {
	const { scale, thunder, metal } = style;
	const edge = metal?.edge ?? (thunder ? Color3.fromRGB(214, 251, 255) : white);
	const glow = metal?.light ?? (thunder ? Color3.fromRGB(26, 131, 255) : purple);
	const outerTint = metal?.outer ?? (thunder ? Color3.fromRGB(16, 65, 255) : Color3.fromRGB(77, 28, 255));
	const innerTint = metal?.inner ?? (thunder ? Color3.fromRGB(70, 224, 255) : Color3.fromRGB(247, 94, 255));
	const rand = new Random(537 + math.floor(base.LookVector.X * 100));
	const eye = base.PointToObjectSpace(game.GetService("Workspace").CurrentCamera!.CFrame.Position);
	const tilt = 0.12 * math.clamp(1 - math.abs(eye.X) / math.max(1, math.abs(eye.Z)), 0, 1);
	layer(part, baseId, edge, 0, 0.98, tilt, scale);
	layer(part, glowId, glow, 1.4, 0.68, tilt, scale);
	const blade = layer(part, blades[0], metal?.light ?? (thunder ? Color3.fromRGB(18, 169, 255) : new Color3(1, 0.085, 0.53)), 1.45, 0.86, tilt, scale);
	blade.LightEmission = 0.6;
	layer(part, edgeId, edge, 2.6, 0.88, tilt, scale);
	const plane = CFrame.Angles(0, tilt, 0);
	function node(x: number, y: number, z: number) {
		const a = new Instance("Attachment");
		a.Position = plane.VectorToWorldSpace(scaled(scale, x, y, z));
		a.Parent = part;
		return a;
	}
	// 固定在命中線上的白刃，從背面看也保留輪廓。
	const footEdge = new Instance("Attachment");
	footEdge.Position = scaled(scale, 0, -2.69, 0.13);
	footEdge.Axis = new Vector3(0, 1, -0.16).Unit;
	footEdge.Parent = part;
	const tip = new Instance("Attachment");
	tip.Position = scaled(scale, 0, 3.22, 3.34);
	tip.Axis = new Vector3(0, 0.07, 1).Unit;
	tip.Parent = part;
	const rim = new Instance("Beam");
	rim.Attachment0 = footEdge;
	rim.Attachment1 = tip;
	rim.CurveSize0 = 3.8 * scale;
	rim.CurveSize1 = 2.4 * scale;
	rim.Width0 = 0.48 * scale;
	rim.Width1 = 0.055 * scale;
	rim.FaceCamera = true;
	rim.Transparency = new NumberSequence(0);
	rim.Brightness = 2.7;
	rim.LightEmission = 1;
	rim.Parent = part;
	// 冷紫外暈、粉色內緣和白芯共用弧線。
	for (const outer of [true, false]) {
		const halo = rim.Clone();
		halo.Width0 = (outer ? 2.1 : 1.02) * scale;
		halo.Width1 = (outer ? 0.38 : 0.15) * scale;
		halo.Color = new ColorSequence(outer ? outerTint : innerTint, glow);
		halo.Brightness = outer ? 0.9 : 1.5;
		halo.Transparency = new NumberSequence(outer ? 0.72 : 0.4, 1);
		halo.Parent = part;
	}
	const stars = new Array<ImageLabel>();
	for (let i = 0; i < 19; i++) {
		const foot = i === 0;
		const tag = new Instance("BillboardGui");
		const r = foot ? 5.2 : rand.NextNumber(0.52, 1.64);
		tag.Size = UDim2.fromScale(r * scale / 2, r * scale / 2);
		tag.LightInfluence = 0;
		tag.Brightness = 6;
		tag.Parent = foot ? node(0, -2.62, 0.2) : node(rand.NextNumber(-1.4, 1.4), rand.NextNumber(-2.6, 3.65), rand.NextNumber(0.5, 9.6));
		const spark = new Instance("ImageLabel");
		spark.BackgroundTransparency = 1;
		spark.Size = UDim2.fromScale(1, 1);
		spark.Image = "rbxassetid://104116837907912";
		spark.ImageColor3 = thunder || metal ? edge : pink;
		spark.Rotation = foot ? 0 : rand.NextNumber(-25, 25);
		spark.Parent = tag;
		stars.push(spark);
	}
	// The leading edge bows forward just above the ground. Dense bands thin into scattered threads.
	for (let i = 0; i < 44; i++) {
		const u = (i + rand.NextNumber()) / 44;
		const theta = -0.12 + u * 1.72;
		const y = (math.sin(theta) - math.sin(-0.12)) * 5.25 - 2.69;
		const z = (1 - math.cos(theta - 0.16)) * 3.25;
		const tail = 8.4 * (0.42 + 0.58 * math.sin(u ** 0.78 * math.pi * 0.92 + 0.16));
		const x = rand.NextNumber(-0.2, 0.2);
		const streak = new Instance("Beam");
		const fine = i % 3 === 0;
		streak.Attachment0 = node(x, y, z);
		streak.Attachment1 = node(x * 2, y + rand.NextNumber(-0.35, 0.35), z + tail * rand.NextNumber(0.6, 1.2));
		streak.Width0 = fine ? 0.052 : rand.NextNumber(0.2, 0.74);
		streak.Width1 = 0;
		streak.FaceCamera = true;
		streak.LightEmission = 0.78;
		streak.Brightness = fine ? 1.28 : 0.78;
		streak.Color = thunder || metal ? new ColorSequence(fine ? edge : innerTint, outerTint) : new ColorSequence(fine ? Color3.fromRGB(255, 175, 255) : Color3.fromRGB(208, 33, 255), Color3.fromRGB(93, 9, 248));
		streak.Transparency = new NumberSequence(fine ? 0.12 : 0.48, 1);
		streak.Parent = part;
	}
	return { blade, stars, blades };
}
