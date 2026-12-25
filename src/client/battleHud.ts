import { play as cue } from "./sfx";
import { LORD_MAX_LEVEL, xpToNext } from "shared/rank";
import { mountLordStatsPanel } from "./lordStatsPanel";
import { getCityRemotes } from "shared/cityNet";
import type { FieldRemotes } from "shared/fieldNet";
import { TITLE_ATTRIBUTE } from "shared/starterPack";
import { commas, GREEN, hudIcon, outlined, OUTLINE, slimBar, toy, YELLOW, type HudIcon } from "./hudArt";
import { EDGE, isCompact, isPortrait, lordSize, reportBottom, targetPlace, TOP, shownGuideCard } from "./hudLayout";
import { registerName } from "./labelPriority";
import { frame, text } from "./ui";

const players = game.GetService("Players");
const me = players.LocalPlayer;
const world = game.GetService("Workspace");
const tags = game.GetService("CollectionService");
const tweens = game.GetService("TweenService");
const ink = Color3.fromRGB(19, 24, 38);
const brass = Color3.fromRGB(244, 194, 99);
const ivory = Color3.fromRGB(255, 244, 215);
const jade = Color3.fromRGB(45, 207, 153);
const red = Color3.fromRGB(255, 75, 62);
/** Share of the capture credit from which the target bar mentions it. */
const CAPTURE_HINT = 0.6;

function trim(box: GuiObject, radius: number, color: Color3): UIStroke {
	const corner = new Instance("UICorner");
	corner.CornerRadius = new UDim(0, radius);
	corner.Parent = box;
	const line = new Instance("UIStroke");
	line.Color = color;
	line.Thickness = 1.5;
	line.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
	line.Parent = box;
	return line;
}

function shade(box: GuiObject): void {
	const gradient = new Instance("UIGradient");
	gradient.Rotation = 90;
	gradient.Color = new ColorSequence(Color3.fromRGB(255, 255, 255), Color3.fromRGB(159, 167, 186));
	gradient.Parent = box;
}

function caption(parent: Instance, value: string, size: UDim2, pos: UDim2, cap: number, tint = ivory): TextLabel {
	const label = text(parent, value, size, pos);
	label.TextColor3 = tint;
	label.TextStrokeTransparency = 0.55;
	const limit = new Instance("UITextSizeConstraint");
	limit.MaxTextSize = cap;
	limit.Parent = label;
	return label;
}

export function styleMenu(b: TextButton): void {
	b.FindFirstChildOfClass("UICorner")?.Destroy();
	trim(b, 9, Color3.fromRGB(162, 131, 82));
	shade(b);
	b.Font = Enum.Font.GothamBold;
	b.BackgroundTransparency = 0.08;
	const limit = new Instance("UITextSizeConstraint");
	limit.MaxTextSize = 18;
	limit.Parent = b;
}

/** Round skill button: an icon over a word. Returns its outline and the word. */
export function styleSkill(b: TextButton, icon: HudIcon, word: string, color: Color3): { edge: UIStroke; art: ImageLabel; label: TextLabel } {
	b.Text = "";
	const edge = toy(b, color, new UDim(0.5, 0), 4);
	// A soft shadow under the button and a shine on its upper half; it sinks a little while pressed.
	const round = (name: string, color3: Color3, size: UDim2, pos: UDim2, z: number) => {
		const f = new Instance("Frame");
		f.Name = name;
		f.Active = false;
		f.BackgroundColor3 = color3;
		f.BorderSizePixel = 0;
		f.Size = size;
		f.Position = pos;
		f.ZIndex = z;
		new Instance("UICorner", f).CornerRadius = new UDim(0.5, 0);
		f.Parent = b;
		return f;
	};
	round("Shadow", new Color3(0, 0, 0), new UDim2(1, 8, 1, 8), new UDim2(0, -4, 0, 4), -1).BackgroundTransparency = 0.6;
	const shine = new Instance("UIGradient", round("Shine", ivory, UDim2.fromScale(0.74, 0.42), UDim2.fromScale(0.13, 0.05), 1));
	shine.Rotation = 90;
	shine.Transparency = new NumberSequence(0.35, 1);
	const press = new Instance("UIScale", b);
	b.GetPropertyChangedSignal("GuiState").Connect(() => {
		const down = b.GuiState === Enum.GuiState.Press;
		tweens.Create(press, new TweenInfo(down ? 0.05 : 0.14, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale: down ? 0.91 : 1 }).Play();
	});
	const art = hudIcon(b, icon, 0, UDim2.fromScale(0.5, 0.43), new Vector2(0.5, 0.5));
	art.Size = UDim2.fromScale(0.58, 0.58);
	const label = outlined(b, word, 20, new UDim2(1, 0, 0, 24), new UDim2(0, 0, 1, -24));
	label.ZIndex = 4;
	return { edge, art, label };
}

function meter(fill: Frame, tint: Color3) {
	const trail = fill.Clone();
	trail.Name = "Trail";
	trail.BackgroundColor3 = ivory;
	trail.ZIndex = fill.ZIndex;
	fill.ZIndex += 1;
	trail.Parent = fill.Parent;
	let last = -1;
	let motion: Tween | undefined;
	return (hum: Humanoid, own: boolean, reset = false) => {
		const ratio = math.clamp(math.max(0, hum.Health) / math.max(hum.MaxHealth, 1), 0, 1);
		fill.BackgroundColor3 = own && ratio <= 0.25 ? red : own && ratio <= 0.5 ? YELLOW : tint;
		fill.Size = UDim2.fromScale(ratio, 1);
		motion?.Cancel();
		if (!reset && ratio < last) {
			motion = tweens.Create(trail, new TweenInfo(0.38, Enum.EasingStyle.Quad), { Size: fill.Size });
			motion.Play();
		} else trail.Size = fill.Size;
		last = ratio;
	};
}

// Stagger simultaneous damage labels for clustered targets.
const recent: { x: number; y: number; at: number }[] = [];
function floating(root: Instance, amount: number, position?: Vector3, shield = false): void {
	const cam = world.CurrentCamera;
	let pos = UDim2.fromScale(0.42, 0.64);
	if (position && cam) {
		const [point, visible] = cam.WorldToScreenPoint(position.add(new Vector3(0, 2, 0)));
		if (!visible) return;
		const x = math.clamp(point.X, 46, math.max(46, cam.ViewportSize.X - 46));
		let y = math.max(100, point.Y);
		const now = os.clock();
		while (recent.size() > 0 && now - recent[0].at > 0.32) recent.shift();
		for (let slot = 0; slot < 5 && recent.some(v => math.abs(v.x - x) < 48 && math.abs(v.y - y) < 26); slot++) {
			y += point.Y < 190 ? 28 : -28;
		}
		recent.push({ x, y, at: now });
		pos = UDim2.fromOffset(x, y);
	}
	// Touch: a number that would lie under the advisor card goes just above it.
	const card = game.GetService("UserInputService").TouchEnabled ? shownGuideCard(me.FindFirstChild("PlayerGui")) : undefined;
	if (card && root.IsA("GuiObject")) {
		const at = card.AbsolutePosition.sub(root.AbsolutePosition);
		const x = pos.X.Scale * root.AbsoluteSize.X + pos.X.Offset;
		const y = pos.Y.Scale * root.AbsoluteSize.Y + pos.Y.Offset;
		const half = shield ? 62 : 47;
		if (x + half > at.X && x - half < at.X + card.AbsoluteSize.X && y + 15 > at.Y && y - 15 < at.Y + card.AbsoluteSize.Y) {
			pos = UDim2.fromOffset(x, at.Y - 17);
		}
	}
	const label = outlined(root, shield ? `護盾 -${math.ceil(amount)}` : `−${math.ceil(amount)}`, shield ? 21 : 24,
		UDim2.fromOffset(shield ? 124 : 94, 30), pos, shield ? Color3.fromRGB(184, 228, 255) : position ? YELLOW : red);
	label.AnchorPoint = new Vector2(0.5, 0.5);
	label.ZIndex = 9;
	const rise = tweens.Create(label, new TweenInfo(0.76, Enum.EasingStyle.Quad, Enum.EasingDirection.In), {
		Position: pos.add(UDim2.fromOffset(0, -42)), TextTransparency: 1,
	});
	rise.Play();
	const line = label.FindFirstChildOfClass("UIStroke");
	if (line) tweens.Create(line, new TweenInfo(0.76, Enum.EasingStyle.Quad, Enum.EasingDirection.In), { Transparency: 1 }).Play();
	game.GetService("Debris").AddItem(label, 0.8);
}

export function mountBattleHud(gui: ScreenGui, remotes: FieldRemotes): void {
	const root = frame(gui, UDim2.fromScale(1, 1), UDim2.fromOffset(0, 0), ink, 1);
	root.Name = "Status";
	// The lord: a round face with a thin health bar and a thinner experience bar. No board.
	const lord = frame(root, UDim2.fromOffset(200, 54), UDim2.fromOffset(EDGE, TOP), ink, 1);
	lord.Name = "Lord";
	const health = slimBar(lord, "Health", 16, GREEN);
	const xpBar = slimBar(lord, "Experience", 7, YELLOW);
	const xp = xpBar.fill;
	const portrait = new Instance("ImageLabel");
	portrait.Name = "Face";
	portrait.BackgroundColor3 = Color3.fromRGB(255, 201, 40);
	portrait.Image = `rbxthumb://type=AvatarHeadShot&id=${me.UserId}&w=150&h=150`;
	portrait.ZIndex = 4;
	new Instance("UICorner", portrait).CornerRadius = new UDim(0.5, 0);
	const ring = new Instance("UIStroke", portrait);
	ring.Color = OUTLINE;
	ring.Thickness = 3;
	portrait.Parent = lord;
	const level = outlined(lord, "", 16, UDim2.fromOffset(60, 20), UDim2.fromOffset(0, 0));
	level.Name = "Level";
	level.TextXAlignment = Enum.TextXAlignment.Left;
	function refreshXp(): void {
		const lv = me.GetAttribute("LordLevel");
		const amount = me.GetAttribute("LordXp");
		if (!typeIs(lv, "number") || !typeIs(amount, "number")) return;
		const full = lv >= LORD_MAX_LEVEL;
		const required = xpToNext(lv);
		level.Text = "Lv." + lv;
		const ratio = full ? 1 : math.clamp(amount / required, 0, 1);
		tweens.Create(xp, new TweenInfo(0.25), { Size: UDim2.fromScale(ratio, 1) }).Play();
	}
	me.GetAttributeChangedSignal("LordLevel").Connect(refreshXp);
	me.GetAttributeChangedSignal("LordXp").Connect(refreshXp);
	refreshXp();
	mountLordStatsPanel(root, lord);
	// The target: its name over one bar. The capture hint only appears once it is close to earned.
	const enemy = frame(root, UDim2.fromOffset(200, 40), UDim2.fromOffset(0, TOP), ink, 1);
	enemy.Name = "Target";
	const enemyName = outlined(enemy, "", 20, new UDim2(1, 0, 0, 24), UDim2.fromOffset(0, -2));
	enemyName.ZIndex = 4;
	const enemyBar = slimBar(enemy, "Health", 14, red);
	enemyBar.rail.Position = UDim2.fromOffset(0, 20);
	const progress = new Map<Model, number>();
	const capture = outlined(enemy, "", 19, new UDim2(1, 0, 0, 22), UDim2.fromOffset(0, 37), YELLOW);
	capture.Name = "Capture";
	const wallet = frame(root, UDim2.fromOffset(158, 50), new UDim2(1, -EDGE, 0, TOP - 2), ink, 1);
	wallet.Name = "Gold";
	wallet.AnchorPoint = new Vector2(1, 0);
	const coin = hudIcon(wallet, "coin", 40, UDim2.fromOffset(0, 0));
	const amount = outlined(wallet, "—", 26, UDim2.fromOffset(110, 28), UDim2.fromOffset(0, 0));
	amount.Name = "Coins";
	const rate = outlined(wallet, "", 15, UDim2.fromOffset(110, 18), UDim2.fromOffset(0, 0), YELLOW);
	amount.TextXAlignment = rate.TextXAlignment = Enum.TextXAlignment.Left;
	/** Coin and digits hug the right edge, however long the number is. */
	function fitWallet(): void {
		const size = root.AbsoluteSize;
		const compact = isCompact(size);
		const side = compact ? 32 : 40;
		amount.TextSize = compact ? 21 : 26;
		rate.TextSize = compact ? 14 : 15;
		coin.Size = UDim2.fromOffset(side, side);
		coin.Position = UDim2.fromOffset(0, compact ? 3 : 4);
		amount.Position = UDim2.fromOffset(side + 7, 0);
		rate.Position = UDim2.fromOffset(side + 7, compact ? 21 : 27);
		wallet.Size = UDim2.fromOffset(side + 10 + math.ceil(math.max(amount.TextBounds.X, rate.TextBounds.X)), compact ? 40 : 48);
	}
	for (const words of [amount, rate]) words.GetPropertyChangedSignal("TextBounds").Connect(fitWallet);
	function coins(): void {
		const gold = me.GetAttribute("HudGold");
		if (typeIs(gold, "number")) {
			amount.Text = commas(gold);
			rate.Text = `+${me.GetAttribute("HudIncome") ?? 0}/分`;
		}
	}
	for (const attr of ["HudIncome", "HudGold"]) me.GetAttributeChangedSignal(attr).Connect(coins);
	coins();
	const updateSelf = meter(health.fill, GREEN);
	const updateTarget = meter(enemyBar.fill, red);
	let target: Humanoid | undefined;
	let expires = 0;
	function layout(): void {
		const size = root.AbsoluteSize;
		if (size.X <= 0) return;
		const compact = isCompact(size);
		const { face, bar, width } = lordSize(size);
		lord.Size = UDim2.fromOffset(width, face);
		portrait.Size = UDim2.fromOffset(face, face);
		health.rail.Position = UDim2.fromOffset(face - 8, compact ? 7 : 9);
		health.rail.Size = UDim2.fromOffset(bar, compact ? 14 : 16);
		xpBar.rail.Position = UDim2.fromOffset(face - 8, compact ? 28 : 32);
		xpBar.rail.Size = UDim2.fromOffset(bar - 42, 6);
		level.TextSize = compact ? 14 : 16;
		level.Position = UDim2.fromOffset(face + bar - 44, compact ? 21 : 25);
		fitWallet();
		wallet.Visible = me.GetAttribute("InTutorial") !== true && !(isPortrait(size) && target);
		const spot = targetPlace(size);
		enemy.Position = UDim2.fromOffset(spot.x, spot.y);
		enemyName.TextSize = compact ? 18 : 21;
		// The banner of the trial lessons sits in the same place; the name plate over the enemy shows its health.
		enemy.Visible = target !== undefined && me.GetAttribute("TutorialFight") !== true;
		const model = target?.Parent;
		const fraction = model?.GetAttribute("EnemyKind") === "general" ? progress.get(model as Model) ?? 0 : 0;
		capture.Visible = fraction >= CAPTURE_HINT;
		capture.Text = fraction >= 1 ? "打倒就能捕捉！" : "快能捕捉了！";
		capture.TextColor3 = fraction >= 1 ? GREEN : YELLOW;
		enemy.Size = UDim2.fromOffset(spot.w, capture.Visible ? 60 : 38);
		reportBottom("target", enemy.Visible ? spot.y + enemy.Size.Y.Offset : 0);
	}
	root.GetPropertyChangedSignal("AbsoluteSize").Connect(layout);
	me.GetAttributeChangedSignal("InTutorial").Connect(layout);
	layout();
	let links: RBXScriptConnection[] = [];
	function focus(hum?: Humanoid): void {
		if (target === hum) return;
		for (const c of links) c.Disconnect();
		links = [];
		target = hum;
		layout();
		if (!hum) return;
		enemyName.Text = hum.DisplayName;
		updateTarget(hum, false, true);
		const refresh = () => updateTarget(hum, false);
		links.push(hum.HealthChanged.Connect(refresh), hum.GetPropertyChangedSignal("MaxHealth").Connect(refresh));
	}
	getCityRemotes().CaptureProgress.OnClientEvent.Connect((model: Model | undefined, fraction: number) => {
		const hum = model?.FindFirstChildOfClass("Humanoid");
		if (!model || !hum || hum.Health <= 0) return;
		if (!progress.has(model)) model.Destroying.Once(() => progress.delete(model));
		progress.set(model, fraction);
		if (!gui.Enabled) return;
		expires = os.clock() + 5;
		if (target === hum) layout();
		else focus(hum);
	});
	remotes.Hit.OnClientEvent.Connect((model: Model | undefined, damage: number, point: Vector3, ...rest: unknown[]) => {
		// rest[5] is the amount the lord's shield absorbed (enemyWeapon.ts npcHit).
		const absorbed = rest[5];
		if (gui.Enabled && model && model === me.Character && typeIs(absorbed, "number") && absorbed > 0 && absorbed < math.huge) floating(root, absorbed, point, true);
		if (!gui.Enabled || (model && model === me.Character)) return; // HealthChanged already shows incoming damage.
		if (damage <= 0) return; // A sword wave on a thief: feedback only.
		floating(root, damage, point);
		const hum = model?.FindFirstChildOfClass("Humanoid");
		if (!hum || hum.Health <= 0) return;
		// Keep the primary target stable across simultaneous area hits.
		if (target && target !== hum && target.Health > 0) {
			// Keep the general's progress visible through splash hits on nearby guards.
			if (target.Parent?.GetAttribute("EnemyKind") === "general" && model?.GetAttribute("EnemyKind") !== "general" && expires > os.clock()) return;
			if (expires - os.clock() > 4.85) return;
		}
		expires = os.clock() + 5;
		focus(hum);
	});
	let connections: RBXScriptConnection[] = [];
	function unbind(): void {
		for (const c of connections) c.Disconnect();
		connections = [];
		lord.Visible = false;
		focus();
	}
	function bind(character: Model): void {
		unbind();
		const hum = character.WaitForChild("Humanoid", 10) as Humanoid | undefined;
		if (!hum || character !== me.Character) return;
		lord.Visible = true;
		let hp = hum.Health;
		updateSelf(hum, true, true);
		connections.push(hum.HealthChanged.Connect((current) => {
			if (current < hp && gui.Enabled) {
				floating(root, hp - current);
				cue(current <= 0 ? "down" : "punch");
			}
			hp = current;
			updateSelf(hum, true);
			if (current <= 0) focus();
		}), hum.GetPropertyChangedSignal("MaxHealth").Connect(() => updateSelf(hum, true)));
	}
	me.CharacterAdded.Connect(bind);
	me.CharacterRemoving.Connect(unbind);
	if (me.Character) task.spawn(bind, me.Character);
	pcall(() => game.GetService("StarterGui").SetCoreGuiEnabled(Enum.CoreGuiType.Health, false));
	watchPlates(root, () => target);
	task.spawn(() => {
		while (gui.Parent) {
			if (target && (!gui.Enabled || !target.IsDescendantOf(world) || target.Health <= 0 || os.clock() >= expires)) focus();
			task.wait(0.2);
		}
	});
}

function watchPlates(root: Frame, current: () => Humanoid | undefined): void {
	const plates = new Set<BillboardGui>();
	function add(item: Instance): void {
		if (item.IsA("BillboardGui")) plates.add(item);
	}
	tags.GetInstanceAddedSignal("FieldEnemyPlate").Connect(add);
	tags.GetInstanceRemovedSignal("FieldEnemyPlate").Connect((item) => plates.delete(item as BillboardGui));
	for (const item of tags.GetTagged("FieldEnemyPlate")) add(item);
	task.spawn(() => {
		while (root.Parent) {
			const cam = world.CurrentCamera;
			if (cam) {
				const occupied: { x: number; y: number; w: number; h: number }[] = [];
				for (const item of root.GetChildren()) {
					if (!item.IsA("Frame") || !item.Visible) continue;
					const size = item.AbsoluteSize;
					const pos = item.AbsolutePosition.sub(root.AbsolutePosition).add(size.mul(0.5));
					occupied.push({ x: pos.X, y: pos.Y, w: size.X / 2, h: size.Y / 2 });
				}
				const compact = root.AbsoluteSize.Y < 440 || root.AbsoluteSize.X < 800;
				for (const plate of plates) {
					const head = plate.Adornee;
					if (!head?.IsA("BasePart")) continue;
					const dist = head.Position.sub(cam.CFrame.Position).Magnitude;
					const active = current()?.Parent === head.Parent;
					const factor = compact ? (active || dist < 28 ? 0.94 : 0.76) : (active || dist < 40 ? 1.35 : 1);
					if (dist > 100) continue;
					const scale = plate.FindFirstChildOfClass("UIScale");
					if (scale && math.abs(scale.Scale - factor) > 0.001) {
						scale.Scale = factor;
						plate.Size = UDim2.fromOffset(170 * factor, 44 * factor);
					}
					// SizeOffset uses billboard dimensions. Stack nearby labels without moving the NPC.
					let max = active ? 90 : compact ? 45 : 60;
					let row = 0;
					if (dist <= max && plate.Enabled) {
						const [at, visible] = cam.WorldToScreenPoint(head.Position.add(plate.StudsOffsetWorldSpace));
						if (visible) {
							const w = 85 * factor;
							const h = 22 * factor;
							while (row < 3) {
								const y = at.Y - row * 2 * h;
								if (y < h) break;
								if (!occupied.some((b) => math.abs(at.X - b.x) < w + b.w && math.abs(y - b.y) < h + b.h - 1)) {
									occupied.push({ x: at.X, y, w, h });
									break;
								}
								row++;
							}
							if (row === 3 || at.Y - row * 2 * h < h) max = 1;
						}
					}
					if (plate.SizeOffset.Y !== row) plate.SizeOffset = new Vector2(0, row);
					if (plate.MaxDistance !== max) plate.MaxDistance = max;
				}
			}
			task.wait(0.15);
		}
	});
	function watch(other: Player): void {
		const own = other === me;
		const TITLE_LINE = 16;
		function attach(model: Model): void {
			const head = model.WaitForChild("Head", 10);
			const hum = model.WaitForChild("Humanoid", 10) as Humanoid | undefined;
			if (!head?.IsA("BasePart") || !hum || model !== other.Character) return;
			const plate = new Instance("BillboardGui");
			plate.Name = "LordPlate";
			plate.Size = UDim2.fromOffset(132, 34);
			plate.StudsOffsetWorldSpace = new Vector3(0, 2, 0);
			plate.MaxDistance = 54;
			plate.LightInfluence = 0;
			plate.Adornee = head;
			plate.Parent = head;
			if (!own) hum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None;
			const name = caption(plate, other.DisplayName, UDim2.fromOffset(132, 21), UDim2.fromOffset(0, 0), 16);
			name.TextStrokeTransparency = 0;
			registerName(plate, name);
			// The title is a child of the name, so labelPriority hides both together.
			const titleLine = outlined(name, "", 15, UDim2.fromOffset(132, TITLE_LINE), UDim2.fromOffset(0, -TITLE_LINE), YELLOW);
			const rail = frame(plate, UDim2.fromOffset(112, 7), UDim2.fromOffset(10, 23), ink, 0);
			rail.Visible = !own;
			const fill = frame(rail, UDim2.fromScale(1, 1), UDim2.fromOffset(0, 0), jade, 0);
			function refresh(): void {
				const thief = me.GetAttribute("TrackedHolder") === other.UserId;
				const invader = me.GetAttribute("SiegeFoe") === other.UserId;
				name.Text = thief ? `奪將者 · ${other.DisplayName}` : invader ? `入侵者 · ${other.DisplayName}` : other.DisplayName;
				name.TextColor3 = thief || invader ? Color3.fromRGB(255, 146, 112) : ivory;
				fill.BackgroundColor3 = thief || invader ? red : Color3.fromRGB(98, 188, 246);
				fill.Size = UDim2.fromScale(math.clamp(hum!.Health / math.max(1, hum!.MaxHealth), 0, 1), 1);
			}
			function relayout(): void {
				const title = other.GetAttribute(TITLE_ATTRIBUTE);
				const lift = title !== undefined ? TITLE_LINE : 0;
				titleLine.Text = typeIs(title, "string") ? title : "";
				titleLine.Visible = lift > 0;
				// The plate grows upward only: the name and the bar keep their place on screen.
				plate.Size = UDim2.fromOffset(132, 34 + lift);
				plate.SizeOffset = new Vector2(0, lift / 2 / (34 + lift));
				name.Position = UDim2.fromOffset(0, lift);
				rail.Position = UDim2.fromOffset(10, 23 + lift);
				// Roblox does not draw your own name, so your own plate shows only while you have the title.
				if (own) plate.Enabled = lift > 0;
			}
			relayout();
			const links = [other.GetAttributeChangedSignal(TITLE_ATTRIBUTE).Connect(relayout)];
			if (!own) {
				refresh();
				links.push(
					me.GetAttributeChangedSignal("TrackedHolder").Connect(refresh),
					me.GetAttributeChangedSignal("SiegeFoe").Connect(refresh),
					hum.HealthChanged.Connect(refresh),
					hum.GetPropertyChangedSignal("MaxHealth").Connect(refresh),
				);
			}
			plate.Destroying.Connect(() => links.forEach((link) => link.Disconnect()));
		}
		other.CharacterAdded.Connect(attach);
		if (other.Character) task.spawn(attach, other.Character);
	}
	players.PlayerAdded.Connect(watch);
	for (const other of players.GetPlayers()) watch(other);
}
