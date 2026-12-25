// Server: what the stands (displayService.ts), the gates (gateService.ts) and the garrison (garrisonService.ts) share about
// sieges. No logic of its own, so nothing here imports those services.
import { STEAL_HOLD_SECONDS } from "shared/city";
import { CHALLENGE_HOLD, type Siege } from "shared/defenseRules";
import { cities } from "./npcCities";

/** Owner id -> phase of the siege on that city. Its gate stays open meanwhile. */
export const sieges = new Map<number, Siege["kind"]>();
/** Uids of generals that left their stand to fight: the stand stays empty. */
export const offStand = new Set<string>();

/** Name of the arrow tower's model in the plot (towerService.ts). */
export const TOWER_MODEL = "ArrowTower";

/** Cities whose garrison must be beaten first: every player's and the strong NPC ones. Weak and middle ones stay practice targets. */
export function guarded(ownerId: number): boolean {
	const npc = cities.get(ownerId);
	// 0 is the demo stand. Simulated players in Studio have negative ids.
	return npc ? npc.tier === 3 : ownerId !== 0;
}

/** The siege is on and no general is taken yet: the gate cannot be locked and the generals of the city stay where they are. */
export function embattled(ownerId: number): boolean {
	const phase = sieges.get(ownerId);
	return phase === "fight" || phase === "clear";
}

/** Wording and state of the prompt on a general of this city. */
export function dressPrompt(prompt: ProximityPrompt, ownerId: number): void {
	const phase = sieges.get(ownerId);
	const challenge = guarded(ownerId) && phase === undefined;
	prompt.ActionText = challenge ? "挑戰" : "綁走";
	prompt.HoldDuration = challenge ? CHALLENGE_HOLD : STEAL_HOLD_SECONDS;
	prompt.Enabled = phase === undefined || phase === "clear";
}
