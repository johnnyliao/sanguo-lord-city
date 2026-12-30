// 客戶端：張角法術特效（天雷、飛符、爆符、妖風黃煙、喝符水讀條）。由 enemySkillFx.client.ts 轉接，本檔不連遠端事件。
// 全部是短命的程式特效，不需要上傳素材。地面高度由呼叫端算好傳入。
const RunService = game.GetService("RunService");
const TweenService = game.GetService("TweenService");

const BOLT_CORE = Color3.fromRGB(255, 250, 214);
const BOLT_GLOW = Color3.fromRGB(176, 104, 255);
const PAPER = Color3.fromRGB(255, 226, 112);
const INK = Color3.fromRGB(196, 32, 26);
const SMOKE = Color3.fromRGB(226, 186, 74);
const HEAL = Color3.fromRGB(126, 226, 120);
const SMOKE_TEXTURE = "rbxasset://textures/particles/smoke_main.dds";

const BOLT_HEIGHT = 46;
const BOLT_SEGMENTS = 7;

export function fxPart(parent: Instance, name: string, size: Vector3, color: Color3, material: Enum.Material, transparency: number): Part {
	const p = new Instance("Part");
	p.Name = name;
	p.Anchored = true;
	p.CanCollide = false;
	p.CanQuery = false;
	p.CanTouch = false;
	p.CastShadow = false;
	p.Size = size;
	p.Color = color;
	p.Material = material;
	p.Transparency = transparency;
	p.Parent = parent;
	return p;
}

/** 一道從 top 到 bottom 的折線閃電，零件放進 holder 並在 fade 時間內淡出；holder 由呼叫端銷毀。 */
export function drawBolt(holder: Instance, top: Vector3, bottom: Vector3, segments: number, jagged: number, thick: number, fade: TweenInfo): void {
	let from = top;
	for (let i = 1; i <= segments; i++) {
		const t = i / segments;
		const jag = i === segments ? Vector3.zero : new Vector3((math.random() - 0.5) * jagged, 0, (math.random() - 0.5) * jagged);
		const to = top.Lerp(bottom, t).add(jag);
		const mid = from.Lerp(to, 0.5);
		const len = to.sub(from).Magnitude + 0.2;
		for (const [width, color, trans] of [[0.42 * thick, BOLT_CORE, 0], [1.25 * thick, BOLT_GLOW, 0.62]] as [number, Color3, number][]) {
			const seg = fxPart(holder, "Seg", new Vector3(width, width, len), color, Enum.Material.Neon, trans);
			// 閃電接近垂直，上方向改用 X 軸避免 lookAt 退化。
			seg.CFrame = CFrame.lookAt(mid, to, Vector3.xAxis);
			TweenService.Create(seg, fade, { Transparency: 1, Size: new Vector3(width * 0.3, width * 0.3, len) }).Play();
		}
		from = to;
	}
}

/** 從天上劈到 ground 的折線閃電：亮芯加紫色外光，約 0.3 秒淡出。 */
export function playThunderStrike(parent: Instance, ground: Vector3): void {
	const holder = new Instance("Folder");
	holder.Name = "ZhangjiaoBolt";
	holder.Parent = parent;
	const fade = new TweenInfo(0.26, Enum.EasingStyle.Quad, Enum.EasingDirection.In);
	drawBolt(holder, ground.add(new Vector3((math.random() - 0.5) * 10, BOLT_HEIGHT, (math.random() - 0.5) * 10)), ground, BOLT_SEGMENTS, 5, 1, fade);
	const flash = fxPart(holder, "Flash", new Vector3(1, 1, 1), BOLT_CORE, Enum.Material.Neon, 1);
	flash.CFrame = new CFrame(ground.add(new Vector3(0, 2, 0)));
	const light = new Instance("PointLight");
	light.Color = Color3.fromRGB(214, 176, 255);
	light.Brightness = 6;
	light.Range = 26;
	light.Parent = flash;
	TweenService.Create(light, fade, { Brightness: 0 }).Play();
	task.delay(0.32, () => holder.Destroy());
}

/** 一張黃紙符：兩面都有紅字。長邊朝本地 -Z。 */
export function makeTalisman(parent: Instance, scale: number): Part {
	const paper = fxPart(parent, "Talisman", new Vector3(0.95 * scale, 0.06, 1.9 * scale), PAPER, Enum.Material.SmoothPlastic, 0);
	for (const face of [Enum.NormalId.Top, Enum.NormalId.Bottom]) {
		const gui = new Instance("SurfaceGui");
		gui.Face = face;
		gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
		gui.PixelsPerStud = 40;
		gui.LightInfluence = 0;
		gui.Parent = paper;
		const text = new Instance("TextLabel");
		text.Size = UDim2.fromScale(1, 1);
		text.BackgroundTransparency = 1;
		text.Font = Enum.Font.GothamBlack;
		text.TextScaled = true;
		text.TextColor3 = INK;
		text.Text = "敕\n令";
		text.Parent = gui;
	}
	return paper;
}

/** 爆符預警：圈中央放一張越閃越快的符。holder 隨預警一起刪除。 */
export function buildSealPaper(holder: Instance, ground: Vector3): (alpha: number, elapsed: number) => void {
	const paper = makeTalisman(holder, 2);
	paper.CFrame = new CFrame(ground.add(new Vector3(0, 0.12, 0)));
	return (alpha, elapsed) => {
		const rate = 4 + alpha * 14;
		paper.Color = math.floor(elapsed * rate) % 2 === 0 ? PAPER : Color3.fromRGB(255, 120, 60);
	};
}

const STAR_TEXTURE = "rbxassetid://121311639123543";
const MOTE_TEXTURE = "rbxassetid://81149831794444";
const RUNE_TEXTURE = "rbxassetid://100684896170099";
const GOLD = Color3.fromRGB(255, 206, 84);
const AMBER = Color3.fromRGB(255, 142, 30);
const VIOLET = Color3.fromRGB(140, 50, 240);
/** 碎紙與星火殘留的時間；符本體先消失，尾巴留著自然散掉。 */
const LINGER = 0.55;

/** 低畫質（1～3 級，多半是手機）粒子減半、不打燈。 */
export function lowFx(): boolean {
	if (game.Workspace.GetAttribute("MutationFxLow") === true) return true;
	const [ok, level] = pcall(() => (UserSettings().GetService("UserGameSettings") as UserGameSettings).SavedQualityLevel.Value);
	return ok && typeIs(level, "number") && level >= 1 && level <= 3;
}

function curve(...points: [number, number][]): NumberSequence {
	return new NumberSequence(points.map(([t, v]) => new NumberSequenceKeypoint(t, v)));
}

/** 閃爍的金紫星火：大小忽大忽小，看起來一閃一閃。 */
export function starEmitter(parent: Instance, size: number): ParticleEmitter {
	const e = new Instance("ParticleEmitter");
	e.Name = "Sparks";
	e.Texture = STAR_TEXTURE;
	e.Color = new ColorSequence([
		new ColorSequenceKeypoint(0, BOLT_CORE), new ColorSequenceKeypoint(0.35, GOLD), new ColorSequenceKeypoint(1, VIOLET),
	]);
	e.Size = curve([0, 0], [0.15, size], [0.4, size * 0.35], [0.6, size * 0.85], [1, 0]);
	e.Transparency = curve([0, 0], [0.7, 0.1], [1, 1]);
	e.LightEmission = 1;
	e.LightInfluence = 0;
	e.Brightness = 2.4;
	e.Lifetime = new NumberRange(0.3, 0.6);
	e.Rotation = new NumberRange(0, 360);
	e.RotSpeed = new NumberRange(-220, 220);
	e.Speed = new NumberRange(0.6, 2.6);
	e.SpreadAngle = new Vector2(180, 180);
	e.Drag = 2;
	e.Parent = parent;
	return e;
}

/** 跟著符走的柔光暈，快速換新所以會跳動。 */
export function haloEmitter(parent: Instance, size: number): ParticleEmitter {
	const e = new Instance("ParticleEmitter");
	e.Name = "Halo";
	e.Texture = MOTE_TEXTURE;
	e.Color = new ColorSequence(AMBER, Color3.fromRGB(235, 80, 40));
	e.Size = curve([0, size * 0.7], [0.4, size], [1, size * 0.6]);
	e.Transparency = curve([0, 0.75], [0.35, 0.45], [1, 1]);
	e.LightEmission = 1;
	e.LightInfluence = 0;
	e.Lifetime = new NumberRange(0.12, 0.2);
	e.Speed = new NumberRange(0, 0);
	e.LockedToPart = true;
	e.ZOffset = -0.6;
	e.Rate = 16;
	e.Parent = parent;
	return e;
}

/** 捏在手上的符：發光、冒金星。 */
export function chargeTalisman(paper: Part, scale: number): void {
	const low = lowFx();
	haloEmitter(paper, 2.1 * scale);
	const stars = starEmitter(paper, 0.62 * scale);
	stars.Rate = low ? 9 : 20;
	stars.Acceleration = new Vector3(0, 3, 0);
}

function ribbon(paper: Part, half: number, color: ColorSequence, seconds: number, alpha: number, emission: number, brightness: number): void {
	const ends: Attachment[] = [];
	for (const side of [-1, 1]) {
		const a = new Instance("Attachment");
		a.Position = new Vector3(side * half, 0, 0.9);
		a.Parent = paper;
		ends.push(a);
	}
	const trail = new Instance("Trail");
	trail.Attachment0 = ends[0];
	trail.Attachment1 = ends[1];
	trail.Color = color;
	trail.Transparency = curve([0, alpha], [0.5, alpha + (1 - alpha) * 0.45], [1, 1]);
	trail.WidthScale = curve([0, 1], [1, 0.1]);
	trail.Lifetime = seconds;
	trail.LightEmission = emission;
	trail.LightInfluence = 0;
	trail.Brightness = brightness;
	trail.FaceCamera = true;
	trail.Parent = paper;
}

interface Flight {
	paper: Part;
	done: boolean;
}
const livePapers = new Map<number, Flight>();

/** 收掉一張飛行中的符：紙立刻消失，光尾和星火留一下散開。 */
function retirePaper(flight: Flight): void {
	flight.done = true;
	const paper = flight.paper;
	paper.Transparency = 1;
	for (const c of paper.GetChildren()) {
		if (c.IsA("ParticleEmitter")) c.Enabled = false;
		else if (c.IsA("SurfaceGui") || c.IsA("PointLight")) c.Destroy();
	}
	task.delay(LINGER, () => paper.Destroy());
}

/** 符爆開：符陣光圈、星火四射、碎紙飄散。 */
function paperBurst(parent: Instance, at: Vector3): void {
	const low = lowFx();
	const base = fxPart(parent, "PaperBurst", new Vector3(0.2, 0.2, 0.2), GOLD, Enum.Material.SmoothPlastic, 1);
	base.CFrame = new CFrame(at);

	const stars = starEmitter(base, 0.95);
	stars.Enabled = false;
	stars.Speed = new NumberRange(9, 20);
	stars.Drag = 5;
	stars.Emit(low ? 8 : 18);

	const flash = haloEmitter(base, 6.5);
	flash.Enabled = false;
	flash.Transparency = curve([0, 0.1], [1, 1]);
	flash.Emit(1);

	const gui = new Instance("BillboardGui");
	gui.Name = "BurstRune";
	gui.Size = UDim2.fromScale(1.4, 1.4); // 比例即 studs
	gui.LightInfluence = 0;
	gui.Brightness = 2.2;
	gui.Parent = base;
	const rune = new Instance("ImageLabel");
	rune.Size = UDim2.fromScale(1, 1);
	rune.BackgroundTransparency = 1;
	rune.Image = RUNE_TEXTURE;
	rune.ImageColor3 = GOLD;
	rune.Parent = gui;
	TweenService.Create(gui, new TweenInfo(0.34, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Size: UDim2.fromScale(5.2, 5.2) }).Play();
	TweenService.Create(rune, new TweenInfo(0.42, Enum.EasingStyle.Quad, Enum.EasingDirection.In), { ImageTransparency: 1, Rotation: 110, ImageColor3: BOLT_GLOW }).Play();

	// 碎紙用小零件，紙才會翻面反光。
	for (let i = 0; i < (low ? 0 : 5); i++) {
		const bit = fxPart(parent, "PaperBit", new Vector3(0.26, 0.03, 0.4), i % 2 === 0 ? PAPER : AMBER, Enum.Material.Neon, 0);
		bit.CFrame = new CFrame(at);
		const out = new Vector3((math.random() - 0.5) * 6, math.random() * 2.4 - 0.4, (math.random() - 0.5) * 6);
		const goal = new CFrame(at.add(out)).mul(CFrame.Angles(math.random() * 9, math.random() * 9, math.random() * 9));
		TweenService.Create(bit, new TweenInfo(LINGER, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { CFrame: goal, Transparency: 1 }).Play();
		task.delay(LINGER, () => bit.Destroy());
	}
	if (!low) {
		const light = new Instance("PointLight");
		light.Color = GOLD;
		light.Brightness = 3;
		light.Range = 11;
		light.Parent = base;
		TweenService.Create(light, new TweenInfo(0.3), { Brightness: 0 }).Play();
	}
	task.delay(0.8, () => base.Destroy());
}

/** 飛行中的符，飛完或被 burstTalisman 引爆。onEnd 只在飛到底時呼叫（命中音由命中訊息播）。 */
export function playTalisman(parent: Instance, origin: Vector3, endPos: Vector3, speed: number, id: number | undefined, onEnd: () => void): void {
	const delta = endPos.sub(origin);
	if (delta.Magnitude < 0.2) return;
	const dir = delta.Unit;
	const travel = math.max(0.04, delta.Magnitude / math.max(10, speed));
	const low = lowFx();
	const paper = makeTalisman(parent, 1);
	paper.CFrame = CFrame.lookAt(origin, origin.add(dir));
	// 外層橘金轉紫的寬光尾，中間一條細的白金亮芯。場地很亮，太白會把符紙吃掉。
	ribbon(paper, 0.42, new ColorSequence([
		new ColorSequenceKeypoint(0, AMBER), new ColorSequenceKeypoint(0.35, Color3.fromRGB(226, 84, 120)), new ColorSequenceKeypoint(1, VIOLET),
	]), 0.32, 0.35, 0.55, 1);
	ribbon(paper, 0.08, new ColorSequence(BOLT_CORE, GOLD), 0.2, 0.1, 0.8, 1.3);
	haloEmitter(paper, 2.4);
	const stars = starEmitter(paper, 0.8);
	stars.Rate = low ? 14 : 34;
	stars.Emit(low ? 2 : 5);
	if (!low) {
		const light = new Instance("PointLight");
		light.Color = GOLD;
		light.Brightness = 1.4;
		light.Range = 7;
		light.Parent = paper;
	}
	const flight: Flight = { paper, done: false };
	if (id !== undefined) livePapers.set(id, flight);

	const startedAt = os.clock();
	const conn = RunService.Heartbeat.Connect(() => {
		if (flight.done || !paper.Parent) return conn.Disconnect();
		const t = os.clock() - startedAt;
		const pos = origin.Lerp(endPos, math.clamp(t / travel, 0, 1));
		// 沿飛行軸左右搖擺，看起來是紙不是飛鏢；紙面同時金白閃爍。
		paper.CFrame = CFrame.lookAt(pos, pos.add(dir)).mul(CFrame.Angles(0, 0, math.sin(t * 16) * 0.5));
		paper.Color = PAPER.Lerp(AMBER, 0.35 + 0.35 * math.sin(t * 40));
		if (t < travel) return;
		conn.Disconnect();
		if (id !== undefined) livePapers.delete(id);
		retirePaper(flight);
		paperBurst(parent, endPos);
		onEnd();
	});
}

/** 伺服器通知命中：符立刻在命中點爆開。不是飛符（沒有這個編號）就回傳 false。 */
export function burstTalisman(parent: Instance, id: number, at: Vector3): boolean {
	const flight = livePapers.get(id);
	if (!flight) return false;
	livePapers.delete(id);
	retirePaper(flight);
	paperBurst(parent, at);
	return true;
}

/** 妖風遁：一團黃煙。 */
export function playYellowSmoke(parent: Instance, at: Vector3): void {
	const base = fxPart(parent, "ZhangjiaoSmoke", new Vector3(3, 4, 3), SMOKE, Enum.Material.SmoothPlastic, 1);
	base.CFrame = new CFrame(at);
	const smoke = new Instance("ParticleEmitter");
	smoke.Texture = SMOKE_TEXTURE;
	smoke.Color = new ColorSequence(SMOKE, Color3.fromRGB(120, 92, 48));
	smoke.Size = new NumberSequence([new NumberSequenceKeypoint(0, 2.4), new NumberSequenceKeypoint(1, 6)]);
	smoke.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.15), new NumberSequenceKeypoint(0.5, 0.45), new NumberSequenceKeypoint(1, 1)]);
	smoke.Lifetime = new NumberRange(0.6, 1.1);
	smoke.Speed = new NumberRange(3, 8);
	smoke.SpreadAngle = new Vector2(180, 180);
	smoke.Rotation = new NumberRange(0, 360);
	smoke.RotSpeed = new NumberRange(-60, 60);
	smoke.Drag = 2;
	smoke.Enabled = false;
	smoke.Parent = base;
	smoke.Emit(26);
	task.delay(1.2, () => base.Destroy());
}

interface HealBar {
	gui: BillboardGui;
	fill: Frame;
	label: TextLabel;
	conn: RBXScriptConnection;
}
const healBars = new Map<Model, HealBar>();

function dropHealBar(boss: Model): HealBar | undefined {
	const bar = healBars.get(boss);
	if (!bar) return undefined;
	healBars.delete(boss);
	bar.conn.Disconnect();
	return bar;
}

/** 喝符水：頭上的綠色讀條，提示玩家打他可以中斷。 */
export function startHealBar(boss: Model, duration: number): void {
	dropHealBar(boss)?.gui.Destroy();
	const head = boss.FindFirstChild("Head");
	if (!head?.IsA("BasePart")) return;
	const gui = new Instance("BillboardGui");
	gui.Name = "ZhangjiaoHeal";
	gui.Size = UDim2.fromOffset(210, 46);
	gui.StudsOffsetWorldSpace = new Vector3(0, 5.2 * math.max(1, boss.GetScale()), 0);
	gui.AlwaysOnTop = true;
	gui.MaxDistance = 120;
	gui.LightInfluence = 0;
	gui.Adornee = head;
	const label = new Instance("TextLabel");
	label.Size = new UDim2(1, 0, 0, 24);
	label.BackgroundTransparency = 1;
	label.Font = Enum.Font.GothamBlack;
	label.TextSize = 18;
	label.TextColor3 = HEAL;
	label.TextStrokeTransparency = 0.25;
	label.Text = "喝符水！快打斷他";
	label.Parent = gui;
	const back = new Instance("Frame");
	back.Position = UDim2.fromOffset(0, 28);
	back.Size = new UDim2(1, 0, 0, 12);
	back.BackgroundColor3 = Color3.fromRGB(28, 22, 16);
	back.BackgroundTransparency = 0.2;
	back.BorderSizePixel = 0;
	new Instance("UICorner", back).CornerRadius = new UDim(1, 0);
	back.Parent = gui;
	const fill = new Instance("Frame");
	fill.Size = UDim2.fromScale(0, 1);
	fill.BackgroundColor3 = HEAL;
	fill.BorderSizePixel = 0;
	new Instance("UICorner", fill).CornerRadius = new UDim(1, 0);
	fill.Parent = back;
	gui.Parent = head;
	const startedAt = os.clock();
	const conn = RunService.RenderStepped.Connect(() => {
		const t = os.clock() - startedAt;
		fill.Size = UDim2.fromScale(math.clamp(t / duration, 0, 1), 1);
		// 完成或中斷的訊息沒收到（離得太遠）時自行收掉。
		if (!gui.Parent || t > duration + 1) dropHealBar(boss)?.gui.Destroy();
	});
	healBars.set(boss, { gui, fill, label, conn });
}

/** 還在喝（讀條還在，而且人還活著）。 */
export function isDrinking(boss: Model): boolean {
	return healBars.has(boss) && (boss.FindFirstChildOfClass("Humanoid")?.Health ?? 0) > 0;
}

/** 讀條結束。broken：被打斷。 */
export function endHealBar(boss: Model, broken: boolean): void {
	const bar = dropHealBar(boss);
	if (!bar) return;
	const color = broken ? Color3.fromRGB(255, 196, 70) : HEAL;
	bar.label.Text = broken ? "打斷了！趁現在" : "符水回血！";
	bar.label.TextColor3 = color;
	bar.fill.BackgroundColor3 = color;
	task.delay(0.9, () => bar.gui.Destroy());
}

/** 離開副本時清乾淨。 */
export function clearZhangjiaoFx(): void {
	for (const [, flight] of livePapers) {
		flight.done = true;
		flight.paper.Destroy();
	}
	livePapers.clear();
	for (const [, bar] of healBars) {
		bar.conn.Disconnect();
		bar.gui.Destroy();
	}
	healBars.clear();
}
