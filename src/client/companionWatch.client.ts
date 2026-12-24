// Wires the generals' swing (companions: Companion_<userId>, city garrisons: Garrison_<plot>_<n>) and the BuddySwing remote.
import { getFieldRemotes } from "shared/fieldNet";
import { playCompanionSwing, watchCompanion } from "./companionSwing";

const world = game.GetService("Workspace");

function added(child: Instance): void {
	if (child.IsA("Model") && (child.Name.sub(1, 10) === "Companion_" || child.Name.sub(1, 9) === "Garrison_")) watchCompanion(child);
}

world.ChildAdded.Connect(added);
for (const child of world.GetChildren()) added(child);

getFieldRemotes().BuddySwing.OnClientEvent.Connect((model: Model | undefined) => {
	if (typeIs(model, "Instance")) playCompanionSwing(model);
});
