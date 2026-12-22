import { ATTACKS, BODY_RADIUS, FAN_OFFSET, MELEE_HEIGHT, SPEAR_CONTACT, fanAim, flatDir, spearFacing } from "shared/fieldCombat";
import type { LordWeapon } from "shared/net";

const world = game.GetService("Workspace");
const player = game.GetService("Players").LocalPlayer;
const run = game.GetService("RunService");
const sight = new RaycastParams();
sight.RespectCanCollide = true;
sight.FilterType = Enum.RaycastFilterType.Exclude;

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
	draw?.Disconnect();
	draw = undefined;
	focus = undefined;
	marker.Enabled = false;
}

function canTurn(h: Humanoid, root: BasePart) {
	return h.Health > 0 && h.RootPart === root && !root.Anchored && !h.Sit && !h.PlatformStand && h.AutoRotate;
}

/** Called once per accepted local swing, never on idle camera movement. */
export function assistAttack(weapon: LordWeapon, root: BasePart, facing: Vector3, enemies: Set<Model>): { dir: Vector3; target?: Model } {
	const previous = focus;
	clearAim();
	const lord = player.Character?.FindFirstChildOfClass("Humanoid");
	if (!lord || !canTurn(lord, root)) return { dir: facing };
	const now = os.clock();
	const range = ATTACKS[weapon].range + BODY_RADIUS + (weapon === "fan" ? FAN_OFFSET : 0);
	const camera = world.CurrentCamera;
	const view = camera && flatDir(camera.CFrame.LookVector);
	const origin = root.Position;
	sight.CollisionGroup = root.CollisionGroup;
	sight.FilterDescendantsInstances = [root.Parent as Model];
	let best: Focus | undefined;
	let high = -math.huge;
	for (const model of enemies) {
		const part = model.PrimaryPart;
		if (!part || !part.IsDescendantOf(world)) continue;
		const delta = part.Position.sub(origin);
		const flat = new Vector3(delta.X, 0, delta.Z);
		const dist = flat.Magnitude;
		if (dist < 0.1 || dist > range || math.abs(delta.Y) > MELEE_HEIGHT) continue;
		const owner = model.GetAttribute("TutorialOwner") ?? model.GetAttribute("RaidOwner");
		if (owner !== undefined && owner !== player.UserId) continue;
		const health = model.FindFirstChildOfClass("Humanoid");
		if (!health || health.Health <= 0) continue;
		const forward = facing.Dot(flat.Unit);
		const screen = view?.Dot(flat.Unit) ?? forward;
		const same = previous?.model === model && previous.lord === lord && previous.weapon === weapon && now < previous.expires;
		// Rescue close flanks. At long range require a clear forward or camera cue.
		if (dist > 9 && forward < 0.2 && screen < 0.55 && !(same && screen > 0)) continue;
		const score = forward * 0.48 + screen * 0.32 - dist / range + (same ? 0.38 : 0);
		if (score <= high) continue;
		const wall = world.Raycast(origin, delta, sight);
		if (wall && !wall.Instance.IsDescendantOf(model)) continue;
		high = score;
		best = { model, part, health, lord, weapon, expires: now + 1.05 };
	}
	if (!best) return { dir: facing };
	const target = best;
	const delta = target.part.Position.sub(origin);
	// Allow for interpolation of server-owned NPCs and the trip back to the server.
	const delay = weapon === "fan" ? math.clamp(0.09 + player.GetNetworkPing(), 0.09, 0.2) : 0;
	const dir = (weapon === "fan" ? fanAim(delta, target.part.AssemblyLinearVelocity, delay) : flatDir(delta)) ?? facing;
	focus = target;
	draw = run.RenderStepped.Connect(() => {
		const cam = world.CurrentCamera;
		const age = os.clock() - now;
		if (!cam || age >= ATTACKS[weapon].cooldown + 0.08) {
			marker.Enabled = false;
			draw?.Disconnect();
			draw = undefined;
			return;
		}
		const [pixel, visible] = cam.WorldToViewportPoint(target.part.Position);
		marker.Enabled = visible;
		if (!visible) return;
		const scale = cam.ViewportSize.Y / (2 * math.tan(math.rad(cam.FieldOfView * 0.5)) * pixel.Z);
		const settle = math.max(0, 1 - age / 0.14);
		reticle.Position = UDim2.fromOffset(pixel.X, pixel.Y);
		reticle.Size = UDim2.fromOffset(math.clamp(scale * 3.5 + 18, 44, 165) + 20 * settle * settle, 18);
	});
	const hold = weapon === "spear" ? SPEAR_CONTACT + 0.09 : 0.115;
	const face = (aim: Vector3) => { root.CFrame = CFrame.lookAt(root.Position, root.Position.add(aim)); };
	face(dir);
	turn = run.PreSimulation.Connect(() => {
		const age = os.clock() - now;
		if (age >= 1.05 || !enemies.has(target.model) || target.health.Health <= 0 || !target.part.Parent ||
			player.Character !== root.Parent || !canTurn(lord, root) || player.GetAttribute("Capturing")) {
			clearAim();
			return;
		}
		if (age >= hold) return;
		// Only the spear samples live facing twice. Never redirect a released fan.
		face(weapon === "spear" ? spearFacing(dir, target.part.Position.sub(root.Position)) : dir);
	});
	return { dir, target: weapon === "spear" ? target.model : undefined };
}
