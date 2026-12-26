// The two looks of 龍焰穿雲槍 (spear_4): same meshes and grip. The owner picked fire (2026-12-25); thunder is kept but hidden (F6 in Studio).
// The ultimate is always the thunder array and does not read this. Studio only: Workspace attribute SpearLook = "fire" | "thunder" in Play.
export type SpearLook = "thunder" | "fire";

const DEFAULT: SpearLook = "fire";
const world = game.GetService("Workspace");
const studio = game.GetService("RunService").IsStudio();

export function spearLook(): SpearLook {
	const picked = studio ? world.GetAttribute("SpearLook") : undefined;
	return picked === "fire" || picked === "thunder" ? picked : DEFAULT;
}

/** Colour of the red spear's StrikeTrail (as makeArm builds it). */
export function strikeColour(look: SpearLook): ColorSequence {
	return new ColorSequence(Color3.fromRGB(255, 250, 220), Color3.fromHex(look === "fire" ? "FF6A14" : "63BCFF"));
}

/** Turns that trail to thunder for `seconds` (the ultimate), then back to the chosen look. */
export function thunderStrike(trail: Trail, seconds: number) {
	if (trail.GetAttribute("CarrotLook")) return;
	const ends = os.clock() + seconds;
	trail.SetAttribute("ThunderUntil", ends);
	trail.Color = strikeColour("thunder");
	task.delay(seconds, () => {
		if (trail.GetAttribute("ThunderUntil") !== ends) return;
		trail.SetAttribute("ThunderUntil", undefined);
		trail.Color = strikeColour(spearLook());
	});
}
