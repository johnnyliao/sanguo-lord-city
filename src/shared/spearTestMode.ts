// [TEST ONLY test/spear-3way-compare] Three spear basic-attack sets in one build, switched per player by the SpearTestMode attribute.
// "main": origin/main d54207e 飛龍五式 (spearCombo.ts SPEAR_STROKES, spearClipPose.ts + spearV8.ts).
// "pr42": PR #42 (50f58ea) and "v6": Flying Dragon V6 (382f3ba) share the classic 30 fps stroke table below (identical in both commits).
import { SPEAR_CHAIN_GRACE, SPEAR_FINISHER, SPEAR_STROKES, type SpearStroke } from "shared/spearCombo";

export type SpearTestMode = "main" | "pr42" | "v6";
export const SPEAR_TEST_MODES: SpearTestMode[] = ["main", "pr42", "v6"];
export const SPEAR_TEST_ATTR = "SpearTestMode";
export const SPEAR_TEST_REMOTE = "SetSpearTestMode";
export const SPEAR_TEST_LABELS: Record<SpearTestMode, string> = {
	main: "槍：飛龍Main",
	pr42: "槍：PR#42",
	v6: "槍：V6",
};

export function isSpearTestMode(value: unknown): value is SpearTestMode {
	return value === "main" || value === "pr42" || value === "v6";
}

export function parseSpearTestMode(value: unknown): SpearTestMode {
	return isSpearTestMode(value) ? value : "main";
}

export function nextSpearTestMode(mode: SpearTestMode): SpearTestMode {
	return SPEAR_TEST_MODES[(SPEAR_TEST_MODES.indexOf(mode) + 1) % SPEAR_TEST_MODES.size()];
}

/** The mode a player fights with; unset means the current main version. */
export function spearTestModeOf(player: Player | undefined): SpearTestMode {
	return parseSpearTestMode(player?.GetAttribute(SPEAR_TEST_ATTR));
}

const cut = (id: string, start: number, contact: number, ready: number, arcDeg = 170, range = 11.5, share = 0.8, knockback = 18): SpearStroke =>
	({ id, startFrame: start, shape: "arc", contacts: [(contact - start) / 30], linger: 0.06, range, width: 0, arcDeg, cooldown: (ready - start) / 30, share, knockback });

/** spearCombo.ts of 50f58ea / 382f3ba, verbatim values. */
export const CLASSIC_SPEAR_STROKES: SpearStroke[] = [
	cut("slash", 0, 6.5, 12), // high-right to low-left diagonal cleave
	cut("flipSweep", 12, 17.5, 23), // left to right horizontal sweep
	cut("lowSweep", 23, 29.0, 35), // right-hip chamber into deep lunge thrust-sweep R->L
	cut("backSweep", 35, 40.5, 46), // low-left rising backhand sweep L->R
	cut("whirl", 46, 57.0, 70, 360, 12.5, 1.5, 56), // 360° overhead whirl finisher: hits all around
];

export function spearStrokesFor(mode: SpearTestMode): SpearStroke[] {
	return mode === "main" ? SPEAR_STROKES : CLASSIC_SPEAR_STROKES;
}

/** spearStep of the mode's table (same grace as spearCombo.ts). */
export function spearStepFor(mode: SpearTestMode, previous: number, gap: number): number {
	const last = spearStrokesFor(mode)[previous - 1];
	return last === undefined || gap > last.cooldown + SPEAR_CHAIN_GRACE ? 1 : (previous % SPEAR_FINISHER) + 1;
}
