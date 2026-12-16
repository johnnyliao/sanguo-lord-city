import { button, frame, GOLD, text } from "./ui";
import type { PreviewStage } from "./previewStage";

const Input = game.GetService("UserInputService");

const PANEL = Color3.fromRGB(21, 27, 38);
const BUTTON = Color3.fromRGB(49, 60, 79);
const SELECTED = Color3.fromRGB(121, 79, 32);
const POINTER = Enum.UserInputType;
const THROTTLE = 0.1;

type Key = "Offset" | "Rot" | "Scale";
type Snapshot = Record<Key, Vector3>;

const KEYS: Key[] = ["Offset", "Rot", "Scale"];
const DEFAULTS: Snapshot = { Offset: Vector3.zero, Rot: Vector3.zero, Scale: Vector3.one };
const RANGE: Record<Key, { min: number; max: number; step: number }> = {
	Offset: { min: -1.5, max: 1.5, step: 0.01 },
	Rot: { min: -180, max: 180, step: 1 },
	Scale: { min: 0.1, max: 3, step: 0.01 },
};
const SLIDERS: { key: Key; axis: number; label: string }[] = [
	{ key: "Offset", axis: 0, label: "Offset X" },
	{ key: "Offset", axis: 1, label: "Offset Y" },
	{ key: "Offset", axis: 2, label: "Offset Z" },
	{ key: "Rot", axis: 0, label: "Rot X" },
	{ key: "Rot", axis: 1, label: "Rot Y" },
	{ key: "Rot", axis: 2, label: "Rot Z" },
	{ key: "Scale", axis: 0, label: "Scale X" },
	{ key: "Scale", axis: 1, label: "Scale Y" },
	{ key: "Scale", axis: 2, label: "Scale Z" },
];

export interface GearTuner {
	setVisible(visible: boolean): void;
	refresh(): void;
	destroy(): void;
}

function valueOf(template: MeshPart, key: Key): Vector3 {
	const attr = template.GetAttribute(key);
	return typeIs(attr, "Vector3") ? attr : DEFAULTS[key];
}

function snapshot(template: MeshPart): Snapshot {
	return { Offset: valueOf(template, "Offset"), Rot: valueOf(template, "Rot"), Scale: valueOf(template, "Scale") };
}

function components(v: Vector3): number[] {
	return [v.X, v.Y, v.Z];
}

function toVector(c: number[]): Vector3 {
	return new Vector3(c[0], c[1], c[2]);
}

/** Three decimals for the export, with tiny values shown as 0 (no "-0.000"). */
function fixed3(value: number): string {
	return string.format("%.3f", math.abs(value) < 0.0005 ? 0 : value);
}

function vectorLiteral(v: Vector3): string {
	return `Vector3.new(${fixed3(v.X)}, ${fixed3(v.Y)}, ${fixed3(v.Z)})`;
}

export function createGearTuner(parent: Instance, stage: PreviewStage): GearTuner {
	let templates: MeshPart[] = [];
	let index = 0;
	let uniform = false;
	let open = false;
	let visible = false;
	let dirty = false;
	let lastRefit = 0;
	let toast: TextLabel | undefined;
	const baselines = new Map<MeshPart, Snapshot>();
	const connections: RBXScriptConnection[] = [];

	interface Drag {
		input: InputObject;
		update: (x: number) => void;
		finish: () => void;
	}
	let drag: Drag | undefined;
	const endDrag = (): void => {
		const current = drag;
		if (current === undefined) return;
		drag = undefined;
		current.finish();
	};
	connections.push(Input.InputChanged.Connect((input) => {
		const current = drag;
		if (current === undefined) return;
		if (input === current.input || (current.input.UserInputType === POINTER.MouseButton1 && input.UserInputType === POINTER.MouseMovement)) {
			current.update(input.Position.X);
		}
	}));
	connections.push(Input.InputEnded.Connect((input) => {
		const current = drag;
		if (current === undefined) return;
		if (input === current.input || (current.input.UserInputType === POINTER.MouseButton1 && input.UserInputType === POINTER.MouseButton1)) {
			endDrag();
		}
	}));
	connections.push(Input.WindowFocusReleased.Connect(endDrag));

	const startDrag = (input: InputObject, update: (x: number) => void): void => {
		if (drag !== undefined || (input.UserInputType !== POINTER.MouseButton1 && input.UserInputType !== POINTER.Touch)) return;
		drag = { input, update, finish: flush };
		update(input.Position.X);
	};

	const currentTemplate = (): MeshPart | undefined => {
		if (templates.size() === 0) return undefined;
		const template = templates[index];
		if (!baselines.has(template)) baselines.set(template, snapshot(template));
		return template;
	};

	// ---- Refit throttling: at most one refit per THROTTLE seconds while dragging, plus one on release.
	function flush(): void {
		if (!dirty) return;
		dirty = false;
		lastRefit = os.clock();
		stage.refitOutfit();
	}
	function touched(): void {
		dirty = true;
		if (os.clock() - lastRefit >= THROTTLE) flush();
	}

	// ---- Panel layout
	const toggle = button(parent, "調整", new UDim2(0.25, -8, 0, 30), new UDim2(0.74, 4, 0.09, 0), BUTTON);
	toggle.Name = "GearTunerToggle";
	toggle.Visible = false;

	const panel = new Instance("ScrollingFrame");
	panel.Name = "GearTunerPanel";
	panel.Position = new UDim2(0.74, 4, 0.09, 36);
	panel.Size = new UDim2(0.25, -8, 0.68, 0);
	panel.BackgroundColor3 = PANEL;
	panel.BackgroundTransparency = 0.1;
	panel.BorderSizePixel = 0;
	panel.Active = true;
	panel.CanvasSize = new UDim2();
	panel.AutomaticCanvasSize = Enum.AutomaticSize.Y;
	panel.ScrollingDirection = Enum.ScrollingDirection.Y;
	panel.ScrollBarThickness = 5;
	panel.Visible = false;
	panel.Parent = parent;
	const layout = new Instance("UIListLayout");
	layout.Padding = new UDim(0, 4);
	layout.SortOrder = Enum.SortOrder.LayoutOrder;
	layout.Parent = panel;
	const padding = new Instance("UIPadding");
	padding.PaddingLeft = new UDim(0, 6);
	padding.PaddingRight = new UDim(0, 6);
	padding.PaddingTop = new UDim(0, 6);
	padding.PaddingBottom = new UDim(0, 6);
	padding.Parent = panel;

	let rowOrder = 0;
	const row = (height: number): Frame => {
		const r = frame(panel, new UDim2(1, 0, 0, height), new UDim2(), PANEL, 1);
		r.LayoutOrder = rowOrder;
		rowOrder++;
		return r;
	};

	// Piece selector: ◀ name ▶
	const pieceRow = row(30);
	const prev = button(pieceRow, "◀", UDim2.fromScale(0.16, 1), UDim2.fromScale(0, 0), BUTTON);
	const pieceName = text(pieceRow, "", UDim2.fromScale(0.66, 1), UDim2.fromScale(0.17, 0));
	const forward = button(pieceRow, "▶", UDim2.fromScale(0.16, 1), UDim2.fromScale(0.84, 0), BUTTON);
	const step = (delta: number): void => {
		const count = templates.size();
		if (count === 0) return;
		index = (index + delta + count) % count;
		refresh();
	};
	prev.Activated.Connect(() => step(-1));
	forward.Activated.Connect(() => step(1));

	// 等比 checkbox
	const uniformRow = row(26);
	const uniformButton = button(uniformRow, "[ ] 等比縮放", UDim2.fromScale(1, 1), UDim2.fromScale(0, 0), BUTTON);
	uniformButton.Activated.Connect(() => {
		uniform = !uniform;
		refresh();
	});

	// Sliders: caption with the value, then a track that accepts mouse or touch drags.
	const shows: ((value: number) => void)[] = [];
	const refreshValues = (): void => {
		const template = currentTemplate();
		if (template === undefined) return;
		SLIDERS.forEach((spec, i) => shows[i](components(valueOf(template, spec.key))[spec.axis]));
	};

	const apply = (template: MeshPart, key: Key, axis: number, value: number): void => {
		const current = components(valueOf(template, key));
		if (key === "Scale" && uniform) {
			// Keep the ratios: scale every axis by the same factor, limited so all three stay inside the range.
			const range = RANGE.Scale;
			let low = 0;
			let high = 1000;
			for (const component of current) {
				low = math.max(low, range.min / component);
				high = math.min(high, range.max / component);
			}
			const factor = math.clamp(value / current[axis], low, high);
			for (let i = 0; i < current.size(); i++) current[i] = current[i] * factor;
		} else {
			current[axis] = value;
		}
		template.SetAttribute(key, toVector(current));
		refreshValues();
		touched();
	};

	SLIDERS.forEach((spec, i) => {
		const range = RANGE[spec.key];
		const sliderRow = row(38);
		const caption = text(sliderRow, "", new UDim2(1, 0, 0, 16), new UDim2());
		const track = frame(sliderRow, new UDim2(1, 0, 0, 12), UDim2.fromOffset(0, 20), BUTTON, 0);
		track.Active = true;
		const thumb = frame(track, UDim2.fromOffset(6, 18), UDim2.fromScale(0, 0.5), GOLD, 0);
		thumb.AnchorPoint = new Vector2(0.5, 0.5);
		shows[i] = (value: number): void => {
			caption.Text = `${spec.label}  ${string.format(spec.key === "Rot" ? "%.0f" : "%.2f", value)}`;
			thumb.Position = UDim2.fromScale(math.clamp((value - range.min) / (range.max - range.min), 0, 1), 0.5);
		};
		track.InputBegan.Connect((input) => {
			startDrag(input, (x) => {
				const template = currentTemplate();
				if (template === undefined || track.AbsoluteSize.X <= 0) return;
				const ratio = math.clamp((x - track.AbsolutePosition.X) / track.AbsoluteSize.X, 0, 1);
				const raw = math.round((range.min + ratio * (range.max - range.min)) / range.step) * range.step;
				apply(template, spec.key, spec.axis, math.clamp(raw, range.min, range.max));
			});
		});
	});

	// Reset / export
	const actionRow = row(28);
	const reset = button(actionRow, "重設", new UDim2(0.5, -3, 1, 0), new UDim2(), BUTTON);
	reset.Activated.Connect(() => {
		const template = currentTemplate();
		const base = template !== undefined ? baselines.get(template) : undefined;
		if (template === undefined || base === undefined) return;
		for (const key of KEYS) template.SetAttribute(key, base[key]);
		refreshValues();
		touched();
		flush();
	});
	const exportButton = button(actionRow, "輸出", new UDim2(0.5, -3, 1, 0), new UDim2(0.5, 3, 0, 0), BUTTON);
	exportButton.Activated.Connect(() => {
		const outfit = stage.getOutfit();
		if (outfit === "none") return;
		const lines: string[] = [`local s = game.ReplicatedStorage.LookMeshes.${outfit}_set`];
		for (const template of stage.getOutfitTemplates()) {
			for (const key of KEYS) {
				lines.push(`s["${template.Name}"]:SetAttribute("${key}", ${vectorLiteral(valueOf(template, key))})`);
			}
		}
		print(lines.join("\n"));
		showToast("已輸出到 Output");
	});

	function showToast(message: string): void {
		toast?.Destroy();
		const label = text(parent, message, UDim2.fromScale(0.3, 0.05), UDim2.fromScale(0.35, 0.12));
		label.BackgroundColor3 = PANEL;
		label.BackgroundTransparency = 0.1;
		toast = label;
		task.delay(1.6, () => {
			if (toast === label) toast = undefined;
			label.Destroy();
		});
	}

	function refresh(): void {
		const previous = templates[index];
		templates = stage.getOutfitTemplates();
		const found = previous !== undefined ? templates.indexOf(previous) : -1;
		index = found >= 0 ? found : 0;
		const count = templates.size();
		pieceName.Text = count === 0 ? "無部件" : `${templates[index].Name}  (${index + 1}/${count})`;
		uniformButton.Text = uniform ? "[X] 等比縮放" : "[ ] 等比縮放";
		uniformButton.BackgroundColor3 = uniform ? SELECTED : BUTTON;
		currentTemplate();
		refreshValues();
	}

	function applyVisibility(): void {
		toggle.Visible = visible;
		toggle.BackgroundColor3 = open ? SELECTED : BUTTON;
		panel.Visible = visible && open;
	}

	connections.push(toggle.Activated.Connect(() => {
		open = !open;
		if (open) refresh();
		applyVisibility();
	}));

	return {
		setVisible(value) {
			visible = value;
			if (value) refresh();
			else flush();
			applyVisibility();
		},
		refresh() {
			refresh();
		},
		destroy() {
			flush();
			for (const connection of connections) connection.Disconnect();
		},
	};
}
