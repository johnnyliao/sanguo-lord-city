// 客戶端：張角大招「太平天雷」的特效（八卦陣圖、天色、雷珠、卦位預警、落雷）。由 enemySkillFx.client.ts 轉接，本檔不連遠端事件。
// 陣圖用介面框畫，不需要上傳素材；數值在 shared/zhangjiaoConfig.ts。
import { ZHANGJIAO } from "shared/zhangjiaoConfig";
import { drawBolt, fxPart, haloEmitter, lowFx, playThunderStrike, starEmitter } from "./zhangjiaoFx";

const GuiService = game.GetService("GuiService");
const Lighting = game.GetService("Lighting");
const RunService = game.GetService("RunService");
const TweenService = game.GetService("TweenService");

const S = ZHANGJIAO.storm;
const VIOLET = Color3.fromRGB(196, 130, 255);
const GOLD = Color3.fromRGB(255, 214, 104);
const INK = Color3.fromRGB(58, 18, 104);
const CORE = Color3.fromRGB(255, 246, 224);
const RED = Color3.fromRGB(220, 42, 38);
const RED_HOT = Color3.fromRGB(255, 62, 48);
const RED_EDGE = Color3.fromRGB(255, 118, 102);
const FLASH = Color3.fromRGB(255, 215, 200);

const ARRAY_SIZE = 44;
const PIXELS = 16;
/** 先天八卦的順序：每卦三爻，由內到外，1 為陽爻（整條），0 為陰爻（斷開）。 */
const TRIGRAMS = [[1, 1, 1], [1, 1, 0], [1, 0, 1], [1, 0, 0], [0, 0, 0], [0, 0, 1], [0, 1, 0], [0, 1, 1]];
/** 雷珠離地高度。 */
const ORB_HEIGHT = 17;

function frame(parent: Instance, x: number, y: number, w: number, h: number, color: Color3, round: number, trans = 0): Frame {
	const f = new Instance("Frame");
	f.AnchorPoint = new Vector2(0.5, 0.5);
	f.Position = UDim2.fromScale(x, y);
	f.Size = UDim2.fromScale(w, h);
	f.BackgroundColor3 = color;
	f.BackgroundTransparency = trans;
	f.BorderSizePixel = 0;
	if (round > 0) new Instance("UICorner", f).CornerRadius = new UDim(round, 0);
	f.Parent = parent;
	return f;
}

/** 平放在地上的一塊畫布，整片可以一起淡入淡出。 */
function canvas(parent: Instance, name: string, ground: Vector3, size: number, lift: number): { part: Part; group: CanvasGroup } {
	const part = fxPart(parent, name, new Vector3(size, 0.04, size), VIOLET, Enum.Material.SmoothPlastic, 1);
	part.CFrame = new CFrame(ground.add(new Vector3(0, lift, 0)));
	const gui = new Instance("SurfaceGui");
	gui.Face = Enum.NormalId.Top;
	gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
	gui.PixelsPerStud = PIXELS;
	gui.LightInfluence = 0;
	gui.Brightness = 1.7;
	gui.Parent = part;
	const group = new Instance("CanvasGroup");
	group.AnchorPoint = new Vector2(0.5, 0.5);
	group.Position = UDim2.fromScale(0.5, 0.5);
	group.Size = UDim2.fromScale(0.05, 0.05);
	group.BackgroundTransparency = 1;
	group.GroupTransparency = 1;
	group.Parent = gui;
	return { part, group };
}

function ring(parent: Instance, diameter: number, thickness: number, color: Color3, trans = 0): void {
	const f = frame(parent, 0.5, 0.5, diameter, diameter, color, 0.5, 1);
	const stroke = new Instance("UIStroke", f);
	stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
	stroke.Color = color;
	stroke.Thickness = thickness;
	stroke.Transparency = trans;
}

function drawTrigrams(group: CanvasGroup): void {
	// 深紫底帶襯出金色卦象（場地是淺色地板）。
	ring(group, 0.6, ARRAY_SIZE * PIXELS * 0.16, INK, 0.3);
	ring(group, 0.97, 7, VIOLET);
	ring(group, 0.92, 2, GOLD);
	ring(group, 0.6, 4, VIOLET);
	TRIGRAMS.forEach((lines, i) => {
		const angle = (i / TRIGRAMS.size()) * math.pi * 2;
		const holder = frame(group, 0.5 + math.sin(angle) * 0.38, 0.5 - math.cos(angle) * 0.38, 0.2, 0.12, GOLD, 0, 1);
		holder.Rotation = math.deg(angle);
		lines.forEach((solid, row) => {
			const y = 0.84 - row * 0.34;
			if (solid === 1) frame(holder, 0.5, y, 1, 0.18, GOLD, 0.2);
			else for (const x of [0.22, 0.78]) frame(holder, x, y, 0.44, 0.18, GOLD, 0.2);
		});
	});
}

/** 太極：左右兩色的圓，再疊上下兩個小圓與魚眼。 */
function drawTaiji(group: CanvasGroup): void {
	const disc = frame(group, 0.5, 0.5, 0.94, 0.94, Color3.fromRGB(255, 255, 255), 0.5);
	const half = new Instance("UIGradient");
	half.Color = new ColorSequence([
		new ColorSequenceKeypoint(0, GOLD), new ColorSequenceKeypoint(0.499, GOLD), new ColorSequenceKeypoint(0.501, INK), new ColorSequenceKeypoint(1, INK),
	]);
	half.Parent = disc;
	frame(group, 0.5, 0.265, 0.47, 0.47, GOLD, 0.5);
	frame(group, 0.5, 0.735, 0.47, 0.47, INK, 0.5);
	frame(group, 0.5, 0.265, 0.13, 0.13, INK, 0.5);
	frame(group, 0.5, 0.735, 0.13, 0.13, GOLD, 0.5);
	ring(group, 0.94, 5, VIOLET);
}

interface Storm {
	boss: Model;
	folder: Folder;
	groups: CanvasGroup[];
	sky: ColorCorrectionEffect;
	orb: Part;
	conn: RBXScriptConnection;
	done: boolean;
}
let storm: Storm | undefined;

function endStorm(st: Storm, fade: number): void {
	if (st.done) return;
	st.done = true;
	if (storm === st) storm = undefined;
	const ti = new TweenInfo(fade);
	for (const g of st.groups) TweenService.Create(g, ti, { GroupTransparency: 1 }).Play();
	TweenService.Create(st.sky, ti, { TintColor: new Color3(1, 1, 1), Brightness: 0, Contrast: 0 }).Play();
	TweenService.Create(st.orb, new TweenInfo(math.min(fade, 0.2)), { Transparency: 1, Size: new Vector3(0.2, 0.2, 0.2) }).Play();
	for (const c of st.orb.GetDescendants()) {
		if (c.IsA("ParticleEmitter") || c.IsA("PointLight")) c.Enabled = false;
		else if (c.IsA("BasePart")) c.Transparency = 1;
	}
	task.delay(fade + 0.05, () => {
		st.conn.Disconnect();
		st.folder.Destroy();
		st.sky.Destroy();
	});
}

/** 起手：天色轉紫、地上展開八卦陣、頭頂凝聚雷珠。total：到中央大雷落下為止的秒數。 */
export function startStorm(parent: Instance, boss: Model, ground: Vector3, total: number): void {
	if (storm) endStorm(storm, 0.1);
	const low = lowFx();
	const folder = new Instance("Folder");
	folder.Name = "ZhangjiaoStorm";
	folder.Parent = parent;

	const outer = canvas(folder, "Bagua", ground, ARRAY_SIZE, 0.05);
	drawTrigrams(outer.group);
	const inner = canvas(folder, "Taiji", ground, ARRAY_SIZE * 0.36, 0.055);
	drawTaiji(inner.group);
	const open = new TweenInfo(0.75, Enum.EasingStyle.Back, Enum.EasingDirection.Out);
	for (const g of [outer.group, inner.group]) TweenService.Create(g, open, { Size: UDim2.fromScale(1, 1), GroupTransparency: 0.12 }).Play();

	const sky = new Instance("ColorCorrectionEffect");
	sky.Name = "ZhangjiaoStormSky";
	sky.Parent = Lighting;
	TweenService.Create(sky, new TweenInfo(0.8), { TintColor: Color3.fromRGB(178, 152, 236), Brightness: -0.12, Contrast: 0.14 }).Play();

	const orbAt = ground.add(new Vector3(0, ORB_HEIGHT, 0));
	const orb = fxPart(folder, "StormOrb", new Vector3(0.6, 0.6, 0.6), CORE, Enum.Material.Neon, 0);
	orb.Shape = Enum.PartType.Ball;
	orb.CFrame = new CFrame(orbAt);
	const shell = fxPart(orb, "Shell", new Vector3(1, 1, 1), VIOLET, Enum.Material.Neon, 0.6);
	shell.Shape = Enum.PartType.Ball;
	shell.CFrame = orb.CFrame;
	const grow = new TweenInfo(ZHANGJIAO.storm.channel, Enum.EasingStyle.Quad, Enum.EasingDirection.In);
	TweenService.Create(orb, grow, { Size: new Vector3(3, 3, 3) }).Play();
	TweenService.Create(shell, grow, { Size: new Vector3(4.6, 4.6, 4.6) }).Play();
	const halo = haloEmitter(orb, 11);
	halo.Color = new ColorSequence(VIOLET, Color3.fromRGB(120, 60, 230));
	const stars = starEmitter(orb, 1.5);
	stars.Rate = low ? 8 : 24;
	stars.Speed = new NumberRange(4, 9);
	if (!low) {
		const light = new Instance("PointLight");
		light.Color = VIOLET;
		light.Brightness = 1.2;
		light.Range = 40;
		light.Parent = orb;
	}

	const startedAt = os.clock();
	let nextArc = 0.3;
	const arcFade = new TweenInfo(0.2);
	const conn = RunService.Heartbeat.Connect(() => {
		const t = os.clock() - startedAt;
		// 越接近放招轉越快；兩層反向轉。
		const spin = t * 0.35 + t * t * 0.03;
		outer.part.CFrame = new CFrame(outer.part.Position).mul(CFrame.Angles(0, spin, 0));
		inner.part.CFrame = new CFrame(inner.part.Position).mul(CFrame.Angles(0, -spin * 2, 0));
		const st = storm;
		if (!st || st.folder !== folder) return;
		// 結束訊息沒收到（離得太遠）或關主消失時自行收掉。
		if (t > total + 1 || !boss.Parent) return endStorm(st, 0.4);
		if (t < nextArc) return;
		// 天上不斷有細雷餵進雷珠，雷珠再往外放電。
		nextArc = t + (low ? 0.45 : 0.2) + math.random() * 0.12;
		const arcs = new Instance("Folder");
		arcs.Parent = folder;
		const a = math.random() * math.pi * 2;
		drawBolt(arcs, orbAt.add(new Vector3(math.sin(a) * 9, 17, math.cos(a) * 9)), orbAt, 5, 4, 0.55, arcFade);
		const b = math.random() * math.pi * 2;
		drawBolt(arcs, orbAt, orbAt.add(new Vector3(math.sin(b) * 6, -4 + math.random() * 5, math.cos(b) * 6)), 4, 2, 0.35, arcFade);
		task.delay(0.24, () => arcs.Destroy());
	});
	storm = { boss, folder, groups: [outer.group, inner.group], sky, orb, conn, done: false };
}

/** 落雷瞬間天色閃一下；減少動態效果的玩家不閃。 */
function skyFlash(amount: number): void {
	const sky = storm?.sky;
	if (!sky || GuiService.ReducedMotionEnabled) return;
	sky.Brightness = amount;
	TweenService.Create(sky, new TweenInfo(0.35), { Brightness: -0.12 }).Play();
}

interface Slice {
	part: WedgePart;
	/** 以三角形頂點為原點、半徑 1 的中心位置與方向；半徑改變時等比縮放。 */
	unit: Vector3;
	rot: CFrame;
	depth: number;
	half: number;
}

/** 落雷卦位的扇形面：每個卦位切成兩個等腰三角形，每個再切成兩片直角楔形，邊界和伺服器判定一致。 */
function buildSlices(holder: Instance, base: number, color: Color3, trans: number): Slice[] {
	const out: Slice[] = [];
	const cuts = 2;
	const half = math.rad(S.sectorDeg) / cuts / 2;
	for (let k = 0; k < S.sectors; k++) {
		for (let c = 0; c < cuts; c++) {
			const mid = base + (k / S.sectors) * math.pi * 2 + (c - (cuts - 1) / 2) * half * 2;
			const fwd = new Vector3(math.sin(mid), 0, math.cos(mid));
			const right = Vector3.yAxis.Cross(fwd);
			for (const side of [-1, 1]) {
				const part = new Instance("WedgePart");
				part.Name = "StormSlice";
				part.Anchored = true;
				part.CanCollide = false;
				part.CanQuery = false;
				part.CanTouch = false;
				part.CastShadow = false;
				part.Material = Enum.Material.SmoothPlastic;
				part.Color = color;
				part.Transparency = trans;
				part.Parent = holder;
				// 楔形的直角在底面後緣（-Y, +Z）：後緣貼外弧那一端，底面貼中線。
				const up = right.mul(side);
				out.push({
					part, unit: fwd.mul(math.cos(half) / 2).add(up.mul(math.sin(half) / 2)),
					rot: CFrame.fromMatrix(Vector3.zero, up.Cross(fwd), up, fwd), depth: math.cos(half), half: math.sin(half),
				});
			}
		}
	}
	return out;
}

function sizeSlices(slices: Slice[], centre: Vector3, radius: number): void {
	for (const s of slices) {
		s.part.Size = new Vector3(0.04, s.half * radius, s.depth * radius);
		s.part.CFrame = s.rot.add(centre.add(s.unit.mul(radius)));
	}
}

/** 卦位預警：紅色扇形從中心往外填滿，填滿就落雷。 */
export function buildStormTelegraph(holder: Instance, ground: Vector3, dir: Vector3): (alpha: number) => void {
	const base = math.atan2(dir.X, dir.Z);
	sizeSlices(buildSlices(holder, base, RED, 0.66), ground.add(new Vector3(0, 0.1, 0)), S.radius);
	const fill = buildSlices(holder, base, RED_HOT, 0.5);
	const fillAt = ground.add(new Vector3(0, 0.13, 0));
	const edges: Part[] = [];
	for (let k = 0; k < S.sectors; k++) {
		for (const side of [-1, 1]) {
			const a = base + (k / S.sectors) * math.pi * 2 + side * math.rad(S.sectorDeg / 2);
			const d = new Vector3(math.sin(a), 0, math.cos(a));
			const edge = fxPart(holder, "StormEdge", new Vector3(0.32, 0.05, S.radius), RED_EDGE, Enum.Material.Neon, 0.1);
			const at = ground.add(new Vector3(0, 0.16, 0));
			edge.CFrame = CFrame.lookAt(at.add(d.mul(S.radius / 2)), at.add(d.mul(S.radius)));
			edges.push(edge);
		}
	}
	let hot = false;
	return (alpha) => {
		sizeSlices(fill, fillAt, math.max(0.5, S.radius * alpha));
		if (alpha <= 0.85 || hot) return;
		hot = true;
		for (const s of fill) {
			s.part.Color = FLASH;
			s.part.Transparency = 0.35;
		}
		for (const e of edges) e.Color = FLASH;
	};
}

/** 一波卦位落雷：每個卦位由內到外劈兩道雷，扇形面閃紫光後淡掉。 */
export function playStormWave(parent: Instance, ground: Vector3, dir: Vector3): void {
	const base = math.atan2(dir.X, dir.Z);
	const holder = new Instance("Folder");
	holder.Name = "ZhangjiaoStormWave";
	holder.Parent = parent;
	const flash = buildSlices(holder, base, Color3.fromRGB(150, 72, 244), 0.4);
	sizeSlices(flash, ground.add(new Vector3(0, 0.15, 0)), S.radius);
	for (const s of flash) {
		s.part.Material = Enum.Material.Neon;
		TweenService.Create(s.part, new TweenInfo(0.4, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { Transparency: 1 }).Play();
	}
	const reaches = lowFx() ? [18] : [11, 25];
	reaches.forEach((reach, step) => {
		task.delay(step * 0.07, () => {
			if (!holder.Parent) return;
			for (let k = 0; k < S.sectors; k++) {
				const a = base + (k / S.sectors) * math.pi * 2 + (math.random() - 0.5) * math.rad(S.sectorDeg * 0.5);
				playThunderStrike(holder, ground.add(new Vector3(math.sin(a) * reach, 0, math.cos(a) * reach)));
			}
		});
	});
	skyFlash(0.06);
	task.delay(0.6, () => holder.Destroy());
}

/** 中央大雷：雷珠整顆砸下來，粗光柱加一圈電弧，之後天色恢復。 */
export function playStormEnd(parent: Instance, ground: Vector3): void {
	const holder = new Instance("Folder");
	holder.Name = "ZhangjiaoStormEnd";
	holder.Parent = parent;
	const fade = new TweenInfo(0.7, Enum.EasingStyle.Quad, Enum.EasingDirection.In);
	for (const [width, color, trans] of [[3.2, CORE, 0.05], [8, VIOLET, 0.55]] as [number, Color3, number][]) {
		const col = fxPart(holder, "Column", new Vector3(60, width, width), color, Enum.Material.Neon, trans);
		col.Shape = Enum.PartType.Cylinder;
		col.CFrame = new CFrame(ground.add(new Vector3(0, 30, 0))).mul(CFrame.Angles(0, 0, math.pi / 2));
		TweenService.Create(col, fade, { Size: new Vector3(60, width * 0.15, width * 0.15), Transparency: 1 }).Play();
	}
	const count = lowFx() ? 4 : 8;
	for (let i = 0; i < count; i++) {
		const a = (i / count) * math.pi * 2 + math.random() * 0.4;
		const out = new Vector3(math.sin(a), 0, math.cos(a));
		playThunderStrike(holder, ground.add(out.mul(S.finalRadius * 0.6)));
		// 貼地往外竄的電。
		drawBolt(holder, ground.add(new Vector3(0, 0.6, 0)), ground.add(out.mul(S.finalRadius)).add(new Vector3(0, 0.6, 0)), 5, 3, 0.8, fade);
	}
	const burst = fxPart(holder, "Burst", new Vector3(1, 1, 1), VIOLET, Enum.Material.Neon, 1);
	burst.CFrame = new CFrame(ground.add(new Vector3(0, 2, 0)));
	const stars = starEmitter(burst, 2);
	stars.Enabled = false;
	stars.Speed = new NumberRange(18, 36);
	stars.Drag = 4;
	stars.Emit(lowFx() ? 14 : 40);
	skyFlash(0.12);
	if (storm) endStorm(storm, 0.9);
	task.delay(1.1, () => holder.Destroy());
}

/** 大招被中止（死亡、離場）。 */
export function breakStorm(boss?: Model): void {
	if (storm && (boss === undefined || storm.boss === boss)) endStorm(storm, 0.25);
}
