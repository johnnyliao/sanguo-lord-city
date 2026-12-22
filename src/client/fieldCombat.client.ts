import { placeControls } from "./mobileControls";
import { play as cue } from "./sfx";
import { rechargeTime } from "shared/companionRules";
import { levelBurst } from "./levelBurst";
import { assistAttack, clearAim } from "./fieldAim";
import { impact } from "./fieldImpact";
import { armById } from "shared/armory";
import { mountBattleHud, styleSkill } from "./battleHud";
// Field combat input + HUD. InputContext / InputAction (not ContextActionService): Attack = left mouse / J / gamepad R2 / touch button,
// Ultimate = L / gamepad Y / touch button. Basics assist nearby enemies. Ultimates use facing. Visuals play locally at once, then the remote is fired;
// the server validates and decides hits.
import { ATTACKS, meleeGap, MELEE_HEIGHT, ULTIMATES } from "shared/fieldCombat";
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

// Slide beside live enemies. Keep the exit direction free and leave jumps and knockback to physics.
const enemies = new Set<Model>();
const tags = game.GetService("CollectionService");
function trackEnemy(m: Instance) {
	if (m.IsA("Model")) enemies.add(m);
}
tags.GetInstanceAddedSignal("FieldEnemy").Connect(trackEnemy);
tags.GetInstanceRemovedSignal("FieldEnemy").Connect(m => { if (m.IsA("Model")) enemies.delete(m); });
for (const m of tags.GetTagged("FieldEnemy")) trackEnemy(m);
RunService.BindToRenderStep("FieldSpacing", Enum.RenderPriority.Input.Value + 5, (dt) => {
	const hum = player.Character?.FindFirstChildOfClass("Humanoid");
	const root = hum?.RootPart;
	if (!hum || !root || hum.Health <= 0 || hum.PlatformStand || hum.Sit || hum.MoveDirection.Magnitude < 0.01) return;
	const initial = hum.MoveDirection;
	let move = initial;
	let correction = Vector3.zero;
	const velocity = root.AssemblyLinearVelocity;
	const brake = math.max(0.6, hum.WalkSpeed * (dt + 0.065));
	for (const model of enemies) {
		const other = model.PrimaryPart;
		if (!other) continue;
		const delta = other.Position.sub(root.Position);
		if (math.abs(delta.Y) > MELEE_HEIGHT || delta.Magnitude > 10 + brake) continue;
		const owner = model.GetAttribute("TutorialOwner");
		if (owner !== undefined && owner !== player.UserId) continue;
		const flat = new Vector3(delta.X, 0, delta.Z);
		const dist = flat.Magnitude;
		if (dist < 0.01) continue;
		// Account for the enemy running back after a launch, before its stop replicates.
		const incoming = math.clamp(-other.AssemblyLinearVelocity.Dot(flat.Unit), 0, 20);
		const gap = meleeGap(model.GetAttribute("EnemyKind"));
		const room = dist - gap - incoming * 0.15;
		// Input alone cannot stop residual speed in a head-on chase. Resolve only the
		// deepest contact and keep jump, sideways motion and outward knockback intact.
		if (dist < gap && initial.Dot(flat.Unit) > 0 && !root.Anchored) {
			const push = math.min(14, (gap - dist) * 18 + incoming);
			const amount = velocity.Dot(flat.Unit) + push;
			if (amount > correction.Magnitude) correction = flat.Unit.mul(amount);
		}
		const limit = math.max(0, room / brake);
		const inward = move.Dot(flat.Unit);
		if (inward > limit) {
			// Tiny sideways errors must not turn a head-on attack into an orbit.
			move = inward >= move.Magnitude * 0.97
				? move.mul(limit / inward)
				: move.sub(flat.Unit.mul(inward - limit));
		}
	}
	if (move !== initial) hum.Move(move);
	if (correction.Magnitude > 0) root.AssemblyLinearVelocity = velocity.sub(correction);
});

function watchEquipment(p: Player) {
	const sync = () => {
		const id = p.GetAttribute("FieldArm");
		const kind = armById(id)?.kind ?? id;
		if (kind !== "sword" && kind !== "fan" && kind !== "spear") return;
		if (p === player && weapon !== kind) { clearAim(); weapon = kind; }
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
	if (weapon !== w) clearAim();
	weapon = w;
	if (player.Character) equipFieldWeapon(player.Character, w, id);
});
remotes.Hit.OnClientEvent.Connect((target: Model | undefined, _damage: number, point: Vector3, id: string | undefined, kind: LordWeapon | undefined, count: number, kill?: boolean, source?: Model) => {
	if (kind && count >= 0) impact(target, point, id, kind, count, kill === true, source);
});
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
	if (now < attackReady) return;
	const facing = aimDir();
	if (!facing) return;
	buffered = false;
	attackReady = now + ATTACKS[weapon].cooldown / (player.GetAttribute("CompanionChar") === "zhangliao" ? 1.08 : 1);
	const root = (player.Character as Model).FindFirstChild("HumanoidRootPart") as BasePart;
	const { dir: aim, target } = assistAttack(weapon, root, facing, enemies);
	fieldFx.play(player.UserId, "attack", weapon, root.Position, aim);
	remotes.Attack.FireServer(aim, target);
}

// City arrival and level gains share the server's cooldown acknowledgement.
remotes.Ultimate.OnClientEvent.Connect((level?: number) => {
	ultReady = 0;
	if (level !== undefined) levelBurst(player, level);
});

function doUltimate(): void {
	if (player.GetAttribute("Capturing")) return;
	const now = os.clock();
	const aim = aimDir();
	if (aim === undefined || now < ultReady) return;
	clearAim();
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
// Keep Roblox's native jump input, including hold and respawn behavior.
if (game.GetService("UserInputService").TouchEnabled) {
	const root = player.WaitForChild("PlayerGui") as PlayerGui;
	let jump: GuiObject | undefined;
	let listeners: RBXScriptConnection[] = [];
	function layout(): void {
		if (gui.Enabled) placeControls(gui, attackButton, ultButton, jump);
	}
	function bindJump(): void {
		for (const connection of listeners) connection.Disconnect();
		listeners = [];
		const candidate = root.FindFirstChild("TouchGui")?.FindFirstChild("JumpButton", true);
		jump = candidate?.IsA("GuiObject") ? candidate : undefined;
		if (jump) {
			listeners.push(jump.GetPropertyChangedSignal("AbsolutePosition").Connect(layout));
			listeners.push(jump.GetPropertyChangedSignal("Size").Connect(layout));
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
	gui.GetPropertyChangedSignal("AbsolutePosition").Connect(layout);
	gui.GetPropertyChangedSignal("Enabled").Connect(() => {
		if (gui.Enabled) task.defer(layout);
	});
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
const attackTrim = styleSkill(attackButton, false);
attackTrim.Thickness = 3;
attackButton.BackgroundColor3 = Color3.fromRGB(211, 65, 32);
attackButton.BackgroundTransparency = 0.07;
ultButton.BackgroundColor3 = Color3.fromRGB(47, 96, 194);
for (const button of [attackButton, ultButton]) {
	const inset = new Instance("Frame");
	inset.Name = "InnerRim";
	inset.BackgroundTransparency = 1;
	inset.Size = new UDim2(1, -10, 1, -10);
	inset.Position = UDim2.fromOffset(5, 5);
	const round = new Instance("UICorner", inset);
	round.CornerRadius = new UDim(0.5, 0);
	const line = new Instance("UIStroke", inset);
	line.Color = Color3.fromRGB(255, 232, 169);
	line.Transparency = 0.49;
	inset.Parent = button;
}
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
		for (const name of ["RingLeft", "RingRight"]) {
			const half = ultButton.FindFirstChild(name);
			if (half?.IsA("Frame")) half.Visible = !wasReady;
		}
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
	if (!context.Enabled) {
		attackHeld = buffered = false;
		clearAim();
	}
};
player.GetAttributeChangedSignal("InventoryOpen").Connect(syncContext);
player.GetAttributeChangedSignal("ArmoryOpen").Connect(syncContext);
player.GetAttributeChangedSignal("RosterOpen").Connect(syncContext);
player.GetAttributeChangedSignal("FieldInputLocked").Connect(syncContext);
Workspace.GetAttributeChangedSignal("LookPreviewActive").Connect(syncContext);
syncContext();

mountBattleHud(gui, remotes);
