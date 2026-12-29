import { fanStyleById } from "./swordFanElement";

function palette(id: string) {
	const { scale, metal, thunder, demon } = fanStyleById(id);
	const inner = metal?.inner ?? Color3.fromHex("25caff");
	const edge = metal?.edge ?? Color3.fromHex("efffff");
	const outer = metal?.outer ?? Color3.fromHex("1254ff");
	const shadow = metal?.shadow ?? Color3.fromHex("031441");
	// 原圖已帶紫色，補償筆刷中段偏弱的紅綠通道，保留白色刃口。
	const steel = id === "silver";
	const plain = id === "normal";
	const gain = plain ? 2.22 : steel ? 1.96 : demon ? 1 : math.max(1, inner.R * 1.32, inner.G * 1.68);
	const tint = demon ? Color3.fromHex("ffffff") : plain ? Color3.fromHex("baff89")
		: steel ? Color3.fromHex("83dba9") : new Color3(inner.R * 1.32 / gain, inner.G * 1.68 / gain, inner.B / gain);
	const body = plain ? Color3.fromHex("9cff69") : steel ? Color3.fromHex("65e697") : tint;
	return {
		ratio: scale / 2,
		gain,
		arc: new ColorSequence(tint),
		drop: demon ? new ColorSequence(Color3.fromHex("ffffff")) : new ColorSequence([
			new ColorSequenceKeypoint(0, edge), new ColorSequenceKeypoint(0.28, body),
			new ColorSequenceKeypoint(0.62, plain || steel ? body : outer), new ColorSequenceKeypoint(1, outer),
		]),
		ink: new ColorSequence(demon ? Color3.fromHex("12091e") : shadow),
		wake: demon ? new ColorSequence(Color3.fromHex("d3acff"), Color3.fromHex("240944")) : new ColorSequence(inner, outer),
		chip: demon ? Color3.fromHex("120826") : shadow,
		light: demon ? Color3.fromHex("c99aff") : thunder ? Color3.fromHex("77edff") : metal!.light,
		sparks: demon ? new ColorSequence(Color3.fromHex("fffaff"), Color3.fromHex("ac44ff")) : new ColorSequence(edge, inner),
	};
}

const styles = {
	normal: palette("normal"), silver: palette("silver"), gold: palette("gold"),
	thunder: palette("thunder"), demon: palette("demon"),
};
export function flyingStyle(id: unknown) {
	return id === "silver" || id === "gold" || id === "thunder" || id === "demon" ? styles[id] : styles.normal;
}
export type FlyingStyle = ReturnType<typeof flyingStyle>;

// 專用透明筆刷由 tools/make-flying-art.mjs 產生，兩張圖都以列為飛行物的長軸。
const world = game.GetService("Workspace");
const ARC_BRUSH = "rbxassetid://131235793262034";
const DROP_BRUSH = "rbxassetid://128142671369590";

function brush(root: Part, texture: string, glow: number) {
	const a = new Instance("Attachment", root);
	const b = new Instance("Attachment", root);
	const beam = new Instance("Beam");
	beam.Attachment0 = a;
	beam.Attachment1 = b;
	beam.Texture = texture;
	beam.TextureMode = Enum.TextureMode.Stretch;
	beam.TextureSpeed = 0;
	beam.TextureLength = 1;
	beam.Enabled = false;
	beam.LightInfluence = 0;
	beam.LightEmission = glow;
	beam.Segments = 2;
	beam.Parent = root;
	return { a, b, beam };
}

// 整道曲面共用一張圖。上下兩翼沿亮刃相接，立起的中脊補足從正面看的厚度。
export function crescent(root: Part, radius: number, span: number, size: number, style: FlyingStyle) {
	const draw = new Array<(cf: CFrame, fade: number) => void>();
	for (const angle of [-0.19, 0.19, 1.57]) {
		const spine = angle > 1;
		const { a, b, beam } = brush(root, ARC_BRUSH, spine ? 0.45 : 0.12);
		beam.Color = style.arc;
		beam.Segments = 40;
		beam.Transparency = new NumberSequence([
			new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.14, 0.16),
			new NumberSequenceKeypoint(0.4, 0), new NumberSequenceKeypoint(0.6, 0),
			new NumberSequenceKeypoint(0.86, 0.16), new NumberSequenceKeypoint(1, 1),
		]);
		beam.Brightness = (spine ? 1.26 : 1.06) * style.gain;
		const half = radius * math.sin(span);
		const bend = radius * (1 - math.cos(span));
		const width = (spine ? 1.35 : 5.4) * size;
		const reach = spine ? 0.75 * style.ratio : width * 0.41;
		const pitch = angle - math.pi / 2;
		const curve = bend * 4 / (3 * math.sin(span));
		const lift = spine ? 0 : math.sin(angle) * width * 0.37;
		const left = new CFrame(-half, 0, bend + reach).mul(CFrame.Angles(0, span, 0)).mul(CFrame.Angles(pitch, 0, 0));
		const right = new CFrame(half, 0, bend + reach).mul(CFrame.Angles(0, -span, 0)).mul(CFrame.Angles(pitch, 0, 0));
		draw.push((cf, fade) => {
			beam.Enabled = fade < 1;
			if (!beam.Enabled) return;
			const open = math.clamp(cf.Position.Dot(cf.LookVector) / 8, 0, 1);
			const plane = cf.mul(new CFrame(0, lift * open, 0));
			a.CFrame = plane.mul(left.Rotation.add(left.Position.mul(open)));
			b.CFrame = plane.mul(right.Rotation.add(right.Position.mul(open)));
			beam.CurveSize0 = beam.CurveSize1 = open * curve;
			beam.Width0 = beam.Width1 = width * open * (1 - fade);
		});
	}
	return (cf: CFrame, fade: number) => {
		for (const paint of draw) paint(cf, fade);
	};
}

// 讓刃口遮住背景，墨尾才漸淡。淡出階段共用同一組透明度曲線。
const fades = new Array<NumberSequence>();
for (let i = 0; i <= 16; i++) {
	const f = i / 16;
	fades.push(new NumberSequence([
		new NumberSequenceKeypoint(0, f),
		new NumberSequenceKeypoint(0.36, f),
		new NumberSequenceKeypoint(0.67, 0.15 + 0.85 * f),
		new NumberSequenceKeypoint(1, 1),
	]));
}

export function waterDrop(root: Part) {
	const { a, b, beam } = brush(root, DROP_BRUSH, 0.025);
	beam.Segments = 18;
	beam.FaceCamera = true;
	return {
		color(style: FlyingStyle) { beam.Color = style.drop; beam.Brightness = 1.32 * style.gain; },
		hide() { beam.Enabled = false; },
		draw(tip: CFrame, len: number, half: number, depth: number, fade: number, distance: number) {
			// 刃尾不越過命中點。朝鏡頭飛時按投影長度收窄，避免刀氣縮成球。
			const length = math.min(distance, len * 1.42 + depth);
			const camera = world.CurrentCamera;
			const ray = camera ? camera.CFrame.Position.sub(root.Position.add(tip.Position)) : Vector3.zero;
			const sine = ray.Magnitude > 0.01 ? ray.Unit.Cross(tip.LookVector).Magnitude : 1;
			const width = math.min(half * 2.18, length * math.max(0.16, sine) * 0.58);
			beam.Enabled = width > 0.025;
			if (!beam.Enabled) return;
			// 五道刃依各自弧高改變彎向和尖端角度。
			const bend = math.clamp((depth / math.max(0.1, half) - 1.03) * 1.22, -0.47, 0.58);
			a.CFrame = tip.mul(CFrame.Angles(0, -math.pi / 2 + bend, 0));
			b.CFrame = tip.mul(new CFrame(0, 0, length)).mul(CFrame.Angles(0, -math.pi / 2 - bend, 0));
			beam.CurveSize0 = beam.CurveSize1 = length * 0.34;
			beam.Width0 = width;
			beam.Width1 = width * 0.69;
			beam.Transparency = fades[math.round(fade * 16)];
		},
	};
}
