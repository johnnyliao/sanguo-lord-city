import type { LordWeapon } from "shared/net";
import type { Profile } from "shared/profileTypes";

export const ARMORY_RANGE = 12;
export const ARMORY_KINDS: LordWeapon[] = ["sword", "spear", "fan"];
export const KIND_NAME = { sword: "劍", spear: "槍", fan: "扇" };
const names = {
	sword: ["玄鐵劍", "寒泉劍", "鎏金玄武劍", "赤霄焚天劍"],
	spear: ["白蠟槍", "碧海銀槍", "金麟破陣槍", "龍焰穿雲槍"],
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
export const HEALS = { potion: POTION.heal, medium: 0.6, advanced: 0.8 };
export const SHOP_IDS = ["potion", "medium", "advanced", "scroll", "swift", "guard"] as const;
export const ITEM_IDS = [...SHOP_IDS, "speedPotion"] as const;
export function validQuantity(count: unknown): count is number {
	return typeIs(count, "number") && count >= 1 && count <= 9999 && count % 1 === 0;
}
export type ItemId = typeof ITEM_IDS[number];
export function isPotion(id: ItemId): id is keyof typeof HEALS {
	return id === "potion" || id === "medium" || id === "advanced";
}
export function cooldownKey(id: ItemId): ItemId {
	return isPotion(id) ? "potion" : id === "speedPotion" ? "swift" : id;
}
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
	medium: { name: "中型藥水", price: 20, cooldown: POTION.cooldown, color: "F1C3FF", bg: "48265D",
		note: "立即回復 " + HEALS.medium * 100 + "% 生命" },
	advanced: { name: "高級藥水", price: 30, cooldown: POTION.cooldown, color: "FFE09A", bg: "58361D",
		note: "立即回復 " + HEALS.advanced * 100 + "% 生命" },
	scroll: { name: "回城卷軸", price: SCROLL.price, cooldown: SCROLL.cooldown, color: "FFE1A0", bg: "4E3B22",
		note: "唸 " + SCROLL.channel + " 秒傳回自己的城，被打會中斷" },
	speedPotion: { name: "加速藥水", price: 0, cooldown: SWIFT.cooldown, color: "A6F7D2", bg: "1E4A40",
		note: "跑速 +" + SWIFT.speed * 100 + "%，持續 " + SWIFT.seconds + " 秒，與神行符共用冷卻" },
	swift: { name: "神行符", price: SWIFT.price, cooldown: SWIFT.cooldown, color: "A6F7D2", bg: "1E4A40",
		note: "跑速 +" + SWIFT.speed * 100 + "%，持續 " + SWIFT.seconds + " 秒" },
	guard: { name: "守護藥水", price: GUARD.price, cooldown: GUARD.cooldown, color: "A9D4FF", bg: "233F6B",
		note: "受到的傷害 −" + GUARD.cut * 100 + "%，持續 " + GUARD.seconds + " 秒" },
};
export const QUICK_SLOTS = 5;

export interface ArmorySave {
	skins?: string[];
	wearing?: Partial<Record<LordWeapon, string>>;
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

/** A full layout without unknown or repeated ids. A save without one keeps the original four shortcuts. */
export function cleanQuick(raw: unknown): string[] {
	const source = typeIs(raw, "table") ? raw as unknown[] : ["potion", "scroll", "swift", "guard"];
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
	const skins = SKINS.filter(s => typeIs(data.skins, "table") && data.skins.includes(s.id)).map(s => s.id);
	const wearing: Partial<Record<LordWeapon, string>> = {};
	for (const kind of ARMORY_KINDS) {
		const id = typeIs(data.wearing, "table") ? data.wearing[kind] : undefined;
		if (id && skins.includes(id) && skinById(id)?.kind === kind) wearing[kind] = id;
	}
	return { owned, skins, wearing, potions: amount(data.potions), items, quick: cleanQuick(data.quick), equipped: data.equipped !== undefined && owned.includes(data.equipped) ? data.equipped : undefined };
}

export function armDamage(base: number, item?: Arm) {
	return math.round(base * (100 + (item?.bonus ?? 0)) / 100);
}

export interface Skin {
	id: string;
	name: string;
	kind: LordWeapon;
	color: string;
	gamePassId: number;
}

export const SKINS: Skin[] = [
	{ id: "saltedFish", name: "尚方鹹魚劍", kind: "sword", color: "78DAFF", gamePassId: 2133670804 },
	{ id: "carrotSpear", name: "赤兔胡蘿蔔槍", kind: "spear", color: "FFAD65", gamePassId: 2133766749 },
	{ id: "eastWind", name: "東風電風扇", kind: "fan", color: "85EDB2", gamePassId: 2133513963 },
];
export function skinById(id: unknown) {
	return SKINS.find(s => s.id === id);
}

export interface SkinOffer {
	id: string;
	name: string;
	color: string;
	gamePassId: number;
	contents: string[];
}
export const SKIN_OFFERS: SkinOffer[] = SKINS.map(s => ({ ...s, contents: [s.id] }));
// Keep the original bundle fixed when new skins go on sale.
SKIN_OFFERS.push({ id: "bundle1", name: "搞怪神兵同捆包", color: "FFDA78", gamePassId: 2133974387,
	contents: ["saltedFish", "carrotSpear", "eastWind"] });

export function ownsSkins(save: ArmorySave, offer: SkinOffer) {
	return offer.contents.every(id => save.skins?.includes(id) === true);
}

export function grantSkins(save: ArmorySave, offer: SkinOffer) {
	const fresh = offer.contents.filter(id => !save.skins?.includes(id));
	if (fresh.size() === 0) return false;
	save.skins = [...(save.skins ?? []), ...fresh];
	return true;
}

export function useSkin(save: ArmorySave, kind: LordWeapon, id: unknown) {
	const skin = skinById(id);
	if (id !== "" && (!skin || skin.kind !== kind || !save.skins?.includes(skin.id))) return "無法使用這款外觀";
	save.wearing = { ...save.wearing, [kind]: skin?.id };
	return skin ? "已裝備 " + skin.name : "已恢復原本外觀";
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
