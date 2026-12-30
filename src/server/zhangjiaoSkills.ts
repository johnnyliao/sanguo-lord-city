// 伺服器：張角的法術招式（五雷咒、飛符、妖風遁、符水）。數值全部在 shared/zhangjiaoConfig.ts。
// 傷害、預警與投射物都走 enemySkills.ts 傳進來的 MageApi，閃避無敵幀與格擋規則和其他關主完全相同；這裡只決定何時、往哪裡放。
import type { EnemyImpactKind, EnemyTelegraphKind, EnemyTelegraphStyle } from "shared/enemySkillNet";
import { fanAngles, healBroken, ZHANGJIAO } from "shared/zhangjiaoConfig";
import type { SkillHost } from "./enemySkills";

const Workspace = game.GetService("Workspace");

export interface TalismanVolley {
	hit: Set<Player>;
	dodged: Set<Player>;
}

export interface MageApi {
	telegraph: (e: SkillHost, kind: EnemyTelegraphKind, origin: Vector3, dir: Vector3, radius: number, duration: number, extra: { width?: number; style: EnemyTelegraphStyle }) => number;
	cancelTelegraph: (id: number) => void;
	blast: (e: SkillHost, origin: Vector3, radius: number, damage: number, knock: number, kind: EnemyImpactKind) => void;
	talisman: (e: SkillHost, dir: Vector3, maxDist: number, volley: TalismanVolley) => void;
	impact: (e: SkillHost, origin: Vector3, kind: EnemyImpactKind, extra?: { endPos?: Vector3; duration?: number }) => void;
	/** 這個敵人打得到的活著玩家（根部件）。 */
	targets: (e: SkillHost) => BasePart[];
	stop: (e: SkillHost) => void;
	face: (e: SkillHost, dir: Vector3) => void;
	turn: (e: SkillHost, point: Vector3, dt: number) => void;
	rayParams: () => RaycastParams;
}

/** 已經預警、時間到就爆的圈（落雷與爆符）。施法結束後仍會繼續結算。 */
interface Strike {
	telegraphId: number;
	origin: Vector3;
	at: number;
	radius: number;
	damage: number;
	knock: number;
	kind: EnemyImpactKind;
}

type Cast =
	| { kind: "thunder"; left: number; nextAt: number; index: number }
	| { kind: "talisman"; volleysLeft: number; fireAt: number; shifted: boolean; dir: Vector3; lanes: { id: number; dir: Vector3; dist: number }[] }
	| { kind: "blink"; at: number; to: Vector3 }
	| { kind: "heal"; endAt: number; startHp: number }
	| { kind: "stagger"; endAt: number };

interface MageState {
	cast?: Cast;
	strikes: Strike[];
	nextCastAt: number;
	nextBlinkAt: number;
	nextHealAt: number;
	healsUsed: number;
	rotation: number;
}

const mages = new Map<Model, MageState>();

/** 第一次輪到這個關主行動時建立狀態；已經有就不動。 */
export function initMage(e: SkillHost, firstCastAt: number): void {
	if (mages.has(e.model)) return;
	mages.set(e.model, { strikes: [], nextCastAt: firstCastAt, nextBlinkAt: 0, nextHealAt: 0, healsUsed: 0, rotation: 0 });
}

function flat(v: Vector3): Vector3 {
	return new Vector3(v.X, 0, v.Z);
}

/** 停掉正在施放的招式與所有還沒爆的圈（死亡、變身、撤退）。remove：連狀態一起刪除。 */
export function cancelMage(e: SkillHost, api: MageApi, remove: boolean): void {
	const m = mages.get(e.model);
	if (!m) return;
	const cast = m.cast;
	if (cast?.kind === "talisman") for (const lane of cast.lanes) api.cancelTelegraph(lane.id);
	if (cast?.kind === "heal") api.impact(e, e.root.Position, "healBreak");
	for (const s of m.strikes) api.cancelTelegraph(s.telegraphId);
	m.cast = undefined;
	m.strikes = [];
	// 變身演出 2.2 秒，結束後再留一口氣才出第一招。
	m.nextCastAt = os.clock() + 3.4;
	e.humanoid.AutoRotate = true;
	if (remove) mages.delete(e.model);
}

/** 施法中或還有圈沒爆時不會被擊退；符水與破綻期間也站著不動，靠掉血量中斷。 */
export function mageBusy(model: Model): boolean {
	const m = mages.get(model);
	return m !== undefined && (m.cast !== undefined || m.strikes.size() > 0);
}

function finishCast(e: SkillHost, m: MageState, now: number, phase2: boolean): void {
	m.cast = undefined;
	e.humanoid.AutoRotate = true;
	m.nextCastAt = now + ZHANGJIAO.cooldown * (phase2 ? ZHANGJIAO.phase2CdMult : 1);
}

function addStrike(e: SkillHost, m: MageState, api: MageApi, origin: Vector3, now: number, windup: number, style: EnemyTelegraphStyle, radius: number, damage: number, knock: number, kind: EnemyImpactKind): void {
	const telegraphId = api.telegraph(e, "circle", origin, Vector3.zAxis, radius, windup, { style });
	m.strikes.push({ telegraphId, origin, at: now + windup, radius, damage, knock, kind });
}

function stepStrikes(e: SkillHost, m: MageState, api: MageApi, now: number): void {
	for (let i = m.strikes.size() - 1; i >= 0; i--) {
		const s = m.strikes[i];
		if (now < s.at) continue;
		m.strikes.remove(i);
		api.blast(e, s.origin, s.radius, s.damage, s.knock, s.kind);
	}
}

/** 飛符每張各畫一條窄紅線，玩家看得到線與線之間的空隙。 */
function aimVolley(e: SkillHost, api: MageApi, dir: Vector3, shifted: boolean, windup: number): { id: number; dir: Vector3; dist: number }[] {
	const T = ZHANGJIAO.talisman;
	const params = api.rayParams();
	const lanes: { id: number; dir: Vector3; dist: number }[] = [];
	for (const deg of fanAngles(T.count, T.stepDeg, shifted)) {
		const d = CFrame.fromAxisAngle(Vector3.yAxis, math.rad(deg)).VectorToWorldSpace(dir);
		const wall = Workspace.Raycast(e.root.Position, d.mul(T.range), params);
		const dist = wall ? math.max(1, wall.Distance) : T.range;
		lanes.push({ id: api.telegraph(e, "lane", e.root.Position, d, dist, windup, { width: T.laneWidth, style: "talisman" }), dir: d, dist });
	}
	return lanes;
}

/** 妖風遁落點：以場地中心為準找地面平、中間沒有牆、離所有玩家最遠的位置；找不到就不遁走。 */
function blinkSpot(e: SkillHost, api: MageApi): Vector3 | undefined {
	const B = ZHANGJIAO.blink;
	const here = e.root.Position;
	const centre = e.home ?? here;
	const from = new Vector3(centre.X, here.Y, centre.Z);
	const params = api.rayParams();
	const lift = e.humanoid.HipHeight + e.root.Size.Y * 0.5;
	const players = api.targets(e);
	const start = math.random() * math.pi * 2;
	let best: Vector3 | undefined;
	let bestGap = -1;
	for (let i = 0; i < 12; i++) {
		const angle = start + (i / 12) * math.pi * 2;
		const d = new Vector3(math.cos(angle), 0, math.sin(angle));
		const r = B.ringMin + math.random() * (B.ringMax - B.ringMin);
		// 多探 3 格，避免貼牆或卡進柱子。
		if (Workspace.Raycast(from, d.mul(r + 3), params)) continue;
		const at = from.add(d.mul(r));
		if (flat(at.sub(here)).Magnitude < B.minMove) continue;
		const ground = Workspace.Raycast(at.add(new Vector3(0, 4, 0)), new Vector3(0, -(lift + 10), 0), params);
		if (!ground || math.abs(ground.Position.Y + lift - here.Y) > 3) continue;
		let gap = math.huge;
		for (const p of players) gap = math.min(gap, flat(p.Position.sub(at)).Magnitude);
		if (gap > bestGap) {
			bestGap = gap;
			best = new Vector3(at.X, ground.Position.Y + lift, at.Z);
		}
	}
	return best;
}

function stepCast(e: SkillHost, m: MageState, cast: Cast, api: MageApi, phase2: boolean, now: number, dt: number): void {
	if (cast.kind === "thunder") {
		if (e.target?.Parent) api.turn(e, e.target.Position, dt);
		if (now < cast.nextAt) return;
		const T = ZHANGJIAO.thunder;
		// 多人時輪流點名，不會只追一個人。
		const players = api.targets(e);
		if (players.size() > 0) {
			const target = players[cast.index % players.size()];
			addStrike(e, m, api, target.Position, now, T.windup, "thunder", T.radius, T.damage, T.knock, "thunder");
		}
		cast.index++;
		cast.left--;
		cast.nextAt = now + (phase2 ? T.phase2Interval : T.interval);
		if (cast.left <= 0) finishCast(e, m, now, phase2);
		return;
	}
	if (cast.kind === "talisman") {
		if (now < cast.fireAt) return;
		const volley: TalismanVolley = { hit: new Set(), dodged: new Set() };
		for (const lane of cast.lanes) api.talisman(e, lane.dir, lane.dist, volley);
		e.anims.attack?.Play(0.06);
		cast.lanes = [];
		cast.volleysLeft--;
		if (cast.volleysLeft <= 0) return finishCast(e, m, now, phase2);
		const windup = ZHANGJIAO.talisman.volleyWindup;
		cast.shifted = !cast.shifted;
		cast.lanes = aimVolley(e, api, cast.dir, cast.shifted, windup);
		cast.fireAt = now + windup;
		return;
	}
	if (cast.kind === "blink") {
		if (now < cast.at) return;
		const B = ZHANGJIAO.blink;
		const from = e.root.Position;
		api.impact(e, from, "smoke", { endPos: cast.to });
		e.root.AssemblyLinearVelocity = Vector3.zero;
		e.root.CFrame = e.root.CFrame.Rotation.add(cast.to);
		if (e.target?.Parent) api.face(e, e.target.Position.sub(cast.to));
		addStrike(e, m, api, from, now, B.sealWindup, "seal", B.sealRadius, B.sealDamage, B.sealKnock, "sealBlast");
		m.nextBlinkAt = now + B.cooldown;
		finishCast(e, m, now, phase2);
		return;
	}
	if (cast.kind === "heal") {
		const H = ZHANGJIAO.heal;
		const hum = e.humanoid;
		if (healBroken(cast.startHp, hum.Health, hum.MaxHealth)) {
			api.impact(e, e.root.Position, "healBreak");
			m.cast = { kind: "stagger", endAt: now + H.staggerSeconds };
			return;
		}
		if (now < cast.endAt) return;
		hum.Health = math.min(hum.MaxHealth, hum.Health + hum.MaxHealth * H.healRatio);
		api.impact(e, e.root.Position, "healDone");
		finishCast(e, m, now, phase2);
		return;
	}
	if (now >= cast.endAt) finishCast(e, m, now, phase2);
}

function startCast(e: SkillHost, m: MageState, api: MageApi, dir: Vector3, phase2: boolean, now: number): void {
	const H = ZHANGJIAO.heal;
	api.stop(e);
	api.face(e, dir);
	if (m.healsUsed < H.maxUses && now >= m.nextHealAt && e.humanoid.Health <= e.humanoid.MaxHealth * H.hpBelow) {
		m.healsUsed++;
		m.nextHealAt = now + H.cooldown;
		m.cast = { kind: "heal", endAt: now + H.duration, startHp: e.humanoid.Health };
		api.impact(e, e.root.Position, "healStart", { duration: H.duration });
		return;
	}
	e.anims.attack?.Play(0.1);
	const thunder = m.rotation % 2 === 0;
	m.rotation++;
	if (thunder) {
		m.cast = { kind: "thunder", left: phase2 ? ZHANGJIAO.thunder.phase2Count : ZHANGJIAO.thunder.count, nextAt: now, index: 0 };
		return;
	}
	const T = ZHANGJIAO.talisman;
	m.cast = {
		kind: "talisman", volleysLeft: phase2 ? T.phase2Volleys : T.volleys, fireAt: now + T.windup, shifted: false, dir,
		lanes: aimVolley(e, api, dir, false, T.windup),
	};
}

/** 每幀呼叫。回傳 true：由這裡控制移動與動作；false：交還一般追擊（太遠要走近，或沒有目標要走回原位）。 */
export function stepMage(e: SkillHost, api: MageApi, phase2: boolean, now: number, dt: number): boolean {
	const m = mages.get(e.model);
	if (!m) return false;
	stepStrikes(e, m, api, now);
	if (m.cast) {
		stepCast(e, m, m.cast, api, phase2, now, dt);
		return true;
	}
	const t = e.target;
	if (!t || !t.Parent) {
		e.humanoid.AutoRotate = true;
		return false;
	}
	const planar = flat(t.Position.sub(e.root.Position));
	const dist = planar.Magnitude;
	const dir = dist > 0.05 ? planar.Unit : flat(e.root.CFrame.LookVector).Unit;
	if (dist <= ZHANGJIAO.blink.triggerRange && now >= m.nextBlinkAt) {
		const to = blinkSpot(e, api);
		if (to) {
			api.stop(e);
			m.cast = { kind: "blink", at: now + ZHANGJIAO.blink.windup, to };
			return true;
		}
		// 四周都不能落腳：過一秒再找，不要每幀打 24 條射線。
		m.nextBlinkAt = now + 1;
	}
	if (now >= m.nextCastAt && dist <= ZHANGJIAO.castRange) {
		startCast(e, m, api, dir, phase2, now);
		return true;
	}
	if (dist > ZHANGJIAO.holdRange) {
		e.humanoid.AutoRotate = true;
		return false;
	}
	api.stop(e);
	api.turn(e, t.Position, dt);
	return true;
}
