// All measurements use the safe ScreenGui rectangle. TouchGui may have different insets.
// The button geometry itself lives in hudLayout.controlSizes (MOBA quarter-circle arc).
import { controlSizes } from "./hudLayout";

export { controlSizes };

export function placeControls(gui: ScreenGui, attack: TextButton, ultimate: TextButton, jump?: GuiObject) {
	const arc = controlSizes(gui.AbsoluteSize);
	attack.Size = UDim2.fromOffset(arc.attack, arc.attack);
	attack.Position = new UDim2(1, -arc.attackAt.X, 1, -arc.attackAt.Y);
	ultimate.Size = UDim2.fromOffset(arc.side, arc.side);
	ultimate.Position = new UDim2(1, -arc.ultAt.X, 1, -arc.ultAt.Y);
	const parent = jump?.Parent;
	if (!jump || !parent?.IsA("GuiObject")) return;
	// 跳躍鍵在 TouchGui 裡：把弧線上的中心點從 FieldCombatHud 座標換到跳躍鍵父物件的座標。
	const corner = gui.AbsolutePosition.add(gui.AbsoluteSize).sub(parent.AbsolutePosition);
	jump.AnchorPoint = new Vector2(0.5, 0.5);
	jump.Size = UDim2.fromOffset(arc.side, arc.side);
	jump.Position = UDim2.fromOffset(corner.X - arc.jumpAt.X, corner.Y - arc.jumpAt.Y);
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
