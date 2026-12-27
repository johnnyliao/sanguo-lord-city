// Shared HUD geometry. Every rectangle is measured in the safe ScreenGui area (below the Roblox top bar).
// Top left: the lord. Below the lord: the four entries. Top right: coins, then one
// world event, then revenge. The middle stays free for the lord, the generals and the city.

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
	const pitch = side + (compact ? 10 : 17);
	// 矮螢幕把主公放在背包旁，留出左下移動區。
	if (slot === 3 && size.Y < y + 3 * pitch + side + 90) {
		return { x: EDGE + side + 14, y: y + pitch, side };
	}
	return { x: EDGE, y: y + slot * pitch, side };
}
/** The daily gift, shown only while one is waiting: beside the entries, or under them on upright phones (the notice line is beside). */
export function giftRect(size: Vector2): { x: number; y: number; side: number } {
	if (isPortrait(size)) return entryRect(size, 4);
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

/** Very narrow phones: the card may start this far left (still clear of the entries and the daily gift), to reach this width. */
const CARD_MIN_LEFT = 132;
const CARD_MIN_WIDTH = 230;
/** Phones: a card narrower than this gets the compact inner layout. */
export const NARROW_CARD = 300;

/** The advisor card on screen now, if any. */
export function shownGuideCard(screens: Instance | undefined): Frame | undefined {
	for (const name of ["WorldGuide", "GuideTips"]) {
		const guide = screens?.FindFirstChild(name);
		if (!guide?.IsA("ScreenGui") || !guide.Enabled) continue;
		const card = guide.FindFirstChildOfClass("Frame");
		if (card?.Visible) return card;
	}
	return undefined;
}

/**
 * Words of a narrow card: the title at 13, the body at the largest size from 14 to 12 that keeps the card under the
 * collapsed radar. `chrome` is everything but the two texts; the card is never lower than `base`.
 */
export function narrowWords(
	size: Vector2,
	title: string,
	body: string,
	titleWidth: number,
	bodyWidth: number,
	chrome: number,
	base: number,
): { textSize: number; titleHeight: number; height: number } {
	const service = game.GetService("TextService");
	const tall = (words: string, textSize: number, width: number) =>
		service.GetTextSize(words, textSize, Enum.Font.GothamBold, new Vector2(width, 1000)).Y + 2;
	const titleHeight = tall(title, 13, titleWidth);
	// Card bottom (76 up) to the radar pill (under the lord, 44 high).
	const room = size.Y - 76 - (TOP + lordSize(size).face + 10 + 44 + 4);
	let textSize = 14;
	while (textSize > 12 && chrome + titleHeight + tall(body, textSize, bodyWidth) > room) textSize--;
	return { textSize, titleHeight, height: math.max(base, chrome + titleHeight + tall(body, textSize, bodyWidth)) };
}

/** Bottom card for the advisor: between the entries and the jump button on phones. */
export function placeGuideCard(card: Frame, size: Vector2, touch: boolean, height: number): void {
	card.AnchorPoint = new Vector2(0, 1);
	if (touch && size.X >= PORTRAIT) {
		const arc = controlSizes(size);
		const lockLeft = size.X - arc.lockAt.X - arc.lock / 2;
		const right = math.min(size.X - arc.width - 8, lockLeft - 8, size.X < NARROW ? size.X - EDGE - GUIDE_CLEAR - 4 : math.huge);
		const left = math.min(LEFT_COLUMN, math.max(CARD_MIN_LEFT, right - CARD_MIN_WIDTH));
		card.Position = new UDim2(0, left, 1, -76);
		card.Size = UDim2.fromOffset(math.min(480, right - left), height);
		return;
	}
	const width = math.min(540, size.X - EDGE * 2);
	let lift = 78;
	if (touch) {
		const arc = controlSizes(size);
		lift = arc.width + 78;
		// Upright: also above the lock button, where the card reaches across it.
		if (size.X / 2 + width / 2 > size.X - arc.lockAt.X - arc.lock / 2) lift = math.max(lift, arc.lockAt.Y + arc.lock / 2 + 8);
	}
	card.Position = new UDim2(0.5, -width / 2, 1, -lift);
	card.Size = UDim2.fromOffset(width, height);
}

// ---------- 右下戰鬥按鈕：傳說對決式四分之一圓弧 ----------
// 攻擊是右下角最大的圓；跳躍（9 點鐘）、閃避（10:30）、必殺（12 點鐘）以攻擊中心為圓心、同樣半徑 R 排成弧線，三顆一樣大。
// 所有尺寸都以安全區 ScreenGui 的矩形計算。

export interface ControlArc {
	/** 攻擊直徑。 */
	attack: number;
	/** 弧線上三顆按鈕（跳躍、閃避、必殺）的直徑。 */
	side: number;
	margin: number;
	gap: number;
	/** 攻擊中心離右緣、離下緣的距離。 */
	cx: number;
	/** 弧線半徑。 */
	radius: number;
	/** 從右緣（或下緣）到弧線最左（最上）邊的距離，快捷列、說明卡等用它避開整個右下控制區。 */
	width: number;
	/** 各按鈕中心離右緣、離下緣的距離（AnchorPoint 0.5, 0.5 直接用）。 */
	attackAt: Vector2;
	jumpAt: Vector2;
	dodgeAt: Vector2;
	ultAt: Vector2;
	/** 「鎖定」鈕直徑（至少 48）。 */
	lock: number;
	/** 「鎖定」鈕中心：跳躍鍵左邊、底邊快捷列上方。 */
	lockAt: Vector2;
}

/** 底部快捷列（高 60、離底 10）的上緣離底邊距離。 */
const QUICK_TOP = 70;
/** 相鄰弧線按鈕相差 45°，圓心距離 = 2·R·sin(22.5°)。 */
const ARC_STEP = 2 * math.sin(math.rad(22.5));

export function controlSizes(size: Vector2): ControlArc {
	const attack = math.clamp(math.floor(math.min(size.Y * 0.29, size.X * 0.156)), 64, 106);
	// 手機直向時也至少 48 px，方便手指點。
	const side = math.max(math.floor(attack * 0.72), 48);
	const margin = 14;
	const gap = 12;
	const cx = margin + attack / 2;
	// 不碰到攻擊鍵，且相鄰弧線按鈕之間至少留 gap。
	const radius = math.max(attack / 2 + gap + side / 2, math.ceil((side + gap) / ARC_STEP));
	const diag = radius * math.cos(math.rad(45));
	const lock = math.max(48, math.floor(side * 0.68));
	return {
		attack,
		side,
		margin,
		gap,
		cx,
		radius,
		width: cx + radius + side / 2,
		attackAt: new Vector2(cx, cx),
		jumpAt: new Vector2(cx + radius, cx),
		dodgeAt: new Vector2(cx + diag, cx + diag),
		ultAt: new Vector2(cx, cx + radius),
		lock,
		lockAt: new Vector2(cx + radius + side / 2 + gap + lock / 2, QUICK_TOP + gap + lock / 2),
	};
}

/** Size of the ultimate's cancel zone while the finger is on it. */
const CANCEL_W = 144;
const CANCEL_H = 52;
/**
 * Centre of the ultimate's cancel zone on phones held sideways, from the right and bottom edges: under the event line,
 * left of every button it would meet. Other screens return undefined and keep their own place.
 */
export function cancelPlace(size: Vector2): { x: number; y: number } | undefined {
	if (!isCompact(size) || isPortrait(size)) return undefined;
	const arc = controlSizes(size);
	const top = eventsTop(size) + EVENT_HEIGHT + 4;
	const low = size.Y - top - CANCEL_H;
	// The ultimate is straight above the attack button: always stay left of it.
	let right = arc.ultAt.X + arc.side / 2 + 8;
	const buttons: [Vector2, number][] = [[arc.dodgeAt, arc.side], [arc.lockAt, arc.lock], [arc.jumpAt, arc.side]];
	for (const [at, side] of buttons) if (at.Y + side / 2 + 4 > low) right = math.max(right, at.X + side / 2 + 8);
	return { x: right + CANCEL_W / 2, y: size.Y - top - CANCEL_H / 2 };
}
