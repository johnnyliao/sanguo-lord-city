import { standardSalvage, type OwnedGeneral } from "./city";
import { MUTATIONS, rarityOf, type Rarity } from "./mutationRules";
import { defaultProfile, type Profile } from "./profileTypes";

const costs = [14, 60, 300, 1500];
export interface Quote {
	uid: string;
	from: string;
	to: string;
	charId: string;
	rarity: Rarity;
	balance: number;
	cost: number;
	materials: string[];
	block?: string;
	salvage: number;
	salvageBlock?: string;
}

export function quote(p: Profile, uid: string, now: number, carried: (id: string) => boolean): Quote | undefined {
	const base = p.generals.find((g) => g.uid === uid);
	if (!base) return undefined;
	const index = MUTATIONS.findIndex((v) => v.id === base.mutationId);
	if (index < 0) return undefined;
	const to = MUTATIONS[index + 1]?.id;
	const need = index === 0 ? 9 : 4;
	const slots = new Set(p.city.slots.map((s) => s.uid));
	function blocked(g: OwnedGeneral) {
		if (carried(g.uid)) return "武將正在押送或交戰中";
		if (slots.has(g.uid)) return "請先收回駐城武將";
		if (p.companionId === g.instanceId) return "請先收回隨行武將";
		if (g.isLocked) return "請先解除收藏鎖定";
		if ((g.mergeUnlockAt ?? 0) > now) return "偷取後冷卻中";
	}
	const value = (g: OwnedGeneral) => g.salvageValue ?? standardSalvage(g.mutationId);
	const copies = p.generals.filter((g) => g.uid !== uid && g.charId === base.charId && g.mutationId === base.mutationId &&
		!g.bound && !g.isStarter && !blocked(g));
	copies.sort((a, b) => value(a) === value(b) ? a.uid < b.uid : value(a) < value(b));
	const materials = to ? copies.filter((_, i) => i < need).map((g) => g.uid) : [];
	const cost = to ? math.ceil(costs[index] * (need - materials.size()) / need) : 0;
	const rarity = rarityOf(base.charId);
	const balance = p.shards[rarity];
	const block = !to ? "已達最高階" : blocked(base) ?? (cost > balance ? `還差 ${cost - balance} 片` : undefined);
	const salvageBlock = base.bound || base.isStarter ? "本命不可分解" : blocked(base);
	return { salvage: value(base), salvageBlock, uid, charId: base.charId, from: base.mutationId, to: to ?? base.mutationId, materials, cost, rarity, balance, block };
}

// Compare the exact preview before spending. A replay no longer matches the source tier.
export function merge(p: Profile, shown: Quote, now: number, carried: (id: string) => boolean): boolean {
	const q = quote(p, shown.uid, now, carried);
	if (!q || q.block || q.from !== shown.from || q.charId !== shown.charId || q.cost !== shown.cost ||
		q.materials.size() !== shown.materials.size() || q.materials.some((id, i) => id !== shown.materials[i])) return false;
	const spent = new Set(q.materials);
	let total = q.cost;
	for (const g of p.generals) if (g.uid === q.uid || spent.has(g.uid)) total += g.salvageValue ?? standardSalvage(g.mutationId);
	p.generals = p.generals.filter((g) => !spent.has(g.uid)).map((g) => g.uid !== q.uid ? g : {
		...g, mutationId: q.to, salvageValue: math.min(total, standardSalvage(q.to)),
	});
	p.shards[q.rarity] -= q.cost;
	return true;
}

export function salvage(p: Profile, shown: Quote, now: number, carried: (id: string) => boolean) {
	const q = quote(p, shown.uid, now, carried);
	if (!q || q.salvageBlock || q.from !== shown.from || q.charId !== shown.charId || q.salvage !== shown.salvage) return false;
	p.generals = p.generals.filter(g => g.uid !== q.uid);
	p.shards[q.rarity] += q.salvage;
	return true;
}

export function selfTestMerge() {
	const free = () => false;
	for (let i = 0; i < 4; i++) {
		const need = i === 0 ? 9 : 4;
		for (const n of [0, math.floor(need / 2), need]) {
			const p = defaultProfile();
			for (let j = 0; j <= n; j++) p.generals.push({ uid: tostring(j), instanceId: tostring(j), charId: "zhaoyun",
				mutationId: MUTATIONS[i].id, bound: j === 0, isStarter: j === 0, gotAt: 0, salvageValue: 0 });
			const cost = n === 0 ? costs[i] : n === need ? 0 : [8, 30, 150, 750][i];
			p.shards.common = math.max(0, cost - 1);
			const q = quote(p, "0", 1, free)!;
			assert(q.cost === cost && (cost === 0 || !merge(p, q, 1, free)));
			p.shards.common = cost;
			assert(!merge(p, q, 1, () => true));
			assert(merge(p, q, 1, free) && p.generals.size() === 1 && p.generals[0].bound && p.shards.common === 0);
			assert(p.generals[0].mutationId === MUTATIONS[i + 1].id && p.generals[0].salvageValue === math.min(cost, standardSalvage(q.to)));
			assert(!merge(p, q, 1, free));
		}
	}
	return "12 OK";
}
