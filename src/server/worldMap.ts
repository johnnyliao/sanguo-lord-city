import { dressCity } from "./cityArt";
// Gameplay geometry stays separate from non-interactive scenery.
// Bandit camps keep CAMP_BANDITS living 黃巾賊 and CAMP_ELITES 黃巾精英賊 each; a dead one is replaced CAMP_RESPAWN_SECONDS later.
import {
	bossCampPosition,
	BOSS_FENCE_RADIUS,
	campPositions,
	CAMP_BANDITS,
	CAMP_ELITES,
	CAMP_RESPAWN_SECONDS,
	CAMP_RING_RADIUS,
	GATE_HEIGHT,
	GATE_WIDTH,
	GROUND_Y,
	LANDMARK_RADIUS,
	MAP_RADIUS,
	MARKET_RADIUS,
	PLOT_COUNT,
	PLOT_DEPTH,
	PLOT_RING_RADIUS,
	PLOT_WIDTH,
	plotCFrame,
	polarAt,
	radialDir,
	ROAD_WIDTH,
	routeSeconds,
	SPAWN_POSITION,
	TOWER_HEIGHT,
	WILD_INNER,
	WILD_OUTER,
	WILD_ZONES,
	ARENA_RADIUS,
	zoneCenterDeg,
	type ZoneId,
} from "shared/mapLayout";
import { spawnBandit, type EnemyKind } from "./enemies";
import { CITY_PROPS_GROUP } from "./collisionGroups";
import { buildPlotWalls } from "./plotWalls";

const Workspace = game.GetService("Workspace");

const COLOR = {
	grass: Color3.fromRGB(112, 163, 94),
	grassDark: Color3.fromRGB(102, 138, 79),
	stone: Color3.fromRGB(178, 172, 160),
	stoneDark: Color3.fromRGB(112, 106, 98),
	dirt: Color3.fromRGB(214, 196, 158),
	road: Color3.fromRGB(196, 190, 176),
	wood: Color3.fromRGB(120, 84, 52),
	gate: Color3.fromRGB(172, 52, 37),
	flag: Color3.fromRGB(150, 150, 150),
	stand: Color3.fromRGB(57, 81, 94),
	zone: Color3.fromRGB(150, 220, 200),
	gold: Color3.fromRGB(220, 180, 60),
	red: Color3.fromRGB(170, 60, 50),
	roof: Color3.fromRGB(90, 70, 60),
	board: Color3.fromRGB(96, 74, 52),
	tent: Color3.fromRGB(190, 170, 120),
	fire: Color3.fromRGB(255, 130, 40),
	fence: Color3.fromRGB(120, 96, 70),
	pink: Color3.fromRGB(240, 160, 200),
	water: Color3.fromRGB(45, 155, 172),
	cliff: Color3.fromRGB(170, 70, 50),
};

function makePart(parent: Instance, name: string, size: Vector3, cf: CFrame, color: Color3): Part {
	const part = new Instance("Part");
	part.Name = name;
	part.Anchored = true;
	part.Size = size;
	part.CFrame = cf;
	part.Color = color;
	if (color === COLOR.grass || color === COLOR.grassDark) part.Material = Enum.Material.Grass;
	else if (color === COLOR.stoneDark || color === COLOR.road) part.Material = Enum.Material.Cobblestone;
	else if (color === COLOR.dirt) part.Material = Enum.Material.Sandstone;
	else if (color === COLOR.stone) part.Material = Enum.Material.Pavement;
	else if (color === COLOR.gate || color === COLOR.wood || color === COLOR.board) part.Material = Enum.Material.Wood;
	else if (color === COLOR.water) part.Material = Enum.Material.Glass;
	else if (color === COLOR.tent || color === COLOR.flag) part.Material = Enum.Material.Fabric;
	part.TopSurface = Enum.SurfaceType.Smooth;
	part.BottomSurface = Enum.SurfaceType.Smooth;
	part.Parent = parent;
	return part;
}

/** Flat round disc with its top face at topY, centred on (x, z). */
function disc(parent: Instance, name: string, x: number, z: number, radius: number, topY: number, thickness: number, color: Color3): Part {
	const cf = new CFrame(x, topY - thickness / 2, z).mul(CFrame.Angles(0, 0, math.pi / 2));
	const part = makePart(parent, name, new Vector3(thickness, radius * 2, radius * 2), cf, color);
	part.Shape = Enum.PartType.Cylinder;
	return part;
}

/** Vertical cylinder (trunk, pole) standing on y = baseY at (x, z). */
function column(parent: Instance, name: string, x: number, z: number, baseY: number, height: number, diameter: number, color: Color3): Part {
	const cf = new CFrame(x, baseY + height / 2, z).mul(CFrame.Angles(0, 0, math.pi / 2));
	const part = makePart(parent, name, new Vector3(height, diameter, diameter), cf, color);
	part.Shape = Enum.PartType.Cylinder;
	return part;
}

/** Door frame: two posts and a lintel. cf is at the ground centre of the opening; the opening faces cf's LookVector side. */
function gateFrame(parent: Instance, name: string, cf: CFrame, width: number, height: number, color: Color3): Model {
	const model = new Instance("Model");
	model.Name = name;
	model.Parent = parent;
	const post = 3;
	const x = width / 2 + post / 2;
	makePart(model, "PostL", new Vector3(post, height, post), cf.mul(new CFrame(-x, height / 2, 0)), color);
	makePart(model, "PostR", new Vector3(post, height, post), cf.mul(new CFrame(x, height / 2, 0)), color);
	makePart(model, "Lintel", new Vector3(width + post * 2, post, post), cf.mul(new CFrame(0, height - post / 2, 0)), color);
	return model;
}

function label(adornee: BasePart, labelText: string, width: number, offsetY: number): void {
	const tag = new Instance("BillboardGui");
	tag.AddTag("PlaceLabel");
	tag.Size = new UDim2(0, width, 0, 36);
	tag.StudsOffset = new Vector3(0, offsetY, 0);
	tag.MaxDistance = 165;
	tag.AlwaysOnTop = true;
	tag.Adornee = adornee;
	tag.Parent = adornee;
	const text = new Instance("TextLabel");
	text.Size = new UDim2(1, 0, 1, 0);
	text.BackgroundTransparency = 1;
	text.Text = labelText;
	text.TextScaled = true;
	text.Font = Enum.Font.GothamBold;
	text.TextColor3 = Color3.fromRGB(255, 226, 150);
	text.TextStrokeTransparency = 0.3;
	text.Parent = tag;
}

// ---------- market and spawn ----------

function buildMarket(world: Folder): void {
	disc(world, "Market", 0, 0, MARKET_RADIUS, GROUND_Y + 0.4, 0.8, COLOR.stone);

	const tower = new Instance("Model");
	tower.Name = "TongqueTower";
	tower.Parent = world;
	const top0 = GROUND_Y + 0.4;
	makePart(tower, "Platform", new Vector3(40, 8, 40), new CFrame(0, top0 + 4, 0), COLOR.stoneDark);
	makePart(tower, "Body", new Vector3(24, TOWER_HEIGHT - 8 - 4, 24), new CFrame(0, top0 + 8 + (TOWER_HEIGHT - 12) / 2, 0), COLOR.stone);
	const roof = makePart(tower, "Roof", new Vector3(30, 4, 30), new CFrame(0, top0 + TOWER_HEIGHT - 2, 0), COLOR.roof);
	label(roof, "銅雀台", 155, 24);

	const boards: [string, Vector3][] = [
		["LeaderboardBoard", new Vector3(-26, 4, 24)],
		["AnnounceBoard", new Vector3(26, 4, 24)],
	];
	for (const [name, pos] of boards) {
		makePart(world, name, new Vector3(12, 7, 0.6), CFrame.lookAt(pos, new Vector3(0, pos.Y, SPAWN_POSITION.Z)), COLOR.board);
	}

	const arenaPos = new Vector3(0, GROUND_Y, -ARENA_RADIUS);
	gateFrame(world, "ArenaEntrance", CFrame.lookAt(arenaPos, new Vector3(0, GROUND_Y, 0)), GATE_WIDTH, GATE_HEIGHT, COLOR.gate);
}

function placeSpawn(): void {
	let spawn = Workspace.FindFirstChildOfClass("SpawnLocation");
	if (spawn === undefined) {
		spawn = new Instance("SpawnLocation");
		spawn.Name = "SpawnLocation";
		spawn.Size = new Vector3(12, 1, 12);
		spawn.Anchored = true;
		spawn.Neutral = true;
		spawn.Parent = Workspace;
	}
	spawn.Position = SPAWN_POSITION;
	spawn.Transparency = 1;
	for (const child of spawn.GetChildren()) if (child.IsA("Decal")) child.Transparency = 1;
}

// ---------- city plots and roads ----------

function buildPlot(world: Folder, index: number): void {
	const cf = plotCFrame(index);
	const model = new Instance("Model");
	model.Name = `Plot${string.format("%02d", index + 1)}`;
	model.SetAttribute("PlotIndex", index + 1);
	model.Parent = world;

	makePart(model, "Floor", new Vector3(PLOT_WIDTH, 0.6, PLOT_DEPTH), cf, COLOR.dirt);
	gateFrame(model, "Gate", cf.mul(new CFrame(0, 0, -PLOT_DEPTH / 2)), GATE_WIDTH, GATE_HEIGHT, COLOR.gate);
	buildPlotWalls(model, index);

	makePart(model, "FlagPole", new Vector3(0.6, 22, 0.6), cf.mul(new CFrame(-28, 11, 32)), COLOR.wood);
	makePart(model, "Flag", new Vector3(10, 6, 0.2), cf.mul(new CFrame(-22.7, 19, 32)), COLOR.flag);

	for (let i = 1; i <= 3; i++) {
		makePart(model, `Stand${i}`, new Vector3(8, 3, 6), cf.mul(new CFrame((i - 2) * 20, 1.5, 8)), COLOR.stand);
	}

	const zone = makePart(model, "GateZone", new Vector3(14, 8, 6), cf.mul(new CFrame(0, 4, -34)), COLOR.zone);
	zone.Transparency = 1;
	zone.CanCollide = false;

	// Stands, gate posts and flag are city props: escorted generals walk through them (collisionGroups.ts). The floor and the
	// gate zone keep their groups, so escorted generals still stand on the ground.
	for (const d of model.GetDescendants()) {
		if (d.IsA("BasePart") && d.Name !== "Floor" && d.Name !== "GateZone") d.CollisionGroup = CITY_PROPS_GROUP;
	}
}

function buildRoad(world: Folder, index: number): void {
	const from = MARKET_RADIUS - 10;
	const to = PLOT_RING_RADIUS - PLOT_DEPTH / 2;
	const dir = radialDir(index * 30);
	const r = (from + to) / 2;
	const mid = new Vector3(dir.X * r, GROUND_Y + 0.3, dir.Z * r);
	const cf = CFrame.lookAt(mid, mid.add(dir));
	makePart(world, `Road${string.format("%02d", index + 1)}`, new Vector3(ROAD_WIDTH, 0.4, to - from), cf, COLOR.road);
}

// ---------- wild zones ----------

function buildXuchangGate(world: Folder): void {
	const pos = polarAt(LANDMARK_RADIUS, zoneCenterDeg("xuchang"));
	const cf = CFrame.lookAt(pos, new Vector3(0, GROUND_Y, 0));
	const model = new Instance("Model");
	model.Name = "XuchangGate";
	model.Parent = world;
	makePart(model, "Wall", new Vector3(22, 8, 8), cf.mul(new CFrame(0, 4, 0)), COLOR.stoneDark);
	makePart(model, "Lintel", new Vector3(22, 6, 8), cf.mul(new CFrame(0, 11, 0)), COLOR.stone);
	makePart(model, "TowerL", new Vector3(10, TOWER_HEIGHT - 2, 10), cf.mul(new CFrame(-16, (TOWER_HEIGHT - 2) / 2, 0)), COLOR.stone);
	makePart(model, "TowerR", new Vector3(10, TOWER_HEIGHT - 2, 10), cf.mul(new CFrame(16, (TOWER_HEIGHT - 2) / 2, 0)), COLOR.stone);
	makePart(model, "Roof", new Vector3(48, 4, 12), cf.mul(new CFrame(0, TOWER_HEIGHT, 0)), COLOR.roof);
}

function buildTaoyuanGrove(world: Folder): void {
	const base = polarAt(LANDMARK_RADIUS, zoneCenterDeg("taoyuan"));
	const model = new Instance("Model");
	model.Name = "TaoyuanGrove";
	model.Parent = world;
	const offsets: [number, number][] = [
		[0, 0],
		[14, 8],
		[-12, 12],
		[10, -14],
		[-16, -10],
		[20, -18],
		[-22, 2],
	];
	let n = 0;
	for (const [dx, dz] of offsets) {
		n++;
		const x = base.X + dx;
		const z = base.Z + dz;
		column(model, `Trunk${n}`, x, z, GROUND_Y, 10, 3, COLOR.wood);
		const crown = new Instance("Part");
		crown.Name = `Crown${n}`;
		crown.Shape = Enum.PartType.Ball;
		crown.Anchored = true;
		crown.Size = new Vector3(12, 12, 12);
		crown.Position = new Vector3(x, GROUND_Y + 13, z);
		crown.Color = COLOR.pink;
		crown.Transparency = 1;
		crown.Parent = model;
	}
}

function buildChibiRiver(world: Folder): void {
	const deg = zoneCenterDeg("chibi");
	const dir = radialDir(deg);
	const tangent = new Vector3(-dir.Z, 0, dir.X);
	const riverPos = polarAt(LANDMARK_RADIUS, deg);
	const riverAt = new Vector3(riverPos.X, GROUND_Y + 0.3, riverPos.Z);
	makePart(world, "ChibiRiver", new Vector3(36, 0.6, 160), CFrame.lookAt(riverAt, riverAt.add(tangent)), COLOR.water);
	const cliffPos = polarAt(LANDMARK_RADIUS + 22, deg);
	const cliffAt = new Vector3(cliffPos.X, GROUND_Y + 4, cliffPos.Z);
	makePart(world, "ChibiCliff", new Vector3(6, 8, 160), CFrame.lookAt(cliffAt, cliffAt.add(tangent)), COLOR.cliff);
}

// ---------- bandit camps and boss camps ----------

/** One kind of enemy kept alive in a camp: `count` slots, the living ones, and the times when a dead one is due back. */
interface CampGroup {
	kind: EnemyKind;
	count: number;
	alive: Model[];
	respawnAt: number[];
}

interface CampState {
	center: Vector3;
	groups: CampGroup[];
}

function buildCampModel(world: Folder, center: Vector3, index: number): void {
	const base = new CFrame(center);
	const model = new Instance("Model");
	model.Name = "BanditCamp";
	model.SetAttribute("CampIndex", index);
	model.Parent = world;
	makePart(model, "TentA", new Vector3(6, 4, 6), base.mul(new CFrame(-6, 2, 0)), COLOR.tent);
	makePart(model, "TentB", new Vector3(6, 4, 6), base.mul(new CFrame(5, 2, -3)), COLOR.tent);
	makePart(model, "TentC", new Vector3(6, 4, 6), base.mul(new CFrame(0, 2, 6)), COLOR.tent);
	const fire = new Instance("Part");
	fire.Name = "Campfire";
	fire.Shape = Enum.PartType.Ball;
	fire.Anchored = true;
	fire.Size = new Vector3(3, 3, 3);
	fire.Position = center.add(new Vector3(0, 1.5, 0));
	fire.Color = COLOR.fire;
	fire.Material = Enum.Material.Neon;
	fire.Parent = model;
}

function buildBossCamp(world: Folder, zone: ZoneId): void {
	const center = bossCampPosition(zone);
	const model = new Instance("Model");
	model.Name = "BossCamp";
	model.SetAttribute("ZoneId", zone);
	model.Parent = world;
	disc(model, "Pad", center.X, center.Z, BOSS_FENCE_RADIUS, GROUND_Y + 0.3, 0.6, COLOR.dirt);
	const posts = 12;
	for (let i = 0; i < posts; i++) {
		const a = (i * math.pi * 2) / posts;
		const x = center.X + math.cos(a) * BOSS_FENCE_RADIUS;
		const z = center.Z + math.sin(a) * BOSS_FENCE_RADIUS;
		makePart(model, `Fence${i + 1}`, new Vector3(1, 6, 1), new CFrame(x, GROUND_Y + 3, z), COLOR.fence);
	}
}

const camps: CampState[] = [];
/** Bandits due in the same tick appear one after another: building 24 or more at once froze server and clients for 0.15 s. */
const SPAWN_GAP = 0.1;

function tickCamps(): void {
	const now = os.clock();
	let born = 0;
	for (const state of camps) {
		for (const g of state.groups) {
			const living: Model[] = [];
			for (const m of g.alive) {
				const hum = m.FindFirstChildOfClass("Humanoid");
				if (m.Parent !== undefined && hum !== undefined && hum.Health > 0) {
					living.push(m);
				} else {
					g.respawnAt.push(now + CAMP_RESPAWN_SECONDS);
				}
			}
			g.alive = living;

			const waiting: number[] = [];
			for (const due of g.respawnAt) {
				if (due > now) {
					waiting.push(due);
					continue;
				}
				const at = state.center.add(new Vector3(math.cos(math.random() * math.pi * 2) * CAMP_RING_RADIUS, 0, math.sin(math.random() * math.pi * 2) * CAMP_RING_RADIUS));
				task.delay(born * SPAWN_GAP, () => {
					const role = g.kind === "normal" && math.random(1, 3) === 1 ? "ranged" : "melee";
					g.alive.push(spawnBandit(at, state.center, undefined, g.kind, role));
				});
				born++;
			}
			g.respawnAt = waiting;
		}
	}
}

function startCamps(world: Folder): void {
	let index = 0;
	for (const center of campPositions()) {
		index++;
		buildCampModel(world, center, index);
		const groups: CampGroup[] = [
			{ kind: "normal", count: CAMP_BANDITS, alive: [], respawnAt: [] },
			{ kind: "elite", count: CAMP_ELITES, alive: [], respawnAt: [] },
		];
		for (const g of groups) {
			for (let i = 0; i < g.count; i++) g.respawnAt.push(0);
		}
		camps.push({ center, groups });
	}
	tickCamps();
	task.spawn(() => {
		while (true) {
			task.wait(0.5);
			tickCamps();
		}
	});
}

/** Living 黃巾賊 and 黃巾精英賊 of bandit camp `index` (campPositions() order), for the teleport menu. */
export function banditCampCounts(index: number): { normal: number; elite: number } {
	const out = { normal: 0, elite: 0 };
	if (index < 0 || index >= camps.size()) return out;
	for (const g of camps[index].groups) {
		let n = 0;
		for (const m of g.alive) {
			const hum = m.FindFirstChildOfClass("Humanoid");
			if (hum !== undefined && hum.Health > 0) n++;
		}
		if (g.kind === "elite") out.elite = n;
		else out.normal = n;
	}
	return out;
}

// ---------- build ----------

// Studio preview models (~11,249+ parts, all casting shadows) left in lord-city.rbxl. They sit outside the map but still
// stream into clients and cost a lot of GPU time on phones, so drop them at runtime only (no-op once removed from the place).
for (const name of ["LobbyArtPreview", "GearShowcase", "HelmetShowcase"]) Workspace.FindFirstChild(name)?.Destroy();

function buildWorld(): void {
	const old = Workspace.FindFirstChild("World");
	if (old !== undefined) old.Destroy();
	const world = new Instance("Folder");
	world.Name = "World";
	world.Parent = Workspace;

	disc(world, "Ground", 0, 0, MAP_RADIUS, GROUND_Y, 2, COLOR.grass);
	// The place's old Baseplate (top at y 0) z-fights with Ground at the map edge: sink it 1 stud and tint it as the outer field.
	const baseplate = Workspace.FindFirstChild("Baseplate");
	if (baseplate !== undefined && baseplate.IsA("BasePart") && baseplate.GetAttribute("MapSunk") !== true) {
		baseplate.Position = baseplate.Position.sub(new Vector3(0, 1, 0));
		baseplate.Color = COLOR.grassDark;
		baseplate.SetAttribute("MapSunk", true);
	}
	disc(world, "WildBand", 0, 0, WILD_OUTER, GROUND_Y + 0.1, 0.2, COLOR.grassDark);
	disc(world, "WildInner", 0, 0, WILD_INNER, GROUND_Y + 0.2, 0.2, COLOR.grass);

	buildMarket(world);
	placeSpawn();

	for (let i = 0; i < PLOT_COUNT; i++) {
		buildRoad(world, i);
		buildPlot(world, i);
	}

	buildXuchangGate(world);
	buildTaoyuanGrove(world);
	buildChibiRiver(world);
	for (const zone of WILD_ZONES) buildBossCamp(world, zone.id);

	startCamps(world);
	dressCity(world);

	const r = routeSeconds();
	const f = (n: number): string => string.format("%.1f", n);
	print(
		`[map] built plots=${PLOT_COUNT} camps=${campPositions().size()} route=${f(r.plotToCenter)}/${f(r.adjacentPlots)}/${f(r.oppositePlots)}/${f(r.campToNearestPlotEdge)}`,
	);
}

buildWorld();
