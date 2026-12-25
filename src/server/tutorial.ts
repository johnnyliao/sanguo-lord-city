import { equipStarterArm } from "shared/armory";
// Server side of the first-minute tutorial: faction -> try the three red-tier weapons -> choose the starter weapon -> recruit the first general (bound) -> own city.
// A "new" player has no country or no generals. Every choice is validated here and saved through profile.ts.
import { addGeneral, placeInSlot, TUTORIAL_GOLD, type CitySlot } from "shared/city";
import { RAW_CHARACTERS, COUNTRY_INFO } from "shared/combat/data";
import { chooseClassGear } from "shared/loadout";
import type { Country, LordWeapon } from "shared/net";
import { START_GENERAL } from "shared/generals";
import { clearedKey, TUTORIAL_STAGE_ID } from "shared/story";
import { ADVISORS, getTutorialRemotes, isCountry, isLordWeapon, nextTrial, trialArmId, type TrialState, type TutorialPhase, type TutorialState } from "shared/tutorialNet";
import { spawnBandit, withdrawGuard } from "./enemies";
import { generalModel } from "./generalModel";
import { onTrial, resetCityUltimate, setTrialArm } from "./fieldCombatService";
import { getPlotOf, refreshPlotFaction } from "./plotService";
import { refreshCity } from "./displayService";
import { loadProfile, updateProfile } from "./profile";
import { GROUND_Y, plotCFrame } from "shared/mapLayout";

const Players = game.GetService("Players");
const Workspace = game.GetService("Workspace");
const HttpService = game.GetService("HttpService");
const RunService = game.GetService("RunService");

const remotes = getTutorialRemotes();
/** Enough for a few red-tier hits, so that a combo can be felt before the bandit falls. */
const TUTORIAL_BANDIT_HP = 120;
/** Seconds between looks for a missing bandit. */
const BANDIT_RESPAWN = 1;
/** Seconds from finishing a weapon to the next one, and the time an ultimate gets to play out (the longest, the spear's, is 3.9). */
const TRIAL_NEXT = 1.5;
const TRIAL_ULTIMATE = 4.2;
/** A missed trial ultimate is ready again after this long: once its own show is over (spear last hit about 3.4 s). */
const MISS_REFILL: Record<LordWeapon, number> = { sword: 2.6, spear: 3.9, fan: 3 };
const BANDIT_DISTANCE = 15;
/** The trial bandit stands this many degrees off the lord's facing, so that the lord's body does not hide it. */
const BANDIT_ANGLE = 30;
/** During the trial the lord's health never drops below this share of the maximum. */
const TRIAL_HEALTH_FLOOR = 0.3;
const CLASS_OF_WEAPON: Record<LordWeapon, "tiebi" | "mengjiang" | "junshi"> = { sword: "tiebi", spear: "mengjiang", fan: "junshi" };
/** The tutorial general appears this far from its owner (studs, flat distance), at a random angle. */
const GENERAL_RING_MIN = 6;
const GENERAL_RING_MAX = 10;
/** A spot this close (studs, flat) to another player or another tutorial general is redrawn. */
const GENERAL_CLEAR = 2;
/** Spot draws before giving up; the last draw is used then. */
const GENERAL_TRIES = 8;
/** Tutorial arenas: one private 80 x 80 platform per new player, far from the map, ARENA_SPACING studs apart along X. */
const ARENA_COUNT = 12;
const ARENA_ORIGIN_X = 2000;
const ARENA_ORIGIN_Z = 2000;
const ARENA_SPACING = 400;
const ARENA_HALF = 40;
const ARENA_WALL_HEIGHT = 12;
/** Bandit and general spots stay this far inside the platform edge. */
const ARENA_INSET = 3;
const ARENA_FOLDER = "TutorialArenas";
/** Floor thickness (top stays at GROUND_Y): thick enough that nobody pushed into it falls out of the bottom. */
const ARENA_FLOOR_THICKNESS = 16;
const STREAM_TIMEOUT = 4;
/** Seconds the character stays anchored after arriving, so a mobile client can finish loading the arena. */
const ARRIVE_SETTLE = 0.3;

interface Session {
	phase: TutorialPhase;
	country: Country | undefined;
	bandit: Model | undefined;
	npc: Model | undefined;
	trial: TrialState | undefined;
	/** Weapons whose attack and ultimate have both hit. Memory only: leaving mid-tutorial starts over. */
	done: LordWeapon[];
	/** Goes up with every change of trial or screen; delayed work of an older run stops. */
	run: number;
	ultimateAt: number;
	/** The tutorial arena this player plays in; undefined after the tutorial ends, or when every arena was taken. */
	arenaIndex: number | undefined;
}
const sessions = new Map<Player, Session>();
function newSession(): Session {
	return { phase: "faction", country: undefined, bandit: undefined, npc: undefined, trial: undefined, done: [], run: 0, ultimateAt: 0, arenaIndex: undefined };
}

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

function flatDistance(a: Vector3, b: Vector3): number {
	return new Vector3(a.X - b.X, 0, a.Z - b.Z).Magnitude;
}

/**
 * Ground spot for a player's tutorial general, beside the player's stand point `stand`: a random angle, GENERAL_RING_MIN to
 * GENERAL_RING_MAX studs away. Redrawn while it is within GENERAL_CLEAR studs of another player or another tutorial general,
 * up to GENERAL_TRIES draws; the last draw is kept if all of them are too close. `ground` is the floor height of the spot.
 */
function generalSpotBeside(player: Player, stand: Vector3, ground: number): Vector3 {
	const taken: Vector3[] = [];
	for (const p of Players.GetPlayers()) {
		const root = p.Character?.FindFirstChild("HumanoidRootPart");
		if (p !== player && root !== undefined && root.IsA("BasePart")) taken.push(root.Position);
	}
	for (const [other, o] of sessions) {
		const root = o.npc?.FindFirstChild("HumanoidRootPart");
		if (other !== player && root !== undefined && root.IsA("BasePart")) taken.push(root.Position);
	}
	let spot = new Vector3(stand.X, ground, stand.Z);
	for (let i = 0; i < GENERAL_TRIES; i++) {
		const angle = math.random() * math.pi * 2;
		const dist = GENERAL_RING_MIN + math.random() * (GENERAL_RING_MAX - GENERAL_RING_MIN);
		spot = new Vector3(stand.X + math.cos(angle) * dist, ground, stand.Z + math.sin(angle) * dist);
		if (!taken.some((t) => flatDistance(t, spot) < GENERAL_CLEAR)) break;
	}
	return spot;
}

function buildGeneral(charId: string, country: Country, at: Vector3, facing: Vector3, owner: number): Model {
	const cloth = Color3.fromHex(string.format("%06x", COUNTRY_INFO[country].color));
	const model = generalModel(charId, cloth);
	model.Name = "General_" + charId;
	model.SetAttribute("TutorialOwner", owner);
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

// ---------- tutorial arenas (a private platform per new player, far from the map) ----------

function arenaCenter(index: number): Vector3 {
	return new Vector3(ARENA_ORIGIN_X + index * ARENA_SPACING, GROUND_Y, ARENA_ORIGIN_Z);
}

/** Builds all arena platforms (top surface at GROUND_Y) with invisible walls on the four edges. Runs once when the server starts. */
function buildArenas(): void {
	let folder = Workspace.FindFirstChild(ARENA_FOLDER) as Folder | undefined;
	if (folder === undefined) {
		folder = new Instance("Folder");
		folder.Name = ARENA_FOLDER;
		folder.Parent = Workspace;
	}
	const edge = ARENA_HALF - 0.5;
	const wallY = ARENA_WALL_HEIGHT / 2;
	for (let i = 0; i < ARENA_COUNT; i++) {
		const c = arenaCenter(i);
		const floor = new Instance("Part");
		floor.Name = string.format("Arena%02d", i + 1);
		floor.Anchored = true;
		floor.Size = new Vector3(ARENA_HALF * 2, ARENA_FLOOR_THICKNESS, ARENA_HALF * 2);
		floor.CFrame = new CFrame(c.X, GROUND_Y - ARENA_FLOOR_THICKNESS / 2, c.Z);
		floor.Color = Color3.fromRGB(96, 150, 72);
		floor.Material = Enum.Material.Grass;
		floor.TopSurface = Enum.SurfaceType.Smooth;
		floor.Parent = folder;
		// Invisible walls on the four edges: a knocked-back bandit or a walking player stops at the edge instead of falling off.
		const walls: [string, Vector3, Vector3][] = [
			["WallNorth", new Vector3(0, wallY, -edge), new Vector3(ARENA_HALF * 2, ARENA_WALL_HEIGHT, 1)],
			["WallSouth", new Vector3(0, wallY, edge), new Vector3(ARENA_HALF * 2, ARENA_WALL_HEIGHT, 1)],
			["WallWest", new Vector3(-edge, wallY, 0), new Vector3(1, ARENA_WALL_HEIGHT, ARENA_HALF * 2)],
			["WallEast", new Vector3(edge, wallY, 0), new Vector3(1, ARENA_WALL_HEIGHT, ARENA_HALF * 2)],
		];
		for (const [name, offset, size] of walls) {
			const wall = new Instance("Part");
			wall.Name = name;
			wall.Anchored = true;
			wall.Transparency = 1;
			wall.Size = size;
			wall.CFrame = new CFrame(c.add(offset));
			wall.Parent = floor;
		}
	}
}
buildArenas();

/** A free arena index (no session holds it), or undefined when all ARENA_COUNT are taken. Pure lookup: callers store the result in the same run. */
function freeArena(): number | undefined {
	const taken: boolean[] = [];
	for (const [, o] of sessions) {
		if (o.arenaIndex !== undefined) taken[o.arenaIndex] = true;
	}
	for (let i = 0; i < ARENA_COUNT; i++) {
		if (taken[i] !== true) return i;
	}
	return undefined;
}

/** Keeps a point on the usable floor of arena `index` (ARENA_INSET from the walls). */
function insideArena(index: number, p: Vector3): Vector3 {
	const c = arenaCenter(index);
	const half = ARENA_HALF - ARENA_INSET;
	return new Vector3(math.clamp(p.X, c.X - half, c.X + half), p.Y, math.clamp(p.Z, c.Z - half, c.Z + half));
}

/**
 * Puts the player's character on the centre of arena `index`, standing on the platform. The character is anchored first,
 * the arena is streamed in (mobile clients under StreamingEnabled would otherwise fall through it), then it is moved and
 * kept still for ARRIVE_SETTLE. The anchor is always released afterwards. Yields while streaming.
 */
function moveToArena(player: Player, index: number): void {
	const character = player.Character;
	const root = character?.FindFirstChild("HumanoidRootPart");
	if (character === undefined || root === undefined || !root.IsA("BasePart")) return;
	const target = arenaCenter(index).add(new Vector3(0, 4, 0));
	// Only release an anchor this function set.
	const held = !root.Anchored;
	if (held) root.Anchored = true;
	const [ok, err] = pcall(() => {
		root.AssemblyLinearVelocity = Vector3.zero;
		root.AssemblyAngularVelocity = Vector3.zero;
		const [streamed, streamErr] = pcall(() => player.RequestStreamAroundAsync(target, STREAM_TIMEOUT));
		if (!streamed) warn(`[tutorial] stream request failed: ${streamErr}`);
		if (player.Parent !== Players || player.Character !== character || root.Parent === undefined) return;
		character.PivotTo(new CFrame(target));
		root.AssemblyLinearVelocity = Vector3.zero;
		root.AssemblyAngularVelocity = Vector3.zero;
		task.wait(ARRIVE_SETTLE);
	});
	if (!ok) warn(`[tutorial] arena move failed: ${err}`);
	if (held && root.Parent !== undefined) {
		root.AssemblyLinearVelocity = Vector3.zero;
		root.Anchored = false;
	}
}

/** Gives a new tutorial player a free arena and moves the character there. With every arena taken the player stays where they are. */
function assignArena(player: Player, s: Session): void {
	s.arenaIndex = freeArena();
	if (s.arenaIndex === undefined) {
		warn(`[tutorial] all ${ARENA_COUNT} tutorial arenas are in use; this player keeps the spawn position`);
		return;
	}
	moveToArena(player, s.arenaIndex);
}

/** While the player is in the trial phase, a hit never takes this character below TRIAL_HEALTH_FLOOR. */
function holdHealth(player: Player, ch: Model): void {
	const hum = ch.FindFirstChildOfClass("Humanoid");
	if (hum === undefined || hum.GetAttribute("TrialFloor") === true) return;
	hum.SetAttribute("TrialFloor", true);
	hum.HealthChanged.Connect((health) => {
		const floor = hum.MaxHealth * TRIAL_HEALTH_FLOOR;
		if (sessions.get(player)?.phase === "trial" && health > 0 && health < floor) hum.Health = floor;
	});
}

function refillHealth(player: Player): void {
	const hum = player.Character?.FindFirstChildOfClass("Humanoid");
	if (hum !== undefined && hum.Health > 0) hum.Health = hum.MaxHealth;
}

/** Every respawn of a player still in the tutorial goes back to that player's arena. */
function onCharacterSpawned(player: Player, ch: Model): void {
	task.spawn(() => {
		while (player.Parent === Players && player.Character === ch && ch.FindFirstChild("HumanoidRootPart") === undefined) task.wait(0.2);
		const s = sessions.get(player);
		if (s === undefined || player.Character !== ch) return;
		holdHealth(player, ch);
		if (s.arenaIndex === undefined) return;
		moveToArena(player, s.arenaIndex);
	});
}

/** The recruited general appears beside the player inside the arena, facing the player (it is cleared again at 回城). */
function showRecruitInArena(player: Player, s: Session, charId: string, country: Country): void {
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	if (root === undefined || !root.IsA("BasePart")) return;
	const stand = s.arenaIndex !== undefined ? insideArena(s.arenaIndex, root.Position) : root.Position;
	const picked = generalSpotBeside(player, stand, GROUND_Y);
	const at = s.arenaIndex !== undefined ? insideArena(s.arenaIndex, picked) : picked;
	task.spawn(() => {
		const facing = new Vector3(stand.X - at.X, 0, stand.Z - at.Z);
		const npc = buildGeneral(charId, country, at, facing, player.UserId);
		// Dropped quietly when the player left or already went back to the city while the rig was building.
		if (sessions.get(player) !== s || s.phase !== "recruit") {
			npc.Destroy();
			return;
		}
		s.npc?.Destroy();
		s.npc = npc;
	});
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
		s = newSession();
		sessions.set(player, s);
		// Studio quick start goes straight to the lobby. DevResetTutorial still opens the tutorial.
		if (RunService.IsStudio() && typeIs(Workspace.GetAttribute("DebugQuickStart"), "number")) {
			const quick = loadProfile(player);
			if (quick.country !== undefined && quick.generals.size() === 0) {
				grantStart(player, "sword", quick.country);
				setTrialArm(player, undefined);
			}
		}
		const p = loadProfile(player);
		if (isNewPlayer(p)) {
			s.phase = "faction";
			assignArena(player, s);
		} else {
			s.country = p.country;
			s.phase = "cityPrompt";
		}
	}
	return s;
}

function firstGeneralCharId(player: Player): string | undefined {
	const p = loadProfile(player);
	const slot0 = p.city.slots[0] as CitySlot | undefined;
	const g = p.generals.find((x) => x.uid === slot0?.uid) ?? p.generals.find((x) => x.bound) ?? p.generals[0];
	return g?.charId;
}

function stateOf(player: Player, s: Session): TutorialState {
	const withGeneral = s.phase === "recruit" || s.phase === "cityPrompt" || s.phase === "city";
	return {
		trial: s.trial !== undefined ? { ...s.trial } : undefined,
		done: [...s.done],
		phase: s.phase, plot: s.phase === "city" ? getPlotOf(player.UserId) : undefined, country: s.country, charId: withGeneral ? firstGeneralCharId(player) : undefined,
	};
}

remotes.Ready.OnServerEvent.Connect((player) => {
	task.spawn(() => {
		const s = waitReady(player);
		if (s !== undefined) send(player, stateOf(player, s));
	});
});

remotes.PickFaction.OnServerEvent.Connect((player, country) => {
	const s = sessions.get(player);
	if (s === undefined || s.phase !== "faction") return;
	if (!isCountry(country)) return;
	s.country = country;
	updateProfile(player, (p) => {
		p.country = country;
		p.starter = firstGeneralOf(country);
	});
	refreshPlotFaction(player.UserId, country);
	startTrial(player, s, nextTrial(s.done) ?? "sword");
});

// ---------- trying the three red-tier weapons ----------

function banditAlive(s: Session): boolean {
	const b = s.bandit;
	return b !== undefined && b.Parent !== undefined && (b.FindFirstChildOfClass("Humanoid")?.Health ?? 0) > 0;
}

function removeBandit(s: Session): void {
	// Also takes it off the enemy list; a plain Destroy would leave it there.
	if (s.bandit !== undefined) withdrawGuard(s.bandit);
	s.bandit = undefined;
}

/** Keeps one bandit in front of the player for as long as this trial run lasts: a beaten or lost one is replaced. */
function keepBandit(player: Player, s: Session, run: number): void {
	const current = () => sessions.get(player) === s && s.phase === "trial" && s.run === run;
	task.spawn(() => {
		while (current()) {
			const root = player.Character?.FindFirstChild("HumanoidRootPart");
			if (!banditAlive(s) && root !== undefined && root.IsA("BasePart")) {
				const look = root.CFrame.LookVector;
				const flat = new Vector3(look.X, 0, look.Z);
				const ahead = flat.Magnitude > 0.01 ? flat.Unit : new Vector3(0, 0, -1);
				const dir = CFrame.Angles(0, math.rad(BANDIT_ANGLE), 0).VectorToWorldSpace(ahead);
				let at = root.Position.add(dir.mul(BANDIT_DISTANCE));
				if (s.arenaIndex !== undefined) {
					at = insideArena(s.arenaIndex, at);
					// Facing a wall: the other side has room.
					if (flatDistance(at, root.Position) < BANDIT_DISTANCE / 2) at = insideArena(s.arenaIndex, root.Position.sub(dir.mul(BANDIT_DISTANCE)));
				}
				const bandit = spawnBandit(at.add(new Vector3(0, 1, 0)), undefined, player.UserId);
				const hum = bandit.FindFirstChildOfClass("Humanoid");
				if (hum !== undefined) {
					hum.MaxHealth = TUTORIAL_BANDIT_HP;
					hum.Health = TUTORIAL_BANDIT_HP;
				}
				// The rig build yields: nothing of an ended run stays in the arena.
				if (!current()) {
					withdrawGuard(bandit);
					return;
				}
				s.bandit = bandit;
			}
			task.wait(BANDIT_RESPAWN);
		}
	});
}

function startTrial(player: Player, s: Session, weapon: LordWeapon): void {
	removeBandit(s);
	s.phase = "trial";
	s.run += 1;
	s.trial = { weapon, arm: trialArmId(weapon), attack: false, ultimate: false, retry: nextTrial(s.done) === undefined };
	s.ultimateAt = 0;
	setTrialArm(player, s.trial.arm);
	resetCityUltimate(player);
	if (player.Character !== undefined) holdHealth(player, player.Character);
	refillHealth(player);
	send(player, stateOf(player, s));
	keepBandit(player, s, s.run);
}

function openChoice(player: Player, s: Session): void {
	s.phase = "choose";
	s.run += 1;
	s.trial = undefined;
	removeBandit(s);
	send(player, stateOf(player, s));
}

onTrial({
	hit: (player, weapon, ultimate) => {
		const s = sessions.get(player);
		const trial = s?.trial;
		if (s === undefined || trial === undefined || s.phase !== "trial" || trial.weapon !== weapon) return;
		if (ultimate ? trial.ultimate : trial.attack) return;
		if (ultimate) trial.ultimate = true;
		else trial.attack = true;
		if (trial.attack && trial.ultimate && !s.done.includes(weapon)) {
			s.done.push(weapon);
			// Leave time to see the end of the ultimate before the weapon changes.
			const run = s.run;
			task.delay(math.max(TRIAL_NEXT, s.ultimateAt + TRIAL_ULTIMATE - os.clock()), () => {
				if (sessions.get(player) !== s || s.phase !== "trial" || s.run !== run) return;
				const following = nextTrial(s.done);
				if (following !== undefined) startTrial(player, s, following);
				else openChoice(player, s);
			});
		}
		send(player, stateOf(player, s));
	},
	// A trial ultimate is ready again as soon as it is over, whether it hit or not; a miss does not wait for TRIAL_ULTIMATE.
	ultimate: (player, weapon) => {
		const s = sessions.get(player);
		if (s === undefined || s.phase !== "trial") return;
		s.ultimateAt = os.clock();
		const run = s.run;
		const current = () => sessions.get(player) === s && s.phase === "trial" && s.run === run;
		const wait = MISS_REFILL[weapon];
		task.delay(wait, () => {
			if (!current()) return;
			if (s.trial?.ultimate !== true) resetCityUltimate(player);
			else task.delay(TRIAL_ULTIMATE - wait, () => {
				if (current()) resetCityUltimate(player);
			});
		});
	},
});

remotes.TryWeapon.OnServerEvent.Connect((player, weapon) => {
	const s = sessions.get(player);
	if (s === undefined || s.phase !== "choose" || !isLordWeapon(weapon)) return;
	startTrial(player, s, weapon);
});

remotes.OpenChoice.OnServerEvent.Connect((player) => {
	const s = sessions.get(player);
	if (s === undefined || s.phase !== "trial" || s.trial?.retry !== true) return;
	openChoice(player, s);
});

/** The starter weapon and the first general go into the save together, so a disconnect never leaves one without the other. */
function grantStart(player: Player, weapon: LordWeapon, country: Country): void {
	updateProfile(player, (p) => {
		chooseClassGear(p, CLASS_OF_WEAPON[weapon]);
		equipStarterArm(p.armory, weapon);
		const now = os.time();
		const uid = HttpService.GenerateGUID(false);
		const list = addGeneral(p.generals, firstGeneralOf(country), uid, now, true);
		if (list === undefined) return;
		const change = placeInSlot(p.city, list, uid, 0, now);
		if (change === undefined) return;
		p.generals = list;
		p.city = change.city;
		p.coins += change.gold;
	});
	refreshCity(player.UserId);
}

remotes.ConfirmWeapon.OnServerEvent.Connect((player, weapon) => {
	const s = sessions.get(player);
	if (s === undefined || s.phase !== "choose" || s.country === undefined) return;
	if (!isLordWeapon(weapon) || nextTrial(s.done) !== undefined) return;
	const country = s.country;
	s.phase = "recruit";
	s.run += 1;
	grantStart(player, weapon, country);
	// The borrowed weapon goes back only after the save holds the chosen one: this puts the chosen one in the hand.
	setTrialArm(player, undefined);
	resetCityUltimate(player);
	showRecruitInArena(player, s, firstGeneralOf(country), country);
	send(player, stateOf(player, s));
});

/** Finishing the tutorial pays TUTORIAL_GOLD once. profile.tutorialGoldPaid marks it as paid; the tutorial stage is also marked cleared. */
function grantTutorialGold(player: Player): void {
	updateProfile(player, (p) => {
		if (p.tutorialGoldPaid) return;
		p.tutorialGoldPaid = true;
		p.coins += TUTORIAL_GOLD;
		const key = clearedKey(TUTORIAL_STAGE_ID);
		if (!p.cleared.includes(key)) p.cleared.push(key);
	});
}

/**
 * Studio only (never live): a player who owns nothing but the 本命 gets one ordinary general on stand 2, when explicitly
 * enabled for stealing tests.
 */
function studioTestGeneral(player: Player, starterId: string): void {
	if (!RunService.IsStudio() || Workspace.GetAttribute("DebugTestGeneral") !== true) return;
	updateProfile(player, (p) => {
		if (p.generals.some((g) => !g.isStarter)) return;
		const pick = RAW_CHARACTERS.find((d) => d.id !== starterId && !p.generals.some((g) => g.charId === d.id));
		if (pick === undefined) return;
		const now = os.time();
		const uid = HttpService.GenerateGUID(false);
		const list = addGeneral(p.generals, pick.id, uid, now, false);
		if (list === undefined) return;
		const change = placeInSlot(p.city, list, uid, 1, now);
		p.generals = list;
		if (change === undefined) return;
		p.city = change.city;
		p.coins += change.gold;
	});
	refreshCity(player.UserId);
}

remotes.CityGo.OnServerEvent.Connect((player) => {
	const s = sessions.get(player);
	if (s === undefined || (s.phase !== "recruit" && s.phase !== "cityPrompt")) return;
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	const charId = firstGeneralCharId(player);
	const country = s.country;
	if (root === undefined || !root.IsA("BasePart") || charId === undefined || country === undefined) return;
	// Only the recruit step completes the tutorial; a returning player (cityPrompt) gets no reward here.
	if (s.phase === "recruit") grantTutorialGold(player);
	studioTestGeneral(player, charId);
	// Enter just inside the gate, looking towards the display stands.
	const plot = getPlotOf(player.UserId);
	const landing = plot !== undefined
		? plotCFrame(plot - 1).mul(new CFrame(0, 4, -24)).mul(CFrame.Angles(0, math.pi, 0))
		: new CFrame(generalSpotBeside(player, plazaTop(), plazaTop().Y).add(new Vector3(0, 4, 0)));
	s.phase = "city";
	// The tutorial field is left behind: its bandit and the arena general go, the private advisor replaces them.
	removeBandit(s);
	s.arenaIndex = undefined;
	root.CFrame = landing;
	refillHealth(player);
	resetCityUltimate(player);
	s.npc?.Destroy();
	s.npc = undefined;
	// PlayerGui replicates only to this player. Keep the template through respawns.
	const gui = player.FindFirstChildOfClass("PlayerGui");
	if (gui) {
		gui.FindFirstChild("AdvisorTemplate")?.Destroy();
		const holder = new Instance("ScreenGui");
		holder.Name = "AdvisorTemplate";
		holder.ResetOnSpawn = false;
		holder.Enabled = false;
		const advisor = ADVISORS[country];
		const template = generalModel(advisor.id, Color3.fromHex(string.format("%06x", COUNTRY_INFO[country].color)));
		if (sessions.get(player) !== s) {
			template.Destroy();
			holder.Destroy();
			return;
		}
		template.Name = advisor.id;
		template.Parent = holder;
		holder.Parent = gui;
	}
	send(player, stateOf(player, s));
});

Players.PlayerRemoving.Connect((p) => {
	const s = sessions.get(p);
	s?.npc?.Destroy();
	if (s !== undefined) removeBandit(s);
	sessions.delete(p);
});

// Dev hook (Studio, Play only): player attribute DevResetTutorial = true clears country, class, generals, city and weapons in memory.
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
		p.city = { slots: [] };
		p.armory.owned = [];
		p.armory.equipped = undefined;
	});
	setTrialArm(player, undefined);
	const s = sessions.get(player);
	s?.npc?.Destroy();
	if (s !== undefined) removeBandit(s);
	// The old session (and its arena) is replaced first, so the new session can take a free arena again.
	const fresh = newSession();
	sessions.set(player, fresh);
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	const spawn = Workspace.FindFirstChildOfClass("SpawnLocation");
	if (root !== undefined && root.IsA("BasePart") && spawn !== undefined) root.CFrame = new CFrame(spawn.Position.add(new Vector3(0, 5, 0)));
	assignArena(player, fresh);
	send(player, { phase: "faction" });
}
Players.PlayerAdded.Connect((p) => {
	p.CharacterAdded.Connect((ch) => onCharacterSpawned(p, ch));
	p.GetAttributeChangedSignal("DevResetTutorial").Connect(() => devReset(p));
});
for (const p of Players.GetPlayers()) {
	p.CharacterAdded.Connect((ch) => onCharacterSpawned(p, ch));
	p.GetAttributeChangedSignal("DevResetTutorial").Connect(() => devReset(p));
}
