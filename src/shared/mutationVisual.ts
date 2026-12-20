// Display scale and rim spread are independent of income and upgrade rules.
const tiers = new Map<string, [number, number]>([
	["silver", [1.12, 2]],
	["gold", [1.24, 3]],
	["thunder", [1.36, 4]],
	["holy", [1.48, 5]],
	["demon", [1.60, 6]],
]);

export function scaleDisplay(model: Model, id: string): void {
	const scale = tiers.get(id)?.[0];
	if (scale === undefined) return;
	// Automatic avatar sizing reapplies the factor to welded accessories on spawn.
	const humanoid = model.FindFirstChildOfClass("Humanoid");
	if (humanoid) humanoid.AutomaticScalingEnabled = false;
	model.ScaleTo(scale);
}

export function rimSpread(id: string): number {
	return tiers.get(id)?.[1] ?? 0;
}
