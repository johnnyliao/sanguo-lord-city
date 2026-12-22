// All measurements use the safe ScreenGui rectangle. TouchGui may have different insets.
export function controlSizes(size: Vector2) {
	const attack = math.clamp(math.floor(math.min(size.Y * 0.29, size.X * 0.156)), 64, 106);
	const side = math.floor(attack * 0.72);
	const margin = 14;
	const gap = 12;
	return { attack, side, margin, gap, width: margin + attack + gap + side };
}

export function placeControls(gui: ScreenGui, attack: TextButton, ultimate: TextButton, jump?: GuiObject) {
	const { attack: d, side, margin, gap, width } = controlSizes(gui.AbsoluteSize);
	const x = margin + d / 2;
	attack.Size = UDim2.fromOffset(d, d);
	ultimate.Size = UDim2.fromOffset(side, side);
	attack.Position = new UDim2(1, -x, 1, -x);
	ultimate.Position = new UDim2(1, -x, 1, -margin - d - gap - side / 2);
	const parent = jump?.Parent;
	if (!jump || !parent?.IsA("GuiObject")) return;
	const corner = gui.AbsolutePosition.add(gui.AbsoluteSize).sub(parent.AbsolutePosition);
	jump.AnchorPoint = Vector2.zero;
	jump.Size = UDim2.fromOffset(side, side);
	jump.Position = UDim2.fromOffset(corner.X - width, corner.Y - x - side / 2);
}

/** Room for five slots, 66 apart. */
export const QUICK_WIDTH = 318;
export function placeQuickSlots(size: Vector2, touch: boolean, bar: Frame, barScale: UIScale) {
	const controls = controlSizes(size);
	const landscape = size.X > size.Y;
	const available = size.X - controls.width - 14 - size.X * 0.2;
	const barWidth = touch && landscape ? math.min(available, size.X * 0.49) : size.X * 0.9;
	barScale.Scale = math.clamp(barWidth / QUICK_WIDTH, 0.1, 1);
	const right = size.X - controls.width - 14;
	const shift = math.min(0, right - (size.X + QUICK_WIDTH * barScale.Scale) / 2);
	bar.Position = new UDim2(0.5, touch && landscape ? shift : 0, 1,
		touch && !landscape ? -controls.width - 12 : -10);
}
