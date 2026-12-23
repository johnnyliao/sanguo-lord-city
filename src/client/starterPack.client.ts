// 新手主公包: a one-time Game Pass window with its contents and the 開國主公 title. Opened by any script through the
// StarterPackOpen attribute (daily window, shop). The server pays and sets the title (outfitShop.server.ts); this only sells.
import { getProfileRemotes, type Profile } from "shared/profileTypes";
import { STARTER_PACK, STARTER_PACK_GIFT } from "shared/starterPack";
import { linesOf, shardArt } from "./giftArt";
import { commas, hudIcon, outlined, toy, TOY, YELLOW } from "./hudArt";
import { isPortrait } from "./hudLayout";
import { menuGui } from "./hudMenu";
import { notify } from "./notice";
import { play as cue } from "./sfx";

const player = game.GetService("Players").LocalPlayer;
const Workspace = game.GetService("Workspace");
const MarketplaceService = game.GetService("MarketplaceService");
const profiles = getProfileRemotes();
const OPEN = "StarterPackOpen";
/** The card order is fixed here; pairs() does not keep one. */
const ORDER = ["金幣", "普通碎片", "補血藥水", "回城卷軸", "守護藥水"];

let profile: Profile | undefined;

// ---------- window ----------

const gui = new Instance("ScreenGui");
gui.Name = "StarterPackUi";
gui.ResetOnSpawn = false;
gui.DisplayOrder = 122;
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
toy(panel, TOY.violet, new UDim(0, 20), 4);
panel.Parent = gui;
const scale = new Instance("UIScale", panel);
outlined(panel, "新手主公包", 28, UDim2.fromOffset(200, 40), UDim2.fromOffset(16, 8), YELLOW).TextXAlignment = Enum.TextXAlignment.Left;
const subtitle = outlined(panel, "每人限購一次，內容全部列在下面", 16, UDim2.fromOffset(350, 40), UDim2.fromOffset(222, 9));
const close = new Instance("TextButton");
close.Name = "Close";
close.Text = "";
close.AnchorPoint = new Vector2(1, 0);
close.Position = new UDim2(1, -12, 0, 8);
close.Size = UDim2.fromOffset(46, 42);
toy(close, TOY.red, new UDim(0, 12));
outlined(close, "×", 28, new UDim2(1, 0, 1, -6), UDim2.fromOffset(0, 0));
close.Parent = panel;

// ---------- contents ----------

function rank(name: string): number {
	const at = ORDER.indexOf(name);
	return at < 0 ? ORDER.size() : at;
}
const lines = linesOf(STARTER_PACK_GIFT);
lines.sort((a, b) => rank(a.name) < rank(b.name));
const cards = lines.map((line, index) => {
	const card = new Instance("Frame");
	card.Name = "Card" + (index + 1);
	card.Size = UDim2.fromOffset(116, 150);
	toy(card, TOY.blue, new UDim(0, 14), 3);
	if (line.icon !== undefined) hudIcon(card, line.icon, 58, new UDim2(0.5, 0, 0, 26), new Vector2(0.5, 0));
	else shardArt(card, UDim2.fromOffset(58, 58), new UDim2(0.5, 0, 0, 26));
	outlined(card, line.name, 15, new UDim2(1, 0, 0, 18), UDim2.fromOffset(0, 92));
	outlined(card, "×" + commas(line.amount), 17, new UDim2(1, 0, 0, 20), UDim2.fromOffset(0, 116), YELLOW);
	card.Parent = panel;
	return card;
});

// The title as it reads above the lord's head.
const title = new Instance("Frame");
title.Name = "TitleCard";
toy(title, TOY.orange, new UDim(0, 14), 3);
outlined(title, "稱號", 15, new UDim2(1, 0, 0, 18), UDim2.fromOffset(0, 5));
outlined(title, STARTER_PACK.title, 28, new UDim2(1, 0, 0, 34), UDim2.fromOffset(0, 23), YELLOW);
outlined(title, "永久顯示在名字上方", 16, new UDim2(1, 0, 0, 20), UDim2.fromOffset(0, 58));
title.Parent = panel;

const buy = new Instance("TextButton");
buy.Name = "Buy";
buy.Text = "";
buy.AnchorPoint = new Vector2(0.5, 1);
buy.Position = new UDim2(0.5, 0, 1, -18);
buy.Size = UDim2.fromOffset(300, 50);
toy(buy, TOY.grey, new UDim(0, 16));
const buyWord = outlined(buy, "", 21, new UDim2(1, 0, 1, -6), UDim2.fromOffset(0, 0));
buy.Parent = panel;

function drawBuy(): void {
	const owned = profile?.starterPack === true;
	const sale = STARTER_PACK.gamePassId > 0;
	buy.BackgroundColor3 = sale && !owned ? TOY.green : TOY.grey;
	buyWord.Text = owned ? "已擁有" : sale ? `購買 R$ ${STARTER_PACK.priceRobux}` : "即將開賣";
}

// ---------- open and close ----------

function isOpen(): boolean {
	return player.GetAttribute(OPEN) === true;
}
function covered(): boolean {
	return player.GetAttribute("InTutorial") === true || player.GetAttribute("FieldInputLocked") === true ||
		Workspace.GetAttribute("LookPreviewActive") === true;
}
function show(open: boolean): void {
	if (isOpen() === open || (open && covered())) return;
	cue("click");
	player.SetAttribute(OPEN, open ? true : undefined);
}
/** Closes the window quietly while something else owns the screen. */
function sync(): void {
	if (covered()) player.SetAttribute(OPEN, undefined);
}
function redraw(): void {
	gui.Enabled = isOpen();
	if (gui.Enabled) drawBuy();
}
function layout(): void {
	const size = menuGui.AbsoluteSize;
	if (size.X < 1) return;
	// Upright phones get a tall window with two rows of cards, so the words stay readable.
	const tall = isPortrait(size);
	const width = tall ? 380 : 640;
	const height = tall ? 566 : 392;
	const columns = tall ? 3 : 5;
	const top = tall ? 84 : 56;
	panel.Size = UDim2.fromOffset(width, height);
	subtitle.Position = tall ? UDim2.fromOffset(15, 48) : UDim2.fromOffset(222, 9);
	subtitle.Size = UDim2.fromOffset(350, tall ? 28 : 40);
	const pitch = tall ? 121 : 124;
	cards.forEach((card, i) => {
		const line = math.floor(i / columns);
		// A shorter last row stands in the middle.
		const inRow = math.min(columns, cards.size() - line * columns);
		const left = (width - (inRow * pitch - (pitch - 116))) / 2;
		card.Position = UDim2.fromOffset(left + (i % columns) * pitch, top + line * 158);
	});
	title.Position = UDim2.fromOffset(14, top + math.ceil(cards.size() / columns) * 158);
	title.Size = UDim2.fromOffset(width - 28, 90);
	scale.Scale = math.min(1.25, (size.X - 16) / width, (size.Y - 16) / height);
}

close.Activated.Connect(() => show(false));
shade.Activated.Connect(() => show(false));
buy.Activated.Connect(() => {
	// Owned, or not on sale yet: nothing happens. The server grants after the purchase.
	if (STARTER_PACK.gamePassId > 0 && profile?.starterPack !== true) {
		MarketplaceService.PromptGamePassPurchase(player, STARTER_PACK.gamePassId);
	}
});
player.GetAttributeChangedSignal(OPEN).Connect(redraw);
player.GetAttributeChangedSignal("InTutorial").Connect(sync);
player.GetAttributeChangedSignal("FieldInputLocked").Connect(sync);
Workspace.GetAttributeChangedSignal("LookPreviewActive").Connect(sync);
player.CharacterRemoving.Connect(() => player.SetAttribute(OPEN, undefined));
menuGui.GetPropertyChangedSignal("AbsoluteSize").Connect(layout);

function apply(p: Profile): void {
	// Only a purchase made during this session gets the reward cue; the first snapshot does not.
	const won = profile !== undefined && !profile.starterPack && p.starterPack;
	profile = p;
	if (won) {
		// The window steps aside, so the buyer sees the title over the lord at once.
		player.SetAttribute(OPEN, undefined);
		cue("reward");
		notify("reply", "獲得新手主公包！稱號「開國主公」已顯示");
	}
	drawBuy();
}
layout();
sync();
profiles.ProfileChanged.OnClientEvent.Connect((p: unknown) => apply(p as Profile));
const [ok, initial] = pcall(() => profiles.GetProfile.InvokeServer() as unknown);
if (ok && !profile) apply(initial as Profile);
