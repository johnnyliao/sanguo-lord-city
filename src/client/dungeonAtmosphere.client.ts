// 副本氣氛控制（只在本機客戶端改 Lighting，主地圖其他玩家維持原樣）。
// 進入副本（LocalPlayer 屬性 InDungeon / DungeonId）時先記住主地圖的 Lighting，再依 DungeonDef.atmosphere 平滑套用；
// 離開時平滑轉回記住的值。記住的值只在「完全回到主地圖」後才丟掉，快速進出或中途被外觀預覽接管都不會誤記。
import { getDungeonDef, type DungeonAtmosphereDef, type DungeonId } from "shared/dungeons";
import { DUNGEON_ID, IN_DUNGEON } from "shared/dungeonNet";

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
let atmoExisted = false;
let applied = false;
let appliedDungeonId: DungeonId | undefined;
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

function themeLight(base: LightSnap, theme: DungeonAtmosphereDef): LightSnap {
	return {
		ClockTime: theme.clockTime,
		Brightness: math.max(theme.minBrightness, base.Brightness * theme.brightnessScale),
		Ambient: theme.ambient,
		OutdoorAmbient: theme.outdoorAmbient,
		ColorShift_Top: theme.colorShiftTop,
		ColorShift_Bottom: theme.colorShiftBottom,
		FogColor: theme.fogColor,
		FogStart: math.max(base.FogStart, theme.minFogStart),
		FogEnd: math.max(base.FogEnd, theme.minFogEnd),
	};
}

function findAtmosphere(): Atmosphere | undefined {
	return Lighting.FindFirstChildOfClass("Atmosphere");
}

function stopEmbers(): void {
	emberConn?.Disconnect();
	emberConn = undefined;
	ember?.Destroy();
	ember = undefined;
}

function startEmbers(theme: DungeonAtmosphereDef): void {
	stopEmbers();
	if (!theme.embers.enabled) return;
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
	e.Color = new ColorSequence(theme.embers.colorStart, theme.embers.colorEnd);
	e.Size = new NumberSequence(0.18, 0.35);
	e.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.2, 0.45), new NumberSequenceKeypoint(1, 1)]);
	e.Lifetime = new NumberRange(3, 5);
	e.Rate = MOBILE ? theme.embers.rateMobile : theme.embers.rateDesktop;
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

function previewActive(): boolean {
	return Workspace.GetAttribute(PREVIEW_ACTIVE) === true;
}

function enter(): void {
	const def = getDungeonDef(player.GetAttribute(DUNGEON_ID));
	if (applied && appliedDungeonId === def.id) return;
	if (snapshot === undefined) {
		snapshot = readLight();
		const a = findAtmosphere();
		atmoExisted = a !== undefined;
		atmoSnapshot = a !== undefined ? readAtmo(a) : undefined;
	}
	applied = true;
	appliedDungeonId = def.id;
	cancelTweens();
	const base = snapshot!;
	tween(Lighting, themeLight(base, def.atmosphere) as unknown as Record<string, unknown>);
	let a = findAtmosphere();
	if (a === undefined) {
		a = new Instance("Atmosphere");
		a.Name = TEMP_ATMOSPHERE;
		a.Parent = Lighting;
	}
	tween(a, def.atmosphere.atmosphere as unknown as Record<string, unknown>);
	startEmbers(def.atmosphere);
}

let epoch = 0;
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
	appliedDungeonId = undefined;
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
	if (previewActive()) return;
	if (inside) {
		if (applied && previewEnded) {
			applied = false;
			appliedDungeonId = undefined;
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
player.GetAttributeChangedSignal(DUNGEON_ID).Connect(sync);
Workspace.GetAttributeChangedSignal(PREVIEW_ACTIVE).Connect(() => {
	if (previewActive()) {
		cancelTweens();
		return;
	}
	previewEnded = true;
	task.defer(sync);
});
sync();
