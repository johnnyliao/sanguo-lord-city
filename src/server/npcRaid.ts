import { raidCombat, type Stun } from "./raidCombat";
import { startWalkPose } from "./walkPose";
import { STRUGGLE_HITS, type OwnedGeneral } from "shared/city";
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
	hits: number;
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

export function raidTarget(player: Player) {
	const raid = raids.get(player);
	const root = raid?.guard?.PrimaryPart;
	if (!raid || !root || raid.arrived) return;
	return { id: raid.npc.id, pos: root.Position, hit: () => {
		if (raids.get(player) !== raid || raid.arrived) return;
		raid.hits--;
		if (raid.hits <= 0) stopRaid(player, "守住了！武將已回庫");
		else remotes.StealAlert.FireClient(player, "info", `再打中太守 ${raid.hits} 下！`, "-");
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

function walker(id: string, pos: Vector3, label: string) {
	const model = generalModel(id, Color3.fromRGB(178, 65, 49));
	const root = model.FindFirstChild("HumanoidRootPart") as BasePart;
	const hum = model.FindFirstChildOfClass("Humanoid")!;
	model.PrimaryPart = root;
	for (const part of model.GetDescendants()) if (part.IsA("BasePart")) part.CollisionGroup = ESCORT_GROUP;
	hum.DisplayName = label;
	hum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.Subject;
	hum.NameDisplayDistance = 65;
	model.PivotTo(new CFrame(pos.add(new Vector3(0, 4, 0))));
	model.Parent = game.Workspace;
	root.SetNetworkOwner(undefined);
	startWalkPose(hum);
	return { model, root, hum };
}

// The counterattack contests only the just-delivered general. Keep ownership in the save
// throughout the lesson so a disconnect, timeout or retiring city cannot cost a new player a troop.
export function beginRaid(player: Player, npc: NpcCity, general: OwnedGeneral, stun: Stun): void {
	const home = getPlotOf(player.UserId);
	if (!home || raids.has(player) || general.bound || general.isStarter) return;
	const last = player.GetAttribute("NpcRaidAt");
	if (typeIs(last, "number") && os.clock() - last < 120) return;
	player.SetAttribute("NpcRaidAt", os.clock());
	const raid: Raid = { npc, uid: general.uid, hits: STRUGGLE_HITS };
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
		const guard = walker(id, start.sub(gate.Unit.mul(23)), npc.name);
		if (raids.get(player) !== raid) {
			guard.model.Destroy();
			return;
		}
		raid.guard = guard.model;
		guard.model.Name = `NpcRaid${player.UserId}`;
		guard.hum.WalkSpeed = 6;
		const fight = raidCombat(player, raid.uid, npc.tier, guard.model, id, stun);
		const plot = game.Workspace.FindFirstChild("World")?.FindFirstChild(string.format("Plot%02d", home));
		const alreadyLocked = plot?.GetAttribute("GateKind") === "locked";
		const entry = os.clock();
		while (raids.get(player) === raid && os.clock() - entry < 5) {
			if (cities.get(npc.id) !== npc || (!alreadyLocked && plot?.GetAttribute("GateKind") === "locked")) break;
			if (!fight(false)) guard.hum.MoveTo(start);
			task.wait(0.1);
		}
		if (raids.get(player) !== raid) return;
		if (cities.get(npc.id) !== npc || (!alreadyLocked && plot?.GetAttribute("GateKind") === "locked")) {
			stopRaid(player, "太守撤退了，守住武將了！");
			return;
		}
		const captive = walker(general.charId, start.add(gate.Unit.mul(4)), "被搶的武將");
		if (raids.get(player) !== raid) {
			guard.model.Destroy();
			captive.model.Destroy();
			return;
		}
		raid.captive = captive.model;
		setBanter(captive.model, general.charId, "carried");
		if (general.mutationId !== "normal") {
			captive.model.SetAttribute("MutationId", general.mutationId);
			captive.model.AddTag("MutationFx");
		}
		guard.hum.WalkSpeed = 4 + npc.tier * 2;
		remotes.StealAlert.FireClient(player, "bad", `追上 NPC 太守，打中 ${STRUGGLE_HITS} 下救回武將！`, "npc");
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
			const gap = pos.sub(captive.root.Position);
			if (gap.Magnitude > 18) captive.model.PivotTo(guard.root.CFrame.mul(new CFrame(0, 0, 4)));
			else if (gap.Magnitude > 4) {
				// Match the escort's pace instead of sprinting to each short waypoint and stopping.
				captive.hum.WalkSpeed = math.clamp(guard.hum.WalkSpeed + (gap.Magnitude - 6) * 0.8, 3, 16);
				captive.hum.MoveTo(pos.sub(gap.Unit.mul(2)));
			}
			if (!raid.arrived && !fight(true) && os.clock() - started > 3) {
				const goal = polarAt(radius, (home - 1) * 30 + math.sign(delta) * step * 10);
				guard.hum.MoveTo(goal);
				if (goal.sub(pos).Magnitude < 6) step++;
				if (step > segments || os.clock() - started > 80) {
					raid.arrived = true;
					player.SetAttribute("NpcRevenge", raid.uid);
					remotes.StealAlert.FireClient(player, "bad", "跟箭頭追到太守身邊，按復仇救回武將！", "npc");
				}
			}
			task.wait(0.2);
		}
	});
}
