// Daily login reward: a gift button that is on screen only while a gift is waiting, and the seven-day window.
// The window opens by itself once, at login. The server decides and pays (dailyService.ts).
import {
	DAILY_GIFTS, DAILY_REMOTE, dailyReady, dailyTicked, dailyUnlocked, secondsToNextDay,
} from "shared/daily";
import { getProfileRemotes, type Profile } from "shared/profileTypes";
import { hudIcon, OUTLINE, outlined, toy, TOY, WHITE, YELLOW } from "./hudArt";
import { giftArt, linesOf, packOffered, shardArt } from "./giftArt";
import { giftRect, isCompact } from "./hudLayout";
import { menuGui } from "./hudMenu";
import { notify } from "./notice";
import { play as cue } from "./sfx";

const player = game.GetService("Players").LocalPlayer;
const Workspace = game.GetService("Workspace");
const remote = game.GetService("ReplicatedStorage").WaitForChild(DAILY_REMOTE) as RemoteFunction;
const profiles = getProfileRemotes();
const OTHER_MENUS = ["InTutorial", "FieldInputLocked", "RosterOpen", "ArmoryOpen", "InventoryOpen", "StarterPackOpen"];
const WIDTH = 640;
const HEIGHT = 392;

let profile: Profile | undefined;
let greet: boolean | undefined;
let busy = false;

// ---------- button ----------

const gift = new Instance("TextButton");
gift.Name = "DailyGift";
gift.Text = "";
gift.Visible = false;
toy(gift, TOY.orange, new UDim(0, 16));
giftArt(gift, UDim2.fromScale(0.72, 0.72), new UDim2(0.5, 0, 0, -4));
const giftWord = outlined(gift, "簽到", 16, new UDim2(1, 12, 0, 20), new UDim2(0, -6, 1, -19));
giftWord.ZIndex = 3;
gift.Parent = menuGui;

// ---------- window ----------

const gui = new Instance("ScreenGui");
gui.Name = "DailyUi";
gui.ResetOnSpawn = false;
gui.DisplayOrder = 120;
gui.Enabled = false;
gui.Parent = player.WaitForChild("PlayerGui");
const shade = new Instance("TextButton");
shade.Name = "Shade";
shade.Text = "";
shade.AutoButtonColor = false;
shade.BackgroundColor3 = Color3.fromRGB(0, 0, 0);
shade.BackgroundTransparency = 0.45;
shade.Size = UDim2.fromScale(1, 1);
shade.Parent = gui;
const panel = new Instance("Frame");
panel.Name = "Panel";
panel.Active = true;
panel.AnchorPoint = new Vector2(0.5, 0.5);
panel.Position = UDim2.fromScale(0.5, 0.5);
panel.Size = UDim2.fromOffset(WIDTH, HEIGHT);
toy(panel, TOY.violet, new UDim(0, 20), 4);
panel.Parent = gui;
const scale = new Instance("UIScale", panel);
outlined(panel, "每日簽到", 28, UDim2.fromOffset(200, 40), UDim2.fromOffset(16, 8), YELLOW).TextXAlignment = Enum.TextXAlignment.Left;
const note = outlined(panel, "漏簽不會重來，下次接著領", 16, UDim2.fromOffset(250, 40), UDim2.fromOffset(200, 9));
const noteLimit = new Instance("UITextSizeConstraint", note);
noteLimit.MaxTextSize = 16;
const close = new Instance("TextButton");
close.Name = "Close";
close.Text = "";
close.Position = UDim2.fromOffset(WIDTH - 58, 8);
close.Size = UDim2.fromOffset(46, 42);
toy(close, TOY.red, new UDim(0, 12));
outlined(close, "×", 28, new UDim2(1, 0, 1, -6), UDim2.fromOffset(0, 0));
close.Parent = panel;
const pack = new Instance("TextButton");
pack.Name = "Pack";
pack.Text = "";
pack.Visible = false;
pack.Position = UDim2.fromOffset(WIDTH - 58 - 8 - 116, 8);
pack.Size = UDim2.fromOffset(116, 42);
toy(pack, TOY.orange, new UDim(0, 12));
outlined(pack, "新手主公包", 16, new UDim2(1, 0, 1, -6), UDim2.fromOffset(0, 0));
pack.Parent = panel;
const claim = new Instance("TextButton");
claim.Name = "Claim";
claim.Text = "";
claim.AnchorPoint = new Vector2(0.5, 0);
claim.Position = new UDim2(0.5, 0, 0, 330);
claim.Size = UDim2.fromOffset(300, 50);
toy(claim, TOY.green, new UDim(0, 16));
const claimWord = outlined(claim, "", 21, new UDim2(1, 0, 1, -6), UDim2.fromOffset(0, 0));
claim.Parent = panel;
const cards = new Instance("Folder", panel);
cards.Name = "Cards";

function now(): number {
	return Workspace.GetServerTimeNow();
}

function drawCard(p: Profile, index: number): void {
	const ticked = index < dailyTicked(p, now());
	const today = !ticked && dailyReady(p, now()) && index === p.daily.claimed % DAILY_GIFTS.size();
	const last = index === DAILY_GIFTS.size() - 1;
	const card = new Instance("Frame");
	card.Name = "Day" + (index + 1);
	const w = last ? 156 : 142;
	const h = last ? 264 : 126;
	card.Position = last ? UDim2.fromOffset(468, 56) : UDim2.fromOffset(16 + (index % 3) * 150, 56 + math.floor(index / 3) * 138);
	card.Size = UDim2.fromOffset(w, h);
	toy(card, ticked ? TOY.grey : today ? YELLOW : last ? TOY.orange : TOY.blue, new UDim(0, 14), today ? 5 : 3);
	outlined(card, today ? "今天" : "第 " + (index + 1) + " 天", 17, new UDim2(1, 0, 0, 24), UDim2.fromOffset(0, 4));
	const lines = linesOf(DAILY_GIFTS[index]);
	// Phones: the pictures shrink a little to make room for bigger item names.
	const small = isCompact(menuGui.AbsoluteSize);
	const art = last ? (small ? 70 : 76) : lines.size() > 1 ? 48 : small ? 52 : 58;
	lines.forEach((line, i) => {
		// Day 7 stacks its two gifts; the small cards put them side by side.
		const x = last ? 0.5 : (i + 0.5) / lines.size();
		const y = last ? 30 + i * 114 : 30;
		const size = UDim2.fromOffset(art, art);
		if (line.icon !== undefined) hudIcon(card, line.icon, art, new UDim2(x, 0, 0, y), new Vector2(0.5, 0));
		else shardArt(card, size, new UDim2(x, 0, 0, y));
		const wide = last ? 1 : 1 / lines.size();
		const left = last ? 0 : i / lines.size();
		const below = last ? y + art : 88;
		const nameSize = lines.size() > 1 && !last ? 13 : 15;
		const nameTop = below - (last ? (small ? 0 : 2) : small ? 8 : 6);
		const word = outlined(card, line.name, nameSize, new UDim2(wide, small ? -4 : 0, 0, small ? 22 : 16), new UDim2(left, small ? 2 : 0, 0, nameTop));
		if (small) {
			// As large as 1.5 times, smaller only when the name would not fit its share of the card.
			word.TextScaled = true;
			new Instance("UITextSizeConstraint", word).MaxTextSize = math.floor(nameSize * 1.5);
		}
		const amountTop = small ? nameTop + 21 : below + (last ? 14 : 9);
		outlined(card, "×" + line.amount, 16, new UDim2(wide, 0, 0, 18), new UDim2(left, 0, 0, amountTop), YELLOW);
	});
	if (ticked) {
		const veil = new Instance("Frame");
		veil.Name = "Done";
		veil.BackgroundColor3 = OUTLINE;
		veil.BackgroundTransparency = 0.45;
		veil.Size = UDim2.fromScale(1, 1);
		veil.ZIndex = 4;
		new Instance("UICorner", veil).CornerRadius = new UDim(0, 14);
		veil.Parent = card;
		outlined(card, "已領取", 24, UDim2.fromScale(1, 1), UDim2.fromOffset(0, 0), WHITE).ZIndex = 5;
	}
	card.Parent = cards;
}

function drawClaim(): void {
	if (!profile) return;
	const ready = dailyReady(profile, now());
	const minutes = math.ceil(secondsToNextDay(now()) / 60);
	claim.BackgroundColor3 = ready && !busy ? TOY.green : TOY.grey;
	claimWord.Text = busy ? "領取中…" : ready ? "領取" : `${math.floor(minutes / 60)} 小時 ${minutes % 60} 分後可再領`;
}
function draw(): void {
	if (!profile) return;
	cards.ClearAllChildren();
	for (let i = 0; i < DAILY_GIFTS.size(); i++) drawCard(profile, i);
	drawClaim();
}

function show(open: boolean): void {
	if (gui.Enabled === open) return;
	gui.Enabled = open;
	player.SetAttribute("DailyOpen", open ? true : undefined);
	cue("click");
	if (open) draw();
}
function covered(): boolean {
	return OTHER_MENUS.some((name) => player.GetAttribute(name) === true) || Workspace.GetAttribute("LookPreviewActive") === true;
}

let wasReady = false;
function sync(): void {
	if (!profile) return;
	const ready = dailyReady(profile, now());
	const blocked = covered();
	gift.Visible = ready && player.GetAttribute("InTutorial") !== true;
	pack.Visible = packOffered(profile);
	if (blocked) show(false);
	else if (greet && ready) {
		greet = false;
		show(true);
	}
	if (gui.Enabled) {
		if (ready !== wasReady) draw();
		else drawClaim();
	}
	wasReady = ready;
}

function layout(): void {
	const size = menuGui.AbsoluteSize;
	if (size.X < 1) return;
	const { x, y, side } = giftRect(size);
	gift.Position = UDim2.fromOffset(x, y);
	gift.Size = UDim2.fromOffset(side, side);
	giftWord.TextSize = side < 56 ? 15 : 17;
	scale.Scale = math.min(1.25, (size.X - 20) / WIDTH, (size.Y - 16) / HEIGHT);
	// Phones: a wider box for the description, which ends before the pack button.
	const small = isCompact(size);
	note.Size = UDim2.fromOffset(small ? 320 : 250, 40);
	note.Position = UDim2.fromOffset(small ? 134 : 200, 9);
	note.TextScaled = small;
	noteLimit.MaxTextSize = small ? 24 : 16;
}

function take(): void {
	if (busy || !profile || !dailyReady(profile, now())) return;
	busy = true;
	drawClaim();
	const [ok, index] = pcall(() => remote.InvokeServer() as unknown);
	busy = false;
	if (ok && typeIs(index, "number")) {
		cue("reward");
		notify("reply", "獲得 " + linesOf(DAILY_GIFTS[index]).map((l) => l.name + " ×" + l.amount).join("、"));
	} else notify("reply", "現在領不到，請稍後再試");
	draw();
}

gift.Activated.Connect(() => {
	if (!covered()) show(true);
});
close.Activated.Connect(() => show(false));
shade.Activated.Connect(() => show(false));
pack.Activated.Connect(() => {
	show(false);
	player.SetAttribute("StarterPackOpen", true);
});
claim.Activated.Connect(take);
menuGui.GetPropertyChangedSignal("AbsoluteSize").Connect(layout);
for (const name of OTHER_MENUS) player.GetAttributeChangedSignal(name).Connect(sync);
Workspace.GetAttributeChangedSignal("LookPreviewActive").Connect(sync);
player.CharacterRemoving.Connect(() => show(false));

function apply(p: Profile): void {
	profile = p;
	// Someone who has just finished the tutorial gets the button only, not a window over the first city view.
	greet ??= dailyUnlocked(p);
	sync();
}
layout();
profiles.ProfileChanged.OnClientEvent.Connect((p: unknown) => apply(p as Profile));
const [ok, initial] = pcall(() => profiles.GetProfile.InvokeServer() as unknown);
if (ok && !profile) apply(initial as Profile);
// Midnight and the countdown.
while (true) {
	task.wait(1);
	sync();
}
