import "./worldMap";
import { cities, createCity, desiredCities } from "./npcCities";
import { RAW_CHARACTERS } from "shared/combat/data";
// Server: city plot handout (主公城池). Each online player gets one plot (the lowest free number) once their Presence and
// profile are ready, and gives it back on leave. Plot models come from worldMap.ts (Workspace.World.PlotNN).
// The faction colour only goes on the flag and the gate sign; a plot whose lord has no faction yet is neutral grey.
import { CITY_SLOTS } from "shared/city";
import { factionColor } from "shared/factionColor";
import { PLOT_COUNT } from "shared/mapLayout";
import type { Country } from "shared/profileTypes";
import { getProfile, loadProfile } from "./profile";

const Players = game.GetService("Players");
const Workspace = game.GetService("Workspace");

/** Seconds a joining player may wait for Presence and the profile. After that the plot is given anyway (no faction if unknown). */
const READY_TIMEOUT = 45;
/** Seconds between readiness checks. */
const READY_POLL = 0.2;
/** Flag and sign colour of a plot whose lord has not picked a faction. */
const NEUTRAL_COLOR = Color3.fromRGB(150, 150, 150);
/** Sign colour of an empty plot. */
const EMPTY_COLOR = Color3.fromRGB(70, 70, 70);
const EMPTY_TEXT = "空城地";
const SIGN_SIZE = UDim2.fromOffset(236, 65);
/** Studs above the gate lintel. */
const SIGN_OFFSET_Y = 10;
const SIGN_TEXT_COLOR = Color3.fromRGB(255, 255, 255);
export function cityLevel(userId: number): number {
	const player = Players.GetPlayerByUserId(userId);
	const capacity = player ? getProfile(player)?.slotCapacity : undefined;
	return capacity !== undefined && capacity > CITY_SLOTS ? 2 : 1;
}

export function refreshPlotLevel(userId: number): void {
	const plot = getPlotOf(userId);
	if (plot !== undefined) paintPlot(plot);
}

interface Lord {
	plot: number;
	name: string;
	faction: Country | undefined;
}

/** userId -> lord holding a plot. */
const lords = new Map<number, Lord>();
/** plot number (1..PLOT_COUNT) -> userId holding it. */
const plotOwner = new Map<number, number>();
/** Players whose join is already being handled (PlayerAdded and the initial player list can both see the same player). */
const joining = new Set<Player>();

function plotModel(index: number): Model | undefined {
	const world = Workspace.FindFirstChild("World");
	return world?.FindFirstChild(`Plot${string.format("%02d", index)}`) as Model | undefined;
}

/** The part the gate sign hangs on: the gate lintel, or the plot floor if the gate is missing. */
function anchorOf(plot: Model): BasePart | undefined {
	const lintel = plot.FindFirstChild("Gate")?.FindFirstChild("Lintel") as BasePart | undefined;
	return lintel ?? (plot.FindFirstChild("Floor") as BasePart | undefined);
}

function buildSign(anchor: BasePart): BillboardGui {
	const sign = new Instance("BillboardGui");
	sign.Name = "PlotSign";
	sign.Size = SIGN_SIZE;
	sign.MaxDistance = 125;
	sign.StudsOffset = new Vector3(0, SIGN_OFFSET_Y, 0);
	sign.AlwaysOnTop = true;
	sign.Adornee = anchor;
	sign.Parent = anchor;

	const board = new Instance("Frame");
	board.Name = "Board";
	board.Size = new UDim2(1, 0, 1, 0);
	board.BorderSizePixel = 0;
	board.Parent = sign;
	const corner = new Instance("UICorner");
	corner.CornerRadius = new UDim(0, 8);
	corner.Parent = board;
	const rim = new Instance("UIStroke");
	rim.Thickness = 2;
	rim.Color = Color3.fromRGB(239, 190, 111);
	rim.Parent = board;

	const text = new Instance("TextLabel");
	text.Name = "Text";
	text.Size = new UDim2(1, -16, 0.56, 0);
	text.Position = new UDim2(0, 8, 0.04, 0);
	text.BackgroundTransparency = 1;
	text.TextScaled = true;
	text.Font = Enum.Font.GothamBold;
	text.TextColor3 = SIGN_TEXT_COLOR;
	text.TextStrokeTransparency = 0;
	text.Parent = board;

	const level = new Instance("TextLabel");
	level.Name = "Level";
	level.Size = new UDim2(1, -16, 0.3, 0);
	level.Position = new UDim2(0, 8, 0.64, 0);
	level.BackgroundTransparency = 1;
	level.TextScaled = true;
	level.Font = Enum.Font.GothamBold;
	level.TextColor3 = SIGN_TEXT_COLOR;
	level.TextStrokeTransparency = 0;
	level.Parent = board;
	return sign;
}

/** Repaints one plot from the current owner: flag colour, owner attributes and gate sign. */
function paintPlot(index: number): void {
	const plot = plotModel(index);
	if (plot === undefined) {
		warn(`[plot] Plot${string.format("%02d", index)} missing in Workspace.World`);
		return;
	}
	const userId = plotOwner.get(index);
	const lord = userId !== undefined ? lords.get(userId) : undefined;
	const npc = userId !== undefined ? cities.get(userId) : undefined;
	plot.SetAttribute("NpcTier", npc?.tier);
	const color = lord === undefined ? NEUTRAL_COLOR : lord.faction !== undefined ? factionColor(lord.faction) : NEUTRAL_COLOR;

	const flag = plot.FindFirstChild("Flag") as BasePart | undefined;
	if (flag !== undefined) flag.Color = color;

	if (userId === undefined || lord === undefined) {
		plot.SetAttribute("OwnerUserId", undefined);
		plot.SetAttribute("OwnerName", undefined);
	} else {
		plot.SetAttribute("OwnerUserId", userId);
		plot.SetAttribute("OwnerName", lord.name);
	}

	const anchor = anchorOf(plot);
	if (anchor === undefined) return;
	let sign = anchor.FindFirstChild("PlotSign") as BillboardGui | undefined;
	if (sign === undefined) sign = buildSign(anchor);
	const board = sign.FindFirstChild("Board") as Frame;
	const text = board.FindFirstChild("Text") as TextLabel;
	board.BackgroundColor3 = lord === undefined ? EMPTY_COLOR : color.Lerp(Color3.fromRGB(27, 32, 47), 0.58);
	text.Text = lord === undefined ? EMPTY_TEXT : `${lord.name} 之城`;
	const level = board.FindFirstChild("Level") as TextLabel;
	level.Text = npc ? (npc.tier === 3 ? "世界事件 · 強城" : "可偷武將") : userId === undefined || lord === undefined ? "" : cityLevel(userId) === 2 ? "軍府 · 城等級 2" : "木柵軍營 · 城等級 1";
}

/**
 * Gives userId a plot: the existing one if they have one (name and faction are refreshed), else the lowest free number.
 * Returns the plot number (1..PLOT_COUNT), or undefined when every plot is taken.
 */
export function assignPlot(userId: number, lordName: string, faction?: Country): number | undefined {
	const existing = lords.get(userId);
	if (existing !== undefined) {
		existing.name = lordName;
		if (faction !== undefined) existing.faction = faction;
		paintPlot(existing.plot);
		return existing.plot;
	}
	let free: number | undefined;
	for (let i = 1; i <= PLOT_COUNT; i++) {
		const id = plotOwner.get(i);
		if (id === undefined) {
			free = i;
			break;
		}
		if (cities.has(id) && free === undefined) free = i;
	}
	if (free === undefined) {
		warn(`[plot] all ${PLOT_COUNT} plots are taken, userId ${userId} got none`);
		return undefined;
	}
	dismiss(free);
	lords.set(userId, { plot: free, name: lordName, faction });
	plotOwner.set(free, userId);
	paintPlot(free);
	print(`[plot] userId ${userId} (${lordName}) -> Plot${string.format("%02d", free)}`);
	return free;
}

/** Takes the player's plot back: the plot becomes empty (flag neutral, owner attributes and sign cleared). No-op without a plot. */
export function releasePlot(userId: number): void {
	const lord = lords.get(userId);
	if (lord === undefined) return;
	lords.delete(userId);
	plotOwner.delete(lord.plot);
	paintPlot(lord.plot);
	print(`[plot] userId ${userId} released Plot${string.format("%02d", lord.plot)}`);
}

/** The plot number (1..PLOT_COUNT) of userId, or undefined. */
export function getPlotOf(userId: number): number | undefined {
	return lords.get(userId)?.plot;
}

/** Sets the faction of userId's plot (flag and sign repainted at once). No-op without a plot. Called when the faction is chosen. */
export function refreshPlotFaction(userId: number, faction: Country): void {
	const lord = lords.get(userId);
	if (lord === undefined) return;
	lord.faction = faction;
	paintPlot(lord.plot);
}

function isConnected(player: Player): boolean {
	return (player as unknown as { Presence: EnumItem }).Presence === (Enum as unknown as { PlayerPresence: { Connected: EnumItem } }).PlayerPresence.Connected;
}

/** Waits for Presence and the profile (with a timeout), then hands out a plot. Yields: call inside task.spawn. */
function joinPlot(player: Player): void {
	if (joining.has(player)) return;
	joining.add(player);
	const start = os.clock();
	const gone = (): boolean => player.Parent !== Players;
	while (!gone() && !isConnected(player) && os.clock() - start < READY_TIMEOUT) task.wait(READY_POLL);
	if (gone()) return;
	if (!isConnected(player)) warn(`[plot] ${player.Name} Presence not Connected after ${READY_TIMEOUT}s, assigning anyway`);

	task.spawn(() => {
		loadProfile(player);
	});
	while (!gone() && getProfile(player) === undefined && os.clock() - start < READY_TIMEOUT) task.wait(READY_POLL);
	if (gone()) return;
	const profile = getProfile(player);
	if (profile === undefined) warn(`[plot] ${player.Name} profile not loaded after ${READY_TIMEOUT}s, plot given as neutral`);
	assignPlot(player.UserId, player.DisplayName, profile?.country);
}

function dismiss(plot: number): void {
	const id = plotOwner.get(plot);
	if (id === undefined || !cities.has(id)) return;
	cities.delete(id);
	lords.delete(id);
	plotOwner.delete(plot);
	paintPlot(plot);
}

function populate(): void {
	const free = new Array<number>();
	for (let i = 1; i <= PLOT_COUNT; i++) {
		const id = plotOwner.get(i);
		if (id === undefined || cities.has(id)) free.push(i);
	}
	const wanted = desiredCities(free);
	let retired = false;
	for (const plot of free) {
		const tier = wanted.get(plot);
		const id = plotOwner.get(plot);
		if (tier === undefined) {
			if (id !== undefined && !retired) {
				dismiss(plot);
				retired = true;
			}
			continue;
		}
		if (id !== undefined && cities.get(id)?.tier === tier) continue;
		dismiss(plot);
		const npc = createCity(plot, tier);
		lords.set(npc.id, { plot, name: npc.name, faction: RAW_CHARACTERS[plot % RAW_CHARACTERS.size()].country });
		plotOwner.set(plot, npc.id);
		paintPlot(plot);
	}
}

task.spawn(() => {
	while (true) {
		if (plotModel(1)) populate();
		task.wait(3);
	}
});
Players.PlayerAdded.Connect((player) => {
	task.spawn(() => joinPlot(player));
});
for (const player of Players.GetPlayers()) {
	task.spawn(() => joinPlot(player));
}
Players.PlayerRemoving.Connect((player) => {
	joining.delete(player);
	releasePlot(player.UserId);
});
