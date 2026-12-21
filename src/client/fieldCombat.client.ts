import { play as cue } from "./sfx";
import { rechargeTime } from "shared/companionRules";
import { impact } from "./fieldImpact";
import { armById } from "shared/armory";
import { mountBattleHud, styleSkill } from "./battleHud";
// Field combat input + HUD. InputContext / InputAction (not ContextActionService): Attack = left mouse / J / gamepad R2 / touch button,
// Ultimate = L / gamepad Y / touch button. Aim = the character's look direction. Visuals play locally at once, then the remote is fired;
// the server validates and decides hits.
import { ATTACKS, ULTIMATES } from "shared/fieldCombat";
import { getFieldRemotes } from "shared/fieldNet";
import type { LordWeapon } from "shared/net";
import { equipFieldWeapon } from "./fieldWeapon";
import { getFieldFx } from "./fieldFx";

const Players = game.GetService("Players");
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");

const player = Players.LocalPlayer;
const remotes = getFieldRemotes();
const fieldFx = getFieldFx();
let weapon: LordWeapon = "sword";
let attackReady = 0;
let ultReady = 0;
let ultTotal = ULTIMATES.sword.cooldown;
let attackHeld = false;
let buffered = false;

function watchEquipment(p: Player) {
	const sync = () => {
		const id = p.GetAttribute("FieldArm");
		const kind = armById(id)?.kind ?? id;
		if (kind !== "sword" && kind !== "fan" && kind !== "spear") return;
		if (p === player) weapon = kind;
		const ch = p.Character;
		if (ch?.FindFirstChild("RightHand")) equipFieldWeapon(ch, kind);
	};
	p.GetAttributeChangedSignal("FieldArm").Connect(sync);
	const ready = (ch: Model) => {
		ch.WaitForChild("RightHand", 12)?.WaitForChild("RightGripAttachment", 12);
		if (p.Character === ch) sync();
	};
	p.CharacterAdded.Connect(ready);
	if (p.Character) task.spawn(ready, p.Character);
	sync();
}
Players.PlayerAdded.Connect(watchEquipment);
for (const p of Players.GetPlayers()) watchEquipment(p);
remotes.Weapon.OnClientEvent.Connect((w: LordWeapon, id: string) => {
	weapon = w;
	if (player.Character) equipFieldWeapon(player.Character, w, id);
});
remotes.Hit.OnClientEvent.Connect((target: Model | undefined, _damage: number, point: Vector3, id: string | undefined, kind: LordWeapon, count: number, kill: boolean) => impact(target, point, id, kind, count, kill));
remotes.Fx.OnClientEvent.Connect((userId: number, kind: "attack" | "ultimate", w: LordWeapon, origin: Vector3, aim: Vector3) => {
	fieldFx.play(userId, kind, w, origin, aim);
});

function aimDir(): Vector3 | undefined {
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	const hum = player.Character?.FindFirstChildOfClass("Humanoid");
	if (root === undefined || !root.IsA("BasePart") || hum === undefined || hum.Health <= 0) return undefined;
	const l = root.CFrame.LookVector;
	const flat = new Vector3(l.X, 0, l.Z);
	return flat.Magnitude > 0.01 ? flat.Unit : undefined;
}

function doAttack(): void {
	if (player.GetAttribute("Capturing")) return;
	const now = os.clock();
	const aim = aimDir();
	if (aim === undefined || now < attackReady) return;
	buffered = false;
	attackReady = now + ATTACKS[weapon].cooldown / (player.GetAttribute("CompanionChar") === "zhangliao" ? 1.08 : 1);
	const root = (player.Character as Model).FindFirstChild("HumanoidRootPart") as BasePart;
	fieldFx.play(player.UserId, "attack", weapon, root.Position, aim);
	remotes.Attack.FireServer(aim);
}

// Only the server's city arrival acknowledgement clears the cooldown.
remotes.Ultimate.OnClientEvent.Connect(() => {
	ultReady = 0;
});

function doUltimate(): void {
	if (player.GetAttribute("Capturing")) return;
	const now = os.clock();
	const aim = aimDir();
	if (aim === undefined || now < ultReady) return;
	ultTotal = rechargeTime(player, ULTIMATES[weapon].cooldown);
	ultReady = now + ultTotal;
	const root = (player.Character as Model).FindFirstChild("HumanoidRootPart") as BasePart;
	fieldFx.play(player.UserId, "ultimate", weapon, root.Position, aim);
	remotes.Ultimate.FireServer(aim);
}

// ---------- HUD (also the touch buttons: each is bound to its InputAction through InputBinding.UIButton) ----------

const gui = new Instance("ScreenGui");
gui.Name = "FieldCombatHud";
gui.ResetOnSpawn = false;
gui.Parent = player.WaitForChild("PlayerGui");

function roundButton(name: string, label: string, size: number, pos: UDim2, color: Color3): TextButton {
	const b = new Instance("TextButton");
	b.Name = name;
	b.Size = new UDim2(0, size, 0, size);
	b.AnchorPoint = new Vector2(0.5, 0.5);
	b.Position = pos;
	b.BackgroundColor3 = color;
	b.BackgroundTransparency = 0.25;
	b.Text = label;
	b.TextScaled = true;
	b.TextColor3 = Color3.fromRGB(255, 244, 214);
	b.AutoButtonColor = true;
	const corner = new Instance("UICorner");
	corner.CornerRadius = new UDim(0.5, 0);
	corner.Parent = b;
	b.Parent = gui;
	return b;
}

const attackButton = roundButton("AttackButton", "攻擊", 84, new UDim2(1, -70, 1, -90), Color3.fromRGB(150, 50, 40));
const ultButton = roundButton("UltimateButton", "必殺", 66, new UDim2(1, -160, 1, -60), Color3.fromRGB(40, 70, 130));
// Keep the lower right free for Jump. Follow the actual touch control when available.
if (game.GetService("UserInputService").TouchEnabled) {
	const root = player.WaitForChild("PlayerGui") as PlayerGui;
	let jump: GuiObject | undefined;
	let listeners: RBXScriptConnection[] = [];
	function layout(): void {
		const size = gui.AbsoluteSize;
		const diameter = math.clamp(math.floor(size.Y * 0.22), 56, 76);
		const side = diameter - 8;
		const edge = jump && jump.Visible ? gui.AbsolutePosition.X + size.X - jump.AbsolutePosition.X : 128;
		const x = math.max(112, edge) + 10 + diameter / 2;
		attackButton.Size = UDim2.fromOffset(diameter, diameter);
		ultButton.Size = UDim2.fromOffset(side, side);
		attackButton.Position = new UDim2(1, -x, 1, -diameter / 2 - 14);
		ultButton.Position = new UDim2(1, -x, 1, -diameter - side / 2 - 24);
	}
	function bindJump(): void {
		for (const connection of listeners) connection.Disconnect();
		listeners = [];
		const candidate = root.FindFirstChild("TouchGui")?.FindFirstChild("JumpButton", true);
		jump = candidate?.IsA("GuiObject") ? candidate : undefined;
		if (jump) {
			listeners.push(jump.GetPropertyChangedSignal("AbsolutePosition").Connect(layout));
			listeners.push(jump.GetPropertyChangedSignal("Visible").Connect(layout));
		}
		layout();
	}
	root.DescendantAdded.Connect((child) => {
		if (child.Name === "JumpButton") task.defer(bindJump);
	});
	root.DescendantRemoving.Connect((child) => {
		if (child === jump) task.defer(bindJump);
	});
	gui.GetPropertyChangedSignal("AbsoluteSize").Connect(layout);
	bindJump();
}


// Cooldown ring: two clipped half-rings whose stroke gradient is rotated by the progress (0 = just cast, 1 = ready).
const RING_STEP = new NumberSequence([
	new NumberSequenceKeypoint(0, 1),
	new NumberSequenceKeypoint(0.499, 1),
	new NumberSequenceKeypoint(0.501, 0),
	new NumberSequenceKeypoint(1, 0),
]);
function ringHalf(parent: GuiObject, right: boolean): UIGradient {
	const clip = new Instance("Frame");
	clip.Name = right ? "RingRight" : "RingLeft";
	clip.BackgroundTransparency = 1;
	clip.ClipsDescendants = true;
	clip.Size = new UDim2(0.5, 0, 1, 0);
	clip.Position = new UDim2(right ? 0.5 : 0, 0, 0, 0);
	clip.ZIndex = 5;
	clip.Parent = parent;
	const circle = new Instance("Frame");
	circle.BackgroundTransparency = 1;
	circle.Size = new UDim2(2, 0, 1, 0);
	circle.Position = new UDim2(right ? -1 : 0, 0, 0, 0);
	circle.ZIndex = 5;
	circle.Parent = clip;
	const corner = new Instance("UICorner");
	corner.CornerRadius = new UDim(0.5, 0);
	corner.Parent = circle;
	const stroke = new Instance("UIStroke");
	stroke.Thickness = 5;
	stroke.Color = Color3.fromRGB(255, 214, 90);
	stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
	stroke.Parent = circle;
	const grad = new Instance("UIGradient");
	grad.Transparency = RING_STEP;
	grad.Parent = stroke;
	return grad;
}
styleSkill(attackButton, false);
const readyTrim = styleSkill(ultButton, true);
const ringRight = ringHalf(ultButton, true);
const ringLeft = ringHalf(ultButton, false);
const cdText = new Instance("TextLabel");
cdText.BackgroundTransparency = 1;
cdText.Size = new UDim2(1, 0, 1, 0);
cdText.TextScaled = true;
cdText.TextColor3 = new Color3(1, 1, 1);
cdText.TextStrokeTransparency = 0.4;
cdText.ZIndex = 6;
cdText.Text = "";
cdText.Parent = ultButton;
const cdLimit = new Instance("UITextSizeConstraint");
cdLimit.MaxTextSize = 23;
cdLimit.Parent = cdText;
let wasReady = false;

RunService.RenderStepped.Connect(() => {
	const now = os.clock();
	const left = math.max(0, ultReady - now);
	const p = left <= 0 ? 1 : 1 - left / ultTotal;
	const deg = p * 360;
	ringRight.Rotation = 180 + math.clamp(deg, 0, 180);
	ringLeft.Rotation = 180 + math.clamp(deg, 180, 360);
	cdText.Text = left > 0 ? tostring(math.ceil(left)) : "";
	if (wasReady !== (left <= 0)) {
		wasReady = left <= 0;
		ultButton.Text = wasReady ? "必殺" : "";
		ultButton.BackgroundTransparency = wasReady ? 0.08 : 0.28;
		readyTrim.Color = wasReady ? Color3.fromRGB(255, 221, 122) : Color3.fromRGB(72, 80, 100);
		if (wasReady) {
			if (ultReady > 0) cue("ready");
			readyTrim.Thickness = 7;
			game.GetService("TweenService").Create(readyTrim, new TweenInfo(0.55), { Thickness: 2 }).Play();
		}
	}
	// Hold the attack key: swing again as soon as the cooldown ends.
	if (attackHeld || buffered) doAttack();
});

// ---------- Input Action System ----------

const context = new Instance("InputContext");
context.Name = "FieldCombat";
context.Priority = 1000;
context.Parent = ReplicatedStorage;

function makeAction(name: string, codes: Enum.KeyCode[], button: GuiButton): InputAction {
	const action = new Instance("InputAction");
	action.Name = name;
	action.Type = Enum.InputActionType.Bool;
	action.Parent = context;
	for (const code of codes) {
		const b = new Instance("InputBinding");
		b.KeyCode = code;
		b.Parent = action;
	}
	const ui = new Instance("InputBinding");
	ui.UIButton = button;
	ui.Parent = action;
	return action;
}

const attackAction = makeAction("Attack", [Enum.KeyCode.J, Enum.KeyCode.MouseLeftButton, Enum.KeyCode.ButtonR2], attackButton);
const ultAction = makeAction("Ultimate", [Enum.KeyCode.L, Enum.KeyCode.ButtonY], ultButton);

attackAction.Pressed.Connect(() => {
	attackHeld = true;
	buffered = attackReady > os.clock() && attackReady - os.clock() <= 0.16;
	doAttack();
});
attackAction.Released.Connect(() => {
	attackHeld = false;
});
ultAction.Pressed.Connect(doUltimate);

// The fitting room owns the mouse while it is open.
const syncContext = (): void => {
	context.Enabled =
		Workspace.GetAttribute("LookPreviewActive") !== true &&
		player.GetAttribute("FieldInputLocked") !== true &&
		player.GetAttribute("InventoryOpen") !== true &&
		player.GetAttribute("ArmoryOpen") !== true &&
		player.GetAttribute("RosterOpen") !== true;
	gui.Enabled = context.Enabled;
	if (!context.Enabled) attackHeld = buffered = false;
};
player.GetAttributeChangedSignal("InventoryOpen").Connect(syncContext);
player.GetAttributeChangedSignal("ArmoryOpen").Connect(syncContext);
player.GetAttributeChangedSignal("RosterOpen").Connect(syncContext);
player.GetAttributeChangedSignal("FieldInputLocked").Connect(syncContext);
Workspace.GetAttributeChangedSignal("LookPreviewActive").Connect(syncContext);
syncContext();

mountBattleHud(gui, remotes);
