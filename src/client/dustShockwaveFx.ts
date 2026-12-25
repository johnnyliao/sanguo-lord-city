// 客戶端：Boss 級貼地揚塵震波。
// 層次：爆心金白閃光＋短促衝擊柱 → 地面焦印＋放射裂紋 → 三層高速外擴氣浪環 →
// 雙層內外圈交錯翻湧的厚實塵牆＋貼地翻滾煙霧粒子 → 大塊棱角碎石高初速拋飛、落地回彈。
// 全件 Anchored=true、無碰撞／無查詢／無觸碰／無陰影；手機自動減量，播完徹底銷毀並於無活躍震波時斷開 RenderStepped。
const RunService = game.GetService("RunService");
const UserInputService = game.GetService("UserInputService");
const Workspace = game.GetService("Workspace");

const SMOKE_TEXTURE = "rbxasset://textures/particles/smoke_main.dds";
const SPARK_TEXTURE = "rbxasset://textures/particles/sparkles_main.dds";
const IS_TOUCH = UserInputService.TouchEnabled;

const DUST_LIGHT = Color3.fromRGB(206, 172, 124);
const DUST_MID = Color3.fromRGB(172, 138, 96);
const DUST_DARK = Color3.fromRGB(132, 106, 74);
const FLASH_CORE = Color3.fromRGB(255, 250, 226);
const FLASH_GOLD = Color3.fromRGB(255, 214, 132);
const RING_LEAD = Color3.fromRGB(255, 252, 240);
const RING_MAIN = Color3.fromRGB(255, 206, 118);
const RING_DUST = Color3.fromRGB(214, 178, 126);
const SCORCH = Color3.fromRGB(34, 26, 22);
const CRACK = Color3.fromRGB(26, 20, 18);
const ROCK_LIGHT = Color3.fromRGB(128, 112, 92);
const ROCK_DARK = Color3.fromRGB(78, 66, 56);
const ROCK_EMBER = Color3.fromRGB(255, 126, 52);

const FLASH_SECONDS = 0.14;
const CRACK_HOLD = 0.6;
const CRACK_FADE = 0.4;

interface DustPuff {
	part: Part;
	dirX: number;
	dirZ: number;
	startR: number;
	endR: number;
	baseSize: number;
	peakLift: number;
	spinY: number;
	delay: number;
	inner: boolean;
}

interface FlyingRock {
	part: Part;
	origin: Vector3;
	vel: Vector3;
	rot0: CFrame;
	spin: Vector3;
	gravity: number;
	halfH: number;
	landAt: number;
}

interface WaveRing {
	part: Part;
	delay: number;
	duration: number;
	startScale: number;
	endScale: number;
	baseTrans: number;
	thickness: number;
}

interface CrackMark {
	part: Part;
	baseTrans: number;
}

interface ActiveShockwave {
	folder: Folder;
	floorY: number;
	centerX: number;
	centerZ: number;
	radius: number;
	power: number;
	startedAt: number;
	duration: number;
	flashBall: Part;
	flashPillar: Part;
	flashLight: PointLight;
	marks: CrackMark[];
	rings: WaveRing[];
	puffs: DustPuff[];
	rocks: FlyingRock[];
}

const fxRoot = new Instance("Folder");
fxRoot.Name = "DustShockwaveFx";
fxRoot.Parent = Workspace;

const active: ActiveShockwave[] = [];
let stepConn: RBXScriptConnection | undefined;

function makePart(
	name: string,
	parent: Instance,
	size: Vector3,
	color: Color3,
	material: Enum.Material,
	trans: number,
	shape?: Enum.PartType,
): Part {
	const p = new Instance("Part");
	p.Name = name;
	p.Anchored = true;
	p.CanCollide = false;
	p.CanQuery = false;
	p.CanTouch = false;
	p.CastShadow = false;
	p.Material = material;
	p.Color = color;
	p.Transparency = trans;
	p.Size = size;
	if (shape !== undefined) p.Shape = shape;
	p.Parent = parent;
	return p;
}

const FLAT_CYLINDER = CFrame.Angles(0, 0, math.pi / 2);

function stopLoopIfIdle(): void {
	if (active.size() === 0 && stepConn !== undefined) {
		stepConn.Disconnect();
		stepConn = undefined;
	}
}

/** 快爆慢散：前段急衝外擴。 */
function easeOutCubic(t: number): number {
	return 1 - math.pow(1 - t, 3);
}

function stepFlash(sw: ActiveShockwave, elapsed: number): void {
	const ft = elapsed / FLASH_SECONDS;
	if (ft >= 1) {
		sw.flashBall.Transparency = 1;
		sw.flashPillar.Transparency = 1;
		if (sw.flashLight.Enabled) sw.flashLight.Enabled = false;
		return;
	}
	const grow = easeOutCubic(ft);
	const r = sw.radius;
	const ballD = r * (0.18 + 0.62 * grow) * math.sqrt(sw.power);
	sw.flashBall.Size = new Vector3(ballD, ballD, ballD);
	sw.flashBall.Transparency = 0.02 + 0.98 * ft * ft;
	const pillarH = (2.5 + r * 0.42) * sw.power * (0.35 + 0.65 * grow);
	const pillarD = r * (0.16 + 0.2 * grow);
	sw.flashPillar.Size = new Vector3(pillarH, pillarD, pillarD);
	sw.flashPillar.CFrame = new CFrame(sw.centerX, sw.floorY + pillarH / 2, sw.centerZ).mul(FLAT_CYLINDER);
	sw.flashPillar.Transparency = 0.12 + 0.88 * ft;
	sw.flashLight.Brightness = 6 * sw.power * (1 - ft);
}

function stepMarks(sw: ActiveShockwave, elapsed: number): void {
	const fade = elapsed <= CRACK_HOLD ? 0 : math.clamp((elapsed - CRACK_HOLD) / CRACK_FADE, 0, 1);
	for (const m of sw.marks) {
		m.part.Transparency = m.baseTrans + (1 - m.baseTrans) * fade;
	}
}

function stepRings(sw: ActiveShockwave, elapsed: number): void {
	for (const ring of sw.rings) {
		const rt = (elapsed - ring.delay) / ring.duration;
		if (rt < 0) continue;
		if (rt >= 1) {
			ring.part.Transparency = 1;
			continue;
		}
		const e = easeOutCubic(rt);
		const d = sw.radius * (ring.startScale + (ring.endScale - ring.startScale) * e);
		ring.part.Size = new Vector3(ring.thickness * (1 - 0.55 * rt), d, d);
		ring.part.Transparency = ring.baseTrans + (1 - ring.baseTrans) * math.pow(rt, 1.6);
	}
}

function stepPuffs(sw: ActiveShockwave, elapsed: number, t: number): void {
	for (const puff of sw.puffs) {
		const lt = math.clamp((elapsed - puff.delay) / (sw.duration - puff.delay), 0, 1);
		const rush = easeOutCubic(lt);
		// 後半段慢浮：高度在前 35% 衝到頂，之後緩慢回落。
		const arch = lt < 0.35 ? math.sin((lt / 0.35) * math.pi * 0.5) : 1 - 0.45 * ((lt - 0.35) / 0.65);
		const dist = puff.startR + (puff.endR - puff.startR) * rush;
		const grow = 0.62 + 0.62 * math.sqrt(lt);
		const s = puff.baseSize * grow;
		const height = s * (puff.inner ? 1.02 : 0.86) * (0.8 + 0.2 * arch);
		const y = sw.floorY + height * 0.42 + puff.peakLift * arch;
		puff.part.Size = new Vector3(s * 1.2, height, s * 1.2);
		puff.part.CFrame = new CFrame(sw.centerX + puff.dirX * dist, y, sw.centerZ + puff.dirZ * dist).mul(
			CFrame.Angles(0, puff.spinY + elapsed * (puff.inner ? 1.9 : 1.2), 0),
		);
		const fadeStart = 0.42;
		const fade = lt <= fadeStart ? 0 : (lt - fadeStart) / (1 - fadeStart);
		puff.part.Transparency = math.clamp(0.14 + 0.86 * math.pow(fade, 1.25) + 0.04 * t, 0, 1);
	}
}

function stepRocks(sw: ActiveShockwave, elapsed: number, t: number): void {
	const rockTrans = t < 0.62 ? 0 : (t - 0.62) / 0.38;
	for (const rock of sw.rocks) {
		let tau = elapsed;
		let vy = rock.vel.Y;
		let y0 = rock.origin.Y;
		let bounceScale = 1;
		if (rock.landAt > 0 && elapsed > rock.landAt) {
			// 落地回彈：以較小的垂直速度再彈一次。
			tau = elapsed - rock.landAt;
			vy = math.abs(rock.vel.Y - rock.gravity * rock.landAt) * 0.32;
			y0 = sw.floorY + rock.halfH;
			bounceScale = 0.8;
		}
		const travel = rock.landAt > 0 && elapsed > rock.landAt ? rock.landAt + tau * bounceScale : elapsed;
		const rx = rock.origin.X + rock.vel.X * travel;
		const rz = rock.origin.Z + rock.vel.Z * travel;
		const ry = math.max(sw.floorY + rock.halfH, y0 + vy * tau - 0.5 * rock.gravity * tau * tau);
		rock.part.CFrame = new CFrame(rx, ry, rz)
			.mul(rock.rot0)
			.mul(CFrame.Angles(rock.spin.X * elapsed, rock.spin.Y * elapsed, rock.spin.Z * elapsed));
		rock.part.Transparency = math.clamp(rockTrans, 0, 1);
	}
}

function stepAll(): void {
	const now = os.clock();
	for (let i = active.size() - 1; i >= 0; i--) {
		const sw = active[i];
		const elapsed = now - sw.startedAt;
		if (!sw.folder.Parent || elapsed >= sw.duration) {
			if (sw.folder.Parent) sw.folder.Destroy();
			active.unorderedRemove(i);
			continue;
		}
		const t = math.clamp(elapsed / sw.duration, 0, 1);
		stepFlash(sw, elapsed);
		stepMarks(sw, elapsed);
		stepRings(sw, elapsed);
		stepPuffs(sw, elapsed, t);
		stepRocks(sw, elapsed, t);
	}
	stopLoopIfIdle();
}

function ensureLoop(): void {
	if (stepConn !== undefined) return;
	stepConn = RunService.RenderStepped.Connect(stepAll);
}

function emitGroundSmoke(parent: Folder, sw: { floorY: number; centerX: number; centerZ: number }, radius: number, intensity: number): void {
	const emitterPart = makePart(
		"SmokeOrigin",
		parent,
		new Vector3(math.max(2, radius * 0.8), 0.2, math.max(2, radius * 0.8)),
		DUST_LIGHT,
		Enum.Material.SmoothPlastic,
		1,
	);
	emitterPart.CFrame = new CFrame(sw.centerX, sw.floorY + 0.3, sw.centerZ);

	const smoke = new Instance("ParticleEmitter");
	smoke.Texture = SMOKE_TEXTURE;
	smoke.Color = new ColorSequence([
		new ColorSequenceKeypoint(0, DUST_LIGHT),
		new ColorSequenceKeypoint(0.55, DUST_MID),
		new ColorSequenceKeypoint(1, DUST_DARK),
	]);
	const sizeMul = math.clamp(0.9 + radius * 0.07, 1.0, 2.6) * math.clamp(intensity, 0.7, 1.5);
	smoke.Size = new NumberSequence([
		new NumberSequenceKeypoint(0, 1.4 * sizeMul),
		new NumberSequenceKeypoint(0.35, 3.4 * sizeMul),
		new NumberSequenceKeypoint(1, 4.8 * sizeMul),
	]);
	smoke.Transparency = new NumberSequence([
		new NumberSequenceKeypoint(0, 0.22),
		new NumberSequenceKeypoint(0.55, 0.5),
		new NumberSequenceKeypoint(1, 1),
	]);
	smoke.Lifetime = new NumberRange(0.75, 1.15);
	smoke.Speed = new NumberRange(radius * 1.1, radius * 2.0);
	smoke.Drag = 3.6;
	smoke.SpreadAngle = new Vector2(86, 86);
	smoke.EmissionDirection = Enum.NormalId.Top;
	smoke.RotSpeed = new NumberRange(-120, 120);
	smoke.Rotation = new NumberRange(0, 360);
	smoke.Rate = 0;
	smoke.Parent = emitterPart;
	smoke.Emit(math.max(8, math.floor((IS_TOUCH ? 16 : 32) * math.clamp(intensity, 0.7, 1.5))));

	// 爆心向上噴起的塵柱（少量，手機減半）
	const plume = smoke.Clone();
	plume.SpreadAngle = new Vector2(28, 28);
	plume.Speed = new NumberRange(radius * 0.6, radius * 1.1);
	plume.Lifetime = new NumberRange(0.5, 0.8);
	plume.Parent = emitterPart;
	plume.Emit(IS_TOUCH ? 4 : 9);

	// 爆心火星
	const spark = new Instance("ParticleEmitter");
	spark.Texture = SPARK_TEXTURE;
	spark.Color = new ColorSequence(FLASH_GOLD, ROCK_EMBER);
	spark.Size = new NumberSequence([new NumberSequenceKeypoint(0, 0.55), new NumberSequenceKeypoint(1, 0)]);
	spark.LightEmission = 1;
	spark.Lifetime = new NumberRange(0.25, 0.45);
	spark.Speed = new NumberRange(radius * 0.9, radius * 1.8);
	spark.SpreadAngle = new Vector2(70, 70);
	spark.Acceleration = new Vector3(0, -40, 0);
	spark.Rate = 0;
	spark.Parent = emitterPart;
	spark.Emit(IS_TOUCH ? 6 : 14);
}

function buildFlash(folder: Folder, cx: number, floorY: number, cz: number, r: number, power: number): [Part, Part, PointLight] {
	const ball = makePart("CoreFlash", folder, new Vector3(r * 0.2, r * 0.2, r * 0.2), FLASH_CORE, Enum.Material.Neon, 0.02, Enum.PartType.Ball);
	ball.CFrame = new CFrame(cx, floorY + r * 0.16 * power + 0.6, cz);
	const pillar = makePart("CorePillar", folder, new Vector3(1, 1, 1), FLASH_GOLD, Enum.Material.Neon, 0.12, Enum.PartType.Cylinder);
	pillar.CFrame = new CFrame(cx, floorY + 1, cz).mul(FLAT_CYLINDER);
	const light = new Instance("PointLight");
	light.Color = FLASH_GOLD;
	light.Brightness = 6 * power;
	light.Range = math.clamp(r * 1.6, 12, 36);
	light.Shadows = false;
	light.Parent = ball;
	return [ball, pillar, light];
}

function buildMarks(folder: Folder, cx: number, floorY: number, cz: number, r: number, power: number): CrackMark[] {
	const marks: CrackMark[] = [];
	const scorchD = r * 0.95;
	const scorch = makePart("Scorch", folder, new Vector3(0.05, scorchD, scorchD), SCORCH, Enum.Material.SmoothPlastic, 0.18, Enum.PartType.Cylinder);
	scorch.CFrame = new CFrame(cx, floorY + 0.04, cz).mul(FLAT_CYLINDER);
	marks.push({ part: scorch, baseTrans: 0.18 });
	const glowD = r * 0.42;
	const glow = makePart("ScorchCore", folder, new Vector3(0.05, glowD, glowD), Color3.fromRGB(120, 52, 24), Enum.Material.Neon, 0.45, Enum.PartType.Cylinder);
	glow.CFrame = new CFrame(cx, floorY + 0.055, cz).mul(FLAT_CYLINDER);
	marks.push({ part: glow, baseTrans: 0.45 });

	const crackCount = IS_TOUCH ? 6 : math.clamp(math.floor(6 + r * 0.2 * power), 6, 10);
	for (let i = 0; i < crackCount; i++) {
		const a = ((i + (math.random() - 0.5) * 0.5) * math.pi * 2) / crackCount;
		const len = r * (0.45 + math.random() * 0.45) * math.sqrt(power);
		const inner = r * 0.14;
		const mid = inner + len / 2;
		const w = (0.28 + math.random() * 0.3) * math.sqrt(power);
		const crack = makePart(`Crack${i + 1}`, folder, new Vector3(w, 0.05, len), CRACK, Enum.Material.SmoothPlastic, 0.08);
		// 讓裂紋長軸沿放射方向：以 lookAt 對準外側
		const from = new Vector3(cx + math.cos(a) * mid, floorY + 0.065, cz + math.sin(a) * mid);
		const to = new Vector3(cx + math.cos(a) * (mid + 1), floorY + 0.065, cz + math.sin(a) * (mid + 1));
		crack.CFrame = CFrame.lookAt(from, to);
		marks.push({ part: crack, baseTrans: 0.08 });
	}
	return marks;
}

function buildRings(folder: Folder, cx: number, floorY: number, cz: number, r: number): WaveRing[] {
	const defs = [
		{ name: "WaveLead", color: RING_LEAD, mat: Enum.Material.Neon, delay: 0, duration: 0.3, startScale: 0.25, endScale: 2.35, baseTrans: 0.05, thickness: 0.16, y: 0.1 },
		{ name: "WaveMain", color: RING_MAIN, mat: Enum.Material.Neon, delay: 0.03, duration: 0.5, startScale: 0.2, endScale: 2.0, baseTrans: 0.12, thickness: 0.42, y: 0.16 },
		{ name: "WaveDust", color: RING_DUST, mat: Enum.Material.SmoothPlastic, delay: 0.08, duration: 0.66, startScale: 0.3, endScale: 2.2, baseTrans: 0.3, thickness: 0.22, y: 0.22 },
	];
	const rings: WaveRing[] = [];
	for (const d of defs) {
		const part = makePart(d.name, folder, new Vector3(d.thickness, r * d.startScale, r * d.startScale), d.color, d.mat, d.baseTrans, Enum.PartType.Cylinder);
		part.CFrame = new CFrame(cx, floorY + d.y, cz).mul(FLAT_CYLINDER);
		rings.push({ part, delay: d.delay, duration: d.duration, startScale: d.startScale, endScale: d.endScale, baseTrans: d.baseTrans, thickness: d.thickness });
	}
	return rings;
}

function buildPuffs(folder: Folder, r: number, power: number): DustPuff[] {
	const detailScale = IS_TOUCH ? 0.55 : 1;
	const outerCount = math.max(7, math.floor((14 + r * 0.35) * detailScale));
	const innerCount = math.max(5, math.floor((9 + r * 0.22) * detailScale));
	const puffs: DustPuff[] = [];
	// 塵牆高度目標 3.5～5.5 studs（Boss 半徑越大越高），以 baseSize 控制。
	const wallH = math.clamp(2.4 + r * 0.16, 3.0, 5.5) * math.clamp(power, 0.8, 1.35);
	const outerBase = wallH * 0.98;
	const innerBase = wallH * 0.8;
	const add = (i: number, count: number, inner: boolean) => {
		const angle = ((i + (inner ? 0.5 : 0) + (math.random() - 0.5) * 0.35) * math.pi * 2) / count;
		const base = (inner ? innerBase : outerBase) * (0.85 + math.random() * 0.3);
		const color = inner ? (i % 2 === 0 ? DUST_MID : DUST_DARK) : i % 2 === 0 ? DUST_LIGHT : DUST_MID;
		const part = makePart(`Dust${inner ? "In" : "Out"}${i + 1}`, folder, new Vector3(base, base, base), color, Enum.Material.SmoothPlastic, 1, Enum.PartType.Ball);
		puffs.push({
			part,
			dirX: math.cos(angle),
			dirZ: math.sin(angle),
			startR: r * (inner ? 0.1 + math.random() * 0.08 : 0.2 + math.random() * 0.1),
			endR: r * (inner ? 0.62 + math.random() * 0.14 : 1.02 + math.random() * 0.2),
			baseSize: base,
			peakLift: (inner ? 0.9 : 0.45) * power + math.random() * 0.5,
			spinY: math.random() * math.pi * 2,
			delay: inner ? 0.05 : 0,
			inner,
		});
	};
	for (let i = 0; i < outerCount; i++) add(i, outerCount, false);
	for (let i = 0; i < innerCount; i++) add(i, innerCount, true);
	return puffs;
}

function buildRocks(folder: Folder, cx: number, floorY: number, cz: number, r: number, power: number): FlyingRock[] {
	const detailScale = IS_TOUCH ? 0.55 : 1;
	const rockCount = math.max(6, math.floor((12 + r * 0.35) * detailScale));
	const rocks: FlyingRock[] = [];
	for (let i = 0; i < rockCount; i++) {
		const angle = ((i + (math.random() - 0.5) * 0.45) * math.pi * 2) / rockCount;
		const chunk = (0.55 + math.random() * 0.7) * math.sqrt(power) * math.clamp(0.8 + r * 0.02, 0.85, 1.3);
		const sx = chunk * (0.8 + math.random() * 0.5);
		const sy = chunk * (0.6 + math.random() * 0.45);
		const sz = chunk * (0.8 + math.random() * 0.5);
		const ember = i % 5 === 0;
		const part = makePart(
			`Rock${i + 1}`,
			folder,
			new Vector3(sx, sy, sz),
			ember ? ROCK_EMBER : i % 2 === 0 ? ROCK_LIGHT : ROCK_DARK,
			ember ? Enum.Material.Neon : Enum.Material.Slate,
			0,
		);
		const startR = r * (0.1 + math.random() * 0.2);
		const halfH = math.min(sx, sy, sz) * 0.5;
		const origin = new Vector3(cx + math.cos(angle) * startR, floorY + halfH + 0.2, cz + math.sin(angle) * startR);
		const hSpeed = r * (1.05 + math.random() * 0.75) * math.clamp(power, 0.8, 1.4);
		const vSpeed = (17 + math.random() * 12) * math.clamp(power, 0.85, 1.4);
		const gravity = 62 + math.random() * 16;
		const rot0 = CFrame.Angles(math.random() * 6, math.random() * 6, math.random() * 6);
		part.CFrame = new CFrame(origin).mul(rot0);
		// 落地時間：解 y0 + v t - g t^2 / 2 = floor + halfH
		const drop = origin.Y - (floorY + halfH);
		const landAt = (vSpeed + math.sqrt(vSpeed * vSpeed + 2 * gravity * drop)) / gravity;
		rocks.push({
			part,
			origin,
			vel: new Vector3(math.cos(angle) * hSpeed, vSpeed, math.sin(angle) * hSpeed),
			rot0,
			spin: new Vector3((math.random() - 0.5) * 26, (math.random() - 0.5) * 26, (math.random() - 0.5) * 26),
			gravity,
			halfH,
			landAt,
		});
	}
	return rocks;
}

/** 播放 Boss 級貼地揚塵震波（爆心閃光＋裂紋焦印＋三層氣浪＋雙層厚實塵牆＋拋飛碎石）。 */
export function playDustShockwave(pos: Vector3, radius: number, intensity = 1): void {
	const r = math.clamp(radius, 3, 28);
	const power = math.clamp(intensity, 0.6, 1.6);
	const folder = new Instance("Folder");
	folder.Name = "Shockwave";
	folder.Parent = fxRoot;

	const floorY = pos.Y;
	const cx = pos.X;
	const cz = pos.Z;
	const [flashBall, flashPillar, flashLight] = buildFlash(folder, cx, floorY, cz, r, power);
	const marks = buildMarks(folder, cx, floorY, cz, r, power);
	const rings = buildRings(folder, cx, floorY, cz, r);
	const puffs = buildPuffs(folder, r, power);
	const rocks = buildRocks(folder, cx, floorY, cz, r, power);
	emitGroundSmoke(folder, { floorY, centerX: cx, centerZ: cz }, r, power);

	const duration = math.clamp(1.05 + power * 0.12, 1.05, 1.3);
	active.push({
		folder,
		floorY,
		centerX: cx,
		centerZ: cz,
		radius: r,
		power,
		startedAt: os.clock(),
		duration,
		flashBall,
		flashPillar,
		flashLight,
		marks,
		rings,
		puffs,
		rocks,
	});
	ensureLoop();
}
