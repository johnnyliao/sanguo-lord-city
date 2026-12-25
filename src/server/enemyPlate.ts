// Server: the nameplate over a field enemy (黃巾賊, 黃巾精英賊, 野生武將), one builder for every kind. An outlined name without a board
// (with a 精英 / 野生 word in the kind colour before it) over a rounded HP bar. The bar follows Humanoid.HealthChanged:
// a white lag bar trails the fill when the enemy takes damage. A normal bandit shows its bar only after it was hit.
import type { EnemyKind } from "./enemies";

const PLATE_SCALE = 1.35;
const TweenService = game.GetService("TweenService");

const PLATE_W = 170;
const PLATE_H = 22;
const BAR_W = 150;
const BAR_H = 8;
const BAR_Y = 27;
const LAG_TIME = 0.4;
const FADE_TIME = 0.3;
/** Studs above the head centre per unit of model scale (BillboardGui centre sits this high). */
const HEAD_OFFSET = 2.1;

const PLATE_BG = Color3.fromRGB(20, 16, 12);
const GOLD = Color3.fromRGB(230, 180, 60);
const NORMAL_STROKE = Color3.fromRGB(150, 120, 60);
const NORMAL_BAR_LOW = Color3.fromRGB(220, 60, 50);
const NORMAL_BAR_HIGH = Color3.fromRGB(255, 120, 80);
const WHITE = Color3.fromRGB(255, 255, 255);

function corner(parent: Instance, radius: number): void {
	const c = new Instance("UICorner");
	c.CornerRadius = new UDim(0, radius);
	c.Parent = parent;
}

function stroke(parent: Instance, color: Color3, thickness: number): void {
	const s = new Instance("UIStroke");
	s.Color = color;
	s.Thickness = thickness;
	s.Parent = parent;
}

function chip(parent: Instance, text: string, tint: Color3): void {
	const c = new Instance("TextLabel");
	c.Name = "Chip";
	c.Position = UDim2.fromOffset(5, 3);
	c.Size = UDim2.fromOffset(34, 16);
	c.BackgroundTransparency = 1;
	c.BorderSizePixel = 0;
	c.Text = text;
	c.TextScaled = true;
	c.Font = Enum.Font.GothamBold;
	c.TextColor3 = tint.Lerp(WHITE, 0.45);
	c.Parent = parent;
	stroke(c, PLATE_BG, 2);
	const size = new Instance("UITextSizeConstraint");
	size.MaxTextSize = 13;
	size.Parent = c;
}

/**
 * Builds the nameplate of one field enemy: a BillboardGui on its Head (pixel size 170×44, MaxDistance 90, no light influence,
 * not AlwaysOnTop) that follows the model's scale. `faction` is the colour of a wild general (野生). The Humanoid's own name tag is
 * turned off by the caller. The plate fades out with the model's death and is destroyed with the model.
 */
export function attachEnemyPlate(model: Model, name: string, kind: EnemyKind, faction: Color3 | undefined, eliteChip = "精英"): void {
	const hum = model.FindFirstChildOfClass("Humanoid");
	const head = model.FindFirstChild("Head");
	if (hum === undefined || head === undefined || !head.IsA("BasePart")) return;
	const accent = kind === "general" ? (faction ?? NORMAL_STROKE) : kind === "elite" ? GOLD : NORMAL_STROKE;

	const gui = new Instance("BillboardGui");
	gui.Name = "EnemyPlate";
	// Everything inside is laid out at 1×; PLATE_SCALE enlarges the whole plate evenly (user: the first version read too small).
	gui.Size = UDim2.fromOffset(PLATE_W * PLATE_SCALE, 44 * PLATE_SCALE);
	const uiScale = new Instance("UIScale");
	uiScale.Scale = PLATE_SCALE;
	uiScale.Parent = gui;
	gui.StudsOffsetWorldSpace = new Vector3(0, HEAD_OFFSET * model.GetScale(), 0);
	gui.MaxDistance = 90;
	gui.LightInfluence = 0;
	gui.AlwaysOnTop = false;
	gui.Adornee = head;
	gui.Parent = head;

	// Name row.
	const plate = new Instance("Frame");
	plate.Name = "Plate";
	plate.Size = UDim2.fromOffset(PLATE_W, PLATE_H);
	plate.BackgroundColor3 = PLATE_BG;
	plate.BackgroundTransparency = 1;
	plate.BorderSizePixel = 0;
	plate.Parent = gui;

	const hasChip = kind !== "normal";
	if (kind === "elite") chip(plate, eliteChip, GOLD);
	if (kind === "general") chip(plate, "野生", accent);
	const label = new Instance("TextLabel");
	label.Name = "Name";
	label.Position = UDim2.fromOffset(hasChip ? 42 : 4, 0);
	label.Size = UDim2.fromOffset(PLATE_W - (hasChip ? 46 : 8), PLATE_H);
	label.BackgroundTransparency = 1;
	label.Text = name;
	label.TextScaled = true;
	label.Font = Enum.Font.GothamBold;
	label.TextColor3 = WHITE;
	label.TextStrokeColor3 = PLATE_BG;
	stroke(label, PLATE_BG, 2);
	label.Parent = plate;
	const nameSize = new Instance("UITextSizeConstraint");
	nameSize.MaxTextSize = 15;
	nameSize.Parent = label;

	// HP bar: back (dark, clipped, 1 px dark stroke), white lag bar, coloured fill.
	const back = new Instance("Frame");
	back.Name = "HpBack";
	back.Position = UDim2.fromOffset((PLATE_W - BAR_W) / 2, BAR_Y);
	back.Size = UDim2.fromOffset(BAR_W, BAR_H);
	back.BackgroundColor3 = Color3.fromRGB(30, 30, 30);
	back.BorderSizePixel = 0;
	back.ClipsDescendants = true;
	back.Visible = kind !== "normal";
	back.Parent = gui;
	corner(back, 4);
	stroke(back, Color3.fromRGB(0, 0, 0), 1);

	const lag = new Instance("Frame");
	lag.Name = "Lag";
	lag.Size = UDim2.fromScale(1, 1);
	lag.BackgroundColor3 = WHITE;
	lag.BorderSizePixel = 0;
	lag.Parent = back;
	corner(lag, 4);

	const fill = new Instance("Frame");
	fill.Name = "Fill";
	fill.Size = UDim2.fromScale(1, 1);
	fill.BackgroundColor3 = WHITE;
	fill.BorderSizePixel = 0;
	fill.Parent = back;
	corner(fill, 4);
	const grad = new Instance("UIGradient");
	if (kind === "general" && faction !== undefined) {
		grad.Color = new ColorSequence(faction.Lerp(WHITE, 0.35), faction.Lerp(Color3.fromRGB(0, 0, 0), 0.35));
	} else {
		grad.Color = new ColorSequence(NORMAL_BAR_LOW, NORMAL_BAR_HIGH);
	}
	grad.Parent = fill;

	let lagTween: Tween | undefined;
	let shown = 1;
	const refresh = (): void => {
		const ratio = hum.MaxHealth > 0 ? math.clamp(hum.Health / hum.MaxHealth, 0, 1) : 0;
		if (ratio < shown) {
			// Damage: the fill drops at once, the white lag bar trails down to it.
			if (kind === "normal") back.Visible = true;
			fill.Size = UDim2.fromScale(ratio, 1);
			lagTween?.Cancel();
			lagTween = TweenService.Create(lag, new TweenInfo(LAG_TIME, Enum.EasingStyle.Quad), { Size: UDim2.fromScale(ratio, 1) });
			lagTween.Play();
		} else {
			// Healing (or the first draw): both bars jump to the new value.
			lagTween?.Cancel();
			lagTween = undefined;
			fill.Size = UDim2.fromScale(ratio, 1);
			lag.Size = UDim2.fromScale(ratio, 1);
		}
		shown = ratio;
	};
	hum.HealthChanged.Connect(refresh);
	gui.AddTag("FieldEnemyPlate");
	refresh();

	// Death: the plate fades out quickly; the model itself fades and is removed by enemies.ts.
	hum.Died.Connect(() => {
		const info = new TweenInfo(FADE_TIME, Enum.EasingStyle.Linear);
		for (const d of gui.GetDescendants()) {
			if (d.IsA("Frame")) TweenService.Create(d, info, { BackgroundTransparency: 1 }).Play();
			else if (d.IsA("TextLabel")) TweenService.Create(d, info, { BackgroundTransparency: 1, TextTransparency: 1, TextStrokeTransparency: 1 }).Play();
			else if (d.IsA("UIStroke")) TweenService.Create(d, info, { Transparency: 1 }).Play();
		}
	});
}

/** 關主動態縮放（例如半血魔化 1.5x → 1.7x）後同步更新血條離頭頂的高度。 */
export function updateEnemyPlateScale(model: Model): void {
	const head = model.FindFirstChild("Head");
	if (head === undefined || !head.IsA("BasePart")) return;
	const gui = head.FindFirstChild("EnemyPlate");
	if (gui !== undefined && gui.IsA("BillboardGui")) {
		gui.StudsOffsetWorldSpace = new Vector3(0, HEAD_OFFSET * model.GetScale(), 0);
	}
}
