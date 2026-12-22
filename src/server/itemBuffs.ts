// Timed effects of the shop items: 神行符 (walk speed) and 守護藥水 (half damage, read by enemies.ts through GuardUntil).
import { GUARD, SWIFT } from "shared/armory";
import { RUN_SPEED } from "shared/mapLayout";
import { isHolding } from "./profile";
import { removeCompanionSpeed } from "./stealService";

const Workspace = game.GetService("Workspace");
const SPEED = RUN_SPEED * SWIFT.speed;

function attach(root: BasePart, name: string, x: number, y: number, z: number, fx: Folder): Attachment {
	const a = new Instance("Attachment");
	a.Name = name;
	a.Position = new Vector3(x, y, z);
	a.Parent = root;
	fx.Destroying.Once(() => a.Destroy());
	return a;
}

function motes(parent: Instance, color: Color3, rate: number): void {
	const e = new Instance("ParticleEmitter");
	e.Texture = "rbxasset://textures/particles/sparkles_main.dds";
	e.Color = new ColorSequence(color);
	e.LightEmission = 1;
	e.Rate = rate;
	e.Lifetime = new NumberRange(0.4, 0.8);
	e.Speed = new NumberRange(1, 3);
	e.SpreadAngle = new Vector2(180, 180);
	e.Size = new NumberSequence(0.35, 0);
	e.Parent = parent;
}

/** Wind ribbons behind both feet and at the shoulders. */
function swiftFx(root: BasePart, fx: Folder): void {
	const jade = Color3.fromHex("7DFFD0");
	for (const [x, y] of [[-0.7, -2.3], [0.7, -2.3], [-1.3, 0.6], [1.3, 0.6]]) {
		const trail = new Instance("Trail");
		trail.Attachment0 = attach(root, "SwiftLow", x, y, 0.5, fx);
		trail.Attachment1 = attach(root, "SwiftHigh", x, y + 1.1, 0.5, fx);
		trail.Color = new ColorSequence(Color3.fromHex("7DFFD0"), Color3.fromHex("12C98F"));
		trail.LightEmission = 0.35;
		trail.Lifetime = 0.7;
		trail.FaceCamera = true;
		trail.Transparency = new NumberSequence(0.05, 1);
		trail.WidthScale = new NumberSequence(1, 0);
		trail.Parent = fx;
	}
	motes(attach(root, "SwiftMotes", 0, -2, 0.4, fx), jade, 14);
}

/** A see-through golden shell around the lord. */
function guardFx(root: BasePart, fx: Folder): void {
	const shell = new Instance("Part");
	shell.Name = "GuardShell";
	shell.Shape = Enum.PartType.Ball;
	shell.Size = new Vector3(7.5, 7.5, 7.5);
	shell.Material = Enum.Material.ForceField;
	shell.Color = Color3.fromHex("FFD36B");
	shell.Transparency = 0.1;
	shell.CanCollide = shell.CanQuery = shell.CanTouch = shell.CastShadow = false;
	shell.Massless = true;
	shell.CFrame = root.CFrame;
	const weld = new Instance("WeldConstraint");
	weld.Part0 = root;
	weld.Part1 = shell;
	weld.Parent = shell;
	shell.Parent = fx;
	motes(attach(root, "GuardMotes", 0, 0, 0, fx), Color3.fromHex("FFE9A8"), 10);
}

/** Starts a buff. It ends on time, on death or respawn, and 神行符 also ends as soon as the player carries a general. */
export function startBuff(player: Player, hum: Humanoid, root: BasePart, kind: "swift" | "guard"): void {
	const character = hum.Parent;
	const seconds = kind === "swift" ? SWIFT.seconds : GUARD.seconds;
	const attribute = kind === "swift" ? "SwiftUntil" : "GuardUntil";
	const ends = Workspace.GetServerTimeNow() + seconds;
	const fx = new Instance("Folder");
	fx.Name = "ItemBuff_" + kind;
	fx.Parent = character;
	if (kind === "swift") {
		hum.WalkSpeed += SPEED;
		swiftFx(root, fx);
	} else guardFx(root, fx);
	player.SetAttribute(attribute, ends);
	task.spawn(() => {
		while (Workspace.GetServerTimeNow() < ends && player.Parent && player.Character === character && hum.Health > 0
			&& !(kind === "swift" && isHolding(player.UserId))) task.wait(0.1);
		if (kind === "swift") removeCompanionSpeed(player, hum, SPEED);
		player.SetAttribute(attribute, undefined);
		fx.Destroy();
	});
}
