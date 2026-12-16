/** Textured lightning helpers: sprite and flipbook ParticleEmitters, and beam pools that re-roll their strip and aim their endpoints. */

/** Rate-driven emitter: its Rate is set to base times the intensity multiplier each frame. */
export interface Rated {
	emitter: ParticleEmitter;
	base: number;
}

export interface BeamSlots {
	/** Shows the first `count` beams; each shown beam re-rolls its strip, curve and endpoints every 0.05 to 0.09 s. */
	update(dt: number, count: number): void;
}

/** One beam of a focus spot: `from` is fixed, `to` is re-aimed by `aim` on every re-roll. */
export interface AimedBeam {
	from: Attachment;
	to: Attachment;
	aim: (target: Attachment) => void;
}

/** More than one segment so CurveSize actually bends the strip (a 1-segment beam is straight). */
const BEAM_SEGMENTS = 4;
/** Sprite fade: solid start, soft tail. */
const SPRITE_FADE = new NumberSequence([
	new NumberSequenceKeypoint(0, 0),
	new NumberSequenceKeypoint(0.5, 0.2),
	new NumberSequenceKeypoint(1, 1),
]);

export function rand(lo: number, hi: number): number {
	return lo + (hi - lo) * math.random();
}

export function grow(from: number, to: number): NumberSequence {
	return new NumberSequence([new NumberSequenceKeypoint(0, from), new NumberSequenceKeypoint(1, to)]);
}

/** Textured particle emitter with additive glow. The caller sets size, lifetime, speed and orientation. */
export function spriteEmitter(parent: Instance, name: string, texture: string, color: ColorSequence, rated: Rated[], base: number): ParticleEmitter {
	const result = new Instance("ParticleEmitter");
	result.Name = name;
	result.Texture = texture;
	result.Color = color;
	result.LightEmission = 1;
	result.LightInfluence = 0;
	result.Brightness = 4;
	result.Transparency = SPRITE_FADE;
	result.Rotation = new NumberRange(0, 360);
	result.Rate = base;
	result.Parent = parent;
	rated.push({ emitter: result, base });
	return result;
}

/** 4x4 flipbook sprite that faces the camera and follows its part. OneShot plays the sheet over each particle's life; Random picks one frame per particle. */
export function flipbookEmitter(parent: Instance, name: string, texture: string, mode: Enum.ParticleFlipbookMode, color: ColorSequence, rated: Rated[], base: number): ParticleEmitter {
	const result = spriteEmitter(parent, name, texture, color, rated, base);
	result.FlipbookLayout = Enum.ParticleFlipbookLayout.Grid4x4;
	result.FlipbookMode = mode;
	result.FlipbookFramerate = new NumberRange(30, 30);
	result.Orientation = Enum.ParticleOrientation.FacingCamera;
	result.LockedToPart = true;
	return result;
}

/** Textured beam between two attachments: stretched strip, camera-facing, additive. Starts disabled. */
export function createBeam(parent: Instance, color: ColorSequence, a: Attachment, b: Attachment): Beam {
	const beam = new Instance("Beam");
	beam.Name = "LightningTexturedBeam";
	beam.Attachment0 = a;
	beam.Attachment1 = b;
	beam.Color = color;
	beam.Transparency = new NumberSequence(0);
	beam.LightEmission = 1;
	beam.LightInfluence = 0;
	beam.TextureMode = Enum.TextureMode.Stretch;
	beam.TextureLength = 1;
	beam.FaceCamera = true;
	beam.Segments = BEAM_SEGMENTS;
	beam.Enabled = false;
	beam.Parent = parent;
	return beam;
}

/** One crackle frame for a beam: random strip, random curve and width, random brightness. */
export function rerollBeam(beam: Beam, textures: string[], width: Vector2, curve: number): void {
	beam.Texture = textures[math.random(0, textures.size() - 1)];
	beam.CurveSize0 = rand(-curve, curve);
	beam.CurveSize1 = rand(-curve, curve);
	beam.Width0 = rand(width.X, width.Y);
	beam.Width1 = rand(width.X, width.Y);
	beam.Brightness = rand(3, 5);
}

/** Beam pool for one focus spot. Each slot keeps its own `from`; on every re-roll its `to` is moved by `aim`. */
export function createAimedBeams(parent: Instance, specs: AimedBeam[], textures: string[], color: ColorSequence, width: Vector2, curve: number): BeamSlots {
	const beams: Beam[] = [];
	const clocks: number[] = [];
	for (const spec of specs) {
		beams.push(createBeam(parent, color, spec.from, spec.to));
		clocks.push(0);
	}
	return {
		update(dt, count) {
			for (let i = 0; i < beams.size(); i++) {
				const beam = beams[i];
				const shown = i < count;
				beam.Enabled = shown;
				if (!shown) continue;
				clocks[i] -= dt;
				if (clocks[i] > 0) continue;
				clocks[i] = rand(0.05, 0.09);
				rerollBeam(beam, textures, width, curve);
				specs[i].aim(specs[i].to);
			}
		},
	};
}
