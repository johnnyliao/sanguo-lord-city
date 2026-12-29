// The spear head of stroke 5 meets the ground: a little dust, one thin ring of it and a light shake.
import { landingFeedback } from "./combatHaptics";

const Workspace = game.GetService("Workspace");
const Players = game.GetService("Players");

const rayParams = new RaycastParams();
rayParams.FilterType = Enum.RaycastFilterType.Exclude;
rayParams.RespectCanCollide = true;

/** Floor under `at`: straight down, skipping characters. */
function floorUnder(at: Vector3, model: Model, fallbackY: number): Vector3 {
	const skip: Instance[] = [model];
	const from = new Vector3(at.X, math.max(at.Y, fallbackY) + 6, at.Z);
	for (let i = 0; i < 6; i++) {
		rayParams.FilterDescendantsInstances = skip;
		const hit = Workspace.Raycast(from, new Vector3(0, -80, 0), rayParams);
		if (!hit) break;
		const owner = hit.Instance.FindFirstAncestorOfClass("Model");
		if (owner?.FindFirstChildOfClass("Humanoid")) {
			skip.push(owner);
			continue;
		}
		return hit.Position;
	}
	return new Vector3(at.X, fallbackY, at.Z);
}

function spearTip(model: Model): Vector3 | undefined {
	const trail = model.FindFirstChild("Weapon")?.FindFirstChild("StrikeTrail", true);
	const tip = trail?.GetAttribute("Tip");
	const part = trail?.Parent;
	return typeIs(tip, "Vector3") && part?.IsA("BasePart") ? part.CFrame.PointToWorldSpace(tip) : undefined;
}

/** Where the spear head meets the floor. */
function slamPoint(model: Model): Vector3 | undefined {
	const root = model.FindFirstChild("HumanoidRootPart");
	if (!root?.IsA("BasePart")) return undefined;
	const hum = model.FindFirstChildOfClass("Humanoid");
	const feetY = root.Position.Y - root.Size.Y / 2 - (hum?.HipHeight ?? 2);
	const look = new Vector3(root.CFrame.LookVector.X, 0, root.CFrame.LookVector.Z);
	const tip = spearTip(model) ?? root.Position.add(look.Magnitude > 0.01 ? look.Unit.mul(6) : Vector3.zero);
	return floorUnder(tip, model, feetY);
}

const DUST_LIFE = 0.32;
const RING_LIFE = 0.38;
/** The ring starts this far from the landing point and runs out to about 3.5 studs. */
const RING_START = 0.6;
function dustEmitter(life: number): ParticleEmitter {
	const dust = new Instance("ParticleEmitter");
	dust.Rate = 0;
	dust.Texture = "rbxasset://textures/particles/smoke_main.dds";
	dust.Color = new ColorSequence(Color3.fromRGB(206, 172, 124), Color3.fromRGB(172, 138, 96));
	dust.LightEmission = 0;
	dust.LightInfluence = 1;
	dust.Lifetime = new NumberRange(life * 0.65, life);
	dust.Rotation = new NumberRange(0, 360);
	dust.RotSpeed = new NumberRange(-60, 60);
	dust.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.45), new NumberSequenceKeypoint(0.4, 0.6), new NumberSequenceKeypoint(1, 1)]);
	return dust;
}

/**
 * 龍膽 stroke 5: a puff of dust where the spear head lands and one thin ring of it running out along the floor, gone in 0.4 s,
 * with a light shake for the local lord. No flash, cracks, stones or glow: the other weapons' basic attacks have no ground effect.
 */
export function playSpearDust(model: Model): void {
	const at = slamPoint(model);
	if (at === undefined) return;
	const touch = game.GetService("UserInputService").TouchEnabled;
	const debris = game.GetService("Debris");
	const spotAt = (cf: CFrame, dust: ParticleEmitter) => {
		const spot = new Instance("Attachment");
		spot.Name = "SpearDust";
		dust.Parent = spot;
		spot.Parent = Workspace.Terrain;
		spot.WorldCFrame = cf;
		debris.AddItem(spot, RING_LIFE + 0.2);
	};
	const centre = at.add(new Vector3(0, 0.15, 0));

	const puff = dustEmitter(DUST_LIFE);
	puff.Speed = new NumberRange(5, 9);
	puff.Drag = 7;
	// Nearly flat along the floor, all the way round.
	puff.EmissionDirection = Enum.NormalId.Top;
	puff.SpreadAngle = new Vector2(82, 82);
	puff.Size = new NumberSequence([new NumberSequenceKeypoint(0, 0.45), new NumberSequenceKeypoint(1, 1.6)]);
	spotAt(new CFrame(centre), puff);
	puff.Emit(touch ? 7 : 12);

	// One particle in each direction, all at the same speed: they stay on a circle.
	const count = touch ? 10 : 16;
	for (let i = 0; i < count; i++) {
		const dust = dustEmitter(RING_LIFE);
		dust.Lifetime = new NumberRange(RING_LIFE);
		dust.Speed = new NumberRange(16);
		dust.Drag = 6;
		dust.EmissionDirection = Enum.NormalId.Front;
		dust.SpreadAngle = Vector2.zero;
		dust.Size = new NumberSequence([new NumberSequenceKeypoint(0, 0.35), new NumberSequenceKeypoint(1, 1.15)]);
		spotAt(new CFrame(centre).mul(CFrame.Angles(0, (i / count) * math.pi * 2, 0)).mul(new CFrame(0, 0, -RING_START)), dust);
		dust.Emit(1);
	}
	if (model === Players.LocalPlayer.Character) landingFeedback();
}
