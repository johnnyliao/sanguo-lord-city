// Short local attack strokes. Actual contacts and travelling windpuffs belong to the match events.
import {
	LORD_FAN_SPAWN_TICK,
	LORD_SPEAR_ACTIVE_FROM,
	LORD_SPEAR_ACTIVE_TO,
	LORD_SWORD_ACTIVE_FROM,
	LORD_SWORD_ACTIVE_TO,
	LORD_SWORD_SECOND_DELAY,
} from "shared/combat/constants";
import { TICK_RATE, type LordWeapon } from "shared/net";
import { createArmoryStrike } from "./armoryStrike";
import { spearLook } from "./spearLook";
import { armById } from "shared/armory";
import { getTimeScale } from "./fx";
import type { PreviewAttackClock } from "./avatars";

import { DASH } from "./galeWind";

const RunService = game.GetService("RunService");
const firstCut = (LORD_SWORD_ACTIVE_FROM + LORD_SWORD_ACTIVE_TO) / 2;
const secondCut = LORD_SWORD_ACTIVE_FROM + LORD_SWORD_SECOND_DELAY;
const tint = {
	sword: Color3.fromRGB(255, 181, 67),
	spear: Color3.fromRGB(94, 179, 255),
	fan: Color3.fromRGB(43, 223, 175),
};

// Shared fade steps keep NumberSequence allocation out of the render loop.
const fades: NumberSequence[] = [];
for (let i = 0; i <= 8; i++) {
	const strength = 1 - i / 8;
	fades.push(new NumberSequence([
		new NumberSequenceKeypoint(0, 1),
		new NumberSequenceKeypoint(0.33, 1 - 0.56 * strength),
		new NumberSequenceKeypoint(0.72, 1 - 0.92 * strength),
		new NumberSequenceKeypoint(1, 1),
	]));
}

/** The legendary sword wave's crimson layer read as a hard pink band: gold-red like the blade, and soft. */
function softenCrimson(host: Instance) {
	for (const beam of host.GetChildren()) {
		if (!beam.IsA("Beam")) continue;
		let found = false;
		const points = beam.Color.Keypoints.map((k) => {
			if (k.Value.R < 0.85 || k.Value.G > 0.12 || k.Value.B < 0.25) return k;
			found = true;
			return new ColorSequenceKeypoint(k.Time, Color3.fromHex("D8300A"));
		});
		if (!found) continue;
		beam.Color = new ColorSequence(points);
		if (beam.Texture !== "") continue;
		beam.Texture = DASH;
		beam.TextureMode = Enum.TextureMode.Stretch;
		beam.TextureLength = 1;
		beam.Transparency = new NumberSequence(0.12, 0.65);
	}
}

export function createLordAttackFx(model: Model, kind: LordWeapon, clock?: PreviewAttackClock) {
	const root = model.FindFirstChild("HumanoidRootPart");
	const item = armById(model.GetAttribute("FieldWeapon"));
	if (root?.IsA("BasePart") && item?.kind === kind && kind !== "fan") {
		const made = createArmoryStrike(root, item, clock);
		if (kind !== "sword" || item.tier !== 4) return made;
		let softened = false;
		return {
			play(roll?: number, lead?: number) {
				made.play(roll, lead);
				const host = softened ? undefined : root.FindFirstChild("ArmStrike_" + item.id);
				if (host === undefined) return;
				softened = true;
				softenCrimson(host);
			},
			cancel() { made.cancel(); },
			destroy() { made.destroy(); },
		};
	}
	const strokes: { from: Attachment; to: Attachment; beam: Beam }[] = [];
	let conn: RBXScriptConnection | undefined;
	let destroyed = false;

	function cancel(): void {
		conn?.Disconnect();
		conn = undefined;
		for (const s of strokes) s.beam.Enabled = false;
	}

	function play(lead: number): void {
		if (destroyed || !root?.IsA("BasePart")) return;
		cancel();
		// The legendary blade already traces its own crescent on the root.
		if (kind === "sword" && root.FindFirstChild("LegendSlash") !== undefined) return;
		// The tier-4 field fan is drawn by its sweep (fieldWeapon.ts): these thin bows read as a stray bent line.
		if (kind === "fan" && item?.kind === "fan" && item.tier === 4) return;
		const k = root.Size.Y / 2;
		const spear = kind === "spear";
		const sword = kind === "sword";
		const count = sword ? 2 : 3;
		while (strokes.size() < count) {
			const from = new Instance("Attachment");
			const to = new Instance("Attachment");
			from.Name = "LordStrokeStart";
			to.Name = "LordStrokeEnd";
			from.Parent = root;
			to.Parent = root;
			const beam = new Instance("Beam");
			beam.Name = "LordAttackStroke";
			beam.Enabled = false;
			beam.Attachment0 = from;
			beam.Attachment1 = to;
			beam.FaceCamera = true;
			beam.LightInfluence = 0;
			beam.LightEmission = 0.65;
			beam.Segments = spear ? 5 : 14;
			const red = model.GetAttribute("FieldWeapon") === kind + "_4";
			const element = kind === "spear" ? Color3.fromHex(spearLook() === "thunder" ? "BE80FF" : "FF6A14") : Color3.fromHex("FF571D");
			beam.Color = new ColorSequence(red ? element : tint[kind], Color3.fromRGB(248, 255, 244));

			beam.Parent = from;
			strokes.push({ from, to, beam });
		}

		const finish = sword ? secondCut + 5 : spear ? 11 : LORD_FAN_SPAWN_TICK + 5;
		let elapsed = -lead * TICK_RATE;
		const startTime = (clock?.time ?? 0) + lead;
		conn = RunService.RenderStepped.Connect((dt) => {
			elapsed = clock !== undefined ? (clock.time - startTime) * TICK_RATE : elapsed + dt * TICK_RATE * getTimeScale();
			if (elapsed >= finish || root.Parent === undefined) {
				cancel();
				return;
			}
			for (let i = 0; i < strokes.size(); i++) {
				const { from, to, beam } = strokes[i];
				const start = sword ? (i === 0 ? firstCut : secondCut) : spear ? 9 : LORD_FAN_SPAWN_TICK;
				const t = (elapsed - start) / (sword ? 5 : finish - start);
				if (t < 0 || t >= 1) {
					beam.Enabled = false;
					continue;
				}
				const travel = t * (2 - t);
				const side = i - 1;
				let width: number;

				if (spear) {
					// Three converging streaks, with a shorter pair flanking the leading one. Gale-style thrust: the drive
					// goes through the hit window (ticks 5..10) with an accelerating push, then holds and draws back.
					// Straight speed lines along the low, level shaft: belt to lower chest height, parallel to the spear axis.
					const x = 0.5 + side * 0.35;
					const y = side === 0 ? 0.05 : -0.12;
					const drive = math.clamp((elapsed - LORD_SPEAR_ACTIVE_FROM) / (LORD_SPEAR_ACTIVE_TO - LORD_SPEAR_ACTIVE_FROM), 0, 1);
					const retract = math.clamp((elapsed - LORD_SPEAR_ACTIVE_TO) / 2, 0, 1);
					const z = -0.9 - 1.2 * drive * drive + 0.4 * retract;
					from.Position = new Vector3(x, y, z).mul(k);
					to.Position = new Vector3(x - 0.15, y + 0.12, z - (side === 0 ? 1.6 : 1.2)).mul(k);
					width = side === 0 ? 0.18 : 0.11;
				} else {
					// Local -Z is forward. The blade reverses across the body, the fan spreads in nested bows.
					const dir = sword && i === 0 ? -1 : 1;
					const span = sword ? 2.35 : (1.1 + 1.15 * travel) * (1 + side * 0.2);
					// The gale fan's sweep runs from the right shoulder across to the left: the fan's bows slide from +X to -X.
					const shift = sword ? 0 : span * 0.7 * (1 - 2 * t);
					const z = sword ? -0.85 - travel * 0.4 : -1.05 - 2 * travel - side * 0.48;
					const drop = sword ? 0.92 : 0.14;
					const lineY = sword ? 0.32 : 0.55 - 0.4 * t;
					from.Position = new Vector3(shift - dir * span, lineY + drop, z).mul(k);
					to.Position = new Vector3(shift + dir * span, lineY - drop, z).mul(k);
					from.Axis = new Vector3(dir * 0.45, -0.18, -1).Unit;
					to.Axis = new Vector3(dir * 0.45, -0.18, 1).Unit;
					beam.CurveSize0 = span * k * (sword ? 1.46 : 0.64);
					beam.CurveSize1 = beam.CurveSize0;
					width = sword ? 0.32 : side === 1 ? 0.21 : 0.12;
				}
				beam.Width1 = width * k * (1 - t * 0.55);
				beam.Width0 = beam.Width1 * 0.14;
				beam.Transparency = fades[math.floor(8 * t * t + 0.5)];
				beam.Enabled = true;
			}
		});
	}

	return {
		play(_roll?: number, lead = 0) { play(lead); },
		cancel() { cancel(); },
		destroy() {
			destroyed = true;
			cancel();
			for (const s of strokes) {
				s.from.Destroy();
				s.to.Destroy();
			}
			strokes.clear();
		},
	};
}
