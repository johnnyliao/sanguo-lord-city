import { tryFlying } from "./flyingCast";
import { FLIGHT } from "shared/flyingSlash";
// Server: the garrison of a city (留守武將). Pressing 挑戰 on a general of a guarded city starts a siege: the two generals
// nearest to the invader leave their stands and fight. When both are down the invader has CLEAR_SECONDS to take one general,
// through the usual escort (stealService.ts). Rules and numbers: shared/defenseRules.ts.
// Only the look changes: the generals stay in their slots, so income goes on and a crash or a leave loses nothing.
import { tryFierce } from "./fierceCast";
import { FIERCE } from "shared/fierceSlash";
import { trySwordFan } from "./swordFanCast";
import { GUARD } from "shared/armory";
import type { OwnedGeneral } from "shared/city";
import { fieldIdleOf } from "shared/charAnims";
import { getCityRemotes } from "shared/cityNet";
import { RAW_CHARACTERS } from "shared/combat/data";
import { BUDDY_SWING, buddySpeed } from "shared/companionCombat";
import {
	canChallenge, GARRISON, GARRISON_MAX, knockDown, LORD_BLOW, mayTake, RETRY_SECONDS, selfTestDefense, siegeOver, startSiege, type Siege, type SiegeLoss,
} from "shared/defenseRules";
import { factionColor } from "shared/factionColor";
import { BODY_RADIUS, MELEE_HEIGHT, type Target } from "shared/fieldCombat";
import { getFieldRemotes } from "shared/fieldNet";
import { insidePlot, PLOT_DEPTH, PLOT_WIDTH, plotCFrame } from "shared/mapLayout";
import { scaleDisplay } from "shared/mutationVisual";
import { ESCORT_GROUP } from "./collisionGroups";
import { buildStealPrompt, refreshCity } from "./displayService";
import { blowLord, playMoveAnims } from "./enemies";
import { attachEnemyPlate } from "./enemyPlate";
import { attachEnemyWeapon } from "./enemyWeapon";
import { dressPrompt, embattled, guarded, offStand, sieges, TOWER_MODEL } from "./garrisonState";
import { generalModel } from "./generalModel";
import { cities, type NpcCity } from "./npcCities";
import { getPlotOf } from "./plotService";
import { getProfile, isCarried, isHolding } from "./profile";

const Players = game.GetService("Players");
const Workspace = game.GetService("Workspace");
const remotes = getCityRemotes();
const field = getFieldRemotes();

const TICK = 0.1;
/** Same clip as SHARED_ANIMS.knockdown on the client; held near its end while the general is down. */
const KNOCKDOWN = "rbxassetid://73574455643973";
const KNOCKDOWN_HOLD = 0.94;
/** The generals stay this far inside the city's edge. */
const EDGE = 4;
/** Room between a general and a stand: the escort group walks through stands, so the body would end up inside. */
const STAND_ROOM = 3.5;
/** Closer to a stand than this, the body or the blade is still in it: step out first, then swing. */
const SWING_ROOM = 3;
/** A general that cannot get clear of a stand for this long swings anyway, so a boxed-in invader is never safe. */
const CRAMPED_SECONDS = 1.5;
/** The same for a beaten one, who lies stretched out. The stands are 12 apart, so stay below 6. */
const DOWN_ROOM = 5.5;
/** Never this close to the invader: a spot pushed out of a stand may land on the invader, who then blocks the way to it. */
const FOE_ROOM = 3.5;
/** Two generals closer than this step apart. */
const SPREAD = 5;

interface Guard {
	/** Target id: negative and fractional, so it never meets a player, raid or enemy id. */
	id: number;
	general: OwnedGeneral;
	model: Model;
	root: BasePart;
	hum: Humanoid;
	anim: ReturnType<typeof playMoveAnims>;
	fall?: AnimationTrack;
	ready: number;
	swingUntil: number;
	/** os.clock since when it stands too close to a stand. */
	crampedAt?: number;
	down: boolean;
}

interface Battle {
	ownerId: number;
	/** Exactly one of the two: the NPC city, or the lord whose city it is. */
	npc?: NpcCity;
	owner?: Player;
	plot: number;
	invader: Player;
	state: Siege;
	guards: Guard[];
	/** Every general that left its stand. */
	uids: string[];
	/** The general being carried off. */
	taken?: string;
	outsideSince?: number;
	/** os.clock of the owner's last hit that counted. */
	blowAt?: number;
}

const battles = new Map<number, Battle>();
/** "userId:ownerId" -> when that lord may challenge that city again. */
const retry = new Map<string, number>();

const LOSS_TEXT: Record<SiegeLoss, string> = {
	time: "時間到，挑戰失敗",
	left: "離開城池太久，挑戰失敗",
	down: "你倒下了，挑戰失敗",
};
/** The report the lord of the city gets when the city held. */
const HELD_TEXT: Record<SiegeLoss, string> = {
	time: "守到時間結束",
	left: "對方逃出城了",
	down: "入侵者被打倒",
};

function say(player: Player, tone: string, text: string): void {
	if (player.Parent === Players) remotes.StealAlert.FireClient(player, tone, text, "-");
}

/** To the lord of the city. `track` moves their arrow, except while it shows them the way home with a stolen general. */
function warnOwner(b: Battle, tone: string, text: string, track: string): void {
	const owner = b.owner;
	if (!owner || owner === b.invader || owner.Parent !== Players) return;
	remotes.StealAlert.FireClient(owner, tone, text, isHolding(owner.UserId) ? "-" : track);
}

/** The city changed hands or its lord left. */
function gone(b: Battle): boolean {
	if (b.npc) return cities.get(b.ownerId) !== b.npc;
	return b.owner?.Parent !== Players || getPlotOf(b.ownerId) !== b.plot;
}

function plotModel(plot: number): Instance | undefined {
	return Workspace.FindFirstChild("World")?.FindFirstChild(string.format("Plot%02d", plot));
}

function flat(v: Vector3): Vector3 {
	return new Vector3(v.X, 0, v.Z);
}

function aliveRoot(player: Player): BasePart | undefined {
	const hum = player.Character?.FindFirstChildOfClass("Humanoid");
	return hum && hum.Health > 0 ? hum.RootPart : undefined;
}

/** Tells the HUDs of the invader and of the city's lord (siegeUi.client.ts) and the prompts of the city about the phase. */
function publish(b: Battle): void {
	const s = b.state;
	sieges.set(b.ownerId, s.kind);
	b.invader.SetAttribute("SiegeLeft", s.kind === "fight" ? s.standing : 0);
	b.invader.SetAttribute("SiegeUntil", s.kind === "carry" ? undefined : s.until);
	b.invader.SetAttribute("SiegeKind", s.kind === "carry" ? undefined : s.kind);
	if (b.owner) {
		b.owner.SetAttribute("DefendLeft", s.kind === "fight" ? s.standing : 0);
		b.owner.SetAttribute("DefendUntil", s.kind === "carry" ? undefined : s.until);
		b.owner.SetAttribute("SiegeFoe", s.kind === "carry" ? undefined : b.invader.UserId);
		b.owner.SetAttribute("DefendKind", s.kind === "carry" ? undefined : s.kind);
	}
	dressPrompts(b);
}

function dressPrompts(b: Battle): void {
	const holders: Instance[] = b.guards.map((g) => g.model);
	const stands = plotModel(b.plot)?.FindFirstChild("Displays");
	if (stands) holders.push(stands);
	for (const holder of holders) {
		for (const d of holder.GetDescendants()) if (d.IsA("ProximityPrompt")) dressPrompt(d, b.ownerId);
	}
}

/** Steps a general down from its stand: the display model is replaced by an armed one that leaps towards the invader. */
function stepDown(b: Battle, general: OwnedGeneral, display: Model, order: number, foe: Vector3): void {
	const def = RAW_CHARACTERS.find((d) => d.id === general.charId);
	const from = display.FindFirstChild("HumanoidRootPart");
	if (!def || !from?.IsA("BasePart")) return;
	const model = generalModel(general.charId, factionColor(def.country));
	const root = model.FindFirstChild("HumanoidRootPart");
	const hum = model.FindFirstChildOfClass("Humanoid");
	if (!root?.IsA("BasePart") || !hum) {
		model.Destroy();
		return;
	}
	model.Name = `Garrison_${b.plot}_${order}`;
	model.PrimaryPart = root;
	scaleDisplay(model, general.mutationId, true);
	model.SetAttribute("CharId", general.charId);
	model.SetAttribute("GeneralUid", general.uid);
	model.SetAttribute("OwnerUserId", b.ownerId);
	model.SetAttribute("StealState", "stand");
	model.SetAttribute("EnemyKind", "elite");
	// The client aims at tagged enemies; RaidOwner limits this one to the invader.
	model.SetAttribute("RaidOwner", b.invader.UserId);
	if (general.mutationId !== "normal") {
		model.SetAttribute("MutationId", general.mutationId);
		model.AddTag("MutationFx");
	}
	attachEnemyWeapon(model, general.charId);
	for (const part of model.GetDescendants()) {
		if (!part.IsA("BasePart")) continue;
		part.Anchored = false;
		part.CanCollide = part === root;
		part.CanTouch = part.CanQuery = false;
		part.CollisionGroup = ESCORT_GROUP;
	}
	for (const state of [Enum.HumanoidStateType.FallingDown, Enum.HumanoidStateType.Ragdoll]) hum.SetStateEnabled(state, false);
	hum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None;
	hum.MaxHealth = GARRISON.hp;
	hum.Health = GARRISON.hp;
	hum.WalkSpeed = GARRISON.speed;
	attachEnemyPlate(model, def.name, "elite", undefined, "守將");

	const to = flat(foe.sub(from.Position));
	const dir = to.Magnitude > 0.1 ? to.Unit : flat(from.CFrame.LookVector).Unit;
	const spot = from.Position.add(new Vector3(0, 1, 0));
	model.PivotTo(CFrame.lookAt(spot, spot.add(dir)));
	offStand.add(general.uid);
	b.uids.push(general.uid);
	display.Destroy();
	model.Parent = Workspace;
	root.SetNetworkOwner(undefined);
	root.AssemblyLinearVelocity = dir.mul(math.min(18, to.Magnitude)).add(new Vector3(0, 26, 0));
	const anim = playMoveAnims(hum, "rbxassetid://100367276490268", fieldIdleOf(general.charId));
	model.AddTag("FieldEnemy");
	const now = os.clock();
	b.guards.push({
		id: -3000000.5 - b.plot * 10 - order, general, model, root, hum, anim, down: false,
		ready: now + GARRISON.firstSwing + order * GARRISON.stagger, swingUntil: 0,
	});
}

/** The siege ends: the generals that are not carried off stand on their stands again. */
function finish(b: Battle, loss?: SiegeLoss): void {
	if (battles.get(b.ownerId) !== b) return;
	battles.delete(b.ownerId);
	sieges.delete(b.ownerId);
	for (const uid of b.uids) offStand.delete(uid);
	for (const g of b.guards) g.model.Destroy();
	for (const name of ["SiegeKind", "SiegeUntil", "SiegeLeft"]) b.invader.SetAttribute(name, undefined);
	for (const name of ["DefendKind", "DefendUntil", "DefendLeft", "SiegeFoe"]) b.owner?.SetAttribute(name, undefined);
	if (loss) {
		retry.set(`${b.invader.UserId}:${b.ownerId}`, Workspace.GetServerTimeNow() + RETRY_SECONDS);
		say(b.invader, "info", LOSS_TEXT[loss]);
		const beaten = b.guards.filter((g) => g.down).size();
		warnOwner(b, "good", `守城成功！${HELD_TEXT[loss]}・守將倒下 ${beaten} 名`, "");
	}
	if (!gone(b)) refreshCity(b.ownerId);
}

function begin(player: Player, ownerId: number, now: number): string {
	const npc = cities.get(ownerId);
	const owner = npc ? undefined : (Players.GetPlayerByUserId(ownerId) as Player | undefined);
	const troops = npc ? npc.troops : owner && getProfile(owner)?.generals;
	if (!troops) return "找不到這位武將";
	const foe = aliveRoot(player);
	const plot = getPlotOf(ownerId);
	if (!foe || plot === undefined) return "先進城才能挑戰";
	const stands = plotModel(plot)?.FindFirstChild("Displays");
	const posted: { general: OwnedGeneral; display: Model; gap: number }[] = [];
	for (const display of stands?.GetChildren() ?? []) {
		const root = display.FindFirstChild("HumanoidRootPart");
		const general = troops.find((g) => g.uid === display.GetAttribute("GeneralUid"));
		if (!display.IsA("Model") || !root?.IsA("BasePart") || !general || isCarried(general.uid)) continue;
		posted.push({ general, display, gap: root.Position.sub(foe.Position).Magnitude });
	}
	let besieging = false;
	for (const [, other] of battles) if (other.invader === player) besieging = true;
	const key = `${player.UserId}:${ownerId}`;
	const answer = canChallenge({
		now, besieging, busy: battles.has(ownerId),
		insideCity: insidePlot(plot, foe.Position),
		gateLocked: plotModel(plot)?.GetAttribute("GateKind") === "locked",
		stealable: posted.filter((p) => !p.general.bound && !p.general.isStarter).size(),
		retryAt: retry.get(key),
	});
	if (answer !== "ok") return answer;
	retry.delete(key);
	posted.sort((a, b) => a.gap < b.gap);
	const b: Battle = { ownerId, npc, owner, plot, invader: player, state: { kind: "carry" }, guards: [], uids: [] };
	battles.set(ownerId, b);
	for (let i = 0; i < math.min(GARRISON_MAX, posted.size()); i++) stepDown(b, posted[i].general, posted[i].display, i, foe.Position);
	b.state = startSiege(now, b.guards.size());
	publish(b);
	say(player, "bad", `守將迎戰！打倒 ${b.guards.size()} 名守將，就能綁走一位武將`);
	warnOwner(b, "bad", `${player.DisplayName} 攻打你的城！快回去幫守將！`, "gate");
	return "";
}

/**
 * A lord finished the prompt on a general that the steal rules allow. "take" when the general may be carried off now;
 * otherwise a siege was started or refused, and the text says why ("" when the lord was already told).
 */
export function askGarrison(player: Player, ownerId: number): string {
	if (!guarded(ownerId)) return "take";
	const now = Workspace.GetServerTimeNow();
	const b = battles.get(ownerId);
	if (b && b.invader === player) return mayTake(b.state, now) ? "take" : "先打倒守將";
	return begin(player, ownerId, now);
}

/**
 * `thief` takes `uid` with `model`, which the escort owns from here on: a beaten general gets up without weapon and plate.
 * Somebody else than the invader can do so too, by a revenge or with a dropped companion: the siege then goes on without it.
 */
export function garrisonTaken(thief: Player, ownerId: number, uid: string, model: Model): void {
	const b = battles.get(ownerId);
	if (!b) return;
	const index = b.guards.findIndex((g) => g.general.uid === uid);
	const g = index >= 0 ? b.guards[index] : undefined;
	if (g) b.guards.remove(index);
	// A revenge brings its own model.
	if (g && g.model !== model) g.model.Destroy();
	if (b.invader !== thief) {
		if (g && !g.down) guardOut(b);
		return;
	}
	b.taken = uid;
	if (g && g.model === model) {
		g.fall?.Stop(0.2);
		g.anim.idle?.Stop(0.2);
		g.model.FindFirstChild("Weapon")?.Destroy();
		g.model.RemoveTag("GarrisonDown");
		g.model.SetAttribute("EnemyKind", undefined);
		g.model.SetAttribute("RaidOwner", undefined);
	}
	b.state = { kind: "carry" };
	publish(b);
}

/**
 * The escort of `uid` ended (delivered, given back or dropped). Told by stealService.ts: the uid's carried mark is no sign,
 * because an NPC lord's counter-raid freezes the same general again in the moment of the delivery.
 */
export function garrisonReleased(uid: string): void {
	for (const [, b] of battles) {
		if (b.state.kind !== "carry" || b.taken !== uid) continue;
		finish(b);
		return;
	}
}

/** Moves a point that is on or right beside a stand out over the nearest side, `room` studs clear of it. */
function clearOfStands(plot: number, point: Vector3, room: number): Vector3 {
	for (let i = 1; i <= 5; i++) {
		// The arrow tower is in the way like a stand.
		const stand = i === 5 ? plotModel(plot)?.FindFirstChild(TOWER_MODEL)?.FindFirstChild("Base") : plotModel(plot)?.FindFirstChild(`Stand${i}`);
		if (!stand?.IsA("BasePart")) continue;
		// The stands are upright blocks or cylinders: the footprint is taken from the world directions of their axes.
		const at = point.sub(stand.Position);
		const { X: sx, Y: sy, Z: sz } = stand.Size;
		const frame = plotCFrame(plot - 1);
		const span = (axis: Vector3) =>
			(math.abs(axis.Dot(stand.CFrame.RightVector)) * sx + math.abs(axis.Dot(stand.CFrame.UpVector)) * sy + math.abs(axis.Dot(stand.CFrame.LookVector)) * sz) / 2 + room;
		const right = frame.RightVector;
		const front = frame.LookVector;
		const x = at.Dot(right);
		const z = at.Dot(front);
		const overX = span(right) - math.abs(x);
		const overZ = span(front) - math.abs(z);
		if (overX <= 0 || overZ <= 0) continue;
		return point.add(overX < overZ ? right.mul(x < 0 ? -overX : overX) : front.mul(z < 0 ? -overZ : overZ));
	}
	return point;
}

/** One guard less: tells both sides, and opens the city after the last one. */
function guardOut(b: Battle): void {
	b.state = knockDown(b.state, Workspace.GetServerTimeNow());
	if (b.state.kind === "clear") for (const beaten of b.guards) buildStealPrompt(beaten.root, beaten.general, b.ownerId);
	publish(b);
	if (b.state.kind === "clear") {
		say(b.invader, "good", "守將全倒了！快綁走一位武將");
		warnOwner(b, "bad", "守將全倒了！快攔住入侵者！", "gate");
	} else if (b.state.kind === "fight") say(b.invader, "good", `打倒一名！還剩 ${b.state.standing} 名守將`);
}

function knockOut(b: Battle, g: Guard): void {
	g.down = true;
	const spot = clearOfStands(b.plot, g.root.Position, DOWN_ROOM);
	if (spot !== g.root.Position) g.root.CFrame = g.root.CFrame.Rotation.add(spot);
	// Never dead: a dead Humanoid falls apart and could not walk in the escort.
	g.hum.Health = 1;
	g.hum.Move(Vector3.zero);
	g.anim.run?.Stop(0.05);
	g.model.RemoveTag("FieldEnemy");
	g.model.FindFirstChild("EnemyPlate", true)?.Destroy();
	const clip = new Instance("Animation");
	clip.AnimationId = KNOCKDOWN;
	const animator = g.hum.FindFirstChildOfClass("Animator");
	if (animator) {
		const fall = animator.LoadAnimation(clip);
		fall.Priority = Enum.AnimationPriority.Action2;
		fall.Looped = false;
		fall.Play(0.08);
		g.fall = fall;
		task.spawn(() => {
			const limit = os.clock() + 3;
			while (g.fall?.IsPlaying && os.clock() < limit) {
				if (fall.Length > 0 && fall.TimePosition >= fall.Length * KNOCKDOWN_HOLD - 0.05) {
					fall.AdjustSpeed(0);
					return;
				}
				task.wait();
			}
		});
	}
	g.model.AddTag("GarrisonDown");
	guardOut(b);
}

/** The generals this lord may hit: the ones still standing in their own siege. */
export function garrisonTargets(attacker: Player): { target: Target; model: Model; hit: (from: Vector3, look: Vector3, damage: number) => void }[] {
	const list: { target: Target; model: Model; hit: (from: Vector3, look: Vector3, damage: number) => void }[] = [];
	for (const [, b] of battles) {
		if (b.invader !== attacker || b.state.kind !== "fight") continue;
		for (const g of b.guards) {
			if (g.down) continue;
			list.push({
				target: { id: g.id, pos: g.root.Position, radius: BODY_RADIUS },
				model: g.model,
				hit: (from, look, damage) => {
					if (g.down || battles.get(b.ownerId) !== b || damage <= 0) return;
					attacker.SetAttribute("FieldCombatAt", os.clock());
					if (g.hum.Health <= damage) {
						knockOut(b, g);
						return;
					}
					g.hum.Health -= damage;
					if (os.clock() < g.swingUntil) return;
					const away = flat(g.root.Position.sub(from));
					const push = (away.Magnitude > 0.1 ? away.Unit : look).mul(12);
					g.root.AssemblyLinearVelocity = new Vector3(push.X, g.root.AssemblyLinearVelocity.Y, push.Z);
				},
			});
		}
	}
	return list;
}

/** The city this player is besieging, a general on the chain included. */
export function besiegedBy(player: Player): number | undefined {
	for (const [, b] of battles) if (b.invader === player) return b.ownerId;
	return undefined;
}

/** The lord of the city and the invader against each other, until a general is taken: then the escort rules of stealService.ts apply. */
export interface Duel {
	foe: Player;
	/** The attacker defends their city: the hit hurts the invader. Otherwise the invader stuns the lord. */
	defending: boolean;
	/** Whether the hit still counts; a counted hit on the invader takes health. */
	land: () => boolean;
}

function lordBlow(b: Battle): boolean {
	const now = os.clock();
	const hum = b.invader.Character?.FindFirstChildOfClass("Humanoid");
	if (!hum || hum.Health <= 0 || b.invader.GetAttribute("Capturing") || now - (b.blowAt ?? 0) < LORD_BLOW.gap) return false;
	b.blowAt = now;
	const shielded = ((b.invader.GetAttribute("GuardUntil") as number | undefined) ?? 0) > Workspace.GetServerTimeNow();
	b.invader.SetAttribute("FieldCombatAt", now);
	hum.TakeDamage(LORD_BLOW.damage * (shielded ? 1 - GUARD.cut : 1));
	return true;
}

export function garrisonDuels(attacker: Player): Duel[] {
	const list: Duel[] = [];
	for (const [, b] of battles) {
		const owner = b.owner;
		if (!owner || owner === b.invader || !embattled(b.ownerId)) continue;
		const on = () => battles.get(b.ownerId) === b && embattled(b.ownerId);
		if (owner === attacker) list.push({ foe: b.invader, defending: true, land: () => on() && lordBlow(b) });
		else if (b.invader === attacker) list.push({ foe: owner, defending: false, land: on });
	}
	return list;
}

/** A little more than the farthest a blow pushes the lord (3.4 studs measured). */
const BLOW_ROOM = 4;

/** The blade lands: only if the invader is still in reach and in front of the swing. */
function strike(b: Battle, g: Guard): void {
	if (g.down || battles.get(b.ownerId) !== b || b.state.kind !== "fight") return;
	const foe = aliveRoot(b.invader);
	const hum = b.invader.Character?.FindFirstChildOfClass("Humanoid");
	if (!foe || !hum) return;
	const to = flat(foe.Position.sub(g.root.Position));
	if (to.Magnitude > GARRISON.hitReach || math.abs(foe.Position.Y - g.root.Position.Y) > MELEE_HEIGHT) return;
	if (to.Magnitude > 0.1 && flat(g.root.CFrame.LookVector).Unit.Dot(to.Unit) < 0.3) return;
	// No push over the edge of the city: the siege is lost after a few seconds outside.
	const push = to.Magnitude > 0.1 && insidePlot(b.plot, foe.Position.add(to.Unit.mul(BLOW_ROOM))) ? to : Vector3.zero;
	blowLord(g.model, b.invader, hum, foe, GARRISON.damage, push);
}

/** Keeps a goal inside the city. */
function insideCity(plot: number, goal: Vector3): Vector3 {
	const frame = plotCFrame(plot - 1);
	const at = frame.PointToObjectSpace(goal);
	const x = PLOT_WIDTH / 2 - EDGE;
	const z = PLOT_DEPTH / 2 - EDGE;
	return frame.PointToWorldSpace(new Vector3(math.clamp(at.X, -x, x), at.Y, math.clamp(at.Z, -z, z)));
}

/** Degrees around the invader, tried in turn. */
const DETOURS = [0, 50, -50, 100, -100, 150, -150];

/** Where to stand against the invader: on `side` if that spot is free, else further round. Never a place out of reach. */
function fightingSpot(plot: number, foe: Vector3, side: Vector3): Vector3 {
	const wanted = foe.add(side.mul(GARRISON.reach - 1));
	for (const turn of DETOURS) {
		const dir = CFrame.Angles(0, math.rad(turn), 0).VectorToWorldSpace(side);
		const spot = insideCity(plot, clearOfStands(plot, foe.add(dir.mul(GARRISON.reach - 1)), STAND_ROOM));
		const away = flat(spot.sub(foe)).Magnitude;
		if (away >= FOE_ROOM && away <= GARRISON.reach - 0.5) return spot;
	}
	// Boxed in: better inside a stand than a corner where the invader is safe.
	return insideCity(plot, wanted);
}

function moveGuard(b: Battle, g: Guard, foe: BasePart, now: number): void {
	if (g.down) return;
	if (now < g.swingUntil) {
		g.hum.Move(Vector3.zero);
		return;
	}
	const pos = g.root.Position;
	const to = flat(foe.Position.sub(pos));
	const near = to.Magnitude <= GARRISON.reach && math.abs(foe.Position.Y - pos.Y) <= MELEE_HEIGHT;
	const facing = to.Magnitude > 0.1 ? to.Unit : flat(g.root.CFrame.LookVector).Unit;
	const cramped = clearOfStands(b.plot, pos, SWING_ROOM) !== pos;
	if (!cramped) g.crampedAt = undefined;
	else if (g.crampedAt === undefined) g.crampedAt = now;
	const free = g.crampedAt === undefined || now - g.crampedAt > CRAMPED_SECONDS;
	if (near && free && now >= g.ready && !b.invader.GetAttribute("Capturing")) {
		const speed = buddySpeed(g.general.mutationId);
		g.ready = now + GARRISON.cooldown;
		g.swingUntil = now + BUDDY_SWING.follow / speed;
		g.hum.Move(Vector3.zero);
		g.anim.run?.Stop(0.1);
		g.root.CFrame = CFrame.lookAt(pos, pos.add(facing));
		const contact = BUDDY_SWING.contact / speed;
		const invader = b.invader.Character;
		const valid = () => !g.down && battles.get(b.ownerId) === b && b.state.kind === "fight" &&
			b.invader.Character === invader && !b.invader.GetAttribute("Capturing");
		if (invader && g.general.skill === "fan" && trySwordFan(g.general.instanceId, g.model, g.root.CFrame, contact, valid,
			() => [invader],
			(_, hum) => {
				if (hum.RootPart) blowLord(g.model, b.invader, hum, hum.RootPart, GARRISON.damage, Vector3.zero);
			})) return;
		if (invader && g.general.skill === "fierce" && tryFierce(g.general.instanceId, g.model, g.root.CFrame, valid, () => [invader],
			(_, hum, cut, axis) => {
				if (hum.RootPart) blowLord(g.model, b.invader, hum, hum.RootPart, cut.guard, axis, cut.push);
			})) {
			g.ready = g.swingUntil = now + FIERCE.duration;
			return;
		}
		if (invader && g.general.skill === "flying" && tryFlying(g.general.instanceId, g.model, g.root.CFrame, valid, () => [invader],
			(_, hum, last, axis) => {
				if (hum.RootPart) blowLord(g.model, b.invader, hum, hum.RootPart, 1, axis, last ? 6 : 0);
			})) {
			g.ready = g.swingUntil = now + FLIGHT.duration;
			return;
		}
		field.BuddySwing.FireAllClients(g.model);
		task.delay(contact, () => strike(b, g));
		return;
	}
	// Stand just inside reach, on this general's own side of the invader and clear of the other general.
	let side = facing.mul(-1);
	for (const other of b.guards) {
		if (other === g || other.down) continue;
		const apart = flat(pos.sub(other.root.Position));
		if (apart.Magnitude >= SPREAD) continue;
		const across = new Vector3(-side.Z, 0, side.X);
		const sign = apart.Magnitude > 0.2 ? math.sign(apart.Dot(across)) : 0;
		side = side.add(across.mul(sign !== 0 ? sign : g.id > other.id ? 1 : -1)).Unit;
	}
	const goal = fightingSpot(b.plot, foe.Position, side);
	const gap = flat(goal.sub(pos)).Magnitude;
	if (gap > (near && !cramped ? 2 : 0.4)) {
		g.hum.MoveTo(goal);
		if (!g.anim.run?.IsPlaying) g.anim.run?.Play();
		return;
	}
	g.hum.Move(Vector3.zero);
	if (g.anim.run?.IsPlaying) g.anim.run.Stop();
	if (g.root.CFrame.LookVector.Dot(facing) < 0.99) g.root.CFrame = CFrame.lookAt(pos, pos.add(facing));
}

function step(b: Battle): void {
	if (b.invader.Parent !== Players || gone(b)) {
		if (b.state.kind !== "carry") {
			say(b.invader, "info", b.npc ? "這座城換人了，挑戰取消" : "城主離開了，挑戰取消");
			if (!gone(b)) warnOwner(b, "good", "守城成功！入侵者離線了", "");
		}
		finish(b);
		return;
	}
	if (b.state.kind === "carry") {
		// The escort ends the siege (garrisonReleased).
		return;
	}
	const now = Workspace.GetServerTimeNow();
	const foe = aliveRoot(b.invader);
	if (foe && insidePlot(b.plot, foe.Position)) b.outsideSince = undefined;
	else if (b.outsideSince === undefined) b.outsideSince = now;
	const loss = siegeOver(b.state, now, foe !== undefined, b.outsideSince);
	if (loss) {
		finish(b, loss);
		return;
	}
	if (b.state.kind !== "fight" || !foe) return;
	for (const g of b.guards) {
		// Fell out of the world: end the siege without a penalty instead of leaving one nobody can win.
		if (!g.down && (g.model.Parent === undefined || g.root.Parent === undefined)) {
			finish(b);
			return;
		}
		moveGuard(b, g, foe, os.clock());
	}
}

task.spawn(() => {
	while (true) {
		task.wait(TICK);
		const list: Battle[] = [];
		for (const [, b] of battles) list.push(b);
		for (const b of list) {
			const [ok, err] = pcall(() => step(b));
			if (ok) continue;
			warn("[garrison] step error", err);
			finish(b);
		}
	}
});

const fails = selfTestDefense();
print(`[garrison] self-test ${fails.size() === 0 ? "passed" : "FAILED: " + fails.join(", ")}`);
