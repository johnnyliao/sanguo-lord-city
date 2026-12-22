import { frame, text } from "./ui";

const ink = Color3.fromRGB(45, 28, 12);
const yellow = Color3.fromRGB(255, 220, 44);
const center = new Vector2(0.5, 0.5);
const up = Vector3.yAxis;
const run = game.GetService("RunService");

// Screen space keeps the sign legible at both ends of the market road.
export function createGuideMarker(gui: ScreenGui, card: Frame) {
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
	new Instance("UITextSizeConstraint", caption).MaxTextSize = 18;

	let connection: RBXScriptConnection | undefined;
	let point: Vector3 | undefined;
	let name = "";
	let button: GuiObject | undefined;
	function draw() {
		const camera = game.Workspace.CurrentCamera;
		const size = layer.AbsoluteSize;
		if (!camera || !gui.Enabled || !card.Visible || size.X < 180 || size.Y < 180) {
			layer.Visible = false;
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
	}
	gui.Destroying.Connect(hide);
	function show(location: Vector3 | undefined, title: string, control?: GuiObject) {
		if (!location && !control) return hide();
		point = location;
		name = title;
		button = control;
		if (!connection) connection = run.RenderStepped.Connect(draw);
	}
	return { show, hide };
}
