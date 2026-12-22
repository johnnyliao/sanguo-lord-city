// Pill HUD for the scheduled world events (server/worldEvents.ts). Right edge, under the wallet (never over the lord): one line per
// active event, or a dimmer line with the soonest next one. A banner line shows for 5 s when rebel or general starts.
// Non-interactive. Hidden while the tutorial runs or a big menu is open (the same conditions as the inventory HUD).
import { WILD_ZONES } from "shared/mapLayout";
import { occurrence, WORLD_EVENT_IDS, WORLD_EVENT_NAMES, zoneOf, type WorldEventId } from "shared/worldEvents";
import { WHITE } from "./ui";

const Workspace = game.GetService("Workspace");
const player = game.GetService("Players").LocalPlayer;

const INK = Color3.fromRGB(19, 24, 38);
const BRASS = Color3.fromRGB(244, 194, 99);
const IVORY = Color3.fromRGB(255, 244, 215);
/** Under the wallet; on narrow screens the target bar sits there and reaches y 94. */
const PILL_Y = 66;
const PILL_Y_NARROW = 98;
const PILL_WIDTH = 226;
const NARROW_WIDTH = 780;
const BANNER_Y = 156;
const BANNER_WIDTH = 460;
const BANNER_SECONDS = 5;
const REFRESH_SECONDS = 0.25;
const RUN_IDS: ("rebel" | "general")[] = ["rebel", "general"];

const gui = new Instance("ScreenGui");
gui.Name = "WorldEvents";
gui.ResetOnSpawn = false;
gui.DisplayOrder = 21;
gui.Parent = player.WaitForChild("PlayerGui");

function label(name: string, y: number, width: number, size: number): TextLabel {
	const t = new Instance("TextLabel");
	t.Name = name;
	t.Active = false;
	t.AnchorPoint = new Vector2(0.5, 0);
	t.Position = new UDim2(0.5, 0, 0, y);
	t.Size = UDim2.fromOffset(width, 0);
	t.AutomaticSize = Enum.AutomaticSize.Y;
	t.BackgroundColor3 = INK;
	t.BackgroundTransparency = 0.2;
	t.BorderSizePixel = 0;
	t.Font = Enum.Font.GothamBold;
	t.TextSize = size;
	t.TextWrapped = true;
	t.TextColor3 = BRASS;
	t.TextStrokeTransparency = 0.6;
	t.Visible = false;
	const corner = new Instance("UICorner");
	corner.CornerRadius = new UDim(0, 8);
	corner.Parent = t;
	const pad = new Instance("UIPadding");
	pad.PaddingTop = new UDim(0, 4);
	pad.PaddingBottom = new UDim(0, 4);
	pad.PaddingLeft = new UDim(0, 8);
	pad.PaddingRight = new UDim(0, 8);
	pad.Parent = t;
	t.Parent = gui;
	return t;
}

const pill = label("Pill", PILL_Y, PILL_WIDTH, 13);
const pillPad = pill.FindFirstChildOfClass("UIPadding")!;
pill.AnchorPoint = new Vector2(1, 0);
pill.TextXAlignment = Enum.TextXAlignment.Right;
const banner = label("Banner", BANNER_Y, BANNER_WIDTH, 20);
banner.TextColor3 = WHITE;

/** Hidden during the tutorial and while a big menu is open (the inventory HUD's conditions). */
function hidden(): boolean {
	return (
		player.GetAttribute("InTutorial") === true ||
		player.GetAttribute("RosterOpen") === true ||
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

/** Active event lines, one per event; storm uses ThunderstormUntil. */
function activeLines(now: number): string[] {
	const lines: string[] = [];
	for (const id of RUN_IDS) {
		const endAt = Workspace.GetAttribute(`Event_${id}_Until`);
		if (typeIs(endAt, "number") && endAt > now) lines.push(`${WORLD_EVENT_NAMES[id]} · ${runZone(id)} · ${clock(endAt - now)}`);
	}
	const storm = Workspace.GetAttribute("ThunderstormUntil");
	if (typeIs(storm, "number") && storm > now) lines.push(`${WORLD_EVENT_NAMES.storm} · 雷霆機率 12% · ${clock(storm - now)}`);
	return lines;
}

/** The soonest event that has not started yet, as a dim line. */
function nextLine(now: number): string {
	let soonest: { id: WorldEventId; startsAt: number; slot: number } | undefined;
	for (const id of WORLD_EVENT_IDS) {
		const occ = occurrence(id, now);
		if (occ.startsAt <= now) continue;
		if (soonest === undefined || occ.startsAt < soonest.startsAt) soonest = { id, startsAt: occ.startsAt, slot: occ.slot };
	}
	if (soonest === undefined) return "";
	const place = soonest.id === "storm" ? "" : ` · ${zoneOf(soonest.id, soonest.slot).name}`;
	return `下一場 ${WORLD_EVENT_NAMES[soonest.id]}${place} · ${clock(soonest.startsAt - now)}`;
}

let lastText = "";
let lastActive = false;
function refreshPill(): void {
	const narrow = gui.AbsoluteSize.X < NARROW_WIDTH;
	pill.Position = new UDim2(1, -9, 0, narrow ? PILL_Y_NARROW : PILL_Y);
	// Three lines must end above the phone's ultimate button (y 141).
	pill.TextSize = narrow ? 12 : 13;
	pillPad.PaddingTop = new UDim(0, narrow ? 2 : 4);
	pillPad.PaddingBottom = new UDim(0, narrow ? 2 : 4);
	const now = Workspace.GetServerTimeNow();
	const lines = activeLines(now);
	const active = lines.size() > 0;
	const text = active ? lines.join("\n") : nextLine(now);
	if (text === lastText && active === lastActive) return;
	lastText = text;
	lastActive = active;
	pill.Text = text;
	pill.Visible = text !== "";
	pill.TextColor3 = active ? BRASS : IVORY;
	pill.TextTransparency = active ? 0 : 0.35;
}

/** The guide card shares the banner's place on phones and holds a button; the pill still announces the event. */
function guideShown(): boolean {
	const guide = gui.Parent?.FindFirstChild("WorldGuide");
	const card = guide?.FindFirstChildOfClass("Frame");
	return guide !== undefined && guide.IsA("ScreenGui") && guide.Enabled && card?.Visible === true;
}

let bannerSeq = 0;
function showBanner(message: string): void {
	if (guideShown()) return;
	bannerSeq++;
	const seq = bannerSeq;
	banner.Text = message;
	banner.Visible = true;
	task.delay(BANNER_SECONDS, () => {
		if (seq === bannerSeq) banner.Visible = false;
	});
}

// A rebel or general event starting (its Until attribute appears) shows the banner. A join mid-event does not.
for (const id of RUN_IDS) {
	const untilName = `Event_${id}_Until`;
	let running = Workspace.GetAttribute(untilName) !== undefined;
	Workspace.GetAttributeChangedSignal(untilName).Connect(() => {
		const isRunning = typeIs(Workspace.GetAttribute(untilName), "number");
		if (isRunning && !running) {
			const zone = runZone(id);
			showBanner(id === "rebel" ? `黃巾之亂！${zone}出現黃巾大軍` : `名將降臨！${zone}出現名將，擊敗可收服`);
		}
		running = isRunning;
	});
}

task.spawn(() => {
	while (true) {
		gui.Enabled = !hidden();
		refreshPill();
		task.wait(REFRESH_SECONDS);
	}
});
