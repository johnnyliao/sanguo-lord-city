import { advanceSkill } from "shared/generalSkills";
// 副本核心引擎（資料驅動）：依 shared/dungeons.ts 註冊表建立各副本入口、分副本組隊倒數、獨立場地池、
// 波次推進、關主生成、結算評級發獎與傳回原位。獎勵次數只記在記憶體，不動存檔格式。
import { BANTER_TAG } from "shared/banter";
import { dailyUnlocked } from "shared/daily";
import {
	DEFAULT_DUNGEON_ID, dungeonArenaCentre, getDungeonDef, listDungeons, totalWavesOf,
	type DungeonDef, type DungeonId,
} from "shared/dungeons";
import { DUNGEON_ID, getDungeonRemotes, IN_DUNGEON, type DungeonScoreRow, type DungeonStateMsg, type LobbyView } from "shared/dungeonNet";
import {
	DUNGEON_ITEMS, type DungeonGrade, canEnter, canReward, computeDungeonGrade, getDungeonRewardForGrade, hpMult, rewardKey, selfTestDungeonRules, waveFor,
	type WavePlan,
} from "shared/dungeonRules";
import { MAP_RADIUS } from "shared/mapLayout";
import { finishFight } from "./contribution";
import { pushRoster } from "./displayService";
import { dressArena } from "./dungeonArenaArt";
import { EnemyDefeated, spawnBandit, spawnWildGeneral, withdrawGuard, type EnemyKind, type EnemyRole } from "./enemies";
import { registerBossPhase2Hook, setBossSkillKit } from "./enemySkills";
import { getEnemySkillRemotes } from "shared/enemySkillNet";
import { addItem } from "shared/armory";
import { getProfile, isHolding, updateProfile } from "./profile";
import { addLordXp } from "shared/rank";
import { notifyLordLevelUp } from "./fieldCombatService";

const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");
const HttpService = game.GetService("HttpService");
const remotes = getDungeonRemotes();

const TICK = 0.25;
const REQUEST_GAP = 0.3;
const STREAM_TIMEOUT = 4;
const DAY = 86400;
/** 角色樞紐離地高度。 */
const LIFT = 4.5;
/** 地板厚度：加厚後怪被打進地板也不會從底部穿出掉進虛空。 */
const FLOOR_THICKNESS = 20;
/** 回主地圖時多抬高的高度，腳不會插進地面。 */
const RETURN_LIFT = 2;
/** 傳送後保持固定的時間，讓手機端串流與碰撞穩定。 */
const SETTLE_SECONDS = 0.35;
const ENTER_SETTLE_SECONDS = 0.2;
/** 同一支隊伍兩次召集之間至少隔幾秒，避免洗頻。 */
const RECRUIT_COOLDOWN = 15;
/** 和 teleportService 的 offMap 一樣：離原點超過這個距離就是教學等場地，不能從那裡遠端加入隊伍。 */
const OFF_MAP_DISTANCE = MAP_RADIUS + 50;

const testFails = selfTestDungeonRules();
print(`[dungeon] self-test ${testFails.size() === 0 ? "passed" : "FAILED: " + testFails.join(", ")}`);

interface Run {
	id: string;
	def: DungeonDef;
	arena: number;
	arenaKey: string;
	centre: Vector3;
	model: Model;
	/** 開場人數，決定血量倍率；中途有人離開也不變。 */
	size: number;
	/** 成員 -> 回程位置；false 表示還在傳送進來。 */
	members: Map<Player, CFrame | false>;
	/** 還在傳送（進場或離場）的人數。歸零前不能拆場地。 */
	moving: number;
	started: boolean;
	over: boolean;
	endsAt: number;
	wave: number;
	/** 下一波的時間；undefined 表示這一波還在打。 */
	nextWaveAt: number | undefined;
	pending: number;
	living: Set<Model>;
	/** 開始戰鬥的伺服器時間，用來算通關秒數。 */
	startedAt: number;
	/** 每位成員本場的死亡次數。 */
	deaths: Map<Player, number>;
	/** 每位成員的死亡監聽（角色重生、Humanoid.Died）。 */
	deathWatch: Map<Player, RBXScriptConnection[]>;
	/** 每位成員目前角色的 Humanoid.Died；重生時換掉舊的，不會越積越多。 */
	diedConn: Map<Player, RBXScriptConnection>;
	/** 本場每位參與者（含中途離開的人）的 UserId -> 名字、傷害與擊殺，結算排行用。 */
	stats: Map<number, MemberStat>;
	/** 副本敵人 -> 傷害紀錄用的血量監聽；敵人倒下或被撤走時斷開。 */
	damageWatch: Map<Model, EnemyWatch>;
}

interface MemberStat {
	name: string;
	damage: number;
	kills: number;
}

interface EnemyWatch {
	conn: RBXScriptConnection | undefined;
	health: number;
	pending: number;
	closing: boolean;
	killer: Player | undefined;
}

type EndReason = "cleared" | "timeout" | "spawnFailed" | "empty";

interface Lobby {
	dungeonId: DungeonId;
	members: Player[];
	startsAt: number;
	/** 從遠端（召集橫幅、不在入口旁）加入的人：等待時不因離開入口而被踢，出發時也從原地傳進場地。 */
	remote: Set<Player>;
	/** 上次召集的伺服器時間；undefined 表示還沒召集過。 */
	recruitedAt: number | undefined;
}

const runs = new Map<string, Run>();
const runOf = new Map<Player, Run>();
const enemyRun = new Map<Model, Run>();
const lobbies = new Map<DungeonId, Lobby>();
/** 離場時倒地的人：復活後才送回原位。 */
const homeAfterSpawn = new Map<Player, CFrame>();
const lastRequest = new Map<Player, number>();
const paid = new Set<string>();
/** 以 UserId 記錄，重新加入同一台伺服器也不會重算。 */
const rewardsToday = new Map<string, { day: number; count: number }>();

function send(player: Player, msg: DungeonStateMsg): void {
	if (player.Parent === Players) remotes.DungeonState.FireClient(player, msg);
}
function tell(player: Player, message: string): void {
	send(player, { kind: "notice", message });
}
function flat(v: Vector3): Vector3 {
	return new Vector3(v.X, 0, v.Z);
}
function liveRoot(player: Player): BasePart | undefined {
	const character = player.Character;
	const hum = character?.FindFirstChildOfClass("Humanoid");
	const root = character?.FindFirstChild("HumanoidRootPart");
	if (hum === undefined || hum.Health <= 0 || root === undefined || !root.IsA("BasePart")) return undefined;
	return root;
}

// ---------- 建造 ----------

function block(parent: Instance, name: string, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material, solid = true): Part {
	const part = new Instance("Part");
	part.Name = name;
	part.Anchored = true;
	part.CanCollide = solid;
	part.CanQuery = solid;
	part.CanTouch = false;
	part.Size = size;
	part.CFrame = cf;
	part.Color = color;
	part.Material = material;
	part.TopSurface = Enum.SurfaceType.Smooth;
	part.BottomSurface = Enum.SurfaceType.Smooth;
	part.Parent = parent;
	return part;
}

const WOOD = Color3.fromRGB(112, 74, 44);
const STONE = Color3.fromRGB(128, 116, 100);
const EARTH = Color3.fromRGB(176, 142, 92);

/** 入口：不擋路的木門框，中間一片光幕。 */
function buildEntrance(def: DungeonDef): ProximityPrompt {
	const model = new Instance("Model");
	model.Name = def.id === DEFAULT_DUNGEON_ID ? "DungeonEntrance" : `DungeonEntrance_${def.id}`;
	const pos = def.entrance.position;
	const accent = def.entrance.accentColor;
	const cf = CFrame.lookAt(pos, new Vector3(0, pos.Y, 0));
	for (const side of [-1, 1]) {
		block(model, "Post", new Vector3(1.4, 12, 1.4), cf.mul(new CFrame(side * 5, 6, 0)), WOOD, Enum.Material.Wood, false);
		block(model, "Foot", new Vector3(2.4, 1.4, 2.4), cf.mul(new CFrame(side * 5, 0.9, 0)), STONE, Enum.Material.Slate, false);
		block(model, "Banner", new Vector3(1.8, 6, 0.2), cf.mul(new CFrame(side * 7, 8, 0)), accent, Enum.Material.Fabric, false);
	}
	block(model, "Lintel", new Vector3(16, 1.4, 1.8), cf.mul(new CFrame(0, 12, 0)), WOOD, Enum.Material.Wood, false);
	const glow = block(model, "Glow", new Vector3(8.6, 10.6, 0.3), cf.mul(new CFrame(0, 6, 0)), accent, Enum.Material.Neon, false);
	glow.Transparency = 0.55;
	glow.CastShadow = false;
	const light = new Instance("PointLight");
	light.Color = accent;
	light.Range = 14;
	light.Shadows = false;
	light.Parent = glow;

	const tag = new Instance("BillboardGui");
	tag.AddTag("PlaceLabel");
	tag.Name = "EntranceLabel";
	tag.Size = UDim2.fromOffset(170, 36);
	tag.StudsOffsetWorldSpace = new Vector3(0, 9, 0);
	tag.MaxDistance = 155;
	tag.Adornee = glow;
	tag.Parent = glow;
	const label = new Instance("TextLabel");
	label.Size = UDim2.fromScale(1, 1);
	label.BackgroundTransparency = 1;
	label.Text = def.name;
	label.TextScaled = true;
	label.Font = Enum.Font.GothamBold;
	label.TextColor3 = def.entrance.labelColor;
	label.TextStrokeTransparency = 0.3;
	label.Parent = tag;

	const spot = new Instance("Attachment");
	spot.Position = new Vector3(0, -3, 0);
	spot.Parent = glow;
	const prompt = new Instance("ProximityPrompt");
	prompt.Name = "DungeonPrompt";
	prompt.ActionText = def.entrance.actionText;
	prompt.ObjectText = def.name;
	prompt.KeyboardKeyCode = Enum.KeyCode.E;
	prompt.RequiresLineOfSight = false;
	prompt.MaxActivationDistance = 10;
	prompt.Parent = spot;
	model.Parent = Workspace;
	return prompt;
}

/** 地板＋八面切角牆，並交由 dungeonArenaArt 依 arenaTheme 布置美術。 */
function buildArena(def: DungeonDef, index: number): Model {
	const model = new Instance("Model");
	model.Name = def.id === DEFAULT_DUNGEON_ID ? `DungeonArena${index + 1}` : `DungeonArena_${def.id}_${index + 1}`;
	model.ModelStreamingMode = Enum.ModelStreamingMode.Persistent;
	const centre = dungeonArenaCentre(def, index);
	const at = new CFrame(centre);
	const radius = def.arena.radius;
	const wallHeight = def.arena.wallHeight;
	const full = radius * 2;
	block(model, "Floor", new Vector3(full + 4, FLOOR_THICKNESS, full + 4), at.mul(new CFrame(0, -FLOOR_THICKNESS / 2, 0)), EARTH, Enum.Material.Sandstone);
	const corner = 2 * radius * math.tan(math.pi / 8) + 2;
	for (let i = 0; i < 8; i++) {
		const straight = i % 2 === 0;
		const face = at.mul(CFrame.Angles(0, (i * math.pi) / 4, 0));
		const wide = straight ? full + 4 : corner;
		const out = radius + 1;
		block(model, straight ? "Wall" : "Corner", new Vector3(wide, wallHeight, 2), face.mul(new CFrame(0, wallHeight / 2, -out)), WOOD, Enum.Material.WoodPlanks);
		block(model, "Rail", new Vector3(corner, 1.6, 0.6), face.mul(new CFrame(0, 1, -out + 1.2)), STONE, Enum.Material.Slate, false);
		block(model, "Banner", new Vector3(5, 11, 0.2), face.mul(new CFrame(0, 13, -out + 1.2)), def.entrance.accentColor, Enum.Material.Fabric, false);
	}
	dressArena(model, centre, radius, def.arena.theme, def);
	model.Parent = Workspace;
	return model;
}

// ---------- 移動 ----------

function stream(player: Player, at: Vector3): void {
	const [ok, err] = pcall(() => player.RequestStreamAroundAsync(at, STREAM_TIMEOUT));
	if (!ok) warn(`[dungeon] stream request failed: ${err}`);
}
function stopMotion(root: BasePart): void {
	const hum = root.Parent?.FindFirstChildOfClass("Humanoid");
	if (hum !== undefined) hum.Sit = false;
	root.AssemblyLinearVelocity = Vector3.zero;
	root.AssemblyAngularVelocity = Vector3.zero;
}
function safeTeleport(player: Player, cf: CFrame, liftY = 0, settle = SETTLE_SECONDS, beforeMove?: () => boolean): boolean {
	const character = player.Character;
	const root = liveRoot(player);
	if (character === undefined || root === undefined) {
		beforeMove?.();
		return false;
	}
	const held = !root.Anchored;
	if (held) root.Anchored = true;
	let placed = false;
	const [ok, err] = pcall(() => {
		stopMotion(root);
		stream(player, cf.Position);
		if (beforeMove !== undefined && !beforeMove()) return;
		if (player.Parent !== Players || player.Character !== character || root.Parent === undefined) return;
		stopMotion(root);
		character.PivotTo(cf.add(new Vector3(0, liftY, 0)));
		stopMotion(root);
		placed = true;
		task.wait(settle);
	});
	if (!ok) warn(`[dungeon] safe teleport failed: ${err}`);
	if (held && root.Parent !== undefined) {
		stopMotion(root);
		root.Anchored = false;
	}
	return placed && player.Parent === Players && player.Character === character;
}
function place(player: Player, cf: CFrame): boolean {
	const root = liveRoot(player);
	const character = player.Character;
	if (root === undefined || character === undefined) return false;
	const hum = character.FindFirstChildOfClass("Humanoid");
	if (hum !== undefined) hum.Sit = false;
	root.AssemblyLinearVelocity = Vector3.zero;
	root.AssemblyAngularVelocity = Vector3.zero;
	character.PivotTo(cf);
	return true;
}
function arrival(run: Run, slot: number): CFrame {
	const x = (slot - (run.size - 1) / 2) * run.def.arena.arriveSpacing;
	const at = run.centre.add(new Vector3(x, LIFT, run.def.arena.arriveOffset));
	return CFrame.lookAt(at, new Vector3(at.X, at.Y, run.centre.Z));
}
function slotOf(run: Run, player: Player): number {
	let slot = 0;
	for (const [member] of run.members) {
		if (member === player) return slot;
		slot++;
	}
	return 0;
}

function refusal(player: Player, def: DungeonDef, anywhere = false): string | undefined {
	const p = getProfile(player);
	const root = liveRoot(player);
	if (anywhere && root !== undefined && flat(root.Position).Magnitude > OFF_MAP_DISTANCE) return "現在不能進入試煉";
	return canEnter({
		alive: root !== undefined,
		distance: anywhere ? 0 : root !== undefined ? flat(root.Position.sub(def.entrance.position)).Magnitude : math.huge,
		tutorialDone: p !== undefined && dailyUnlocked(p) && p.generals.size() > 0,
		inTutorial: player.GetAttribute("InTutorial") === true,
		holding: isHolding(player.UserId),
		capturing: player.GetAttribute("Capturing") === true,
		inDungeon: runOf.has(player),
	}, def);
}

// ---------- 一場試煉 ----------

function runMemberIds(run: Run): number[] {
	const ids: number[] = [];
	for (const [player] of run.members) ids.push(player.UserId);
	return ids;
}
function runState(run: Run): DungeonStateMsg {
	const total = totalWavesOf(run.def);
	return {
		kind: "run", dungeonId: run.def.id, wave: run.wave, waves: total, boss: run.wave === total,
		remaining: run.living.size() + run.pending, endsAt: run.endsAt,
		members: runMemberIds(run),
	};
}
function sendRun(run: Run): void {
	for (const [player] of run.members) send(player, runState(run));
}

// ---------- 死亡次數（評級用） ----------

function unwatchDeaths(run: Run, player: Player): void {
	const conns = run.deathWatch.get(player);
	if (conns === undefined) return;
	run.deathWatch.delete(player);
	for (const conn of conns) conn.Disconnect();
	run.diedConn.get(player)?.Disconnect();
	run.diedConn.delete(player);
}
function watchCharacterDeath(run: Run, player: Player, character: Model): void {
	const conns = run.deathWatch.get(player);
	if (conns === undefined) return;
	task.spawn(() => {
		const hum = character.WaitForChild("Humanoid", 10);
		if (hum === undefined || !hum.IsA("Humanoid")) return;
		if (run.deathWatch.get(player) !== conns || run.over) return;
		if (player.Character !== character) return;
		run.diedConn.get(player)?.Disconnect();
		run.diedConn.set(player, hum.Died.Connect(() => {
			if (run.over || runOf.get(player) !== run || !run.members.has(player)) return;
			run.deaths.set(player, (run.deaths.get(player) ?? 0) + 1);
		}));
	});
}
function watchDeaths(run: Run, player: Player): void {
	unwatchDeaths(run, player);
	run.deathWatch.set(player, []);
	if (!run.deaths.has(player)) run.deaths.set(player, 0);
	run.deathWatch.get(player)!.push(player.CharacterAdded.Connect((character) => watchCharacterDeath(run, player, character)));
	const character = player.Character;
	if (character !== undefined) watchCharacterDeath(run, player, character);
}

// ---------- 傷害與擊殺（結算排行用） ----------

const CREDIT_MELEE = 18;
const CREDIT_RANGE = 45;

function addDamage(run: Run, player: Player | undefined, amount: number): void {
	if (player === undefined || amount <= 0) return;
	const stat = run.stats.get(player.UserId);
	if (stat !== undefined) stat.damage += amount;
}

function flatDistance(a: Instance | undefined, to: Vector3): number {
	const root = a?.FindFirstChild("HumanoidRootPart");
	return root?.IsA("BasePart") ? flat(root.Position.sub(to)).Magnitude : math.huge;
}

function guessAttacker(run: Run, model: Model, known?: Player): Player | undefined {
	if (known !== undefined && run.stats.has(known.UserId)) return known;
	const here: Player[] = [];
	for (const [player] of run.members) if (player.Parent === Players) here.push(player);
	if (here.size() === 1) return here[0];
	const root = model.FindFirstChild("HumanoidRootPart");
	if (root === undefined || !root.IsA("BasePart") || here.size() === 0) return known;
	let best: Player | undefined;
	let bestDist = math.huge;
	let bestNear: Player | undefined;
	let bestNearDist = math.huge;
	for (const player of here) {
		const dist = math.min(
			flatDistance(player.Character, root.Position),
			flatDistance(Workspace.FindFirstChild("Companion_" + player.UserId), root.Position),
		);
		if (dist < bestDist) {
			bestDist = dist;
			best = player;
		}
		if (dist <= CREDIT_MELEE && dist < bestNearDist) {
			bestNearDist = dist;
			bestNear = player;
		}
	}
	if (bestNear !== undefined) return bestNear;
	if (best !== undefined && bestDist <= CREDIT_RANGE) return best;
	return best;
}

function onEnemyHealth(run: Run, model: Model, watch: EnemyWatch, health: number): void {
	const dealt = watch.health - math.max(0, health);
	watch.health = health;
	if (dealt <= 0 || run.over) return;
	if (health <= 0) {
		watch.pending += dealt;
		return;
	}
	addDamage(run, guessAttacker(run, model), dealt);
}

function watchDamage(run: Run, model: Model): void {
	const hum = model.FindFirstChildOfClass("Humanoid");
	if (hum === undefined || run.damageWatch.has(model)) return;
	const watch: EnemyWatch = { conn: undefined, health: hum.Health, pending: 0, closing: false, killer: undefined };
	watch.conn = hum.HealthChanged.Connect((health) => onEnemyHealth(run, model, watch, health));
	run.damageWatch.set(model, watch);
}

function unwatchDamage(run: Run, model: Model, killer?: Player, later = false): void {
	const watch = run.damageWatch.get(model);
	if (watch === undefined) return;
	if (!later && killer !== undefined && watch.pending === 0 && !watch.closing) {
		watch.closing = true;
		watch.killer = killer;
		task.defer(() => unwatchDamage(run, model, watch.killer, true));
		return;
	}
	run.damageWatch.delete(model);
	watch.conn?.Disconnect();
	if (watch.pending > 0) {
		const pending = watch.pending;
		watch.pending = 0;
		addDamage(run, guessAttacker(run, model, killer), pending);
	}
}

function scoreboard(run: Run): DungeonScoreRow[] {
	const rows: DungeonScoreRow[] = [];
	for (const [userId, stat] of run.stats) {
		let deaths = 0;
		for (const [player, count] of run.deaths) if (player.UserId === userId) deaths = count;
		rows.push({ userId, name: stat.name, damage: math.floor(stat.damage + 0.5), kills: stat.kills, deaths });
	}
	rows.sort((a, b) => (a.damage !== b.damage ? a.damage > b.damage : a.kills !== b.kills ? a.kills > b.kills : a.userId < b.userId));
	return rows;
}

/** 離開這一場並回到原位。離線的人只清資料。 */
function depart(run: Run, player: Player): void {
	const back = run.members.get(player);
	if (back === undefined) return;
	unwatchDeaths(run, player);
	run.members.delete(player);
	runOf.delete(player);
	if (!run.over && run.started) sendRun(run);
	if (player.Parent !== Players) return;
	player.SetAttribute(IN_DUNGEON, undefined);
	player.SetAttribute(DUNGEON_ID, undefined);
	send(player, { kind: "idle" });
	if (back === false) return;
	run.moving++;
	task.spawn(() => {
		const moved = safeTeleport(player, back, RETURN_LIFT);
		if (player.Parent === Players && !moved) homeAfterSpawn.set(player, back);
		run.moving--;
	});
}

function withdrawAll(run: Run): void {
	for (const model of run.living) {
		enemyRun.delete(model);
		unwatchDamage(run, model);
		withdrawGuard(model);
	}
	run.living.clear();
	for (const [model] of run.damageWatch) unwatchDamage(run, model);
	run.damageWatch.clear();
}

/** 送走所有人，等大家都離開地板才拆場地、空出位置。 */
function closeRun(run: Run): void {
	const players: Player[] = [];
	for (const [player] of run.members) players.push(player);
	for (const player of players) depart(run, player);
	withdrawAll(run);
	const prefix = run.id + ":";
	for (const key of [...paid]) if (key.sub(1, prefix.size()) === prefix) paid.delete(key);
	while (run.moving > 0) task.wait(0.1);
	run.model.Destroy();
	runs.delete(run.arenaKey);
}

/** 今天的日序；順便清掉前幾天的領獎次數。 */
function rewardDayKey(dungeonId: DungeonId, userId: number): string {
	return `${dungeonId}:${userId}`;
}
function today(): number {
	const day = math.floor(os.time() / DAY);
	for (const [key, seen] of rewardsToday) if (seen.day !== day) rewardsToday.delete(key);
	return day;
}
function usedToday(dungeonId: DungeonId, userId: number): number {
	const day = today();
	const seen = rewardsToday.get(rewardDayKey(dungeonId, userId));
	return seen !== undefined && seen.day === day ? seen.count : 0;
}

/** 先記「已發」再加獎勵，所以重複呼叫也不會多發。回傳是否真的發了。 */
function reward(run: Run, player: Player, grade: DungeonGrade): boolean {
	const used = usedToday(run.def.id, player.UserId);
	if (player.Parent !== Players || getProfile(player) === undefined || !canReward(run.id, player.UserId, used, paid, run.def)) return false;
	paid.add(rewardKey(run.id, player.UserId));
	rewardsToday.set(rewardDayKey(run.def.id, player.UserId), { day: today(), count: used + 1 });
	const { gold, shards, xp } = getDungeonRewardForGrade(grade, run.def);
	let beforeLevel = 1;
	let afterLevel = 1;
	let advanced = false;
	updateProfile(player, (p) => {
		for (const item of DUNGEON_ITEMS[grade]) addItem(p.armory, item.id, item.count);
		p.coins += gold;
		p.shards.common += shards;
		beforeLevel = p.lordLevel;
		advanced = xp > 0 && addLordXp(p, xp);
		afterLevel = p.lordLevel;
	});
	if (advanced) notifyLordLevelUp(player, beforeLevel, afterLevel);
	pushRoster(player);
	return true;
}

function finishRun(run: Run, won: boolean, reason: EndReason = won ? "cleared" : "timeout"): void {
	if (run.over) return;
	run.over = true;
	withdrawAll(run);
	const clearSeconds = run.startedAt > 0 ? math.max(0, math.floor(Workspace.GetServerTimeNow() - run.startedAt)) : 0;
	for (const [player] of run.members) {
		unwatchDeaths(run, player);
		const deaths = run.deaths.get(player) ?? 0;
		const grade = computeDungeonGrade(deaths, run.def);
		const tier = getDungeonRewardForGrade(grade, run.def);
		// 任務只看本人通關評價，當日獎勵領滿也能累計。
		if (won && (grade === "A" || grade === "S") && getProfile(player)) {
			updateProfile(player, p => advanceSkill(p.skillQuests, "fan"));
		}
		const got = won && reward(run, player, grade);
		send(player, {
			kind: "result", dungeonId: run.def.id, won, reason: won ? "cleared" : reason, gold: got ? tier.gold : 0, shards: got ? tier.shards : 0, xp: got ? tier.xp : 0, limited: won && !got,
			grade, deaths, clearSeconds, scoreboard: scoreboard(run),
		});
	}
	print(`[dungeon] ${run.def.id}/${run.id} ${won ? "won" : "ended"} at wave ${run.wave}, ${run.members.size()} left`);
	task.delay(run.members.size() > 0 ? run.def.resultSeconds : 0, () => closeRun(run));
}

function track(run: Run, model: Model): void {
	if (run.over) {
		withdrawGuard(model);
		return;
	}
	model.SetAttribute("DungeonRun", run.id);
	run.living.add(model);
	enemyRun.set(model, run);
	watchDamage(run, model);
}

function summonBossReinforcements(run: Run, boss: Model): void {
	if (run.over || !run.living.has(boss)) return;
	const roles: EnemyRole[] = run.def.boss.phase2Reinforcements ?? [];
	if (roles.size() === 0) return;
	const scale = hpMult(run.size, run.def);
	const ring = run.def.arena.spawnRing;
	run.pending += roles.size();
	for (let i = 0; i < roles.size(); i++) {
		const role = roles[i];
		const side = i % 2 === 0 ? 1 : -1;
		const at = run.centre.add(new Vector3(side * ring, LIFT, 0));
		task.spawn(() => {
			const [ok, err] = pcall(() => {
				if (run.over) return;
				const bandit = spawnBandit(at, run.centre, undefined, "normal", role, run.def.id === "chibi_fire" ? (role === "ranged" ? "bow" : "spear") : "yellow");
				const hum = bandit.FindFirstChildOfClass("Humanoid");
				if (hum !== undefined) {
					hum.MaxHealth *= scale;
					hum.Health = hum.MaxHealth;
				}
				track(run, bandit);
			});
			run.pending--;
			if (!ok) warn(`[dungeon] boss reinforcement failed: ${err}`);
			else if (!run.over) sendRun(run);
		});
	}
	sendRun(run);
}

function spawnBoss(run: Run, plan: WavePlan): Model {
	const bossDef = run.def.boss;
	const boss = spawnWildGeneral(run.centre.add(new Vector3(0, LIFT, 0)), run.centre, bossDef.charId, {
		hpMult: plan.hpMult,
		title: bossDef.title,
		scale: bossDef.scale,
		mutationId: bossDef.mutationId,
	});
	if (bossDef.transformable === true) {
		boss.SetAttribute("BossTransformable", true);
		if (bossDef.phase2Scale !== undefined) boss.SetAttribute("BossPhase2Scale", bossDef.phase2Scale);
		if (bossDef.phase2MutationId !== undefined) boss.SetAttribute("BossPhase2MutationId", bossDef.phase2MutationId);
	}
	if (bossDef.phase2Label !== undefined) boss.SetAttribute("BossPhase2Label", bossDef.phase2Label);
	if (bossDef.skillKit !== undefined) setBossSkillKit(boss, bossDef.skillKit);
	finishFight(boss);
	boss.SetAttribute("BattleId", undefined);
	boss.RemoveTag(BANTER_TAG);
	const chip = boss.FindFirstChild("Chip", true);
	if (chip?.IsA("TextLabel")) chip.Text = bossDef.chipText;
	if (bossDef.phase2Reinforcements !== undefined && bossDef.phase2Reinforcements.size() > 0) {
		registerBossPhase2Hook(boss, () => summonBossReinforcements(run, boss));
	}
	// 副本關主出場落地：延遲 0.12s 待落地後向該副本成員廣播揚塵震波。
	task.delay(0.12, () => {
		if (run.over || !boss.Parent) return;
		const root = boss.FindFirstChild("HumanoidRootPart");
		const origin = root?.IsA("BasePart") ? root.Position : run.centre;
		const impactRemote = getEnemySkillRemotes().Impact;
		for (const [member] of run.members) {
			if (member.Parent) impactRemote.FireClient(member, { kind: "bossLand", origin, radius: 13, enemyModel: boss });
		}
	});
	return boss;
}

function launch(run: Run, plan: WavePlan): void {
	const count = plan.boss ? 1 : plan.normal + plan.elite;
	const ring = run.def.arena.spawnRing;
	run.pending = count;
	for (let i = 0; i < count; i++) {
		task.spawn(() => {
			const [ok, err] = pcall(() => {
				if (plan.boss) return track(run, spawnBoss(run, plan));
				const angle = ((i + run.wave * 0.5) * 2 * math.pi) / count;
				const at = run.centre.add(new Vector3(math.cos(angle) * ring, LIFT, math.sin(angle) * ring));
				const kind: EnemyKind = i < plan.normal ? "normal" : "elite";
				const role: EnemyRole = kind === "normal" && plan.ranged && i % plan.rangedMod === plan.rangedRemainder ? "ranged" : "melee";
				// 外觀不改兵種、血量或技能。第三波第一位弩手穿金邊甲。
				const kit = role === "ranged" ? "bow" : (kind === "elite" ? i - plan.normal : i / 2) % 2 === 0 ? "shield" : "spear";
				const bandit = spawnBandit(at, run.centre, undefined, kind, role,
					run.def.id === "chibi_fire" ? kit : "yellow", run.wave === 3 && i === plan.rangedRemainder);
				const hum = bandit.FindFirstChildOfClass("Humanoid");
				if (hum !== undefined) {
					hum.MaxHealth *= plan.hpMult;
					hum.Health = hum.MaxHealth;
				}
				track(run, bandit);
			});
			run.pending--;
			if (!ok) {
				warn(`[dungeon] spawn failed: ${err}`);
				finishRun(run, false, "spawnFailed");
			}
		});
	}
	sendRun(run);
}

function updateRun(run: Run, now: number): void {
	if (!run.over && run.members.size() === 0) finishRun(run, false, "empty");
	let slot = 0;
	for (const [player, back] of run.members) {
		const root = back !== false ? liveRoot(player) : undefined;
		if (root !== undefined) {
			const off = root.Position.sub(run.centre);
			if (off.Y < -6 || off.Y > run.def.arena.wallHeight + 20 || flat(off).Magnitude > run.def.arena.radius + 12) place(player, arrival(run, slot));
		}
		slot++;
	}
	if (run.over || !run.started) return;
	for (const model of run.living) {
		const root = model.FindFirstChild("HumanoidRootPart");
		if (model.Parent !== undefined && root?.IsA("BasePart") && root.Position.Y > run.centre.Y - 20) continue;
		run.living.delete(model);
		enemyRun.delete(model);
		unwatchDamage(run, model);
		withdrawGuard(model);
		sendRun(run);
	}
	const total = totalWavesOf(run.def);
	if (run.pending === 0 && run.living.size() === 0) {
		if (run.wave >= total) return finishRun(run, true);
		if (run.nextWaveAt === undefined) run.nextWaveAt = now + run.def.wavePause;
	}
	if (now >= run.endsAt) return finishRun(run, false, "timeout");
	if (run.nextWaveAt !== undefined && now >= run.nextWaveAt) {
		run.nextWaveAt = undefined;
		run.wave++;
		launch(run, waveFor(run.wave, run.size, run.def)!);
	}
}

function freeArena(def: DungeonDef): number | undefined {
	for (let i = 0; i < def.arena.maxConcurrentRuns; i++) {
		if (!runs.has(`${def.id}:${i}`)) return i;
	}
	return undefined;
}

function enter(run: Run, player: Player, slot: number, anywhere: boolean): void {
	let joined = false;
	safeTeleport(player, arrival(run, slot), 0, ENTER_SETTLE_SECONDS, () => {
		if (run.members.get(player) !== false) return false;
		runOf.delete(player);
		const reason = player.Parent === Players ? refusal(player, run.def, anywhere) : "";
		const character = player.Character;
		if (reason !== undefined || character === undefined) {
			run.members.delete(player);
			if (reason !== undefined) tell(player, reason);
			return false;
		}
		runOf.set(player, run);
		run.members.set(player, character.GetPivot());
		player.SetAttribute(IN_DUNGEON, true);
		player.SetAttribute(DUNGEON_ID, run.def.id);
		if (!run.stats.has(player.UserId)) {
			run.stats.set(player.UserId, { name: player.DisplayName !== "" ? player.DisplayName : player.Name, damage: 0, kills: 0 });
		}
		joined = true;
		return true;
	});
	if (joined && runOf.get(player) === run && run.members.has(player)) watchDeaths(run, player);
}

function startRun(def: DungeonDef, players: Player[], anywhere = false, fromFar?: ReadonlySet<Player>): boolean {
	const arena = freeArena(def);
	if (arena === undefined) return false;
	const arenaKey = `${def.id}:${arena}`;
	const run: Run = {
		id: HttpService.GenerateGUID(false), def, arena, arenaKey, centre: dungeonArenaCentre(def, arena), model: buildArena(def, arena),
		size: players.size(), members: new Map(), moving: players.size(), started: false, over: false, endsAt: 0, wave: 0,
		nextWaveAt: undefined, pending: 0, living: new Set(), startedAt: 0, deaths: new Map(), deathWatch: new Map(), diedConn: new Map(),
		stats: new Map(), damageWatch: new Map(),
	};
	runs.set(arenaKey, run);
	for (const player of players) {
		run.members.set(player, false);
		runOf.set(player, run);
	}
	let entering = players.size();
	players.forEach((player, slot) => task.spawn(() => {
		enter(run, player, slot, anywhere || (fromFar !== undefined && fromFar.has(player)));
		run.moving--;
		entering--;
		if (entering > 0 || run.over) return;
		run.size = math.max(1, run.members.size());
		const now = Workspace.GetServerTimeNow();
		run.startedAt = now;
		run.endsAt = now + def.timeLimit;
		run.nextWaveAt = now + def.wavePause;
		run.started = true;
		sendRun(run);
	}));
	return true;
}

// ---------- 組隊（分副本大廳） ----------

function lobbyOf(player: Player): Lobby | undefined {
	for (const [, group] of lobbies) if (group.members.includes(player)) return group;
	return undefined;
}
function lobbyView(dungeonId: DungeonId): LobbyView | undefined {
	const group = lobbies.get(dungeonId);
	return group && { members: group.members.map((p) => p.UserId), startsAt: group.startsAt };
}
function sendLobby(dungeonId: DungeonId): void {
	const view = lobbyView(dungeonId);
	for (const player of Players.GetPlayers()) send(player, { kind: "lobby", dungeonId, lobby: view });
}
function leaveLobby(player: Player): boolean {
	const group = lobbyOf(player);
	if (group === undefined) return false;
	group.members = group.members.filter((p) => p !== player);
	group.remote.delete(player);
	if (group.members.size() === 0) lobbies.delete(group.dungeonId);
	sendLobby(group.dungeonId);
	return true;
}
function launchLobby(dungeonId: DungeonId): void {
	const group = lobbies.get(dungeonId);
	if (group === undefined) return;
	lobbies.delete(dungeonId);
	sendLobby(dungeonId);
	const def = getDungeonDef(dungeonId);
	if (!startRun(def, group.members, false, group.remote)) {
		for (const player of group.members) tell(player, "試煉場都滿了，請稍後再試");
	}
}
function joinLobby(player: Player, def: DungeonDef, create: boolean, fromFar = false): void {
	const current = lobbyOf(player);
	if (current !== undefined && current.dungeonId !== def.id) leaveLobby(player);
	let group = lobbies.get(def.id);
	if (group === undefined) {
		if (!create) return tell(player, "隊伍已經出發了");
		if (freeArena(def) === undefined) return tell(player, "試煉場都滿了，請稍後再試");
		group = { dungeonId: def.id, members: [], startsAt: Workspace.GetServerTimeNow() + def.lobbySeconds, remote: new Set(), recruitedAt: undefined };
		lobbies.set(def.id, group);
	}
	if (group.members.includes(player)) return;
	group.members.push(player);
	if (fromFar) {
		group.remote.add(player);
		const left = math.max(0, math.ceil(group.startsAt - Workspace.GetServerTimeNow()));
		tell(player, string.format("已加入%s隊伍，%d 秒後出發", def.name, left));
	}
	if (group.members.size() >= def.maxPlayers) launchLobby(def.id);
	else sendLobby(def.id);
}
function updateLobbies(now: number): void {
	for (const [dungeonId, group] of [...lobbies]) {
		const def = getDungeonDef(dungeonId);
		for (const player of [...group.members]) {
			const reason = refusal(player, def, group.remote.has(player));
			if (reason === undefined) continue;
			leaveLobby(player);
			tell(player, `已離開隊伍：${reason}`);
		}
		const latest = lobbies.get(dungeonId);
		if (latest !== undefined && now >= latest.startsAt) launchLobby(dungeonId);
	}
}

// ---------- 召集 ----------

function nearEntrance(player: Player, def: DungeonDef): boolean {
	const root = liveRoot(player);
	return root !== undefined && flat(root.Position.sub(def.entrance.position)).Magnitude <= def.entrance.range;
}

function recruit(player: Player): void {
	const group = lobbyOf(player);
	if (group === undefined) return tell(player, "先加入隊伍才能召集");
	const def = getDungeonDef(group.dungeonId);
	const now = Workspace.GetServerTimeNow();
	if (group.recruitedAt !== undefined && now - group.recruitedAt < RECRUIT_COOLDOWN) {
		return tell(player, string.format("請等 %d 秒後再召集", math.ceil(RECRUIT_COOLDOWN - (now - group.recruitedAt))));
	}
	group.recruitedAt = now;
	const leader = group.members[0];
	const msg: DungeonStateMsg = {
		kind: "recruit", dungeonId: def.id, leaderId: leader.UserId, leaderName: leader.DisplayName !== "" ? leader.DisplayName : leader.Name,
		count: group.members.size(), max: def.maxPlayers, startsAt: group.startsAt,
	};
	let sent = 0;
	for (const other of Players.GetPlayers()) {
		if (group.members.includes(other) || runOf.has(other)) continue;
		if (refusal(other, def, true) !== undefined) continue;
		send(other, msg);
		sent++;
	}
	tell(player, sent > 0 ? string.format("已向 %d 位玩家發出召集", sent) : "目前沒有可以召集的玩家");
}

// ---------- 請求與入口 ----------

remotes.DungeonRequest.OnServerEvent.Connect((player, op, rawDungeonId) => {
	const now = os.clock();
	if (now - (lastRequest.get(player) ?? -1) < REQUEST_GAP) return;
	lastRequest.set(player, now);
	if (op === "start") {
		const group = lobbyOf(player);
		if (group === undefined || group.members[0] !== player) return;
		launchLobby(group.dungeonId);
		return;
	}
	if (op === "recruit") {
		recruit(player);
		return;
	}
	if (op === "leave") {
		if (leaveLobby(player)) return;
		const run = runOf.get(player);
		if (run !== undefined) depart(run, player);
		return;
	}
	if (op !== "open" && op !== "solo" && op !== "join") return;
	const def = getDungeonDef(rawDungeonId);
	const remoteJoin = op === "join" && lobbies.has(def.id) && !nearEntrance(player, def);
	const reason = refusal(player, def, remoteJoin);
	if (reason !== undefined) return tell(player, reason);
	if (op !== "solo") return joinLobby(player, def, op === "open", remoteJoin);
	leaveLobby(player);
	if (!startRun(def, [player])) tell(player, "試煉場都滿了，請稍後再試");
});

for (const def of listDungeons()) {
	buildEntrance(def).Triggered.Connect((player) => {
		const reason = refusal(player, def);
		if (reason !== undefined) return tell(player, reason);
		send(player, {
			kind: "menu", dungeonId: def.id, lobby: lobbyView(def.id),
			rewardsLeft: math.max(0, def.rewards.rewardsPerDay - usedToday(def.id, player.UserId)),
		});
	});
}

EnemyDefeated.Event.Connect((model: Model, killer: Player | undefined) => {
	const run = enemyRun.get(model);
	if (run === undefined) return;
	enemyRun.delete(model);
	run.living.delete(model);
	if (killer !== undefined && !run.over) {
		const stat = run.stats.get(killer.UserId);
		if (stat !== undefined) stat.kills++;
	}
	unwatchDamage(run, model, killer);
	if (!run.over) sendRun(run);
});

// ---------- 玩家 ----------

function onCharacter(player: Player, character: Model): void {
	task.spawn(() => {
		if (!runOf.has(player) && !homeAfterSpawn.has(player)) return;
		const root = character.WaitForChild("HumanoidRootPart", 10);
		while (root !== undefined && character.Parent !== undefined && !character.IsDescendantOf(Workspace)) task.wait();
		task.wait(0.1);
		if (player.Character !== character) return;
		const run = runOf.get(player);
		if (run !== undefined) {
			safeTeleport(player, arrival(run, slotOf(run, player)), 0, ENTER_SETTLE_SECONDS);
			return;
		}
		const back = homeAfterSpawn.get(player);
		homeAfterSpawn.delete(player);
		if (back === undefined || player.Character !== character) return;
		safeTeleport(player, back, RETURN_LIFT);
	});
}
function watch(player: Player): void {
	player.CharacterAdded.Connect((character) => onCharacter(player, character));
}
Players.PlayerAdded.Connect(watch);
for (const player of Players.GetPlayers()) watch(player);
Players.PlayerRemoving.Connect((player) => {
	leaveLobby(player);
	const run = runOf.get(player);
	if (run !== undefined) {
		unwatchDeaths(run, player);
		run.members.delete(player);
		runOf.delete(player);
		if (!run.over && run.started) sendRun(run);
	}
	homeAfterSpawn.delete(player);
	lastRequest.delete(player);
});
const defaultRespawn = getDungeonDef(DEFAULT_DUNGEON_ID).respawnSeconds;
if (math.abs(Players.RespawnTime - defaultRespawn) > 0.01) warn(`[dungeon] Players.RespawnTime is ${Players.RespawnTime}, expected ${defaultRespawn}`);

// ---------- 除錯（只在 Studio） ----------

if (RunService.IsStudio()) {
	Workspace.GetAttributeChangedSignal("DebugDungeonStart").Connect(() => {
		const raw = Workspace.GetAttribute("DebugDungeonStart");
		if (!typeIs(raw, "string")) return;
		if (raw !== "solo" && raw.sub(1, 5) !== "solo:") return;
		Workspace.SetAttribute("DebugDungeonStart", undefined);
		const player = Players.GetPlayers()[0];
		if (player === undefined) return;
		const def = getDungeonDef(raw === "solo" ? DEFAULT_DUNGEON_ID : raw.sub(6));
		const reason = refusal(player, def, true);
		if (reason !== undefined) print(`[dungeon] debug start refused: ${reason}`);
		else startRun(def, [player], true);
	});
	Workspace.GetAttributeChangedSignal("DebugDungeonEnd").Connect(() => {
		if (Workspace.GetAttribute("DebugDungeonEnd") !== true) return;
		Workspace.SetAttribute("DebugDungeonEnd", undefined);
		for (const [, run] of runs) if (run.started) run.endsAt = 0;
	});
}

while (true) {
	task.wait(TICK);
	const now = Workspace.GetServerTimeNow();
	updateLobbies(now);
	const active: Run[] = [];
	for (const [, run] of runs) active.push(run);
	for (const run of active) updateRun(run, now);
}
