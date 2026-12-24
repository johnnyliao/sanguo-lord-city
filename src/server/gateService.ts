import { embattled, sieges } from "./garrisonState";
import { cities } from "./npcCities";
// Server: city gate lock (城門上鎖). A lord locks their own gate for lockSecondsFor(city level) seconds (manual lock), and the
// gate is locked once for AUTO_LOCK_SECONDS when the lord gets a plot. A light wall fence goes around the whole plot floor
// (all four sides), so outsiders cannot get in at all. Outsiders standing inside the plot at the moment of the lock are moved
// out in front of the gate. The lord's characters go into a collision group that ignores the walls (one pair of groups per
// plot), so the lord walks through. Forced-open time (FORCED_OPEN_SECONDS) has no wall. The gate sign (on the lintel) counts
// down. The state machine is in shared/gateRules.ts; this service applies it and mirrors it to the plot model attributes
// GateKind / GateUntil (server clock, Workspace:GetServerTimeNow) for the client button.
import { getCityRemotes } from "shared/cityNet";
import { AUTO_LOCK_SECONDS } from "shared/city";
import { GATE_OPEN, lockSecondsFor, selfTestGate, tick, tryLock, unlock, type GateState } from "shared/gateRules";
import { insidePlot, PLOT_COUNT, PLOT_DEPTH, plotCFrame } from "shared/mapLayout";
import { cityLevel, getPlotOf } from "./plotService";
import { ENEMY_GROUP, ESCORT_GROUP, PLAYER_GROUP, TUTORIAL_GHOST_GROUP } from "./collisionGroups";

const Players = game.GetService("Players");
const PhysicsService = game.GetService("PhysicsService");
const Workspace = game.GetService("Workspace");
const remotes = getCityRemotes();

/** Seconds between gate checks (time-outs and countdown text). */
const GATE_TICK = 0.5;
/** Height of the light walls (studs above the plot floor). */
const WALL_HEIGHT = 14;
/** Thickness of the light walls. The front and back walls run past the corners by this much, so the corners close. */
const WALL_THICKNESS = 1;
/** Studs in front of the gate where an outsider found inside the plot is moved to. */
const OUTSIDE_DISTANCE = 8;
/** Studs above the floor for a character standing outside (hip height, same as a standing character). */
const STAND_HEIGHT = 3;
const WALL_COLOR = Color3.fromRGB(120, 200, 255);
const WALL_TRANSPARENCY = 0.74;
const TIMER_SIZE = UDim2.fromOffset(128, 32);
const TIMER_TEXT_COLOR = Color3.fromRGB(255, 255, 255);

/** Per-lord gate record: created on the first lock, removed when the lord leaves. */
interface GateRecord {
	userId: number;
	plot: number;
	state: GateState;
	walls: Model | undefined;
}

/** One wall piece of the fence: its size and its centre offset in the plot floor's local frame. */
interface WallPiece {
	name: string;
	size: Vector3;
	offset: Vector3;
}

/** userId -> gate record (only lords that have touched their gate). */
const gates = new Map<number, GateRecord>();
/** Lords whose plot was seen this session: each gets one automatic lock when the plot is handed out. */
const plotSeen = new Set<number>();

function plotName(index: number): string {
	return `Plot${string.format("%02d", index)}`;
}

function gateGroup(index: number): string {
	return `CityGate${string.format("%02d", index)}`;
}

function lordGroup(index: number): string {
	return `CityLord${string.format("%02d", index)}`;
}

// One gate group and one lord group per plot. The lord group does not collide with its own gate group, and collides
// with everything else as usual. The gate group collides with outsiders (PLAYER_GROUP); the lord group ignores the
// tutorial ghosts. Escorted generals (stealService.ts) pass through every gate group, so a carried general is never stuck
// at a wall the thief walked through. 24 groups + Default, Players, TutorialGhost, Escorted stays under Roblox's 32-group limit.
for (let i = 1; i <= PLOT_COUNT; i++) {
	if (!PhysicsService.IsCollisionGroupRegistered(gateGroup(i))) PhysicsService.RegisterCollisionGroup(gateGroup(i));
	if (!PhysicsService.IsCollisionGroupRegistered(lordGroup(i))) PhysicsService.RegisterCollisionGroup(lordGroup(i));
	PhysicsService.CollisionGroupSetCollidable(gateGroup(i), lordGroup(i), false);
	PhysicsService.CollisionGroupSetCollidable(gateGroup(i), PLAYER_GROUP, true);
	PhysicsService.CollisionGroupSetCollidable(gateGroup(i), ESCORT_GROUP, false);
	PhysicsService.CollisionGroupSetCollidable(lordGroup(i), TUTORIAL_GHOST_GROUP, false);
	PhysicsService.CollisionGroupSetCollidable(lordGroup(i), ENEMY_GROUP, false);
}



function plotModel(index: number): Model | undefined {
	const world = Workspace.FindFirstChild("World");
	return world?.FindFirstChild(plotName(index)) as Model | undefined;
}

/** Gate pivot: the ground centre of the opening, LookVector points out of the plot toward the map centre. */
function gatePivot(index: number): CFrame {
	return plotCFrame(index - 1).mul(new CFrame(0, 0, -PLOT_DEPTH / 2));
}

/**
 * The four light walls around the plot floor (Floor part, found by name in the plot model). The gate side is the front
 * (local -Z). Front and back run past the corners by WALL_THICKNESS on each end; the sides cover the full depth plus the
 * same overhang, so the corners close with no gap. Returns undefined when the plot has no floor.
 */
function buildWalls(index: number, model: Model): Model | undefined {
	const floor = model.FindFirstChild("Floor") as BasePart | undefined;
	if (floor === undefined) return undefined;
	const halfX = floor.Size.X / 2;
	const halfZ = floor.Size.Z / 2;
	const frontBackLength = floor.Size.X + WALL_THICKNESS * 2;
	const sideLength = floor.Size.Z + WALL_THICKNESS * 2;
	const pieces: WallPiece[] = [
		{ name: "WallGate", size: new Vector3(frontBackLength, WALL_HEIGHT, WALL_THICKNESS), offset: new Vector3(0, WALL_HEIGHT / 2, -halfZ - WALL_THICKNESS / 2) },
		{ name: "WallBack", size: new Vector3(frontBackLength, WALL_HEIGHT, WALL_THICKNESS), offset: new Vector3(0, WALL_HEIGHT / 2, halfZ + WALL_THICKNESS / 2) },
		{ name: "WallLeft", size: new Vector3(WALL_THICKNESS, WALL_HEIGHT, sideLength), offset: new Vector3(-halfX - WALL_THICKNESS / 2, WALL_HEIGHT / 2, 0) },
		{ name: "WallRight", size: new Vector3(WALL_THICKNESS, WALL_HEIGHT, sideLength), offset: new Vector3(halfX + WALL_THICKNESS / 2, WALL_HEIGHT / 2, 0) },
	];

	const walls = new Instance("Model");
	walls.Name = "GateLightWalls";
	for (const piece of pieces) {
		const wall = new Instance("Part");
		wall.Name = piece.name;
		wall.Anchored = true;
		wall.CanCollide = true;
		wall.Material = Enum.Material.SmoothPlastic;
		wall.Color = WALL_COLOR;
		wall.Transparency = WALL_TRANSPARENCY;
		wall.Size = piece.size;
		wall.CFrame = floor.CFrame.mul(new CFrame(piece.offset.X, piece.offset.Y, piece.offset.Z));
		wall.CollisionGroup = gateGroup(index);
		wall.Parent = walls;
		for (const y of [-WALL_HEIGHT / 2 + 0.3, WALL_HEIGHT / 2 - 0.3]) {
			const edge = new Instance("Part");
			edge.Name = "Seal";
			edge.Anchored = true;
			edge.CanCollide = edge.CanTouch = edge.CanQuery = false;
			edge.Size = new Vector3(piece.size.X, 0.28, piece.size.Z);
			edge.CFrame = wall.CFrame.mul(new CFrame(0,y,0));
			edge.Material = Enum.Material.Neon;
			edge.Color = Color3.fromRGB(74, 206, 241);
			edge.Parent = wall;
		}
	}
	walls.Parent = model;
	return walls;
}

/**
 * Moves every character (except the lord's) that stands inside the plot floor to a spot OUTSIDE_DISTANCE in front of the
 * gate, facing the gate. Called once when the walls go up, so nobody is left inside a closed plot.
 */
function ejectOutsiders(rec: GateRecord, model: Model): void {
	const floor = model.FindFirstChild("Floor") as BasePart | undefined;
	if (floor === undefined) return;
	const frame = floor.CFrame;
	const halfX = floor.Size.X / 2;
	const halfZ = floor.Size.Z / 2;
	const gate = gatePivot(rec.plot);
	const height = floor.Position.Y + STAND_HEIGHT;
	const outside = gate.Position.add(gate.LookVector.mul(OUTSIDE_DISTANCE));
	const spot = CFrame.lookAt(new Vector3(outside.X, height, outside.Z), new Vector3(gate.Position.X, height, gate.Position.Z));

	for (const player of Players.GetPlayers()) {
		if (player.UserId === rec.userId) continue;
		const character = player.Character;
		const root = character?.FindFirstChild("HumanoidRootPart") as BasePart | undefined;
		if (character === undefined || root === undefined) continue;
		const rel = frame.PointToObjectSpace(root.Position);
		const inside = math.abs(rel.X) < halfX && math.abs(rel.Z) < halfZ && rel.Y < WALL_HEIGHT;
		if (inside) character.PivotTo(spot);
	}
}

/** The countdown sign on the lintel. Created once per plot; found again on later calls. */
function gateTimer(index: number): BillboardGui | undefined {
	const lintel = plotModel(index)?.FindFirstChild("Gate")?.FindFirstChild("Lintel") as BasePart | undefined;
	if (lintel === undefined) return undefined;
	const existing = lintel.FindFirstChild("GateTimer") as BillboardGui | undefined;
	if (existing !== undefined) return existing;

	const timer = new Instance("BillboardGui");
	timer.Name = "GateTimer";
	timer.Size = TIMER_SIZE;
	timer.MaxDistance = 100;
	timer.AlwaysOnTop = true;
	timer.Enabled = false;
	timer.Adornee = lintel;
	timer.Parent = lintel;

	const label = new Instance("TextLabel");
	label.Name = "Text";
	label.Size = new UDim2(1, 0, 1, 0);
	label.BackgroundColor3 = Color3.fromRGB(20, 20, 30);
	label.BackgroundTransparency = 0.3;
	label.TextScaled = true;
	label.Font = Enum.Font.GothamBold;
	label.TextColor3 = TIMER_TEXT_COLOR;
	label.TextStrokeTransparency = 0;
	label.Parent = timer;
	return timer;
}

function updateTimer(index: number, state: GateState, now: number): void {
	const timer = gateTimer(index);
	if (timer === undefined) return;
	if (state.kind === "open") {
		timer.Enabled = false;
		return;
	}
	const label = timer.FindFirstChild("Text") as TextLabel;
	const left = math.max(0, math.ceil(state.until - now));
	label.Text = state.kind === "locked" ? `上鎖 ${left}` : `開門 ${left}`;
	timer.Enabled = true;
}

/** Puts every part of the lord's character into `group` (roblox characters respawn, so this runs on every tick). */
function setCharacterGroup(userId: number, group: string): void {
	const player = Players.GetPlayerByUserId(userId) as Player | undefined;
	const character = player?.Character;
	if (character === undefined) return;
	for (const d of character.GetDescendants()) {
		if (d.IsA("BasePart") && d.CollisionGroup !== group) d.CollisionGroup = group;
	}
}

/** Applies a state change to the plot: walls, lord's collision group, plot attributes, sign. */
function applyState(rec: GateRecord, now: number): void {
	const model = plotModel(rec.plot);
	const locked = rec.state.kind === "locked";
	if (locked && rec.walls === undefined && model !== undefined) {
		rec.walls = buildWalls(rec.plot, model);
		if (rec.walls !== undefined) ejectOutsiders(rec, model);
	}
	if (!locked && rec.walls !== undefined) {
		rec.walls.Destroy();
		rec.walls = undefined;
	}
	setCharacterGroup(rec.userId, locked ? lordGroup(rec.plot) : PLAYER_GROUP);
	if (model !== undefined) {
		model.SetAttribute("GateKind", rec.state.kind);
		model.SetAttribute("GateUntil", rec.state.kind === "open" ? undefined : rec.state.until);
	}
	updateTimer(rec.plot, rec.state, now);
}

/** Drops the lord's gate record: walls gone, character back to Players, plot shows open. */
function release(userId: number): void {
	const rec = gates.get(userId);
	if (rec === undefined) return;
	gates.delete(userId);
	if (rec.walls !== undefined) rec.walls.Destroy();
	setCharacterGroup(userId, PLAYER_GROUP);
	const model = plotModel(rec.plot);
	if (model !== undefined) {
		model.SetAttribute("GateKind", "open");
		model.SetAttribute("GateUntil", undefined);
	}
	updateTimer(rec.plot, GATE_OPEN, 0);
}

/** The lord's record, created on demand. undefined when the player has no plot (only lords may touch their gate). */
function recordOf(userId: number): GateRecord | undefined {
	const plot = getPlotOf(userId);
	if (plot === undefined) return undefined;
	let rec = gates.get(userId);
	if (rec === undefined) {
		rec = { userId, plot, state: GATE_OPEN, walls: undefined };
		gates.set(userId, rec);
	}
	return rec;
}

function step(): void {
	const now = Workspace.GetServerTimeNow();
	// Clear the previous gate before the incoming lord gets their auto-lock.
	const stale: number[] = [];
	for (const [id, rec] of gates) {
		if (getPlotOf(id) !== rec.plot || cities.get(id)?.tier === 1) stale.push(id);
	}
	for (const id of stale) release(id);
	for (const player of Players.GetPlayers()) {
		if (plotSeen.has(player.UserId)) continue;
		const rec = recordOf(player.UserId);
		if (rec === undefined) continue;
		plotSeen.add(player.UserId);
		const locked = tryLock(rec.state, now, AUTO_LOCK_SECONDS);
		rec.state = locked.state;
		applyState(rec, now);
	}
	for (const [id, npc] of cities) {
		// A city under siege stays open until the siege is over.
		if (npc.tier === 1 || sieges.has(id)) continue;
		const rec = recordOf(id);
		if (!rec || rec.state.kind !== "open") continue;
		const result = tryLock(rec.state, now, npc.tier === 2 ? 12 : 30);
		rec.state = result.state;
		applyState(rec, now);
	}
	for (const [userId, rec] of gates) {
		const advanced = tick(rec.state, now);
		if (advanced !== rec.state) {
			rec.state = advanced;
			applyState(rec, now);
		} else if (rec.state.kind === "locked") {
			setCharacterGroup(userId, lordGroup(rec.plot));
		}
		updateTimer(rec.plot, rec.state, now);
	}
}

/** A thief leading one of this lord's generals is still inside: locking would move the thief outside and help the escape. */
function thiefInside(rec: GateRecord): boolean {
	for (const general of Workspace.FindFirstChild("StealGenerals")?.GetChildren() ?? []) {
		const holder = general.GetAttribute("EscortHolderUserId");
		if (general.GetAttribute("OwnerUserId") !== rec.userId || !typeIs(holder, "number") || holder === rec.userId) continue;
		const root = (Players.GetPlayerByUserId(holder) as Player | undefined)?.Character?.PrimaryPart;
		if (root && insidePlot(rec.plot, root.Position)) return true;
	}
	return false;
}

remotes.LockGate.OnServerEvent.Connect((player) => {
	const rec = recordOf(player.UserId);
	if (rec === undefined) return;
	if (embattled(player.UserId)) {
		remotes.StealAlert.FireClient(player, "info", "交戰中不能鎖門，先打退入侵者", "-");
		return;
	}
	if (thiefInside(rec)) {
		remotes.StealAlert.FireClient(player, "info", "小偷還在城裡，先救回武將才能鎖門", "-");
		return;
	}
	const now = Workspace.GetServerTimeNow();
	const result = tryLock(rec.state, now, lockSecondsFor(cityLevel(player.UserId)));
	if (!result.ok) return;
	rec.state = result.state;
	applyState(rec, now);
});

remotes.UnlockGate.OnServerEvent.Connect((player) => {
	const rec = recordOf(player.UserId);
	if (rec === undefined) return;
	const now = Workspace.GetServerTimeNow();
	const result = unlock(rec.state, now);
	if (!result.ok) return;
	rec.state = result.state;
	applyState(rec, now);
});

Players.PlayerRemoving.Connect((player) => {
	release(player.UserId);
	plotSeen.delete(player.UserId);
});

task.spawn(() => {
	while (true) {
		task.wait(GATE_TICK);
		step();
	}
});

const gateFails = selfTestGate();
print(`[gate] self-test ${gateFails.size() === 0 ? "passed" : "FAILED: " + gateFails.join(", ")}`);
