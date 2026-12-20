// Remotes of the field combat. Client -> server: Attack(aimDir), Ultimate(aimDir). Server -> clients: Fx(userId, kind, weapon, origin, aimDir)
// so other players see the swing; the sender already played it locally. Plain server validation (no Server Authority).
import type { LordWeapon } from "shared/net";
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const RunService = game.GetService("RunService");

export const FIELD_NET_FOLDER = "FieldNet";
export type FieldFxKind = "attack" | "ultimate";

export interface FieldRemotes {
	Hit: RemoteEvent; // server -> attacker (target, actual damage, impact position, arm id at launch, weapon, combo (0 for ultimate), lethal)
	Attack: RemoteEvent; // client -> server: (aimDir: Vector3)
	Ultimate: RemoteEvent; // client -> server: aim. Server -> client: city arrival, clear cooldown. // client -> server: (aimDir: Vector3)
	Fx: RemoteEvent; // server -> client: (userId: number, kind: FieldFxKind, weapon: LordWeapon, origin: Vector3, aimDir: Vector3)
	Weapon: RemoteEvent; // server -> client: (weapon: LordWeapon, id: string) the weapon the server will use for this player
}

const NAMES = ["Hit", "Attack", "Ultimate", "Fx", "Weapon"] as const;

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
				const r = new Instance("RemoteEvent");
				r.Name = name;
				r.Parent = folder;
			}
		}
		return {
			Hit: folder.FindFirstChild("Hit") as RemoteEvent,
			Attack: folder.FindFirstChild("Attack") as RemoteEvent,
			Ultimate: folder.FindFirstChild("Ultimate") as RemoteEvent,
			Fx: folder.FindFirstChild("Fx") as RemoteEvent,
			Weapon: folder.FindFirstChild("Weapon") as RemoteEvent,
		};
	}
	const folder = ReplicatedStorage.WaitForChild(FIELD_NET_FOLDER) as Folder;
	return {
		Hit: folder.WaitForChild("Hit") as RemoteEvent,
		Attack: folder.WaitForChild("Attack") as RemoteEvent,
		Ultimate: folder.WaitForChild("Ultimate") as RemoteEvent,
		Fx: folder.WaitForChild("Fx") as RemoteEvent,
		Weapon: folder.WaitForChild("Weapon") as RemoteEvent,
	};
}

export type { LordWeapon };
