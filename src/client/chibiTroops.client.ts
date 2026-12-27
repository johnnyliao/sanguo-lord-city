import { makeBandit } from "./banditArt";
﻿import { ENEMY_ALERT_ATTR, FIELD_ENEMY_TAG } from "shared/enemyAnimProfiles";
import { readSkillPhase } from "./enemySkillPose";
import { makeTroop, pos, rot, vec } from "./chibiTroopArt";

const world = game.GetService("Workspace");
const tags = game.GetService("CollectionService");
const active = new Map<Model, (dt: number, now: number, time: number, camera: Vector3) => boolean>();
const clamp = (t: number) => math.clamp(t, 0, 1);
function ramp(t: number, a: number, b: number) {
	const k = clamp((t - a) / (b - a));
	return k * k * (3 - 2 * k);
}

function attach(model: Model, root: BasePart, hum: Humanoid, kit: string) {
	const height = hum.HipHeight + root.Size.Y / 2;
	// 寨主原碰撞骨架比普通兵高約 67%，縮小外觀後仍以腳底對齊。
	const scale = height / 2.75 * (kit === "club" ? 0.74 : 1);
	const blade = kit === "knife" || kit === "axe", club = kit === "club", archer = kit === "archer";
	const shield = kit === "shield" || blade || club, bow = kit === "bow";
	const rig = blade || club || archer ? makeBandit(kit, scale) : makeTroop(kit, model.GetAttribute("RiverGold") === true, scale);
	const restingMouth = rig.mouth.Size;
	const f = rig.frames, moves = new Array<CFrame>();
	let hp = hum.Health, hitAt = -10, deathAt = -1, lastFade = 0, hurt = false, shouting = false;
	let phase = math.random() * 6, stride = 0, ready = 0, down = 0, elapsed = 0;
	let last = root.Position;
	let lastAttack = 0, lastSkill = 0, lastPull = 0;
	function segment(part: Part, length: number) {
		const z = math.max(0.34, length) * scale;
		if (math.abs(part.Size.Z - z) > 0.045 * scale) part.Size = vec(part.Size.X, part.Size.Y, z);
	}
	active.set(model, (dt, now, time, camera) => {
		if (!root.Parent || !model.IsDescendantOf(world) || !hum.Parent) {
			rig.folder.Destroy();
			return false;
		}
		if (hum.Health < hp) hitAt = now;
		hp = hum.Health;
		if (hp <= 0 && deathAt < 0) deathAt = now;
		const dead = deathAt >= 0, age = dead ? now - deathAt : 0;
		const distance = camera.sub(root.Position).Magnitude;
		elapsed += dt;
		if (distance > 190 && !dead) {
			rig.folder.Parent = undefined;
			return true;
		}
		if (elapsed < (distance > 85 ? 1 / 20 : 1 / 65)) return true;
		dt = math.min(elapsed, 0.1);
		elapsed = 0;
		const base = root.CFrame;
		const delta = base.VectorToObjectSpace(root.Position.sub(last));
		last = root.Position;
		const speed = math.min(19, vec(delta.X, 0, delta.Z).Magnitude / dt);
		const damp = 1 - math.exp(-dt * 16);
		down += ((hum.PlatformStand && !dead ? 1 : 0) - down) * damp;
		ready += ((model.GetAttribute(ENEMY_ALERT_ATTR) === true ? 1 : 0) - ready) * damp;
		stride += ((dead || down > 0.4 ? 0 : clamp(speed / 9)) - stride) * damp;
		phase += dt * speed * 0.98 / scale * (delta.Z > math.abs(delta.X) ? -1 : 1);
		const walk = math.sin(phase) * stride;
		const breath = math.sin(now * 3.4 + root.Position.X * 0.07);
		const fall = ramp(age, 0, 0.43);
		const flinch = (1 - ramp(now - hitAt, 0.045, 0.32)) * (1 - fall);
		const impact = model.GetAttribute("RiverImpact") as number | undefined;
		const t = impact !== undefined ? time - impact : 10;
		const skill = readSkillPhase(model);
		const u = skill ? clamp((now - skill.phaseStartedAt) / math.max(0.01, skill.phaseDur)) : 0;
		const winding = skill?.phase === "windup";
		const charge = skill?.kind === "lane";
		const slam = skill?.kind === "sector" || skill?.kind === "circle";
		const aiming = skill?.kind === "aimLine";
		const wind = winding ? ramp(u, 0, 0.68) : skill?.phase === "charging" ? 1 : skill ? 1 - ramp(u, 0, 1) : 0;
		// 蓄力、加速、接觸後停留、收回。中斷時保留短暫慣性。
		const prep = skill || dead ? 0 : ramp(t, -0.55, -0.185) * (1 - ramp(t, -0.17, 0));
		const strike = skill || dead ? 0 : ramp(t, -0.165, 0) * (1 - ramp(t, 0.038, 0.25));
		const heavy = slam ? (winding ? ramp(u, 0.79, 1) : 1 - ramp(u, 0.18, 1)) : 0;
		const rush = charge ? (winding ? ramp(u, 0.73, 1) : wind) : 0;
		lastPull = math.max(lastPull * math.exp(-dt * 24), prep, slam ? wind * (1 - heavy) : 0, charge ? wind * (1 - rush) : 0);
		lastAttack = math.max(strike, heavy, rush, lastAttack * math.exp(-dt * 19));
		lastSkill = math.max(aiming ? wind : 0, lastSkill * math.exp(-dt * 14));
		const pull = lastPull, push = lastAttack, aim = lastSkill;
		if (rig.trail) rig.trail.Enabled = !dead && (strike > 0.08 || heavy > 0.12 || rush > 0.7);
		const recoil = aiming && !winding ? 1 - ramp(u, 0, 0.44) : 0;
		const load = aiming && !winding ? math.sin(u * math.pi) : 0;
		const brace = math.max(ready, pull, push, aim) * (1 - fall);
		const slump = math.max(down, fall);
		const lie = fall * clamp(base.LookVector.Y);
		const kneel = dead ? math.sin(math.pi * fall) : 0;
		const bob = -0.105 * math.abs(walk) + breath * 0.014 - 0.105 * pull - 0.095 * push - 0.19 * kneel;
		const hip = pos(0.064 * walk, -0.582 + bob, 0.13 * pull - 0.235 * push + 0.12 * flinch);
		const lean = -9 * stride - 13 * push + 15 * flinch - 13 * kneel + 6 * recoil;
		const twist = 7 * walk - 26 * pull + (shield ? 24 : -15) * push - 9 * flinch;
		const chest = hip.mul(rot(lean, twist, 7 * flinch - 5 * heavy)).mul(pos(0, 0.75, 0));
		f[rig.waist.id] = hip.mul(rot(0, twist * 0.45));
		f[rig.body.id] = chest;
		f[rig.head.id] = chest.mul(pos(0, 1.368, -0.052)).mul(rot(-lean * 0.55 + flinch * 13 - 9 * slump, -twist * 0.84, -12 * slump));
		f[rig.tail.id] = chest.mul(pos(0, 0.56, 0.645)).mul(rot(-12 - 27 * stride - 6 * walk + 12 * slump));
		const squeeze = dead || flinch > 0.53;
		if (hurt !== squeeze) {
			hurt = squeeze;
			for (const eye of rig.eyes) eye.Size = vec(hurt ? 0.19 : 0.106, hurt ? 0.045 : 0.21, 0.049).mul(scale);
		}
		const yell = !dead && (push + pull + flinch > 0.45);
		if (shouting !== yell) {
			shouting = yell;
			rig.mouth.Size = yell ? vec(0.29, 0.176, 0.05).mul(scale) : restingMouth;
		}
		let left: CFrame, right: CFrame;
		const carry = pos(0, bob + 0.18 * flinch - 0.41 * slump, 0.16 * flinch + 0.26 * slump + 0.33 * lie)
			.mul(rot(7 * flinch, -6 * flinch, 6 * flinch - 13 * slump));
		if (archer) {
			const draw = math.max(aim, pull);
			left = carry.mul(pos(-1.24 + 0.96 * draw, -0.22 + 0.78 * draw, -0.79 - 1.02 * draw));
			right = carry.mul(pos(1.14 - 0.83 * draw, -0.38 + 0.94 * draw, -0.72 - 0.1 * draw + 0.29 * recoil));
			const grip = left.mul(rot(0, -60 * (1 - draw), 19 * (1 - draw)));
			f[rig.weapon.id] = grip;
			f[rig.arrow.id] = grip.mul(pos(0.09, 0.12, 0.94 * draw));
			for (const s of [-1, 1]) {
				const tip = grip.PointToWorldSpace(vec(0, s * 1.69, 0.52));
				const nock = grip.PointToWorldSpace(vec(0, 0, 0.52 + 0.42 * draw));
				f[s < 0 ? rig.guard.id : rig.tail.id] = CFrame.lookAt(tip.Lerp(nock, 0.5), nock);
			}
		} else if (club) {
			const handle = carry.mul(pos(0.55 + 0.65 * pull, -0.27 + 1.13 * pull + 0.45 * push, -1.17 - 0.78 * push))
				.mul(rot(-12 - 66 * push, 0, 64 - 83 * pull + 56 * push));
			f[rig.weapon.id] = handle;
			right = handle.mul(pos(0, -0.52, 0));
			left = handle.mul(pos(0, 0.28, 0));
		} else if (shield) {
			left = carry.mul(pos(-1.115 + 0.28 * pull - 0.56 * lie, 0.016 + 0.22 * brace, -0.844 - 0.26 * pull + 0.3 * push));
			right = carry.mul(pos(1.32 - 0.84 * push + 0.49 * slump, -0.356 + 0.326 * brace + 0.998 * pull + 0.35 * push, -0.67 + 0.44 * pull - 0.91 * push + 0.24 * walk));
			f[rig.guard.id] = left.mul(rot(-4, 19 + 21 * push, 5)).mul(pos(0, 0, -0.398));
			if (blade) {
				const bladeYaw = kit === "axe" ? -77 : -61;
				left = left.add(vec(-0.09, -0.54, 0.36));
				f[rig.weapon.id] = right.mul(rot(-17 + 48 * pull - 85 * push, bladeYaw + 25 * push, -14 + 40 * push));
			} else f[rig.weapon.id] = right.mul(rot(-31 + 34 * brace - 16 * slump + 52 * pull - 16 * push, -32 - 37 * pull + 82 * push, -22 * push));
		} else if (bow) {
			const cross = carry.mul(pos(0.1 - 0.1 * aim, 0.088 + 0.696 * aim - 0.27 * load + 0.18 * push, -1.145 - 0.53 * push + 0.26 * recoil))
				.mul(rot(6 - 6 * aim + 13 * recoil - 15 * load, (54 - 88 * push) * (1 - aim), -24 + 24 * aim));
			f[rig.weapon.id] = cross;
			// 發射後由原本的飛行物接手，裝填至弩槽時才顯示新箭。
			f[rig.arrow.id] = cross.mul(pos(0, 0.17 * load, 0.14 * load));
			left = cross.mul(pos(-0.25, -0.266, -0.47));
			right = cross.mul(pos(0.21 + 0.28 * load, -0.235 + 0.57 * load, 0.684));
		} else {
			const pole = carry.mul(pos(0.13 + 0.64 * pull + 0.52 * push, 0.14 + 0.36 * pull + 0.18 * push, -0.992 + 0.06 * pull - 1.09 * push))
				.mul(rot(-12 - 29 * pull - 68 * push + 10 * slump, 17 * push, 42 - 30 * pull - 42 * push + 3 * walk + 24 * lie));
			f[rig.weapon.id] = pole;
			left = pole.mul(pos(0, 0.765 - 0.65 * push, 0));
			right = pole.mul(pos(0, -0.918 - 0.286 * push, 0));
		}
		for (let i = 0; i < 2; i++) {
			const limb = rig.limbs[i], s = i * 2 - 1;
			const lift = math.max(0, s * math.cos(phase)) * stride;
			const step = s * walk * 32 + 12 * lift + 11 * slump - s * (5 + 13 * push - 9 * pull);
			const thigh = hip.mul(pos(s * 0.433, -0.35, 0)).mul(rot(step, -8 * s, s * (6 + 9 * slump)));
			f[limb.thigh.id] = thigh;
			const shin = thigh.mul(pos(0, -0.85, 0)).mul(rot(-35 * lift - 25 * kneel - 0.46 * step));
			const sole = shin.PointToWorldSpace(vec(0, -0.998, -0.144));
			const ground = -2.75 + 0.34 * lift;
			f[limb.boot.id] = shin.add(vec(0, math.clamp(ground - sole.Y, -0.14, 0.18) * (1 - slump), 0));
			const hand = s > 0 ? right : left;
			const shoulder = chest.PointToWorldSpace(vec(s * 0.924, 0.423, 0));
			const wrist = hand.Position;
			const elbow = shoulder.Lerp(wrist, 0.51).add(vec(s * (0.32 - 0.19 * push), -0.364, 0.221));
			const forearm = elbow.Lerp(wrist, 0.86);
			segment(limb.upper, shoulder.sub(elbow).Magnitude);
			segment(limb.lower, forearm.sub(elbow).Magnitude);
			f[limb.sleeve.id] = CFrame.lookAt(shoulder.Lerp(elbow, 0.5), elbow);
			f[limb.arm.id] = CFrame.lookAt(elbow.Lerp(forearm, 0.5), wrist);
			f[limb.hand.id] = hand.mul(rot(0, 0, s * (12 + 19 * pull)));
		}
		// 倒地時原碰撞身體厚於江東甲，將背甲貼齊地面。
		const origin = base.mul(pos(0, (2.75 * scale - height) * (1 - lie), lie * (1.1 * model.GetScale() - 0.69 * scale)));
		for (let i = 0; i < f.size(); i++) f[i] = origin.mul(new CFrame(f[i].Position.mul(scale))).mul(f[i].Rotation);
		const fade = ramp(age, 0.8, 1.6);
		for (let i = 0; i < rig.parts.size(); i++) {
			moves[i] = f[rig.joints[i]].mul(rig.offsets[i]);
			if (rig.joints[i] === rig.arrow.id) {
				rig.parts[i].Transparency = (archer ? !aiming || !winding : aiming && !winding && u < 0.55) ? 1 : fade;
			} else if (fade !== lastFade) rig.parts[i].Transparency = fade;
		}
		lastFade = fade;
		world.BulkMoveTo(rig.parts, moves, Enum.BulkMoveMode.FireCFrameChanged);
		if (!rig.folder.Parent) rig.folder.Parent = model;
		return true;
	});
}

function watch(inst: Instance) {
	if (!inst.IsA("Model") || active.has(inst)) return;
	const kit = inst.GetAttribute("RiverKit");
	if (!typeIs(kit, "string")) return;
	const root = inst.WaitForChild("HumanoidRootPart", 5);
	const hum = inst.WaitForChild("Humanoid", 5);
	if (root?.IsA("BasePart") && hum?.IsA("Humanoid") && inst.Parent && !active.has(inst)) attach(inst, root, hum, kit);
}
tags.GetInstanceAddedSignal(FIELD_ENEMY_TAG).Connect(watch);
for (const inst of tags.GetTagged(FIELD_ENEMY_TAG)) task.spawn(watch, inst);
// 死亡會先移除 FieldEnemy，保留至原模型回收，跟隨伺服器倒地旋轉。
game.GetService("RunService").PreRender.Connect((dt) => {
	if (active.isEmpty()) return;
	const camera = world.CurrentCamera;
	if (!camera) return;
	const now = os.clock(), time = world.GetServerTimeNow();
	for (const [model, update] of active) if (!update(dt, now, time, camera.CFrame.Position)) active.delete(model);
});
