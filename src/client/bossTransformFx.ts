// 客戶端：副本關主張遼半血 2.2 秒無敵魔化變身特效（腳下紫紅魔氣光柱、向內聚氣光環、上升魔焰粒子與爆發氣浪）。
// 所有部件皆為本地視覺件（Anchored=true、無碰撞無查詢無陰影），模型死亡、移除或離開副本時立即完整銷毀並斷開連線。
const RunService = game.GetService("RunService");
const TweenService = game.GetService("TweenService");
const Workspace = game.GetService("Workspace");

const PURPLE_OUTER = Color3.fromRGB(162, 36, 208);
const CRIMSON_CORE = Color3.fromRGB(238, 48, 86);
const GOLD_BURST = Color3.fromRGB(255, 198, 72);
const RED_BURST = Color3.fromRGB(255, 76, 44);

interface ActiveTransform {
	folder: Folder;
	conns: RBXScriptConnection[];
}

const active = new Set<ActiveTransform>();

function fxPart(name: string, parent: Instance, size: Vector3, color: Color3, trans: number, shape?: Enum.PartType): Part {
	const p = new Instance("Part");
	p.Name = name;
	p.Anchored = true;
	p.CanCollide = false;
	p.CanQuery = false;
	p.CanTouch = false;
	p.CastShadow = false;
	p.Material = Enum.Material.Neon;
	p.Color = color;
	p.Transparency = trans;
	p.Size = size;
	if (shape !== undefined) p.Shape = shape;
	p.Parent = parent;
	return p;
}

function destroyEntry(entry: ActiveTransform): void {
	if (!active.has(entry)) return;
	active.delete(entry);
	for (const c of entry.conns) c.Disconnect();
	if (entry.folder.Parent) entry.folder.Destroy();
}

function spawnGatherRing(parent: Folder, center: Vector3, startRadius: number, color: Color3, dur: number): void {
	if (!parent.Parent) return;
	const ring = fxPart("GatherRing", parent, new Vector3(0.14, startRadius * 2, startRadius * 2), color, 0.35, Enum.PartType.Cylinder);
	ring.CFrame = new CFrame(center).mul(CFrame.Angles(0, 0, math.pi / 2));
	TweenService.Create(ring, new TweenInfo(dur, Enum.EasingStyle.Quad, Enum.EasingDirection.In), {
		Size: new Vector3(0.22, 1.4, 1.4),
		Transparency: 0.95,
	}).Play();
	task.delay(dur + 0.05, () => {
		if (ring.Parent) ring.Destroy();
	});
}

/** 啟動 2.2 秒紫紅魔氣光柱＋向內收縮聚氣環＋上升魔氣粒子。 */
export function playBossTransformFx(fxFolder: Folder, model: Model, origin: Vector3, floorY: number, duration: number): void {
	if (!model.Parent) return;
	const folder = new Instance("Folder");
	folder.Name = "BossTransformFx";
	folder.Parent = fxFolder;

	const baseCenter = new Vector3(origin.X, floorY + 0.14, origin.Z);
	const outerPillar = fxPart("OuterPillar", folder, new Vector3(1, 3.2, 3.2), PURPLE_OUTER, 0.45, Enum.PartType.Cylinder);
	const innerPillar = fxPart("InnerPillar", folder, new Vector3(1, 1.6, 1.6), CRIMSON_CORE, 0.25, Enum.PartType.Cylinder);
	const baseDisc = fxPart("BaseDisc", folder, new Vector3(0.12, 5.5, 5.5), PURPLE_OUTER, 0.32, Enum.PartType.Cylinder);
	baseDisc.CFrame = new CFrame(baseCenter).mul(CFrame.Angles(0, 0, math.pi / 2));

	const emitter = new Instance("ParticleEmitter");
	emitter.Color = new ColorSequence([
		new ColorSequenceKeypoint(0, CRIMSON_CORE),
		new ColorSequenceKeypoint(0.5, PURPLE_OUTER),
		new ColorSequenceKeypoint(1, GOLD_BURST),
	]);
	emitter.Size = new NumberSequence([
		new NumberSequenceKeypoint(0, 0.55),
		new NumberSequenceKeypoint(0.7, 0.3),
		new NumberSequenceKeypoint(1, 0),
	]);
	emitter.Transparency = new NumberSequence(0.1, 1);
	emitter.LightEmission = 0.85;
	emitter.Lifetime = new NumberRange(0.65, 1.15);
	emitter.Speed = new NumberRange(9, 17);
	emitter.EmissionDirection = Enum.NormalId.Top;
	emitter.SpreadAngle = new Vector2(18, 18);
	emitter.Rate = 48;
	emitter.Parent = baseDisc;

	const startedAt = os.clock();
	const totalDur = math.max(0.6, duration);
	let nextRingAt = 0;
	let ringCount = 0;

	const entry: ActiveTransform = { folder, conns: [] };
	active.add(entry);

	const hum = model.FindFirstChildOfClass("Humanoid");
	if (hum) entry.conns.push(hum.Died.Once(() => destroyEntry(entry)));
	entry.conns.push(
		model.AncestryChanged.Connect((_, parent) => {
			if (!parent || !model.IsDescendantOf(Workspace)) destroyEntry(entry);
		}),
	);

	entry.conns.push(
		RunService.RenderStepped.Connect(() => {
			const elapsed = os.clock() - startedAt;
			if (!folder.Parent || !model.Parent || elapsed >= totalDur + 0.15) {
				destroyEntry(entry);
				return;
			}
			const root = model.FindFirstChild("HumanoidRootPart");
			const pos = root?.IsA("BasePart") ? root.Position : origin;
			const ground = new Vector3(pos.X, floorY + 0.14, pos.Z);

			if (ringCount < 3 && elapsed >= nextRingAt) {
				ringCount++;
				nextRingAt += 0.58;
				spawnGatherRing(folder, ground, 13.5 - ringCount * 1.2, ringCount === 3 ? CRIMSON_CORE : PURPLE_OUTER, 0.62);
			}
			if (elapsed >= totalDur - 0.35 && emitter.Enabled) emitter.Enabled = false;

			const rise = math.clamp(elapsed / 0.32, 0, 1);
			const fadeOut = elapsed > totalDur - 0.25 ? math.clamp((elapsed - (totalDur - 0.25)) / 0.25, 0, 1) : 0;
			const mutateBoost = elapsed >= 1.05 ? 1.35 : 1;
			const pulse = 1 + math.sin(elapsed * 22) * 0.08;
			const h = 19 * rise;
			const outerD = 4.6 * mutateBoost * pulse;
			const innerD = 2.2 * mutateBoost * pulse;

			const pillarCf = new CFrame(pos.X, floorY + h * 0.5, pos.Z).mul(CFrame.Angles(0, 0, math.pi / 2));
			outerPillar.Size = new Vector3(math.max(0.2, h), outerD, outerD);
			outerPillar.CFrame = pillarCf;
			outerPillar.Transparency = 0.48 + 0.52 * fadeOut;

			innerPillar.Size = new Vector3(math.max(0.2, h * 0.96), innerD, innerD);
			innerPillar.CFrame = pillarCf;
			innerPillar.Transparency = 0.24 + 0.76 * fadeOut;

			baseDisc.CFrame = new CFrame(ground).mul(CFrame.Angles(0, 0, math.pi / 2));
			baseDisc.Size = new Vector3(0.12, 6.2 * mutateBoost * pulse, 6.2 * mutateBoost * pulse);
			baseDisc.Transparency = 0.3 + 0.7 * fadeOut;
		}),
	);
}

/** 2.0s 變身爆發金紅氣浪擴散環。 */
export function playBossTransformBurstFx(fxFolder: Folder, origin: Vector3, floorY: number, radius: number): void {
	const center = new Vector3(origin.X, floorY + 0.22, origin.Z);
	const outer = fxPart("TransformBurstOuter", fxFolder, new Vector3(0.28, 3, 3), GOLD_BURST, 0.12, Enum.PartType.Cylinder);
	outer.CFrame = new CFrame(center).mul(CFrame.Angles(0, 0, math.pi / 2));
	TweenService.Create(outer, new TweenInfo(0.42, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
		Size: new Vector3(0.08, radius * 2.15, radius * 2.15),
		Transparency: 1,
	}).Play();

	const inner = fxPart("TransformBurstInner", fxFolder, new Vector3(0.4, 2.2, 2.2), RED_BURST, 0.18, Enum.PartType.Cylinder);
	inner.CFrame = new CFrame(center.add(new Vector3(0, 0.35, 0))).mul(CFrame.Angles(0, 0, math.pi / 2));
	TweenService.Create(inner, new TweenInfo(0.34, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
		Size: new Vector3(0.12, radius * 1.65, radius * 1.65),
		Transparency: 1,
	}).Play();

	task.delay(0.46, () => {
		if (outer.Parent) outer.Destroy();
		if (inner.Parent) inner.Destroy();
	});
}

/** 離開副本或重置時立即清除所有進行中的變身特效與連線。 */
export function clearBossTransformFx(): void {
	const list: ActiveTransform[] = [];
	for (const e of active) list.push(e);
	for (const e of list) destroyEntry(e);
}
