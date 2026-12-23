// The scheduled world events (server/worldEvents.ts) on the main screen: one line under the coins, an icon with the time
// left (or the time to the next one). A tap opens the list of all three with their places; it closes by itself.
// Hidden while the tutorial runs or a big menu is open (the same conditions as the inventory HUD).
import { WILD_ZONES } from "shared/mapLayout";
import { occurrence, WORLD_EVENT_IDS, zoneOf, type WorldEventId } from "shared/worldEvents";
import { hudIcon, outlined, setIcon, WHITE, YELLOW, type HudIcon } from "./hudArt";
import { EDGE, EVENT_HEIGHT, eventListPlace, eventsTop, isCompact, reportBottom } from "./hudLayout";
import { notify } from "./notice";
import { play as cue } from "./sfx";

const Workspace = game.GetService("Workspace");
const player = game.GetService("Players").LocalPlayer;

const REFRESH_SECONDS = 0.25;
const RUN_IDS: ("rebel" | "general")[] = ["rebel", "general"];

const gui = new Instance("ScreenGui");
gui.Name = "WorldEvents";
gui.ResetOnSpawn = false;
gui.DisplayOrder = 21;
gui.Parent = player.WaitForChild("PlayerGui");

/** Short names: the line has to be read at a glance on a phone. */
const SHORT: Record<WorldEventId, string> = { rebel: "黃巾", general: "名將", storm: "雷暴" };
const EVENT_ICONS: Record<WorldEventId, HudIcon> = { rebel: "turban", general: "star", storm: "storm" };
const LIST_SECONDS = 8;
const LIST_ROW = 26;

const pill = new Instance("TextButton");
pill.Name = "Pill";
pill.Text = "";
pill.BackgroundTransparency = 1;
pill.AnchorPoint = new Vector2(1, 0);
pill.Visible = false;
pill.Parent = gui;
const pillIcon = hudIcon(pill, "turban", 36, UDim2.fromScale(0, 0.5), new Vector2(0, 0.5));
const pillText = outlined(pill, "", 18, new UDim2(1, -42, 1, 0), UDim2.fromOffset(42, 0));
pillText.TextXAlignment = Enum.TextXAlignment.Left;

const list = new Instance("Frame");
list.Name = "EventList";
list.BackgroundTransparency = 1;
list.AnchorPoint = new Vector2(1, 0);
list.Size = UDim2.fromOffset(210, LIST_ROW * 3);
list.Visible = false;
list.Parent = gui;
const rows = WORLD_EVENT_IDS.map((id, i) => {
	hudIcon(list, EVENT_ICONS[id], 24, UDim2.fromOffset(0, i * LIST_ROW + 1));
	const name = outlined(list, "", 17, UDim2.fromOffset(120, LIST_ROW), UDim2.fromOffset(32, i * LIST_ROW));
	name.TextXAlignment = Enum.TextXAlignment.Left;
	const time = outlined(list, "", 17, UDim2.fromOffset(60, LIST_ROW), UDim2.fromOffset(150, i * LIST_ROW));
	time.TextXAlignment = Enum.TextXAlignment.Right;
	return { id, name, time };
});
let closesAt = 0;
pill.Activated.Connect(() => {
	cue("click");
	list.Visible = !list.Visible;
	closesAt = os.clock() + LIST_SECONDS;
});

/** Hidden during the tutorial and while a big menu is open (the inventory HUD's conditions). */
function hidden(): boolean {
	return (
		player.GetAttribute("InTutorial") === true ||
		player.GetAttribute("RosterOpen") === true ||
		player.GetAttribute("DailyOpen") === true ||
		player.GetAttribute("StarterPackOpen") === true ||
		player.GetAttribute("ArmoryOpen") === true ||
		player.GetAttribute("InventoryOpen") === true ||
		player.GetAttribute("FieldInputLocked") === true ||
		Workspace.GetAttribute("LookPreviewActive") === true
	);
}

function clock(seconds: number): string {
	const s = math.max(0, math.ceil(seconds));
	return `${math.floor(s / 60)}:${string.format("%02d", s % 60)}`;
}

function zoneName(zone: unknown): string {
	const found = WILD_ZONES.find((z) => z.id === zone);
	return found?.name ?? "";
}

function runZone(id: "rebel" | "general"): string {
	return zoneName(Workspace.GetAttribute(`Event_${id}_Zone`));
}

interface EventState {
	id: WorldEventId;
	active: boolean;
	/** Seconds to its end when active, else to its next start. */
	left: number;
	place: string;
}
function stateOf(id: WorldEventId, now: number): EventState {
	const endAt = Workspace.GetAttribute(id === "storm" ? "ThunderstormUntil" : `Event_${id}_Until`);
	if (typeIs(endAt, "number") && endAt > now) {
		return { id, active: true, left: endAt - now, place: id === "storm" ? "雷霆12%" : runZone(id) };
	}
	const occ = occurrence(id, now);
	const place = id === "storm" ? "" : zoneOf(id, occ.slot).name;
	return { id, active: false, left: math.max(0, occ.startsAt - now), place };
}
/** A slot that has started but whose run has not been announced (or was won early) has no time to show. */
function hasTime(s: EventState): boolean {
	return s.active || s.left > 0;
}

function refresh(): void {
	const size = gui.AbsoluteSize;
	const compact = isCompact(size);
	const now = Workspace.GetServerTimeNow();
	const states = WORLD_EVENT_IDS.map((id) => stateOf(id, now));
	// One line: a running event first, then whichever comes soonest.
	let first: EventState | undefined;
	for (const s of states) {
		if (!hasTime(s)) continue;
		if (!first || (s.active && !first.active) || (s.active === first.active && s.left < first.left)) first = s;
	}
	pill.Visible = first !== undefined;
	pill.Position = new UDim2(1, -EDGE, 0, eventsTop(size));
	if (first) {
		setIcon(pillIcon, EVENT_ICONS[first.id]);
		pillIcon.ImageTransparency = first.active ? 0 : 0.1;
		pillIcon.Size = UDim2.fromOffset(compact ? 32 : 36, compact ? 32 : 36);
		pillText.TextSize = compact ? 16 : 18;
		pillText.Text = first.active ? `${SHORT[first.id]} ${clock(first.left)}` : `下一場 ${clock(first.left)}`;
		pillText.TextColor3 = first.active ? YELLOW : WHITE;
		pill.Size = UDim2.fromOffset(48 + math.ceil(pillText.TextBounds.X), EVENT_HEIGHT);
	}
	if (os.clock() > closesAt) list.Visible = false;
	if (!list.Visible) return;
	const spot = eventListPlace(size);
	list.Position = new UDim2(1, -spot.right, 0, spot.y);
	states.forEach((s, i) => {
		rows[i].name.Text = SHORT[s.id] + (s.place === "" ? "" : "·" + s.place);
		rows[i].time.Text = hasTime(s) ? clock(s.left) : "已結束";
		rows[i].name.TextColor3 = rows[i].time.TextColor3 = s.active ? YELLOW : WHITE;
	});
}

// A rebel or general event starting (its Until attribute appears) is news. A join mid-event does not.
for (const id of RUN_IDS) {
	const untilName = `Event_${id}_Until`;
	let running = Workspace.GetAttribute(untilName) !== undefined;
	Workspace.GetAttributeChangedSignal(untilName).Connect(() => {
		const isRunning = typeIs(Workspace.GetAttribute(untilName), "number");
		if (isRunning && !running) {
			const zone = runZone(id);
			notify("news", id === "rebel" ? `黃巾之亂！${zone}出現黃巾大軍` : `名將降臨！${zone}出現名將，擊敗可收服`);
		}
		running = isRunning;
	});
}

task.spawn(() => {
	while (true) {
		gui.Enabled = !hidden();
		if (gui.Enabled) refresh();
		else list.Visible = false;
		reportBottom("events", gui.Enabled && pill.Visible ? eventsTop(gui.AbsoluteSize) + EVENT_HEIGHT : 0);
		task.wait(REFRESH_SECONDS);
	}
});
