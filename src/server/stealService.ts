import { startWalkPose, type Pose } from "./walkPose";
import { cities, troop, type NpcCity } from "./npcCities";
import { aimTower, towerTarget } from "./towerService";
import { askGarrison, besiegedBy, garrisonDuels, garrisonReleased, garrisonTaken, garrisonTargets } from "./garrisonService";
import { beginRaid, raidTarget, stopRaid } from "./npcRaid";
// Server: stealing and escorting (偷竊、押送、掙脫). A thief holds the 綁走 prompt on a general standing in a city (built by
// displayService.ts) for STEAL_HOLD_SECONDS: the general leaves the stand and walks on the ground behind the thief
// (ESCORT_DISTANCE studs back), tied to the thief's hand by a chain. The thief walks at CARRY_SPEED_MULT, cannot jump or use an
// ultimate, and can attack. Only the owner and the thief can hit each other: the owner's hit on the thief spends one struggle
// cell (STRUGGLE_HITS); when none is left the general goes back to the owner's stand. The thief's hit on the owner knocks the
// owner back and stuns them for OWNER_STUN_SECONDS (no damage). Every end of a carry (delivery, struggle, thief lost, owner
// lost) clears the chain, the walk clips, the struggle bar, the thief's speed and jump and the owner's stun. Until delivery the saves are not
// changed: the general stays in the owner's slot, frozen (profile.ts isCarried: no income). The thief's delivery point (inside
// their own gate) hands it over: the owner's save loses the general, the thief's save gains it.
import { generalModel } from "./generalModel";
import { recordDeparture, TheftObservation } from "./retention";
import { getCityRemotes } from "shared/cityNet";
import { setBanter } from "shared/banter";
import { TOWER } from "shared/defenseRules";
import { CARRY_SPEED_MULT, MAX_GENERALS, OWNER_STUN_SECONDS, STRUGGLE_HITS } from "shared/city";
import { RAW_CHARACTERS } from "shared/combat/data";
import { BODY_RADIUS, type Target } from "shared/fieldCombat";
import { insidePlot, PLOT_DEPTH, plotCFrame } from "shared/mapLayout";
import { canSteal, selfTestSteal, STEAL_PROMPT, struggleAfterHit, type StealStatus } from "shared/stealRules";
import { getPlotOf } from "./plotService";
import { ESCORT_GROUP } from "./collisionGroups";
import { chainTo, type Escort } from "./escortRig";
import { accountTransfers, canDeliver, type TransferInfo } from "shared/transferRules";
import { isCarried, canShop, suspendProfile, saveProfile, currentPlaySeconds, freezeCarried, getProfile, isHolding, onBeforeRelease, releaseCarried, settleIncome, updateProfile } from "./profile";
import { commitTransfer, writeHold } from "./transferLedger";
import { pushRoster, refreshCity } from "./displayService";

const Players = game.GetService("Players");
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const Workspace = game.GetService("Workspace");
const HttpService = game.GetService("HttpService");

/**
 * Studio-only visual test: with Workspace attribute DebugSelfSteal=true (set during Play only, never saved), a player may
 * take their own general on the chain so the escort can be checked alone. No delivery happens in this mode.
 */
function debugSelfSteal(): boolean {
	return game.GetService("RunService").IsStudio() && Workspace.GetAttribute("DebugSelfSteal") === true;
}
const ProximityPromptService = game.GetService("ProximityPromptService");

const remotes = getCityRemotes();

/** Seconds between two checks of the carried generals. */
const STEAL_TICK = 0.1;
/** Studs the escorted general walks behind the thief. */
const ESCORT_DISTANCE = 5;
/** Seconds after the owner leaves that a carried general can still be delivered (the owner's hold on their save). */
const HOLD_SECONDS = 60;
// Shorter than both the 120s pending receipt grace period and the 180s profile lease.
const DELIVERY_TIMEOUT = 90;
/** Farther than this from the thief, the escorted general is put behind the thief at once (last resort: it normally walks). */
const ESCORT_MAX_GAP = 55;
/** Studs the general's root sits above the ground when there is no humanoid to measure its height from. */
const GROUND_LIFT = 3;
/** Workspace folder of the carried generals. The owner's client reads it for the arrow (stealUi.ts). */
const CARRY_FOLDER = "StealGenerals";
/** Attribute on the general: the UserId of the thief carrying it. The owner's client draws the main chain to that thief's hand. */
const HOLDER_ATTR = "EscortHolderUserId";
/** The struggle bar over a carried general's head: one cell per struggle hit, lit while still to be spent. Seen by everyone. */
const STRUGGLE_NAME = "StruggleBar";
const STRUGGLE_SIZE = UDim2.fromScale(3.6, 0.6);
const STRUGGLE_OFFSET_Y = 4.9;
const STRUGGLE_MAX_DISTANCE = 120;
const STRUGGLE_LIT = Color3.fromRGB(255, 200, 60);
const STRUGGLE_SPENT = Color3.fromRGB(70, 70, 76);
/**
 * Flat speed (studs/s) of the knock on the owner when a thief hits them (about 7 studs in the 0.2 s the owner's client applies it)
 * and on the thief when the owner hits (about 3 studs). KNOCK_SECONDS in client/stealHitFx.ts must match.
 */
const OWNER_KNOCK_SPEED = 35;
const THIEF_KNOCK_SPEED = 15;

/** One general out of its stand, carried by a thief. */
interface Carry {
	observation?: TheftObservation;
	uid: string;
	charId: string;
	/** The lord whose city the general belongs to (the owner). */
	owner?: Player;
	npc?: NpcCity;
	/** The thief carrying it. */
	holder: Player;
	/** The display model moved out of the stand. */
	model: Model;
	/** Struggle cells still to be spent by the owner's hits. 0 gives the general back. */
	struggle: number;
	/** The thief was already told that their stock is full (no repeat). */
	fullWarned: boolean;
	/** The chain while carried. */
	escort: Escort | undefined;
	/** The walking clips while carried. */
	pose: Pose | undefined;
	/** Transfer id of this carry: the same on every ledger write about it, so a resend is recognised (transferRules.ts). */
	tid: string;
	/** The general's mutation, kept for the thief's copy. */
	mutationId: string;
	value?: number;
	reclaim?: boolean;
	/** A delivery is in progress (it yields while the ledgers are written): nothing else may change or end the carry. */
	delivering: boolean;
	/** The owner left: the unix second their hold runs out. undefined while the owner is here (or the hold is not on record). */
	holdUntil: number | undefined;
}

/** A thief's hit on the owner: the owner's stun, and the uid of the carry whose thief caused it. */
interface Stun {
	from: string;
}

/** The walking speed and jump a player has without any effect here (kept while an effect is on). */
interface PlainMove {
	walk: number;
	jumpPower: number;
	jumpHeight: number;
}

/** What one hit does to a thief or an owner. `from`, `look` and `knock` describe the attack (the owner is knocked back). */
export type StealHit = (from: Vector3, look: Vector3, damage: number) => void;

/** uid -> the carry (only while the general is out of its stand). */
const carries = new Map<string, Carry>();
/** Owners who are stunned right now. */
const stuns = new Map<Player, Stun>();
/** Thieves slowed by an arrow of the tower -> the arrow (the newest one counts). */
const slows = new Map<Player, object>();
/** Players whose walking and jumping are changed by an effect here, with the values to restore. */
const plainMoves = new Map<Player, PlainMove>();

function playerById(userId: number): Player | undefined {
	return Players.GetPlayerByUserId(userId) as Player | undefined;
}

function nameOf(charId: string): string {
	return RAW_CHARACTERS.find((d) => d.id === charId)?.name ?? charId;
}

/** A notice for one player. tone: "bad" | "good" | "info"; track: "" clears the arrow, "-" keeps it, "gate" own gate, else a uid. */
function alert(player: Player | undefined, tone: string, text: string, track: string): void {
	if (player === undefined || player.Parent !== Players) return;
	remotes.StealAlert.FireClient(player, tone, text, track);
}

function rootOf(model: Model): BasePart | undefined {
	return model.FindFirstChild("HumanoidRootPart") as BasePart | undefined;
}

function humanoidOf(player: Player | undefined): Humanoid | undefined {
	return player?.Character?.FindFirstChildOfClass("Humanoid");
}

/** The root of a living character, or undefined when the player has no living character. */
function aliveRootOf(player: Player): BasePart | undefined {
	const hum = humanoidOf(player);
	const root = player.Character?.FindFirstChild("HumanoidRootPart") as BasePart | undefined;
	if (hum === undefined || hum.Health <= 0 || root === undefined) return undefined;
	return root;
}

function promptOf(model: Model): ProximityPrompt | undefined {
	return rootOf(model)?.FindFirstChild(STEAL_PROMPT) as ProximityPrompt | undefined;
}

function carryFolder(): Folder {
	const existing = Workspace.FindFirstChild(CARRY_FOLDER) as Folder | undefined;
	if (existing !== undefined) return existing;
	const folder = new Instance("Folder");
	folder.Name = CARRY_FOLDER;
	folder.Parent = Workspace;
	return folder;
}

function carriesList(): Carry[] {
	const list: Carry[] = [];
	for (const [, c] of carries) list.push(c);
	return list;
}

/** True when the player is carrying a general right now. */
function carryingBy(player: Player): boolean {
	for (const c of carriesList()) {
		if (c.holder === player) return true;
	}
	return false;
}

/** Moves the whole model so that its root lands on target (the shape of the model is kept). */
function placeRoot(model: Model, root: BasePart, target: CFrame): void {
	model.PivotTo(target.mul(root.CFrame.Inverse()).mul(model.GetPivot()));
}

/** Y of the ground under `at` (first hit of a ray down from just above it), or at.Y when there is none. */
function groundBelow(at: Vector3, ignore: Instance[]): number {
	const params = new RaycastParams();
	params.FilterType = Enum.RaycastFilterType.Exclude;
	params.FilterDescendantsInstances = ignore;
	const hit = Workspace.Raycast(at.add(new Vector3(0, 6, 0)), new Vector3(0, -20, 0), params);
	return hit !== undefined ? hit.Position.Y : at.Y;
}

/** The unit direction the part faces, flat on the ground (forward when the part is almost upright). */
function forwardOf(part: BasePart): Vector3 {
	const look = part.CFrame.LookVector;
	const flat = new Vector3(look.X, 0, look.Z);
	return flat.Magnitude > 0.01 ? flat.Unit : new Vector3(0, 0, -1);
}

/** The ground point ESCORT_DISTANCE studs behind the thief (Y is the ground under it). */
function behindOf(thiefRoot: BasePart, model: Model): Vector3 {
	const back = thiefRoot.Position.sub(forwardOf(thiefRoot).mul(ESCORT_DISTANCE));
	const ignore: Instance[] = [model];
	if (thiefRoot.Parent !== undefined) ignore.push(thiefRoot.Parent);
	return new Vector3(back.X, groundBelow(back, ignore), back.Z);
}

/** Stands the model on the ground point `ground` (its root at the standing height), facing `facing`. */
function standAt(model: Model, root: BasePart, ground: Vector3, facing: Vector3): void {
	const hum = model.FindFirstChildOfClass("Humanoid");
	const lift = hum !== undefined ? hum.HipHeight + root.Size.Y / 2 : GROUND_LIFT;
	const spot = ground.add(new Vector3(0, lift, 0));
	placeRoot(model, root, CFrame.lookAt(spot, spot.add(facing)));
}

/**
 * Sets a player's walking speed and jump from the effects on them: an owner stun stops walking, a thief's carry slows walking
 * to CARRY_SPEED_MULT and removes the jump. With no effect left the plain values come back.
 */
function refreshMove(player: Player): void {
	const stunned = stuns.has(player);
	const carrying = carryingBy(player);
	const hum = humanoidOf(player);
	if (!stunned && !carrying) {
		const plain = plainMoves.get(player);
		plainMoves.delete(player);
		if (plain !== undefined && hum !== undefined) {
			hum.WalkSpeed = plain.walk;
			hum.JumpPower = plain.jumpPower;
			hum.JumpHeight = plain.jumpHeight;
		}
		return;
	}
	if (hum === undefined) return;
	let plain = plainMoves.get(player);
	if (plain === undefined) {
		plain = { walk: hum.WalkSpeed, jumpPower: hum.JumpPower, jumpHeight: hum.JumpHeight };
		plainMoves.set(player, plain);
	}
	hum.WalkSpeed = stunned ? 0 : carrying ? plain.walk * CARRY_SPEED_MULT * (slows.has(player) ? TOWER.slow : 1) : plain.walk;
	// Both jump properties are zeroed, whichever one UseJumpPower selects.
	hum.JumpPower = carrying ? 0 : plain.jumpPower;
	hum.JumpHeight = carrying ? 0 : plain.jumpHeight;
}

/** Removes the chain: its links and attachments (no-op when there is none). */
function clearEscort(c: Carry): void {
	const e = c.escort;
	if (e === undefined) return;
	c.escort = undefined;
	for (const piece of e.pieces) piece.Destroy();
}

/** Stops the walk and idle clips and removes the Animator (no-op when there is none). */
function clearPose(c: Carry): void {
	const p = c.pose;
	if (p === undefined) return;
	c.pose = undefined;
	p.running.Disconnect();
	p.walk.Stop();
	p.idle.Stop();
	p.animator.Destroy();
}

/** Builds the struggle bar on the general's head: STRUGGLE_HITS cells, all lit. */
function buildStruggleBar(model: Model): void {
	const head = (model.FindFirstChild("Head") as BasePart | undefined) ?? rootOf(model);
	if (head === undefined) return;
	const bar = new Instance("BillboardGui");
	bar.Name = STRUGGLE_NAME;
	bar.Size = STRUGGLE_SIZE;
	bar.StudsOffset = new Vector3(0, STRUGGLE_OFFSET_Y, 0);
	bar.MaxDistance = STRUGGLE_MAX_DISTANCE;
	bar.AlwaysOnTop = false;
	bar.Adornee = head;
	bar.Parent = head;
	for (let i = 1; i <= STRUGGLE_HITS; i++) {
		const cell = new Instance("Frame");
		cell.Name = `Cell${i}`;
		cell.Size = UDim2.fromScale(0.3, 1);
		cell.Position = UDim2.fromScale((i - 1) * 0.35, 0);
		cell.BorderSizePixel = 0;
		cell.BackgroundColor3 = STRUGGLE_LIT;
		cell.Parent = bar;
	}
}

/** Repaints the struggle cells: lit while still to be spent, grey once spent. */
function drawStruggle(c: Carry): void {
	// The bar hangs under the head (buildStruggleBar), not at the model top.
	const bar = c.model.FindFirstChild(STRUGGLE_NAME, true) as BillboardGui | undefined;
	if (bar === undefined) return;
	for (let i = 1; i <= STRUGGLE_HITS; i++) {
		const cell = bar.FindFirstChild(`Cell${i}`) as Frame | undefined;
		if (cell !== undefined) cell.BackgroundColor3 = i <= c.struggle ? STRUGGLE_LIT : STRUGGLE_SPENT;
	}
}

/** Clears the owner's stun (walking and jumping come back with it). */
function clearStun(owner: Player): void {
	stuns.delete(owner);
	owner.SetAttribute("FieldStunned", undefined);
	refreshMove(owner);
}

/**
 * Ends a carry in every case: the owner's slot is settled first (its gold up to now is paid; the carried slot itself earns
 * nothing and its settle time moves to now), then the chain and the model go, the general is no longer frozen, the thief's
 * speed and jump come back, and the owner's stun is cleared when this carry's thief caused it.
 */
function endCarry(c: Carry): void {
	if (c.owner) settleIncome(c.owner);
	clearEscort(c);
	clearPose(c);
	c.model.Destroy();
	releaseCarried(c.uid);
	carries.delete(c.uid);
	const stun = c.owner && stuns.get(c.owner);
	if (c.owner && stun !== undefined && stun.from === c.uid) clearStun(c.owner);
	refreshMove(c.holder);
	garrisonReleased(c.uid);
}

/**
 * The general goes back to its owner's stand (the owner's save was never changed, so only the carry ends). The owner gets
 * ownerText in ownerTone (when still in the server), the thief gets thiefText.
 */
function giveBack(c: Carry, ownerTone: string, ownerText: string, thiefText: string): void {
	const owner = c.owner;
	const thief = c.holder;
	endCarry(c);
	alert(thief, "info", thiefText, "");
	if (!owner) {
		if (c.npc && cities.get(c.npc.id) === c.npc) refreshCity(c.npc.id);
		return;
	}
	if (owner.Parent !== Players) return;
	refreshCity(owner.UserId);
	pushRoster(owner);
	alert(owner, ownerTone, ownerText, "");
}

/** The carry ends because the owner left (their save keeps the general in its slot). */
function cancelCarry(c: Carry): void {
	const holder = c.holder;
	endCarry(c);
	alert(holder, "info", "原主已離開，武將不能交付了", "");
}

/** Takes a general (already moved to the carry folder) on a chain behind the thief and starts the carry's effects. */
function pickUp(c: Carry, thiefRoot: BasePart, root: BasePart): void {
	for (const d of c.model.GetDescendants()) {
		if (d.IsA("BasePart")) {
			d.CollisionGroup = ESCORT_GROUP;
			d.Massless = true;
		}
	}
	root.Anchored = false;
	// The server owns the general's physics, so its walking is the same on every client.
	root.SetNetworkOwner(undefined);
	const modelHum = c.model.FindFirstChildOfClass("Humanoid");
	if (modelHum !== undefined) {
		modelHum.PlatformStand = false;
		// Stepping off the stand must not knock it over: in FallingDown / Ragdoll a Humanoid ignores MoveTo for seconds,
		// so it lagged behind and the teleport fallback fired (seen in Studio as the general "teleporting" inside the city).
		modelHum.SetStateEnabled(Enum.HumanoidStateType.FallingDown, false);
		modelHum.SetStateEnabled(Enum.HumanoidStateType.Ragdoll, false);
		modelHum.ChangeState(Enum.HumanoidStateType.Running);
	}
	// No teleport here: the general walks off its stand and follows the thief (escortStep).
	c.escort = chainTo(c.model, thiefRoot, root);
	if (modelHum) c.pose = startWalkPose(modelHum);
	c.model.SetAttribute(HOLDER_ATTR, c.holder.UserId);
	c.model.SetAttribute("StealState", "carried");
	setBanter(c.model, c.charId, "carried");
	const prompt = promptOf(c.model);
	if (prompt !== undefined) prompt.Enabled = false;
	buildStruggleBar(c.model);
	refreshMove(c.holder);
	freezeCarried(c.uid, c.holder.UserId);
	if (c.owner) {
		pushRoster(c.owner);
		alert(c.owner, "bad", `${nameOf(c.charId)} 被綁走了！`, c.uid);
	}
	alert(c.holder, "good", "押回自己城門！", "gate");
}

/**
 * The escorted general walks to the spot ESCORT_DISTANCE studs behind the thief (Humanoid:MoveTo, server-owned). When it is
 * farther than ESCORT_MAX_GAP it is put there at once. Its walking speed follows the thief's.
 */
function escortStep(c: Carry, thiefRoot: BasePart): void {
	const root = rootOf(c.model);
	const modelHum = c.model.FindFirstChildOfClass("Humanoid");
	if (root === undefined || modelHum === undefined) return;
	const ground = behindOf(thiefRoot, c.model);
	const gap = new Vector3(root.Position.X - thiefRoot.Position.X, 0, root.Position.Z - thiefRoot.Position.Z);
	// Same pace as the thief when in place; up to twice as fast while behind, so it walks back into place instead of lagging
	// until the teleport fallback kicks in.
	const thiefHum = humanoidOf(c.holder);
	const base = math.max(thiefHum !== undefined ? thiefHum.WalkSpeed : 0, 8);
	modelHum.WalkSpeed = base * math.clamp(gap.Magnitude / ESCORT_DISTANCE, 1, 2.8);
	if (gap.Magnitude > ESCORT_MAX_GAP) {
		standAt(c.model, root, ground, forwardOf(thiefRoot));
		return;
	}
	modelHum.MoveTo(ground);
}

/** The version the owner's cached save has for the carried general now (it may have been upgraded since pickup); the carry's own when the owner is not cached. */
function ownerVersion(c: Carry): string {
	if (!c.owner) return c.mutationId;
	const g = getProfile(c.owner)?.generals.find((x) => x.uid === c.uid);
	return g?.mutationId ?? c.mutationId;
}

/**
 * The thief stands in the delivery point of their own city: the general becomes the thief's. Three ledger writes, in this
 * order, all with the carry's tid (transferRules.ts): the thief's pending receipt; the owner's claim (the owner's ledger
 * decides, one winner; the same tid again is accepted); the thief's receipt done. Then the saves that are cached follow; a
 * save that is not cached is settled by its ledger when it loads. Returns true when the carry ended. Yields while the ledgers
 * are written; c.delivering blocks a second delivery of the same carry meanwhile.
 */
function deliver(c: Carry, thief: Player, plot: number): boolean {
	if (c.delivering) return false;
	if (!canShop(thief)) return false;
	const thiefProfile = getProfile(thief);
	if (thiefProfile === undefined) return false;
	if (!canDeliver(thiefProfile, c.charId, c.mutationId, os.time(), c.reclaim)) {
		giveBack(c, "info", "武將已回城", "今天已偷到三位同名同階武將");
		return true;
	}
	if (thiefProfile.generals.size() >= MAX_GENERALS) {
		if (!c.fullWarned) {
			c.fullWarned = true;
			alert(thief, "info", "庫存已滿，武將交付不了", "-");
		}
		return false;
	}
	if (!c.owner) {
		const npc = c.npc;
		if (!npc) return false;
		const slot = npc.troops.findIndex(g => g.uid === c.uid);
		if (slot < 0) return false;
		// No persistent donor. Consume the reserved instance once, in the same turn as crediting it.
		const now = os.time();
		const info = { charId: c.charId, mutationId: c.mutationId, from: npc.id, to: thief.UserId };
		updateProfile(thief, p => {
			accountTransfers(p, { [c.uid]: { ...info, at: now, dir: "in", stage: "done", tid: c.tid } }, now, true);
			// No external ledger can replay a transient NPC receipt.
			delete p.receipts[c.tid];
		});
		const received = thiefProfile.generals.find(g => g.uid === c.uid);
		if (!received) return false;
		const replacement = troop(npc.plot, slot, npc.tier);
		npc.troops[slot] = replacement;
		freezeCarried(replacement.uid, npc.id);
		task.delay(45, () => {
			releaseCarried(replacement.uid);
			if (cities.get(npc.id) === npc) refreshCity(npc.id);
		});
		endCarry(c);
		alert(thief, "good", `得到${nameOf(c.charId)}！`, "");
		if (cities.get(npc.id) === npc) beginRaid(thief, npc, received, stunOwner);
		pushRoster(thief);
		task.spawn(saveProfile, thief);
		return true;
	}
	// The owner is gone: only a hold on their save (written when they left) keeps the general theirs until the delivery.
	const offline = c.holdUntil !== undefined;
	if (!offline && (c.owner.Parent !== Players || !canShop(c.owner))) return false;
	const ownerProfile = getProfile(c.owner);
	if (ownerProfile !== undefined && !ownerProfile.generals.some((g) => g.uid === c.uid)) {
		warn(`[steal] ${c.uid} is not in ${c.owner.Name}'s save, carry dropped`);
		endCarry(c);
		return true;
	}
	// Set before the first yield: no second delivery and no struggle or give-back while the ledgers are written.
	c.delivering = true;
	// Persist merge costs and any previous transfer before replacing either ledger entry.
	const started = os.time();
	if ((!offline && !saveProfile(c.owner)) || !saveProfile(thief) || os.time() - started >= DELIVERY_TIMEOUT) {
		c.delivering = false;
		return false;
	}
	const uid = c.uid;
	const charId = c.charId;
	const now = os.time();
	c.mutationId = ownerVersion(c);
	const info: TransferInfo = { charId, from: c.owner.UserId, to: thief.UserId, mutationId: c.mutationId, value: c.value, reclaim: c.reclaim };

	const moved = commitTransfer(uid, c.tid, info, started, DELIVERY_TIMEOUT, offline);
	if (moved.kind === "retry") {
		c.delivering = false;
		return false;
	}
	if (moved.kind === "receiptRefused") {
		c.delivering = false;
		giveBack(c, "bad", `${nameOf(charId)} 交付失敗，已回到城池`, "交付失敗，武將已收回");
		return true;
	}
	if (moved.kind === "uncertain") {
		// A timeout may follow a committed write. Never return the potentially transferred copy to play.
		warn("[steal] uncertain transfer", c.tid, moved.err);
		if (!offline) suspendProfile(c.owner);
		suspendProfile(thief);
		endCarry(c);
		return true;
	}
	if (moved.kind === "refused") {
		c.delivering = false;
		giveBack(c, "info", `${nameOf(charId)} 已收回`, "原主已收回，武將交付不了");
		return true;
	}

	// Both ledgers say the general moved. Now the saves in this server's memory follow, with the exact ledger entries: another
	// timestamp would make the next login count the same theft as a new one.
	if (getProfile(c.owner) !== undefined) {
		updateProfile(c.owner, (p) => {
			accountTransfers(p, { [uid]: moved.out }, now);
			p.city = { slots: p.city.slots.filter((s) => s.uid !== uid) };
		});
	}
	const thiefNow = getProfile(thief);
	if (thiefNow !== undefined && !thiefNow.generals.some((g) => g.uid === uid)) {
		updateProfile(thief, (p) => accountTransfers(p, { [uid]: moved.received }, now));
	}
	endCarry(c);
	print(`[steal] ${thief.Name} delivered ${charId} (${uid}) from ${c.owner.Name} to plot ${plot}`);
	if (c.owner.Parent === Players) {
		refreshCity(c.owner.UserId);
		pushRoster(c.owner);
		alert(c.owner, "bad", c.reclaim ? "原主已奪回武將" : `${nameOf(charId)} 被搶走了！10 分鐘內可復仇`, "");
	}
	if (thief.Parent === Players) {
		pushRoster(thief);
		task.spawn(saveProfile, thief);
		alert(thief, "good", `得到 ${nameOf(charId)}！`, "");
	}
	return true;
}

/** Runs a delivery on its own thread: it waits for DataStore, and every other carry must go on meanwhile. */
function startDelivery(c: Carry, plot: number): void {
	task.spawn(() => {
		const [ok, err] = pcall(() => deliver(c, c.holder, plot));
		if (ok) return;
		warn("[steal] delivery error", c.tid, err);
		if (carries.get(c.uid) !== c) return;
		if (!c.delivering) {
			giveBack(c, "info", `${nameOf(c.charId)} 已收回`, "交付失敗，武將已收回");
			return;
		}
		// The ledgers may already have moved the general: both saves must be settled by a new login.
		if (c.owner) suspendProfile(c.owner);
		suspendProfile(c.holder);
		endCarry(c);
	});
}

/** Flat knock velocity (studs/s) that pushes a victim away from the hit's origin, along `look` when they overlap. */
function knockVelocity(from: Vector3, victim: Vector3, look: Vector3, speed: number): Vector3 {
	const away = new Vector3(victim.X - from.X, 0, victim.Z - from.Z);
	const dir = away.Magnitude > 0.05 ? away.Unit : look;
	return new Vector3(dir.X * speed, 0, dir.Z * speed);
}

/**
 * The owner hit the thief: the thief is knocked back a little (their own client moves them), one struggle cell is spent, and
 * the last one gives the general back to the owner's stand.
 */
function struggleHit(c: Carry, thiefRoot: BasePart, from: Vector3, look: Vector3): void {
	// The carry may have ended since the targets were listed.
	if (c.delivering || carries.get(c.uid) !== c) return;
	remotes.StealHit.FireAllClients(c.holder.UserId, "thief", knockVelocity(from, thiefRoot.Position, look, THIEF_KNOCK_SPEED));
	c.struggle = struggleAfterHit(c.struggle);
	c.observation?.hit(c.struggle === 0);
	drawStruggle(c);
	if (c.struggle > 0) return;
	const name = nameOf(c.charId);
	giveBack(c, "good", `${name} 掙脫回來了！`, `${name} 掙脫了`);
}

/**
 * The thief hit the owner: the owner is knocked back (no damage). The owner's own client moves the character: a velocity set on
 * the server is overwritten there. The owner is stunned for OWNER_STUN_SECONDS.
 */
function stunOwner(uid: string, owner: Player, root: BasePart, from: Vector3, look: Vector3): void {
	if (owner.GetAttribute("Capturing")) return;
	remotes.StealHit.FireAllClients(owner.UserId, "owner", knockVelocity(from, root.Position, look, OWNER_KNOCK_SPEED));
	const stun: Stun = { from: uid };
	stuns.set(owner, stun);
	// The clients stop a sword ultimate being drawn (fieldFx.ts).
	owner.SetAttribute("FieldStunned", true);
	refreshMove(owner);
	task.delay(OWNER_STUN_SECONDS * (owner.GetAttribute("CompanionChar") === "daqiao" ? 0.8 : 1), () => {
		if (stuns.get(owner) === stun) clearStun(owner);
	});
	alert(owner, "bad", "被打中了，暫時動不了", "-");
}

/** The thief pressed 綁走 on a general standing in a city: validate, then take it. */
function tryPick(model: Model, thief: Player): void {
	if (thief.GetAttribute("Capturing")) return;
	const uid = model.GetAttribute("GeneralUid");
	const ownerId = model.GetAttribute("OwnerUserId");
	const charId = model.GetAttribute("CharId");
	if (!typeIs(uid, "string") || !typeIs(ownerId, "number") || !typeIs(charId, "string")) return;
	const thiefRoot = aliveRootOf(thief);
	const root = rootOf(model);
	if (!thiefRoot || !root || thiefRoot.Position.sub(root.Position).Magnitude > 13 || carries.has(uid)) return;
	const npc = cities.get(ownerId);
	const owner = npc ? undefined : playerById(ownerId);
	const ownerProfile = owner === undefined ? undefined : getProfile(owner);
	if ((!npc && (!owner || !ownerProfile || !canShop(owner))) || !canShop(thief)) {
		alert(thief, "info", "資料還沒載入，請稍後再試", "-");
		return;
	}
	const status: StealStatus = model.GetAttribute("StealState") === "carried" ? "carried" : "stand";
	const general = (npc?.troops ?? ownerProfile?.generals)?.find((g) => g.uid === uid);
	const reclaim = general?.previousOwnerId === thief.UserId && (general.mergeUnlockAt ?? 0) > os.time();
	if (general && ((general.mergeUnlockAt ?? 0) > os.time() && !reclaim ||
		general.preTheftSalvageValue === undefined && general.acquiredSource === "steal" && (general.stolenAt ?? 0) + 30 > os.time())) {
		alert(thief, "info", "武將保護中", "-");
		return;
	}
	if (model.GetAttribute("Dropped") && ownerProfile?.companionId !== general?.instanceId) return;
	if (isCarried(uid) && !model.GetAttribute("Dropped")) return;
	if (model.GetAttribute("Revenge") && !reclaim) return;
	const reason = canSteal({
		thiefId: debugSelfSteal() ? -1 : thief.UserId,
		victimId: ownerId,
		victimOnline: npc !== undefined || owner?.Parent === Players,
		victimPlaySeconds: owner ? currentPlaySeconds(owner) : math.huge,
		disableProtectionInStudio: reclaim || game.GetService("RunService").IsStudio() && Workspace.GetAttribute("DebugDisableNewPlayerProtection") === true,
		general,
		inSlot: reclaim || model.GetAttribute("Dropped") === true || npc !== undefined || ownerProfile?.city.slots.some((s) => s.uid === uid) === true,
		status,
		thiefHasCity: getPlotOf(thief.UserId) !== undefined,
		thiefHolding: isHolding(thief.UserId),
	});
	if (reason !== "ok") {
		alert(thief, "info", reason, "-");
		return;
	}
	// A guarded city: the press starts a siege, and only a beaten garrison lets a general go. A revenge skips it.
	if (!reclaim && !model.GetAttribute("Dropped")) {
		const answer = askGarrison(thief, ownerId);
		if (answer !== "take") {
			if (answer !== "") alert(thief, "info", answer, "-");
			return;
		}
	}
	// Standing in the owner's city: settle the owner first (the gold up to now is theirs), then take the model off the stand.
	if (owner) settleIncome(owner);
	const c: Carry = {
		uid,
		charId,
		owner,
		npc,
		holder: thief,
		model,
		struggle: STRUGGLE_HITS,
		fullWarned: false,
		escort: undefined,
		pose: undefined,
		tid: HttpService.GenerateGUID(false),
		mutationId: general?.mutationId ?? "normal",
		value: reclaim ? general?.preTheftSalvageValue : general?.salvageValue,
		reclaim,
		delivering: false,
		holdUntil: undefined,
	};
	carries.set(uid, c);
	garrisonTaken(thief, ownerId, uid, model);
	model.Parent = carryFolder();
	pickUp(c, thiefRoot, root);
	if (reclaim) refreshCity(ownerId);
	if (owner && ownerProfile) c.observation = new TheftObservation(owner, ownerProfile.generals);
}

/** An arrow of the tower landed on the thief: a push back into the city and a short slow. Health and struggle cells stay. */
function arrowHit(c: Carry, knock: Vector3): void {
	const thief = c.holder;
	remotes.StealHit.FireAllClients(thief.UserId, "arrow", knock);
	const arrow = {};
	slows.set(thief, arrow);
	refreshMove(thief);
	task.delay(TOWER.slowSeconds, () => {
		if (slows.get(thief) !== arrow) return;
		slows.delete(thief);
		if (thief.Parent === Players) refreshMove(thief);
	});
}

/** One check of a carry: lost owner (hold runs out), lost or dead thief, delivery, escort follow. */
function stepCarry(c: Carry): void {
	if (c.delivering || carries.get(c.uid) !== c) return;
	if (c.owner && c.owner.Parent !== Players && c.holdUntil === undefined && getProfile(c.owner)) return;
	if (c.owner && c.owner.Parent !== Players && (c.holdUntil === undefined || os.time() >= c.holdUntil)) {
		// No hold on the owner's save (or it ran out): nothing protects the carry any more, so it ends with no change.
		cancelCarry(c);
		return;
	}
	if (c.holder.Parent !== Players) {
		giveBack(c, "info", `${nameOf(c.charId)} 已收回`, "");
		return;
	}
	const thiefRoot = aliveRootOf(c.holder);
	if (thiefRoot === undefined) {
		giveBack(c, "info", `${nameOf(c.charId)} 已收回`, `你倒下了，${nameOf(c.charId)} 回到原主城池`);
		return;
	}
	if (c.owner && c.owner !== c.holder && c.owner.Parent === Players) {
		c.observation?.sample(aliveRootOf(c.owner)?.Position, thiefRoot.Position);
	}
	const plot = getPlotOf(c.holder.UserId);
	if (plot !== undefined) {
		// Delivered as soon as the thief is inside their own city (any wall side counts, not just the gate).
		if (c.holder !== c.owner && insidePlot(plot, thiefRoot.Position)) startDelivery(c, plot);
		if (c.delivering || carries.get(c.uid) !== c) return;
	}
	escortStep(c, thiefRoot);
	// A lord who takes their own general back is no thief.
	if (c.owner && !c.reclaim) aimTower(c.owner, c.holder, () => carries.get(c.uid) === c && !c.delivering, (knock) => arrowHit(c, knock));
}

/** Checks every carry. An error in one must not keep the ones after it from being checked. */
function step(): void {
	for (const c of carriesList()) {
		const [ok, err] = pcall(() => stepCarry(c));
		if (!ok) warn("[steal] step error", c.uid, err);
	}
}

/** Whether the player is stunned right now (attacks and ultimates are refused, stealService hits set it). */
export function removeCompanionSpeed(player: Player, hum: Humanoid, speed: number) {
	const plain = plainMoves.get(player);
	if (plain && player.Character === hum.Parent) {
		plain.walk -= speed;
		refreshMove(player);
	} else hum.WalkSpeed -= speed;
}

export function isStunned(player: Player): boolean {
	return stuns.has(player);
}

/**
 * What a player's attack can hit under the steal rules. Strangers are never hit: the owner can hit the thief of their general
 * (struggle), and the thief can hit the owner of the general they carry (stun). Ids: -2 × UserId for an owner and -2 × UserId − 1
 * for a thief, so the two roles of one player never clash, and both stay negative like no enemy id (enemies are positive).
 */
export function stealTargets(attacker: Player): { list: Target[]; hits: Map<number, StealHit>; guards: Map<number, Model>; bodies: Map<number, Model> } {
	const list: Target[] = [];
	const hits = new Map<number, StealHit>();
	const guards = new Map<number, Model>();
	/** The characters of the players in the list. */
	const bodies = new Map<number, Model>();
	const raid = raidTarget(attacker);
	if (raid) {
		list.push({ id: raid.id, pos: raid.pos, radius: BODY_RADIUS });
		hits.set(raid.id, (_from, _look, damage) => raid.hit(damage));
		guards.set(raid.id, raid.model);
	}
	for (const g of garrisonTargets(attacker)) {
		list.push(g.target);
		hits.set(g.target.id, g.hit);
		guards.set(g.target.id, g.model);
	}
	const raided = new Set<number>();
	const besieged = besiegedBy(attacker);
	if (besieged !== undefined) raided.add(besieged);
	for (const c of carriesList()) if (c.holder === attacker && c.owner && !c.reclaim) raided.add(c.owner.UserId);
	for (const ownerId of raided) {
		const tower = towerTarget(attacker, ownerId);
		if (!tower) continue;
		list.push(tower.target);
		hits.set(tower.target.id, tower.hit);
		guards.set(tower.target.id, tower.model);
	}
	for (const d of garrisonDuels(attacker)) {
		const foeRoot = aliveRootOf(d.foe);
		if (!foeRoot) continue;
		const id = -2 * d.foe.UserId - (d.defending ? 1 : 0);
		if (d.foe.Character) bodies.set(id, d.foe.Character);
		list.push({ id, pos: foeRoot.Position, radius: BODY_RADIUS });
		hits.set(id, (from, look) => {
			if (!d.land()) return;
			if (d.defending) remotes.StealHit.FireAllClients(d.foe.UserId, "thief", knockVelocity(from, foeRoot.Position, look, THIEF_KNOCK_SPEED));
			else stunOwner("siege", d.foe, foeRoot, from, look);
		});
	}
	for (const c of carriesList()) {
		if (c.delivering) continue;
		const thiefRoot = aliveRootOf(c.holder);
		if (c.owner === attacker && thiefRoot !== undefined) {
			const id = -2 * c.holder.UserId - 1;
			if (c.holder.Character) bodies.set(id, c.holder.Character);
			list.push({ id, pos: thiefRoot.Position, radius: BODY_RADIUS });
			hits.set(id, (from, look) => struggleHit(c, thiefRoot, from, look));
		}
		if (!c.owner) continue;
		const ownerRoot = aliveRootOf(c.owner);
		if (c.holder === attacker && ownerRoot !== undefined) {
			const id = -2 * c.owner.UserId;
			if (c.owner.Character) bodies.set(id, c.owner.Character);
			list.push({ id, pos: ownerRoot.Position, radius: BODY_RADIUS });
			const owner = c.owner;
			hits.set(id, (from, look) => stunOwner(c.uid, owner, ownerRoot, from, look));
		}
	}
	return { list, hits, guards, bodies };
}

/**
 * Runs before a player's save is released (leaving, or server close; profile.ts releaseProfile). A carried general whose thief
 * leaves goes back to its owner. A carried general whose owner leaves gets a hold on the owner's save first, and the release
 * waits for that write: the owner's save cannot come back without the hold. The carry then goes on until delivery or until
 * the hold runs out (step). If the hold cannot be written the carry ends with no change.
 */
function onRelease(player: Player, checkpoint: () => boolean): void {
	stopRaid(player);
	let saved: boolean | undefined;
	for (const c of carriesList()) {
		if (c.owner !== player && c.holder !== player) continue;
		while (c.delivering && carries.get(c.uid) === c) task.wait();
		if (carries.get(c.uid) !== c) continue;
		if (c.holder === player) {
			if (!c.delivering) giveBack(c, "info", `${nameOf(c.charId)} 已收回`, "");
		} else if (c.owner === player && c.holdUntil === undefined) {
			const now = os.time();
			const holdEnd = now + HOLD_SECONDS;
			if (saved === undefined) saved = checkpoint();
			if (carries.get(c.uid) !== c) continue;
			if (!saved) {
				cancelCarry(c);
				continue;
			}
			const info: TransferInfo = { charId: c.charId, from: player.UserId, to: c.holder.UserId, mutationId: c.mutationId, value: c.value, reclaim: c.reclaim };
			if (writeHold(player.UserId, c.uid, c.tid, now, holdEnd, info)) {
				c.holdUntil = holdEnd;
			} else if (carries.get(c.uid) === c) {
				cancelCarry(c);
			}
		}
	}
	stuns.delete(player);
	slows.delete(player);
	plainMoves.delete(player);
}

// A token identifies one exact copy even if it is now in storage.
remotes.Reclaim.OnServerEvent.Connect((player, uid: unknown) => {
	if (!typeIs(uid, "string") || !canShop(player) || isHolding(player.UserId) || isCarried(uid) || player.GetAttribute("Capturing") || isStunned(player)) return;
	const token = getProfile(player)?.revenge.find(t => t.generalUid === uid && t.at + 600 > os.time());
	const root = aliveRootOf(player);
	if (!token || !root) return;
	const owner = playerById(token.thiefId);
	const target = owner && aliveRootOf(owner);
	const g = owner && getProfile(owner)?.generals.find(item => item.uid === uid);
	if (!owner || !target || !g || g.previousOwnerId !== player.UserId || (g.mergeUnlockAt ?? 0) <= os.time()) {
		alert(player, "info", "小偷目前不在場上", "-");
		return;
	}
	const plot = getPlotOf(owner.UserId);
	if (plot && !insidePlot(plot, root.Position)) {
		const gate = plotCFrame(plot - 1).mul(new CFrame(0, 0, -PLOT_DEPTH / 2));
		const city = Workspace.FindFirstChild("World")?.FindFirstChild(string.format("Plot%02d", plot));
		if (city?.GetAttribute("GateKind") === "locked" && insidePlot(plot, target.Position)) {
			if (token.usedPass || root.Position.sub(gate.Position).Magnitude > 10) {
				alert(player, "info", token.usedPass ? "已用過穿牆機會" : "靠近小偷城門再按復仇", "-");
				return;
			}
			updateProfile(player, () => { token.usedPass = true; });
			root.CFrame = gate.mul(new CFrame(0, 4, 6));
			return;
		}
	}
	if (root.Position.sub(target.Position).Magnitude > 10) {
		alert(player, "info", "跟著箭頭靠近小偷再按復仇", "-");
		return;
	}
	const model = generalModel(g.charId, Color3.fromRGB(92, 123, 165));
	if (isCarried(uid) || !rootOf(model) || !target.Parent || target.Position.sub(root.Position).Magnitude > 10) { model.Destroy(); return; }
	model.SetAttribute("Revenge", true);
	model.SetAttribute("OwnerUserId", owner.UserId);
	model.SetAttribute("GeneralUid", uid);
	model.SetAttribute("CharId", g.charId);
	model.SetAttribute("MutationId", g.mutationId);
	if (g.mutationId !== "normal") model.AddTag("MutationFx");
	model.Parent = carryFolder();
	placeRoot(model, rootOf(model)!, target.CFrame);
	tryPick(model, player);
	if (carries.get(uid)?.model !== model) model.Destroy();
});

ProximityPromptService.PromptTriggered.Connect((prompt, thief) => {
	if (prompt.Name !== STEAL_PROMPT) return;
	const model = prompt.Parent?.Parent;
	if (model === undefined || !model.IsA("Model")) return;
	tryPick(model, thief);
});

Players.PlayerRemoving.Connect((player) => recordDeparture(player));
onBeforeRelease(onRelease);

task.spawn(() => {
	while (true) {
		task.wait(STEAL_TICK);
		const [ok, err] = pcall(step);
		if (!ok) warn("[steal] step error", err);
	}
});

const selfFails = selfTestSteal();
print(`[steal] self-test ${selfFails.size() === 0 ? "passed" : "FAILED: " + selfFails.join(", ")}`);
