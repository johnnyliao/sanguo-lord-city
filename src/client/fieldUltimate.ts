import { LANCE_SUSTAIN_END } from "shared/thunderLances";
import { lanceSound } from "./armoryFx";
import { carrotDrop } from "./carrotSpear";
import { startLances } from "./thunderLancesFx";
import { heldTier } from "./ultimateTier";

const RunService = game.GetService("RunService");
const Players = game.GetService("Players");
const casts = new Map<Model, () => void>();

/** 究極雷槍連鎖陣. The server tests the same fixed origin and timing, and breaks it off on the same events. */
export function castLances(model: Model, held: Instance | undefined, origin: Vector3, aim: Vector3, own: boolean) {
	casts.get(model)?.();
	const player = Players.GetPlayerFromCharacter(model);
	const stopArray = startLances(origin, aim, own, heldTier(model), carrotDrop(held));
	const hush = own ? lanceSound() : undefined;
	const began = os.clock();
	let conn: RBXScriptConnection | undefined = undefined;
	const finish = () => {
		conn?.Disconnect();
		if (casts.get(model) === interrupt) casts.delete(model);
	};
	const interrupt = () => {
		finish();
		stopArray();
		hush?.();
	};
	conn = RunService.RenderStepped.Connect(() => {
		// The last blow has fallen: nothing left to break off.
		if (os.clock() - began >= LANCE_SUSTAIN_END) return finish();
		const hum = model.FindFirstChildOfClass("Humanoid");
		if (!model.IsDescendantOf(game) || !hum || hum.Health <= 0 || model.FindFirstChild("Weapon") !== held
			|| player?.GetAttribute("Capturing") || player?.GetAttribute("FieldStunned")) interrupt();
	});
	casts.set(model, interrupt);
}
