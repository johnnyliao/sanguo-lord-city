// 客戶端：織光護盾（GuardHP 防護罩）。
// 監聽本地與附近玩家（<= 120 studs）的 GuardHP 屬性：常駐冰藍 ForceField 球體＋兩道交錯旋轉亮青光環＋輕量星芒粒子。
// 受擊吸傷時亮起脈衝，破盾時播放碎裂擴散並徹底銷毀；無活躍護盾時自動斷開 RenderStepped（零閒置開銷）。
import { onShieldFlash } from "./fieldImpact";

const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const GuiService = game.GetService("GuiService");
const UserInputService = game.GetService("UserInputService");
const Workspace = game.GetService("Workspace");

const localPlayer = Players.LocalPlayer;
const IS_TOUCH = UserInputService.TouchEnabled;
const SPARKLE_TEXTURE = "rbxasset://textures/particles/sparkles_main.dds";

const CULL_DISTANCE = 120;
const BASE_SPHERE_SIZE = 6.8;
const BASE_SPHERE_TRANS = 0.38;
const RING_SEGMENTS = 8;
const RING_A_RADIUS = 3.72;
const RING_B_RADIUS = 3.94;
const RING_THICKNESS = 0.095;
const RING_BASE_TRANS = 0.18;

const SHIELD_ICE = Color3.fromRGB(115, 225, 255);
const SHIELD_FLASH = Color3.fromRGB(228, 252, 255);
const RING_CYAN = Color3.fromRGB(145, 244, 255);
const RING_PALE = Color3.fromRGB(205, 250, 255);

const RING_A_TILT = CFrame.Angles(math.rad(28), 0, math.rad(18));
const RING_B_TILT = CFrame.Angles(math.rad(-32), 0, math.rad(-22));

interface ShieldRig {
	player: Player;
	character: Model;
	folder: Folder;
	sphere: Part;
	ringA: Part[];
	ringB: Part[];
	emitter: ParticleEmitter;
	pulseUntil: number;
	phase: number;
	hidden: boolean;
}

interface ShatterShard {
	part: Part;
	origin: Vector3;
	vel: Vector3;
	rot0: CFrame;
	spin: Vector3;
}

interface ActiveShatter {
	folder: Folder;
	shell: Part;
	shards: ShatterShard[];
	startedAt: number;
	duration: number;
}

const fxRoot = new Instance("Folder");
fxRoot.Name = "AegisShieldFx";
fxRoot.Parent = Workspace;

const rigs = new Map<Player, ShieldRig>();
const shatters: ActiveShatter[] = [];
const playerConns = new Map<Player, RBXScriptConnection[]>();
const charConns = new Map<Player, RBXScriptConnection[]>();
const lastGuard = new Map<Player, number>();
let stepConn: RBXScriptConnection | undefined;

function makeFxPart(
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

function guardOf(p: Player): number {
	const v = p.GetAttribute("GuardHP");
	return typeIs(v, "number") && v > 0 ? v : 0;
}

function isPreviewHidden(p: Player): boolean {
	return p === localPlayer && p.GetAttribute("LookPreviewActive") === true;
}

function liveRootOf(char: Model | undefined): BasePart | undefined {
	if (!char || !char.Parent) return undefined;
	const hum = char.FindFirstChildOfClass("Humanoid");
	if (!hum || hum.Health <= 0) return undefined;
	const root = char.FindFirstChild("HumanoidRootPart");
	return root?.IsA("BasePart") ? root : undefined;
}

function stopLoopIfIdle(): void {
	if (rigs.size() === 0 && shatters.size() === 0 && stepConn !== undefined) {
		stepConn.Disconnect();
		stepConn = undefined;
	}
}

function positionRing(parts: Part[], center: Vector3, tilt: CFrame, radius: number, spinAngle: number, scale: number): void {
	const base = new CFrame(center).mul(tilt).mul(CFrame.Angles(0, spinAngle, 0));
	const r = radius * scale;
	const n = parts.size();
	for (let i = 0; i < n; i++) {
		const a = (i * math.pi * 2) / n;
		parts[i].CFrame = base.mul(new CFrame(math.cos(a) * r, 0, math.sin(a) * r)).mul(CFrame.Angles(0, -a, 0));
	}
}

function setRigVisible(rig: ShieldRig, visible: boolean): void {
	if (rig.hidden === !visible) return;
	rig.hidden = !visible;
	if (!visible) {
		rig.sphere.Transparency = 1;
		for (const p of rig.ringA) p.Transparency = 1;
		for (const p of rig.ringB) p.Transparency = 1;
		rig.emitter.Enabled = false;
	} else {
		rig.sphere.Transparency = BASE_SPHERE_TRANS;
		for (const p of rig.ringA) p.Transparency = RING_BASE_TRANS;
		for (const p of rig.ringB) p.Transparency = RING_BASE_TRANS + 0.04;
		rig.emitter.Enabled = true;
	}
}

function stepAll(): void {
	const now = os.clock();
	const reduced = GuiService.ReducedMotionEnabled;
	const localRoot = liveRootOf(localPlayer.Character);
	const camPos = Workspace.CurrentCamera?.CFrame.Position;
	const refPos = localRoot?.Position ?? camPos;

	// 更新常駐護盾
	const toRemove: Player[] = [];
	for (const [p, rig] of rigs) {
		if (!p.Parent || !rig.folder.Parent || p.Character !== rig.character || guardOf(p) <= 0) {
			toRemove.push(p);
			continue;
		}
		const root = liveRootOf(rig.character);
		if (!root) {
			toRemove.push(p);
			continue;
		}
		if (isPreviewHidden(p)) {
			setRigVisible(rig, false);
			continue;
		}
		if (p !== localPlayer && refPos !== undefined && root.Position.sub(refPos).Magnitude > CULL_DISTANCE) {
			setRigVisible(rig, false);
			continue;
		}
		setRigVisible(rig, true);

		const pulseLeft = rig.pulseUntil - now;
		const pulse = pulseLeft > 0 ? math.clamp(pulseLeft / 0.24, 0, 1) : 0;
		const breathe = reduced ? 0 : math.sin(now * 2.2 + rig.phase) * 0.02;
		const scale = 1 + breathe + pulse * 0.12;
		const center = root.Position.add(new Vector3(0, 0.2, 0));

		const dim = BASE_SPHERE_SIZE * scale;
		rig.sphere.Size = new Vector3(dim, dim, dim);
		rig.sphere.CFrame = new CFrame(center);
		rig.sphere.Color = SHIELD_ICE.Lerp(SHIELD_FLASH, pulse);
		rig.sphere.Transparency = BASE_SPHERE_TRANS - pulse * 0.23;

		const ringTrans = math.max(0.02, RING_BASE_TRANS - pulse * 0.14);
		for (const seg of rig.ringA) seg.Transparency = ringTrans;
		for (const seg of rig.ringB) seg.Transparency = ringTrans + 0.04;

		const speedMul = reduced ? 0.15 : 1;
		positionRing(rig.ringA, center, RING_A_TILT, RING_A_RADIUS, now * 1.05 * speedMul + rig.phase, scale);
		positionRing(rig.ringB, center, RING_B_TILT, RING_B_RADIUS, -now * 0.85 * speedMul - rig.phase, scale);
	}
	for (const p of toRemove) destroyRig(p);

	// 更新破盾碎裂
	for (let i = shatters.size() - 1; i >= 0; i--) {
		const s = shatters[i];
		const elapsed = now - s.startedAt;
		if (!s.folder.Parent || elapsed >= s.duration) {
			if (s.folder.Parent) s.folder.Destroy();
			shatters.unorderedRemove(i);
			continue;
		}
		const t = math.clamp(elapsed / s.duration, 0, 1);
		const ease = 1 - (1 - t) * (1 - t);
		const shellSize = BASE_SPHERE_SIZE * (1 + ease * 0.72);
		s.shell.Size = new Vector3(shellSize, shellSize, shellSize);
		s.shell.Transparency = 0.2 + 0.8 * t;

		for (const shard of s.shards) {
			const pos = shard.origin.add(shard.vel.mul(elapsed));
			shard.part.CFrame = new CFrame(pos)
				.mul(shard.rot0)
				.mul(CFrame.Angles(shard.spin.X * elapsed, shard.spin.Y * elapsed, shard.spin.Z * elapsed));
			shard.part.Transparency = 0.08 + 0.92 * t;
		}
	}

	stopLoopIfIdle();
}

function ensureLoop(): void {
	if (stepConn !== undefined) return;
	stepConn = RunService.RenderStepped.Connect(stepAll);
}

function spawnShatter(center: Vector3): void {
	const folder = new Instance("Folder");
	folder.Name = "ShieldShatter";
	folder.Parent = fxRoot;

	const shell = makeFxPart(
		"Shell",
		folder,
		new Vector3(BASE_SPHERE_SIZE, BASE_SPHERE_SIZE, BASE_SPHERE_SIZE),
		SHIELD_FLASH,
		Enum.Material.ForceField,
		0.2,
		Enum.PartType.Ball,
	);
	shell.CFrame = new CFrame(center);

	const shardCount = IS_TOUCH ? 5 : 8;
	const shards: ShatterShard[] = [];
	for (let i = 0; i < shardCount; i++) {
		const a = (i * math.pi * 2) / shardCount + (math.random() - 0.5) * 0.35;
		const elev = -0.35 + math.random() * 0.95;
		const dir = new Vector3(math.cos(a), elev, math.sin(a)).Unit;
		const origin = center.add(dir.mul(2.5));
		const part = makeFxPart(
			`Shard${i + 1}`,
			folder,
			new Vector3(0.14, 0.72 + math.random() * 0.45, 0.56 + math.random() * 0.35),
			i % 2 === 0 ? RING_CYAN : SHIELD_FLASH,
			Enum.Material.Neon,
			0.08,
		);
		const rot0 = CFrame.Angles(math.random() * 6, math.random() * 6, math.random() * 6);
		part.CFrame = new CFrame(origin).mul(rot0);
		shards.push({
			part,
			origin,
			vel: dir.mul(13 + math.random() * 6),
			rot0,
			spin: new Vector3((math.random() - 0.5) * 12, (math.random() - 0.5) * 12, (math.random() - 0.5) * 12),
		});
	}

	shatters.push({
		folder,
		shell,
		shards,
		startedAt: os.clock(),
		duration: 0.34,
	});
	ensureLoop();
}

function buildRingSegments(parent: Folder, prefix: string, radius: number, color: Color3, trans: number): Part[] {
	const arc = ((math.pi * 2 * radius) / RING_SEGMENTS) * 1.06;
	const parts: Part[] = [];
	for (let i = 0; i < RING_SEGMENTS; i++) {
		parts.push(
			makeFxPart(
				`${prefix}${i + 1}`,
				parent,
				new Vector3(RING_THICKNESS, RING_THICKNESS, arc),
				color,
				Enum.Material.Neon,
				trans,
			),
		);
	}
	return parts;
}

function destroyRig(p: Player): void {
	const rig = rigs.get(p);
	if (!rig) return;
	rigs.delete(p);
	if (rig.folder.Parent) rig.folder.Destroy();
	stopLoopIfIdle();
}

function createRig(p: Player, char: Model): void {
	destroyRig(p);
	const root = liveRootOf(char);
	if (!root) return;

	const folder = new Instance("Folder");
	folder.Name = `Shield_${p.UserId}`;
	folder.Parent = fxRoot;

	const sphere = makeFxPart(
		"Sphere",
		folder,
		new Vector3(BASE_SPHERE_SIZE, BASE_SPHERE_SIZE, BASE_SPHERE_SIZE),
		SHIELD_ICE,
		Enum.Material.ForceField,
		BASE_SPHERE_TRANS,
		Enum.PartType.Ball,
	);
	sphere.CFrame = new CFrame(root.Position.add(new Vector3(0, 0.2, 0)));

	const ringA = buildRingSegments(folder, "RingA_", RING_A_RADIUS, RING_CYAN, RING_BASE_TRANS);
	const ringB = buildRingSegments(folder, "RingB_", RING_B_RADIUS, RING_PALE, RING_BASE_TRANS + 0.04);

	const emitter = new Instance("ParticleEmitter");
	emitter.Texture = SPARKLE_TEXTURE;
	emitter.Color = new ColorSequence([
		new ColorSequenceKeypoint(0, RING_PALE),
		new ColorSequenceKeypoint(0.5, SHIELD_ICE),
		new ColorSequenceKeypoint(1, RING_CYAN),
	]);
	emitter.Size = new NumberSequence([
		new NumberSequenceKeypoint(0, 0.26),
		new NumberSequenceKeypoint(0.6, 0.18),
		new NumberSequenceKeypoint(1, 0),
	]);
	emitter.Transparency = new NumberSequence([
		new NumberSequenceKeypoint(0, 0.15),
		new NumberSequenceKeypoint(1, 1),
	]);
	emitter.LightEmission = 0.9;
	emitter.Lifetime = new NumberRange(0.75, 1.35);
	emitter.Speed = new NumberRange(0.6, 1.6);
	emitter.SpreadAngle = new Vector2(180, 180);
	emitter.Rate = IS_TOUCH ? 3 : 7;
	emitter.Parent = sphere;

	const rig: ShieldRig = {
		player: p,
		character: char,
		folder,
		sphere,
		ringA,
		ringB,
		emitter,
		pulseUntil: 0,
		phase: (p.UserId % 31) * 0.21,
		hidden: false,
	};
	rigs.set(p, rig);
	ensureLoop();
}

function triggerPulseForCharacter(char: Model): void {
	const p = Players.GetPlayerFromCharacter(char);
	if (!p) return;
	const rig = rigs.get(p);
	if (!rig || rig.character !== char) return;
	rig.pulseUntil = os.clock() + 0.24;
	if (!rig.hidden) rig.emitter.Emit(IS_TOUCH ? 4 : 6);
}

function syncPlayerShield(p: Player, fromGuardChange: boolean): void {
	const prev = lastGuard.get(p) ?? 0;
	const curr = guardOf(p);
	lastGuard.set(p, curr);

	const char = p.Character;
	const root = liveRootOf(char);
	if (curr > 0 && char && root) {
		const existing = rigs.get(p);
		if (!existing || existing.character !== char) {
			createRig(p, char);
		} else if (fromGuardChange && curr < prev && p !== localPlayer) {
			// 其他玩家護盾數值下降（吸傷）時同步播脈衝
			triggerPulseForCharacter(char);
		}
		return;
	}

	const existing = rigs.get(p);
	if (existing) {
		const shatterPos =
			fromGuardChange && prev > 0 && curr <= 0 && root !== undefined ? root.Position.add(new Vector3(0, 0.2, 0)) : undefined;
		destroyRig(p);
		if (shatterPos !== undefined) {
			const localRoot = liveRootOf(localPlayer.Character);
			if (p === localPlayer || localRoot === undefined || shatterPos.sub(localRoot.Position).Magnitude <= CULL_DISTANCE) {
				spawnShatter(shatterPos);
			}
		}
	}
}

function disconnectChar(p: Player): void {
	const list = charConns.get(p);
	if (list) {
		for (const c of list) c.Disconnect();
		charConns.delete(p);
	}
}

function bindCharacter(p: Player, char: Model): void {
	disconnectChar(p);
	const list: RBXScriptConnection[] = [];
	const hum = char.FindFirstChildOfClass("Humanoid");
	if (hum) {
		list.push(
			hum.Died.Connect(() => {
				destroyRig(p);
			}),
		);
	} else {
		task.spawn(() => {
			const waited = char.WaitForChild("Humanoid", 5);
			if (waited?.IsA("Humanoid") && p.Parent && p.Character === char) {
				const conns = charConns.get(p);
				if (conns) conns.push(waited.Died.Connect(() => destroyRig(p)));
				syncPlayerShield(p, false);
			}
		});
	}
	list.push(
		char.AncestryChanged.Connect((_, parent) => {
			if (!parent) destroyRig(p);
		}),
	);
	charConns.set(p, list);
	if (liveRootOf(char)) {
		syncPlayerShield(p, false);
	} else {
		task.spawn(() => {
			const root = char.WaitForChild("HumanoidRootPart", 5);
			if (root && p.Parent && p.Character === char) syncPlayerShield(p, false);
		});
	}
}

function watchPlayer(p: Player): void {
	if (playerConns.has(p)) return;
	lastGuard.set(p, guardOf(p));
	const conns: RBXScriptConnection[] = [
		p.GetAttributeChangedSignal("GuardHP").Connect(() => syncPlayerShield(p, true)),
		p.CharacterAdded.Connect((char) => {
			task.defer(() => {
				if (p.Parent && p.Character === char) bindCharacter(p, char);
			});
		}),
		p.CharacterRemoving.Connect(() => {
			disconnectChar(p);
			destroyRig(p);
		}),
	];
	if (p === localPlayer) {
		conns.push(p.GetAttributeChangedSignal("LookPreviewActive").Connect(() => syncPlayerShield(p, false)));
	}
	playerConns.set(p, conns);
	if (p.Character) bindCharacter(p, p.Character);
}

function unwatchPlayer(p: Player): void {
	disconnectChar(p);
	destroyRig(p);
	lastGuard.delete(p);
	const conns = playerConns.get(p);
	if (conns) {
		for (const c of conns) c.Disconnect();
		playerConns.delete(p);
	}
}

onShieldFlash((lord) => {
	triggerPulseForCharacter(lord);
});

Players.PlayerAdded.Connect(watchPlayer);
Players.PlayerRemoving.Connect(unwatchPlayer);
for (const p of Players.GetPlayers()) watchPlayer(p);
