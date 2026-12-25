import { isCompact } from "./hudLayout";
import { frame, text } from "./ui";

const ink = Color3.fromRGB(45, 28, 12);
const yellow = Color3.fromRGB(255, 220, 44);
const center = new Vector2(0.5, 0.5);
const up = Vector3.yAxis;
const run = game.GetService("RunService");
const touch = game.GetService("UserInputService").TouchEnabled;
/** Grid step of the free places the arrow tries on touch devices. */
const GRID = 24;
/** A better place must be this much nearer to the target before the arrow leaves the one it has. */
const KEEP = 48;

export interface MarkerRect {
	x0: number;
	y0: number;
	x1: number;
	y1: number;
}
/** Where the arrow and its label may be drawn, in the gui's pixels: an outer rectangle minus the controls inside it. */
export interface MarkerArea extends MarkerRect {
	blocked: MarkerRect[];
	/** The lord's head: its box with the name plate is never covered. */
	lord?: Vector3;
	/** The lord's feet: the box then reaches down to them, the whole body. */
	feet?: Vector3;
	/** Places the label keeps off, though the arrow may cross them. */
	labelOnly?: MarkerRect[];
}
const tags = game.GetService("CollectionService");
/** The name and health plates of the enemies in view (server/enemyPlate.ts), in the gui's pixels. */
export function enemyPlates(origin: Vector2): MarkerRect[] {
	const rects: MarkerRect[] = [];
	const camera = game.Workspace.CurrentCamera;
	if (!camera) return rects;
	for (const model of tags.GetTagged("FieldEnemy")) {
		const head = model.FindFirstChild("Head");
		if (!model.IsA("Model") || !head?.IsA("BasePart") || head.Position.sub(camera.CFrame.Position).Magnitude > 60) continue;
		const [at, visible] = camera.WorldToScreenPoint(head.Position.add(up.mul(2.1 * model.GetScale())));
		if (!visible) continue;
		const x = at.X - origin.X;
		const y = at.Y - origin.Y;
		rects.push({ x0: x - 82, y0: y - 24, x1: x + 82, y1: y + 24 });
	}
	return rects;
}
/** Half the arrow, and half the label (phones scale the label up in the area layout). */
const ARROW_HALF = 30;
const BADGE_W = 73;
const BADGE_H = 15;

function fits(area: MarkerArea, blocked: MarkerRect[], x: number, y: number, w: number, h: number): boolean {
	if (x - w < area.x0 || x + w > area.x1 || y - h < area.y0 || y + h > area.y1) return false;
	return !blocked.some((r) => x + w > r.x0 && x - w < r.x1 && y + h > r.y0 && y - h < r.y1);
}

/** Like fits' control test, but without a closure: it runs for every grid place in every frame. */
function hits(blocked: MarkerRect[], x: number, y: number, w: number, h: number): boolean {
	for (const r of blocked) if (x + w > r.x0 && x - w < r.x1 && y + h > r.y0 && y - h < r.y1) return true;
	return false;
}

/** How much of the arrow's box at this place lies over these rectangles. */
function covered(rects: MarkerRect[], x: number, y: number): number {
	let total = 0;
	for (const r of rects) {
		const w = math.min(x + ARROW_HALF, r.x1) - math.max(x - ARROW_HALF, r.x0);
		const h = math.min(y + ARROW_HALF, r.y1) - math.max(y - ARROW_HALF, r.y0);
		if (w > 0 && h > 0) total += w * h;
	}
	return total;
}

// Screen space keeps the sign legible at both ends of the market road.
/** `everywhere`: the arrow keeps off every control on computers too, not only on touch devices. */
export function createGuideMarker(gui: ScreenGui, card: Frame, area?: () => MarkerArea, everywhere = false) {
	const layer = frame(gui, UDim2.fromScale(1, 1), UDim2.fromOffset(0, 0), ink, 1);
	layer.Name = "GuideMarker";
	layer.Visible = false;
	const pointer = frame(layer, UDim2.fromOffset(54, 54), UDim2.fromOffset(0, 0), ink, 1);
	pointer.Name = "Pointer";
	pointer.AnchorPoint = center;
	// A solid, outlined arrow that does not depend on the device font.
	for (const outline of [true, false]) {
		const pad = outline ? 6 : 0;
		function bar(x: number, y: number, height: number, angle: number) {
			const part = frame(pointer, UDim2.fromOffset(10 + pad, height + pad), UDim2.fromOffset(x, y), outline ? ink : yellow, 0);
			part.AnchorPoint = center;
			part.Rotation = angle;
			part.ZIndex = outline ? 2 : 3;
			new Instance("UICorner", part).CornerRadius = new UDim(0, 4);
		}
		bar(27, 24, 40, 0);
		bar(18, 37, 30, -45);
		bar(36, 37, 30, 45);
	}
	const badge = frame(layer, UDim2.fromOffset(146, 30), UDim2.fromOffset(0, 0), Color3.fromRGB(22, 30, 44), 0.03);
	badge.Name = "Destination";
	badge.AnchorPoint = center;
	new Instance("UICorner", badge);
	const border = new Instance("UIStroke", badge);
	border.Color = yellow;
	border.Thickness = 2;
	const caption = text(badge, "", new UDim2(1, -12, 1, -6), UDim2.fromOffset(6, 3));
	caption.TextColor3 = yellow;
	const captionLimit = new Instance("UITextSizeConstraint", caption);
	captionLimit.MaxTextSize = 18;

	/** Around the button to press. */
	const ring = frame(layer, UDim2.fromOffset(0, 0), UDim2.fromOffset(0, 0), yellow, 1);
	ring.Name = "Ring";
	ring.Visible = false;
	new Instance("UICorner", ring).CornerRadius = new UDim(0, 12);
	const ringLine = new Instance("UIStroke", ring);
	ringLine.Color = yellow;
	ringLine.Thickness = 4;

	let connection: RBXScriptConnection | undefined;
	let point: Vector3 | undefined;
	let name = "";
	let button: GuiObject | undefined;
	/** Touch: where the arrow and the label were last frame, measured from the ideal place and from the arrow. */
	let kept: Vector2 | undefined;
	let keptLabel: Vector2 | undefined;
	/** Where the arrow is drawn: it slides to a new place instead of jumping there. */
	let drawn: Vector2 | undefined;
	/** The way to turn toward a target behind the camera: -1 left, 1 right. */
	let turnSide = 0;
	let drawnAt = 0;
	/**
	 * Touch devices: every case (in view, off screen, pointing at a button) takes the free place nearest to the ideal one.
	 * The controls in free.blocked are never covered. The lord and the target are covered only when nothing else is left,
	 * and as little as possible. With no place at all the arrow stays away.
	 */
	function drawClear(camera: Camera, location: Vector3 | undefined, free: MarkerArea, control: GuiObject | undefined) {
		const size = layer.AbsoluteSize;
		ring.Visible = control !== undefined;
		pointer.Visible = true;
		/** Farther than this from a button the arrow would seem to mean its neighbour: the ring alone marks it. */
		let reach = math.huge;
		const bounce = math.sin(os.clock() * 5) * 4;
		const origin = layer.AbsolutePosition;
		const project = (world: Vector3) => {
			const [at] = camera.WorldToScreenPoint(world);
			return new Vector3(at.X - origin.X, at.Y - origin.Y, at.Z);
		};
		const grow = isCompact(size) ? 1.4 : 1;
		const badgeW = BADGE_W * grow;
		const badgeH = BADGE_H * grow;
		badge.Size = UDim2.fromOffset(badgeW * 2, badgeH * 2);
		captionLimit.MaxTextSize = math.floor(18 * grow);
		const minX = free.x0 + ARROW_HALF;
		const maxX = free.x1 - ARROW_HALF;
		const minY = free.y0 + ARROW_HALF;
		const maxY = free.y1 - ARROW_HALF;
		if (maxX < minX || maxY < minY) {
			layer.Visible = false;
			return;
		}
		const hard = [...free.blocked];
		const soft: MarkerRect[] = [];
		if (free.lord) {
			const middle = project(free.lord);
			const half = project(free.lord.sub(up.mul(0.8))).Y - project(free.lord.add(up.mul(2.4))).Y;
			if (middle.Z > 0 && half > 0) {
				const bottom = free.feet ?? free.lord.sub(up.mul(0.8));
				soft.push({ x0: middle.X - half, y0: project(free.lord.add(up.mul(2.4))).Y, x1: middle.X + half, y1: project(bottom).Y });
			}
		}
		let label = name;
		/** The ideal place, and either the point the arrow looks at or a fixed direction. */
		let ix = 0;
		let iy = 0;
		let aim: Vector2 | undefined;
		let dx = 0;
		let dy = 1;
		if (control) {
			const at = control.AbsolutePosition.sub(origin);
			const span = control.AbsoluteSize;
			hard.push({ x0: at.X - 4, y0: at.Y - 4, x1: at.X + span.X + 4, y1: at.Y + span.Y + 4 });
			aim = new Vector2(at.X + span.X / 2, at.Y + span.Y / 2);
			ix = aim.X;
			iy = aim.Y;
			reach = math.max(span.X, span.Y) / 2 + ARROW_HALF + 40;
			ring.Position = UDim2.fromOffset(at.X - 4, at.Y - 4);
			ring.Size = UDim2.fromOffset(span.X + 8, span.Y + 8);
			ringLine.Transparency = 0.25 + 0.25 * math.sin(os.clock() * 6);
		} else if (location) {
			const head = project(location);
			const hx = head.X;
			const hy = head.Y;
			if (head.Z > 0 && hx > 0 && hx < size.X && hy > 0 && hy < size.Y) {
				soft.push({ x0: hx - 24, y0: hy - 24, x1: hx + 24, y1: hy + 40 });
				aim = new Vector2(hx, hy);
				ix = hx;
				iy = project(location.add(new Vector3(0, 4, 0))).Y - 34;
			} else {
				const ox = (minX + maxX) / 2;
				const oy = (minY + maxY) / 2;
				const delta = location.sub(camera.CFrame.Position);
				const right = camera.CFrame.RightVector;
				const forward = delta.Dot(up.Cross(right));
				dx = hx - ox;
				dy = hy - oy;
				// A mirrored projection can send the player the wrong way: use the ground bearing behind the camera.
				if (head.Z <= 0 || forward < 0) {
					// Sideways, never down: an arrow down there would point at the jump button. Straight behind, the side is kept.
					const side = delta.Dot(right);
					if (math.abs(side) > 3 || turnSide === 0) turnSide = side < 0 ? -1 : 1;
					dx = turnSide;
					dy = 0;
					label = "轉身找" + name;
				}
				const ratio = math.min((maxX - ox) / math.max(0.001, math.abs(dx)), (maxY - oy) / math.max(0.001, math.abs(dy)));
				ix = ox + dx * ratio;
				iy = oy + dy * ratio;
			}
		}
		ix = math.clamp(ix, minX, maxX);
		iy = math.clamp(iy, minY, maxY);
		const labelBlocked = [...hard, ...soft, ...(free.labelOnly ?? [])];
		const spots: Vector2[] = [];
		const above = ARROW_HALF + badgeH + 3;
		const beside = ARROW_HALF + badgeW + 5;
		for (const sy of [-above, 0, above]) {
			for (const sx of [-beside, 0, beside]) if (sx !== 0 || sy !== 0) spots.push(new Vector2(sx, sy));
		}
		const labelFits = (px: number, py: number, s: Vector2) =>
			px + s.X - badgeW >= free.x0 && px + s.X + badgeW <= free.x1 && py + s.Y - badgeH >= free.y0 && py + s.Y + badgeH <= free.y1
			&& !hits(labelBlocked, px + s.X, py + s.Y, badgeW, badgeH);
		const clear = (px: number, py: number) => px >= minX && px <= maxX && py >= minY && py <= maxY
			&& !hits(hard, px, py, ARROW_HALF, ARROW_HALF) && !hits(soft, px, py, ARROW_HALF, ARROW_HALF);
		// The nearest clear place, and the nearest one that also has room for the label.
		let x = 0;
		let y = 0;
		let best = math.huge;
		let labelX = 0;
		let labelY = 0;
		let labelBest = math.huge;
		// The least covering place that is still off every control, used when nothing is clear.
		let leastX = 0;
		let leastY = 0;
		let least = math.huge;
		let leastFar = math.huge;
		const consider = (px: number, py: number) => {
			if (hits(hard, px, py, ARROW_HALF, ARROW_HALF)) return;
			const far = math.sqrt((px - ix) * (px - ix) + (py - iy) * (py - iy));
			const over = covered(soft, px, py);
			if (over > 0) {
				if (over < least || (over === least && far < leastFar)) {
					least = over;
					leastFar = far;
					leastX = px;
					leastY = py;
				}
				return;
			}
			if (far < best) {
				best = far;
				x = px;
				y = py;
			}
			if (far < labelBest && spots.some((s) => labelFits(px, py, s))) {
				labelBest = far;
				labelX = px;
				labelY = py;
			}
		};
		consider(ix, iy);
		const columns = math.max(1, math.ceil((maxX - minX) / GRID));
		const rows = math.max(1, math.ceil((maxY - minY) / GRID));
		for (let i = 0; i <= columns; i++) {
			for (let j = 0; j <= rows; j++) consider(minX + ((maxX - minX) * i) / columns, minY + ((maxY - minY) * j) / rows);
		}
		if (labelBest <= best + KEEP * 2) {
			best = labelBest;
			x = labelX;
			y = labelY;
		}
		if (best === math.huge) {
			if (least === math.huge) {
				kept = undefined;
				pointer.Visible = false;
				badge.Visible = false;
				layer.Visible = control !== undefined;
				return;
			}
			x = leastX;
			y = leastY;
			kept = undefined;
		} else {
			// Stay where it was while that is still good, so it does not jump between two equal places.
			if (kept !== undefined) {
				const px = ix + kept.X;
				const py = iy + kept.Y;
				if (clear(px, py) && kept.Magnitude <= best + KEEP && (labelBest === math.huge || spots.some((s) => labelFits(px, py, s)))) {
					x = px;
					y = py;
				}
			}
			kept = new Vector2(x - ix, y - iy);
		}
		if (math.sqrt((x - ix) * (x - ix) + (y - iy) * (y - iy)) > reach) {
			pointer.Visible = false;
			badge.Visible = false;
			layer.Visible = true;
			drawn = undefined;
			return;
		}
		const now = os.clock();
		const spent = now - drawnAt;
		drawnAt = now;
		const place = new Vector2(x, y);
		drawn = drawn !== undefined && spent < 0.2 ? drawn.Lerp(place, 1 - math.exp(-14 * spent)) : place;
		x = drawn.X;
		y = drawn.Y;
		if (aim) {
			dx = aim.X - x;
			dy = aim.Y - y;
		}
		const length = math.max(0.001, math.sqrt(dx * dx + dy * dy));
		const ux = dx / length;
		const uy = dy / length;
		pointer.Rotation = math.deg(math.atan2(-dx, dy));
		pointer.Position = UDim2.fromOffset(x + ux * bounce, y + uy * bounce);
		// The label goes behind the arrow first.
		spots.sort((a, b) => a.Unit.X * ux + a.Unit.Y * uy < b.Unit.X * ux + b.Unit.Y * uy);
		const spot = keptLabel !== undefined && labelFits(x, y, keptLabel) ? keptLabel : spots.find((s) => labelFits(x, y, s));
		keptLabel = spot;
		badge.Visible = spot !== undefined;
		if (spot !== undefined) badge.Position = UDim2.fromOffset(x + spot.X, y + spot.Y);
		caption.Text = label;
		layer.Visible = true;
	}
	/**
	 * A target that must stay readable: the arrow sits over its head pointing down; when that spot is taken (the lord's
	 * head and name, a control), it moves to the target's far side from the lord; off screen it waits on the edge of the
	 * free area in the real direction.
	 */
	function drawInArea(camera: Camera, location: Vector3, free: MarkerArea) {
		const size = layer.AbsoluteSize;
		const bounce = math.sin(os.clock() * 5) * 4;
		const origin = layer.AbsolutePosition;
		const project = (world: Vector3) => {
			const [at] = camera.WorldToScreenPoint(world);
			return new Vector3(at.X - origin.X, at.Y - origin.Y, at.Z);
		};
		const grow = isCompact(size) ? 1.4 : 1;
		const badgeW = BADGE_W * grow;
		const badgeH = BADGE_H * grow;
		badge.Size = UDim2.fromOffset(badgeW * 2, badgeH * 2);
		captionLimit.MaxTextSize = math.floor(18 * grow);
		const keep = [...free.blocked];
		let lord: MarkerRect | undefined;
		let lordX = size.X / 2;
		if (free.lord) {
			const middle = project(free.lord);
			const half = project(free.lord.sub(up.mul(0.8))).Y - project(free.lord.add(up.mul(2.4))).Y;
			if (middle.Z > 0 && half > 0) {
				lordX = middle.X;
				const bottom = free.feet ?? free.lord.sub(up.mul(0.8));
				lord = { x0: middle.X - half, y0: project(free.lord.add(up.mul(2.4))).Y, x1: middle.X + half, y1: project(bottom).Y };
				keep.push(lord);
			}
		}
		const head = project(location);
		const hx = head.X;
		const hy = head.Y;
		const inView = head.Z > 0 && hx > 0 && hx < size.X && hy > 0 && hy < size.Y;
		const minX = free.x0 + ARROW_HALF;
		const maxX = free.x1 - ARROW_HALF;
		const minY = free.y0 + ARROW_HALF;
		const maxY = free.y1 - ARROW_HALF;
		const ok = (px: number, py: number) => fits(free, keep, px, py, ARROW_HALF, ARROW_HALF);
		/** The target's far side from the lord. */
		const side = hx >= lordX ? 1 : -1;
		const above = ARROW_HALF + badgeH + 3;
		const beside = ARROW_HALF + badgeW + 5;
		// The label never lies over a control, the lord or the target itself.
		const labelBlocked = [...keep, ...(free.labelOnly ?? [])];
		if (inView) labelBlocked.push({ x0: hx - 24, y0: hy - 24, x1: hx + 24, y1: hy + 40 });
		const labelAt = (px: number, py: number, spots: Vector2[]) =>
			spots.find((s) => fits(free, labelBlocked, px + s.X, py + s.Y, badgeW, badgeH));
		let x = 0;
		let y = 0;
		let dx = 0;
		let dy = 1;
		let placed = false;
		let label = name;
		let spot: Vector2 | undefined;
		if (inView) {
			const overY = project(location.add(new Vector3(0, 4, 0))).Y - 34;
			const sideY = math.clamp(hy, minY, math.max(minY, maxY));
			const spots = [
				new Vector2(0, -above), new Vector2((side * beside) / 2, -above), new Vector2(side * beside, 0),
				new Vector2(side * beside, -above), new Vector2(-side * beside, 0),
			];
			const tries = [new Vector2(hx, overY)];
			// How far out the arrow has to go to leave the lord's box.
			const out = lord ? math.max(0, side > 0 ? lord.x1 + ARROW_HALF + 2 - hx : hx - (lord.x0 - ARROW_HALF - 2)) : 0;
			for (const offset of [out, out + 30, out + 70, 60, 100, 150]) {
				tries.push(new Vector2(hx + side * offset, overY));
				tries.push(new Vector2(hx + side * offset, sideY));
			}
			// First a place that has room for the label too, else the arrow alone.
			const clear = (t: Vector2) => fits(free, labelBlocked, t.X, t.Y, ARROW_HALF, ARROW_HALF);
			const at = tries.find((t) => clear(t) && labelAt(t.X, t.Y, spots) !== undefined) ?? tries.find(clear);
			if (at) {
				x = at.X;
				y = at.Y;
				dx = hx - x;
				dy = hy - y;
				spot = labelAt(x, y, spots);
				placed = true;
			}
		}
		if (!placed) {
			const ox = (minX + maxX) / 2;
			const oy = (minY + maxY) / 2;
			const delta = location.sub(camera.CFrame.Position);
			const right = camera.CFrame.RightVector;
			const forward = delta.Dot(up.Cross(right));
			dx = hx - ox;
			dy = hy - oy;
			// A mirrored projection can send the player the wrong way: use the ground bearing behind the camera.
			if (head.Z <= 0 || forward < 0) {
				dx = delta.Dot(right);
				dy = math.max(0.1, -forward);
				label = "轉身找" + name;
			}
			let ratio = math.min((maxX - ox) / math.max(0.001, math.abs(dx)), (maxY - oy) / math.max(0.001, math.abs(dy)));
			const step = 4 / math.max(0.001, math.sqrt(dx * dx + dy * dy));
			while (ratio > step && !ok(ox + dx * ratio, oy + dy * ratio)) ratio -= step;
			x = ox + dx * ratio;
			y = oy + dy * ratio;
		}
		const length = math.max(0.001, math.sqrt(dx * dx + dy * dy));
		const ux = dx / length;
		const uy = dy / length;
		pointer.Rotation = math.deg(math.atan2(-dx, dy));
		pointer.Position = UDim2.fromOffset(x + ux * bounce, y + uy * bounce);
		if (!placed) {
			// The label goes behind the arrow first.
			const spots = [new Vector2(0, -above), new Vector2(0, above), new Vector2(-beside, 0), new Vector2(beside, 0)];
			spots.sort((a, b) => a.Unit.X * ux + a.Unit.Y * uy < b.Unit.X * ux + b.Unit.Y * uy);
			for (const sx of [-beside, beside]) spots.push(new Vector2(sx, -above), new Vector2(sx, above));
			spot = labelAt(x, y, spots);
		}
		badge.Visible = spot !== undefined;
		if (spot !== undefined) badge.Position = UDim2.fromOffset(x + spot.X, y + spot.Y);
		caption.Text = label;
		layer.Visible = true;
	}
	function draw() {
		const camera = game.Workspace.CurrentCamera;
		const size = layer.AbsoluteSize;
		if (!camera || !gui.Enabled || !card.Visible || size.X < 180 || size.Y < 180) {
			layer.Visible = false;
			return;
		}
		if (area && (touch || everywhere)) {
			const control = button && button.Parent && button.Visible ? button : undefined;
			if (control || point) drawClear(camera, point, area(), control);
			else layer.Visible = false;
			return;
		}
		if (area && point && !button) {
			drawInArea(camera, point, area());
			return;
		}
		const bounce = math.sin(os.clock() * 5) * 4;
		const cx = size.X / 2;
		const cy = size.Y / 2;
		const bottom = math.max(90, card.AbsolutePosition.Y - layer.AbsolutePosition.Y - 37);
		let x: number;
		let y: number;
		let angle = 0;
		let label = name;
		if (button && button.Parent && button.Visible) {
			const pos = button.AbsolutePosition.sub(layer.AbsolutePosition);
			// The entries stand in a column at the left edge, so the arrow comes from the right.
			x = pos.X + button.AbsoluteSize.X + 34 + bounce;
			y = pos.Y + button.AbsoluteSize.Y / 2;
			angle = 90;
		} else if (point) {
			const [screen, visible] = camera.WorldToViewportPoint(point);
			const footY = screen.Y - 34;
			if (visible && screen.Z > 0 && screen.X > 34 && screen.X < size.X - 34 && footY > 32 && footY < bottom) {
				x = screen.X;
				y = footY + bounce;
			} else {
				// Use ground bearing behind the camera. A mirrored projection can send the player the wrong way.
				const delta = point.sub(camera.CFrame.Position);
				const right = camera.CFrame.RightVector;
				const lateral = delta.Dot(right);
				const forward = delta.Dot(up.Cross(right));
				let dx = screen.X - cx;
				let dy = screen.Y - cy;
				if (screen.Z <= 0 || forward < 0) {
					dx = lateral;
					dy = math.max(0.1, -forward);
					label = "轉身找" + name;
				} else if (visible && footY >= bottom) {
					dy = math.max(1, dy);
				}
				const top = math.min(108, bottom * 0.52);
				const mid = (top + bottom) / 2;
				const ratio = math.min((cx - 43) / math.max(0.001, math.abs(dx)), (bottom - mid) / math.max(0.001, math.abs(dy)));
				x = cx + dx * ratio;
				y = mid + dy * ratio;
				angle = math.deg(math.atan2(-dx, dy));
			}
		} else {
			layer.Visible = false;
			return;
		}
		pointer.Rotation = angle;
		pointer.Position = UDim2.fromOffset(x, y);
		const side = button !== undefined || x < 90 || x > size.X - 90;
		const bx = side ? (x < cx ? x + 115 : x - 115) : x;
		const by = side ? y : y < 84 ? y + 50 : y - 50;
		badge.Position = UDim2.fromOffset(math.clamp(bx, 78, size.X - 78), math.clamp(by, 20, size.Y - 20));
		caption.Text = label;
		layer.Visible = true;
	}

	function hide() {
		connection?.Disconnect();
		connection = undefined;
		layer.Visible = false;
		button = undefined;
		point = undefined;
		kept = undefined;
		keptLabel = undefined;
	}
	gui.Destroying.Connect(hide);
	function show(location: Vector3 | undefined, title: string, control?: GuiObject) {
		if (!location && !control) return hide();
		point = location;
		if (name !== title) {
			kept = undefined;
			keptLabel = undefined;
		}
		name = title;
		button = control;
		if (!connection) connection = run.RenderStepped.Connect(draw);
	}
	return { show, hide };
}
