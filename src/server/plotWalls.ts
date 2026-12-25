// Server: Three Kingdoms style solid stone-and-brick perimeter walls for each of the 12 city plots (Plot01-Plot12).
// Purely procedural (never touches lord-city.rbxl). Solid wall bodies and pillars use CITY_PROPS_GROUP so players and
// enemies cannot walk through walls while escorted generals never snag. All trim, merlons and lanterns are non-colliding
// and skip ShadowMap cost for smooth mobile frame rates.
import { GATE_WIDTH, PLOT_DEPTH, PLOT_WIDTH, plotCFrame } from "shared/mapLayout";
import { CITY_PROPS_GROUP } from "./collisionGroups";

const WALLS_MODEL_NAME = "CityWalls";
const SIDES = [-1, 1] as const;

const COLOR = {
	base: Color3.fromRGB(92, 99, 106),
	brick: Color3.fromRGB(116, 126, 134),
	coping: Color3.fromRGB(78, 86, 94),
	cap: Color3.fromRGB(48, 74, 88),
	wood: Color3.fromRGB(99, 49, 39),
	lantern: Color3.fromRGB(255, 178, 78),
	light: Color3.fromRGB(255, 190, 105),
};

const BASE_H = 1.8;
const BASE_T = 3.0;
const WALL_H = 5.2;
const WALL_T = 2.4;
const COPING_H = 0.45;
const COPING_T = 2.8;
const MERLON_H = 1.1;
const MERLON_D = 1.0;
const MERLON_OUT = 0.7;

const GATE_POST_WIDTH = 3;
const GATEHOUSE_X = 15.0;
const CORNER_INSET = 2.0;

const FRONT_MERLON_X = [21.6, 29.0];
const SIDE_MERLON_Z = [-25.5, -8.5, 8.5, 25.5];
const BACK_MERLON_X = [-22.5, -7.5, 7.5, 22.5];

function makeWallPart(
	parent: Instance,
	name: string,
	size: Vector3,
	cf: CFrame,
	color: Color3,
	material: Enum.Material,
	solid: boolean,
	castShadow: boolean,
): Part {
	const part = new Instance("Part");
	part.Name = name;
	part.Anchored = true;
	part.Size = size;
	part.CFrame = cf;
	part.Color = color;
	part.Material = material;
	part.TopSurface = Enum.SurfaceType.Smooth;
	part.BottomSurface = Enum.SurfaceType.Smooth;
	part.CanCollide = solid;
	part.CanQuery = solid;
	part.CanTouch = false;
	part.CastShadow = castShadow;
	if (solid) part.CollisionGroup = CITY_PROPS_GROUP;
	part.Parent = parent;
	return part;
}

function addSegment(
	parent: Instance,
	name: string,
	cf: CFrame,
	x: number,
	z: number,
	length: number,
	alongZ: boolean,
): void {
	const baseSize = alongZ ? new Vector3(BASE_T, BASE_H, length) : new Vector3(length, BASE_H, BASE_T);
	const wallSize = alongZ ? new Vector3(WALL_T, WALL_H, length) : new Vector3(length, WALL_H, WALL_T);
	const copingSize = alongZ ? new Vector3(COPING_T, COPING_H, length) : new Vector3(length, COPING_H, COPING_T);

	makeWallPart(parent, `${name}Base`, baseSize, cf.mul(new CFrame(x, BASE_H / 2, z)), COLOR.base, Enum.Material.Cobblestone, true, false);
	makeWallPart(parent, `${name}Wall`, wallSize, cf.mul(new CFrame(x, BASE_H + WALL_H / 2, z)), COLOR.brick, Enum.Material.Brick, true, true);
	makeWallPart(
		parent,
		`${name}Coping`,
		copingSize,
		cf.mul(new CFrame(x, BASE_H + WALL_H + COPING_H / 2, z)),
		COLOR.coping,
		Enum.Material.Slate,
		false,
		false,
	);
}

function addCornerPillar(parent: Instance, name: string, cf: CFrame, x: number, z: number): void {
	makeWallPart(parent, `${name}Base`, new Vector3(4.6, 2.2, 4.6), cf.mul(new CFrame(x, 1.1, z)), COLOR.base, Enum.Material.Cobblestone, true, false);
	makeWallPart(parent, `${name}Shaft`, new Vector3(4.0, 7.0, 4.0), cf.mul(new CFrame(x, 5.7, z)), COLOR.brick, Enum.Material.Brick, true, true);
	makeWallPart(parent, `${name}Cap`, new Vector3(4.8, 0.7, 4.8), cf.mul(new CFrame(x, 9.55, z)), COLOR.cap, Enum.Material.Slate, false, false);
}

function addGatehousePillar(parent: Instance, name: string, cf: CFrame, x: number, z: number): void {
	makeWallPart(parent, `${name}Base`, new Vector3(4.0, 2.2, 4.2), cf.mul(new CFrame(x, 1.1, z)), COLOR.base, Enum.Material.Cobblestone, true, false);
	makeWallPart(parent, `${name}Shaft`, new Vector3(3.2, 8.4, 3.6), cf.mul(new CFrame(x, 6.4, z)), COLOR.brick, Enum.Material.Brick, true, true);
	makeWallPart(parent, `${name}Cap`, new Vector3(4.0, 0.7, 4.4), cf.mul(new CFrame(x, 10.95, z)), COLOR.cap, Enum.Material.Slate, false, false);
	makeWallPart(parent, `${name}Bracket`, new Vector3(0.35, 0.35, 1.3), cf.mul(new CFrame(x, 9.0, z - 2.35)), COLOR.wood, Enum.Material.Wood, false, false);

	const lantern = makeWallPart(
		parent,
		`${name}Lantern`,
		new Vector3(1.05, 1.45, 1.05),
		cf.mul(new CFrame(x, 8.2, z - 2.85)),
		COLOR.lantern,
		Enum.Material.Neon,
		false,
		false,
	);
	const light = new Instance("PointLight");
	light.Color = COLOR.light;
	light.Brightness = 0.85;
	light.Range = 16;
	light.Shadows = false;
	light.Parent = lantern;
}

/** Builds (or cleanly replaces) the Three Kingdoms perimeter city walls on a single plot model. */
export function buildPlotWalls(plotModel: Model, index: number): Model {
	plotModel.FindFirstChild(WALLS_MODEL_NAME)?.Destroy();

	const cf = plotCFrame(index);
	const halfW = PLOT_WIDTH / 2;
	const halfD = PLOT_DEPTH / 2;
	const gateOuterX = GATE_WIDTH / 2 + GATE_POST_WIDTH;
	const cornerInnerX = halfW - CORNER_INSET;
	const frontSpan = cornerInnerX - gateOuterX;
	const frontMidX = (gateOuterX + cornerInnerX) / 2;
	const sideSpan = PLOT_DEPTH - CORNER_INSET * 2;
	const backSpan = PLOT_WIDTH - CORNER_INSET * 2;
	const merlonY = BASE_H + WALL_H + COPING_H + MERLON_H / 2;

	const walls = new Instance("Model");
	walls.Name = WALLS_MODEL_NAME;

	// Main solid wall segments: back, left, right, and front left/right flanking the existing gate opening.
	addSegment(walls, "Back", cf, 0, halfD, backSpan, false);
	for (const s of SIDES) {
		const tag = s < 0 ? "L" : "R";
		addSegment(walls, `Side${tag}`, cf, s * halfW, 0, sideSpan, true);
		addSegment(walls, `Front${tag}`, cf, s * frontMidX, -halfD, frontSpan, false);
	}

	// Four corner pillars and two front gatehouse pillars with warm lanterns.
	for (const sx of SIDES) {
		for (const sz of SIDES) {
			const tag = `${sz < 0 ? "F" : "B"}${sx < 0 ? "L" : "R"}`;
			addCornerPillar(walls, `Corner${tag}`, cf, sx * halfW, sz * halfD);
		}
		addGatehousePillar(walls, `GatePillar${sx < 0 ? "L" : "R"}`, cf, sx * GATEHOUSE_X, -halfD);
	}

	// Battlement merlons along the outer rim (non-colliding, shadow-free).
	for (const s of SIDES) {
		for (const mx of FRONT_MERLON_X) {
			makeWallPart(
				walls,
				"Merlon",
				new Vector3(3.2, MERLON_H, MERLON_D),
				cf.mul(new CFrame(s * mx, merlonY, -halfD - MERLON_OUT)),
				COLOR.coping,
				Enum.Material.Slate,
				false,
				false,
			);
		}
		for (const mz of SIDE_MERLON_Z) {
			makeWallPart(
				walls,
				"Merlon",
				new Vector3(MERLON_D, MERLON_H, 4.2),
				cf.mul(new CFrame(s * (halfW + MERLON_OUT), merlonY, mz)),
				COLOR.coping,
				Enum.Material.Slate,
				false,
				false,
			);
		}
	}
	for (const bx of BACK_MERLON_X) {
		makeWallPart(
			walls,
			"Merlon",
			new Vector3(4.0, MERLON_H, MERLON_D),
			cf.mul(new CFrame(bx, merlonY, halfD + MERLON_OUT)),
			COLOR.coping,
			Enum.Material.Slate,
			false,
			false,
		);
	}

	walls.Parent = plotModel;
	return walls;
}
