// Server side of the field combat: validates Attack / Ultimate requests, computes hits from server positions, applies damage and knockback.
// The client only sends an aim direction; it never claims a hit. Plain server validation (no Server Authority).
import { attackHits, ATTACKS, COOLDOWN_SLACK, flatDir, isFinite, knockbackVelocity, segmentHits, BODY_RADIUS, ULTIMATES, ultimateDelay, ultimateHits, type Target } from "shared/fieldCombat";
import { armById, armDamage } from "shared/armory";
import { getFieldRemotes } from "shared/fieldNet";
import type { LordWeapon } from "shared/net";
import { attackFor, effectiveWeapon } from "shared/loadout";
import { getProfile, isHolding } from "./profile";
import { clearEnemies, damageEnemy, knockEnemy, livingEnemies, spawnBandit, visibleTo } from "./enemies";
import { isStunned, stealTargets, type StealHit } from "./stealService";

const Players = game.GetService("Players");
const Workspace = game.GetService("Workspace");
const RunService = game.GetService("RunService");

const remotes = getFieldRemotes();
const nextAttack = new Map<Player, number>();
const nextUltimate = new Map<Player, number>();

interface Shot {
	armId?: string;
	damage: number;
	owner: Player;
	pos: Vector3;
	dir: Vector3;
	travelled: number;
}
const shots: Shot[] = [];

function isConnected(player: Player): boolean {
	return (player as unknown as { Presence: EnumItem }).Presence === (Enum as unknown as { PlayerPresence: { Connected: EnumItem } }).PlayerPresence.Connected;
}

/** The weapon the server uses for a player: Studio dev override, else the profile loadout. */
export function weaponOf(player: Player): LordWeapon {
	if (RunService.IsStudio()) {
		const dev = player.GetAttribute("DebugFieldWeapon");
		if (dev === "sword" || dev === "spear" || dev === "fan") return dev;
	}
	const p = getProfile(player);
	if (p === undefined || p.lordClass === undefined) return "sword";
	return armById(p.armory.equipped)?.kind ?? attackFor(effectiveWeapon(p.lordClass, p.loadout.weapon), p.lordClass);
}

function activeArm(player: Player, kind: LordWeapon) {
	const item = armById(getProfile(player)?.armory.equipped);
	return item?.kind === kind ? item : undefined;
}

function aliveRoot(player: Player): BasePart | undefined {
	const ch = player.Character;
	const hum = ch?.FindFirstChildOfClass("Humanoid");
	const root = ch?.FindFirstChild("HumanoidRootPart");
	if (hum === undefined || hum.Health <= 0 || root === undefined || !root.IsA("BasePart")) return undefined;
	return root;
}

/** Common checks. Returns the root part and the flat unit aim, or undefined to reject. */
function validate(player: Player, aim: unknown, ready: Map<Player, number>): [BasePart, Vector3] | undefined {
	if (!typeIs(aim, "Vector3")) return undefined;
	if (!isFinite(aim.X) || !isFinite(aim.Y) || !isFinite(aim.Z)) return undefined;
	const dir = flatDir(aim);
	if (dir === undefined) return undefined;
	if (!isConnected(player)) return undefined;
	// A lord knocked down by a thief cannot attack for a moment (stealService.ts).
	if (isStunned(player)) return undefined;
	const root = aliveRoot(player);
	if (root === undefined) return undefined;
	const now = os.clock();
	if (now < (ready.get(player) ?? 0) - COOLDOWN_SLACK) return undefined;
	return [root, dir];
}

/**
 * Hit targets: living enemies (their positive ids) and the players the steal rules let this attacker hit (stealTargets:
 * the thief of an own general, or the owner of a general carried by the attacker). Strangers are never targets.
 */
function targets(attacker: Player): { list: Target[]; byId: Map<number, Model>; steal: Map<number, StealHit> } {
	const list: Target[] = [];
	const byId = new Map<number, Model>();
	for (const e of livingEnemies()) {
		if (!visibleTo(e.model, attacker)) continue;
		list.push({ id: e.id, pos: e.pos, radius: BODY_RADIUS });
		byId.set(e.id, e.model);
	}
	const steal = stealTargets(attacker);
	for (const t of steal.list) list.push(t);
	return { list, byId, steal: steal.hits };
}

function hit(player: Player, model: Model, damage: number, knock: number, from: Vector3, look: Vector3, armId?: string): void {
	const root = model.FindFirstChild("HumanoidRootPart") as BasePart | undefined;
	const hum = model.FindFirstChildOfClass("Humanoid");
	const before = hum?.Health ?? 0;
	const position = root?.Position;
	damageEnemy(model, damage, player);
	if (hum && position && before > hum.Health && player.Parent === Players) {
		remotes.Hit.FireClient(player, model, before - hum.Health, position, armId);
	}
	if (root !== undefined) knockEnemy(model, knockbackVelocity(from, root.Position, look, knock));
}

function broadcast(player: Player, kind: "attack" | "ultimate", weapon: LordWeapon, origin: Vector3, dir: Vector3): void {
	for (const other of Players.GetPlayers()) {
		if (other !== player) remotes.Fx.FireClient(other, player.UserId, kind, weapon, origin, dir);
	}
}

remotes.Attack.OnServerEvent.Connect((player, aim) => {
	const v = validate(player, aim, nextAttack);
	if (v === undefined) return;
	const [root, dir] = v;
	const weapon = weaponOf(player);
	const def = ATTACKS[weapon];
	const item = activeArm(player, weapon);
	const damage = armDamage(def.damage, item);
	nextAttack.set(player, os.clock() + def.cooldown);
	const origin = root.Position;
	if (def.shape === "arc") {
		const t = targets(player);
		for (const id of attackHits(weapon, origin, dir, t.list)) {
			const m = t.byId.get(id);
			if (m !== undefined) hit(player, m, damage, def.knockback, origin, dir, item?.id);
			const steal = t.steal.get(id);
			if (steal !== undefined) steal(origin, dir, def.knockback);
		}
	} else {
		shots.push({ armId: item?.id, damage, owner: player, pos: origin, dir, travelled: 0 });
	}
	broadcast(player, "attack", weapon, origin, dir);
});

remotes.Ultimate.OnServerEvent.Connect((player, aim) => {
	const v = validate(player, aim, nextUltimate);
	if (v === undefined) return;
	// A thief carrying a general cannot use an ultimate (stealService.ts).
	if (isHolding(player.UserId)) return;
	const [root, dir] = v;
	const weapon = weaponOf(player);
	const def = ULTIMATES[weapon];
	const item = activeArm(player, weapon);
	const damage = armDamage(def.damage, item);
	nextUltimate.set(player, os.clock() + def.cooldown);
	const origin = root.Position;
	const t = targets(player);
	// Who is hit is decided now (server positions); the damage lands when the effect reaches each target.
	for (const id of ultimateHits(weapon, origin, dir, t.list)) {
		const steal = t.steal.get(id);
		if (steal !== undefined) {
			steal(origin, dir, def.knockback);
			continue;
		}
		const m = t.byId.get(id);
		const root = m?.FindFirstChild("HumanoidRootPart");
		if (m === undefined || root === undefined || !root.IsA("BasePart")) continue;
		task.delay(ultimateDelay(weapon, origin, dir, root.Position), () => {
			const hum = m.FindFirstChildOfClass("Humanoid");
			if (m.Parent !== undefined && hum !== undefined && hum.Health > 0) hit(player, m, damage, def.knockback, origin, dir, item?.id);
		});
	}
	broadcast(player, "ultimate", weapon, origin, dir);
});

// Fan projectiles fly on the server and sweep each frame segment against the live enemy positions.
RunService.Heartbeat.Connect((dt) => {
	for (let i = shots.size() - 1; i >= 0; i--) {
		const s = shots[i];
		const def = ATTACKS.fan;
		const step = math.min(def.speed * dt, def.range - s.travelled);
		const to = s.pos.add(s.dir.mul(step));
		let done = s.travelled + step >= def.range;
		for (const e of livingEnemies()) {
			if (!visibleTo(e.model, s.owner)) continue;
			if (segmentHits(s.pos, to, def.width, { id: e.id, pos: e.pos, radius: BODY_RADIUS })) {
				hit(s.owner, e.model, s.damage, def.knockback, s.pos, s.dir, s.armId);
				done = true;
				break;
			}
		}
		if (!done) {
			const steal = stealTargets(s.owner);
			for (const t of steal.list) {
				if (segmentHits(s.pos, to, def.width, t)) {
					const hitSteal = steal.hits.get(t.id);
					if (hitSteal !== undefined) hitSteal(s.pos, s.dir, def.knockback);
					done = true;
					break;
				}
			}
		}
		s.pos = to;
		s.travelled += step;
		if (done) shots.remove(i);
	}
});

// Tell each client which weapon the server uses (for its local visuals and cooldown ring).
export function sendWeapon(player: Player): void {
	if (player.Parent !== Players) return;
	const kind = weaponOf(player);
	const id = activeArm(player, kind)?.id ?? kind;
	player.SetAttribute("FieldArm", id);
	remotes.Weapon.FireClient(player, kind, id);
}
Players.PlayerAdded.Connect((p) => {
	task.spawn(() => {
		while (!isConnected(p) && p.Parent === Players) task.wait(0.2);
		p.GetAttributeChangedSignal("DebugFieldWeapon").Connect(() => sendWeapon(p));
		p.CharacterAdded.Connect(() => task.delay(1, () => sendWeapon(p)));
		while (!getProfile(p) && p.Parent === Players) task.wait(0.2);
		sendWeapon(p);
	});
});
Players.PlayerRemoving.Connect((p) => {
	nextAttack.delete(p);
	nextUltimate.delete(p);
});

// Dev hook (Studio Play only): Workspace attribute DevSpawnBandits = n spawns n bandits near the first player, then resets itself to 0.
function devSpawn(): void {
	if (!RunService.IsStudio() || !RunService.IsRunning()) return;
	const n = Workspace.GetAttribute("DevSpawnBandits");
	if (!typeIs(n, "number") || n <= 0) return;
	Workspace.SetAttribute("DevSpawnBandits", 0);
	for (const p of Players.GetPlayers()) {
		const root = p.Character?.FindFirstChild("HumanoidRootPart");
		if (root === undefined || !root.IsA("BasePart")) continue;
		for (let i = 0; i < n; i++) {
			const a = (i / n) * math.pi * 0.8 - math.pi * 0.4;
			const offset = new Vector3(math.sin(a), 0, -math.cos(a)).mul(18);
			task.spawn(() => spawnBandit(root.Position.add(offset).add(new Vector3(0, 3, 0))));
		}
		break;
	}
}
Workspace.GetAttributeChangedSignal("DevSpawnBandits").Connect(devSpawn);
Workspace.GetAttributeChangedSignal("DevClearBandits").Connect(() => {
	if (Workspace.GetAttribute("DevClearBandits") === true && RunService.IsRunning()) {
		Workspace.SetAttribute("DevClearBandits", undefined);
		clearEnemies();
	}
});
