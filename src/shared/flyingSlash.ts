// 00GameDevs Energy Blade Flying Slash，授權見 docs/THIRD-PARTY.md。
export const FLIGHT = {
	count: 16, launch: 0.168, spacing: 0.0584, travel: 0.348,
	range: 19, width: 3.6, duration: 1.65, cooldown: 8,
};

export function bladeDistance(age: number) {
	const u = math.clamp(age / FLIGHT.travel, 0, 1);
	return FLIGHT.range * (0.86 * u + 0.14 * (1 - (1 - u) ** 3));
}
