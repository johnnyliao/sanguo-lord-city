// The look of the main screen: bright icons, white words with a thick dark outline, and round "toy" buttons with a darker
// bottom edge. Icon sources are in art-src/hud (svg + png). Positions live in hudLayout.ts.
import type { ItemId } from "shared/armory";

/** The dark plum used for every outline. */
export const OUTLINE = Color3.fromRGB(43, 20, 32);
export const WHITE = Color3.fromRGB(255, 255, 255);
export const YELLOW = Color3.fromRGB(255, 225, 61);
export const GREEN = Color3.fromRGB(61, 220, 91);
export const RED = Color3.fromRGB(255, 75, 62);
export const TOY = {
	blue: Color3.fromRGB(75, 141, 255),
	purple: Color3.fromRGB(177, 92, 255),
	violet: Color3.fromRGB(138, 77, 255),
	orange: Color3.fromRGB(255, 154, 46),
	green: Color3.fromRGB(53, 208, 90),
	red: Color3.fromRGB(255, 91, 74),
	grey: Color3.fromRGB(125, 136, 160),
	cream: Color3.fromRGB(255, 243, 210),
};

const ICONS = {
	general: "107825757354617",
	bag: "70678762343877",
	gate: "77755057099062",
	gateOpen: "111385175569964",
	coin: "88390625012831",
	tally: "95853581414821",
	turban: "134925230292495",
	star: "90174924467881",
	storm: "115259442070546",
	sword: "128754110677789",
	flame: "74114909899772",
	potion: "138597464716301",
	medium: "138597464716301",
	advanced: "138597464716301",
	scroll: "130913680662326",
	speedPotion: "74390639533848",
	swift: "74390639533848",
	guard: "86526141452965",
};
// Loaded up front: the revenge tally and the capture hints must not pop in blank the first time.
task.spawn(() => {
	const images = new Array<string>();
	for (const [, id] of pairs(ICONS)) images.push("rbxassetid://" + id);
	pcall(() => game.GetService("ContentProvider").PreloadAsync(images));
});
export type HudIcon = keyof typeof ICONS | ItemId;

export function hudIcon(parent: Instance, icon: HudIcon, size: number, pos: UDim2, anchor = Vector2.zero): ImageLabel {
	const image = new Instance("ImageLabel");
	image.Name = "Icon";
	image.BackgroundTransparency = 1;
	image.AnchorPoint = anchor;
	image.Position = pos;
	image.Size = UDim2.fromOffset(size, size);
	image.ScaleType = Enum.ScaleType.Fit;
	setIcon(image, icon);
	image.Parent = parent;
	return image;
}
export function setIcon(image: ImageLabel, icon: HudIcon): void {
	image.Image = "rbxassetid://" + ICONS[icon];
}

/** A line of text that needs no board behind it. The size is in pixels and does not shrink with the box. */
export function outlined(parent: Instance, value: string, textSize: number, size: UDim2, pos: UDim2, color = WHITE): TextLabel {
	const label = new Instance("TextLabel");
	label.BackgroundTransparency = 1;
	label.Active = false;
	label.Size = size;
	label.Position = pos;
	label.Font = Enum.Font.GothamBlack;
	label.TextSize = textSize;
	label.TextColor3 = color;
	label.TextStrokeTransparency = 1;
	label.Text = value;
	const line = new Instance("UIStroke");
	line.Color = OUTLINE;
	line.Thickness = textSize >= 20 ? 2.5 : 2;
	line.LineJoinMode = Enum.LineJoinMode.Round;
	line.Parent = label;
	label.Parent = parent;
	return label;
}

/** Rounds a box, outlines it and darkens its bottom edge, so it reads as a thick button. Returns the outline. */
export function toy(box: GuiObject, color: Color3, radius: UDim, thickness = 3): UIStroke {
	box.BackgroundColor3 = color;
	box.BackgroundTransparency = 0;
	box.BorderSizePixel = 0;
	const corner = box.FindFirstChildOfClass("UICorner") ?? new Instance("UICorner", box);
	corner.CornerRadius = radius;
	const line = new Instance("UIStroke");
	line.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
	line.Color = OUTLINE;
	line.Thickness = thickness;
	line.Parent = box;
	const depth = new Instance("UIGradient");
	depth.Rotation = 90;
	const low = Color3.fromRGB(160, 145, 175);
	depth.Color = new ColorSequence([
		new ColorSequenceKeypoint(0, WHITE), new ColorSequenceKeypoint(0.85, WHITE),
		new ColorSequenceKeypoint(0.87, low), new ColorSequenceKeypoint(1, low),
	]);
	depth.Parent = box;
	return line;
}

/** A thin outlined bar. Size the returned fill by X scale. */
export function slimBar(parent: Instance, name: string, height: number, color: Color3): { rail: Frame; fill: Frame } {
	const rail = new Instance("Frame");
	rail.Name = name;
	rail.BackgroundColor3 = Color3.fromRGB(91, 42, 60);
	rail.BorderSizePixel = 0;
	rail.Size = new UDim2(1, 0, 0, height);
	new Instance("UICorner", rail).CornerRadius = new UDim(0.5, 0);
	const line = new Instance("UIStroke", rail);
	line.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
	line.Color = OUTLINE;
	line.Thickness = 2.5;
	const fill = new Instance("Frame");
	fill.Name = "Fill";
	fill.BackgroundColor3 = color;
	fill.BorderSizePixel = 0;
	fill.Size = UDim2.fromScale(1, 1);
	new Instance("UICorner", fill).CornerRadius = new UDim(0.5, 0);
	const shine = new Instance("UIGradient", fill);
	shine.Rotation = 90;
	shine.Color = new ColorSequence(WHITE, Color3.fromRGB(190, 190, 205));
	fill.Parent = rail;
	rail.Parent = parent;
	return { rail, fill };
}

/** 12345 -> 12,345 */
export function commas(value: number): string {
	let digits = tostring(math.floor(value));
	let out = "";
	while (digits.size() > 3) {
		out = "," + digits.sub(-3) + out;
		digits = digits.sub(1, -4);
	}
	return digits + out;
}
