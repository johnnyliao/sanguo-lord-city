import { IMPORT_TURN, skinPart } from "./weaponSkinParts";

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

// Bounds centres of the five uploaded poses, closed to open, about the bounds centre of the body.
const POSES = [
	new Vector3(-0.210811, 2.459459, 0),
	new Vector3(-0.221892, 2.463514, 0),
	new Vector3(-0.235676, 2.467568, 0),
	new Vector3(-0.248108, 2.471622, 0),
	new Vector3(-0.260541, 2.475676, 0),
];

export function animateMouth(avatar: Model, fish: MeshPart): void {
	const poses = new Array<MeshPart>();
	for (let i = 0; i < POSES.size(); i++) {
		const part = skinPart("FishMouth" + i);
		if (!part) {
			poses.forEach((p) => p.Destroy());
			return;
		}
		part.Massless = true;
		part.Anchored = part.CanCollide = part.CanTouch = part.CanQuery = part.CastShadow = false;
		part.Transparency = i === POSES.size() - 1 ? 0 : 1;
		// The body itself is turned, so the offset is taken in the authored axes.
		const place = IMPORT_TURN.Inverse().mul(new CFrame(POSES[i])).mul(IMPORT_TURN);
		part.CFrame = fish.CFrame.mul(place);
		const weld = new Instance("Weld");
		weld.C0 = place;
		weld.Part0 = fish;
		weld.Part1 = part;
		weld.Parent = part;
		poses.push(part);
	}
	poses.forEach((p) => (p.Parent = fish));

	const root = avatar.FindFirstChild("HumanoidRootPart");
	const human = avatar.FindFirstChildOfClass("Humanoid");
	let phase = 0;
	let recovery = 1;
	let shown = POSES.size() - 1;
	const remove = register((dt, camera) => {
		if (fish.Position.sub(camera).Magnitude > 40) return;
		const velocity = root?.IsA("BasePart") ? root.AssemblyLinearVelocity : Vector3.zero;
		const running = (human && human.MoveDirection.Magnitude > 0.05) || velocity.X ** 2 + velocity.Z ** 2 > 1;
		phase = (phase + dt / (running ? 0.8 : 1.5)) % 1;
		recovery = fish.GetAttribute("Swinging") === true ? 0 : math.min(1, recovery + dt / 0.28);
		const amount = 1 - ease(recovery) * (1 - ease(phase * 2));
		const pose = math.round(amount * (POSES.size() - 1));
		if (pose === shown) return;
		poses[shown].Transparency = 1;
		poses[pose].Transparency = 0;
		shown = pose;
	});
	fish.Destroying.Once(remove);
}
