// Server-side save data for player profiles. DataStore with in-memory fallback (Studio / unpublished place).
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
import { CITY_SLOTS, isCharId, MAX_GENERALS, MAX_RAIDS, MAX_REVENGE, type CitySave, type OwnedGeneral, type RaidEntry, type RaidKind, type RevengeToken } from "shared/city";

const DataStoreService = game.GetService("DataStoreService");
const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");

const STORE_NAME = "SanguoProfile_v1";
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
const memoryStore = new Map<string, Profile>();
let memoryMode = false;

type StoreResult = { kind: "ok" } | { kind: "unavailable"; err: string } | { kind: "failed"; err: string };
type ClaimResult =
	| { kind: "ok"; value: unknown; busy: boolean }
	| { kind: "unavailable"; err: string }
	| { kind: "failed"; err: string };

/** Session lock stored with the save: the server (game.JobId) that has the profile, and when its lock was last refreshed. */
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
		recruited: [...p.recruited],
		cleared: [...p.cleared],
		owned: { weapons: [...p.owned.weapons], specials: [...p.owned.specials] },
		loadout: { ...p.loadout },
		cosmetics: p.cosmetics === undefined ? undefined : { auto: p.cosmetics.auto, picks: { ...p.cosmetics.picks } },
		gear: { owned: [...p.gear.owned], pieces: p.gear.pieces === undefined ? undefined : { ...p.gear.pieces } },
		generals: p.generals.map((g) => ({ ...g })),
		city: { slots: [...p.city.slots], lastCollect: p.city.lastCollect },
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

/**
 * Owned generals: a valid charId and a unique non-empty uid per entry, at most one bound (a second bound entry is kept
 * as unbound), at most MAX_GENERALS. A save with no generals list (v3 or older) gets each recruited charId as an
 * unbound general.
 */
function sanitizeGenerals(raw: unknown, recruited: string[]): OwnedGeneral[] {
	const entries: unknown[] = typeIs(raw, "table")
		? (raw as unknown[])
		: recruited.map((charId) => ({ uid: "legacy_" + charId, charId, bound: false, gotAt: 0 }));
	const out: OwnedGeneral[] = [];
	let hasBound = false;
	for (const x of entries) {
		if (out.size() >= MAX_GENERALS) break;
		if (!typeIs(x, "table")) continue;
		const e = x as { [key: string]: unknown };
		const uid = e.uid;
		const charId = e.charId;
		if (!typeIs(uid, "string") || uid === "" || !typeIs(charId, "string") || !isCharId(charId)) continue;
		if (out.some((g) => g.uid === uid)) continue;
		const bound = e.bound === true && !hasBound;
		if (bound) hasBound = true;
		out.push({ uid, charId, bound, gotAt: wholeNumber(e.gotAt) ?? 0 });
	}
	return out;
}

/** City: up to CITY_SLOTS slots holding uids of owned generals (no duplicates). lastCollect is a whole number, 0 = not started. */
function sanitizeCity(raw: unknown, generals: OwnedGeneral[]): CitySave {
	const out: CitySave = { slots: [], lastCollect: 0 };
	if (!typeIs(raw, "table")) return out;
	const r = raw as { [key: string]: unknown };
	out.lastCollect = wholeNumber(r.lastCollect) ?? 0;
	for (const uid of asStringArray(r.slots)) {
		if (out.slots.size() >= CITY_SLOTS) break;
		if (generals.some((g) => g.uid === uid) && !out.slots.includes(uid)) out.slots.push(uid);
	}
	return out;
}

/** Revenge tokens: entries with every field valid, latest MAX_REVENGE kept. */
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
			out.push({ thiefId, thiefName, generalUid, charId, at });
		}
	}
	return keepLatest(out, MAX_REVENGE);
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

/** Fills missing fields from defaults and replaces invalid ones, then settles the lord's class and loadout (old saves
 *  are migrated here). Never throws. */
function sanitizeProfile(raw: unknown): Profile {
	const d = defaultProfile();
	if (!typeIs(raw, "table")) return d;
	const r = raw as { [key: string]: unknown };
	const starter = r.starter;
	const owned = typeIs(r.owned, "table") ? (r.owned as { [key: string]: unknown }) : {};
	const loadout = typeIs(r.loadout, "table") ? (r.loadout as { [key: string]: unknown }) : {};
	const recruited = asStringArray(r.recruited);
	const generals = sanitizeGenerals(r.generals, recruited);
	const p: Profile = {
		version: PROFILE_VERSION,
		country: parseCountry(r.country),
		starter: typeIs(starter, "string") ? starter : undefined,
		lordLevel: asNumber(r.lordLevel, d.lordLevel, 1),
		lordXp: asNumber(r.lordXp, d.lordXp, 0),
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
		gear: sanitizeGear(r.gear),
		generals,
		city: sanitizeCity(r.city, generals),
		revenge: sanitizeRevenge(r.revenge),
		raids: sanitizeRaids(r.raids),
	};
	settleLoadout(p);
	return p;
}

/** Switches the session to in-memory profiles. Warns only on the first switch. */
function enterMemoryMode(err: string): void {
	if (memoryMode) return;
	memoryMode = true;
	warn("[profile] DataStore unavailable, using in-memory profiles: " + err);
}

function hasText(s: string, needle: string): boolean {
	const [start] = string.find(s, needle, 1, true);
	return start !== undefined;
}

function isUnavailableError(err: string): boolean {
	return hasText(err, "API") || hasText(err, "Studio") || hasText(err, "publish");
}

/** Parses the lock out of a raw DataStore value. A malformed lock counts as no lock. */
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
			DataStoreService.GetDataStore(STORE_NAME).UpdateAsync<unknown, StoredSave>(
				key,
				(old: unknown) => transform(old) as unknown as LuaTuple<[StoredSave]>,
			);
		});
		if (ok) return { kind: "ok" };
		lastErr = tostring(res);
		if (attempt === 1 && isUnavailableError(lastErr)) return { kind: "unavailable", err: lastErr };
		if (attempt < ATTEMPTS) task.wait(RETRY_WAIT);
	}
	return { kind: "failed", err: lastErr };
}

/** Reads the save and takes the session lock in one UpdateAsync. busy = another server's fresh lock blocked it (nothing written). */
function claimOnce(key: string): ClaimResult {
	let seen: unknown = undefined;
	let busy = false;
	const jobId = game.JobId;
	const r = updateStore(key, (old: unknown) => {
		seen = old;
		busy = false;
		const now = os.time();
		const cur = readLock(old);
		if (lockIsFresh(cur, now) && !lockIsOurs(cur, jobId)) {
			busy = true;
			return undefined;
		}
		return withLock(old, { jobId, time: now });
	});
	if (r.kind !== "ok") return r;
	return { kind: "ok", value: seen, busy };
}

/** claimOnce, retried every LOCK_WAIT seconds while another server's fresh lock blocks it (LOCK_TRIES in total). */
function claimSession(key: string): ClaimResult {
	let result = claimOnce(key);
	for (let t = 2; t <= LOCK_TRIES && result.kind === "ok" && result.busy; t++) {
		task.wait(LOCK_WAIT);
		result = claimOnce(key);
	}
	return result;
}

/**
 * Writes the snapshot unless another server holds the lock (locked = true, nothing written). release = true writes
 * without a lock (the last save of this session); otherwise the lock is written with a refreshed time.
 */
function writeSession(key: string, snapshot: Profile, release: boolean): { result: StoreResult; locked: boolean } {
	let locked = false;
	const jobId = game.JobId;
	const result = updateStore(key, (old: unknown) => {
		locked = false;
		const cur = readLock(old);
		if (cur !== undefined && !lockIsOurs(cur, jobId)) {
			locked = true;
			return undefined;
		}
		if (release) return snapshot;
		return withLock(snapshot, { jobId, time: os.time() });
	});
	return { result, locked };
}

/** Clears our session lock and nothing else. Used when a load finishes after the player already left. */
function unlockStore(key: string): void {
	const jobId = game.JobId;
	const r = updateStore(key, (old: unknown) => (lockIsOurs(readLock(old), jobId) ? withLock(old, undefined) : undefined));
	if (r.kind === "failed") warn("[profile] could not clear session lock: " + key + " " + r.err);
}

function fetchProfile(key: string): { profile: Profile; readOnly: boolean } {
	if (game.PlaceId === 0) enterMemoryMode("game.PlaceId is 0 (place not published)");
	if (!memoryMode) {
		const result = claimSession(key);
		if (result.kind === "ok") {
			if (result.busy) warn("[profile] session locked by another server, profile is read-only this session: " + key);
			return { profile: sanitizeProfile(result.value), readOnly: result.busy };
		}
		if (result.kind === "failed") {
			warn("[profile] load failed after retries, profile is read-only this session: " + key + " " + result.err);
			return { profile: defaultProfile(), readOnly: true };
		}
		enterMemoryMode(result.err);
	}
	const m = memoryStore.get(key);
	return { profile: m !== undefined ? sanitizeProfile(m) : defaultProfile(), readOnly: false };
}

/** 把等級與流派同步成玩家屬性（LordLevel、LordClass），大廳頭銜（lobbyPlayers.server.ts）監聽這兩個屬性。 */
function syncLordAttributes(player: Player, p: Profile): void {
	player.SetAttribute("LordLevel", p.lordLevel);
	player.SetAttribute("LordClass", p.lordClass);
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

	loading.add(player);
	const fetched = fetchProfile(keyFor(player));
	loading.delete(player);
	if (fetched.readOnly) readOnly.add(player);
	// Player left while loading: hand back the data but do not cache it (nothing would release it).
	// The lock taken by this load is given back here, otherwise other servers would wait for it to expire.
	if (player.Parent === undefined) {
		if (!fetched.readOnly && !memoryMode) unlockStore(keyFor(player));
		return fetched.profile;
	}
	applyDebugQuickStart(player, fetched.profile);
	cache.set(player, fetched.profile);
	syncLordAttributes(player, fetched.profile);
	applyCreatorGrant(player, fetched.profile);
	applyDebugGrant(player, fetched.profile);
	applyDebugLordLevel(player, fetched.profile);
	return fetched.profile;
}

/** Cached profile, or undefined if not loaded yet. */
export function getProfile(player: Player): Profile | undefined {
	return cache.get(player);
}

/** Mutates the cached profile, marks it dirty and notifies the client. Loads first if needed (yields). */
export function updateProfile(player: Player, mutator: (p: Profile) => void): Profile {
	let p = cache.get(player);
	if (p === undefined) p = loadProfile(player);
	mutator(p);
	if (cache.get(player) === p) {
		dirty.add(player);
		remotes.ProfileChanged.FireClient(player, p);
		syncLordAttributes(player, p);
	}
	return p;
}

/** Saves the cached profile. release = true also drops our session lock (the last save of this session). Yields. */
function persistProfile(player: Player, release: boolean): void {
	const p = cache.get(player);
	if (p === undefined) return;
	if (readOnly.has(player)) {
		warn("[profile] not saved (load failed this session, read-only): " + player.Name);
		return;
	}
	const key = keyFor(player);
	const snapshot = copyProfile(p);
	dirty.delete(player);

	if (!memoryMode) {
		const written = writeSession(key, snapshot, release);
		if (written.locked) {
			readOnly.add(player);
			warn("[profile] not saved (another server holds the session lock, read-only now): " + player.Name);
			return;
		}
		const result = written.result;
		if (result.kind === "failed") {
			dirty.add(player);
			warn("[profile] save failed for " + player.Name + ", will retry on next autosave: " + result.err);
			return;
		}
		if (result.kind === "ok") {
			print("[profile] saved", player.Name);
			return;
		}
		enterMemoryMode(result.err);
	}
	memoryStore.set(key, snapshot);
	print("[profile] saved (memory)", player.Name);
}

/** Best-effort save of the cached profile. Yields. */
export function saveProfile(player: Player): void {
	persistProfile(player, false);
}

/** Saves, clears the session lock, then drops the player's cached profile. Call on PlayerRemoving. Yields. */
export function releaseProfile(player: Player): void {
	persistProfile(player, true);
	cache.delete(player);
	dirty.delete(player);
	readOnly.delete(player);
}

// Autosave every cached profile each AUTOSAVE_INTERVAL seconds (not only dirty ones: the save also refreshes
// the session lock, so an idle player's lock must not expire while they are still on this server).
task.spawn(() => {
	while (true) {
		task.wait(AUTOSAVE_INTERVAL);
		const list: Player[] = [];
		for (const [p] of cache) if (!readOnly.has(p)) list.push(p);
		for (const p of list) task.spawn(() => saveProfile(p));
	}
});

// Save every cached profile on server shutdown, in parallel, waiting up to BIND_TO_CLOSE_TIMEOUT seconds.
game.BindToClose(() => {
	const list = Players.GetPlayers();
	let pending = list.size();
	if (pending === 0) return;
	for (const p of list) {
		task.spawn(() => {
			releaseProfile(p);
			pending--;
		});
	}
	const start = os.clock();
	while (pending > 0 && os.clock() - start < BIND_TO_CLOSE_TIMEOUT) task.wait(0.2);
});
