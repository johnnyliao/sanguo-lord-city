import { carrierPart, FEATHER, point, seq, STREAK, SWIRL, windEmitter } from "./galeWind";

const palettes = [
	["36C795", "FFECC6", "176F61"],
	["4BCBFF", "D8C4FF", "4820AD"],
	["16DFB3", "FFD368", "00536F"],
	["FF6218", "FFD653", "A10A69"],
];
const tau = 2 * math.pi;

/** One local carrier per shot. All filaments rotate in the plane normal to flight. */
export function createFanProjectile(tier: number, origin: Vector3, aim: Vector3, speed: number, range: number): void {
	const colors = palettes[tier - 1];
	if (!colors || range <= 0 || aim.Magnitude < 0.01) return;
	const body = Color3.fromHex(colors[0]);
	const edge = Color3.fromHex(colors[1]);
	const shade = Color3.fromHex(colors[2]);
	const host = carrierPart(game.Workspace, "FanShot" + tier);
	host.Shape = Enum.PartType.Ball;
	host.Material = Enum.Material.Neon;
	host.Color = body;
	host.Transparency = 0.12;
	host.Size = Vector3.one.mul(0.4 + 0.08 * tier);
	const frame = CFrame.lookAt(origin, origin.add(aim));
	host.CFrame = frame;
	const center = point(host);
	const mist = windEmitter(center, "Spiral", SWIRL, new ColorSequence(edge, body), 13, 0.48);
	mist.LockedToPart = true;
	mist.Speed = new NumberRange(0);
	mist.RotSpeed = new NumberRange(360, 480);
	mist.Size = seq([0, 0.5], [1, 1.25 + tier * 0.16]);
	mist.Lifetime = new NumberRange(0.18);
	mist.Transparency = seq([0, 0.28], [1, 1]);
	mist.Emit(1);

	const beams: Beam[] = [];
	const polar = (angle: number, radius: number, z: number) => new Vector3(math.cos(angle) * radius, math.sin(angle) * radius, z);
	// Two control handles bend the ribbon around the core and into its wake.
	function arc(angle: number, span: number, r0: number, r1: number, z0: number, z1: number, width: number, c0: Color3, c1: Color3, silk = false) {
		const a = point(host, new CFrame(polar(angle, r0, z0)));
		const b = point(host, new CFrame(polar(angle + span, r1, z1)));
		a.Axis = polar(angle + math.pi / 2, 1, 0);
		b.Axis = polar(angle + span + math.pi / 2, 1, 0);
		const bend = (4 / 3) * math.tan(span / 4);
		const ray = new Instance("Beam");
		ray.Attachment0 = a;
		ray.Attachment1 = b;
		ray.CurveSize0 = r0 * bend;
		ray.CurveSize1 = r1 * bend;
		ray.Width0 = width;
		ray.Width1 = width * 0.07;
		ray.FaceCamera = true;
		ray.Segments = 12;
		ray.Color = new ColorSequence(c0, c1);
		ray.Transparency = seq([0, 0.08], [0.75, 0.16], [1, 0.8]);
		ray.LightEmission = silk ? 0.55 : 0.23;
		ray.LightInfluence = 0;
		if (silk) {
			ray.Texture = STREAK;
			ray.TextureSpeed = 2;
			ray.Brightness = 1.9;
		}
		ray.Parent = host;
		beams.push(ray);
	}

	if (tier === 1) {
		// A single jade halo with a bright leading knot, distinct from the two open crescent blades.
		for (let i = 0; i < 4; i++) {
			arc(i * tau / 4, tau / 4 + 0.05, 0.67, 0.67, 0, 0, i === 0 ? 0.19 : 0.09, i === 0 ? edge : body, edge);
		}
	} else if (tier === 2) {
		for (const a of [0, math.pi]) {
			arc(a, 1.88, 0.52, 1.36, -0.32, 0.46, 0.45, body, shade);
			arc(a, 1.88, 0.71, 1.4, -0.32, 0.46, 0.095, edge, body);
		}
	} else if (tier === 3) {
		for (let i = 0; i < 6; i++) {
			const a = i * tau / 6;
			arc(a, 1.25, 0.37, 1.36, -0.25, 0.33, 0.36, body, shade);
			arc(a, 1.19, 1.18, 1.24, 0, 0.1, 0.12, edge, body);
		}
	} else {
		for (const side of [-1, 1]) {
			for (let j = 0; j < 5; j++) {
				const angle = (side === 1 ? 0 : math.pi) + side * (0.5 - j * 0.35);
				const reach = 1.84 - j * 0.21;
				arc(angle, side * 0.62, 0.29, reach, -0.24, 0.65 + j * 0.42, 0.43, body, shade);
				arc(angle, side * 0.57, 0.35, reach, -0.29, 0.62 + j * 0.42, 0.14, edge, body);
			}
		}
		const ash = windEmitter(center, "FireFeathers", FEATHER, new ColorSequence(edge, body), 34, 0.35);
		ash.RotSpeed = new NumberRange(-240, 240);
		ash.Lifetime = new NumberRange(0.16, 0.29);
		ash.Size = new NumberSequence(0.47, 0);
		ash.SpreadAngle = new Vector2(180, 180);
		ash.Speed = new NumberRange(4, 9);
		ash.Emit(6);
	}

	for (const a of [0, math.pi]) arc(a, 2.4, 0.36, 0.16, 0, 1.2 + tier * 0.82, 0.25 + tier * 0.09, body, shade, true);
	const trail = new Instance("Trail");
	trail.Attachment0 = point(host, new CFrame(0, 0.29, 0));
	trail.Attachment1 = point(host, new CFrame(0, -0.29, 0));
	trail.FaceCamera = true;
	trail.Texture = STREAK;
	trail.Color = new ColorSequence(body, shade);
	trail.Lifetime = 0.04 + tier * 0.019;
	trail.Transparency = new NumberSequence(0.22, 1);
	trail.LightEmission = 0.4;
	trail.Parent = host;

	const life = speed > 0 ? range / speed : 8;
	const spin = [5, 12, -10, 2.6][tier - 1];
	let age = 0;
	const conn = game.GetService("RunService").RenderStepped.Connect((dt) => {
		age += dt;
		if (!host.Parent || age >= life) {
			conn.Disconnect();
			if (!host.Parent) return;
			host.Transparency = 1;
			for (const ray of beams) ray.Enabled = false;
			for (const p of center.GetChildren()) if (p.IsA("ParticleEmitter")) p.Enabled = false;
			game.GetService("Debris").AddItem(host, 0.32);
			return;
		}
		const roll = tier === 4 ? 0.34 * math.sin(age * spin * 5) : spin * age;
		host.CFrame = frame.mul(new CFrame(0, 0, -speed * age)).mul(CFrame.Angles(0, 0, roll));
	});
}
