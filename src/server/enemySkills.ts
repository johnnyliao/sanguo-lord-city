// 伺服器：敵人技能系統（遠程符兵紅線射擊、精英蓄力重劈與直線衝鋒、關主三招循環與半血狂暴二階段）。
// 所有技能傷害統一經過 applySkillHit，嚴格遵守閃避無敵幀（isDodgeInvulnerable）與格擋／武將被動。
import { GUARD } from "shared/armory";
import { isDodgeInvulnerable } from "shared/dodgeNet";
import {
	getEnemySkillRemotes,
	type EnemyImpactPayload,
	type EnemyTelegraphKind,
	type EnemyTelegraphPayload,
} from "shared/enemySkillNet";
import { applyBlow } from "./contribution";
import { npcHit, npcSweep } from "./enemyWeapon";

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
	// 遠程符兵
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

interface SkillState {
	nextSkillAt: number;
	rotation: number;
	phase2: boolean;
	active?: ActiveSkill;
	extraRings: ExtraRing[];
	lastEliteSkill: "sector" | "lane";
}

interface Projectile {
	ownerModel: Model;
	origin: Vector3;
	dir: Vector3;
	traveled: number;
	maxDist: number;
	speed: number;
	damage: number;
	knock: number;
	hit: boolean;
}

const states = new Map<Model, SkillState>();
const phase2Hooks = new Map<Model, () => void>();
const projectiles: Projectile[] = [];
let nextTelegraphId = 1;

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

function broadcastImpact(model: Model, origin: Vector3, payload: EnemyImpactPayload): void {
	for (const p of Players.GetPlayers()) {
		if (!visibleTo(model, p)) continue;
		const root = p.Character?.FindFirstChild("HumanoidRootPart");
		if (root?.IsA("BasePart") && root.Position.sub(origin).Magnitude <= CFG.broadcastRange) {
			remotes.Impact.FireClient(p, payload);
		}
	}
}

/** 統一技能傷害結算：先檢查閃避無敵幀（isDodgeInvulnerable），無敵時零傷害零擊退。 */
function applySkillHit(
	attacker: Model,
	player: Player,
	hum: Humanoid,
	root: BasePart,
	baseDamage: number,
	knockDir: Vector3,
	knockSpeed: number,
): boolean {
	if (hum.Health <= 0 || player.GetAttribute("Capturing") === true) return false;
	if (!visibleTo(attacker, player)) return false;
	if (isDodgeInvulnerable(player.Character)) return false;

	const id = player.GetAttribute("CompanionChar");
	let absorbed = 0;
	let damage = id === "xuchu" ? baseDamage * 0.92 : baseDamage;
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
	npcHit(player, attacker, hum, before, knock);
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

/** 給遠程符兵加裝發光符杖與頭頂符印，讓玩家一眼分辨。 */
export function attachRangedVisual(model: Model): void {
	const hand = model.FindFirstChild("RightHand");
	if (hand?.IsA("BasePart")) {
		const staff = new Instance("Model");
		staff.Name = "Weapon";
		const shaft = new Instance("Part");
		shaft.Name = "StaffShaft";
		shaft.Size = new Vector3(0.22, 4.4, 0.22);
		shaft.Color = Color3.fromRGB(78, 48, 28);
		shaft.Material = Enum.Material.Wood;
		shaft.Anchored = false;
		shaft.CanCollide = false;
		shaft.CanQuery = false;
		shaft.CanTouch = false;
		shaft.Massless = true;
		shaft.CFrame = hand.CFrame.mul(new CFrame(0, 0.9, -0.35));
		shaft.Parent = staff;

		const orb = new Instance("Part");
		orb.Name = "TalismanOrb";
		orb.Shape = Enum.PartType.Ball;
		orb.Size = new Vector3(0.75, 0.75, 0.75);
		orb.Color = Color3.fromRGB(255, 92, 56);
		orb.Material = Enum.Material.Neon;
		orb.Anchored = false;
		orb.CanCollide = false;
		orb.CanQuery = false;
		orb.CanTouch = false;
		orb.Massless = true;
		orb.CFrame = shaft.CFrame.mul(new CFrame(0, 2.35, 0));
		orb.Parent = staff;

		const w1 = new Instance("WeldConstraint");
		w1.Part0 = hand;
		w1.Part1 = shaft;
		w1.Parent = shaft;
		const w2 = new Instance("WeldConstraint");
		w2.Part0 = shaft;
		w2.Part1 = orb;
		w2.Parent = orb;
		staff.Parent = model;
	}
	const head = model.FindFirstChild("Head");
	if (head?.IsA("BasePart")) {
		const halo = new Instance("Part");
		halo.Name = "RangedMark";
		halo.Shape = Enum.PartType.Cylinder;
		halo.Size = new Vector3(0.12, 1.35, 1.35);
		halo.Color = Color3.fromRGB(255, 115, 58);
		halo.Material = Enum.Material.Neon;
		halo.Transparency = 0.25;
		halo.Anchored = false;
		halo.CanCollide = false;
		halo.CanQuery = false;
		halo.CanTouch = false;
		halo.Massless = true;
		halo.CFrame = head.CFrame.mul(new CFrame(0, 1.15, 0)).mul(CFrame.Angles(0, 0, math.pi / 2));
		const w = new Instance("WeldConstraint");
		w.Part0 = head;
		w.Part1 = halo;
		w.Parent = halo;
		halo.Parent = model;
	}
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
	if (fullCleanup) {
		states.delete(e.model);
		phase2Hooks.delete(e.model);
	}
}

/** 敵人受傷時呼叫：檢查關主是否跌破 50% 血量進入二階段狂暴。 */
export function onEnemyDamaged(e: SkillHost): void {
	if (e.dead || e.kind !== "general") return;
	const s = states.get(e.model);
	if (!s || s.phase2) return;
	if (e.humanoid.Health <= 0 || e.humanoid.Health > e.humanoid.MaxHealth * 0.5) return;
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
	extra?: { width?: number; angleDeg?: number; lockAt?: number },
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
		serverTime: Workspace.GetServerTimeNow(),
	});
	return id;
}

function resolveCircle(e: SkillHost, origin: Vector3, radius: number, damage: number, knock: number): void {
	if (e.dead || e.humanoid.Health <= 0) return;
	broadcastImpact(e.model, origin, { kind: "slam", origin, radius });
	forEligiblePlayers(e.model, (p, hum, root) => {
		const delta = root.Position.sub(origin);
		if (math.abs(delta.Y) > 8) return;
		const planar = new Vector3(delta.X, 0, delta.Z);
		if (planar.Magnitude <= radius + 1.0) {
			const dir = planar.Magnitude > 0.05 ? planar.Unit : Vector3.zAxis;
			applySkillHit(e.model, p, hum, root, damage, dir, knock);
		}
	});
}

function resolveSector(e: SkillHost, origin: Vector3, dir: Vector3, radius: number, angleDeg: number, damage: number, knock: number): void {
	if (e.dead || e.humanoid.Health <= 0) return;
	npcSweep(e.model);
	e.anims.attack?.Play(0.06);
	broadcastImpact(e.model, origin, { kind: "shockwave", origin, dir, radius, angleDeg });
	const minCos = math.cos(math.rad(angleDeg * 0.5));
	forEligiblePlayers(e.model, (p, hum, root) => {
		const delta = root.Position.sub(origin);
		if (math.abs(delta.Y) > 7) return;
		const planar = new Vector3(delta.X, 0, delta.Z);
		const dist = planar.Magnitude;
		if (dist > radius + 1.0) return;
		if (dist > 0.25 && planar.Unit.Dot(dir) < minCos) return;
		const kDir = dist > 0.05 ? planar.Unit : dir;
		applySkillHit(e.model, p, hum, root, damage, kDir, knock);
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
	broadcastImpact(e.model, start, {
		kind: "projectile",
		origin: start,
		dir,
		endPos,
		speed: CFG.rangedBoltSpeed,
	});
	projectiles.push({
		ownerModel: e.model,
		origin: start,
		dir,
		traveled: 0,
		maxDist: wallDist,
		speed: CFG.rangedBoltSpeed,
		damage: CFG.rangedDamage,
		knock: CFG.rangedKnock,
		hit: false,
	});
}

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
			if (pr.hit) return;
			const rel = root.Position.sub(p0);
			if (math.abs(rel.Y) > 4.5) return;
			const proj = math.clamp(rel.Dot(pr.dir), 0, segLen);
			const closest = p0.add(pr.dir.mul(proj));
			const dx = root.Position.X - closest.X;
			const dz = root.Position.Z - closest.Z;
			if (dx * dx + dz * dz <= CFG.rangedBoltRadius * CFG.rangedBoltRadius) {
				if (applySkillHit(pr.ownerModel, p, hum, root, pr.damage, pr.dir, pr.knock)) {
					pr.hit = true;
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
		broadcastImpact(e.model, e.root.Position, { kind: "chargeEnd", origin: e.root.Position, dir: a.dir });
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
			if (applySkillHit(e.model, p, hum, root, a.damage, a.dir, a.knock)) {
				a.hitPlayers.add(p);
			}
		}
	});

	if (a.chargeTraveled >= a.chargeMax - 0.1) {
		broadcastImpact(e.model, e.root.Position, { kind: "chargeEnd", origin: e.root.Position, dir: a.dir });
		finishActive(e, s, now);
	}
}

/** 每幀由 enemies.ts 呼叫一次。回傳 true 表示目前由技能模組接管移動／動作，跳過普攻與近戰追擊。 */
export function stepEnemySkill(e: SkillHost, now: number, dt: number): boolean {
	const s = states.get(e.model);
	if (!s) return false;
	if (e.kind === "general" && !s.phase2 && e.humanoid.Health <= e.humanoid.MaxHealth * 0.5) {
		onEnemyDamaged(e);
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
	return s?.active !== undefined;
}
