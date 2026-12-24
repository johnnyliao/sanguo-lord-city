// 客戶端：閃避。PC 按 Q（LeftShift 保留給 Roblox 的 Shift Lock，所以不用），手把按 ButtonB；手機與 PC 都有右下角的「閃避」圓鈕。
// 方向：正在移動就沿 Humanoid.MoveDirection，否則朝角色面向。位移由本機 LinearVelocity 做 0.22 秒、46 studs/s，只推水平軸，跳躍與落下照舊。
// 冷卻 2 秒（本機先擋，伺服器再驗）；伺服器給 0.32 秒無敵幀。死亡、搬運武將、倒地、選單開啟時不能閃避，按鈕也會跟著隱藏。
import { play as cue } from "./sfx";
import { styleSkill } from "./battleHud";
import { TOY } from "./hudArt";
import { controlSizes } from "./mobileControls";
import {
	DODGE_COOLDOWN,
	DODGE_SECONDS,
	DODGE_SPEED,
	getDodgeRemotes,
} from "shared/dodgeNet";

const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const UserInputService = game.GetService("UserInputService");
const Workspace = game.GetService("Workspace");
const Debris = game.GetService("Debris");

const player = Players.LocalPlayer;
const remotes = getDodgeRemotes();
const MENUS = ["InventoryOpen", "ArmoryOpen", "RosterOpen", "DailyOpen", "StarterPackOpen", "FieldInputLocked"];
const GHOST_COLOR = Color3.fromRGB(170, 225, 255);

let readyAt = 0;

function menuOpen(): boolean {
	return MENUS.some((name) => player.GetAttribute(name) === true) || Workspace.GetAttribute("LookPreviewActive") === true;
}

/** 搬運中：被扛的武將模型上記著扛的人的 UserId（stealService.ts 的 EscortHolderUserId）。 */
function carrying(): boolean {
	for (const m of Workspace.GetDescendants()) {
		if (m.GetAttribute("EscortHolderUserId") === player.UserId) return true;
	}
	return false;
}

function flat(v: Vector3): Vector3 | undefined {
	const f = new Vector3(v.X, 0, v.Z);
	return f.Magnitude > 0.01 ? f.Unit : undefined;
}

// ---------- 殘影與音效 ----------

function ghost(character: Model): void {
	const clone = character.Clone();
	if (!clone) return;
	clone.Name = "DodgeGhost";
	for (const d of clone.GetDescendants()) {
		if (d.IsA("BaseScript")) d.Destroy();
		else if (d.IsA("Decal") || d.IsA("Texture")) d.Transparency = 1;
		else if (d.IsA("BillboardGui") || d.IsA("SurfaceGui") || d.IsA("Highlight") || d.IsA("ForceField")) d.Destroy();
		else if (d.IsA("ParticleEmitter") || d.IsA("Trail") || d.IsA("Beam") || d.IsA("Light")) d.Enabled = false;
		else if (d.IsA("BasePart")) {
			d.Anchored = true;
			d.CanCollide = false;
			d.CanQuery = false;
			d.CanTouch = false;
			d.Massless = true;
			d.CastShadow = false;
			if (d.Name === "HumanoidRootPart") d.Transparency = 1;
			else {
				d.Material = Enum.Material.Neon;
				d.Color = GHOST_COLOR;
				d.Transparency = math.max(d.Transparency, 0.55);
				game.GetService("TweenService").Create(d, new TweenInfo(0.28), { Transparency: 1 }).Play();
			}
		}
	}
	const hum = clone.FindFirstChildOfClass("Humanoid");
	if (hum) {
		hum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None;
		hum.HealthDisplayType = Enum.HumanoidHealthDisplayType.AlwaysOff;
	}
	clone.Parent = Workspace;
	Debris.AddItem(clone, 0.32);
}

function dust(root: BasePart, dir: Vector3): void {
	const p = new Instance("Part");
	p.Name = "DodgeDust";
	p.Anchored = true;
	p.CanCollide = false;
	p.CanQuery = false;
	p.CanTouch = false;
	p.Transparency = 1;
	p.Size = new Vector3(1, 0.2, 1);
	p.CFrame = new CFrame(root.Position.sub(new Vector3(0, 2.6, 0)));
	const emitter = new Instance("ParticleEmitter");
	emitter.Color = new ColorSequence(Color3.fromRGB(214, 196, 160));
	emitter.Size = new NumberSequence([new NumberSequenceKeypoint(0, 0.8), new NumberSequenceKeypoint(1, 2.2)]);
	emitter.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.35), new NumberSequenceKeypoint(1, 1)]);
	emitter.Lifetime = new NumberRange(0.25, 0.4);
	emitter.Speed = new NumberRange(3, 6);
	emitter.SpreadAngle = new Vector2(40, 40);
	emitter.EmissionDirection = Enum.NormalId.Top;
	emitter.Acceleration = dir.mul(-6);
	emitter.Rate = 0;
	emitter.Parent = p;
	p.Parent = Workspace;
	emitter.Emit(8);
	Debris.AddItem(p, 0.6);
}

function trail(character: Model, root: BasePart, dir: Vector3): void {
	ghost(character);
	dust(root, dir);
	task.delay(DODGE_SECONDS * 0.5, () => {
		if (character.Parent && root.Parent) ghost(character);
	});
}

// ---------- 其他玩家的閃避殘影（純視覺） ----------

remotes.DodgeFx.OnClientEvent.Connect((userId: unknown, dir: unknown) => {
	if (!typeIs(userId, "number")) return;
	const character = Players.GetPlayerByUserId(userId)?.Character;
	const root = character?.FindFirstChild("HumanoidRootPart");
	if (!character || !root || !root.IsA("BasePart")) return;
	const me = player.Character?.FindFirstChild("HumanoidRootPart");
	if (me?.IsA("BasePart") && me.Position.sub(root.Position).Magnitude > 140) return;
	trail(character, root, typeIs(dir, "Vector3") ? dir : root.CFrame.LookVector);
});

// ---------- 按鈕 ----------

const gui = player.WaitForChild("PlayerGui").WaitForChild("FieldCombatHud") as ScreenGui;
const button = new Instance("TextButton");
button.Name = "DodgeButton";
button.AnchorPoint = new Vector2(0.5, 0.5);
button.Text = "";
button.AutoButtonColor = true;
button.Parent = gui;
const dodge = styleSkill(button, "swift", "閃避", TOY.blue);

// 冷卻：由下往上退去的暗色遮罩＋剩餘秒數。
const shade = new Instance("Frame");
shade.Name = "CooldownShade";
shade.AnchorPoint = new Vector2(0, 1);
shade.Position = new UDim2(0, 0, 1, 0);
shade.Size = new UDim2(1, 0, 0, 0);
shade.BackgroundColor3 = new Color3(0, 0, 0);
shade.BackgroundTransparency = 0.45;
shade.BorderSizePixel = 0;
shade.ZIndex = 5;
shade.Visible = false;
new Instance("UICorner", shade).CornerRadius = new UDim(0.5, 0);
shade.Parent = button;
const cdText = new Instance("TextLabel");
cdText.Name = "CooldownText";
cdText.BackgroundTransparency = 1;
cdText.Size = new UDim2(1, 0, 0.6, 0);
cdText.Position = new UDim2(0, 0, 0.2, 0);
cdText.TextScaled = true;
cdText.Font = Enum.Font.GothamBold;
cdText.TextColor3 = new Color3(1, 1, 1);
cdText.TextStrokeTransparency = 0.3;
cdText.ZIndex = 6;
cdText.Text = "";
cdText.Parent = button;

// 位置：在「必殺」左邊、和它同一排。跳躍鍵在攻擊鍵左邊（攻擊那一排），搖桿在左下，快捷列避開整個右下控制區，所以不會重疊。
function layout(): void {
	const size = gui.AbsoluteSize;
	if (size.X < 1 || size.Y < 1) return;
	const { attack: d, side, margin, gap } = controlSizes(size);
	const x = margin + d / 2;
	const dodgeSize = math.floor(side * 0.9);
	button.Size = UDim2.fromOffset(dodgeSize, dodgeSize);
	button.Position = new UDim2(1, -(x + side / 2 + gap + dodgeSize / 2), 1, -(margin + d + gap + side / 2));
}
gui.GetPropertyChangedSignal("AbsoluteSize").Connect(layout);
layout();

function alive(): boolean {
	const hum = player.Character?.FindFirstChildOfClass("Humanoid");
	return hum !== undefined && hum.Health > 0;
}

function refreshVisible(): void {
	button.Visible = gui.Enabled && alive() && !menuOpen();
}
gui.GetPropertyChangedSignal("Enabled").Connect(refreshVisible);
for (const name of MENUS) player.GetAttributeChangedSignal(name).Connect(refreshVisible);
Workspace.GetAttributeChangedSignal("LookPreviewActive").Connect(refreshVisible);

// ---------- 閃避 ----------

function tryDodge(): void {
	if (!gui.Enabled || menuOpen()) return;
	const character = player.Character;
	const hum = character?.FindFirstChildOfClass("Humanoid");
	const root = hum?.RootPart;
	if (!character || !hum || !root || hum.Health <= 0 || root.Anchored || hum.PlatformStand || hum.Sit) return;
	if (player.GetAttribute("Capturing") === true || player.GetAttribute("FieldStunned") === true) return;
	const now = os.clock();
	if (now < readyAt) return;
	if (carrying()) return;
	const dir = (hum.MoveDirection.Magnitude > 0.1 ? flat(hum.MoveDirection) : undefined) ?? flat(root.CFrame.LookVector);
	if (!dir) return;
	readyAt = now + DODGE_COOLDOWN;

	root.FindFirstChild("EnemyHitKnock")?.Destroy();
	root.FindFirstChild("DodgeDash")?.Destroy();
	const att = new Instance("Attachment");
	att.Name = "DodgeDash";
	att.Parent = root;
	const lv = new Instance("LinearVelocity");
	lv.Name = "DodgeDashVelocity";
	lv.Attachment0 = att;
	lv.RelativeTo = Enum.ActuatorRelativeTo.World;
	lv.VelocityConstraintMode = Enum.VelocityConstraintMode.Vector;
	lv.VectorVelocity = dir.mul(DODGE_SPEED);
	// 只限制水平軸的力，垂直方向交給重力與跳躍。
	lv.ForceLimitMode = Enum.ForceLimitMode.PerAxis;
	lv.MaxAxesForce = new Vector3(60000, 0, 60000);
	lv.Parent = att;
	Debris.AddItem(lv, DODGE_SECONDS);
	Debris.AddItem(att, DODGE_SECONDS);

	cue("xiaoqiao_gust");
	trail(character, root, dir);
	remotes.Dodge.FireServer(dir);
}

button.Activated.Connect(tryDodge);

UserInputService.InputBegan.Connect((input, processed) => {
	if (processed) return;
	if (input.KeyCode === Enum.KeyCode.Q || input.KeyCode === Enum.KeyCode.ButtonB) tryDodge();
});

let shownReady = true;
RunService.RenderStepped.Connect(() => {
	refreshVisible();
	const left = math.max(0, readyAt - os.clock());
	const isReady = left <= 0;
	shade.Visible = !isReady;
	shade.Size = new UDim2(1, 0, math.clamp(left / DODGE_COOLDOWN, 0, 1), 0);
	cdText.Text = isReady ? "" : string.format("%.1f", left);
	if (isReady !== shownReady) {
		shownReady = isReady;
		dodge.art.ImageTransparency = isReady ? 0 : 0.55;
		button.BackgroundColor3 = isReady ? TOY.blue : TOY.grey;
	}
});
