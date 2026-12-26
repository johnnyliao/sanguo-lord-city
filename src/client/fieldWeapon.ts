import { skinReady } from "./skinPreview";
import { WATER, FOAM } from "./fishWater";
import { startFanIdle, fanIdleFor } from "./fanIdle";
import { BEAM_CHARGE, BEAM_HITS, BEAM_LOCK, beamTickAt } from "shared/chargedBeam";
import { armById, starterArm } from "shared/armory";
import { attachArm } from "./armoryModels";
import type { LordWeapon } from "shared/net";
import { gearById } from "shared/equipment";
import { createGearSwing, type GearSwing } from "./gearSwing";
import { initWeaponPose, setSpearCarry } from "./weaponPose";
import { createBladePose } from "./bladePose";
import { fanRelease } from "shared/fieldCombat";
import { FAN_BEAM, FAN_COMBO } from "./comboStrokes";
import { STORM_STROKES } from "./stormStrokes";
import { createSpearClipPose } from "./spearClipPose";
import { getTimeScale } from "./fx";
import { arcTint, swingArc } from "./hitMarks";
import { createSwordSmear } from "./swordSmear";
import { createSwordClipPose } from "./swordClipPose";
import type { AvatarView } from "./avatars";


const SWORD_GEAR = "tortoise_1";
const run = game.GetService("RunService");

/** Holds `weapon` in the right hand of `model` (the lord's character). No-op when it already holds that one. */
export function equipFieldWeapon(model: Model, weapon: LordWeapon, id?: string): void {
	const selected = armById(id ?? game.GetService("Players").GetPlayerFromCharacter(model)?.GetAttribute("FieldArm"));
	const item = selected?.kind === weapon ? selected : starterArm(weapon);
	const key = item.id;
	const skin = game.GetService("Players").GetPlayerFromCharacter(model)?.GetAttribute("FieldSkin");
	if (model.GetAttribute("WearingSkin") !== skin) {
		model.SetAttribute("WearingSkin", skin);
		model.FindFirstChild("Weapon")?.Destroy();
	}
	if (model.GetAttribute("FieldWeapon") === key && model.FindFirstChild("Weapon") !== undefined) return;
	model.FindFirstChild("Weapon")?.Destroy();
	model.SetAttribute("FieldWeapon", undefined);
	if (!attachArm(model, item)) return;
	model.SetAttribute("FieldWeapon", key);
	if (weapon === "fan") startFanIdle(model, model.FindFirstChild("Weapon")!);
	const root = model.FindFirstChild("HumanoidRootPart");
	if (weapon !== "spear" || !root?.IsA("BasePart") || game.GetService("Players").GetPlayerFromCharacter(model) === undefined) return;
	initWeaponPose(model, "zhaoyun", root);
	setSpearCarry(model);
}

// Studio comparison of the two looks of the red spear (spearLook.ts): whoever holds one gets a fresh copy. Destroying the
// old model takes its effects, hum, swing pose and strike effects with it.
game.GetService("Workspace").GetAttributeChangedSignal("SpearLook").Connect(() => {
	for (const player of game.GetService("Players").GetPlayers()) {
		const model = player.Character;
		if (model?.GetAttribute("FieldWeapon") !== "spear_4") continue;
		const held = model.FindFirstChild("Weapon");
		if (held === undefined) continue;
		held.Destroy();
		equipFieldWeapon(model, "spear", "spear_4");
	}
});

skinReady.Event.Connect((kind: unknown) => {
	for (const player of game.GetService("Players").GetPlayers()) {
		const model = player.Character;
		const item = armById(model?.GetAttribute("FieldWeapon"));
		if (!model || !item || item.kind !== kind || !player.GetAttribute("FieldSkin")) continue;
		model.FindFirstChild("Weapon")?.Destroy();
		equipFieldWeapon(model, item.kind, item.id);
	}
});

for (const kind of ["fan", "sword", "spear"] as const) {
	const attribute = kind === "fan" ? "FanLook" : kind === "sword" ? "SwordLook" : "CarrotLook";
	game.GetService("Workspace").GetAttributeChangedSignal(attribute).Connect(() => {
		for (const player of game.GetService("Players").GetPlayers()) {
			const model = player.Character;
			const id = model?.GetAttribute("FieldWeapon");
			const held = model?.FindFirstChild("Weapon");
			if (model === undefined || held === undefined || !typeIs(id, "string") || armById(id)?.kind !== kind) continue;
			held.Destroy();
			equipFieldWeapon(model, kind, id);
		}
	});
}

export interface WeaponSwing {
	/** Plays cut `n` (1..5) of the combo. `ultimate` (spear): the lance thrust. */
	play: (n: number, ultimate?: boolean) => void;
	/** Sword only: plays entry `index` of STORM_STROKES (the ultimate). */
	barrage?: (index: number) => void;
	/** Fan only: thrusts the fan forward and holds it for the beam. Returns the early release. */
	channel?: () => () => void;
	destroy: () => void;
}

/** The lord's own swing with the weapon in hand: different cuts per weapon that flow into each other. */
export function createWeaponSwing(model: Model, weapon: LordWeapon, clock?: { time: number; speed: number }): WeaponSwing {
	const root = model.FindFirstChild("HumanoidRootPart");
	const idle = { play: () => {}, destroy: () => {} };
	const held = model.FindFirstChild("Weapon");
	if (held === undefined || !root?.IsA("BasePart")) return idle;
	if (weapon === "spear") {
		initWeaponPose(model, "zhaoyun", root);
		const body = createSpearClipPose(model);
		const now = () => clock?.time ?? os.clock();
		return {
			play: (n, ultimate) => body.play(n, now, ultimate),
			destroy: () => body.destroy(),
		};
	}

	// The narrow ribbon at the tip follows the cut itself, not the wind-up.
	const tip = held.FindFirstChild("StrikeTrail", true);
	const ribbon = (active: boolean) => {
		if (tip?.IsA("Trail") && tip.Parent) tip.Enabled = active;
	};
	if (weapon === "sword") {
		const item = armById(model.GetAttribute("FieldWeapon"));
		const gear = gearById(item ? "tortoise_" + item.tier : SWORD_GEAR);
		if (gear === undefined) return idle;
		const view = { model, root, noAttackClip: false, previewAttackClock: clock, lordWeapon: "sword" } as unknown as AvatarView;
		const swing: GearSwing | undefined = createGearSwing(view, gear, []);
		if (swing === undefined) return idle;
		const weld = held.FindFirstChild("WeaponGrip", true);
		const blade = weld?.Parent;
		// The five combo cuts are a keyframed clip; the key poses of bladePose serve the ultimate only. Never both on the body.
		const body = weld?.IsA("Weld") && blade?.IsA("BasePart") ? createSwordClipPose(model, weld, blade, clock) : undefined;
		// The ultimate's cuts are solved ahead.
		// A pose does not solve while it plays: a key set asked for during a swing is asked for again later.
		let busyUntil = 0;
		prepareAll(held, STORM_STROKES.size(), (i) => swing.prepare(STORM_STROKES[i].stroke), () => os.clock() < busyUntil || body?.active() === true);
		const arc = blade?.IsA("BasePart") ? createCutArc(model, root, blade, clock) : undefined;
		// Basic cuts draw the smear (swordSmear.ts), the ultimate its own arc (createCutArc). The Trail stays off: at this pace it has corners.
		const smear = blade?.IsA("BasePart") && weld?.IsA("Weld") && tip?.IsA("Trail") && tip.Attachment1
			? createSwordSmear(root, blade, item?.tier ?? 1, weld.C1.Position, tip.Attachment1.Position) : undefined;
		let last = clock?.time ?? 0;
		const step = run.RenderStepped.Connect((dt) => {
			const elapsed = clock !== undefined ? clock.time - last : dt * getTimeScale();
			if (clock !== undefined) last = clock.time;
			smear?.step(elapsed);
		});
		return {
			play: (n) => {
				busyUntil = os.clock() + 1.5;
				// Puts the joints back before the clip takes them.
				swing.cancel();
				body?.play(n);
				smear?.play(body?.trace());
			},
			barrage: (index) => {
				smear?.stop();
				// Joints and blade weld are the lord's own again before the ultimate reads them.
				body?.stop();
				busyUntil = os.clock() + 1.5;
				const entry = STORM_STROKES[index];
				swing.stroke(entry.stroke);
				const time = entry.stroke.time;
				// The arc is the strike and what follows it, not the wind-up; the slam holds its pose, so its arc ends at the bottom.
				const heavy = entry.stroke.id === "stormSlam";
				// A light cut's arc stops right behind its follow-through: what the blade does next is the next wind-up.
				if (entry.arc) arc?.play(time[0], time[2], heavy ? time[2] + 0.05 : time[3] + 0.02, heavy);
			},
			destroy: () => {
				step.Disconnect();
				smear?.destroy();
				body?.destroy();
				swing.cancel();
				arc?.destroy();
			},
		};
	}
	const weld = held.FindFirstChild("WeaponGrip", true);
	const fan = weld?.Parent;
	if (!weld?.IsA("Weld") || !fan?.IsA("BasePart")) return idle;
	// Spine of the fan, its flat face, and the end of the plumes as a multiple of the handle.
	fan.SetAttribute("BladeDir", Vector3.yAxis);
	fan.SetAttribute("EdgeDir", Vector3.zAxis);
	fan.SetAttribute("BladeEnd", new Vector3(0, 1.4, 0));
	// Keep the tip close to the hand path. The wider arc carries the cast forward.
	const eastWind = held.FindFirstChild("EastWindBody") !== undefined;
	const jade = { edge: Color3.fromHex("D5FFDB"), body: Color3.fromHex("35FF78"), deep: Color3.fromHex("008745") };
	if (eastWind && tip?.IsA("Trail")) tip.Color = new ColorSequence(jade.edge, jade.body);
	const beamLife = tip?.IsA("Trail") ? tip.Lifetime : 0.15;
	let swingNo = 0;
	let swingAge = 0;
	let releaseAt = 0;
	const pose = createBladePose(model, fan, weld, fan, { onSlash: ribbon });
	const carry = fanIdleFor(held);
	if (carry) carry.attacking = () => pose.isPlaying();
	const sweepFan = (n: number) => {
		const arc = FAN_ARCS[n - 1];
		const [, mid, contact] = FAN_COMBO[n - 1].time;
		const [from, to] = [mid * 0.9, contact + 0.08];
		const mine = ++swingNo;
		swingAge = 0;
		releaseAt = fanRelease(n);
		ribbon(false);
		task.delay(from, () => {
			if (swingNo !== mine || !root.Parent) return;
			const tier = armById(model.GetAttribute("FieldWeapon"))?.tier ?? 1;
			swingArc(
				root, arc, eastWind ? jade : arcTint("fan", tier), model === game.GetService("Players").LocalPlayer.Character,
				() => swingNo === mine ? 1 - (1 - math.clamp((swingAge - from) / (to - from), 0, 1)) ** 1.7 : undefined,
				() => clock?.time ?? os.clock(),
			);
		});
	};
	let last = clock?.time ?? 0;
	/** The beam's held thrust: when it began and how far into the stroke the pose has played. */
	let held3: { began: number; played: number } | undefined;
	const step = run.RenderStepped.Connect((dt) => {
		let elapsed = clock !== undefined ? clock.time - last : dt;
		if (clock !== undefined) last = clock.time;
		if (held3 !== undefined) {
			const age = os.clock() - held3.began;
			if (age >= BEAM_LOCK) held3 = undefined;
			else {
				// Drawn back through the charge, snapped to the contact pose at the release and held there.
				const [windUp, , contact] = FAN_BEAM.time;
				const stopAt = age < BEAM_CHARGE ? windUp : contact;
				elapsed = math.clamp(stopAt - held3.played, 0, elapsed);
				held3.played += elapsed;
			}
		}
		// The previous wave can hit during this cast. Its hit stop must not delay the new
		// wind-up past the server launch. The follow-through still uses the combat clock.
		if (swingAge < releaseAt) elapsed = dt;
		swingAge += elapsed;
		pose.update(elapsed);
	});
	// The attack solver caches its keys against the unmodified grip.
	prepareAll(held, FAN_COMBO.size() + 1, (i) => {
		const current = weld.C0;
		if (carry) weld.C0 = carry.originalGrip;
		pose.prepare(i === FAN_COMBO.size() ? FAN_BEAM : FAN_COMBO[i]);
		if (carry) weld.C0 = current;
	});
	return {
		play: (n) => {
			if (clock !== undefined) last = clock.time;
			held3 = undefined;
			pose.setStrain(undefined);
			if (tip?.IsA("Trail")) tip.Lifetime = n === FAN_COMBO.size() ? 0.11 : 0.075;
			carry?.release();
			pose.playStroke(FAN_COMBO[n - 1]);
			sweepFan(n);
		},
		channel: () => {
			if (clock !== undefined) last = clock.time;
			if (tip?.IsA("Trail")) tip.Lifetime = beamLife;
			swingNo++;
			carry?.release();
			releaseAt = 0;
			pose.playStroke(FAN_BEAM);
			const mine = { began: os.clock(), played: 0 };
			held3 = mine;
			// The arm works against the beam: a fine tremble and a kick on every damage tick.
			let letGo: number | undefined;
			pose.setStrain(() => {
				const age = os.clock() - mine.began;
				const stopAge = letGo ?? BEAM_LOCK - 0.05;
				const hold = math.clamp((math.min(age, stopAge) - BEAM_CHARGE) / 0.1, 0, 1) * math.clamp(1 - (age - stopAge) / 0.25, 0, 1);
				let recoil = 0;
				for (let i = 0; i < BEAM_HITS; i++) {
					const since = math.min(age, stopAge) - beamTickAt(i);
					if (since >= 0 && since < 0.12) recoil = (i === BEAM_HITS - 1 ? 1.6 : 1) * (1 - since / 0.12);
				}
				return { hold, shake: math.rad(1.3) * math.sin(age * math.pi * 2 * 14) * hold, recoil: recoil * hold };
			});
			// An interrupt lets the stroke play out from where it is, so no joint snaps.
			return () => {
				if (held3 !== mine) return;
				held3 = undefined;
				letGo = os.clock() - mine.began;
			};
		},
		destroy: () => {
			swingNo++;
			step.Disconnect();
			pose.destroy();
		},
	};
}

/** The sweeps of the fan's five cuts (SwingShape); the last is one large crescent. */
const FAN_ARCS = [
	{ from: -55, to: 82, radius: 5, lift: 0.6, front: 0.6, roll: -1.7, width: 0.65 },
	{ from: -58, to: 52, radius: 5, lift: 0.6, front: 0.3, roll: 0.25, width: 0.65 },
	{ from: 70, to: -75, radius: 5, lift: 0.7, front: 0.2, roll: -0.5, width: 0.65 },
	{ from: -78, to: 89, radius: 5, lift: 0.6, front: 0.35, roll: -0.55, width: 0.65 },
	{ from: 88, to: -82, radius: 6, lift: 0.65, front: 0.25, roll: 0.55, width: 0.95 },
];
/** Seconds the arc of a cut takes to vanish once the cut is over. */
const ARC_FADE = 0.1;
/** An arc still showing when the following arc starts to draw is gone this fast: nothing is left at the old place. */
const ARC_DROP = 0.03;
/** Curved beams an arc is drawn with: one cannot follow the blade's path. */
const ARC_PARTS = 10;
/** Passes that round off the sampled path before it is drawn. */
const ARC_SMOOTH = 12;
const ARC_MAX = math.rad(120);
/** Tip speed (studs per second) that counts as cutting: slower is the wind-up, the hang at the top or the settle. */
const ARC_SPEED = 70;
const ARC_BODY = Color3.fromRGB(255, 85, 20);
const ARC_RIM = Color3.fromRGB(255, 244, 207);

interface Arc {
	ends: Attachment[];
	body: Beam[];
	rim: Beam[];
	/** Seconds left until a replaced arc is gone (huge while it is the current one). */
	drop: number;
	/** Seconds since its cut started (huge when idle), when the blade starts and stops cutting. */
	age: number;
	from: number;
	to: number;
	/** Contact of the cut: a turn of the tip before it is the end of the wind-up, a turn after it the rebound. */
	hit: number;
	/** The slam: wider, longer and slower to fade. */
	heavy: boolean;
	/** Tip on the frame before and its last step, as seen (not filled in). */
	seen?: Vector3;
	move?: Vector3;
	/** Tip places of this cut, from the chest, in the root's space. */
	path: Vector3[];
}

/**
 * The orange arc behind the blade in the ultimate: the tip's path, filled in by angle (not by frame) and drawn as a chain of curved
 * beams, so it stays round at any frame rate. Pointed, faded tail, pale only at the leading end; as it fades the tail runs up to
 * the blade. Two slots: the arc of the cut before stays until the new one starts.
 */
function createCutArc(model: Model, root: BasePart, blade: BasePart, clock?: { time: number; speed: number }) {
	const torso = model.FindFirstChild("UpperTorso");
	const fish = blade.Parent?.FindFirstChild("SaltedFish") !== undefined;
	const beam = (a0: Attachment, a1: Attachment, color: Color3, z: number) => {
		const b = new Instance("Beam");
		b.Attachment0 = a0;
		b.Attachment1 = a1;
		b.Color = new ColorSequence(color);
		b.FaceCamera = true;
		b.Segments = 8;
		b.LightEmission = 1;
		b.LightInfluence = 0;
		b.Brightness = 2;
		b.ZOffset = z;
		b.Enabled = false;
		b.Parent = a0;
		return b;
	};
	const arcs: Arc[] = [0, 1].map(() => {
		const ends: Attachment[] = [];
		for (let i = 0; i <= ARC_PARTS; i++) {
			const a = new Instance("Attachment");
			a.Name = "CutArc";
			a.Parent = root;
			ends.push(a);
		}
		const chain = (color: Color3, z: number) => {
			const parts: Beam[] = [];
			for (let i = 0; i < ARC_PARTS; i++) parts.push(beam(ends[i], ends[i + 1], color, z));
			return parts;
		};
		return { ends, body: chain(fish ? WATER : ARC_BODY, 0), rim: chain(fish ? FOAM : ARC_RIM, 0.05), age: math.huge, drop: math.huge, from: 0, to: 0, hit: 0, heavy: false, path: [] };
	});
	let current = 0;
	let conn: RBXScriptConnection | undefined;
	let last = 0;

	const angle = (a: Vector3, b: Vector3) => math.acos(math.clamp(a.Unit.Dot(b.Unit), -1, 1));
	const chest = () => (torso?.IsA("BasePart") ? root.CFrame.PointToObjectSpace(torso.Position) : Vector3.zero);

	function sample(arc: Arc, elapsed: number): void {
		const endAt = blade.GetAttribute("BladeEnd");
		const tipAt = (typeIs(endAt, "Vector3") ? endAt : new Vector3(0, 0.5, 0)).mul(blade.Size).mul(0.93);
		const tip = root.CFrame.PointToObjectSpace(blade.CFrame.PointToWorldSpace(tipAt)).sub(chest());
		const before = arc.seen;
		const lastMove = arc.move;
		arc.seen = tip;
		if (before === undefined) {
			arc.path = [tip];
			return;
		}
		const move = tip.sub(before);
		if (move.Magnitude < 0.05) return;
		arc.move = move;
		const slow = move.Magnitude / math.max(elapsed, 1 / 240) < ARC_SPEED;
		const back = lastMove !== undefined && move.Unit.Dot(lastMove.Unit) < -0.5;
		if (arc.age < arc.hit) {
			// Still winding up: any slow moment (the hang at the top) or an early turn restarts the path there. A late turn is not one:
			// at 30 fps the strike itself bends that sharply from one frame to the next.
			if (slow) {
				arc.path = [tip];
				return;
			}
			if (back && arc.age < arc.hit - 0.02) arc.path = [before];
		} else if (slow) {
			// The settle after the cut is left out; it is slow, unlike a long strike step that only looks like a turn.
			return;
		}
		const from = arc.path[arc.path.size() - 1];
		const turned = angle(from, tip);
		const steps = math.max(1, math.ceil(turned / math.rad(7)));
		const axis = from.Unit.Cross(tip.Unit);
		for (let i = 1; i <= steps; i++) {
			const t = i / steps;
			const way = axis.Magnitude > 1e-3 ? CFrame.fromAxisAngle(axis.Unit, turned * t).VectorToWorldSpace(from.Unit) : from.Unit.Lerp(tip.Unit, t).Unit;
			arc.path.push(way.mul(from.Magnitude + (tip.Magnitude - from.Magnitude) * t));
		}
		while (arc.path.size() > 3 && angle(arc.path[0], tip) > (arc.heavy ? math.rad(165) : ARC_MAX)) arc.path.shift();
	}

	/** The part of the path from `tail` (0..1 of its length) to the blade, tapering to a point at its end. */
	function draw(arc: Arc, alpha: number, tail: number): void {
		const n = arc.path.size();
		const show = n >= 3 && alpha > 0.02 && tail < 0.98;
		for (let i = 0; i < ARC_PARTS; i++) {
			arc.body[i].Enabled = show;
			arc.rim[i].Enabled = show;
		}
		if (!show) return;
		// The samples turn a corner at every frame: rounded off (the ends stay), or the beams show the corners.
		let path = arc.path;
		for (let pass = 0; pass < ARC_SMOOTH; pass++) {
			path = path.map((p, i) => (i > 0 && i < n - 1 ? p.mul(0.5).add(path[i - 1].add(path[i + 1]).mul(0.25)) : p));
		}
		const chord = [0];
		for (let i = 1; i < n; i++) chord.push(chord[i - 1] + path[i].sub(path[i - 1]).Magnitude);
		const total = chord[n - 1];
		const point = (at: number): Vector3 => {
			const d = math.clamp(at, 0, total);
			let i = 1;
			while (i < n - 1 && chord[i] < d) i++;
			return path[i - 1].Lerp(path[i], math.clamp((d - chord[i - 1]) / math.max(chord[i] - chord[i - 1], 1e-4), 0, 1));
		};
		const length = total * (1 - tail);
		const reach = total * 0.04;
		const way = (at: number) => {
			const d = point(at + reach).sub(point(at - reach));
			return d.Magnitude > 1e-3 ? d.Unit : Vector3.xAxis;
		};
		const pivot = chest();
		const handle = length / ARC_PARTS / 3;
		for (let i = 0; i <= ARC_PARTS; i++) {
			const at = total * tail + (length * i) / ARC_PARTS;
			// A beam leaves each attachment along its +X (the far one along its -X).
			const x = way(at);
			const side = math.abs(x.Y) < 0.95 ? x.Cross(Vector3.yAxis).Unit : Vector3.zAxis;
			arc.ends[i].CFrame = CFrame.fromMatrix(point(at).add(pivot), x, side.Cross(x));
		}
		// Along the arc: 0 at the tail's point, 1 at the blade.
		const wide = (u: number) => math.pow(u, 1.2) * (1 - 0.6 * math.max(0, (u - 0.88) / 0.12));
		const body = (u: number) => (u < 0.5 ? 0.9 * u : 0.45 + 0.7 * (u - 0.5)) * alpha;
		const rim = (u: number) => math.max(0, (u - 0.6) / 0.4) * 0.9 * alpha;
		const fade = (seen: (u: number) => number, u0: number, u1: number) =>
			new NumberSequence([
				new NumberSequenceKeypoint(0, 1 - seen(u0)),
				new NumberSequenceKeypoint(0.5, 1 - seen((u0 + u1) / 2)),
				new NumberSequenceKeypoint(1, 1 - seen(u1)),
			]);
		const size = arc.heavy ? 1.7 : 1;
		for (let i = 0; i < ARC_PARTS; i++) {
			const u0 = i / ARC_PARTS;
			const u1 = (i + 1) / ARC_PARTS;
			for (const [b, most, seen] of [
				[arc.body[i], 0.6, body],
				[arc.rim[i], 0.16, rim],
			] as [Beam, number, (u: number) => number][]) {
				b.CurveSize0 = handle;
				b.CurveSize1 = handle;
				b.Width0 = size * most * wide(u0);
				b.Width1 = size * most * wide(u1);
				b.Transparency = fade(seen, u0, u1);
			}
		}
	}

	function step(dt: number): void {
		const elapsed = clock !== undefined ? clock.time - last : dt * getTimeScale();
		if (clock !== undefined) last = clock.time;
		let busy = false;
		for (const arc of arcs) {
			if (arc.age === math.huge) continue;
			arc.age += elapsed;
			if (arc.drop !== math.huge) arc.drop -= elapsed;
			// The arc of the cut before goes only when this one really starts, not when it is asked for.
			const other = arcs[1 - current];
			if (arc === arcs[current] && arc.age >= arc.from && other.age !== math.huge && other.drop === math.huge) other.drop = ARC_DROP;
			const fadeTime = arc.heavy ? ARC_FADE * 2 : ARC_FADE;
			if (arc.age >= arc.to + fadeTime || arc.drop <= 0 || !blade.IsDescendantOf(game)) {
				arc.age = math.huge;
				draw(arc, 0, 0);
				continue;
			}
			busy = true;
			if (arc.drop === math.huge && arc.age >= arc.from && arc.age <= arc.to) sample(arc, elapsed);
			const gone = math.max(math.clamp((arc.age - arc.to) / fadeTime, 0, 1), arc.drop === math.huge ? 0 : 1 - arc.drop / ARC_DROP);
			draw(arc, 1 - gone, gone);
		}
		if (!busy) {
			conn?.Disconnect();
			conn = undefined;
		}
	}

	return {
		play(from: number, hit: number, to: number, heavy: boolean): void {
			current = 1 - current;
			const arc = arcs[current];
			arc.age = 0;
			arc.drop = math.huge;
			arc.from = from;
			arc.to = to;
			arc.hit = hit;
			arc.heavy = heavy;
			arc.seen = undefined;
			arc.move = undefined;
			arc.path = [];
			draw(arc, 0, 0);
			if (clock !== undefined) last = clock.time;
			if (conn === undefined) conn = run.RenderStepped.Connect(step);
		},
		destroy(): void {
			conn?.Disconnect();
			conn = undefined;
			for (const arc of arcs) {
				for (const at of arc.ends) at.Destroy();
			}
		},
	};
}

/** Solves the cuts one per frame or so, so that no attack pays for it. */
function prepareAll(held: Instance, count: number, solve: (index: number) => void, busy?: () => boolean): void {
	const attempt = (i: number): void => {
		if (!held.IsDescendantOf(game)) return;
		if (busy?.()) task.delay(0.5, () => attempt(i));
		else solve(i);
	};
	for (let i = 0; i < count; i++) task.delay(0.05 * i, () => attempt(i));
}
