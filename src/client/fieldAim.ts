import { ATTACKS, BODY_RADIUS, FAN_OFFSET, MELEE_HEIGHT, fanAim, flatDir, spearFacing } from "shared/fieldCombat";
import { SPEAR_STROKES } from "shared/spearCombo";
import { BEAM_LENGTH, BEAM_LOCK, BEAM_START } from "shared/chargedBeam";
import { clearSight, ownerAllows } from "shared/fieldSight";
import type { LordWeapon } from "shared/net";

const world = game.GetService("Workspace");
const player = game.GetService("Players").LocalPlayer;
const run = game.GetService("RunService");

interface Focus {
	model: Model;
	part: BasePart;
	health: Humanoid;
	lord: Humanoid;
	weapon: LordWeapon;
	expires: number;
}
let focus: Focus | undefined;
let turn: RBXScriptConnection | undefined;
let draw: RBXScriptConnection | undefined;
/** The lord whose own turning is off while an attack holds his facing: he walks one way and faces the enemy. */
let steered: Humanoid | undefined;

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

export function clearAim() {
	turn?.Disconnect();
	turn = undefined;
	steer(undefined);
	draw?.Disconnect();
	draw = undefined;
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
		if (!health || health.Health <= 0) continue;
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
		best = { model, part, health, lord, weapon, expires: now + 1.05 };
	}
	return best;
}

function face(root: BasePart, aim: Vector3) {
	root.CFrame = CFrame.lookAt(root.Position, root.Position.add(aim));
}

/** Turns toward `aim` by at most `rate` radians a second. */
function turnTo(root: BasePart, aim: Vector3, rate: number, dt: number) {
	const look = flatDir(root.CFrame.LookVector);
	if (!look) return;
	const angle = math.atan2(look.Z * aim.X - look.X * aim.Z, look.Dot(aim));
	if (math.abs(angle) < 0.005) return;
	face(root, CFrame.Angles(0, math.clamp(angle, -rate * dt, rate * dt), 0).VectorToWorldSpace(look));
}

/** The facing is held this long past the cooldown, so chained swings never let go of the enemy. */
const LINGER = 0.15;
/** Turn rates (radians a second) of the body between swings and of the beam, which sweeps with weight. */
const TRACK_RATE = 14;
const BEAM_RATE = 7;

/** Called once per accepted local swing, never on idle camera movement. */
export function assistAttack(weapon: LordWeapon, root: BasePart, facing: Vector3, enemies: Set<Model>, stroke?: number): { dir: Vector3; target?: Model } {
	const spear = weapon === "spear" ? SPEAR_STROKES[(stroke ?? 1) - 1] : undefined;
	const cooldown = spear?.cooldown ?? ATTACKS[weapon].cooldown;
	const previous = focus;
	const lord = player.Character?.FindFirstChildOfClass("Humanoid");
	const able = lord !== undefined && canTurn(lord, root);
	clearAim();
	if (!lord || !able) return { dir: facing };
	const now = os.clock();
	const range = ATTACKS[weapon].range + BODY_RADIUS + (weapon === "fan" ? FAN_OFFSET : 0);
	const target = pick(weapon, lord, root, range, enemies, previous);
	if (!target) return { dir: facing };
	const delta = target.part.Position.sub(root.Position);
	// Allow for interpolation of server-owned NPCs and the trip back to the server.
	const delay = weapon === "fan" ? math.clamp(0.09 + player.GetNetworkPing(), 0.09, 0.2) : 0;
	const dir = (weapon === "fan" ? fanAim(delta, target.part.AssemblyLinearVelocity, delay) : flatDir(delta)) ?? facing;
	focus = target;
	markTarget(target.part, cooldown + 0.08);
	const hold = spear !== undefined ? spear.contacts[spear.contacts.size() - 1] + 0.09 : 0.115;
	const release = cooldown + LINGER;
	steer(lord);
	face(root, dir);
	turn = run.PreSimulation.Connect((dt) => {
		const age = os.clock() - now;
		if (age >= 1.05 || !enemies.has(target.model) || target.health.Health <= 0 || !target.part.Parent ||
			player.Character !== root.Parent || !canTurn(lord, root) || player.GetAttribute("Capturing")) {
			clearAim();
			return;
		}
		if (age >= release) {
			// The target is remembered a little longer; the body is the player's again.
			steer(undefined);
			return;
		}
		// Only the spear samples live facing at its contacts. Never redirect a released fan.
		if (age < hold) face(root, weapon === "spear" ? spearFacing(dir, target.part.Position.sub(root.Position)) : dir);
		else turnTo(root, flatDir(target.part.Position.sub(root.Position)) ?? dir, TRACK_RATE, dt);
	});
	return { dir, target: weapon === "spear" ? target.model : undefined };
}

/** The fan ultimate: keeps the lord, and so the beam, on an enemy while he walks. With nobody to aim at he faces where he walks. */
export function assistBeam(root: BasePart, enemies: Set<Model>) {
	let target = focus;
	clearAim();
	const lord = player.Character?.FindFirstChildOfClass("Humanoid");
	if (!lord || !canTurn(lord, root)) return;
	const began = os.clock();
	let nextPick = 0;
	turn = run.PreSimulation.Connect((dt) => {
		const age = os.clock() - began;
		if (age >= BEAM_LOCK || player.Character !== root.Parent || !canTurn(lord, root)
			|| player.GetAttribute("Capturing") || player.GetAttribute("FieldStunned")) {
			clearAim();
			return;
		}
		if (age >= nextPick || !target || target.health.Health <= 0 || !target.part.Parent) {
			nextPick = age + 0.12;
			const found = pick("fan", lord, root, BEAM_START + BEAM_LENGTH, enemies, target);
			if (found && found.model !== focus?.model) markTarget(found.part, BEAM_LOCK - age);
			target = focus = found;
			steer(found ? lord : undefined);
		}
		const aim = target && flatDir(target.part.Position.sub(root.Position));
		if (aim) turnTo(root, aim, BEAM_RATE, dt);
	});
}
