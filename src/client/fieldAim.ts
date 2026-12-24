import { ATTACKS, BODY_RADIUS, FAN_OFFSET, MELEE_HEIGHT, fanAim, flatDir, spearFacing } from "shared/fieldCombat";
import { SPEAR_STROKES } from "shared/spearCombo";
import { BEAM_LENGTH, BEAM_LOCK, BEAM_START } from "shared/chargedBeam";
import { clearSight, ownerAllows } from "shared/fieldSight";
import type { LordWeapon } from "shared/net";
import { IN_DUNGEON } from "shared/dungeonNet";

const world = game.GetService("Workspace");
const player = game.GetService("Players").LocalPlayer;
const run = game.GetService("RunService");
const input = game.GetService("UserInputService");
const tags = game.GetService("CollectionService");
/** enemies.ts ENEMY_TAG: removed the moment an enemy dies or is withdrawn, before its body falls and fades. */
const ENEMY_TAG = "FieldEnemy";

// ---------- Lock-on tuning ----------
/** Flat distance at which a sword or spear swing can lock on: farther than either one hits (7 and 11.5 studs). The fan keeps its shot's reach. */
const SWORD_LOCK_RANGE = 20;
const SPEAR_LOCK_RANGE = 30;
/** Studs past the lock-on distance (flat) at which a held lock lets go. */
const LOCK_RANGE_BUFFER = 12;
/** Exponential turn rate (1/s) of the body toward the locked enemy between swings: about 95% of the way in 0.25 s. */
const LOCK_TURN_SPEED = 12;
/** A single camera drag (touch or right mouse) longer than this, in pixels, releases the lock. */
const SWIPE_PIXELS = 70;
/** ...or one that swings the camera this far off the enemy, and at least SWIPE_MIN_TURN further off than when it began. */
const SWIPE_ANGLE = math.rad(40);
const SWIPE_MIN_TURN = math.rad(10);
/** Seconds after a swipe release during which attacks neither auto-aim nor lock again. */
const RELOCK_COOLDOWN = 0.5;
/** How long a target stays preferred by pick() after it was last held. */
const STICKY = 1.05;

interface Focus {
	model: Model;
	part: BasePart;
	health: Humanoid;
	lord: Humanoid;
	weapon: LordWeapon;
	expires: number;
}
let focus: Focus | undefined;
/** The attack or beam that owns the facing right now. While it runs the held lock only waits. */
let turn: RBXScriptConnection | undefined;
let draw: RBXScriptConnection | undefined;
/** The held lock: keeps the body on `focus` between swings until it is released. */
let lock: RBXScriptConnection | undefined;
let lockRange = 0;
let marked: BasePart | undefined;
let relockAt = 0;
/** The lord whose own turning is off while an attack or the lock holds his facing: he walks one way and faces the enemy. */
let steered: Humanoid | undefined;

/**
 * Whether the lock (not the dodge roll) currently holds this lord's facing. The roll turns AutoRotate off and back on
 * afterwards; when it ends it asks this, so it never turns AutoRotate back off after a lock was released mid-roll.
 */
export function aimSteers(lord: Humanoid): boolean {
	return steered === lord;
}

function steer(lord: Humanoid | undefined) {
	if (steered === lord) return;
	if (steered) steered.AutoRotate = true;
	steered = lord;
	if (lord) lord.AutoRotate = false;
}

// A single pair of gold pointers follows the selected torso, clear of nameplates.
const marker = new Instance("ScreenGui");
marker.Name = "FieldAim";
marker.Enabled = false;
marker.IgnoreGuiInset = true;
marker.DisplayOrder = 2;
const reticle = new Instance("Frame");
reticle.BackgroundTransparency = 1;
reticle.AnchorPoint = new Vector2(0.5, 0.5);
reticle.Parent = marker;
marker.ResetOnSpawn = false;
marker.Parent = player.WaitForChild("PlayerGui");
for (const side of [0, 1]) {
	for (const sign of [-1, 1]) {
		const bar = new Instance("Frame");
		bar.AnchorPoint = new Vector2(0.5, 0.5);
		bar.Position = new UDim2(side, 0, 0.5, sign * 3);
		bar.Rotation = (side === 0 ? -1 : 1) * sign * 40;
		bar.Size = UDim2.fromOffset(11, 4);
		bar.BackgroundColor3 = Color3.fromRGB(255, 220, 93);
		bar.BorderSizePixel = 0;
		const edge = new Instance("UIStroke");
		edge.Color = Color3.fromRGB(74, 40, 10);
		edge.Thickness = 1.4;
		edge.Parent = bar;
		bar.Parent = reticle;
	}
}

function endTurn() {
	turn?.Disconnect();
	turn = undefined;
}

/** Releases everything: the attack facing, the held lock and the pointers. The lord turns on his own again. */
export function clearAim() {
	endTurn();
	lock?.Disconnect();
	lock = undefined;
	steer(undefined);
	draw?.Disconnect();
	draw = undefined;
	marked = undefined;
	focus = undefined;
	marker.Enabled = false;
}

export function canTurn(h: Humanoid, root: BasePart) {
	return h.Health > 0 && h.RootPart === root && !root.Anchored && !h.Sit && !h.PlatformStand && (h.AutoRotate || h === steered);
}

/** Draws the gold pointers on `part` for `seconds`. */
export function markTarget(part: BasePart, seconds: number) {
	draw?.Disconnect();
	const began = os.clock();
	draw = run.RenderStepped.Connect(() => {
		const cam = world.CurrentCamera;
		const age = os.clock() - began;
		if (!cam || age >= seconds || !part.Parent) {
			marker.Enabled = false;
			draw?.Disconnect();
			draw = undefined;
			return;
		}
		const [pixel, visible] = cam.WorldToViewportPoint(part.Position);
		marker.Enabled = visible;
		if (!visible) return;
		const scale = cam.ViewportSize.Y / (2 * math.tan(math.rad(cam.FieldOfView * 0.5)) * pixel.Z);
		const settle = math.max(0, 1 - age / 0.14);
		reticle.Position = UDim2.fromOffset(pixel.X, pixel.Y);
		reticle.Size = UDim2.fromOffset(math.clamp(scale * 3.5 + 18, 44, 165) + 20 * settle * settle, 18);
	});
}

/** Keeps the pointers on `part` while it is held; they restart only when the target changes. */
function showMark(part: BasePart | undefined) {
	if (part === marked) return;
	marked = part;
	if (part) {
		markTarget(part, math.huge);
		return;
	}
	draw?.Disconnect();
	draw = undefined;
	marker.Enabled = false;
}

/** The enemy an attack should face. The move direction, or the look when standing, is the player's say; the last target is sticky. */
function pick(weapon: LordWeapon, lord: Humanoid, root: BasePart, range: number, enemies: Set<Model>, previous: Focus | undefined): Focus | undefined {
	const now = os.clock();
	const camera = world.CurrentCamera;
	const view = camera && flatDir(camera.CFrame.LookVector);
	const look = flatDir(root.CFrame.LookVector) ?? Vector3.zAxis;
	const move = flatDir(lord.MoveDirection) ?? look;
	const origin = root.Position;
	let best: Focus | undefined;
	let high = -math.huge;
	for (const model of enemies) {
		const part = model.PrimaryPart;
		if (!part || !part.IsDescendantOf(world)) continue;
		const delta = part.Position.sub(origin);
		const flat = new Vector3(delta.X, 0, delta.Z);
		const dist = flat.Magnitude;
		if (dist < 0.1 || dist > range || math.abs(delta.Y) > MELEE_HEIGHT) continue;
		if (!ownerAllows(model, player.UserId)) continue;
		const health = model.FindFirstChildOfClass("Humanoid");
		if (!health || !targetLive(model, part, health)) continue;
		const forward = move.Dot(flat.Unit);
		const ahead = math.max(forward, look.Dot(flat.Unit));
		const screen = view?.Dot(flat.Unit) ?? ahead;
		const same = previous?.model === model && previous.lord === lord && previous.weapon === weapon && now < previous.expires;
		// Rescue close flanks. At long range require a clear forward or camera cue; a target already held may be backed away from.
		if (dist > 9 && ahead < 0.2 && screen < 0.55 && !(same && screen > -0.3)) continue;
		const score = forward * 0.48 + screen * 0.32 - dist / range + (same ? 0.38 : 0);
		if (score <= high) continue;
		if (!clearSight(root, model, part.Position)) continue;
		high = score;
		best = { model, part, health, lord, weapon, expires: now + STICKY };
	}
	return best;
}

function face(root: BasePart, aim: Vector3) {
	root.CFrame = CFrame.lookAt(root.Position, root.Position.add(aim));
}

/** The body's flat look and the signed yaw (radians) from it to `aim`. */
function yawTo(root: BasePart, aim: Vector3): LuaTuple<[Vector3 | undefined, number]> {
	const look = flatDir(root.CFrame.LookVector);
	return $tuple(look, look ? math.atan2(look.Z * aim.X - look.X * aim.Z, look.Dot(aim)) : 0);
}

/** Turns toward `aim` by at most `rate` radians a second. */
function turnTo(root: BasePart, aim: Vector3, rate: number, dt: number) {
	const [look, angle] = yawTo(root, aim);
	if (!look || math.abs(angle) < 0.005) return;
	face(root, CFrame.Angles(0, math.clamp(angle, -rate * dt, rate * dt), 0).VectorToWorldSpace(look));
}

/** Eases toward `aim`. Only the rotation changes; position and velocity stay with physics (jumps, gravity, knockback). */
function easeTo(root: BasePart, aim: Vector3, dt: number) {
	const [look, angle] = yawTo(root, aim);
	if (!look || math.abs(angle) < 0.002) return;
	face(root, CFrame.Angles(0, angle * (1 - math.exp(-LOCK_TURN_SPEED * dt)), 0).VectorToWorldSpace(look));
}

/** The swing's facing is held this long past the cooldown, then the held lock takes the body over. */
const LINGER = 0.15;
/** Turn rates (radians a second) of the body between swings and of the beam, which sweeps with weight. */
const SWING_TURN_RATE = 24;
const TRACK_RATE = 14;
const BEAM_RATE = 7;

/** A living, still-tagged enemy whose body is in the world. Dead enemies lose the tag at once but stay a while to fall and fade. */
function targetLive(model: Model, part: BasePart, health: Humanoid): boolean {
	return (
		model.IsDescendantOf(world) &&
		part.IsDescendantOf(model) &&
		health.Parent === model &&
		health.Health > 0 &&
		tags.HasTag(model, ENEMY_TAG) &&
		ownerAllows(model, player.UserId)
	);
}

/** Whether the lord himself can still be turned by the lock. */
function lordFree(lord: Humanoid, root: BasePart): boolean {
	return player.Character === root.Parent && canTurn(lord, root) && !player.GetAttribute("Capturing");
}

/** Whether the held target may still be locked. */
function holds(lord: Humanoid, root: BasePart, enemies: Set<Model>): boolean {
	const f = focus;
	if (!f || f.lord !== lord || !enemies.has(f.model) || !targetLive(f.model, f.part, f.health)) return false;
	if (!lordFree(lord, root)) return false;
	const delta = f.part.Position.sub(root.Position);
	return new Vector3(delta.X, 0, delta.Z).Magnitude <= lockRange;
}

/**
 * The held target is gone (died, withdrawn, left range): lock the best live enemy still within the lock range instead,
 * or release. Returns whether a new target is held.
 */
function retarget(lord: Humanoid, root: BasePart, enemies: Set<Model>): boolean {
	const f = focus;
	if (!f || !lordFree(lord, root) || os.clock() < relockAt) return false;
	const found = pick(f.weapon, lord, root, lockRange, enemies, undefined);
	if (!found || !targetLive(found.model, found.part, found.health)) return false;
	focus = found;
	showMark(found.part);
	return true;
}

/** Locks onto `focus`: AutoRotate off, pointers on, and the body eased toward it on every frame no swing or beam owns. */
function hold(lord: Humanoid, root: BasePart, enemies: Set<Model>, reach: number) {
	if (!focus) {
		clearAim();
		return;
	}
	lockRange = reach + LOCK_RANGE_BUFFER;
	steer(lord);
	showMark(focus.part);
	lock?.Disconnect();
	lock = run.PreSimulation.Connect((dt) => {
		if (turn) return;
		if (!holds(lord, root, enemies) && !retarget(lord, root, enemies)) {
			clearAim();
			return;
		}
		const f = focus as Focus;
		f.expires = os.clock() + STICKY;
		const aim = flatDir(f.part.Position.sub(root.Position));
		if (aim) easeTo(root, aim, dt);
	});
}

/** Called once per accepted local swing, never on idle camera movement. */
export function assistAttack(weapon: LordWeapon, root: BasePart, facing: Vector3, enemies: Set<Model>, stroke?: number): { dir: Vector3; target?: Model } {
	const spear = weapon === "spear" ? SPEAR_STROKES[(stroke ?? 1) - 1] : undefined;
	const cooldown = spear?.cooldown ?? ATTACKS[weapon].cooldown;
	const previous = focus;
	const lord = player.Character?.FindFirstChildOfClass("Humanoid");
	const able = lord !== undefined && canTurn(lord, root);
	endTurn();
	// Just swiped off: the swing still goes out, straight ahead.
	if (!lord || !able || os.clock() < relockAt) {
		clearAim();
		return { dir: facing };
	}
	const now = os.clock();
	const range = weapon === "sword" ? SWORD_LOCK_RANGE : weapon === "spear" ? SPEAR_LOCK_RANGE : ATTACKS.fan.range + BODY_RADIUS + FAN_OFFSET;
	const target = pick(weapon, lord, root, range, enemies, previous);
	if (!target) {
		// Out of reach but still locked: keep holding him.
		if (!lock || !holds(lord, root, enemies)) clearAim();
		return { dir: facing };
	}
	const delta = target.part.Position.sub(root.Position);
	// Allow for interpolation of server-owned NPCs and the trip back to the server.
	const delay = weapon === "fan" ? math.clamp(0.09 + player.GetNetworkPing(), 0.09, 0.2) : 0;
	const dir = (weapon === "fan" ? fanAim(delta, target.part.AssemblyLinearVelocity, delay) : flatDir(delta)) ?? facing;
	focus = target;
	hold(lord, root, enemies, range);
	const fixed = spear !== undefined ? spear.contacts[spear.contacts.size() - 1] + 0.09 : 0.115;
	const release = cooldown + LINGER;
	turn = run.PreSimulation.Connect((dt) => {
		const age = os.clock() - now;
		// Same validity as the held lock (holds): target gone, dead, or the lord can no longer turn.
		if (focus !== target || !holds(lord, root, enemies)) {
			clearAim();
			return;
		}
		if (age >= release) {
			// The swing is over; the held lock keeps him facing the enemy.
			endTurn();
			return;
		}
		// Only the spear samples live facing at its contacts. Never redirect a released fan.
		if (age < fixed) turnTo(root, weapon === "spear" ? spearFacing(dir, target.part.Position.sub(root.Position)) : dir, SWING_TURN_RATE, dt);
		else turnTo(root, flatDir(target.part.Position.sub(root.Position)) ?? dir, TRACK_RATE, dt);
	});
	return { dir, target: weapon === "spear" ? target.model : undefined };
}

/** The fan ultimate: keeps the lord, and so the beam, on an enemy while he walks. With nobody to aim at he faces where he walks. */
export function assistBeam(root: BasePart, enemies: Set<Model>) {
	let target = focus;
	endTurn();
	const lord = player.Character?.FindFirstChildOfClass("Humanoid");
	if (!lord || !canTurn(lord, root)) {
		clearAim();
		return;
	}
	const began = os.clock();
	const reach = BEAM_START + BEAM_LENGTH;
	let nextPick = 0;
	turn = run.PreSimulation.Connect((dt) => {
		const age = os.clock() - began;
		if (player.Character !== root.Parent || !canTurn(lord, root)
			|| player.GetAttribute("Capturing") || player.GetAttribute("FieldStunned")) {
			clearAim();
			return;
		}
		if (age >= BEAM_LOCK) {
			// A beam that ends on a live enemy leaves him locked; otherwise the lock moves on or lets go.
			endTurn();
			lockRange = reach + LOCK_RANGE_BUFFER;
			if (focus && holds(lord, root, enemies)) hold(lord, root, enemies, reach);
			else if (focus && retarget(lord, root, enemies)) hold(lord, root, enemies, reach);
			else clearAim();
			return;
		}
		if (age >= nextPick || !target || !targetLive(target.model, target.part, target.health)) {
			nextPick = age + 0.12;
			const found = os.clock() < relockAt ? undefined : pick("fan", lord, root, reach, enemies, target);
			target = focus = found;
			showMark(found?.part);
			steer(found ? lord : undefined);
		}
		const aim = target && flatDir(target.part.Position.sub(root.Position));
		if (aim) turnTo(root, aim, BEAM_RATE, dt);
	});
}

// ---------- Swiping the camera away releases the lock ----------

interface Drag {
	last: Vector3;
	moved: number;
	start: number;
	target?: Model;
}
const drags = new Map<InputObject | "mouse", Drag>();

/** Horizontal angle between the camera's look and the locked enemy. */
function aimOff(): number {
	const f = focus;
	const root = f?.lord.RootPart;
	const camera = world.CurrentCamera;
	const view = camera && flatDir(camera.CFrame.LookVector);
	const aim = f && root && flatDir(f.part.Position.sub(root.Position));
	return view && aim ? math.acos(math.clamp(view.Dot(aim), -1, 1)) : 0;
}

// Each new drag (a touch off the UI and thumbstick, or the right mouse button) counts from zero.
input.InputBegan.Connect((io, processed) => {
	if (processed) return;
	if (io.UserInputType === Enum.UserInputType.Touch) drags.set(io, { last: io.Position, moved: 0, start: 0 });
	else if (io.UserInputType === Enum.UserInputType.MouseButton2) drags.set("mouse", { last: io.Position, moved: 0, start: 0 });
});
input.InputEnded.Connect((io) => {
	if (io.UserInputType === Enum.UserInputType.Touch) drags.delete(io);
	else if (io.UserInputType === Enum.UserInputType.MouseButton2) drags.delete("mouse");
});
input.InputChanged.Connect((io, processed) => {
	if (processed) return;
	const touch = io.UserInputType === Enum.UserInputType.Touch;
	if (!touch && (io.UserInputType !== Enum.UserInputType.MouseMovement || !input.IsMouseButtonPressed(Enum.UserInputType.MouseButton2))) return;
	const drag = drags.get(touch ? io : "mouse");
	if (!drag) return;
	// A right-drag pins the mouse in place, so only its delta moves.
	const step = touch ? io.Position.sub(drag.last).Magnitude : io.Delta.Magnitude;
	drag.last = io.Position;
	const f = focus;
	if (!f) return;
	if (drag.target !== f.model) {
		// Count only what is dragged while this enemy is held.
		drag.target = f.model;
		drag.moved = 0;
		drag.start = aimOff();
		return;
	}
	drag.moved += step;
	const off = aimOff();
	if (drag.moved < SWIPE_PIXELS && !(off > SWIPE_ANGLE && off - drag.start >= SWIPE_MIN_TURN)) return;
	drag.target = undefined;
	clearAim();
	relockAt = os.clock() + RELOCK_COOLDOWN;
});

// A new body never inherits the old lock.
player.CharacterAdded.Connect(() => clearAim());
player.CharacterRemoving.Connect(() => clearAim());
// Nor does entering or leaving the dungeon: the old field's enemies are far away or gone.
player.GetAttributeChangedSignal(IN_DUNGEON).Connect(() => clearAim());
