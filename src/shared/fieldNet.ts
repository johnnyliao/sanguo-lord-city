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
	Weapon: RemoteEvent; // server -> client: (weapon: LordWeapon, id: string) the weapon the server will use for this player
	BuddySwing: RemoteEvent; // server -> all clients: (model: Model) a companion general starts its swing (shared/companionCombat.ts)
	SetSpearTestMode: RemoteEvent; // [TEST ONLY] client -> server: (mode: "main" | "pr42" | "v6") spear test mode of this player
}

const NAMES = ["Hit", "Attack", "Ultimate", "Fx", "Weapon", "BuddySwing", "SetSpearTestMode"] as const;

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
				const r = new Instance(name === "Fx" ? "UnreliableRemoteEvent" : "RemoteEvent");
				r.Name = name;
				r.Parent = folder;
			}
		}
		return {
			Hit: folder.FindFirstChild("Hit") as RemoteEvent,
			Attack: folder.FindFirstChild("Attack") as RemoteEvent,
			Ultimate: folder.FindFirstChild("Ultimate") as RemoteEvent,
			Fx: folder.FindFirstChild("Fx") as UnreliableRemoteEvent,
			Weapon: folder.FindFirstChild("Weapon") as RemoteEvent,
			BuddySwing: folder.FindFirstChild("BuddySwing") as RemoteEvent,
			SetSpearTestMode: folder.FindFirstChild("SetSpearTestMode") as RemoteEvent,
		};
	}
	const folder = ReplicatedStorage.WaitForChild(FIELD_NET_FOLDER) as Folder;
	return {
		Hit: folder.WaitForChild("Hit") as RemoteEvent,
		Attack: folder.WaitForChild("Attack") as RemoteEvent,
		Ultimate: folder.WaitForChild("Ultimate") as RemoteEvent,
		Fx: folder.WaitForChild("Fx") as UnreliableRemoteEvent,
		Weapon: folder.WaitForChild("Weapon") as RemoteEvent,
		BuddySwing: folder.WaitForChild("BuddySwing") as RemoteEvent,
		SetSpearTestMode: folder.WaitForChild("SetSpearTestMode") as RemoteEvent,
	};
}

export type { LordWeapon };
