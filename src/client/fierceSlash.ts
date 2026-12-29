import { fanStyle } from "./swordFanElement";
import { FIERCE } from "shared/fierceSlash";

// 共用原武將握點和步法，反斬從上一刀尾姿沿原路帶回。
const [a, b, c] = FIERCE.cuts;
const keys = [
	[0, 0], [0.4, 0.29], [a.at - 0.12, 0.3], [a.at, 0.42], [a.at + 0.04, 0.425],
	[0.76, 0.61], [b.at, 0.42], [b.at + 0.04, 0.415], [1.02, 0.3],
	[1.06, 0.3], [c.at, 0.42], [c.at + 0.065, 0.43], [1.36, 0.66], [FIERCE.duration, 1.05],
];
export function fiercePose(t: number) {
	for (let i = 1; i < keys.size(); i++) {
		const [untilTime, y] = keys[i];
		if (t > untilTime) continue;
		const [start, x] = keys[i - 1];
		return x + (y - x) * (t - start) / (untilTime - start);
	}
	return 1.05;
}

const clamp = (n: number) => math.clamp(n, 0, 1);

// 沿用一瞬千斬的灰階刀紋。每條紋理分首尾兩半，貼著斬擊平面彎曲。
const body = ["124874080476572", "70825485827785"];
const dry = ["133125499341087", "120411765304412"];
const edge = ["116094276618237", "134413781923170"];
const brush = ["124178887955532", "96301025214960"];

function slashStyle(model: Model) {
	const { metal, thunder, scale: tier } = fanStyle(model);
	const id = model.GetAttribute("MutationId") ?? "normal";
	// 保留魔化原尺寸，其他階級比照劍氣縱橫的相對倍率。
	const scale = 1.58 * tier / 2;
	const violet = metal?.inner ?? Color3.fromHex(thunder ? "25caff" : "d566ff");
	const lilac = metal?.light ?? Color3.fromHex(thunder ? "77edff" : "b388ff");
	const white = metal?.edge ?? Color3.fromHex(thunder ? "efffff" : "fff5ff");
	const ink = metal?.shadow ?? Color3.fromHex(thunder ? "031441" : "240737");
	const indigo = metal?.outer ?? Color3.fromHex(thunder ? "1254ff" : "4811ef");
	const core = id === "gold" ? Color3.fromHex("fff190") : metal?.edge ?? Color3.fromHex(thunder ? "baffff" : "ffbcff");
	const layers: [string[], number, number, Color3, number, number, number, number][] = [
		// 紋理、半徑、寬度、色、透明度、傾角、弧長、發光
		[brush, 0.67, 0.52, ink, 0.36, -0.04, 1, 0],
		[dry, 0.71, 0.55, indigo, 0.06, -0.02, 1.08, 0.46],
		[body, 0.81, 0.54, violet, 0.02, 0, 1, 0.52],
		[body, 0.9, 0.34, core, 0.03, 0, 1, 0.7],
		[edge, 0.92, 0.27, white, 0, 0, 1, 0.86],
		[dry, 1.13, 0.34, lilac, 0.42, 0.045, 1.04, 0.45],
		[brush, 1.18, 0.24, ink, 0.59, 0.06, 0.94, 0],
		[body, 0.48, 0.31, lilac, 0.12, -0.15, 0.67, 0.65],
		[dry, 0.53, 0.27, violet, 0.24, 0.28, 0.82, 0.46],
		// 細白高光與錯位的內外風線
		[[], 1, 0.047, white, 0.02, 0, 1, 0.8],
		[[], 1.035, 0.009, white, 0.1, 0.008, 1.03, 0.9],
		[[], 0.83, 0.014, lilac, 0.05, -0.07, 0.87, 0.85],
		[[], 1.24, 0.013, lilac, 0.32, 0.048, 0.91, 0.7],
		[[], 0.58, 0.012, white, 0.1, -0.14, 0.72, 0.85],
		[[], 0.96, 0.22, violet, 0.72, 0, 1, 0.65],
	];
	return { id, scale, layers, violet, white, indigo, ink, thunder, ratio: tier / 2 };
}

function ribbonBank(anchor: Part, { layers, scale }: ReturnType<typeof slashStyle>) {
	const draw = new Array<(plane: CFrame, radius: number, angle: number, span: number, fade: number) => void>();
	for (const [ids, r, width, color, alpha, tilt, length, emission] of layers) {
		for (let i = 0; i < 2; i++) {
			const left = new Instance("Attachment", anchor);
			const right = new Instance("Attachment", anchor);
			const beam = new Instance("Beam");
			beam.Attachment0 = left;
			beam.Attachment1 = right;
			beam.Enabled = false;
			beam.FaceCamera = ids.size() === 0;
			beam.LightEmission = emission;
			beam.LightInfluence = 0;
			beam.Color = new ColorSequence(color);
			beam.Segments = 24;
			beam.ZOffset = emission * 0.08;
			if (ids.size() > 0) {
				beam.Texture = "rbxassetid://" + ids[i];
				beam.TextureMode = Enum.TextureMode.Stretch;
				beam.TextureLength = 1;
				beam.TextureSpeed = 0;
			}
			beam.Parent = anchor;
			draw.push((plane, radius, angle, span, fade) => {
				if (fade >= 1) {
					beam.Enabled = false;
					return;
				}
				const frame = plane.mul(CFrame.Angles(tilt, 0, tilt));
				const dist = radius * r;
				const half = span * length / 2;
				const point = (v: number) => {
					const out = new Vector3(math.sin(v), 0, -math.cos(v));
					const along = new Vector3(math.cos(v), 0, math.sin(v)).mul(math.sign(span));
					return frame.mul(CFrame.fromMatrix(out.mul(dist), along, out));
				};
				const start = angle + (i - 1) * half;
				left.CFrame = point(start);
				right.CFrame = point(start + half);
				beam.CurveSize0 = beam.CurveSize1 = dist * 4 / 3 * math.tan(math.abs(half) / 4);
				const w = width * radius * (1 - fade * 0.56);
				beam.Width0 = ids.size() === 0 && i === 0 ? 0 : w;
				beam.Width1 = ids.size() === 0 && i === 1 ? 0 : w;
				beam.Transparency = new NumberSequence(alpha + (1 - alpha) * fade);
				beam.Enabled = true;
			});
		}
	}
	let visible = false;
	return (age: number, cut: typeof a) => {
		const active = age > -0.135 && age < 0.37;
		if (!active && !visible) return;
		visible = active;
		const head = clamp((age + 0.135) / 0.225);
		const tail = clamp((age - 0.075) / 0.32);
		const angle = (head + tail - 1) * cut.dir * math.rad(120);
		const span = (head - tail) * cut.dir * math.rad(240);
		const radius = cut.radius * scale * (0.91 + head * 0.09 + tail * 0.14);
		const plane = CFrame.Angles(0, 0, cut.roll * 0.84);
		for (const update of draw) update(plane, radius, angle, span, active ? math.max(tail ** 1.4, 1 - head * 4) : 1);
	};
}

export function fierceEffect(root: BasePart, model: Model) {
	const style = slashStyle(model);
	const { scale, ratio, violet, white, ink, indigo, thunder } = style;
	const anchor = new Instance("Part");
	anchor.Name = "FierceSlash";
	anchor.Anchored = true;
	anchor.CanCollide = anchor.CanTouch = anchor.CanQuery = false;
	anchor.Transparency = 1;
	anchor.CFrame = root.CFrame;
	anchor.Parent = game.Workspace;
	const light = new Instance("PointLight");
	light.Color = violet;
	light.Range = 13 * ratio;
	light.Parent = anchor;
	const rng = new Random(202604);
	const streaks = new Array<(t: number) => void>();
	const count = style.id === "normal" ? 32 : style.id === "silver" ? 48 : 66;
	for (let i = 0; i < count; i++) {
		const chip = i % 3 === 1 || i % 5 === 0;
		const p = new Instance("Part");
		p.Anchored = true;
		p.CanCollide = p.CanTouch = p.CanQuery = false;
		p.Material = Enum.Material.Neon;
		// 黃金碎片旋轉時露出薄面，雷霆碎光沿刀弧交錯放電。
		const foil = (style.id === "gold" || style.id === "silver") && chip;
		p.Color = chip ? (i % 7 === 0 ? ink : indigo) : i % 3 === 0 ? white : violet;
		p.Transparency = 1;
		p.Parent = anchor;
		const angle = rng.NextNumber(-2.12, 2.12);
		const radial = new Vector3(math.sin(angle), 0, -math.cos(angle));
		const tangent = new Vector3(math.cos(angle), 0, math.sin(angle));
		const height = rng.NextNumber(-3, 4);
		const phase = rng.NextNumber();
		const thickness = chip ? 0.13 + phase * 0.27 : 0.045 + phase * 0.07;
		const reach = rng.NextNumber(0.54, 1.14);
		streaks.push((t) => {
			if (t < 0.5) {
				const u = (phase + t * 2) % 1;
				const v = radial.mul(ratio * 8 * (1 - u)).add(Vector3.yAxis.mul(ratio * height * (1 - u)));
				p.Transparency = 1 - math.sin(u * math.pi);
				p.Size = new Vector3(0.055, 0.055, (0.25 + phase) * (1 - u) + 0.05).mul(ratio);
				p.CFrame = anchor.CFrame.mul(CFrame.lookAt(v, v.add(radial)));
				return;
			}
			const cut = t < b.at - 0.09 ? a : t < c.at - 0.09 ? b : c;
			const age = t - cut.at - angle * cut.dir * 0.043;
			if (age < 0 || age > 0.35) {
				p.Transparency = 1;
				return;
			}
			const u = age / 0.35;
			const v = radial.mul(cut.radius * scale * reach + ratio * u * 4)
				.add(tangent.mul(ratio * cut.dir * u * (2 + phase * 5)))
				.add(Vector3.yAxis.mul((chip ? 1.1 : 0.55) + u * height - u * u * 2).mul(ratio));
			const arc = thunder && !chip ? math.sin(phase * 40 + math.floor(u * 5)) * 0.85 : 0;
			const dir = tangent.mul(cut.dir).add(radial.mul(0.45)).add(Vector3.yAxis.mul(height * 0.08 + arc));
			p.Transparency = u * u;
			p.Size = new Vector3(thickness, thickness * (foil ? 0.18 : 0.72), chip ? thickness * (foil ? 2.15 : 1.55) : (1 + phase * 5) * (1 - u) + 0.05).mul(ratio);
			p.CFrame = anchor.CFrame.mul(CFrame.Angles(0, 0, cut.roll * 0.84)).mul(CFrame.lookAt(v, v.add(dir)))
				.mul(CFrame.Angles(chip ? u * 8 : 0, 0, phase * 7));
		});
	}
	const outside = ribbonBank(anchor, style);
	const reverse = ribbonBank(anchor, style);
	return {
		step(t: number) {
			const cut = t < b.at - 0.112 ? a : t < c.at - 0.112 ? b : c;
			light.Brightness = t < 0.51 ? t * 5 : 5 * clamp(1 - math.abs(t - cut.at) * 7);
			const forward = t < c.at - 0.135 ? a : c;
			outside(t - forward.at, forward);
			reverse(t - b.at, b);
			for (const draw of streaks) draw(t);
		},
		destroy() { anchor.Destroy(); },
	};
}
