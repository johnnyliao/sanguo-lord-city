// 客戶端：周瑜大招「赤壁東風」的特效（天色、東風火星、水道預警、火船、外圈火環）。由 enemySkillFx.client.ts 轉接，本檔不連遠端事件。
// 火船由零件拼成，不需要上傳素材；位置公式和伺服器共用 shared/zhouyuConfig.ts。
import { FLEET, FLEET_RUN, laneAxis, laneHalf, laneOffset, shipAlong } from "shared/zhouyuConfig";
import { fxPart, lowFx } from "./zhangjiaoFx";

const GuiService = game.GetService("GuiService");
const Lighting = game.GetService("Lighting");
const RunService = game.GetService("RunService");
const TweenService = game.GetService("TweenService");

const FIRE_TEXTURE = "rbxasset://textures/particles/fire_main.dds";
const SPARK_TEXTURE = "rbxasset://textures/particles/sparkles_main.dds";
// 甲板是深紅棕色，船身要亮很多才分得出來。
const HULL = Color3.fromRGB(206, 150, 96);
const PLANK = Color3.fromRGB(232, 182, 120);
const CRIMSON = Color3.fromRGB(190, 34, 26);
const GOLD = Color3.fromRGB(244, 190, 70);
const EMBER = Color3.fromRGB(255, 122, 36);
const HOT = Color3.fromRGB(255, 226, 140);
const RED = Color3.fromRGB(220, 42, 38);
const RED_HOT = Color3.fromRGB(255, 62, 48);
const RED_EDGE = Color3.fromRGB(255, 118, 102);
const FLASH = Color3.fromRGB(255, 215, 200);

function curve(...points: [number, number][]): NumberSequence {
	return new NumberSequence(points.map(([t, v]) => new NumberSequenceKeypoint(t, v)));
}

function flames(parent: Instance, size: number, rate: number): ParticleEmitter {
	const e = new Instance("ParticleEmitter");
	e.Name = "Flames";
	e.Texture = FIRE_TEXTURE;
	e.Color = new ColorSequence([
		new ColorSequenceKeypoint(0, HOT), new ColorSequenceKeypoint(0.35, EMBER), new ColorSequenceKeypoint(1, Color3.fromRGB(150, 24, 14)),
	]);
	e.Size = curve([0, size * 0.55], [0.3, size], [1, size * 0.25]);
	e.Transparency = curve([0, 0.35], [0.25, 0.1], [1, 1]);
	e.LightEmission = 1;
	e.LightInfluence = 0;
	e.Brightness = 3;
	e.Lifetime = new NumberRange(0.35, 0.7);
	e.Speed = new NumberRange(3, 7);
	e.Acceleration = new Vector3(0, 9, 0);
	e.Rotation = new NumberRange(0, 360);
	e.RotSpeed = new NumberRange(-120, 120);
	e.SpreadAngle = new Vector2(24, 24);
	e.Rate = rate;
	e.Parent = parent;
	return e;
}

interface Fleet {
	boss: Model;
	folder: Folder;
	sky: ColorCorrectionEffect;
	wind: Part;
	ground: Vector3;
	conn: RBXScriptConnection;
	done: boolean;
}
let fleet: Fleet | undefined;

function endFleet(f: Fleet, fade: number): void {
	if (f.done) return;
	f.done = true;
	if (fleet === f) fleet = undefined;
	f.conn.Disconnect();
	TweenService.Create(f.sky, new TweenInfo(fade), { TintColor: new Color3(1, 1, 1), Brightness: 0, Contrast: 0 }).Play();
	for (const d of f.folder.GetDescendants()) if (d.IsA("ParticleEmitter")) d.Enabled = false;
	task.delay(math.max(fade, 1), () => {
		f.folder.Destroy();
		f.sky.Destroy();
	});
}

/** 東風從上風處的整面牆吹過場地：長條火星貼著風向飛。 */
function aimWind(f: Fleet, dir: Vector3): void {
	const at = f.ground.sub(dir.mul(FLEET.reach - 2)).add(new Vector3(0, 7, 0));
	f.wind.CFrame = CFrame.lookAt(at, at.add(dir));
}

/** 起手：天色轉火紅，東風帶著火星橫掃，周瑜腳下燃起一圈火。 */
export function startFleetFx(parent: Instance, boss: Model, ground: Vector3, from: Vector3, dir: Vector3, total: number): void {
	if (fleet) endFleet(fleet, 0.1);
	const low = lowFx();
	const folder = new Instance("Folder");
	folder.Name = "ZhouyuFleet";
	folder.Parent = parent;
	const sky = new Instance("ColorCorrectionEffect");
	sky.Name = "ZhouyuFleetSky";
	sky.Parent = Lighting;
	TweenService.Create(sky, new TweenInfo(0.9), { TintColor: Color3.fromRGB(255, 226, 204), Brightness: 0.05, Contrast: 0.02 }).Play();

	const wind = fxPart(folder, "EastWind", new Vector3(FLEET.reach * 1.9, 12, 1), EMBER, Enum.Material.SmoothPlastic, 1);
	const embers = new Instance("ParticleEmitter");
	embers.Texture = SPARK_TEXTURE;
	embers.Color = new ColorSequence(HOT, EMBER);
	embers.Size = curve([0, 0.8], [0.5, 1.3], [1, 0.3]);
	embers.Squash = new NumberSequence(1.6);
	embers.Orientation = Enum.ParticleOrientation.VelocityParallel;
	embers.EmissionDirection = Enum.NormalId.Front;
	embers.Speed = new NumberRange(46, 70);
	embers.Lifetime = new NumberRange(1, 1.5);
	embers.SpreadAngle = new Vector2(3, 5);
	embers.Transparency = curve([0, 1], [0.1, 0.15], [0.8, 0.3], [1, 1]);
	embers.LightEmission = 1;
	embers.LightInfluence = 0;
	embers.Brightness = 2;
	embers.Rate = low ? 40 : 170;
	embers.Parent = wind;

	// 從原本的位置化成一團火，出現在中央。
	for (const at of [from, ground.add(new Vector3(0, 2, 0))]) {
		const puff = fxPart(folder, "Puff", new Vector3(3, 3, 3), EMBER, Enum.Material.SmoothPlastic, 1);
		puff.CFrame = new CFrame(at);
		const burst = flames(puff, 4.5, 0);
		burst.SpreadAngle = new Vector2(180, 180);
		burst.Speed = new NumberRange(7, 14);
		burst.Emit(low ? 8 : 20);
	}
	const count = low ? 6 : 12;
	for (let i = 0; i < count; i++) {
		const a = (i / count) * math.pi * 2;
		const post = fxPart(folder, "FireCircle", new Vector3(1.4, 0.2, 1.4), EMBER, Enum.Material.SmoothPlastic, 1);
		post.CFrame = new CFrame(ground.add(new Vector3(math.sin(a) * 4.6, 0.3, math.cos(a) * 4.6)));
		flames(post, 1.7, 9).SpreadAngle = new Vector2(6, 6);
	}

	const startedAt = os.clock();
	const conn = RunService.Heartbeat.Connect(() => {
		const f = fleet;
		// 結束訊息沒收到（離得太遠）或關主消失時自行收掉。
		if (f && f.folder === folder && (os.clock() - startedAt > total + 1.5 || !boss.Parent)) endFleet(f, 0.4);
	});
	fleet = { boss, folder, sky, wind, ground, conn, done: false };
	aimWind(fleet, dir);
}

/** 水道預警：每條火船要走的水道整條亮紅，從船來的那一頭往前填滿，箭頭指出方向。 */
export function buildFleetLanes(holder: Instance, ground: Vector3, dir: Vector3, lanes: number[]): (alpha: number, elapsed: number) => void {
	if (fleet) aimWind(fleet, dir);
	const axis = laneAxis(dir);
	const width = FLEET.shipHalfWidth * 2;
	const rows = lanes.map((lane) => {
		const offset = laneOffset(lane);
		const half = laneHalf(offset) - 0.6;
		const mid = ground.add(axis.mul(offset));
		const strip = (name: string, w: number, lift: number, color: Color3, material: Enum.Material, trans: number, side = 0) => {
			const p = fxPart(holder, name, new Vector3(w, 0.04, half * 2), color, material, trans);
			const at = mid.add(axis.mul(side)).add(new Vector3(0, lift, 0));
			p.CFrame = CFrame.lookAt(at, at.add(dir));
			return p;
		};
		strip("FleetLane", width, 0.1, RED, Enum.Material.SmoothPlastic, 0.62);
		const edges = [-1, 1].map((s) => strip("FleetEdge", 0.28, 0.16, RED_EDGE, Enum.Material.Neon, 0.1, (s * width) / 2));
		const fill = strip("FleetFill", width, 0.13, RED_HOT, Enum.Material.SmoothPlastic, 0.45);
		const arrows: Part[] = [];
		for (let i = 0; i < 6; i++) {
			// 兩片斜條拼成一個箭頭。
			arrows.push(fxPart(holder, "FleetArrow", new Vector3(0.5, 0.05, 2.6), HOT, Enum.Material.Neon, 0.25));
		}
		return { mid, half, fill, edges, arrows };
	});
	let hot = false;
	return (alpha, elapsed) => {
		for (const r of rows) {
			const len = math.max(0.2, r.half * 2 * alpha);
			r.fill.Size = new Vector3(width, 0.04, len);
			const c = r.mid.sub(dir.mul(r.half - len / 2)).add(new Vector3(0, 0.13, 0));
			r.fill.CFrame = CFrame.lookAt(c, c.add(dir));
			for (let i = 0; i < 3; i++) {
				const run = ((i / 3 + elapsed * 0.8) % 1) * (r.half * 2 - 5) - r.half + 2.5;
				const tip = r.mid.add(dir.mul(run)).add(new Vector3(0, 0.2, 0));
				for (const side of [0, 1]) {
					const s = side === 0 ? -1 : 1;
					const at = tip.add(axis.mul(s * 0.9)).sub(dir.mul(0.9));
					r.arrows[i * 2 + side].CFrame = CFrame.lookAt(at, tip);
				}
			}
		}
		if (alpha <= 0.85 || hot) return;
		hot = true;
		for (const r of rows) {
			r.fill.Color = FLASH;
			for (const e of r.edges) e.Color = FLASH;
		}
	};
}

/** 一艘火船：船頭朝本地 -Z，原點在水線。 */
function buildShip(parent: Instance, low: boolean): Model {
	const ship = new Instance("Model");
	ship.Name = "FireShip";
	const add = (name: string, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material, trans = 0) => {
		const p = fxPart(ship, name, size, color, material, trans);
		p.CFrame = cf;
		return p;
	};
	const hull = add("Hull", new Vector3(6, 2.6, 7.6), new CFrame(0, 1.4, 0.6), HULL, Enum.Material.WoodPlanks);
	ship.PrimaryPart = hull;
	for (const s of [-1, 1]) {
		// 船頭：兩片躺平的楔形拼成尖角。
		const wedge = new Instance("WedgePart");
		wedge.Name = "Bow";
		wedge.Anchored = true;
		wedge.CanCollide = false;
		wedge.CanQuery = false;
		wedge.CanTouch = false;
		wedge.CastShadow = false;
		wedge.Material = Enum.Material.WoodPlanks;
		wedge.Color = HULL;
		wedge.Size = new Vector3(2.6, 3, 3.6);
		const up = new Vector3(s, 0, 0);
		wedge.CFrame = CFrame.fromMatrix(new Vector3(s * 1.5, 1.4, -5), up.Cross(Vector3.zAxis), up, Vector3.zAxis);
		wedge.Parent = ship;
		add("Gunwale", new Vector3(0.45, 0.7, 7.8), new CFrame(s * 3, 2.9, 0.6), CRIMSON, Enum.Material.Wood);
	}
	add("Ram", new Vector3(0.7, 0.7, 2.6), new CFrame(0, 1.5, -7), GOLD, Enum.Material.Metal);
	add("Stern", new Vector3(5.6, 2.2, 2.4), new CFrame(0, 3.4, 3.4), PLANK, Enum.Material.WoodPlanks);
	const straw = add("Straw", new Vector3(4, 0.8, 3.6), new CFrame(0, 3, -0.9), EMBER, Enum.Material.Neon, 0.25);
	add("Mast", new Vector3(0.5, 9.5, 0.5), new CFrame(0, 7, 1.5), PLANK, Enum.Material.Wood);
	add("Yard", new Vector3(6.4, 0.4, 0.4), new CFrame(0, 11, 1.2), GOLD, Enum.Material.Wood);
	const sail = add("Sail", new Vector3(5.6, 5.8, 0.25), new CFrame(0, 8, 1).mul(CFrame.Angles(math.rad(8), 0, 0)), CRIMSON, Enum.Material.Fabric);
	for (const face of low ? [] : [Enum.NormalId.Front, Enum.NormalId.Back]) {
		const gui = new Instance("SurfaceGui");
		gui.Face = face;
		gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
		gui.PixelsPerStud = 24;
		gui.LightInfluence = 0.2;
		gui.Parent = sail;
		const text = new Instance("TextLabel");
		text.Size = UDim2.fromScale(1, 1);
		text.BackgroundTransparency = 1;
		text.Font = Enum.Font.GothamBold;
		text.TextScaled = true;
		text.TextColor3 = GOLD;
		text.Text = "吳";
		text.Parent = gui;
	}
	// 一團黏在船上燒，另一團留在船後拖成火尾。
	const blaze = flames(straw, 4.6, low ? 14 : 30);
	blaze.LockedToPart = true;
	blaze.Speed = new NumberRange(5, 9);
	flames(straw, 5, low ? 14 : 34);
	const sailFire = flames(sail, 3, low ? 0 : 16);
	sailFire.Shape = Enum.ParticleEmitterShape.Box;
	if (!low) {
		const light = new Instance("PointLight");
		light.Color = EMBER;
		light.Brightness = 2;
		light.Range = 18;
		light.Parent = straw;
	}
	ship.Parent = parent;
	return ship;
}

/** 船撞上牆：船身炸開成火，火苗留著自然散掉。 */
function crashShip(ship: Model, dir: Vector3, low: boolean): void {
	for (const d of ship.GetDescendants()) {
		if (d.IsA("ParticleEmitter")) d.Enabled = false;
		else if (d.IsA("SurfaceGui")) d.Destroy();
		else if (d.IsA("BasePart")) {
			// 木板往回彈開再縮掉。
			const out = new Vector3((math.random() - 0.5) * 9, math.random() * 6, (math.random() - 0.5) * 9).sub(dir.mul(4));
			TweenService.Create(d, new TweenInfo(0.5, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
				CFrame: d.CFrame.add(out).mul(CFrame.Angles(math.random() * 4, math.random() * 4, 0)), Transparency: 1, Size: d.Size.mul(0.4),
			}).Play();
		}
	}
	const boom = fxPart(ship, "Boom", new Vector3(5, 2, 5), EMBER, Enum.Material.SmoothPlastic, 1);
	boom.CFrame = new CFrame(ship.GetPivot().Position.add(new Vector3(0, 2, 0)));
	const burst = flames(boom, 6, 0);
	burst.SpreadAngle = new Vector2(80, 80);
	burst.Speed = new NumberRange(9, 20);
	burst.Drag = 2;
	burst.Emit(low ? 8 : 20);
	task.delay(0.9, () => ship.Destroy());
}

/** 一波火船衝過場地。onCrash 每艘撞牆時呼叫。 */
export function playFleetWave(parent: Instance, ground: Vector3, dir: Vector3, lanes: number[], onCrash: (at: Vector3) => void): void {
	const low = lowFx();
	const axis = laneAxis(dir);
	const holder = new Instance("Folder");
	holder.Name = "ZhouyuFleetWave";
	holder.Parent = parent;
	const ships = lanes.map((lane) => ({ lane, model: buildShip(holder, low), crashed: false }));
	const startedAt = os.clock();
	const place = () => {
		const t = os.clock() - startedAt;
		for (const s of ships) {
			if (s.crashed) continue;
			const along = shipAlong(s.lane, t);
			const at = ground.add(axis.mul(laneOffset(s.lane))).add(dir.mul(along));
			const bob = math.sin(t * 13 + s.lane) * 0.05;
			s.model.PivotTo(CFrame.lookAt(at, at.add(dir)).mul(new CFrame(0, 1.4 + math.abs(bob) * 4, 0)).mul(CFrame.Angles(bob, 0, bob * 0.8)));
			if (along < laneHalf(laneOffset(s.lane)) - 4.01) continue;
			s.crashed = true;
			crashShip(s.model, dir, low);
			onCrash(at);
		}
	};
	place();
	const conn = RunService.Heartbeat.Connect(place);
	task.delay(FLEET_RUN + 0.1, () => conn.Disconnect());
	task.delay(FLEET_RUN + 1.2, () => holder.Destroy());
}

/** 收尾預警：火從外圈往內收，只留周瑜身邊一圈安全。 */
export function buildFleetRing(holder: Instance, ground: Vector3): (alpha: number) => void {
	const outer = FLEET.reach + 1;
	const pixels = 10;
	const make = (lift: number, color: Color3, trans: number) => {
		const part = fxPart(holder, "FleetRing", new Vector3(outer * 2, 0.04, outer * 2), color, Enum.Material.SmoothPlastic, 1);
		part.CFrame = new CFrame(ground.add(new Vector3(0, lift, 0)));
		const gui = new Instance("SurfaceGui");
		gui.Face = Enum.NormalId.Top;
		gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
		gui.PixelsPerStud = pixels;
		gui.LightInfluence = 0;
		gui.Parent = part;
		const f = new Instance("Frame");
		f.AnchorPoint = new Vector2(0.5, 0.5);
		f.Position = UDim2.fromScale(0.5, 0.5);
		f.BackgroundTransparency = 1;
		new Instance("UICorner", f).CornerRadius = new UDim(0.5, 0);
		const stroke = new Instance("UIStroke", f);
		stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
		stroke.Color = color;
		stroke.Transparency = trans;
		f.Parent = gui;
		const set = (inner: number, width: number) => {
			f.Size = UDim2.fromScale(inner / outer, inner / outer);
			stroke.Thickness = width * pixels;
		};
		return { stroke, set };
	};
	make(0.1, RED, 0.62).set(FLEET.ringInner, outer - FLEET.ringInner);
	const fill = make(0.13, RED_HOT, 0.45);
	const edge = make(0.17, HOT, 0);
	edge.set(FLEET.ringInner, 0.5);
	return (alpha) => {
		const inner = outer - (outer - FLEET.ringInner) * alpha;
		fill.set(inner, math.max(0.1, outer - inner));
		if (alpha > 0.85) fill.stroke.Color = EMBER;
	};
}

/** 收尾：外圈整片竄起火牆，之後天色恢復。 */
export function playFleetEnd(parent: Instance, ground: Vector3): void {
	const low = lowFx();
	const holder = new Instance("Folder");
	holder.Name = "ZhouyuFleetEnd";
	holder.Parent = parent;
	const rings: [number, number][] = low ? [[17, 9], [29, 12]] : [[16, 14], [24, 18], [33, 22]];
	rings.forEach(([r, count], ring) => {
		for (let i = 0; i < count; i++) {
			const a = ((i + ring * 0.5) / count) * math.pi * 2;
			const post = fxPart(holder, "FireWall", new Vector3(4, 0.4, 4), EMBER, Enum.Material.SmoothPlastic, 1);
			post.CFrame = new CFrame(ground.add(new Vector3(math.sin(a) * r, 0.6, math.cos(a) * r)));
			const f = flames(post, 5.2, 0);
			f.Speed = new NumberRange(12, 24);
			f.Lifetime = new NumberRange(0.5, 0.95);
			f.SpreadAngle = new Vector2(10, 10);
			f.Emit(low ? 3 : 5);
		}
	});
	if (!low) {
		const glow = fxPart(holder, "Glow", new Vector3(1, 1, 1), EMBER, Enum.Material.SmoothPlastic, 1);
		glow.CFrame = new CFrame(ground.add(new Vector3(0, 6, 0)));
		const light = new Instance("PointLight");
		light.Color = EMBER;
		light.Brightness = 4;
		light.Range = 55;
		light.Parent = glow;
		TweenService.Create(light, new TweenInfo(0.8), { Brightness: 0 }).Play();
	}
	const f = fleet;
	if (f) {
		if (!GuiService.ReducedMotionEnabled) f.sky.Brightness = 0.14;
		endFleet(f, 0.9);
	}
	task.delay(1.4, () => holder.Destroy());
}

/** 大招被中止（死亡、離場）。 */
export function breakFleet(boss?: Model): void {
	if (fleet && (boss === undefined || fleet.boss === boss)) endFleet(fleet, 0.25);
}
