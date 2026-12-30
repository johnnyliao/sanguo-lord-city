// 只當 BOSS 的角色。刻意不放進 RAW_CHARACTERS：那份名單同時決定野外武將、NPC 城池、圖鑑總數與收服，
// 放進去就會在野外出現、可以被收服。模型仍然用 ServerStorage.Avatars.<id>，武器用 ServerStorage.Weapons.<id>。

export interface BossOnlyDef {
	id: string;
	name: string;
	/** 名牌顏色，也是缺少模型時替身的衣服顏色。 */
	color: Color3;
}

const BOSS_ONLY: Record<string, BossOnlyDef> = {
	zhangjiao: { id: "zhangjiao", name: "張角", color: Color3.fromRGB(240, 186, 50) },
};

export function findBossOnly(charId: string): BossOnlyDef | undefined {
	return BOSS_ONLY[charId];
}
