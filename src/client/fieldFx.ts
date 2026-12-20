// Field combat visuals: reuses the lord's existing effects. Basic attack = lordAttackFx strokes (+ the spear / fan body pose when the
// rig supports it); ultimates = LordFx (旋風斬 / 龍騰 / 羽風陣), driven by synthetic events and zones instead of a match sim.
import { LORD_DRAGON_WINDUP_TICKS, LORD_WHIRL_TICKS, LORD_FAN_SPAWN_TICK } from "shared/combat/constants";
import { STUDS_PER_PX, TICK_RATE, type LordWeapon, type SimEventLite, type SnapZone } from "shared/net";
import { ULTIMATES, ATTACKS } from "shared/fieldCombat";
import type { FieldFxKind } from "shared/fieldNet";
import * as fx from "./fx";
import { armById } from "shared/armory";
import { createFanProjectile } from "./fanProjectile";
import { armSwing } from "./armoryFx";
import { createLordAttackFx } from "./lordAttackFx";
import { createLordBodyPose } from "./lordBodyPose";
import { LordFx } from "./lordFx";
import { createWeaponSwing, equipFieldWeapon } from "./fieldWeapon";
import type { MatchCtx } from "./fxUtil";

const Players = game.GetService("Players");
const Workspace = game.GetService("Workspace");
const RunService = game.GetService("RunService");

/** Flight of a visual-only spear / wind puff. */
interface Flier {
	zone: SnapZone;
	speed: number; // studs/s
	left: number; // studs still to fly
}

function characterOf(userId: number): Model | undefined {
	return Players.GetPlayerByUserId(userId)?.Character;
}

function rootOf(model: Model | undefined): BasePart | undefined {
	const r = model?.FindFirstChild("HumanoidRootPart");
	return r !== undefined && r.IsA("BasePart") ? r : undefined;
}

export interface FieldFx {
	/** Plays a swing / ultimate of `userId`'s character (origin and aim come from the server for other players). */
	play(userId: number, kind: FieldFxKind, weapon: LordWeapon, origin: Vector3, aim: Vector3): void;
}

let shared: FieldFx | undefined;

/** The one FieldFx of this client (combat input and tutorial share it). */
export function getFieldFx(): FieldFx {
	if (shared === undefined) shared = createFieldFx();
	return shared;
}

export function createFieldFx(): FieldFx {
	const folder = new Instance("Folder");
	folder.Name = "FieldFx";
	folder.Parent = Workspace;
	fx.setRoot(folder);

	// idx 0 = the local player; every other userId gets the next idx the first time it plays an effect.
	const ids: number[] = [Players.LocalPlayer.UserId];
	const idxOf = (userId: number): number => {
		let i = ids.indexOf(userId);
		if (i < 0) {
			ids.push(userId);
			i = ids.size() - 1;
		}
		return i;
	};
	const modelOf = (idx: number): Model | undefined => characterOf(ids[idx]);
	const footOf = (idx: number): Vector3 => {
		const m = modelOf(idx);
		const r = rootOf(m);
		if (r === undefined) return Vector3.zero;
		const hip = m?.FindFirstChildOfClass("Humanoid")?.HipHeight ?? 2;
		return r.Position.sub(new Vector3(0, hip + r.Size.Y / 2, 0));
	};
	const facingOf = (idx: number): Vector3 => {
		const r = rootOf(modelOf(idx));
		if (r === undefined) return new Vector3(0, 0, -1);
		const l = r.CFrame.LookVector;
		const f = new Vector3(l.X, 0, l.Z);
		return f.Magnitude > 0.01 ? f.Unit : new Vector3(0, 0, -1);
	};
	const ctx: MatchCtx = {
		foot: footOf,
		facing: facingOf,
		chest: (i) => footOf(i).add(new Vector3(0, 3.2, 0)),
		model: modelOf,
		hand: (i) => {
			const h = modelOf(i)?.FindFirstChild("RightHand");
			return h !== undefined && h.IsA("BasePart") ? h.Position : footOf(i).add(new Vector3(0, 3, 0));
		},
		charOf: () => "lord_field",
		specialOf: () => "",
		teamOf: () => 0,
		actOf: () => "",
		stunned: () => false,
		footOffset: () => 0,
		trails: () => {},
		focusX: () => Workspace.CurrentCamera?.Focus.Position.X ?? 0,
		focusZ: () => Workspace.CurrentCamera?.Focus.Position.Z ?? 0,
		humanIdx: () => 0,
		count: () => ids.size(),
	};
	const lordFx = new LordFx(ctx);
	const fliers: Flier[] = [];
	// A running whirl is kept alive by a "whirl" zone each frame (LordFx ends a whirl whose zone is gone): idx -> end time (os.clock).
	const whirlUntil = new Map<number, number>();

	RunService.RenderStepped.Connect((dt) => {
		for (let i = fliers.size() - 1; i >= 0; i--) {
			const f = fliers[i];
			const step = math.min(f.speed * dt, f.left);
			const z = f.zone;
			z.x += ((z.dx ?? 0) * step) / STUDS_PER_PX;
			z.y += ((z.dy ?? 0) * step) / STUDS_PER_PX;
			f.left -= step;
			if (f.left <= 0) fliers.remove(i);
		}
		const zones: SnapZone[] = [];
		for (const f of fliers) zones.push(f.zone);
		const now = os.clock();
		for (const [idx, endAt] of whirlUntil) {
			if (now >= endAt) whirlUntil.delete(idx);
			else zones.push({ k: "whirl", x: 0, y: 0, r: 0, team: 0, dir: 0, idx });
		}
		lordFx.frame(dt, zones);
	});

	const sim = (v: Vector3): [number, number] => [v.X / STUDS_PER_PX, v.Z / STUDS_PER_PX];
	const fireEv = (evType: string, idx: number, origin: Vector3, aim: Vector3, extra?: Record<string, unknown>): void => {
		const [x, y] = sim(origin);
		const e: SimEventLite = { type: evType, playerIdx: idx, x, y, dirX: aim.X, dirY: aim.Z };
		if (extra !== undefined) for (const [k, v] of pairs(extra)) e[k as string] = v;
		lordFx.handle(e);
	};
	const launch = (k: "spear" | "puff", origin: Vector3, aim: Vector3, speed: number, range: number): void => {
		const [x, y] = sim(origin);
		fliers.push({ zone: { k, x, y, r: 0, team: 0, dir: 0, dx: aim.X, dy: aim.Z }, speed, left: range });
	};

	// Basic attack effects, one per character model and weapon.
	const attackFx = new Map<Model, { kind: LordWeapon; held: Instance | undefined; play: () => void }>();
	const attackOf = (model: Model, weapon: LordWeapon) => {
		const old = attackFx.get(model);
		if (old && old.kind === weapon && old.held && old.held === model.FindFirstChild("Weapon")) return old;
		equipFieldWeapon(model, weapon);
		const strokes = createLordAttackFx(model, weapon);
		const body = createLordBodyPose(model);
		const held = model.FindFirstChild("Weapon");
		const swing = createWeaponSwing(model, weapon);
		const entry = {
			kind: weapon, held,
			play: () => {
				strokes.play();
				swing.play();
				if (weapon !== "sword" && body.canPlay(weapon)) {
					const t0 = os.clock();
					pcall(() => body.play(weapon, () => os.clock() - t0));
				}
			},
		};
		attackFx.set(model, entry);
		(held ?? model).Destroying.Once(() => {
			strokes.destroy();
			body.destroy();
			if (attackFx.get(model) === entry) attackFx.delete(model);
		});
		return entry;
	};

	return {
		play(userId, kind, weapon, origin, aim) {
			const idx = idxOf(userId);
			const model = modelOf(idx);
			if (model === undefined) return;
			armSwing(model, kind === "ultimate");
			if (kind === "attack") {
				attackOf(model, weapon).play();
				if (weapon === "fan") {
					const def = ATTACKS.fan;
					const arm = armById(model.GetAttribute("FieldWeapon"));
					task.delay(LORD_FAN_SPAWN_TICK / TICK_RATE, () => {
						if (arm?.kind === "fan") {
							createFanProjectile(arm.tier, origin.add(aim.mul(1.5)), aim, def.speed, def.range);
							return;
						}
						fireEv("windpuffSpawn", idx, origin, aim);
						launch("puff", origin.add(new Vector3(0, 0, 0)).add(aim.mul(1.5)), aim, def.speed, def.range);
					});
				}
				return;
			}
			if (weapon === "sword") {
				fireEv("whirlStart", idx, origin, aim);
				whirlUntil.set(idx, os.clock() + math.min(LORD_WHIRL_TICKS / TICK_RATE, 2));
			} else if (weapon === "spear") {
				fireEv("dragonCharge", idx, origin, aim);
				task.delay(LORD_DRAGON_WINDUP_TICKS / TICK_RATE, () => {
					const o = footOf(idx);
					fireEv("dragonFire", idx, o, aim);
					launch("spear", o, aim, 192, ULTIMATES.spear.length);
				});
			} else {
				fireEv("featherStart", idx, origin, aim, { angleDeg: 359, radius: ULTIMATES.fan.radius / STUDS_PER_PX });
			}
		},
	};
}
