import { play as cue } from "./sfx";
import { LORD_MAX_LEVEL, xpToNext } from "shared/rank";
import { getCityRemotes } from "shared/cityNet";
import type { FieldRemotes } from "shared/fieldNet";
import { lordWidth, reportBottom, walletWidth } from "./hudLayout";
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
const red = Color3.fromRGB(244, 82, 62);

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

export function styleSkill(b: TextButton, ultimate: boolean): UIStroke {
	b.Font = Enum.Font.GothamBold;
	b.TextStrokeTransparency = 0.4;
	const limit = new Instance("UITextSizeConstraint");
	limit.MaxTextSize = ultimate ? 18 : 21;
	limit.Parent = b;
	const stroke = new Instance("UIStroke");
	stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
	stroke.Thickness = ultimate ? 3 : 2;
	stroke.Color = brass;
	stroke.Parent = b;
	shade(b);
	return stroke;
}

function panel(root: Instance, name: string, x: number, align: number, color: Color3): Frame {
	const box = frame(root, UDim2.fromOffset(200, 52), new UDim2(align, x, 0, 7), ink, 0.06);
	box.Name = name;
	box.AnchorPoint = new Vector2(align, 0);
	trim(box, 10, color);
	shade(box);
	return box;
}

function meter(box: Frame, left: number, title: string, tint: Color3) {
	const name = caption(box, title, new UDim2(0.56, -left * 0.56, 0, 21), UDim2.fromOffset(left, 5), 17);
	name.TextXAlignment = Enum.TextXAlignment.Left;
	name.Name = "Title";
	const value = caption(box, "", new UDim2(0.44, -left * 0.44 - 7, 0, 20), new UDim2(1, -8, 0, 6), 15);
	value.Name = "Amount";
	value.AnchorPoint = new Vector2(1, 0);
	value.TextXAlignment = Enum.TextXAlignment.Right;
	const ownPanel = box.Name === "Lord";
	const rail = frame(box, new UDim2(1, -left - 9, 0, ownPanel ? 8 : 13), UDim2.fromOffset(left, ownPanel ? 24 : 31), Color3.fromRGB(65, 42, 48), 0);
	trim(rail, 3, Color3.fromRGB(106, 91, 75)).Thickness = 1;
	const trail = frame(rail, UDim2.fromScale(1, 1), UDim2.fromOffset(0, 0), ivory, 0);
	const fill = frame(rail, UDim2.fromScale(1, 1), UDim2.fromOffset(0, 0), tint, 0);
	fill.Name = "Health";
	shade(fill);
	for (let i = 1; i < 4; i++) frame(rail, new UDim2(0, 1, 1, 0), UDim2.fromScale(i / 4, 0), ink, 0.45);
	let last = -1;
	let motion: Tween | undefined;
	return (hum: Humanoid, own: boolean, reset = false) => {
		const hp = math.max(0, hum.Health);
		const ratio = math.clamp(hp / math.max(hum.MaxHealth, 1), 0, 1);
		const low = own && ratio <= 0.25;
		name.Text = own ? (low ? "危險" : title) : hum.DisplayName;
		value.Text = own ? `${math.ceil(hp)}/${math.ceil(hum.MaxHealth)}` : `${math.ceil(ratio * 100)}%`;
		value.TextColor3 = low ? Color3.fromRGB(255, 128, 104) : ivory;
		fill.BackgroundColor3 = low ? red : own && ratio <= 0.5 ? brass : tint;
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
function floating(root: Instance, amount: number, position?: Vector3): void {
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
	const label = caption(root, `−${math.ceil(amount)}`, UDim2.fromOffset(94, 30), pos, 24, position ? brass : red);
	label.AnchorPoint = new Vector2(0.5, 0.5);
	label.TextStrokeTransparency = 0;
	label.ZIndex = 9;
	const rise = tweens.Create(label, new TweenInfo(0.76, Enum.EasingStyle.Quad, Enum.EasingDirection.In), {
		Position: pos.add(UDim2.fromOffset(0, -42)), TextTransparency: 1, TextStrokeTransparency: 1,
	});
	rise.Play();
	game.GetService("Debris").AddItem(label, 0.8);
}

export function mountBattleHud(gui: ScreenGui, remotes: FieldRemotes): void {
	const root = frame(gui, UDim2.fromScale(1, 1), UDim2.fromOffset(0, 0), ink, 1);
	root.Name = "Status";
	const lord = panel(root, "Lord", 9, 0, brass);
	const portrait = new Instance("ImageLabel");
	portrait.Size = UDim2.fromOffset(29, 29);
	portrait.Position = UDim2.fromOffset(12, 4);
	portrait.BackgroundColor3 = Color3.fromRGB(68, 55, 49);
	portrait.Image = `rbxthumb://type=AvatarHeadShot&id=${me.UserId}&w=150&h=150`;
	trim(portrait, 20, brass);
	portrait.Parent = lord;

	const level = caption(lord, "", UDim2.fromOffset(48, 18), UDim2.fromOffset(3, 34), 15, brass);
	level.Name = "Level";
	const bar = frame(lord, new UDim2(1, -63, 0, 14), UDim2.fromOffset(54, 36), Color3.fromRGB(42, 37, 51), 0);
	trim(bar, 3, Color3.fromRGB(133, 102, 53)).Thickness = 1;
	const xp = frame(bar, UDim2.fromScale(0, 1), UDim2.fromScale(0, 0), brass, 0);
	shade(xp);
	const progressText = caption(bar, "", UDim2.fromScale(1, 1), UDim2.fromScale(0, 0), 13);
	progressText.Name = "Experience";
	progressText.TextStrokeTransparency = 0;
	function refreshXp(): void {
		const lv = me.GetAttribute("LordLevel");
		const amount = me.GetAttribute("LordXp");
		if (!typeIs(lv, "number") || !typeIs(amount, "number")) return;
		const full = lv >= LORD_MAX_LEVEL;
		const required = xpToNext(lv);
		level.Text = "Lv." + lv;
		progressText.Text = full ? "已滿級" : `經驗 ${amount} / ${required}`;
		const ratio = full ? 1 : math.clamp(amount / required, 0, 1);
		tweens.Create(xp, new TweenInfo(0.25), { Size: UDim2.fromScale(ratio, 1) }).Play();
	}
	me.GetAttributeChangedSignal("LordLevel").Connect(refreshXp);
	me.GetAttributeChangedSignal("LordXp").Connect(refreshXp);
	refreshXp();
	const enemy = panel(root, "Target", 0, 0.5, Color3.fromRGB(207, 95, 68));
	const progress = new Map<Model, number>();
	const capture = frame(enemy, new UDim2(1, -18, 0, 29), UDim2.fromOffset(9, 51), ink, 1);
	capture.Name = "Capture";
	const status = caption(capture, "", new UDim2(1, 0, 0, 23), UDim2.fromOffset(0, -3), 19, ivory);
	const track = frame(capture, new UDim2(1, 0, 0, 5), UDim2.fromOffset(0, 23), Color3.fromRGB(62, 71, 85), 0);
	const earned = frame(track, UDim2.fromScale(0, 1), UDim2.fromOffset(0, 0), jade, 0);
	const wallet = panel(root, "Gold", -9, 1, brass);
	const amount = caption(wallet, "金幣 —", new UDim2(1, -10, 0, 23), UDim2.fromOffset(5, 4), 19, brass);
	amount.Name = "Coins";
	const rate = caption(wallet, "", new UDim2(1, -10, 0, 18), UDim2.fromOffset(5, 29), 14);
	function coins(): void {
		const gold = me.GetAttribute("HudGold");
		if (typeIs(gold, "number")) {
			amount.Text = `金幣 ${gold}`;
			rate.Text = `每分鐘 +${me.GetAttribute("HudIncome") ?? 0}`;
		}
	}
	for (const attr of ["HudIncome", "HudGold"]) me.GetAttributeChangedSignal(attr).Connect(coins);
	coins();
	const updateSelf = meter(lord, 54, "主公", jade);
	const updateTarget = meter(enemy, 10, "", red);
	let target: Humanoid | undefined;
	let expires = 0;
	function layout(): void {
		const w = root.AbsoluteSize.X;
		if (w <= 0) return;
		const narrow = w < 560;
		lord.Size = UDim2.fromOffset(lordWidth(w), 54);
		wallet.Size = UDim2.fromOffset(walletWidth(w), 52);
		wallet.Visible = me.GetAttribute("InTutorial") !== true && !(narrow && target);
		enemy.Size = UDim2.fromOffset(math.min(246, math.floor(w * (narrow ? 0.47 : 0.33)) - 16), 52);
		enemy.AnchorPoint = new Vector2(narrow ? 1 : 0.5, 0);
		enemy.Position = new UDim2(narrow ? 1 : 0.54, narrow ? -9 : 0, 0, 7);
		enemy.Visible = target !== undefined;
		const model = target?.Parent;
		capture.Visible = model?.GetAttribute("EnemyKind") === "general";
		if (capture.Visible && model) {
			const fraction = progress.get(model as Model) ?? 0;
			enemy.Size = UDim2.fromOffset(enemy.Size.X.Offset, 87);
			status.Text = fraction >= 1 ? "✓ 已取得捕捉資格" : "捕捉資格";
			status.TextColor3 = fraction >= 1 ? jade : ivory;
			earned.Size = UDim2.fromScale(fraction, 1);
		}
		reportBottom("target", enemy.Visible ? 7 + enemy.Size.Y.Offset : 0);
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
	remotes.Hit.OnClientEvent.Connect((model: Model | undefined, damage: number, point: Vector3) => {
		if (!gui.Enabled || (model && model === me.Character)) return; // HealthChanged already shows incoming damage.
		floating(root, damage, point);
		const hum = model?.FindFirstChildOfClass("Humanoid");
		if (!hum || hum.Health <= 0) return;
		// Keep the primary target stable across simultaneous area hits.
		if (target && target !== hum && target.Health > 0) {
			// Keep the general's progress visible through splash hits on nearby guards.
			if (capture.Visible && model?.GetAttribute("EnemyKind") !== "general" && expires > os.clock()) return;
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
					let max = compact && !active ? 58 : 90;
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
		if (other === me) return;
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
			hum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None;
			const name = caption(plate, other.DisplayName, UDim2.fromOffset(132, 21), UDim2.fromOffset(0, 0), 16);
			name.TextStrokeTransparency = 0;
			const rail = frame(plate, UDim2.fromOffset(112, 7), UDim2.fromOffset(10, 23), ink, 0);
			const fill = frame(rail, UDim2.fromScale(1, 1), UDim2.fromOffset(0, 0), jade, 0);
			function refresh(): void {
				const thief = me.GetAttribute("TrackedHolder") === other.UserId;
				name.Text = thief ? `奪將者 · ${other.DisplayName}` : other.DisplayName;
				name.TextColor3 = thief ? Color3.fromRGB(255, 146, 112) : ivory;
				fill.BackgroundColor3 = thief ? red : Color3.fromRGB(98, 188, 246);
				fill.Size = UDim2.fromScale(math.clamp(hum!.Health / math.max(1, hum!.MaxHealth), 0, 1), 1);
			}
			refresh();
			const a = me.GetAttributeChangedSignal("TrackedHolder").Connect(refresh);
			const b = hum.HealthChanged.Connect(refresh);
			const c = hum.GetPropertyChangedSignal("MaxHealth").Connect(refresh);
			plate.Destroying.Connect(() => { a.Disconnect(); b.Disconnect(); c.Disconnect(); });
		}
		other.CharacterAdded.Connect(attach);
		if (other.Character) task.spawn(attach, other.Character);
	}
	players.PlayerAdded.Connect(watch);
	for (const other of players.GetPlayers()) watch(other);
}
