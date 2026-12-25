// Who may write on the middle of the screen: speech bubble > interaction prompt > names > places.
// A lower line that would sit under a higher one is hidden; among equals the nearest wins. Places also fade with distance.
// Only `Visible` of an inner frame and text transparency change here: other files own BillboardGui.Enabled and MaxDistance.
import { promptBoxes } from "./promptBoxes";

const Workspace = game.GetService("Workspace");
const tags = game.GetService("CollectionService");
const prompts = game.GetService("ProximityPromptService");

/** Server-made general name tags (displayService) and place names (plotService, worldMap, teleportService). */
const NAME_TAG = "NameLabel";
const PLACE_TAG = "PlaceLabel";
/** A place name starts to fade at this share of its MaxDistance. */
const FADE_FROM = 0.45;
/** A shown label is hidden only when it overlaps clearly; a hidden one returns only when fully clear. Stops flicker. */
const SHRINK = 0.75;

interface Box {
	x: number;
	y: number;
	/** Half sizes, in viewport pixels. */
	w: number;
	h: number;
}
export interface Bubble extends Box {
	body: Frame;
	dist: number;
}
/** The bubbles on screen now. banter.client.ts keeps this up to date. */
export const bubbles = new Map<Model, Bubble>();

const shownPrompts = new Set<ProximityPrompt>();
prompts.PromptShown.Connect((p) => shownPrompts.add(p));
prompts.PromptHidden.Connect((p) => shownPrompts.delete(p));

/** Client-made names (the advisor, other lords). `face` is what gets hidden. */
const extra = new Map<BillboardGui, GuiObject>();
export function registerName(gui: BillboardGui, face: GuiObject): void {
	extra.set(gui, face);
	gui.Destroying.Connect(() => extra.delete(gui));
}

interface Label extends Box {
	faces: GuiObject[];
	dist: number;
}

function hits(a: Box, b: Box, scale: number): boolean {
	return math.abs(a.x - b.x) < (a.w + b.w) * scale && math.abs(a.y - b.y) < (a.h + b.h) * scale;
}

function measure(camera: Camera, gui: BillboardGui, faces: GuiObject[]): Label | undefined {
	const at = gui.Adornee;
	if (!gui.Enabled || !at?.IsA("BasePart")) return undefined;
	const lift = gui.StudsOffset.Y + gui.StudsOffsetWorldSpace.Y;
	const [p, visible] = camera.WorldToViewportPoint(at.Position.add(new Vector3(0, lift, 0)));
	const dist = at.Position.sub(camera.CFrame.Position).Magnitude;
	if (!visible || dist > gui.MaxDistance) return undefined;
	const perStud = camera.ViewportSize.Y / (2 * math.tan(math.rad(camera.FieldOfView / 2)) * math.max(p.Z, 1));
	const size = gui.Size;
	const h = (size.Y.Offset + size.Y.Scale * perStud) / 2;
	// General name tags are 12 studs wide, but their words fill about half of that.
	const w = (size.X.Offset + size.X.Scale * perStud * 0.55) / 2;
	return { x: p.X, y: p.Y - gui.SizeOffset.Y * h * 2, w, h, faces, dist };
}

function settle(labels: Label[], taken: Box[]): void {
	labels.sort((a, b) => a.dist < b.dist);
	for (const item of labels) {
		const scale = item.faces[0].Visible ? SHRINK : 1;
		const free = !taken.some((box) => hits(item, box, scale));
		for (const face of item.faces) face.Visible = free;
		if (free) taken.push(item);
	}
}

/** The own transparency of each place text, before fading. */
const base = new Map<TextLabel, number>();
function fade(gui: BillboardGui, dist: number): void {
	const from = gui.MaxDistance * FADE_FROM;
	const f = math.clamp((dist - from) / (gui.MaxDistance - from), 0, 1);
	for (const d of gui.GetDescendants()) {
		if (d.IsA("TextLabel")) {
			let stroke = base.get(d);
			if (stroke === undefined) {
				stroke = d.TextStrokeTransparency;
				base.set(d, stroke);
				d.Destroying.Connect(() => base.delete(d));
			}
			d.TextTransparency = f;
			d.TextStrokeTransparency = stroke + (1 - stroke) * f;
		} else if (d.IsA("UIStroke")) d.Transparency = f;
	}
}

function update(camera: Camera): void {
	const taken: Box[] = [];
	const speaking = new Array<{ model: Model; bubble: Bubble }>();
	bubbles.forEach((bubble, model) => speaking.push({ model, bubble }));
	speaking.sort((a, b) => a.bubble.dist < b.bubble.dist);
	const talkers = new Set<Model>();
	for (const { model, bubble } of speaking) {
		const free = !taken.some((box) => hits(bubble, box, bubble.body.Visible ? SHRINK : 1));
		bubble.body.Visible = free;
		if (!free) continue;
		taken.push(bubble);
		talkers.add(model);
	}

	for (const prompt of shownPrompts) {
		const box = promptBoxes.get(prompt);
		if (box) {
			taken.push(box);
			continue;
		}
		const parent = prompt.Parent;
		const at = parent?.IsA("Attachment") ? parent.WorldPosition : parent?.IsA("PVInstance") ? parent.GetPivot().Position : undefined;
		if (!at) continue;
		const [p, visible] = camera.WorldToViewportPoint(at);
		if (visible) taken.push({ x: p.X + prompt.UIOffset.X, y: p.Y - prompt.UIOffset.Y, w: 100, h: 36 });
	}

	const names: Label[] = [];
	function name(gui: BillboardGui, faces: GuiObject[]): void {
		const model = gui.Adornee?.FindFirstAncestorOfClass("Model");
		// The bubble already carries the speaker's name.
		if (model && talkers.has(model)) {
			for (const face of faces) face.Visible = false;
			return;
		}
		const label = measure(camera, gui, faces);
		if (label) names.push(label);
	}
	for (const tag of tags.GetTagged(NAME_TAG)) {
		if (!tag.IsA("BillboardGui")) continue;
		const board = tag.FindFirstChild("Board");
		if (!board?.IsA("GuiObject")) continue;
		const faces: GuiObject[] = [board];
		const badge = tag.Parent?.FindFirstChild("BadgeTag")?.FindFirstChild("Badge");
		if (badge?.IsA("GuiObject")) faces.push(badge);
		name(tag, faces);
	}
	for (const tag of tags.GetTagged("FieldEnemyPlate")) {
		const row = tag.FindFirstChild("Plate");
		if (tag.IsA("BillboardGui") && row?.IsA("GuiObject")) name(tag, [row]);
	}
	extra.forEach((face, gui) => name(gui, [face]));
	settle(names, taken);

	const places: Label[] = [];
	for (const tag of tags.GetTagged(PLACE_TAG)) {
		if (!tag.IsA("BillboardGui")) continue;
		const face = tag.FindFirstChildWhichIsA("GuiObject");
		const label = face && measure(camera, tag, [face]);
		if (!label) continue;
		fade(tag, label.dist);
		places.push(label);
	}
	settle(places, taken);
}

export function startLabelPriority(): void {
	task.spawn(() => {
		while (true) {
			const camera = Workspace.CurrentCamera;
			if (camera) update(camera);
			task.wait(0.12);
		}
	});
}
