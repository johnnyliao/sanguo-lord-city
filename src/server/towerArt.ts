// Server: the looks of the arrow tower (防禦塔). Decoration only: towerService.ts owns the collision box, health and shots.
import type { TowerState } from "shared/defenseRules";
import { piece, plaque } from "./cityArt";

// Same palette as cityArt.ts.
const rgb = (r: number, g: number, b: number) => Color3.fromRGB(r, g, b);
const tile = rgb(35, 65, 81), tileLight = rgb(46, 87, 99), jade = rgb(61, 123, 130), ink = rgb(40, 36, 47);
const gold = rgb(240, 177, 74), red = rgb(174, 51, 38), timber = rgb(99, 49, 39), paper = rgb(255, 212, 139);
const stone = rgb(101, 115, 123), ivory = rgb(223, 206, 174), char = rgb(48, 36, 33), steel = rgb(150, 160, 172);
const wood = rgb(148, 98, 58), rope = rgb(196, 164, 112), lacquer = rgb(70, 30, 26), soot = rgb(30, 25, 24), bone = rgb(240, 230, 200);
const mat = Enum.Material;
const sides = [-1, 1];
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const rad = (degrees: number) => math.rad(degrees);

/** Builders in footprint space: x toward the carpet, -z out of the gate, y up from the floor. */
function kit(model: Model, ground: CFrame) {
	const at = (x: number, y: number, z: number) => ground.mul(new CFrame(x, y, z));
	const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, color: Color3, material?: Enum.Material) =>
		piece(model, at(x, y, z), sx, sy, sz, color, material);
	/** A square bar from a to b; its sides stay aligned with the footprint. */
	const beam = (a: Vector3, b: Vector3, width: number, height: number, color: Color3, material?: Enum.Material) => {
		const from = ground.PointToWorldSpace(a), to = ground.PointToWorldSpace(b);
		const back = from.sub(to).Unit;
		let side = ground.RightVector;
		if (math.abs(back.Dot(side)) > 0.9) side = ground.LookVector;
		const right = side.sub(back.mul(back.Dot(side))).Unit;
		const cf = CFrame.fromMatrix(from.add(to).div(2), right, back.Cross(right), back);
		return piece(model, cf, width, height, to.sub(from).Magnitude, color, material);
	};
	/** A round bar or disc; its axis is the local x of `cf`. */
	const rod = (cf: CFrame, length: number, diameter: number, color: Color3, material?: Enum.Material) => {
		const p = piece(model, cf, length, diameter, diameter, color, material);
		p.Shape = Enum.PartType.Cylinder;
		return p;
	};
	const ball = (x: number, y: number, z: number, size: number, color: Color3, material?: Enum.Material) => {
		const p = box(x, y, z, size, size, size, color, material);
		p.Shape = Enum.PartType.Ball;
		return p;
	};
	const wedge = (cf: CFrame, sx: number, sy: number, sz: number, color: Color3, material: Enum.Material) => {
		const p = new Instance("WedgePart");
		p.Name = "Detail";
		p.Anchored = true;
		p.CanCollide = p.CanTouch = p.CanQuery = false;
		p.Size = v(sx, sy, sz);
		p.CFrame = cf;
		p.Color = color;
		p.Material = material;
		p.Parent = model;
		return p;
	};
	/** Footprint point -> world. */
	const world = (x: number, y: number, z: number) => ground.PointToWorldSpace(v(x, y, z));
	/** A bar through the points; every later segment is a touch slimmer, so overlapping joints never share a face. */
	const curve = (points: Vector3[], width: number, height: number, color: Color3, material?: Enum.Material, taper = 0.03) => {
		for (let i = 0; i < points.size() - 1; i++) {
			const a = points[i], b = points[i + 1], along = b.sub(a).Unit;
			const from = i === 0 ? a : a.sub(along.mul(width * 0.3));
			beam(from, b, width - taper * i, height - taper * i, color, material);
		}
	};
	/** A thin triangular plate on three footprint points: one wedge when square cornered, else two. */
	const triangle = (p0: Vector3, p1: Vector3, p2: Vector3, thick: number, color: Color3, material: Enum.Material) => {
		let a = ground.PointToWorldSpace(p0), b = ground.PointToWorldSpace(p1), c = ground.PointToWorldSpace(p2);
		for (const [r, p, q] of [[a, b, c], [b, c, a], [c, a, b]] as Array<[Vector3, Vector3, Vector3]>) {
			if (math.abs(p.sub(r).Unit.Dot(q.sub(r).Unit)) > 0.002) continue;
			const up = q.sub(r).Unit, back = r.sub(p).Unit;
			wedge(CFrame.fromMatrix(p.add(q).div(2), up.Cross(back), up, back),
				thick, q.sub(r).Magnitude, r.sub(p).Magnitude, color, material);
			return;
		}
		// Put the longest edge on b-c, so the foot of the height from a falls inside it.
		const ab2 = b.sub(a).Magnitude, ac2 = c.sub(a).Magnitude, bc2 = c.sub(b).Magnitude;
		if (ab2 > ac2 && ab2 > bc2) [a, c] = [c, a];
		else if (ac2 > bc2) [a, b] = [b, a];
		const right = c.sub(a).Cross(b.sub(a)).Unit, back = c.sub(b).Unit, up = back.Cross(right).Unit;
		const tall = math.abs(b.sub(a).Dot(up));
		wedge(CFrame.fromMatrix(a.add(b).div(2), right, up, back),
			thick, tall, math.abs(b.sub(a).Dot(back)), color, material);
		wedge(CFrame.fromMatrix(a.add(c).div(2), right.mul(-1), up, back.mul(-1)),
			thick, tall, math.abs(c.sub(a).Dot(back)), color, material);
	};
	return { model, ground, at, box, beam, rod, ball, wedge, world, curve, triangle };
}
type Kit = ReturnType<typeof kit>;

/** A flat or standing drum with its axis upright. */
function drum({ rod, at }: Kit, x: number, y: number, z: number, height: number, diameter: number, color: Color3, material?: Enum.Material) {
	return rod(at(x, y, z).mul(CFrame.Angles(0, 0, rad(90))), height, diameter, color, material);
}

function plinth({ box }: Kit) {
	box(0, 0.45, 0, 5.8, 0.9, 5.8, stone, mat.Slate);
	box(0, 1.05, 0, 6.1, 0.3, 6.1, ivory, mat.Limestone);
	box(0, 1.31, 0, 5.4, 0.26, 5.4, stone, mat.Cobblestone);
}

/** Lower tapering frame, planked storey with lattice windows and the war banner. */
function body(k: Kit) {
	const { model, box, beam, at } = k;
	const lean = (y: number) => 2.3 - (0.4 * (y - 1.4)) / 7.65;
	for (const s of sides) {
		for (const t of sides) {
			beam(v(s * 2.3, 1.4, t * 2.3), v(s * 1.9, 9.05, t * 1.9), 0.52, 0.52, red, mat.Wood);
			drum(k, s * 2.29, 1.62, t * 2.29, 0.36, 0.86, ivory, mat.Limestone);
		}
		// Cross braces on all four faces, one bar a little proud of the other.
		for (const d of sides) {
			const off = d < 0 ? 2.18 : 2.24;
			beam(v(-d * lean(1.8), 1.8, s * off), v(d * lean(4.8), 4.8, s * off), 0.22, 0.26, timber, mat.Wood);
			beam(v(s * off, 1.8, -d * lean(1.8)), v(s * off, 4.8, d * lean(4.8)), 0.22, 0.26, timber, mat.Wood);
		}
		box(0, 5.05, s * 2.11, 4.75, 0.42, 0.42, timber, mat.Wood);
		box(s * 2.11, 5.07, 0, 0.44, 0.42, 4.75, timber, mat.Wood);
	}
	box(0, 7.1, 0, 3.64, 3.8, 3.64, wood, mat.WoodPlanks);
	for (const yaw of [90, -90, 180]) {
		const face = at(0, 7, 0).mul(CFrame.Angles(0, rad(yaw), 0));
		const leaf = (z: number, sx: number, sy: number, sz: number, color: Color3) =>
			piece(model, face.mul(new CFrame(0, 0, -z)), sx, sy, sz, color);
		leaf(1.86, 1.85, 1.95, 0.14, gold);
		leaf(1.91, 1.55, 1.65, 0.12, paper);
		leaf(1.98, 0.16, 1.65, 0.08, timber);
		leaf(2.0, 1.55, 0.16, 0.08, timber);
	}
	banner(k, -2.55, 7.1, 3.5, "守");
}

/** War banner on the gate face, hung from a gold rod. */
function banner({ model, box, rod, at }: Kit, z: number, y: number, height: number, word: string) {
	rod(at(0, y + height / 2 + 0.05, z), 2.7, 0.22, gold, mat.Metal);
	const cloth = box(0, y, z, 2.1, height, 0.12, red, mat.Fabric);
	box(0, y - height / 2 - 0.07, z, 2.3, 0.22, 0.2, gold);
	const gui = new Instance("SurfaceGui");
	gui.Face = Enum.NormalId.Front;
	gui.CanvasSize = new Vector2(105, height * 50);
	gui.LightInfluence = 0.4;
	gui.MaxDistance = 130;
	gui.Parent = cloth;
	const text = new Instance("TextLabel");
	text.BackgroundTransparency = 1;
	text.Size = UDim2.fromScale(1, 1);
	text.Font = Enum.Font.GothamBold;
	text.TextScaled = true;
	text.TextColor3 = paper;
	text.Text = word;
	text.Parent = gui;
}

/** The fighting deck. The city face (+z) stays open for the ballista. */
function balcony(k: Kit) {
	const { box, rod, at } = k;
	for (const s of sides) for (const t of sides) box(s * 1.9, 8.86, t * 1.9, 0.95, 0.3, 0.95, jade, mat.Wood);
	box(0, 9.23, 0, 6, 0.46, 6, timber, mat.WoodPlanks);
	box(0, 9.22, 0, 6.2, 0.14, 6.2, gold);
	for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1], [0, -1], [1, 0], [-1, 0]]) {
		box(x * 2.78, 10.13, z * 2.78, 0.3, 1.35, 0.3, red, mat.Wood);
	}
	box(0, 10.5, -2.78, 5.6, 0.24, 0.24, red, mat.Wood);
	for (const s of sides) box(s * 2.78, 10.51, 0, 0.26, 0.24, 5.6, red, mat.Wood);
	// Round shields hung on the side rails.
	for (const s of sides) {
		rod(at(s * 2.98, 10.2, 0.9), 0.18, 1.2, tile, mat.Metal);
		rod(at(s * 3.09, 10.2, 0.9), 0.12, 0.5, gold, mat.Metal);
	}
	for (const s of sides) {
		for (const t of sides) {
			box(s * 1.75, 11.45, t * 1.75, 0.4, 4, 0.4, red, mat.Wood);
			// Brackets carrying the eaves.
			box(s * 2.02, 13.41, t * 1.75, 1.2, 0.2, 0.34, gold);
		}
		box(0, 13.12, s * 1.75, 4.2, 0.4, 0.34, jade, mat.Wood);
		box(s * 1.75, 13.14, 0, 0.36, 0.4, 4.2, jade, mat.Wood);
	}
	// Planked back wall behind the archer: dark, so the pale bowstring reads against it.
	box(0, 10.75, -1.78, 3.2, 2.6, 0.24, lacquer, mat.WoodPlanks);
	box(0, 12.14, -1.78, 3.3, 0.2, 0.36, gold);
}

/** The mounted crossbow (床弩), loaded and aimed into the city (+z). Carries the Muzzle. */
function crossbow(k: Kit) {
	const { model, ground, box, beam, rod, curve, world, wedge } = k;
	// Swivel post and yoke.
	box(0, 9.56, 0.9, 1.7, 0.2, 1.7, gold, mat.Metal);
	box(0, 10.45, 0.9, 0.7, 1.7, 0.7, lacquer, mat.Wood);
	for (const s of sides) beam(v(s * 0.95, 9.6, 0.9), v(s * 0.2, 10.9, 0.9), 0.24, 0.24, timber, mat.Wood);
	box(0, 11.29, 0.9, 1.1, 0.24, 0.9, jade, mat.Metal);
	// Stock with its two gold guide rails and the muzzle cap.
	box(0, 11.6, 1.15, 0.72, 0.42, 4.5, wood, mat.Wood);
	for (const s of sides) box(s * 0.26, 11.84, 1.15, 0.12, 0.1, 4.4, gold, mat.Metal);
	box(0, 11.59, 3.45, 0.86, 0.56, 0.22, gold, mat.Metal);
	// Thick recurved limbs, bound where they leave the stock.
	for (const s of sides) {
		curve([v(0, 11.65, 3.05), v(s * 1.1, 11.65, 3.12), v(s * 2.1, 11.65, 2.78), v(s * 2.85, 11.65, 2.18),
			v(s * 3.25, 11.65, 2.22), v(s * 3.5, 11.65, 2.58)], 0.42, 0.62, soot, mat.Wood, 0.05);
		box(s * 1.1, 11.65, 3.1, 0.22, 0.7, 0.52, gold, mat.Metal);
		box(s * 2.85, 11.65, 2.18, 0.3, 0.58, 0.42, gold, mat.Metal);
		beam(v(s * 2.85, 11.94, 2.16), v(0, 11.93, 0.2), 0.1, 0.1, bone, mat.Fabric);
	}
	box(0, 11.65, 3.07, 0.9, 0.74, 0.56, red, mat.Fabric);
	// Winch: drum, rope wraps and a four-spoke crank on each end.
	rod(k.at(0, 11.35, -0.75), 1.7, 0.5, timber, mat.Wood);
	rod(k.at(0, 11.35, -0.75), 0.7, 0.62, rope, mat.Fabric);
	for (const s of sides) {
		box(s * 0.98, 11.35, -0.75, 0.14, 1.25, 0.16, gold, mat.Metal);
		box(s * 0.98, 11.35, -0.75, 0.12, 0.16, 1.25, gold, mat.Metal);
	}
	beam(v(0, 11.62, -0.75), v(0, 11.9, 0.15), 0.09, 0.09, rope, mat.Fabric);
	box(0, 11.9, 0.16, 0.34, 0.2, 0.22, steel, mat.Metal);
	// The loaded bolt: shaft, red fletching and a broad pointed head.
	box(0, 12.0, 2.2, 0.18, 0.18, 3.9, rgb(214, 172, 112), mat.Wood);
	for (const s of sides) box(s * 0.17, 12.0, 0.62, 0.18, 0.05, 0.75, red, mat.Fabric);
	box(0, 12.22, 0.62, 0.05, 0.26, 0.75, red, mat.Fabric);
	const collar = box(0, 12.0, 4.18, 0.3, 0.3, 0.2, gold, mat.Metal);
	const forward = ground.VectorToWorldSpace(v(0, 0, 1));
	for (const axis of [v(1, 0, 0), v(-1, 0, 0), v(0, 1, 0), v(0, -1, 0)]) {
		const out = ground.VectorToWorldSpace(axis), half = axis.Y !== 0 ? 0.26 : 0.36;
		const middle = world(0, 12.0, 4.68).add(out.mul(half / 2));
		wedge(CFrame.fromMatrix(middle, out.Cross(forward.mul(-1)), out, forward.mul(-1)), 0.08, half, 0.82, steel, mat.Metal);
	}
	const muzzle = new Instance("Attachment");
	muzzle.Name = "Muzzle";
	muzzle.Position = v(0, 0, 0.95);
	muzzle.Parent = collar;
}

function lantern(k: Kit, x: number, z: number) {
	k.box(x, 13.07, z, 0.1, 0.8, 0.1, ink);
	k.ball(x, 12.3, z, 0.9, rgb(255, 91, 35), mat.Neon);
	for (const s of sides) drum(k, x, 12.3 + s * 0.45, z, 0.16, 0.56, gold);
}

// The curved hip roof, one side at a time, in footprint space for the side that faces +z.
const EAVE_Y = 13.75, MID_Y = 14.45, TOP_Y = 16.4;
const EAVE = 4.05, MID = 2.9, TOP = 0.8;
/** Flat half width of the eave; beyond it the eave sweeps up to the corner. */
const FLAT = 1.3;
const BEND_OUT = v(3.05, EAVE_Y + 0.38, 4.18);
const TIP = v(4.7, EAVE_Y + 1.65, 4.7);

/** The eave sweep of one half (s = -1 or 1), passed through `map`. */
function roofCorner(k: Kit, map: (p: Vector3) => Vector3, s: number) {
	const m = (x: number, y: number, z: number) => map(v(s * x, y, z));
	const inFlat = m(FLAT, MID_Y, MID), inHip = m(MID, MID_Y, MID);
	const outFlat = m(FLAT, EAVE_Y, EAVE), outBend = m(BEND_OUT.X, BEND_OUT.Y, BEND_OUT.Z), tip = m(TIP.X, TIP.Y, TIP.Z);
	k.triangle(inFlat, outBend, outFlat, 0.18, tile, mat.Slate);
	k.triangle(inFlat, inHip, outBend, 0.18, tile, mat.Slate);
	k.triangle(inHip, tip, outBend, 0.18, tile, mat.Slate);
	k.beam(m(FLAT - 0.05, EAVE_Y - 0.02, EAVE), outBend, 0.26, 0.32, gold);
	k.beam(outBend, tip, 0.23, 0.29, gold);
}

/** Great curved roof of dark tiles with jade hips, gold eaves that fly up at the corners, and a finial. */
function roofs(k: Kit) {
	const { box, ball, beam, curve } = k;
	box(0, 13.62, 0, 5.3, 0.26, 5.3, timber, mat.Wood);
	box(0, 14.1, 0, 4.6, 0.7, 4.6, red, mat.Wood);
	for (const yaw of [0, 90, 180, 270]) {
		const spin = CFrame.Angles(0, rad(yaw), 0);
		const map = (p: Vector3) => spin.PointToWorldSpace(p);
		const m = (x: number, y: number, z: number) => map(v(x, y, z));
		// Upper slope: a trapezoid of one slab and two triangles. Lower slope: a flat middle and two sweeps.
		beam(m(0, MID_Y, MID), m(0, TOP_Y, TOP), TOP * 2, 0.18, tile, mat.Slate);
		beam(m(0, MID_Y, MID), m(0, EAVE_Y, EAVE), FLAT * 2, 0.18, tile, mat.Slate);
		for (const s of sides) {
			k.triangle(m(s * TOP, TOP_Y, TOP), m(s * TOP, MID_Y, MID), m(s * MID, MID_Y, MID), 0.18, tile, mat.Slate);
			roofCorner(k, map, s);
		}
		beam(m(-FLAT, EAVE_Y, EAVE), m(FLAT, EAVE_Y, EAVE), 0.28, 0.34, gold);
		// Rows of round tiles.
		curve([m(0, EAVE_Y + 0.17, EAVE + 0.04), m(0, MID_Y + 0.17, MID), m(0, TOP_Y + 0.15, TOP)], 0.24, 0.2, tileLight, mat.Slate, 0.02);
		for (const x of [-1.3, 1.3]) beam(m(x, EAVE_Y + 0.17, EAVE + 0.04), m(x, MID_Y + 0.16, MID), 0.23, 0.19, tileLight, mat.Slate);
		// Hip ridge, its curling tip and a ridge beast.
		curve([m(TOP, TOP_Y + 0.12, TOP), m(MID, MID_Y + 0.16, MID), m(TIP.X, TIP.Y + 0.14, TIP.Z)], 0.4, 0.34, jade, mat.Slate);
		curve([m(4.55, TIP.Y + 0.08, 4.55), m(5.0, TIP.Y + 0.5, 5.0), m(5.08, TIP.Y + 1.05, 5.08)], 0.25, 0.25, gold, mat.Metal, 0.06);
		beam(m(3.45, 15.02, 3.45), m(3.45, 15.55, 3.45), 0.26, 0.26, gold, mat.Metal);
	}
	box(0, 16.5, 0, 2.05, 0.34, 2.05, jade, mat.Slate);
	box(0, 16.79, 0, 1.3, 0.26, 1.3, red);
	drum(k, 0, 17.03, 0, 0.26, 0.95, gold, mat.Metal);
	ball(0, 17.45, 0, 0.72, gold, mat.Metal);
	drum(k, 0, 17.95, 0, 0.36, 0.2, gold, mat.Metal);
	ball(0, 18.25, 0, 0.3, gold, mat.Metal);
}

/** A column snapped `height` above the plinth: charred stump end and long splinters. */
function stump(k: Kit, x: number, z: number, height: number) {
	const { box, beam, wedge, at } = k;
	const inset = (y: number) => 2.3 - (0.4 * (y - 1.4)) / 7.65;
	const top = 1.4 + height, i = inset(top);
	drum(k, x * 2.29, 1.62, z * 2.29, 0.36, 0.86, ivory, mat.Limestone);
	beam(v(x * 2.3, 1.4, z * 2.3), v(x * i, top, z * i), 0.52, 0.52, red, mat.Wood);
	box(x * i, top - 0.08, z * i, 0.56, 0.2, 0.56, soot, mat.Wood);
	for (const [dx, dz, h, yaw] of [[-0.12, -0.11, 0.85, 0], [0.13, 0.04, 0.55, 90], [-0.06, 0.14, 0.36, 200]]) {
		wedge(at(x * i + dx, top + h / 2, z * i + dz).mul(CFrame.Angles(0, rad(yaw), 0)),
			0.22, h, 0.24, rgb(196, 140, 86), mat.Wood);
	}
}

function ruin(k: Kit) {
	const { model, box, beam, rod, wedge, at, ball, curve } = k;
	plinth(k);
	for (const [x, z, h] of [[-1, -1, 3.0], [1, -1, 2.4], [-1, 1, 1.7], [1, 1, 0.8]]) stump(k, x, z, h);
	box(-2.22, 3.3, -2.22, 0.66, 0.4, 0.66, gold, mat.Metal);
	// What is left of the planked storey: the gate and outer walls, torn off in a jagged line.
	const plank = (x: number, z: number, h: number, alongX: boolean, lean: number) => {
		const sx = alongX ? 0.6 : 0.26, sz = alongX ? 0.26 : 0.6;
		box(x, 1.4 + h / 2, z, sx, h, sz, wood, mat.WoodPlanks);
		wedge(at(x, 1.4 + h + 0.25, z).mul(CFrame.Angles(0, rad((alongX ? 90 : 0) + (lean < 0 ? 180 : 0)), 0)),
			0.26, 0.5, 0.6, wood, mat.Wood);
	};
	[2.9, 2.4, 3.05, 1.7, 2.1, 1.1].forEach((h, i) => plank(-1.52 + i * 0.61, -1.75, h, true, i % 2 === 0 ? 1 : -1));
	[2.6, 1.8, 2.2, 1.2, 0.7].forEach((h, i) => plank(-1.75, -1.12 + i * 0.61, h, false, i % 2 === 0 ? -1 : 1));
	box(-0.3, 2.3, -1.9, 3.2, 0.3, 0.16, timber, mat.Wood);
	// The broken lattice window.
	box(-1.93, 2.75, -0.55, 0.12, 1.3, 1.25, gold);
	box(-2.01, 2.75, -0.55, 0.1, 1.05, 1.0, paper);
	beam(v(-2.09, 2.25, -1.0), v(-2.09, 3.25, -0.15), 0.08, 0.12, timber, mat.Wood);
	beam(v(-2.09, 2.75, -1.05), v(-2.09, 2.75, -0.05), 0.07, 0.1, timber, mat.Wood);
	// Torn war banner still hanging on the gate face.
	rod(at(-0.2, 3.5, -1.97).mul(CFrame.Angles(0, 0, rad(-10))), 2.6, 0.2, gold, mat.Metal);
	banner(k, -2.01, 2.55, 1.7, "守");
	wedge(at(-0.55, 1.45, -2.15).mul(CFrame.Angles(0, rad(90), rad(180))), 0.12, 0.5, 1.0, red, mat.Fabric);
	// Snapped braces and a length of red column thrown down.
	beam(v(-2.2, 1.6, -1.9), v(-2.2, 3.4, 0.3), 0.22, 0.26, timber, mat.Wood);
	beam(v(2.2, 1.55, -2.2), v(0.4, 2.9, -2.15), 0.22, 0.26, timber, mat.Wood);
	beam(v(-2.9, 0.27, 3.35), v(0.1, 0.27, 3.75), 0.52, 0.52, red, mat.Wood);
	wedge(at(0.42, 0.27, 3.79).mul(CFrame.Angles(0, rad(-98), 0)), 0.5, 0.5, 0.6, rgb(196, 140, 86), mat.Wood);
	box(-2.2, 0.27, 3.44, 0.3, 0.62, 0.62, gold, mat.Metal);
	// A corner of the roof that came down, leaning on the walls with its eave still curled up.
	const fallen = at(0.3, 2.75, 0.45).mul(CFrame.Angles(0, rad(38), 0)).mul(CFrame.Angles(rad(12), 0, rad(9)));
	const origin = v(2.6, 14.35, 3.4), shrink = 0.72;
	const map = (p: Vector3) => k.ground.PointToObjectSpace(fallen.PointToWorldSpace(p.sub(origin).mul(shrink)));
	const m = (x: number, y: number, z: number) => map(v(x, y, z));
	roofCorner(k, map, 1);
	beam(m(0.5, MID_Y, MID), m(0.5, EAVE_Y, EAVE), 1.6 * shrink, 0.16, tile, mat.Slate);
	beam(m(-0.3, EAVE_Y, EAVE), m(FLAT, EAVE_Y, EAVE), 0.22, 0.26, gold);
	for (const [x, depth] of [[0, 1.9], [0.75, 2.3], [1.5, 1.7], [2.3, 2.45]]) {
		const lower = m(x, EAVE_Y + 0.17, EAVE), upper = m(x, MID_Y + 0.17, MID);
		curve([lower, upper], 0.19, 0.16, tileLight, mat.Slate);
		if (x < 2) {
			// The splintered upper edge.
			curve([upper, m(x, MID_Y + (MID - depth) * 0.9 + 0.1, depth)], 0.34, 0.14, x === 0.75 ? tile : tileLight, mat.Slate);
		}
	}
	curve([m(MID, MID_Y + 0.14, MID), m(TIP.X, TIP.Y + 0.14, TIP.Z)], 0.32, 0.28, jade, mat.Slate);
	curve([m(4.55, TIP.Y + 0.08, 4.55), m(5.0, TIP.Y + 0.5, 5.0), m(5.08, TIP.Y + 1.05, 5.08)], 0.2, 0.2, gold, mat.Metal, 0.05);
	// Loose tiles.
	for (const [x, y, z, yaw] of [[3.3, 0.1, 1.2, 20], [2.4, 0.09, 3.35, 70], [3.45, 0.08, -0.6, -35], [1.2, 1.5, 2.3, 50]]) {
		piece(model, at(x, y, z).mul(CFrame.Angles(0, rad(yaw), rad(6))), 0.8, 0.16, 0.5, tile, mat.Slate);
	}
	// The finial ball and a fallen lantern.
	ball(-3.25, 0.4, -1.3, 0.72, gold, mat.Metal);
	const lamp = ball(3.35, 0.45, 2.3, 0.9, rgb(204, 66, 34));
	lamp.Name = "Detail";
	for (const s of sides) rod(at(3.35 + s * 0.45, 0.45, 2.3), 0.16, 0.56, gold);
	beam(v(3.8, 0.45, 2.3), v(4.15, 0.07, 2.9), 0.08, 0.08, ink);
	// The ballista in pieces: stock, one limb with its string, winch and a spent bolt.
	beam(v(-3.2, 0.3, 0.5), v(-1.5, 1.9, 2.35), 0.6, 0.38, wood, mat.Wood);
	curve([v(-1.0, 1.66, 2.55), v(0.1, 1.64, 2.75), v(1.05, 1.62, 2.55), v(1.75, 1.6, 2.0), v(2.15, 1.58, 2.05)],
		0.34, 0.4, soot, mat.Wood, 0.04);
	box(0.12, 1.65, 2.74, 0.24, 0.48, 0.46, gold, mat.Metal);
	beam(v(2.12, 1.5, 2.06), v(0.6, 1.49, 1.7), 0.08, 0.08, bone, mat.Fabric);
	beam(v(0.6, 1.49, 1.7), v(-0.2, 1.5, 2.2), 0.07, 0.07, bone, mat.Fabric);
	rod(at(-3.0, 0.26, 2.1).mul(CFrame.Angles(0, rad(35), 0)), 1.5, 0.5, timber, mat.Wood);
	beam(v(1.4, 0.1, -3.4), v(3.3, 0.1, -2.6), 0.14, 0.14, rgb(214, 172, 112), mat.Wood);
	wedge(at(3.47, 0.1, -2.53).mul(CFrame.Angles(0, rad(-113), 0)).mul(CFrame.Angles(0, 0, rad(90))), 0.1, 0.36, 0.55, steel, mat.Metal);
	// Scorch marks and rubble.
	for (const [x, z, d, lift] of [[0.6, 0.3, 2.6, 0], [-0.9, 1.3, 1.5, 0.012], [1.7, -0.9, 1.2, 0.006]]) {
		drum(k, x, 1.455 + lift, z, 0.03, d, soot, mat.Slate);
	}
	for (const [x, z, s] of [[3.1, -1.7, 0.8], [-3.2, -2.7, 0.65], [-0.6, -3.4, 0.7], [2.9, 3.0, 0.55]]) {
		piece(model, at(x, s * 0.3, z).mul(CFrame.Angles(rad(12), rad(x * 40), rad(9))), s, s * 0.65, s * 0.8, stone, mat.Slate);
	}
	beam(v(-1.3, 1.6, -0.3), v(1.0, 1.66, 0.7), 0.34, 0.34, soot, mat.Wood);
	ball(-0.5, 1.6, 0.05, 0.42, rgb(255, 104, 30), mat.Neon);
	ball(0.35, 1.58, 0.55, 0.26, rgb(255, 150, 40), mat.Neon);
	const ember = rod(at(-0.4, 1.65, 0.4).mul(CFrame.Angles(0, rad(-30), 0)), 1.6, 0.4, soot, mat.Wood);
	const smoke = new Instance("ParticleEmitter");
	smoke.Texture = "rbxasset://textures/particles/smoke_main.dds";
	smoke.Color = new ColorSequence(rgb(70, 66, 68), rgb(150, 148, 152));
	smoke.Rate = 3;
	smoke.Lifetime = new NumberRange(2.5, 3.5);
	smoke.Speed = new NumberRange(1, 1.6);
	smoke.SpreadAngle = new Vector2(12, 12);
	smoke.EmissionDirection = Enum.NormalId.Top;
	smoke.RotSpeed = new NumberRange(-20, 20);
	smoke.Rotation = new NumberRange(0, 360);
	smoke.Size = new NumberSequence(0.6, 2.2);
	smoke.Transparency = new NumberSequence([
		new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.2, 0.6), new NumberSequenceKeypoint(1, 1),
	]);
	smoke.Parent = ember;
}

function site(k: Kit) {
	const { model, box, beam, rod, ball, at } = k;
	const pale = rgb(214, 172, 112);
	box(0, 0.05, 0, 6.4, 0.1, 6.4, rgb(150, 116, 80), mat.Ground);
	// Lime lines mark the plot; dressed foundation stones are laid inside them.
	for (const s of sides) {
		box(0, 0.115, s * 3.0, 6.1, 0.03, 0.1, ivory);
		box(s * 3.0, 0.12, 0, 0.1, 0.03, 5.9, ivory);
		for (let i = -1; i <= 1; i++) box(i * 1.72, 0.35, s * 2.55, 1.64, 0.5 + 0.02 * i, 0.64, i === 0 ? ivory : stone,
			i === 0 ? mat.Limestone : mat.Slate);
		for (const i of [-1, 1]) box(s * 2.55, 0.34, i * 1.11, 0.64, 0.47, 2.16, stone, mat.Slate);
		for (const t of sides) {
			box(s * 3.2, 0.8, t * 3.2, 0.22, 1.6, 0.22, wood, mat.Wood);
			box(s * 3.2, 1.52, t * 3.2, 0.3, 0.2, 0.3, red, mat.Fabric);
			// Column bases already set where the four red posts will stand.
			drum(k, s * 1.8, 0.3, t * 1.8, 0.4, 0.82, ivory, mat.Limestone);
		}
		beam(v(-3.2, 1.3, s * 3.2), v(3.2, 1.3, s * 3.2), 0.07, 0.07, rope, mat.Fabric);
		beam(v(s * 3.2, 1.31, -3.2), v(s * 3.2, 1.31, 3.2), 0.07, 0.07, rope, mat.Fabric);
	}
	// The first red column is up, roped to two pegs.
	beam(v(1.8, 0.5, -1.8), v(1.8, 5.3, -1.8), 0.52, 0.52, red, mat.Wood);
	box(1.8, 5.4, -1.8, 0.68, 0.22, 0.68, gold, mat.Metal);
	beam(v(1.8, 4.6, -1.8), v(3.1, 0.15, -0.6), 0.06, 0.06, rope, mat.Fabric);
	beam(v(1.8, 4.6, -1.8), v(0.4, 0.15, -3.1), 0.06, 0.06, rope, mat.Fabric);
	// Scaffold on the outer side: poles, lashed ledgers, a plank deck, braces and a ladder.
	for (const x of [-2.0, -0.7]) {
		for (const z of [-1.0, 1.4]) {
			box(x, 3.35, z, 0.22, 6.5, 0.22, pale, mat.Wood);
			for (const y of [3.3, 5.5]) box(x, y, z, 0.3, 0.16, 0.3, rope, mat.Fabric);
		}
		beam(v(x, 3.3, -1.3), v(x, 3.3, 1.7), 0.16, 0.16, wood, mat.Wood);
		beam(v(x, 5.5, -1.3), v(x, 5.5, 1.7), 0.14, 0.14, wood, mat.Wood);
	}
	for (const z of [-1.0, 1.4]) beam(v(-2.25, 3.32, z), v(-0.45, 3.32, z), 0.13, 0.13, wood, mat.Wood);
	for (const [x, shade] of [[-1.85, wood], [-1.35, pale], [-0.86, wood]] as Array<[number, Color3]>) {
		box(x, 3.47, 0.2, 0.46, 0.14, 2.9, shade, mat.WoodPlanks);
	}
	beam(v(-2.13, 0.3, -1.0), v(-2.13, 3.2, 1.4), 0.12, 0.12, wood, mat.Wood);
	beam(v(-2.17, 0.3, 1.4), v(-2.17, 3.2, -1.0), 0.12, 0.12, wood, mat.Wood);
	for (const z of [0.0, 0.7]) beam(v(0.25, 0.1, z), v(-0.55, 4.1, z), 0.14, 0.14, timber, mat.Wood);
	for (let i = 1; i <= 6; i++) box(0.25 - 0.8 * (i / 7), 0.1 + 4 * (i / 7), 0.35, 0.14, 0.1, 0.7, timber, mat.Wood);
	// Timber stacked on two sleepers, sawn ends showing.
	for (const z of [0.1, 1.5]) box(1.25, 0.21, z, 1.9, 0.22, 0.34, soot, mat.Wood);
	for (const [x, y] of [[0.65, 0.6], [1.25, 0.6], [1.85, 0.6], [0.95, 1.11], [1.55, 1.11], [1.25, 1.62]]) {
		rod(at(x, y, 0.75).mul(CFrame.Angles(0, rad(90), 0)), 2.6, 0.58, wood, mat.Wood);
		for (const s of sides) rod(at(x, y, 0.75 + s * 1.32).mul(CFrame.Angles(0, rad(90), 0)), 0.06, 0.42, pale, mat.Wood);
	}
	// Squared stone blocks waiting, with a mallet on top.
	for (const [x, y, z] of [[-0.35, 0.36, -1.75], [0.5, 0.36, -1.75], [0.08, 0.88, -1.75]]) {
		box(x, y, z, 0.8, 0.5, 0.72, ivory, mat.Limestone);
	}
	rod(at(0.08, 1.31, -1.75).mul(CFrame.Angles(0, rad(25), 0)), 0.55, 0.34, timber, mat.Wood);
	box(0.08, 1.2, -1.42, 0.1, 0.1, 0.5, pale, mat.Wood);
	ball(-1.35, 0.4, -1.9, 0.66, stone, mat.Slate);
	// Sign facing the carpet and the inside of the city, with a pennant.
	const sign = at(3.3, 2.3, 1.5).mul(CFrame.Angles(0, rad(-115), 0));
	for (const s of sides) piece(model, sign.mul(new CFrame(s * 1.1, -1.1, 0.24)), 0.22, 2.4, 0.22, timber, mat.Wood);
	plaque(model, sign, 2.5, 1.05, "防禦塔");
	box(-2.0, 7.2, -1.0, 0.1, 1.3, 0.1, timber, mat.Wood);
	box(-2.0, 7.45, -0.55, 0.06, 0.6, 0.82, red, mat.Fabric);
}

/**
 * Adds the parts of `state` to `model`. `ground` is the middle of the footprint on the floor, its LookVector points out of the gate.
 * Every part is anchored and without collision, touch and query. Whole towers carry an Attachment "Muzzle" where arrows leave.
 */
export function dressTower(model: Model, ground: CFrame, state: TowerState): void {
	const k = kit(model, ground);
	if (state === "whole") {
		plinth(k);
		body(k);
		balcony(k);
		crossbow(k);
		for (const s of sides) lantern(k, s * 2.45, -2.45);
		roofs(k);
	} else if (state === "broken") {
		ruin(k);
	} else {
		site(k);
	}
	// Only the big parts throw shadows: there can be a dozen towers on a phone.
	for (const p of model.GetChildren()) {
		if (p.IsA("BasePart") && p.Name === "Detail") p.CastShadow = p.Size.X * p.Size.Y * p.Size.Z > 3;
	}
}
