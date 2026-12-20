/** Static RGBA layers shared by every demon. Only the GUI transforms animate. */
interface EyeImages {
	iris: Content;
	pupil: Content;
}
let cached: EyeImages | undefined;
let attempted = false;

const clamp01 = (x: number) => math.clamp(x, 0, 1);
const byte = (x: number) => math.floor(math.clamp(x + 0.5, 0, 255));

function drawIris(n: number): buffer {
	const pixels = buffer.create(n * n * 4);
	// Irregular sectors, with an asymmetric dark tooth, a smaller secondary
	// cut and a cluster of lavender fibres. Sample only the tables per pixel.
	const teeth = new Array<number>();
	const cuts = new Array<number>();
	const fibres = new Array<number>();
	const rng = new Random(75119);
	for (let i = 0; i < 40; i++) {
		const width = rng.NextInteger(18, 70);
		const tip = rng.NextNumber(0.29, 0.85);
		const centre = rng.NextNumber(0.24, 0.72);
		const base = rng.NextNumber(0.42, 0.99);
		const second = centre < 0.5 ? 0.83 : 0.17;
		const depth = rng.NextNumber(0.33, 0.75);
		const gain = rng.NextNumber(0.12, 1);
		const phase = rng.NextNumber(0, 6.28);
		const freq = rng.NextNumber(8, 27);
		for (let j = 0; j < width; j++) {
			const u = (j + 0.5) / width;
			const slope = math.abs(u - centre) / (u < centre ? centre : 1 - centre);
			teeth.push(tip + slope * (0.96 - tip) / base);
			cuts.push(depth + math.abs(u - second) * 2.6);
			const stripe = math.sin(phase + freq * u);
			fibres.push(clamp01(gain * (0.79 + 0.44 * stripe + 0.21 * math.sin(2.7 * freq * u)) + rng.NextNumber(-0.085, 0.085)));
		}
	}
	const samples = teeth.size();
	for (let row = 0; row < n; row++) {
		const y = (2 * row + 1) / n - 1;
		for (let col = 0; col < n; col++) {
			const x = (2 * col + 1) / n - 1;
			const rr = x * x + y * y;
			if (rr > 1.01) continue;
			const r = math.sqrt(rr);
			const angle = (math.atan2(y, x) / (2 * math.pi) + 0.5) * samples;
			const k = math.floor(angle + rr * 9) % samples;
			const fine = math.floor(angle + samples - r * 14) % samples;
			const core = 1 / (1 + 86 * rr * rr);
			const rim = clamp01((0.945 - r) * 4.3);
			const shadow = clamp01((r - teeth[k]) * 30 + 0.5);
			const cut = clamp01((r - cuts[fine]) * 18 + 0.5);
			const light = rim * (1 - shadow * 0.92) * (1 - cut * 0.5);
			const silk = (fibres[k] * 0.76 + fibres[fine] * 0.24) * (1 - core);
			const arc = (r - 0.676) * 15;
			const offset = (x + y + 0.03) * 2.9;
			const shine = x > 0 && y < 0 ? 1 / (1 + arc * arc + offset ** 4) : 0;
			const a = byte(255 * clamp01((1 - r) * n * 0.5 + 0.5));
			const redByte = byte(12 + light * (73 + 155 * core + 113 * silk) + 111 * shine);
			const greenByte = byte(3 + light * (14 + 14 * core + 99 * silk) + 122 * shine);
			const blueByte = byte(23 + light * (131 + 91 * core + 119 * silk) + 119 * shine);
			buffer.writeu32(pixels, 4 * (row * n + col), redByte + greenByte * 256 + blueByte * 65536 + a * 16777216);
		}
	}
	return pixels;
}

function drawPupil(n: number): buffer {
	const pixels = buffer.create(n * n * 4);
	for (let row = 0; row < n; row++) {
		const y = ((row + 0.5) / n - 0.5) / 0.375;
		if (math.abs(y) >= 1) continue;
		// Parabolic sides meet in sharp points, with a one-pixel antialiased edge.
		const half = 0.1025 * n * (1 - y * y);
		for (let col = 0; col < n; col++) {
			const coverage = clamp01(half - math.abs(col + 0.5 - n / 2) + 0.5);
			buffer.writeu8(pixels, 4 * (row * n + col) + 3, byte(255 * coverage));
		}
	}
	return pixels;
}

export function eyeImages(): EyeImages | undefined {
	if (attempted) return cached;
	attempted = true;
	const owned = new Array<EditableImage>();
	const [ok, result] = pcall(() => {
		const service = game.GetService("AssetService");
		const make = (n: number, paint: (n: number) => buffer): Content => {
			const size = new Vector2(n, n);
			const image = service.CreateEditableImage({ Size: size });
			if (!image) error("EditableImage unavailable");
			owned.push(image);
			image.WritePixelsBuffer(Vector2.zero, size, paint(n));
			return Content.fromObject(image);
		};
		return { iris: make(224, drawIris), pupil: make(128, drawPupil) };
	});
	if (ok) cached = result;
	else for (const image of owned) image.Destroy();
	return cached;
}
