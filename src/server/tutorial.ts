// Server side of the first-minute tutorial: faction -> weapon -> one bandit -> recruit the first general (bound) -> city plaza.
// A "new" player has no country or no generals. Every choice is validated here and saved through profile.ts.
import { addGeneral, placeInSlot } from "shared/city";
import { RAW_CHARACTERS, COUNTRY_INFO } from "shared/combat/data";
import { chooseClassGear } from "shared/loadout";
import type { Country, LordWeapon } from "shared/net";
import { START_GENERAL } from "shared/generals";
import { getTutorialRemotes, isCountry, isLordWeapon, type TutorialPhase, type TutorialState } from "shared/tutorialNet";
import { EnemyDefeated, spawnBandit } from "./enemies";
import { sendWeapon } from "./fieldCombatService";
import { refreshPlotFaction } from "./plotService";
import { loadProfile, updateProfile } from "./profile";

const Players = game.GetService("Players");
const Workspace = game.GetService("Workspace");
const HttpService = game.GetService("HttpService");
const RunService = game.GetService("RunService");

const remotes = getTutorialRemotes();
const TUTORIAL_BANDIT_HP = 40;
const BANDIT_DISTANCE = 15;
const CLASS_OF_WEAPON: Record<LordWeapon, "tiebi" | "mengjiang" | "junshi"> = { sword: "tiebi", spear: "mengjiang", fan: "junshi" };

interface Session {
	phase: TutorialPhase;
	country: Country | undefined;
	bandit: Model | undefined;
	npc: Model | undefined;
}
const sessions = new Map<Player, Session>();

/** The first general of a country: START_GENERAL (魏 張遼 / 蜀 趙雲 / 吳 孫策). */
export function firstGeneralOf(country: Country): string {
	return START_GENERAL[country];
}

function nameOf(charId: string): string {
	return RAW_CHARACTERS.find((d) => d.id === charId)?.name ?? charId;
}

// ---------- the placeholder city plaza ----------

function plaza(): Part {
	let part = Workspace.FindFirstChild("CityPlaceholder") as Part | undefined;
	if (part !== undefined) return part;
	const spawn = Workspace.FindFirstChildOfClass("SpawnLocation");
	const base = spawn !== undefined ? spawn.Position : Vector3.zero;
	part = new Instance("Part");
	part.Name = "CityPlaceholder";
	part.Shape = Enum.PartType.Cylinder;
	part.Anchored = true;
	part.Size = new Vector3(1, 46, 46);
	part.CFrame = new CFrame(base.X + 90, 0.5, base.Z).mul(CFrame.Angles(0, 0, math.pi / 2));
	part.Color = Color3.fromRGB(196, 170, 120);
	part.Material = Enum.Material.Cobblestone;
	part.TopSurface = Enum.SurfaceType.Smooth;
	part.Parent = Workspace;
	const ring = new Instance("Part");
	ring.Name = "CityPlaceholderRing";
	ring.Shape = Enum.PartType.Cylinder;
	ring.Anchored = true;
	ring.CanCollide = false;
	ring.Size = new Vector3(0.3, 48, 48);
	ring.CFrame = part.CFrame.mul(new CFrame(-0.6, 0, 0));
	ring.Color = Color3.fromRGB(255, 200, 60);
	ring.Material = Enum.Material.Neon;
	ring.Parent = part;
	const tag = new Instance("BillboardGui");
	tag.Size = new UDim2(0, 260, 0, 60);
	tag.StudsOffset = new Vector3(0, 9, 0);
	tag.AlwaysOnTop = true;
	tag.Adornee = part;
	tag.Parent = part;
	const label = new Instance("TextLabel");
	label.Size = new UDim2(1, 0, 1, 0);
	label.BackgroundTransparency = 1;
	label.Text = "城池（預留）";
	label.TextScaled = true;
	label.Font = Enum.Font.GothamBold;
	label.TextColor3 = Color3.fromRGB(255, 226, 150);
	label.TextStrokeTransparency = 0.3;
	label.Parent = tag;
	return part;
}

function plazaTop(): Vector3 {
	const p = plaza();
	return new Vector3(p.Position.X, p.Position.Y + 0.5, p.Position.Z);
}

// ---------- the general standing in the city ----------

/** The stored general model ServerStorage.Avatars.<charId> (copied with the place); a plain coloured R15 dummy if it is missing. */
function generalModel(charId: string, cloth: Color3): Model {
	const tpl = game.GetService("ServerStorage").FindFirstChild("Avatars")?.FindFirstChild(charId);
	if (tpl !== undefined && tpl.IsA("Model") && tpl.FindFirstChildOfClass("Humanoid") !== undefined) {
		const m = tpl.Clone();
		for (const d of m.GetDescendants()) if (d.IsA("BasePart")) d.Anchored = false;
		return m;
	}
	warn("[tutorial] ServerStorage.Avatars." + charId + " missing, using a dummy");
	const desc = new Instance("HumanoidDescription");
	const skin = Color3.fromRGB(226, 188, 150);
	desc.HeadColor = skin;
	desc.TorsoColor = cloth;
	desc.LeftArmColor = cloth;
	desc.RightArmColor = cloth;
	desc.LeftLegColor = Color3.fromRGB(60, 50, 44);
	desc.RightLegColor = Color3.fromRGB(60, 50, 44);
	return Players.CreateHumanoidModelFromDescription(desc, Enum.HumanoidRigType.R15);
}

function buildGeneral(charId: string, country: Country, at: Vector3, facing: Vector3): Model {
	const cloth = Color3.fromHex(string.format("%06x", COUNTRY_INFO[country].color));
	const model = generalModel(charId, cloth);
	model.Name = "General_" + charId;
	const hum = model.FindFirstChildOfClass("Humanoid") as Humanoid;
	hum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None;
	const root = model.FindFirstChild("HumanoidRootPart") as BasePart;
	model.PivotTo(new CFrame(at.add(new Vector3(0, 3.2, 0)), at.add(new Vector3(facing.X, 3.2, facing.Z))));
	model.Parent = Workspace;
	root.Anchored = true;
	// Stored avatars differ in height from the R15 dummy: drop the model so its lowest point sits on `at`.
	const [boxCf, boxSize] = model.GetBoundingBox();
	const lift = at.Y - (boxCf.Position.Y - boxSize.Y / 2);
	model.PivotTo(model.GetPivot().add(new Vector3(0, lift, 0)));
	const head = model.FindFirstChild("Head") as BasePart;
	const tag = new Instance("BillboardGui");
	tag.Size = new UDim2(0, 200, 0, 56);
	tag.StudsOffset = new Vector3(0, 3, 0);
	tag.AlwaysOnTop = true;
	tag.Adornee = head;
	tag.Parent = head;
	const label = new Instance("TextLabel");
	label.Size = new UDim2(1, 0, 1, 0);
	label.BackgroundTransparency = 1;
	label.Text = nameOf(charId);
	label.TextScaled = true;
	label.Font = Enum.Font.GothamBold;
	label.TextColor3 = Color3.fromRGB(255, 255, 255);
	label.TextStrokeTransparency = 0;
	label.Parent = tag;
	const stroke = new Instance("UIStroke");
	stroke.Color = cloth;
	stroke.Thickness = 2;
	stroke.Parent = label;
	return model;
}

// ---------- state machine ----------

function send(player: Player, state: TutorialState): void {
	remotes.State.FireClient(player, state);
}

function isNewPlayer(p: { country?: Country; generals: { uid: string }[] }): boolean {
	return p.country === undefined || p.generals.size() === 0;
}

function waitReady(player: Player): Session | undefined {
	while (player.Parent === Players && (player as unknown as { Presence: EnumItem }).Presence !== (Enum as unknown as { PlayerPresence: { Connected: EnumItem } }).PlayerPresence.Connected) task.wait(0.2);
	if (player.Parent !== Players) return undefined;
	loadProfile(player);
	while (player.Parent === Players && player.Character?.FindFirstChild("HumanoidRootPart") === undefined) task.wait(0.2);
	if (player.Parent !== Players) return undefined;
	let s = sessions.get(player);
	if (s === undefined) {
		s = { phase: "faction", country: undefined, bandit: undefined, npc: undefined };
		sessions.set(player, s);
		const p = loadProfile(player);
		if (isNewPlayer(p)) s.phase = "faction";
		else {
			s.country = p.country;
			s.phase = "cityPrompt";
		}
	}
	return s;
}

function firstGeneralCharId(player: Player): string | undefined {
	const p = loadProfile(player);
	const slot0 = p.city.slots[0];
	const g = p.generals.find((x) => x.uid === slot0) ?? p.generals.find((x) => x.bound) ?? p.generals[0];
	return g?.charId;
}

function stateOf(player: Player, s: Session): TutorialState {
	const withGeneral = s.phase === "recruit" || s.phase === "cityPrompt" || s.phase === "city";
	return { phase: s.phase, country: s.country, charId: withGeneral ? firstGeneralCharId(player) : undefined };
}

remotes.Ready.OnServerEvent.Connect((player) => {
	task.spawn(() => {
		const s = waitReady(player);
		if (s !== undefined) send(player, stateOf(player, s));
	});
});

remotes.PickFaction.OnServerEvent.Connect((player, country) => {
	const s = sessions.get(player);
	if (s === undefined || (s.phase !== "faction" && s.phase !== "weapon")) return;
	if (!isCountry(country)) return;
	s.country = country;
	s.phase = "weapon";
	updateProfile(player, (p) => {
		p.country = country;
		p.starter = firstGeneralOf(country);
	});
	refreshPlotFaction(player.UserId, country);
	send(player, stateOf(player, s));
});

remotes.ConfirmWeapon.OnServerEvent.Connect((player, weapon) => {
	const s = sessions.get(player);
	if (s === undefined || s.phase !== "weapon" || s.country === undefined) return;
	if (!isLordWeapon(weapon)) return;
	updateProfile(player, (p) => chooseClassGear(p, CLASS_OF_WEAPON[weapon]));
	sendWeapon(player);
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	if (root === undefined || !root.IsA("BasePart")) return;
	const look = root.CFrame.LookVector;
	const flat = new Vector3(look.X, 0, look.Z);
	const dir = flat.Magnitude > 0.01 ? flat.Unit : new Vector3(0, 0, -1);
	s.phase = "fight";
	send(player, stateOf(player, s));
	task.spawn(() => {
		const bandit = spawnBandit(root.Position.add(dir.mul(BANDIT_DISTANCE)).add(new Vector3(0, 1, 0)));
		const hum = bandit.FindFirstChildOfClass("Humanoid");
		if (hum !== undefined) {
			hum.MaxHealth = TUTORIAL_BANDIT_HP;
			hum.Health = TUTORIAL_BANDIT_HP;
		}
		s.bandit = bandit;
	});
});

EnemyDefeated.Event.Connect((model: Model, killer: Player | undefined) => {
	if (killer === undefined) return;
	const s = sessions.get(killer);
	if (s === undefined || s.phase !== "fight" || s.bandit !== model || s.country === undefined) return;
	s.phase = "recruit";
	const country = s.country;
	const charId = firstGeneralOf(country);
	updateProfile(killer, (p) => {
		const uid = HttpService.GenerateGUID(false);
		const list = addGeneral(p.generals, charId, uid, os.time(), true);
		if (list === undefined) return;
		const city = placeInSlot(p.city, list, uid, 0);
		if (city === undefined) return;
		p.generals = list;
		p.city = city;
	});
	send(killer, stateOf(killer, s));
});

remotes.CityGo.OnServerEvent.Connect((player) => {
	const s = sessions.get(player);
	if (s === undefined || (s.phase !== "recruit" && s.phase !== "cityPrompt")) return;
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	const charId = firstGeneralCharId(player);
	const country = s.country;
	if (root === undefined || !root.IsA("BasePart") || charId === undefined || country === undefined) return;
	const top = plazaTop();
	s.phase = "city";
	root.CFrame = new CFrame(top.add(new Vector3(-10, 4, 0)), top.add(new Vector3(0, 4, 0)));
	s.npc?.Destroy();
	task.spawn(() => {
		s.npc = buildGeneral(charId, country, top.add(new Vector3(0, 0, 0)), new Vector3(-1, 0, 0));
	});
	send(player, stateOf(player, s));
});

Players.PlayerRemoving.Connect((p) => {
	const s = sessions.get(p);
	s?.npc?.Destroy();
	s?.bandit?.Destroy();
	sessions.delete(p);
});

// Dev hook (Studio, Play only): player attribute DevResetTutorial = true clears country, class, generals and city in memory.
function devReset(player: Player): void {
	if (!RunService.IsStudio() || !RunService.IsRunning()) return;
	if (player.GetAttribute("DevResetTutorial") !== true) return;
	player.SetAttribute("DevResetTutorial", undefined);
	updateProfile(player, (p) => {
		p.country = undefined;
		p.lordClass = undefined;
		p.starter = undefined;
		p.loadout = {};
		p.generals = [];
		p.city = { slots: [], lastCollect: 0 };
	});
	const s = sessions.get(player);
	s?.npc?.Destroy();
	s?.bandit?.Destroy();
	sessions.set(player, { phase: "faction", country: undefined, bandit: undefined, npc: undefined });
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	const spawn = Workspace.FindFirstChildOfClass("SpawnLocation");
	if (root !== undefined && root.IsA("BasePart") && spawn !== undefined) root.CFrame = new CFrame(spawn.Position.add(new Vector3(0, 5, 0)));
	send(player, { phase: "faction" });
}
Players.PlayerAdded.Connect((p) => p.GetAttributeChangedSignal("DevResetTutorial").Connect(() => devReset(p)));
for (const p of Players.GetPlayers()) p.GetAttributeChangedSignal("DevResetTutorial").Connect(() => devReset(p));
