// 客戶端：星紋之門輕量動畫（兩層星紋光環反向慢轉＋門環微幅呼吸浮動＋140 studs 距離裁切）。
// 監聽 CollectionService 的 StarGatePortal 標籤，支援串流載入／卸載，遵守 ReducedMotionEnabled 並在手機端減量粒子。
const CollectionService = game.GetService("CollectionService");
const GuiService = game.GetService("GuiService");
const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const UserInputService = game.GetService("UserInputService");
const Workspace = game.GetService("Workspace");

const localPlayer = Players.LocalPlayer;
const IS_TOUCH = UserInputService.TouchEnabled;
const STAR_GATE_TAG = "StarGatePortal";

const CULL_DISTANCE = 140;
const OUTER_SPIN = 0.36;
const INNER_SPIN = -0.56;
const BOB_AMPLITUDE = 0.32;
const BOB_SPEED = 1.35;

interface StaticEntry {
	part: BasePart;
	localCF: CFrame;
}

interface RingEntry {
	part: BasePart;
	angle: number;
	radius: number;
	z: number;
}

interface GateState {
	model: Model;
	origin: CFrame;
	pos: Vector3;
	phase: number;
	statics: StaticEntry[];
	outerRing: RingEntry[];
	innerRing: RingEntry[];
	dust?: ParticleEmitter;
	dustBaseRate: number;
	culled: boolean;
}

const gates = new Map<Instance, GateState>();
let stepConn: RBXScriptConnection | undefined;

function collectRings(folder: Instance | undefined): RingEntry[] {
	const list: RingEntry[] = [];
	if (!folder) return list;
	for (const child of folder.GetChildren()) {
		if (!child.IsA("BasePart")) continue;
		const angle = child.GetAttribute("RingAngle");
		const radius = child.GetAttribute("RingRadius");
		const z = child.GetAttribute("RingZ");
		if (typeIs(angle, "number") && typeIs(radius, "number") && typeIs(z, "number")) {
			list.push({ part: child, angle, radius, z });
		}
	}
	return list;
}

function stopLoopIfIdle(): void {
	if (gates.size() === 0 && stepConn !== undefined) {
		stepConn.Disconnect();
		stepConn = undefined;
	}
}

function referencePosition(): Vector3 | undefined {
	const root = localPlayer.Character?.FindFirstChild("HumanoidRootPart");
	if (root?.IsA("BasePart")) return root.Position;
	return Workspace.CurrentCamera?.CFrame.Position;
}

function stepGates(): void {
	const refPos = referencePosition();
	if (!refPos) return;
	const now = os.clock();
	const reduced = GuiService.ReducedMotionEnabled;

	for (const [, g] of gates) {
		if (!g.model.Parent) continue;
		const dist = g.pos.sub(refPos).Magnitude;
		if (dist > CULL_DISTANCE) {
			if (!g.culled) {
				g.culled = true;
				if (g.dust) g.dust.Enabled = false;
			}
			continue;
		}
		if (g.culled) {
			g.culled = false;
			if (g.dust) {
				g.dust.Rate = IS_TOUCH ? math.max(2, math.floor(g.dustBaseRate * 0.55)) : g.dustBaseRate;
				g.dust.Enabled = true;
			}
		}

		const bob = reduced ? 0 : math.sin(now * BOB_SPEED + g.phase) * BOB_AMPLITUDE;
		const baseCF = g.origin.add(new Vector3(0, bob, 0));

		if (!reduced) {
			for (const s of g.statics) {
				if (s.part.Parent) s.part.CFrame = baseCF.mul(s.localCF);
			}
		}

		const outerRot = reduced ? 0 : now * OUTER_SPIN + g.phase;
		for (const seg of g.outerRing) {
			if (!seg.part.Parent) continue;
			const a = seg.angle + outerRot;
			seg.part.CFrame = baseCF.mul(new CFrame(math.cos(a) * seg.radius, math.sin(a) * seg.radius, seg.z)).mul(CFrame.Angles(0, 0, a));
		}

		const innerRot = reduced ? 0 : now * INNER_SPIN - g.phase;
		for (const seg of g.innerRing) {
			if (!seg.part.Parent) continue;
			const a = seg.angle + innerRot;
			seg.part.CFrame = baseCF.mul(new CFrame(math.cos(a) * seg.radius, math.sin(a) * seg.radius, seg.z)).mul(CFrame.Angles(0, 0, a));
		}
	}
}

function ensureLoop(): void {
	if (stepConn !== undefined) return;
	stepConn = RunService.RenderStepped.Connect(stepGates);
}

function registerGate(inst: Instance): void {
	if (!inst.IsA("Model") || gates.has(inst)) return;
	const originAttr = inst.GetAttribute("GateOrigin");
	if (!typeIs(originAttr, "CFrame")) return;

	const statics: StaticEntry[] = [];
	const staticFolder = inst.FindFirstChild("StaticParts");
	if (staticFolder) {
		for (const child of staticFolder.GetChildren()) {
			if (child.IsA("BasePart")) {
				statics.push({ part: child, localCF: originAttr.ToObjectSpace(child.CFrame) });
			}
		}
	}

	const outerRing = collectRings(inst.FindFirstChild("OuterStarRing"));
	const innerRing = collectRings(inst.FindFirstChild("InnerStarRing"));
	const dustInst = inst.FindFirstChild("StarDust", true);
	const dust = dustInst?.IsA("ParticleEmitter") ? dustInst : undefined;
	const dustBaseRate = dust ? dust.Rate : 0;
	if (dust && IS_TOUCH) {
		dust.Rate = math.max(2, math.floor(dustBaseRate * 0.55));
	}

	if (statics.size() === 0 || outerRing.size() === 0 || innerRing.size() === 0) {
		task.delay(0.3, () => {
			if (inst.Parent && !gates.has(inst)) registerGate(inst);
		});
		return;
	}
	const pos = originAttr.Position;
	gates.set(inst, {
		model: inst,
		origin: originAttr,
		pos,
		phase: ((math.abs(pos.X) + math.abs(pos.Z)) % 17) * 0.37,
		statics,
		outerRing,
		innerRing,
		dust,
		dustBaseRate,
		culled: false,
	});
	ensureLoop();
}

function unregisterGate(inst: Instance): void {
	gates.delete(inst);
	stopLoopIfIdle();
}

CollectionService.GetInstanceAddedSignal(STAR_GATE_TAG).Connect(registerGate);
CollectionService.GetInstanceRemovedSignal(STAR_GATE_TAG).Connect(unregisterGate);
for (const inst of CollectionService.GetTagged(STAR_GATE_TAG)) registerGate(inst);
