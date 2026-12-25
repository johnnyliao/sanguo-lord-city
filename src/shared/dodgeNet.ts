import { lordCombatStats, lordLevelOf } from "./rank";
// 閃避（Dodge）：client -> server 的 Dodge（可靠 RemoteEvent，沒有參數）。伺服器驗證後在角色上放一個看不見的 ForceField（名稱 DodgeInvuln），
// 持續 DODGE_IFRAMES 秒：Humanoid:TakeDamage 會被 ForceField 擋下，所以敵人打中也不扣血；同時記 DodgeInvulnUntil（伺服器時間）給需要的地方查。
// 另外廣播 DodgeFx(userId, dir) 給其他玩家看前滾翻（純視覺，用 UnreliableRemoteEvent，塞車時掉一包沒關係）。
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const RunService = game.GetService("RunService");

export const DODGE_NET_FOLDER = "DodgeNet";
/** 冷卻（秒），客戶端與伺服器都檢查。 */
export const DODGE_COOLDOWN = 2.0;
/** 無敵幀長度（秒）。 */
export const DODGE_IFRAMES = 0.32;
/** 前滾翻速度（studs/s）與持續時間（秒）：36 × 0.32 ≈ 11.5 studs，持續時間與無敵幀一致。 */
export const DODGE_SPEED = 36;
export const DODGE_SECONDS = 0.32;
/** 角色屬性：無敵幀結束的伺服器時間（Workspace.GetServerTimeNow）。 */
export const DODGE_INVULN_ATTR = "DodgeInvulnUntil";
export const DODGE_FIELD_NAME = "DodgeInvuln";

export interface DodgeRemotes {
	Dodge: RemoteEvent; // client -> server
	DodgeFx: UnreliableRemoteEvent; // server -> other clients: (userId: number, dir: Vector3)
}

export function getDodgeRemotes(): DodgeRemotes {
	if (RunService.IsServer()) {
		let folder = ReplicatedStorage.FindFirstChild(DODGE_NET_FOLDER) as Folder | undefined;
		if (!folder) {
			folder = new Instance("Folder");
			folder.Name = DODGE_NET_FOLDER;
			folder.Parent = ReplicatedStorage;
		}
		if (!folder.FindFirstChild("Dodge")) {
			const r = new Instance("RemoteEvent");
			r.Name = "Dodge";
			r.Parent = folder;
		}
		if (!folder.FindFirstChild("DodgeFx")) {
			const r = new Instance("UnreliableRemoteEvent");
			r.Name = "DodgeFx";
			r.Parent = folder;
		}
		return {
			Dodge: folder.FindFirstChild("Dodge") as RemoteEvent,
			DodgeFx: folder.FindFirstChild("DodgeFx") as UnreliableRemoteEvent,
		};
	}
	const folder = ReplicatedStorage.WaitForChild(DODGE_NET_FOLDER) as Folder;
	return {
		Dodge: folder.WaitForChild("Dodge") as RemoteEvent,
		DodgeFx: folder.WaitForChild("DodgeFx") as UnreliableRemoteEvent,
	};
}

/** 這個角色此刻是否在閃避無敵幀內（伺服器時間）。 */
export function isDodgeInvulnerable(character: Model | undefined): boolean {
	if (!character) return false;
	const untilAt = character.GetAttribute(DODGE_INVULN_ATTR);
	return typeIs(untilAt, "number") && untilAt > game.GetService("Workspace").GetServerTimeNow();
}

/** 依主公等級套用閃避冷卻縮短（Lv.6 什長 -15%）。前後端共用。 */
export function dodgeCooldownFor(player: Player): number {
	return DODGE_COOLDOWN * lordCombatStats(lordLevelOf(player)).dodgeCooldownMult;
}
