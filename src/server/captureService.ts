import { advanceSkill } from "shared/generalSkills";
import { getCityRemotes } from "shared/cityNet";
import { CAPTURE, caught, type CaptureOffer } from "shared/captureRules";
import { STORM_SECONDS, MUTATIONS, mutationDef, rarityOf, rollMutation } from "shared/mutationRules";
import { RAW_CHARACTERS } from "shared/combat/data";
import { standardSalvage } from "shared/city";
import { canShop, getProfile, isHolding, saveProfile, updateProfile } from "./profile";
import { pushRoster } from "./displayService";
import { isStunned } from "./stealService";
import { rewardDefeat } from "./fieldCombatService";
import { generalModel } from "./generalModel";

const Workspace = game.GetService("Workspace");
const RunService = game.GetService("RunService");
const Players = game.GetService("Players");
const HttpService = game.GetService("HttpService");
const remotes = getCityRemotes();
const DEBUG_FORCE_ATTR = "DebugForceMutation";
const offers = new Map<string, Set<Player>>();
const rigs = game.GetService("ReplicatedStorage").FindFirstChild("CaptureRigs") ?? new Instance("Folder");
rigs.Name = "CaptureRigs";
rigs.Parent = game.GetService("ReplicatedStorage");

export function prepareCapture(charId: string) {
	if (rigs.FindFirstChild(charId)) return;
	const rig = generalModel(charId, Color3.fromRGB(108, 126, 150));
	rig.Name = charId;
	rig.Parent = rigs;
}

// The server starts a round by setting StartThunderstorm. Repeated triggers do not extend it.
let stormEnd = 0;
function startStorm() {
	if (Workspace.GetAttribute("StartThunderstorm") !== true) return;
	Workspace.SetAttribute("StartThunderstorm", undefined);
	const now = Workspace.GetServerTimeNow();
	if (now < stormEnd) return;
	stormEnd = now + STORM_SECONDS;
	Workspace.SetAttribute("ThunderstormUntil", stormEnd);
	task.delay(STORM_SECONDS, () => {
		if (Workspace.GetServerTimeNow() >= stormEnd) Workspace.SetAttribute("ThunderstormUntil", undefined);
	});
}
Workspace.GetAttributeChangedSignal("StartThunderstorm").Connect(startStorm);
startStorm();

const battles = new Map<string, CaptureOffer>();
export function offerCapture(players: Player[], charId: string, position: Vector3, id: string, boosted = false) {
	if (players.isEmpty() || battles.has(id)) return;
	const rarity = rarityOf(charId);
	const battle = { id, charId, position, rarity, storm: boosted || Workspace.GetServerTimeNow() < stormEnd, expires: Workspace.GetServerTimeNow() + CAPTURE.window };
	const eligible = new Set<Player>();
	offers.set(id, eligible);
	battles.set(id, battle);
	for (const player of players) {
		rewardDefeat(player, "general");
		const p = getProfile(player);
		if (!p || !canShop(player)) continue;
		if (p.skillQuests.fierce.count < 5) {
			updateProfile(player, profile => advanceSkill(profile.skillQuests, "fierce"));
			pushRoster(player);
		}
		eligible.add(player);
		remotes.Capture.FireClient(player, "offer", battle, p.capturePity[rarity] ?? 0, p.nextLegendaryCaptureAt);
	}
	task.delay(CAPTURE.window, () => {
		offers.delete(id);
		battles.delete(id);
	});
}

function refuse(player: Player, message: string) {
	remotes.StealAlert.FireClient(player, "info", message, "-");
}

export function tryCapture(player: Player, id: string) {
	const b = battles.get(id);
	const eligible = offers.get(id);
	if (!b || Workspace.GetServerTimeNow() >= b.expires) return refuse(player, "捕捉時間已結束");
	if (!eligible?.has(player)) return refuse(player, "貢獻不足或已嘗試捕捉");
	const p = getProfile(player);
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	const hum = player.Character?.FindFirstChildOfClass("Humanoid");
	if (!p || !canShop(player) || !root?.IsA("BasePart") || !hum || hum.Health <= 0 || hum.PlatformStand ||
		hum.Sit || root.Anchored || isStunned(player) || player.GetAttribute("Capturing")) return refuse(player, "現在無法捕捉");
	if (isHolding(player.UserId)) return refuse(player, "搬運中不能捕捉");
	if (root.Position.sub(b.position).Magnitude > CAPTURE.range) return refuse(player, "請走近武將");
	const now = os.time();
	const { rarity, charId } = b;
	if (rarity === "legendary" && p.nextLegendaryCaptureAt > now)
		return refuse(player, `傳說捕捉還要等 ${math.ceil((p.nextLegendaryCaptureAt - now) / 60)} 分鐘`);

	// Consume before any yield. Disconnecting or closing the client cannot reroll the outcome.
	eligible.delete(player);
	player.SetAttribute("Capturing", true);
	const aim = b.position.sub(root.Position).mul(new Vector3(1, 0, 1));
	if (aim.Magnitude > 0.1) root.CFrame = CFrame.lookAt(root.Position, root.Position.add(aim));
	root.Anchored = true;
	const shield = new Instance("ForceField");
	shield.Visible = false;
	shield.Parent = player.Character;
	const fails = p.capturePity[rarity] ?? 0;
	const success = caught(rarity, fails, math.random(1, 100));
	const mutation = success ? rollRecruit(b.storm === true) : "";
	const uid = success ? HttpService.GenerateGUID(false) : "";
	const name = RAW_CHARACTERS.find((d) => d.id === charId)?.name ?? charId;
	const first = !p.discovered.includes(charId + ":" + mutation);
	task.delay(CAPTURE.duration, () => {
		shield.Destroy();
		if (root.Parent) root.Anchored = false;
		player.SetAttribute("Capturing", undefined);
		if (!success) return;
		if (mutation === "thunder" || mutation === "demon")
			remotes.StealAlert.FireAllClients("good", `${player.DisplayName} 收服了${mutationDef(mutation).name}${name}！`, "-");
		if (player.Parent !== Players) return;
		pushRoster(player);
		remotes.RecruitShow.FireClient(player, charId, mutation, first ? "首次取得・已入庫" : "再次取得・已入庫", uid);
	});
	remotes.Capture.FireClient(player, "start", b, fails + 1, mutation);
	updateProfile(player, (profile) => {
		profile.capturePity[rarity] = success ? 0 : fails + 1;
		if (rarity === "legendary") profile.nextLegendaryCaptureAt = now + CAPTURE.cooldown;
		if (success) profile.generals = [...profile.generals, {
			uid, instanceId: uid, charId, mutationId: mutation, bound: false, isStarter: false,
			gotAt: now, acquiredAt: now, acquiredSource: "capture", salvageValue: standardSalvage(mutation), isLocked: false,
		}];
	});
	if (rarity === "legendary") task.spawn(saveProfile, player);
}

remotes.Capture.OnServerEvent.Connect((player, id) => {
	if (typeIs(id, "string") && id.size() === 36) tryCapture(player, id);
});

/** The roll for one recruit: the Studio debug attribute when it is set (then cleared), else a server draw (1..10000). */
function rollRecruit(storm: boolean): string {
	if (RunService.IsStudio()) {
		const forced = Workspace.GetAttribute(DEBUG_FORCE_ATTR);
		if (typeIs(forced, "string")) {
			Workspace.SetAttribute(DEBUG_FORCE_ATTR, undefined);
			if (MUTATIONS.some((v) => v.id === forced)) return forced;
			warn(`[mutation] ${DEBUG_FORCE_ATTR} ${forced} is not a version, ignored`);
		}
	}
	return rollMutation(new Random().NextInteger(1, 10000), storm);
}
