// 客戶端：「鎖定」鈕（硬鎖切換）。手機與 PC 都有右下角圓鈕；PC 另可按 R（Tab 是 Roblox 玩家列表，J／L／Q／E／B／G／1–5 已被使用）。
// 位置由 hudLayout.controlSizes 的 lockAt 計算：在跳躍鍵左邊、底部快捷列上方，不碰到攻擊、跳躍、閃避、必殺。
// FieldCombatHud 隱藏、角色死亡或選單開啟時跟著隱藏。
import { hardLockOn, onHardLockChanged, toggleHardLock } from "./fieldAim";
import { controlSizes } from "./hudLayout";
import { TOY } from "./hudArt";

const player = game.GetService("Players").LocalPlayer;
const input = game.GetService("UserInputService");
const workspace = game.GetService("Workspace");
const MENUS = ["InventoryOpen", "ArmoryOpen", "RosterOpen", "DailyOpen", "StarterPackOpen", "FieldInputLocked"];
const LOCK_KEY = Enum.KeyCode.R;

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

function menuOpen(): boolean {
	return MENUS.some((name) => player.GetAttribute(name) === true) || workspace.GetAttribute("LookPreviewActive") === true;
}

function alive(): boolean {
	const hum = player.Character?.FindFirstChildOfClass("Humanoid");
	return hum !== undefined && hum.Health > 0;
}

function refresh(): void {
	button.Visible = gui.Enabled && alive() && !menuOpen();
	const on = hardLockOn();
	button.BackgroundColor3 = on ? TOY.red : TOY.grey;
	edge.Thickness = on ? 5 : 3;
	edge.Color = on ? Color3.fromRGB(255, 214, 90) : Color3.fromRGB(255, 236, 190);
}

function layout(): void {
	const size = gui.AbsoluteSize;
	if (size.X < 1 || size.Y < 1) return;
	const arc = controlSizes(size);
	button.Size = UDim2.fromOffset(arc.lock, arc.lock);
	button.Position = new UDim2(1, -arc.lockAt.X, 1, -arc.lockAt.Y);
}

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

button.Activated.Connect(() => {
	toggleHardLock();
	refresh();
});
input.InputBegan.Connect((io, processed) => {
	if (processed || io.KeyCode !== LOCK_KEY || !button.Visible) return;
	toggleHardLock();
	refresh();
});

layout();
refresh();
