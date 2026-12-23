// Gift pictures and gift lines, shared by the daily window and the starter pack window.
import { ITEMS, itemId } from "shared/armory";
import type { DailyGift } from "shared/daily";
import type { Profile } from "shared/profileTypes";
import { STARTER_PACK } from "shared/starterPack";
import { OUTLINE, TOY, YELLOW, type HudIcon } from "./hudArt";

const RunService = game.GetService("RunService");

export function box(parent: Instance, x: number, y: number, w: number, h: number, color: Color3, angle = 0): Frame {
	const f = new Instance("Frame");
	f.AnchorPoint = new Vector2(0.5, 0.5);
	f.Position = UDim2.fromScale(x, y);
	f.Size = UDim2.fromScale(w, h);
	f.Rotation = angle;
	f.BackgroundColor3 = color;
	f.BorderSizePixel = 0;
	f.Parent = parent;
	return f;
}
export function outline(f: GuiObject): void {
	const line = new Instance("UIStroke", f);
	line.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
	line.Color = OUTLINE;
	line.Thickness = 2;
}
export function canvas(parent: Instance, name: string, size: UDim2, pos: UDim2): Frame {
	const f = new Instance("Frame");
	f.Name = name;
	f.BackgroundTransparency = 1;
	f.AnchorPoint = new Vector2(0.5, 0);
	f.Size = size;
	f.Position = pos;
	f.Parent = parent;
	return f;
}
/** A red box with a yellow ribbon and bow. */
export function giftArt(parent: Instance, size: UDim2, pos: UDim2): void {
	const art = canvas(parent, "Gift", size, pos);
	for (const s of [-1, 1]) outline(box(art, 0.5 + s * 0.15, 0.19, 0.27, 0.19, YELLOW, s * -28));
	outline(box(art, 0.5, 0.68, 0.76, 0.5, TOY.red));
	box(art, 0.5, 0.68, 0.18, 0.5, YELLOW);
	outline(box(art, 0.5, 0.38, 0.9, 0.2, TOY.red));
	box(art, 0.5, 0.38, 0.18, 0.2, YELLOW);
}
/** 碎片: a cut green gem. */
export function shardArt(parent: Instance, size: UDim2, pos: UDim2): void {
	const art = canvas(parent, "Shard", size, pos);
	outline(box(art, 0.5, 0.5, 0.62, 0.62, TOY.green, 45));
	box(art, 0.5, 0.5, 0.34, 0.34, Color3.fromRGB(176, 255, 196), 45);
}

export interface Line {
	name: string;
	amount: number;
	icon?: HudIcon;
}
export function linesOf(gift: DailyGift): Line[] {
	const lines = new Array<Line>();
	if (gift.gold !== undefined) lines.push({ name: "金幣", amount: gift.gold, icon: "coin" });
	if (gift.shards !== undefined) lines.push({ name: "普通碎片", amount: gift.shards });
	for (const [key, amount] of pairs(gift.items ?? {})) {
		const id = itemId(key);
		if (id) lines.push({ name: ITEMS[id].name, amount, icon: id });
	}
	return lines;
}

/** The starter pack can be offered: not yet bought, and on sale (or testing in Studio). */
export function packOffered(p: Profile): boolean {
	return !p.starterPack && (STARTER_PACK.gamePassId > 0 || RunService.IsStudio());
}
