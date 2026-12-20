import type { LordWeapon } from "shared/net";
import type { Profile } from "shared/profileTypes";

export const ARMORY_RANGE = 12;
export const ARMORY_KINDS: LordWeapon[] = ["sword", "spear", "fan"];
export const KIND_NAME = { sword: "劍", spear: "槍", fan: "扇" };
const names = {
	sword: ["玄鐵劍", "寒泉劍", "鎏金玄武劍", "赤霄焚天劍"],
	spear: ["白蠟槍", "碧海銀槍", "金麟破陣槍", "雷火龍牙槍"],
	fan: ["素羽扇", "青嵐扇", "金翎孔雀扇", "朱雀鳳凰扇"],
};
const tiers = [
	{ label: "白階", price: 100, bonus: 10, color: "E7EBF0" },
	{ label: "藍階", price: 600, bonus: 20, color: "62C7FF" },
	{ label: "金階", price: 2500, bonus: 35, color: "FFCE61" },
	{ label: "紅階", price: 8000, bonus: 55, color: "FF7469" },
];
export interface Arm {
	id: string;
	kind: LordWeapon;
	tier: number;
	name: string;
	label: string;
	price: number;
	bonus: number;
	color: string;
}
export const ARMS: Arm[] = [];
for (const kind of ARMORY_KINDS) {
	tiers.forEach((info, i) => ARMS.push({ ...info, kind, tier: i + 1, id: kind + "_" + (i + 1), name: names[kind][i] }));
}

export const POTION = { price: 10, heal: 0.4, cooldown: 5 };
export interface ArmorySave {
	potions?: number;
	owned: string[];
	equipped?: string;
}
export function armById(id: unknown) {
	return ARMS.find((item) => item.id === id);
}
export function starterArm(kind: LordWeapon): Arm {
	return armById(kind + "_1")!;
}

/** Tutorial reward. Retrying the choice never charges coins or duplicates ownership. */
export function equipStarterArm(inventory: ArmorySave, kind: LordWeapon): void {
	const id = starterArm(kind).id;
	if (!inventory.owned.includes(id)) inventory.owned.push(id);
	inventory.equipped = id;
}

export function sanitizeArmory(raw: unknown): ArmorySave {
	const data = typeIs(raw, "table") ? raw as Partial<ArmorySave> : {};
	const list = data.owned;
	const owned = typeIs(list, "table") ? ARMS.filter((item) => list.includes(item.id)).map((item) => item.id) : [];
	const potions = typeIs(data.potions, "number") && data.potions > 0 && data.potions < math.huge ? math.floor(data.potions) : 0;
	return { owned, potions, equipped: data.equipped !== undefined && owned.includes(data.equipped) ? data.equipped : undefined };
}

export function armDamage(base: number, item?: Arm) {
	return math.round(base * (100 + (item?.bonus ?? 0)) / 100);
}

// Explicit buy/equip intent prevents stale equip requests from spending money.
export function useArm(p: Profile, item: Arm, buy: boolean): string {
	const inventory = p.armory;
	const owned = inventory.owned.includes(item.id);
	if (!owned && !buy) return "還沒買這把兵器";
	if (!owned) {
		if (p.coins < item.price) return "金幣不足";
		p.coins -= item.price;
		inventory.owned.push(item.id);
	}
	inventory.equipped = item.id;
	return (owned ? "已裝備 " : "已購買並裝備 ") + item.name;
}
