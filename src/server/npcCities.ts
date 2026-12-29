import { SKILLS } from "shared/generalSkills";
import { RAW_CHARACTERS } from "shared/combat/data";
import type { OwnedGeneral } from "shared/city";
import { PLOT_COUNT } from "shared/mapLayout";

const names = ["松泉","竹安","石雲","風嶺","青河","白羽","林岳","雨禾","程星","江帆","柳川","葉秋"];
export interface NpcCity {
	id: number;
	plot: number;
	tier: number;
	name: string;
	troops: OwnedGeneral[];
}
export const cities = new Map<number, NpcCity>();
const http = game.GetService("HttpService");
export function troop(plot: number, slot: number, tier: number): OwnedGeneral {
	const uid = http.GenerateGUID(false);
	const charId = RAW_CHARACTERS[(plot + slot * 4) % RAW_CHARACTERS.size()].id;
	return { uid, instanceId: uid, charId, skill: SKILLS[slot % SKILLS.size()].id, mutationId: tier === 3 && slot === 0 ? "silver" : "normal",
		bound: false, isStarter: false, gotAt: os.time() };
}

export function createCity(plot: number, tier: number): NpcCity {
	const id = -1000000 - plot;
	const troops = new Array<OwnedGeneral>();
	for (let i = 0; i < tier; i++) troops.push(troop(plot, i, tier));
	const name = `NPC・${["弱","中","強"][tier-1]}・${names[plot-1]}太守`;
	const city = { id, plot, tier, name, troops };
	cities.set(id, city);
	return city;
}

// Keep existing strong cities when the population crosses four.
export function desiredCities(free: number[]): Map<number, number> {
	const result = new Map<number, number>();
	const crowded = PLOT_COUNT - free.size() >= 4;
	const strong = math.min(3, free.size());
	for (const i of free) {
		if (result.size() < strong && cities.get(-1000000 - i)?.tier === 3) result.set(i, 3);
	}
	for (let i = free.size() - 1; i >= 0 && result.size() < strong; i--) result.set(free[i], 3);
	if (!crowded) {
		// A neighbour joining must not reset the entire ring or cancel unrelated raids.
		for (const i of free) if (!result.has(i)) result.set(i, 1 + i % 2);
	}
	return result;
}
