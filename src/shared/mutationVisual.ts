// Display scale and rim spread are independent of income and upgrade rules.
const tiers = new Map<string, [number, number]>([
	["silver", [1.12, 2]],
	["gold", [1.24, 3]],
	["thunder", [1.36, 4]],
	["demon", [1.60, 6]],
]);

export function scaleDisplay(model: Model, id: string, animated = false): void {
	const scale = tiers.get(id)?.[0];
	if (scale === undefined) return;
	// Automatic avatar sizing reapplies the factor to welded accessories on spawn.
	const humanoid = model.FindFirstChildOfClass("Humanoid");
	// Animated R15 rigs need automatic scaling for shoulder and hip retargeting.
	if (humanoid && !animated) humanoid.AutomaticScalingEnabled = false;
	model.ScaleTo(scale);
}

export function rimSpread(id: string): number {
	return tiers.get(id)?.[1] ?? 0;
}
