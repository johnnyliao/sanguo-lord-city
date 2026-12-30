// 伺服器：敵人技能系統（遠程弓兵紅線射擊、精英蓄力重劈與直線衝鋒、關主三招循環與半血狂暴二階段）。
// 所有技能傷害統一經過 applySkillHit，嚴格遵守閃避無敵幀（isDodgeInvulnerable）與格擋／武將被動。
import { GUARD } from "shared/armory";
import { isDodgeInvulnerable } from "shared/dodgeNet";
import {
	getEnemySkillRemotes,
	type EnemyImpactKind,
	type EnemyImpactPayload,
	type EnemyTelegraphKind,
	type EnemyTelegraphPayload,
	type EnemyTelegraphStyle,
} from "shared/enemySkillNet";
import { BOSS_KIT_ATTR, inStormSector, ZHANGJIAO, ZHANGJIAO_KIT } from "shared/zhangjiaoConfig";
import { applyBlow } from "./contribution";
import { lordCombatStats, lordLevelOf } from "shared/rank";
import { updateEnemyPlateScale } from "./enemyPlate";
import { attachEnemyWeapon, npcHit, npcSweep } from "./enemyWeapon";
import { ZHOUYU_KIT } from "shared/zhouyuConfig";
import { cancelFleet, fleetBusy, fleetReady, startFleet, stepFleet, type FleetApi } from "./zhouyuUltimate";
import { cancelMage, initMage, mageBusy, stepMage, type MageApi } from "./zhangjiaoSkills";

const Players = game.GetService("Players");
const Workspace = game.GetService("Workspace");
const CollectionService = game.GetService("CollectionService");

const ENEMY_TAG = "FieldEnemy";
const remotes = getEnemySkillRemotes();

export type EnemyRole = "melee" | "ranged";

export interface SkillAnims {
	idle: AnimationTrack | undefined;
	run: AnimationTrack | undefined;
	attack: AnimationTrack | undefined;
}

export interface SkillHost {
	id: number;
	model: Model;
	humanoid: Humanoid;
	root: BasePart;
	kind: "normal" | "elite" | "general";
	role: EnemyRole;
	target: BasePart | undefined;
	dead: boolean;
	home: Vector3 | undefined;
	owner: number | undefined;
	damage: number;
	anims: SkillAnims;
	stunUntil: number;
}

const CFG = {
	broadcastRange: 220,
	// 遠程弓兵
	rangedIdealMin: 15,
	rangedIdealMax: 25,
	rangedShootMax: 30,
	rangedMeleeFallback: 6.5,
	rangedWindup: 0.75,
	rangedLockTail: 0.25,
	rangedCooldown: 2.7,
	rangedBoltSpeed: 70,
	rangedBoltRange: 32,
	rangedBoltRadius: 2.4,
	rangedDamage: 9,
	rangedKnock: 12,
	// 精英
	eliteCooldown: 6.4,
	eliteSectorRadius: 13,
	eliteSectorAngle: 100,
	eliteSectorWindup: 0.9,
	eliteSectorDamage: 24,
	eliteSectorKnock: 26,
	eliteLaneLen: 22,
	eliteLaneWidth: 5.5,
	eliteLaneWindup: 0.85,
	eliteLaneSpeed: 52,
	eliteLaneDamage: 22,
	eliteLaneKnock: 28,
	// 關主 / 野外武將
	bossCooldown: 5.4,
	bossPhase2CdMult: 0.8,
	bossSelfCircleRadius: 14,
	bossTargetCircleRadius: 9.5,
	bossCircleWindup: 1.0,
	bossCircleDamage: 28,
	bossCircleKnock: 30,
	bossPhase2RingDelay: 0.35,
	bossSectorRadius: 18,
	bossSectorAngle: 110,
	bossSectorWindup: 0.95,
	bossSectorDamage: 30,
	bossSectorKnock: 34,
	bossLaneLen: 28,
	bossLaneWidth: 6.5,
	bossLaneWindup: 0.9,
	bossLaneSpeed: 58,
	bossLaneDamage: 28,
	bossLaneKnock: 32,
};

type ActiveSkillKind = "aimShot" | "sector" | "lane" | "circle";

interface ActiveSkill {
	telegraphId: number;
	kind: ActiveSkillKind;
	phase: "windup" | "charging";
	origin: Vector3;
	dir: Vector3;
	radius: number;
	width: number;
	angleDeg: number;
	damage: number;
	knock: number;
	startedAt: number;
	endAt: number;
	lockAt: number;
	chargeSpeed: number;
	chargeTraveled: number;
	chargeMax: number;
	hitPlayers: Set<Player>;
	dodgedPlayers: Set<Player>;
}

interface ExtraRing {
	telegraphId: number;
	spawnAt: number;
	started: boolean;
	endAt: number;
	origin: Vector3;
	radius: number;
	damage: number;
	knock: number;
}

interface BossTransformState {
	startedAt: number;
	lockHp: number;
	mutated: boolean;
	burst: boolean;
}

interface SkillState {
	nextSkillAt: number;
	rotation: number;
	phase2: boolean;
	transform?: BossTransformState;
	active?: ActiveSkill;
	extraRings: ExtraRing[];
	lastEliteSkill: "sector" | "lane";
}

interface Projectile {
	id: number;
	/** 收到發射訊息的玩家，命中訊息只送給同一批人。 */
	viewers: Player[];
	ownerModel: Model;
	origin: Vector3;
	dir: Vector3;
	traveled: number;
	maxDist: number;
	speed: number;
	damage: number;
	knock: number;
	hit: boolean;
	hitRadius: number;
	/** 同一輪飛符共用：已中過的玩家不再吃第二張。 */
	volleyHit?: Set<Player>;
	dodgedPlayers: Set<Player>;
}

export type PerfectDodgeReducer = (player: Player, seconds: number) => { reducedSec: number; remainingCd: number };
const PERFECT_DODGE_CD_REDUCE = 2;
const PERFECT_DODGE_THROTTLE = 0.6;
const BOSS_TRANSFORM_DUR = 2.2;
const BOSS_TRANSFORM_MUTATE_AT = 1.1;
const BOSS_TRANSFORM_BURST_AT = 2.0;
const BOSS_PHASE2_SCALE = 1.7;
const BOSS_TRANSFORM_PUSH_RADIUS = 14;
let perfectDodgeReducer: PerfectDodgeReducer | undefined;
const lastPerfectDodge = new Map<Player, number>();

/** 由 fieldCombatService 註冊必殺冷卻扣除函式，避免循環引用。 */
export function registerPerfectDodgeReducer(fn: PerfectDodgeReducer): void {
	perfectDodgeReducer = fn;
}

Players.PlayerRemoving.Connect((p) => lastPerfectDodge.delete(p));

const states = new Map<Model, SkillState>();
const phase2Hooks = new Map<Model, () => void>();
const projectiles: Projectile[] = [];
let nextTelegraphId = 1;
let nextProjectileId = 1;

function visibleTo(model: Model, player: Player): boolean {
	const owner = model.GetAttribute("TutorialOwner");
	return owner === undefined || owner === player.UserId;
}

function flatUnit(v: Vector3, fallback = Vector3.zAxis): Vector3 {
	const f = new Vector3(v.X, 0, v.Z);
	return f.Magnitude > 0.01 ? f.Unit : fallback;
}

function buildWorldRayParams(): RaycastParams {
	const ignore: Instance[] = CollectionService.GetTagged(ENEMY_TAG);
	for (const p of Players.GetPlayers()) {
		if (p.Character) ignore.push(p.Character);
	}
	const params = new RaycastParams();
	params.FilterType = Enum.RaycastFilterType.Exclude;
	params.FilterDescendantsInstances = ignore;
	params.RespectCanCollide = true;
	return params;
}

function broadcastTelegraph(model: Model, origin: Vector3, payload: EnemyTelegraphPayload): void {
	for (const p of Players.GetPlayers()) {
		if (!visibleTo(model, p)) continue;
		const root = p.Character?.FindFirstChild("HumanoidRootPart");
		if (root?.IsA("BasePart") && root.Position.sub(origin).Magnitude <= CFG.broadcastRange) {
			remotes.Telegraph.FireClient(p, payload);
		}
	}
}

function broadcastCancel(telegraphId: number): void {
	remotes.Cancel.FireAllClients(telegraphId);
}

function broadcastImpact(model: Model, origin: Vector3, payload: EnemyImpactPayload): Player[] {
	// 客戶端用施法者腳底高度決定地面特效貼在哪。
	payload.enemyModel = model;
	const sent: Player[] = [];
	for (const p of Players.GetPlayers()) {
		if (!visibleTo(model, p)) continue;
		const root = p.Character?.FindFirstChild("HumanoidRootPart");
		if (root?.IsA("BasePart") && root.Position.sub(origin).Magnitude <= CFG.broadcastRange) {
			remotes.Impact.FireClient(p, payload);
			sent.push(p);
		}
	}
	return sent;
}

function tryTriggerPerfectDodge(player: Player, origin: Vector3, dodgedPlayers?: Set<Player>): void {
	if (dodgedPlayers?.has(player)) return;
	const now = os.clock();
	const last = lastPerfectDodge.get(player);
	if (last !== undefined && now - last < PERFECT_DODGE_THROTTLE) return;
	dodgedPlayers?.add(player);
	lastPerfectDodge.set(player, now);
	const res = perfectDodgeReducer
		? perfectDodgeReducer(player, PERFECT_DODGE_CD_REDUCE)
		: { reducedSec: 0, remainingCd: 0 };
	remotes.PerfectDodge.FireClient(player, {
		reducedSec: res.reducedSec,
		remainingCd: res.remainingCd,
		origin,
	});
}

/** 統一技能傷害結算：先檢查閃避無敵幀（isDodgeInvulnerable），無敵時觸發完美閃避、零傷害零擊退。 */
function applySkillHit(
	attacker: Model,
	player: Player,
	hum: Humanoid,
	root: BasePart,
	baseDamage: number,
	knockDir: Vector3,
	knockSpeed: number,
	dodgedPlayers?: Set<Player>,
): boolean {
	if (hum.Health <= 0 || player.GetAttribute("Capturing") === true) return false;
	if (!visibleTo(attacker, player)) return false;
	if (isDodgeInvulnerable(player.Character)) {
		tryTriggerPerfectDodge(player, root.Position, dodgedPlayers);
		return false;
	}

	const id = player.GetAttribute("CompanionChar");
	let absorbed = 0;
	let damage = (id === "xuchu" ? baseDamage * 0.92 : baseDamage) * lordCombatStats(lordLevelOf(player)).damageTakenMult;
	player.SetAttribute("FieldCombatAt", os.clock());
	if (((player.GetAttribute("GuardUntil") as number | undefined) ?? 0) > Workspace.GetServerTimeNow()) {
		damage *= 1 - GUARD.cut;
	}
	if (id === "sunquan") {
		const shield = (player.GetAttribute("GuardHP") as number | undefined) ?? 0;
		absorbed = math.min(damage, shield);
		player.SetAttribute("GuardHP", shield - absorbed);
		damage -= absorbed;
	}
	const before = hum.Health;
	applyBlow(attacker, player, hum, damage, absorbed);
	const flatKnock = flatUnit(knockDir, Vector3.zero);
	const knock =
		hum.Health > 0 && hum.Health < before && !root.Anchored && !hum.PlatformStand && flatKnock.Magnitude > 0.01
			? flatKnock.mul(knockSpeed)
			: undefined;
	npcHit(player, attacker, hum, before, absorbed, knock);
	return true;
}

function forEligiblePlayers(attacker: Model, fn: (p: Player, hum: Humanoid, root: BasePart) => void): void {
	for (const p of Players.GetPlayers()) {
		if (!visibleTo(attacker, p)) continue;
		const ch = p.Character;
		const hum = ch?.FindFirstChildOfClass("Humanoid");
		const root = ch?.FindFirstChild("HumanoidRootPart");
		if (hum && hum.Health > 0 && root?.IsA("BasePart")) fn(p, hum, root);
	}
}

function faceFlat(root: BasePart, dir: Vector3): void {
	const d = flatUnit(dir);
	root.CFrame = CFrame.lookAt(root.Position, root.Position.add(d));
}

function smoothFace(root: BasePart, point: Vector3, dt: number, rate = 12): void {
	const goal = flatUnit(point.sub(root.Position), Vector3.zero);
	if (goal.Magnitude < 0.01) return;
	const look = flatUnit(root.CFrame.LookVector, goal);
	const angle = math.acos(math.clamp(look.Dot(goal), -1, 1));
	if (angle < 0.01) return;
	const step = math.min(angle, rate * dt);
	const sign = look.Cross(goal).Y >= 0 ? 1 : -1;
	const nextDir = CFrame.fromAxisAngle(Vector3.yAxis, sign * step).VectorToWorldSpace(look);
	root.CFrame = CFrame.lookAt(root.Position, root.Position.add(nextDir));
}

function stopMotion(e: SkillHost): void {
	e.humanoid.MoveTo(e.root.Position);
	e.humanoid.Move(Vector3.zero);
	e.humanoid.AutoRotate = false;
	e.anims.run?.Stop(0.1);
	if (e.anims.idle?.IsPlaying === false) e.anims.idle.Play(0.1);
}

const ServerStorage = game.GetService("ServerStorage");

const BOW_WOOD = Color3.fromRGB(122, 74, 36);
const BOW_GRIP = Color3.fromRGB(214, 168, 52);
const BOW_STRING = Color3.fromRGB(245, 238, 214);

function prepHeldPart(p: BasePart): void {
	p.Anchored = false;
	p.CanCollide = false;
	p.CanQuery = false;
	p.CanTouch = false;
	p.Massless = true;
	p.CastShadow = false;
}

function weldHeld(hand: BasePart, part: BasePart): void {
	const w = new Instance("WeldConstraint");
	w.Part0 = hand;
	w.Part1 = part;
	w.Parent = part;
}

/** 持弓手：R15 左手優先，其次 R6「Left Arm」，再退到右手。 */
function findBowHand(model: Model): BasePart | undefined {
	for (const name of ["LeftHand", "Left Arm", "RightHand", "Right Arm"]) {
		const p = model.FindFirstChild(name);
		if (p?.IsA("BasePart")) return p;
	}
	return undefined;
}

/**
 * 程式化 3D 長弓，座標以握把中心為原點：弓臂沿 Y 軸上下延伸，弓弦在 +Z（朝射手／身體），
 * 弓臂向 -Z（朝目標）微彎。回傳握把 Part，作為之後對齊手部的基準。
 */
function buildProceduralBow(bow: Model, s: number): BasePart {
	const grip = new Instance("Part");
	grip.Name = "BowGrip";
	grip.Size = new Vector3(0.26, 0.72, 0.3).mul(s);
	grip.Color = BOW_GRIP;
	grip.Material = Enum.Material.Fabric;
	prepHeldPart(grip);
	grip.Parent = bow;

	// [y0, z0, y1, z1]：由握把往弓梢，弓梢往 +Z 收回靠近弓弦。
	const segs: Array<[number, number, number, number]> = [
		[0.3, 0, 1.05, -0.16],
		[1.05, -0.16, 1.7, -0.02],
		[1.7, -0.02, 2.2, 0.42],
	];
	let tipY = 2.2;
	let tipZ = 0.42;
	for (const sign of [1, -1]) {
		for (let i = 0; i < segs.size(); i++) {
			const [y0, z0, y1, z1] = segs[i];
			const a = new Vector3(0, y0 * sign, z0).mul(s);
			const b = new Vector3(0, y1 * sign, z1).mul(s);
			const len = b.sub(a).Magnitude;
			const limb = new Instance("Part");
			limb.Name = sign > 0 ? "BowLimbUpper" : "BowLimbLower";
			const thick = (i === 0 ? 0.2 : i === 1 ? 0.16 : 0.13) * s;
			limb.Size = new Vector3(thick, thick, len + 0.06 * s);
			limb.Color = BOW_WOOD;
			limb.Material = Enum.Material.Wood;
			prepHeldPart(limb);
			const mid = a.add(b).mul(0.5);
			// 弓臂接近垂直，lookAt 預設上方向會退化，改用 X 軸。
			limb.CFrame = CFrame.lookAt(mid, b, Vector3.xAxis);
			limb.Parent = bow;
			tipY = y1;
			tipZ = z1;
		}
	}

	const bowString = new Instance("Part");
	bowString.Name = "BowString";
	bowString.Size = new Vector3(0.09, (tipY * 2 - 0.04) * s, 0.09);
	bowString.Color = BOW_STRING;
	bowString.Material = Enum.Material.SmoothPlastic;
	prepHeldPart(bowString);
	bowString.CFrame = new CFrame(new Vector3(0, 0, tipZ).mul(s));
	bowString.Parent = bow;
	return grip;
}

/**
 * 若 ServerStorage.Weapons 之後放入弓模板（名稱含 bow／弓），優先 clone 並用其 LeftGrip／RightGrip 對齊手部握點。
 * 目前資料夾內沒有弓，會回傳 false 改用程式化長弓。
 */
function tryAttachStoredBow(model: Model, hand: BasePart): boolean {
	const folder = ServerStorage.FindFirstChild("Weapons");
	if (!folder) return false;
	let template: Model | undefined;
	for (const child of folder.GetChildren()) {
		if (!child.IsA("Model")) continue;
		const n = child.Name.lower();
		if (n === "bow" || n === "longbow" || n.find("bow")[0] !== undefined || child.Name.find("弓")[0] !== undefined) {
			template = child;
			break;
		}
	}
	if (!template) return false;
	const weapon = template.Clone();
	weapon.Name = "Weapon";
	const factor = model.GetScale();
	if (factor > 0 && factor !== 1) weapon.ScaleTo(weapon.GetScale() * factor);
	for (const d of weapon.GetDescendants()) {
		if (d.IsA("BasePart")) prepHeldPart(d);
	}
	const left = hand.Name === "LeftHand" || hand.Name === "Left Arm";
	const gripName = left ? "LeftGrip" : "RightGrip";
	const handGripName = left ? "LeftGripAttachment" : "RightGripAttachment";
	let welded = false;
	for (const d of weapon.GetDescendants()) {
		if (!d.IsA("Attachment") || d.Name !== gripName) continue;
		const part = d.Parent;
		const handGrip = hand.FindFirstChild(handGripName);
		if (!part?.IsA("BasePart") || !handGrip?.IsA("Attachment")) continue;
		const weld = new Instance("Weld");
		weld.Name = "WeaponGrip";
		weld.Part0 = hand;
		weld.Part1 = part;
		weld.C0 = handGrip.CFrame;
		weld.C1 = d.CFrame;
		weld.Parent = part;
		welded = true;
	}
	if (!welded) {
		weapon.Destroy();
		return false;
	}
	weapon.Parent = model;
	return true;
}

/** 背部軀幹：R15 優先 UpperTorso，R6 退回 Torso。 */
function findQuiverTorso(model: Model): BasePart | undefined {
	for (const name of ["UpperTorso", "Torso"]) {
		const p = model.FindFirstChild(name);
		if (p?.IsA("BasePart")) return p;
	}
	return undefined;
}

/** 給遠程黃巾弓兵在背部斜掛皮革箭筒＋4 支露頭羽箭（筒口朝右肩後側，對應起手抽箭動作）。 */
function attachQuiverVisual(model: Model): void {
	if (model.FindFirstChild("Quiver")) return;
	const torso = findQuiverTorso(model);
	if (!torso) return;

	const s = math.max(model.GetScale(), 0.1);
	const quiver = new Instance("Model");
	quiver.Name = "Quiver";

	const leather = Color3.fromRGB(92, 56, 32);
	const leatherDark = Color3.fromRGB(62, 36, 20);
	const brass = Color3.fromRGB(186, 144, 58);
	const shaftColor = Color3.fromRGB(196, 154, 92);
	const fletchColor = Color3.fromRGB(238, 202, 64);

	// 貼在背部後方外側（+Z），斜向傾倒使筒口露出右肩後側（+X, +Y），方便右手反手抽箭。
	const backZ = torso.Size.Z * 0.5 + 0.34 * s;
	const baseCf = torso.CFrame.mul(new CFrame(0.06 * s, 0.08 * s, backZ)).mul(CFrame.Angles(0.08, 0, -0.46));

	function addCylinder(name: string, len: number, diam: number, localY: number, color: Color3, mat: Enum.Material): void {
		const p = new Instance("Part");
		p.Name = name;
		p.Shape = Enum.PartType.Cylinder;
		p.Size = new Vector3(len * s, diam * s, diam * s);
		p.Color = color;
		p.Material = mat;
		prepHeldPart(p);
		// Roblox Cylinder 軸線在 X 軸，旋轉 90° 讓筒身沿局部 Y 軸延伸。
		p.CFrame = baseCf.mul(new CFrame(0, localY * s, 0)).mul(CFrame.Angles(0, 0, math.pi * 0.5));
		p.Parent = quiver;
		weldHeld(torso!, p);
	}

	addCylinder("QuiverBody", 1.85, 0.5, 0, leather, Enum.Material.Fabric);
	addCylinder("QuiverBase", 0.16, 0.44, -0.92, leatherDark, Enum.Material.SmoothPlastic);
	addCylinder("QuiverRim", 0.18, 0.58, 0.9, brass, Enum.Material.Metal);
	addCylinder("QuiverBandUpper", 0.14, 0.54, 0.36, brass, Enum.Material.Metal);
	addCylinder("QuiverBandLower", 0.14, 0.53, -0.36, leatherDark, Enum.Material.SmoothPlastic);

	// 4 支斜插露頭羽箭，從筒口上方探出，鮮黃箭羽清晰可見。
	const arrowOffsets: Array<[number, number, number, number]> = [
		[-0.1, 0.06, 0.1, -0.08],
		[0.09, 0.08, -0.08, 0.09],
		[-0.04, -0.09, 0.06, 0.12],
		[0.11, -0.07, -0.1, -0.06],
	];
	for (let i = 0; i < arrowOffsets.size(); i++) {
		const [ox, oz, rx, rz] = arrowOffsets[i];
		const arrowCf = baseCf
			.mul(new CFrame(ox * s, 1.18 * s, oz * s))
			.mul(CFrame.Angles(rx, 0, rz));

		const shaft = new Instance("Part");
		shaft.Name = `QuiverArrowShaft${i + 1}`;
		shaft.Size = new Vector3(0.09 * s, 0.95 * s, 0.09 * s);
		shaft.Color = shaftColor;
		shaft.Material = Enum.Material.Wood;
		prepHeldPart(shaft);
		shaft.CFrame = arrowCf;
		shaft.Parent = quiver;
		weldHeld(torso, shaft);

		for (const yaw of [0, math.pi * 0.5]) {
			const fletch = new Instance("Part");
			fletch.Name = `QuiverArrowFletch${i + 1}`;
			fletch.Size = new Vector3(0.05 * s, 0.38 * s, 0.3 * s);
			fletch.Color = fletchColor;
			fletch.Material = Enum.Material.SmoothPlastic;
			prepHeldPart(fletch);
			fletch.CFrame = arrowCf.mul(new CFrame(0, 0.34 * s, 0)).mul(CFrame.Angles(0, yaw, 0));
			fletch.Parent = quiver;
			weldHeld(torso, fletch);
		}
	}

	quiver.Parent = model;
}

/** 給遠程黃巾弓兵在左手掛上長弓，並在背部斜掛皮革箭筒＋露頭羽箭，讓玩家一眼分辨。 */
export function attachRangedVisual(model: Model): void {
	attachQuiverVisual(model);
	const hand = findBowHand(model);
	if (!hand) return;
	if (tryAttachStoredBow(model, hand)) return;

	const s = math.max(model.GetScale(), 0.1);
	const bow = new Instance("Model");
	bow.Name = "Weapon";
	const grip = buildProceduralBow(bow, s);

	// 靜止姿勢下手臂自然下垂，手部座標軸與角色一致：Y 向上、正面為 -Z。
	// 握把放在掌心前方外側，弓弦留在手與身體之間，避免弓臂穿進手掌或軀幹。
	const left = hand.Name === "LeftHand" || hand.Name === "Left Arm";
	const side = left ? -1 : 1;
	const gripAtt = hand.FindFirstChild(left ? "LeftGripAttachment" : "RightGripAttachment");
	const palm = gripAtt?.IsA("Attachment") ? gripAtt.WorldPosition : hand.Position;
	const outward = hand.CFrame.RightVector.mul(side * 0.16 * s);
	const forward = hand.CFrame.LookVector.mul(0.82 * s);
	const gripPos = palm.add(outward).add(forward);
	const bowRot = hand.CFrame.Rotation;
	const gripTarget = new CFrame(gripPos).mul(bowRot);
	const delta = gripTarget.mul(grip.CFrame.Inverse());
	for (const d of bow.GetDescendants()) {
		if (!d.IsA("BasePart")) continue;
		d.CFrame = delta.mul(d.CFrame);
	}
	// 所有弓臂與弓弦剛性焊在 BowGrip 上，僅由 BowGrip 以單一 WeaponGrip 焊於左手，
	// 讓客戶端拉弓／警戒時可整體平滑對齊攻擊正前方，離場與死亡時一鍵還原。
	for (const d of bow.GetDescendants()) {
		if (!d.IsA("BasePart") || d === grip) continue;
		weldHeld(grip, d);
	}
	const gripWeld = new Instance("Weld");
	gripWeld.Name = "WeaponGrip";
	gripWeld.Part0 = hand;
	gripWeld.Part1 = grip;
	gripWeld.C0 = hand.CFrame.Inverse().mul(grip.CFrame);
	gripWeld.C1 = CFrame.identity;
	gripWeld.Parent = grip;
	bow.Parent = model;
}

export function initEnemySkills(e: SkillHost): void {
	const jitter = math.random() * 1.4;
	const initialDelay = e.kind === "general" ? 2.4 + jitter * 0.5 : e.kind === "elite" ? 2.6 + jitter : 1.1 + jitter * 0.6;
	states.set(e.model, {
		nextSkillAt: os.clock() + initialDelay,
		rotation: 0,
		phase2: false,
		extraRings: [],
		lastEliteSkill: "lane",
	});
}

/** 改用專屬招式組（副本生成關主後呼叫）。張角整套換成法術，周瑜是關主三招加大招；其他值維持關主三招。 */
export function setBossSkillKit(model: Model, kit: string): void {
	model.SetAttribute(BOSS_KIT_ATTR, kit);
}

function usesMageKit(e: SkillHost): boolean {
	return e.model.GetAttribute(BOSS_KIT_ATTR) === ZHANGJIAO_KIT;
}

export function registerBossPhase2Hook(model: Model, cb: () => void): void {
	phase2Hooks.set(model, cb);
}

/** 立即取消正在施放或排隊中的所有技能與預警（死亡、撤退、副本結束或重擊打斷時呼叫）。 */
export function cancelEnemySkill(e: SkillHost, fullCleanup = true): void {
	const s = states.get(e.model);
	if (s) {
		if (s.active) {
			broadcastCancel(s.active.telegraphId);
			s.active = undefined;
			e.humanoid.AutoRotate = true;
		}
		for (const r of s.extraRings) {
			if (r.started) broadcastCancel(r.telegraphId);
		}
		s.extraRings = [];
	}
	cancelMage(e, mageApi, fullCleanup);
	cancelFleet(e, fleetApi, fullCleanup);
	if (fullCleanup) {
		if (s?.transform) {
			s.transform = undefined;
			e.model.SetAttribute("BossTransforming", undefined);
		}
		states.delete(e.model);
		phase2Hooks.delete(e.model);
	}
}

/** 該敵人是否正處於半血無敵變身演出期間。 */
export function isBossTransforming(model: Model): boolean {
	return states.get(model)?.transform !== undefined;
}

/** 副本關主首次即將被打至 <= 50% 血量時，回傳應鎖定的半血數值；否則回傳 undefined。 */
export function shouldTriggerBossTransform(e: SkillHost, beforeHp: number, incomingDamage: number): number | undefined {
	if (e.dead || e.kind !== "general") return undefined;
	if (e.model.GetAttribute("BossTransformable") !== true) return undefined;
	const s = states.get(e.model);
	if (!s || s.phase2 || s.transform !== undefined) return undefined;
	const lockHp = math.ceil(e.humanoid.MaxHealth * 0.5);
	if (beforeHp - incomingDamage > lockHp) return undefined;
	return lockHp;
}

/** 啟動副本關主 2.2 秒鎖血無敵魔化變身演出（取消所有前搖與排隊紅圈）。 */
export function beginBossTransform(e: SkillHost, lockHp: number): void {
	const s = states.get(e.model);
	if (!s || s.phase2 || s.transform !== undefined) return;
	cancelEnemySkill(e, false);
	stopMotion(e);
	e.root.AssemblyLinearVelocity = Vector3.zero;
	e.root.AssemblyAngularVelocity = Vector3.zero;
	e.humanoid.Health = lockHp;
	e.model.SetAttribute("BossTransforming", true);
	s.transform = {
		startedAt: os.clock(),
		lockHp,
		mutated: false,
		burst: false,
	};
	broadcastImpact(e.model, e.root.Position, {
		kind: "transform",
		origin: e.root.Position,
		enemyModel: e.model,
		duration: BOSS_TRANSFORM_DUR,
	});
}

function applyBossTransformMutation(e: SkillHost): void {
	if (!e.model.Parent || e.dead) return;
	const beforeScale = math.max(e.model.GetScale(), 0.05);
	const footDrop = e.humanoid.HipHeight + e.root.Size.Y * 0.5;
	// 先卸掉舊武器再放大，避免 ScaleTo 造成雙重縮放或握點偏移，再以最終 1.7x 重新掛載。
	const rawPhase2Scale = e.model.GetAttribute("BossPhase2Scale");
	const targetScale = typeIs(rawPhase2Scale, "number") && rawPhase2Scale > 0 ? rawPhase2Scale : BOSS_PHASE2_SCALE;
	const rawPhase2Mut = e.model.GetAttribute("BossPhase2MutationId");
	const targetMut = typeIs(rawPhase2Mut, "string") && rawPhase2Mut !== "" ? rawPhase2Mut : "demon";
	e.model.FindFirstChild("Weapon")?.Destroy();
	e.model.ScaleTo(targetScale);
	const afterScale = e.model.GetScale();
	const liftY = footDrop * (afterScale / beforeScale - 1);
	if (liftY > 0) {
		e.model.PivotTo(e.model.GetPivot().add(new Vector3(0, liftY, 0)));
	}
	const charId = e.model.GetAttribute("CharId");
	if (typeIs(charId, "string")) attachEnemyWeapon(e.model, charId);
	updateEnemyPlateScale(e.model);
	e.model.SetAttribute("MutationId", targetMut);
	CollectionService.AddTag(e.model, "MutationFx");
}

function broadcastTransformBurst(e: SkillHost): void {
	const origin = e.root.Position;
	const customLabel = e.model.GetAttribute("BossPhase2Label");
	const label = typeIs(customLabel, "string") ? customLabel : `${e.model.Name} 魔化狂暴！`;
	for (const p of Players.GetPlayers()) {
		if (!visibleTo(e.model, p)) continue;
		const ch = p.Character;
		const root = ch?.FindFirstChild("HumanoidRootPart");
		if (!root?.IsA("BasePart")) continue;
		const rel = root.Position.sub(origin);
		if (rel.Magnitude > CFG.broadcastRange) continue;
		const hum = ch?.FindFirstChildOfClass("Humanoid");
		const flat = new Vector3(rel.X, 0, rel.Z);
		const flatDist = flat.Magnitude;
		let pushVelocity: Vector3 | undefined;
		if (
			hum &&
			hum.Health > 0 &&
			p.GetAttribute("Capturing") !== true &&
			math.abs(rel.Y) <= 8 &&
			flatDist <= BOSS_TRANSFORM_PUSH_RADIUS
		) {
			const dir = flatDist > 0.1 ? flat.Unit : flatUnit(e.root.CFrame.LookVector);
			const speed = 22 + 12 * (1 - math.clamp(flatDist / BOSS_TRANSFORM_PUSH_RADIUS, 0, 1));
			pushVelocity = dir.mul(speed);
		}
		remotes.Impact.FireClient(p, {
			kind: "enrage",
			origin,
			radius: BOSS_TRANSFORM_PUSH_RADIUS,
			enemyModel: e.model,
			label,
			pushVelocity,
		});
	}
}

function stepBossTransform(e: SkillHost, s: SkillState, now: number): void {
	const tr = s.transform;
	if (!tr) return;
	const elapsed = now - tr.startedAt;
	stopMotion(e);
	if (e.humanoid.Health < tr.lockHp) e.humanoid.Health = tr.lockHp;
	const curVel = e.root.AssemblyLinearVelocity;
	e.root.AssemblyLinearVelocity = new Vector3(0, math.min(0, curVel.Y), 0);
	e.root.AssemblyAngularVelocity = Vector3.zero;

	if (!tr.mutated && elapsed >= BOSS_TRANSFORM_MUTATE_AT) {
		tr.mutated = true;
		applyBossTransformMutation(e);
	}
	if (!tr.burst && elapsed >= BOSS_TRANSFORM_BURST_AT) {
		tr.burst = true;
		broadcastTransformBurst(e);
		const hook = phase2Hooks.get(e.model);
		if (hook) {
			phase2Hooks.delete(e.model);
			task.spawn(hook);
		}
	}
	if (elapsed >= BOSS_TRANSFORM_DUR) {
		s.transform = undefined;
		e.model.SetAttribute("BossTransforming", undefined);
		s.phase2 = true;
		e.model.SetAttribute("BossPhase2", true);
		e.humanoid.WalkSpeed *= 1.15;
		e.humanoid.AutoRotate = true;
		s.nextSkillAt = now + 1.2;
	}
}

/** 敵人受傷時呼叫：檢查關主是否跌破 50% 血量進入二階段狂暴（可變身副本關主改走 2.2 秒無敵變身）。 */
export function onEnemyDamaged(e: SkillHost): void {
	if (e.dead || e.kind !== "general") return;
	const s = states.get(e.model);
	if (!s || s.phase2 || s.transform !== undefined) return;
	if (e.humanoid.Health <= 0 || e.humanoid.Health > e.humanoid.MaxHealth * 0.5) return;
	if (e.model.GetAttribute("BossTransformable") === true) {
		beginBossTransform(e, math.ceil(e.humanoid.MaxHealth * 0.5));
		return;
	}
	s.phase2 = true;
	e.model.SetAttribute("BossPhase2", true);
	e.humanoid.WalkSpeed *= 1.15;
	broadcastImpact(e.model, e.root.Position, {
		kind: "enrage",
		origin: e.root.Position,
		enemyModel: e.model,
		label: e.model.Name + " 進入狂暴！",
	});
	const hook = phase2Hooks.get(e.model);
	if (hook) {
		phase2Hooks.delete(e.model);
		task.spawn(hook);
	}
}

function startTelegraph(
	e: SkillHost,
	kind: EnemyTelegraphKind,
	origin: Vector3,
	dir: Vector3,
	radius: number,
	duration: number,
	extra?: { width?: number; angleDeg?: number; lockAt?: number; style?: EnemyTelegraphStyle; lanes?: number[] },
): number {
	const id = nextTelegraphId++;
	broadcastTelegraph(e.model, origin, {
		id,
		enemyId: e.id,
		enemyModel: e.model,
		kind,
		origin,
		dir,
		radius,
		width: extra?.width,
		angleDeg: extra?.angleDeg,
		duration,
		lockAt: extra?.lockAt,
		style: extra?.style,
		lanes: extra?.lanes,
		serverTime: Workspace.GetServerTimeNow(),
	});
	return id;
}

function resolveCircle(e: SkillHost, origin: Vector3, radius: number, damage: number, knock: number, kind: EnemyImpactKind = "slam"): void {
	if (e.dead || e.humanoid.Health <= 0) return;
	broadcastImpact(e.model, origin, { kind, origin, radius, enemyModel: e.model });
	const dodged = new Set<Player>();
	forEligiblePlayers(e.model, (p, hum, root) => {
		const delta = root.Position.sub(origin);
		if (math.abs(delta.Y) > 8) return;
		const planar = new Vector3(delta.X, 0, delta.Z);
		if (planar.Magnitude <= radius + 1.0) {
			const dir = planar.Magnitude > 0.05 ? planar.Unit : Vector3.zAxis;
			applySkillHit(e.model, p, hum, root, damage, dir, knock, dodged);
		}
	});
}

function resolveSector(e: SkillHost, origin: Vector3, dir: Vector3, radius: number, angleDeg: number, damage: number, knock: number): void {
	if (e.dead || e.humanoid.Health <= 0) return;
	npcSweep(e.model);
	e.anims.attack?.Play(0.06);
	broadcastImpact(e.model, origin, { kind: "shockwave", origin, dir, radius, angleDeg, enemyModel: e.model });
	const minCos = math.cos(math.rad(angleDeg * 0.5));
	const dodged = new Set<Player>();
	forEligiblePlayers(e.model, (p, hum, root) => {
		const delta = root.Position.sub(origin);
		if (math.abs(delta.Y) > 7) return;
		const planar = new Vector3(delta.X, 0, delta.Z);
		const dist = planar.Magnitude;
		if (dist > radius + 1.0) return;
		if (dist > 0.25 && planar.Unit.Dot(dir) < minCos) return;
		const kDir = dist > 0.05 ? planar.Unit : dir;
		applySkillHit(e.model, p, hum, root, damage, kDir, knock, dodged);
	});
}

function fireProjectile(e: SkillHost, dir: Vector3): void {
	if (e.dead || e.humanoid.Health <= 0) return;
	const start = e.root.Position.add(new Vector3(0, 1.0, 0));
	const params = buildWorldRayParams();
	const hit = Workspace.Raycast(start, dir.mul(CFG.rangedBoltRange), params);
	const wallDist = hit ? math.max(0.5, hit.Distance) : CFG.rangedBoltRange;
	const endPos = start.add(dir.mul(wallDist));
	e.anims.attack?.Play(0.06);
	const id = nextProjectileId++;
	const viewers = broadcastImpact(e.model, start, {
		kind: "projectile",
		projectileId: id,
		origin: start,
		dir,
		endPos,
		speed: CFG.rangedBoltSpeed,
		enemyModel: e.model,
	});
	projectiles.push({
		id,
		viewers,
		ownerModel: e.model,
		origin: start,
		dir,
		traveled: 0,
		maxDist: wallDist,
		speed: CFG.rangedBoltSpeed,
		damage: CFG.rangedDamage,
		knock: CFG.rangedKnock,
		hitRadius: CFG.rangedBoltRadius,
		hit: false,
		dodgedPlayers: new Set(),
	});
}

/** 張角招式使用的共用能力：預警、傷害與投射物都和其他敵人走同一條路。 */
const mageApi: MageApi = {
	telegraph: (e, kind, origin, dir, radius, duration, extra) => startTelegraph(e, kind, origin, dir, radius, duration, extra),
	cancelTelegraph: (id) => broadcastCancel(id),
	blast: (e, origin, radius, damage, knock, kind) => resolveCircle(e, origin, radius, damage, knock, kind),
	talisman: (e, dir, maxDist, volley) => {
		if (e.dead || e.humanoid.Health <= 0) return;
		const T = ZHANGJIAO.talisman;
		const origin = e.root.Position;
		const id = nextProjectileId++;
		const viewers = broadcastImpact(e.model, origin, {
			kind: "projectile", projectileId: id, projectileStyle: "talisman", origin, dir, endPos: origin.add(dir.mul(maxDist)), speed: T.speed,
		});
		projectiles.push({
			id, viewers, ownerModel: e.model, origin, dir, traveled: 0, maxDist, speed: T.speed, damage: T.damage, knock: T.knock,
			hitRadius: T.hitRadius, hit: false, volleyHit: volley.hit, dodgedPlayers: volley.dodged,
		});
	},
	storm: (e, origin, base) => {
		if (e.dead || e.humanoid.Health <= 0) return;
		const S = ZHANGJIAO.storm;
		broadcastImpact(e.model, origin, { kind: "stormWave", origin, dir: new Vector3(math.sin(base), 0, math.cos(base)), radius: S.radius });
		const dodged = new Set<Player>();
		forEligiblePlayers(e.model, (p, hum, root) => {
			const delta = root.Position.sub(origin);
			if (math.abs(delta.Y) > 8 || !inStormSector(delta.X, delta.Z, base)) return;
			applySkillHit(e.model, p, hum, root, S.damage, flatUnit(delta), S.knock, dodged);
		});
	},
	impact: (e, origin, kind, extra) => {
		broadcastImpact(e.model, origin, { kind, origin, endPos: extra?.endPos, duration: extra?.duration });
	},
	targets: (e) => {
		const roots: BasePart[] = [];
		forEligiblePlayers(e.model, (p, _hum, root) => {
			if (p.GetAttribute("Capturing") !== true && root.Position.sub(e.home ?? e.root.Position).Magnitude <= 45) roots.push(root);
		});
		return roots;
	},
	stop: stopMotion,
	face: (e, dir) => faceFlat(e.root, dir),
	turn: (e, point, dt) => smoothFace(e.root, point, dt),
	rayParams: buildWorldRayParams,
};

/** 周瑜大招使用的共用能力。 */
const fleetApi: FleetApi = {
	telegraph: (e, kind, origin, dir, radius, duration, lanes) => startTelegraph(e, kind, origin, dir, radius, duration, { style: "fleet", lanes }),
	cancelTelegraph: broadcastCancel,
	impact: (e, payload) => {
		broadcastImpact(e.model, payload.origin, payload);
	},
	hurt: (e, origin, damage, knock, done, test) => {
		if (e.dead || e.humanoid.Health <= 0) return;
		forEligiblePlayers(e.model, (p, hum, root) => {
			if (done.has(p)) return;
			const delta = root.Position.sub(origin);
			if (math.abs(delta.Y) > 8) return;
			const dir = test(delta);
			if (dir === undefined) return;
			done.add(p);
			applySkillHit(e.model, p, hum, root, damage, dir, knock);
		});
	},
	stop: stopMotion,
	face: (e, dir) => faceFlat(e.root, dir),
	rayParams: buildWorldRayParams,
};

/** 推進所有飛行中的遠程投射物（每幀由 enemies.ts 呼叫一次）。 */
export function stepProjectiles(dt: number): void {
	for (let i = projectiles.size() - 1; i >= 0; i--) {
		const pr = projectiles[i];
		if (pr.hit) {
			projectiles.remove(i);
			continue;
		}
		const prevDist = pr.traveled;
		const nextDist = math.min(pr.maxDist, prevDist + pr.speed * dt);
		const segLen = math.max(0.001, nextDist - prevDist);
		const p0 = pr.origin.add(pr.dir.mul(prevDist));
		pr.traveled = nextDist;

		forEligiblePlayers(pr.ownerModel, (p, hum, root) => {
			if (pr.hit || pr.volleyHit?.has(p)) return;
			const rel = root.Position.sub(p0);
			if (math.abs(rel.Y) > 4.5) return;
			const proj = math.clamp(rel.Dot(pr.dir), 0, segLen);
			const closest = p0.add(pr.dir.mul(proj));
			const dx = root.Position.X - closest.X;
			const dz = root.Position.Z - closest.Z;
			if (dx * dx + dz * dz <= pr.hitRadius * pr.hitRadius) {
				if (applySkillHit(pr.ownerModel, p, hum, root, pr.damage, pr.dir, pr.knock, pr.dodgedPlayers)) {
					pr.hit = true;
					pr.volleyHit?.add(p);
					for (const viewer of pr.viewers) {
						if (!viewer.Parent) continue;
						remotes.Impact.FireClient(viewer, { kind: "projectileHit", origin: root.Position, projectileId: pr.id });
					}
				}
			}
		});

		if (pr.hit || pr.traveled >= pr.maxDist) {
			projectiles.remove(i);
		}
	}
}

function safeChargeDistance(origin: Vector3, dir: Vector3, maxLen: number): number {
	const params = buildWorldRayParams();
	const hit = Workspace.Raycast(origin.add(new Vector3(0, 1.0, 0)), dir.mul(maxLen), params);
	return hit ? math.max(0, hit.Distance - 2.6) : maxLen;
}

function tryStartRanged(e: SkillHost, s: SkillState, t: BasePart, now: number): boolean {
	const delta = t.Position.sub(e.root.Position);
	const planar = new Vector3(delta.X, 0, delta.Z);
	const dist = planar.Magnitude;
	if (dist < CFG.rangedMeleeFallback) return false;
	if (dist <= CFG.rangedShootMax && now >= s.nextSkillAt) {
		const dir = flatUnit(planar);
		const start = e.root.Position.add(new Vector3(0, 1.0, 0));
		const los = Workspace.Raycast(start, dir.mul(math.max(1, dist - 1.5)), buildWorldRayParams());
		if (!los) {
			stopMotion(e);
			faceFlat(e.root, dir);
			const id = startTelegraph(e, "aimLine", start, dir, CFG.rangedBoltRange, CFG.rangedWindup, {
				lockAt: CFG.rangedLockTail,
			});
			s.active = {
				telegraphId: id,
				kind: "aimShot",
				phase: "windup",
				origin: start,
				dir,
				radius: CFG.rangedBoltRange,
				width: 0,
				angleDeg: 0,
				damage: CFG.rangedDamage,
				knock: CFG.rangedKnock,
				startedAt: now,
				endAt: now + CFG.rangedWindup,
				lockAt: now + (CFG.rangedWindup - CFG.rangedLockTail),
				chargeSpeed: 0,
				chargeTraveled: 0,
				chargeMax: 0,
				hitPlayers: new Set(),
			dodgedPlayers: new Set(),
			};
			return true;
		}
	}
	if (dist > CFG.rangedIdealMax) return false;
	if (dist < CFG.rangedIdealMin) {
		const away = flatUnit(planar.mul(-1));
		const backClear = Workspace.Raycast(e.root.Position.add(new Vector3(0, 1, 0)), away.mul(5), buildWorldRayParams());
		if (!backClear) {
			e.humanoid.MoveTo(e.root.Position.add(away.mul(5)));
			return true;
		}
	}
	e.humanoid.MoveTo(e.root.Position);
	faceFlat(e.root, planar);
	return true;
}

function tryStartElite(e: SkillHost, s: SkillState, t: BasePart, now: number): boolean {
	if (now < s.nextSkillAt) return false;
	const planar = new Vector3(t.Position.X - e.root.Position.X, 0, t.Position.Z - e.root.Position.Z);
	const dist = planar.Magnitude;
	if (dist > 26) return false;
	const dir = flatUnit(planar);

	const wantLane = dist >= 11 && (s.lastEliteSkill === "sector" || dist > 14);
	if (wantLane) {
		const safeDist = safeChargeDistance(e.root.Position, dir, CFG.eliteLaneLen);
		if (safeDist >= 6) {
			stopMotion(e);
			faceFlat(e.root, dir);
			const id = startTelegraph(e, "lane", e.root.Position, dir, safeDist, CFG.eliteLaneWindup, {
				width: CFG.eliteLaneWidth,
			});
			s.lastEliteSkill = "lane";
			s.active = {
				telegraphId: id,
				kind: "lane",
				phase: "windup",
				origin: e.root.Position,
				dir,
				radius: safeDist,
				width: CFG.eliteLaneWidth,
				angleDeg: 0,
				damage: CFG.eliteLaneDamage,
				knock: CFG.eliteLaneKnock,
				startedAt: now,
				endAt: now + CFG.eliteLaneWindup,
				lockAt: now,
				chargeSpeed: CFG.eliteLaneSpeed,
				chargeTraveled: 0,
				chargeMax: safeDist,
				hitPlayers: new Set(),
			dodgedPlayers: new Set(),
			};
			return true;
		}
	}
	if (dist <= 14.5) {
		stopMotion(e);
		faceFlat(e.root, dir);
		const id = startTelegraph(e, "sector", e.root.Position, dir, CFG.eliteSectorRadius, CFG.eliteSectorWindup, {
			angleDeg: CFG.eliteSectorAngle,
		});
		s.lastEliteSkill = "sector";
		s.active = {
			telegraphId: id,
			kind: "sector",
			phase: "windup",
			origin: e.root.Position,
			dir,
			radius: CFG.eliteSectorRadius,
			width: 0,
			angleDeg: CFG.eliteSectorAngle,
			damage: CFG.eliteSectorDamage,
			knock: CFG.eliteSectorKnock,
			startedAt: now,
			endAt: now + CFG.eliteSectorWindup,
			lockAt: now,
			chargeSpeed: 0,
			chargeTraveled: 0,
			chargeMax: 0,
			hitPlayers: new Set(),
			dodgedPlayers: new Set(),
		};
		return true;
	}
	return false;
}

function tryStartBoss(e: SkillHost, s: SkillState, t: BasePart, now: number): boolean {
	if (now < s.nextSkillAt) return false;
	const planar = new Vector3(t.Position.X - e.root.Position.X, 0, t.Position.Z - e.root.Position.Z);
	const dist = planar.Magnitude;
	if (dist > 34) return false;
	const dir = flatUnit(planar);

	const pick = s.rotation % 3;
	s.rotation++;

	// Skill A: 紅圈落雷／砸地（二階段追加第 2 個錯開紅圈）
	if (pick === 0) {
		stopMotion(e);
		faceFlat(e.root, dir);
		const selfSlam = dist <= 13 && !s.phase2;
		const center = selfSlam ? e.root.Position : t.Position;
		const radius = selfSlam ? CFG.bossSelfCircleRadius : CFG.bossTargetCircleRadius;
		const id = startTelegraph(e, "circle", center, dir, radius, CFG.bossCircleWindup);
		s.active = {
			telegraphId: id,
			kind: "circle",
			phase: "windup",
			origin: center,
			dir,
			radius,
			width: 0,
			angleDeg: 0,
			damage: CFG.bossCircleDamage,
			knock: CFG.bossCircleKnock,
			startedAt: now,
			endAt: now + CFG.bossCircleWindup,
			lockAt: now,
			chargeSpeed: 0,
			chargeTraveled: 0,
			chargeMax: 0,
			hitPlayers: new Set(),
			dodgedPlayers: new Set(),
		};
		if (s.phase2) {
			s.extraRings.push({
				telegraphId: 0,
				spawnAt: now + CFG.bossPhase2RingDelay,
				started: false,
				endAt: now + CFG.bossPhase2RingDelay + CFG.bossCircleWindup,
				origin: t.Position,
				radius: CFG.bossTargetCircleRadius,
				damage: CFG.bossCircleDamage,
				knock: CFG.bossCircleKnock,
			});
		}
		return true;
	}

	// Skill B: 扇形衝擊波
	if (pick === 1 && dist <= 22) {
		stopMotion(e);
		faceFlat(e.root, dir);
		const id = startTelegraph(e, "sector", e.root.Position, dir, CFG.bossSectorRadius, CFG.bossSectorWindup, {
			angleDeg: CFG.bossSectorAngle,
		});
		s.active = {
			telegraphId: id,
			kind: "sector",
			phase: "windup",
			origin: e.root.Position,
			dir,
			radius: CFG.bossSectorRadius,
			width: 0,
			angleDeg: CFG.bossSectorAngle,
			damage: CFG.bossSectorDamage,
			knock: CFG.bossSectorKnock,
			startedAt: now,
			endAt: now + CFG.bossSectorWindup,
			lockAt: now,
			chargeSpeed: 0,
			chargeTraveled: 0,
			chargeMax: 0,
			hitPlayers: new Set(),
			dodgedPlayers: new Set(),
		};
		return true;
	}

	// Skill C: 霸體直線衝鋒（若前方被牆擋住則改放砸地紅圈）
	const safeDist = safeChargeDistance(e.root.Position, dir, CFG.bossLaneLen);
	if (safeDist >= 7) {
		stopMotion(e);
		faceFlat(e.root, dir);
		const id = startTelegraph(e, "lane", e.root.Position, dir, safeDist, CFG.bossLaneWindup, {
			width: CFG.bossLaneWidth,
		});
		s.active = {
			telegraphId: id,
			kind: "lane",
			phase: "windup",
			origin: e.root.Position,
			dir,
			radius: safeDist,
			width: CFG.bossLaneWidth,
			angleDeg: 0,
			damage: CFG.bossLaneDamage,
			knock: CFG.bossLaneKnock,
			startedAt: now,
			endAt: now + CFG.bossLaneWindup,
			lockAt: now,
			chargeSpeed: CFG.bossLaneSpeed,
			chargeTraveled: 0,
			chargeMax: safeDist,
			hitPlayers: new Set(),
			dodgedPlayers: new Set(),
		};
		return true;
	}
	return false;
}

function stepExtraRings(e: SkillHost, s: SkillState, now: number): void {
	for (let i = s.extraRings.size() - 1; i >= 0; i--) {
		const r = s.extraRings[i];
		if (!r.started && now >= r.spawnAt) {
			r.started = true;
			const targetPos = e.target?.Parent ? e.target.Position : r.origin;
			r.origin = targetPos;
			r.endAt = now + CFG.bossCircleWindup;
			r.telegraphId = startTelegraph(e, "circle", r.origin, Vector3.zAxis, r.radius, CFG.bossCircleWindup);
		} else if (r.started && now >= r.endAt) {
			resolveCircle(e, r.origin, r.radius, r.damage, r.knock);
			s.extraRings.remove(i);
		}
	}
}

function finishActive(e: SkillHost, s: SkillState, now: number): void {
	s.active = undefined;
	e.humanoid.AutoRotate = true;
	if (e.kind === "general") {
		s.nextSkillAt = now + CFG.bossCooldown * (s.phase2 ? CFG.bossPhase2CdMult : 1);
	} else if (e.kind === "elite") {
		s.nextSkillAt = now + CFG.eliteCooldown;
	} else {
		s.nextSkillAt = now + CFG.rangedCooldown;
	}
}

function stepActive(e: SkillHost, s: SkillState, now: number, dt: number): void {
	const a = s.active!;
	if (a.phase === "windup") {
		if (a.kind === "aimShot" && now < a.lockAt && e.target?.Parent) {
			smoothFace(e.root, e.target.Position, dt, 10);
			a.dir = flatUnit(e.root.CFrame.LookVector, a.dir);
		}
		if (now < a.endAt) return;

		if (a.kind === "aimShot") {
			fireProjectile(e, a.dir);
			finishActive(e, s, now);
			return;
		}
		if (a.kind === "sector") {
			resolveSector(e, a.origin, a.dir, a.radius, a.angleDeg, a.damage, a.knock);
			finishActive(e, s, now);
			return;
		}
		if (a.kind === "circle") {
			resolveCircle(e, a.origin, a.radius, a.damage, a.knock);
			finishActive(e, s, now);
			return;
		}
		// lane -> 進入衝鋒階段
		a.phase = "charging";
		a.chargeTraveled = 0;
		npcSweep(e.model);
		e.anims.run?.Play(0.05);
		return;
	}

	// charging 階段：沿鎖定方向高速位移，每幀做前方安全射線，絕不穿牆或穿柱。
	const stepDist = math.min(a.chargeSpeed * dt, a.chargeMax - a.chargeTraveled);
	const prevPos = e.root.Position;
	const params = buildWorldRayParams();
	const wall = Workspace.Raycast(prevPos.add(new Vector3(0, 1.0, 0)), a.dir.mul(stepDist + 2.2), params);
	if (wall || stepDist <= 0.01) {
		e.root.AssemblyLinearVelocity = Vector3.zero;
		broadcastImpact(e.model, e.root.Position, { kind: "chargeEnd", origin: e.root.Position, dir: a.dir, enemyModel: e.model });
		finishActive(e, s, now);
		return;
	}

	const rawNext = prevPos.add(a.dir.mul(stepDist));
	const groundHit = Workspace.Raycast(new Vector3(rawNext.X, rawNext.Y + 4, rawNext.Z), new Vector3(0, -10, 0), params);
	const nextY = groundHit ? groundHit.Position.Y + e.humanoid.HipHeight + e.root.Size.Y * 0.5 : rawNext.Y;
	const nextPos = new Vector3(rawNext.X, nextY, rawNext.Z);
	e.root.CFrame = CFrame.lookAt(nextPos, nextPos.add(a.dir));
	e.root.AssemblyLinearVelocity = Vector3.zero;
	a.chargeTraveled += stepDist;

	const halfW = a.width * 0.5 + 1.2;
	forEligiblePlayers(e.model, (p, hum, root) => {
		if (a.hitPlayers.has(p)) return;
		const rel = root.Position.sub(prevPos);
		if (math.abs(rel.Y) > 6) return;
		const proj = math.clamp(rel.Dot(a.dir), 0, stepDist);
		const closest = prevPos.add(a.dir.mul(proj));
		const dx = root.Position.X - closest.X;
		const dz = root.Position.Z - closest.Z;
		if (dx * dx + dz * dz <= halfW * halfW) {
			if (applySkillHit(e.model, p, hum, root, a.damage, a.dir, a.knock, a.dodgedPlayers)) {
				a.hitPlayers.add(p);
			}
		}
	});

	if (a.chargeTraveled >= a.chargeMax - 0.1) {
		broadcastImpact(e.model, e.root.Position, { kind: "chargeEnd", origin: e.root.Position, dir: a.dir, enemyModel: e.model });
		finishActive(e, s, now);
	}
}

/** 每幀由 enemies.ts 呼叫一次。回傳 true 表示目前由技能模組接管移動／動作，跳過普攻與近戰追擊。 */
export function stepEnemySkill(e: SkillHost, now: number, dt: number): boolean {
	const s = states.get(e.model);
	if (!s) return false;
	if (s.transform !== undefined) {
		stepBossTransform(e, s, now);
		return true;
	}
	if (e.kind === "general" && !s.phase2 && e.humanoid.Health <= e.humanoid.MaxHealth * 0.5) {
		onEnemyDamaged(e);
		if (s.transform !== undefined) return true;
	}
	if (usesMageKit(e)) {
		initMage(e, s.nextSkillAt);
		return stepMage(e, mageApi, s.phase2, now, dt);
	}
	if (e.model.GetAttribute(BOSS_KIT_ATTR) === ZHOUYU_KIT) {
		if (fleetBusy(e.model)) {
			if (stepFleet(e, fleetApi, now)) return true;
			s.nextSkillAt = now + CFG.bossCooldown * 0.4;
		} else if (s.phase2 && !s.active && s.extraRings.size() === 0 && e.target?.Parent && now >= s.nextSkillAt && fleetReady(e.model, now)) {
			startFleet(e, fleetApi, now);
			return true;
		}
	}
	if (s.extraRings.size() > 0) stepExtraRings(e, s, now);
	if (s.active) {
		stepActive(e, s, now, dt);
		return true;
	}
	const t = e.target;
	if (!t || !t.Parent) return false;
	if (e.kind === "normal" && e.role === "ranged") return tryStartRanged(e, s, t, now);
	if (e.kind === "elite") return tryStartElite(e, s, t, now);
	if (e.kind === "general") return tryStartBoss(e, s, t, now);
	return false;
}

/** 該敵人是否正在蓄力或衝鋒中（精英／關主施法時具備霸體，不被輕擊打斷）。 */
export function hasSuperArmor(e: SkillHost): boolean {
	if (e.kind === "normal") return false;
	const s = states.get(e.model);
	return s?.active !== undefined || s?.transform !== undefined || mageBusy(e.model) || fleetBusy(e.model);
}
