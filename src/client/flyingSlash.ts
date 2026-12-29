import { crescent, flyingStyle, FlyingStyle } from "./flyingArt";
import { FLIGHT, bladeDistance } from "shared/flyingSlash";
import { BUDDY_SWING } from "shared/companionCombat";

const lastLaunch = FLIGHT.launch + (FLIGHT.count - 1) * FLIGHT.spacing;
export function flyingPose(t: number) {
	if (t < FLIGHT.launch) return t * BUDDY_SWING.contact / FLIGHT.launch;
	if (t < lastLaunch) return BUDDY_SWING.contact + 0.18 * (t - FLIGHT.launch) / (lastLaunch - FLIGHT.launch);
	return 0.6 + (BUDDY_SWING.total - 0.6) * (t - lastLaunch) / (FLIGHT.duration - lastLaunch);
}

// 00GameDevs 原稿八個交錯角度，後八刃鏡射。
const rolls = [0.04, -0.68, 0.56, -1.28, 1.18, -0.36, 0.38, -0.14];
const offsets = [0, 0.55, -0.55, 0.8, -0.75, 0.3, -0.35, 0];
function blade(anchor: Part, slot: number, style: FlyingStyle) {
	const bladeSize = 1.5 * style.ratio;
	const radius = [6.8, 6.4, 7.3, 5.8, 6.5, 7.8, 6.2, 7.2][slot] * bladeSize;
	const span = [1.12, 1.26, 1.02, 1.42, 1.24, 0.94, 1.28, 1.05][slot];
	const ribbons = new Array<(cf: CFrame, fade: number) => void>();
	ribbons.push(crescent(anchor, radius, span, bladeSize, style));
	// 刃背的長短光絲隨翻轉一起移動。
	for (const offset of [-4.1, -3.5, -2, -0.9, 0.6, 1.65, 3.7, 4.6]) {
		const x = offset * bladeSize;
		const a = new Instance("Attachment", anchor);
		const b = new Instance("Attachment", anchor);
		const wake = new Instance("Beam");
		wake.Enabled = false;
		wake.Attachment0 = a;
		wake.Attachment1 = b;
		wake.FaceCamera = true;
		wake.Width1 = 0;
		const ink = math.abs(offset) > 3.6 || offset === -0.9;
		wake.LightEmission = ink ? 0 : 0.38;
		wake.LightInfluence = 0;
		wake.Color = ink ? style.ink : style.wake;
		wake.Transparency = new NumberSequence(ink ? 0.48 : 0.18, 1);
		if (!ink) {
			wake.Texture = "rbxassetid://120411765304412";
			wake.TextureMode = Enum.TextureMode.Stretch;
			wake.TextureSpeed = 0;
			wake.TextureLength = 1;
		}
		wake.Parent = anchor;
		ribbons.push((cf, fade) => {
			wake.Enabled = fade < 1;
			if (!wake.Enabled) return;
			const distance = cf.Position.Dot(cf.LookVector);
			const progress = math.clamp(distance / FLIGHT.range, 0, 1);
			const drift = math.sin(progress * 9 + offset) * 0.35 * style.ratio;
			const open = math.min(1, distance / 8);
			a.Position = cf.mul(new Vector3((x + drift) * open, 0, open * (x * x / (2 * radius) + 1.6 * style.ratio)));
			const length = math.min((ink ? 15 : 10) * bladeSize - math.abs(x), distance);
			b.Position = cf.mul(new Vector3(x * 1.18 * open, drift, length));
			wake.Width0 = (1 - fade) * (ink ? 0.035 : 1.35) * bladeSize;
		});
	}
	return (cf: CFrame, fade: number) => {
		for (const draw of ribbons) draw(cf, fade);
	};
}

// 每名武將只保留當次施放。後方與側面的刃沿各自的前向展開。
const volleys = new Map<Model, Map<number, CFrame>>();
export function aimBlade(model: Model, index: number, aim: CFrame) {
	volleys.get(model)?.set(index, aim);
}

export function flyingEffect(origin: CFrame, model: Model) {
	const aims = new Map<number, CFrame>();
	volleys.set(model, aims);
	const style = flyingStyle(model.GetAttribute("MutationId"));
	const scale = 1.3 * 1.5 * style.ratio;
	const anchor = new Instance("Part");
	anchor.Name = "FlyingSlash";
	anchor.Anchored = true;
	anchor.CanCollide = anchor.CanQuery = anchor.CanTouch = false;
	anchor.Transparency = 1;
	anchor.CFrame = origin;
	anchor.Parent = game.GetService("Workspace");
	const light = new Instance("PointLight", anchor);
	light.Color = style.light;
	light.Range = 13 * style.ratio;
	const sparks = new Instance("ParticleEmitter", anchor);
	sparks.Texture = "rbxasset://textures/particles/sparkles_main.dds";
	sparks.Color = style.sparks;
	sparks.LightEmission = 1;
	sparks.Rate = 0;
	sparks.LightInfluence = 0;
	sparks.Size = new NumberSequence(0.86 * style.ratio, 0);
	sparks.Lifetime = new NumberRange(0.12, 0.25);
	sparks.Speed = new NumberRange(14 * style.ratio, 32 * style.ratio);
	sparks.SpreadAngle = new Vector2(180, 180);
	sparks.Orientation = Enum.ParticleOrientation.VelocityParallel;
	sparks.Squash = new NumberSequence(-0.75);
	const slots = rolls.map((_, i) => blade(anchor, i, style));
	let prev = 0;
	return {
		step(t: number) {
			light.Brightness = 3 * math.clamp(math.min(t, lastLaunch + 0.16 - t) / FLIGHT.launch, 0, 1);
			for (let i = 0; i < FLIGHT.count; i++) {
				const start = FLIGHT.launch + i * FLIGHT.spacing;
				const age = t - start;
				if (age < 0) break;
				if (prev >= start + FLIGHT.travel + 0.1) continue;
				const aim = aims.get(i);
				if (!aim) continue;
				if (prev < start) sparks.Emit(8);
				const k = i % slots.size();
				const roll = i === k ? rolls[k] : -rolls[k] + (k % 2 ? -0.16 : 0.18);
				const x = offsets[k] * (i === k ? scale : -scale);
				const fade = math.max(0, 1 - math.max(0, age - 0.025) / 0.063, (age - FLIGHT.travel) / 0.1);
				const offset = new CFrame(x, 0, -bladeDistance(age) - (age > FLIGHT.travel ? fade : 0));
				slots[k](origin.ToObjectSpace(aim).mul(offset).mul(CFrame.Angles(0, 0, roll)), fade);
			}
			prev = t;
		},
		destroy() {
			if (volleys.get(model) === aims) volleys.delete(model);
			anchor.Destroy();
		},
	};
}
