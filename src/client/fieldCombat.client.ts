import { swordLock } from "shared/swordFan";
import { companionHit } from "./companionSwing";
import { placeControls } from "./mobileControls";
import { play as cue } from "./sfx";
import { rechargeTime } from "shared/companionRules";
import { levelBurst } from "./levelBurst";
import { assistAttack, assistBeam, clearAim, clearSoftAim } from "./fieldAim";
import { holdUltimateFacing, mountUltimateAim } from "./ultimateAim";
import { impact, predictImpact, shieldFlash } from "./fieldImpact";
import { nextSpearStroke, nextBasicStroke, syncSpearCombo, resetSpearChain } from "./comboStrokes";
import {
	CHARGE_AFTER, CHARGE_BLOW, CHARGE_FINALE, CHARGE_FULL, CHARGE_MIN, CHARGE_POSE, CHARGE_SEVEN, CHARGE_THREE, CHARGE_WALK, SPEAR_MOVES,
} from "shared/spearCombo";
import { setOwnCharge } from "./spearCharge";
import { armById } from "shared/armory";
import { mountBattleHud, styleSkill } from "./battleHud";
import { OUTLINE, TOY } from "./hudArt";
// Field combat input + HUD. InputContext / InputAction (not ContextActionService): Attack = left mouse / J / gamepad R2 / touch button,
// Ultimate = L / gamepad Y / touch button. Basics assist nearby enemies. Ultimates use facing. Visuals play locally at once, then the remote is fired;
// the server validates and decides hits.
import { ATTACKS, attackHits, BODY_RADIUS, meleeGap, MELEE_HEIGHT, SPEAR_CONTACT, spearHits, SWORD_CONTACT, type Target, ULTIMATES } from "shared/fieldCombat";
import { STORM_TIME } from "shared/thousandSlashes";
import { BEAM_LOCK } from "shared/chargedBeam";
import { getFieldRemotes } from "shared/fieldNet";
import type { LordWeapon } from "shared/net";
import { equipFieldWeapon } from "./fieldWeapon";
import { getFieldFx } from "./fieldFx";
import { heavyFinisherFeedback, lightHitHaptic } from "./combatHaptics";

const Players = game.GetService("Players");
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");
const Debris = game.GetService("Debris");
const ENEMY_KNOCK_SECONDS = 0.14;

const player = Players.LocalPlayer;
const remotes = getFieldRemotes();
const fieldFx = getFieldFx();
let weapon: LordWeapon = "sword";
let currentArmId: string | undefined;
let attackReady = 0;
let ultReady = 0;
let ultTotal = ULTIMATES.sword.cooldown;
let attackHeld = false;
let buffered = false;
// Sword and spear: a held attack key charges instead of repeating the chain.
/** When the key went down; undefined once that press has been used up (released, interrupted, ultimate). */
let pressedAt: number | undefined;
/** When the charge began. */
let charge: number | undefined;
/** Earliest time the last swing may be left for a charge, and until when the held attack slows the lord. */
let swingDone = 0;
let slowUntil = 0;
const charges = (): boolean => weapon === "spear" || weapon === "sword";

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
	let move = charge !== undefined || os.clock() < slowUntil ? initial.mul(CHARGE_WALK) : initial;
	let correction = Vector3.zero;
	const velocity = root.AssemblyLinearVelocity;
	const brake = math.max(0.6, hum.WalkSpeed * (dt + 0.065));
	for (const model of enemies) {
		const other = model.PrimaryPart;
		if (!other) continue;
		const delta = other.Position.sub(root.Position);
		if (math.abs(delta.Y) > MELEE_HEIGHT || delta.Magnitude > 10 + brake) continue;
		const owner = model.GetAttribute("TutorialOwner") ?? model.GetAttribute("RaidOwner");
		if (owner !== undefined && owner !== player.UserId) continue;
		const flat = new Vector3(delta.X, 0, delta.Z);
		const dist = flat.Magnitude;
		if (dist < 0.01) continue;
		const gap = meleeGap(model.GetAttribute("EnemyKind"));
		const room = dist - gap;
		// Gentle damped pushback only when genuinely overlapping; server leads enemy stopping to prevent tug-of-war.
		if (dist < gap - 0.15 && initial.Dot(flat.Unit) > 0 && !root.Anchored) {
			const push = math.min(8, (gap - 0.15 - dist) * 10);
			const amount = (math.max(0, velocity.Dot(flat.Unit)) + push) * math.min(1, dt * 12);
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
	p.GetAttributeChangedSignal("FieldSkin").Connect(sync);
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
function applyEnemyKnock(char: Model, velocity: Vector3): void {
	const root = char.FindFirstChild("HumanoidRootPart");
	if (root === undefined || !root.IsA("BasePart") || root.Anchored) return;
	const hum = char.FindFirstChildOfClass("Humanoid");
	if (hum === undefined || hum.Health <= 0 || hum.PlatformStand) return;
	root.FindFirstChild("EnemyHitKnock")?.Destroy();
	const att = new Instance("Attachment");
	att.Name = "EnemyHitKnock";
	att.Parent = root;
	const lv = new Instance("LinearVelocity");
	lv.Attachment0 = att;
	lv.RelativeTo = Enum.ActuatorRelativeTo.World;
	lv.VelocityConstraintMode = Enum.VelocityConstraintMode.Vector;
	lv.VectorVelocity = new Vector3(velocity.X, 0, velocity.Z);
	lv.MaxForce = 50000;
	lv.Parent = att;
	Debris.AddItem(lv, ENEMY_KNOCK_SECONDS);
	Debris.AddItem(att, ENEMY_KNOCK_SECONDS);
}

remotes.Weapon.OnClientEvent.Connect((w: LordWeapon, id: string) => {
	if (weapon !== w) {
		cancelCharge();
		clearAim();
	}
	weapon = w;
	currentArmId = id;
	if (player.Character) equipFieldWeapon(player.Character, w, id);
});
remotes.Hit.OnClientEvent.Connect((target: Model | undefined, damage: number, point: Vector3, id: string | undefined, kind: LordWeapon | undefined, count: number, kill?: boolean, source?: Model, absorbed?: unknown, knock?: unknown) => {
	if (typeIs(absorbed, "number") && absorbed > 0 && absorbed < math.huge) {
		if (target !== undefined && target === player.Character) shieldFlash(target);
		// Nothing got through: no hit reaction at all.
		if (damage <= 0) return;
	}
	// A blow of the held attack: thrusts look like the double thrust, the closing sweep like a finisher; the number shown is the blow's.
	let blows: number | undefined;
	if (kind === "sword" && count > CHARGE_BLOW && source === undefined) {
		blows = count - CHARGE_BLOW;
		count = blows;
	}
	if (kind === "spear" && count > CHARGE_BLOW && source === undefined) {
		const last = count > CHARGE_FINALE;
		blows = count - (last ? CHARGE_FINALE : CHARGE_BLOW);
		count = last ? 5 : 2;
	}
	if (kind === "spear" && count > 0 && source === undefined && blows === undefined) {
		// The cooldown follows the corrected stroke, or the server would refuse the next swing.
		const began = syncSpearCombo(player.Character, count);
		if (began !== undefined) attackReady = began + SPEAR_MOVES[count - 1].cooldown / haste();
	}
	if (source !== undefined && source.Name.sub(1, 10) === "Companion_") {
		companionHit(target, point, kill === true, source);
		return;
	}
	if (target !== undefined && target === player.Character && typeIs(knock, "Vector3") && kill !== true) {
		applyEnemyKnock(target, knock);
	}
	// Graded haptics for the local lord's own confirmed basic hits (the server sends them only to the attacker,
	// without a source model): strokes 1..4 a light pulse, the stroke-5 finisher the heavy pulse and camera shake.
	if (source === undefined && kind !== undefined && count >= 1 && count <= 5 && damage > 0 && target !== player.Character) {
		if (count === 5) heavyFinisherFeedback();
		else lightHitHaptic();
	}
	// count <= -10: a tick of the sword ultimate; <= -30: of the fan beam.
	if (kind && (count >= 0 || count <= -10)) impact(target, point, id, kind, count, kill === true, source, blows);
});
remotes.Fx.OnClientEvent.Connect((userId: number, kind: "attack" | "ultimate", w: LordWeapon, origin: Vector3, aim: Vector3, stroke?: number) => {
	fieldFx.play(userId, kind, w, origin, aim, stroke);
});

function aimDir(): Vector3 | undefined {
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	const hum = player.Character?.FindFirstChildOfClass("Humanoid");
	if (root === undefined || !root.IsA("BasePart") || hum === undefined || hum.Health <= 0) return undefined;
	const l = root.CFrame.LookVector;
	const flat = new Vector3(l.X, 0, l.Z);
	return flat.Magnitude > 0.01 ? flat.Unit : undefined;
}

function haste(): number {
	return player.GetAttribute("CompanionChar") === "zhangliao" ? 1.08 : 1;
}

/** `release`: the stroke of the held attack being let go, instead of the next one of the chain. */
function doAttack(release?: number): void {
	if (charge !== undefined) return;
	if (player.GetAttribute("Capturing")) return;
	// The server refuses a stunned lord: a melee swing drawn anyway would move the chain out of step.
	if (weapon !== "fan" && player.GetAttribute("FieldStunned")) return;
	const now = os.clock();
	if (now < attackReady) return;
	const facing = aimDir();
	if (!facing) return;
	buffered = false;
	const stroke = release ?? (weapon === "spear" ? nextSpearStroke(player.Character as Model)
		: nextBasicStroke(player.Character as Model, weapon));
	const swordWave = weapon === "sword" && release !== undefined;
	const cooldown = weapon === "spear" && stroke !== undefined ? SPEAR_MOVES[stroke - 1].cooldown : ATTACKS[weapon].cooldown;
	attackReady = now + (swordWave ? swordLock(release === CHARGE_SEVEN) : cooldown / haste());
	if (weapon === "sword") swingDone = attackReady;
	const root = (player.Character as Model).FindFirstChild("HumanoidRootPart") as BasePart;
	const { dir: aim, target } = assistAttack(weapon, root, facing, enemies, stroke);
	fieldFx.play(player.UserId, "attack", weapon, root.Position, aim, stroke);
	if (weapon === "spear" && stroke !== undefined) {
		const swing = SPEAR_MOVES[stroke - 1];
		swingDone = now + math.max(swing.contacts[swing.contacts.size() - 1] + 0.07, swing.fullTurn ?? 0);
	}
	if (release !== undefined) {
		slowUntil = attackReady;
		remotes.SpearCharge.FireServer("release", aim, target, release === CHARGE_SEVEN);
	} else remotes.Attack.FireServer(aim, target);
	// A projectile can still miss after launch. Play feedback when the server reports contact.
	if (weapon === "fan" || swordWave) return;
	const swingWeapon = weapon;
	const swingArm = currentArmId;
	const swingStroke = stroke;
	const delay =
		swingWeapon === "spear"
			? SPEAR_MOVES[(swingStroke ?? 1) - 1].contacts[0] ?? SPEAR_CONTACT
			: SWORD_CONTACT;
	task.delay(delay, () => {
		if (player.GetAttribute("Capturing") || player.GetAttribute("FieldStunned")) return;
		const curRoot = player.Character?.FindFirstChild("HumanoidRootPart");
		const curHum = player.Character?.FindFirstChildOfClass("Humanoid");
		if (curRoot === undefined || !curRoot.IsA("BasePart") || curHum === undefined || curHum.Health <= 0) return;
		const origin = curRoot.Position;
		const list: Target[] = [];
		const byId = new Map<number, Model>();
		let idx = 1;
		for (const m of enemies) {
			const part = m.PrimaryPart;
			const h = m.FindFirstChildOfClass("Humanoid");
			if (!part || !part.IsDescendantOf(Workspace) || !h || h.Health <= 0) continue;
			const owner = m.GetAttribute("TutorialOwner") ?? m.GetAttribute("RaidOwner");
			if (owner !== undefined && owner !== player.UserId) continue;
			list.push({ id: idx, pos: part.Position, radius: BODY_RADIUS });
			byId.set(idx, m);
			idx++;
		}
		const hitIds =
			swingWeapon === "spear"
				? spearHits(SPEAR_MOVES[(swingStroke ?? 1) - 1], origin, aim, list)
				: attackHits(swingWeapon, origin, aim, list);
		for (const id of hitIds) {
			const model = byId.get(id);
			const part = model?.PrimaryPart;
			if (model && part) predictImpact(model, part.Position, swingArm, swingWeapon, release !== undefined ? 2 : swingStroke ?? 1);
		}
	});
}

// ---------- Hold the attack key to charge a sword or spear ----------

function startCharge(): void {
	const facing = aimDir();
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	if (!facing || !root?.IsA("BasePart")) return;
	charge = os.clock();
	setOwnCharge(true, CHARGE_FULL, weapon === "sword");
	fieldFx.play(player.UserId, "attack", weapon, root.Position, facing, CHARGE_POSE);
	remotes.SpearCharge.FireServer("start");
}

/** Lets go of the charge without a blow. The key has to be pressed again for another. */
function cancelCharge(): void {
	pressedAt = undefined;
	if (charge === undefined) return;
	charge = undefined;
	setOwnCharge(false);
	resetSpearChain(player.Character);
	remotes.SpearCharge.FireServer("cancel");
}

function stepCharge(): void {
	const now = os.clock();
	const character = player.Character;
	const hum = character?.FindFirstChildOfClass("Humanoid");
	const free = charges() && context.Enabled && hum !== undefined && hum.Health > 0 && !player.GetAttribute("Capturing") && !player.GetAttribute("FieldStunned")
		&& hum.RootPart?.FindFirstChild("DodgeDash") === undefined;
	if (charge === undefined) {
		if (free && attackHeld && !buffered && pressedAt !== undefined && now - pressedAt >= CHARGE_AFTER && now >= swingDone && (weapon !== "sword" || now >= attackReady)) startCharge();
		return;
	}
	if (!free) {
		cancelCharge();
		return;
	}
	if (attackHeld || now - charge < CHARGE_MIN || now < attackReady) return;
	const full = now - charge >= CHARGE_FULL;
	charge = undefined;
	pressedAt = undefined;
	setOwnCharge(false);
	doAttack(full ? CHARGE_SEVEN : CHARGE_THREE);
}

// City arrival, level gains, and perfect-dodge cooldown reductions share the server's cooldown sync.
remotes.Ultimate.OnClientEvent.Connect((level?: number, remainingCd?: number, beforeLevel?: number) => {
	if (remainingCd !== undefined) {
		ultReady = remainingCd <= 0 ? 0 : os.clock() + remainingCd;
		return;
	}
	ultReady = 0;
	if (level !== undefined) levelBurst(player, level, beforeLevel);
});

/** aimed：按住瞄準後放開時的預覽方向；undefined＝短按，沿用原本面向。 */
function doUltimate(aimed?: Vector3): void {
	if (player.GetAttribute("Capturing") || player.GetAttribute("FieldStunned")) return;
	const now = os.clock();
	const aim = aimed ?? aimDir();
	if (aim === undefined || now < ultReady) return;
	cancelCharge();
	if (weapon !== "fan" || aimed !== undefined) clearSoftAim();
	ultTotal = rechargeTime(player, ULTIMATES[weapon].cooldown);
	ultReady = now + ultTotal;
	// A held attack key must not break the storm.
	if (weapon === "sword") attackReady = now + STORM_TIME;
	if (weapon === "fan") attackReady = now + BEAM_LOCK;
	const root = (player.Character as Model).FindFirstChild("HumanoidRootPart") as BasePart;
	if (aimed !== undefined) {
		// 照預覽方向：扇的光束跟著身體面向，所以讓身體面向預覽方向並維持到光束結束；劍、槍只轉一下面向。
		if (weapon === "fan") holdUltimateFacing(root, aimed, BEAM_LOCK);
		else if (weapon === "spear") root.CFrame = CFrame.lookAt(root.Position, root.Position.add(aimed));
	} else if (weapon === "fan") assistBeam(root, enemies);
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
} else {
	const layout = () => {
		if (gui.AbsoluteSize.X > 0) placeControls(gui, attackButton, ultButton);
	};
	gui.GetPropertyChangedSignal("AbsoluteSize").Connect(layout);
	layout();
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
const attackHud = styleSkill(attackButton, "sword", "攻擊", TOY.red);
const ult = styleSkill(ultButton, "flame", "必殺", TOY.violet);
ult.label.TextSize = 17;
const readyTrim = ult.edge;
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
let shownStage = 0;

RunService.RenderStepped.Connect(() => {
	const now = os.clock();
	const stage = weapon === "sword" && charge !== undefined ? (now - charge >= CHARGE_FULL ? 2 : 1) : 0;
	if (stage !== shownStage) {
		shownStage = stage;
		attackHud.label.Text = stage === 2 ? "二段" : stage === 1 ? "一段" : "攻擊";
	}
	const left = math.max(0, ultReady - now);
	const p = left <= 0 ? 1 : 1 - left / ultTotal;
	const deg = p * 360;
	ringRight.Rotation = 180 + math.clamp(deg, 0, 180);
	ringLeft.Rotation = 180 + math.clamp(deg, 180, 360);
	cdText.Text = left > 0 ? tostring(math.ceil(left)) : "";
	if (wasReady !== (left <= 0)) {
		wasReady = left <= 0;
		// The tutorial banner follows the button.
		player.SetAttribute("UltimateReady", wasReady);
		for (const name of ["RingLeft", "RingRight"]) {
			const half = ultButton.FindFirstChild(name);
			if (half?.IsA("Frame")) half.Visible = !wasReady;
		}
		ult.label.Visible = wasReady;
		ult.art.ImageTransparency = wasReady ? 0 : 0.6;
		ultButton.BackgroundColor3 = wasReady ? TOY.violet : TOY.grey;
		if (wasReady) {
			if (ultReady > 0) cue("ready");
			readyTrim.Color = Color3.fromRGB(255, 225, 61);
			readyTrim.Thickness = 9;
			game.GetService("TweenService").Create(readyTrim, new TweenInfo(0.55), { Thickness: 4, Color: OUTLINE }).Play();
		}
	}
	// Hold the attack key: swing again as soon as the cooldown ends.
	// Melee charges on a held key instead: only a tap made a little early still counts there.
	if ((attackHeld && !charges()) || buffered) doAttack();
	stepCharge();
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
	pressedAt = os.clock();
	// The five strokes of melee weapons are tapped one by one: a wider window for the next tap.
	buffered = attackReady > os.clock() && attackReady - os.clock() <= (charges() ? 0.35 : 0.16);
	doAttack();
});
attackAction.Released.Connect(() => {
	attackHeld = false;
});
// 短按＝原本的直接施放；按住＝地上顯示範圍預覽並瞄準，放開才施放（見 ultimateAim.ts）。
mountUltimateAim({
	gui,
	button: ultButton,
	action: ultAction,
	weapon: () => weapon,
	ready: () => {
		const hum = player.Character?.FindFirstChildOfClass("Humanoid");
		return hum !== undefined && hum.Health > 0 && os.clock() >= ultReady;
	},
	cast: (aimed) => doUltimate(aimed),
});

// The fitting room owns the mouse while it is open.
const syncContext = (): void => {
	context.Enabled =
		Workspace.GetAttribute("LookPreviewActive") !== true &&
		player.GetAttribute("FieldInputLocked") !== true &&
		player.GetAttribute("InventoryOpen") !== true &&
		player.GetAttribute("ArmoryOpen") !== true &&
		player.GetAttribute("DailyOpen") !== true &&
		player.GetAttribute("StarterPackOpen") !== true &&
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
player.GetAttributeChangedSignal("DailyOpen").Connect(syncContext);
player.GetAttributeChangedSignal("StarterPackOpen").Connect(syncContext);
player.GetAttributeChangedSignal("FieldInputLocked").Connect(syncContext);
Workspace.GetAttributeChangedSignal("LookPreviewActive").Connect(syncContext);
syncContext();

mountBattleHud(gui, remotes);
