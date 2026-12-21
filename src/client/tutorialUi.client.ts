import { play as cue } from "./sfx";
import { starterArm } from "shared/armory";
// First-minute tutorial screens (繁中). The server says which phase to show (TutorialNet.State); the client draws it and sends the choices.
// faction cards -> weapon cards with a trial swing -> "打倒黃巾賊！" banner -> recruit moment -> 回城.
import { COUNTRY_INFO, RAW_CHARACTERS } from "shared/combat/data";
import { factionColor } from "shared/factionColor";
import type { Country, LordWeapon } from "shared/net";
import { RECRUIT_LINES } from "shared/story";
import { getTutorialRemotes, type TutorialState } from "shared/tutorialNet";
import { createWorldGuide } from "./worldGuide";
import { buildRecruitCard } from "./recruitCard";
import * as fx from "./fx";
import { getFieldFx } from "./fieldFx";
import { equipFieldWeapon } from "./fieldWeapon";
import { BLACK, button, frame, GOLD, text, WHITE } from "./ui";

const Players = game.GetService("Players");
const Workspace = game.GetService("Workspace");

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
	wei: "雄才大略，兵強馬壯！",
	shu: "仁義為本，同心同德！",
	wu: "江東水師，火燒赤壁！",
};
const WEAPONS: { id: LordWeapon; sub: string }[] = [
	{ id: "sword", sub: "快攻連擊" },
	{ id: "spear", sub: "範圍大、擊飛強" },
	{ id: "fan", sub: "遠程" },
];

let layer: Frame | undefined;
function clear(): void {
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

// ---------- (b) weapon ----------

function showWeapon(country: Country): void {
	clear();
	lockInput(true);
	const root = layer as Frame;
	const color = factionColor(country);
	const head = text(root, "選擇你的武器（點一下試揮）", UDim2.fromScale(0.34, 0.1), UDim2.fromScale(0.64, 0.06));
	head.TextColor3 = GOLD;
	let picked: LordWeapon | undefined;
	const cards: { id: LordWeapon; card: TextButton; line: UIStroke }[] = [];
	const ok = button(root, "確定", UDim2.fromScale(0.3, 0.1), UDim2.fromScale(0.66, 0.86), Color3.fromRGB(110, 110, 110));
	ok.Name = "Confirm";
	WEAPONS.forEach((w, i) => {
		const card = new Instance("TextButton");
		card.Name = "Weapon_" + w.id;
		card.Text = "";
		card.BackgroundColor3 = CARD;
		card.Size = UDim2.fromScale(0.3, 0.2);
		card.Position = UDim2.fromScale(0.66, 0.2 + i * 0.22);
		card.Parent = root;
		round(card);
		const line = stroke(card, color, 5);
		text(card, starterArm(w.id).name, UDim2.fromScale(0.8, 0.5), UDim2.fromScale(0.1, 0.04));
		const sub = text(card, w.sub, UDim2.fromScale(0.9, 0.3), UDim2.fromScale(0.05, 0.62));
		sub.TextColor3 = Color3.fromRGB(235, 225, 200);
		cards.push({ id: w.id, card, line });
		card.Activated.Connect(() => {
			picked = w.id;
			for (const c of cards) c.line.Color = c.id === w.id ? GOLD : color;
			for (const c of cards) c.line.Thickness = c.id === w.id ? 9 : 5;
			ok.BackgroundColor3 = Color3.fromRGB(40, 150, 70);
			trialSwing(w.id);
		});
	});
	ok.Activated.Connect(() => {
		if (picked === undefined) return;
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

// ---------- (c) fight ----------

function showFight(): void {
	clear();
	lockInput(false);
	const root = layer as Frame;
	const touch = game.GetService("UserInputService").TouchEnabled;
	const hint = frame(root, UDim2.fromScale(0.46, 0.08), UDim2.fromScale(0.27, 0.01), Color3.fromRGB(20, 16, 12), 0.16);
	round(hint, 0.25);
	const guide = touch ? "按住攻擊，打倒黃巾賊！" : "打倒黃巾賊！ 攻擊 J／左鍵　必殺 L";
	text(hint, guide, UDim2.fromScale(0.96, 0.84), UDim2.fromScale(0.02, 0.08)).TextColor3 = GOLD;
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
	player.SetAttribute("TutorialFight", state.phase === "fight");
	player.SetAttribute("InTutorial", state.phase === "faction" || state.phase === "weapon" || state.phase === "fight" || state.phase === "recruit");
	if (state.phase !== "city") {
		startTour = state.phase === "recruit";
		guide.leave();
	}
	if (state.phase === "faction") showFaction();
	else if (state.phase === "weapon") showWeapon(state.country ?? "shu");
	else if (state.phase === "fight") showFight();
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
