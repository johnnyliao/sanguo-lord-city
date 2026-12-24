// 玩家死亡演出（伺服器）：
// 1. 每個玩家角色出生時把 Humanoid.BreakJointsOnDeath 關掉，死亡時四肢不會散架。
// 2. Humanoid.Died 時把角色固定住，從站姿平滑往後倒平躺在地上（只轉整個模型，不動關節，R15／R6、Motor6D／AnimationConstraint 都適用），
//    不會掉進虛空；角色重生時舊角色會被移除，倒地迴圈自己結束。
// 只多接一個 Died 監聽，不改 Humanoid 的死亡流程，所以 dungeon.server.ts 的死亡次數照常計算。
const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");

/** 從站姿倒到平躺的秒數。 */
const FALL_SECONDS = 0.6;
/** 往後倒之前先微微下沉（像膝蓋一軟）佔整個過程的比例。 */
const KNEEL_SHARE = 0.25;
/** 平躺時 HumanoidRootPart 中心離地面的大約高度。 */
const LIE_CLEARANCE = 1.1;
/** 往後找地面的最遠距離；找不到（例如掉進虛空）就不固定、不移動。 */
const GROUND_RAY = 60;

interface Collapse {
	character: Model;
	root: BasePart;
	start: CFrame;
	finish: CFrame;
	startedAt: number;
	conn?: RBXScriptConnection;
}

const collapsing = new Map<Model, Collapse>();

function smooth(t: number): number {
	return t * t * (3 - 2 * t);
}

function stepCollapse(c: Collapse): void {
	if (c.character.Parent === undefined || c.root.Parent === undefined) {
		c.conn?.Disconnect();
		collapsing.delete(c.character);
		return;
	}
	const t = math.clamp((os.clock() - c.startedAt) / FALL_SECONDS, 0, 1);
	let pose: CFrame;
	if (t < KNEEL_SHARE) {
		// 先往下沉一點點，看起來像腿軟。
		pose = c.start.mul(new CFrame(0, -0.35 * smooth(t / KNEEL_SHARE), 0));
	} else {
		const from = c.start.mul(new CFrame(0, -0.35, 0));
		pose = from.Lerp(c.finish, smooth((t - KNEEL_SHARE) / (1 - KNEEL_SHARE)));
	}
	c.character.PivotTo(pose);
	if (t >= 1) {
		c.conn?.Disconnect();
		collapsing.delete(c.character);
	}
}

function collapse(character: Model, hum: Humanoid): void {
	if (collapsing.has(character)) return;
	const root = character.FindFirstChild("HumanoidRootPart");
	if (root === undefined || !root.IsA("BasePart")) return;

	const params = new RaycastParams();
	params.FilterType = Enum.RaycastFilterType.Exclude;
	params.FilterDescendantsInstances = [character];
	params.RespectCanCollide = true;
	const hit = Workspace.Raycast(root.Position, new Vector3(0, -GROUND_RAY, 0), params);
	// 找不到地面：不固定，讓它照原本物理掉落，也不會卡在半空。
	if (hit === undefined) return;

	hum.AutoRotate = false;
	hum.PlatformStand = true;
	root.AssemblyLinearVelocity = Vector3.zero;
	root.AssemblyAngularVelocity = Vector3.zero;
	// 坐在椅子上死亡時先解除，免得 SeatWeld 把姿勢拉住。
	hum.Sit = false;

	const start = character.GetPivot();
	const look = root.CFrame.LookVector;
	const flat = new Vector3(look.X, 0, look.Z);
	const forward = flat.Magnitude > 0.05 ? flat.Unit : new Vector3(0, 0, -1);
	// 往後倒：頭朝 -forward，臉朝上（LookVector 朝上）。
	const lieAt = new Vector3(
		root.Position.X - forward.X * 0.8,
		hit.Position.Y + LIE_CLEARANCE,
		root.Position.Z - forward.Z * 0.8,
	);
	const finish = CFrame.lookAt(lieAt, lieAt.add(Vector3.yAxis), forward.mul(-1));

	root.Anchored = true;
	const c: Collapse = { character, root, start, finish, startedAt: os.clock() };
	collapsing.set(character, c);
	c.conn = RunService.Heartbeat.Connect(() => stepCollapse(c));
}

function bindCharacter(character: Model): void {
	task.spawn(() => {
		const hum = character.WaitForChild("Humanoid", 10);
		if (hum === undefined || !hum.IsA("Humanoid")) return;
		hum.BreakJointsOnDeath = false;
		hum.Died.Connect(() => collapse(character, hum));
	});
}

function bindPlayer(player: Player): void {
	player.CharacterAdded.Connect(bindCharacter);
	if (player.Character !== undefined) bindCharacter(player.Character);
}

Players.PlayerAdded.Connect(bindPlayer);
for (const player of Players.GetPlayers()) bindPlayer(player);
