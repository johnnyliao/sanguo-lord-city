import { chargedCuts, swordDirection, swordLock } from "shared/swordFan";
import { SWORD_COOLDOWN, SWORD_CONTACT_TIME } from "shared/swordCombo";
import { showSwordWave } from "./swordFan";
import { sweep } from "shared/strikeTrail";
import { thunderStrike } from "./spearLook";
import { combatClock, holdFlow } from "./fieldImpact";
import { startStorm, stormPreload } from "./thousandSlashesFx";
import { BEAM_TEXTURES, beamPreload, startBeam } from "./chargedBeamFx";
import { BEAM_LOCK } from "shared/chargedBeam";
import { STORM_STROKES } from "./stormStrokes";
import { STORM_CUTS, STORM_TIME } from "shared/thousandSlashes";
import { castLances } from "./fieldUltimate";
import { lancePreload } from "./thunderLancesFx";
import { STUDS_PER_PX, type LordWeapon, type SimEventLite, type SnapZone } from "shared/net";
import { ATTACKS, FAN_CONTACT, fanRelease, FAN_OFFSET, SPEAR_CONTACT, flatDir } from "shared/fieldCombat";
import { CHARGE_POSE, CHARGE_SEVEN, SPEAR_MOVES } from "shared/spearCombo";
import type { FieldFxKind } from "shared/fieldNet";
import * as fx from "./fx";
import { armById } from "shared/armory";
import { createQiBall, qiMuzzle } from "./galeQi";
import { createFanProjectile } from "./fanProjectile";
import { armSwing, barrageSoundPreload, beamSoundPreload, lanceSoundPreload, spearLead, playUltimateScore } from "./armoryFx";
import { createLordAttackFx } from "./lordAttackFx";
import { advanceCombo, resetCombo } from "./comboStrokes";
import { LordFx } from "./lordFx";
import { createWeaponSwing, equipFieldWeapon } from "./fieldWeapon";
import type { MatchCtx } from "./fxUtil";
import { heldTier } from "./ultimateTier";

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
	play(userId: number, kind: FieldFxKind, weapon: LordWeapon, origin: Vector3, aim: Vector3, stroke?: number): void;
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
	// Whatever weapon is in the hand: the textures of 一瞬千斬 take seconds to load.
	stormPreload(BEAM_TEXTURES);
	lancePreload(); lanceSoundPreload();
	beamPreload(); beamSoundPreload();
	const fliers: Flier[] = [];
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
	const attackFx = new Map<Model, { serial: number; kind: LordWeapon; held: Instance | undefined; play: (cut: number, lance?: boolean, direction?: Vector3) => void; barrage?: (index: number) => void; channel?: () => () => void }>();
	let preloaded = false;
	const attackOf = (model: Model, weapon: LordWeapon) => {
		const old = attackFx.get(model);
		if (old && old.kind === weapon && old.held && old.held === model.FindFirstChild("Weapon")) return old;
		// Trial swings have an explicit white-tier model before the server confirms a class.
		if (!model.FindFirstChild("Weapon") || armById(model.GetAttribute("FieldWeapon"))?.kind !== weapon) {
			equipFieldWeapon(model, weapon);
		}
		const clock = model === Players.LocalPlayer.Character ? combatClock : undefined;
		const strokes = createLordAttackFx(model, weapon, clock);
		const held = model.FindFirstChild("Weapon");
		const swing = createWeaponSwing(model, weapon, clock);
		if (weapon === "sword" && !preloaded) {
			preloaded = true;
			barrageSoundPreload();
		}
		const entry = {
			serial: 0, kind: weapon, held, barrage: swing.barrage, channel: swing.channel,
			play: (cut: number, lance?: boolean, direction?: Vector3) => {
				// The sword draws the smear of its blade and nothing else (swordSmear.ts).
				if (weapon === "sword") strokes.cancel();
				else if (weapon === "spear") {
					// The strokes are all sweeps and draw the blade's own trail; the forward lance belongs to the ultimate.
					if (lance) strokes.play(0, 0.15 - SPEAR_CONTACT);
					else strokes.cancel();
				} else strokes.play(0, fanRelease(cut) - FAN_CONTACT);
				swing.play(cut, lance, direction);
			},
		};
		attackFx.set(model, entry);
		(held ?? model).Destroying.Once(() => {
			strokes.destroy();
			swing.destroy();
			if (attackFx.get(model) === entry) attackFx.delete(model);
		});
		return entry;
	};

	// The own sword is made ready when it is put in his hand (pools, samples, the arm solves spread over the next frames),
	// so that the first cast does not stall.
	let warmed: Instance | undefined;
	RunService.Heartbeat.Connect(() => {
		const model = Players.LocalPlayer.Character;
		const held = model?.FindFirstChild("Weapon");
		if (model === undefined || held === undefined || held === warmed || !model.FindFirstChild("HumanoidRootPart")) return;
		if (armById(model.GetAttribute("FieldWeapon"))?.kind !== "sword") return;
		warmed = held;
		attackOf(model, "sword");
	});

	// 一瞬千斬: one driver per model times the strokes of the hand and the arcs of the storm around him.
	const storms = new Map<Model, () => void>();
	const startSwordStorm = (model: Model, root: BasePart, held: Instance | undefined, aim: Vector3, cutAt: ((index: number) => void) | undefined): void => {
		storms.get(model)?.();
		const player = Players.GetPlayerFromCharacter(model);
		const own = model === Players.LocalPlayer.Character;
		// No ribbon Trail during the storm: each cut draws its own arc.
		const tip = held?.FindFirstChild("StrikeTrail", true);
		if (tip?.IsA("Trail")) tip.Enabled = false;
		const storm = startStorm(root, own, heldTier(model), held?.FindFirstChild("SaltedFish") !== undefined);
		const silence = own ? playUltimateScore("sword") : undefined;
		const began = os.clock();
		let stroke = 0;
		let cut = 0;
		let conn: RBXScriptConnection | undefined = undefined;
		const stop = () => {
			conn?.Disconnect();
			if (storms.get(model) === interrupt) storms.delete(model);
		};
		const interrupt = () => {
			stop();
			storm.stop();
			silence?.();
		};
		conn = RunService.RenderStepped.Connect((dt) => {
			const hum = model.FindFirstChildOfClass("Humanoid");
			if (!model.IsDescendantOf(game) || root.Parent !== model || !hum || hum.Health <= 0
				|| model.FindFirstChild("Weapon") !== held || player?.GetAttribute("Capturing") || player?.GetAttribute("FieldStunned")) {
				interrupt();
				return;
			}
			const age = os.clock() - began;
			// A stroke begins half a frame late on average and is drawn a frame behind. The starts are tuned at 60 fps: make up
			// for the difference at other frame rates, so that the blade still lands with the hit.
			const ahead = 1.5 * (math.min(dt, 1 / 20) - 1 / 60);
			while (stroke < STORM_STROKES.size() && age + ahead >= STORM_STROKES[stroke].start) {
				cutAt?.(stroke);
				stroke++;
			}
			while (cut < STORM_CUTS.size() && age >= STORM_CUTS[cut].at) {
				storm.cut(cut, flatDir(root.CFrame.LookVector) ?? aim);
				cut++;
			}
			if (age >= STORM_TIME) stop();
		});
		storms.set(model, interrupt);
	};

	// 蓄力光炮: one driver per model holds the thrust of the fan and ends the beam on the same interrupts as the server.
	const beams = new Map<Model, () => void>();
	const startFanBeam = (model: Model, root: BasePart, held: Instance | undefined, channel: (() => () => void) | undefined): void => {
		beams.get(model)?.();
		const player = Players.GetPlayerFromCharacter(model);
		const own = model === Players.LocalPlayer.Character;
		const release = channel?.();
		const beam = startBeam(model, root, own, heldTier(model), held?.FindFirstChild("EastWindBody") !== undefined);
		const began = os.clock();
		let conn: RBXScriptConnection | undefined = undefined;
		const stop = () => {
			conn?.Disconnect();
			if (beams.get(model) === interrupt) beams.delete(model);
		};
		const interrupt = () => {
			stop();
			beam.stop();
			release?.();
		};
		conn = RunService.RenderStepped.Connect(() => {
			const hum = model.FindFirstChildOfClass("Humanoid");
			if (!model.IsDescendantOf(game) || root.Parent !== model || !hum || hum.Health <= 0
				|| model.FindFirstChild("Weapon") !== held || player?.GetAttribute("Capturing") || player?.GetAttribute("FieldStunned")) {
				interrupt();
				return;
			}
			if (os.clock() - began >= BEAM_LOCK) stop();
		});
		beams.set(model, interrupt);
	};

	return {
		play(userId, kind, weapon, origin, aim, stroke) {
			const idx = idxOf(userId);
			const model = modelOf(idx);
			if (model === undefined) return;
			const attack = attackOf(model, weapon);
			const tip = model.FindFirstChild("Weapon")?.FindFirstChild("StrikeTrail", true);
			// The basic attack's trail is gated by the spear motion itself.
			if (tip?.IsA("Trail") && kind === "ultimate" && weapon === "spear") {
				if (model.GetAttribute("FieldWeapon") === "spear_4") thunderStrike(tip, 0.6);
				sweep(tip, 0.58);
			}
			const serial = ++attack.serial;
			if (weapon === "sword" && kind === "attack" && stroke !== undefined && stroke >= CHARGE_POSE) {
				resetCombo(model);
				if (stroke === CHARGE_POSE) {
					attack.play(stroke);
					return;
				}
				const full = stroke === CHARGE_SEVEN;
				if (idx === 0) holdFlow(swordLock(full));
				const owner = Players.GetPlayerFromCharacter(model);
				const active = () => attack.serial === serial && model.FindFirstChild("Weapon") === attack.held
					&& !owner?.GetAttribute("FieldStunned") && !owner?.GetAttribute("Capturing")
					&& (model.FindFirstChildOfClass("Humanoid")?.Health ?? 0) > 0;
				chargedCuts(full).forEach(({ cut, yaw, roll }, i) => {
					const swing = () => {
						if (!active()) return;
						attack.play(cut);
						armSwing(model, false, cut);
						task.delay(SWORD_CONTACT_TIME, () => {
							const root = rootOf(model);
							if (!root || !active()) return;
							const dir = swordDirection(aim, yaw);
							showSwordWave(CFrame.lookAlong(root.Position, dir).mul(CFrame.Angles(0, 0, math.rad(roll))), full);
						});
					};
					if (i === 0) swing();
					else task.delay(i * SWORD_COOLDOWN, swing);
				});
				return;
			}
			const cut = kind === "attack" ? advanceCombo(model, weapon, stroke) : 1;
			// A spear stroke is heard as the blade arrives, not at the request.
			if (kind === "attack" && weapon === "spear" && cut === CHARGE_POSE) {
				// Drawing the spear back makes no swing; its sound belongs to spearCharge.ts.
			} else if (kind === "attack" && weapon === "spear") {
				// A stroke with several contacts (the double thrust) is heard once for each.
				for (const contact of SPEAR_MOVES[(stroke ?? 1) - 1].contacts) {
					task.delay(math.max(0, contact - spearLead(cut)), () => {
						// Thrusts of the held attack that were cut short stay silent.
						const owner = Players.GetPlayerFromCharacter(model);
						if (cut > CHARGE_POSE && (owner?.GetAttribute("FieldStunned") || owner?.GetAttribute("Capturing") || (model.FindFirstChildOfClass("Humanoid")?.Health ?? 0) <= 0)) return;
						armSwing(model, false, cut);
					});
				}
				// Quick thrusts do not stop the hand, or it would fall behind the hits; the last blow does.
				if (cut > CHARGE_POSE && idx === 0) {
					const { contacts } = SPEAR_MOVES[cut - 1];
					holdFlow(contacts[contacts.size() - 2] + 0.05);
				}
			} else armSwing(model, kind === "ultimate", cut);
			if (kind === "ultimate" && weapon === "sword") {
				const root = rootOf(model);
				if (root === undefined) return;
				if (idx === 0) holdFlow(STORM_TIME);
				resetCombo(model);
				startSwordStorm(model, root, attack.held, aim, attack.barrage);
				return;
			}
			if (kind === "ultimate" && weapon === "fan") {
				const root = rootOf(model);
				if (root === undefined) return;
				if (idx === 0) holdFlow(BEAM_LOCK);
				resetCombo(model);
				startFanBeam(model, root, attack.held, attack.channel);
				return;
			}
			if (kind === "attack") {
				attack.play(cut, false, aim);
				if (weapon === "fan") {
					const def = ATTACKS.fan;
					const arm = armById(model.GetAttribute("FieldWeapon"));
					task.delay(fanRelease(cut), () => {
						const root = rootOf(model);
						if (!root || model.FindFirstChild("Weapon") !== attack.held) return;
						const castOrigin = root.Position;
						if (attack.held?.FindFirstChild("EastWindBody")) {
							const from = castOrigin.add(aim.mul(FAN_OFFSET));
							const ball = createQiBall(game.Workspace, 0.8);
							qiMuzzle(game.Workspace, from, aim, 0.8);
							ball.step(0, from, aim);
							let distance = 0;
							const flight = RunService.RenderStepped.Connect((dt) => {
								distance += dt * def.speed;
								ball.step(dt, from.add(aim.mul(math.min(distance, def.range))), aim);
								if (distance >= def.range) {
									flight.Disconnect();
									ball.destroy();
								}
							});
							return;
						}
						if (arm?.kind === "fan") {
							createFanProjectile(arm.tier, castOrigin.add(aim.mul(FAN_OFFSET)), aim, def.speed, def.range);
							return;
						}
						fireEv("windpuffSpawn", idx, castOrigin, aim);
						launch("puff", castOrigin.add(aim.mul(FAN_OFFSET)), aim, def.speed, def.range);
					});
				}
				return;
			}
			castLances(model, attack.held, origin, aim, idx === 0);
			resetCombo(model);
			attack.play(1, weapon === "spear");
		},
	};
}
