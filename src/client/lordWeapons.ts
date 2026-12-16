// Match-side weapon handling: procedural orientation for long / heavy weapons (via the shared weaponPose controller) and
// weapon trails that are switched on during attacks. Swords and fans keep their hand weld.
import { colorOf } from "./charColor";
import * as fx from "./fx";
import { TICK_RATE, type LordWeapon } from "shared/net";
import { LORD_PUNCH_TICKS, lordPunchAge, playLordPunch, type AvatarView } from "./avatars";
import type { GearSwing } from "./gearSwing";
import { createLordAttackFx } from "./lordAttackFx";
import { createLordBodyPose } from "./lordBodyPose";
import { initWeaponPose, startWeaponAttack } from "./weaponPose";
import { weaponPoseIdFor } from "./weapons";

const RunService = game.GetService("RunService");

/** Takes over the weapon pose of a match avatar and builds one trail per weapon part. lordWeapon picks the pose of a lord's weapon. */
export function initMatchWeapon(model: Model, charId: string, root: BasePart, lordWeapon?: LordWeapon): Trail[] {
	initWeaponPose(model, weaponPoseIdFor(charId, lordWeapon), root);
	const trails: Trail[] = [];
	const weapon = model.FindFirstChild("Weapon");
	if (weapon === undefined) return trails;
	const color = colorOf(charId);
	for (const d of weapon.GetDescendants()) {
		if (!d.IsA("Attachment") || (d.Name !== "RightGrip" && d.Name !== "LeftGrip")) continue;
		const part = d.Parent;
		if (part === undefined || !part.IsA("BasePart")) continue;
		const s = part.Size;
		// The longest axis of the weapon part is its blade / shaft; the tip is the end farther from the grip.
		let axis = new Vector3(0, 1, 0);
		let half = s.Y / 2;
		let gripComp = d.Position.Y;
		if (s.X >= s.Y && s.X >= s.Z) {
			axis = new Vector3(1, 0, 0);
			half = s.X / 2;
			gripComp = d.Position.X;
		} else if (s.Z >= s.Y && s.Z >= s.X) {
			axis = new Vector3(0, 0, 1);
			half = s.Z / 2;
			gripComp = d.Position.Z;
		}
		const tipSign = gripComp > 0 ? -1 : 1;
		const t = fx.makeTrail(part, axis.mul(tipSign * half * 0.7), axis.mul(tipSign * half), color);
		t.Lifetime = 0.18;
		t.WidthScale = new NumberSequence(1, 0);
		t.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.35), new NumberSequenceKeypoint(1, 1)]);
		trails.push(t);
	}
	return trails;
}

export function setMatchTrails(trails: Trail[], on: boolean): void {
	for (const t of trails) t.Enabled = on;
}

/** Starts the scripted weapon swing (no-op for sword / fan classes); `len` in seconds. */
export function swingMatchWeapon(model: Model, len: number, recover?: number): void {
	startWeaponAttack(model, len, recover);
}

export interface LordPunch {
	/** Returns the duration of the native trail. Gear swords control their own trails. */
	play(): number;
	cancel(): void;
	destroy(): void;
}

/** Same strike, trail window and effects in the match and in the preview. */
export function createLordPunch(v: AvatarView, swing: GearSwing | undefined): LordPunch {
	const kind = v.lordWeapon ?? "sword";
	const effects = createLordAttackFx(v.model, kind, v.previewAttackClock);
	const thrustLength = LORD_PUNCH_TICKS.spear / TICK_RATE;
	const thrustAge = () => v.curKey === "lordPunch" ? lordPunchAge(v, os.clock()) : thrustLength;
	// The spear thrust and fan sweep also move the lord's own body (same clock as the weapon). Outfit lords never reach here.
	const body = createLordBodyPose(v.model);
	// Spear: the weapon's tip trail (shrunk to a short thin line) is on only in ticks 9..11 (the animation clock, lordPunchAge), the drive. Fan: no weapon trail at all, the chest beam is the effect.
	const gateTick = kind === "spear" ? 9 : kind === "fan" ? 1000 : 0;
	const trailOff = kind === "spear" ? 11 : 0;
	let gating = false;
	let gateConn: RBXScriptConnection | undefined;
	const stopGate = (): void => {
		gateConn?.Disconnect();
		gateConn = undefined;
		gating = false;
	};
	return {
		play() {
			effects.play();
			if (swing !== undefined) {
				swing.attack();
				return 0;
			}
			playLordPunch(v, kind, kind !== "sword" && body.canPlay(kind));
			if (kind === "spear") startWeaponAttack(v.model, thrustLength, undefined, thrustAge);
			if (kind !== "sword") body.play(kind, thrustAge);
			if (gateTick > 0) {
				stopGate();
				gating = true;
				// Off before the first frame of the strike: the caller may switch trails on after play() returns, the gate then closes them at once.
				const weaponNow = v.model.FindFirstChild("Weapon");
				if (weaponNow !== undefined) {
					for (const d of weaponNow.GetDescendants()) {
						if (d.IsA("Trail")) {
							d.Clear();
							d.Enabled = false;
						}
					}
				}
				const duration = kind === "spear" ? 11 : LORD_PUNCH_TICKS.fan;
				const weapon0 = v.model.FindFirstChild("Weapon");
				if (kind === "spear" && weapon0 !== undefined) {
					// Short, thin trail: the two attachments 0.2 stud apart, 0.08 s life (the long default made a grey card).
					for (const d of weapon0.GetDescendants()) {
						if (!d.IsA("Trail") || d.Attachment0 === undefined || d.Attachment1 === undefined) continue;
						const gap = d.Attachment1.Position.sub(d.Attachment0.Position);
						if (gap.Magnitude > 0.2) d.Attachment0.Position = d.Attachment1.Position.sub(gap.Unit.mul(0.2));
						d.Lifetime = 0.04;
					}
				}
				gateConn = RunService.RenderStepped.Connect(() => {
					const weapon = v.model.FindFirstChild("Weapon");
					if (!gating || weapon === undefined) return;
					const tick = thrustAge() * TICK_RATE;
					for (const d of weapon.GetDescendants()) {
						if (!d.IsA("Trail")) continue;
						if (tick < gateTick) {
							if (d.Enabled) d.Clear();
							d.Enabled = false;
						} else if (tick < trailOff) d.Enabled = true;
						else if (d.Enabled) {
							d.Enabled = false;
						}
					}
					if (tick >= duration) stopGate();
				});
			}
			// Spear and fan switch their own trails (gate above), so the caller is told there is no native trail time.
			return kind === "sword" ? 15 / TICK_RATE : 0;
		},
		cancel() {
			stopGate();
			effects.cancel();
		},
		destroy() {
			stopGate();
			effects.destroy();
			body.destroy();
		},
	};
}
