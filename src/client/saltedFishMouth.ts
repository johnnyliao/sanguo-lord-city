type Point = [number, number, number];
export interface MouthData {
	closed: Point[];
	opened: Point[];
	groups: { UpperLip: Point[]; LowerLip: Point[]; MouthInner: Point[] };
}

const world = game.GetService("Workspace");
const active = new Set<(dt: number, camera: Vector3) => void>();
let connection: RBXScriptConnection | undefined;
const ease = (t: number) => 0.5 - 0.5 * math.cos(math.pi * t);

function register(update: (dt: number, camera: Vector3) => void) {
	active.add(update);
	if (!connection) {
		let elapsed = 0;
		connection = game.GetService("RunService").Heartbeat.Connect((dt) => {
			elapsed += dt;
			const camera = world.CurrentCamera;
			if (!camera || elapsed < 1 / 30) return;
			const position = camera.CFrame.Position;
			for (const step of active) step(elapsed, position);
			elapsed = 0;
		});
	}
	return () => {
		active.delete(update);
		if (active.isEmpty()) {
			connection?.Disconnect();
			connection = undefined;
		}
	};
}

// One continuous surface. Shared corner vertices keep the lips sealed at every pose.
const assets = game.GetService("AssetService");
let prototype: MeshPart;
const from = new Array<Vector3>();
const to = new Array<Vector3>();

export function prepareMouth(data: MouthData): void {
	if (prototype) return;
	const mesh = assets.CreateEditableMesh();
	assert(mesh);
	from.clear();
	to.clear();
	for (const [x, y, z] of data.closed) from.push(new Vector3(x, y, z));
	for (const [x, y, z] of data.opened) to.push(new Vector3(x, y, z));
	const ids = to.map((v) => mesh.AddVertex(v));
	const normals = ids.map(() => mesh.AddNormal());
	for (const [name, faces] of pairs(data.groups)) {
		const color = mesh.AddColor(name === "MouthInner" ? Color3.fromRGB(89, 20, 44) : Color3.fromRGB(255, 137, 134), 1);
		for (const [i, j, k] of faces) {
			const face = mesh.AddTriangle(ids[i], ids[j], ids[k]);
			mesh.SetFaceNormals(face, [normals[i], normals[j], normals[k]]);
			mesh.SetFaceColors(face, [color, color, color]);
		}
	}
	prototype = assets.CreateMeshPartAsync(Content.fromObject(mesh));
}

// Fixed-size copies only need vertex motion. A topology-editable mesh per player
// exhausts the client mesh budget after just a few swords.
function copyMouth() {
	const mesh = assets.CreateEditableMeshAsync(prototype.MeshContent, { FixedSize: true });
	if (!mesh) return;
	// Match by position because copied EditableMesh IDs need not be contiguous.
	const ids = new Array<number>();
	for (const id of mesh.GetVertices()) {
		const index = to.indexOf(mesh.GetPosition(id));
		if (index < 0) {
			mesh.Destroy();
			return;
		}
		ids[index] = id;
	}
	const [ok, part] = pcall(() => assets.CreateMeshPartAsync(Content.fromObject(mesh)));
	if (!ok) {
		mesh.Destroy();
		return;
	}
	return { mesh, ids, part };
}

export function animateMouth(avatar: Model, fish: MeshPart, offset: Vector3): void {
	const [ok, result] = pcall(copyMouth);
	const copy = ok ? result : undefined;
	if (!fish.IsDescendantOf(avatar) || !avatar.IsDescendantOf(world)) {
		copy?.part.Destroy();
		copy?.mesh.Destroy();
		return;
	}
	const part = copy?.part ?? prototype.Clone();
	part.Name = "FishMouth";
	part.Massless = true;
	part.CanCollide = false;
	part.CanTouch = part.CanQuery = part.CastShadow = false;
	part.Color = new Color3(1, 1, 1);
	part.CFrame = fish.CFrame.mul(new CFrame(offset));
	const weld = new Instance("Weld");
	weld.C0 = new CFrame(offset);
	weld.Part0 = fish;
	weld.Part1 = part;
	weld.Parent = part;
	part.Parent = fish;

	if (!copy) return;
	const { mesh, ids } = copy;
	const root = avatar.FindFirstChild("HumanoidRootPart");
	const human = avatar.FindFirstChildOfClass("Humanoid");
	let phase = 0;
	let recovery = 1;
	let last = 1;
	const remove = register((dt, camera) => {
		if (part.Position.sub(camera).Magnitude > 40) return;
		const velocity = root?.IsA("BasePart") ? root.AssemblyLinearVelocity : Vector3.zero;
		const running = (human && human.MoveDirection.Magnitude > 0.05) || velocity.X ** 2 + velocity.Z ** 2 > 1;
		phase = (phase + dt / (running ? 0.8 : 1.5)) % 1;
		recovery = fish.GetAttribute("Swinging") === true ? 0 : math.min(1, recovery + dt / 0.28);
		const amount = 1 - ease(recovery) * (1 - ease(phase * 2));
		if (amount === last) return;
		for (let i = 0; i < ids.size(); i++) mesh.SetPosition(ids[i], from[i].Lerp(to[i], amount));
		last = amount;
	});
	const ancestry = part.AncestryChanged.Connect(() => {
		if (!part.IsDescendantOf(avatar) || !avatar.IsDescendantOf(world)) part.Destroy();
	});
	part.Destroying.Once(() => {
		ancestry.Disconnect();
		remove();
		mesh.Destroy();
	});
}
