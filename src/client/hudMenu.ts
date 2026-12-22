// The three entries under the lord bar (武將, 背包, 城門): a big icon over a short word, at least 48 high.
// cityUi and inventory own what the buttons do; this file owns how they look, where they sit, and the red dot.
import { MUTATIONS } from "shared/mutationRules";
import { quote } from "shared/merge";
import type { Profile } from "shared/profileTypes";
import { EDGE, ENTRY_HEIGHT, ENTRY_Y, lordWidth } from "./hudLayout";
import { itemIcon, type IconName } from "./inventoryIcons";

const GAP = 6;
const player = game.GetService("Players").LocalPlayer;
const keyboard = !game.GetService("UserInputService").TouchEnabled;
const IVORY = Color3.fromRGB(255, 242, 211);
const BRASS = Color3.fromRGB(244, 194, 99);

export const menuGui = new Instance("ScreenGui");
menuGui.Name = "CityMenu";
menuGui.ResetOnSpawn = false;
menuGui.DisplayOrder = 5;
menuGui.Parent = player.WaitForChild("PlayerGui");

export interface MenuEntry {
	button: TextButton;
	set: (word: string, icon: IconName, color: Color3, dim?: boolean) => void;
}

const placed = new Map<number, TextButton>();
function layout(): void {
	const width = math.floor((lordWidth(menuGui.AbsoluteSize.X) - GAP * 2) / 3);
	if (width < 1) return;
	placed.forEach((b, i) => {
		b.Position = UDim2.fromOffset(EDGE + i * (width + GAP), ENTRY_Y);
		b.Size = UDim2.fromOffset(width, ENTRY_HEIGHT);
	});
}
menuGui.GetPropertyChangedSignal("AbsoluteSize").Connect(layout);

export function menuEntry(slot: 0 | 1 | 2, name: string, key?: string): MenuEntry {
	const button = new Instance("TextButton");
	button.Name = name;
	button.Text = "";
	button.BorderSizePixel = 0;
	button.BackgroundTransparency = 0.04;
	new Instance("UICorner", button).CornerRadius = new UDim(0, 10);
	const edge = new Instance("UIStroke", button);
	edge.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
	edge.Color = BRASS;
	edge.Thickness = 1.5;
	const shade = new Instance("UIGradient", button);
	shade.Rotation = 90;
	shade.Color = new ColorSequence(Color3.fromRGB(255, 255, 255), Color3.fromRGB(150, 150, 168));
	const word = new Instance("TextLabel");
	word.Name = "Word";
	word.BackgroundTransparency = 1;
	word.AnchorPoint = new Vector2(0, 1);
	word.Position = new UDim2(0, 0, 1, -2);
	word.Size = new UDim2(1, 0, 0, 16);
	word.Font = Enum.Font.GothamBold;
	word.TextSize = 15;
	word.TextColor3 = IVORY;
	word.TextStrokeTransparency = 0.35;
	word.ZIndex = 3;
	word.Parent = button;
	if (keyboard && key !== undefined) {
		const hint = word.Clone();
		hint.Name = "Key";
		hint.AnchorPoint = Vector2.zero;
		hint.Position = UDim2.fromOffset(5, 2);
		hint.Size = UDim2.fromOffset(14, 14);
		hint.TextSize = 12;
		hint.Text = key;
		hint.TextColor3 = BRASS;
		hint.Parent = button;
	}
	button.Parent = menuGui;
	placed.set(slot, button);
	layout();
	const icons = new Map<IconName, ViewportFrame>();
	return {
		button,
		set: (value, icon, color, dim = false) => {
			word.Text = value;
			button.BackgroundColor3 = color;
			if (!icons.has(icon)) {
				const view = itemIcon(button, icon);
				view.Size = UDim2.fromOffset(36, 36);
				view.Position = new UDim2(0.5, 0, 0, 15);
				view.ZIndex = 2;
				icons.set(icon, view);
			}
			icons.forEach((view, id) => {
				view.Visible = id === icon;
				view.ImageTransparency = dim ? 0.45 : 0;
			});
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
	dot.Position = new UDim2(1, -3, 0, 3);
	dot.Size = UDim2.fromOffset(14, 14);
	dot.BackgroundColor3 = Color3.fromRGB(255, 58, 48);
	dot.BorderSizePixel = 0;
	dot.ZIndex = 4;
	dot.Visible = false;
	new Instance("UICorner", dot).CornerRadius = new UDim(0.5, 0);
	const ring = new Instance("UIStroke", dot);
	ring.Color = Color3.fromRGB(255, 255, 255);
	ring.Thickness = 1.5;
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
