import { drawAvatar, makeAvatar } from "./avatars";

const world = game.GetService("Workspace");
const paths = game.GetService("PathfindingService");
const flat = new Vector3(1, 0, 1);
const up = Vector3.yAxis;

export function spawnAdvisor(template: Model, name: string, accent: Color3, start: BasePart) {
	const actor = makeAvatar(template, world, 5.8, template.Name);
	actor.model.Name = "Advisor_" + template.Name;
	const part = actor.model.FindFirstChild("Head");
	const head = part?.IsA("BasePart") ? part : actor.root;
	const sign = new Instance("BillboardGui");
	sign.Adornee = head;
	sign.Parent = game.GetService("Players").LocalPlayer.FindFirstChildOfClass("PlayerGui") ?? head;
	sign.Size = UDim2.fromOffset(174, 30);
	sign.StudsOffsetWorldSpace = new Vector3(0, 2, 0);
	sign.MaxDistance = 58;
	sign.AlwaysOnTop = true;
	const label = new Instance("TextLabel", sign);
	label.Size = UDim2.fromScale(1, 1);
	label.BackgroundColor3 = Color3.fromRGB(19, 26, 39);
	label.BackgroundTransparency = 0.13;
	label.TextColor3 = accent;
	label.Font = Enum.Font.GothamBold;
	label.TextSize = 17;
	label.Text = "軍師  ·  " + name;
	new Instance("UICorner", label);
	const prompt = new Instance("ProximityPrompt", actor.root);
	prompt.ActionText = "聊聊／帶路";
	prompt.ObjectText = name;
	prompt.RequiresLineOfSight = false;
	prompt.MaxActivationDistance = 11;
	prompt.Enabled = false;
	const floor = new RaycastParams();
	floor.FilterType = Enum.RaycastFilterType.Exclude;
	floor.RespectCanCollide = true;
	floor.FilterDescendantsInstances = [actor.model, start.Parent as Model];

	function beside(root: BasePart) {
		const right = (world.CurrentCamera?.CFrame.RightVector ?? root.CFrame.RightVector).mul(flat).Unit;
		return root.Position.mul(flat).add(right.mul(4.1)).add(up.Cross(right).mul(3.6));
	}
	let at = beside(start);
	let facing = start.Position.mul(flat).sub(at).Unit;
	let height = 0;
	let grounded = false;
	let waypoints: PathWaypoint[] = [];
	let pending = false;
	let retry = 0;
	let destination: Vector3 | undefined;
	let alive = true;
	let previous = start;
	let lastPlayer = start.Position;

	// Only plan a short lead. Recalculate when the player leaves the route or changes goals.
	function plan(from: Vector3, goal: Vector3) {
		pending = true;
		retry = os.clock() + 1.8;
		task.spawn(() => {
			const path = paths.CreatePath({ AgentRadius: 2, AgentHeight: 5, AgentCanJump: false, WaypointSpacing: 6 });
			const [ok] = pcall(() => path.ComputeAsync(from, goal.add(up.mul(2))));
			if (alive && destination === goal && ok && path.Status === Enum.PathStatus.Success) {
				waypoints = path.GetWaypoints();
				waypoints.shift();
			}
			path.Destroy();
			pending = false;
		});
	}

	function tick(dt: number, root: BasePart, goal?: Vector3, parked = false) {
		const playerAt = root.Position.mul(flat);
		if (goal !== destination) {
			destination = goal;
			waypoints = [];
			retry = 0;
		}
		if (!parked && (root !== previous || lastPlayer.sub(root.Position).Magnitude > 34 || playerAt.sub(at).Magnitude > 36)) {
			at = beside(root);
			floor.FilterDescendantsInstances = [actor.model, root.Parent as Model];
			waypoints = [];
			retry = 0;
		}
		previous = root;
		lastPlayer = root.Position;
		let aim = at;
		if (goal && !parked) {
			const distance = goal.sub(playerAt).Magnitude;
			if (distance > 12 && !pending && os.clock() >= retry && (waypoints.isEmpty() || waypoints[0].Position.mul(flat).sub(playerAt).Magnitude > 12)) plan(root.Position, goal);
			while (waypoints.size() > 0 && waypoints[0].Position.mul(flat).sub(playerAt).Magnitude < 4) waypoints.shift();
			const point = waypoints.size() > 0 ? waypoints[0].Position.mul(flat) : goal.mul(flat);
			const delta = point.sub(playerAt);
			if (delta.Magnitude > 0.1) {
				const dir = delta.Unit;
				aim = playerAt.add(dir.mul(math.clamp(delta.Magnitude, 3, 7))).add(dir.Cross(up).mul(distance < 10 ? 3.8 : 1.6));
			}
		} else if (!parked && (at.sub(playerAt).Magnitude > 6 || at.sub(playerAt).Magnitude < 2.6)) {
			aim = beside(root);
		}
		const travel = aim.sub(at);
		const moving = travel.Magnitude > 0.65;
		if (moving) at = at.add(travel.Unit.mul(math.min(travel.Magnitude, dt * 21)));
		const look = moving ? travel : playerAt.sub(at);
		if (look.Magnitude > 0.1) facing = facing.Lerp(look.Unit, math.min(1, dt * 12));
		if (!grounded || moving || !parked) {
			const hit = world.Raycast(at.add(up.mul(3)), up.mul(-8), floor);
			height = hit?.Position.Y ?? 0;
			grounded = true;
		}
		drawAvatar(actor, at.add(up.mul(height)), facing.X, facing.Z, "normal", os.clock());
	}
	return { prompt, tick, destroy: () => {
		alive = false;
		sign.Destroy();
		actor.model.Destroy();
	} };
}
