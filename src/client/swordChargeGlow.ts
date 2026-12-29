const cyan = Color3.fromRGB(70, 226, 255);
const gold = Color3.fromRGB(255, 185, 44);

/** A small glint stays on the steel. Each transition sends a pulse towards the tip. */
export function chargeGlow(blade: BasePart, grip: Vector3) {
	const trail = blade.Parent?.FindFirstChild("StrikeTrail", true);
	const tip = trail?.IsA("Trail") ? trail.Attachment1 : undefined;
	if (!tip) return undefined;
	const at = new Instance("Attachment");
	at.Name = "SwordChargeGlow";
	at.Parent = blade;
	const light = new Instance("PointLight");
	light.Range = 5;
	light.Parent = at;
	const spark = new Instance("ParticleEmitter");
	spark.Texture = "rbxasset://textures/particles/sparkles_main.dds";
	spark.Rate = 0;
	spark.LockedToPart = true;
	spark.LightEmission = 0.82;
	spark.LightInfluence = 0;
	spark.Rotation = new NumberRange(0, 90);
	spark.Speed = new NumberRange(0);
	spark.Lifetime = new NumberRange(0.35);
	spark.Parent = at;
	const flare = spark.Clone();
	flare.Speed = new NumberRange(2, 5);
	flare.SpreadAngle = new Vector2(180, 180);
	flare.Size = new NumberSequence(0.48, 0);
	flare.Parent = at;
	let began = 0;
	let stage: boolean | undefined;
	return {
		step(age: number, full: boolean) {
			if (stage !== full) {
				began = age;
				stage = full;
				light.Color = full ? gold : cyan;
				spark.Color = new ColorSequence(Color3.fromRGB(255, 255, 255), light.Color);
				flare.Color = spark.Color;
				spark.Size = new NumberSequence(full ? 2.1 : 1.35, 0);
				spark.Rate = full ? 10 : 6;
				flare.Emit(full ? 12 : 5);
			}
			const t = math.min(1, (age - began) / 0.24);
			at.Position = grip.Lerp(tip.Position, 0.27 + 0.63 * (1 - (1 - t) ** 2));
			light.Brightness = (full ? 1.5 : 0.65) + 0.2 * math.sin(age * 8) + (1 - t);
		},
		stop: () => at.Destroy(),
	};
}
