// 客戶端：貼地揚塵震波（黃土塵霧擴散環＋貼地氣浪圈＋短壽命無碰撞飛濺碎石）。
// 全件 Anchored=true、無碰撞／無查詢／無觸碰／無陰影；手機自動減量，播完徹底銷毀並於無活躍震波時斷開 RenderStepped。
const RunService = game.GetService("RunService");
const UserInputService = game.GetService("UserInputService");
const Workspace = game.GetService("Workspace");

const SMOKE_TEXTURE = "rbxasset://textures/particles/smoke_main.dds";
const IS_TOUCH = UserInputService.TouchEnabled;

const DUST_LIGHT = Color3.fromRGB(194, 158, 112);
const DUST_DARK = Color3.fromRGB(154, 122, 84);
const WAVE_OUTER = Color3.fromRGB(246, 226, 184);
const WAVE_INNER = Color3.fromRGB(224, 184, 120);
const ROCK_LIGHT = Color3.fromRGB(122, 106, 88);
const ROCK_DARK = Color3.fromRGB(88, 76, 64);

interface DustPuff {
	part: Part;
	dirX: number;
	dirZ: number;
	startR: number;
	endR: number;
	baseSize: number;
	peakLift: number;
	spinY: number;
}

interface FlyingRock {
	part: Part;
	origin: Vector3;
	vel: Vector3;
	rot0: CFrame;
	spin: Vector3;
	gravity: number;
}

interface ActiveShockwave {
	folder: Folder;
	center: Vector3;
	radius: number;
	startedAt: number;
	duration: number;
	waveDuration: number;
	outerRing: Part;
	innerRing: Part;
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

function stopLoopIfIdle(): void {
	if (active.size() === 0 && stepConn !== undefined) {
		stepConn.Disconnect();
		stepConn = undefined;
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
		const easeOut = 1 - (1 - t) * (1 - t);
		const easeCubic = 1 - math.pow(1 - t, 3);

		// 1. 貼地氣浪圈
		const wt = math.clamp(elapsed / sw.waveDuration, 0, 1);
		const wEase = 1 - (1 - wt) * (1 - wt);
		if (wt < 1) {
			const outerD = sw.radius * (0.45 + 1.75 * wEase);
			sw.outerRing.Size = new Vector3(0.14, outerD, outerD);
			sw.outerRing.Transparency = 0.22 + 0.78 * wt;
			const innerD = sw.radius * (0.3 + 1.42 * wEase);
			sw.innerRing.Size = new Vector3(0.24, innerD, innerD);
			sw.innerRing.Transparency = 0.34 + 0.66 * wt;
		} else {
			sw.outerRing.Transparency = 1;
			sw.innerRing.Transparency = 1;
		}

		// 2. 貼地翻湧黃土塵霧環
		const puffScale = 0.55 + 0.95 * easeOut;
		const puffArch = math.sin(t * math.pi);
		const puffTrans = 0.28 + 0.72 * math.pow(t, 1.35);
		for (const puff of sw.puffs) {
			const dist = puff.startR + (puff.endR - puff.startR) * easeCubic;
			const s = puff.baseSize * puffScale;
			const y = sw.center.Y + s * 0.34 + puff.peakLift * puffArch;
			puff.part.Size = new Vector3(s * 1.15, s * (0.82 - 0.18 * t), s * 1.15);
			puff.part.CFrame = new CFrame(sw.center.X + puff.dirX * dist, y, sw.center.Z + puff.dirZ * dist).mul(
				CFrame.Angles(0, puff.spinY + elapsed * 1.4, 0),
			);
			puff.part.Transparency = puffTrans;
		}

		// 3. 拋物線飛濺碎石
		const rockTrans = t < 0.55 ? 0 : (t - 0.55) / 0.45;
		for (const rock of sw.rocks) {
			const rx = rock.origin.X + rock.vel.X * elapsed;
			const rz = rock.origin.Z + rock.vel.Z * elapsed;
			const ry = math.max(
				sw.center.Y + 0.14,
				rock.origin.Y + rock.vel.Y * elapsed - 0.5 * rock.gravity * elapsed * elapsed,
			);
			rock.part.CFrame = new CFrame(rx, ry, rz)
				.mul(rock.rot0)
				.mul(CFrame.Angles(rock.spin.X * elapsed, rock.spin.Y * elapsed, rock.spin.Z * elapsed));
			rock.part.Transparency = math.clamp(rockTrans, 0, 1);
		}
	}
	stopLoopIfIdle();
}

function ensureLoop(): void {
	if (stepConn !== undefined) return;
	stepConn = RunService.RenderStepped.Connect(stepAll);
}

function emitGroundSmoke(parent: Folder, center: Vector3, radius: number, intensity: number): void {
	const emitterPart = makePart(
		"SmokeOrigin",
		parent,
		new Vector3(math.max(2, radius * 0.7), 0.2, math.max(2, radius * 0.7)),
		DUST_LIGHT,
		Enum.Material.SmoothPlastic,
		1,
	);
	emitterPart.CFrame = new CFrame(center.X, center.Y + 0.22, center.Z);

	const smoke = new Instance("ParticleEmitter");
	smoke.Texture = SMOKE_TEXTURE;
	smoke.Color = new ColorSequence([
		new ColorSequenceKeypoint(0, DUST_LIGHT),
		new ColorSequenceKeypoint(0.65, DUST_DARK),
		new ColorSequenceKeypoint(1, Color3.fromRGB(130, 108, 82)),
	]);
	const sizeMul = math.clamp(0.75 + radius * 0.045, 0.85, 1.8) * math.clamp(intensity, 0.7, 1.45);
	smoke.Size = new NumberSequence([
		new NumberSequenceKeypoint(0, 0.9 * sizeMul),
		new NumberSequenceKeypoint(0.45, 2.1 * sizeMul),
		new NumberSequenceKeypoint(1, 3.1 * sizeMul),
	]);
	smoke.Transparency = new NumberSequence([
		new NumberSequenceKeypoint(0, 0.35),
		new NumberSequenceKeypoint(0.6, 0.62),
		new NumberSequenceKeypoint(1, 1),
	]);
	smoke.Lifetime = new NumberRange(0.45, 0.72);
	smoke.Speed = new NumberRange(radius * 0.75, radius * 1.45);
	smoke.Drag = 3.2;
	smoke.SpreadAngle = new Vector2(82, 82);
	smoke.EmissionDirection = Enum.NormalId.Top;
	smoke.RotSpeed = new NumberRange(-90, 90);
	smoke.Rate = 0;
	smoke.Parent = emitterPart;
	const emitCount = math.max(6, math.floor((IS_TOUCH ? 11 : 20) * math.clamp(intensity, 0.7, 1.4)));
	smoke.Emit(emitCount);
}

/** 播放貼地揚塵震波（黃土塵霧環＋擴散氣浪圈＋無碰撞飛濺碎石）。 */
export function playDustShockwave(pos: Vector3, radius: number, intensity = 1): void {
	const r = math.clamp(radius, 3, 28);
	const power = math.clamp(intensity, 0.6, 1.6);
	const folder = new Instance("Folder");
	folder.Name = "Shockwave";
	folder.Parent = fxRoot;

	const center = new Vector3(pos.X, pos.Y + 0.08, pos.Z);
	const ringCF = new CFrame(center.X, center.Y + 0.08, center.Z).mul(CFrame.Angles(0, 0, math.pi / 2));

	const outerRing = makePart(
		"WaveOuter",
		folder,
		new Vector3(0.14, r * 0.45, r * 0.45),
		WAVE_OUTER,
		Enum.Material.Neon,
		0.22,
		Enum.PartType.Cylinder,
	);
	outerRing.CFrame = ringCF;

	const innerRing = makePart(
		"WaveInner",
		folder,
		new Vector3(0.24, r * 0.3, r * 0.3),
		WAVE_INNER,
		Enum.Material.SmoothPlastic,
		0.34,
		Enum.PartType.Cylinder,
	);
	innerRing.CFrame = new CFrame(center.X, center.Y + 0.14, center.Z).mul(CFrame.Angles(0, 0, math.pi / 2));

	emitGroundSmoke(folder, center, r, power);

	const detailScale = IS_TOUCH ? 0.56 : 1;
	const puffCount = math.max(6, math.floor((12 + r * 0.28) * detailScale));
	const puffs: DustPuff[] = [];
	const basePuffSize = math.clamp(1.25 + r * 0.09, 1.35, 2.8) * math.sqrt(power);
	for (let i = 0; i < puffCount; i++) {
		const angle = ((i + (math.random() - 0.5) * 0.35) * math.pi * 2) / puffCount;
		const dirX = math.cos(angle);
		const dirZ = math.sin(angle);
		const color = i % 2 === 0 ? DUST_LIGHT : DUST_DARK;
		const s = basePuffSize * (0.82 + math.random() * 0.36);
		const part = makePart(
			`Dust${i + 1}`,
			folder,
			new Vector3(s, s * 0.8, s),
			color,
			Enum.Material.SmoothPlastic,
			0.28,
			Enum.PartType.Ball,
		);
		puffs.push({
			part,
			dirX,
			dirZ,
			startR: r * (0.18 + math.random() * 0.12),
			endR: r * (0.94 + math.random() * 0.18),
			baseSize: s,
			peakLift: (0.7 + math.random() * 0.85) * power,
			spinY: math.random() * math.pi * 2,
		});
	}

	const rockCount = math.max(5, math.floor((10 + r * 0.24) * detailScale));
	const rocks: FlyingRock[] = [];
	for (let i = 0; i < rockCount; i++) {
		const angle = ((i + (math.random() - 0.5) * 0.45) * math.pi * 2) / rockCount;
		const sx = (0.32 + math.random() * 0.34) * math.sqrt(power);
		const sy = (0.24 + math.random() * 0.28) * math.sqrt(power);
		const sz = (0.3 + math.random() * 0.34) * math.sqrt(power);
		const part = makePart(
			`Rock${i + 1}`,
			folder,
			new Vector3(sx, sy, sz),
			i % 2 === 0 ? ROCK_LIGHT : ROCK_DARK,
			Enum.Material.Slate,
			0,
		);
		const startR = r * (0.12 + math.random() * 0.22);
		const origin = new Vector3(center.X + math.cos(angle) * startR, center.Y + 0.24, center.Z + math.sin(angle) * startR);
		const hSpeed = (r * (0.82 + math.random() * 0.58)) * math.clamp(power, 0.8, 1.35);
		const vSpeed = (10 + math.random() * 8.5) * math.clamp(power, 0.85, 1.35);
		const rot0 = CFrame.Angles(math.random() * 6, math.random() * 6, math.random() * 6);
		part.CFrame = new CFrame(origin).mul(rot0);
		rocks.push({
			part,
			origin,
			vel: new Vector3(math.cos(angle) * hSpeed, vSpeed, math.sin(angle) * hSpeed),
			rot0,
			spin: new Vector3((math.random() - 0.5) * 14, (math.random() - 0.5) * 14, (math.random() - 0.5) * 14),
			gravity: 42 + math.random() * 14,
		});
	}

	const duration = math.clamp(0.68 + power * 0.09, 0.68, 0.84);
	active.push({
		folder,
		center,
		radius: r,
		startedAt: os.clock(),
		duration,
		waveDuration: 0.44,
		outerRing,
		innerRing,
		puffs,
		rocks,
	});
	ensureLoop();
}
