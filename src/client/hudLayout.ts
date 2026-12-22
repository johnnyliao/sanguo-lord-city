// Shared HUD geometry. Every rectangle is measured in the safe ScreenGui area (below the Roblox top bar).
// Left column: lord bar, the three entries, then revenge. Right: wallet, world events, skills. The middle stays free.
import { controlSizes } from "./mobileControls";

export const EDGE = 9;
export const ENTRY_Y = 68;
export const ENTRY_HEIGHT = 48;
export const REVENGE_Y = 122;
/** First free x beside the revenge row. */
export const LEFT_COLUMN = 172;
export const NARROW = 780;
export const EVENTS_WIDTH = 176;
export const GUIDE_HEIGHT = 112;
const PORTRAIT = 560;

export function lordWidth(w: number): number {
	return math.min(264, math.floor(w * (w < PORTRAIT ? 0.53 : 0.36)) - 10);
}
export function walletWidth(w: number): number {
	return math.min(158, math.floor(w * 0.25) - 12);
}
/** World events sit under the wallet. Narrow screens first clear the target bar, upright ones the revenge row too. */
export function eventsTop(w: number): number {
	return w < PORTRAIT ? 176 : w < NARROW ? 98 : 66;
}

// The battle HUD and the world events report where they end; the notice line moves out of their way.
const bottoms = { target: 0, events: 0 };
const moved = new Instance("BindableEvent");
export function reportBottom(key: "target" | "events", y: number): void {
	if (bottoms[key] === y) return;
	bottoms[key] = y;
	moved.Fire();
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

/** Between the lord bar and the wallet when no target is shown, otherwise under the target bar. */
export function noticePlace(size: Vector2, touch: boolean, menuOpen: boolean): NoticePlace {
	const w = size.X;
	const portrait = w < PORTRAIT;
	if (!portrait && (bottoms.target === 0 || menuOpen)) {
		const left = EDGE + lordWidth(w) + 8;
		const right = w - EDGE - walletWidth(w) - 8;
		const width = math.min(460, right - left);
		return { x: math.floor(left + (right - left - width) / 2), y: 8, w: width, h: 46, low: false };
	}
	const y = math.max(bottoms.target, bottoms.events, ENTRY_Y + ENTRY_HEIGHT) + 4;
	if (portrait) return { x: EDGE, y: math.max(y, REVENGE_Y + ENTRY_HEIGHT + 4), w: w - EDGE * 2, h: 36, low: true };
	const { attack, side, margin } = controlSizes(size);
	const left = touch ? LEFT_COLUMN : w * 0.54 - 230;
	const right = touch ? w - margin - attack / 2 - side / 2 - 8 : w * 0.54 + 230;
	const width = math.min(460, right - left);
	return { x: math.floor(left + (right - left - width) / 2), y, w: width, h: 36, low: true };
}

/** Bottom card for the advisor: between the revenge column and the jump button on phones. */
export function placeGuideCard(card: Frame, size: Vector2, touch: boolean, height: number): void {
	card.AnchorPoint = new Vector2(0, 1);
	if (touch && size.X >= PORTRAIT) {
		const right = math.min(size.X - controlSizes(size).width - 8, size.X < NARROW ? size.X - EDGE - EVENTS_WIDTH - 4 : math.huge);
		card.Position = new UDim2(0, LEFT_COLUMN, 1, -76);
		card.Size = UDim2.fromOffset(math.min(480, right - LEFT_COLUMN), height);
		return;
	}
	const width = math.min(540, size.X - EDGE * 2);
	const lift = touch ? controlSizes(size).width + 78 : 78;
	card.Position = new UDim2(0.5, -width / 2, 1, -lift);
	card.Size = UDim2.fromOffset(width, height);
}
