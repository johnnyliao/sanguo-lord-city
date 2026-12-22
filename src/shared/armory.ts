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
export const SCROLL = { price: 30, channel: 2, cooldown: 60 };
export const SWIFT = { price: 25, speed: 0.3, seconds: 8, cooldown: 30 };
export const GUARD = { price: 20, cut: 0.5, seconds: 10, cooldown: 30 };

/** Consumables of the item shop, in shop and backpack order. */
export const ITEM_IDS = ["potion", "scroll", "swift", "guard"] as const;
export type ItemId = typeof ITEM_IDS[number];
export interface ItemInfo {
	name: string;
	price: number;
	cooldown: number;
	note: string;
	color: string;
	bg: string;
}
export const ITEMS: Record<ItemId, ItemInfo> = {
	potion: { name: "補血藥水", price: POTION.price, cooldown: POTION.cooldown, color: "FFACA2", bg: "51273B",
		note: "立即回復 " + POTION.heal * 100 + "% 生命" },
	scroll: { name: "回城卷軸", price: SCROLL.price, cooldown: SCROLL.cooldown, color: "FFE1A0", bg: "4E3B22",
		note: "唸 " + SCROLL.channel + " 秒傳回自己的城，被打會中斷" },
	swift: { name: "神行符", price: SWIFT.price, cooldown: SWIFT.cooldown, color: "A6F7D2", bg: "1E4A40",
		note: "跑速 +" + SWIFT.speed * 100 + "%，持續 " + SWIFT.seconds + " 秒" },
	guard: { name: "守護藥水", price: GUARD.price, cooldown: GUARD.cooldown, color: "A9D4FF", bg: "233F6B",
		note: "受到的傷害 −" + GUARD.cut * 100 + "%，持續 " + GUARD.seconds + " 秒" },
};
export const QUICK_SLOTS = 5;

export interface ArmorySave {
	potions?: number;
	/** Counts of the other consumables (potions keep their old field). */
	items?: Partial<Record<ItemId, number>>;
	/** Quick bar layout: QUICK_SLOTS entries, an item id or "" for an empty slot. */
	quick?: string[];
	owned: string[];
	equipped?: string;
}
export function itemId(v: unknown): ItemId | undefined {
	return ITEM_IDS.find((id) => id === v);
}
export function itemCount(save: ArmorySave, id: ItemId): number {
	return (id === "potion" ? save.potions : save.items?.[id]) ?? 0;
}
export function addItem(save: ArmorySave, id: ItemId, amount: number): void {
	const total = itemCount(save, id) + amount;
	if (id === "potion") save.potions = total;
	else save.items = { ...save.items, [id]: total };
}

/** A full layout without unknown or repeated ids. A save without one gets the shop order. */
export function cleanQuick(raw: unknown): string[] {
	const source = typeIs(raw, "table") ? raw as unknown[] : [...ITEM_IDS];
	const quick: string[] = [];
	for (let i = 0; i < QUICK_SLOTS; i++) {
		const id = itemId(source[i]);
		quick.push(id !== undefined && !quick.includes(id) ? id : "");
	}
	return quick;
}

/** Puts an item in a slot; an item already on the bar swaps places. An empty id clears the slot. */
export function placeQuick(raw: unknown, slot: number, id: ItemId | ""): string[] {
	const quick = cleanQuick(raw);
	const from = id === "" ? -1 : quick.indexOf(id);
	if (from >= 0) quick[from] = quick[slot];
	quick[slot] = id;
	return quick;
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
	const amount = (v: unknown) => typeIs(v, "number") && v > 0 && v < math.huge ? math.floor(v) : 0;
	const items: Partial<Record<ItemId, number>> = {};
	for (const id of ITEM_IDS) {
		if (id !== "potion") items[id] = amount(typeIs(data.items, "table") ? data.items[id] : 0);
	}
	return { owned, potions: amount(data.potions), items, quick: cleanQuick(data.quick), equipped: data.equipped !== undefined && owned.includes(data.equipped) ? data.equipped : undefined };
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
