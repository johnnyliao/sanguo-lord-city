// 低血量重傷效果（客戶端）：本機玩家血量 <= 35% 時，螢幕周圍浮出暗紅紅暈並緩慢脈動；
// <= 20% 時改為較快的雙搏心跳節奏、紅暈更深。純 Frame + UIGradient 組成（4 邊 + 4 角），不依賴圖片 ID。
// 血量回到 35% 以上平順淡出，淡出後關閉 ScreenGui 並斷開 RenderStepped（滿血零開銷）。
// 死亡、捕捉中（LocalPlayer "Capturing"）或外觀預覽中（Workspace "LookPreviewActive"）立即隱藏。

const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");
const GuiService = game.GetService("GuiService");

const player = Players.LocalPlayer;

const WARN_RATIO = 0.35;
const CRITICAL_RATIO = 0.2;
const FADE_IN_SECONDS = 0.25;
const FADE_OUT_SECONDS = 0.3;
const WARN_HZ = 1.0;
const CRITICAL_HZ = 2.15;
const BLOOD = Color3.fromRGB(120, 6, 10);
const BLOOD_DARK = Color3.fromRGB(92, 2, 6);

const EDGE_FADE = new NumberSequence([
	new NumberSequenceKeypoint(0, 0),
	new NumberSequenceKeypoint(0.55, 0.62),
	new NumberSequenceKeypoint(1, 1),
]);
const CORNER_FADE = new NumberSequence([
	new NumberSequenceKeypoint(0, 0),
	new NumberSequenceKeypoint(0.5, 0.7),
	new NumberSequenceKeypoint(1, 1),
]);

// ---------- 畫面 ----------

const gui = new Instance("ScreenGui");
gui.Name = "LowHpVignette";
gui.IgnoreGuiInset = true;
gui.ScreenInsets = Enum.ScreenInsets.None;
gui.ResetOnSpawn = false;
gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling;
// 主戰鬥 HUD（FieldCombatHud，含手機觸控按鈕）與 Boss 橫幅未設 DisplayOrder（預設 0），
// 其餘 HUD／選單皆 >= 1，死亡畫面為 115；設 -1 讓紅暈永遠畫在所有 HUD 與按鈕之下。
gui.DisplayOrder = -1;
gui.Enabled = false;
gui.Parent = player.WaitForChild("PlayerGui");

const root = new Instance("CanvasGroup");
root.Name = "Vignette";
root.Size = UDim2.fromScale(1, 1);
root.BackgroundTransparency = 1;
root.BorderSizePixel = 0;
root.Active = false;
root.Selectable = false;
root.Interactable = false;
root.GroupTransparency = 1;
root.Parent = gui;

function piece(name: string, anchor: Vector2, position: UDim2, size: UDim2, rotation: number, corner: boolean): void {
	const frame = new Instance("Frame");
	frame.Name = name;
	frame.AnchorPoint = anchor;
	frame.Position = position;
	frame.Size = size;
	frame.BackgroundColor3 = corner ? BLOOD_DARK : BLOOD;
	frame.BackgroundTransparency = 0;
	frame.BorderSizePixel = 0;
	frame.Active = false;
	frame.Selectable = false;
	frame.Interactable = false;
	frame.Parent = root;
	const gradient = new Instance("UIGradient");
	gradient.Rotation = rotation;
	gradient.Transparency = corner ? CORNER_FADE : EDGE_FADE;
	gradient.Parent = frame;
}

// UIGradient.Rotation：0 由左至右、90 由上至下（順時針），外側（螢幕邊緣）不透明、內側完全透明。
piece("Top", new Vector2(0, 0), UDim2.fromScale(0, 0), UDim2.fromScale(1, 0.17), 90, false);
piece("Bottom", new Vector2(0, 1), UDim2.fromScale(0, 1), UDim2.fromScale(1, 0.17), 270, false);
piece("Left", new Vector2(0, 0), UDim2.fromScale(0, 0), UDim2.fromScale(0.12, 1), 0, false);
piece("Right", new Vector2(1, 0), UDim2.fromScale(1, 0), UDim2.fromScale(0.12, 1), 180, false);
piece("TopLeft", new Vector2(0, 0), UDim2.fromScale(0, 0), UDim2.fromScale(0.28, 0.24), 45, true);
piece("TopRight", new Vector2(1, 0), UDim2.fromScale(1, 0), UDim2.fromScale(0.28, 0.24), 135, true);
piece("BottomRight", new Vector2(1, 1), UDim2.fromScale(1, 1), UDim2.fromScale(0.28, 0.24), 225, true);
piece("BottomLeft", new Vector2(0, 1), UDim2.fromScale(0, 1), UDim2.fromScale(0.28, 0.24), 315, true);

// ---------- 狀態 ----------

let humanoid: Humanoid | undefined;
let boundCharacter: Model | undefined;
const charConns: RBXScriptConnection[] = [];
let renderConn: RBXScriptConnection | undefined;
let mode: "off" | "active" | "fading" = "off";
let shown = 0; // 目前淡入／淡出係數 0..1
let fadeFrom = 0;
let fadeClock = 0;
let pulseClock = 0;

function clearCharConns(): void {
	for (const conn of charConns) conn.Disconnect();
	charConns.clear();
}

function stopRender(): void {
	renderConn?.Disconnect();
	renderConn = undefined;
}

function hideNow(): void {
	stopRender();
	mode = "off";
	shown = 0;
	root.GroupTransparency = 1;
	gui.Enabled = false;
}

function suppressed(): boolean {
	return player.GetAttribute("Capturing") === true || Workspace.GetAttribute("LookPreviewActive") === true;
}

function healthRatio(): number | undefined {
	const hum = humanoid;
	if (hum === undefined || hum.Parent === undefined) return undefined;
	if (hum.Health <= 0 || hum.MaxHealth <= 0) return undefined;
	return hum.Health / hum.MaxHealth;
}

function bump(phase: number, center: number, width: number): number {
	const d = (phase - center) / width;
	return math.exp(-d * d);
}

/** 0..1 脈動波形；危急段為雙搏心跳。 */
function pulseWave(t: number, critical: boolean): number {
	if (GuiService.ReducedMotionEnabled) return critical ? 0.6 : 0.5;
	if (!critical) return 0.5 - 0.5 * math.cos(t * WARN_HZ * math.pi * 2);
	const phase = (t * CRITICAL_HZ) % 1;
	return math.clamp(bump(phase, 0.1, 0.07) + 0.62 * bump(phase, 0.32, 0.08), 0, 1);
}

function step(dt: number): void {
	const ratio = healthRatio();
	if (ratio === undefined || suppressed()) {
		hideNow();
		return;
	}
	const low = ratio <= WARN_RATIO;
	if (mode === "active") {
		if (!low) {
			mode = "fading";
			fadeFrom = shown;
			fadeClock = 0;
		} else {
			shown = math.min(1, shown + dt / FADE_IN_SECONDS);
		}
	}
	if (mode === "fading") {
		if (low) {
			mode = "active";
		} else {
			fadeClock += dt;
			shown = fadeFrom * (1 - math.clamp(fadeClock / FADE_OUT_SECONDS, 0, 1));
			if (fadeClock >= FADE_OUT_SECONDS) {
				hideNow();
				return;
			}
		}
	}
	if (mode === "off") {
		stopRender();
		return;
	}

	pulseClock += dt;
	let strength: number;
	if (ratio <= CRITICAL_RATIO) {
		const depth = math.clamp((CRITICAL_RATIO - ratio) / CRITICAL_RATIO, 0, 1);
		const base = 0.5 + 0.16 * depth;
		strength = base + (0.2 + 0.06 * depth) * pulseWave(pulseClock, true);
	} else {
		const depth = math.clamp((WARN_RATIO - ratio) / (WARN_RATIO - CRITICAL_RATIO), 0, 1);
		const base = 0.2 + 0.16 * depth;
		strength = base + (0.08 + 0.05 * depth) * pulseWave(pulseClock, false);
	}
	root.GroupTransparency = 1 - math.clamp(strength, 0, 0.85) * shown;
}

function ensureRender(): void {
	if (renderConn !== undefined) return;
	renderConn = RunService.RenderStepped.Connect(step);
}

function refresh(): void {
	const ratio = healthRatio();
	if (ratio === undefined || suppressed()) {
		hideNow();
		return;
	}
	if (ratio <= WARN_RATIO) {
		if (mode !== "active") {
			mode = "active";
			gui.Enabled = true;
		}
		ensureRender();
		return;
	}
	// 血量 > 35%：若目前看得到就淡出，否則維持關閉且不跑每幀更新。
	if (mode === "off" || shown <= 0) {
		hideNow();
		return;
	}
	if (mode !== "fading") {
		mode = "fading";
		fadeFrom = shown;
		fadeClock = 0;
	}
	gui.Enabled = true;
	ensureRender();
}

function bindCharacter(character: Model): void {
	clearCharConns();
	humanoid = undefined;
	boundCharacter = character;
	hideNow();
	task.spawn(() => {
		const found = character.FindFirstChildOfClass("Humanoid") ?? character.WaitForChild("Humanoid", 10);
		if (found === undefined || !found.IsA("Humanoid")) return;
		if (boundCharacter !== character || player.Character !== character) return;
		humanoid = found;
		charConns.push(found.HealthChanged.Connect(() => refresh()));
		charConns.push(found.GetPropertyChangedSignal("MaxHealth").Connect(() => refresh()));
		charConns.push(found.Died.Connect(() => hideNow()));
		refresh();
	});
}

player.CharacterAdded.Connect(bindCharacter);
player.CharacterRemoving.Connect((character) => {
	if (boundCharacter !== character) return;
	clearCharConns();
	humanoid = undefined;
	boundCharacter = undefined;
	hideNow();
});
if (player.Character !== undefined) bindCharacter(player.Character);

player.GetAttributeChangedSignal("Capturing").Connect(() => refresh());
Workspace.GetAttributeChangedSignal("LookPreviewActive").Connect(() => refresh());
