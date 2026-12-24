// 黃巾試煉的黃昏烽火氣氛（只在本機客戶端改 Lighting，主地圖的其他玩家仍是白天）。
// 進入副本（LocalPlayer 屬性 InDungeon）時先記住主地圖的 Lighting，再平滑轉成黃昏；離開時平滑轉回記住的值。
// 記住的值只在「完全回到主地圖」後才丟掉，快速進出或中途被外觀預覽接管都不會把黃昏誤記成主地圖。
import { IN_DUNGEON } from "shared/dungeonNet";

const Lighting = game.GetService("Lighting");
const Players = game.GetService("Players");
const TweenService = game.GetService("TweenService");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");
const UserInput = game.GetService("UserInputService");

const player = Players.LocalPlayer;
const FADE = 0.8;
const TEMP_ATMOSPHERE = "DungeonAtmosphereTemp";
const PREVIEW_ACTIVE = "LookPreviewActive";
const MOBILE = UserInput.TouchEnabled && !UserInput.KeyboardEnabled;

interface LightSnap {
	ClockTime: number;
	Brightness: number;
	Ambient: Color3;
	OutdoorAmbient: Color3;
	ColorShift_Top: Color3;
	ColorShift_Bottom: Color3;
	FogColor: Color3;
	FogStart: number;
	FogEnd: number;
}
interface AtmoSnap {
	Density: number;
	Offset: number;
	Color: Color3;
	Decay: Color3;
	Glare: number;
	Haze: number;
}

let snapshot: LightSnap | undefined;
let atmoSnapshot: AtmoSnap | undefined;
/** 進入副本時 Atmosphere 是否本來就存在；不存在時我們建的臨時 Atmosphere 離開時要刪掉。 */
let atmoExisted = false;
let applied = false;
let tweens: Tween[] = [];
let ember: Part | undefined;
let emberConn: RBXScriptConnection | undefined;

function readLight(): LightSnap {
	return {
		ClockTime: Lighting.ClockTime,
		Brightness: Lighting.Brightness,
		Ambient: Lighting.Ambient,
		OutdoorAmbient: Lighting.OutdoorAmbient,
		ColorShift_Top: Lighting.ColorShift_Top,
		ColorShift_Bottom: Lighting.ColorShift_Bottom,
		FogColor: Lighting.FogColor,
		FogStart: Lighting.FogStart,
		FogEnd: Lighting.FogEnd,
	};
}
function readAtmo(a: Atmosphere): AtmoSnap {
	return { Density: a.Density, Offset: a.Offset, Color: a.Color, Decay: a.Decay, Glare: a.Glare, Haze: a.Haze };
}

function cancelTweens(): void {
	for (const t of tweens) t.Cancel();
	tweens = [];
}
function tween(inst: Instance, goals: Record<string, unknown>): void {
	const t = TweenService.Create(inst, new TweenInfo(FADE, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), goals);
	tweens.push(t);
	t.Play();
}

function duskLight(base: LightSnap): LightSnap {
	return {
		ClockTime: 17.6,
		Brightness: math.max(1.6, base.Brightness * 0.85),
		Ambient: Color3.fromRGB(92, 76, 70),
		OutdoorAmbient: Color3.fromRGB(118, 92, 78),
		ColorShift_Top: Color3.fromRGB(255, 184, 112),
		ColorShift_Bottom: Color3.fromRGB(120, 70, 44),
		FogColor: Color3.fromRGB(176, 118, 82),
		// 霧從很遠才開始，戰鬥視野保持清楚。
		FogStart: math.max(base.FogStart, 220),
		FogEnd: math.max(base.FogEnd, 1400),
	};
}
const DUSK_ATMO: AtmoSnap = {
	Density: 0.34,
	Offset: 0.1,
	Color: Color3.fromRGB(214, 160, 118),
	Decay: Color3.fromRGB(150, 92, 62),
	Glare: 0.3,
	Haze: 1.9,
};

function findAtmosphere(): Atmosphere | undefined {
	return Lighting.FindFirstChildOfClass("Atmosphere");
}

function startEmbers(): void {
	if (ember !== undefined) return;
	const p = new Instance("Part");
	p.Name = "DungeonEmbers";
	p.Anchored = true;
	p.CanCollide = false;
	p.CanQuery = false;
	p.CanTouch = false;
	p.CastShadow = false;
	p.Transparency = 1;
	p.Size = new Vector3(40, 1, 40);
	const e = new Instance("ParticleEmitter");
	e.Texture = "rbxasset://textures/particles/smoke_main.dds";
	e.Color = new ColorSequence(Color3.fromRGB(255, 170, 80), Color3.fromRGB(120, 100, 90));
	e.Size = new NumberSequence(0.18, 0.35);
	e.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.2, 0.45), new NumberSequenceKeypoint(1, 1)]);
	e.Lifetime = new NumberRange(3, 5);
	e.Rate = MOBILE ? 8 : 15;
	e.Speed = new NumberRange(0.6, 1.6);
	e.SpreadAngle = new Vector2(180, 180);
	e.Acceleration = new Vector3(0.6, 0.8, 0.3);
	e.Rotation = new NumberRange(0, 360);
	e.RotSpeed = new NumberRange(-40, 40);
	e.LightEmission = 0.5;
	e.Parent = p;
	p.Parent = Workspace;
	ember = p;
	emberConn = RunService.Heartbeat.Connect(() => {
		const root = player.Character?.FindFirstChild("HumanoidRootPart");
		if (root?.IsA("BasePart")) p.CFrame = new CFrame(root.Position.add(new Vector3(0, 12, 0)));
	});
}
function stopEmbers(): void {
	emberConn?.Disconnect();
	emberConn = undefined;
	ember?.Destroy();
	ember = undefined;
}

function previewActive(): boolean {
	return Workspace.GetAttribute(PREVIEW_ACTIVE) === true;
}

function enter(): void {
	if (applied) return;
	if (snapshot === undefined) {
		snapshot = readLight();
		const a = findAtmosphere();
		atmoExisted = a !== undefined;
		atmoSnapshot = a !== undefined ? readAtmo(a) : undefined;
	}
	applied = true;
	cancelTweens();
	const base = snapshot!;
	tween(Lighting, duskLight(base) as unknown as Record<string, unknown>);
	let a = findAtmosphere();
	if (a === undefined) {
		a = new Instance("Atmosphere");
		a.Name = TEMP_ATMOSPHERE;
		a.Parent = Lighting;
	}
	tween(a, DUSK_ATMO as unknown as Record<string, unknown>);
	startEmbers();
}

/** 每次狀態改變就加一，讓舊的延遲收尾不會蓋掉新的狀態。 */
let epoch = 0;
/** 已離開副本、但還沒把主地圖的值精確寫回（例如期間開了外觀預覽）。 */
let restorePending = false;
let previewEnded = false;

function writeBack(): void {
	const base = snapshot;
	if (base === undefined) return;
	Lighting.ClockTime = base.ClockTime;
	Lighting.Brightness = base.Brightness;
	Lighting.Ambient = base.Ambient;
	Lighting.OutdoorAmbient = base.OutdoorAmbient;
	Lighting.ColorShift_Top = base.ColorShift_Top;
	Lighting.ColorShift_Bottom = base.ColorShift_Bottom;
	Lighting.FogColor = base.FogColor;
	Lighting.FogStart = base.FogStart;
	Lighting.FogEnd = base.FogEnd;
	const cur = findAtmosphere();
	const saved = atmoSnapshot;
	if (!atmoExisted) {
		if (cur !== undefined && cur.Name === TEMP_ATMOSPHERE) cur.Destroy();
	} else if (cur !== undefined && saved !== undefined) {
		cur.Density = saved.Density;
		cur.Offset = saved.Offset;
		cur.Color = saved.Color;
		cur.Decay = saved.Decay;
		cur.Glare = saved.Glare;
		cur.Haze = saved.Haze;
	}
}

/** 回到主地圖後的收尾：精確寫回並丟掉記住的值。預覽開著時先不做，等預覽關掉再做。 */
function finishRestore(token: number): void {
	if (token !== epoch || applied || player.GetAttribute(IN_DUNGEON) === true) return;
	if (previewActive()) return;
	cancelTweens();
	writeBack();
	restorePending = false;
	snapshot = undefined;
	atmoSnapshot = undefined;
}

function leave(): void {
	if (!applied || snapshot === undefined) return;
	applied = false;
	restorePending = true;
	const token = ++epoch;
	cancelTweens();
	stopEmbers();
	const base = snapshot;
	tween(Lighting, base as unknown as Record<string, unknown>);
	const a = findAtmosphere();
	if (a !== undefined && atmoExisted && atmoSnapshot !== undefined) {
		tween(a, atmoSnapshot as unknown as Record<string, unknown>);
	}
	task.delay(FADE + 0.05, () => finishRestore(token));
}

function sync(): void {
	const inside = player.GetAttribute(IN_DUNGEON) === true;
	// 外觀預覽會自己改 Lighting，預覽期間不插手，關掉後再依目前狀態套用。
	if (previewActive()) return;
	if (inside) {
		if (applied && previewEnded) {
			// 預覽期間我們沒動 Lighting；預覽關掉後它還原成預覽開始時的值，所以重新套一次黃昏。
			applied = false;
		}
		previewEnded = false;
		epoch++;
		restorePending = false;
		enter();
	} else if (applied) {
		leave();
	} else if (restorePending) {
		finishRestore(epoch);
	}
}

player.GetAttributeChangedSignal(IN_DUNGEON).Connect(sync);
Workspace.GetAttributeChangedSignal(PREVIEW_ACTIVE).Connect(() => {
	if (previewActive()) {
		cancelTweens();
		return;
	}
	// 預覽關閉時它會把 Lighting 還原成預覽開始時的值；下一幀再依副本狀態重新套用。
	previewEnded = true;
	task.defer(sync);
});
sync();
