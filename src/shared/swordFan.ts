// 劍氣縱橫。五道共用同一個前緣，交會處每個敵人只結算一次。
import { SWORD_COOLDOWN } from "./swordCombo";
import { ULTIMATES, MELEE_HEIGHT } from "./fieldCombat";

export const SWORD_FAN = { cooldown: 8, damage: ULTIMATES.sword.damage, range: 19, flight: 0.64, lanes: [-30, -15, 0, 15, 30] };

export function fanDistance(age: number) {
	const t = math.clamp(age / SWORD_FAN.flight, 0, 1);
	return 1 + (SWORD_FAN.range - 1) * t * (1.4 - 0.4 * t);
}

export function crossedByFan(origin: CFrame, point: Vector3, from: number, to: number) {
	const p = origin.PointToObjectSpace(point);
	if (math.abs(p.Y) > MELEE_HEIGHT || p.Z >= 0) return false;
	for (const angle of SWORD_FAN.lanes) {
		const q = CFrame.Angles(0, math.rad(angle), 0).PointToObjectSpace(p);
		if (math.abs(q.X) <= 2 && -q.Z >= from && -q.Z <= to) return true;
	}
	return false;
}

// Yaw sets the path, roll sets the blade plane. All three share the initial aim.
const single = [{ cut: 1, yaw: 0, roll: 90, width: 5 }];
const triple = [
	{ ...single[0], yaw: 15 },
	{ ...single[0], cut: 2, yaw: -15 },
	{ cut: 5, yaw: 0, roll: -20, width: 2 },
];

export function chargedCuts(full: boolean) {
	return full ? triple : single;
}

export function swordLock(full: boolean) {
	return chargedCuts(full).size() * SWORD_COOLDOWN;
}

export function swordDirection(aim: Vector3, yaw: number) {
	return CFrame.Angles(0, math.rad(yaw), 0).VectorToWorldSpace(aim);
}
