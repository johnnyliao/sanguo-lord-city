// Wires the generals' swing (companions: Companion_<userId>, city garrisons: Garrison_<plot>_<n>) and the BuddySwing remote.
import { getFieldRemotes } from "shared/fieldNet";
import { showSwordFan } from "./swordFan";
import { playCompanionSwing, watchCompanion } from "./companionSwing";

const world = game.GetService("Workspace");

function added(child: Instance): void {
	if (child.IsA("Model") && (child.Name.sub(1, 10) === "Companion_" || child.Name.sub(1, 9) === "Garrison_")) watchCompanion(child);
}

world.ChildAdded.Connect(added);
for (const child of world.GetChildren()) added(child);

getFieldRemotes().BuddySwing.OnClientEvent.Connect((model: Model | undefined, origin?: CFrame, contact?: number, fierce?: boolean) => {
	if (!typeIs(model, "Instance")) return;
	if (fierce) return playCompanionSwing(model, true);
	playCompanionSwing(model);
	if (origin) showSwordFan(model, origin, contact);
});
