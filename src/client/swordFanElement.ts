import { FIRE4, flameSize, flipbook } from "./infernoPreviewFx";

const normal = {
	scale: 1.25,
	light: Color3.fromRGB(240, 240, 240),
	edge: Color3.fromRGB(255, 255, 255),
	inner: Color3.fromRGB(232, 232, 232),
	outer: Color3.fromRGB(128, 128, 128),
	shadow: Color3.fromRGB(45, 45, 45),
};
const gold = {
	scale: 1.55,
	light: Color3.fromRGB(255, 185, 40),
	edge: Color3.fromRGB(255, 250, 196),
	inner: Color3.fromRGB(255, 213, 65),
	outer: Color3.fromRGB(217, 82, 4),
	shadow: Color3.fromRGB(71, 26, 3),
};
const silver = {
	scale: 1.4,
	light: Color3.fromRGB(192, 213, 235),
	edge: Color3.fromRGB(248, 253, 255),
	inner: Color3.fromRGB(206, 226, 244),
	outer: Color3.fromRGB(70, 94, 128),
	shadow: Color3.fromRGB(20, 30, 49),
};

export function fanStyle(model: Model) {
	return fanStyleById(model.GetAttribute("MutationId"));
}

export function fanStyleById(id: unknown) {
	const metal = id === "normal" || id === undefined ? normal
		: id === "gold" ? gold : id === "silver" ? silver : undefined;
	const thunder = id === "thunder";
	return {
		thunder,
		metal,
		demon: id === "demon",
		// 依 mutationVisual 的展示倍率 × 1.25，魔化為 2。
		scale: metal?.scale ?? (thunder ? 1.7 : 2),
		light: metal?.light ?? (thunder ? Color3.fromRGB(42, 166, 255) : Color3.fromRGB(160, 64, 255)),
	};
}

export type FanStyle = ReturnType<typeof fanStyle>;

function fire(part: Part) {
	const flames = new Array<ParticleEmitter>();
	// 火舌從弧形刃背往上飄，讓白刃和地裂保持清楚。
	for (const pos of [new Vector3(0, -1.6, 0.65), new Vector3(0, 2.4, 1.1), new Vector3(0, 6.2, 2.8), new Vector3(0, 8.3, 5.1)]) {
		const a = new Instance("Attachment");
		a.Position = pos;
		a.Parent = part;
		const flame = new Instance("ParticleEmitter");
		flame.Texture = FIRE4;
		flipbook(flame, Enum.ParticleFlipbookLayout.Grid4x4);
		flame.Color = new ColorSequence(Color3.fromRGB(197, 114, 255), Color3.fromRGB(71, 8, 196));
		flame.LightEmission = 0.18;
		flame.LightInfluence = 0;
		flame.Brightness = 1.85;
		flame.Speed = new NumberRange(3, 6);
		flame.Lifetime = new NumberRange(0.16, 0.24);
		flame.Size = flameSize(0.95, 2.15);
		flame.Rate = 19;
		flame.Parent = a;
		flames.push(flame);
	}
	return (_age: number, fading: boolean) => {
		if (fading) for (const flame of flames) flame.Enabled = false;
	};
}

function lightning(part: Part, rand: Random) {
	const nodes = new Array<Attachment>();
	// 兩條電弧從刃口跳向尾流，每次閃動換一組折點。
	for (let row = 0; row < 2; row++) {
		let prev: Attachment | undefined;
		for (let i = 0; i <= 8; i++) {
			const a = new Instance("Attachment");
			a.Parent = part;
			nodes.push(a);
			if (prev) {
				const bolt = new Instance("Beam");
				bolt.Attachment0 = prev;
				bolt.Attachment1 = a;
				bolt.FaceCamera = true;
				bolt.Width0 = 0.12 - i * 0.009;
				bolt.Width1 = bolt.Width0;
				bolt.Color = new ColorSequence(Color3.fromRGB(214, 255, 255), Color3.fromRGB(88, 193, 255));
				bolt.LightEmission = 1;
				bolt.Brightness = 4;
				bolt.Parent = part;
			}
			prev = a;
		}
	}
	let last = -1;
	return (age: number, fading: boolean) => {
		const tick = math.floor(age * 18);
		if (tick === last || fading) return;
		last = tick;
		nodes.forEach((a, index) => {
			const i = index % 9;
			const y = index < 9 ? -1.4 + i * 0.34 : 5.6 - i * 0.22;
			a.Position = new Vector3(rand.NextNumber(-0.7, 0.7), y + rand.NextNumber(-0.72, 0.72), (index < 9 ? 0.2 : 2) + i * 1.36);
		});
	};
}

export function fanElement(part: Part, style: FanStyle) {
	if (style.demon) return fire(part);
	if (style.thunder) return lightning(part, new Random());
	return undefined;
}
