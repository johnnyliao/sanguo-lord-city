import { play as cue } from "./sfx";
// Shared UI helpers (colours, frame / text / button builders). Extracted from the football HUD.
export const WHITE = Color3.fromRGB(255, 255, 255);
export const BLACK = Color3.fromRGB(0, 0, 0);
export const GOLD = Color3.fromRGB(255, 217, 138);
export const GREY = Color3.fromRGB(90, 90, 90);

export function frame(parent: Instance, size: UDim2, pos: UDim2, color: Color3, transparency: number): Frame {
	const f = new Instance("Frame");
	f.Size = size;
	f.Position = pos;
	f.BackgroundColor3 = color;
	f.BackgroundTransparency = transparency;
	f.BorderSizePixel = 0;
	f.Parent = parent;
	return f;
}

/** Scaled text label: the box size controls the font size. */
export function text(parent: Instance, content: string, size: UDim2, pos: UDim2, anchor?: Vector2): TextLabel {
	const t = new Instance("TextLabel");
	t.BackgroundTransparency = 1;
	t.Size = size;
	t.Position = pos;
	if (anchor !== undefined) t.AnchorPoint = anchor;
	t.Font = Enum.Font.GothamBold;
	t.Text = content;
	t.TextColor3 = WHITE;
	t.TextScaled = true;
	t.TextStrokeTransparency = 0.2;
	t.TextStrokeColor3 = BLACK;
	t.Parent = parent;
	return t;
}

export function button(parent: Instance, content: string, size: UDim2, pos: UDim2, color: Color3): TextButton {
	const b = new Instance("TextButton");
	b.Size = size;
	b.Position = pos;
	b.BackgroundColor3 = color;
	b.BackgroundTransparency = 0.15;
	b.BorderSizePixel = 0;
	b.Text = content;
	b.Font = Enum.Font.GothamBold;
	b.TextColor3 = WHITE;
	b.TextScaled = true;
	const corner = new Instance("UICorner");
	corner.CornerRadius = new UDim(0.12, 0);
	corner.Parent = b;
	b.Parent = parent;
	b.Activated.Connect(() => cue("click"));
	return b;
}
