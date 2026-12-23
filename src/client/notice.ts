// The one notice line of the HUD. Three kinds of message:
//   urgent  a theft or an attack: shown at once, over anything else.
//   reply   the answer to the player's own press: shown at once, never queued behind news.
//   news    everything else: waits its turn, at most MAX_NEWS, repeats merged, stale ones dropped.
import { noticePlace, onHudMoved, type NoticePlace } from "./hudLayout";
import { OUTLINE, outlined, toy, TOY, WHITE, YELLOW } from "./hudArt";

export type NoticeKind = "urgent" | "reply" | "news";
interface Line {
	kind: NoticeKind;
	message: string;
	color: Color3;
	at: number;
}

const MENUS = ["InventoryOpen", "ArmoryOpen", "RosterOpen", "DailyOpen", "StarterPackOpen"];
const MAX_NEWS = 3;
const STALE_SECONDS = 12;
const SECONDS: Record<NoticeKind, number> = { urgent: 4, reply: 2.5, news: 3.5 };
/** News cut off before it could be read goes back to the front of the queue. */
const READ_SECONDS = 1.2;
/** An answer that had to wait longer than this (behind an alarm) no longer makes sense. */
const REPLY_FRESH = 3;

const player = game.GetService("Players").LocalPlayer;
const touch = game.GetService("UserInputService").TouchEnabled;
const tweens = game.GetService("TweenService");

const gui = new Instance("ScreenGui");
gui.Name = "NoticeUi";
gui.ResetOnSpawn = false;
// Above the shop and bag panels: they answer a purchase through this line.
gui.DisplayOrder = 125;
gui.Parent = player.WaitForChild("PlayerGui");

const box = new Instance("Frame");
box.Name = "Notice";
box.BorderSizePixel = 0;
box.Visible = false;
box.Parent = gui;
const edge = toy(box, TOY.red, new UDim(0, 16));
// Only an alarm gets a red plate. Everything else is outlined words, so the city stays in view.
const label = outlined(box, "", 18, new UDim2(1, -20, 1, -8), UDim2.fromOffset(10, 2));
label.TextWrapped = true;
label.TextScaled = true;
new Instance("UITextSizeConstraint", label).MaxTextSize = 19;

let shown: Line | undefined;
let shownAt = 0;
let waiting: Line | undefined;
const news = new Array<Line>();
let place: NoticePlace = noticePlace(gui.AbsoluteSize, touch, false);

function menuOpen(): boolean {
	return MENUS.some((name) => player.GetAttribute(name) === true);
}
/** The advisor card is up: news waits instead of pushing it away. */
function guideUp(): boolean {
	const guides = gui.Parent;
	for (const name of ["WorldGuide", "GuideTips"]) {
		const guide = guides?.FindFirstChild(name);
		if (guide?.IsA("ScreenGui") && guide.Enabled && guide.FindFirstChildOfClass("Frame")?.Visible) return true;
	}
	return false;
}
/** Is a notice standing where the advisor card would be? The card steps aside for it. */
export function noticeNeedsRoom(): boolean {
	return touch && shown !== undefined && place.low;
}

function move(): void {
	place = noticePlace(gui.AbsoluteSize, touch, menuOpen());
	box.Position = UDim2.fromOffset(place.x, place.y);
	box.Size = UDim2.fromOffset(place.w, place.h);
}

function show(line: Line): void {
	const now = os.clock();
	if (shown?.kind === "news" && line.kind !== "news" && now - shownAt < READ_SECONDS) news.unshift(shown);
	shown = line;
	shownAt = now;
	const urgent = line.kind === "urgent";
	box.BackgroundTransparency = urgent ? 0 : 1;
	edge.Enabled = urgent;
	edge.Color = OUTLINE;
	label.Text = line.message;
	label.TextColor3 = line.color;
	move();
	box.Visible = true;
	if (urgent) {
		edge.Thickness = 7;
		tweens.Create(edge, new TweenInfo(0.5, Enum.EasingStyle.Quad), { Thickness: 3 }).Play();
	}
}

function advance(): void {
	const now = os.clock();
	if (shown && now - shownAt >= SECONDS[shown.kind]) shown = undefined;
	if (shown) return;
	if (waiting) {
		const line = waiting;
		waiting = undefined;
		if (now - line.at <= REPLY_FRESH) return show(line);
	}
	while (news.size() > 0 && now - news[0].at > STALE_SECONDS) news.shift();
	const blocked = player.GetAttribute("InTutorial") === true || (touch && place.low && guideUp());
	if (news.size() > 0 && !blocked) return show(news.shift()!);
	box.Visible = false;
}

export function notify(kind: NoticeKind, message: string, color?: Color3): void {
	if (message === "") return;
	const line: Line = { kind, message, color: color ?? (kind === "urgent" ? WHITE : YELLOW), at: os.clock() };
	if (kind === "urgent") {
		// The same alarm again only keeps the line up; it does not flash every time.
		if (shown?.kind === "urgent" && shown.message === message) shownAt = line.at;
		else show(line);
	} else if (kind === "reply") {
		if (shown?.kind === "urgent") waiting = line;
		else show(line);
	} else {
		if (shown?.message === message || news.some((n) => n.message === message)) return;
		news.push(line);
		if (news.size() > MAX_NEWS) news.shift();
		advance();
	}
}

onHudMoved(move);
gui.GetPropertyChangedSignal("AbsoluteSize").Connect(move);
for (const name of MENUS) player.GetAttributeChangedSignal(name).Connect(move);
task.spawn(() => {
	while (true) {
		task.wait(0.1);
		advance();
	}
});
