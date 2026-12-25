// Shared map layout (主公城池 world map). Pure data and pure functions: nothing here touches Workspace.
// Every distance and tuning number of the white-box map lives in this file. Server/worldMap.ts builds the parts from these.
// Route times assume the default Roblox run speed RUN_SPEED (studs per second); recompute them if the speed changes.

// ---------- geometry ----------
export const MARKET_RADIUS = 70;
export const PLOT_RING_RADIUS = 180;
export const PLOT_COUNT = 12;
export const PLOT_WIDTH = 72;
export const PLOT_DEPTH = 80;
export const WILD_INNER = 320;
export const WILD_OUTER = 400;
export const MAP_RADIUS = 450;
export const GROUND_Y = 0;
export const RUN_SPEED = 16;
export const CAMP_RADIUS = 350;
export const BOSS_RADIUS = 385;
export const LANDMARK_RADIUS = 290;
export const SPAWN_POSITION = new Vector3(0, GROUND_Y + 1, 45);

// ---------- visual tuning ----------
export const GATE_WIDTH = 16;
export const GATE_HEIGHT = 14;
export const ROAD_WIDTH = 10;
export const TOWER_HEIGHT = 30;
export const ARENA_RADIUS = 52;
export const BOSS_FENCE_RADIUS = 14;
export const CAMP_RING_RADIUS = 12;

// ---------- bandit camps ----------
export const CAMP_BANDITS = 3;
/** Elite 黃巾精英賊 per bandit camp (on top of CAMP_BANDITS). */
export const CAMP_ELITES = 1;
export const CAMP_RESPAWN_SECONDS = 10;
/** A boss camp's wild general comes back this many seconds after it was defeated. */
export const WILD_GENERAL_RESPAWN = 180;

export type ZoneId = "xuchang" | "taoyuan" | "chibi";

export interface WildZone {
	id: ZoneId;
	name: string;
	startDeg: number;
	endDeg: number;
}

export const WILD_ZONES: WildZone[] = [
	{ id: "xuchang", name: "許昌", startDeg: 0, endDeg: 120 },
	{ id: "taoyuan", name: "桃園", startDeg: 120, endDeg: 240 },
	{ id: "chibi", name: "赤壁", startDeg: 240, endDeg: 360 },
];

/** Unit direction from the map centre at `deg` (degrees, 0 = +X, 90 = +Z), flat on the ground plane. */
export function radialDir(deg: number): Vector3 {
	const rad = (deg * math.pi) / 180;
	return new Vector3(math.cos(rad), 0, math.sin(rad));
}

/** Point at `radius` from the map centre along `deg`, standing on GROUND_Y. */
export function polarAt(radius: number, deg: number): Vector3 {
	const dir = radialDir(deg);
	return new Vector3(dir.X * radius, GROUND_Y, dir.Z * radius);
}

/** Centre of plot `index` (0..11), at angle index * 30 degrees. */
export function plotCenter(index: number): Vector3 {
	return polarAt(PLOT_RING_RADIUS, index * 30);
}

/** Plot `index` (0..11): centred on the ring, LookVector pointing at the map centre (the gate side). */
export function plotCFrame(index: number): CFrame {
	return CFrame.lookAt(plotCenter(index), new Vector3(0, GROUND_Y, 0));
}

/** Midpoint of the plot edge that faces the map centre. */
export function plotGatePosition(index: number): Vector3 {
	return polarAt(PLOT_RING_RADIUS - PLOT_DEPTH / 2, index * 30);
}

/** Centre angle (degrees) of a wild zone. */
export function zoneCenterDeg(id: ZoneId): number {
	const zone = WILD_ZONES.find((z) => z.id === id);
	if (zone === undefined) error(`unknown zone ${id}`);
	return (zone.startDeg + zone.endDeg) / 2;
}

/** Two bandit camps per zone, at 1/3 and 2/3 of the zone's arc, on CAMP_RADIUS. Six in total. */
export function campPositions(): Vector3[] {
	const out: Vector3[] = [];
	for (const zone of WILD_ZONES) {
		const span = zone.endDeg - zone.startDeg;
		out.push(polarAt(CAMP_RADIUS, zone.startDeg + span / 3));
		out.push(polarAt(CAMP_RADIUS, zone.startDeg + (span * 2) / 3));
	}
	return out;
}

/** One boss camp per zone, on BOSS_RADIUS at the zone's centre angle. */
export function bossCampPosition(zoneId: ZoneId): Vector3 {
	return polarAt(BOSS_RADIUS, zoneCenterDeg(zoneId));
}

export interface RouteSeconds {
	plotToCenter: number;
	adjacentPlots: number;
	oppositePlots: number;
	campToNearestPlotEdge: number;
}

/** Walking times in seconds at RUN_SPEED along straight lines. */
export function routeSeconds(): RouteSeconds {
	const adjacent = plotCenter(0).sub(plotCenter(1)).Magnitude;
	const opposite = plotCenter(0).sub(plotCenter(PLOT_COUNT / 2)).Magnitude;
	let nearest = math.huge;
	for (const camp of campPositions()) {
		for (let i = 0; i < PLOT_COUNT; i++) {
			const d = camp.sub(plotCenter(i)).Magnitude;
			if (d < nearest) nearest = d;
		}
	}
	return {
		plotToCenter: plotCenter(0).Magnitude / RUN_SPEED,
		adjacentPlots: adjacent / RUN_SPEED,
		oppositePlots: opposite / RUN_SPEED,
		campToNearestPlotEdge: (nearest - PLOT_DEPTH / 2) / RUN_SPEED,
	};
}

// ---------- teleport pads (傳送陣) ----------
/** Market pad: on the ring at MARKET_PAD_DEG, between roads 00 and 30 and outside the tower platform (40 studs square). */
export const MARKET_PAD_DEG = 15;
export const MARKET_PAD_RADIUS = 40;
/** Market pad diameter in studs (the glow disc). */
export const MARKET_PAD_SIZE = 14;
/** Field pad: on each zone's centre angle, between the landmark (LANDMARK_RADIUS) and the boss camp (BOSS_RADIUS). */
export const FIELD_PAD_RADIUS = 335;
/** Field pad diameter in studs (the glow disc). */
export const FIELD_PAD_SIZE = 8;
/** Destination spots: BOSS_SPOT_DISTANCE studs from a boss camp centre (map-centre side), CAMP_SPOT_OFFSET studs outside a bandit camp centre, PLOT_SPOT_INSET studs inside a plot gate. */
export const BOSS_SPOT_DISTANCE = 20;
export const CAMP_SPOT_OFFSET = 24;
export const PLOT_SPOT_INSET = 8;
/** Arrival height of a teleported character above GROUND_Y (studs, the character's pivot). */
export const TELEPORT_LIFT = 3;

/** Index of a zone in WILD_ZONES. */
export function zoneIndexOf(id: ZoneId): number {
	for (let i = 0; i < WILD_ZONES.size(); i++) {
		if (WILD_ZONES[i].id === id) return i;
	}
	error(`unknown zone ${id}`);
}

// ---------- main city quadrants (主城四象限) ----------
// South (+Z): welcome plaza (spawn, leaderboards). North (-Z): dungeon entrances. West (-X): growth facilities
// (armory, item shop, mutation altar). East (+X): market teleport pad.
/** 兵器部（軍械鋪，張飛）：西側 r 54、165°，門面朝主城中心。 */
export const ARMORY_SITE = polarAt(54, 165);
/** 道具商店：西側 r 54、195°，門面朝主城中心。 */
export const ITEM_SHOP_SITE = polarAt(54, 195);
/** 異變祭壇（MutationAltar）：西側 r 54、135°，與兩間商店組成西側養成整備區。 */
export const MUTATION_ALTAR_SITE = polarAt(54, 135);

/** Centre of the market pad, standing on GROUND_Y. */
export function marketPadPosition(): Vector3 {
	return polarAt(MARKET_PAD_RADIUS, MARKET_PAD_DEG);
}

/** Centre of a zone's field pad, standing on GROUND_Y. */
export function fieldPadPosition(id: ZoneId): Vector3 {
	return polarAt(FIELD_PAD_RADIUS, zoneCenterDeg(id));
}

/** Centre angle (degrees) of a zone's first bandit camp: the one 黃巾營地 teleports to. */
export function zoneFirstCampDeg(id: ZoneId): number {
	const zone = WILD_ZONES[zoneIndexOf(id)];
	return zone.startDeg + (zone.endDeg - zone.startDeg) / 3;
}

/** Index in campPositions() of a zone's first bandit camp (two camps per zone, in zone order). */
export function zoneFirstCampIndex(id: ZoneId): number {
	return zoneIndexOf(id) * 2;
}

/** True when `at` stands on plot (1..PLOT_COUNT): anywhere inside its PLOT_WIDTH x PLOT_DEPTH ground, not only near the gate. */
export function insidePlot(plot: number, at: Vector3): boolean {
	const rel = plotCFrame(plot - 1).PointToObjectSpace(at);
	return math.abs(rel.X) <= PLOT_WIDTH / 2 && math.abs(rel.Z) <= PLOT_DEPTH / 2;
}
