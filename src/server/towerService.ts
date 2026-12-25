// Server: the arrow tower (防禦塔) of a lord's city: building and repairing for gold at its own spot, its health, and its arrows.
// The health is kept in the lord's save (Profile.tower). stealService.ts says whom to shoot (aimTower, every tick of a carry) and who
// may hit the tower (towerTarget). NPC cities have none. Looks: towerArt.ts, arrows and health bar: client/tower.client.ts.
import { getCityRemotes } from "shared/cityNet";
import { hurtTower, payTower, TOWER, TOWER_PROMPT, TOWER_SIZE, TOWER_SPOT, TOWER_TAG, towerKnock, towerPrice, towerState } from "shared/defenseRules";
import type { Target } from "shared/fieldCombat";
import { insidePlot, PLOT_COUNT, plotCFrame } from "shared/mapLayout";
import { CITY_PROPS_GROUP } from "./collisionGroups";
import { pushRoster } from "./displayService";
import { sieges, TOWER_MODEL } from "./garrisonState";
import { cities } from "./npcCities";
import { getPlotOf } from "./plotService";
import { canShop, getProfile, isCarried, isHolding, loadProfile, updateProfile } from "./profile";
import { dressTower } from "./towerArt";

const Players = game.GetService("Players");
const ProximityPromptService = game.GetService("ProximityPromptService");
const Workspace = game.GetService("Workspace");
const remotes = getCityRemotes();

/** Top of the plot floor. */
const FLOOR_TOP = 0.3;
/** Height of a standing character's root: attacks compare heights with it. */
const HIT_HEIGHT = 3.3;
const HIT_RADIUS = 3.5;
/** Without a shot for this long the tower takes aim anew. */
const FORGET_SECONDS = 3;

/** Owner id -> when the next arrow may leave, and when the tower last had someone to shoot. */
const aims = new Map<number, { ready: number; seen: number }>();
/** Plot -> the newest paint, so a slow one (profile still loading) gives way. */
const paints = new Map<number, number>();

function plotModel(plot: number): Instance | undefined {
	return Workspace.FindFirstChild("World")?.FindFirstChild(string.format("Plot%02d", plot));
}

function towerOf(ownerId: number): Model | undefined {
	const plot = getPlotOf(ownerId);
	const model = plot !== undefined ? plotModel(plot)?.FindFirstChild(TOWER_MODEL) : undefined;
	return model?.IsA("Model") && model.GetAttribute("OwnerUserId") === ownerId ? model : undefined;
}

function tell(player: Player, tone: string, text: string): void {
	if (player.Parent === Players) remotes.StealAlert.FireClient(player, tone, text, "-");
}

function dressPrompt(prompt: ProximityPrompt, hp: number | undefined): void {
	const price = towerPrice(hp);
	prompt.Enabled = price !== undefined;
	prompt.ActionText = `${hp === undefined ? "建造" : "修理"}（${price ?? 0} 金幣）`;
}

/** Builds the tower, its ruin or its empty site on the plot. */
function paint(plot: number): void {
	const holder = plotModel(plot);
	if (!holder) return;
	const turn = (paints.get(plot) ?? 0) + 1;
	paints.set(plot, turn);
	holder.FindFirstChild(TOWER_MODEL)?.Destroy();
	const ownerId = holder.GetAttribute("OwnerUserId");
	if (!typeIs(ownerId, "number") || cities.has(ownerId)) return;
	task.spawn(() => {
		const owner = Players.GetPlayerByUserId(ownerId) as Player | undefined;
		if (!owner) return;
		const profile = getProfile(owner) ?? loadProfile(owner);
		if (paints.get(plot) !== turn || holder.GetAttribute("OwnerUserId") !== ownerId) return;
		const hp = profile.tower?.hp;
		const state = towerState(hp);
		const ground = plotCFrame(plot - 1).mul(new CFrame(TOWER_SPOT.X, FLOOR_TOP, TOWER_SPOT.Z));
		const model = new Instance("Model");
		model.Name = TOWER_MODEL;
		model.SetAttribute("OwnerUserId", ownerId);
		model.SetAttribute("TowerState", state);
		model.SetAttribute("TowerHp", hp ?? 0);
		const base = new Instance("Part");
		base.Name = "Base";
		base.Anchored = true;
		base.Transparency = 1;
		base.CanTouch = base.CanQuery = false;
		base.CanCollide = state !== "site";
		base.CollisionGroup = CITY_PROPS_GROUP;
		base.Size = state === "whole" ? TOWER_SIZE : new Vector3(TOWER_SIZE.X, state === "broken" ? 5 : 1, TOWER_SIZE.Z);
		base.CFrame = ground.mul(new CFrame(0, base.Size.Y / 2, 0));
		base.Parent = model;
		model.PrimaryPart = base;
		const spot = new Instance("Attachment");
		spot.Name = "PromptSpot";
		spot.Position = new Vector3(0, HIT_HEIGHT - base.Size.Y / 2, 0);
		spot.Parent = base;
		const prompt = new Instance("ProximityPrompt");
		prompt.Name = TOWER_PROMPT;
		prompt.ObjectText = "防禦塔";
		prompt.HoldDuration = 0.8;
		prompt.MaxActivationDistance = 10;
		prompt.RequiresLineOfSight = false;
		dressPrompt(prompt, hp);
		prompt.Parent = spot;
		dressTower(model, ground, state);
		model.AddTag(TOWER_TAG);
		model.Parent = holder;
	});
}

/** Shows the saved health: the same tower, or another look when it was built, broke or was repaired. */
function refresh(owner: Player): void {
	const plot = getPlotOf(owner.UserId);
	if (plot === undefined) return;
	const hp = getProfile(owner)?.tower?.hp;
	const model = towerOf(owner.UserId);
	if (!model || model.GetAttribute("TowerState") !== towerState(hp)) {
		paint(plot);
		return;
	}
	model.SetAttribute("TowerHp", hp ?? 0);
	const prompt = model.FindFirstChild(TOWER_PROMPT, true);
	if (prompt?.IsA("ProximityPrompt")) dressPrompt(prompt, hp);
}

function atWar(player: Player): boolean {
	return sieges.has(player.UserId) || getProfile(player)?.generals.some((g) => isCarried(g.uid)) === true;
}

ProximityPromptService.PromptTriggered.Connect((prompt, player) => {
	if (prompt.Name !== TOWER_PROMPT) return;
	const model = towerOf(player.UserId);
	const p = getProfile(player);
	if (!model || !p || !prompt.IsDescendantOf(model)) return;
	if (!canShop(player)) {
		tell(player, "info", "存檔暫時無法寫入");
		return;
	}
	if (isHolding(player.UserId)) {
		tell(player, "info", "押送中不能施工");
		return;
	}
	const fresh = p.tower === undefined;
	const deal = payTower(p.tower?.hp, p.coins, atWar(player));
	if (typeIs(deal, "string")) {
		tell(player, "info", deal);
		return;
	}
	updateProfile(player, (saved) => {
		saved.coins = deal.coins;
		saved.tower = { hp: deal.hp };
	});
	refresh(player);
	pushRoster(player);
	tell(player, "good", fresh ? "防禦塔蓋好了！會射綁走武將的小偷" : "防禦塔修好了！");
});

/** The tower of a city as a target. The caller knows that `attacker` is raiding it. */
export function towerTarget(attacker: Player, ownerId: number): { target: Target; model: Model; hit: (from: Vector3, look: Vector3, damage: number) => void } | undefined {
	const plot = getPlotOf(ownerId);
	const model = towerOf(ownerId);
	const root = attacker.Character?.PrimaryPart;
	if (plot === undefined || !model || !root || model.GetAttribute("TowerState") !== "whole" || !insidePlot(plot, root.Position)) return undefined;
	const pos = plotCFrame(plot - 1).mul(new Vector3(TOWER_SPOT.X, HIT_HEIGHT, TOWER_SPOT.Z));
	return {
		target: { id: -4000000.5 - plot, pos, radius: HIT_RADIUS },
		model,
		hit: (_from, _look, damage) => {
			const owner = Players.GetPlayerByUserId(ownerId) as Player | undefined;
			const hp = owner && getProfile(owner)?.tower?.hp;
			if (!owner || hp === undefined || hp <= 0 || damage <= 0) return;
			attacker.SetAttribute("FieldCombatAt", os.clock());
			const left = hurtTower(hp, damage);
			updateProfile(owner, (p) => {
				p.tower = { hp: left };
			});
			refresh(owner);
			if (left > 0) return;
			tell(attacker, "good", "防禦塔被你打壞了！");
			if (owner !== attacker) tell(owner, "bad", "防禦塔被打壞了！");
		},
	};
}

/**
 * Called every tick while `thief` leads a general of `owner` away: shoots when the tower stands, is ready and the thief is inside the
 * city. The arrow counts when it lands, if `on` still holds and the thief is still inside; `land` gets the push.
 */
export function aimTower(owner: Player, thief: Player, on: () => boolean, land: (knock: Vector3) => void): void {
	const plot = getPlotOf(owner.UserId);
	const model = towerOf(owner.UserId);
	if (plot === undefined || model?.GetAttribute("TowerState") !== "whole") return;
	const inside = (): BasePart | undefined => {
		const hum = thief.Character?.FindFirstChildOfClass("Humanoid");
		const root = hum && hum.Health > 0 ? hum.RootPart : undefined;
		return root && insidePlot(plot, root.Position) ? root : undefined;
	};
	if (!inside()) return;
	const now = os.clock();
	let aim = aims.get(owner.UserId);
	if (!aim || now - aim.seen > FORGET_SECONDS) {
		// Never sooner than the last arrow allows: the thief may step out and in again.
		aim = { ready: math.max(aim?.ready ?? 0, now + TOWER.firstShot), seen: now };
		aims.set(owner.UserId, aim);
	}
	aim.seen = now;
	if (now < aim.ready) return;
	aim.ready = now + TOWER.interval;
	remotes.TowerShot.FireAllClients(model, thief.UserId, TOWER.flight);
	task.delay(TOWER.flight, () => {
		const root = inside();
		if (!root || !on()) return;
		const frame = plotCFrame(plot - 1);
		land(towerKnock(frame.mul(TOWER_SPOT), root.Position, frame.LookVector));
	});
}

for (let i = 1; i <= PLOT_COUNT; i++) {
	plotModel(i)?.GetAttributeChangedSignal("OwnerUserId").Connect(() => paint(i));
	paint(i);
}
Players.PlayerRemoving.Connect((player) => aims.delete(player.UserId));
