// Client: a one-line look for every ProximityPrompt in Workspace that still has the default style, e.g. 「[E] 傳送」,
// placed beside its target at chest height. Prompts already Custom (captureShow) keep their own UI and are not touched.
// The box of the pill is listed in promptBoxes.ts so labelPriority keeps names clear of it.
import { OUTLINE, WHITE, YELLOW } from "./hudArt";
import { shownGuideCard } from "./hudLayout";
import { promptBoxes } from "./promptBoxes";
import { STEAL_PROMPT } from "shared/stealRules";

const Players = game.GetService("Players");
const ProximityPromptService = game.GetService("ProximityPromptService");
const GuiService = game.GetService("GuiService");
const RunService = game.GetService("RunService");
const UserInputService = game.GetService("UserInputService");
const Workspace = game.GetService("Workspace");

const player = Players.LocalPlayer;
// One screen layer in viewport pixels, under the menus. place() moves every pill each frame.
const layer = new Instance("ScreenGui");
layer.Name = "PromptUi";
layer.ResetOnSpawn = false;
layer.IgnoreGuiInset = true;
layer.DisplayOrder = 1;
layer.ZIndexBehavior = Enum.ZIndexBehavior.Sibling;
layer.Parent = player.WaitForChild("PlayerGui");

/** Desktop pill height in pixels (Roblox default is 72). */
const PILL_HEIGHT = 36;
const KEY_HEIGHT = 24;
const TEXT_SIZE = 16;
const OBJECT_SIZE = 15;
/** Label text on touch devices is larger by this. */
const TOUCH_TEXT = 1.25;
/** Touch tap area. It is larger than the visible pill. */
const TAP_WIDTH = 88;
const TAP_HEIGHT = 48;
/** Keep the pill this far from the screen edge before it switches to the left side. */
const EDGE = 8;
/** Name prefix and mode checks run this often. */
const NAME_EVERY = 0.2;
/** A slid touch may leave the tap area by this many pixels before the hold ends. Covers the top bar inset. */
const SLIDE_SLACK = 40;
/** Touch: room kept between a pill and the fight and jump buttons. */
const BUTTON_GAP = 6;
/** Touch: side of the bottom left corner kept for the walking stick. */
const STICK_AREA = 170;

interface Pill {
	/** Side of the target it was last placed on; kept while that side is free, so it does not flicker. */
	flipped?: boolean;
	prompt: ProximityPrompt;
	anchor: BasePart | Attachment;
	/** Distance from the target centre to the pill, and height above it, in studs. */
	side: number;
	lift: number;
	/** Zero-size frame at the side of the target. */
	gui: Frame;
	shell: Frame;
	tap: TextButton;
	cap: Frame;
	keyText: TextLabel;
	keyImage: ImageLabel;
	dot: Frame;
	action: TextLabel;
	object: TextLabel;
	track: Frame;
	fill: Frame;
	named: boolean;
	holdAt: number | undefined;
	pressed: boolean;
	conns: RBXScriptConnection[];
	drag: RBXScriptConnection[];
}

/** Every prompt this file took over (its style is now Custom). */
const owned = new Set<ProximityPrompt>();
/** The prompts on screen now. */
const shown = new Map<ProximityPrompt, Pill>();

function findAnchor(prompt: ProximityPrompt): BasePart | Attachment | undefined {
	const parent = prompt.Parent;
	if (parent === undefined) return undefined;
	if (parent.IsA("BasePart") || parent.IsA("Attachment")) return parent;
	if (parent.IsA("Model")) return parent.PrimaryPart ?? parent.FindFirstChildWhichIsA("BasePart", true);
	return undefined;
}

function worldAt(anchor: BasePart | Attachment): Vector3 {
	return anchor.IsA("Attachment") ? anchor.WorldPosition : anchor.Position;
}

function promptSpot(prompt: ProximityPrompt): Vector3 | undefined {
	const parent = prompt.Parent;
	if (parent === undefined) return undefined;
	if (parent.IsA("Attachment")) return parent.WorldPosition;
	if (parent.IsA("BasePart")) return parent.Position;
	if (parent.IsA("Model")) return parent.GetPivot().Position;
	return undefined;
}

/** Side offset and chest height from the size of the target. Characters come out near 2.4 studs out and 1 stud up. */
function sizing(prompt: ProximityPrompt, anchor: BasePart | Attachment): { side: number; lift: number } {
	let size = new Vector3(4, 4, 4);
	const parent = prompt.Parent;
	const part = anchor.IsA("Attachment") ? anchor.Parent : anchor;
	if (parent !== undefined && parent.IsA("Model")) size = parent.GetExtentsSize();
	else if (part !== undefined && part.IsA("BasePart")) size = part.Size;
	return {
		side: math.clamp(math.max(size.X, size.Z) / 2 + 1.4, 1.8, 6),
		lift: math.clamp(size.Y * 0.2, 0.6, 3),
	};
}

function textOf(parent: Instance, size: number, font: Enum.Font, color: Color3): TextLabel {
	const label = new Instance("TextLabel");
	label.BackgroundTransparency = 1;
	label.AutomaticSize = Enum.AutomaticSize.X;
	label.Size = new UDim2(0, 0, 1, 0);
	label.Font = font;
	label.TextSize = size;
	label.TextColor3 = color;
	label.TextStrokeColor3 = OUTLINE;
	label.TextStrokeTransparency = 0.4;
	label.TextXAlignment = Enum.TextXAlignment.Center;
	label.TextYAlignment = Enum.TextYAlignment.Center;
	label.Parent = parent;
	return label;
}

function fitCap(cap: Frame, keyText: TextLabel): void {
	const wide = keyText.Visible ? math.ceil(keyText.TextBounds.X) + 12 : 0;
	cap.Size = UDim2.fromOffset(math.max(KEY_HEIGHT, wide), KEY_HEIGHT);
}

function build(prompt: ProximityPrompt, anchor: BasePart | Attachment): Pill {
	const { side, lift } = sizing(prompt, anchor);
	const gui = new Instance("Frame");
	gui.Name = "Prompt";
	gui.BackgroundTransparency = 1;
	gui.Size = UDim2.fromOffset(0, 0);
	gui.Visible = false;
	gui.Parent = layer;

	const shell = new Instance("Frame");
	shell.Name = "Shell";
	shell.AutomaticSize = Enum.AutomaticSize.X;
	shell.Size = UDim2.fromOffset(0, PILL_HEIGHT);
	shell.BackgroundColor3 = OUTLINE;
	shell.BackgroundTransparency = 0.12;
	shell.BorderSizePixel = 0;
	new Instance("UICorner", shell).CornerRadius = new UDim(0, PILL_HEIGHT / 2);
	const edge = new Instance("UIStroke", shell);
	edge.Color = WHITE;
	edge.Thickness = 1.5;
	edge.Transparency = 0.3;
	const shellPad = new Instance("UIPadding", shell);
	shellPad.PaddingLeft = new UDim(0, 5);
	shellPad.PaddingRight = new UDim(0, 12);
	shell.Parent = gui;

	const row = new Instance("Frame");
	row.Name = "Row";
	row.BackgroundTransparency = 1;
	row.AutomaticSize = Enum.AutomaticSize.X;
	row.Size = new UDim2(0, 0, 1, 0);
	const list = new Instance("UIListLayout", row);
	list.FillDirection = Enum.FillDirection.Horizontal;
	list.VerticalAlignment = Enum.VerticalAlignment.Center;
	list.SortOrder = Enum.SortOrder.LayoutOrder;
	list.Padding = new UDim(0, 6);
	row.Parent = shell;

	// Key cap: a letter, a gamepad glyph, or a dot for touch.
	const cap = new Instance("Frame");
	cap.Name = "Key";
	cap.LayoutOrder = 1;
	cap.Size = UDim2.fromOffset(KEY_HEIGHT, KEY_HEIGHT);
	cap.BackgroundColor3 = YELLOW;
	cap.BorderSizePixel = 0;
	new Instance("UICorner", cap).CornerRadius = new UDim(0, 6);
	cap.Parent = row;
	const keyText = textOf(cap, 15, Enum.Font.GothamBlack, OUTLINE);
	keyText.TextStrokeTransparency = 1;
	// The letter fills the cap, so it is centred; the cap widens for a long key name.
	keyText.AutomaticSize = Enum.AutomaticSize.None;
	keyText.Size = UDim2.fromScale(1, 1);
	keyText.GetPropertyChangedSignal("TextBounds").Connect(() => fitCap(cap, keyText));
	keyText.GetPropertyChangedSignal("Visible").Connect(() => fitCap(cap, keyText));
	const keyImage = new Instance("ImageLabel");
	keyImage.BackgroundTransparency = 1;
	keyImage.AnchorPoint = new Vector2(0.5, 0.5);
	keyImage.Position = UDim2.fromScale(0.5, 0.5);
	keyImage.Size = UDim2.fromOffset(18, 18);
	keyImage.ScaleType = Enum.ScaleType.Fit;
	keyImage.Visible = false;
	keyImage.Parent = cap;
	const dot = new Instance("Frame");
	dot.AnchorPoint = new Vector2(0.5, 0.5);
	dot.Position = UDim2.fromScale(0.5, 0.5);
	dot.Size = UDim2.fromOffset(8, 8);
	dot.BackgroundColor3 = OUTLINE;
	dot.BorderSizePixel = 0;
	dot.Visible = false;
	new Instance("UICorner", dot).CornerRadius = new UDim(0.5, 0);
	dot.Parent = cap;

	const action = textOf(row, TEXT_SIZE, Enum.Font.GothamBold, WHITE);
	action.LayoutOrder = 2;
	const object = textOf(row, OBJECT_SIZE, Enum.Font.GothamBold, YELLOW);
	object.LayoutOrder = 3;
	object.Visible = false;

	// Thin hold bar along the bottom edge.
	const track = new Instance("Frame");
	track.Name = "Hold";
	track.AnchorPoint = new Vector2(0.5, 1);
	track.Position = new UDim2(0.5, 0, 1, -2);
	track.Size = new UDim2(1, -16, 0, 3);
	track.BackgroundColor3 = OUTLINE;
	track.BorderSizePixel = 0;
	track.Visible = false;
	track.Parent = shell;
	const fill = new Instance("Frame");
	fill.Name = "Fill";
	fill.Size = UDim2.fromScale(0, 1);
	fill.BackgroundColor3 = YELLOW;
	fill.BorderSizePixel = 0;
	fill.Parent = track;

	// Touch tap area, bigger than the pill. Sized and placed in place().
	const tap = new Instance("TextButton");
	tap.Name = "Tap";
	tap.Text = "";
	tap.AutoButtonColor = false;
	tap.BackgroundTransparency = 1;
	tap.BorderSizePixel = 0;
	tap.Size = UDim2.fromOffset(TAP_WIDTH, TAP_HEIGHT);
	tap.Parent = gui;

	return {
		prompt, anchor, side, lift, gui, shell, tap, cap, keyText, keyImage, dot, action, object, track, fill,
		named: false, holdAt: undefined, pressed: false, conns: [], drag: [],
	};
}

function paintKey(pill: Pill): void {
	const prompt = pill.prompt;
	const mode = UserInputService.PreferredInput;
	let image: string = "";
	if (mode === Enum.PreferredInput.Gamepad) image = UserInputService.GetImageForKeyCode(prompt.GamepadKeyCode);
	const touch = mode === Enum.PreferredInput.Touch;
	const glyph = image !== "";
	pill.dot.Visible = touch;
	pill.action.TextSize = touch ? math.round(TEXT_SIZE * TOUCH_TEXT) : TEXT_SIZE;
	pill.object.TextSize = touch ? math.round(OBJECT_SIZE * TOUCH_TEXT) : OBJECT_SIZE;
	pill.keyImage.Visible = glyph;
	if (glyph) pill.keyImage.Image = image;
	pill.keyText.Visible = !touch && !glyph;
	if (mode === Enum.PreferredInput.Gamepad) {
		pill.keyText.Text = prompt.GamepadKeyCode.Name;
	} else {
		const typed = UserInputService.GetStringForKeyCode(prompt.KeyboardKeyCode);
		pill.keyText.Text = typed !== "" ? typed : prompt.KeyboardKeyCode.Name;
	}
}

function refresh(pill: Pill): void {
	const prompt = pill.prompt;
	pill.action.Text = prompt.ActionText;
	pill.object.Visible = pill.named && prompt.ObjectText !== "";
	pill.object.Text = "｜" + prompt.ObjectText;
	pill.track.Visible = prompt.HoldDuration > 0;
	paintKey(pill);
}

function release(pill: Pill): void {
	if (!pill.pressed) return;
	pill.pressed = false;
	const drag = pill.drag;
	pill.drag = [];
	for (const c of drag) c.Disconnect();
	pill.prompt.InputHoldEnd();
}

function nearTap(pill: Pill, at: Vector3): boolean {
	const origin = pill.tap.AbsolutePosition;
	const size = pill.tap.AbsoluteSize;
	return at.X >= origin.X - SLIDE_SLACK && at.X <= origin.X + size.X + SLIDE_SLACK
		&& at.Y >= origin.Y - SLIDE_SLACK && at.Y <= origin.Y + size.Y + SLIDE_SLACK;
}

/** Only the finger that pressed counts: the other thumb may be on the walking stick. */
function press(pill: Pill, began: InputObject): void {
	if (pill.pressed) return;
	pill.pressed = true;
	pill.prompt.InputHoldBegin();
	pill.drag.push(UserInputService.InputChanged.Connect((input) => {
		const mine = began.UserInputType === Enum.UserInputType.Touch ? input === began : input.UserInputType === Enum.UserInputType.MouseMovement;
		if (!mine) return;
		if (!nearTap(pill, input.Position)) release(pill);
	}));
	pill.drag.push(UserInputService.InputEnded.Connect((input) => {
		if (input === began || (began.UserInputType === Enum.UserInputType.MouseButton1 && input.UserInputType === began.UserInputType)) release(pill);
	}));
}

function wire(pill: Pill): void {
	const prompt = pill.prompt;
	const conns = pill.conns;
	conns.push(prompt.GetPropertyChangedSignal("ActionText").Connect(() => refresh(pill)));
	conns.push(prompt.GetPropertyChangedSignal("ObjectText").Connect(() => refresh(pill)));
	conns.push(prompt.GetPropertyChangedSignal("KeyboardKeyCode").Connect(() => refresh(pill)));
	conns.push(prompt.GetPropertyChangedSignal("GamepadKeyCode").Connect(() => refresh(pill)));
	conns.push(prompt.GetPropertyChangedSignal("HoldDuration").Connect(() => refresh(pill)));
	// Another listener may disable the prompt in the same event: then nothing stays on screen.
	conns.push(prompt.GetPropertyChangedSignal("Enabled").Connect(() => {
		if (!prompt.Enabled) hide(prompt);
	}));
	conns.push(prompt.PromptButtonHoldBegan.Connect(() => {
		if (prompt.HoldDuration > 0) pill.holdAt = os.clock();
	}));
	conns.push(prompt.PromptButtonHoldEnded.Connect(() => {
		pill.holdAt = undefined;
		pill.fill.Size = UDim2.fromScale(0, 1);
	}));
	conns.push(pill.tap.InputBegan.Connect((input) => {
		const kind = input.UserInputType;
		if (kind === Enum.UserInputType.Touch || (kind === Enum.UserInputType.MouseButton1 && prompt.ClickablePrompt)) press(pill, input);
	}));
	conns.push(UserInputService.GetPropertyChangedSignal("PreferredInput").Connect(() => paintKey(pill)));
}

function show(prompt: ProximityPrompt): void {
	if (shown.has(prompt)) return;
	const anchor = findAnchor(prompt);
	if (anchor === undefined) return;
	const pill = build(prompt, anchor);
	shown.set(prompt, pill);
	wire(pill);
	refresh(pill);
	if (!prompt.Enabled) hide(prompt);
}

function hide(prompt: ProximityPrompt): void {
	const pill = shown.get(prompt);
	if (pill === undefined) return;
	shown.delete(prompt);
	promptBoxes.delete(prompt);
	release(pill);
	for (const c of pill.conns) c.Disconnect();
	pill.conns = [];
	pill.gui.Destroy();
}

function take(prompt: ProximityPrompt): void {
	if (prompt.Style !== Enum.ProximityPromptStyle.Default) return;
	prompt.Style = Enum.ProximityPromptStyle.Custom;
	// Streaming can bring the same prompt back with the server's default style: the Roblox look would show beside the pill.
	if (owned.has(prompt)) return;
	owned.add(prompt);
	prompt.GetPropertyChangedSignal("Style").Connect(() => take(prompt));
	prompt.Destroying.Connect(() => {
		hide(prompt);
		owned.delete(prompt);
	});
}

const WINDOWS = ["RosterOpen", "ArmoryOpen", "InventoryOpen", "StarterPackOpen", "DailyOpen", "RecruitCardOpen"];
/** A window of the game is open: the pills would sit on top of it. */
function windowOpen(): boolean {
	if (WINDOWS.some((key) => player.GetAttribute(key) === true)) return true;
	return player.FindFirstChild("PlayerGui")?.FindFirstChild("TeleportUi")?.FindFirstChild("TeleportPanel") !== undefined;
}

/** Another remembered, enabled prompt is within its own reach of the player. Then the object name is shown.
 * Generals, the altar and the teleport circle always say their name (from the middle of the circle the pill points at the
 * altar beside it). */
function crowded(prompt: ProximityPrompt): boolean {
	if (prompt.Name === STEAL_PROMPT || prompt.ObjectText === "傳送陣" || prompt.ObjectText === "異變祭壇") return true;
	const character = player.Character;
	if (character === undefined) return false;
	const at = character.GetPivot().Position;
	for (const other of owned) {
		if (other === prompt || !other.Enabled || !other.IsDescendantOf(Workspace)) continue;
		const spot = promptSpot(other);
		if (spot !== undefined && spot.sub(at).Magnitude <= other.MaxActivationDistance) return true;
	}
	return false;
}

/** Screen box of the own head and the name over it, which a pill must not cover. */
function ownHead(camera: Camera): { x0: number; x1: number; y0: number; y1: number } | undefined {
	const head = player.Character?.FindFirstChild("Head");
	if (head === undefined || !head.IsA("BasePart")) return undefined;
	const [top, seen] = camera.WorldToViewportPoint(head.Position.add(new Vector3(0, 2.4, 0)));
	const [bottom] = camera.WorldToViewportPoint(head.Position.sub(new Vector3(0, 0.8, 0)));
	if (!seen) return undefined;
	const reach = math.max(32, bottom.Y - top.Y); // the name is wider than the head
	return { x0: top.X - reach, x1: top.X + reach, y0: top.Y - 6, y1: bottom.Y + 6 };
}

interface Box {
	x0: number;
	x1: number;
	y0: number;
	y1: number;
}

/** Touch: the fight buttons, jump, the advisor card, the radar, the quick slots, the event line and the stick, in this layer's pixels. Refilled every frame. */
const controls: Box[] = [];
const boxes: Box[] = [];

function onScreen(item: GuiObject): boolean {
	let at: Instance | undefined = item;
	while (at !== undefined) {
		if (at.IsA("GuiObject") && !at.Visible) return false;
		if (at.IsA("ScreenGui") && !at.Enabled) return false;
		at = at.Parent;
	}
	return true;
}

function collectControls(): void {
	controls.clear();
	if (!UserInputService.TouchEnabled) return;
	const screens = player.FindFirstChild("PlayerGui");
	const hud = screens?.FindFirstChild("FieldCombatHud");
	const add = (item: Instance | undefined) => {
		if (item === undefined || !item.IsA("GuiObject") || !onScreen(item)) return;
		if (boxes.size() === controls.size()) boxes.push({ x0: 0, x1: 0, y0: 0, y1: 0 });
		const box = boxes[controls.size()];
		const at = item.AbsolutePosition.sub(layer.AbsolutePosition);
		box.x0 = at.X;
		box.y0 = at.Y;
		box.x1 = at.X + item.AbsoluteSize.X;
		box.y1 = at.Y + item.AbsoluteSize.Y;
		controls.push(box);
	};
	const status = hud?.FindFirstChild("Status");
	add(status?.FindFirstChild("Lord"));
	add(status?.FindFirstChild("Gold"));
	for (const item of screens?.FindFirstChild("CityMenu")?.GetChildren() ?? []) if (item.IsA("GuiButton")) add(item);
	add(hud?.FindFirstChild("AttackButton"));
	add(hud?.FindFirstChild("UltimateButton"));
	add(hud?.FindFirstChild("DodgeButton"));
	add(hud?.FindFirstChild("LockButton"));
	add(screens?.FindFirstChild("TouchGui")?.FindFirstChild("JumpButton", true));
	add(shownGuideCard(screens));
	const radar = screens?.FindFirstChild("RadarMinimap");
	add(radar?.FindFirstChild("Radar"));
	add(radar?.FindFirstChild("RadarPill"));
	add(screens?.FindFirstChild("InventoryGui")?.FindFirstChild("QuickSlots"));
	add(screens?.FindFirstChild("WorldEvents")?.FindFirstChild("Pill"));
	// The walking stick, the same corner the guide arrow keeps clear (worldGuide.ts).
	if (boxes.size() === controls.size()) boxes.push({ x0: 0, x1: 0, y0: 0, y1: 0 });
	const stick = boxes[controls.size()];
	stick.x0 = 0;
	stick.y0 = layer.AbsoluteSize.Y - STICK_AREA;
	stick.x1 = STICK_AREA;
	stick.y1 = layer.AbsoluteSize.Y;
	controls.push(stick);
	// Roblox's own buttons at the left of the top bar take the taps there.
	if (boxes.size() === controls.size()) boxes.push({ x0: 0, x1: 0, y0: 0, y1: 0 });
	const bar = boxes[controls.size()];
	const [inset] = GuiService.GetGuiInset();
	bar.x0 = 0;
	bar.y0 = 0;
	bar.x1 = GuiService.TopbarInset.Min.X;
	bar.y1 = inset.Y;
	controls.push(bar);
}

/** The pill and its tap area around this centre, with the gap, touches the box. */
function meets(box: Box, x: number, y: number, width: number): boolean {
	const w = math.max(TAP_WIDTH, width) / 2 + BUTTON_GAP;
	const h = TAP_HEIGHT / 2 + BUTTON_GAP;
	return x + w > box.x0 && x - w < box.x1 && y + h > box.y0 && y - h < box.y1;
}

/** Area the pill and its tap area, with the gap, take from the boxes at this centre. */
function overlap(list: Box[], x: number, y: number, width: number): number {
	const w = math.max(TAP_WIDTH, width) / 2 + BUTTON_GAP;
	const h = TAP_HEIGHT / 2 + BUTTON_GAP;
	let total = 0;
	for (const box of list) {
		total += math.max(0, math.min(x + w, box.x1) - math.max(x - w, box.x0)) * math.max(0, math.min(y + h, box.y1) - math.max(y - h, box.y0));
	}
	return total < 1 ? 0 : total;
}

/**
 * The nearest centre clear of the buttons, going up before going left. Unchanged when the pill already is.
 * With no free place, the one that lies over them least: the pill is never hidden.
 */
function clearOfControls(x: number, y: number, width: number, view: Vector2, own: Box | undefined): [number, number] {
	if (!controls.some((box) => meets(box, x, y, width))) return [x, y];
	const all = [...controls];
	// The own head stays clear too, unless the pill was over it already.
	if (own !== undefined && !meets(own, x, y, width)) all.push(own);
	const w = math.max(TAP_WIDTH, width) / 2 + BUTTON_GAP;
	const h = TAP_HEIGHT / 2 + BUTTON_GAP;
	const low = new Vector2(EDGE + width / 2, EDGE + TAP_HEIGHT / 2);
	const high = view.sub(low);
	const xs = [x, low.X, high.X];
	const ys = [y, low.Y, high.Y];
	for (const box of all) {
		xs.push(box.x0 - w, box.x1 + w);
		ys.push(box.y0 - h, box.y1 + h);
	}
	let bestX = x;
	let bestY = y;
	let best = math.huge;
	let least = math.huge;
	for (const px of xs) {
		if (px < low.X - 0.01 || px > high.X + 0.01) continue;
		for (const py of ys) {
			if (py < low.Y - 0.01 || py > high.Y + 0.01) continue;
			// Going left costs a little more than going up; right and down cost more still.
			const cost = (px < x ? (x - px) * 1.2 : (px - x) * 2) + (py < y ? y - py : (py - y) * 2);
			if (least === 0 && cost >= best) continue;
			const over = overlap(all, px, py, width);
			if (over > least || (over === least && cost >= best)) continue;
			least = over;
			best = cost;
			bestX = px;
			bestY = py;
		}
	}
	return [bestX, bestY];
}

/** Put the pill beside its target: to the right, or to the left when the right side has no room. */
function place(pill: Pill, camera: Camera): void {
	const world = worldAt(pill.anchor);
	const flat = camera.CFrame.RightVector.mul(new Vector3(1, 0, 1));
	const unit = flat.Magnitude > 0.01 ? flat.Unit : Vector3.xAxis;
	const width = pill.shell.AbsoluteSize.X;
	const half = PILL_HEIGHT / 2;
	const view = camera.ViewportSize;
	const beside = (sign: number) => camera.WorldToViewportPoint(world.add(unit.mul(sign * pill.side)).add(new Vector3(0, pill.lift, 0)));
	const own = ownHead(camera);
	const leftOf = (at: Vector3, side: boolean) => math.clamp(at.X + pill.prompt.UIOffset.X - (side ? width : 0), EDGE, math.max(EDGE, view.X - width - EDGE));
	const covers = (at: Vector3, side: boolean) => {
		if (own === undefined) return false;
		const x = leftOf(at, side);
		const middle = at.Y - pill.prompt.UIOffset.Y;
		return x < own.x1 && x + width > own.x0 && middle - half < own.y1 && middle + half > own.y0;
	};
	const [right] = beside(1);
	const [left0] = beside(-1);
	const noRoom = right.X + width > view.X - EDGE;
	const rightFree = !noRoom && !covers(right, false);
	const leftFree = left0.X - width > EDGE && !covers(left0, true);
	const flip = pill.flipped === true && leftFree ? true : rightFree ? false : leftFree ? true : noRoom;
	pill.flipped = flip;
	const [spot, inFront] = beside(flip ? -1 : 1);
	pill.gui.Visible = inFront && width > 0;
	if (!inFront) {
		promptBoxes.delete(pill.prompt);
		return;
	}
	const offset = pill.prompt.UIOffset;
	const left = leftOf(spot, flip);
	// Neither side is free: go below the own head.
	const wanted = own !== undefined && covers(spot, flip) ? own.y1 + half + 4 : spot.Y - offset.Y;
	const fitted = math.clamp(wanted, half + EDGE, math.max(half + EDGE, view.Y - half - EDGE));
	const [cx, y] = clearOfControls(left + width / 2, fitted, width, view, own);
	pill.gui.Position = UDim2.fromOffset(cx - width / 2, y);
	pill.shell.AnchorPoint = new Vector2(0, 0.5);
	const tapWidth = math.max(TAP_WIDTH, width);
	pill.tap.AnchorPoint = new Vector2(0.5, 0.5);
	pill.tap.Position = UDim2.fromOffset(width / 2, 0);
	pill.tap.Size = UDim2.fromOffset(tapWidth, TAP_HEIGHT);
	promptBoxes.set(pill.prompt, { x: cx, y, w: width / 2, h: half });
	if (pill.holdAt !== undefined && pill.prompt.HoldDuration > 0) {
		pill.fill.Size = UDim2.fromScale(math.clamp((os.clock() - pill.holdAt) / pill.prompt.HoldDuration, 0, 1), 1);
	}
}

// Take over the default-style prompts that exist now and any added later.
for (const d of Workspace.GetDescendants()) if (d.IsA("ProximityPrompt")) take(d);
Workspace.DescendantAdded.Connect((d) => {
	if (d.IsA("ProximityPrompt")) take(d);
});
Workspace.DescendantRemoving.Connect((d) => {
	if (d.IsA("ProximityPrompt")) hide(d);
});

ProximityPromptService.PromptShown.Connect((prompt) => {
	take(prompt);
	if (owned.has(prompt)) show(prompt);
});
ProximityPromptService.PromptHidden.Connect((prompt) => hide(prompt));

RunService.RenderStepped.Connect(() => {
	const camera = Workspace.CurrentCamera;
	if (camera === undefined) return;
	const covered = windowOpen();
	collectControls();
	shown.forEach((pill, prompt) => {
		if (!covered) return place(pill, camera);
		pill.gui.Visible = false;
		promptBoxes.delete(prompt);
	});
});

task.spawn(() => {
	while (true) {
		task.wait(NAME_EVERY);
		shown.forEach((pill, prompt) => {
			const named = crowded(prompt);
			if (named === pill.named) return;
			pill.named = named;
			refresh(pill);
		});
	}
});
