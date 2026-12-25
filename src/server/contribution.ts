import { captureProgress, effectiveHeal, SUPPORT_WEIGHT } from "shared/captureRules";
import { rarityOf, type Rarity } from "shared/mutationRules";
import { getCityRemotes } from "shared/cityNet";
import { lordCombatStats, lordLevelOf } from "shared/rank";

const players = game.GetService("Players");
const remote = getCityRemotes().CaptureProgress;
interface Fight {
	model: Model;
	rarity: Rarity;
	hp: number;
	scores: Map<Player, number>;
}
const fights = new Map<Model, Fight>();
// Only outstanding general damage can earn healing credit. Other healing retires wounds too.
interface Wounds {
	byFight: Map<Fight, number>;
	health: number;
	changed: RBXScriptConnection;
}
const injuries = new Map<Humanoid, Wounds>();

export function startFight(model: Model, hp: number): void {
	model.SetAttribute("BattleId", game.GetService("HttpService").GenerateGUID(false));
	fights.set(model, { model, hp, rarity: rarityOf(model.GetAttribute("CharId") as string), scores: new Map() });
	model.Destroying.Once(() => finishFight(model));
}

function credit(fight: Fight, player: Player, amount: number): void {
	if (amount <= 0 || player.Parent !== players) return;
	const score = (fight.scores.get(player) ?? 0) + amount;
	fight.scores.set(player, score);
	remote.FireClient(player, fight.model, captureProgress(fight.rarity, fight.hp, score));
}

export function recordHit(model: Model, player: Player, damage: number): void {
	const fight = fights.get(model);
	if (fight) credit(fight, player, damage);
}

function clearWounds(hum: Humanoid): void {
	injuries.get(hum)?.changed.Disconnect();
	injuries.delete(hum);
}

function consume(hum: Humanoid, restored: number, healer?: Player): void {
	const wounds = injuries.get(hum);
	if (!wounds) return;
	for (const [fight, loss] of wounds.byFight) {
		const used = effectiveHeal(restored, loss);
		if (healer) credit(fight, healer, used * SUPPORT_WEIGHT);
		if (used >= loss) wounds.byFight.delete(fight);
		else wounds.byFight.set(fight, loss - used);
		restored -= used;
		if (restored <= 0) break;
	}
	if (wounds.byFight.size() === 0) clearWounds(hum);
}

// Read live health so deferred signals cannot count a scripted heal twice.
function syncHealth(hum: Humanoid): void {
	const wounds = injuries.get(hum);
	if (!wounds) return;
	if (hum.Health <= 0) return clearWounds(hum);
	const delta = hum.Health - wounds.health;
	wounds.health = hum.Health;
	if (delta > 0) consume(hum, delta);
}

export function applyBlow(model: Model, player: Player, hum: Humanoid, damage: number, absorbed: number): void {
	syncHealth(hum);
	const before = hum.Health;
	hum.TakeDamage(damage);
	const fight = fights.get(model);
	if (!fight) return;
	credit(fight, player, absorbed * SUPPORT_WEIGHT);
	const loss = before - hum.Health;
	if (loss <= 0 || hum.Health <= 0) return;
	let wounds = injuries.get(hum);
	if (!wounds) {
		const changed = hum.HealthChanged.Connect(() => syncHealth(hum));
		wounds = { byFight: new Map(), health: hum.Health, changed };
		injuries.set(hum, wounds);
	}
	wounds.health = hum.Health;
	wounds.byFight.set(fight, (wounds.byFight.get(fight) ?? 0) + loss);
}

export function healLord(player: Player, hum: Humanoid, amount: number): void {
	if (hum.Health <= 0 || amount <= 0) return;
	syncHealth(hum);
	const scaled = amount * lordCombatStats(lordLevelOf(player)).healMult;
	const restored = math.min(scaled, hum.MaxHealth - hum.Health);
	if (restored <= 0) return;
	const wounds = injuries.get(hum);
	if (wounds) wounds.health = hum.Health + restored;
	hum.Health += restored;
	consume(hum, restored, player);
}

export function finishFight(model: Model): Player[] {
	const fight = fights.get(model);
	const qualified: Player[] = [];
	if (!fight) return qualified;
	fights.delete(model);
	for (const [hum, wounds] of injuries) {
		wounds.byFight.delete(fight);
		if (wounds.byFight.size() === 0) clearWounds(hum);
	}
	for (const [player, score] of fight.scores) {
		if (player.Parent === players && captureProgress(fight.rarity, fight.hp, score) === 1) qualified.push(player);
	}
	return qualified;
}

players.PlayerRemoving.Connect((player) => {
	for (const [, fight] of fights) fight.scores.delete(player);
	if (player.Character) {
		const hum = player.Character.FindFirstChildOfClass("Humanoid");
		if (hum) clearWounds(hum);
	}
});
