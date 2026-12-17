// Faction (country) colour, shared by the server (city flags and gate signs) and the client (tutorial cards).
import { COUNTRY_INFO } from "shared/combat/data";
import type { Country } from "shared/profileTypes";

/** The country's colour as Color3 (COUNTRY_INFO keeps it as 0xRRGGBB). */
export function factionColor(c: Country): Color3 {
	const n = COUNTRY_INFO[c].color;
	return Color3.fromRGB(math.floor(n / 65536) % 256, math.floor(n / 256) % 256, n % 256);
}
