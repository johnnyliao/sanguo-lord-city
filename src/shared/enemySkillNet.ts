// 敵人技能預警與特效網路介面：伺服器廣播地上紅區預警（circle / sector / lane / aimLine）、中斷取消、命中／狂暴特效與完美閃避回饋。
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const RunService = game.GetService("RunService");

export const ENEMY_SKILL_NET_FOLDER = "EnemySkillNet";

export type EnemyTelegraphKind = "circle" | "sector" | "lane" | "aimLine";
/** 張角法術與周瑜大招（fleet）的預警外觀；有 style 的預警不觸發長柄武器的蓄力姿勢。 */
export type EnemyTelegraphStyle = "thunder" | "talisman" | "seal" | "storm" | "fleet";
/** 張角：thunder 落雷、sealBlast 爆符、smoke 妖風遁（origin -> endPos）、healStart／healBreak／healDone 符水；storm 開頭是大招太平天雷（Start 起手、Wave 卦位落雷、End 中央大雷、Break 中止）。 */
export type MageImpactKind = "thunder" | "sealBlast" | "smoke" | "healStart" | "healBreak" | "healDone" | "stormStart" | "stormWave" | "stormEnd" | "stormBreak";
/** 周瑜大招赤壁東風：Start 起手（endPos = 原本站的地方）、Wave 火船出發、End 外圈火環、Break 中止。 */
export type FleetImpactKind = "fleetStart" | "fleetWave" | "fleetEnd" | "fleetBreak";
export type EnemyImpactKind = "slam" | "shockwave" | "chargeEnd" | "projectile" | "projectileHit" | "enrage" | "transform" | "bossLand" | MageImpactKind | FleetImpactKind;

export interface EnemyTelegraphPayload {
	id: number;
	enemyId: number;
	enemyModel: Model;
	kind: EnemyTelegraphKind;
	origin: Vector3;
	dir: Vector3;
	radius: number;
	width?: number;
	angleDeg?: number;
	duration: number;
	lockAt?: number;
	style?: EnemyTelegraphStyle;
	/** 火船要走的水道編號（shared/zhouyuConfig.ts）。 */
	lanes?: number[];
	serverTime: number;
}

export interface EnemyImpactPayload {
	kind: EnemyImpactKind;
	origin: Vector3;
	dir?: Vector3;
	endPos?: Vector3;
	speed?: number;
	radius?: number;
	angleDeg?: number;
	enemyModel?: Model;
	/** 箭矢編號：projectile 與 projectileHit 用同一個值對應。 */
	projectileId?: number;
	/** 投射物外觀；沒有就是弓箭。 */
	projectileStyle?: "talisman";
	/** 火船要走的水道編號。 */
	lanes?: number[];
	label?: string;
	/** 變身演出時長（秒）。 */
	duration?: number;
	/** 純氣勢推開速度（不扣血、不顯示傷害）。 */
	pushVelocity?: Vector3;
}

export interface PerfectDodgePayload {
	reducedSec: number;
	remainingCd: number;
	origin: Vector3;
}

export interface EnemySkillRemotes {
	Telegraph: RemoteEvent;
	Cancel: RemoteEvent;
	Impact: RemoteEvent;
	PerfectDodge: RemoteEvent;
}

export function getEnemySkillRemotes(): EnemySkillRemotes {
	if (RunService.IsServer()) {
		let folder = ReplicatedStorage.FindFirstChild(ENEMY_SKILL_NET_FOLDER) as Folder | undefined;
		if (!folder) {
			folder = new Instance("Folder");
			folder.Name = ENEMY_SKILL_NET_FOLDER;
			folder.Parent = ReplicatedStorage;
		}
		for (const name of ["Telegraph", "Cancel", "Impact", "PerfectDodge"] as const) {
			if (!folder.FindFirstChild(name)) {
				const r = new Instance("RemoteEvent");
				r.Name = name;
				r.Parent = folder;
			}
		}
		return {
			Telegraph: folder.FindFirstChild("Telegraph") as RemoteEvent,
			Cancel: folder.FindFirstChild("Cancel") as RemoteEvent,
			Impact: folder.FindFirstChild("Impact") as RemoteEvent,
			PerfectDodge: folder.FindFirstChild("PerfectDodge") as RemoteEvent,
		};
	}
	const folder = ReplicatedStorage.WaitForChild(ENEMY_SKILL_NET_FOLDER) as Folder;
	return {
		Telegraph: folder.WaitForChild("Telegraph") as RemoteEvent,
		Cancel: folder.WaitForChild("Cancel") as RemoteEvent,
		Impact: folder.WaitForChild("Impact") as RemoteEvent,
		PerfectDodge: folder.WaitForChild("PerfectDodge") as RemoteEvent,
	};
}
