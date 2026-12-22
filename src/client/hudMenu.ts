// The three entries under the lord (武將, 背包, 城門), one under the other: a bright round button, its icon and a short word.
// cityUi and inventory own what the buttons do; this file owns how they look, where they sit, and the red dot.
import { MUTATIONS } from "shared/mutationRules";
import { quote } from "shared/merge";
import type { Profile } from "shared/profileTypes";
import { hudIcon, OUTLINE, outlined, setIcon, toy, type HudIcon } from "./hudArt";
import { entryRect } from "./hudLayout";

const player = game.GetService("Players").LocalPlayer;
const keyboard = !game.GetService("UserInputService").TouchEnabled;

export const menuGui = new Instance("ScreenGui");
menuGui.Name = "CityMenu";
menuGui.ResetOnSpawn = false;
menuGui.DisplayOrder = 5;
menuGui.Parent = player.WaitForChild("PlayerGui");

export interface MenuEntry {
	button: TextButton;
	set: (word: string, icon: HudIcon, color: Color3, dim?: boolean) => void;
}

const placed = new Map<number, { button: TextButton; icon: ImageLabel; word: TextLabel }>();
function layout(): void {
	const size = menuGui.AbsoluteSize;
	if (size.X < 1) return;
	placed.forEach((entry, i) => {
		const { x, y, side } = entryRect(size, i);
		entry.button.Position = UDim2.fromOffset(x, y);
		entry.button.Size = UDim2.fromOffset(side, side);
		const art = math.floor(side * 0.76);
		entry.icon.Size = UDim2.fromOffset(art, art);
		entry.word.TextSize = side < 56 ? 15 : 17;
	});
}
menuGui.GetPropertyChangedSignal("AbsoluteSize").Connect(layout);

export function menuEntry(slot: 0 | 1 | 2, name: string, key?: string): MenuEntry {
	const button = new Instance("TextButton");
	button.Name = name;
	button.Text = "";
	toy(button, OUTLINE, new UDim(0, 16));
	// The icon rises a little over the top edge, the word sits on the bottom edge.
	const icon = hudIcon(button, "bag", 40, new UDim2(0.5, 0, 0, -6), new Vector2(0.5, 0));
	icon.ZIndex = 2;
	const word = outlined(button, "", 16, new UDim2(1, 12, 0, 20), new UDim2(0, -6, 1, -19));
	word.Name = "Word";
	word.ZIndex = 3;
	if (keyboard && key !== undefined) {
		const hint = outlined(button, key, 12, UDim2.fromOffset(14, 14), UDim2.fromOffset(2, 3));
		hint.Name = "Key";
		hint.ZIndex = 3;
	}
	button.Parent = menuGui;
	placed.set(slot, { button, icon, word });
	layout();
	return {
		button,
		set: (value, art, color, dim = false) => {
			word.Text = value;
			button.BackgroundColor3 = color;
			setIcon(icon, art);
			icon.ImageTransparency = dim ? 0.45 : 0;
			word.TextTransparency = dim ? 0.2 : 0;
		},
	};
}

// ---------- red dot on 武將: a new general, or a newly possible 異變. This session only, nothing is saved. ----------

let dot: Frame | undefined;
const known = new Set<string>();
const offered = new Set<string>();
let loaded = false;

export function mountRosterDot(button: TextButton): void {
	dot = new Instance("Frame");
	dot.Name = "NewDot";
	dot.AnchorPoint = new Vector2(1, 0);
	dot.Position = new UDim2(1, 4, 0, -4);
	dot.Size = UDim2.fromOffset(14, 14);
	dot.BackgroundColor3 = Color3.fromRGB(255, 58, 48);
	dot.BorderSizePixel = 0;
	dot.ZIndex = 4;
	dot.Visible = false;
	new Instance("UICorner", dot).CornerRadius = new UDim(0.5, 0);
	const ring = new Instance("UIStroke", dot);
	ring.Color = OUTLINE;
	ring.Thickness = 2;
	dot.Parent = button;
	player.GetAttributeChangedSignal("RosterOpen").Connect(() => {
		if (dot) dot.Visible = false;
	});
}

/** Called with every profile snapshot. The generals owned at login are not news. */
export function updateRosterDot(p: Profile): void {
	let fresh = false;
	for (const g of p.generals) {
		if (known.has(g.uid)) continue;
		known.add(g.uid);
		if (loaded) fresh = true;
	}
	const ready = new Set<string>();
	for (const g of p.generals) {
		const version = g.charId + "/" + g.mutationId;
		if (ready.has(version) || g.mutationId === MUTATIONS[MUTATIONS.size() - 1].id) continue;
		const q = quote(p, g.uid, os.time(), () => false);
		if (q && q.block === undefined) ready.add(version);
	}
	ready.forEach((version) => {
		if (!offered.has(version)) fresh = true;
	});
	offered.clear();
	ready.forEach((version) => offered.add(version));
	loaded = true;
	if (fresh && dot && player.GetAttribute("RosterOpen") !== true) dot.Visible = true;
}
