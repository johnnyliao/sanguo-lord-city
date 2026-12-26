import { skinPreview, skinReady } from "./skinPreview";
// The mouth shares the GLB geometry but deforms independently.
import { animateMouth, prepareMouth, type MouthData } from "./saltedFishMouth";
const offset = new Vector3(-1 / 185, 452 / 185, 0);
const studio = game.GetService("RunService").IsStudio();
const world = game.GetService("Workspace");
let template: MeshPart | undefined;

function buildPreview(): MeshPart {
	const data = script.Parent!.WaitForChild("SaltedFishPreview") as StringValue;
	const source = game.GetService("HttpService").JSONDecode(data.Value) as { mesh: string; pixels: string; mouth: MouthData };
	prepareMouth(source.mouth);
	const { part, center } = skinPreview(source, 320, "SaltedFish");
	// Original six-sided lip reached row 62 - 21*sin(60°). Keep the same
	// handle transform even though the moving lip now has its own bounds.
	const oldCenterRow = (965 + 62 - 21 * math.sin(math.rad(60))) / 2;
	part.CFrame = new CFrame(center.X, (804 - oldCenterRow) / 185 - 1.5, 0);
	return part;
}

export function saltedFishSword(skin?: boolean): MeshPart | undefined {
	if (!(skin ?? (studio && world.GetAttribute("SwordLook") === "saltedFish"))) return;
	if (!template && !loading) task.defer(loadSkin);
	return template?.Clone();
}

export function startFishMouth(avatar: Model, fish: MeshPart): void {
	task.spawn(() => animateMouth(avatar, fish, offset));
}

let loading = false;
function loadSkin() {
	if (loading || template) return;
	loading = true;
	const [ok, result] = pcall(buildPreview);
	loading = false;
	if (!ok) {
		warn("[SaltedFish] " + tostring(result));
		return;
	}
	template = result;
	skinReady.Fire("sword");
}

export function toggleFishSword() {
	if (!studio || loading) return;
	loadSkin();
	if (!template) return;
	world.SetAttribute("SwordLook", world.GetAttribute("SwordLook") === "saltedFish" ? undefined : "saltedFish");
}
