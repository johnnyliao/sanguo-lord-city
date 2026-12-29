import { isGeneralSkill, readSkillQuests, advanceSkill, claimSkill, SKILLS } from "shared/generalSkills";
import { settleOnJoin } from "./transferLedger";
import { openStore, SIMULATED } from "./stores";
// Server-side save data for player profiles. Studio runs the same code on the simulated store of stores.ts.
import { TOWER } from "shared/defenseRules";
import { rarityOf } from "shared/mutationRules";
import { ARMS, ITEM_IDS, itemCount, SKIN_OFFERS, grantSkins, useSkin, sanitizeArmory } from "shared/armory";
import { sanitizeDaily } from "shared/daily";
import { PACK_ATTRIBUTE, TITLE_ATTRIBUTE, canWearTitle, titleOf } from "shared/starterPack";
import { GUIDE_TIPS } from "shared/profileTypes";
import { defaultProfile, getProfileRemotes, parseLordWeapon, PROFILE_VERSION, type Country, type Profile } from "shared/profileTypes";
import { isSpecialId, isWeaponId, parseLordClass, settleLoadout } from "shared/loadout";
import { RAW_CHARACTERS } from "shared/combat/data";
import { LORD_MAX_LEVEL } from "shared/rank";
import { cosmeticDef, SLOTS, type CosmeticsSave } from "shared/cosmetics";
import { isCreator } from "shared/creator";
import { GEAR, sanitizeGear } from "shared/equipment";
import { OUTFIT_IDS, sanitizeOutfits, type OutfitsSave } from "shared/outfits";
import { chooseClassGear, LORD_CLASSES } from "shared/loadout";
import { clearedKey, isStarterFor, LAST_STAGE_ID, STARTERS, TUTORIAL_STAGE_ID } from "shared/story";
import {
	CITY_SLOTS,
	isCharId,
	standardSalvage,
	MAX_RAIDS,
	OFFLINE_CAP_SEC,
	settleSlot,
	slotUnitsPerSec,
	UNITS_PER_GOLD,
	type CitySave,
	type CitySlot,
	type OwnedGeneral,
	type RaidEntry,
	type RaidKind,
	type RevengeToken,
} from "shared/city";

const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");

const STORE_NAME = "LordCityProfiles_v1";
const ATTEMPTS = 3;
const RETRY_WAIT = 1;
const AUTOSAVE_INTERVAL = 60;
const BIND_TO_CLOSE_TIMEOUT = 25;
/** Session lock: a lock whose time is older than this (seconds) counts as abandoned. Autosave refreshes it. */
const LOCK_TTL = 180;
/** Seconds to wait before retrying a load that another server's fresh lock blocked. */
const LOCK_WAIT = 5;
/** Load attempts while another server's lock is fresh; after the last one the profile loads read-only. */
const LOCK_TRIES = 4;

const remotes = getProfileRemotes();

const cache = new Map<Player, Profile>();
/** Players whose profile changed since the last save. */
const dirty = new Set<Player>();
/** Players whose load is in progress (dedupes concurrent loadProfile calls). */
const loading = new Set<Player>();
/** Load failed after retries: defaults are used and nothing is written back, so real data is not overwritten. */
const readOnly = new Set<Player>();

// Only acknowledgements for the sender's six hints. No reward or gameplay state changes.
remotes.TipSeen.OnServerEvent.Connect((player, raw: unknown) => {
	const p = cache.get(player);
	if (!p || readOnly.has(player)) return;
	const id = GUIDE_TIPS.find((key) => key === raw);
	if (!id || p.seenTips?.includes(id)) return;
	if (!p.seenTips) p.seenTips = [];
	p.seenTips.push(id);
	dirty.add(player);
});
const sessions = new Map<Player, string>();
const saving = new Set<Player>();
const releasing = new Set<Player>();
let closing = false;

type StoreResult = { kind: "ok" } | { kind: "failed"; err: string };
type ClaimResult = { kind: "ok"; value: unknown; busy: boolean } | { kind: "failed"; err: string };

/** Session lock stored with the save: the login (unique even on a same-server rejoin) that has the profile, and when its lock was last refreshed. */
interface SessionLock {
	jobId: string;
	time: number;
}
/** What DataStore holds: the Profile plus the session lock. sanitizeProfile builds a fresh Profile, so the lock never leaks into it. */
type StoredSave = Profile & { sessionLock?: SessionLock };

function keyFor(player: Player): string {
	return "u_" + tostring(player.UserId);
}

/** Copies the quest progress of every outfit id (a new outfit needs no change here). */
function copyOutfitQuest(quest: OutfitsSave["quest"]): OutfitsSave["quest"] {
	const out: OutfitsSave["quest"] = {};
	for (const id of OUTFIT_IDS) {
		const entry = quest[id];
		if (entry !== undefined) out[id] = { ...entry };
	}
	return out;
}

function copyProfile(p: Profile): Profile {
	return {
		...p,
		discovered: [...p.discovered], receipts: { ...p.receipts }, thefts: { ...p.thefts },
		capturePity: { ...p.capturePity },
		shards: { ...p.shards },
		daily: { ...p.daily },
		mutationBars: { ...p.mutationBars },
		fragments: { ...p.fragments },
		armory: { ...p.armory, owned: [...p.armory.owned], skins: [...(p.armory.skins ?? [])], wearing: { ...p.armory.wearing } },
		recruited: [...p.recruited],
		cleared: [...p.cleared],
		owned: { weapons: [...p.owned.weapons], specials: [...p.owned.specials] },
		loadout: { ...p.loadout },
		cosmetics: p.cosmetics === undefined ? undefined : { auto: p.cosmetics.auto, picks: { ...p.cosmetics.picks } },
		gear: { owned: [...p.gear.owned], pieces: p.gear.pieces === undefined ? undefined : { ...p.gear.pieces } },
		skillQuests: readSkillQuests(p.skillQuests),
		generals: p.generals.map((g) => ({ ...g })),
		city: { slots: p.city.slots.map((s) => ({ ...s })) },
		tower: p.tower && { ...p.tower },
		revenge: p.revenge.map((t) => ({ ...t })),
		raids: p.raids.map((e) => ({ ...e })),
		outfits: {
			owned: [...p.outfits.owned],
			wear: p.outfits.wear,
			quest: copyOutfitQuest(p.outfits.quest),
			tokens: { ...p.outfits.tokens },
		},
	};
}

function parseRaidKind(v: unknown): RaidKind | undefined {
	if (v === "stolen" || v === "stole" || v === "defended" || v === "revenged") return v;
	return undefined;
}

/** A whole number >= 0, or undefined. */
function wholeNumber(v: unknown): number | undefined {
	return typeIs(v, "number") && v === v && v >= 0 && v < math.huge && math.floor(v) === v ? v : undefined;
}

/** Keeps the newest cap entries of a chronological list. */
function keepLatest<T extends defined>(list: T[], cap: number): T[] {
	return list.size() > cap ? list.filter((_, i) => i >= list.size() - cap) : list;
}

function parseCountry(v: unknown): Country | undefined {
	if (v === "shu" || v === "wei" || v === "wu") return v;
	return undefined;
}

function asNumber(v: unknown, def: number, min: number): number {
	return typeIs(v, "number") && v === v && v >= min && v < math.huge ? v : def;
}

function asStringArray(v: unknown): string[] {
	const out: string[] = [];
	if (typeIs(v, "table")) {
		for (const x of v as unknown[]) {
			if (typeIs(x, "string")) out.push(x);
		}
	}
	return out;
}

/** Keeps the strings that pass the id check (unknown ids and duplicates are dropped). */
function asItemIds(v: unknown, valid: (id: string) => boolean): string[] {
	const out: string[] = [];
	for (const id of asStringArray(v)) {
		if (valid(id) && !out.includes(id)) out.push(id);
	}
	return out;
}

/** Cosmetic save: auto (default on) and the hand picks that name a real part of their slot (or "none"). */
function sanitizeCosmetics(raw: unknown): CosmeticsSave {
	const out: CosmeticsSave = { auto: true, picks: {} };
	if (!typeIs(raw, "table")) return out;
	const r = raw as { [key: string]: unknown };
	const auto = r.auto;
	if (typeIs(auto, "boolean")) out.auto = auto;
	const picks = r.picks;
	if (typeIs(picks, "table")) {
		const pk = picks as { [key: string]: unknown };
		for (const slot of SLOTS) {
			const id = pk[slot];
			if (typeIs(id, "string") && (id === "none" || cosmeticDef(id)?.slot === slot)) out.picks[slot] = id;
		}
	}
	return out;
}

/** A per-charId counter table (mutation bars, fragments): string keys with whole numbers >= 0; anything else is dropped. */
function sanitizeCounts(raw: unknown): Record<string, number> {
	const out: Record<string, number> = {};
	if (!typeIs(raw, "table")) return out;
	for (const [k, v] of pairs(raw as { [key: string]: unknown })) {
		const n = wholeNumber(v);
		if (typeIs(k, "string") && n !== undefined) out[k] = n;
	}
	return out;
}

/**
 * Owned generals: a valid charId and a unique non-empty uid per entry, at most one bound (a second bound entry is kept
 * as unbound). Capacity only limits new acquisitions, never loading. A save with no generals list (v3 or older) gets each recruited charId as an
 * unbound general.
 */
function sanitizeGenerals(raw: unknown, recruited: string[]): OwnedGeneral[] {
	const entries: unknown[] = typeIs(raw, "table")
		? (raw as unknown[])
		: recruited.map((charId) => ({ uid: "legacy_" + charId, charId, bound: false, gotAt: 0 }));
	const out: OwnedGeneral[] = [];
	const seen = new Set<string>();
	let hasBound = false;
	for (const x of entries) {
		if (!typeIs(x, "table")) continue;
		const e = x as { [key: string]: unknown };
		const uid = e.uid;
		const charId = e.charId;
		if (!typeIs(uid, "string") || uid === "" || !typeIs(charId, "string") || !isCharId(charId)) continue;
		if (seen.has(uid)) continue;
		seen.add(uid);
		const bound = e.bound === true && !hasBound;
		if (bound) hasBound = true;
		const mutationId = e.mutationId === "holy" ? "thunder" : typeIs(e.mutationId, "string") && e.mutationId !== "" ? e.mutationId : "normal";
		const gotAt = wholeNumber(e.gotAt) ?? wholeNumber(e.acquiredAt) ?? 0;
		const source = e.acquiredSource;
		out.push({
			uid, instanceId: uid, charId, mutationId, bound, isStarter: bound, gotAt,
			skill: isGeneralSkill(e.skill) ? e.skill : undefined,
			acquiredAt: wholeNumber(e.acquiredAt) ?? gotAt,
			acquiredSource: bound ? "starter" : source === "steal" || source === "capture" || source === "merge" ? source : "legacy",
			previousOwnerId: wholeNumber(e.previousOwnerId),
			stolenAt: wholeNumber(e.stolenAt),
			mergeUnlockAt: wholeNumber(e.mergeUnlockAt),
			salvageValue: wholeNumber(e.salvageValue) ?? standardSalvage(mutationId),
			preTheftSalvageValue: wholeNumber(e.preTheftSalvageValue),
			isLocked: e.isLocked === true,
		});
	}
	return out;
}

/**
 * City: up to the unlocked number of slots, each a general the lord owns (no duplicates) with a whole settledAt and a remainder
 * below UNITS_PER_GOLD. A slot that does not fit is dropped.
 */
function sanitizeCity(raw: unknown, generals: OwnedGeneral[], capacity: number): CitySave {
	const out: CitySave = { slots: [] };
	if (!typeIs(raw, "table")) return out;
	const list = (raw as { [key: string]: unknown }).slots;
	if (!typeIs(list, "table")) return out;
	for (const x of list as unknown[]) {
		if (out.slots.size() >= capacity) break;
		if (!typeIs(x, "table")) continue;
		const e = x as { [key: string]: unknown };
		const uid = e.uid;
		const settledAt = wholeNumber(e.settledAt);
		const remainder = wholeNumber(e.remainder);
		if (!typeIs(uid, "string") || settledAt === undefined || remainder === undefined || remainder >= UNITS_PER_GOLD) continue;
		if (!generals.some((g) => g.uid === uid) || out.slots.some((s) => s.uid === uid)) continue;
		out.slots.push({ uid, settledAt, remainder });
	}
	return out;
}

/** Revenge tokens: entries with every field valid, keep every active claim. */
function sanitizeRevenge(raw: unknown): RevengeToken[] {
	const out: RevengeToken[] = [];
	if (typeIs(raw, "table")) {
		for (const x of raw as unknown[]) {
			if (!typeIs(x, "table")) continue;
			const e = x as { [key: string]: unknown };
			const thiefId = wholeNumber(e.thiefId);
			const thiefName = e.thiefName;
			const generalUid = e.generalUid;
			const charId = e.charId;
			const at = wholeNumber(e.at);
			if (thiefId === undefined || at === undefined || !typeIs(thiefName, "string") || !typeIs(generalUid, "string")) continue;
			if (!typeIs(charId, "string") || !isCharId(charId)) continue;
			out.push({ thiefId, thiefName, generalUid, charId, at, usedPass: e.usedPass === true });
		}
	}
	return out.filter(t => t.at + 600 > os.time());
}

/** Raid log: entries with every field valid, latest MAX_RAIDS kept. */
function sanitizeRaids(raw: unknown): RaidEntry[] {
	const out: RaidEntry[] = [];
	if (typeIs(raw, "table")) {
		for (const x of raw as unknown[]) {
			if (!typeIs(x, "table")) continue;
			const e = x as { [key: string]: unknown };
			const kind = parseRaidKind(e.kind);
			const otherId = wholeNumber(e.otherId);
			const otherName = e.otherName;
			const charId = e.charId;
			const at = wholeNumber(e.at);
			if (kind === undefined || otherId === undefined || at === undefined || !typeIs(otherName, "string")) continue;
			if (!typeIs(charId, "string") || !isCharId(charId)) continue;
			out.push({ kind, otherId, otherName, charId, at });
		}
	}
	return keepLatest(out, MAX_RAIDS);
}

/** Undefined when there is none. Clamped, so a later change of TOWER.hp keeps the tower. */
function sanitizeTower(raw: unknown): { hp: number } | undefined {
	const hp = typeIs(raw, "table") ? (raw as { hp?: unknown }).hp : undefined;
	return typeIs(hp, "number") && hp === hp ? { hp: math.clamp(hp, 0, TOWER.hp) } : undefined;
}

/** Fills missing fields from defaults and replaces invalid ones, then settles the lord's class and loadout (old saves
 *  are migrated here). Never throws. */
function sanitizeProfile(raw: unknown): Profile {
	const d = defaultProfile();
	if (!typeIs(raw, "table")) return d;
	const r = raw as { [key: string]: unknown };
	const slotCapacity = r.version === 6 && r.slotCapacity === CITY_SLOTS + 1 ? CITY_SLOTS + 1 : CITY_SLOTS;
	const starter = r.starter;
	const owned = typeIs(r.owned, "table") ? (r.owned as { [key: string]: unknown }) : {};
	const loadout = typeIs(r.loadout, "table") ? (r.loadout as { [key: string]: unknown }) : {};
	const recruited = asStringArray(r.recruited);
	const generals = sanitizeGenerals(r.generals, recruited);
	const skillQuests = readSkillQuests(r.skillQuests);
	for (const g of generals) if (g.skill && !skillQuests[g.skill].claimed) g.skill = undefined;
	const shards = sanitizeCounts(r.shards);
	const city = sanitizeCity(r.city, generals, slotCapacity);
	const companion = generals.find((g) => g.instanceId === r.companionId);
	const lordLevel = math.min(LORD_MAX_LEVEL, math.floor(asNumber(r.lordLevel, d.lordLevel, 1)));
	const p: Profile = {
		skillQuests,
		version: PROFILE_VERSION,
		discovered: asStringArray(r.discovered).map((key) => key.gsub(":holy$", ":thunder")[0])
			.filter((key, i, all) => all.indexOf(key) === i),
		companionId: companion && !city.slots.some((s) => s.uid === companion.uid) ? companion.instanceId : undefined,
		capturePity: sanitizeCounts(r.capturePity),
		nextLegendaryCaptureAt: wholeNumber(r.nextLegendaryCaptureAt) ?? 0,
		receipts: sanitizeCounts(r.receipts), thefts: sanitizeCounts(r.thefts),
		dailyStealCount: wholeNumber(r.dailyStealCount) ?? 0,
		daily: sanitizeDaily(r.daily),
		starterPack: r.starterPack === true,
		selectedTitle: canWearTitle(r.selectedTitle, lordLevel, r.starterPack === true) ? r.selectedTitle : undefined,
		shards: { common: shards.common ?? 0, rare: shards.rare ?? 0, legendary: shards.legendary ?? 0 },
		country: parseCountry(r.country),
		starter: typeIs(starter, "string") ? starter : undefined,
		lordLevel,
		lordXp: lordLevel >= LORD_MAX_LEVEL ? 0 : math.floor(asNumber(r.lordXp, d.lordXp, 0)),
		coins: asNumber(r.coins, d.coins, 0),
		recruited,
		cleared: asStringArray(r.cleared),
		lordClass: parseLordClass(r.lordClass),
		owned: {
			weapons: asItemIds(owned.weapons, isWeaponId),
			specials: asItemIds(owned.specials, isSpecialId),
		},
		loadout: {
			weapon: typeIs(loadout.weapon, "string") && isWeaponId(loadout.weapon) ? loadout.weapon : undefined,
			special: typeIs(loadout.special, "string") && isSpecialId(loadout.special) ? loadout.special : undefined,
		},
		lordWeapon: parseLordWeapon(r.lordWeapon),
		cosmetics: sanitizeCosmetics(r.cosmetics),
		outfits: sanitizeOutfits(r.outfits),
		armory: sanitizeArmory(r.armory),
		gear: sanitizeGear(r.gear),
		generals,
		slotCapacity,
		city,
		tower: sanitizeTower(r.tower),
		mutationBars: sanitizeCounts(r.mutationBars),
		fragments: sanitizeCounts(r.fragments),
		playSeconds: asNumber(r.playSeconds, d.playSeconds, 0),
		tutorialGoldPaid: r.tutorialGoldPaid === true,
		seenTips: GUIDE_TIPS.filter((id) => typeIs(r.seenTips, "table") && (r.seenTips as defined[]).includes(id)),
		revenge: sanitizeRevenge(r.revenge),
		raids: sanitizeRaids(r.raids),
	};
	settleLoadout(p);
	return p;
}

/**
 * Save version 4 -> 5. Pure: now is passed in and nothing is read from DataStore, so running it again on a version 5 save
 * gives the same result. Generals get instanceId (= uid), mutationId (kept, else "normal") and isStarter (= bound). City
 * slots become { uid, settledAt, remainder }: a v4 slot starts at now with remainder 0, so the old lastCollect time is
 * not paid out. Slots naming no owned general, repeated uids and anything past CITY_SLOTS are dropped. playSeconds
 * starts at 0. A save that is not a table is returned as it is.
 */
export function migrateV4toV5(raw: unknown, now: number): unknown {
	if (!typeIs(raw, "table")) return raw;
	const r = raw as { [key: string]: unknown };
	const out: { [key: string]: unknown } = { ...r };
	out.version = 5;
	out.playSeconds = asNumber(r.playSeconds, 0, 0);

	const uids: string[] = [];
	if (typeIs(r.generals, "table")) {
		const list: defined[] = [];
		for (const x of r.generals as unknown[]) {
			if (typeIs(x, "table")) {
				const e = x as { [key: string]: unknown };
				const uid = e.uid;
				if (typeIs(uid, "string")) {
					uids.push(uid);
					const mutationId = typeIs(e.mutationId, "string") && e.mutationId !== "" ? e.mutationId : "normal";
					list.push({ ...e, instanceId: uid, mutationId, isStarter: e.bound === true });
					continue;
				}
			}
			list.push(x as defined);
		}
		out.generals = list;
	}

	const slots: CitySlot[] = [];
	const rawCity = typeIs(r.city, "table") ? (r.city as { [key: string]: unknown }) : undefined;
	const rawSlots = rawCity?.slots;
	if (typeIs(rawSlots, "table")) {
		for (const x of rawSlots as unknown[]) {
			if (slots.size() >= CITY_SLOTS) break;
			let uid: unknown = undefined;
			let settledAt = now;
			let remainder = 0;
			if (typeIs(x, "string")) {
				uid = x;
			} else if (typeIs(x, "table")) {
				const e = x as { [key: string]: unknown };
				uid = e.uid;
				settledAt = wholeNumber(e.settledAt) ?? now;
				const rem = wholeNumber(e.remainder);
				remainder = rem !== undefined && rem < UNITS_PER_GOLD ? rem : 0;
			} else {
				continue;
			}
			if (!typeIs(uid, "string") || !uids.includes(uid) || slots.some((s) => s.uid === uid)) continue;
			slots.push({ uid, settledAt, remainder });
		}
	}
	out.city = { slots };
	return out;
}

const isEmptyCounts = (t: Record<string, number>): boolean => {
	for (const [k] of pairs(t)) {
		if (typeIs(k, "string")) return false;
	}
	return true;
};

/** Legacy bars are materialized once. Stable ids must also be unique across owners for the transfer ledger. */
function migrateProfile(key: string, raw: unknown, now: number): Profile {
	if (raw === undefined) return defaultProfile();
	assert(typeIs(raw, "table"), "invalid save");
	const r = raw as Record<string, unknown>;
	const version = r.version === undefined ? 1 : wholeNumber(r.version);
	assert(version !== undefined && version <= PROFILE_VERSION, "unsupported save version");
	const p = sanitizeProfile(version < 6 ? migrateV4toV5(raw, now) : raw);
	if (version < 6 || !isEmptyCounts(p.mutationBars) || !isEmptyCounts(p.fragments)) {
		for (const rawCounts of [r.mutationBars, r.fragments]) {
			if (rawCounts === undefined) continue;
			assert(typeIs(rawCounts, "table"), "invalid legacy counts");
			for (const [id, value] of pairs(rawCounts as Record<string, unknown>)) {
				assert(typeIs(id, "string") && wholeNumber(value) !== undefined, "invalid legacy count");
			}
		}
		const ids = new Set<string>();
		for (const g of p.generals) ids.add(g.uid);
		const names: string[] = [];
		for (const [id] of pairs(p.mutationBars)) names.push(id as string);
		names.sort();
		for (const charId of names) {
			const count = p.mutationBars[charId];
			// Avoid an unbounded expansion of corrupt data. Fail read-only instead of clipping.
			assert(count === 0 || (isCharId(charId) && p.generals.size() + count <= 10000), "invalid legacy bars");
			for (let i = 1; i <= count; i++) {
				const uid: string = `${version < 6 ? "v6" : "v6transition"}_${key}_${charId}_${i}`;
				assert(!ids.has(uid), "legacy id collision");
				ids.add(uid);
				p.generals.push({
					uid, instanceId: uid, charId, mutationId: "normal", bound: false, isStarter: false,
					gotAt: 0, acquiredAt: 0, acquiredSource: "legacy", salvageValue: standardSalvage("normal"), isLocked: false,
				});
			}
		}
		for (const [id, count] of pairs(p.fragments)) {
			assert(count === 0 || isCharId(id as string), "invalid legacy fragments");
			p.shards[rarityOf(id as string)] += count;
		}
		p.mutationBars = {};
		p.fragments = {};
	}
	recordCollection(p);
	return p;
}

function recordCollection(p: Profile): void {
	for (const g of p.generals) {
		g.acquiredAt ??= g.gotAt;
		g.acquiredSource ??= g.bound ? "starter" : "capture";
		g.salvageValue ??= standardSalvage(g.mutationId);
		g.isLocked ??= false;
		const entry = g.charId + ":" + g.mutationId;
		if (!p.discovered.includes(entry)) p.discovered.push(entry);
	}
}

// Reject damaged current-format saves instead of writing sanitized defaults over them.
export function checkedProfile(key: string, raw: unknown): Profile {
	const p = migrateProfile(key, raw, os.time());
	if (typeIs(raw, "table") && (raw as Profile).version === PROFILE_VERSION) {
		const data = raw as Profile;
		for (const counters of [data.receipts, data.thefts]) {
			if (counters === undefined) continue;
			assert(typeIs(counters, "table"), "invalid transfer history");
			for (const [tid, count] of pairs(counters))
				assert(typeIs(tid, "string") && wholeNumber(count) !== undefined, "invalid transfer counter");
		}
		assert(wholeNumber(data.coins) !== undefined && p.coins === data.coins, "invalid coins");
		let converted = 0;
		for (const [, count] of pairs(sanitizeCounts(data.mutationBars))) converted += count;
		assert(typeIs(data.generals, "table") && p.generals.size() === data.generals.size() + converted, "invalid generals");
		assert(typeIs(data.city?.slots, "table") && p.city.slots.size() === data.city.slots.size(), "invalid city slots");
		assert((data.tower === undefined) === (p.tower === undefined), "invalid tower");
		assert(typeIs(data.armory?.owned, "table") && p.armory.owned.size() === data.armory.owned.size(), "invalid armory");
		for (const id of ITEM_IDS) assert(itemCount(p.armory, id) === itemCount(data.armory, id), "invalid item count " + id);
		assert(typeIs(data.gear?.owned, "table") && p.gear.owned.size() === data.gear.owned.size(), "invalid gear");
		assert(typeIs(data.outfits?.owned, "table") && p.outfits.owned.size() === data.outfits.owned.size(), "invalid outfits");
	}
	return p;
}

function loadSave(key: string, raw: unknown): { profile: Profile; readOnly: boolean } {
	return { profile: checkedProfile(key, raw), readOnly: false };
}

function readLock(v: unknown): SessionLock | undefined {
	if (!typeIs(v, "table")) return undefined;
	const r = v as { [key: string]: unknown };
	const lock = r.sessionLock;
	if (!typeIs(lock, "table")) return undefined;
	const l = lock as { [key: string]: unknown };
	const jobId = l.jobId;
	const time = l.time;
	if (typeIs(jobId, "string") && typeIs(time, "number")) return { jobId, time };
	return undefined;
}

/** True when the lock belongs to this server. */
function lockIsOurs(lock: SessionLock | undefined, jobId: string): boolean {
	return lock !== undefined && lock.jobId === jobId;
}

/** True when the lock exists and was refreshed less than LOCK_TTL seconds ago. Callers also check !lockIsOurs. */
function lockIsFresh(lock: SessionLock | undefined, now: number): boolean {
	return lock !== undefined && now - lock.time < LOCK_TTL;
}

/** Copy of base (an old DataStore value or a snapshot) with the session lock set to lock. */
function withLock(base: unknown, lock: SessionLock | undefined): StoredSave {
	const stored = (typeIs(base, "table") ? { ...(base as Profile) } : {}) as StoredSave;
	stored.sessionLock = lock;
	return stored;
}

/**
 * One DataStore UpdateAsync with the retry rules. The transform runs inside UpdateAsync: it must not yield, and it
 * must overwrite (not accumulate) any state it sets, because it can run again on a conflict. Returning undefined cancels the write.
 */
function updateStore(key: string, transform: (old: unknown) => StoredSave | undefined): StoreResult {
	let lastErr = "";
	for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
		const [ok, res] = pcall(() => {
			openStore(STORE_NAME).UpdateAsync(key, (old: unknown) => $tuple(transform(old)));
		});
		if (ok) return { kind: "ok" };
		lastErr = tostring(res);
		if (attempt < ATTEMPTS) task.wait(RETRY_WAIT);
	}
	return { kind: "failed", err: lastErr };
}

/** Reads the save and takes the session lock in one UpdateAsync. busy = another server's fresh lock blocked it (nothing written). */
export function claimOnce(key: string, jobId: string, store = updateStore): ClaimResult {
	let seen: unknown = undefined;
	let busy = false;

	const r = store(key, (old: unknown) => {
		if (old !== undefined && !typeIs(old, "table")) error("invalid profile record");
		seen = old;
		busy = false;
		const now = os.time();
		const cur = readLock(old);
		if (old !== undefined && (old as StoredSave).sessionLock !== undefined && !cur) error("invalid session lock");
		if (lockIsFresh(cur, now) && !lockIsOurs(cur, jobId)) {
			busy = true;
			return undefined;
		}
		return withLock(old ?? defaultProfile(), { jobId, time: now });
	});
	if (r.kind !== "ok") return r;
	return { kind: "ok", value: seen, busy };
}

/** claimOnce, retried every LOCK_WAIT seconds while another server's fresh lock blocks it (LOCK_TRIES in total). */
function claimSession(key: string, jobId: string): ClaimResult {
	let result = claimOnce(key, jobId);
	for (let t = 2; t <= LOCK_TRIES && result.kind === "ok" && result.busy; t++) {
		task.wait(LOCK_WAIT);
		result = claimOnce(key, jobId);
	}
	return result;
}

/**
 * Writes the snapshot unless another server holds the lock (locked = true, nothing written). release = true writes
 * without a lock (the last save of this session); otherwise the lock is written with a refreshed time.
 */
export function writeSession(key: string, jobId: string, snapshot: Profile, release: boolean, store = updateStore): { result: StoreResult; locked: boolean } {
	let locked = false;

	const result = store(key, (old: unknown) => {
		locked = false;
		const cur = readLock(old);
		if (!lockIsOurs(cur, jobId)) {
			locked = true;
			return undefined;
		}
		if (release) return snapshot;
		return withLock(snapshot, { jobId, time: os.time() });
	});
	return { result, locked };
}

/** Clears our session lock and nothing else. Used when a load finishes after the player already left. */
function unlockStore(key: string, jobId: string): void {

	const r = updateStore(key, (old: unknown) => (lockIsOurs(readLock(old), jobId) ? withLock(old, undefined) : undefined));
	if (r.kind === "failed") warn("[profile] could not clear session lock: " + key + " " + r.err);
}

function fetchProfile(key: string, token: string): { profile: Profile; readOnly: boolean } {
	const result = claimSession(key, token);
	if (result.kind === "failed" || result.busy) {
		warn("[profile] cannot claim " + key + " " + (result.kind === "failed" ? result.err : "busy"));
		return { profile: defaultProfile(), readOnly: true };
	}
	return loadSave(key, result.value);
}

/** 把等級與流派同步成玩家屬性（LordLevel、LordClass），大廳頭銜（lobbyPlayers.server.ts）監聽這兩個屬性。 */
function syncLordAttributes(player: Player, p: Profile): void {
	player.SetAttribute("LordLevel", p.lordLevel);
	player.SetAttribute("LordXp", p.lordXp);
	player.SetAttribute("LordClass", p.lordClass);
	player.SetAttribute(PACK_ATTRIBUTE, p.starterPack);
	player.SetAttribute(TITLE_ATTRIBUTE, titleOf(p));
}

// Only this trio gets the original weapon skin bundle. Keep creator and GM permissions separate.
const founders = new Set<number>([
	9485349596, // johnnyliao77
	12057104072, // tim0515vcd
	12264132985, // Rblx_Sharp7568
]);
// 技能名單獨立於 GM、創作者與武器外觀權限。
const skillUsers = new Set<number>([9485349596, 12057104072, 12264132985, 12064414497]);
function grantGeneralSkills(userId: number, p: Profile): boolean {
	if (!skillUsers.has(userId)) return false;
	let changed = false;
	for (const def of SKILLS) {
		const quest = p.skillQuests[def.id];
		if (quest.claimed) continue;
		quest.count = def.goal;
		quest.claimed = true;
		changed = true;
	}
	return changed;
}

const founderBundle = SKIN_OFFERS.find(o => o.id === "bundle1")!;
function grantFounderSkins(userId: number, armory: Profile["armory"]) {
	return founders.has(userId) && grantSkins(armory, founderBundle);
}

/**
 * The creator owns every free item: general weapons and specials, gear. Runs at each load, so new items are included.
 * Paid outfits (Game Pass) are not written into the save: match.server.ts canWearOutfit lets the creator wear them anyway,
 * so the saved outfits list only ever holds real unlocks and purchases (and the purchase flow can be tested on this account).
 */
function applyCreatorGrant(player: Player, p: Profile): void {
	if (!isCreator(player)) return;
	let added = 0;
	const grant = <T extends string>(list: T[], id: T): void => {
		if (list.includes(id)) return;
		list.push(id);
		added++;
	};
	for (const d of RAW_CHARACTERS) {
		grant(p.owned.specials, d.id);
		grant(p.owned.weapons, d.id);
	}
	for (const w of ["lord_sword", "lord_spear", "lord_fan"]) grant(p.owned.weapons, w);
	for (const sp of ["whirl", "dragonspear", "featherfan"]) grant(p.owned.specials, sp);
	for (const g of GEAR) grant(p.gear.owned, g.id);
	if (added === 0) return;
	dirty.add(player);
	remotes.ProfileChanged.FireClient(player, p);
	print(`[profile] creator grant ${player.Name} +${added}`);
}

/**
 * Studio only: a Player with attribute DebugGrantAll = true gets every general's charId in owned.specials and owned.weapons.
 * The attribute is cleared, then the change is marked dirty and pushed to the client like any other change.
 */
function applyDebugGrant(player: Player, p: Profile): void {
	if (!RunService.IsStudio() || player.GetAttribute("DebugGrantAll") !== true) return;
	player.SetAttribute("DebugGrantAll", undefined);
	for (const d of RAW_CHARACTERS) {
		if (!p.owned.specials.includes(d.id)) p.owned.specials.push(d.id);
		if (!p.owned.weapons.includes(d.id)) p.owned.weapons.push(d.id);
	}
	dirty.add(player);
	remotes.ProfileChanged.FireClient(player, p);
	syncLordAttributes(player, p);
	print(`[profile] debug grant all ${player.Name}`);
}

/**
 * Studio only: a Player with attribute DebugLordLevel = n (number) gets lordLevel n (clamped to 1..30) and lordXp 0.
 * The attribute is cleared, then the change is marked dirty and pushed to the client.
 */
function applyDebugLordLevel(player: Player, p: Profile): void {
	if (!RunService.IsStudio()) return;
	const raw = player.GetAttribute("DebugLordLevel");
	if (!typeIs(raw, "number")) return;
	player.SetAttribute("DebugLordLevel", undefined);
	p.lordLevel = math.clamp(math.floor(raw), 1, LORD_MAX_LEVEL);
	p.lordXp = 0;
	dirty.add(player);
	remotes.ProfileChanged.FireClient(player, p);
	syncLordAttributes(player, p);
	print(`[profile] debug lord level ${player.Name} -> ${p.lordLevel}`);
}

/** Whether saves go to the simulated store (Studio only). */
export function isMemoryMode(): boolean {
	return SIMULATED;
}

/** Runs before a player's save is released (PlayerRemoving and server close). May yield. Set by stealService.ts. */
const releaseHooks: ((player: Player, checkpoint: () => boolean) => void)[] = [];

export function onBeforeRelease(fn: (player: Player, checkpoint: () => boolean) => void): void {
	releaseHooks.push(fn);
}

/** Studio only: whether the first player of this session has already taken the DebugQuickStart value. */
let debugQuickStartTaken = false;

/**
 * Studio only: Workspace attribute DebugQuickStart = N (number). The first player whose profile loads gets N cleared story
 * stages, every later player gets max(0, N-1). Missing country / starter / class are filled with the first valid choice,
 * the tutorial and the first n stages (ids 1..) are marked cleared. The Workspace attribute is not cleared.
 */
function applyDebugQuickStart(player: Player, p: Profile): void {
	if (!RunService.IsStudio()) return;
	const raw = Workspace.GetAttribute("DebugQuickStart");
	if (!typeIs(raw, "number")) return;
	const base = math.max(0, math.floor(raw));
	const n = debugQuickStartTaken ? math.max(0, base - 1) : base;
	debugQuickStartTaken = true;

	const country: Country = p.country ?? "shu";
	p.country = country;
	if (p.starter === undefined) p.starter = STARTERS[country][0];
	if (p.lordClass === undefined) chooseClassGear(p, LORD_CLASSES[0]);
	const tutorialKey = clearedKey(TUTORIAL_STAGE_ID);
	if (!p.cleared.includes(tutorialKey)) p.cleared.push(tutorialKey);

	const last = math.min(n, LAST_STAGE_ID);
	for (let id = 1; id <= last; id++) {
		const key = clearedKey(id);
		if (!p.cleared.includes(key)) p.cleared.push(key);
	}
	dirty.add(player);
	remotes.ProfileChanged.FireClient(player, p);
	syncLordAttributes(player, p);
	print(`[profile] debug quick start ${player.Name} cleared=${last}`);
}

/**
 * Generals being stolen (搬運中): uid -> the thief's UserId. Their city slots are frozen: settleIncome pays them nothing and
 * only moves their settle time to now. The save keeps them in the owner's slots until delivery (stealService.ts decides
 * when the carry starts and ends).
 */
const carried = new Map<string, number>();

export function freezeCarried(uid: string, holderId: number): void {
	carried.set(uid, holderId);
}

export function releaseCarried(uid: string): void {
	carried.delete(uid);
}

export function isCarried(uid: string): boolean {
	return carried.has(uid);
}

/** True when userId is carrying a general right now. */
export function isHolding(userId: number): boolean {
	for (const [, holderId] of carried) {
		if (holderId === userId) return true;
	}
	return false;
}

/** Online play time: when each player's playSeconds was last settled (os.time). No entry yet = the first settle of the session. */
const playMark = new Map<Player, number>();

function elapsedPlaySeconds(mark: number | undefined, now: number): number {
	return mark === undefined ? 0 : math.max(0, now - mark);
}

/** Read without settling city income or advancing the session mark. */
export function currentPlaySeconds(player: Player): number {
	return (cache.get(player)?.playSeconds ?? 0) + elapsedPlaySeconds(playMark.get(player), os.time());
}

/** Gold a city earned while the player was offline, kept until the client asks for the roster (see takeOfflineIncome). */
const offlineGain = new Map<Player, { gold: number; seconds: number }>();

/**
 * Settles the cached profile's city up to now: the gold goes into coins, the slots keep their remainders, and playSeconds
 * grows by the time since the last settle. The first settle of a session adds no play time, so offline time never counts.
 * Returns the gold earned and the longest settle gap in seconds (capped at OFFLINE_CAP_SEC). A read-only profile earns
 * nothing (it could not be saved). Does not yield.
 */
export function settleIncome(player: Player): { gold: number; seconds: number } {
	if (!cache.has(player) || readOnly.has(player)) return { gold: 0, seconds: 0 };
	const now = os.time();
	const mark = playMark.get(player);
	playMark.set(player, now);
	let gold = 0;
	let seconds = 0;
	updateProfile(player, (p) => {
		for (const s of p.city.slots) seconds = math.max(seconds, math.min(math.max(0, now - s.settledAt), OFFLINE_CAP_SEC));
		// A general being stolen earns nothing: its slot only moves its settle time up to now (no gold, remainder kept).
		const slots: CitySlot[] = [];
		for (const s of p.city.slots) {
			if (isCarried(s.uid)) {
				slots.push({ uid: s.uid, settledAt: math.max(now, s.settledAt), remainder: s.remainder });
				continue;
			}
			const r = settleSlot(s, now, slotUnitsPerSec(p.generals, s.uid));
			gold += r.gold;
			slots.push(r.slot);
		}
		p.city = { slots };
		p.coins += gold;
		p.playSeconds += elapsedPlaySeconds(mark, now);
	});
	return { gold, seconds };
}

/** The offline gold recorded when this player's profile loaded. Taken once; undefined when there was none. */
export function takeOfflineIncome(player: Player): { gold: number; seconds: number } | undefined {
	const off = offlineGain.get(player);
	offlineGain.delete(player);
	return off;
}

/** Loads (or returns the cached) profile for a player. Yields while loading. */
export function loadProfile(player: Player): Profile {
	const cached = cache.get(player);
	if (cached !== undefined) {
		applyDebugGrant(player, cached);
		applyDebugLordLevel(player, cached);
		return cached;
	}
	while (loading.has(player)) task.wait(0.1);
	const again = cache.get(player);
	if (again !== undefined) return again;

	if (closing || player.Parent !== Players || readOnly.has(player)) return defaultProfile();
	loading.add(player);
	const token = game.GetService("HttpService").GenerateGUID(false);
	const key = keyFor(player);
	const [ok, fetched] = pcall(() => {
		const data = fetchProfile(key, token);
		if (data.readOnly) return data;
		if (!settleOnJoin(player, data.profile)) error("transfer ledger unavailable");
		// Recovery can span several stores. Recheck ownership before exposing the inventory.
		const saved = writeSession(key, token, checkedProfile(key, data.profile), false);
		if (saved.locked || saved.result.kind !== "ok") error("session lost during recovery");
		return data;
	});
	if (!ok || fetched.readOnly || closing || player.Parent !== Players) {
		if (!ok) warn("[profile] load aborted", key, fetched);
		if (player.Parent === Players) {
			readOnly.add(player);
			player.Kick("存檔暫時無法安全載入。若剛斷線或被中斷，請等 3 分鐘再重新加入。");
		}
		unlockStore(key, token);
		loading.delete(player);
		return defaultProfile();
	}
	sessions.set(player, token);
	loading.delete(player);
	if (grantGeneralSkills(player.UserId, fetched.profile)) dirty.add(player);
	applyDebugQuickStart(player, fetched.profile);
	recordCollection(fetched.profile);
	if (grantFounderSkins(player.UserId, fetched.profile.armory)) dirty.add(player);
	cache.set(player, fetched.profile);
	syncLordAttributes(player, fetched.profile);
	applyCreatorGrant(player, fetched.profile);
	applyDebugGrant(player, fetched.profile);
	applyDebugLordLevel(player, fetched.profile);
	// Offline income: the city earned gold since its last settle (capped). It is saved at once, so the settle time and
	// the gold reach the save together and a relog cannot pay the same time twice.
	const off = settleIncome(player);
	if (off.gold > 0) offlineGain.set(player, off);
	if (off.seconds > 0) saveProfile(player);
	return fetched.profile;
}

/** Cached profile, or undefined if not loaded yet. */
export function getProfile(player: Player): Profile | undefined {
	return cache.get(player);
}

/** Do not sell items when a failed load or lost lock has made the profile read-only. */
export function canShop(player: Player): boolean {
	return cache.has(player) && !readOnly.has(player) && !releasing.has(player) && !closing;
}

/** Both sides checkpoint before delivery. An ambiguous claim must be reconciled before either side can spend. */
export function suspendProfile(player: Player): void {
	if (!cache.has(player)) return;
	readOnly.add(player);
	// The lock is left to expire (LOCK_TTL) on purpose: a late ledger write must land before either side loads again.
	if (player.Parent === Players) player.Kick("武將歸屬確認中，請等 3 分鐘再重新加入，武將不會消失。");
}

/** Mutates the cached profile, marks it dirty and notifies the client. Loads first if needed (yields). */
export function updateProfile(player: Player, mutator: (p: Profile) => void, preserveSalvage = false): Profile {
	let p = cache.get(player);
	if (p === undefined) p = loadProfile(player);
	const before = p.generals;
	if (readOnly.has(player) || cache.get(player) !== p) return p;
	mutator(p);
	if (p.companionId !== undefined) {
		const active = p.generals.find((g) => g.instanceId === p!.companionId);
		if (!active || p.city.slots.some((s) => s.uid === active.uid)) p.companionId = undefined;
	}
	if (before !== p.generals) {
		const oldVersions = new Map<string, string>();
		for (const g of before) oldVersions.set(g.uid, g.mutationId);
		for (const g of p.generals) {
			const old = oldVersions.get(g.uid);
			if (!preserveSalvage && old !== undefined && old !== g.mutationId) g.salvageValue = standardSalvage(g.mutationId);
		}
		recordCollection(p);
	}
	if (cache.get(player) === p) {
		dirty.add(player);
		if (player.Parent === Players && !releasing.has(player)) {
			remotes.ProfileChanged.FireClient(player, p);
			syncLordAttributes(player, p);
		}
	}
	return p;
}

/** Saves the cached profile. release = true also drops our session lock (the last save of this session). Yields. */
function persistProfile(player: Player, release: boolean): boolean {
	const p = cache.get(player);
	if (p === undefined) return false;
	if (readOnly.has(player)) {
		warn("[profile] not saved (load failed this session, read-only): " + player.Name);
		return false;
	}
	const key = keyFor(player);
	const token = sessions.get(player);
	if (!token) return false;
	const snapshot = copyProfile(p);
	checkedProfile(key, snapshot);
	dirty.delete(player);
	const written = writeSession(key, token, snapshot, release);
	if (written.locked) {
		readOnly.add(player);
		warn("[profile] lock lost", key);
		if (player.Parent === Players) player.Kick("存檔連線已變更，請重新加入。");
	} else if (written.result.kind === "failed") {
		dirty.add(player);
		warn("[profile] save failed", key, written.result.err);
		// Disconnect after retries. PlayerRemoving makes a final attempt while we still own the lock.
		if (!release && player.Parent === Players) player.Kick("存檔連線中斷，最近進度可能未保存。請稍後重新加入。");
	}
	return !written.locked && written.result.kind === "ok";
}

/** Best-effort save of the cached profile. Yields. */
export function saveProfile(player: Player): boolean {
	while (saving.has(player) && !releasing.has(player)) task.wait();
	if (releasing.has(player) || !cache.has(player)) return false;
	saving.add(player);
	const [ok, result] = pcall(() => persistProfile(player, false));
	saving.delete(player);
	if (!ok) {
		warn("[profile] save error", result);
		if (player.Parent === Players) player.Kick("無法安全保存進度，請稍後重新加入。");
	}
	return ok && result === true;
}

export function releaseProfile(player: Player): void {
	if (releasing.has(player)) {
		while (releasing.has(player)) task.wait();
		return;
	}
	if (!cache.has(player)) {
		readOnly.delete(player);
		return;
	}
	releasing.add(player);
	while (saving.has(player)) task.wait();
	for (const fn of releaseHooks) {
		const [ok, err] = pcall(() => fn(player, () => persistProfile(player, false)));
		if (!ok) warn("[profile] release hook failed", err);
	}
	const [ok, err] = pcall(() => {
		settleIncome(player);
		persistProfile(player, true);
	});
	if (!ok) warn("[profile] final save error", err);
	cache.delete(player);
	sessions.delete(player);
	dirty.delete(player);
	readOnly.delete(player);
	playMark.delete(player);
	offlineGain.delete(player);
	releasing.delete(player);
}

// Autosave every cached profile each AUTOSAVE_INTERVAL seconds (not only dirty ones: the save also refreshes
// the session lock, so an idle player's lock must not expire while they are still on this server).
task.spawn(() => {
	while (true) {
		task.wait(AUTOSAVE_INTERVAL);
		const list: Player[] = [];
		for (const [p] of cache) {
			// Left while still loading: release it, or its refreshed lock would keep the player out of every other server.
			if (p.Parent !== Players) task.spawn(releaseProfile, p);
			else if (!readOnly.has(p)) list.push(p);
		}
		for (const p of list) task.spawn(() => saveProfile(p));
	}
});

// Save every cached profile on server shutdown, in parallel, waiting up to BIND_TO_CLOSE_TIMEOUT seconds.
game.BindToClose(() => {
	closing = true;
	const list: Player[] = [];
	for (const [p] of cache) list.push(p);
	let pending = list.size();
	for (const p of list) {
		task.spawn(() => {
			releaseProfile(p);
			pending--;
		});
	}
	const start = os.clock();
	while ((pending > 0 || !loading.isEmpty()) && os.clock() - start < BIND_TO_CLOSE_TIMEOUT) task.wait(0.2);
});

/**
 * Studio self-test for the v4 -> v5 migration and the save clean-up. Runs with require, needs no DataStore. Returns one
 * message per failed check (an empty array means all passed).
 */
export function selfTestMigrate(): string[] {
	const fails: string[] = [];
	const expect = (ok: boolean, name: string): void => {
		if (!ok) fails.push(name);
	};
	for (const id of [9485349596, 12057104072, 12264132985]) {
		const bag = sanitizeArmory({ skins: ["eastWind"], wearing: { fan: "eastWind" } });
		expect(grantFounderSkins(id, bag) && !grantFounderSkins(id, bag), "founder grant once " + id);
		expect(bag.skins!.size() === 3 && bag.wearing?.fan === "eastWind" && !bag.wearing.sword, "founder choices " + id);
	}
	for (const id of [9485349596, 12057104072, 12264132985, 12064414497]) {
		const save = defaultProfile();
		advanceSkill(save.skillQuests, "fan");
		expect(grantGeneralSkills(id, save) && !grantGeneralSkills(id, save), "skill grant once " + id);
		const loaded = sanitizeProfile(save);
		expect(SKILLS.every(d => loaded.skillQuests[d.id].claimed), "skill grant persists " + id);
	}
	const regular = defaultProfile();
	advanceSkill(regular.skillQuests, "fan");
	expect(!grantGeneralSkills(1, regular) && regular.skillQuests.fan.count === 1 &&
		SKILLS.every(d => !regular.skillQuests[d.id].claimed), "ordinary skill progress unchanged");
	const ordinary = sanitizeArmory({});
	expect(!grantFounderSkins(1, ordinary) && ordinary.skins!.size() === 0, "no founder skins for other players");
	const skins = sanitizeArmory({ wearing: { fan: "eastWind" }, skins: ["bad"] });
	const one = SKIN_OFFERS.find(o => o.id === "saltedFish")!;
	const all = SKIN_OFFERS.find(o => o.id === "bundle1")!;
	useSkin(skins, "sword", "saltedFish");
	expect(!skins.wearing?.fan && !skins.wearing?.sword, "unowned skins rejected");
	expect(grantSkins(skins, one) && skins.skins!.size() === 1 && !skins.wearing?.sword, "unlock only");
	useSkin(skins, "sword", "saltedFish");
	expect(grantSkins(skins, all) && !grantSkins(skins, all), "bundle granted once");
	useSkin(skins, "sword", "eastWind");
	useSkin(skins, "fan", "eastWind");
	const skinSave = sanitizeArmory(skins);
	expect(skinSave.skins!.size() === 3 && skinSave.wearing?.sword === "saltedFish" && !skinSave.wearing.spear, "preserve skin choices");
	useSkin(skinSave, "sword", "");
	expect(!skinSave.wearing?.sword && skinSave.wearing?.fan === "eastWind", "restore original independently");
	/** Deep equality of two saves (tables compared key by key). */
	const same = (a: unknown, b: unknown): boolean => {
		if (!typeIs(a, "table") || !typeIs(b, "table")) return a === b;
		const x = a as Record<string, unknown>;
		const y = b as Record<string, unknown>;
		for (const [k, v] of pairs(x)) {
			if (!same(v, y[k as string])) return false;
		}
		for (const [k] of pairs(y)) {
			if (x[k as string] === undefined) return false;
		}
		return true;
	};

	const tips = sanitizeProfile({ ...defaultProfile(), seenTips: ["heal", "unknown", "heal", "full", 0] });
	expect(same(tips.seenTips, ["heal", "full"]), "軍師提示僅保留有效項目並去重");
	expect(same(sanitizeProfile(tips).seenTips, tips.seenTips), "重新登入保留已看過的軍師提示");
	expect(same(sanitizeProfile({ ...defaultProfile(), seenTips: false }).seenTips, []), "缺少有效提示紀錄可正常載入");

	const now = 5000;
	const v4: Record<string, unknown> = {
		version: 4,
		country: "shu",
		lordLevel: 3,
		lordXp: 10,
		coins: 77,
		recruited: ["guanyu", "zhangfei"],
		cleared: ["0"],
		owned: { weapons: [], specials: [] },
		loadout: {},
		generals: [
			{ uid: "g1", charId: "guanyu", bound: true, gotAt: 100 },
			{ uid: "g2", charId: "zhangfei", bound: false, gotAt: 200 },
			{ uid: "g3", charId: "zhaoyun", bound: false, gotAt: 300 },
			{ uid: "g4", charId: "machao", bound: false, gotAt: 400 },
		],
		city: { slots: ["g2", "ghost", "g1", "g2", "g3", "g4"], lastCollect: 1234 },
		revenge: [],
		raids: [],
	};

	// Migrate once, twice, and again later: the same save every time.
	const m1 = migrateV4toV5(v4, now);
	expect(same(m1, migrateV4toV5(m1, now)), "migrate: running it a second time gives the same save");
	expect(same(m1, migrateV4toV5(m1, now + 999)), "migrate: running it later keeps the same save (settle times are kept)");
	expect(same(m1, migrateV4toV5(v4, now)), "migrate: the same input gives the same output");
	expect(migrateV4toV5(undefined, now) === undefined, "migrate: a nil save stays nil");

	const p1 = sanitizeProfile(m1);
	expect(p1.version === PROFILE_VERSION && p1.coins === 77 && p1.playSeconds === 0, "migrate: current version, gold (coins) kept, playSeconds 0");
	expect(
		p1.city.slots.size() === 3 &&
			p1.city.slots[0].uid === "g2" &&
			p1.city.slots[1].uid === "g1" &&
			p1.city.slots[2].uid === "g3",
		"migrate: slot order kept; ghost, the repeated g2 and the 4th slot are dropped",
	);
	expect(
		p1.city.slots.every((s) => s.settledAt === now && s.remainder === 0),
		"migrate: slots start at now with remainder 0 (the old lastCollect time is not paid out)",
	);
	expect(
		p1.generals.every((g) => g.instanceId === g.uid && g.mutationId === "normal" && g.isStarter === g.bound),
		"migrate: every general gets instanceId = uid, mutationId normal and isStarter = bound",
	);
	expect(p1.generals[0].bound === true && p1.generals[0].isStarter === true, "migrate: the bound general stays bound");

	expect(
		isEmptyCounts(p1.mutationBars) && isEmptyCounts(p1.fragments),
		"migrate: an old save has no mutation bars or fragments (both empty)",
	);

	expect(p1.slotCapacity === 3 && sanitizeProfile({ ...p1, slotCapacity: 99 }).slotCapacity === 3, "capacity: default and invalid");
	const expanded = copyProfile(p1);
	expanded.slotCapacity = 4;
	expanded.city.slots.push({ uid: "g4", settledAt: now, remainder: 25 });
	const reloaded = migrateProfile("qa", expanded, now + 60);
	expect(reloaded.slotCapacity === 4 && reloaded.city.slots[3]?.remainder === 25, "capacity: reload preserves paid slot");
	expanded.city.slots = [];
	expect(sanitizeProfile(expanded).slotCapacity === 4, "capacity: recall keeps unlock");

	// A version 5 save with broken slots is cleaned up and stays the same on a second run.
	const v5bad: Record<string, unknown> = {
		version: 5,
		coins: 0,
		generals: v4.generals,
		city: {
			slots: [
				{ uid: "g1", settledAt: 100, remainder: 50 },
				{ uid: "ghost", settledAt: 1, remainder: 0 },
				{ uid: "g1", settledAt: 2, remainder: 0 },
				{ uid: "g2", settledAt: 100, remainder: 5000 },
				{ uid: "g3", settledAt: 100, remainder: 0 },
				{ uid: "g4", settledAt: 100, remainder: 0 },
			],
		},
		playSeconds: 42,
	};
	const b1 = migrateV4toV5(v5bad, now);
	const bp = sanitizeProfile(b1);
	expect(
		bp.city.slots.size() === 3 && bp.city.slots[0].uid === "g1" && bp.city.slots[0].settledAt === 100 && bp.city.slots[0].remainder === 50,
		"clean-up: a valid v5 slot keeps its settledAt and remainder",
	);
	expect(
		bp.city.slots[1].uid === "g2" && bp.city.slots[1].remainder === 0 && bp.city.slots[2].uid === "g3",
		"clean-up: ghost and repeated uids dropped, a remainder of 120 or more reset to 0, at most 3 slots",
	);
	expect(bp.playSeconds + elapsedPlaySeconds(undefined, 9000) === 42, "rejoin: no offline time");
	expect(bp.playSeconds + elapsedPlaySeconds(9000, 9557) === 599, "rejoin: saved time plus session");
	expect(elapsedPlaySeconds(9000, 8999) === 0, "play time: clock moved back");
	expect(bp.playSeconds === 42, "clean-up: playSeconds kept");
	const arm = ARMS[0].id;
	const legacy = {
		...v5bad, generals: [
			{ uid: "base", charId: "guanyu", bound: true, gotAt: 123, mutationId: "gold" },
			{ uid: "other", charId: "zhaoyun", bound: false, gotAt: 456, mutationId: "demon" },
		],
		armory: { owned: [arm], equipped: arm }, coins: 789, tutorialGoldPaid: true, cleared: ["tutorial"],
		mutationBars: { guanyu: 50, zhaoyun: 51 }, fragments: { guanyu: 3, zhaoyun: 4 },
	};
	const upgraded = migrateProfile("test", legacy, now);
	expect(upgraded.version === 6 && upgraded.generals.size() === 103 && upgraded.shards.common === 7 &&
		isEmptyCounts(upgraded.mutationBars) && isEmptyCounts(upgraded.fragments), "v6: full overflow conversion");
	expect(upgraded.generals[0].isStarter && upgraded.generals[0].acquiredAt === 123 &&
		upgraded.generals[0].salvageValue === 50 && upgraded.generals[1].salvageValue === 1250 &&
		upgraded.generals.filter((g) => g.charId === "guanyu" && g.mutationId === "normal").size() === 50 &&
		upgraded.discovered.includes("zhaoyun:demon"), "v6: provenance, collection and values");
	expect(upgraded.coins === 789 && upgraded.armory.equipped === arm && upgraded.tutorialGoldPaid &&
		upgraded.cleared[0] === "tutorial", "v6: progress kept");
	expect(same(upgraded, migrateProfile("test", legacy, now + 1)) &&
		same(upgraded, migrateProfile("test", upgraded, now + 1)), "v6: deterministic conversion and reload");
	const transitional = checkedProfile("test", { ...upgraded, mutationBars: { guanyu: 1 }, fragments: { guanyu: 2 } });
	expect(transitional.generals.size() === upgraded.generals.size() + 1 && transitional.shards.common === upgraded.shards.common + 2 &&
		same(transitional, migrateProfile("test", transitional, now)), "capture: settle transitional v6 once");
	const retired = copyProfile(upgraded);
	retired.generals[0].mutationId = "holy";
	retired.generals[0].salvageValue = 173;
	retired.discovered = ["guanyu:holy", "guanyu:thunder"];
	const restored = migrateProfile("test", retired, now);
	expect(restored.generals[0].mutationId === "thunder" && restored.generals[0].salvageValue === 173 &&
		!restored.discovered.includes("guanyu:holy") && restored.discovered.filter((key) => key === "guanyu:thunder").size() === 1 &&
		same(restored, migrateProfile("test", restored, now)), "retired tier keeps value on reload");
	upgraded.capturePity.rare = 8;
	upgraded.dailyStealCount = 2;
	upgraded.starterPack = true;
	expect(upgraded.tower === undefined, "tower: an older save has none");
	upgraded.tower = { hp: 0 };
	expect(checkedProfile("test", copyProfile(upgraded)).tower?.hp === 0, "tower: a broken one stays broken");
	upgraded.tower = { hp: 73.5 };
	upgraded.companionId = "other";
	upgraded.nextLegendaryCaptureAt = 10000;
	const quests = upgraded.skillQuests;
	expect(!claimSkill(quests, "fan"), "skill: locked");
	for (let i = 0; i < 6; i++) advanceSkill(quests, "fan");
	expect(quests.fan.count === 5 && claimSkill(quests, "fan") && !claimSkill(quests, "fan"), "skill: cap and claim once");
	upgraded.generals[0].skill = "fan";
	const snapshot = copyProfile(upgraded);
	snapshot.generals[1].skill = "flying";
	advanceSkill(snapshot.skillQuests, "flying");
	expect(quests.flying.count === 0 && !sanitizeProfile(snapshot).generals[1].skill, "skill: isolated copy and locked skill");
	upgraded.generals[1] = { ...upgraded.generals[1], acquiredSource: "steal", previousOwnerId: 5,
		stolenAt: 456, mergeUnlockAt: 1056, preTheftSalvageValue: 1250, salvageValue: 625, isLocked: true };
	expect(same(upgraded, migrateProfile("test", copyProfile(upgraded), now)), "v6: snapshot roundtrip");
	const bad = { ...legacy, mutationBars: { invalid: 1 } };
	const [ok] = pcall(() => migrateProfile("test", bad, now));
	expect(!ok && bad.generals.size() === 2 && bad.fragments.guanyu === 3 && bad.mutationBars.invalid === 1,
		"v6: failed conversion leaves input intact");

	expect(same(b1, migrateV4toV5(b1, now)), "migrate: a version 5 save gives the same result when migrated again");

	return fails;
}

// Simulate two logins against one isolated record without connecting to a live DataStore.
export function selfTestSessions(): string[] {
	const fails: string[] = [];
	let row: StoredSave = defaultProfile();
	row.coins = 27;
	const store: typeof updateStore = (_, transform) => {
		const value = transform(row);
		if (value) row = value;
		return { kind: "ok" };
	};
	const valid = defaultProfile();
	valid.coins = 189;
	valid.armory.potions = 3;
	valid.armory.items = { scroll: 2, guard: 1 };
	valid.armory.quick = ["guard", "", "potion", "", "scroll"];
	valid.armory.owned = [ARMS[0].id];
	valid.armory.equipped = ARMS[0].id;
	valid.generals = ["xuchu", "zhangliao"].map((charId) => ({
		charId, uid: charId, instanceId: charId, mutationId: "normal", bound: false, isStarter: false, gotAt: 1,
	}));
	valid.city.slots.push({uid: "xuchu", settledAt: 100, remainder: 1});
	valid.companionId = "zhangliao";
	const again = checkedProfile("test", copyProfile(valid));
	if (again.coins !== 189 || again.armory.potions !== 3 || again.armory.items?.scroll !== 2 || again.armory.items?.guard !== 1 ||
		again.armory.quick?.join(",") !== "guard,,potion,,scroll" || again.armory.equipped !== ARMS[0].id ||
		again.companionId !== "zhangliao" || again.city.slots[0]?.uid !== "xuchu") fails.push("inventory round trip");
	const damaged = defaultProfile();
	damaged.coins = -1;
	const [accepted] = pcall(() => checkedProfile("test", damaged));
	if (accepted) fails.push("invalid balance");
	const badReceipt = defaultProfile();
	badReceipt.receipts.invalid = -1;
	const [acceptedReceipt] = pcall(() => checkedProfile("test", badReceipt));
	if (acceptedReceipt) fails.push("invalid receipt");
	const a = claimOnce("test", "a", store);
	const b = claimOnce("test", "b", store);
	if (a.kind !== "ok" || a.busy || b.kind !== "ok" || !b.busy) fails.push("collision");
	const snapshot = defaultProfile();
	snapshot.coins = 81;
	if (!writeSession("test", "b", snapshot, false, store).locked || row.coins !== 27) fails.push("foreign write");
	if (writeSession("test", "a", snapshot, true, store).locked || row.sessionLock || tonumber(row.coins) !== 81) fails.push("release");
	if (!writeSession("test", "a", defaultProfile(), false, store).locked || tonumber(row.coins) !== 81) fails.push("late save");
	row = withLock(row, { jobId: "a", time: os.time() - LOCK_TTL - 1 });
	const takeover = claimOnce("test", "b", store);
	if (takeover.kind !== "ok" || takeover.busy || !writeSession("test", "a", snapshot, true, store).locked) fails.push("expired lock");
	const failed = writeSession("test", "b", snapshot, false, () => ({ kind: "failed", err: "API unavailable" }));
	if (failed.result.kind !== "failed" || SIMULATED !== RunService.IsStudio()) fails.push("store failure");
	return fails;
}
