// The sword's basic-attack smear: the sheet the blade sweeps from guard to tip, fading with age. After 00GameDevs "weapon smear"
// (MIT, docs/THIRD-PARTY.md, art-src/weapon-smear.src.js): body with flow lines, halo at the tip, pale rim.
// The original joins the blade's places frame by frame. A cut here lasts three frames, so the places are asked from the pose solver
// for any moment instead (BladeTrace): the sheet is round and whole at every frame rate.
import { WATER, FOAM, splash } from "./fishWater";
import type { BladeTrace } from "./bladePose";
import { lowQuality } from "./hitMarks";

const rgb = Color3.fromHex;
/** tools/make-smear-texture.mjs: the sheet from guard to tip, and a soft line. */
const SHEET = "rbxassetid://105351782139154";
const SOFT = "rbxassetid://98759211672023";
/** Most the sheet turns about its outer edge to show its face to the camera. The edge stays on the blade's tip. */
const LEAN = math.rad(22);
/** Share of the blade's length, from the grip, where the sheet starts, and the share it has lost at its tail. */
const GUARD = 0.2;
const TAPER = 0.7;
/** Most of the cut that shows at once: what lies behind the lord only covers him. */
const SPAN = math.rad(170);
/** The smear begins once the blade points no further back than this (its unit direction, + = behind): seen from behind, the turn round the side folds it. */
const BEHIND = 0.12;
const STEPS = 60;
/** Passes that round off the corners the path has at the key poses. */
const SMOOTH = 36;
/** Per tier: colour of the sheet, of its rim, opacity, width of rim and halo (studs), and seconds a place of the blade stays visible. */
const LOOKS = [
	{ color: rgb("8FB2E4"), rim: rgb("FFFFFF"), opacity: 1, width: 0.22, halo: 0.65, life: 0.17 },
	{ color: rgb("2878FF"), rim: rgb("D3F2FF"), opacity: 0.9, width: 0.23, halo: 0.75, life: 0.18 },
	{ color: rgb("F58A00"), rim: rgb("FFF0BE"), opacity: 0.92, width: 0.26, halo: 0.95, life: 0.19 },
	{ color: rgb("E81A06"), rim: rgb("FFDCA0"), opacity: 1, width: 0.32, halo: 1.65, life: 0.23 },
];

export function createSwordSmear(root: BasePart, blade: BasePart, tier: number, grip: Vector3, tip: Vector3) {
	const fish = blade.Parent?.FindFirstChild("SaltedFish") !== undefined;
	const look = fish ? { color: WATER, rim: FOAM, opacity: 1, width: 0.29, halo: 1, life: 0.21 } : LOOKS[math.clamp(tier, 1, 4) - 1];
	// The tip of some swords lies a few degrees off the axis the pose holds them by: from the grip, along that axis, the edge and the side.
	const length = tip.sub(grip).Magnitude;
	const named = (name: string, other: Vector3) => {
		const value = blade.GetAttribute(name);
		return typeIs(value, "Vector3") ? value : other;
	};
	const heldAxis = named("BladeDir", Vector3.yAxis).Unit;
	const rawEdge = named("EdgeDir", Vector3.xAxis);
	const heldEdge = rawEdge.sub(heldAxis.mul(rawEdge.Dot(heldAxis))).Unit;
	const reach = new Vector3(tip.sub(grip).Dot(heldAxis), tip.sub(grip).Dot(heldEdge), tip.sub(grip).Dot(heldAxis.Cross(heldEdge)));
	const parts = lowQuality() ? 8 : 16;
	const made: Instance[] = [];
	const chain = (texture: string, color: Color3, faceCamera: boolean, emission: number, bright: number) => {
		const ends: Attachment[] = [];
		const beams: Beam[] = [];
		for (let i = 0; i <= parts; i++) {
			const at = new Instance("Attachment");
			at.Name = "SwordSmear";
			at.Parent = root;
			ends.push(at);
			made.push(at);
		}
		for (let i = 0; i < parts; i++) {
			const b = new Instance("Beam");
			b.Attachment0 = ends[i];
			b.Attachment1 = ends[i + 1];
			b.Texture = texture;
			b.TextureMode = Enum.TextureMode.Stretch;
			b.TextureLength = 1;
			b.TextureSpeed = 0;
			b.Color = new ColorSequence(color);
			b.FaceCamera = faceCamera;
			b.Segments = 8;
			b.LightInfluence = 0;
			b.LightEmission = emission;
			b.Brightness = bright;
			b.Enabled = false;
			b.Parent = ends[i];
			beams.push(b);
		}
		return { ends, beams };
	};
	const sheet = chain(SHEET, look.color, false, 0.2, 1.7);
	const halo = chain(SOFT, look.color, true, 0.6, 1.8);
	const rim = chain(SOFT, look.rim, true, 0.9, 2.2);
	// A speck that is always drawn keeps the texture loaded, or the first cut shows white blocks.
	const [k0, k1, keep] = [new Instance("Attachment"), new Instance("Attachment"), new Instance("Beam")];
	k1.Position = new Vector3(0, 0.02, 0);
	keep.Texture = SHEET;
	keep.Transparency = new NumberSequence(0.99);
	keep.Width0 = keep.Width1 = 0.02;
	keep.Attachment0 = k0;
	keep.Attachment1 = k1;
	for (const item of [k0, k1, keep]) {
		item.Parent = root;
		made.push(item);
	}

	let cut: BladeTrace | undefined;
	let waiting: BladeTrace | undefined;
	let age = 0;
	/** The cut at even steps of the blade's turn, up to where it stops or turns back: moment, grip, and guard-to-tip direction. */
	let nodes: { time: number; grip: Vector3; dir: Vector3 }[] = [];
	/** Turn of the blade (radians) between two nodes. */
	let pitch = 0;
	/** Where the shoulder carried the grip at each drawn moment: the cut itself is known, the body under it is not. */
	let shifts: [number, Vector3][] = [];

	/** Side of the sheet that faces the camera: chosen once per cut, or it would flip where it is seen edge-on. */
	let facing = 0;

	const hide = () => {
		for (const b of sheet.beams) b.Enabled = false;
		for (const b of halo.beams) b.Enabled = false;
		for (const b of rim.beams) b.Enabled = false;
	};
	let sprayed = 0;
	const begin = (trace: BladeTrace) => {
		sprayed = 0;
		cut = trace;
		facing = 0;
		shifts = [];
		const sample = (time: number) => {
			const [grip, axis, edge] = trace.line(time);
			return { time, grip, dir: axis.mul(reach.X).add(edge.mul(reach.Y)).add(axis.Cross(edge).mul(reach.Z)).Unit };
		};
		let raw = [sample(trace.from)];
		const turns = [0];
		let begun = raw[0].dir.Z <= BEHIND;
		let way = Vector3.zero;
		for (let i = 1; i <= 2 * STEPS; i++) {
			const at = sample(trace.from + ((trace.to - trace.from) * i) / (2 * STEPS));
			if (!begun) {
				raw = [at];
				begun = at.dir.Z <= BEHIND;
				continue;
			}
			const move = at.dir.sub(raw[raw.size() - 1].dir);
			if (move.Magnitude > 1e-4) {
				if (move.Dot(way) < 0) break;
				way = move;
			}
			turns.push(turns[turns.size() - 1] + 2 * math.asin(math.min(move.Magnitude / 2, 1)));
			raw.push(at);
		}
		pitch = turns[turns.size() - 1] / STEPS;
		nodes = [];
		let j = 1;
		for (let i = 0; i <= STEPS; i++) {
			while (j < turns.size() - 1 && turns[j] < pitch * i) j++;
			if (raw.size() < 2) break;
			const [a, b] = [raw[j - 1], raw[j]];
			const k = math.clamp((pitch * i - turns[j - 1]) / math.max(turns[j] - turns[j - 1], 1e-5), 0, 1);
			nodes.push({ time: a.time + (b.time - a.time) * k, grip: a.grip.Lerp(b.grip, k), dir: a.dir.Lerp(b.dir, k).Unit });
		}
		for (let pass = 0; pass < SMOOTH; pass++) {
			nodes = nodes.map((n, i) => {
				if (i === 0 || i === nodes.size() - 1) return n;
				const [a, b] = [nodes[i - 1], nodes[i + 1]];
				return { time: n.time, grip: n.grip.mul(0.5).add(a.grip.add(b.grip).mul(0.25)), dir: n.dir.mul(0.5).add(a.dir.add(b.dir).mul(0.25)).Unit };
			});
		}
	};
	const turnAt = (time: number) => {
		let i = 0;
		while (i < STEPS - 1 && nodes[i + 1].time < time) i++;
		const [a, b] = [nodes[i], nodes[i + 1]];
		return pitch * (i + math.clamp((time - a.time) / math.max(b.time - a.time, 1e-5), 0, 1));
	};
	const shiftAt = (time: number) => {
		const n = shifts.size();
		let i = 0;
		while (i < n - 1 && shifts[i][0] < time) i++;
		if (i === 0) return shifts[0][1];
		const [t0, a] = shifts[i - 1];
		const [t1, b] = shifts[i];
		return a.Lerp(b, math.clamp((time - t0) / math.max(t1 - t0, 1e-4), 0, 1));
	};
	/** The blade at a turn of the cut: moment, grip in root space, direction. */
	const bladeAt = (turn: number): [number, Vector3, Vector3] => {
		const at = math.clamp(turn / pitch, 0, STEPS);
		const i = math.min(math.floor(at), STEPS - 1);
		const [a, b] = [nodes[i], nodes[i + 1]];
		const time = a.time + (b.time - a.time) * (at - i);
		return [time, a.grip.Lerp(b.grip, at - i).add(shiftAt(time)), a.dir.Lerp(b.dir, at - i).Unit];
	};
	const ease = (k: number) => k * k * (3 - 2 * k);
	const seen = (time: number) => 1 - ease(math.clamp((age - time) / look.life, 0, 1));

	/** Turn of the sheet about its edge: full where it is seen edge-on, none where it is seen flat; eased, so that neighbours do not twist. */
	const leanOf = (up: number, off: number) => (LEAN * up) / math.max(math.sqrt(up * up + off * off), 1e-3);

	function draw(): void {
		if (cut === undefined) return;
		if (nodes.size() <= STEPS || pitch < 1e-3 || shifts.size() === 0) return hide();
		const high = turnAt(age);
		const low = math.max(age - look.life <= cut.from ? 0 : turnAt(age - look.life), high - SPAN);
		if (age <= cut.from || high - low < 0.05) return hide();
		if (fish) {
			// Sample by angle so even a short cut sheds a full trail at low frame rates.
			while (sprayed < high) {
				const [, hand, dir] = bladeAt(sprayed);
				splash(root.CFrame.PointToWorldSpace(hand.add(dir.mul(length))), root.CFrame.VectorToWorldSpace(dir), 1);
				sprayed += 0.4;
			}
		}
		// Along the visible part: 0 at its tail, 1 at the blade.
		const places = new Array<{ u: number; blade: [number, Vector3, Vector3]; before: [number, Vector3, Vector3]; after: [number, Vector3, Vector3] }>();
		for (let i = 0; i <= parts; i++) {
			const u = i / parts;
			const turn = low + (high - low) * u;
			places.push({ u, blade: bladeAt(turn), before: bladeAt(turn - 0.04), after: bladeAt(turn + 0.04) });
		}
		const camera = game.GetService("Workspace").CurrentCamera;
		const eye = camera ? root.CFrame.PointToObjectSpace(camera.CFrame.Position) : new Vector3(0, 6, 14);
		if (facing === 0) {
			// Whichever side shows more of the whole cut once it is leant that way.
			const shown = [0, 0];
			for (let i = 1; i < 12; i++) {
				const turn = (pitch * STEPS * i) / 12;
				const [, grip, dir] = bladeAt(turn);
				const [, g0, d0] = bladeAt(turn - 0.04);
				const [, g1, d1] = bladeAt(turn + 0.04);
				const way = g1.add(d1.mul(length)).sub(g0.add(d0.mul(length)));
				const face = way.sub(dir.mul(way.Dot(dir))).Cross(dir);
				if (face.Magnitude < 1e-4) continue;
				const view = eye.sub(grip.add(dir.mul(length))).Unit;
				const [up, off] = [view.Dot(dir), view.Dot(face.Unit)];
				[1, -1].forEach((side, k) => {
					const lean = leanOf(up, off * side);
					shown[k] += math.abs(off * side * math.cos(lean) + up * math.sin(lean));
				});
			}
			facing = shown[0] >= shown[1] ? 1 : -1;
		}
		// Beams leave their attachments along +X. A sheet's width runs along the attachment's Y, the image's x = 0 at +Y:
		// Y points from the tip to the guard.
		const lay = (line: typeof sheet, share: (u: number) => number, wide: (u: number) => number, clear: (u: number) => number) => {
			const spots = places.map(({ u, blade: [, grip, dir], before, after }, i) => {
				const out = length * share(u);
				const way = after[1].add(after[2].mul(out)).sub(before[1].add(before[2].mul(out)));
				const flat = way.sub(dir.mul(way.Dot(dir)));
				const x = flat.Magnitude > 1e-4 ? flat.Unit : dir.Cross(Vector3.yAxis).Unit;
				const edge = grip.add(dir.mul(length));
				const face = x.Cross(dir);
				const view = eye.sub(edge);
				const front = face.mul(facing);
				const lean = leanOf(view.Dot(dir), view.Dot(front));
				const across = dir.mul(math.cos(lean)).sub(front.mul(math.sin(lean)));
				const spot = edge.sub(across.mul(length - out));
				line.ends[i].CFrame = CFrame.fromMatrix(spot, x, across.mul(-1));
				return spot;
			});
			for (let i = 0; i < parts; i++) {
				const b = line.beams[i];
				const chord = spots[i + 1].sub(spots[i]).Magnitude;
				const [from, to] = [places[i], places[i + 1]];
				const [u0, u1] = [from.u, to.u];
				b.CurveSize0 = b.CurveSize1 = chord / 3;
				b.Width0 = wide(u0);
				b.Width1 = wide(u1);
				b.Transparency = new NumberSequence([
					new NumberSequenceKeypoint(0, 1 - clear(u0) * seen(from.blade[0])),
					new NumberSequenceKeypoint(0.5, 1 - clear((u0 + u1) / 2) * seen((from.blade[0] + to.blade[0]) / 2)),
					new NumberSequenceKeypoint(1, 1 - clear(u1) * seen(to.blade[0])),
				]);
				b.Enabled = chord > 0.002;
			}
		};
		// The first sliver of a cut comes in softly.
		const grown = math.min((high - low) / 0.6, 1);
		const tail = (u: number) => ease(math.min(u / 0.3, 1));
		const start = (u: number) => GUARD + (1 - GUARD) * TAPER * (1 - tail(u));
		lay(sheet, (u) => (start(u) + 1) / 2, (u) => length * (1 - start(u)), (u) => grown * look.opacity * tail(u) * (0.75 + 0.25 * u));
		lay(halo, () => 0.985, (u) => look.halo * tail(u), (u) => 0.6 * tail(u) * (0.4 + 0.6 * u));
		lay(rim, () => 1, (u) => look.width * tail(u) * (0.5 + 0.5 * u), (u) => tail(u) * (0.6 + 0.4 * u));
	}

	return {
		/** The cut that was just asked for. The smear before it lives on until this one begins to cut. */
		play(trace: BladeTrace | undefined): void {
			waiting = trace;
		},
		/** Once per rendered frame: `elapsed` seconds since the last one. */
		step(elapsed: number): void {
			if (waiting !== undefined) {
				const drawn = waiting.drawn();
				if (drawn !== undefined && drawn.time >= waiting.from) {
					begin(waiting);
					waiting = undefined;
				}
			}
			if (cut === undefined) return;
			const drawn = cut.drawn();
			if (drawn !== undefined) {
				age = drawn.time;
				const last = shifts[shifts.size() - 1];
				if (last === undefined || age > last[0]) shifts.push([age, drawn.shift]);
			} else age += elapsed;
			if (age >= cut.to + look.life || !blade.IsDescendantOf(game)) {
				cut = undefined;
				hide();
				return;
			}
			draw();
		},
		stop(): void {
			cut = waiting = undefined;
			hide();
		},
		destroy(): void {
			cut = waiting = undefined;
			for (const item of made) item.Destroy();
		},
	};
}
