// [TEST ONLY test/spear-3way-compare] Client view of the spear test mode.
// The local player's own choice applies at once (before the server echoes it on the attribute); other players follow their attribute.
import { spearTestModeOf, SPEAR_TEST_ATTR, type SpearTestMode } from "shared/spearTestMode";

const Players = game.GetService("Players");
let localMode: SpearTestMode | undefined;
const listeners: (() => void)[] = [];
const notify = () => {
	for (const run of listeners) run();
};

export function localSpearTestMode(): SpearTestMode {
	return localMode ?? spearTestModeOf(Players.LocalPlayer);
}

export function setLocalSpearTestMode(mode: SpearTestMode): void {
	if (localSpearTestMode() === mode) return;
	localMode = mode;
	notify();
}

/** Mode of the player behind `model` (the local choice for one's own character). */
export function spearModeOfModel(model: Model | undefined): SpearTestMode {
	const player = model !== undefined ? Players.GetPlayerFromCharacter(model) : undefined;
	if (player === undefined || player === Players.LocalPlayer) return localSpearTestMode();
	return spearTestModeOf(player);
}

// Signals are hooked once for the whole client; pose drivers come and go with each weapon.
const hooked = new Set<Player>();
function hook(player: Player): void {
	if (hooked.has(player)) return;
	hooked.add(player);
	player.GetAttributeChangedSignal(SPEAR_TEST_ATTR).Connect(notify);
	player.CharacterAdded.Connect(notify);
}
for (const player of Players.GetPlayers()) hook(player);
Players.PlayerAdded.Connect(hook);
Players.PlayerRemoving.Connect((player) => hooked.delete(player));

export function onSpearTestModeChanged(run: () => void): () => void {
	listeners.push(run);
	return () => {
		const i = listeners.indexOf(run);
		if (i >= 0) listeners.remove(i);
	};
}
