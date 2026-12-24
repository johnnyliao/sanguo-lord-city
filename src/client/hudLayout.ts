// Shared HUD geometry. Every rectangle is measured in the safe ScreenGui area (below the Roblox top bar).
// Top left: the lord. Below the lord: the three entries, one under the other. Top right: coins, then one
// world event, then revenge. The middle stays free for the lord, the generals and the city.
import { controlSizes } from "./mobileControls";

export const EDGE = 10;
/** First x the guide card may use on phones: clear of the entries and the thumb stick. */
export const LEFT_COLUMN = 172;
export const NARROW = 780;
export const GUIDE_HEIGHT = 112;
export const TOP = 4;
// The battle HUD and the world events report where they end; the notice line moves out of their way.
const bottoms = { target: 0, events: 0, revenge: 0, siege: 0 };
const moved = new Instance("BindableEvent");
export function reportBottom(key: "target" | "events" | "revenge" | "siege", y: number): void {
	if (bottoms[key] === y) return;
	bottoms[key] = y;
	moved.Fire();
}
const PORTRAIT = 560;
const GUIDE_CLEAR = 176;

export function isPortrait(size: Vector2): boolean {
	return size.X < PORTRAIT;
}
/** Phones get the smaller set. */
export function isCompact(size: Vector2): boolean {
	return size.Y < 440 || size.X < 800;
}
export function lordSize(size: Vector2): { face: number; bar: number; width: number } {
	const face = isCompact(size) ? 46 : 54;
	const bar = isCompact(size) ? 122 : 156;
	return { face, bar, width: face + bar - 4 };
}
export function entryRect(size: Vector2, slot: number): { x: number; y: number; side: number } {
	const compact = isCompact(size);
	const side = compact ? 52 : 60;
	const y = TOP + lordSize(size).face + (compact ? 10 : 18);
	return { x: EDGE, y: y + slot * (side + (compact ? 10 : 17)), side };
}
/** The daily gift, shown only while one is waiting: beside the entries, or under them on upright phones (the notice line is beside). */
export function giftRect(size: Vector2): { x: number; y: number; side: number } {
	if (isPortrait(size)) return entryRect(size, 3);
	const first = entryRect(size, 0);
	return { x: first.x + first.side + 14, y: first.y, side: first.side };
}
export const REVENGE_WIDTH = 50;
export const REVENGE_HEIGHT = 58;
/** Distance from the right edge. On phones held sideways the skill buttons reach up there, so it stays left of them. */
function revengeRight(size: Vector2): number {
	const { attack, margin } = controlSizes(size);
	return isCompact(size) && !isPortrait(size) ? margin + attack + 10 : EDGE;
}
/** Under the event line, or in its place when no event is announced. */
export function revengePlace(size: Vector2): { x: number; y: number } {
	return { x: size.X - revengeRight(size) - REVENGE_WIDTH, y: bottoms.events > 0 ? bottoms.events + 8 : eventsTop(size) };
}
export function walletWidth(size: Vector2): number {
	return isCompact(size) ? 150 : 180;
}
export const EVENT_HEIGHT = 44;
/** Under the coins. Upright phones have the target bar there, so the line moves down while it shows. */
export function eventsTop(size: Vector2): number {
	if (isPortrait(size) && middleBottom() > 0) return middleBottom() + 4;
	return TOP + (isCompact(size) ? 42 : 52);
}
/** The open list of events: left of the skill buttons on phones, else right under the event line. */
export function eventListPlace(size: Vector2): { right: number; y: number } {
	const { attack, margin } = controlSizes(size);
	const under = eventsTop(size) + EVENT_HEIGHT + 4;
	const sideways = isCompact(size) && !isPortrait(size);
	// Revenge sits right under the event line: the list opens below it, or left of it on phones held sideways.
	const below = sideways ? under : math.max(under, bottoms.revenge + 4);
	if (!isCompact(size)) return { right: EDGE, y: below };
	// With a target up, the notice line runs across here first.
	const notice = middleBottom() > 0 ? noticePlace(size, true, false) : undefined;
	const beside = sideways && bottoms.revenge > 0 ? REVENGE_WIDTH + 60 : 0;
	return { right: margin + attack + 10 + beside, y: notice ? math.max(below, notice.y + notice.h + 4) : below };
}

/** Free strip between the lord and the coins. */
function topStrip(size: Vector2): { left: number; right: number } {
	const left = EDGE + lordSize(size).width + 10;
	return { left, right: size.X - EDGE - (isPortrait(size) ? 0 : walletWidth(size) + 8) };
}
export function targetPlace(size: Vector2): { x: number; y: number; w: number } {
	const { left, right } = topStrip(size);
	const w = math.min(isCompact(size) ? 200 : 260, right - left);
	return { x: math.floor(math.clamp(size.X / 2 - w / 2, left, math.max(left, right - w))), y: TOP, w };
}

export const SIEGE_HEIGHT = 34;
/** The siege line: right under the target bar, or in its place while no target is shown. */
export function siegePlace(size: Vector2): { x: number; y: number; w: number } {
	const { x, w } = targetPlace(size);
	return { x, y: bottoms.target > 0 ? bottoms.target + 4 : TOP, w };
}
/** Where the target bar and the siege line end, 0 when neither is shown. */
function middleBottom(): number {
	return math.max(bottoms.target, bottoms.siege);
}

export function onHudMoved(run: () => void): void {
	moved.Event.Connect(run);
}

export interface NoticePlace {
	x: number;
	y: number;
	w: number;
	h: number;
	/** true when the line sits below the target bar, where the guide card can be in the way. */
	low: boolean;
}

/** Between the lord and the coins when no target is shown, otherwise under the target bar. */
export function noticePlace(size: Vector2, touch: boolean, menuOpen: boolean): NoticePlace {
	const w = size.X;
	if (isPortrait(size)) {
		const x = EDGE + entryRect(size, 0).side + 10;
		return { x, y: math.max(middleBottom(), bottoms.events, bottoms.revenge, TOP + 54) + 8, w: w - x - EDGE, h: 40, low: true };
	}
	const { left, right } = topStrip(size);
	const width = math.min(460, right - left);
	const x = math.floor(math.clamp(w / 2 - width / 2, left, math.max(left, right - width)));
	if (middleBottom() === 0 || menuOpen) return { x, y: 6, w: width, h: 44, low: false };
	return { x, y: middleBottom() + 8, w: width, h: 40, low: true };
}

/** Bottom card for the advisor: between the entries and the jump button on phones. */
export function placeGuideCard(card: Frame, size: Vector2, touch: boolean, height: number): void {
	card.AnchorPoint = new Vector2(0, 1);
	if (touch && size.X >= PORTRAIT) {
		const right = math.min(size.X - controlSizes(size).width - 8, size.X < NARROW ? size.X - EDGE - GUIDE_CLEAR - 4 : math.huge);
		card.Position = new UDim2(0, LEFT_COLUMN, 1, -76);
		card.Size = UDim2.fromOffset(math.min(480, right - LEFT_COLUMN), height);
		return;
	}
	const width = math.min(540, size.X - EDGE * 2);
	const lift = touch ? controlSizes(size).width + 78 : 78;
	card.Position = new UDim2(0.5, -width / 2, 1, -lift);
	card.Size = UDim2.fromOffset(width, height);
}
