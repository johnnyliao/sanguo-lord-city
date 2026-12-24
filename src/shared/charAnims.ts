import { weaponTypeOf } from "./loadout";
// Per-character AI-generated animations, published asset ids. Shared: the server plays the generals' idle clips too.
export interface CharAnims { idle?: string; run?: string; attack?: string; special?: string }
export const CHAR_ANIMS: Record<string, CharAnims | undefined> = {
	zhangliao: { idle: "rbxassetid://140526805552945", run: "rbxassetid://104333416659621", attack: "rbxassetid://77856701004123", special: "rbxassetid://84408728492665" },
	caocao: { idle: "rbxassetid://105817819913966", run: "rbxassetid://95464768606214", attack: "rbxassetid://77539385585321", special: "rbxassetid://92595743732508" },
	simayi: { idle: "rbxassetid://121991521487345", run: "rbxassetid://94733126908767", attack: "rbxassetid://122046491305455", special: "rbxassetid://94788909191012" },
	zhenji: { idle: "rbxassetid://128699543811569", run: "rbxassetid://118301892966279", attack: "rbxassetid://92921074076737", special: "rbxassetid://101435930694454" },
	xuchu: { idle: "rbxassetid://134208549964593", run: "rbxassetid://99333039254914", attack: "rbxassetid://83986224991269", special: "rbxassetid://76014857359773" },
	sunquan: { idle: "rbxassetid://89095918382130", run: "rbxassetid://85893275626604", attack: "rbxassetid://77539385585321", special: "rbxassetid://111313645338869" },
	daqiao: { idle: "rbxassetid://131118536481314", run: "rbxassetid://104504795242377", attack: "rbxassetid://122046491305455", special: "rbxassetid://92341698462473" },
	zhouyu: { idle: "rbxassetid://134806644822174", run: "rbxassetid://101320311313061", attack: "rbxassetid://77539385585321", special: "rbxassetid://98831234464914" },
	xiaoqiao: { idle: "rbxassetid://134044031824636", run: "rbxassetid://72455011180662", attack: "rbxassetid://122046491305455", special: "rbxassetid://74495070162441" },
	sunce: { idle: "rbxassetid://103519738674206", run: "rbxassetid://134081281871778", attack: "rbxassetid://83986224991269", special: "rbxassetid://128672344730308" },
	zhangfei: { idle: "rbxassetid://124037965815721", run: "rbxassetid://71478303740848", attack: "rbxassetid://100367276490268", special: "rbxassetid://74819463164436" },
	guanyu: { idle: "rbxassetid://134597831718005", run: "rbxassetid://103448790801455", attack: "rbxassetid://138624378858270", special: "rbxassetid://73658700688354" },
	zhugeliang: { idle: "rbxassetid://77100127247387", run: "rbxassetid://101320311313061", attack: "rbxassetid://122046491305455", special: "rbxassetid://79212586751430" }, // run shared with zhouyu (own clips drifted),
	machao: { idle: "rbxassetid://73924859379156", run: "rbxassetid://104853164895815", attack: "rbxassetid://100367276490268", special: "rbxassetid://136821611157205" },
	zhaoyun: { idle: "rbxassetid://76108270503706", run: "rbxassetid://71657108155586", attack: "rbxassetid://100367276490268", special: "rbxassetid://89918665306088" }, // special reuses the spear thrust (own special generation failed twice)
};

/**
 * Standing clip of a general in the field, by weapon. Several generals' own idles above raise an arm to 80-126 degrees on these
 * bodies (measured in Studio), so only clips that keep both arms low (under 40 degrees) are used here.
 */
export function fieldIdleOf(charId: string): string | undefined {
	const kind = weaponTypeOf(charId);
	if (kind === undefined) return undefined;
	return CHAR_ANIMS[kind === "sword" ? "zhouyu" : kind === "fan" ? "simayi" : "zhangliao"]?.idle;
}
