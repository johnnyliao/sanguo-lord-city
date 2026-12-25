// 客戶端：「鎖定」鈕（硬鎖切換）。手機與 PC 都有右下角圓鈕；PC 另可按 R（Tab 是 Roblox 玩家列表，J／L／Q／E／B／G／1–5 已被使用）。
// 位置由 hudLayout.controlSizes 的 lockAt 計算：在跳躍鍵左邊、底部快捷列上方，不碰到攻擊、跳躍、閃避、必殺。
// FieldCombatHud 隱藏、角色死亡或選單開啟時跟著隱藏。
// 三種外觀：已鎖定（紅底＋粗亮金框「鎖定中」）、可鎖定（琥珀金底＋亮框，48 格內有可鎖敵人）、
// 無法鎖定（暗灰半透明＋暗框）。鎖不到時按下會左右抖動，並在按鈕上方跳出原因提示。
import { hardLockOn, hasHardLockTarget, onHardLockChanged, toggleHardLock } from "./fieldAim";
import { controlSizes } from "./hudLayout";
import { TOY } from "./hudArt";

const player = game.GetService("Players").LocalPlayer;
const input = game.GetService("UserInputService");
const workspace = game.GetService("Workspace");
const run = game.GetService("RunService");
const MENUS = ["InventoryOpen", "ArmoryOpen", "RosterOpen", "DailyOpen", "StarterPackOpen", "FieldInputLocked"];
const LOCK_KEY = Enum.KeyCode.R;
/** 可鎖定狀態每 0.2 秒（5 Hz）重查一次 48 格內有沒有可鎖敵人。 */
const READY_POLL = 0.2;
const SHAKE_TIME = 0.22;
const SHAKE_PX = 6;
const TOAST_TIME = 1.3;
const TOAST_FADE = 0.35;

const gui = player.WaitForChild("PlayerGui").WaitForChild("FieldCombatHud") as ScreenGui;
const button = new Instance("TextButton");
button.Name = "LockButton";
button.AnchorPoint = new Vector2(0.5, 0.5);
button.Text = "鎖定";
button.Font = Enum.Font.GothamBold;
button.TextScaled = true;
button.TextColor3 = TOY.cream;
button.AutoButtonColor = true;
button.BackgroundColor3 = TOY.grey;
button.BackgroundTransparency = 0.15;
new Instance("UICorner", button).CornerRadius = new UDim(0.5, 0);
const edge = new Instance("UIStroke", button);
edge.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
edge.Thickness = 3;
edge.Color = Color3.fromRGB(255, 226, 140);
const pad = new Instance("UIPadding", button);
pad.PaddingTop = new UDim(0.26, 0);
pad.PaddingBottom = new UDim(0.26, 0);
pad.PaddingLeft = new UDim(0.14, 0);
pad.PaddingRight = new UDim(0.14, 0);
button.Parent = gui;

// 鎖不到時的原因提示：只建立一次，重複使用。
const toast = new Instance("TextLabel");
toast.Name = "LockHint";
toast.AnchorPoint = new Vector2(0.5, 1);
toast.AutomaticSize = Enum.AutomaticSize.X;
toast.Size = UDim2.fromOffset(0, 26);
toast.BackgroundColor3 = Color3.fromRGB(24, 20, 30);
toast.BackgroundTransparency = 0.18;
toast.Font = Enum.Font.GothamBold;
toast.TextSize = 15;
toast.TextColor3 = TOY.cream;
toast.Visible = false;
new Instance("UICorner", toast).CornerRadius = new UDim(0, 13);
const toastPad = new Instance("UIPadding", toast);
toastPad.PaddingLeft = new UDim(0, 10);
toastPad.PaddingRight = new UDim(0, 10);
const toastEdge = new Instance("UIStroke", toast);
toastEdge.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
toastEdge.Thickness = 1.5;
toastEdge.Color = Color3.fromRGB(255, 214, 120);
toast.Parent = gui;

const LOCKED_FILL = Color3.fromRGB(232, 48, 40);
const READY_FILL = Color3.fromRGB(236, 160, 36);
const IDLE_FILL = Color3.fromRGB(62, 66, 78);
const LOCKED_EDGE = Color3.fromRGB(255, 236, 160);
const READY_EDGE = Color3.fromRGB(255, 244, 200);
const IDLE_EDGE = Color3.fromRGB(150, 154, 166);
const IDLE_TEXT = Color3.fromRGB(176, 180, 190);

let basePos = new UDim2(1, 0, 1, 0);
let lockSize = 52;
let ready = false;
let nextPoll = 0;
let shakeStart = -1;
let toastStart = -1;
/** 0 已鎖定、1 可鎖定、2 無法鎖定、-1 尚未套用。 */
let shownState = -1;

function menuOpen(): boolean {
	return MENUS.some((name) => player.GetAttribute(name) === true) || workspace.GetAttribute("LookPreviewActive") === true;
}

function alive(): boolean {
	const hum = player.Character?.FindFirstChildOfClass("Humanoid");
	return hum !== undefined && hum.Health > 0;
}

function applyState(): void {
	const state = hardLockOn() ? 0 : ready ? 1 : 2;
	if (state === shownState) return;
	shownState = state;
	if (state === 0) {
		button.Text = "鎖定中";
		button.BackgroundColor3 = LOCKED_FILL;
		button.BackgroundTransparency = 0.05;
		button.TextColor3 = Color3.fromRGB(255, 250, 235);
		edge.Thickness = 5;
		edge.Color = LOCKED_EDGE;
		edge.Transparency = 0;
	} else if (state === 1) {
		button.Text = "鎖定";
		button.BackgroundColor3 = READY_FILL;
		button.BackgroundTransparency = 0.08;
		button.TextColor3 = Color3.fromRGB(255, 250, 230);
		edge.Thickness = 3.5;
		edge.Color = READY_EDGE;
		edge.Transparency = 0;
	} else {
		button.Text = "鎖定";
		button.BackgroundColor3 = IDLE_FILL;
		button.BackgroundTransparency = 0.4;
		button.TextColor3 = IDLE_TEXT;
		edge.Thickness = 2.5;
		edge.Color = IDLE_EDGE;
		edge.Transparency = 0.35;
	}
}

function refresh(): void {
	button.Visible = gui.Enabled && alive() && !menuOpen();
	if (!button.Visible) {
		toast.Visible = false;
		toastStart = -1;
		shakeStart = -1;
		button.Position = basePos;
	}
	ready = hasHardLockTarget();
	applyState();
}

function placeToast(): void {
	toast.Position = new UDim2(basePos.X.Scale, basePos.X.Offset, basePos.Y.Scale, basePos.Y.Offset - lockSize / 2 - 8);
}

function layout(): void {
	const size = gui.AbsoluteSize;
	if (size.X < 1 || size.Y < 1) return;
	const arc = controlSizes(size);
	lockSize = arc.lock;
	button.Size = UDim2.fromOffset(arc.lock, arc.lock);
	basePos = new UDim2(1, -arc.lockAt.X, 1, -arc.lockAt.Y);
	if (shakeStart < 0) button.Position = basePos;
	placeToast();
}

function showHint(text: string): void {
	shakeStart = os.clock();
	toastStart = shakeStart;
	toast.Text = text;
	toast.TextTransparency = 0;
	toast.BackgroundTransparency = 0.18;
	toastEdge.Transparency = 0;
	placeToast();
	toast.Visible = button.Visible;
}

function press(): void {
	const result = toggleHardLock();
	if (result === "too_far") showHint("距離太遠（需在 48 格內）");
	else if (result === "no_enemy") showHint("附近沒有敵人");
	else if (result === "blocked") showHint("現在無法鎖定");
	else {
		toast.Visible = false;
		toastStart = -1;
	}
	refresh();
}

// 抖動、提示淡出與 5 Hz 可鎖定檢查共用一條連線；按鈕隱藏時不做任何事，也不建立新物件。
run.Heartbeat.Connect(() => {
	if (!button.Visible) return;
	const now = os.clock();
	if (shakeStart >= 0) {
		const t = now - shakeStart;
		if (t >= SHAKE_TIME) {
			shakeStart = -1;
			button.Position = basePos;
		} else {
			const dx = math.sin(t * 70) * SHAKE_PX * (1 - t / SHAKE_TIME);
			button.Position = new UDim2(basePos.X.Scale, basePos.X.Offset + dx, basePos.Y.Scale, basePos.Y.Offset);
		}
	}
	if (toastStart >= 0) {
		const t = now - toastStart;
		if (t >= TOAST_TIME) {
			toastStart = -1;
			toast.Visible = false;
		} else if (t > TOAST_TIME - TOAST_FADE) {
			const fade = (t - (TOAST_TIME - TOAST_FADE)) / TOAST_FADE;
			toast.TextTransparency = fade;
			toast.BackgroundTransparency = 0.18 + 0.82 * fade;
			toastEdge.Transparency = fade;
		}
	}
	if (now >= nextPoll) {
		nextPoll = now + READY_POLL;
		const found = hasHardLockTarget();
		if (found !== ready) {
			ready = found;
			applyState();
		}
	}
});

gui.GetPropertyChangedSignal("AbsoluteSize").Connect(layout);
gui.GetPropertyChangedSignal("Enabled").Connect(refresh);
for (const name of MENUS) player.GetAttributeChangedSignal(name).Connect(refresh);
workspace.GetAttributeChangedSignal("LookPreviewActive").Connect(refresh);
const watchCharacter = (character: Model): void => {
	refresh();
	character.FindFirstChildOfClass("Humanoid")?.Died.Connect(refresh);
	character.ChildAdded.Connect((child) => {
		if (child.IsA("Humanoid")) child.Died.Connect(refresh);
	});
};
player.CharacterAdded.Connect(watchCharacter);
if (player.Character) watchCharacter(player.Character);
player.CharacterRemoving.Connect(() => task.defer(refresh));
onHardLockChanged(refresh);

button.Activated.Connect(press);
input.InputBegan.Connect((io, processed) => {
	if (processed || io.KeyCode !== LOCK_KEY || !button.Visible) return;
	press();
});

layout();
refresh();
