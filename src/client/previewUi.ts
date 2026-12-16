import { isCreator } from "shared/creator";
import { LORD_CLASSES } from "shared/loadout";
import { GEAR, gearById, parseGearId, TIER_INFO } from "shared/equipment";
import { LORD_SPEAR_TICKS, LORD_SWORD_TICKS, PUNCH_TICKS, TICK_HZ } from "shared/combat/constants";
import { getRemotes, type LordWeapon } from "shared/net";
import type { OutfitId } from "shared/outfits";
import { getProfileRemotes, type Profile } from "shared/profileTypes";
import { canPickOutfit } from "./outfitGate";
import type { AttackVariant } from "./bladeAttack";
import { createGearTuner } from "./gearTuner";
import { button, frame, GOLD, text } from "./ui";
import { createPreviewStage, type Outfit } from "./previewStage";
const Players = game.GetService("Players");

const Input = game.GetService("UserInputService");
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");

const PANEL = Color3.fromRGB(21, 27, 38);
const BUTTON = Color3.fromRGB(49, 60, 79);
const SELECTED = Color3.fromRGB(121, 79, 32);
const POINTER = Enum.UserInputType;

function action(parent: Instance, title: string, size: UDim2, position: UDim2, onClick: () => void): TextButton {
	const control = button(parent, title, size, position, BUTTON);
	control.Activated.Connect(onClick);
	return control;
}

export function openLookPreview(playerGui: PlayerGui, onClose: () => void): (() => void) | undefined {
	if (!canPickOutfit() || Workspace.GetAttribute("ShowroomActive") === true) return undefined;

	const stage = createPreviewStage();
	const gui = new Instance("ScreenGui");
	gui.Name = "LookPreviewGui";
	gui.DisplayOrder = 50;
	gui.ResetOnSpawn = false;
	gui.ScreenInsets = Enum.ScreenInsets.DeviceSafeInsets;
	gui.Parent = playerGui;

	const hidden = new Map<ScreenGui, boolean>();
	const hide = (child: Instance): void => {
		if (child === gui || !child.IsA("ScreenGui") || hidden.has(child)) return;
		hidden.set(child, child.Enabled);
		child.Enabled = false;
	};
	const connections = [playerGui.ChildAdded.Connect((child) => {
		// Entrance effects create their own temporary banner after the preview opens.
		if (child.Name !== "LookFxBanner") hide(child);
	})];
	playerGui.GetChildren().forEach(hide);
	let closed = false;
	const close = (): void => {
		if (closed) return;
		closed = true;
		connections.forEach((connection) => connection.Disconnect());
		gearTuner.destroy();
		stage.destroy();
		gui.Destroy();
		for (const [screen, enabled] of hidden) {
			if (screen.Parent !== undefined) screen.Enabled = enabled;
		}
		onClose();
	};

	let outfit: Outfit = "none";
	/** The selected gear item (裝備), or undefined. Gear and outfits are mutually exclusive. */
	let gearId: string | undefined;
	const lordClass = LORD_CLASSES[0];
	let running = false;
	let attackWeapon: LordWeapon = "sword";
	let attackSpeed = 1;
	let repeating = false;
	let repeatTicks = 0;
	let pointer: InputObject | undefined;
	let drag: ((x: number) => void) | undefined;
	// Ownership from the profile. An item you do not own still previews; only 穿上出戰 needs ownership. Studio owns all.
	let ownedOutfits: OutfitId[] = [];
	let ownedGear: string[] = [];
	const ownsItem = (id: string): boolean => {
		if (RunService.IsStudio() || id === "none") return true;
		if (gearById(id) !== undefined) return ownedGear.includes(id);
		return isCreator(Players.LocalPlayer) || ownedOutfits.includes(id as OutfitId);
	};

	const startDrag = (input: InputObject, update: (x: number) => void): void => {
		if (pointer !== undefined || (input.UserInputType !== POINTER.MouseButton1 && input.UserInputType !== POINTER.Touch)) return;
		pointer = input;
		drag = update;
	};
	connections.push(Input.InputChanged.Connect((input) => {
		if (input === pointer || (pointer?.UserInputType === POINTER.MouseButton1 && input.UserInputType === POINTER.MouseMovement)) {
			drag?.(input.Position.X);
		}
	}));
	connections.push(Input.InputEnded.Connect((input) => {
		if (input !== pointer) return;
		pointer = undefined;
		drag = undefined;
	}));
	connections.push(Input.WindowFocusReleased.Connect(() => {
		pointer = undefined;
		drag = undefined;
	}));

	const dragArea = frame(gui, UDim2.fromScale(0.66, 0.8), UDim2.fromScale(0, 0.08), PANEL, 1);
	dragArea.Active = true;
	dragArea.InputBegan.Connect((input) => {
		let lastX = input.Position.X;
		startDrag(input, (x) => {
			stage.rotate(x - lastX);
			lastX = x;
		});
	});
	dragArea.InputChanged.Connect((input) => {
		if (input.UserInputType === POINTER.MouseWheel) stage.zoom(input.Position.Z);
	});

	const titleBar = frame(gui, UDim2.fromScale(0.65, 0.08), UDim2.fromScale(0, 0), PANEL, 0.1);
	const title = text(titleBar, "外觀試衣間", UDim2.fromScale(0.2, 0.66), UDim2.fromScale(0.02, 0.15));
	title.TextColor3 = GOLD;
	// Outfit toggles are mutually exclusive: pressing the active one returns to the original look.
	const selectOutfit = (id: Outfit): void => {
		pointer = undefined;
		drag = undefined;
		repeating = false;
		attackSpeed = 1;
		attackWeapon = "sword";
		stage.setAttackSpeed(1);
		gearId = undefined;
		outfit = id;
		stage.setOutfit(outfit);
		if (outfit === "none") stage.setAttackWeapon(attackWeapon);
		refreshMode();
	};
	const toggleOutfit = (id: Outfit): void => selectOutfit(outfit === id ? "none" : id);
	// Three preset buttons share the title row (the title is narrower so the row fits).
	const infernoButton = action(titleBar, "烈火戰神", UDim2.fromScale(0.13, 0.66), UDim2.fromScale(0.23, 0.15), () => toggleOutfit("inferno"));
	infernoButton.Name = "InfernoPreset";
	infernoButton.TextColor3 = GOLD;
	const lightningButton = action(titleBar, "閃電將軍", UDim2.fromScale(0.13, 0.66), UDim2.fromScale(0.37, 0.15), () => toggleOutfit("lightning"));
	lightningButton.Name = "LightningPreset";
	lightningButton.TextColor3 = GOLD;
	const galeButton = action(titleBar, "虎風將軍", UDim2.fromScale(0.13, 0.66), UDim2.fromScale(0.51, 0.15), () => toggleOutfit("gale"));
	galeButton.Name = "GalePreset";
	galeButton.TextColor3 = GOLD;
	// QA hook (Studio MCP can't click GUI): gui:SetAttribute("DebugOutfit", "lightning"|"inferno"|"gale"|"none"), ("DebugView", "front"|"side"|"back").
	gui.GetAttributeChangedSignal("DebugOutfit").Connect(() => {
		const id = gui.GetAttribute("DebugOutfit");
		if (id === "none" || id === "inferno" || id === "lightning" || id === "gale") {
			selectOutfit(id);
		}
	});
	gui.GetAttributeChangedSignal("DebugView").Connect(() => {
		const view = gui.GetAttribute("DebugView");
		if (view === "front" || view === "side" || view === "back") stage.setView(view);
	});
	// QA hook: gui:SetAttribute("DebugWeapon", "dragon_blade"|"thunder_spear"|"tiger_fan") swaps the weapon on the current outfit ("" or anything else = the outfit's own weapon).
	gui.GetAttributeChangedSignal("DebugWeapon").Connect(() => {
		const id = gui.GetAttribute("DebugWeapon");
		stage.setWeapon(typeIs(id, "string") && id !== "" ? id : undefined);
	});
	// QA hook: any change to ("DebugRefit") re-fits the current outfit gear from its templates.
	gui.GetAttributeChangedSignal("DebugRefit").Connect(() => {
		if (outfit === "none") return;
		const current = outfit;
		stage.refitOutfit();
		// Refit clears the gear that the outfit FX holds (helmet, shoulders), so re-equip to rebuild the FX.
		stage.setOutfit("none");
		stage.setOutfit(current);
	});
	action(titleBar, "離開（F8）", UDim2.fromScale(0.19, 0.66), UDim2.fromScale(0.79, 0.15), close);

	// Battle outfit or gear: 穿上出戰 sends the previewed gear id, else the outfit id, else "none" (takes it off) to the server (player attributes Gear / Outfit, session only).
	const OUTFIT_NAME: Record<Outfit, string> = { none: "無", inferno: "烈火將軍", lightning: "閃電將軍", gale: "虎風將軍" };
	const itemName = (id: string): string => {
		const gear = gearById(id);
		if (gear !== undefined) return gear.name;
		if (id === "inferno" || id === "lightning" || id === "gale") return OUTFIT_NAME[id];
		return "無";
	};
	const equippedLabel = text(gui, "出戰外裝：無", UDim2.fromScale(0.4, 0.04), UDim2.fromScale(0.01, 0.09));
	equippedLabel.TextColor3 = GOLD;
	equippedLabel.Name = "EquippedOutfit";
	const showWorn = (id: string): void => {
		equippedLabel.Text = `出戰外裝：${itemName(id)}`;
	};
	// The label takes the profile's worn item (see applyProfile), which is always fetched when the preview opens.
	let wornPending = true;
	const sendEquip = (id: string): void => {
		if (!ownsItem(id)) return;
		getRemotes().SetOutfit.FireServer(id);
		showWorn(id);
	};
	const equipButton = action(titleBar, "穿上出戰", UDim2.fromScale(0.12, 0.66), UDim2.fromScale(0.66, 0.15), () => sendEquip(gearId ?? outfit));
	equipButton.Name = "EquipOutfit";
	equipButton.TextColor3 = GOLD;
	const unownedHint = text(gui, "預覽中，未擁有（可在營帳套裝頁取得）", UDim2.fromScale(0.4, 0.035), UDim2.fromScale(0.01, 0.135));
	unownedHint.TextColor3 = GOLD;
	unownedHint.Name = "UnownedHint";
	unownedHint.Visible = false;
	// QA hook: gui:SetAttribute("DebugEquip", "lightning"|"inferno"|"gale"|"none"|<gear id>) equips that outfit or gear for battle without clicking.
	gui.GetAttributeChangedSignal("DebugEquip").Connect(() => {
		const id = gui.GetAttribute("DebugEquip");
		if (typeIs(id, "string") && (id === "none" || id === "inferno" || id === "lightning" || id === "gale" || gearById(id) !== undefined)) sendEquip(id);
	});

	const controls = frame(gui, UDim2.fromScale(0.65, 0.12), UDim2.fromScale(0, 0.88), PANEL, 0.1);
	const toolbar: TextButton[] = [];
	const control = (index: number, label: string, callback: () => void): TextButton => {
		const b = action(controls, label, new UDim2(), new UDim2(), callback);
		toolbar[index] = b;
		return b;
	};
	control(0, "正面", () => stage.setView("front"));
	control(1, "側面", () => stage.setView("side"));
	control(2, "背面", () => stage.setView("back"));
	control(3, "拉近", () => stage.zoom(1));
	control(4, "拉遠", () => stage.zoom(-1));
	const run = control(5, "跑步", () => {
		running = !running;
		stage.setRunning(running);
		run.Text = running ? "停下" : "跑步";
	});
	// QA hook: gui:SetAttribute("DebugRun", true|false) sets running the same way the 跑步 button does.
	gui.GetAttributeChangedSignal("DebugRun").Connect(() => {
		const value = gui.GetAttribute("DebugRun");
		if (!typeIs(value, "boolean")) return;
		running = value;
		stage.setRunning(running);
		run.Text = running ? "停下" : "跑步";
	});
	const entrance = control(6, "進場", () => { if (outfit !== "none" || gearId !== undefined) stage.play("entrance"); });
	const goal = control(7, "進球", () => { if (outfit !== "none" || gearId !== undefined) stage.play("goal"); });
	function attackOnce(): void {
		repeatTicks = 0;
		stage.play("attack");
	}
	const outfitAttack = control(8, "普攻", attackOnce);
	// QA hooks: gui:SetAttribute("DebugPlay", "attack"|"entrance"|"goal") plays that effect (set to "" first to repeat the same one);
	// ("DebugAttackPhase", 0..1) freezes the attack animation at that phase, a negative number resumes it.
	gui.GetAttributeChangedSignal("DebugPlay").Connect(() => {
		const effect = gui.GetAttribute("DebugPlay");
		if (effect === "attack") attackOnce();
		else if (effect === "entrance" || effect === "goal") stage.play(effect);
	});
	// 招式 button above 普攻: cycles the attack keyframe animation A -> B -> C. QA hook: ("DebugAttackAnim", "A"|"B"|"C").
	const VARIANTS: AttackVariant[] = ["A", "B", "C"];
	let variantIndex = 1;
	const variantButton = action(gui, "招式 B", UDim2.fromScale(0.065, 0.045), UDim2.fromScale(0.573, 0.83), () => {
		variantIndex = (variantIndex + 1) % VARIANTS.size();
		setVariant(VARIANTS[variantIndex]);
	});
	variantButton.Name = "AttackVariant";
	function setVariant(variant: AttackVariant): void {
		variantIndex = VARIANTS.indexOf(variant);
		stage.attackVariant(variant);
		variantButton.Text = `招式 ${variant}`;
	}
	gui.GetAttributeChangedSignal("DebugAttackAnim").Connect(() => {
		const variant = gui.GetAttribute("DebugAttackAnim");
		if (variant === "A" || variant === "B" || variant === "C") setVariant(variant);
	});
	gui.GetAttributeChangedSignal("DebugAttackPhase").Connect(() => {
		const phase = gui.GetAttribute("DebugAttackPhase");
		stage.freezeAttack(typeIs(phase, "number") && phase >= 0 ? phase : undefined);
	});
	text(controls, "拖曳旋轉 · 滾輪縮放", UDim2.fromScale(0.98, 0.26), UDim2.fromScale(0.01, 0.68));
	// Outfit-only fitting panel on the right side (sidebar is hidden in outfit mode).
	const gearTuner = createGearTuner(gui, stage);

	const sidebar = frame(gui, UDim2.fromScale(0.34, 1), UDim2.fromScale(0.66, 0), PANEL, 0.03);
	const sidebarTitle = text(sidebar, "裝備", UDim2.fromScale(0.9, 0.05), UDim2.fromScale(0.05, 0.02));
	sidebarTitle.TextColor3 = GOLD;
	const list = new Instance("ScrollingFrame");
	list.Position = UDim2.fromScale(0.025, 0.1);
	list.Size = UDim2.fromScale(0.95, 0.53);
	list.BackgroundTransparency = 1;
	list.BorderSizePixel = 0;
	list.CanvasSize = new UDim2();
	list.AutomaticCanvasSize = Enum.AutomaticSize.Y;
	list.ScrollingDirection = Enum.ScrollingDirection.Y;
	list.ScrollBarThickness = 5;
	list.Parent = sidebar;
	const layout = new Instance("UIListLayout");
	layout.Padding = new UDim(0, 5);
	layout.SortOrder = Enum.SortOrder.LayoutOrder;
	layout.Parent = list;
	const emptyLabel = text(sidebar, "目前沒有裝備", UDim2.fromScale(0.9, 0.06), UDim2.fromScale(0.05, 0.1));
	emptyLabel.Name = "NoGear";
	emptyLabel.Visible = false;
	const rows: { button: TextButton; id: string }[] = [];
	let shownKey = "";

	// Keep the preview controls outside the scrolling equipment list. On a paid
	// outfit only the weapon row remains, as a shortcut back to the ordinary lord.
	const attacks = frame(gui, UDim2.fromScale(0.34, 0.35), UDim2.fromScale(0.66, 0.65), PANEL, 0);
	attacks.Name = "AttackControls";
	const heading = text(attacks, "", UDim2.fromScale(0.94, 0.13), UDim2.fromScale(0.03, 0.01));
	heading.TextColor3 = GOLD;
	const weaponButtons = new Map<LordWeapon, TextButton>();
	const speedButtons = new Map<number, TextButton>();
	const durations: Record<LordWeapon, number> = { sword: LORD_SWORD_TICKS, spear: LORD_SPEAR_TICKS, fan: PUNCH_TICKS };
	function selectWeapon(kind: LordWeapon): void {
		if (outfit === "none" && kind === attackWeapon) return;
		repeating = false;
		outfit = "none";
		attackWeapon = kind;
		stage.setAttackWeapon(kind);
		stage.setAttackSpeed(attackSpeed);
		refreshMode();
	}
	function selectSpeed(speed: number): void {
		if (outfit !== "none") return;
		attackSpeed = speed;
		stage.setAttackSpeed(speed);
		refreshAttacks();
	}
	function setRepeat(enabled: boolean): void {
		if (outfit !== "none" || repeating === enabled) return;
		repeating = enabled;
		if (enabled) attackOnce();
		refreshAttacks();
	}
	function choice(index: number, y: number, label: string, callback: () => void): TextButton {
		return action(attacks, label, UDim2.fromScale(0.30, 0.235), UDim2.fromScale(0.03 + index * 0.32, y), callback);
	}
	const weapons: LordWeapon[] = ["sword", "spear", "fan"];
	weapons.forEach((kind, i) => {
		const b = choice(i, 0.17, ["刀・雙斬", "槍・突刺", "扇・風刃"][i], () => selectWeapon(kind));
		b.Name = `Attack_${kind}`;
		weaponButtons.set(kind, b);
	});
	[1, 0.5, 0.25].forEach((speed, i) => {
		const b = choice(i, 0.45, speed === 1 ? "正常速度" : `${speed} 倍`, () => selectSpeed(speed));
		b.Name = `Speed_${speed}`;
		speedButtons.set(speed, b);
	});
	const once = action(attacks, "攻擊", UDim2.fromScale(0.38, 0.235), UDim2.fromScale(0.03, 0.73), () => {
		setRepeat(false);
		attackOnce();
	});
	once.Name = "AttackOnce";
	const loop = action(attacks, "連續攻擊", UDim2.fromScale(0.54, 0.235), UDim2.fromScale(0.43, 0.73), () => setRepeat(!repeating));
	loop.Name = "AttackRepeat";
	function highlight(b: TextButton, selected: boolean): void {
		b.BackgroundColor3 = selected ? SELECTED : BUTTON;
		b.TextColor3 = selected ? GOLD : Color3.fromRGB(255, 255, 255);
	}
	function refreshAttacks(): void {
		const normal = outfit === "none";
		heading.Text = normal ? "主公試招" : "選武器切回主公";
		attacks.Position = normal ? UDim2.fromScale(0.66, 0.65) : UDim2.fromScale(0.01, 0.72);
		attacks.Size = UDim2.fromScale(0.34, normal ? 0.35 : 0.15);
		heading.Size = UDim2.fromScale(0.94, normal ? 0.13 : 0.32);
		for (const [kind, b] of weaponButtons) {
			b.Position = UDim2.fromScale(b.Position.X.Scale, normal ? 0.17 : 0.39);
			b.Size = UDim2.fromScale(0.30, normal ? 0.235 : 0.54);
			highlight(b, normal && kind === attackWeapon);
		}
		for (const [speed, b] of speedButtons) {
			b.Visible = normal;
			highlight(b, speed === attackSpeed);
		}
		once.Visible = normal;
		loop.Visible = normal;
		loop.Text = repeating ? "停止連打" : "連續攻擊";
		highlight(loop, repeating);
	}
	// One clock for the whole preview. A slow frame skips missed repeats instead
	// of queuing attacks, and changing speed keeps the current beat.
	connections.push(RunService.Heartbeat.Connect((dt) => {
		if (!repeating || closed) return;
		const period = durations[attackWeapon];
		repeatTicks += dt * TICK_HZ * attackSpeed;
		if (repeatTicks >= period) {
			repeatTicks %= period;
			stage.play("attack");
		}
	}));
	if (RunService.IsStudio()) {
		gui.GetAttributeChangedSignal("DebugAttackWeapon").Connect(() => {
			const kind = gui.GetAttribute("DebugAttackWeapon");
			if (kind === "sword" || kind === "spear" || kind === "fan") selectWeapon(kind);
		});
		gui.GetAttributeChangedSignal("DebugAttackSpeed").Connect(() => {
			const speed = gui.GetAttribute("DebugAttackSpeed");
			if (speed === 1 || speed === 0.5 || speed === 0.25) selectSpeed(speed);
		});
		gui.GetAttributeChangedSignal("DebugAttackRepeat").Connect(() => {
			const enabled = gui.GetAttribute("DebugAttackRepeat");
			if (typeIs(enabled, "boolean")) setRepeat(enabled);
		});
	}

	// One button per gear item whose GearMeshes.<id>_set exists right now, in GEAR order. Called again when a set appears.
	function rebuildGearRows(): void {
		const meshes = ReplicatedStorage.FindFirstChild("GearMeshes");
		const available = GEAR.filter((gear) => meshes?.FindFirstChild(`${gear.id}_set`) !== undefined);
		const key = available.map((gear) => gear.id).join(",");
		if (key === shownKey) return;
		shownKey = key;
		rows.forEach((row) => row.button.Destroy());
		rows.clear();
		for (const gear of available) {
			const row = action(list, gear.name, new UDim2(1, -8, 0, 36), new UDim2(), () => clickGear(gear.id));
			row.TextColor3 = TIER_INFO[gear.tier].color;
			row.LayoutOrder = rows.size();
			rows.push({ button: row, id: gear.id });
		}
		emptyLabel.Visible = rows.size() === 0;
		refreshGear();
	}

	function refreshGear(): void {
		rows.forEach((row) => row.button.BackgroundColor3 = row.id === gearId ? SELECTED : BUTTON);
	}

	/** Wears gear `id` on the preview (undefined takes it off) and drops any outfit. */
	const chooseGear = (id: string | undefined): void => {
		pointer = undefined;
		drag = undefined;
		gearId = id;
		outfit = "none";
		repeating = false;
		attackWeapon = id !== undefined ? gearById(id)?.weapon ?? "sword" : "sword";
		stage.setGear(id);
		if (id === undefined) stage.setAttackWeapon(attackWeapon);
		stage.setAttackSpeed(attackSpeed);
		refreshMode();
	};
	// Clicking the selected item takes it off.
	const clickGear = (id: string): void => chooseGear(gearId === id ? undefined : id);
	// QA hook: gui:SetAttribute("DebugGear", <gear id> | "none") selects it like a click (clicking the selected one takes it off).
	gui.GetAttributeChangedSignal("DebugGear").Connect(() => {
		const id = gui.GetAttribute("DebugGear");
		if (id === "none") chooseGear(undefined);
		else if (typeIs(id, "string") && parseGearId(id) !== undefined) clickGear(id);
	});
	// A gear set added to ReplicatedStorage while the preview is open shows up in the list by itself.
	connections.push(ReplicatedStorage.DescendantAdded.Connect((descendant) => {
		if (string.sub(descendant.Name, -4) === "_set") rebuildGearRows();
	}));

	function refreshMode(): void {
		const armored = outfit !== "none";
		const width = armored ? 1 : 0.65;
		sidebar.Visible = !armored;
		gearTuner.setVisible(armored && RunService.IsStudio()); // dev tuning tool: Studio only
		titleBar.Size = UDim2.fromScale(width, 0.08);
		controls.Size = UDim2.fromScale(width, 0.12);
		const cell = 0.98 / (armored ? 9 : 8);
		toolbar.forEach((b, i) => {
			b.Size = UDim2.fromScale(cell - 0.009, 0.54);
			b.Position = UDim2.fromScale(0.01 + i * cell, 0.08);
		});
		outfitAttack.Visible = armored;
		variantButton.Visible = armored;
		refreshAttacks();
		dragArea.Size = UDim2.fromScale(armored ? 1 : 0.66, 0.8);
		unownedHint.Visible = !ownsItem(gearId ?? outfit);
		unownedHint.Text = gearId !== undefined ? "預覽中，未擁有（通關關卡可能掉落）" : "預覽中，未擁有（可在營帳套裝頁取得）";
		title.Text = outfit === "inferno" ? "烈火戰神" : outfit === "lightning" ? "閃電將軍" : outfit === "gale" ? "虎風將軍" : "外觀試衣間";
		infernoButton.Text = outfit === "inferno" ? "返回原搭配" : "烈火戰神";
		infernoButton.BackgroundColor3 = outfit === "inferno" ? SELECTED : BUTTON;
		lightningButton.Text = outfit === "lightning" ? "返回原搭配" : "閃電將軍";
		lightningButton.BackgroundColor3 = outfit === "lightning" ? SELECTED : BUTTON;
		galeButton.Text = outfit === "gale" ? "返回原搭配" : "虎風將軍";
		galeButton.BackgroundColor3 = outfit === "gale" ? SELECTED : BUTTON;
		entrance.BackgroundTransparency = armored || gearId !== undefined ? 0.15 : 0.65;
		goal.BackgroundTransparency = armored || gearId !== undefined ? 0.15 : 0.65;
		refreshGear();
	}

	// Ownership: read the profile once, then follow ProfileChanged (a purchase or an unlock while the preview is open).
	const profileRemotes = getProfileRemotes();
	const applyProfile = (p: Profile): void => {
		ownedOutfits = p.outfits.owned;
		ownedGear = p.gear.owned;
		// The worn label shows the profile's chest piece (or the worn outfit) once, when the profile first arrives.
		if (wornPending) {
			wornPending = false;
			showWorn(p.gear.pieces?.chest ?? p.outfits.wear ?? "none");
		}
		if (!closed) refreshMode();
	};
	connections.push(profileRemotes.ProfileChanged.OnClientEvent.Connect((p: unknown) => applyProfile(p as Profile)));
	task.spawn(() => {
		const [ok, result] = pcall(() => profileRemotes.GetProfile.InvokeServer());
		if (ok && !closed) applyProfile(result as Profile);
	});

	stage.setLook({}, lordClass);
	stage.setAttackWeapon(attackWeapon);
	rebuildGearRows();
	refreshMode();
	return close;
}
