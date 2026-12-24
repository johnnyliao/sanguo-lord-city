import { raidCombat, RAID_TIERS, type Stun } from "./raidCombat";
import { chainTo } from "./escortRig";
import { attachEnemyPlate } from "./enemyPlate";
import { RUN_ANIM, startWalkPose } from "./walkPose";
import type { OwnedGeneral } from "shared/city";
import { scaleDisplay } from "shared/mutationVisual";
import { getCityRemotes } from "shared/cityNet";
import { setBanter } from "shared/banter";
import { plotGatePosition, polarAt, PLOT_RING_RADIUS, PLOT_DEPTH } from "shared/mapLayout";
import { ESCORT_GROUP } from "./collisionGroups";
import { generalModel } from "./generalModel";
import { cities, type NpcCity } from "./npcCities";
import { getPlotOf } from "./plotService";
import { canShop, freezeCarried, releaseCarried, isHolding } from "./profile";
import { pushRoster } from "./displayService";

const remotes = getCityRemotes();
interface Raid {
	npc: NpcCity;
	uid: string;
	guard?: Model;
	captive?: Model;
	arrived?: boolean;
}
const raids = new Map<Player, Raid>();
const players = game.GetService("Players");

export function stopRaid(player: Player, message?: string): void {
	const raid = raids.get(player);
	if (!raid) return;
	raids.delete(player);
	raid.guard?.Destroy();
	raid.captive?.Destroy();
	releaseCarried(raid.uid);
	player.SetAttribute("NpcRevenge", undefined);
	player.SetAttribute("NpcPursuit", undefined);
	if (message && player.Parent === players) {
		pushRoster(player);
		remotes.StealAlert.FireClient(player, "good", message, "");
	}
}

/** The NPC lord this player may hit, from its arrival until the general is won back (also at its own gate). */
export function raidTarget(player: Player) {
	const raid = raids.get(player);
	const guard = raid?.guard;
	const root = guard?.PrimaryPart;
	const hum = guard?.FindFirstChildOfClass("Humanoid");
	if (!raid || !guard || !root || !hum) return;
	return { id: raid.npc.id, pos: root.Position, model: guard, hit: (damage: number) => {
		if (raids.get(player) !== raid || !guard.Parent) return;
		if (hum.Health > damage) hum.Health -= damage;
		else stopRaid(player, "打倒太守了！武將已回庫");
	} };
}

remotes.Reclaim.OnServerEvent.Connect((player, uid) => {
	const raid = raids.get(player);
	const here = player.Character?.PrimaryPart;
	const there = raid?.guard?.PrimaryPart;
	if (!raid?.arrived || uid !== raid.uid || !here || !there || !canShop(player) || isHolding(player.UserId)
		|| player.GetAttribute("Capturing") || (player.Character?.FindFirstChildOfClass("Humanoid")?.Health ?? 0) <= 0) return;
	if (here.Position.sub(there.Position).Magnitude > 10) {
		remotes.StealAlert.FireClient(player, "info", "跟箭頭靠近 NPC 太守再按復仇", "-");
		return;
	}
	stopRaid(player, "復仇成功！奪回武將了！");
});

function walker(id: string, pos: Vector3, label: string, clip?: string, mutation = "normal") {
	const model = generalModel(id, Color3.fromRGB(178, 65, 49));
	scaleDisplay(model, mutation, true);
	const root = model.FindFirstChild("HumanoidRootPart") as BasePart;
	const hum = model.FindFirstChildOfClass("Humanoid")!;
	model.PrimaryPart = root;
	for (const part of model.GetDescendants()) if (part.IsA("BasePart")) part.CollisionGroup = ESCORT_GROUP;
	// A knocked over Humanoid ignores MoveTo for seconds.
	for (const state of [Enum.HumanoidStateType.FallingDown, Enum.HumanoidStateType.Ragdoll]) hum.SetStateEnabled(state, false);
	hum.DisplayName = label;
	hum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.Subject;
	hum.NameDisplayDistance = 65;
	model.PivotTo(new CFrame(pos.add(new Vector3(0, 4, 0))));
	model.Parent = game.Workspace;
	root.SetNetworkOwner(undefined);
	startWalkPose(hum, clip);
	return { model, root, hum };
}

/** Studs between the NPC lord and the general on its chain. */
const FOLLOW_GAP = 5.5;

function carryFolder(): Instance {
	const existing = game.Workspace.FindFirstChild("StealGenerals");
	if (existing) return existing;
	const folder = new Instance("Folder");
	folder.Name = "StealGenerals";
	folder.Parent = game.Workspace;
	return folder;
}

type Walker = ReturnType<typeof walker>;

/** Ties the general to the NPC lord's free hand. The clients bind its arms and draw the chain as for a player's carry. */
function tie(captive: Walker, guard: Walker, player: Player): void {
	for (const part of captive.model.GetDescendants()) if (part.IsA("BasePart")) part.Massless = true;
	chainTo(captive.model, guard.root, captive.root, "LeftHand");
	captive.model.Name = `NpcCaptive${player.UserId}`;
	captive.model.SetAttribute("EscortHolderModel", guard.model.Name);
	captive.model.SetAttribute("StealState", "carried");
	captive.model.Parent = carryFolder();
}

/** Follows at the lord's real pace, corrected by the gap, so the walk neither bursts nor freezes in mid-stride. */
function follow(captive: Walker, guard: Walker): void {
	const gap = guard.root.Position.sub(captive.root.Position);
	const flat = new Vector3(gap.X, 0, gap.Z);
	if (gap.Magnitude > 55) {
		captive.model.PivotTo(guard.root.CFrame.mul(new CFrame(0, 0, FOLLOW_GAP)));
		return;
	}
	const pace = guard.root.AssemblyLinearVelocity.mul(new Vector3(1, 0, 1)).Magnitude;
	if (pace < 2 && flat.Magnitude < FOLLOW_GAP - 1) {
		// The lord stopped or turned into it: step back to the end of the chain.
		const back = flat.Magnitude > 0.1 ? flat.Unit : guard.root.CFrame.LookVector;
		captive.hum.WalkSpeed = 7;
		captive.hum.MoveTo(guard.root.Position.sub(back.mul(FOLLOW_GAP)));
		return;
	}
	const speed = pace + (flat.Magnitude - FOLLOW_GAP) * 1.6;
	if (speed < 2 || flat.Magnitude < 3) {
		captive.hum.MoveTo(captive.root.Position);
		return;
	}
	captive.hum.WalkSpeed = math.min(speed, 30);
	captive.hum.MoveTo(guard.root.Position);
}

// The counterattack contests only the just-delivered general. Keep ownership in the save
// throughout the lesson so a disconnect, timeout or retiring city cannot cost a new player a troop.
export function beginRaid(player: Player, npc: NpcCity, general: OwnedGeneral, stun: Stun): void {
	const home = getPlotOf(player.UserId);
	if (!home || raids.has(player) || general.bound || general.isStarter) return;
	const last = player.GetAttribute("NpcRaidAt");
	if (typeIs(last, "number") && os.clock() - last < 120) return;
	player.SetAttribute("NpcRaidAt", os.clock());
	const raid: Raid = { npc, uid: general.uid };
	raids.set(player, raid);
	freezeCarried(raid.uid, npc.id);
	task.delay(610, () => {
		if (raids.get(player) === raid) stopRaid(player, "太守撤退了，武將已回庫");
	});
	task.delay(3, () => {
		if (raids.get(player) !== raid) return;
		remotes.StealAlert.FireClient(player, "bad", `${npc.name} 要來搶回武將！快到城門！`, "gate");
		const gate = plotGatePosition(home - 1);
		const start = gate.sub(gate.Unit.mul(9));
		const id = general.charId === "xuchu" ? "zhaoyun" : "xuchu";
		const guard = walker(id, start.sub(gate.Unit.mul(23)), npc.name, RUN_ANIM);
		if (raids.get(player) !== raid) {
			guard.model.Destroy();
			return;
		}
		raid.guard = guard.model;
		guard.model.Name = `NpcRaid${player.UserId}`;
		const stats = RAID_TIERS[npc.tier - 1];
		guard.hum.WalkSpeed = 6;
		guard.hum.MaxHealth = stats.hp;
		guard.hum.Health = stats.hp;
		guard.hum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None;
		attachEnemyPlate(guard.model, npc.name, "normal", undefined);
		// The client aims at tagged enemies; RaidOwner limits this one to the raided lord.
		guard.model.SetAttribute("EnemyKind", "elite");
		guard.model.SetAttribute("RaidOwner", player.UserId);
		guard.model.AddTag("FieldEnemy");
		const fight = raidCombat(player, raid.uid, npc.tier, guard.model, id, stun);
		const plot = game.Workspace.FindFirstChild("World")?.FindFirstChild(string.format("Plot%02d", home));
		const alreadyLocked = plot?.GetAttribute("GateKind") === "locked";
		const entry = os.clock();
		while (raids.get(player) === raid && os.clock() - entry < 5) {
			if (cities.get(npc.id) !== npc || (!alreadyLocked && plot?.GetAttribute("GateKind") === "locked")) break;
			if (!fight(false)) guard.hum.MoveTo(start);
			task.wait(0.05);
		}
		if (raids.get(player) !== raid) return;
		if (cities.get(npc.id) !== npc || (!alreadyLocked && plot?.GetAttribute("GateKind") === "locked")) {
			stopRaid(player, "太守撤退了，守住武將了！");
			return;
		}
		const captive = walker(general.charId, start.add(gate.Unit.mul(4)), "被搶的武將", undefined, general.mutationId);
		if (raids.get(player) !== raid) {
			guard.model.Destroy();
			captive.model.Destroy();
			return;
		}
		raid.captive = captive.model;
		tie(captive, guard, player);
		setBanter(captive.model, general.charId, "carried");
		if (general.mutationId !== "normal") {
			captive.model.SetAttribute("MutationId", general.mutationId);
			captive.model.AddTag("MutationFx");
		}
		guard.hum.WalkSpeed = stats.speed;
		remotes.StealAlert.FireClient(player, "bad", "追上 NPC 太守，打倒太守救回武將！", "npc");
		const delta = (npc.plot - home + 18) % 12 - 6;
		const segments = math.abs(delta) * 3;
		const radius = PLOT_RING_RADIUS - PLOT_DEPTH / 2 - 10;
		let step = 1;
		const started = os.clock();
		while (raids.get(player) === raid) {
			if (cities.get(npc.id) !== npc || os.clock() - started > 600) {
				stopRaid(player, "太守撤退了，武將已回庫");
				return;
			}
			const pos = guard.root.Position;
			follow(captive, guard);
			if (!fight(true) && !raid.arrived && os.clock() - started > 3) {
				const goal = polarAt(radius, (home - 1) * 30 + math.sign(delta) * step * 10);
				guard.hum.MoveTo(goal);
				if (goal.sub(pos).Magnitude < 6) step++;
				if (step > segments || os.clock() - started > 80) {
					raid.arrived = true;
					player.SetAttribute("NpcRevenge", raid.uid);
					remotes.StealAlert.FireClient(player, "bad", "打倒太守，或靠近按復仇，救回武將！", "npc");
				}
			}
			task.wait(0.05);
		}
	});
}
