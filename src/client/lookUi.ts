// Lord camp "外觀" page: slot buttons on the left (the armour and weapon rows first, then the five effect slots, each showing what is
// worn there), the options of the chosen row on the right, and an "自動穿最新" switch on top. An armour row lists "不穿", the gear pieces
// this player owns for that slot, then the old cosmetic parts (locked ones grey with their unlock level). The weapon row lists
// "原本武器" and the owned weapon skins, with a hint about the camp weapon kind. In the middle a live 3D preview of the lord shows
// through a window in the background picture. Rebuilt from the profile on every call. The camp owns the screen and sends the
// commands through the callbacks. Built in its own file to keep storyUi.ts under the Luau local limit.
import type { Profile } from "shared/profileTypes";
import { COSMETICS, cosmeticsOf, resolveLook, SLOTS, SLOT_NAME, type Slot } from "shared/cosmetics";
import { GEAR, gearById, parseGearPieceSlot, TIER_INFO, type GearDef, type GearPieceSlot, type GearPieces } from "shared/equipment";
import { attackFor, effectiveWeapon } from "shared/loadout";
import type { LordWeapon } from "shared/net";
import { isCreator } from "shared/creator";
import { rankByTier, rankFor } from "shared/rank";
import { ART4, PART_ICON } from "./artIds";
import { artButton, picture } from "./artUi";
import { BLACK, frame, GOLD, text, WHITE } from "./ui";
import { gearHasPiece } from "./gearWear";
import { createPreviewStage, type PreviewStage } from "./previewStage";

const Players = game.GetService("Players");
const UserInputService = game.GetService("UserInputService");

/** Same header height and gap as storyUi (the camp header row). */
const HEADER_H = 64;
const HEADER_PAD = 10;
const LOCKED_BG = Color3.fromRGB(60, 60, 66);
const LOCKED_TEXT = Color3.fromRGB(150, 150, 156);
const NONE_SWATCH = Color3.fromRGB(110, 110, 120);
/** Colour block shown in place of an icon (no part icons yet). */
const SLOT_COLOUR: Record<Slot, Color3> = {
	helmet: Color3.fromRGB(150, 150, 160),
	shoulder: Color3.fromRGB(120, 90, 60),
	chest: Color3.fromRGB(90, 110, 150),
	cape: Color3.fromRGB(150, 40, 40),
	back: Color3.fromRGB(200, 160, 60),
	beast: Color3.fromRGB(60, 140, 90),
	trail: Color3.fromRGB(170, 130, 80),
	orbit: Color3.fromRGB(120, 170, 220),
	entrance: Color3.fromRGB(230, 120, 40),
	goal: Color3.fromRGB(210, 180, 60),
};
/** Slots whose effects come in R3b-3; their parts are saved but do not show yet. */
const EFFECT_SLOTS: Slot[] = ["beast", "trail", "orbit", "entrance", "goal"];
/** Camp weapon kind names for the hint under the weapon skins. */
const KIND_NAME: Record<LordWeapon, string> = { sword: "劍類", spear: "槍類", fan: "扇類" };
/** Left column: 11 rows (the armour and weapon rows, then the five effect slots); pitch and height are fractions of the body. */
const ROW_PITCH = 0.088;
const ROW_H = 0.08;
/** Right column: two options per row in a ScrollingFrame; the scroller's own height is the visible area. */
const OPTION_X = 0.58;
const OPTION_W = 0.4;
const OPTION_PITCH = 0.32;
const OPTION_H = 0.3;
/** Preview window: the 3D lord shows through x WINDOW_X .. WINDOW_X + WINDOW_W, and stands at LORD_SCREEN_X of the screen. */
const WINDOW_X = 0.28;
const WINDOW_W = 0.28;
const LORD_SCREEN_X = 0.42;

/** What the right column lists: one of the slots (armour or effect), or the weapon row. */
export type LookSlot = Slot | "weapon";

/** Left-column rows, top to bottom: the five armour slots and the weapon row, then the effect slots. */
const ROWS: LookSlot[] = ["helmet", "shoulder", "chest", "cape", "back", "weapon", "beast", "trail", "orbit", "entrance", "goal"];

export interface LookActions {
	onSelect: (slot: LookSlot) => void;
	onPick: (slot: Slot, id: string) => void;
	/** Wears the gear item with this id on one gear piece slot (shared/equipment.ts); "none" takes that piece off (the weapon: 原本武器). */
	onGearPiece: (slot: GearPieceSlot, id: string) => void;
	onAuto: () => void;
	onBack: () => void;
}

/** One cell of the right column: its name, swatch colour (or icon), whether it is worn, and what a tap sends. */
interface Option {
	name: string;
	colour: Color3;
	icon?: string;
	worn: boolean;
	/** Unlock tier of a cosmetic part (0 = open); a locked option is grey and does not tap. */
	unlockTier: number;
	onTap: () => void;
}

/** The one live preview of the lord (exists while the page is visible) and the profile it was last drawn from. */
let stage: PreviewStage | undefined;
let lastProfile: Profile | undefined;
/** Drag inside the preview window: the pointer that started it and its last x. */
let dragPointer: InputObject | undefined;
let dragLastX = 0;

/** A label that fills a box and wraps (names, unlock notes). */
function wrapped(parent: Instance, content: string, size: UDim2, pos: UDim2): TextLabel {
	const t = text(parent, content, size, pos);
	t.TextWrapped = true;
	return t;
}

/** Part icon: a square in the upper half of the cell. A locked part's icon is dimmed to grey. */
function partIcon(parent: Instance, icon: string, locked: boolean): void {
	const img = picture(parent, icon, UDim2.fromScale(0.5, 0.5), UDim2.fromScale(0.5, 0.03));
	img.AnchorPoint = new Vector2(0.5, 0);
	const ratio = new Instance("UIAspectRatioConstraint");
	ratio.AspectRatio = 1;
	ratio.DominantAxis = Enum.DominantAxis.Height;
	ratio.Parent = img;
	if (locked) img.ImageColor3 = Color3.fromRGB(90, 90, 90);
}

/** Gold outline on a cell (the part worn in its slot). */
function wornStroke(parent: Instance, thickness: number): void {
	const stroke = new Instance("UIStroke");
	stroke.Color = GOLD;
	stroke.Thickness = thickness;
	stroke.Parent = parent;
}

/** Top of left-column row `row` (0 = the first row) as a fraction of the body. */
function rowY(row: number): number {
	return 0.01 + row * ROW_PITCH;
}

/** Top-left corner of option `i` inside the right-column scroller (two columns). */
function optionPos(i: number): UDim2 {
	return UDim2.fromScale(0.01 + (i % 2) * 0.5, 0.01 + math.floor(i / 2) * OPTION_PITCH);
}

/** The scrolling option list on the right; `count` options, two per row. */
function optionScroller(parent: Frame, top: number, height: number, count: number): ScrollingFrame {
	const scroller = new Instance("ScrollingFrame");
	scroller.Position = UDim2.fromScale(OPTION_X, top);
	scroller.Size = UDim2.fromScale(OPTION_W, height);
	scroller.BackgroundTransparency = 1;
	scroller.BorderSizePixel = 0;
	scroller.ScrollBarThickness = 8;
	scroller.ScrollingDirection = Enum.ScrollingDirection.Y;
	scroller.CanvasSize = UDim2.fromScale(0, math.ceil(count / 2) * OPTION_PITCH);
	scroller.Parent = parent;
	return scroller;
}

/** The gear piece worn in this left-column slot, or undefined (the weapon row and the effect slots have no gear piece here). */
function gearPieceIn(pieces: GearPieces | undefined, slot: Slot | "weapon"): string | undefined {
	const piece = parseGearPieceSlot(slot);
	return piece !== undefined ? pieces?.[piece] : undefined;
}

/** The camp weapon kind the lord fights with; a gear weapon shows in the preview only for this kind (see render.ts). */
function campWeaponKind(p: Profile): LordWeapon | undefined {
	const cls = p.lordClass;
	return cls === undefined ? undefined : attackFor(effectiveWeapon(cls, p.loadout.weapon), cls);
}

/** Gear this player may wear on one gear piece slot: owned (the creator owns everything) and built with a piece for that slot. */
function gearFor(p: Profile, slot: GearPieceSlot): GearDef[] {
	const creator = isCreator(Players.LocalPlayer);
	return GEAR.filter((gear) => (creator || p.gear.owned.includes(gear.id)) && gearHasPiece(gear.id, slot));
}

/** Pushes the profile's look and worn gear into the live preview. Does nothing while the page is hidden. */
function syncStage(): void {
	const p = lastProfile;
	if (stage === undefined || p === undefined || p.lordClass === undefined) return;
	stage.setLook(resolveLook(p), p.lordClass);
	stage.setGearPieces(p.gear.pieces, campWeaponKind(p));
}

function openStage(): void {
	if (stage !== undefined) return;
	stage = createPreviewStage();
	stage.setScreenOffset(LORD_SCREEN_X);
	syncStage();
}

function closeStage(): void {
	dragPointer = undefined;
	stage?.destroy();
	stage = undefined;
}

function startWindowDrag(input: InputObject): void {
	if (dragPointer !== undefined) return;
	if (input.UserInputType !== Enum.UserInputType.MouseButton1 && input.UserInputType !== Enum.UserInputType.Touch) return;
	dragPointer = input;
	dragLastX = input.Position.X;
}

/**
 * Keeps the live preview in step with the look page: created when the page becomes visible, destroyed when it is hidden by any
 * path (back button, another screen, hideMenus, match start). Call once, with the look page frame.
 */
export function watchLookPreview(page: Frame): void {
	UserInputService.InputChanged.Connect((input) => {
		const pointer = dragPointer;
		if (pointer === undefined || stage === undefined) return;
		if (input === pointer || (pointer.UserInputType === Enum.UserInputType.MouseButton1 && input.UserInputType === Enum.UserInputType.MouseMovement)) {
			stage.rotate(input.Position.X - dragLastX);
			dragLastX = input.Position.X;
		}
	});
	UserInputService.InputEnded.Connect((input) => {
		if (input === dragPointer) dragPointer = undefined;
	});
	UserInputService.WindowFocusReleased.Connect(() => {
		dragPointer = undefined;
	});
	page.GetPropertyChangedSignal("Visible").Connect(() => {
		if (page.Visible) openStage();
		else closeStage();
	});
	if (page.Visible) openStage();
}

/** Draws one option into the scroller at index i: an icon or a colour swatch with the name; a locked cell is grey with its unlock level. */
function drawOption(scroller: ScrollingFrame, i: number, o: Option, tier: number): void {
	const pos = optionPos(i);
	const size = UDim2.fromScale(0.48, OPTION_H);
	if (o.unlockTier <= tier) {
		const cell = artButton(scroller, "blue", size, pos);
		if (o.icon !== undefined) {
			partIcon(cell, o.icon, false);
			wrapped(cell, o.name, UDim2.fromScale(0.9, 0.36), UDim2.fromScale(0.05, 0.56)).TextColor3 = WHITE;
		} else {
			const swatch = frame(cell, UDim2.fromScale(0.22, 0.6), UDim2.fromScale(0.05, 0.2), o.colour, 0);
			swatch.ZIndex = cell.ZIndex + 1;
			wrapped(cell, o.name, UDim2.fromScale(0.66, 0.8), UDim2.fromScale(0.3, 0.1)).TextColor3 = WHITE;
		}
		if (o.worn) wornStroke(cell, 4);
		cell.Activated.Connect(() => o.onTap());
	} else {
		const cell = frame(scroller, size, pos, LOCKED_BG, 0.1);
		const note = `${o.name}（Lv.${rankByTier(o.unlockTier).minLevel}）解鎖`;
		if (o.icon !== undefined) {
			partIcon(cell, o.icon, true);
			wrapped(cell, note, UDim2.fromScale(0.9, 0.36), UDim2.fromScale(0.05, 0.56)).TextColor3 = LOCKED_TEXT;
		} else {
			const swatch = frame(cell, UDim2.fromScale(0.22, 0.6), UDim2.fromScale(0.05, 0.2), LOCKED_BG, 0);
			swatch.ZIndex = cell.ZIndex + 1;
			wrapped(cell, note, UDim2.fromScale(0.66, 0.8), UDim2.fromScale(0.3, 0.1)).TextColor3 = LOCKED_TEXT;
		}
	}
}

/** Right column for an armour or effect row: "不穿", the owned gear pieces for the slot, then the cosmetic parts of the slot. */
function slotOptions(body: Frame, p: Profile, tier: number, selected: Slot, wornNow: string | undefined, pieces: GearPieces | undefined, actions: LookActions): void {
	const piece = parseGearPieceSlot(selected);
	const pieceWorn = gearPieceIn(pieces, selected);
	const options: Option[] = [{
		name: "不穿",
		colour: NONE_SWATCH,
		worn: pieceWorn === undefined && (wornNow === undefined || wornNow === "none"),
		unlockTier: 0,
		onTap: () => actions.onPick(selected, "none"),
	}];
	if (piece !== undefined) {
		for (const gear of gearFor(p, piece)) {
			options.push({
				name: gear.name,
				colour: TIER_INFO[gear.tier].color,
				worn: pieceWorn === gear.id,
				unlockTier: 0,
				onTap: () => actions.onGearPiece(piece, gear.id),
			});
		}
	}
	for (const d of COSMETICS) {
		if (d.slot !== selected) continue;
		options.push({
			name: d.name,
			colour: SLOT_COLOUR[selected],
			icon: PART_ICON[d.id],
			worn: pieceWorn === undefined && wornNow === d.id,
			unlockTier: d.unlockTier,
			onTap: () => actions.onPick(selected, d.id),
		});
	}
	const scroller = optionScroller(body, 0.01, 0.9, options.size());
	options.forEach((o, i) => drawOption(scroller, i, o, tier));
	if (EFFECT_SLOTS.includes(selected)) {
		wrapped(body, "特效部件（R3b-3 上線後才會在場上看到）", UDim2.fromScale(OPTION_W, 0.07), UDim2.fromScale(OPTION_X, 0.92));
	}
}

/** Right column for the weapon row: "原本武器", then the owned weapon skins; a hint says whether the camp weapon kind matches the worn skin. */
function weaponOptions(body: Frame, p: Profile, tier: number, pieces: GearPieces | undefined, actions: LookActions): void {
	const wornId = pieces?.weapon;
	const options: Option[] = [{
		name: "原本武器",
		colour: NONE_SWATCH,
		worn: wornId === undefined,
		unlockTier: 0,
		onTap: () => actions.onGearPiece("weapon", "none"),
	}];
	for (const gear of gearFor(p, "weapon")) {
		options.push({
			name: gear.name,
			colour: TIER_INFO[gear.tier].color,
			worn: wornId === gear.id,
			unlockTier: 0,
			onTap: () => actions.onGearPiece("weapon", gear.id),
		});
	}
	const scroller = optionScroller(body, 0.01, 0.78, options.size());
	options.forEach((o, i) => drawOption(scroller, i, o, tier));
	const skin = wornId !== undefined ? gearById(wornId) : undefined;
	const kind = campWeaponKind(p);
	const mismatch = skin !== undefined && kind !== undefined && skin.weapon !== kind;
	const hint = skin !== undefined && mismatch ? `目前營帳武器不是${KIND_NAME[skin.weapon]}，比賽中不會顯示這個外觀` : "只換樣子，能力值照營帳武器";
	wrapped(body, hint, UDim2.fromScale(OPTION_W, 0.1), UDim2.fromScale(OPTION_X, 0.86)).TextColor3 = mismatch ? GOLD : WHITE;
}

/**
 * Draws the appearance page into `page` (a full-screen frame). top = px top of the header row (below the Roblox top bar);
 * selected = the row whose options are listed on the right (an armour or effect slot, or the weapon row).
 */
export function renderLookPage(page: Frame, p: Profile, selected: LookSlot, top: number, actions: LookActions): void {
	lastProfile = p;
	page.ClearAllChildren();
	// The page itself is see-through, and the picture fades out over the preview window so the 3D lord shows there.
	page.BackgroundTransparency = 1;
	const bg = picture(page, ART4.camp_bg, UDim2.fromScale(1, 1), UDim2.fromScale(0, 0), Enum.ScaleType.Crop);
	const fade = new Instance("UIGradient");
	fade.Transparency = new NumberSequence([
		new NumberSequenceKeypoint(0, 0),
		new NumberSequenceKeypoint(WINDOW_X - 0.001, 0),
		new NumberSequenceKeypoint(WINDOW_X + 0.001, 1),
		new NumberSequenceKeypoint(WINDOW_X + WINDOW_W - 0.001, 1),
		new NumberSequenceKeypoint(WINDOW_X + WINDOW_W + 0.001, 0),
		new NumberSequenceKeypoint(1, 0),
	]);
	fade.Parent = bg;
	const tier = rankFor(p.lordLevel).tier;
	const look = resolveLook(p);
	const cos = cosmeticsOf(p);
	const bodyTop = top + HEADER_H + HEADER_PAD;
	const pieces = p.gear.pieces;

	// Header: back to the camp, title, and the auto switch (shows "開" when nothing is picked by hand; a tap clears the picks).
	const back = artButton(page, "blue", new UDim2(0.16, 0, 0, HEADER_H), new UDim2(0.02, 0, 0, top));
	text(back, "返回營帳", UDim2.fromScale(0.8, 0.5), UDim2.fromScale(0.1, 0.25));
	back.Activated.Connect(() => actions.onBack());
	text(page, "主公外觀", new UDim2(0.2, 0, 0, HEADER_H), new UDim2(0.22, 0, 0, top));
	let manual = 0;
	for (const slot of SLOTS) {
		if (cos.picks[slot] !== undefined) manual++;
	}
	const auto = artButton(page, "gold", new UDim2(0.36, 0, 0, HEADER_H), new UDim2(0.6, 0, 0, top));
	text(auto, manual === 0 ? "自動穿最新：開" : `自動穿最新（${manual} 格手選）`, UDim2.fromScale(0.9, 0.5), UDim2.fromScale(0.05, 0.25));
	auto.Activated.Connect(() => actions.onAuto());

	// Body: everything below the header, so its fractions start under it.
	const body = frame(page, new UDim2(1, 0, 1, -bodyTop), new UDim2(0, 0, 0, bodyTop), BLACK, 1);

	// Preview window: no fill, a gold edge; a drag inside it turns the lord.
	const previewWindow = frame(body, UDim2.fromScale(WINDOW_W, 0.98), UDim2.fromScale(WINDOW_X, 0.01), BLACK, 1);
	previewWindow.Name = "LordPreviewWindow";
	previewWindow.Active = true;
	previewWindow.InputBegan.Connect((input) => startWindowDrag(input));
	wornStroke(previewWindow, 2);

	// Left: the armour and weapon rows, then the effect slots. Each row shows what is worn there: a gear piece in its tier colour,
	// else the old cosmetic part, else 不穿. The weapon row shows the worn weapon skin, else 原本武器.
	ROWS.forEach((slot, i) => {
		const cell = artButton(body, "blue", UDim2.fromScale(0.3, ROW_H), UDim2.fromScale(0.02, rowY(i)));
		let label = "武器外觀";
		let value = "原本武器";
		let colour: Color3 | undefined;
		if (slot === "weapon") {
			const skin = pieces?.weapon !== undefined ? gearById(pieces.weapon) : undefined;
			if (skin !== undefined) {
				value = skin.name;
				colour = TIER_INFO[skin.tier].color;
			}
		} else {
			label = SLOT_NAME[slot];
			const pieceId = gearPieceIn(pieces, slot);
			const gear = pieceId !== undefined ? gearById(pieceId) : undefined;
			const worn = look[slot];
			const def = worn === undefined || worn === "none" ? undefined : COSMETICS.find((d) => d.id === worn);
			if (pieceId !== undefined) {
				value = gear !== undefined ? gear.name : pieceId;
				colour = gear !== undefined ? TIER_INFO[gear.tier].color : undefined;
			} else {
				value = def !== undefined ? def.name : "不穿";
			}
		}
		text(cell, label, UDim2.fromScale(0.3, 0.8), UDim2.fromScale(0.03, 0.1)).TextColor3 = GOLD;
		const valueLabel = wrapped(cell, value, UDim2.fromScale(0.62, 0.8), UDim2.fromScale(0.35, 0.1));
		if (colour !== undefined) valueLabel.TextColor3 = colour;
		if (slot === selected) wornStroke(cell, 3);
		cell.Activated.Connect(() => actions.onSelect(slot));
	});

	// Right: the options of the selected row.
	if (selected === "weapon") {
		weaponOptions(body, p, tier, pieces, actions);
	} else {
		slotOptions(body, p, tier, selected, look[selected], pieces, actions);
	}
	syncStage();
}
