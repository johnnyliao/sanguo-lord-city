// 東風電風扇, the fan skin of 諸葛亮. Uploaded meshes and texture only, made from art-src/east-wind/EastWind.glb.
import { IMPORT_TURN, skinPart } from "./weaponSkinParts";
const BODY = new Vector3(0, -0.867108, -0.1515);
const ROTOR = new Vector3(-0.018838, 0.072656, 0.01184);
/** Top of the fan head above the hub. */
const HEAD = 0.980785;
const SPIN = math.pi * 2; // radians per second

const run = game.GetService("RunService");
const world = game.GetService("Workspace");

/** Studio override: Workspace attribute FanLook = "eastwind" (F4 with a fan or F7 in Play). */
export function eastWindOn(): boolean {
	return run.IsStudio() && world.GetAttribute("FanLook") === "eastwind";
}

export function toggleEastWind(): void {
	if (!run.IsStudio()) return;
	world.SetAttribute("FanLook", eastWindOn() ? undefined : "eastwind");
}

export interface EastWind {
	parts: MeshPart[];
	tip: Vector3;
	/** Starts the blades. Call once the parts are welded; stops when the rotor is destroyed. */
	spin: () => void;
}

/** A fresh copy placed about a weapon origin that is gripped at `gripY`; undefined when the place file lacks the meshes. */
export function eastWindFan(gripY: number): EastWind | undefined {
	const body = skinPart("EastWindBody");
	const rotor = skinPart("EastWindRotor");
	if (!body || !rotor) return undefined;
	const hub = new CFrame(0, gripY + 1.65, 0.09).mul(CFrame.Angles(0, math.pi, 0));
	body.CFrame = hub.mul(new CFrame(BODY)).mul(IMPORT_TURN);
	const blade = new CFrame(ROTOR).mul(IMPORT_TURN);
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
