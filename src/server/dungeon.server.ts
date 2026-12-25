// 黃巾試煉（副本）：自己啟動的腳本。入口傳送門、組隊倒數、獨立場地、3 波黃巾賊＋關主、結算發獎、傳回原位。
// 規則在 shared/dungeonRules.ts，數值在 shared/dungeonConfig.ts。獎勵次數只記在記憶體，不動存檔格式。
import { BANTER_TAG } from "shared/banter";
import { dailyUnlocked } from "shared/daily";
import {
	ARENA_COUNT, ARENA_RADIUS, ARENA_WALL_HEIGHT, arenaCentre, ARRIVE_OFFSET, ARRIVE_SPACING, BOSS_CHAR, DUNGEON_NAME, ENTRANCE, ENTRANCE_RANGE,
	LOBBY_SECONDS, MAX_PLAYERS, RESPAWN_SECONDS, RESULT_SECONDS, REWARDS_PER_DAY, SPAWN_RING, TIME_LIMIT,
	WAVE_PAUSE,
} from "shared/dungeonConfig";
import { getDungeonRemotes, IN_DUNGEON, type DungeonScoreRow, type DungeonStateMsg, type LobbyView } from "shared/dungeonNet";
import {
	canEnter, canReward, computeDungeonGrade, getDungeonRewardForGrade, rewardKey, selfTestDungeonRules, hpMult, TOTAL_WAVES, waveFor,
	type WavePlan,
} from "shared/dungeonRules";
import { MAP_RADIUS } from "shared/mapLayout";
import { finishFight } from "./contribution";
import { pushRoster } from "./displayService";
import { dressArena } from "./dungeonArenaArt";
import { EnemyDefeated, spawnBandit, spawnWildGeneral, withdrawGuard, type EnemyKind, type EnemyRole } from "./enemies";
import { registerBossPhase2Hook } from "./enemySkills";
import { getProfile, isHolding, updateProfile } from "./profile";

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
/** 副本關主張遼的體型倍率（精英怪為 1.3）。 */
const BOSS_SCALE = 1.6;
/** 副本關主的異變外觀（mutationLooks.ts 的 demon：魔化盔甲、紫焰與符陣）。 */
const BOSS_MUTATION = "demon";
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
	arena: number;
	centre: Vector3;
	model: Model;
	/** 開場人數，決定血量倍率；中途有人離開也不變。 */
	size: number;
	/** 成員 -> 回程位置；undefined 表示還在傳送進來。 */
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

/**
 * 一隻副本敵人的血量監聽。enemies.ts 只把最後攻擊者記在內部（EnemyDefeated 才會給擊殺者），沒有對外的屬性，
 * 所以傷害只能從血量下降推算，非致命傷害的攻擊者在下降當下依位置推估。
 */
interface EnemyWatch {
	conn: RBXScriptConnection | undefined;
	/** 上次看到的血量。 */
	health: number;
	/** 致命一擊的傷害還沒記到人頭上：等 EnemyDefeated 給擊殺者。 */
	pending: number;
	/** 敵人已倒下，正在等可能延後觸發的血量變化；這段期間記下的擊殺者。 */
	closing: boolean;
	killer: Player | undefined;
}

/** 結束原因：打完了、時間到、生怪失敗、所有人都離開了。 */
type EndReason = "cleared" | "timeout" | "spawnFailed" | "empty";

interface Lobby {
	members: Player[];
	startsAt: number;
	/** 從遠端（召集橫幅、不在入口旁）加入的人：等待時不因離開入口而被踢，出發時也從原地傳進場地。 */
	remote: Set<Player>;
	/** 上次召集的伺服器時間；undefined 表示還沒召集過。 */
	recruitedAt: number | undefined;
}

const runs = new Map<number, Run>();
const runOf = new Map<Player, Run>();
const enemyRun = new Map<Model, Run>();
let lobby: Lobby | undefined;
/** 離場時倒地的人：復活後才送回原位。 */
const homeAfterSpawn = new Map<Player, CFrame>();
const lastRequest = new Map<Player, number>();
const paid = new Set<string>();
/** 以 UserId 記錄，重新加入同一台伺服器也不會重算。 */
const rewardsToday = new Map<number, { day: number; count: number }>();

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
const TURBAN = Color3.fromRGB(240, 186, 50);

/** 入口：不擋路的木門框，中間一片黃光。 */
function buildEntrance(): ProximityPrompt {
	const model = new Instance("Model");
	model.Name = "DungeonEntrance";
	const cf = CFrame.lookAt(ENTRANCE, new Vector3(0, ENTRANCE.Y, 0));
	for (const side of [-1, 1]) {
		block(model, "Post", new Vector3(1.4, 12, 1.4), cf.mul(new CFrame(side * 5, 6, 0)), WOOD, Enum.Material.Wood, false);
		block(model, "Foot", new Vector3(2.4, 1.4, 2.4), cf.mul(new CFrame(side * 5, 0.9, 0)), STONE, Enum.Material.Slate, false);
		block(model, "Banner", new Vector3(1.8, 6, 0.2), cf.mul(new CFrame(side * 7, 8, 0)), TURBAN, Enum.Material.Fabric, false);
	}
	block(model, "Lintel", new Vector3(16, 1.4, 1.8), cf.mul(new CFrame(0, 12, 0)), WOOD, Enum.Material.Wood, false);
	const glow = block(model, "Glow", new Vector3(8.6, 10.6, 0.3), cf.mul(new CFrame(0, 6, 0)), TURBAN, Enum.Material.Neon, false);
	glow.Transparency = 0.55;
	glow.CastShadow = false;
	const light = new Instance("PointLight");
	light.Color = TURBAN;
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
	label.Text = DUNGEON_NAME;
	label.TextScaled = true;
	label.Font = Enum.Font.GothamBold;
	label.TextColor3 = Color3.fromRGB(255, 226, 150);
	label.TextStrokeTransparency = 0.3;
	label.Parent = tag;

	// 提示掛在人站得到的高度，不掛在門框正中間。
	const spot = new Instance("Attachment");
	spot.Position = new Vector3(0, -3, 0);
	spot.Parent = glow;
	const prompt = new Instance("ProximityPrompt");
	prompt.Name = "DungeonPrompt";
	prompt.ActionText = "挑戰";
	prompt.ObjectText = DUNGEON_NAME;
	prompt.KeyboardKeyCode = Enum.KeyCode.E;
	prompt.RequiresLineOfSight = false;
	prompt.MaxActivationDistance = 10;
	prompt.Parent = spot;
	model.Parent = Workspace;
	return prompt;
}

/** 地板＋四面牆，四個角再斜切一面牆，避免有人躲在黃巾賊追不到的角落。 */
function buildArena(index: number): Model {
	const model = new Instance("Model");
	model.Name = `DungeonArena${index + 1}`;
	model.ModelStreamingMode = Enum.ModelStreamingMode.Persistent;
	const at = new CFrame(arenaCentre(index));
	const full = ARENA_RADIUS * 2;
	block(model, "Floor", new Vector3(full + 4, FLOOR_THICKNESS, full + 4), at.mul(new CFrame(0, -FLOOR_THICKNESS / 2, 0)), EARTH, Enum.Material.Sandstone);
	const corner = 2 * ARENA_RADIUS * math.tan(math.pi / 8) + 2;
	for (let i = 0; i < 8; i++) {
		const straight = i % 2 === 0;
		const face = at.mul(CFrame.Angles(0, (i * math.pi) / 4, 0));
		const wide = straight ? full + 4 : corner;
		const out = ARENA_RADIUS + 1;
		block(model, straight ? "Wall" : "Corner", new Vector3(wide, ARENA_WALL_HEIGHT, 2), face.mul(new CFrame(0, ARENA_WALL_HEIGHT / 2, -out)), WOOD, Enum.Material.WoodPlanks);
		block(model, "Rail", new Vector3(corner, 1.6, 0.6), face.mul(new CFrame(0, 1, -out + 1.2)), STONE, Enum.Material.Slate, false);
		block(model, "Banner", new Vector3(5, 11, 0.2), face.mul(new CFrame(0, 13, -out + 1.2)), TURBAN, Enum.Material.Fabric, false);
	}
	dressArena(model, arenaCentre(index), ARENA_RADIUS);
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
/**
 * 先固定角色，等目的地串流載入後再移動（高度加 liftY），停一下讓手機端碰撞穩定，最後一定解除固定。
 * 只解除自己固定的角色，不會把別人固定住的角色放開。角色不在、死亡或中途換了角色時回傳 false。
 */
function safeTeleport(player: Player, cf: CFrame, liftY = 0, settle = SETTLE_SECONDS, beforeMove?: () => boolean): boolean {
	const character = player.Character;
	const root = liveRoot(player);
	if (character === undefined || root === undefined) {
		// 不能移動也要讓呼叫端做完串流後的檢查（例如把進不了場的人移出名單）。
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
	const x = (slot - (run.size - 1) / 2) * ARRIVE_SPACING;
	const at = run.centre.add(new Vector3(x, LIFT, ARRIVE_OFFSET));
	return CFrame.lookAt(at, new Vector3(at.X, at.Y, run.centre.Z));
}
/** 這位成員在 members 裡的順序，當作進場位置；找不到時用 0。 */
function slotOf(run: Run, player: Player): number {
	let slot = 0;
	for (const [member] of run.members) {
		if (member === player) return slot;
		slot++;
	}
	return 0;
}

function refusal(player: Player, anywhere = false): string | undefined {
	const p = getProfile(player);
	const root = liveRoot(player);
	if (anywhere && root !== undefined && flat(root.Position).Magnitude > OFF_MAP_DISTANCE) return "現在不能進入試煉";
	return canEnter({
		alive: root !== undefined,
		distance: anywhere ? 0 : root !== undefined ? flat(root.Position.sub(ENTRANCE)).Magnitude : math.huge,
		tutorialDone: p !== undefined && dailyUnlocked(p) && p.generals.size() > 0,
		inTutorial: player.GetAttribute("InTutorial") === true,
		holding: isHolding(player.UserId),
		capturing: player.GetAttribute("Capturing") === true,
		inDungeon: runOf.has(player),
	});
}

// ---------- 一場試煉 ----------

function runState(run: Run): DungeonStateMsg {
	return {
		kind: "run", wave: run.wave, waves: TOTAL_WAVES, boss: run.wave === TOTAL_WAVES,
		remaining: run.living.size() + run.pending, endsAt: run.endsAt,
		members: runMemberIds(run),
	};
}
function runMemberIds(run: Run): number[] {
	const ids: number[] = [];
	for (const [player] of run.members) ids.push(player.UserId);
	return ids;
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
		// 等待期間又重生了：這個舊角色不用再聽。
		if (player.Character !== character) return;
		// 舊角色的 Died 不會再觸發，直接換掉。
		run.diedConn.get(player)?.Disconnect();
		run.diedConn.set(player, hum.Died.Connect(() => {
			if (run.over || runOf.get(player) !== run || !run.members.has(player)) return;
			run.deaths.set(player, (run.deaths.get(player) ?? 0) + 1);
		}));
	});
}
/** 進場後開始記錄這位成員的死亡；重生的新角色也接著聽。 */
function watchDeaths(run: Run, player: Player): void {
	unwatchDeaths(run, player);
	run.deathWatch.set(player, []);
	if (!run.deaths.has(player)) run.deaths.set(player, 0);
	run.deathWatch.get(player)!.push(player.CharacterAdded.Connect((character) => watchCharacterDeath(run, player, character)));
	if (player.Character !== undefined) watchCharacterDeath(run, player, player.Character);
}

// ---------- 戰績（結算排行） ----------

/** 推估攻擊者時，隊友或他的隨行武將離敵人多遠以內才算「正在打牠」。 */
const CREDIT_MELEE = 14;
/** 扇子飛刃最遠 40，推估時放寬到這裡。 */
const CREDIT_RANGE = 46;

function addDamage(run: Run, player: Player | undefined, amount: number): void {
	if (player === undefined || amount <= 0) return;
	const stat = run.stats.get(player.UserId);
	if (stat !== undefined) stat.damage += amount;
}

function flatDistance(a: Instance | undefined, to: Vector3): number {
	const root = a?.FindFirstChild("HumanoidRootPart");
	return root?.IsA("BasePart") ? flat(root.Position.sub(to)).Magnitude : math.huge;
}

/**
 * 推估剛剛打中這隻副本敵人的成員：只有一位成員時就是他；否則取「本人或隨行武將離敵人最近」的成員，
 * 優先挑在近戰距離內的。known 是已知的擊殺者（致命一擊）。
 */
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
		// 致命一擊：擊殺者由 EnemyDefeated 提供（關主會延後），先存著。
		watch.pending += dealt;
		return;
	}
	addDamage(run, guessAttacker(run, model), dealt);
}

/** 開始記錄這隻副本敵人受到的傷害。 */
function watchDamage(run: Run, model: Model): void {
	const hum = model.FindFirstChildOfClass("Humanoid");
	if (hum === undefined || run.damageWatch.has(model)) return;
	const watch: EnemyWatch = { conn: undefined, health: hum.Health, pending: 0, closing: false, killer: undefined };
	watch.conn = hum.HealthChanged.Connect((health) => onEnemyHealth(run, model, watch, health));
	run.damageWatch.set(model, watch);
}

/** 停止記錄，並把還沒記到人頭上的致命一擊傷害補給擊殺者（不知道時用推估）。 */
function unwatchDamage(run: Run, model: Model, killer?: Player, later = false): void {
	const watch = run.damageWatch.get(model);
	if (watch === undefined) return;
	// 血量變化可能延後到下一輪才觸發：致命一擊還沒記到時，晚一步再收尾，免得漏掉。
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
	// 有人中途離開：更新剩下隊友的成員名單（隊友血量欄）。
	if (!run.over && run.started) sendRun(run);
	if (player.Parent !== Players) return;
	player.SetAttribute(IN_DUNGEON, undefined);
	send(player, { kind: "idle" });
	// 還沒傳進來的人本來就在原位。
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
	// 這一場的「已發獎」紀錄用不到了，清掉免得 paid 一直長大。
	const prefix = run.id + ":";
	for (const key of [...paid]) if (key.sub(1, prefix.size()) === prefix) paid.delete(key);
	while (run.moving > 0) task.wait(0.1);
	run.model.Destroy();
	runs.delete(run.arena);
}

/** 今天的日序；順便清掉前幾天的領獎次數。 */
function today(): number {
	const day = math.floor(os.time() / DAY);
	for (const [userId, seen] of rewardsToday) if (seen.day !== day) rewardsToday.delete(userId);
	return day;
}
function usedToday(userId: number): number {
	const day = today();
	const seen = rewardsToday.get(userId);
	return seen !== undefined && seen.day === day ? seen.count : 0;
}

/** 先記「已發」再加獎勵，所以重複呼叫也不會多發。回傳是否真的發了。 */
function reward(run: Run, player: Player, gold: number, shards: number): boolean {
	const used = usedToday(player.UserId);
	if (player.Parent !== Players || getProfile(player) === undefined || !canReward(run.id, player.UserId, used, paid)) return false;
	paid.add(rewardKey(run.id, player.UserId));
	rewardsToday.set(player.UserId, { day: today(), count: used + 1 });
	updateProfile(player, (p) => {
		p.coins += gold;
		p.shards.common += shards;
	});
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
		const grade = computeDungeonGrade(deaths);
		const tier = getDungeonRewardForGrade(grade);
		const got = won && reward(run, player, tier.gold, tier.shards);
		send(player, {
			kind: "result", won, reason: won ? "cleared" : reason, gold: got ? tier.gold : 0, shards: got ? tier.shards : 0, limited: won && !got,
			grade, deaths, clearSeconds, scoreboard: scoreboard(run),
		});
	}
	print(`[dungeon] ${run.id} ${won ? "won" : "ended"} at wave ${run.wave}, ${run.members.size()} left`);
	task.delay(run.members.size() > 0 ? RESULT_SECONDS : 0, () => closeRun(run));
}

function track(run: Run, model: Model): void {
	if (run.over) {
		withdrawGuard(model);
		return;
	}
	// 副本敵人照野外規則不給金幣和經驗：獎勵只看通關評級與每日上限。
	model.SetAttribute("DungeonRun", run.id);
	run.living.add(model);
	enemyRun.set(model, run);
	watchDamage(run, model);
}

function summonBossReinforcements(run: Run, boss: Model): void {
	if (run.over || !run.living.has(boss)) return;
	const roles: EnemyRole[] = ["melee", "ranged"];
	const scale = hpMult(run.size);
	run.pending += roles.size();
	for (let i = 0; i < roles.size(); i++) {
		const role = roles[i];
		const side = i === 0 ? 1 : -1;
		const at = run.centre.add(new Vector3(side * SPAWN_RING, LIFT, 0));
		task.spawn(() => {
			const [ok, err] = pcall(() => {
				if (run.over) return;
				const bandit = spawnBandit(at, run.centre, undefined, "normal", role);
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
	// 關主放大到 1.6 倍（精英怪 1.3 倍），並套用原生「魔化」異變外觀；只影響副本關主，野外武將不變。
	const boss = spawnWildGeneral(run.centre.add(new Vector3(0, LIFT, 0)), run.centre, BOSS_CHAR, {
		hpMult: plan.hpMult,
		title: "關主",
		scale: BOSS_SCALE,
		mutationId: BOSS_MUTATION,
	});
	// 關主不能收服：撤掉貢獻紀錄（客戶端就不會提示「快能捕捉了」）、野外台詞和「野生」字樣。
	finishFight(boss);
	boss.SetAttribute("BattleId", undefined);
	boss.RemoveTag(BANTER_TAG);
	const chip = boss.FindFirstChild("Chip", true);
	if (chip?.IsA("TextLabel")) chip.Text = "試煉";
	registerBossPhase2Hook(boss, () => summonBossReinforcements(run, boss));
	return boss;
}

function launch(run: Run, plan: WavePlan): void {
	const count = plan.boss ? 1 : plan.normal + plan.elite;
	run.pending = count;
	for (let i = 0; i < count; i++) {
		task.spawn(() => {
			const [ok, err] = pcall(() => {
				if (plan.boss) return track(run, spawnBoss(run, plan));
				const angle = ((i + run.wave * 0.5) * 2 * math.pi) / count;
				const at = run.centre.add(new Vector3(math.cos(angle) * SPAWN_RING, LIFT, math.sin(angle) * SPAWN_RING));
				const kind: EnemyKind = i < plan.normal ? "normal" : "elite";
				const role: EnemyRole = kind === "normal" && run.wave >= 2 && i % 3 === 1 ? "ranged" : "melee";
				const bandit = spawnBandit(at, run.centre, undefined, kind, role);
				const hum = bandit.FindFirstChildOfClass("Humanoid");
				if (hum !== undefined) {
					hum.MaxHealth *= plan.hpMult;
					hum.Health = hum.MaxHealth;
				}
				track(run, bandit);
			});
			run.pending--;
			if (!ok) {
				// 少一隻敵人就不算公平的通關，直接結束。
				warn(`[dungeon] spawn failed: ${err}`);
				finishRun(run, false, "spawnFailed");
			}
		});
	}
	sendRun(run);
}

function updateRun(run: Run, now: number): void {
	if (!run.over && run.members.size() === 0) finishRun(run, false, "empty");
	// 掉出場外或剛在城裡復活的人，拉回場內。
	let slot = 0;
	for (const [player, back] of run.members) {
		const root = back !== false ? liveRoot(player) : undefined;
		if (root !== undefined) {
			const off = root.Position.sub(run.centre);
			if (off.Y < -6 || off.Y > ARENA_WALL_HEIGHT + 20 || flat(off).Magnitude > ARENA_RADIUS + 12) place(player, arrival(run, slot));
		}
		slot++;
	}
	if (run.over || !run.started) return;
	for (const model of run.living) {
		// 掉出場外被引擎刪掉的敵人不會觸發 EnemyDefeated。
		const root = model.FindFirstChild("HumanoidRootPart");
		if (model.Parent !== undefined && root?.IsA("BasePart") && root.Position.Y > run.centre.Y - 20) continue;
		run.living.delete(model);
		enemyRun.delete(model);
		unwatchDamage(run, model);
		withdrawGuard(model);
		sendRun(run);
	}
	if (run.pending === 0 && run.living.size() === 0) {
		if (run.wave >= TOTAL_WAVES) return finishRun(run, true);
		if (run.nextWaveAt === undefined) run.nextWaveAt = now + WAVE_PAUSE;
	}
	if (now >= run.endsAt) return finishRun(run, false, "timeout");
	if (run.nextWaveAt !== undefined && now >= run.nextWaveAt) {
		run.nextWaveAt = undefined;
		run.wave++;
		launch(run, waveFor(run.wave, run.size)!);
	}
}

function freeArena(): number | undefined {
	for (let i = 0; i < ARENA_COUNT; i++) if (!runs.has(i)) return i;
	return undefined;
}

/** 傳一個人進場。固定、串流、移動都交給 safeTeleport；串流後、移動前重新檢查能不能進場。 */
function enter(run: Run, player: Player, slot: number, anywhere: boolean): void {
	let joined = false;
	safeTeleport(player, arrival(run, slot), 0, ENTER_SETTLE_SECONDS, () => {
		if (run.members.get(player) !== false) return false;
		runOf.delete(player);
		const reason = player.Parent === Players ? refusal(player, anywhere) : "";
		const character = player.Character;
		if (reason !== undefined || character === undefined) {
			run.members.delete(player);
			if (reason !== undefined) tell(player, reason);
			return false;
		}
		runOf.set(player, run);
		run.members.set(player, character.GetPivot());
		player.SetAttribute(IN_DUNGEON, true);
		if (!run.stats.has(player.UserId)) {
			run.stats.set(player.UserId, { name: player.DisplayName !== "" ? player.DisplayName : player.Name, damage: 0, kills: 0 });
		}
		joined = true;
		return true;
	});
	if (joined && runOf.get(player) === run && run.members.has(player)) watchDeaths(run, player);
}

/**
 * 呼叫前要先確認每個人都能進場。沒有空場地時回傳 false。
 * fromFar 是隊伍裡從遠端加入的人：他們進場前的再次檢查不看入口距離（其他條件照樣檢查）。
 */
function startRun(players: Player[], anywhere = false, fromFar?: ReadonlySet<Player>): boolean {
	const arena = freeArena();
	if (arena === undefined) return false;
	const run: Run = {
		id: HttpService.GenerateGUID(false), arena, centre: arenaCentre(arena), model: buildArena(arena), size: players.size(),
		members: new Map(), moving: players.size(), started: false, over: false, endsAt: 0, wave: 0, nextWaveAt: undefined,
		pending: 0, living: new Set(), startedAt: 0, deaths: new Map(), deathWatch: new Map(), diedConn: new Map(),
		stats: new Map(), damageWatch: new Map(),
	};
	runs.set(arena, run);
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
		run.endsAt = now + TIME_LIMIT;
		run.nextWaveAt = now + WAVE_PAUSE;
		run.started = true;
		sendRun(run);
	}));
	return true;
}

// ---------- 組隊 ----------

function lobbyView(): LobbyView | undefined {
	return lobby && { members: lobby.members.map((p) => p.UserId), startsAt: lobby.startsAt };
}
function sendLobby(): void {
	const view = lobbyView();
	for (const player of Players.GetPlayers()) send(player, { kind: "lobby", lobby: view });
}
function leaveLobby(player: Player): boolean {
	if (lobby === undefined || !lobby.members.includes(player)) return false;
	lobby.members = lobby.members.filter((p) => p !== player);
	lobby.remote.delete(player);
	if (lobby.members.size() === 0) lobby = undefined;
	sendLobby();
	return true;
}
function launchLobby(): void {
	const group = lobby;
	if (group === undefined) return;
	lobby = undefined;
	sendLobby();
	if (!startRun(group.members, false, group.remote)) for (const player of group.members) tell(player, "試煉場都滿了，請稍後再試");
}
/** fromFar：不在入口旁加入（召集橫幅的「一鍵加入」），記成遠端成員。 */
function joinLobby(player: Player, create: boolean, fromFar = false): void {
	if (lobby === undefined) {
		if (!create) return tell(player, "隊伍已經出發了");
		if (freeArena() === undefined) return tell(player, "試煉場都滿了，請稍後再試");
		lobby = { members: [], startsAt: Workspace.GetServerTimeNow() + LOBBY_SECONDS, remote: new Set(), recruitedAt: undefined };
	}
	if (lobby.members.includes(player)) return;
	lobby.members.push(player);
	if (fromFar) {
		lobby.remote.add(player);
		const left = math.max(0, math.ceil(lobby.startsAt - Workspace.GetServerTimeNow()));
		tell(player, string.format("已加入%s隊伍，%d 秒後出發", DUNGEON_NAME, left));
	}
	if (lobby.members.size() >= MAX_PLAYERS) launchLobby();
	else sendLobby();
}
function updateLobby(now: number): void {
	if (lobby === undefined) return;
	// 等待中走遠、倒地、開始搬運的人先退出，不要拖累隊友。
	for (const player of [...lobby.members]) {
		// 遠端加入的人不看入口距離，其他條件（倒地、教學、搬運、捕捉、已在副本）照樣檢查。
		const reason = refusal(player, lobby.remote.has(player));
		if (reason === undefined) continue;
		leaveLobby(player);
		tell(player, `已離開隊伍：${reason}`);
	}
	if (lobby !== undefined && now >= lobby.startsAt) launchLobby();
}

// ---------- 召集 ----------

function nearEntrance(player: Player): boolean {
	const root = liveRoot(player);
	return root !== undefined && flat(root.Position.sub(ENTRANCE)).Magnitude <= ENTRANCE_RANGE;
}

/** 隊員向同伺服器其他能加入的玩家發出召集橫幅。 */
function recruit(player: Player): void {
	const group = lobby;
	if (group === undefined || !group.members.includes(player)) return tell(player, "先加入隊伍才能召集");
	const now = Workspace.GetServerTimeNow();
	if (group.recruitedAt !== undefined && now - group.recruitedAt < RECRUIT_COOLDOWN) {
		return tell(player, string.format("請等 %d 秒後再召集", math.ceil(RECRUIT_COOLDOWN - (now - group.recruitedAt))));
	}
	group.recruitedAt = now;
	const leader = group.members[0];
	const msg: DungeonStateMsg = {
		kind: "recruit", leaderId: leader.UserId, leaderName: leader.DisplayName !== "" ? leader.DisplayName : leader.Name,
		count: group.members.size(), max: MAX_PLAYERS, startsAt: group.startsAt,
	};
	let sent = 0;
	for (const other of Players.GetPlayers()) {
		if (group.members.includes(other) || runOf.has(other)) continue;
		if (refusal(other, true) !== undefined) continue;
		send(other, msg);
		sent++;
	}
	tell(player, sent > 0 ? string.format("已向 %d 位玩家發出召集", sent) : "目前沒有可以召集的玩家");
}

// ---------- 請求 ----------

remotes.DungeonRequest.OnServerEvent.Connect((player, op) => {
	const now = os.clock();
	if (now - (lastRequest.get(player) ?? -1) < REQUEST_GAP) return;
	lastRequest.set(player, now);
	if (op === "start") {
		// 只有隊長（開隊伍的人；隊長離開後由下一位接任）能提前出發。
		if (lobby === undefined || lobby.members[0] !== player) return;
		launchLobby();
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
	// 加入現有隊伍不要求站在入口旁（召集橫幅可以從主地圖任何地方加入）；開隊伍和單人仍要在入口旁。
	const remoteJoin = op === "join" && lobby !== undefined && !nearEntrance(player);
	const reason = refusal(player, remoteJoin);
	if (reason !== undefined) return tell(player, reason);
	if (op !== "solo") return joinLobby(player, op === "open", remoteJoin);
	leaveLobby(player);
	if (!startRun([player])) tell(player, "試煉場都滿了，請稍後再試");
});

buildEntrance().Triggered.Connect((player) => {
	const reason = refusal(player);
	if (reason !== undefined) return tell(player, reason);
	send(player, { kind: "menu", lobby: lobbyView(), rewardsLeft: math.max(0, REWARDS_PER_DAY - usedToday(player.UserId)) });
});

EnemyDefeated.Event.Connect((model: Model, killer: Player | undefined) => {
	const run = enemyRun.get(model);
	if (run === undefined) return;
	enemyRun.delete(model);
	run.living.delete(model);
	// 擊殺算在最後出手的成員身上（隨行武將的攻擊也記在主人身上）。
	if (killer !== undefined && !run.over) {
		const stat = run.stats.get(killer.UserId);
		if (stat !== undefined) stat.kills++;
	}
	unwatchDamage(run, model, killer);
	if (!run.over) sendRun(run);
});

// ---------- 玩家 ----------

/** 復活後送回場內；如果試煉在倒地時就結束了，送回原位。 */
function onCharacter(player: Player, character: Model): void {
	task.spawn(() => {
		if (!runOf.has(player) && !homeAfterSpawn.has(player)) return;
		const root = character.WaitForChild("HumanoidRootPart", 10);
		while (root !== undefined && character.Parent !== undefined && !character.IsDescendantOf(Workspace)) task.wait();
		// 等引擎把角色放到重生點之後再移動，否則會被蓋掉。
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
if (math.abs(Players.RespawnTime - RESPAWN_SECONDS) > 0.01) warn(`[dungeon] Players.RespawnTime is ${Players.RespawnTime}, expected ${RESPAWN_SECONDS}`);

// ---------- 除錯（只在 Studio） ----------

if (RunService.IsStudio()) {
	Workspace.GetAttributeChangedSignal("DebugDungeonStart").Connect(() => {
		if (Workspace.GetAttribute("DebugDungeonStart") !== "solo") return;
		Workspace.SetAttribute("DebugDungeonStart", undefined);
		const player = Players.GetPlayers()[0];
		if (player === undefined) return;
		// 只免除「站在入口旁」，其他條件照樣檢查。
		const reason = refusal(player, true);
		if (reason !== undefined) print(`[dungeon] debug start refused: ${reason}`);
		else startRun([player], true);
	});
	// 等同時間到。
	Workspace.GetAttributeChangedSignal("DebugDungeonEnd").Connect(() => {
		if (Workspace.GetAttribute("DebugDungeonEnd") !== true) return;
		Workspace.SetAttribute("DebugDungeonEnd", undefined);
		for (const [, run] of runs) if (run.started) run.endsAt = 0;
	});
}

while (true) {
	task.wait(TICK);
	const now = Workspace.GetServerTimeNow();
	updateLobby(now);
	const active: Run[] = [];
	for (const [, run] of runs) active.push(run);
	for (const run of active) updateRun(run, now);
}
