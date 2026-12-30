// 客戶端：敵人技能地上紅區預警（圓圈／扇形／直線衝鋒／遠程紅線）、命中特效與關主狂暴演出。
// 地面預警統一放在 floorY + 0.08（高於副本符陣 0.03~0.06，低於必殺技預覽 0.12），不遮擋玩家操作也不會閃爍。
import { HEAVY_SLAM_REACH } from "./heavyElitePose";
import { getModelAnimProfile } from "shared/enemyAnimProfiles";
import { IN_DUNGEON } from "shared/dungeonNet";
import {
	getEnemySkillRemotes,
	type EnemyImpactPayload,
	type EnemyTelegraphPayload,
	type PerfectDodgePayload,
} from "shared/enemySkillNet";
import { clearBossTransformFx, playBossTransformBurstFx, playBossTransformFx } from "./bossTransformFx";
import { playDustShockwave } from "./dustShockwaveFx";
import { shake } from "./camera";
import {
	playArrowHit,
	playArrowRelease,
	playBossEnrage,
	playBossTransformCharge,
	playGulps,
	playHealCue,
	playEastWindStart,
	playFleetFinale,
	playFleetLaunch,
	playShipCrash,
	playHeavyImpactSound,
	playSlamImpact,
	playSmokeEscape,
	playStormFinale,
	playStormStart,
	playStormStrike,
	playTalismanCharge,
	playTalismanHit,
	playTalismanRelease,
	playTelegraphAlert,
	playThunderCrack,
} from "./combatSfx";
import {
	cancelEnemySkillPose,
	clearAllEnemySkillPoses,
	onEnemySkillImpactPose,
	startBossTransformPose,
	startEastWindPose,
	startEnemySkillPose,
} from "./enemySkillPose";
import { cleanupPerfectDodgeFx, playPerfectDodgeFx } from "./perfectDodgeFx";
import {
	buildSealPaper, burstTalisman, clearZhangjiaoFx, endHealBar, isDrinking, playTalisman, playThunderStrike, playYellowSmoke, startHealBar,
} from "./zhangjiaoFx";
import { breakFleet, buildFleetLanes, buildFleetRing, playFleetEnd, playFleetWave, startFleetFx } from "./zhouyuFleetFx";
import { breakStorm, buildStormTelegraph, playStormEnd, playStormWave, startStorm } from "./zhangjiaoStormFx";
import { isMageModel, onMageImpact, onMageTelegraph } from "./zhangjiaoPose";

const Debris = game.GetService("Debris");
const GuiService = game.GetService("GuiService");
const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const TweenService = game.GetService("TweenService");
const Workspace = game.GetService("Workspace");

const player = Players.LocalPlayer;
const remotes = getEnemySkillRemotes();

const LIFT = 0.08;
const RED_FILL = Color3.fromRGB(220, 42, 38);
const RED_INNER = Color3.fromRGB(255, 62, 48);
const RED_EDGE = Color3.fromRGB(255, 118, 102);
const FLASH_WHITE = Color3.fromRGB(255, 215, 200);
const GOLD_ENRAGE = Color3.fromRGB(255, 198, 72);

const fxFolder = new Instance("Folder");
fxFolder.Name = "EnemySkillFx";
fxFolder.Parent = Workspace;

const rayParams = new RaycastParams();
rayParams.FilterType = Enum.RaycastFilterType.Exclude;
rayParams.RespectCanCollide = true;

/**
 * 施法者腳下的地面高度。比腳底高出 1.5 以上的命中物（營地擺設頂端等）會穿過去繼續往下找，
 * 找不到就用腳底高度；地形與施法者所在的斜坡面照常採用。
 */
function floorYAt(pos: Vector3, caster?: Model): number {
	let feet = pos.Y - 3;
	let stand = pos;
	const root = caster?.FindFirstChild("HumanoidRootPart");
	const hum = caster?.FindFirstChildOfClass("Humanoid");
	if (root?.IsA("BasePart") && hum) {
		const leg = hum.RigType === Enum.HumanoidRigType.R6 ? caster!.FindFirstChild("Left Leg") : undefined;
		feet = root.Position.Y - root.Size.Y * 0.5 - (leg?.IsA("BasePart") ? leg.Size.Y : hum.HipHeight);
		stand = root.Position;
	}
	const skip: Instance[] = [fxFolder];
	rayParams.FilterDescendantsInstances = skip;
	const from = new Vector3(pos.X, math.max(pos.Y, stand.Y) + 4, pos.Z);
	for (let i = 0; i < 8; i++) {
		const hit = Workspace.Raycast(from, new Vector3(0, -60, 0), rayParams);
		if (!hit) break;
		const model = hit.Instance.FindFirstAncestorOfClass("Model");
		if (model?.FindFirstChildOfClass("Humanoid")) {
			skip.push(model);
		} else {
			const at = hit.Position;
			const n = hit.Normal;
			if (at.Y <= feet + 1.5 || hit.Instance.IsA("Terrain")) return at.Y;
			// 斜坡：把命中面延伸回施法者位置，若剛好接到腳底就是同一片地面。
			if (n.Y > 0.7) {
				const planeY = at.Y + (n.X * (at.X - stand.X) + n.Z * (at.Z - stand.Z)) / n.Y;
				if (math.abs(planeY - feet) <= 1.5) return at.Y;
			}
			skip.push(hit.Instance);
		}
		rayParams.FilterDescendantsInstances = skip;
	}
	return feet;
}

function solidRayDist(from: Vector3, dir: Vector3, maxDist: number): number {
	const skip: Instance[] = [fxFolder];
	rayParams.FilterDescendantsInstances = skip;
	for (let i = 0; i < 6; i++) {
		const hit = Workspace.Raycast(from, dir.mul(maxDist), rayParams);
		if (!hit) return maxDist;
		const model = hit.Instance.FindFirstAncestorOfClass("Model");
		if (!model?.FindFirstChildOfClass("Humanoid")) return math.max(0.5, hit.Distance);
		skip.push(model);
		rayParams.FilterDescendantsInstances = skip;
	}
	return maxDist;
}

function makePart(name: string, parent: Instance, size: Vector3, color: Color3, material: Enum.Material, trans: number): Part {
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
	p.Transparency = trans;
	p.Parent = parent;
	return p;
}

function makeSurface(part: Part): SurfaceGui {
	const s = new Instance("SurfaceGui");
	s.Face = Enum.NormalId.Top;
	s.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
	s.PixelsPerStud = 12;
	s.LightInfluence = 0;
	s.AlwaysOnTop = false;
	s.Parent = part;
	return s;
}

interface ActiveTelegraph {
	id: number;
	enemyModel: Model;
	folder: Folder;
	startedAt: number;
	duration: number;
	update: (alpha: number, elapsed: number) => void;
}

const activeTelegraphs = new Map<number, ActiveTelegraph>();

function removeTelegraph(id: number): void {
	const entry = activeTelegraphs.get(id);
	if (!entry) return;
	activeTelegraphs.delete(id);
	entry.folder.Destroy();
}

function distToLocal(pos: Vector3): number {
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	return root?.IsA("BasePart") ? root.Position.sub(pos).Magnitude : 9999;
}

function clearAllTelegraphs(): void {
	for (const [, entry] of activeTelegraphs) {
		entry.folder.Destroy();
	}
	activeTelegraphs.clear();
	clearAllEnemySkillPoses();
	clearBossTransformFx();
	cleanupPerfectDodgeFx();
	clearZhangjiaoFx();
	breakStorm();
	breakFleet();
	player.FindFirstChildOfClass("PlayerGui")?.FindFirstChild("BossEnrageBanner")?.Destroy();
}

function buildCircleTelegraph(p: EnemyTelegraphPayload, holder: Folder): (alpha: number) => void {
	const y = floorYAt(p.origin, p.enemyModel) + LIFT;
	const part = makePart("Circle", holder, new Vector3(p.radius * 2, 0.04, p.radius * 2), RED_FILL, Enum.Material.SmoothPlastic, 1);
	part.CFrame = new CFrame(p.origin.X, y, p.origin.Z);
	const gui = makeSurface(part);

	const outer = new Instance("Frame");
	outer.AnchorPoint = new Vector2(0.5, 0.5);
	outer.Position = UDim2.fromScale(0.5, 0.5);
	outer.Size = UDim2.fromScale(1, 1);
	outer.BackgroundColor3 = RED_FILL;
	outer.BackgroundTransparency = 0.78;
	outer.BorderSizePixel = 0;
	new Instance("UICorner", outer).CornerRadius = new UDim(0.5, 0);
	const stroke = new Instance("UIStroke", outer);
	stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
	stroke.Thickness = 6;
	stroke.Color = RED_EDGE;
	outer.Parent = gui;

	const inner = new Instance("Frame");
	inner.AnchorPoint = new Vector2(0.5, 0.5);
	inner.Position = UDim2.fromScale(0.5, 0.5);
	inner.Size = UDim2.fromScale(0.06, 0.06);
	inner.BackgroundColor3 = RED_INNER;
	inner.BackgroundTransparency = 0.52;
	inner.BorderSizePixel = 0;
	new Instance("UICorner", inner).CornerRadius = new UDim(0.5, 0);
	inner.Parent = outer;

	return (alpha) => {
		const s = 0.06 + 0.94 * alpha;
		inner.Size = UDim2.fromScale(s, s);
		if (alpha > 0.85) {
			stroke.Color = FLASH_WHITE;
			inner.BackgroundTransparency = 0.32;
		}
	};
}

function buildLaneTelegraph(p: EnemyTelegraphPayload, holder: Folder): (alpha: number) => void {
	const width = p.width ?? 5.5;
	const length = p.radius;
	const mid = p.origin.add(p.dir.mul(length * 0.5));
	const y = floorYAt(mid, p.enemyModel) + LIFT;
	const part = makePart("Lane", holder, new Vector3(width, 0.04, length), RED_FILL, Enum.Material.SmoothPlastic, 1);
	const center = new Vector3(mid.X, y, mid.Z);
	part.CFrame = CFrame.lookAt(center, center.add(p.dir));
	const gui = makeSurface(part);

	const outer = new Instance("Frame");
	outer.Size = UDim2.fromScale(1, 1);
	outer.BackgroundColor3 = RED_FILL;
	outer.BackgroundTransparency = 0.78;
	outer.BorderSizePixel = 0;
	const stroke = new Instance("UIStroke", outer);
	stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
	stroke.Thickness = 5;
	stroke.Color = RED_EDGE;
	outer.Parent = gui;

	const fill = new Instance("Frame");
	fill.AnchorPoint = new Vector2(0.5, 1);
	fill.Position = UDim2.fromScale(0.5, 1);
	fill.Size = UDim2.fromScale(1, 0.04);
	fill.BackgroundColor3 = RED_INNER;
	fill.BackgroundTransparency = 0.52;
	fill.BorderSizePixel = 0;
	fill.Parent = outer;

	const arrow = new Instance("TextLabel");
	arrow.AnchorPoint = new Vector2(0.5, 0);
	arrow.Position = new UDim2(0.5, 0, 0, 8);
	arrow.Size = new UDim2(0, 64, 0, 56);
	arrow.BackgroundTransparency = 1;
	arrow.Font = Enum.Font.GothamBlack;
	arrow.TextScaled = true;
	arrow.Text = "▲";
	arrow.TextColor3 = RED_EDGE;
	arrow.Parent = outer;

	return (alpha) => {
		fill.Size = UDim2.fromScale(1, 0.04 + 0.96 * alpha);
		if (alpha > 0.85) {
			stroke.Color = FLASH_WHITE;
			fill.BackgroundTransparency = 0.3;
		}
	};
}

function buildSectorTelegraph(p: EnemyTelegraphPayload, holder: Folder): (alpha: number) => void {
	const radius = p.radius;
	const halfRad = math.rad((p.angleDeg ?? 100) * 0.5);
	const y = floorYAt(p.origin, p.enemyModel) + LIFT;
	const originFlat = new Vector3(p.origin.X, y, p.origin.Z);

	// 兩條側邊亮紅線
	for (const sign of [-1, 1]) {
		const edgeDir = CFrame.fromAxisAngle(Vector3.yAxis, sign * halfRad).VectorToWorldSpace(p.dir);
		const mid = originFlat.add(edgeDir.mul(radius * 0.5));
		const bar = makePart("Edge", holder, new Vector3(0.28, 0.05, radius), RED_EDGE, Enum.Material.Neon, 0.15);
		bar.CFrame = CFrame.lookAt(mid, mid.add(edgeDir));
	}

	// 外弧 8 段亮紅邊界
	const arcSegs = 8;
	const segAngle = (halfRad * 2) / arcSegs;
	const segLen = 2 * radius * math.sin(segAngle * 0.5) + 0.18;
	for (let i = 0; i < arcSegs; i++) {
		const a = -halfRad + segAngle * (i + 0.5);
		const d = CFrame.fromAxisAngle(Vector3.yAxis, a).VectorToWorldSpace(p.dir);
		const pos = originFlat.add(d.mul(radius));
		const rim = makePart("Arc", holder, new Vector3(segLen, 0.05, 0.28), RED_EDGE, Enum.Material.Neon, 0.15);
		rim.CFrame = CFrame.lookAt(pos, pos.add(d));
	}

	// 內部 8 片隨前搖向外擴張的紅色扇葉
	const slices: { part: Part; dir: Vector3 }[] = [];
	for (let i = 0; i < arcSegs; i++) {
		const a = -halfRad + segAngle * (i + 0.5);
		const d = CFrame.fromAxisAngle(Vector3.yAxis, a).VectorToWorldSpace(p.dir);
		const slice = makePart("Slice", holder, new Vector3(0.5, 0.04, 0.5), RED_INNER, Enum.Material.SmoothPlastic, 0.58);
		slices.push({ part: slice, dir: d });
	}

	return (alpha) => {
		const curR = math.max(0.6, radius * (0.08 + 0.92 * alpha));
		const w = math.max(0.2, 2 * curR * math.sin(segAngle * 0.5) * 0.94);
		const trans = alpha > 0.85 ? 0.34 : 0.56;
		const col = alpha > 0.85 ? FLASH_WHITE : RED_INNER;
		for (const s of slices) {
			s.part.Size = new Vector3(w, 0.04, curR);
			s.part.Transparency = trans;
			s.part.Color = col;
			const mid = originFlat.add(s.dir.mul(curR * 0.5));
			s.part.CFrame = CFrame.lookAt(mid, mid.add(s.dir));
		}
	};
}

function buildAimLineTelegraph(p: EnemyTelegraphPayload, holder: Folder): (alpha: number, elapsed: number) => void {
	const lockAt = p.duration - (p.lockAt ?? 0.25);
	const beam = makePart("AimLine", holder, new Vector3(0.2, 0.06, p.radius), RED_INNER, Enum.Material.Neon, 0.2);
	let curDir = p.dir;
	let curOrigin = p.origin;

	return (alpha, elapsed) => {
		if (elapsed < lockAt) {
			const root = p.enemyModel.FindFirstChild("HumanoidRootPart");
			if (root?.IsA("BasePart")) {
				curOrigin = root.Position.add(new Vector3(0, 1.0, 0));
				const look = root.CFrame.LookVector;
				const flat = new Vector3(look.X, 0, look.Z);
				if (flat.Magnitude > 0.01) curDir = flat.Unit;
			}
		}
		const len = solidRayDist(curOrigin, curDir, p.radius);
		const mid = curOrigin.add(curDir.mul(len * 0.5));
		beam.Size = new Vector3(elapsed >= lockAt ? 0.32 : 0.2, 0.06, len);
		beam.CFrame = CFrame.lookAt(mid, mid.add(curDir));
		if (elapsed >= lockAt) {
			const pulse = math.floor(elapsed * 28) % 2 === 0;
			beam.Color = pulse ? FLASH_WHITE : RED_EDGE;
			beam.Transparency = 0.05;
		} else {
			beam.Color = RED_INNER;
			beam.Transparency = 0.25 - alpha * 0.15;
		}
	};
}

remotes.Telegraph.OnClientEvent.Connect((payload: EnemyTelegraphPayload) => {
	if (!payload || !payload.enemyModel || !payload.enemyModel.Parent) return;
	removeTelegraph(payload.id);
	const holder = new Instance("Folder");
	holder.Name = "Tel_" + payload.id;
	holder.Parent = fxFolder;

	let updater: (alpha: number, elapsed: number) => void;
	if (payload.style === "fleet") {
		const o = payload.origin;
		const ground = new Vector3(o.X, floorYAt(o, payload.enemyModel), o.Z);
		if (payload.kind === "lane") updater = buildFleetLanes(holder, ground, payload.dir, payload.lanes ?? []);
		else {
			updater = buildFleetRing(holder, ground);
			if (distToLocal(o) <= 150) showEnrageBanner("大火燒過來了！快靠近周瑜");
		}
	} else if (payload.style === "storm" && payload.kind === "sector") {
		const o = payload.origin;
		updater = buildStormTelegraph(holder, new Vector3(o.X, floorYAt(o, payload.enemyModel), o.Z), payload.dir);
	} else if (payload.kind === "circle") updater = buildCircleTelegraph(payload, holder);
	else if (payload.kind === "lane") updater = buildLaneTelegraph(payload, holder);
	else if (payload.kind === "sector") updater = buildSectorTelegraph(payload, holder);
	else updater = buildAimLineTelegraph(payload, holder);
	if (payload.style === "seal") {
		const circle = updater;
		const o = payload.origin;
		const paper = buildSealPaper(holder, new Vector3(o.X, floorYAt(o, payload.enemyModel) + LIFT, o.Z));
		updater = (alpha, elapsed) => {
			circle(alpha, elapsed);
			paper(alpha, elapsed);
		};
	}

	const lag = math.clamp(Workspace.GetServerTimeNow() - payload.serverTime, 0, payload.duration * 0.5);
	activeTelegraphs.set(payload.id, {
		id: payload.id,
		enemyModel: payload.enemyModel,
		folder: holder,
		startedAt: os.clock() - lag,
		duration: math.max(0.05, payload.duration),
		update: updater,
	});
	// 法術一次會放很多個預警，長柄武器的蓄力姿勢不適用。
	if (payload.style === undefined) startEnemySkillPose(payload, lag);
	else onMageTelegraph(payload.enemyModel, payload.style, payload.duration - lag);
	playTelegraphAlert(payload.kind, distToLocal(payload.origin));
	if (payload.style === "talisman") playTalismanCharge(distToLocal(payload.origin));
});

remotes.Cancel.OnClientEvent.Connect((telegraphId: number) => {
	removeTelegraph(telegraphId);
	cancelEnemySkillPose(telegraphId);
});

// ---------- 命中與狂暴演出 ----------

function showEnrageBanner(label: string, color = Color3.fromRGB(120, 22, 18)): void {
	const pg = player.FindFirstChildOfClass("PlayerGui");
	if (!pg) return;
	pg.FindFirstChild("BossEnrageBanner")?.Destroy();
	const gui = new Instance("ScreenGui");
	gui.Name = "BossEnrageBanner";
	gui.IgnoreGuiInset = true;
	gui.ResetOnSpawn = false;
	gui.Parent = pg;

	const frame = new Instance("Frame");
	frame.AnchorPoint = new Vector2(0.5, 0);
	frame.Position = new UDim2(0.5, 0, 0.14, 0);
	frame.Size = new UDim2(0, math.max(320, (utf8.len(label)[0] || 0) * 21 + 40), 0, 44);
	frame.BackgroundColor3 = color;
	frame.BackgroundTransparency = 0.15;
	frame.BorderSizePixel = 0;
	new Instance("UICorner", frame).CornerRadius = new UDim(0, 12);
	const stroke = new Instance("UIStroke", frame);
	stroke.Color = GOLD_ENRAGE;
	stroke.Thickness = 2.5;
	frame.Parent = gui;

	const text = new Instance("TextLabel");
	text.Size = UDim2.fromScale(1, 1);
	text.BackgroundTransparency = 1;
	text.Font = Enum.Font.GothamBlack;
	text.TextSize = 20;
	text.TextColor3 = GOLD_ENRAGE;
	text.Text = label;
	text.Parent = frame;

	task.delay(2.0, () => {
		if (!gui.Parent) return;
		const ti = new TweenInfo(0.45, Enum.EasingStyle.Quad, Enum.EasingDirection.Out);
		TweenService.Create(frame, ti, { BackgroundTransparency: 1 }).Play();
		TweenService.Create(text, ti, { TextTransparency: 1 }).Play();
		TweenService.Create(stroke, ti, { Transparency: 1 }).Play();
		task.delay(0.5, () => gui.Destroy());
	});
}

function playSlamBurst(origin: Vector3, radius: number, color: Color3, caster?: Model): void {
	const y = floorYAt(origin, caster) + LIFT + 0.06;
	const ring = makePart("SlamBurst", fxFolder, new Vector3(0.18, radius * 0.4, radius * 0.4), color, Enum.Material.Neon, 0.15);
	ring.Shape = Enum.PartType.Cylinder;
	ring.CFrame = new CFrame(origin.X, y, origin.Z).mul(CFrame.Angles(0, 0, math.pi / 2));
	TweenService.Create(ring, new TweenInfo(0.32, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
		Size: new Vector3(0.06, radius * 2.05, radius * 2.05),
		Transparency: 1,
	}).Play();
	task.delay(0.36, () => ring.Destroy());
}

const ARROW_SHAFT = Color3.fromRGB(196, 154, 92);
const ARROW_HEAD = Color3.fromRGB(214, 218, 224);
const ARROW_FLETCH = Color3.fromRGB(232, 196, 64);
const ARROW_TRAIL = Color3.fromRGB(255, 226, 150);
const ARROW_TRAIL_LIFE = 0.16;

/** 飛行中的箭：飛完或命中就移出。 */
const liveArrows = new Map<number, Model>();

/** 伺服器通知命中：箭與光尾立刻移除。找不到（沒收到發射訊息或已飛完）就忽略。 */
function removeArrow(id: number): void {
	const arrow = liveArrows.get(id);
	if (!arrow) return;
	liveArrows.delete(id);
	arrow.Destroy();
}

/** 遠程弓兵的箭矢：箭桿＋箭頭＋箭羽，尾端帶光尾，箭頭朝飛行方向（本地 -Z）。命中後箭身立刻移除，光尾淡出後整組銷毀。 */
function playProjectile(origin: Vector3, endPos: Vector3, speed: number, id?: number): void {
	const delta = endPos.sub(origin);
	const dist = delta.Magnitude;
	if (dist < 0.2) return;
	const dir = delta.Unit;
	const travelTime = math.max(0.04, dist / math.max(10, speed));
	// 垂直飛行時 lookAt 的預設上方向會退化，改用 X 軸當上方向。
	const up = math.abs(dir.Y) > 0.98 ? Vector3.xAxis : Vector3.yAxis;
	const startCf = CFrame.lookAt(origin, origin.add(dir), up);

	const arrow = new Instance("Model");
	arrow.Name = "EnemyArrow";
	const shaft = makePart("ArrowShaft", arrow, new Vector3(0.16, 0.16, 2.5), ARROW_SHAFT, Enum.Material.Wood, 0);
	shaft.CFrame = startCf;
	arrow.PrimaryPart = shaft;

	const head = makePart("ArrowHead", arrow, new Vector3(0.34, 0.34, 0.62), ARROW_HEAD, Enum.Material.Metal, 0);
	head.CFrame = startCf.mul(new CFrame(0, 0, -1.5));

	for (const roll of [0, math.pi / 2]) {
		const fletch = makePart("ArrowFletch", arrow, new Vector3(0.07, 0.46, 0.62), ARROW_FLETCH, Enum.Material.SmoothPlastic, 0);
		fletch.CFrame = startCf.mul(new CFrame(0, 0, 1.02)).mul(CFrame.Angles(0, 0, roll));
	}

	const a0 = new Instance("Attachment");
	a0.Position = new Vector3(0, 0.2, 1.25);
	a0.Parent = shaft;
	const a1 = new Instance("Attachment");
	a1.Position = new Vector3(0, -0.2, 1.25);
	a1.Parent = shaft;
	const trail = new Instance("Trail");
	trail.Name = "ArrowTrail";
	trail.Attachment0 = a0;
	trail.Attachment1 = a1;
	trail.Color = new ColorSequence(ARROW_TRAIL, Color3.fromRGB(255, 150, 70));
	trail.Transparency = new NumberSequence(0.15, 1);
	trail.Lifetime = ARROW_TRAIL_LIFE;
	trail.LightEmission = 0.7;
	trail.FaceCamera = true;
	trail.Parent = shaft;

	arrow.Parent = fxFolder;
	if (id !== undefined) liveArrows.set(id, arrow);

	// 全部零件都錨定，用 PivotTo 整支箭一起移動，不依賴焊接在錨定零件上的跟隨。
	const startedAt = os.clock();
	let conn: RBXScriptConnection | undefined;
	conn = RunService.Heartbeat.Connect(() => {
		if (!arrow.Parent) {
			conn?.Disconnect();
			return;
		}
		const alpha = math.clamp((os.clock() - startedAt) / travelTime, 0, 1);
		const pos = origin.Lerp(endPos, alpha);
		arrow.PivotTo(CFrame.lookAt(pos, pos.add(dir), up));
		if (alpha >= 1) conn?.Disconnect();
	});
	task.delay(travelTime, () => {
		conn?.Disconnect();
		if (id !== undefined) liveArrows.delete(id);
		if (!arrow.Parent) return;
		playArrowHit(distToLocal(endPos));
		arrow.PivotTo(CFrame.lookAt(endPos, endPos.add(dir), up));
		trail.Enabled = false;
		for (const d of arrow.GetDescendants()) {
			if (d.IsA("BasePart")) d.Transparency = 1;
		}
		const spark = makePart("ArrowSpark", fxFolder, new Vector3(0.9, 0.9, 0.9), Color3.fromRGB(255, 214, 140), Enum.Material.Neon, 0.15);
		spark.Shape = Enum.PartType.Ball;
		spark.CFrame = new CFrame(endPos);
		TweenService.Create(spark, new TweenInfo(0.18, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
			Size: new Vector3(2.2, 2.2, 2.2),
			Transparency: 1,
		}).Play();
		task.delay(0.2, () => spark.Destroy());
		// 等光尾自然淡完再銷毀，避免拖尾瞬間消失或殘留。
		task.delay(ARROW_TRAIL_LIFE + 0.05, () => arrow.Destroy());
	});
}

/** 變身爆發氣浪推開（水平物理 LinearVelocity，不扣血、不跳紅字、撞牆自動擋下）。 */
function applyTransformPush(velocity: Vector3): void {
	const ch = player.Character;
	const root = ch?.FindFirstChild("HumanoidRootPart");
	const hum = ch?.FindFirstChildOfClass("Humanoid");
	if (!root?.IsA("BasePart") || root.Anchored || !hum || hum.Health <= 0 || hum.PlatformStand) return;
	root.FindFirstChild("BossTransformPush")?.Destroy();
	const att = new Instance("Attachment");
	att.Name = "BossTransformPush";
	att.Parent = root;
	const lv = new Instance("LinearVelocity");
	lv.Attachment0 = att;
	lv.RelativeTo = Enum.ActuatorRelativeTo.World;
	lv.VelocityConstraintMode = Enum.VelocityConstraintMode.Vector;
	lv.VectorVelocity = new Vector3(velocity.X, 0, velocity.Z);
	lv.MaxForce = 50000;
	lv.Parent = att;
	Debris.AddItem(lv, 0.22);
	Debris.AddItem(att, 0.22);
}

function attachBossEnrageAura(boss: Model): void {
	if (!boss.Parent || boss.FindFirstChild("BossEnrageAura")) return;
	const hl = new Instance("Highlight");
	hl.Name = "BossEnrageAura";
	hl.FillColor = Color3.fromRGB(255, 68, 36);
	hl.FillTransparency = 0.86;
	hl.OutlineColor = GOLD_ENRAGE;
	hl.OutlineTransparency = 0.15;
	hl.DepthMode = Enum.HighlightDepthMode.Occluded;
	hl.Parent = boss;

	const hum = boss.FindFirstChildOfClass("Humanoid");
	hum?.Died.Once(() => hl.Destroy());
}

/** Boss 重擊鏡頭震動：近距離全幅，隨距離線性衰減到 maxDist 歸零；遵守 ReducedMotionEnabled。 */
function bossImpactShake(dist: number, amp: number, dur: number, maxDist: number): void {
	if (GuiService.ReducedMotionEnabled || dist >= maxDist) return;
	const k = math.clamp(1 - (dist / maxDist) * 0.8, 0.2, 1);
	shake(amp * k, dur);
}

remotes.Impact.OnClientEvent.Connect((p: EnemyImpactPayload) => {
	if (!p) return;
	const dist = distToLocal(p.origin);
	onEnemySkillImpactPose(p.kind, p.enemyModel);
	if (p.enemyModel) onMageImpact(p.enemyModel, p.kind, p.duration);
	if (p.kind === "projectile" && p.endPos && p.projectileStyle === "talisman") {
		const endPos = p.endPos;
		playTalismanRelease(dist);
		playTalisman(fxFolder, p.origin, endPos, p.speed ?? 48, p.projectileId, () => playTalismanHit(distToLocal(endPos)));
		return;
	}
	if (p.kind === "projectile" && p.endPos) {
		playArrowRelease(dist);
		playProjectile(p.origin, p.endPos, p.speed ?? 70, p.projectileId);
		return;
	}
	if (p.kind === "projectileHit") {
		if (p.projectileId !== undefined && burstTalisman(fxFolder, p.projectileId, p.origin)) {
			playTalismanHit(dist);
			return;
		}
		if (p.projectileId !== undefined) removeArrow(p.projectileId);
		playArrowHit(dist);
		return;
	}
	if (p.kind === "thunder" || p.kind === "sealBlast") {
		const r = p.radius ?? 6;
		const ground = new Vector3(p.origin.X, floorYAt(p.origin, p.enemyModel), p.origin.Z);
		const thunder = p.kind === "thunder";
		if (thunder) {
			playThunderStrike(fxFolder, ground);
			playThunderCrack(dist);
		} else playSlamImpact("slam", dist);
		playSlamBurst(p.origin, r, thunder ? Color3.fromRGB(206, 160, 255) : GOLD_ENRAGE, p.enemyModel);
		// 落雷很密，厚塵牆只留給爆符，手機才撐得住。
		if (!thunder) playDustShockwave(ground, r, 0.7);
		bossImpactShake(dist, thunder ? 0.22 : 0.35, 0.2, 60);
		return;
	}
	if (p.kind === "stormStart" || p.kind === "stormWave" || p.kind === "stormEnd" || p.kind === "stormBreak") {
		if (p.kind === "stormBreak") return breakStorm(p.enemyModel);
		const ground = new Vector3(p.origin.X, floorYAt(p.origin, p.enemyModel), p.origin.Z);
		if (p.kind === "stormStart") {
			if (!p.enemyModel) return;
			startStorm(fxFolder, p.enemyModel, ground, p.duration ?? 8);
			playStormStart(dist);
			if (dist <= 150) showEnrageBanner("太平天雷！快躲到沒有紅光的地方", Color3.fromRGB(74, 28, 128));
		} else if (p.kind === "stormWave") {
			playStormWave(fxFolder, ground, p.dir ?? Vector3.zAxis);
			playStormStrike(dist);
			bossImpactShake(dist, 0.32, 0.25, 90);
		} else {
			const r = p.radius ?? 17;
			playStormEnd(fxFolder, ground);
			playStormFinale(dist);
			playSlamBurst(p.origin, r, Color3.fromRGB(206, 160, 255), p.enemyModel);
			playDustShockwave(ground, r, 0.55);
			bossImpactShake(dist, 0.6, 0.45, 95);
		}
		return;
	}
	if (p.kind === "fleetStart" || p.kind === "fleetWave" || p.kind === "fleetEnd" || p.kind === "fleetBreak") {
		if (p.kind === "fleetBreak") return breakFleet(p.enemyModel);
		const ground = new Vector3(p.origin.X, floorYAt(p.origin, p.enemyModel), p.origin.Z);
		const dir = p.dir ?? Vector3.zAxis;
		if (p.kind === "fleetStart") {
			if (!p.enemyModel) return;
			startFleetFx(fxFolder, p.enemyModel, ground, p.endPos ?? p.origin, dir, p.duration ?? 14);
			startEastWindPose(p.enemyModel, p.duration ?? 14);
			playEastWindStart(dist);
			if (dist <= 150) showEnrageBanner("赤壁東風！火船來了，躲進沒有紅光的水道");
		} else if (p.kind === "fleetWave") {
			playFleetLaunch(dist);
			playFleetWave(fxFolder, ground, dir, p.lanes ?? [], (at) => {
				const d = distToLocal(at);
				playShipCrash(d);
				bossImpactShake(d, 0.3, 0.22, 60);
			});
		} else {
			playFleetEnd(fxFolder, ground);
			playFleetFinale(dist);
			bossImpactShake(dist, 0.6, 0.45, 95);
		}
		return;
	}
	if (p.kind === "smoke") {
		playSmokeEscape(dist);
		playYellowSmoke(fxFolder, p.origin);
		if (p.endPos) playYellowSmoke(fxFolder, p.endPos);
		return;
	}
	if (p.kind === "healStart" || p.kind === "healBreak" || p.kind === "healDone") {
		const boss = p.enemyModel;
		if (p.kind !== "healStart") playHealCue(p.kind === "healBreak" ? "break" : "done", dist);
		if (!boss) return;
		if (p.kind === "healStart") {
			const seconds = p.duration ?? 3;
			startHealBar(boss, seconds);
			playGulps(seconds, () => isDrinking(boss), () => distToLocal(boss.GetPivot().Position));
		} else endHealBar(boss, p.kind === "healBreak");
		return;
	}
	if (p.kind === "slam") {
		const slamR = p.radius ?? 10;
		playSlamImpact("slam", dist);
		playHeavyImpactSound(dist, slamR >= 12 ? 1.1 : 1);
		playSlamBurst(p.origin, slamR, RED_EDGE, p.enemyModel);
		playDustShockwave(new Vector3(p.origin.X, floorYAt(p.origin, p.enemyModel), p.origin.Z), slamR, slamR >= 12 ? 1.15 : 0.95);
		bossImpactShake(dist, 0.45, 0.3, 80);
		return;
	}
	if (p.kind === "bossLand") {
		const landR = p.radius ?? 13;
		playSlamImpact("slam", dist);
		playDustShockwave(new Vector3(p.origin.X, floorYAt(p.origin, p.enemyModel), p.origin.Z), landR, 1.25);
		playHeavyImpactSound(dist, 1);
		bossImpactShake(dist, 0.5, 0.35, 90);
		return;
	}
	if (p.kind === "shockwave") {
		playSlamImpact("shockwave", dist);
		if (p.enemyModel && p.dir && getModelAnimProfile(p.enemyModel).id === "heavy_elite") {
			// 菁英是用鐵錘砸地，特效放在錘頭落點；傷害扇形仍由伺服器從腳下算。
			const at = p.origin.add(p.dir.mul(HEAVY_SLAM_REACH));
			const reach = math.max((p.radius ?? 13) - HEAVY_SLAM_REACH, 4);
			playHeavyImpactSound(dist, 1);
			playSlamBurst(at, reach, Color3.fromRGB(255, 132, 68), p.enemyModel);
			playDustShockwave(new Vector3(at.X, floorYAt(at, p.enemyModel), at.Z), reach, 0.8);
			bossImpactShake(dist, 0.3, 0.22, 60);
			return;
		}
		playSlamBurst(p.origin, (p.radius ?? 14) * 0.85, Color3.fromRGB(255, 132, 68), p.enemyModel);
		return;
	}
	if (p.kind === "chargeEnd") {
		playSlamImpact("chargeEnd", dist);
		playSlamBurst(p.origin, 5, Color3.fromRGB(255, 150, 90), p.enemyModel);
		return;
	}
	if (p.kind === "transform" && p.enemyModel) {
		const dur = p.duration ?? 2.2;
		playBossTransformCharge(dist);
		if (!isMageModel(p.enemyModel)) startBossTransformPose(p.enemyModel, dur);
		playBossTransformFx(fxFolder, p.enemyModel, p.origin, floorYAt(p.origin, p.enemyModel), dur);
		return;
	}
	if (p.kind === "enrage") {
		playBossEnrage(dist);
		const burstR = p.radius ?? 16;
		playSlamBurst(p.origin, burstR, GOLD_ENRAGE, p.enemyModel);
		if (p.radius !== undefined) {
			const burstFloorY = floorYAt(p.origin, p.enemyModel);
			playBossTransformBurstFx(fxFolder, p.origin, burstFloorY, burstR);
			playDustShockwave(new Vector3(p.origin.X, burstFloorY, p.origin.Z), burstR, 1.35);
		}
		if (p.pushVelocity !== undefined) applyTransformPush(p.pushVelocity);
		if (p.radius !== undefined) playHeavyImpactSound(dist, 1.25);
		bossImpactShake(dist, 0.65, 0.42, 95);
		if (p.enemyModel) attachBossEnrageAura(p.enemyModel);
		if (p.label && dist <= 150) {
			showEnrageBanner(p.label);
		}
	}
});

remotes.PerfectDodge.OnClientEvent.Connect((payload: PerfectDodgePayload) => {
	if (!payload) return;
	playPerfectDodgeFx(payload);
});

// 每幀更新預警進度並自動清理已死亡／消失敵人的預警。
RunService.RenderStepped.Connect(() => {
	const now = os.clock();
	const toRemove: number[] = [];
	for (const [id, entry] of activeTelegraphs) {
		const hum = entry.enemyModel.Parent ? entry.enemyModel.FindFirstChildOfClass("Humanoid") : undefined;
		const elapsed = now - entry.startedAt;
		if (!entry.enemyModel.Parent || !hum || hum.Health <= 0 || elapsed >= entry.duration + 0.08) {
			toRemove.push(id);
			continue;
		}
		entry.update(math.clamp(elapsed / entry.duration, 0, 1), elapsed);
	}
	for (const id of toRemove) removeTelegraph(id);
});

player.GetAttributeChangedSignal(IN_DUNGEON).Connect(() => {
	clearAllTelegraphs();
});
