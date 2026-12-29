// Remotes of the field combat. Client -> server: Attack(aimDir, optional spear focus), Ultimate(aimDir). Server -> clients: Fx(userId, kind, weapon, origin, aimDir, spear stroke?)
// so other players see the swing; the sender already played it locally. Fx is an UnreliableRemoteEvent: it is purely cosmetic,
// so a packet dropped during a lag spike is better than holding later packets behind it. Plain server validation (no Server Authority).
import type { LordWeapon } from "shared/net";
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const RunService = game.GetService("RunService");

export const FIELD_NET_FOLDER = "FieldNet";
export type FieldFxKind = "attack" | "ultimate";

export interface FieldRemotes {
	Hit: RemoteEvent; // server -> involved player (target, actual damage, position, arm id, weapon, combo (0 ultimate, -1 damage number only), lethal, optional NPC attacker, optional shield-absorbed amount, optional player knock velocity)
	Attack: RemoteEvent; // client -> server: (aimDir: Vector3, spearFocus?: Model)
	Ultimate: RemoteEvent; // client -> server: (aim). Server -> client: clear cooldown on city arrival or level up (new level).
	Fx: UnreliableRemoteEvent; // server -> client: (userId: number, kind: FieldFxKind, weapon: LordWeapon, origin: Vector3, aimDir: Vector3, stroke?: number for a spear attack)
	SpearCharge: RemoteEvent; // client -> server: ("start" | "cancel") or ("release", aimDir: Vector3, spearFocus?: Model, full: boolean), held spear and sword attacks
	Weapon: RemoteEvent; // server -> client: (weapon: LordWeapon, id: string) the weapon the server will use for this player
	BladeImpact: UnreliableRemoteEvent; // 命中位置、朝向、刃序、施放階級
	BuddySwing: RemoteEvent; // (model, origin?, contact?, fierce? 或 "flying") 飛斬、蓄力三斬或劍氣與揮砍，"blade" 傳施放者、方向框、刃序
}

const NAMES = ["Hit", "Attack", "Ultimate", "Fx", "Weapon", "BuddySwing", "BladeImpact", "SpearCharge"] as const;

export function getFieldRemotes(): FieldRemotes {
	if (RunService.IsServer()) {
		let folder = ReplicatedStorage.FindFirstChild(FIELD_NET_FOLDER) as Folder | undefined;
		if (!folder) {
			folder = new Instance("Folder");
			folder.Name = FIELD_NET_FOLDER;
			folder.Parent = ReplicatedStorage;
		}
		for (const name of NAMES) {
			if (!folder.FindFirstChild(name)) {
				const r = new Instance(name === "Fx" || name === "BladeImpact" ? "UnreliableRemoteEvent" : "RemoteEvent");
				r.Name = name;
				r.Parent = folder;
			}
		}
		return {
			Hit: folder.FindFirstChild("Hit") as RemoteEvent,
			Attack: folder.FindFirstChild("Attack") as RemoteEvent,
			Ultimate: folder.FindFirstChild("Ultimate") as RemoteEvent,
			Fx: folder.FindFirstChild("Fx") as UnreliableRemoteEvent,
			SpearCharge: folder.FindFirstChild("SpearCharge") as RemoteEvent,
			Weapon: folder.FindFirstChild("Weapon") as RemoteEvent,
			BladeImpact: folder.FindFirstChild("BladeImpact") as UnreliableRemoteEvent,
			BuddySwing: folder.FindFirstChild("BuddySwing") as RemoteEvent,
		};
	}
	const folder = ReplicatedStorage.WaitForChild(FIELD_NET_FOLDER) as Folder;
	return {
		Hit: folder.WaitForChild("Hit") as RemoteEvent,
		Attack: folder.WaitForChild("Attack") as RemoteEvent,
		Ultimate: folder.WaitForChild("Ultimate") as RemoteEvent,
		Fx: folder.WaitForChild("Fx") as UnreliableRemoteEvent,
		SpearCharge: folder.WaitForChild("SpearCharge") as RemoteEvent,
		Weapon: folder.WaitForChild("Weapon") as RemoteEvent,
		BladeImpact: folder.WaitForChild("BladeImpact") as UnreliableRemoteEvent,
		BuddySwing: folder.WaitForChild("BuddySwing") as RemoteEvent,
	};
}

export type { LordWeapon };
