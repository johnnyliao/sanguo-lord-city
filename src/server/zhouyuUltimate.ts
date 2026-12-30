// 伺服器：周瑜大招「赤壁東風」（火船三波＋外圈火環）。數值在 shared/zhouyuConfig.ts。
// 傷害與預警走 enemySkills.ts 傳進來的 FleetApi，閃避與格擋規則和其他關主相同；這裡只決定何時、往哪裡放。
import type { EnemyImpactPayload, EnemyTelegraphKind } from "shared/enemySkillNet";
import { FLEET, FLEET_RUN, laneAxis, laneOffset, pickShipLanes, shipAlong } from "shared/zhouyuConfig";
import type { SkillHost } from "./enemySkills";

const Workspace = game.GetService("Workspace");

export interface FleetApi {
	telegraph: (e: SkillHost, kind: EnemyTelegraphKind, origin: Vector3, dir: Vector3, radius: number, duration: number, lanes?: number[]) => number;
	cancelTelegraph: (id: number) => void;
	impact: (e: SkillHost, payload: EnemyImpactPayload) => void;
	/** 對 test 回傳擊退方向的玩家結算一次傷害。done：這一波已經中過或閃過的人，不再重複結算。 */
	hurt: (e: SkillHost, origin: Vector3, damage: number, knock: number, done: Set<Player>, test: (delta: Vector3) => Vector3 | undefined) => void;
	stop: (e: SkillHost) => void;
	face: (e: SkillHost, dir: Vector3) => void;
	rayParams: () => RaycastParams;
}

type Stage =
	| { kind: "rest"; until: number }
	| { kind: "aim"; until: number; telegraphId: number; lanes: number[] }
	| { kind: "run"; startedAt: number; last: number; lanes: number[]; done: Set<Player> }
	| { kind: "ring"; until: number; telegraphId: number }
	| { kind: "stagger"; until: number };

interface Fleet {
	centre: Vector3;
	dir: Vector3;
	wavesLeft: number;
	stage: Stage;
}

const fleets = new Map<Model, Fleet>();
const readyAt = new Map<Model, number>();

export function fleetBusy(model: Model): boolean {
	return fleets.has(model);
}

/** 停掉大招（死亡、撤退）。remove：連冷卻一起刪除。 */
export function cancelFleet(e: SkillHost, api: FleetApi, remove: boolean): void {
	const f = fleets.get(e.model);
	if (f) {
		if (f.stage.kind === "aim" || f.stage.kind === "ring") api.cancelTelegraph(f.stage.telegraphId);
		fleets.delete(e.model);
		api.impact(e, { kind: "fleetBreak", origin: e.root.Position });
		e.humanoid.AutoRotate = true;
	}
	if (remove) readyAt.delete(e.model);
}

export function fleetReady(model: Model, now: number): boolean {
	return now >= (readyAt.get(model) ?? 0);
}

/** 起手：周瑜回到場地中央，喚來東風。中央站不了人就原地施放。 */
export function startFleet(e: SkillHost, api: FleetApi, now: number): void {
	api.stop(e);
	const here = e.root.Position;
	const lift = e.humanoid.HipHeight + e.root.Size.Y * 0.5;
	let centre = here;
	if (e.home) {
		const ground = Workspace.Raycast(new Vector3(e.home.X, here.Y + 4, e.home.Z), new Vector3(0, -(lift + 10), 0), api.rayParams());
		if (ground && math.abs(ground.Position.Y + lift - here.Y) <= 3) centre = new Vector3(e.home.X, ground.Position.Y + lift, e.home.Z);
	}
	e.root.AssemblyLinearVelocity = Vector3.zero;
	e.root.CFrame = e.root.CFrame.Rotation.add(centre);
	const turn = (math.random(0, 3) * math.pi) / 2;
	const dir = new Vector3(math.round(math.sin(turn)), 0, math.round(math.cos(turn)));
	readyAt.set(e.model, now + FLEET.cooldown);
	fleets.set(e.model, { centre, dir, wavesLeft: FLEET.waves, stage: { kind: "rest", until: now + FLEET.channel } });
	api.face(e, dir);
	const total = FLEET.channel + FLEET.waves * (FLEET.windup + FLEET_RUN + FLEET.gap) + FLEET.ringWindup;
	api.impact(e, { kind: "fleetStart", origin: centre, endPos: here, dir, duration: total });
}

function sail(e: SkillHost, f: Fleet, run: Extract<Stage, { kind: "run" }>, api: FleetApi, now: number): void {
	const axis = laneAxis(f.dir);
	const from = run.last;
	const to = now - run.startedAt;
	run.last = to;
	api.hurt(e, f.centre, FLEET.damage, FLEET.knock, run.done, (delta) => {
		const lateral = delta.Dot(axis);
		const along = delta.Dot(f.dir);
		for (const lane of run.lanes) {
			const side = lateral - laneOffset(lane);
			if (math.abs(side) > FLEET.shipHalfWidth) continue;
			const back = shipAlong(lane, from) - FLEET.shipHalfLength;
			const front = shipAlong(lane, to) + FLEET.shipHalfLength;
			// 往前帶、往船側推開，不會被推進下一條水道太深。
			if (along >= back && along <= front) return f.dir.add(axis.mul(side >= 0 ? 0.6 : -0.6)).Unit;
		}
		return undefined;
	});
}

/** 每幀呼叫。回傳 true 表示大招還在進行；剛結束或沒有在放就回傳 false。 */
export function stepFleet(e: SkillHost, api: FleetApi, now: number): boolean {
	const f = fleets.get(e.model);
	if (!f) return false;
	const st = f.stage;
	if (st.kind === "run") {
		sail(e, f, st, api, now);
		if (now - st.startedAt < FLEET_RUN) return true;
		f.wavesLeft--;
		f.dir = laneAxis(f.dir);
		f.stage = { kind: "rest", until: now + FLEET.gap };
		return true;
	}
	if (now < st.until) return true;
	if (st.kind === "rest") {
		if (f.wavesLeft > 0) {
			const target = e.target?.Parent ? e.target.Position : f.centre;
			const lanes = pickShipLanes(target.sub(f.centre).Dot(laneAxis(f.dir)), math.random());
			api.face(e, f.dir);
			f.stage = { kind: "aim", until: now + FLEET.windup, lanes, telegraphId: api.telegraph(e, "lane", f.centre, f.dir, FLEET.reach, FLEET.windup, lanes) };
		} else {
			f.stage = { kind: "ring", until: now + FLEET.ringWindup, telegraphId: api.telegraph(e, "circle", f.centre, f.dir, FLEET.reach, FLEET.ringWindup) };
		}
		return true;
	}
	if (st.kind === "aim") {
		f.stage = { kind: "run", startedAt: now, last: 0, lanes: st.lanes, done: new Set() };
		api.impact(e, { kind: "fleetWave", origin: f.centre, dir: f.dir, lanes: st.lanes });
		return true;
	}
	if (st.kind === "ring") {
		api.impact(e, { kind: "fleetEnd", origin: f.centre, radius: FLEET.reach });
		api.hurt(e, f.centre, FLEET.ringDamage, FLEET.ringKnock, new Set(), (delta) => {
			const flat = new Vector3(delta.X, 0, delta.Z);
			// 邊線留 0.6 格寬容；往中間推，不會又被推回火裡。
			return flat.Magnitude > FLEET.ringInner + 0.6 ? flat.Unit.mul(-1) : undefined;
		});
		f.stage = { kind: "stagger", until: now + FLEET.staggerSeconds };
		return true;
	}
	fleets.delete(e.model);
	e.humanoid.AutoRotate = true;
	return false;
}
