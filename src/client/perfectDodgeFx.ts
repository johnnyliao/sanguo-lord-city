// 客戶端：完美閃避回饋（金白螢幕邊緣閃光、人物金白瞬閃、浮字提示、可疊加的輕微鏡頭 FOV 拉衝與專屬音效）。
import type { PerfectDodgePayload } from "shared/enemySkillNet";
import { playPerfectDodge } from "./combatSfx";

const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const TweenService = game.GetService("TweenService");
const Workspace = game.GetService("Workspace");

const player = Players.LocalPlayer;
const GOLD_BRIGHT = Color3.fromRGB(255, 244, 198);
const GOLD_RICH = Color3.fromRGB(255, 206, 72);

// 可疊加的 FOV 拉衝（比照 chargedBeamFx.ts，只加減自己套用的差量，絕不覆寫或殘留偏移）。
let fovConn: RBXScriptConnection | undefined;
let fovCam: Camera | undefined;
let fovApplied = 0;
const FOV_MIN = 40;
const FOV_MAX = 80;

function stopFovPunch(): void {
	fovConn?.Disconnect();
	fovConn = undefined;
	if (fovCam && fovCam.Parent && fovApplied !== 0) {
		fovCam.FieldOfView -= fovApplied;
	}
	fovApplied = 0;
	fovCam = undefined;
}

function playFovPunch(): void {
	stopFovPunch();
	const cam = Workspace.CurrentCamera;
	if (!cam) return;
	fovCam = cam;
	const started = os.clock();
	const IN_TIME = 0.07;
	const OUT_TIME = 0.22;
	const PEAK = 5.5;

	fovConn = RunService.RenderStepped.Connect(() => {
		const activeCam = Workspace.CurrentCamera;
		if (!activeCam || activeCam !== fovCam) {
			stopFovPunch();
			return;
		}
		const dt = os.clock() - started;
		let delta = 0;
		if (dt < IN_TIME) {
			const k = dt / IN_TIME;
			delta = PEAK * (1 - (1 - k) * (1 - k));
		} else if (dt < IN_TIME + OUT_TIME) {
			const k = (dt - IN_TIME) / OUT_TIME;
			delta = PEAK * (1 - k) * (1 - k);
		} else {
			stopFovPunch();
			return;
		}
		// 只套用自己的差量，並限制 FOV 上限，避免與其他 FOV 效果疊加後畫面瞬間變廣、看到牆外。
		const before = activeCam.FieldOfView;
		const wanted = before + delta - fovApplied;
		const clamped = math.clamp(wanted, FOV_MIN, FOV_MAX);
		activeCam.FieldOfView = clamped;
		fovApplied += clamped - before;
	});
}

function playCharacterFlash(): void {
	const ch = player.Character;
	if (!ch || !ch.Parent) return;
	ch.FindFirstChild("PerfectDodgeGlow")?.Destroy();
	const hl = new Instance("Highlight");
	hl.Name = "PerfectDodgeGlow";
	hl.FillColor = GOLD_BRIGHT;
	hl.FillTransparency = 0.35;
	hl.OutlineColor = GOLD_RICH;
	hl.OutlineTransparency = 0;
	hl.DepthMode = Enum.HighlightDepthMode.Occluded;
	hl.Parent = ch;

	TweenService.Create(hl, new TweenInfo(0.28, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
		FillTransparency: 1,
		OutlineTransparency: 1,
	}).Play();
	task.delay(0.3, () => {
		if (hl.Parent) hl.Destroy();
	});
}

function playScreenAndText(reducedSec: number): void {
	const pg = player.FindFirstChildOfClass("PlayerGui");
	if (!pg) return;
	pg.FindFirstChild("PerfectDodgeFxGui")?.Destroy();

	const gui = new Instance("ScreenGui");
	gui.Name = "PerfectDodgeFxGui";
	gui.IgnoreGuiInset = true;
	gui.ResetOnSpawn = false;
	gui.DisplayOrder = 18;
	gui.Parent = pg;

	// 螢幕金白微閃與邊緣光暈
	const flash = new Instance("Frame");
	flash.Name = "EdgeFlash";
	flash.Size = UDim2.fromScale(1, 1);
	flash.BackgroundColor3 = GOLD_BRIGHT;
	flash.BackgroundTransparency = 0.84;
	flash.BorderSizePixel = 0;
	flash.Active = false;
	flash.Parent = gui;

	const edge = new Instance("UIStroke");
	edge.Color = GOLD_RICH;
	edge.Thickness = 10;
	edge.Transparency = 0.2;
	edge.Parent = flash;

	TweenService.Create(flash, new TweenInfo(0.28, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
		BackgroundTransparency: 1,
	}).Play();
	TweenService.Create(edge, new TweenInfo(0.32, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
		Transparency: 1,
		Thickness: 2,
	}).Play();

	// 浮字提示
	const label = new Instance("TextLabel");
	label.Name = "PerfectDodgeLabel";
	label.AnchorPoint = new Vector2(0.5, 0.5);
	label.Position = new UDim2(0.5, 0, 0.36, 0);
	label.Size = new UDim2(0, 320, 0, 44);
	label.BackgroundTransparency = 1;
	label.Font = Enum.Font.GothamBlack;
	label.TextSize = 26;
	label.TextColor3 = GOLD_BRIGHT;
	label.TextStrokeColor3 = Color3.fromRGB(130, 74, 12);
	label.TextStrokeTransparency = 0.15;
	const secs = math.floor(reducedSec + 0.5);
	label.Text = secs >= 1 ? `完美閃避！ 必殺 -${secs}s` : "完美閃避！";
	label.Parent = gui;

	const scale = new Instance("UIScale");
	scale.Scale = 0.65;
	scale.Parent = label;

	TweenService.Create(scale, new TweenInfo(0.16, Enum.EasingStyle.Back, Enum.EasingDirection.Out), {
		Scale: 1.08,
	}).Play();
	TweenService.Create(label, new TweenInfo(0.75, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
		Position: new UDim2(0.5, 0, 0.28, 0),
	}).Play();
	task.delay(0.4, () => {
		if (!label.Parent) return;
		TweenService.Create(label, new TweenInfo(0.35, Enum.EasingStyle.Quad, Enum.EasingDirection.In), {
			TextTransparency: 1,
			TextStrokeTransparency: 1,
		}).Play();
	});
	task.delay(0.82, () => {
		if (gui.Parent) gui.Destroy();
	});
}

export function playPerfectDodgeFx(payload: PerfectDodgePayload): void {
	playPerfectDodge();
	playFovPunch();
	playCharacterFlash();
	playScreenAndText(payload.reducedSec);
}

export function cleanupPerfectDodgeFx(): void {
	stopFovPunch();
	player.FindFirstChildOfClass("PlayerGui")?.FindFirstChild("PerfectDodgeFxGui")?.Destroy();
}
