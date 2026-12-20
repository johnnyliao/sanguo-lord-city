import type { Build } from "./mutationLooks";
import { demonPulse } from "./demonPulse";
import { FIRE4, flameSize, flipbook } from "./infernoPreviewFx";

const eye = "rbxassetid://94717367928553";
const soft = "rbxassetid://81149831794444";
const rgb = (r: number, g: number, b: number) => Color3.fromRGB(r, g, b);
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** One carved dragon facing out along each shoulder. */
export function equipDemonDragon(b: Build, torso: BasePart, center: CFrame, width: number, side: number): void {
	const set = game.GetService("ReplicatedStorage").FindFirstChild("LookMeshes")?.FindFirstChild("inferno_set");
	const source = set?.FindFirstChild(side < 0 ? "pauldron_L" : "pauldron_R");
	if (!source?.IsA("MeshPart")) return;
	const dragon = source.Clone();
	dragon.ClearAllChildren();
	dragon.Name = side < 0 ? "DemonDragonLeft" : "DemonDragonRight";
	dragon.TextureID = "";
	dragon.Material = Enum.Material.Metal;
	dragon.Color = rgb(68, 36, 116);
	dragon.Anchored = false;
	dragon.Massless = true;
	dragon.CanCollide = false;
	dragon.CanTouch = false;
	dragon.CanQuery = false;
	dragon.CastShadow = false;
	// Stretch along the muzzle while keeping the back seated on the shoulder.
	const base = source.Size.mul(width / source.Size.X);
	const extension = base.Z * 0.22;
	dragon.Size = base.add(v(0, 0, extension));
	const cf = CFrame.lookAt(center.Position, center.Position.add(torso.CFrame.RightVector.mul(side)), torso.CFrame.UpVector)
		.mul(new CFrame(0, 0, -extension / 2));
	dragon.CFrame = cf;
	const weld = new Instance("WeldConstraint");
	weld.Part0 = torso;
	weld.Part1 = dragon;
	weld.Parent = dragon;
	dragon.Parent = b.folder;

	const eyes: ImageLabel[] = [];
	const violet = rgb(186, 78, 255);
	const flash = rgb(255, 215, 255);
	for (const s of [-1, 1]) {
		// Eye centre measured at (+/-0.155, 0.036, -0.266), advanced just past the spherical eye.
		const pos = cf.PointToWorldSpace(v(s * 0.17, 0.036, -0.283).mul(dragon.Size));
		const normal = cf.VectorToWorldSpace(v(s * 0.83, 0.04, -base.Z / dragon.Size.Z));
		const face = CFrame.lookAt(pos, pos.add(normal));
		const [, , labels] = b.imagePart("DragonEye", v(width * 0.671, width * 0.484, 0.01), face, dragon, [[Enum.NormalId.Front, soft]], 3.2, rgb(9, 2, 20));
		const layer = (w: number, h: number, angle: number, dy: number, tint: Color3, z: number) => {
			const img = new Instance("ImageLabel");
			img.AnchorPoint = new Vector2(0.5, 0.5);
			img.Position = UDim2.fromScale(0.5, 0.5 + dy);
			img.Size = UDim2.fromScale(w, h);
			img.BackgroundTransparency = 1;
			img.Rotation = angle * s;
			img.Image = eye;
			img.ImageColor3 = tint;
			img.ZIndex = z;
			img.Parent = labels[0];
			return img;
		};
		layer(0.94, 1.38, 22, 0, rgb(16, 2, 26), 2);
		layer(0.79, 1.01, 21, 0, rgb(126, 17, 255), 3);
		eyes.push(layer(0.74, 0.83, 21, 0, violet, 4));
		layer(0.87, 0.51, 27, -0.095, rgb(18, 3, 33), 5);
	}

	const mouthOffset = source.GetAttribute("MouthOffset");
	const offset = typeIs(mouthOffset, "Vector3") ? mouthOffset : v(0, -0.08, -0.48);
	const mouth = cf.PointToWorldSpace(offset.sub(v(0, 0.136, 0)).mul(dragon.Size));
	const direction = cf.LookVector;
	const fire = b.emitter(b.att(dragon, mouth, direction), "DragonBreath", 6, (e) => {
		e.Texture = FIRE4;
		flipbook(e, Enum.ParticleFlipbookLayout.Grid4x4);
		e.Color = new ColorSequence(rgb(163, 66, 255), rgb(12, 1, 26));
		e.Brightness = 1.5;
		e.LightEmission = 0.07;
		e.Size = flameSize(width * 0.32, width * 0.85);
		e.Lifetime = new NumberRange(0.52, 0.72);
		e.EmissionDirection = Enum.NormalId.Right;
		e.Speed = new NumberRange(width * 1.45, width * 2.04);
		e.Acceleration = v(0, width * 1.8, 0);
		e.SpreadAngle = new Vector2(8, 8);
		e.LockedToPart = true;
	});
	b.anim.push((t) => {
		const { surge } = demonPulse(t);
		const tint = violet.Lerp(flash, surge);
		for (const iris of eyes) {
			iris.ImageColor3 = tint;
			iris.ImageTransparency = 0.08 * (1 - surge);
		}
		fire.Brightness = 1.5 + surge * 1.3;
	});
}
