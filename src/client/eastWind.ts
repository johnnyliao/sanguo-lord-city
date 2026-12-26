// 東風電風扇, the fan skin of 諸葛亮. Uploaded meshes and texture only: nothing is generated at run time.
// Ids come from importing art-src/east-wind/EastWind.glb in Studio. While one is missing the normal fan is shown.
import { skinReady } from "./skinPreview";
const MESHES = {
	body: { name: "EastWindBody", id: "71748877012410", size: new Vector3(1.96157, 3.695785, 0.803), centre: new Vector3(0, -0.867108, -0.1515) },
	rotor: { name: "EastWindRotor", id: "109728762171555", size: new Vector3(1.592401, 1.528688, 0.15184), centre: new Vector3(-0.018838, 0.072656, 0.01184) },
};
/** Top of the fan head above the hub. */
const HEAD = 0.980785;
const SPIN = math.pi * 2; // radians per second

const run = game.GetService("RunService");
const world = game.GetService("Workspace");
const assets = game.GetService("AssetService");
let templates: { body: MeshPart; rotor: MeshPart } | undefined;

function build(mesh: { name: string; id: string; size: Vector3 }): MeshPart {
	const part = assets.CreateMeshPartAsync(Content.fromUri("rbxassetid://" + mesh.id));
	part.Name = mesh.name;
	part.Size = mesh.size;
	part.Color = new Color3(1, 1, 1);
	part.DoubleSided = true; // The guard, blades and trim are single sheets.
	const surface = game.GetService("ReplicatedStorage").FindFirstChild("TS")?.FindFirstChild("EastWindSurface");
	assert(surface, "EastWindSurface is missing");
	surface.Clone().Parent = part;
	return part;
}

let pending = false;
if (MESHES.body.id !== "" && MESHES.rotor.id !== "") {
	task.spawn(() => {
		for (let attempt = 1; attempt <= 3; attempt++) {
			const [ok, result] = pcall(() => ({ body: build(MESHES.body), rotor: build(MESHES.rotor) }));
			if (ok) {
				templates = result as { body: MeshPart; rotor: MeshPart };
				skinReady.Fire("fan");
				if (pending) world.SetAttribute("FanLook", "eastwind");
				pending = false;
				return;
			}
			if (attempt === 3) warn("[東風電風扇] 網格載入失敗: " + tostring(result));
			else task.wait(3);
		}
	});
}

/** Studio override: Workspace attribute FanLook = "eastwind" (F4 with a fan or F7 in Play). */
export function eastWindOn(): boolean {
	return run.IsStudio() && world.GetAttribute("FanLook") === "eastwind";
}

export function toggleEastWind(): void {
	if (!run.IsStudio()) return;
	if (!templates) {
		pending = !pending;
		return;
	}
	world.SetAttribute("FanLook", eastWindOn() ? undefined : "eastwind");
}

export interface EastWind {
	parts: MeshPart[];
	tip: Vector3;
	/** Starts the blades. Call once the parts are welded; stops when the rotor is destroyed. */
	spin: () => void;
}

/** A fresh copy placed about a weapon origin that is gripped at `gripY`; undefined until the meshes have loaded. */
export function eastWindFan(gripY: number): EastWind | undefined {
	if (templates === undefined) return undefined;
	const hub = new CFrame(0, gripY + 1.65, 0.09).mul(CFrame.Angles(0, math.pi, 0));
	// Studio's importer turns meshes half a turn about Y: turn them back.
	const back = CFrame.Angles(0, math.pi, 0);
	const body = templates.body.Clone();
	const rotor = templates.rotor.Clone();
	body.CFrame = hub.mul(new CFrame(MESHES.body.centre)).mul(back);
	const blade = new CFrame(MESHES.rotor.centre).mul(back);
	rotor.CFrame = hub.mul(blade);
	return {
		parts: [body, rotor],
		tip: hub.mul(new Vector3(0, HEAD, 0)),
		spin: () => {
			const weld = rotor.FindFirstChildOfClass("Weld");
			if (weld === undefined) return;
			const link = run.PreRender.Connect(() => {
				weld.C0 = hub.mul(CFrame.Angles(0, 0, -((os.clock() * SPIN) % (math.pi * 2)))).mul(blade);
			});
			rotor.Destroying.Once(() => link.Disconnect());
		},
	};
}
