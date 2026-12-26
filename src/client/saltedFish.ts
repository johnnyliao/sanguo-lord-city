// 尚方鹹魚劍. The body is one uploaded mesh; the mouth is five more (saltedFishMouth.ts).
import { animateMouth } from "./saltedFishMouth";
import { IMPORT_TURN, skinPart } from "./weaponSkinParts";
const studio = game.GetService("RunService").IsStudio();
const world = game.GetService("Workspace");
// Bounds centre of the body about the weapon origin, with the painted handle on the original sword grip.
const centre = new CFrame(0.410811, 0.114015, 0);

export function saltedFishSword(skin?: boolean): MeshPart | undefined {
	if (!(skin ?? (studio && world.GetAttribute("SwordLook") === "saltedFish"))) return;
	const part = skinPart("SaltedFish");
	if (part) part.CFrame = centre.mul(IMPORT_TURN);
	return part;
}

export function startFishMouth(avatar: Model, fish: MeshPart): void {
	animateMouth(avatar, fish);
}

export function toggleFishSword() {
	if (!studio) return;
	world.SetAttribute("SwordLook", world.GetAttribute("SwordLook") === "saltedFish" ? undefined : "saltedFish");
}
