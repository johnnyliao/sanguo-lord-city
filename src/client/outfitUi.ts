// Lord camp "套裝" page: one card per outfit (烈火將軍, 閃電將軍, 虎風將軍) with its status, unlock progress, and the wear / take-off /
// buy button. Rebuilt from the profile on every call (storyUi re-renders it on ProfileChanged). The camp owns the screen.
// Built in its own file, like lookUi.ts, to keep storyUi.ts under the Luau local limit.
import { getRemotes } from "shared/net";
import { OUTFIT_IDS, OUTFITS, type OutfitDef } from "shared/outfits";
import type { Profile } from "shared/profileTypes";
import { ART4 } from "./artIds";
import { artButton, picture } from "./artUi";
import { BLACK, frame, GOLD, text, WHITE } from "./ui";

/** Same header height and gap as storyUi and lookUi (the camp header row). */
const HEADER_H = 64;
const HEADER_PAD = 10;
const PANEL = Color3.fromRGB(34, 38, 62);
const MUTED = Color3.fromRGB(190, 190, 196);

const Players = game.GetService("Players");
const MarketplaceService = game.GetService("MarketplaceService");

/** Rounded corners on a card or bar. */
function rounded(gui: GuiObject, radius: number): void {
	const c = new Instance("UICorner");
	c.CornerRadius = new UDim(radius, 0);
	c.Parent = gui;
}

/** A left-aligned label (progress and step lines). */
function line(parent: Instance, content: string, size: UDim2, pos: UDim2, color: Color3): TextLabel {
	const t = text(parent, content, size, pos);
	t.TextXAlignment = Enum.TextXAlignment.Left;
	t.TextColor3 = color;
	return t;
}

/** Progress part of a card (only for outfits not owned yet): quest steps with the checkmarks, or the token bar. */
function renderProgress(card: Frame, p: Profile, def: OutfitDef): void {
	const unlock = def.unlock;
	if (unlock.kind === "quest") {
		const steps = unlock.steps;
		const entry = p.outfits.quest[def.id] ?? { step: 0, count: 0 };
		if (entry.step < steps.size()) {
			const now = steps[entry.step];
			const progress = now.stat === "wins" || now.stat === "specials" ? `（${entry.count}/${now.need}）` : "";
			line(card, `第 ${entry.step + 1}/${steps.size()} 關：${now.label}${progress}`, UDim2.fromScale(0.9, 0.09), UDim2.fromScale(0.05, 0.22), WHITE);
		}
		steps.forEach((st, k) => {
			const done = k < entry.step;
			line(card, `${done ? "✔" : "　"} ${st.label}`, UDim2.fromScale(0.9, 0.075), UDim2.fromScale(0.05, 0.33 + k * 0.085), done ? GOLD : MUTED);
		});
	} else {
		const count = p.outfits.tokens[def.id] ?? 0;
		line(card, `${unlock.tokenName} ${count}/${unlock.need}`, UDim2.fromScale(0.9, 0.09), UDim2.fromScale(0.05, 0.22), WHITE);
		const bar = frame(card, UDim2.fromScale(0.9, 0.06), UDim2.fromScale(0.05, 0.36), BLACK, 0.3);
		rounded(bar, 0.5);
		const fill = frame(bar, UDim2.fromScale(math.clamp(count / unlock.need, 0, 1), 1), UDim2.fromScale(0, 0), GOLD, 0);
		rounded(fill, 0.5);
	}
}

/** One outfit card: name, status, progress (when not owned), and the one button (or the 即將開放購買 hint). `count` = cards in the row. */
function renderCard(body: Frame, p: Profile, def: OutfitDef, index: number, count: number): void {
	// Equal columns across the row: 2 cards give the old 0.46-wide cards at 0.03 and 0.53.
	const column = 1 / count;
	const card = frame(body, UDim2.fromScale(column - 0.04, 0.92), UDim2.fromScale(0.03 + index * column, 0.04), PANEL, 0.1);
	rounded(card, 0.04);
	const owned = p.outfits.owned.includes(def.id);
	const worn = p.outfits.wear === def.id;

	const name = text(card, def.name, UDim2.fromScale(0.9, 0.1), UDim2.fromScale(0.05, 0.03));
	name.TextXAlignment = Enum.TextXAlignment.Left;
	name.TextColor3 = GOLD;
	const status = worn ? "穿戴中" : owned ? "已擁有" : "🔒 未解鎖";
	line(card, status, UDim2.fromScale(0.9, 0.07), UDim2.fromScale(0.05, 0.13), owned ? WHITE : MUTED);

	if (!owned) renderProgress(card, p, def);

	const buttonPos = UDim2.fromScale(0.2, 0.86);
	const buttonSize = UDim2.fromScale(0.6, 0.11);
	if (owned) {
		// 脫下 sends "none"; 穿上 sends this outfit (the server saves it as worn).
		const wearButton = artButton(card, worn ? "blue" : "gold", buttonSize, buttonPos);
		text(wearButton, worn ? "脫下" : "穿上", UDim2.fromScale(0.8, 0.5), UDim2.fromScale(0.1, 0.25));
		wearButton.Activated.Connect(() => getRemotes().SetOutfit.FireServer(worn ? "none" : def.id));
	} else if (def.gamePassId > 0) {
		const buyButton = artButton(card, "gold", buttonSize, buttonPos);
		text(buyButton, `購買 R$ ${def.priceRobux}`, UDim2.fromScale(0.8, 0.5), UDim2.fromScale(0.1, 0.25));
		buyButton.Activated.Connect(() => {
			MarketplaceService.PromptGamePassPurchase(Players.LocalPlayer, def.gamePassId);
		});
	} else {
		line(card, "即將開放購買", UDim2.fromScale(0.9, 0.09), UDim2.fromScale(0.05, 0.87), MUTED).TextXAlignment = Enum.TextXAlignment.Center;
	}
}

/**
 * Draws the outfit page into `page` (a full-screen frame). top = px top of the header row (below the Roblox top bar);
 * onBack returns to the lord camp.
 */
export function renderOutfitPage(page: Frame, p: Profile, top: number, onBack: () => void): void {
	page.ClearAllChildren();
	picture(page, ART4.camp_bg, UDim2.fromScale(1, 1), UDim2.fromScale(0, 0), Enum.ScaleType.Crop);
	const bodyTop = top + HEADER_H + HEADER_PAD;

	const back = artButton(page, "blue", new UDim2(0.16, 0, 0, HEADER_H), new UDim2(0.02, 0, 0, top));
	text(back, "返回營帳", UDim2.fromScale(0.8, 0.5), UDim2.fromScale(0.1, 0.25));
	back.Activated.Connect(() => onBack());
	text(page, "主公套裝", new UDim2(0.2, 0, 0, HEADER_H), new UDim2(0.22, 0, 0, top));

	// Everything below the header goes in body, so its fractions start under the header.
	const body = frame(page, new UDim2(1, 0, 1, -bodyTop), new UDim2(0, 0, 0, bodyTop), BLACK, 1);
	OUTFIT_IDS.forEach((id, i) => renderCard(body, p, OUTFITS[id], i, OUTFIT_IDS.size()));
}
