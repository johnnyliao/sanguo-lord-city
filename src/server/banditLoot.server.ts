// Camp bandit loot: a 黃巾賊 defeated by a player pays BANDIT_GOLD (a 黃巾精英賊 ELITE_GOLD) to that player and shows a "+N 金"
// popup only to them. Wild generals (EnemyKind "general") pay nothing: the killer recruits them instead (wildGenerals.ts).
// Tutorial bandits (TutorialOwner attribute) pay nothing: the tutorial already grants TUTORIAL_GOLD.
// Dungeon enemies (DungeonRun attribute) pay nothing either, gold or lord XP: the dungeon pays by clear grade, REWARDS_PER_DAY a day.
import { getTutorialRemotes } from "shared/tutorialNet";
import { BANDIT_GOLD, ELITE_GOLD } from "shared/city";
import { EnemyDefeated } from "./enemies";
import { pushRoster } from "./displayService";
import { rewardDefeat } from "./fieldCombatService";
import { getProfile } from "./profile";

const guide = getTutorialRemotes().Guide;
const Workspace = game.GetService("Workspace");
const TweenService = game.GetService("TweenService");

const POPUP_SECONDS = 1.2;
const POPUP_RISE = 3;
const POPUP_HEIGHT = 3;
const POPUP_COLOR = Color3.fromRGB(255, 210, 60);

/** Floating "+N 金" over the bandit's position, built in the killer's PlayerGui so no one else sees it. */
function showGoldPopup(killer: Player, model: Model, gold: number): void {
	const playerGui = killer.FindFirstChildOfClass("PlayerGui");
	if (playerGui === undefined) return;

	const at = model.GetPivot().Position.add(new Vector3(0, POPUP_HEIGHT, 0));
	const anchor = new Instance("Part");
	anchor.Name = "GoldPopupAnchor";
	anchor.Anchored = true;
	anchor.CanCollide = false;
	anchor.CanTouch = false;
	anchor.CanQuery = false;
	anchor.Transparency = 1;
	anchor.Size = new Vector3(0.2, 0.2, 0.2);
	anchor.Position = at;
	anchor.Parent = Workspace;

	const gui = new Instance("BillboardGui");
	gui.Name = "GoldPopup";
	gui.Size = UDim2.fromScale(3, 1.5);
	gui.AlwaysOnTop = true;
	gui.Adornee = anchor;
	gui.Parent = playerGui;

	const label = new Instance("TextLabel");
	label.Size = UDim2.fromScale(1, 1);
	label.BackgroundTransparency = 1;
	label.Text = `+${gold} 金`;
	label.Font = Enum.Font.GothamBold;
	label.TextScaled = true;
	label.TextColor3 = POPUP_COLOR;
	label.TextStrokeColor3 = Color3.fromRGB(0, 0, 0);
	label.TextStrokeTransparency = 0;
	label.Parent = gui;

	const info = new TweenInfo(POPUP_SECONDS, Enum.EasingStyle.Quad, Enum.EasingDirection.Out);
	TweenService.Create(anchor, info, { Position: at.add(new Vector3(0, POPUP_RISE, 0)) }).Play();
	TweenService.Create(label, info, { TextTransparency: 1, TextStrokeTransparency: 1 }).Play();

	task.delay(POPUP_SECONDS, () => {
		gui.Destroy();
		anchor.Destroy();
	});
}

EnemyDefeated.Event.Connect((model: Model, killer: Player | undefined) => {
	if (killer === undefined) return;
	if (model.GetAttribute("TutorialOwner") !== undefined) return;
	if (model.GetAttribute("DungeonRun") !== undefined) return;
	const kind = model.GetAttribute("EnemyKind");
	if (kind === "general") return;
	const normal = kind === "elite" ? ELITE_GOLD : BANDIT_GOLD;
	const gold = killer.GetAttribute("CompanionChar") === "caocao" ? normal + math.floor(normal * 0.1 + math.random()) : normal;
	if (getProfile(killer) === undefined) return;
	rewardDefeat(killer, kind === "elite" ? "elite" : "normal", gold);
	pushRoster(killer);
	showGoldPopup(killer, model, gold);
	guide.FireClient(killer, "gold", gold);
});
