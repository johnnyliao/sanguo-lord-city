import { play as cue } from "./sfx";
import { ARMORY_KINDS, armById, KIND_NAME, starterArm } from "shared/armory";
import type { Arm } from "shared/armory";
// First-minute tutorial screens (繁中). The server says which phase to show (TutorialNet.State); the client draws it and sends the choices.
// faction cards -> try the three red-tier weapons (banner) -> choose the starter weapon -> recruit moment -> 回城.
import { COUNTRY_INFO, RAW_CHARACTERS } from "shared/combat/data";
import { factionColor } from "shared/factionColor";
import type { Country, LordWeapon } from "shared/net";
import { RECRUIT_LINES } from "shared/story";
import { getTutorialRemotes, trialArmId, type TrialState, type TutorialState } from "shared/tutorialNet";
import { makeArm } from "./armoryModels";
import { createWorldGuide } from "./worldGuide";
import { createGuideMarker, enemyPlates, type MarkerArea, type MarkerRect } from "./guideMarker";
import { isCompact } from "./hudLayout";
import { buildRecruitCard } from "./recruitCard";
import * as fx from "./fx";
import { getFieldFx } from "./fieldFx";
import { equipFieldWeapon } from "./fieldWeapon";
import { BLACK, button, frame, GOLD, GREY, text } from "./ui";

const Players = game.GetService("Players");
const Workspace = game.GetService("Workspace");
const UserInputService = game.GetService("UserInputService");
const GuiService = game.GetService("GuiService");
const CollectionService = game.GetService("CollectionService");
const RunService = game.GetService("RunService");

const player = Players.LocalPlayer;
const remotes = getTutorialRemotes();
const gui = new Instance("ScreenGui");
gui.Name = "TutorialUi";
gui.ResetOnSpawn = false;
gui.IgnoreGuiInset = true;
gui.DisplayOrder = 30;
gui.Parent = player.WaitForChild("PlayerGui");

const CARD = Color3.fromRGB(34, 30, 40);
const COUNTRIES: Country[] = ["wei", "shu", "wu"];
const FLAVOUR: Record<Country, string> = {
	wei: "雄才大略，\n兵強馬壯！",
	shu: "仁義為本，\n同心同德！",
	wu: "江東水師，\n火燒赤壁！",
};
const WEAPONS: { id: LordWeapon; sub: string }[] = [
	{ id: "sword", sub: "快攻連擊" },
	{ id: "spear", sub: "範圍大、擊飛強" },
	{ id: "fan", sub: "遠程" },
];

let layer: Frame | undefined;
/** The banner of the trial screen, updated in place while the phase stays "trial". */
let trialView: { update: (state: TutorialState) => void } | undefined;
let inputConn: RBXScriptConnection | undefined;

/** Arrow over the trial enemy, or at the edge of the free screen area while it is out of view. */
const markerFloor = frame(gui, UDim2.fromOffset(0, 0), new UDim2(0, 0, 1, -20), BLACK, 1);
/** The trial banner while it is shown: the arrow and its label stay below it. */
let trialBanner: Frame | undefined;
/** The screen minus the banner, the lord's health, the thumb stick and the skill buttons. */
function trialArea(): MarkerArea {
	const size = gui.AbsoluteSize;
	const origin = markerFloor.AbsolutePosition.sub(new Vector2(0, size.Y - 20));
	const blocked: MarkerRect[] = [];
	const add = (item: Instance | undefined) => {
		if (item === undefined || !item.IsA("GuiObject") || !item.Visible) return;
		const at = item.AbsolutePosition.sub(origin);
		blocked.push({ x0: at.X - 4, y0: at.Y - 4, x1: at.X + item.AbsoluteSize.X + 4, y1: at.Y + item.AbsoluteSize.Y + 4 });
	};
	const playerGui = gui.Parent;
	const hud = playerGui?.FindFirstChild("FieldCombatHud");
	for (const item of hud?.FindFirstChild("Status")?.GetChildren() ?? []) {
		if (item.Name === "Lord" || (item.IsA("TextLabel") && item.Text !== "")) add(item);
	}
	add(hud?.FindFirstChild("AttackButton"));
	add(hud?.FindFirstChild("UltimateButton"));
	add(playerGui?.FindFirstChild("TouchGui")?.FindFirstChild("JumpButton", true));
	add(trialBanner?.FindFirstChild("BackToChoose"));
	if (UserInputService.PreferredInput === Enum.PreferredInput.Touch) blocked.push({ x0: 0, y0: size.Y - 170, x1: 170, y1: size.Y });
	const top = trialBanner !== undefined ? trialBanner.AbsolutePosition.Y - origin.Y + trialBanner.AbsoluteSize.Y + 4 : 8;
	const head = player.Character?.FindFirstChild("Head");
	const lord = head?.IsA("BasePart") ? head.Position : undefined;
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	const feet = root?.IsA("BasePart") ? root.Position.sub(new Vector3(0, 3, 0)) : undefined;
	return { x0: 8, y0: top, x1: size.X - 8, y1: size.Y - 8, blocked, lord, feet, labelOnly: enemyPlates(origin) };
}

const trialMarker = createGuideMarker(gui, markerFloor, trialArea, true);

// ---------- at the start of a trial the camera turns once toward the enemy ----------

const FACE_STEP = "TutorialFaceEnemy";
/** After the turn the enemy stands this far off the screen centre, clear beside the lord. */
const FACE_SCREEN_ANGLE = math.rad(20);
const FACE_TIME = 0.35;
/** A new trial waits for its enemy until this time. */
/** The enemy runs up to 5 studs at once: aimed for a point on its way, so that it stays beside the lord. */
const FACE_NEAR = 7;
let faceUntil = 0;
let facing = false;

function stopFacing(): void {
	if (!facing) return;
	facing = false;
	RunService.UnbindFromRenderStep(FACE_STEP);
}

/** Adds a yaw step by step ahead of the default camera script, which carries on from it: the player keeps control. */
function faceEnemy(target: Vector3): void {
	const camera = Workspace.CurrentCamera;
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	if (camera === undefined || camera.CameraType !== Enum.CameraType.Custom || root === undefined || !root.IsA("BasePart")) return;
	const to = target.sub(root.Position);
	const look = camera.CFrame.LookVector;
	// The camera is behind the lord, so it has to yaw further than the angle wanted on screen:
	// yaw = screen angle + asin(camera distance * sin(screen angle) / enemy distance).
	const behind = camera.CFrame.Position.sub(camera.Focus.Position);
	const view = camera.ViewportSize;
	const halfWidth = math.atan((math.tan(math.rad(camera.FieldOfView) / 2) * view.X) / math.max(1, view.Y));
	const angle = math.min(FACE_SCREEN_ANGLE, halfWidth * 0.6);
	const ratio = math.sqrt(behind.X * behind.X + behind.Z * behind.Z) / math.clamp(math.sqrt(to.X * to.X + to.Z * to.Z), 1, FACE_NEAR);
	const offset = math.min(math.rad(70), angle + math.asin(math.min(1, ratio * math.sin(angle))));
	const want = math.atan2(-to.X, -to.Z) + offset;
	const turn = ((want - math.atan2(-look.X, -look.Z) + math.pi) % (math.pi * 2)) - math.pi;
	const duration = GuiService.ReducedMotionEnabled ? 0 : FACE_TIME;
	let elapsed = 0;
	let applied = 0;
	stopFacing();
	facing = true;
	RunService.BindToRenderStep(FACE_STEP, Enum.RenderPriority.Camera.Value - 1, (dt) => {
		elapsed += dt;
		const t = duration > 0 ? math.min(1, elapsed / duration) : 1;
		const share = turn * t * t * (3 - 2 * t);
		const focus = camera.Focus.Position;
		camera.CFrame = new CFrame(focus).mul(CFrame.Angles(0, share - applied, 0)).mul(new CFrame(focus.mul(-1))).mul(camera.CFrame);
		applied = share;
		if (t >= 1) stopFacing();
	});
}

let markerConn: RBXScriptConnection | undefined;
let readyConn: RBXScriptConnection | undefined;
/** Both hits of this trial are done: the arrow has nothing more to show. */
let trialDone = false;
/** The arrow stays away while the camera is still turning. */
const TURN_HIDE = 0.5;
let turnedAt = 0;
function trackTrialEnemy(): void {
	if (trialDone) {
		trialMarker.hide();
		return;
	}
	const enemy = CollectionService.GetTagged("FieldEnemy").find((m) => m.GetAttribute("TutorialOwner") === player.UserId
		&& (m.FindFirstChildOfClass("Humanoid")?.Health ?? 0) > 0);
	const head = enemy?.FindFirstChild("Head");
	if (head === undefined || !head.IsA("BasePart")) {
		trialMarker.hide();
		return;
	}
	if (os.clock() < faceUntil) {
		faceUntil = 0;
		turnedAt = os.clock();
		faceEnemy(head.Position);
	}
	if (os.clock() - turnedAt < TURN_HIDE) {
		trialMarker.hide();
		return;
	}
	trialMarker.show(head.Position, "敵人");
}

function clear(): void {
	markerConn?.Disconnect();
	markerConn = undefined;
	readyConn?.Disconnect();
	readyConn = undefined;
	trialDone = false;
	trialMarker.hide();
	trialBanner = undefined;
	faceUntil = 0;
	stopFacing();
	inputConn?.Disconnect();
	inputConn = undefined;
	trialView = undefined;
	layer?.Destroy();
	const f = frame(gui, UDim2.fromScale(1, 1), UDim2.fromScale(0, 0), BLACK, 1);
	f.Name = "Layer";
	layer = f;
}

function lockInput(locked: boolean): void {
	player.SetAttribute("FieldInputLocked", locked);
}

function stroke(parent: Instance, color: Color3, thickness: number): UIStroke {
	const s = new Instance("UIStroke");
	s.Color = color;
	s.Thickness = thickness;
	s.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
	s.Parent = parent;
	return s;
}

function round(f: GuiObject, r = 0.06): void {
	const c = new Instance("UICorner");
	c.CornerRadius = new UDim(r, 0);
	c.Parent = f;
}

// ---------- (a) faction ----------

function showFaction(): void {
	clear();
	lockInput(true);
	const root = layer as Frame;
	root.BackgroundTransparency = 0.35;
	text(root, "選擇你的勢力", UDim2.fromScale(0.6, 0.12), UDim2.fromScale(0.2, 0.08)).TextColor3 = GOLD;
	COUNTRIES.forEach((c, i) => {
		const color = factionColor(c);
		const card = new Instance("TextButton");
		card.Name = "Faction_" + c;
		card.Text = "";
		card.AutoButtonColor = true;
		card.BackgroundColor3 = CARD;
		card.Size = UDim2.fromScale(0.25, 0.58);
		card.Position = UDim2.fromScale(0.08 + i * 0.28, 0.25);
		card.Parent = root;
		round(card);
		stroke(card, color, 8);
		const banner = frame(card, UDim2.fromScale(1, 0.4), UDim2.fromScale(0, 0), color, 0);
		round(banner);
		text(banner, COUNTRY_INFO[c].name, UDim2.fromScale(0.8, 0.9), UDim2.fromScale(0.1, 0.05));
		text(card, COUNTRY_INFO[c].name + "國", UDim2.fromScale(0.8, 0.14), UDim2.fromScale(0.1, 0.46));
		const flav = text(card, FLAVOUR[c], UDim2.fromScale(0.84, 0.22), UDim2.fromScale(0.08, 0.64));
		flav.TextColor3 = Color3.fromRGB(235, 225, 200);
		card.Activated.Connect(() => remotes.PickFaction.FireServer(c));
	});
}

// ---------- (b) trial ----------

/** A cast gets this long to land before the banner says that the ultimate is recharging. */
const MISS_NOTICE = 0.8;

function showTrial(state: TutorialState): void {
	if (trialView !== undefined) {
		trialView.update(state);
		return;
	}
	clear();
	lockInput(false);
	const root = layer as Frame;
	const banner = frame(root, UDim2.fromScale(0.46, 0.22), new UDim2(0.5, 0, 0, 6), Color3.fromRGB(20, 16, 12), 0.16);
	banner.Name = "Trial_Banner";
	trialBanner = banner;
	banner.AnchorPoint = new Vector2(0.5, 0);
	round(banner, 0.15);
	const limit = new Instance("UISizeConstraint");
	limit.MinSize = new Vector2(300, 80);
	limit.MaxSize = new Vector2(540, 132);
	limit.Parent = banner;
	const progress = text(banner, "", UDim2.fromScale(0.92, 0.24), UDim2.fromScale(0.04, 0.05));
	progress.Name = "Trial_Progress";
	progress.RichText = true;
	// Not drawn (the progress line carries the name); tools/qa-tutorial.py reads it.
	const weaponName = text(banner, "", UDim2.fromScale(0, 0), UDim2.fromScale(0, 0));
	weaponName.Name = "Trial_WeaponName";
	weaponName.Visible = false;
	const instruction = text(banner, "", UDim2.fromScale(0.94, 0.4), UDim2.fromScale(0.03, 0.32));
	instruction.Name = "Trial_Instruction";
	instruction.TextColor3 = GOLD;
	const keyHint = text(banner, "", UDim2.fromScale(0.94, 0.22), UDim2.fromScale(0.03, 0.74));
	keyHint.Name = "Trial_KeyHint";
	// Beside the banner, clear of the lord's name plate, the thumbstick and the skill buttons.
	const back = button(banner, "回去選武器", new UDim2(0.55, 0, 0, 48), new UDim2(0.5, 0, 1, 8), Color3.fromRGB(40, 150, 70));
	back.Name = "BackToChoose";
	back.AnchorPoint = new Vector2(0.5, 0);
	back.Visible = false;
	const backPadding = new Instance("UIPadding");
	backPadding.PaddingLeft = new UDim(0, 12);
	backPadding.PaddingRight = new UDim(0, 12);
	backPadding.Parent = back;
	back.Activated.Connect(() => remotes.OpenChoice.FireServer());

	let current: TrialState | undefined;
	let tried = 0;
	/** Until this time an ultimate that landed before the basic attack is praised. */
	let praiseUntil = 0;
	/** Since when the ultimate has been recharging, as the HUD button shows it (fieldCombat.client.ts). */
	let spentAt: number | undefined;
	const paint = () => {
		if (current === undefined) return;
		const input = UserInputService.PreferredInput;
		const touch = input === Enum.PreferredInput.Touch;
		const pad = input === Enum.PreferredInput.Gamepad;
		const arm = armById(current.arm);
		if (arm !== undefined) {
			weaponName.Text = arm.name;
			const named = `<font color="#${Color3.fromHex(arm.color).ToHex()}">${arm.name}</font>`;
			progress.Text = current.retry ? `再試：${named}` : `第 ${ARMORY_KINDS.indexOf(current.weapon) + 1}／3 把：${named}`;
		}
		// Right of the banner, so that the lord's name plate and title stay clear; under it only on screens too narrow for that.
		const room = (root.AbsoluteSize.X - banner.AbsoluteSize.X) / 2 - 16;
		const beside = room >= 120;
		const word = touch ? "攻擊" : "普攻";
		if (current.attack && current.ultimate) {
			instruction.Text = current.retry || tried >= 3 ? "很好！試完了！" : "很好！換下一把";
			keyHint.Text = current.retry ? `按${beside ? "右上" : "下面"}「回去選武器」` : "";
		} else if (current.ultimate && os.clock() < praiseUntil) {
			instruction.Text = "很好！";
			keyHint.Text = "必殺命中";
		} else if (!current.ultimate && spentAt !== undefined && os.clock() - spentAt >= MISS_NOTICE) {
			instruction.Text = "必殺補滿中…";
			keyHint.Text = current.attack ? "" : `先用${word}打敵人`;
		} else if (!current.attack) {
			instruction.Text = `用${word}打中敵人！`;
			keyHint.Text = touch ? "連點攻擊鍵" : pad ? "按 RT 鍵" : "普攻：按 J 或滑鼠左鍵";
		} else {
			instruction.Text = "用必殺打中敵人！";
			keyHint.Text = touch ? "按紫色必殺鍵" : pad ? "按 Y 鍵放必殺" : "按 L 鍵放必殺";
		}
		back.AnchorPoint = beside ? new Vector2(0, 0.5) : new Vector2(0.5, 0);
		back.Position = beside ? new UDim2(1, 8, 0.5, 0) : new UDim2(0.5, 0, 1, 8);
		back.Size = beside ? UDim2.fromOffset(math.min(180, room), 48) : new UDim2(0.55, 0, 0, 48);
		back.Visible = current.retry;
	};
	const update = (s: TutorialState) => {
		const trial = s.trial;
		if (trial === undefined) return;
		const before = current;
		if (before === undefined || before.weapon !== trial.weapon) {
			praiseUntil = 0;
			faceUntil = os.clock() + 5;
		} else {
			if ((trial.attack && !before.attack) || (trial.ultimate && !before.ultimate)) cue("reward");
			if (trial.ultimate && !before.ultimate) {
				praiseUntil = os.clock() + 1;
				task.delay(1.05, paint);
			}
		}
		current = trial;
		trialDone = trial.attack && trial.ultimate;
		tried = s.done?.size() ?? 0;
		paint();
	};
	trialView = { update };
	const watchUltimate = () => {
		if (player.GetAttribute("UltimateReady") !== false) spentAt = undefined;
		else if (spentAt === undefined) {
			spentAt = os.clock();
			task.delay(MISS_NOTICE + 0.05, paint);
		}
		paint();
	};
	readyConn = player.GetAttributeChangedSignal("UltimateReady").Connect(watchUltimate);
	inputConn = UserInputService.GetPropertyChangedSignal("PreferredInput").Connect(paint);
	banner.GetPropertyChangedSignal("AbsoluteSize").Connect(paint);
	markerConn = RunService.Heartbeat.Connect(trackTrialEnemy);
	update(state);
}

// ---------- (c) choose ----------

/** A still picture of one weapon; it goes away with the layer. */
function armView(parent: Instance, arm: Arm, size: UDim2, pos: UDim2): void {
	const view = new Instance("ViewportFrame");
	view.BackgroundTransparency = 1;
	view.Size = size;
	view.Position = pos;
	view.Ambient = Color3.fromRGB(203, 203, 214);
	view.LightColor = Color3.fromRGB(255, 241, 208);
	view.LightDirection = new Vector3(-0.6, -0.7, -1);
	view.Parent = parent;
	const model = makeArm(arm, true);
	model.Parent = view;
	model.PivotTo(CFrame.Angles(0, 0, math.rad(arm.kind === "fan" ? -10 : -39)));
	const [cf, box] = model.GetBoundingBox();
	const cam = new Instance("Camera");
	cam.FieldOfView = 28;
	// Same framing as the armory cards, with room for the narrower panes. Fan plumes extend beyond the bounds.
	cam.CFrame = arm.kind === "fan"
		? new CFrame(0.12, 0.62 + 0.075 * arm.tier, (5.85 + 0.36 * arm.tier) * 1.1)
		: new CFrame(cf.Position.add(new Vector3(0, 0, math.max(box.Y, box.X) * 2.14 + box.Z / 2)));
	cam.Parent = view;
	view.CurrentCamera = cam;
}

/** One half of a weapon card: what it is, its picture, name and tier. */
function armPane(card: Instance, name: string, title: string, arm: Arm, tier: string, x: number, width: number): Frame {
	const pane = frame(card, UDim2.fromScale(width, 0.6), UDim2.fromScale(x, 0.15), BLACK, 0.55);
	pane.Name = name;
	round(pane);
	text(pane, title, UDim2.fromScale(0.94, 0.17), UDim2.fromScale(0.03, 0.02));
	// Phones: a bigger tier word, so the picture and the name give up some height.
	const compact = isCompact(gui.AbsoluteSize);
	armView(pane, arm, UDim2.fromScale(1, compact ? 0.42 : 0.47), UDim2.fromScale(0, compact ? 0.19 : 0.2));
	const color = Color3.fromHex(arm.color);
	text(pane, arm.name, UDim2.fromScale(0.96, 0.17), UDim2.fromScale(0.02, compact ? 0.62 : 0.67)).TextColor3 = color;
	text(pane, tier, UDim2.fromScale(0.9, compact ? 0.2 : 0.14), UDim2.fromScale(0.05, compact ? 0.79 : 0.84)).TextColor3 = color;
	return pane;
}

function showChoose(state: TutorialState): void {
	clear();
	lockInput(true);
	const root = layer as Frame;
	root.BackgroundTransparency = 0.35;
	const color = factionColor(state.country ?? "shu");
	const title = text(root, "選一把開局武器", UDim2.fromScale(0.5, 0.1), UDim2.fromScale(0.25, 0.02));
	title.Name = "Title";
	title.TextColor3 = GOLD;
	// The cards' outlines stay 8 px below Roblox's top bar buttons; the confirm button keeps 7% of the screen under it.
	const [inset] = GuiService.GetGuiInset();
	const height = (Workspace.CurrentCamera as Camera).ViewportSize.Y;
	// 17 = the selected card's 9 px outline plus 8 px of air.
	const cardTop = math.max(height * 0.14, inset.Y + 17);
	const bottomGap = math.max(12, math.ceil(height * 0.07));
	let picked: LordWeapon | undefined;
	let sent = false;
	const cards: { id: LordWeapon; line: UIStroke }[] = [];
	const summary = text(root, "點一張卡片，選你的開局武器", UDim2.fromScale(0.94, 0.07), new UDim2(0.03, 0, 0.8, -(bottomGap + 2)));
	summary.Name = "Summary";
	const ok = button(root, "確定用這把", UDim2.fromScale(0.34, 0.13), new UDim2(0.33, 0, 0.87, -bottomGap), GREY);
	ok.Name = "Confirm";
	ok.AutoButtonColor = false;
	WEAPONS.forEach((w, i) => {
		const card = new Instance("TextButton");
		card.Name = "Weapon_" + w.id;
		card.Text = "";
		card.BackgroundColor3 = CARD;
		// Ends above the summary line: the selected card's 9 px outline plus 6 px of air.
		card.Size = new UDim2(0.3, 0, 0.8, -(cardTop + bottomGap + 17));
		card.Position = new UDim2(0.03 + i * 0.32, 0, 0, cardTop);
		card.Parent = root;
		round(card);
		const line = stroke(card, color, 5);
		const starter = starterArm(w.id);
		const red = armById(trialArmId(w.id)) as Arm;
		text(card, KIND_NAME[w.id] + "・" + w.sub, UDim2.fromScale(0.92, 0.11), UDim2.fromScale(0.04, 0.02));
		armPane(card, "Tried", "剛才試用", red, "紅階", 0.03, 0.38);
		const mine = armPane(card, "Starter", "開局拿到", starter, "白階", 0.43, 0.54);
		mine.BackgroundColor3 = Color3.fromRGB(92, 76, 44);
		mine.BackgroundTransparency = 0.1;
		stroke(mine, GOLD, 3);
		const retry = button(card, "再試一次", new UDim2(0.7, 0, 0.2, 6), new UDim2(0.15, 0, 1, -3), Color3.fromRGB(32, 102, 139));
		retry.Name = "Retry_" + w.id;
		retry.AnchorPoint = new Vector2(0, 1);
		// Outline style with smaller words: picking a card and confirming is the main line.
		retry.BackgroundTransparency = 1;
		stroke(retry, Color3.fromRGB(110, 185, 225), 2);
		const retryPadding = new Instance("UIPadding");
		retryPadding.PaddingTop = new UDim(0.15, 0);
		retryPadding.PaddingBottom = new UDim(0.15, 0);
		retryPadding.Parent = retry;
		retry.Activated.Connect(() => remotes.TryWeapon.FireServer(w.id));
		cards.push({ id: w.id, line });
		card.Activated.Connect(() => {
			if (sent) return;
			picked = w.id;
			for (const c of cards) c.line.Color = c.id === w.id ? GOLD : color;
			for (const c of cards) c.line.Thickness = c.id === w.id ? 9 : 5;
			summary.Text = `開局武器：${starter.name}（白階）。紅階武器之後可以在市集的兵器部（石師傅）買到`;
			ok.BackgroundColor3 = Color3.fromRGB(40, 150, 70);
			ok.AutoButtonColor = true;
			trialSwing(w.id);
		});
	});
	ok.Activated.Connect(() => {
		if (picked === undefined || sent) return;
		sent = true;
		remotes.ConfirmWeapon.FireServer(picked);
	});
}

/** Trial swing in place, with the real attack visual (the weapon model is put in the hand first). */
function trialSwing(weapon: LordWeapon): void {
	const ch = player.Character;
	const root = ch?.FindFirstChild("HumanoidRootPart");
	if (ch === undefined || root === undefined || !root.IsA("BasePart")) return;
	equipFieldWeapon(ch, weapon, starterArm(weapon).id);
	const look = root.CFrame.LookVector;
	const flat = new Vector3(look.X, 0, look.Z);
	getFieldFx().play(player.UserId, "attack", weapon, root.Position, flat.Magnitude > 0.01 ? flat.Unit : new Vector3(0, 0, -1));
}

// ---------- (d) recruit ----------

function showRecruit(state: TutorialState): void {
	clear();
	lockInput(true);
	const root = layer as Frame;
	const charId = state.charId ?? "guanyu";
	const country = state.country ?? "shu";
	root.BackgroundTransparency = 0.45;
	// gold burst around the lord (world) and a screen flash
	const lordRoot = player.Character?.FindFirstChild("HumanoidRootPart");
	if (lordRoot !== undefined && lordRoot.IsA("BasePart")) {
		const p = lordRoot.Position;
		fx.burst(p, Color3.fromRGB(255, 214, 90), 60, { size: 1.4, speed: 34, life: 1 });
		fx.ring(new Vector3(p.X, 0.3, p.Z), 2, 18, 0.6, Color3.fromRGB(255, 226, 150), 1.6, 0.6);
	}
	fx.flash(Color3.fromRGB(255, 232, 160), 0.6, 0.35);

	buildRecruitCard(root, charId, country, (RECRUIT_LINES[charId] ?? [""])[0]);
	const go = button(root, "回城", UDim2.fromScale(0.24, 0.1), UDim2.fromScale(0.38, 0.84), Color3.fromRGB(40, 150, 70));
	go.Name = "CityButton";
	// It appears where the confirm button was: a double click there must not skip this screen.
	go.Visible = false;
	task.delay(0.8, () => (go.Visible = true));
	go.Activated.Connect(() => remotes.CityGo.FireServer());
}

// ---------- (e) city ----------

function showCityPrompt(state: TutorialState): void {
	clear();
	lockInput(true);
	const root = layer as Frame;
	root.BackgroundTransparency = 0.55;
	const name = RAW_CHARACTERS.find((d) => d.id === state.charId)?.name ?? "";
	const msg = text(root, `歡迎回來，主公！${name}在城裡等你`, UDim2.fromScale(0.7, 0.12), UDim2.fromScale(0.15, 0.3));
	msg.TextColor3 = GOLD;
	const go = button(root, "回城", UDim2.fromScale(0.24, 0.11), UDim2.fromScale(0.38, 0.5), Color3.fromRGB(40, 150, 70));
	go.Name = "CityButton";
	const tour = button(root, "請軍師帶路", UDim2.fromScale(0.3, 0.1), UDim2.fromScale(0.35, 0.66), Color3.fromRGB(32, 102, 139));
	let sent = false;
	function enterCity(withGuide: boolean) {
		if (sent) return;
		sent = true;
		startTour = withGuide;
		remotes.CityGo.FireServer();
	}
	go.Activated.Connect(() => enterCity(false));
	tour.Activated.Connect(() => enterCity(true));
}

remotes.Guide.OnClientEvent.Connect((kind: string) => {
	if (kind === "gold") cue("coin");
	else if (kind === "camp" || kind === "boss" || kind === "plot" || kind === "market") cue("travel");
});
const guide = createWorldGuide(gui, remotes.Guide);
let startTour = false;

function showCity(state: TutorialState): void {
	clear();
	lockInput(false);
	if (state.country) guide.enter(state.country, state.plot, startTour);
}

remotes.State.OnClientEvent.Connect((state: TutorialState) => {
	// The lord-city menu buttons (試衣間, 武將庫, 鎖門) stay hidden only during the tutorial steps themselves.
	// A returning player (cityPrompt) or anyone past the tutorial (city) sees them.
	player.SetAttribute("TutorialFight", state.phase === "trial");
	player.SetAttribute("InTutorial", state.phase === "faction" || state.phase === "trial" || state.phase === "choose" || state.phase === "recruit");
	if (state.phase !== "city") {
		startTour = state.phase === "recruit";
		guide.leave();
	}
	if (state.phase === "faction") showFaction();
	else if (state.phase === "trial") showTrial(state);
	else if (state.phase === "choose") showChoose(state);
	else if (state.phase === "recruit") { cue("reward"); showRecruit(state); }
	else if (state.phase === "cityPrompt") showCityPrompt(state);
	else showCity(state);
});

// ---------- other players' tutorial objects are invisible here (a model with TutorialOwner = someone else's UserId) ----------

function hideOne(d: Instance): void {
	if (d.IsA("BasePart")) d.LocalTransparencyModifier = 1;
	else if (d.IsA("Decal") || d.IsA("Texture")) d.Transparency = 1;
	else if (d.IsA("BillboardGui")) d.Enabled = false;
}

const hiddenModels = new Set<Model>();
function hideOthersIn(m: Model): void {
	const owner = m.GetAttribute("TutorialOwner");
	if (!typeIs(owner, "number") || owner === player.UserId || hiddenModels.has(m)) return;
	hiddenModels.add(m);
	for (const d of m.GetDescendants()) hideOne(d);
	m.DescendantAdded.Connect(hideOne);
}

for (const d of Workspace.GetDescendants()) {
	if (d.IsA("Model")) hideOthersIn(d);
}
Workspace.DescendantAdded.Connect((d) => {
	if (!d.IsA("Model")) return;
	hideOthersIn(d);
	d.GetAttributeChangedSignal("TutorialOwner").Connect(() => hideOthersIn(d));
});

// Start locked until the server tells the phase (prevents a stray click swinging before the cards appear).
lockInput(true);
player.SetAttribute("InTutorial", true);
remotes.Ready.FireServer();
