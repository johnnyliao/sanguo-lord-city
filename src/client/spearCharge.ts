// Who is holding the charge of the spear right now. The own lord answers at once; other lords follow the
// attribute the server keeps on their player, so that a lost effect packet never leaves one of them frozen in the pose.
import { SPEAR_CHARGE_ATTR } from "shared/spearCombo";
import { startUltimateCharge, stopUltimateCharge } from "./combatSfx";

const Players = game.GetService("Players");
let charging = false;

/** `ready`: seconds until the charge is full, when the sound says so. */
export function setOwnCharge(on: boolean, ready = 1, sword = false): void {
	if (on === charging) return;
	charging = on;
	if (on) startUltimateCharge(ready, sword);
	else stopUltimateCharge();
}

/** `age`: seconds since the pose began; the attribute of another player may come a little after the effect. */
export function chargeHeld(model: Model, age: number): boolean {
	const player = Players.GetPlayerFromCharacter(model);
	if (player === Players.LocalPlayer) return charging;
	return age < 0.5 || player?.GetAttribute(SPEAR_CHARGE_ATTR) === true;
}
