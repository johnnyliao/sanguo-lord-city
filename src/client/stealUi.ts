import { play as cue } from "./sfx";
// Client: the stealing notices and arrow (偷竊、搬運、搶回). The server sends StealAlert (tone, text, track). The arrow points
// at the general in the StealGenerals folder (track = its uid, followed while it is carried) or at the own
// gate (track = "gate"). Also hides the 抱走 prompt from the general's own owner: the server builds the prompts for everyone,
// so the owner's screen is the place to hide it.
import { getCityRemotes } from "shared/cityNet";
import { PLOT_COUNT, plotGatePosition } from "shared/mapLayout";
import { TOWER_PROMPT } from "shared/defenseRules";
import { STEAL_PROMPT } from "shared/stealRules";
import { hudIcon, outlined, toy, TOY } from "./hudArt";
import { onHudMoved, reportBottom, REVENGE_HEIGHT, REVENGE_WIDTH, revengePlace } from "./hudLayout";
import { notify } from "./notice";
import { button, text } from "./ui";
import "./escortPose";
import "./escortChain";
import "./stealHitFx";

const Players = game.GetService("Players");
const ProximityPromptService = game.GetService("ProximityPromptService");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");

/** Must match CARRY_FOLDER in src/server/stealService.ts. */
const CARRY_FOLDER = "StealGenerals";
/** Pixels between the arrow and the screen edge when it points off screen. */
const ARROW_MARGIN = 60;
const GOOD_COLOR = Color3.fromRGB(120, 230, 120);
const INFO_COLOR = Color3.fromRGB(255, 214, 120);

const player = Players.LocalPlayer;
const remotes = getCityRemotes();

// The owner of a general never gets its 抱走 prompt: hidden on their own screen as soon as it is shown.
ProximityPromptService.PromptShown.Connect((prompt) => {
	// Only the lord builds and repairs the tower.
	if (prompt.Name === TOWER_PROMPT && prompt.FindFirstAncestorOfClass("Model")?.GetAttribute("OwnerUserId") !== player.UserId) prompt.Enabled = false;
	if (prompt.Name !== STEAL_PROMPT) return;
	const model = prompt.Parent?.Parent;
	if (game.GetService("Workspace").GetAttribute("DebugSelfSteal") === true) return; // Studio-only visual test, see stealService
	if (model !== undefined && model.GetAttribute("OwnerUserId") === player.UserId) prompt.Enabled = false;
});

const gui = new Instance("ScreenGui");
gui.Name = "StealUi";
gui.ResetOnSpawn = false;
gui.DisplayOrder = 27;
gui.Parent = player.WaitForChild("PlayerGui");

const arrow = text(gui, "▲", UDim2.fromOffset(44, 44), UDim2.fromOffset(0, 0), new Vector2(0.5, 0.5));
arrow.TextColor3 = INFO_COLOR;
arrow.Visible = false;

/** What the arrow points at: "" none, "gate" the own gate, otherwise the uid of a general. */
let track = "";

function toneColor(tone: string): Color3 {
	if (tone === "good") return GOOD_COLOR;
	return INFO_COLOR;
}

/** Alarms cut in. "-" answers the player's own press, except the display-full note that comes with a new general. */
function showNotice(tone: string, msg: string, own: boolean): void {
	if (tone === "bad") notify("urgent", msg);
	else notify(own || tone === "good" ? "reply" : "news", msg, toneColor(tone));
}

remotes.StealAlert.OnClientEvent.Connect((tone: unknown, msg: unknown, trackArg: unknown) => {
	if (!typeIs(tone, "string") || !typeIs(msg, "string") || !typeIs(trackArg, "string")) return;
	// "-" keeps the arrow as it is (a refused steal must not drop the way back to the gate).
	if (trackArg !== "-") track = trackArg;
	if (trackArg === "gate" && tone === "bad" || trackArg === "npc") player.SetAttribute("GuideNpcTheft", undefined);
	if (msg !== "") {
		showNotice(tone, msg, trackArg === "-");
		if (tone === "bad") cue("alarm");
		else if (tone === "good") cue(trackArg === "gate" ? "chain" : "reward");
		else cue("knock");
	}
});

/** The number (1..PLOT_COUNT) of the plot this player owns, or undefined. */
function ownPlot(): number | undefined {
	const world = Workspace.FindFirstChild("World");
	if (world === undefined) return undefined;
	for (let i = 1; i <= PLOT_COUNT; i++) {
		const plot = world.FindFirstChild(string.format("Plot%02d", i));
		if (plot !== undefined && plot.GetAttribute("OwnerUserId") === player.UserId) return i;
	}
	return undefined;
}

/** Where the arrow points now: the own gate, or the root of the general (followed while it moves). */
let orders: import("shared/cityNet").CityRoster["revenge"] = [];
let orderIndex = 0;
// Revenge: the red alarm comes from the notice line; what stays is this tiger tally with the time left.
const reclaim = button(gui, "", UDim2.fromOffset(REVENGE_WIDTH, REVENGE_HEIGHT), UDim2.fromOffset(0, 0), TOY.red);
reclaim.Name = "Revenge";
reclaim.BackgroundTransparency = 1;
hudIcon(reclaim, "tally", 46, UDim2.fromScale(0.5, 0), new Vector2(0.5, 0));
const revengeWord = outlined(reclaim, "復仇", 14, new UDim2(1, 12, 0, 18), new UDim2(0, -6, 1, -18));
revengeWord.ZIndex = 2;
reclaim.Visible = false;
remotes.Roster.OnClientEvent.Connect((r: import("shared/cityNet").CityRoster) => { orders = r.revenge ?? []; });
function currentOrder() {
	const active = orders.filter(t => t.at + 600 > Workspace.GetServerTimeNow());
	return active.size() ? active[orderIndex % active.size()] : undefined;
}
reclaim.Activated.Connect(() => {
	const uid = player.GetAttribute("NpcRevenge");
	if (typeIs(uid, "string")) {
		remotes.Reclaim.FireServer(uid);
		return;
	}
	const order = currentOrder();
	if (order) remotes.Reclaim.FireServer(order.generalUid);
});
const nextOrder = button(gui, "", UDim2.fromOffset(44, 44), UDim2.fromOffset(0, 0), TOY.blue);
nextOrder.Name = "NextRevenge";
toy(nextOrder, TOY.blue, new UDim(0, 14));
outlined(nextOrder, "換", 17, new UDim2(1, 0, 1, -5), UDim2.fromOffset(0, 0));
function placeRevenge(): void {
	const { x, y } = revengePlace(gui.AbsoluteSize);
	reclaim.Position = UDim2.fromOffset(x, y);
	nextOrder.Position = UDim2.fromOffset(x - 52, y + 4);
	reportBottom("revenge", reclaim.Visible ? y + REVENGE_HEIGHT : 0);
}
gui.GetPropertyChangedSignal("AbsoluteSize").Connect(placeRevenge);
reclaim.GetPropertyChangedSignal("Visible").Connect(placeRevenge);
onHudMoved(placeRevenge);
placeRevenge();
/** The button is short, so the notice line says who the target is, once per target. */
let namedOrder = "";
nextOrder.Visible = false;
nextOrder.Activated.Connect(() => { orderIndex++; });
player.GetAttributeChangedSignal("GuideNpcTheft").Connect(() => {
	guideName = "";
	nextGuide = 0;
});
let guidePoint: Vector3 | undefined;
let guideName = "";
let nextGuide = 0;
function guideCity(): Vector3 | undefined {
	if (os.clock() < nextGuide) return guidePoint;
	nextGuide = os.clock() + 0.5;
	const root = player.Character?.PrimaryPart;
	const world = Workspace.FindFirstChild("World");
	if (!root || !world) return;
	let best = math.huge;
	let name = "";
	let strong = false;
	guidePoint = undefined;
	for (let i = 1; i <= PLOT_COUNT; i++) {
		const city = world.FindFirstChild(string.format("Plot%02d", i));
		const tier = city?.GetAttribute("NpcTier");
		if (!city || !typeIs(tier, "number")) continue;
		const prompt = city.FindFirstChild("Displays")?.FindFirstChildWhichIsA("ProximityPrompt", true);
		const stand = prompt?.Parent;
		if (!prompt?.Enabled || !stand?.IsA("BasePart")) continue;
		const score = tier * 1000 + root.Position.sub(plotGatePosition(i - 1)).Magnitude;
		if (score >= best) continue;
		best = score;
		name = tostring(city.GetAttribute("OwnerName"));
		strong = tier === 3;
		guidePoint = stand.Position;
	}
	if (name !== guideName && name !== "") showNotice("info", strong ? `去${name}城按「挑戰」，打倒守將再綁人！` : `去${name}城，長按武將再押回家！`, false);
	guideName = name;
	return guidePoint;
}

function targetOf(): Vector3 | undefined {
	const revenge = player.GetAttribute("NpcRevenge");
	if (track === "npc" || (player.GetAttribute("NpcPursuit") && track === "")) {
		reclaim.Visible = revenge !== undefined;
		nextOrder.Visible = false;
		revengeWord.Text = "復仇";
		const guard = Workspace.FindFirstChild(`NpcRaid${player.UserId}`);
		return guard?.IsA("Model") ? guard.PrimaryPart?.Position : undefined;
	}
	const order = currentOrder();
	reclaim.Visible = order !== undefined && track === "";
	nextOrder.Visible = reclaim.Visible && orders.size() > 1;
	if (order && reclaim.Visible) {
		const thief = Players.GetPlayerByUserId(order.thiefId);
		const left = math.max(0, math.ceil(order.at + 600 - Workspace.GetServerTimeNow()));
		revengeWord.Text = string.format("%d:%02d", math.floor(left / 60), left % 60);
		if (namedOrder !== order.generalUid) {
			namedOrder = order.generalUid;
			notify("news", thief ? `復仇目標：${thief.DisplayName}` : "復仇目標不在線上，按「復仇」試試");
		}
		return thief?.Character?.PrimaryPart?.Position;
	}
	if (track === "") return player.GetAttribute("GuideNpcTheft") ? guideCity() : undefined;
	if (track === "gate") {
		const plot = ownPlot();
		return plot === undefined ? undefined : plotGatePosition(plot - 1);
	}
	const folder = Workspace.FindFirstChild(CARRY_FOLDER);
	if (folder === undefined) return undefined;
	for (const m of folder.GetChildren()) {
		if (!m.IsA("Model") || m.GetAttribute("GeneralUid") !== track) continue;
		const holder = m.GetAttribute("EscortHolderUserId");
		if (player.GetAttribute("TrackedHolder") !== holder) player.SetAttribute("TrackedHolder", holder);
		const root = m.FindFirstChild("HumanoidRootPart");
		if (root !== undefined && root.IsA("BasePart")) return root.Position;
	}
	return undefined;
}

RunService.RenderStepped.Connect(() => {
	const target = targetOf();
	if ((!target || track === "gate") && player.GetAttribute("TrackedHolder") !== undefined) player.SetAttribute("TrackedHolder", undefined);
	const cam = Workspace.CurrentCamera;
	if (target === undefined || cam === undefined) {
		arrow.Visible = false;
		return;
	}
	const [screen, onScreen] = cam.WorldToViewportPoint(target);
	if (onScreen && screen.Z > 0) {
		// On screen: the arrow hangs above the target and points down at it.
		arrow.Rotation = 180;
		arrow.Position = UDim2.fromOffset(screen.X, screen.Y - ARROW_MARGIN);
		arrow.Visible = true;
		return;
	}
	const size = cam.ViewportSize;
	const cx = size.X / 2;
	const cy = size.Y / 2;
	let dx = screen.X - cx;
	let dy = screen.Y - cy;
	// Behind the camera the projection is mirrored: point the other way.
	if (screen.Z < 0) {
		dx = -dx;
		dy = -dy;
	}
	const len = math.sqrt(dx * dx + dy * dy);
	const ux = len > 0.001 ? dx / len : 0;
	const uy = len > 0.001 ? dy / len : -1;
	const big = cx + cy;
	const tx = math.abs(ux) > 0.001 ? (cx - ARROW_MARGIN) / math.abs(ux) : big;
	const ty = math.abs(uy) > 0.001 ? (cy - ARROW_MARGIN) / math.abs(uy) : big;
	const t = math.min(tx, ty);
	arrow.Position = UDim2.fromOffset(cx + ux * t, cy + uy * t);
	arrow.Rotation = (math.atan2(ux, -uy) * 180) / math.pi;
	arrow.Visible = true;
});
