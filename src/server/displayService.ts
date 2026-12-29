import { claimSkill, isGeneralSkill, SKILLS } from "shared/generalSkills";
import { dressPrompt, embattled, offStand } from "./garrisonState";
import { cities } from "./npcCities";
// Server: the city display stands (主公城池 展示台). Each owned plot shows the generals standing in the player's city slots
// (ProfileSave city.slots) on Stand1..Stand4, with a name tag (name + gold per minute). The server owns the slots: a client
// only sends intents (Assign / Recall / RequestRoster), every one is validated here and answered with the roster.
// Plot owner: the Plot model attribute OwnerUserId, set by plotService.ts (its handout logic is not changed here).
import { refreshPlotLevel } from "./plotService";
import { decorateStand } from "./cityArt";
import { recordSlotUpgrade } from "./retention";
import { assignToSlot, buyFourthSlot, CITY_SLOTS, goldPerMin, incomePerMin, recallFromSlot, SETTLE_INTERVAL_SEC, type CityChange, type CitySlot, type OwnedGeneral } from "shared/city";
import { RAW_CHARACTERS } from "shared/combat/data";
import { factionColor } from "shared/factionColor";
import { getCityRemotes, type CityRoster } from "shared/cityNet";
import { PLOT_COUNT } from "shared/mapLayout";
import { scaleDisplay } from "shared/mutationVisual";
import { mutationDef } from "shared/mutationRules";
import { STEAL_PROMPT } from "shared/stealRules";
import type { Profile } from "shared/profileTypes";
import { generalModel } from "./generalModel";
import { CITY_PROPS_GROUP } from "./collisionGroups";
import { canShop, getProfile, isCarried, isHolding, loadProfile, settleIncome, takeOfflineIncome, updateProfile } from "./profile";

const Players = game.GetService("Players");
const Workspace = game.GetService("Workspace");
const CollectionService = game.GetService("CollectionService");

/** Seconds between two city intents from one player; faster ones are dropped. */
const INTENT_COOLDOWN = 0.3;
/** Tag the client looks for to dress a mutated general (mutationFx.client.ts). */
const MUTATION_FX_TAG = "MutationFx";
/** Name tag: size in pixels, studs above the head, and the distance it stays readable. */
/** In studs (scale), so tags on neighbouring stands never overlap at a distance. */
const TAG_SIZE = UDim2.fromScale(12, 3.6);
const TAG_OFFSET_Y = 2.4;
/** Extra studs the name tag and badge of a mutated (non-normal) general are lifted, so its halo, wings and horns (mutationLooks.ts) stay below them. */
const MUTATION_TAG_LIFT = 4.4;
const TAG_MAX_DISTANCE = 70;
const TAG_OUTLINE = Color3.fromRGB(43, 20, 32);
const INCOME_COLOR = Color3.fromRGB(255, 215, 90);
const BOUND_TAG = "【本命】";
/** Folder under a Plot model that holds the standing generals. */
const DISPLAY_FOLDER = "Displays";
/** Version badge (non-normal versions): above the name tag, which ends TAG_OFFSET_Y + 3.6 studs up. */
const BADGE_SIZE = UDim2.fromScale(6, 1.4);
const BADGE_OFFSET_Y = 6.8;

const remotes = getCityRemotes();
/** Last accepted intent time (os.clock) per player. */
const lastIntent = new Map<Player, number>();
/** Per plot: counts redraws so a late async redraw does not paint over a newer one. */
const generation = new Map<number, number>();

function plotModel(index: number): Model | undefined {
	const world = Workspace.FindFirstChild("World");
	return world?.FindFirstChild(`Plot${string.format("%02d", index)}`) as Model | undefined;
}

function nameOf(charId: string): string {
	return RAW_CHARACTERS.find((d) => d.id === charId)?.name ?? charId;
}

/** Income counts only the generals that are not being stolen (a carried general earns nothing). */
function rosterOf(p: Profile): CityRoster {
	const standing = p.city.slots.filter((s) => !isCarried(s.uid));
	return { skillQuests: p.skillQuests, revenge: p.revenge, discovered: p.discovered, companionId: p.companionId, slotCapacity: p.slotCapacity, generals: p.generals, slots: p.city.slots.map((s) => s.uid), incomePerMin: incomePerMin({ slots: standing }, p.generals), gold: p.coins };
}

/** Sends the roster to one player (for changes made by other services, e.g. a delivered general). */
export function pushRoster(player: Player): void {
	const p = getProfile(player);
	if (p !== undefined) remotes.Roster.FireClient(player, rosterOf(p));
}

/** True when an assign would move, or kick out to the stock, a general that is being stolen. */
function touchesCarried(p: Profile, uid: string, slot: number): boolean {
	if (isCarried(uid)) return true;
	const occupant = p.city.slots[slot] as CitySlot | undefined;
	const full = p.city.slots.size() >= p.slotCapacity;
	const inCity = p.city.slots.some((s) => s.uid === uid);
	return full && !inCity && occupant !== undefined && isCarried(occupant.uid);
}

function outlineText(label: TextLabel): void {
	const line = new Instance("UIStroke");
	line.Color = TAG_OUTLINE;
	line.Thickness = 2.5;
	line.LineJoinMode = Enum.LineJoinMode.Round;
	line.Parent = label;
}

/** Name tag on the head, no board: first line the general's name (with 本命 tag), second line the gold per minute. */
function buildNameTag(head: BasePart, general: OwnedGeneral, color: Color3): void {
	const lift = general.mutationId === "normal" ? 0 : MUTATION_TAG_LIFT;
	const tag = new Instance("BillboardGui");
	tag.Name = "NameTag";
	CollectionService.AddTag(tag, "NameLabel");
	tag.Size = TAG_SIZE;
	tag.StudsOffset = new Vector3(0, TAG_OFFSET_Y + lift, 0);
	tag.MaxDistance = TAG_MAX_DISTANCE;
	tag.AlwaysOnTop = false;
	tag.Adornee = head;
	tag.Parent = head;

	const board = new Instance("Frame");
	board.Name = "Board";
	board.Size = new UDim2(1, 0, 1, 0);
	board.BackgroundTransparency = 1;
	board.BorderSizePixel = 0;
	board.Parent = tag;
	const name = new Instance("TextLabel");
	name.Name = "Name";
	name.Size = new UDim2(1, -10, 0.58, 0);
	name.Position = new UDim2(0, 5, 0, 3);
	name.BackgroundTransparency = 1;
	name.TextScaled = true;
	name.Font = Enum.Font.GothamBold;
	name.Text = general.bound ? BOUND_TAG + nameOf(general.charId) : nameOf(general.charId);
	name.TextColor3 = color.Lerp(Color3.fromRGB(255, 255, 255), 0.7);
	outlineText(name);
	name.Parent = board;

	const income = new Instance("TextLabel");
	income.Name = "Income";
	income.Size = new UDim2(1, -10, 0.36, 0);
	income.Position = new UDim2(0, 5, 0.62, 0);
	income.BackgroundTransparency = 1;
	income.TextScaled = true;
	income.Font = Enum.Font.GothamBold;
	income.Text = `+${goldPerMin(general.mutationId)}/分`;
	income.TextColor3 = INCOME_COLOR;
	outlineText(income);
	income.Parent = board;
}

/** Version badge above the name tag: the version name in its colour. Only non-normal versions have one. */
function buildBadgeTag(head: BasePart, mutationId: string): void {
	const version = mutationDef(mutationId);
	const badge = version.badge;
	if (badge === undefined) return;
	const tag = new Instance("BillboardGui");
	tag.Name = "BadgeTag";
	tag.Size = BADGE_SIZE;
	tag.StudsOffset = new Vector3(0, BADGE_OFFSET_Y + MUTATION_TAG_LIFT, 0);
	tag.MaxDistance = TAG_MAX_DISTANCE;
	tag.AlwaysOnTop = false;
	tag.Adornee = head;
	tag.Parent = head;

	const label = new Instance("TextLabel");
	label.Name = "Badge";
	label.Size = UDim2.fromScale(1, 1);
	label.BackgroundTransparency = 1;
	label.TextScaled = true;
	label.Font = Enum.Font.GothamBold;
	label.Text = version.name;
	label.TextColor3 = Color3.fromRGB(badge[0], badge[1], badge[2]);
	outlineText(label);
	label.Parent = tag;
}

/**
 * The 綁走 prompt on the general's root (hold STEAL_HOLD_SECONDS). stealService.ts validates and does the carry; the owner's
 * client hides it on the owner's own screen (stealUi.ts).
 */
export function buildStealPrompt(root: BasePart, general: OwnedGeneral, ownerId: number): void {
	// A 本命 general can never be stolen, so it never gets the prompt at all.
	if (general.isStarter || general.bound) return;
	const prompt = new Instance("ProximityPrompt");
	prompt.Name = STEAL_PROMPT;
	prompt.ObjectText = nameOf(general.charId);
	dressPrompt(prompt, ownerId);
	prompt.RequiresLineOfSight = false;
	prompt.Parent = root;
}

/**
 * Builds one standing general on a stand. Faces the gate (the stand's LookVector points at the map centre, see mapLayout
 * plotCFrame) and its lowest point sits on the stand top, centred on the stand. undefined when the charId is unknown.
 */
function buildStanding(general: OwnedGeneral, slot: number, stand: BasePart, folder: Folder, ownerId: number): Model | undefined {
	const def = RAW_CHARACTERS.find((d) => d.id === general.charId);
	if (def === undefined) {
		warn(`[display] unknown charId ${general.charId}, not shown`);
		return undefined;
	}
	const model = generalModel(general.charId, factionColor(def.country));
	// The version size is set here, before the model is placed and before a thief's escort chain is wrapped around it.
	scaleDisplay(model, general.mutationId);
	model.Name = `Display${slot + 1}`;
	model.SetAttribute("GeneralUid", general.uid);
	model.SetAttribute("CharId", general.charId);
	model.SetAttribute("Slot", slot + 1);
	model.SetAttribute("GoldPerMin", goldPerMin(general.mutationId));
	model.SetAttribute("Bound", general.bound);
	model.SetAttribute("OwnerUserId", ownerId);
	model.SetAttribute("StealState", "stand");
	// A non-normal version: the client (src/client/mutationFx.client.ts) builds its look inside this model, so it follows the escort.
	if (general.mutationId !== "normal") {
		model.SetAttribute("MutationId", general.mutationId);
		CollectionService.AddTag(model, MUTATION_FX_TAG);
	}
	model.Parent = folder;

	const hum = model.FindFirstChildOfClass("Humanoid");
	if (hum !== undefined) hum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None;
	const root = model.FindFirstChild("HumanoidRootPart") as BasePart | undefined;
	if (root === undefined) {
		model.Destroy();
		return undefined;
	}

	const look = stand.CFrame.LookVector;
	const flat = new Vector3(look.X, 0, look.Z).Unit;
	const top = stand.Position.Y + stand.Size.Y / 2;
	const target = new Vector3(stand.Position.X, top, stand.Position.Z);
	model.PivotTo(CFrame.lookAt(target, target.add(flat)));
	const [boxCf, boxSize] = model.GetBoundingBox();
	const lift = top - (boxCf.Position.Y - boxSize.Y / 2);
	const dx = target.X - boxCf.Position.X;
	const dz = target.Z - boxCf.Position.Z;
	model.PivotTo(model.GetPivot().add(new Vector3(dx, lift, dz)));
	root.Anchored = true;
	// Stand generals are city props: players bump into them, an escorted general walks through them.
	for (const d of model.GetDescendants()) if (d.IsA("BasePart")) d.CollisionGroup = CITY_PROPS_GROUP;
	buildStealPrompt(root, general, ownerId);

	const head = (model.FindFirstChild("Head") as BasePart | undefined) ?? root;
	buildNameTag(head, general, factionColor(def.country));
	buildBadgeTag(head, general.mutationId);
	return model;
}

/** Repaints one plot's stands from the owner's saved city. Empty plot or no owner: the stands are just cleared. */
function redraw(index: number): void {
	const plot = plotModel(index);
	if (plot === undefined) return;
	const gen = (generation.get(index) ?? 0) + 1;
	generation.set(index, gen);
	plot.FindFirstChild(DISPLAY_FOLDER)?.Destroy();
	plot.FindFirstChild("Stand4")?.Destroy();

	const userId = plot.GetAttribute("OwnerUserId");
	if (!typeIs(userId, "number")) return;
	task.spawn(() => {
		const npc = cities.get(userId);
		const player = npc ? undefined : Players.GetPlayerByUserId(userId);
		const profile = npc ? { generals: npc.troops, slotCapacity: CITY_SLOTS, city: { slots: npc.troops } }
			: player ? getProfile(player) ?? loadProfile(player) : undefined;
		if (!profile) return;
		if (generation.get(index) !== gen) return;
		if (plot.GetAttribute("OwnerUserId") !== userId) return;

		// Leave the central carpet clear and keep the original three stands in place.
		const right = plot.FindFirstChild("Stand3");
		if (profile.slotCapacity > CITY_SLOTS && right?.IsA("BasePart")) {
			const extra = right.Clone();
			extra.Name = "Stand4";
			extra.CFrame = right.CFrame.mul(new CFrame(0, 0, -18));
			decorateStand(extra, extra.CFrame.mul(new CFrame(0, -extra.Size.Y / 2, 0)));
			extra.Parent = plot;
		}
		const folder = new Instance("Folder");
		folder.Name = DISPLAY_FOLDER;
		folder.Parent = plot;
		for (let i = 0; i < profile.city.slots.size() && i < profile.slotCapacity; i++) {
			const general = profile.generals.find((g) => g.uid === profile.city.slots[i].uid);
			const stand = plot.FindFirstChild(`Stand${i + 1}`) as BasePart | undefined;
			// A general being carried is not put back on its stand: stealService.ts owns that model.
			if (general === undefined || stand === undefined || isCarried(general.uid) || offStand.has(general.uid)) continue;
			const model = buildStanding(general, i, stand, folder, userId);
			if (generation.get(index) !== gen) {
				model?.Destroy();
				return;
			}
		}
	});
}

/** Repaints the stands of userId's plot, if the player holds one. Call after the city changed. */
export function refreshCity(userId: number): void {
	for (let i = 1; i <= PLOT_COUNT; i++) {
		if (plotModel(i)?.GetAttribute("OwnerUserId") === userId) redraw(i);
	}
}

/** No general moves in or out of a city while it is under siege. */
function besieged(player: Player): boolean {
	if (!embattled(player.UserId)) return false;
	remotes.StealAlert.FireClient(player, "info", "交戰中不能調動武將", "-");
	return true;
}

/** Per-player throttle: true when the intent may go through now. */
function allowIntent(player: Player): boolean {
	const now = os.clock();
	const last = lastIntent.get(player);
	if (last !== undefined && now - last < INTENT_COOLDOWN) return false;
	lastIntent.set(player, now);
	return true;
}

/**
 * Saves a validated city change, repaints the stands and sends the roster back to the player. The change's settled gold
 * goes to the lord's gold. The change was computed from the cached profile with no yield in between, so its gold is
 * not counted twice.
 */
function commitCity(player: Player, change: CityChange | undefined, why: string): void {
	if (change === undefined) {
		warn(`[display] ${player.Name} ${why} refused`);
		return;
	}
	const saved = change;
	const p = updateProfile(player, (prof) => {
		prof.city = saved.city;
		prof.coins += saved.gold;
	});
	refreshCity(player.UserId);
	remotes.Roster.FireClient(player, rosterOf(p));
}

remotes.UnlockFourth.OnServerEvent.Connect((player) => {
	if (!allowIntent(player)) return;
	const current = getProfile(player);
	if (!current) return;
	const before = current.slotCapacity;
	const purchase = buyFourthSlot(before, current.coins);
	if (!purchase || !canShop(player) || isHolding(player.UserId)) {
		remotes.Roster.FireClient(player, rosterOf(current), !canShop(player) ? "存檔暫時無法寫入" : isHolding(player.UserId) ? "搬運中無法解鎖" : undefined);
		return;
	}
	const saved = updateProfile(player, (p) => {
		p.coins = purchase.coins;
		p.slotCapacity = purchase.capacity;
	});
	refreshPlotLevel(player.UserId);
	refreshCity(player.UserId);
	remotes.Roster.FireClient(player, rosterOf(saved), "已解鎖第 4 格！");
	recordSlotUpgrade(player, saved.generals, before, saved.slotCapacity);
});

// Editing another stand must not pay the income frozen during an escort.
function cityForEdit(p: Profile, now: number) {
	return { slots: p.city.slots.map((s) => isCarried(s.uid) ? { ...s, settledAt: math.max(s.settledAt, now) } : s) };
}

remotes.GeneralSkill.OnServerEvent.Connect((player, action, id, uid) => {
	if (!isGeneralSkill(id) || !allowIntent(player) || !canShop(player)) return;
	const p = getProfile(player);
	if (!p) return;
	const name = SKILLS.find(s => s.id === id)!.name;
	if (action === "claim") {
		let claimed = false;
		updateProfile(player, profile => { claimed = claimSkill(profile.skillQuests, id); });
		remotes.Roster.FireClient(player, rosterOf(p), claimed ? "已學會" + name : undefined);
		return;
	}
	if ((action !== "equip" && action !== "remove") || !typeIs(uid, "string") || !p.skillQuests[id].claimed) return;
	const general = p.generals.find(g => g.uid === uid);
	if (!general || (action === "remove" && general.skill !== id) || besieged(player)) return;
	if (isCarried(uid) || isHolding(player.UserId)) {
		remotes.Roster.FireClient(player, rosterOf(p), "搬運中不能更換技能");
		return;
	}
	updateProfile(player, () => { general.skill = action === "equip" ? id : undefined; });
	remotes.Roster.FireClient(player, rosterOf(p), nameOf(general.charId) + (general.skill ? "已裝備" : "已卸下") + name);
});

remotes.Companion.OnServerEvent.Connect((player, uid) => {
	if (!typeIs(uid, "string") || !allowIntent(player) || !canShop(player)) return;
	const p = getProfile(player);
	const g = p?.generals.find((item) => item.uid === uid);
	const hum = player.Character?.FindFirstChildOfClass("Humanoid");
	if (!p || !g || !hum || hum.Health <= 0 || isHolding(player.UserId) || isCarried(uid) ||
		(p.companionId !== undefined && isCarried(p.companionId)) || p.city.slots.some((s) => s.uid === uid)) return;
	const recall = g.instanceId === p.companionId;
	const saved = updateProfile(player, (prof) => {
		prof.companionId = recall ? undefined : g.instanceId;
	});
	remotes.Roster.FireClient(player, rosterOf(saved), recall ? "已收回武將" : nameOf(g.charId) + " 隨行中，不產金");
});

remotes.Assign.OnServerEvent.Connect((player, uid, slot) => {
	const auto = slot === "vacant";
	if (auto) {
		const profile = getProfile(player);
		if (!profile || profile.city.slots.size() >= profile.slotCapacity) {
			remotes.StealAlert.FireClient(player, "info", "展示台已滿，武將已留在武將庫", "-");
			return;
		}
		slot = profile.city.slots.size();
	}
	if (!typeIs(uid, "string") || !typeIs(slot, "number")) {
		warn(`[display] ${player.Name} sent a bad Assign, ignored`);
		return;
	}
	if (!allowIntent(player) || besieged(player)) return;
	const p = getProfile(player) ?? loadProfile(player);
	if (p.generals.some((g) => g.uid === uid && g.instanceId === p.companionId)) return;
	if (isHolding(player.UserId) || touchesCarried(p, uid, slot)) {
		warn(`[display] ${player.Name} assign ${uid} refused: a general is being stolen`);
		return;
	}
	const now = os.time();
	commitCity(player, assignToSlot(cityForEdit(p, now), p.generals, uid, slot, now, p.slotCapacity), `assign ${uid} to slot ${slot}`);
});

remotes.Recall.OnServerEvent.Connect((player, uid) => {
	if (!typeIs(uid, "string")) {
		warn(`[display] ${player.Name} sent a bad Recall, ignored`);
		return;
	}
	if (!allowIntent(player) || besieged(player)) return;
	const p = getProfile(player) ?? loadProfile(player);
	if (isHolding(player.UserId) || isCarried(uid)) {
		warn(`[display] ${player.Name} recall ${uid} refused: a general is being stolen`);
		return;
	}
	const now = os.time();
	commitCity(player, recallFromSlot(cityForEdit(p, now), p.generals, uid, now), `recall ${uid}`);
});

remotes.RequestRoster.OnServerEvent.Connect((player) => {
	if (!allowIntent(player)) return;
	const p = getProfile(player) ?? loadProfile(player);
	if (player.Parent !== Players) return;
	remotes.Roster.FireClient(player, rosterOf(p));
	const off = takeOfflineIncome(player);
	if (off !== undefined) remotes.OfflineIncome.FireClient(player, off.gold, off.seconds);
});

// Online income: every SETTLE_INTERVAL_SEC the city of each online player is settled. When gold came in, the roster is pushed.
task.spawn(() => {
	while (true) {
		task.wait(SETTLE_INTERVAL_SEC);
		for (const player of Players.GetPlayers()) {
			if (settleIncome(player).gold <= 0) continue;
			const p = getProfile(player);
			if (p !== undefined) remotes.Roster.FireClient(player, rosterOf(p));
		}
	}
});

for (let i = 1; i <= PLOT_COUNT; i++) {
	const plot = plotModel(i);
	if (plot === undefined) {
		warn(`[display] Plot${string.format("%02d", i)} missing in Workspace.World`);
		continue;
	}
	plot.GetAttributeChangedSignal("OwnerUserId").Connect(() => redraw(i));
	redraw(i);
}

Players.PlayerRemoving.Connect((player) => {
	lastIntent.delete(player);
});

// Local Studio demo only. No profile or roster changes.
export function demoStanding(general: OwnedGeneral, slot: number, stand: BasePart, folder: Folder): void {
	if (!game.GetService("RunService").IsStudio()) return;
	const m = buildStanding(general, slot, stand, folder, 0);
	m?.FindFirstChildWhichIsA("ProximityPrompt", true)?.Destroy();
}
