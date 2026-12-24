// 玩家死亡演出（客戶端）：
// 1. 本機玩家死亡時，畫面用專用的 ColorCorrectionEffect 平滑轉成黑白；重生時平滑恢復彩色。
// 2. 死亡倒數畫面：暗色遮罩＋墨黑金邊面板「主公力竭」、大數字倒數、「將於 X 秒後復活」和逐漸縮短的進度條。
// 3. 所有玩家（包含別人）的屍體：停止動畫，把關節轉回預設站姿，配合伺服器把整個身體往後放倒，看起來像直挺挺倒地。
//    關節同時支援 Motor6D 與 AnimationConstraint（R15／R6）。
import { outlined, YELLOW } from "./hudArt";

const Players = game.GetService("Players");
const Lighting = game.GetService("Lighting");
const RunService = game.GetService("RunService");
const TweenService = game.GetService("TweenService");

const player = Players.LocalPlayer;

const INK = Color3.fromRGB(26, 22, 20);
const GOLD = Color3.fromRGB(212, 175, 55);
const PANEL_W = 340;
const PANEL_H = 196;
const DEAD_SATURATION = -0.95;
const DEAD_BRIGHTNESS = -0.06;
const DEAD_CONTRAST = 0.08;
const SHADE_TRANSPARENCY = 0.45;

// ---------- 黑白畫面 ----------

const oldGrade = Lighting.FindFirstChild("DeathGrayscale");
if (oldGrade !== undefined) oldGrade.Destroy();
const grade = new Instance("ColorCorrectionEffect");
grade.Name = "DeathGrayscale";
grade.Saturation = 0;
grade.Brightness = 0;
grade.Contrast = 0;
grade.Enabled = false;
grade.Parent = Lighting;

let gradeTween: Tween | undefined;
let gradeDone: RBXScriptConnection | undefined;

function tweenGrade(saturation: number, brightness: number, contrast: number, seconds: number, disableAfter: boolean): void {
	gradeTween?.Cancel();
	gradeDone?.Disconnect();
	gradeDone = undefined;
	grade.Enabled = true;
	const tween = TweenService.Create(
		grade,
		new TweenInfo(seconds, Enum.EasingStyle.Quad, Enum.EasingDirection.Out),
		{ Saturation: saturation, Brightness: brightness, Contrast: contrast },
	);
	gradeTween = tween;
	if (disableAfter) {
		gradeDone = tween.Completed.Connect((state) => {
			if (state === Enum.PlaybackState.Completed && gradeTween === tween) grade.Enabled = false;
		});
	}
	tween.Play();
}

// ---------- 倒數畫面 ----------

const gui = new Instance("ScreenGui");
gui.Name = "DeathScreen";
gui.ResetOnSpawn = false;
gui.IgnoreGuiInset = true;
gui.ScreenInsets = Enum.ScreenInsets.None;
gui.DisplayOrder = 115;
gui.Enabled = false;
gui.Parent = player.WaitForChild("PlayerGui");

const shade = new Instance("TextButton");
shade.Name = "Shade";
shade.Text = "";
shade.AutoButtonColor = false;
shade.Active = true;
shade.BackgroundColor3 = Color3.fromRGB(0, 0, 0);
shade.BackgroundTransparency = 1;
shade.BorderSizePixel = 0;
shade.Size = UDim2.fromScale(1, 1);
shade.Parent = gui;

const group = new Instance("CanvasGroup");
group.Name = "PanelGroup";
group.BackgroundTransparency = 1;
group.AnchorPoint = new Vector2(0.5, 0.5);
group.Position = UDim2.fromScale(0.5, 0.46);
group.Size = UDim2.fromOffset(PANEL_W, PANEL_H);
group.GroupTransparency = 1;
group.Parent = gui;
const scale = new Instance("UIScale", group);

const panel = new Instance("Frame");
panel.Name = "Panel";
panel.Size = UDim2.fromScale(1, 1);
panel.BackgroundColor3 = INK;
panel.BackgroundTransparency = 0.08;
panel.BorderSizePixel = 0;
panel.Parent = group;
new Instance("UICorner", panel).CornerRadius = new UDim(0, 18);
const border = new Instance("UIStroke");
border.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
border.Color = GOLD;
border.Thickness = 3;
border.Parent = panel;
const inner = new Instance("Frame");
inner.Name = "InnerLine";
inner.BackgroundTransparency = 1;
inner.Position = UDim2.fromOffset(6, 6);
inner.Size = new UDim2(1, -12, 1, -12);
inner.Parent = panel;
new Instance("UICorner", inner).CornerRadius = new UDim(0, 13);
const innerLine = new Instance("UIStroke");
innerLine.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
innerLine.Color = GOLD;
innerLine.Transparency = 0.55;
innerLine.Thickness = 1;
innerLine.Parent = inner;

outlined(panel, "主公力竭", 30, UDim2.fromOffset(PANEL_W - 40, 40), UDim2.fromOffset(20, 12), YELLOW);
const divider = new Instance("Frame");
divider.BackgroundColor3 = GOLD;
divider.BackgroundTransparency = 0.35;
divider.BorderSizePixel = 0;
divider.AnchorPoint = new Vector2(0.5, 0);
divider.Position = new UDim2(0.5, 0, 0, 56);
divider.Size = UDim2.fromOffset(PANEL_W - 80, 2);
divider.Parent = panel;

const count = outlined(panel, "", 64, UDim2.fromOffset(PANEL_W - 40, 70), UDim2.fromOffset(20, 60), Color3.fromRGB(255, 236, 190));
const subtitle = outlined(panel, "", 20, UDim2.fromOffset(PANEL_W - 40, 26), UDim2.fromOffset(20, 130));

const rail = new Instance("Frame");
rail.Name = "Rail";
rail.BackgroundColor3 = Color3.fromRGB(60, 50, 40);
rail.BorderSizePixel = 0;
rail.Position = UDim2.fromOffset(28, 168);
rail.Size = UDim2.fromOffset(PANEL_W - 56, 10);
rail.Parent = panel;
new Instance("UICorner", rail).CornerRadius = new UDim(1, 0);
const fill = new Instance("Frame");
fill.Name = "Fill";
fill.BackgroundColor3 = GOLD;
fill.BorderSizePixel = 0;
fill.Size = UDim2.fromScale(1, 1);
fill.Parent = rail;
new Instance("UICorner", fill).CornerRadius = new UDim(1, 0);

function layout(): void {
	const size = gui.AbsoluteSize;
	if (size.X < 1 || size.Y < 1) return;
	scale.Scale = math.min(1.1, (size.X - 24) / PANEL_W, (size.Y - 24) / PANEL_H);
}
gui.GetPropertyChangedSignal("AbsoluteSize").Connect(layout);
layout();

let uiTweens: Tween[] = [];
let heartbeat: RBXScriptConnection | undefined;
let diedConn: RBXScriptConnection | undefined;
let boundCharacter: Model | undefined;
let deadAt = 0;
let deadFor = 3;
/** 每次死亡或重生都加一，讓舊的淡出完成回呼不會把新畫面關掉。 */
let generation = 0;

function clearTweens(): void {
	for (const tween of uiTweens) tween.Cancel();
	uiTweens = [];
}
function fade(inst: Instance, seconds: number, goal: Record<string, unknown>): void {
	const tween = TweenService.Create(inst, new TweenInfo(seconds, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), goal as Partial<WritableInstanceProperties<GuiObject>> & Partial<WritableInstanceProperties<CanvasGroup>>);
	uiTweens.push(tween);
	tween.Play();
}

function respawnSeconds(): number {
	const t = Players.RespawnTime;
	return t > 0 ? t : 3;
}

function tick(): void {
	const total = deadFor;
	const remaining = math.max(0, total - (os.clock() - deadAt));
	const shown = math.max(1, math.ceil(remaining));
	count.Text = tostring(shown);
	subtitle.Text = string.format("將於 %d 秒後復活", shown);
	fill.Size = UDim2.fromScale(math.clamp(remaining / total, 0, 1), 1);
}

function showDeath(): void {
	generation++;
	clearTweens();
	heartbeat?.Disconnect();
	deadAt = os.clock();
	deadFor = respawnSeconds();
	gui.Enabled = true;
	shade.BackgroundTransparency = 1;
	group.GroupTransparency = 1;
	group.Position = UDim2.fromScale(0.5, 0.5);
	tick();
	fade(shade, 0.35, { BackgroundTransparency: SHADE_TRANSPARENCY });
	fade(group, 0.35, { GroupTransparency: 0, Position: UDim2.fromScale(0.5, 0.46) });
	heartbeat = RunService.Heartbeat.Connect(tick);
	tweenGrade(DEAD_SATURATION, DEAD_BRIGHTNESS, DEAD_CONTRAST, 0.35, false);
}

function hideDeath(instant: boolean): void {
	generation++;
	const mine = generation;
	heartbeat?.Disconnect();
	heartbeat = undefined;
	clearTweens();
	if (instant || !gui.Enabled) {
		gui.Enabled = false;
		shade.BackgroundTransparency = 1;
		group.GroupTransparency = 1;
	} else {
		fade(shade, 0.3, { BackgroundTransparency: 1 });
		fade(group, 0.3, { GroupTransparency: 1 });
		task.delay(0.32, () => {
			if (generation === mine) gui.Enabled = false;
		});
	}
	if (instant) {
		gradeTween?.Cancel();
		gradeDone?.Disconnect();
		grade.Saturation = 0;
		grade.Brightness = 0;
		grade.Contrast = 0;
		grade.Enabled = false;
	} else {
		tweenGrade(0, 0, 0, 0.3, true);
	}
}

function bindLocal(character: Model): void {
	diedConn?.Disconnect();
	diedConn = undefined;
	boundCharacter = character;
	hideDeath(true);
	task.spawn(() => {
		const hum = character.WaitForChild("Humanoid", 10);
		if (hum === undefined || !hum.IsA("Humanoid")) return;
		if (boundCharacter !== character || player.Character !== character) return;
		diedConn = hum.Died.Connect(() => {
			if (boundCharacter === character) showDeath();
		});
		if (hum.Health <= 0 && boundCharacter === character) showDeath();
	});
}

player.CharacterAdded.Connect(bindLocal);
player.CharacterRemoving.Connect((character) => {
	if (character === boundCharacter) {
		diedConn?.Disconnect();
		diedConn = undefined;
	}
});
if (player.Character !== undefined) bindLocal(player.Character);

// ---------- 屍體姿勢：停止動畫、關節回預設 ----------

interface Corpse {
	character: Model;
	joints: Array<Motor6D | AnimationConstraint>;
	animator?: Animator;
}
const corpses = new Map<Model, Corpse>();
let poseConn: RBXScriptConnection | undefined;

function relaxCorpses(): void {
	for (const [character, corpse] of corpses) {
		if (character.Parent === undefined) {
			corpses.delete(character);
			continue;
		}
		if (corpse.animator !== undefined) {
			for (const track of corpse.animator.GetPlayingAnimationTracks()) track.Stop(0.2);
		}
		for (const joint of corpse.joints) {
			if (joint.Parent !== undefined) joint.Transform = joint.Transform.Lerp(new CFrame(), 0.35);
		}
	}
	if (corpses.size() === 0) {
		poseConn?.Disconnect();
		poseConn = undefined;
	}
}

function markCorpse(character: Model): void {
	if (corpses.has(character)) return;
	const joints: Array<Motor6D | AnimationConstraint> = [];
	for (const d of character.GetDescendants()) {
		if (d.IsA("Motor6D") || d.IsA("AnimationConstraint")) joints.push(d);
	}
	const hum = character.FindFirstChildOfClass("Humanoid");
	corpses.set(character, { character, joints, animator: hum?.FindFirstChildOfClass("Animator") });
	if (poseConn === undefined) poseConn = RunService.PreSimulation.Connect(relaxCorpses);
}

function watchBody(character: Model): void {
	task.spawn(() => {
		const hum = character.WaitForChild("Humanoid", 10);
		if (hum === undefined || !hum.IsA("Humanoid")) return;
		hum.Died.Connect(() => markCorpse(character));
		if (hum.Health <= 0) markCorpse(character);
	});
}

function watchPlayerBodies(p: Player): void {
	p.CharacterAdded.Connect(watchBody);
	if (p.Character !== undefined) watchBody(p.Character);
}
Players.PlayerAdded.Connect(watchPlayerBodies);
for (const p of Players.GetPlayers()) watchPlayerBodies(p);
