/** Gale outfit wind building blocks: the hand-made wind textures (tools/make-gale-textures.mjs), colours, emitters and curved wind beams. */

export const STREAK = "rbxassetid://94835306848856";
export const SWIRL = "rbxassetid://138778221989953";
/** Streak sprite with all four edges faded (particles). STREAK tiles along its length and is for beams and trails only. */
export const DASH = "rbxassetid://86007892373513";
export const BLADE = "rbxassetid://129851995980537";
export const FEATHER = "rbxassetid://109413288508826";
export const WISP = "rbxassetid://103433785536737";

/** Mint core to emerald: reads as wind, and stays visible on the green pitch. */
export const WIND_COLOR = new ColorSequence([
	new ColorSequenceKeypoint(0, Color3.fromRGB(225, 255, 238)),
	new ColorSequenceKeypoint(0.5, Color3.fromRGB(120, 245, 180)),
	new ColorSequenceKeypoint(1, Color3.fromRGB(30, 190, 110)),
]);
export const GOLD_COLOR = new ColorSequence(Color3.fromRGB(255, 226, 140), Color3.fromRGB(235, 170, 50));
const FEATHER_COLOR = new ColorSequence(Color3.fromRGB(60, 190, 115), Color3.fromRGB(20, 120, 70));

/** Number sequence from [time, value] pairs. */
export function seq(...keys: [number, number][]): NumberSequence {
	return new NumberSequence(keys.map(([t, v]) => new NumberSequenceKeypoint(t, v)));
}

/** Invisible anchored carrier part that effects ride on. */
export function carrierPart(parent: Instance, name: string): Part {
	const part = new Instance("Part");
	part.Name = name;
	part.Size = new Vector3(0.2, 0.2, 0.2);
	part.Transparency = 1;
	part.Anchored = true;
	part.CanCollide = false;
	part.CanTouch = false;
	part.CanQuery = false;
	part.CastShadow = false;
	part.Massless = true;
	part.Parent = parent;
	return part;
}

export function point(parent: BasePart, cframe = new CFrame()): Attachment {
	const result = new Instance("Attachment");
	result.CFrame = cframe;
	result.Parent = parent;
	return result;
}

/** Wind particle emitter; `rate` 0 = burst only. The caller sets size, lifetime and motion. */
export function windEmitter(parent: Instance, name: string, texture: string, color: ColorSequence, rate: number, emission: number): ParticleEmitter {
	const result = new Instance("ParticleEmitter");
	result.Name = name;
	result.Texture = texture;
	result.Color = color;
	result.LightEmission = emission;
	result.LightInfluence = 0;
	result.Rate = rate;
	result.Rotation = new NumberRange(0, 360);
	result.Parent = parent;
	return result;
}

/** Tumbling emerald feathers drifting up on the wind (`u` = size unit of the avatar). */
export function featherEmitter(parent: Instance, rate: number, u: number): ParticleEmitter {
	const result = windEmitter(parent, "GaleFeather", FEATHER, FEATHER_COLOR, rate, 0.1);
	result.LightInfluence = 0.4;
	result.Brightness = 1.4;
	result.Size = seq([0, 0.1 * u], [0.2, 0.42 * u], [1, 0.22 * u]);
	result.Transparency = seq([0, 1], [0.12, 0.05], [0.7, 0.15], [1, 1]);
	result.Squash = seq([0, 0.2], [0.3, -0.7], [0.6, 0.4], [1, -0.5]);
	result.Lifetime = new NumberRange(1.2, 2);
	result.Speed = new NumberRange(0.6 * u, 1.6 * u);
	result.SpreadAngle = new Vector2(60, 60);
	result.RotSpeed = new NumberRange(-220, 220);
	result.Acceleration = new Vector3(0, 1.1 * u, 0);
	result.Drag = 0.8;
	return result;
}

/** Flat ground ring: a swirl sprite lying on the floor. Returns the emitter (emits toward its attachment's top). */
export function groundSwirl(parent: Attachment, rate: number, size: NumberSequence, seconds: number, spin: number): ParticleEmitter {
	const result = windEmitter(parent, "GaleGroundSwirl", SWIRL, WIND_COLOR, rate, 0.55);
	result.Orientation = Enum.ParticleOrientation.VelocityPerpendicular;
	result.EmissionDirection = Enum.NormalId.Top;
	result.Speed = new NumberRange(0.02, 0.02);
	result.SpreadAngle = Vector2.zero;
	result.Lifetime = new NumberRange(seconds, seconds);
	result.RotSpeed = new NumberRange(spin, spin);
	result.Size = size;
	result.Transparency = seq([0, 1], [0.25, 0.1], [0.6, 0.25], [1, 1]);
	result.LockedToPart = true;
	result.Brightness = 1.6;
	return result;
}

export interface WindArc {
	beam: Beam;
	from: Attachment;
	to: Attachment;
	spanRad: number;
}

/** Curved wind ribbon on `carrier`: an arc of `spanRad` radians round the carrier's Y axis, starting at `start`. */
export function windArc(carrier: BasePart, start: number, spanRad: number, color: ColorSequence): WindArc {
	const from = point(carrier);
	const to = point(carrier);
	const beam = new Instance("Beam");
	beam.Name = "GaleWindArc";
	beam.Attachment0 = from;
	beam.Attachment1 = to;
	beam.Texture = STREAK;
	beam.TextureMode = Enum.TextureMode.Stretch;
	beam.TextureLength = 1;
	beam.TextureSpeed = 0.9;
	beam.Color = color;
	beam.LightEmission = 0.65;
	beam.Brightness = 3;
	beam.LightInfluence = 0;
	beam.FaceCamera = true;
	beam.Segments = 16;
	beam.Transparency = seq([0, 1], [0.35, 0.15], [0.8, 0], [1, 1]);
	beam.Parent = carrier;
	from.SetAttribute("Start", start);
	return { beam, from, to, spanRad };
}

/** Lays the arc on a circle of `radius`, rising `rise` studs from tail to head (a helix), `width` studs wide at its head. */
export function shapeArc(arc: WindArc, radius: number, rise: number, width: number): void {
	const start = arc.from.GetAttribute("Start") as number;
	const at = (a: number, y: number): CFrame => {
		const tangent = new Vector3(-math.sin(a), 0, math.cos(a));
		return CFrame.fromMatrix(new Vector3(math.cos(a) * radius, y, math.sin(a) * radius), tangent, new Vector3(0, 1, 0));
	};
	arc.from.CFrame = at(start, -rise / 2);
	arc.to.CFrame = at(start + arc.spanRad, rise / 2);
	// Cubic Bezier handle length that makes a circular arc.
	const handle = (4 / 3) * math.tan(arc.spanRad / 4) * radius;
	arc.beam.CurveSize0 = handle;
	arc.beam.CurveSize1 = handle;
	arc.beam.Width0 = width * 0.25;
	arc.beam.Width1 = width;
}
