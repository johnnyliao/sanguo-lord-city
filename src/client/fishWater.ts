const RunService = game.GetService("RunService");

export const WATER = Color3.fromRGB(20, 170, 255);
export const FOAM = Color3.fromRGB(195, 249, 255);
export const DEEP = Color3.fromRGB(5, 92, 212);

const random = new Random();
const pick = (lo: number, hi: number) => random.NextNumber(lo, hi);
interface Drop {
	part: Part;
	start: Vector3;
	velocity: Vector3;
	width: number;
	life: number;
	age: number;
	tangent?: Vector3;
}
const active: Drop[] = [];
const spare: Part[] = [];
let render: RBXScriptConnection | undefined;

function animate(dt: number): void {
	for (let i = active.size() - 1; i >= 0; i--) {
		const drop = active[i];
		const { part, start, velocity, width, life, tangent } = drop;
		drop.age += dt;
		const t = drop.age;
		const u = t / life;
		if (u >= 1) {
			part.Parent = undefined;
			spare.push(part);
			active[i] = active[active.size() - 1];
			active.pop();
			continue;
		}
		const gravity = Vector3.yAxis.mul(34 * t);
		const pos = start.add(velocity.sub(gravity).mul(t));
		const facing = tangent ?? velocity.sub(gravity.mul(2));
		const size = width * (1 - u * u);
		part.Size = new Vector3(size, size, tangent ? tangent.Magnitude * (1 - u * u) : size * (1 + facing.Magnitude * 0.12));
		part.CFrame = CFrame.lookAt(pos, pos.add(facing));
		part.Transparency = (tangent ? 0.35 : 0.06) + 0.6 * u * u;
		if (!part.Parent) part.Parent = game.Workspace;
	}
	if (active.isEmpty()) {
		render?.Disconnect();
		render = undefined;
	}
}

function spray(start: Vector3, velocity: Vector3, width: number, life: number, color: Color3, tangent?: Vector3): void {
	if (active.size() >= 160) return;
	let part = spare.pop();
	if (!part) {
		part = new Instance("Part");
		part.Name = "FishSplash";
		const mesh = new Instance("SpecialMesh");
		mesh.MeshType = Enum.MeshType.Sphere;
		mesh.Parent = part;
		part.Material = Enum.Material.Neon;
		part.Anchored = true;
		part.CanCollide = false;
		part.CanTouch = false;
		part.CanQuery = false;
		part.CastShadow = false;
	}
	part.Color = color;
	active.push({ part, start, velocity, width, life, age: 0, tangent });
	if (!render) render = RunService.RenderStepped.Connect(animate);
}

export function splash(at: Vector3, out: Vector3, scale: number): void {
	for (let i = 0; i < 3; i++) {
		const v = out.mul(pick(3, 8)).add(new Vector3(pick(-3, 3), pick(4, 10), pick(-3, 3)));
		spray(at, v.mul(math.sqrt(scale)), pick(0.09, 0.24) * scale, pick(0.22, 0.38), i === 1 ? WATER : FOAM);
	}
}

// Follow the fitted strike ellipse, including its tilt and camera clearance.
export function breakWave(origin: Vector3, f: Vector3, d: Vector3, from: number, to: number, heavy: boolean, low: boolean): void {
	const count = low ? 8 : 13;
	const scale = heavy ? 1.65 : 1;
	for (let i = 0; i < count; i++) {
		const angle = from + (to - from) * (i + 0.5) / count;
		const radial = f.mul(math.cos(angle)).add(d.mul(math.sin(angle)));
		if (radial.Magnitude < 0.1) continue;
		const out = radial.Unit;
		const tangent = d.mul(math.cos(angle)).sub(f.mul(math.sin(angle))).mul((to - from) / count);
		const base = origin.add(radial.mul(pick(0.86, 0.94)));
		const rise = pick(4, 9) * scale;
		const v = out.mul(10).add(Vector3.yAxis.mul(rise));
		spray(base, v, pick(0.75, 1.55) * scale, 0.29, WATER, tangent.mul(1.9));
		const lip = base.add(Vector3.yAxis.mul(0.55 * scale)).add(out.mul(0.55));
		spray(lip, v, pick(0.22, 0.65) * scale, 0.33, FOAM, tangent.mul(pick(0.95, 1.8)));
		splash(lip, out, 1.85 * scale);
	}
}
