// Procedural ornate armour for legendary gear sets. A set model in ReplicatedStorage.GearMeshes asks for it with the attribute
// Ornate = a key of DESIGNS, and carries a SurfaceAppearance named "OrnateSurface" (the engraved PBR atlas that
// tools/make-ornate-textures.mjs draws; run-time scripts cannot set texture maps). All geometry is authored here in the studs of the
// reference avatar (REF), right side of the body, and mirrored for the left. One mesh per limb; meshes
// are built once per design and cloned for every wearer. Only a type import (erased at run time), so the module can be tried out alone in Studio Edit.

import type { GearPieceSlot } from "shared/equipment";

const AssetService = game.GetService("AssetService");

const V3 = (x: number, y: number, z: number) => new Vector3(x, y, z);
const PI = math.pi;
const rad = math.rad;
const sin = math.sin;
const cos = math.cos;

/** Limb sizes the geometry is authored for. A wearer's piece is scaled by limb size / reference size. */
const REF: Record<string, Vector3> = {
	Head: V3(1.1318, 1.1361, 1.1425),
	UpperTorso: V3(1.8967, 2.4593, 1.2161),
	LowerTorso: V3(1.7247, 0.8176, 1.1754),
	UpperArm: V3(1.0581, 1.6066, 0.8541),
	LowerArm: V3(0.9113, 1.5376, 1.0154),
	UpperLeg: V3(0.7978, 2.5798, 0.8723),
	LowerLeg: V3(0.7372, 1.8707, 0.8723),
	Foot: V3(0.7755, 1.0281, 1.3954),
	Weapon: V3(0.7861, 4.8972, 0.6322),
};

type Strip = "gold" | "dgold" | "hi" | "plain" | "steel" | "gem" | "fil" | "red" | "lam" | "black" | "inlay" | "fur" | "etch" | "bone";
/** Pixel rows of each strip in the 1024 px atlas (inset against mip bleeding; lam stays exact because its rows tile). */
const STRIPS: Record<Strip, [number, number]> = {
	gold: [6, 56],
	dgold: [66, 80],
	hi: [90, 102],
	steel: [110, 156],
	fil: [161, 287],
	red: [290, 670],
	inlay: [674, 862],
	lam: [864, 928],
	plain: [932, 948],
	gem: [956, 980],
	black: [988, 1018],
	fur: [988, 1018], // no fur in this layout
	etch: [110, 156], // the plain steel strip in this layout
	bone: [90, 102], // no bone in this layout: fangs take the pale trim highlight
};
/** The Grey Wolf atlas (make-ornate-textures.mjs --palette wolf_red): a shorter engraved-steel strip and grey fur under it. */
const WOLF_STRIPS: Record<Strip, [number, number]> = { ...STRIPS, red: [290, 542], fur: [548, 608], etch: [616, 668], bone: [678, 858] };
/** The layout of the design being built (set by protosOf before each build). */
let layout = STRIPS;
function uvIn(s: Strip, u: number, v: number): Vector2 {
	const [a, b] = layout[s];
	// The scroll tile is 128 px, eight to a repeat; callers count four.
	return new Vector2(s === "fil" ? u * 0.5 : u, (a + (b - a) * math.clamp(v, 0, 1)) / 1024);
}

// ---------------------------------------------------------------------------------------------------------------------
// Triangle soup and primitives
// ---------------------------------------------------------------------------------------------------------------------
class Soup {
	p: Vector3[] = [];
	uv: Vector2[] = [];
	tri(a: Vector3, b: Vector3, c: Vector3, ua: Vector2, ub: Vector2, uc: Vector2): void {
		if (b.sub(a).Cross(c.sub(a)).Magnitude < 1e-7) return;
		this.p.push(a, b, c);
		this.uv.push(ua, ub, uc);
	}
	quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3, ua: Vector2, ub: Vector2, uc: Vector2, ud: Vector2): void {
		this.tri(a, b, c, ua, ub, uc);
		this.tri(a, c, d, ua, uc, ud);
	}
	/** Runs `make`, then turns the new triangles outward (signed volume about their centroid). For (nearly) closed shapes. */
	solid(make: () => void): void {
		const from = this.p.size();
		make();
		const to = this.p.size();
		if (to === from) return;
		let mid = Vector3.zero;
		for (let i = from; i < to; i++) mid = mid.add(this.p[i]);
		mid = mid.div(to - from);
		let vol = 0;
		for (let i = from; i < to; i += 3) {
			vol += this.p[i].sub(mid).Dot(this.p[i + 1].sub(mid).Cross(this.p[i + 2].sub(mid)));
		}
		if (vol < 0) this.flip(from, to);
	}
	flip(from: number, to: number): void {
		for (let i = from; i < to; i += 3) {
			const p = this.p[i + 1];
			this.p[i + 1] = this.p[i + 2];
			this.p[i + 2] = p;
			const u = this.uv[i + 1];
			this.uv[i + 1] = this.uv[i + 2];
			this.uv[i + 2] = u;
		}
	}
	/** Mirrors everything from index `from` in X; with `copy` the original is kept too. */
	mirror(from: number, copy: boolean): void {
		const to = this.p.size();
		if (copy) {
			for (let i = from; i < to; i++) {
				const p = this.p[i];
				this.p.push(V3(-p.X, p.Y, p.Z));
				this.uv.push(this.uv[i]);
			}
			this.flip(to, this.p.size());
		} else {
			for (let i = from; i < to; i++) this.p[i] = V3(-this.p[i].X, this.p[i].Y, this.p[i].Z);
			this.flip(from, to);
		}
	}
}

type Surface = (u: number, v: number) => Vector3;
interface Band {
	/** v where the band ends (bands run from v = 0 to 1). */
	to: number;
	rows: number;
	s: Strip;
	/** Strip repeats across u (ignored for "red", which keeps RED_DENSITY). */
	ur: number;
	/** Shift along the strip, in repeats. */
	uo?: number;
}

/** Studs of engraved lacquer that one whole strip covers along v and u, so that the pattern has one size everywhere. */
const RED_V = 1.15;
const RED_U = 3.1;

/** A curved sheet with a little thickness, both faces; `bands` split it along v into materials. */
function sheet(m: Soup, f: Surface, nu: number, bands: Band[], thick = 0.03, inner = true): void {
	const normal = (u: number, v: number) => {
		const e = 0.004;
		const a = f(math.min(u + e, 1), v).sub(f(math.max(u - e, 0), v));
		const b = f(u, math.min(v + e, 1)).sub(f(u, math.max(v - e, 0)));
		const n = a.Cross(b);
		return n.Magnitude < 1e-9 ? Vector3.zero : n.Unit;
	};
	let v0 = 0;
	for (const band of bands) {
		let ur = band.ur;
		let vk = 1;
		if (band.s === "red") {
			ur = 0;
			vk = 0;
			const mv = (v0 + band.to) / 2;
			for (let i = 0; i < 16; i++) {
				ur += f((i + 1) / 16, mv).sub(f(i / 16, mv)).Magnitude / RED_U;
				vk += f(0.4, v0 + ((band.to - v0) * (i + 1)) / 16).sub(f(0.4, v0 + ((band.to - v0) * i) / 16)).Magnitude / RED_V;
			}
			vk = math.min(1, vk);
		}
		const uo = band.uo ?? 0;
		for (let r = 0; r < band.rows; r++) {
			const va = v0 + ((band.to - v0) * r) / band.rows;
			const vb = v0 + ((band.to - v0) * (r + 1)) / band.rows;
			for (let i = 0; i < nu; i++) {
				const ua = i / nu;
				const ub = (i + 1) / nu;
				const P = [f(ua, va), f(ub, va), f(ub, vb), f(ua, vb)];
				const t = [
					uvIn(band.s, ua * ur + uo, (r / band.rows) * vk),
					uvIn(band.s, ub * ur + uo, (r / band.rows) * vk),
					uvIn(band.s, ub * ur + uo, ((r + 1) / band.rows) * vk),
					uvIn(band.s, ua * ur + uo, ((r + 1) / band.rows) * vk),
				];
				m.quad(P[0], P[1], P[2], P[3], t[0], t[1], t[2], t[3]);
				if (inner) {
					const Q = [
						P[0].sub(normal(ua, va).mul(thick)),
						P[1].sub(normal(ub, va).mul(thick)),
						P[2].sub(normal(ub, vb).mul(thick)),
						P[3].sub(normal(ua, vb).mul(thick)),
					];
					m.quad(Q[3], Q[2], Q[1], Q[0], t[3], t[2], t[1], t[0]);
				}
			}
		}
		v0 = band.to;
	}
}

/** Tube along points; radius may vary. Closed = a loop; open ends are capped by a point. */
function tube(m: Soup, pts: Vector3[], radius: number | ((t: number) => number), closed = false, seg = 5, strip: Strip = "gold", uRate = 0.5): void {
	const n = pts.size();
	const at = (i: number) => (closed ? pts[((i % n) + n) % n] : pts[math.clamp(i, 0, n - 1)]);
	const rings: Vector3[][] = [];
	const lens: number[] = [];
	let len = 0;
	let side = Vector3.zero;
	const count = closed ? n + 1 : n;
	for (let i = 0; i < count; i++) {
		const tan = at(i + 1).sub(at(i - 1));
		const t = tan.Magnitude < 1e-6 ? Vector3.yAxis : tan.Unit;
		if (side.Magnitude === 0) side = math.abs(t.Y) < 0.9 ? t.Cross(Vector3.yAxis) : t.Cross(Vector3.xAxis);
		side = side.sub(t.mul(side.Dot(t))).Unit;
		const other = t.Cross(side);
		const r = typeIs(radius, "number") ? radius : radius(i / (count - 1));
		const ring: Vector3[] = [];
		for (let k = 0; k <= seg; k++) {
			const a = ((k % seg) / seg) * 2 * PI;
			ring.push(at(i).add(side.mul(cos(a) * r)).add(other.mul(sin(a) * r)));
		}
		rings.push(ring);
		if (i > 0) len += at(i).sub(at(i - 1)).Magnitude;
		lens.push(len);
	}
	if (closed) rings[count - 1] = rings[0]; // exact seam
	const from = m.p.size();
	for (let i = 0; i < count - 1; i++) {
		for (let k = 0; k < seg; k++) {
			const va = k / seg;
			const vb = (k + 1) / seg;
			const ua = lens[i] * uRate;
			const ub = lens[i + 1] * uRate;
			m.quad(rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k], uvIn(strip, ua, va), uvIn(strip, ua, vb), uvIn(strip, ub, vb), uvIn(strip, ub, va));
		}
	}
	if (!closed) {
		const z = uvIn(strip, 0, 0.5);
		for (let k = 0; k < seg; k++) {
			m.tri(pts[0], rings[0][k + 1], rings[0][k], z, z, z);
			m.tri(pts[n - 1], rings[count - 1][k], rings[count - 1][k + 1], z, z, z);
		}
	}
	// Outward test on the first ring segment.
	if (m.p.size() > from) {
		const a = m.p[from];
		const nrm = m.p[from + 1].sub(a).Cross(m.p[from + 2].sub(a));
		if (nrm.Dot(a.sub(at(0))) < 0) m.flip(from, m.p.size());
	}
}

/** Ridged blade (feather, horn, spike): diamond section along a curve, `flat` = the thin direction. */
function blade(m: Soup, pts: Vector3[], width: (t: number) => number, thick: number, flat: Vector3, strip: Strip = "gold"): void {
	m.solid(() => {
		const n = pts.size();
		const ring = (i: number): Vector3[] => {
			const t = pts[math.min(i + 1, n - 1)].sub(pts[math.max(i - 1, 0)]).Unit;
			const nn = flat.sub(t.mul(flat.Dot(t))).Unit;
			const sd = t.Cross(nn);
			const w = width(i / (n - 1));
			const h = thick * math.min(1, w * 12);
			return [pts[i].add(sd.mul(w)), pts[i].add(nn.mul(h)), pts[i].sub(sd.mul(w)), pts[i].sub(nn.mul(h))];
		};
		for (let i = 0; i < n - 1; i++) {
			const A = ring(i);
			const B = ring(i + 1);
			for (let k = 0; k < 4; k++) {
				const j = (k + 1) % 4;
				const u = i / n;
				m.quad(A[k], A[j], B[j], B[k], uvIn(strip, u, k / 4), uvIn(strip, u, j / 4 + (j === 0 ? 1 : 0)), uvIn(strip, u + 1 / n, j / 4 + (j === 0 ? 1 : 0)), uvIn(strip, u + 1 / n, k / 4));
			}
		}
	});
}

/** One step of a plate profile: distance in from the outline, height off the surface, material of the band that ends here. */
type Step = [number, number, Strip?];
type Bend = (x: number, y: number, h: number) => Vector3;

/**
 * Bevelled plate over a star-shaped outline (2D, about its centre (cx, cy)): rings inset along `steps`, then a domed cap.
 * bend maps (x, y, height) to space. capRings > 1 subdivides the cap so that it follows a curved bend.
 */
function plate(m: Soup, outline: Vector2[], centre: Vector2, steps: Step[], cap: Strip, dome: number, bend: Bend, capRings = 1, capU = 1, capC = 0.125): void {
	m.solid(() => {
		const n = outline.size();
		const ring = (d: number, h: number) =>
			outline.map((q) => {
				const v = q.sub(centre);
				const k = math.max(0, 1 - d / v.Magnitude);
				return { q: centre.add(v.mul(k)), h };
			});
		const P = (e: { q: Vector2; h: number }) => bend(e.q.X, e.q.Y, e.h);
		let size = 0;
		for (const q of outline) size = math.max(size, math.abs(q.Y - centre.Y));
		for (let s = 1; s < steps.size(); s++) {
			const A = ring(steps[s - 1][0], steps[s - 1][1]);
			const B = ring(steps[s][0], steps[s][1]);
			const strip = steps[s][2] ?? "gold";
			let len = 0;
			for (let i = 0; i < n; i++) {
				const j = (i + 1) % n;
				const l = outline[j].sub(outline[i]).Magnitude;
				const ua = len * 1.1;
				const ub = (len + l) * 1.1;
				len += l;
				m.quad(P(A[i]), P(A[j]), P(B[j]), P(B[i]), uvIn(strip, ua, 0.05), uvIn(strip, ub, 0.05), uvIn(strip, ub, 0.95), uvIn(strip, ua, 0.95));
			}
		}
		const last = steps[steps.size() - 1];
		const k = cap === "red" ? math.min(1 / RED_V, 0.5 / size) : math.min(0.5, 0.5 / size);
		const uvOf = (q: Vector2) => uvIn(cap, (q.X - centre.X) * k * (cap === "red" ? RED_V / RED_U : 0.246 * capU) + capC, 0.5 - (q.Y - centre.Y) * k);
		const base = ring(last[0], last[1]);
		const capAt = (f: number) => base.map((e) => ({ q: centre.add(e.q.sub(centre).mul(f)), h: last[1] + dome * (1 - f * f) }));
		for (let r = 0; r < capRings; r++) {
			const A = capAt(1 - r / capRings);
			const B = capAt(1 - (r + 1) / capRings);
			for (let i = 0; i < n; i++) {
				const j = (i + 1) % n;
				m.quad(P(A[i]), P(A[j]), P(B[j]), P(B[i]), uvOf(A[i].q), uvOf(A[j].q), uvOf(B[j].q), uvOf(B[i].q));
			}
		}
	});
}

/** Body of revolution about cf's Y axis. profile = [radius, height, strip of the band that ends here]. seg 6 = hexagon. */
function lathe(m: Soup, cf: CFrame, profile: Step[], seg: number, uRep = 1, turn = 0): void {
	m.solid(() => {
		for (let s = 1; s < profile.size(); s++) {
			const [r0, h0] = profile[s - 1];
			const [r1, h1] = profile[s];
			const strip = profile[s][2] ?? "gold";
			for (let i = 0; i < seg; i++) {
				const a = ((i % seg) / seg) * 2 * PI + turn;
				const b = (((i + 1) % seg) / seg) * 2 * PI + turn;
				const pt = (r: number, h: number, g: number) => cf.PointToWorldSpace(V3(r * cos(g), h, r * sin(g)));
				const ua = (i / seg) * uRep;
				const ub = ((i + 1) / seg) * uRep;
				m.quad(pt(r0, h0, a), pt(r0, h0, b), pt(r1, h1, b), pt(r1, h1, a), uvIn(strip, ua, 0), uvIn(strip, ub, 0), uvIn(strip, ub, 1), uvIn(strip, ua, 1));
			}
		}
	});
}

/** Frame at `pos` whose Y axis points along `axis` and whose Z axis is kept near `down` (so hexagons sit straight). */
function facing(pos: Vector3, axis: Vector3, ref = Vector3.yAxis): CFrame {
	const y = axis.Unit;
	let x = ref.Cross(y);
	if (x.Magnitude < 0.01) x = Vector3.xAxis;
	x = x.sub(y.mul(x.Dot(y))).Unit;
	return CFrame.fromMatrix(pos, x, y);
}
const bez = (a: Vector3, b: Vector3, c: Vector3, t: number) => a.Lerp(b, t).Lerp(b.Lerp(c, t), t);
function curve(a: Vector3, b: Vector3, c: Vector3, n: number): Vector3[] {
	const out: Vector3[] = [];
	for (let i = 0; i <= n; i++) out.push(bez(a, b, c, i / n));
	return out;
}
function along(f: (t: number) => Vector3, n: number): Vector3[] {
	const out: Vector3[] = [];
	for (let i = 0; i <= n; i++) out.push(f(i / n));
	return out;
}
const v2 = (x: number, y: number) => new Vector2(x, y);
function polygon(n: number, r: number, turn: number, cx = 0, cy = 0): Vector2[] {
	const out: Vector2[] = [];
	for (let i = 0; i < n; i++) out.push(new Vector2(cx + r * cos((i / n) * 2 * PI + turn), cy + r * sin((i / n) * 2 * PI + turn)));
	return out;
}
/** Superellipse direction: front is -Z at angle 0, +X at 90 degrees. p < 1 is boxier. */
function boxy(a: number, rx: number, rz: number, p: number): LuaTuple<[number, number]> {
	const s = sin(a);
	const c = cos(a);
	return $tuple(rx * math.sign(s) * math.abs(s) ** p, -rz * math.sign(c) * math.abs(c) ** p);
}
/** Superellipse by true polar angle (no bunching at the axes): same orientation as boxy, n > 2 is boxier. */
function polar(a: number, rx: number, rz: number, n: number): LuaTuple<[number, number]> {
	const s = sin(a);
	const c = cos(a);
	const k = ((math.abs(s) / rx) ** n + (math.abs(c) / rz) ** n) ** (-1 / n);
	return $tuple(k * s, -k * c);
}
const loop = (rx: number, rz: number, y: number, p: number, n: number, cz = 0) =>
	along((t) => {
		const [x, z] = boxy(t * 2 * PI, rx, rz, p);
		return V3(x, y, z + cz);
	}, n).filter((_, i) => i < n);

/** Raised gold rim then a recessed enamel or lacquer field: the standard plate edge. w = rim width. */
const edge = (w: number, h: number, trim: Strip = "gold"): Step[] => [
	[0, -0.03],
	[0, h * 0.55, trim === "gold" ? "dgold" : trim],
	[w * 0.3, h, trim === "gold" ? "hi" : trim],
	[w * 0.7, h, trim],
	[w, h * 0.62, trim === "gold" ? "dgold" : trim],
];
/** Hexagonal gold setting with a cut gem in it: dark girdle, bright table, one catch-light facet. */
function gemBoss(m: Soup, cf: CFrame, r: number): void {
	lathe(m, cf, [[r * 1.25, -0.04], [r * 1.25, r * 0.22], [r * 1.12, r * 0.4], [r * 0.98, r * 0.4], [r * 0.82, r * 0.2]], 6);
	m.solid(() => {
		const at = (k: number, h: number, i: number) => cf.PointToWorldSpace(V3(r * k * cos((i % 6) * PI / 3), r * h, r * k * sin((i % 6) * PI / 3)));
		const c = cf.PointToWorldSpace(V3(0, r * 0.72, 0));
		for (let i = 0; i < 6; i++) {
			const lit = i === 4 ? 0.18 : i % 2 === 0 ? 0 : -0.06;
			const v = (x: number) => uvIn("gem", 0.5, x + lit);
			m.quad(at(0.86, 0.1, i), at(0.86, 0.1, i + 1), at(0.52, 0.64, i + 1), at(0.52, 0.64, i), v(0.1), v(0.1), v(0.5), v(0.5));
			m.tri(at(0.52, 0.64, i), at(0.52, 0.64, i + 1), c, v(0.6), v(0.6), v(0.72));
		}
	});
}
function rivet(m: Soup, pos: Vector3, axis: Vector3, r: number): void {
	lathe(m, facing(pos, axis), [[r, -0.01], [r * 0.85, r * 0.5], [0, r * 0.8]], 6);
}

/**
 * While an "inlay_" piece is built, the legendary builders also lay their thin inlay lines into this soup (the piece's own soup);
 * their armour goes into a throwaway soup then. The inlay pieces are neon (attach: ice on the wolf, jade on the tortoise), so the lines glow. Legendary only.
 */
let glow: Soup | undefined;
function inlayOf(build: (m: Soup) => void): (m: Soup) => void {
	return (m) => {
		glow = m;
		build(new Soup());
		glow = undefined;
	};
}

// ---------------------------------------------------------------------------------------------------------------------
// Pieces (right side)
// ---------------------------------------------------------------------------------------------------------------------
/** A snake's head (wolfSnout rings): broad, flat and wedge-shaped. */
const SNAKE: Rings = [[0, 0, 0.3, 0.12], [-0.16, -0.01, 0.3, 0.115], [-0.32, -0.03, 0.24, 0.1], [-0.46, -0.05, 0.15, 0.08], [-0.54, -0.06, 0.1, 0.06]];
const SNAKE_K = 0.66;
/** The crest snake's head (Head space): above the brow, glaring forward and a little down. */
const SNAKE_HEAD = CFrame.lookAt(V3(0, 1.66, -0.18), V3(0, 1.66 - 0.4, -1.2));
/** The crest snake: one and a half coils round the crown, then the neck rising to its head. */
function snakeCoil(): Vector3[] {
	const pts: Vector3[] = [];
	for (let i = 0; i <= 24; i++) {
		const q = i / 24;
		const a = rad(90) + q * 1.5 * 2 * PI;
		const r = 0.27 - 0.07 * q;
		pts.push(V3(r * cos(a), 0.98 + 0.16 * q, r * sin(a) + 0.04));
	}
	const e = pts[pts.size() - 1];
	const neck = SNAKE_HEAD.PointToWorldSpace(V3(0, -0.01, 0.07));
	for (const p of curve(e, e.Lerp(neck, 0.5).add(V3(0, 0.12, 0.12)), neck, 8)) if (p !== e) pts.push(p);
	return pts;
}
/** The legendary's eye slits (Head space): the crest snake's two angry eyes. */
export function tortoiseEyeSlits(): [Vector3, Vector3][] {
	return [-1, 1].map((s) => snoutSlit(SNAKE_HEAD, SNAKE_K, s, 1.15, false, SNAKE));
}
/** The legendary's skirt: four overlapping rows of splints, longer than the gold tier's. */
const tortoiseSkirt = (m: Soup) => tasset(m, 4, 5, 0.6, 0.4);
function helm(m: Soup): void {
	// Bowl with gold ribs.
	const bowl = (phi: number, th: number) => {
		const c = cos(th) ** 0.75;
		return V3(0.665 * c * sin(phi), 0.4 + 0.5 * sin(th), -0.685 * c * cos(phi));
	};
	sheet(m, (u, v) => bowl(-u * 2 * PI, (v * PI) / 2), 26, [{ to: 1, rows: 7, s: "red", ur: 3 }], 0.03, false);
	for (let i = 0; i < 8; i++) {
		const phi = (i / 8) * 2 * PI;
		tube(m, along((t) => bowl(phi, t * 1.5), 7), i % 2 === 0 ? 0.04 : 0.026);
	}
	// Brow band.
	const ringAt = (r: number, y: number): [number, number] => [r, y];
	lathe(m, new CFrame(0, 0, 0), [ringAt(0.6, 0.31), ringAt(0.71, 0.3), ringAt(0.745, 0.33), ringAt(0.71, 0.36), [0.7, 0.5, "fil"], ringAt(0.735, 0.53), ringAt(0.71, 0.56), ringAt(0.6, 0.56)], 40, 3);
	// Forehead plate and gem.
	const tilt = new CFrame(0, 0.62, -0.745).mul(CFrame.Angles(rad(10), 0, 0));
	const shield = [new Vector2(0, -0.3), new Vector2(0.17, -0.24), new Vector2(0.31, 0.02), new Vector2(0.19, 0.3), new Vector2(0, 0.34), new Vector2(-0.19, 0.3), new Vector2(-0.31, 0.02), new Vector2(-0.17, -0.24)].map((q) => q.mul(0.75));
	plate(m, shield, new Vector2(0, 0), [...edge(0.04, 0.06), [0.06, 0.06, "black"], [0.09, 0.07, "black"]], "red", 0.02, (x, y, h) => tilt.PointToWorldSpace(V3(x, y, -h + 0.3 * x * x * 2)), 1);
	gemBoss(m, facing(tilt.PointToWorldSpace(V3(0, 0.02, -0.085)), tilt.LookVector), 0.08);
	// Wing crests: layered round-tipped feathers over crimson and black coverts.
	let from = m.p.size();
	const flat = V3(0.84, 0.1, -0.53);
	const feather = (root: Vector3, mid: Vector3, tip: Vector3, w: number, strip: Strip) => {
		// Points crowd towards the tip, which keeps it round.
		const warp = (t: number) => 1 - (1 - t) ** 1.8;
		const pts = along((t) => bez(root, mid, tip, warp(t)), 8);
		blade(m, pts, (t) => w * (0.6 + 0.4 * math.min(1, warp(t) * 2.5)) * math.sqrt(math.max(0.002, 1 - math.max(0, (warp(t) - 0.82) / 0.18) ** 2)), 0.028, flat, strip);
		// Engraved shaft on both faces.
		if (strip === "gold") for (const q of [-1, 1]) tube(m, pts.filter((_, i) => i > 1 && i < 6).map((p) => p.add(flat.Unit.mul(q * 0.027))), 0.011, false, 4, "dgold");
	};
	const tips = [V3(1.08, 1.34, 0.32), V3(1.18, 1.14, 0.5), V3(1.22, 0.92, 0.64), V3(1.2, 0.7, 0.72), V3(1.12, 0.5, 0.74)];
	tips.forEach((tip, i) => {
		const root = V3(0.72, 0.52 - i * 0.045, 0.02 + i * 0.05).add(flat.mul(-0.03 * i));
		const far = tip.add(flat.mul(-0.03 * i));
		feather(root, root.Lerp(far, 0.5).add(V3(0.07, -0.05, -0.02)), far, 0.1, "gold");
		const short = root.Lerp(far, 0.5);
		if (i < 4) feather(root.add(flat.mul(0.05)), root.Lerp(short, 0.5).add(V3(0.05, -0.02, 0)).add(flat.mul(0.05)), short.add(flat.mul(0.05)), 0.085, i % 2 === 0 ? "plain" : "black");
	});
	lathe(m, facing(V3(0.68, 0.43, 0), Vector3.xAxis), [[0.23, -0.02], [0.23, 0.06], [0.19, 0.1], [0.15, 0.07], [0.14, 0.07, "red"], [0, 0.13, "red"]], 6);
	m.mirror(from, true);
	// Crown: a hexagonal scute ringed by a coiled snake of black scaled lacquer with a gold belly line, rising into a head that
	// glares forward; its angry jade eyes are lit by the legend fx (tortoiseEyeSlits).
	lathe(m, new CFrame(0, 0.86, 0), [[0.27, -0.06], [0.27, 0.02], [0.23, 0.06], [0.17, 0.06], [0.15, 0.1, "black"], [0, 0.12, "black"]], 6, 1, PI / 6);
	const coil = snakeCoil();
	tube(m, coil, (t) => 0.11 - 0.035 * t, false, 8, "red", 1.6);
	tube(m, coil.map((p, i) => p.add(V3(0, 0.1 - 0.03 * (i / (coil.size() - 1)), 0))), 0.016, false, 4, "gold");
	wolfSnout(m, SNAKE_HEAD, SNAKE_K, 1, 0.34, false, 0, true, false, SNAKE, 1.15, "red");
	if (glow) {
		for (const s of [-1, 1]) tube(glow, along((q) => {
			const a = s * rad(24 + 80 * q);
			return V3(0.716 * sin(a), 0.43, -0.716 * cos(a));
		}, 16), 0.012, false, 4);
	}
	// Lamellar neck curtain, open at the face.
	const A0 = rad(62);
	const A1 = rad(298);
	const curtain: Surface = (u, v) => {
		const a = A1 + (A0 - A1) * u;
		const back = math.sin(((a - A0) / (A1 - A0)) * PI);
		const r = 0.69 + 0.03 * v + 0.16 * v * v * (0.4 + 0.6 * back) + 0.12 * v ** 5;
		return V3(r * sin(a), 0.36 - v * (0.74 + 0.1 * back), -r * cos(a));
	};
	sheet(m, curtain, 20, [{ to: 0.28, rows: 2, s: "lam", ur: 1.25 }, { to: 0.56, rows: 2, s: "lam", ur: 1.25, uo: 1 / 32 }, { to: 0.84, rows: 2, s: "lam", ur: 1.25 }, { to: 1, rows: 2, s: "fil", ur: 6 }], 0.04);
	const rim: Vector3[] = [];
	for (let i = 0; i <= 6; i++) rim.push(curtain(0, i / 6));
	for (let i = 1; i <= 24; i++) rim.push(curtain(i / 24, 1));
	for (let i = 5; i >= 0; i--) rim.push(curtain(1, i / 6));
	tube(m, rim, 0.04);
}

const SHELL_Y = [1.18, 0.95, 0.6, 0.1, -0.4, -0.8, -1.14];
const SHELL_X = [0.92, 0.99, 1.02, 1.02, 0.96, 0.88, 0.8];
const SHELL_Z = [0.61, 0.66, 0.69, 0.68, 0.63, 0.6, 0.54];
function shellAt(y: number): LuaTuple<[number, number]> {
	for (let i = 0; i < SHELL_Y.size() - 1; i++) {
		if (y >= SHELL_Y[i + 1]) {
			const t = math.clamp((y - SHELL_Y[i]) / (SHELL_Y[i + 1] - SHELL_Y[i]), 0, 1);
			return $tuple(SHELL_X[i] + (SHELL_X[i + 1] - SHELL_X[i]) * t, SHELL_Z[i] + (SHELL_Z[i + 1] - SHELL_Z[i]) * t);
		}
	}
	return $tuple(SHELL_X[SHELL_X.size() - 1], SHELL_Z[SHELL_Z.size() - 1]);
}
/** Front of the cuirass, h studs proud of it. */
const chestBend: Bend = (x, y, h) => {
	const [sx, sz] = shellAt(y);
	const q = math.min(0.985, math.abs(x) / (sx + 0.02));
	return V3(x, y, -sz * (1 - q ** 5) ** 0.2 - h);
};
/**
 * Domed tortoise carapace: hexagons of a regular grid wrapped on a dome, so they are largest in the middle and shrink to the rim.
 * place(x, y, h): x, y in -1..1 over the dome's face. rings = 1 gives 7 scutes, 2 gives 19.
 */
function carapace(m: Soup, rings: number, place: Bend, trim: number, gemR: number): void {
	const span = (rings * math.sqrt(3) + 1) * 1.0;
	const wrap = (q: Vector2) => {
		const d = q.Magnitude / span;
		return d < 1e-4 ? q : q.Unit.mul(sin(math.min(d, 1) * 1.32) / sin(1.32));
	};
	for (let a = -rings; a <= rings; a++) {
		for (let b = -rings; b <= rings; b++) {
			if (math.abs(a + b) > rings) continue;
			const c = new Vector2(a * 1.5, (b + a / 2) * math.sqrt(3));
			const outline: Vector2[] = [];
			for (let i = 0; i < 6; i++) {
				const p = c.add(new Vector2(cos((i * PI) / 3), sin((i * PI) / 3)).mul(0.985));
				const n = c.add(new Vector2(cos(((i + 1) * PI) / 3), sin(((i + 1) * PI) / 3)).mul(0.985));
				if (rings > 1) outline.push(wrap(p));
				else outline.push(wrap(p), wrap(p.add(n).div(2)));
			}
			let mid = Vector2.zero;
			for (const q of outline) mid = mid.add(q);
			mid = mid.div(outline.size());
			const size = outline[0].sub(mid).Magnitude;
			const w = math.min(trim, size * 0.3);
			plate(m, outline, mid, [[0, -0.03], [0, 0.03], [w, 0.045], [w * 2.2, 0.06, "black"]], "black", size * 0.22, place, 1);
			if (a === 0 && b === 0 && gemR > 0) {
				const o = place(0, 0, rings > 1 ? 0.07 : 0.03);
				gemBoss(m, facing(o, place(0, 0, 0.5).sub(o)), gemR);
			}
		}
	}
}

/** The chest emblem: x, y in -1..1 over a tall egg, broad end up. */
const HERO_Y = 0.25;
const heroPlace: Bend = (x, y, h) => chestBend(x * (0.54 + 0.035 * y), HERO_Y + y * 0.7, 0.13 + 0.19 * math.sqrt(math.max(0, 1 - 0.95 * (x * x + y * y))) + h);

/** A tortoise's back seen from above: three scutes down the spine, four either side, a scalloped rim; gold shows in the seams. */
function emblem(m: Soup): void {
	const E = (deg: number, k: number) => new Vector2(k * cos(rad(deg)), k * sin(rad(deg)));
	const ring = (u: number, k: number, h: number) => {
		const q = E(u * 360, k);
		return heroPlace(q.X, q.Y, h);
	};
	const rim = (u: number, h: number) => ring(u, 1 + 0.055 * math.abs(sin(u * 18 * PI)), h);
	sheet(m, (u, v) => ring(u, 0.89 * math.max(v, 0.02), 0), 40, [{ to: 1, rows: 4, s: "gold", ur: 1 }], 0.02, false);
	// One unbroken rim: crimson band, scalloped gold edge, and a wall down to the breastplate.
	sheet(m, (u, v) => ring(u, 0.88, 0.01).Lerp(rim(u, 0.01), v), 72, [{ to: 1, rows: 1, s: "plain", ur: 1 }], 0.02, false);
	sheet(m, (u, v) => rim(u, 0.01 - 0.16 * v), 72, [{ to: 1, rows: 1, s: "dgold", ur: 1 }], 0.02);
	tube(m, along((t) => rim(t, 0.015), 108).filter((_, i) => i < 108), 0.036, true, 5);
	tube(m, along((t) => ring(t, 0.88, 0.015), 40).filter((_, i) => i < 40), 0.018, true, 4);
	const scute = (o: Vector2[]) => {
		let mid = Vector2.zero;
		for (const q of o) mid = mid.add(q);
		mid = mid.div(o.size());
		// Growth rings: terraces with a groove between them.
		let near = 1;
		for (const q of o) near = math.min(near, q.sub(mid).Magnitude);
		const g = math.min(1, near / 0.32);
		plate(m, o, mid, [[0, -0.02, "black"], [0.028, -0.02, "black"], [0.04, 0.035, "black"], [0.1 * g, 0.05, "black"], [0.11 * g, 0.022, "dgold"], [0.125 * g, 0.055, "plain"], [0.2 * g, 0.07, "plain"], [0.21 * g, 0.045, "black"], [0.225 * g, 0.075, "plain"]], "red", 0.02, heroPlace, 1);
	};
	const v = (x: number, y: number) => new Vector2(x, y);
	const spine = [v(0.2, 0.82), v(0.42, 0.54), v(0.27, 0.27), v(0.42, 0), v(0.27, -0.27), v(0.42, -0.54), v(0.2, -0.82)];
	for (let k = 0; k < 3; k++) {
		const r = [spine[k * 2], spine[k * 2 + 1], spine[k * 2 + 2]];
		scute([...r, v(-r[2].X, r[2].Y), v(-r[1].X, r[1].Y), v(-r[0].X, r[0].Y)]);
	}
	const sides = [
		[spine[0], spine[1], E(40, 0.86), E(54, 0.86), E(66, 0.86), E(77, 0.85)],
		[spine[1], spine[2], spine[3], E(0, 0.86), E(13, 0.86), E(27, 0.86), E(40, 0.86)],
	];
	for (const side of sides) {
		for (const fy of [1, -1]) for (const fx of [1, -1]) scute(side.map((q) => v(q.X * fx, q.Y * fy)));
	}
	// Ruby at the collar.
	const at = facing(chestBend(0, 1.03, 0.12), V3(0, 0.2, -1));
	lathe(m, at, [[0.21, -0.14], [0.21, 0.03, "dgold"], [0.19, 0.06, "hi"], [0.15, 0.06], [0.13, 0.03, "dgold"]], 6);
	gemBoss(m, at.mul(new CFrame(0, 0.04, 0)), 0.11);
}


function torso(m: Soup): void {
	const shell: Surface = (u, v) => {
		const y = 1.18 - v * 2.32;
		const [sx, sz] = shellAt(y);
		const [x, z] = boxy(u * 2 * PI + PI, sx, sz, 0.4);
		return V3(x, y, z);
	};
	sheet(m, shell, 40, [{ to: 0.5, rows: 5, s: "red", ur: 4 }, { to: 1, rows: 4, s: "black", ur: 2 }], 0.03, false);
	{
		const [sx, sz] = shellAt(-1.12);
		tube(m, loop(sx, sz, -1.12, 0.4, 40), 0.05, true);
		tube(m, along((t) => V3(0.66 * sin(t * 2 * PI), 1.3 - 0.07 * cos(t * 2 * PI), -0.66 * cos(t * 2 * PI) - 0.02), 32).filter((_, i) => i < 32), 0.05, true);
		tube(m, loop(0.64, 0.54, 1.24, 0.8, 30), 0.1, true, 8, "plain", 0.8);
	}
	// Breast plates.
	const from = m.p.size();
	const breast = [
		new Vector2(0.04, 1.02), new Vector2(0.4, 1.06), new Vector2(0.72, 0.98), new Vector2(0.88, 0.72), new Vector2(0.9, 0.36), new Vector2(0.8, 0.0), new Vector2(0.52, -0.2), new Vector2(0.24, -0.2), new Vector2(0.04, -0.1), new Vector2(0.04, 0.5),
	];
	plate(m, breast, new Vector2(0.46, 0.44), edge(0.05, 0.08, "black"), "red", 0.05, chestBend, 3);
	for (const [x, y] of [[0.7, 0.86], [0.78, 0.2]]) rivet(m, chestBend(x, y, 0.1), V3(0.2, 0, -1), 0.05);
	m.mirror(from, true);
	if (glow) {
		const c = new Vector2(0.46, 0.44);
		const line: Vector3[] = [];
		const n = breast.size();
		for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) {
			const q = breast[i].Lerp(breast[(i + 1) % n], j / 3);
			const v = q.sub(c);
			const f = 0.76;
			const g = math.min(1, f / math.max(0.2, 1 - 0.05 / math.max(0.06, v.Magnitude)));
			const at = c.add(v.mul(f));
			line.push(chestBend(at.X, at.Y, 0.05 + 0.05 * (1 - g * g) + 0.014));
		}
		const g0 = glow.p.size();
		tube(glow, line, 0.012, true, 4);
		glow.mirror(g0, true);
	}
	emblem(m);
	// Lamellar belly: rows of real plates, each over the next one down.
	for (let row = 3; row >= 0; row--) {
		const top = 0.06 - row * 0.285;
		const cols = row % 2 === 0 ? 13 : 12;
		for (let c = 0; c < cols; c++) {
			const a = (c - (cols - 1) / 2) * rad(16.5);
			const o = [v2(-1, 0), v2(-1, -0.28), v2(-0.62, -0.4), v2(0, -0.44), v2(0.62, -0.4), v2(1, -0.28), v2(1, 0)];
			const on: Bend = (x, y, h) => {
				const ang = a + x * rad(8.1);
				// The top row sinks towards the sides, for a rounded upper edge.
				const yy = top + y - (row === 0 ? 0.24 * math.clamp((math.abs(ang) - rad(28)) / rad(50), 0, 1) ** 1.6 : 0);
				const [sx, sz] = shellAt(yy);
				const [px, pz] = polar(ang, sx, sz, 5);
				const out = 0.012 + h - y * 0.12;
				const d = V3(px / sx, 0, pz / sz).Unit;
				return V3(px, yy, pz).add(d.mul(out));
			};
			plate(m, o, v2(0, -0.2), [[0, -0.02, "dgold"], [0, 0.032, "gold"], [0.05, 0.026, "gold"]], "black", 0.02, on, 1);
		}
	}
}

function waist(m: Soup): void {
	const belt: Surface = (u, v) => {
		const [x, z] = boxy(u * 2 * PI + PI, 0.93, 0.68, 0.55);
		return V3(x, 0.17 - v * 0.32, z - 0.04);
	};
	sheet(m, belt, 36, [{ to: 1, rows: 1, s: "fil", ur: 5 }], 0.03, false);
	tube(m, loop(0.94, 0.69, 0.17, 0.55, 40, -0.04), 0.045, true);
	tube(m, loop(0.94, 0.69, -0.15, 0.55, 40, -0.04), 0.045, true);
	// Buckle and side bosses.
	const bk = facing(V3(0, 0.01, -0.72), V3(0, 0, -1));
	lathe(m, bk, [[0.36, -0.06], [0.36, 0.07], [0.32, 0.12], [0.28, 0.12], [0.26, 0.08], [0.17, 0.11, "fil"]], 6, 2);
	gemBoss(m, bk.mul(new CFrame(0, 0.1, 0)), 0.13);
	const from = m.p.size();
	lathe(m, facing(V3(0.56, 0.01, -0.7), V3(0.12, 0, -1)), [[0.17, -0.04], [0.17, 0.05], [0.14, 0.08], [0.11, 0.05], [0, 0.09, "red"]], 6);
	m.mirror(from, true);
	// Short tabard.
	const tab = [new Vector2(-0.24, -0.12), new Vector2(-0.27, -0.5), new Vector2(-0.2, -0.8), new Vector2(0, -1.02), new Vector2(0.2, -0.8), new Vector2(0.27, -0.5), new Vector2(0.24, -0.12)];
	plate(m, tab, new Vector2(0, -0.48), edge(0.065, 0.06), "red", 0.03, (x, y, h) => V3(x, y, -0.7 - h + 0.12 * (y + 0.12) + 0.4 * x * x), 2);
}

function shoulder(m: Soup, crest: boolean, shell = false): void {
	const J = V3(-0.26, 0.45, -0.02).add(crest ? V3(1.2, 0.33, 0.1) : Vector3.zero); // shoulder joint, in the upper arm's or the chest's space
	const lames: [Vector3, Vector3, Vector3, number][] = [
		[V3(0.15, -0.16, 0), V3(0.7, -0.14, 0), V3(0.69, -0.52, 0), 0.48],
		[V3(0.1, 0.06, 0), V3(0.79, 0.1, 0), V3(0.79, -0.22, 0), 0.53],
		[V3(-0.04, 0.5, 0), V3(0.76, 0.5, 0), V3(0.73, 0.22, 0), 0.56],
		[V3(-0.11, 0.57, 0), V3(0.72, 0.58, 0), V3(1.12, 0.7, 0), 0.6],
	];
	lames.forEach(([a, b, c, rz], k) => {
		if (k >= 2 !== crest) return;
		const f: Surface = (u, v) => {
			const phi = (u * 2 - 1) * rad(82);
			const q = bez(a, b, c, v);
			const s = cos(phi);
			const pull = s ** 0.6;
			const x = a.X - 0.05 + (q.X - a.X + 0.05) * pull;
			const lift = v * v * 0.2 * (1 - s);
			return J.add(V3(x, q.Y - (k === 3 ? 0.34 : 0.26) * (1 - s) - lift, rz * sin(phi) * (0.8 + 0.2 * v)));
		};
		const skin: Strip = k % 2 === 0 ? "black" : "red";
		sheet(m, (u, v) => f(1 - u, v), 14, k === 3 ? [{ to: 0.8, rows: 5, s: skin, ur: 1 }, { to: 1, rows: 1, s: "fil", ur: 3 }] : k % 2 === 0 ? [{ to: 0.4, rows: 2, s: "black", ur: 1 }, { to: 1, rows: 4, s: "inlay", ur: 1 }] : [{ to: 1, rows: 6, s: skin, ur: 1 }], 0.035);
		for (const u of [0.13, 0.87]) {
			const n = f(u + 0.02, 0.86).sub(f(u - 0.02, 0.86)).Cross(f(u, 0.9).sub(f(u, 0.82))).Unit;
			rivet(m, f(u, 0.86).add(n.mul(n.Dot(V3(1, 0.4, 0)) < 0 ? -0.005 : 0.005)), n.Dot(f(u, 0.86).sub(J.sub(V3(0, 0.3, 0)))) < 0 ? n.mul(-1) : n, 0.042);
		}
		tube(m, along((t) => f(0.03 + 0.94 * t, 1), 16), (t) => 0.036 * math.min(1, 0.2 + 8 * math.min(t, 1 - t)), false, 5, k === 1 ? "black" : "gold");
		if (k === 3 && shell) {
			// Great shell pauldron: a domed carapace of seven scutes standing over the top lame, a scalloped gold rim with a wall
			// down to the lame, a jade gem in the middle.
			const C = f(0.5, 0.5);
			const up = V3(0.38, 1, 0).Unit;
			const fwd = Vector3.zAxis;
			const out = fwd.Cross(up).Unit.mul(-1);
			const place: Bend = (x, y, h) => {
				const d = x * x + y * y;
				return C.add(out.mul(x * 0.58)).add(fwd.mul(y * 0.66)).add(up.mul(0.04 + 0.3 * math.sqrt(math.max(0, 1 - 0.85 * d)) + h));
			};
			carapace(m, 1, place, 0.03, 0.07);
			const rimAt = (t: number) => {
				const a = t * 2 * PI;
				const r = 1.02 + 0.05 * math.abs(cos(a * 5));
				return place(r * cos(a), r * sin(a), 0);
			};
			sheet(m, (u, w) => rimAt(u).Lerp(place(0.9 * cos(u * 2 * PI), 0.9 * sin(u * 2 * PI), 0.02), w), 40, [{ to: 1, rows: 1, s: "dgold", ur: 2 }], 0.02, false);
			sheet(m, (u, w) => rimAt(u).sub(up.mul(0.16 * w)), 40, [{ to: 1, rows: 1, s: "black", ur: 2 }], 0.02);
			tube(m, along((t) => rimAt(t), 50).filter((_, i) => i < 50), 0.03, true, 5);
			if (glow) tube(glow, along((t) => place(0.8 * cos(t * 2 * PI), 0.8 * sin(t * 2 * PI), 0.035), 40).filter((_, i) => i < 40), 0.012, true, 4);
		} else if (k === 3) {
			// Upturned claw at the crest of the top lame.
			const tip = f(0.5, 0.9);
			blade(m, curve(tip.sub(V3(0.3, 0.06, 0)), tip.add(V3(0.36, 0.06, 0)), tip.add(V3(0.48, 0.68, 0)), 12), (t) => 0.13 * (1 - t ** 1.5), 0.11, Vector3.zAxis);
			// Collar where the horn leaves the plate.
			const hp = (t: number) => bez(tip.sub(V3(0.3, 0.06, 0)), tip.add(V3(0.36, 0.06, 0)), tip.add(V3(0.48, 0.68, 0)), t);
			lathe(m, facing(hp(0.32), hp(0.36).sub(hp(0.28)), Vector3.zAxis), [[0.09, -0.06], [0.13, -0.05], [0.142, 0], [0.13, 0.05], [0.09, 0.06]], 10);
			// Hexagonal tortoise boss and gem on the top lame.
			const p = f(0.5, 0.42);
			const nrm = f(0.5, 0.5).sub(f(0.5, 0.34)).Cross(f(0.6, 0.42).sub(f(0.4, 0.42)));
			const up = nrm.Y < 0 ? nrm.mul(-1) : nrm;
			const cf = facing(p, up, Vector3.zAxis);
			lathe(m, cf, [[0.34, -0.12], [0.34, 0.05], [0.3, 0.1], [0.25, 0.1], [0.23, 0.06], [0.14, 0.12, "red"]], 6);
			gemBoss(m, cf.mul(new CFrame(0, 0.1, 0)), 0.12);
		}
	});
}

/** The lames that turn with the upper arm. */
function pauldron(m: Soup): void {
	shoulder(m, false);
}
/** Top lame and horn: fixed to the chest, or a raised arm would drive the horn into the head. The legendary wears the shell. */
function crests(m: Soup): void {
	shoulder(m, true, true);
	m.mirror(0, true);
	glow?.mirror(0, true);
}

/** boss = what sits on the outside of the cuff (point, outward, towards the elbow); the default is the hexagonal boss. */
function bracer(m: Soup, boss?: (at: Vector3, out: Vector3, up: Vector3) => void): void {
	const E = V3(-0.16, 0.39, 0);
	const W = V3(0.08, -0.6, -0.23);
	const y = E.sub(W).Unit;
	const x = Vector3.xAxis.sub(y.mul(y.X)).Unit;
	const cf = CFrame.fromMatrix(W, x, y);
	// A closed cuff round the forearm.
	const f: Surface = (u, v) => {
		const a = rad(-90) + u * 2 * PI;
		const k = 1 + 0.02 * v * v;
		const [bx, bz] = polar(a, 0.445 * k, 0.485 * k, 4);
		return cf.PointToWorldSpace(V3(bx, 0.04 + v * 0.7, bz + 0.11));
	};
	sheet(m, (u, v) => f(u, 1 - v), 20, [{ to: 0.8, rows: 2, s: "red", ur: 1.4 }, { to: 1, rows: 1, s: "fil", ur: 5 }], 0.03);
	for (const [v, rr] of [[0, 0.036], [0.2, 0.02], [1, 0.034]]) tube(m, along((t) => f(t, v), 20).filter((_, i) => i < 20), rr, true, 4);
	// Lids, so that no hollow or sleeve shows at either end.
	for (const v of [0.03, 0.97]) {
		const mid = f(0, v).add(f(0.5, v)).div(2);
		const top = v > 0.5 ? mid.add(y.mul(0.22)) : mid;
		sheet(m, (u, w) => f(u, v).Lerp(top, (v > 0.5 ? 0.6 : 0.75) * w), 20, [{ to: 1, rows: 1, s: v > 0.5 ? "plain" : "black", ur: 1 }], 0.01);
	}
	if (boss !== undefined) boss(f(0.5, 0.6), x, y);
	else lathe(m, facing(f(0.5, 0.6), x), [[0.2, -0.05], [0.2, 0.05], [0.17, 0.08], [0.14, 0.05], [0, 0.11, "black"]], 6);
}

function tasset(m: Soup, rows = 3, cols = 5, high = 0.62, pitch = 0.46, boss = true, cap: Strip = "red", allTrim?: Strip): void {
	const A0 = rad(-40);
	const A1 = rad(165);
	const spot = (ang: number, y: number, h: number) => {
		const t = math.clamp((0.95 - y) / 1.6, 0, 1.2);
		const [x, z] = polar(ang, 0.45 + 0.13 * t + h, 0.49 + 0.13 * t + h, 3.4);
		return V3(x + 0.02, y, z);
	};
	sheet(m, (u, v) => spot(A1 + (A0 - A1) * u, 0.95 - v * (1.42 + math.max(0, rows - 3) * pitch), -0.015), 16, [{ to: 1, rows: 4, s: "black", ur: 1 }], 0.03);
	for (let r = rows - 1; r >= 0; r--) {
		const top = 0.9 - r * pitch;
		const last = r === rows - 1;
		for (let c = 0; c < cols; c++) {
			const mid = A0 + ((A1 - A0) * (c + 0.5)) / cols;
			const half = ((A1 - A0) / cols) * 0.5;
			const o: Vector2[] = [
				new Vector2(-1, 0), new Vector2(-1, -0.35), new Vector2(-1, -0.74), new Vector2(-0.5, -0.9), new Vector2(0, -1), new Vector2(0.5, -0.9), new Vector2(1, -0.74), new Vector2(1, -0.35), new Vector2(1, 0), new Vector2(0, 0),
			].map((q) => new Vector2(q.X * 0.22, q.Y * high));
			const trim: Strip = allTrim ?? (last ? "gold" : "black");
			plate(m, o, new Vector2(0, -high * 0.5), [[0, -0.02, trim], [0, 0.035, trim], [0.02, 0.05, trim], [0.04, 0.03, trim]], cap, 0.02, (x, y, h) => spot(mid + (x / 0.22) * half, top + y, 0.02 + h + (-y / high) * 0.08), 1);
			if (glow) tube(glow, along((q) => {
				const y = -0.1 - q * high * 0.72;
				return spot(mid, top + y, 0.02 + 0.062 + (-y / high) * 0.08);
			}, 6), 0.011, false, 4);
		}
	}
	// Knee cop: turns with the thigh and covers its end when the knee bends.
	const cop: Surface = (u, v) => {
		const a = rad(82) * (1 - 2 * u);
		const e = rad(48 - 128 * v);
		return V3(0.45 * sin(a) * cos(e) ** 0.35, -0.8 + 0.44 * sin(e), -0.52 * cos(a) ** 0.6 * cos(e) ** 0.6);
	};
	sheet(m, cop, 12, [{ to: 1, rows: 7, s: "red", ur: 0.6 }], 0.03);
	tube(m, along((t) => cop(t, 0), 12), 0.028);
	if (boss) lathe(m, facing(V3(0, -0.8, -0.5), V3(0, 0, -1)), [[0.27, -0.08], [0.27, 0.05], [0.235, 0.09], [0.2, 0.06], [0.1, 0.1, "black"], [0.08, 0.13], [0, 0.15]], 6);
	else {
		// One hexagonal scute on the knee: bevelled silver rim, black ring, lacquer field with a growth ring.
		const kc = facing(V3(0, -0.8, -0.5), V3(0, 0, -1), Vector3.yAxis);
		lathe(m, kc, [[0.22, -0.08], [0.22, 0.03, "dgold"], [0.2, 0.06, "hi"], [0.165, 0.06], [0.145, 0.035, "dgold"], [0.125, 0.05, "black"], [0.1, 0.06, "red"], [0.085, 0.065, "hi"], [0.07, 0.06, "red"], [0, 0.07, "red"]], 6, 1, PI / 6);
	}
}

function greave(m: Soup, bands: Band[] = [{ to: 0.76, rows: 3, s: "inlay", ur: 1 }, { to: 1, rows: 1, s: "fil", ur: 3 }], snake = false): void {
	// Wraps the shin and both sides (270 degrees); open at the calf, with the rear corners cut low so the knee can fold.
	const f: Surface = (u, v) => {
		const a = rad(135) * (1 - 2 * u);
		const back = math.clamp((math.abs(a) - rad(70)) / rad(65), 0, 1);
		const top = 0.36 - 0.26 * back;
		const h = 0.02 + 0.05 * v * v;
		const [x, z] = polar(a, 0.41 + h, 0.485 + h + 0.05 * math.max(0, cos(a)) ** 4, 4.6);
		return V3(x, top + (-0.36 - top) * v, z);
	};
	sheet(m, f, 24, bands, 0.03);
	const rim: Vector3[] = [];
	for (let i = 0; i <= 3; i++) rim.push(f(0, i / 3));
	for (let i = 1; i <= 24; i++) rim.push(f(i / 24, 1));
	for (let i = 2; i >= 0; i--) rim.push(f(1, i / 3));
	for (let i = 23; i >= 1; i--) rim.push(f(i / 24, 0));
	tube(m, rim, 0.028, true);
	if (snake) {
		// A fine sinuous silver line down the shin (the Black Tortoise's snake), with a row of scale beads along it.
		const at = (v: number) => {
			const u = 0.5 + 0.045 * sin(v * 5.5 * PI);
			const p = f(u, v);
			const n = f(u + 0.01, v).sub(f(u - 0.01, v)).Cross(f(u, v + 0.01).sub(f(u, v - 0.01))).Unit;
			return p.add((n.Z < 0 ? n : n.mul(-1)).mul(0.018));
		};
		const pts = along((t) => at(0.06 + t * 0.66), 40);
		blade(m, pts, (t) => 0.02 * math.min(1, 0.35 + 6 * t) * (1 - 0.45 * t), 0.012, V3(0, 0, -1), "hi");
		for (let i = 1; i < 6; i++) {
			const p = at(0.06 + (i / 6) * 0.66);
			rivet(m, p.add(V3(0, 0, -0.004)), V3(0, 0, -1), 0.026);
		}
	}
}

function boot(m: Soup, toe = true): void {
	// Side guard all round, sole trim, heel plate, ankle band, toe plate.
	const wall: Surface = (u, v) => {
		const a = -u * 2 * PI + PI;
		const heel = math.max(0, -cos(a)) ** 2;
		const [x, z] = polar(a, 0.425, 0.735, 9);
		return V3(x * (1 - 0.03 * v), -0.49 + v * (0.34 + 0.18 * heel), z * (1 - 0.03 * v));
	};
	sheet(m, wall, 24, [{ to: 0.36, rows: 1, s: "dgold", ur: 2 }, { to: 1, rows: 2, s: "red", ur: 2 }], 0.02);
	// Closed upper and shaft, so no bare black shows between the sole guard and the greave.
	const shaft = (u: number, y: number) => {
		const [x, z] = polar(-u * 2 * PI + PI, 0.415, 0.5, 8);
		return V3(x, y, z + 0.23);
	};
	sheet(m, (u, v) => wall(u, 1).Lerp(shaft(u, 0.06), v), 24, [{ to: 1, rows: 2, s: "plain", ur: 2 }], 0.02, false);
	sheet(m, (u, v) => shaft(u, 0.06 + 0.2 * v), 24, [{ to: 1, rows: 1, s: "plain", ur: 2 }], 0.02, false);
	tube(m, along((t) => wall(t, 0.36), 24).filter((_, i) => i < 24), 0.045, true, 4);
	tube(m, along((t) => wall(t, 1), 24).filter((_, i) => i < 24), 0.024, true, 4);
	tube(m, along((t) => {
		const [x, z] = polar(t * 2 * PI, 0.42, 0.5, 4);
		return V3(x, 0.1 + 0.04 * cos(t * 2 * PI), z + 0.22);
	}, 24).filter((_, i) => i < 24), 0.05, true, 4);
	if (!toe) return;
	lathe(m, facing(V3(0, -0.17, 0.71), V3(0, 0, 1)), [[0.2, -0.06], [0.2, 0.03], [0.17, 0.06], [0.14, 0.03], [0, 0.07, "black"]], 6);
	const cf = CFrame.fromMatrix(V3(0, -0.09, -0.5), Vector3.xAxis, V3(0, 0.38, 0.92).Unit);
	const o = [new Vector2(-0.3, -0.28), new Vector2(-0.31, -0.02), new Vector2(-0.18, 0.2), new Vector2(0, 0.38), new Vector2(0.18, 0.2), new Vector2(0.31, -0.02), new Vector2(0.3, -0.28), new Vector2(0, -0.32)];
	plate(m, o, new Vector2(0, 0), edge(0.045, 0.06), "black", 0.04, (x, y, h) => cf.PointToWorldSpace(V3(x * 0.9, y * 0.7, -h + 0.5 * x * x - 0.02)), 2);
}

/** Broad sabre in the frame and proportions of the stored weapon mesh: grip at (0.0855, -1.82), edge on +X, blade along +Y. */
function sabre(m: Soup): void {
	const X = 0.08;
	// Stations from hilt to tip: y, spine x, edge x.
	const st: [number, number, number][] = [
		[-0.95, -0.08, 0.17], [-0.5, -0.09, 0.17], [0, -0.11, 0.18], [0.5, -0.13, 0.22], [0.9, -0.16, 0.26], [1.2, -0.18, 0.25], [1.5, -0.21, 0.2], [1.75, -0.24, 0.13], [2, -0.28, 0.04], [2.2, -0.325, -0.07], [2.36, -0.37, -0.21], [2.45, -0.4, -0.38],
	];
	for (let i = 0; i < st.size() - 1; i++) {
		const sect = (e: [number, number, number]) => {
			const at = (f: number, z: number) => V3(e[1] + (e[2] - e[1]) * f, e[0], z);
			const k = math.min(1, (e[2] - e[1]) / 0.2);
			return [at(0, 0.045 * k), at(0.08, 0.058 * k), at(0.46, 0.056 * k), at(0.53, 0.044 * k), at(0.8, 0.036 * k), at(1, 0)];
		};
		const A = sect(st[i]);
		const B = sect(st[i + 1]);
		const strips: Strip[] = ["gold", i >= 8 ? "steel" : "fil", "gold", "steel", "steel"];
		const va = [0.04, 0.04, 0.04, 0, 0.7];
		const vb = [0.96, 0.96, 0.96, 0.68, 1];
		for (let k = 0; k < 5; k++) {
			const ua = (st[i][0] + 1) * 0.62;
			const ub = (st[i + 1][0] + 1) * 0.62;
			const t = [uvIn(strips[k], ua, va[k]), uvIn(strips[k], ua, vb[k]), uvIn(strips[k], ub, vb[k]), uvIn(strips[k], ub, va[k])];
			m.quad(A[k], A[k + 1], B[k + 1], B[k], t[0], t[1], t[2], t[3]);
			const bk = (p: Vector3) => V3(p.X, p.Y, -p.Z);
			m.quad(bk(B[k]), bk(B[k + 1]), bk(A[k + 1]), bk(A[k]), t[3], t[2], t[1], t[0]);
		}
		const w = uvIn("gold", st[i][0], 0.5);
		m.quad(A[0], B[0], V3(B[0].X, B[0].Y, -B[0].Z), V3(A[0].X, A[0].Y, -A[0].Z), w, w, w, w);
	}
	// Hexagonal guard with a gem on either face, and cloud quillons.
	lathe(m, new CFrame(X, -1.06, 0), [[0.1, -0.08], [0.17, -0.08], [0.29, -0.06, "fil"], [0.32, -0.065, "dgold"], [0.35, -0.02, "hi"], [0.35, 0.02, "gold"], [0.32, 0.065, "hi"], [0.29, 0.06, "dgold"], [0.17, 0.1, "fil"], [0.15, 0.2, "dgold"], [0.1, 0.22]], 6, 2);
	for (const z of [-1, 1]) {
		gemBoss(m, facing(V3(X, -0.88, z * 0.09), V3(0, 0, z)), 0.1);
		blade(m, curve(V3(X + z * 0.2, -1.02, 0), V3(X + z * 0.5, -1.0, 0), V3(X + z * 0.44, -0.66, 0), 6), (t) => 0.075 * (1 - t * t), 0.05, Vector3.zAxis);
	}
	// Bound grip and pommel.
	lathe(m, new CFrame(X, 0, 0), [[0.1, -1.1], [0.115, -1.6, "plain"], [0.1, -2.06, "plain"]], 10, 0.3);
	for (let i = 0; i < 4; i++) lathe(m, new CFrame(X, -1.22 - i * 0.26, 0), [[0.1, -0.03], [0.135, 0], [0.1, 0.03]], 10);
	lathe(m, new CFrame(X, -2.1, 0), [[0.08, 0.12], [0.17, 0.06], [0.2, -0.02], [0.17, -0.1], [0.09, -0.15]], 6);
	lathe(m, new CFrame(X, -2.24, 0), [[0.085, 0.02, "gem"], [0.07, -0.05, "gem"], [0, -0.09, "gem"]], 6);
}


// ---------------------------------------------------------------------------------------------------------------------
// Blue tier (tortoise_blue): the same Black Tortoise family a step below gold. Silver trim, navy lacquer, no gems, no wings or
// horns; a plain ribbed bowl, one hexagonal scute on the brow, the sternum and the buckle, and the bare cape at the back.
// ---------------------------------------------------------------------------------------------------------------------
function helmBlue(m: Soup): void {
	const bowl = (phi: number, th: number) => {
		const c = cos(th) ** 0.75;
		return V3(0.665 * c * sin(phi), 0.4 + 0.47 * sin(th), -0.685 * c * cos(phi));
	};
	sheet(m, (u, v) => bowl(-u * 2 * PI, (v * PI) / 2), 24, [{ to: 1, rows: 6, s: "red", ur: 3 }], 0.03, false);
	for (let i = 0; i < 6; i++) tube(m, along((t) => bowl((i / 6) * 2 * PI, 0.22 + t * 1.25).mul(1.035), 9), (t) => 0.048 - 0.016 * t, false, 6);
	// Brow band: bevelled silver rims round a cloud-scroll band.
	lathe(m, new CFrame(0, 0, 0), [[0.6, 0.31], [0.71, 0.3], [0.745, 0.33], [0.71, 0.36], [0.7, 0.48, "fil"], [0.73, 0.505], [0.71, 0.53], [0.6, 0.53]], 40, 3);
	// One hexagonal scute on the brow, with a rivet for a boss.
	// Seated on the bowl (its front is about 0.6 forward at this height, sloping back about 32 degrees).
	const tilt = new CFrame(0, 0.665, -0.6).mul(CFrame.Angles(rad(32), 0, 0));
	const bend: Bend = (x, y, h) => tilt.PointToWorldSpace(V3(x, y, -h + 0.9 * x * x));
	plate(m, polygon(6, 0.135, PI / 6), new Vector2(0, 0), [...edge(0.03, 0.045), [0.045, 0.045, "black"]], "red", 0.02, bend, 2);
	rivet(m, bend(0, 0, 0.045), tilt.LookVector, 0.038);
	// Low finial knop, and a low spine ridge over the crown from brow to nape (the gold helm's crest, cut down to a plain keel),
	// beaded like a snake's back.
	lathe(m, new CFrame(0, 0.84, 0), [[0.15, -0.05], [0.15, 0.02], [0.125, 0.06, "hi"], [0.085, 0.08], [0.07, 0.1, "dgold"], [0.05, 0.11], [0.06, 0.14, "hi"], [0, 0.17]], 8);
	const keel = (s: number) => {
		const psi = s * rad(78);
		return bowl(s < 0 ? 0 : PI, PI / 2 - math.abs(psi)).mul(1.03);
	};
	const ridge = along((t) => keel(-0.92 + t * 1.84), 30);
	blade(m, ridge, (t) => 0.11 * math.sin(PI * t) ** 0.7, 0.026, Vector3.xAxis, "gold");
	for (let i = 1; i < 9; i++) {
		if (i === 4 || i === 5) continue; // under the knop
		const p = keel(-0.92 + (i / 9) * 1.84);
		const up = p.sub(V3(0, 0.4, 0)).Unit;
		for (const sx of [-1, 1]) rivet(m, p.add(V3(sx * 0.034, 0, 0)).add(up.mul(0.02)), V3(sx, 0, 0).add(up).Unit, 0.024);
	}
	// Short lamellar neck guard, open at the face.
	const A0 = rad(66);
	const A1 = rad(294);
	const curtain: Surface = (u, v) => {
		const a = A1 + (A0 - A1) * u;
		const back = math.sin(((a - A0) / (A1 - A0)) * PI);
		const r = 0.69 + 0.03 * v + 0.12 * v * v * (0.4 + 0.6 * back);
		return V3(r * sin(a), 0.36 - v * (0.5 + 0.08 * back), -r * cos(a));
	};
	sheet(m, curtain, 18, [{ to: 0.42, rows: 2, s: "lam", ur: 1.25 }, { to: 0.84, rows: 2, s: "lam", ur: 1.25, uo: 1 / 32 }, { to: 1, rows: 1, s: "plain", ur: 4 }], 0.04);
	const rim: Vector3[] = [];
	for (let i = 0; i <= 5; i++) rim.push(curtain(0, i / 5));
	for (let i = 1; i <= 20; i++) rim.push(curtain(i / 20, 1));
	for (let i = 4; i >= 0; i--) rim.push(curtain(1, i / 5));
	tube(m, rim, 0.036);
}

function torsoBlue(m: Soup): void {
	const shell: Surface = (u, v) => {
		const y = 1.18 - v * 2.32;
		const [sx, sz] = shellAt(y);
		const [x, z] = boxy(u * 2 * PI + PI, sx, sz, 0.4);
		return V3(x, y, z);
	};
	sheet(m, shell, 40, [{ to: 0.5, rows: 5, s: "red", ur: 4 }, { to: 1, rows: 4, s: "black", ur: 2 }], 0.03, false);
	{
		const [sx, sz] = shellAt(-1.12);
		tube(m, loop(sx, sz, -1.12, 0.4, 40), 0.045, true);
		tube(m, along((t) => V3(0.66 * sin(t * 2 * PI), 1.3 - 0.07 * cos(t * 2 * PI), -0.66 * cos(t * 2 * PI) - 0.02), 32).filter((_, i) => i < 32), 0.045, true);
		tube(m, loop(0.64, 0.54, 1.24, 0.8, 30), 0.09, true, 8, "plain", 0.8);
	}
	// Breast plates, silver-rimmed navy, one rivet each.
	const from = m.p.size();
	const breast = [
		new Vector2(0.05, 1.02), new Vector2(0.4, 1.06), new Vector2(0.72, 0.98), new Vector2(0.88, 0.72), new Vector2(0.9, 0.36), new Vector2(0.8, 0.0), new Vector2(0.52, -0.2), new Vector2(0.24, -0.2), new Vector2(0.05, -0.1), new Vector2(0.05, 0.5),
	];
	plate(m, breast, new Vector2(0.46, 0.44), [...edge(0.075, 0.085), [0.085, 0.06, "black"], [0.1, 0.06, "black"], [0.108, 0.08, "hi"], [0.12, 0.08, "gold"], [0.13, 0.064, "dgold"]], "red", 0.05, chestBend, 3);
	rivet(m, chestBend(0.74, 0.84, 0.1), V3(0.2, 0, -1), 0.05);
	m.mirror(from, true);
	// A single hexagonal scute on the sternum, over the seam of the plates.
	const st = facing(chestBend(0, 0.5, 0.11), V3(0, 0.08, -1), Vector3.zAxis);
	lathe(m, st, [[0.23, -0.12], [0.23, 0.03, "dgold"], [0.205, 0.07, "hi"], [0.17, 0.07], [0.15, 0.04, "dgold"], [0.12, 0.06, "black"], [0.1, 0.08, "red"], [0, 0.1, "red"]], 6, 1, PI / 6);
	rivet(m, st.PointToWorldSpace(V3(0, 0.1, 0)), st.UpVector, 0.05);
	// Lamellar belly: fewer, broader plates than the red tier.
	for (let row = 3; row >= 0; row--) {
		const top = 0.06 - row * 0.285;
		const cols = row % 2 === 0 ? 9 : 8;
		for (let c = 0; c < cols; c++) {
			const a = (c - (cols - 1) / 2) * rad(23);
			const o = [v2(-1, 0), v2(-1, -0.28), v2(-0.62, -0.4), v2(0, -0.44), v2(0.62, -0.4), v2(1, -0.28), v2(1, 0)];
			const on: Bend = (x, y, h) => {
				const ang = a + x * rad(11.3);
				const yy = top + y - (row === 0 ? 0.24 * math.clamp((math.abs(ang) - rad(28)) / rad(50), 0, 1) ** 1.6 : 0);
				const [sx, sz] = shellAt(yy);
				const [px, pz] = polar(ang, sx, sz, 5);
				const out = 0.012 + h - y * 0.12;
				const d = V3(px / sx, 0, pz / sz).Unit;
				return V3(px, yy, pz).add(d.mul(out));
			};
			plate(m, o, v2(0, -0.2), [[0, -0.02, "dgold"], [0, 0.026, "dgold"], [0.02, 0.036, "hi"], [0.05, 0.03, "gold"], [0.065, 0.022, "dgold"]], "plain", 0.025, on, 1);
		}
	}
}

function waistBlue(m: Soup): void {
	const belt: Surface = (u, v) => {
		const [x, z] = boxy(u * 2 * PI + PI, 0.93, 0.68, 0.55);
		return V3(x, 0.15 - v * 0.28, z - 0.04);
	};
	sheet(m, belt, 36, [{ to: 1, rows: 1, s: "fil", ur: 5 }], 0.03, false);
	tube(m, loop(0.94, 0.69, 0.15, 0.55, 40, -0.04), 0.04, true);
	tube(m, loop(0.94, 0.69, -0.13, 0.55, 40, -0.04), 0.04, true);
	// Hexagonal buckle: silver frame, navy field, no stone.
	const bk = facing(V3(0, 0.01, -0.72), V3(0, 0, -1));
	lathe(m, bk, [[0.3, -0.06], [0.3, 0.06], [0.27, 0.1, "hi"], [0.23, 0.1], [0.21, 0.06, "dgold"], [0.17, 0.08, "red"], [0, 0.11, "red"]], 6, 2, PI / 6);
	rivet(m, bk.PointToWorldSpace(V3(0, 0.11, 0)), V3(0, 0, -1), 0.05);
}

// ---------------------------------------------------------------------------------------------------------------------
// White tier (tortoise_white): the plainest of the family. Tan leather with a faint pressed shell pattern, dark iron rims and
// rivets, linen bands with a running stitch. Helmet, breastplate and belt only: no shoulders, no leg armour, no cape.
// ---------------------------------------------------------------------------------------------------------------------
function helmWhite(m: Soup): void {
	const bowl = (phi: number, th: number) => {
		const c = cos(th) ** 0.75;
		return V3(0.665 * c * sin(phi), 0.4 + 0.45 * sin(th), -0.685 * c * cos(phi));
	};
	sheet(m, (u, v) => bowl(-u * 2 * PI, 0.06 + (v * (PI / 2 - 0.06))), 24, [{ to: 1, rows: 5, s: "red", ur: 2 }], 0.03, false);
	// Forged iron brow band with a rolled lower edge, eight rivets round it, and a small iron cap on the crown.
	lathe(m, new CFrame(0, 0, 0), [[0.6, 0.31], [0.705, 0.3], [0.738, 0.325, "hi"], [0.742, 0.4], [0.725, 0.44, "dgold"], [0.6, 0.45]], 40, 3);
	for (let i = 0; i < 8; i++) {
		const a = (i / 8) * 2 * PI + PI / 8;
		const d = V3(sin(a), 0, -cos(a));
		rivet(m, V3(0, 0.375, 0).add(d.mul(0.742)), d, 0.03);
	}
	lathe(m, new CFrame(0, 0.835, 0), [[0.16, -0.05], [0.16, 0.0], [0.135, 0.03, "hi"], [0.08, 0.045], [0, 0.05]], 8);
	rivet(m, V3(0, 0.885, 0), Vector3.yAxis, 0.035);
	// Neck flap in the same dark teal leather as the belt and collar, with a stitched linen hem.
	const A0 = rad(70);
	const A1 = rad(290);
	const flap: Surface = (u, v) => {
		const a = A1 + (A0 - A1) * u;
		const r = 0.7 + 0.1 * v * v;
		return V3(r * sin(a), 0.33 - v * 0.42, -r * cos(a));
	};
	sheet(m, flap, 16, [{ to: 0.8, rows: 1, s: "inlay", ur: 2 }, { to: 1, rows: 1, s: "plain", ur: 4 }], 0.035);
}

function torsoWhite(m: Soup): void {
	const shell: Surface = (u, v) => {
		const y = 1.18 - v * 2.32;
		const [sx, sz] = shellAt(y);
		const [x, z] = boxy(u * 2 * PI + PI, sx, sz, 0.4);
		return V3(x, y, z);
	};
	sheet(m, shell, 40, [{ to: 0.5, rows: 5, s: "red", ur: 4 }, { to: 1, rows: 4, s: "black", ur: 2 }], 0.03, false);
	{
		const [sx, sz] = shellAt(-1.12);
		tube(m, loop(sx, sz, -1.12, 0.4, 40), 0.035, true);
		// Collar roll in dyed dark teal leather (xuan), the one cool accent of the white tier.
		tube(m, loop(0.64, 0.54, 1.24, 0.8, 30), 0.08, true, 8, "inlay", 0.8);
	}
	// One domed leather plastron across the chest: iron rim, a stitched linen band inside it, six rivets.
	const half = [
		new Vector2(0.0, 1.0), new Vector2(0.4, 1.05), new Vector2(0.72, 0.97), new Vector2(0.87, 0.72), new Vector2(0.88, 0.36), new Vector2(0.78, 0.02), new Vector2(0.5, -0.18), new Vector2(0.0, -0.24),
	];
	const outline: Vector2[] = [...half];
	for (let i = half.size() - 2; i >= 1; i--) outline.push(new Vector2(-half[i].X, half[i].Y));
	plate(m, outline, new Vector2(0, 0.42), [...edge(0.05, 0.065), [0.07, 0.05, "plain"], [0.12, 0.05, "plain"], [0.125, 0.04, "red"]], "red", 0.1, chestBend, 4);
	for (const [x, y] of [[0.66, 0.9], [0.8, 0.36], [0.46, -0.08]]) {
		for (const sx of [-1, 1]) rivet(m, chestBend(sx * x, y, 0.085), V3(sx * 0.2, 0, -1), 0.035);
	}
}

function waistWhite(m: Soup): void {
	const belt: Surface = (u, v) => {
		const [x, z] = boxy(u * 2 * PI + PI, 0.93, 0.68, 0.55);
		return V3(x, 0.13 - v * 0.24, z - 0.04);
	};
	sheet(m, belt, 36, [{ to: 1, rows: 1, s: "inlay", ur: 5 }], 0.03, false);
	// Plain square iron buckle with a tongue.
	const bk = new CFrame(0, 0.01, -0.73);
	const sq = [v2(-0.17, -0.14), v2(0.17, -0.14), v2(0.17, 0.14), v2(-0.17, 0.14)];
	plate(m, sq, v2(0, 0), [[0, -0.03], [0, 0.03, "dgold"], [0.02, 0.05, "hi"], [0.04, 0.05], [0.055, 0.02, "dgold"]], "black", 0.0, (x, y, h) => bk.PointToWorldSpace(V3(x, y, -h + 0.25 * x * x)), 1);
	tube(m, [bk.PointToWorldSpace(V3(0, -0.1, -0.05)), bk.PointToWorldSpace(V3(0, 0.12, -0.05))], 0.022, false, 6);
	for (const du of [-0.17, -0.1, 0.1, 0.17]) {
		const p = belt(0.5 + du, 0.5);
		const out = V3(p.X, 0, p.Z + 0.04).Unit;
		rivet(m, p.add(out.mul(0.01)), out, 0.03);
	}
}

/** White boot (on the lower leg): a turned-down leather cuff with a dark iron rim, and an ankle strap with a square iron buckle outside. */
function bootWhite(m: Soup): void {
	const ring = (y: number, rx: number, rz: number) =>
		along((t) => {
			const [x, z] = polar(t * 2 * PI, rx, rz, 4.6);
			return V3(x, y, z);
		}, 28).filter((_, i) => i < 28);
	// The limb runs y -0.94..0.94 (half widths about 0.37 x 0.44, narrowing to the knee); the boot top shows at about y 0.8.
	sheet(m, (u, v) => {
		const [x, z] = polar(-u * 2 * PI + PI, 0.4 + 0.015 * v, 0.46 + 0.015 * v, 4.6);
		return V3(x, 0.8 - 0.24 * v, z);
	}, 28, [{ to: 1, rows: 1, s: "red", ur: 2 }], 0.02);
	tube(m, ring(0.8, 0.412, 0.472), 0.026, true, 5);
	tube(m, ring(0.56, 0.42, 0.48), 0.016, true, 4, "dgold");
	sheet(m, (u, v) => {
		const [x, z] = polar(-u * 2 * PI + PI, 0.385, 0.45, 4.6);
		return V3(x, -0.5 - 0.1 * v, z);
	}, 28, [{ to: 1, rows: 1, s: "black", ur: 3 }], 0.02);
	const cf = CFrame.fromMatrix(V3(0.39, -0.55, 0), Vector3.zAxis, Vector3.yAxis);
	const sq = [v2(-0.075, -0.065), v2(0.075, -0.065), v2(0.075, 0.065), v2(-0.075, 0.065)];
	plate(m, sq, v2(0, 0), [[0, -0.02], [0, 0.02, "dgold"], [0.012, 0.032, "hi"], [0.024, 0.032], [0.034, 0.012, "dgold"]], "black", 0, (x, y, h) => cf.PointToWorldSpace(V3(x, y, -h)), 1);
	tube(m, [cf.PointToWorldSpace(V3(0, -0.05, -0.03)), cf.PointToWorldSpace(V3(0, 0.06, -0.03))], 0.012, false, 5);
}

// ---------------------------------------------------------------------------------------------------------------------
// Grey Wolf, three tiers of ONE set (wolf_blue = tier 2, wolf_gold = tier 3, wolf_red = tier 4, legendary). Same palette on all of them
// (WOLF_STRIPS atlas, tools/make-ornate-textures.mjs): dark slate engraved steel, wolf-grey fur, bone fangs and claws, charcoal leather.
// Tiers differ only by trim metal (iron + silver / gold / gold + ice glow) and by how many wolf parts they carry:
//   head: snout visor with fangs, pricked ears, eye slits (tier 4 adds a fur mane and glowing eyes)
//   shoulders: fur mantle; tier 2 one fur-trimmed pauldron with claws, tier 3 plain lames with claw spikes, tier 4 wolf heads
//   edges: bone fangs hang from the belly hoops and the belt, bone claws on the greaves; tier 3/4 wear a wolf tail, tier 4 a back hide, gauntlets, a layered skirt and glowing ice inlay.
// ---------------------------------------------------------------------------------------------------------------------
type WolfTier = 2 | 3 | 4;
/** Frame at `pos` whose Z axis is `normal` and whose Y axis is kept near `up`: x, y lie on the surface, z points out of it. */
function frameOn(pos: Vector3, normal: Vector3, up = Vector3.yAxis): CFrame {
	const z = normal.Unit;
	const x = up.Cross(z).Unit;
	return CFrame.fromMatrix(pos, x, z.Cross(x), z);
}
/** Round ice gem: a bevelled collar and a domed cabochon. cf's Y points out. */
function roundGem(m: Soup, cf: CFrame, r: number): void {
	lathe(m, cf, [[r * 1.32, -0.04], [r * 1.32, r * 0.18, "dgold"], [r * 1.24, r * 0.34, "hi"], [r * 1.08, r * 0.34], [r * 1.0, r * 0.18, "dgold"]], 16);
	m.solid(() => {
		const P = (k: number, i: number) => {
			const e = (k / 4) * (PI / 2);
			const a = (i / 16) * 2 * PI;
			return cf.PointToWorldSpace(V3(r * cos(e) * cos(a), r * 0.15 + r * 0.8 * sin(e), r * cos(e) * sin(a)));
		};
		for (let k = 0; k < 4; k++) {
			for (let i = 0; i < 16; i++) {
				const lit = k === 2 && (i === 5 || i === 6) ? 0.3 : 0;
				const g = (q: number) => uvIn("gem", 0.5, math.min(1, q + lit));
				m.quad(P(k, i), P(k, i + 1), P(k + 1, i + 1), P(k + 1, i), g(k * 0.22), g(k * 0.22), g(0.1 + (k + 1) * 0.22), g(0.1 + (k + 1) * 0.22));
			}
		}
	});
}
/** Round trim-metal stud. */
function stud(m: Soup, pos: Vector3, axis: Vector3, r: number): void {
	lathe(m, facing(pos, axis), [[r, -0.01], [r, r * 0.25, "dgold"], [r * 0.85, r * 0.55, "hi"], [r * 0.4, r * 0.8], [0, r * 0.85]], 10);
}
/** Thin bevel in dark trim metal: the edge of most wolf plates. */
const thin = (w: number, h: number): Step[] => [[0, -0.03], [0, h * 0.6, "dgold"], [w * 0.45, h, "dgold"], [w, h * 0.75, "dgold"]];
/** A claw or fang: a tapered, hooked blade from `root`, first along `a`, then towards `b` (both offsets from root). Bone unless told otherwise. */
function claw(m: Soup, root: Vector3, a: Vector3, b: Vector3, w: number, flat: Vector3, strip: Strip = "bone"): void {
	blade(m, curve(root, root.add(a), root.add(b), 5), (t) => w * math.min(1, 0.5 + t * 4) * (1 - t) ** 0.95 + 0.003, 0.03, flat, strip);
}
/** A band of fur hanging from a line: root(u) along it, out(u) the way the locks lie; n locks, each with a round tip, and `tuft` studs of
 * pointed strand cards hanging from the lock tips so the fringe has a ragged fur edge. */
function furBand(m: Soup, root: (u: number) => Vector3, out: (u: number) => Vector3, reach: number, drop: number, n: number, tuft = 0): void {
	sheet(m, (u, v) => {
		const q = ((u * n) % 1) * 2 - 1;
		const L = 1 - 0.14 * q * q;
		return root(u).add(out(u).mul(reach * v * L + 0.05 * sin(v * PI))).add(V3(0, -drop * v * L, 0));
	}, n * 2, [{ to: 1, rows: 2, s: "fur", ur: (n * 40) / 1024 }], 0.03);
	if (tuft <= 0) return;
	for (let i = 0; i < n; i++) {
		for (const off of [0]) {
			const u = math.clamp((i + 0.5 + off * (i === n - 1 ? -1 : 1)) / n, 0.001, 0.999);
			const o = out(u);
			const tan = root(math.min(1, u + 0.01)).sub(root(math.max(0, u - 0.01)));
			const lk = off === 0 ? 1 : 0.8;
			const p = root(u).add(o.mul(reach)).add(V3(0, -drop * (off === 0 ? 1 : 0.86), 0));
			const d = o.mul(0.3).add(V3(0, -1, 0)).Unit;
			const tl = tuft * lk;
			blade(m, curve(p.sub(d.mul(0.05)), p.add(d.mul(tl * 0.5)).add(tan.Unit.mul(0.02)), p.add(d.mul(tl)).add(o.mul(0.04)), 4), (t) => 0.05 * (1 - t) ** 0.9 + 0.003, 0.02, o, "fur");
		}
	}
}

/** The superellipse rings of a wolf snout: z (forward is -z), centre y, half width, half height. */
type Rings = [number, number, number, number][];
const SNOUT: Rings = [[0, 0, 0.34, 0.17], [-0.18, -0.03, 0.31, 0.16], [-0.36, -0.07, 0.23, 0.13], [-0.5, -0.1, 0.16, 0.105], [-0.58, -0.115, 0.12, 0.09]];
const snoutAt = (z: number, R: Rings = SNOUT): LuaTuple<[number, number, number]> => {
	for (let i = 0; i < R.size() - 1; i++) {
		if (z >= R[i + 1][0]) {
			const t = math.clamp((z - R[i][0]) / (R[i + 1][0] - R[i][0]), 0, 1);
			const a = R[i];
			const b = R[i + 1];
			return $tuple(a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t);
		}
	}
	const e = R[R.size() - 1];
	return $tuple(e[1], e[2], e[3]);
};
/**
 * A wolf's muzzle as armour: an engraved steel snout, a bone ridge along its bridge, a dark nose, a trim lip line, `fangs` bone fangs on
 * each side (and three small incisors), eye slits at its base (`glow` = ice-blue eyes) and, when earH > 0, a pair of small pricked ears.
 * cf's -Z is the way the muzzle points, +Y up; the muzzle is 0.58 * k long.
 */
function wolfSnout(m: Soup, cf: CFrame, k: number, fangs: number, fangLen: number, glow: boolean, earH = 0, jaw = false, cap = false, R: Rings = SNOUT, Lz = 1.3, body: Strip = "black", badge = false): void {
	const SN = R;
	const at = (z: number) => snoutAt(z, R);
	const P = (x: number, y: number, z: number) => cf.PointToWorldSpace(V3(x * k, y * k, z * k * Lz));
	const ringAt = (i: number, a: number) => {
		const [z, cy, rx, ry] = SN[i];
		const s = sin(a);
		const c = cos(a);
		return P(rx * s * (1 - 0.1 * math.abs(c)), cy + (c > 0 ? ry * c : ry * 0.5 * c), z);
	};
	sheet(m, (u, v) => {
		const idx = v * (SN.size() - 1);
		const i = math.min(math.floor(idx), SN.size() - 2);
		return ringAt(i, u * 2 * PI).Lerp(ringAt(i + 1, u * 2 * PI), idx - i);
	}, 16, [{ to: 1, rows: 5, s: body, ur: 1 }], 0.025);
	const [tipY, tipR] = [SN[SN.size() - 1][1], SN[SN.size() - 1][2]];
	// Bone ridge down the bridge, dark nose, trim lip lines.
	blade(m, along((t) => {
		const [cy, , ry] = at(-0.02 - 0.52 * t);
		return P(0, cy + ry + 0.012, -0.02 - 0.52 * t);
	}, 10), (t) => 0.075 * k * (1 - 0.5 * t), 0.035, Vector3.xAxis, "bone");
	const nr = math.max(0.11, tipR * 1.0) * k;
	lathe(m, facing(P(0, tipY + 0.03, -0.56), cf.LookVector), [[nr, -0.05 * k], [nr, 0.04 * k, "black"], [nr * 0.6, 0.1 * k, "black"], [0, 0.115 * k, "black"]], 10);
	for (const s of [-1, 1]) {
		tube(m, along((t) => {
			const z = -0.06 - 0.46 * t;
			const [cy, rx, ry] = at(z);
			return P(s * rx * 0.99, cy - ry * 0.35, z);
		}, 10), 0.02 * k, false, 4, "gold");
		for (let i = 0; i < fangs; i++) {
			const z = -0.17 - (fangs === 1 ? 0.12 : (0.33 * i) / (fangs - 1));
			const [cy, rx, ry] = at(z);
			const f = [0.7, 1, 0.78, 0.6, 0.5][i] ?? 0.5;
			const L = fangLen * 1.2 * f * k;
			const root = P(s * rx * 0.9, cy - ry * 0.7, z);
			const sideV = cf.RightVector.mul(s);
			claw(m, root.add(cf.UpVector.mul(0.03 * k)), cf.UpVector.mul(-L * 0.5).add(cf.LookVector.mul(0.01 * k)), cf.UpVector.mul(-L).add(cf.LookVector.mul(0.07 * k)).add(sideV.mul(-0.01 * k)), 0.12 * k * (0.75 + 0.25 * f), cf.LookVector.add(sideV.mul(0.7)).Unit);
			if (cap) tube(m, [root.add(cf.UpVector.mul(0.045 * k)), root.sub(cf.UpVector.mul(0.045 * k))], 0.058 * k, false, 6, "gold");
		}
		// Angry eye: a dark socket slanting up and out from the nose (inner corner low, outer corner high), a heavy dark brow pressing down
		// over it at the same angle. The legend fx lays a glowing red almond in the socket (angryEye gives the line).
		const E = angryEye(s, R, badge);
		const Q = (v: Vector3) => P(v.X, v.Y, v.Z);
		const face = badge ? cf.UpVector : cf.UpVector.add(cf.LookVector.mul(0.7)).Unit;
		const [a, b] = [Q(E[0]), Q(E[1])];
		blade(m, [a, a.Lerp(b, 0.5).sub(face.mul(0.01 * k)), b], (t) => 0.075 * k * sin(math.min(1, 0.08 + t * 0.92) * PI) ** 0.6 + 0.004, 0.03, face, "black");
		const [c, d] = [Q(E[2]), Q(E[3])];
		blade(m, [c, c.Lerp(d, 0.5).add(face.mul(0.015 * k)), d], (t) => 0.07 * k * (1 - 0.4 * t) + 0.004, 0.06, face, "black");
		if (earH > 0) {
			blade(m, [P(s * 0.2, 0.12, 0.02), P(s * 0.25, 0.12 + earH * 0.5, 0.05), P(s * 0.3, 0.12 + earH, 0.1)], (t) => 0.09 * k * (1 - t) ** 0.8 + 0.003, 0.03, cf.LookVector, "red");
		}
	}
	if (jaw) {
		// Open lower jaw: the same rings, slimmer and lower, hinged near the muzzle base and swung down 30 degrees, with fangs pointing up.
		const ca = cos(rad(-30));
		const sa = sin(rad(-30));
		const jp = (i: number, a: number) => {
			const [z, cy, rx, ry] = SN[i];
			const c = cos(a);
			const y = cy - ry * 0.95 + (c > 0 ? ry * 0.4 * c : ry * 0.3 * c) + 0.05;
			const x = rx * 0.82 * sin(a) * (1 - 0.1 * math.abs(c));
			const yy = y + 0.05;
			const zz = z + 0.05;
			return P(x, -0.05 + yy * ca - zz * sa, -0.05 + yy * sa + zz * ca);
		};
		sheet(m, (u, v) => {
			const idx = v * (SN.size() - 1);
			const i = math.min(math.floor(idx), SN.size() - 2);
			return jp(i, u * 2 * PI).Lerp(jp(i + 1, u * 2 * PI), idx - i);
		}, 14, [{ to: 1, rows: 4, s: "black", ur: 1 }], 0.02);
		for (const s of [-1, 1]) for (const i of [1, 2]) {
			const root = jp(i, s * PI * 0.5).add(cf.UpVector.mul(0.02 * k));
			claw(m, root, cf.UpVector.mul(0.1 * k), cf.UpVector.mul(0.2 * k).add(cf.LookVector.mul(0.04 * k)), 0.07 * k, cf.LookVector.add(cf.RightVector.mul(s * 0.7)).Unit);
		}
	}
	for (const x of [-0.05, 0, 0.05]) {
		const [cyI, , ryI] = at(-0.5);
		const root = P(x, cyI - ryI * 0.5 - 0.02, -0.5);
		claw(m, root, cf.UpVector.mul(-0.05 * k), cf.UpVector.mul(-0.11 * k).add(cf.LookVector.mul(0.01 * k)), 0.026 * k, cf.LookVector);
	}
}

/**
 * The Grey Wolf helm: a Three Kingdoms general's helmet (ribbed bowl, brow band and peak, cheek guards, lamellar neck guard) in the
 * set's engraved slate, themed by its motifs only: small wolf-ear crest plates on every tier, gold wolf reliefs from tier 3, and on
 * the legendary a small gold wolf-head badge on the brow whose eyes burn red.
 */
const WB = (phi: number, th: number) => {
	const c = cos(th) ** 0.75;
	return V3(0.67 * c * sin(phi), 0.4 + 0.5 * sin(th), -0.69 * c * cos(phi));
};
/** The brow plate's frame (Head space): -Z out of the plate. */
const BROW = new CFrame(0, 0.64, -0.635).mul(CFrame.Angles(rad(28), 0, 0));
const EMBLEM_K = 0.42;
const EMBLEM_LZ = 0.95;
/** The badge's wolf head lies on the brow plate, muzzle pointing down it, so the front sees its face: -Z down the plate, +Y out of it. */
const emblemCF = () => frameOn(BROW.PointToWorldSpace(V3(0, 0.1, -0.045)), BROW.UpVector, BROW.LookVector);
const MOON_AT = V3(0, 1.06, 0);
/** Grey Wolf legendary glow spots: the badge's two eyes and the crown moonstone (Head space), then the shoulder wolf heads' eyes (UpperTorso space). */
export function wolfGlowSpots(head: BasePart, torso: BasePart): Vector3[] {
	const out: Vector3[] = [];
	for (const s of [-1, 1]) out.push(head.CFrame.PointToWorldSpace(onLimb(head, "Head", snoutEye(emblemCF(), EMBLEM_K, s, SNOUT, EMBLEM_LZ, true))));
	out.push(head.CFrame.PointToWorldSpace(onLimb(head, "Head", MOON_AT)));
	for (const side of [-1, 1]) for (const s of [-1, 1]) {
		const p = snoutEye(crestHeadCF(), CREST_HEAD_K, s, SNOUT, 1.2);
		out.push(torso.CFrame.PointToWorldSpace(onLimb(torso, "UpperTorso", V3(p.X * side, p.Y, p.Z))));
	}
	return out;
}
/** The two eye slits of the badge (Head space): inner end, outer end, for side s. The red glow of tier 4 is laid along them. */
export function wolfHelmEyeSlit(s: number): [Vector3, Vector3] {
	return snoutSlit(emblemCF(), EMBLEM_K, s, EMBLEM_LZ, true);
}
/** The eye slits of a wolfSnout (inner end, outer end) for side s, in the space of cf. */
function snoutSlit(cf: CFrame, k: number, s: number, Lz: number, badge = false, R: Rings = SNOUT): [Vector3, Vector3] {
	const E = angryEye(s, R, badge);
	const P = (v: Vector3) => cf.PointToWorldSpace(V3(v.X * k, (v.Y + 0.012) * k, v.Z * k * Lz));
	return [P(E[0]), P(E[1])];
}
/**
 * The angry eye of a wolfSnout in snout units (x, y, z before k and Lz): eye inner end (low, by the nose), eye outer end (high, about
 * 33 degrees up across the face), then the brow's two ends just above it.
 */
function angryEye(s: number, R: Rings = SNOUT, badge = false): [Vector3, Vector3, Vector3, Vector3] {
	const top = (x: number, z: number) => {
		const [cy, rx, ry] = snoutAt(z, R);
		return cy + ry * math.sqrt(math.max(0, 1 - (x / rx) ** 2));
	};
	if (badge) {
		// The badge is seen from above its muzzle (it lies on the brow plate): the slant runs up the face, towards the ears.
		const a = V3(s * 0.06, top(0.06, -0.3) + 0.01, -0.3);
		const b = V3(s * 0.28, top(0.28, -0.08) + 0.03, -0.08);
		const up = V3(0, 0.03, 0.085);
		return [a, b, a.add(up).add(V3(-s * 0.03, 0, 0)), b.add(up).add(V3(s * 0.05, 0, 0.01))];
	}
	const a = V3(s * 0.06, top(0.06, -0.22) - 0.005, -0.22);
	const b = V3(s * 0.28, a.Y + 0.14, -0.07);
	const up = V3(0, 0.075, 0.02);
	return [a, b, a.add(up).add(V3(-s * 0.03, 0.0, -0.02)), b.add(up).add(V3(s * 0.05, 0.02, 0.02))];
}
/** The eye slits of the legendary's two shoulder heads (UpperTorso reference space): the same steel head on each shoulder. */
export function wolfShoulderEyeSlits(): [Vector3, Vector3][] {
	const out: [Vector3, Vector3][] = [];
	for (const side of [-1, 1]) for (const s of [-1, 1]) {
		const [a, b] = snoutSlit(crestHeadCF(), CREST_HEAD_K, s, 1.2);
		out.push([V3(a.X * side, a.Y, a.Z), V3(b.X * side, b.Y, b.Z)]);
	}
	return out;
}
/** Where the eye slits of a snout sit (mid-slit, on its top surface), side s = +-1, in the space of cf. */
function snoutEye(cf: CFrame, k: number, s: number, R: Rings = SNOUT, Lz = 1.3, badge = false): Vector3 {
	const E = angryEye(s, R, badge);
	const m = E[0].Lerp(E[1], 0.5);
	return cf.PointToWorldSpace(V3(m.X * k, (m.Y + 0.012) * k, m.Z * k * Lz));
}
/** A small gold filigree scroll on a surface: centre c, in the plane of rt/up, r across, `turns` round, curling one way (dir). */
function scroll(m: Soup, c: Vector3, rt: Vector3, up: Vector3, r: number, turns: number, dir: number): void {
	tube(m, along((q) => {
		const a = q * turns * 2 * PI;
		const rr = r * (1 - 0.8 * q);
		return c.add(rt.mul(dir * rr * cos(a))).add(up.mul(rr * sin(a)));
	}, 12), (q) => 0.014 * (1 - 0.45 * q), false, 4, "gold");
}
function wolfHelm(m: Soup, t: WolfTier): void {
	// Bowl of engraved plate, with raised ribs of trim metal (silver on tier 2, gold above), set between the ear crests.
	sheet(m, (u, v) => WB(-u * 2 * PI, (v * PI) / 2), 28, [{ to: 1, rows: 8, s: "red", ur: 3 }], 0.03, false);
	const ribs = t === 2 ? 6 : 8;
	for (let i = 0; i < ribs; i++) {
		const phi = ((i + (t === 2 ? 0 : 0.5)) / ribs) * 2 * PI;
		tube(m, along((q) => WB(phi, 0.2 + q * 1.24).mul(1.03), 9), (q) => (t === 2 ? 0.04 : 0.044) - 0.016 * q, false, 4);
	}
	// Brow band: bevelled trim rims round a scroll band; studs along its front from tier 3 (more on the legendary).
	lathe(m, new CFrame(0, 0, 0), [[0.6, 0.31], [0.71, 0.3], [0.745, 0.33], [0.71, 0.36], [0.7, 0.5, t === 4 ? "fil" : "plain"], [0.735, 0.525], [0.71, 0.55], [0.6, 0.55]], 28, 3);
	if (t === 4) {
		const n = 9;
		for (let i = 0; i < n; i++) {
			const a = rad(-100 + (200 * i) / (n - 1));
			if (math.abs(a) < rad(14)) continue; // under the brow plate
			const d = V3(sin(a), 0, -cos(a));
			stud(m, V3(0, 0.43, 0).add(d.mul(0.712)), d, 0.03);
		}
	}
	if (t === 4 && glow) {
		for (const s of [-1, 1]) tube(glow, along((q) => {
			const a = s * rad(16 + 86 * q);
			return V3(0.709 * sin(a), 0.472, -0.709 * cos(a));
		}, 16), 0.012, false, 4);
	}
	// Short peak over the brow, rimmed in trim.
	const peak: Surface = (u, v) => {
		const a = rad(-72 + 144 * u);
		const r = 0.735 + 0.085 * v * (0.75 + 0.25 * cos(a * 1.25));
		return V3(r * sin(a), 0.315 - 0.06 * v, -r * cos(a));
	};
	sheet(m, peak, 20, [{ to: 1, rows: 2, s: "red", ur: 1 }], 0.025);
	tube(m, along((q) => peak(q, 1), 20), 0.022, false, 5);
	// Crown finial: a stacked knop, taller and gilded higher up the ladder; a moonstone on the legendary.
	if (t === 2) {
		lathe(m, new CFrame(0, 0.86, 0), [[0.14, -0.05], [0.14, 0.02], [0.12, 0.06, "hi"], [0.08, 0.08], [0.065, 0.1, "dgold"], [0.05, 0.11], [0.058, 0.14, "hi"], [0, 0.17]], 8);
	} else {
		lathe(m, new CFrame(0, 0.86, 0), [[0.17, -0.05], [0.17, 0.02], [0.145, 0.06, "hi"], [0.1, 0.08], [0.075, 0.1, "dgold"], [0.06, 0.12], [0.085, 0.15, "hi"], [0.09, 0.17], [0.07, 0.19, "dgold"], [0, t === 4 ? 0.2 : 0.23]], 10);
		if (t === 4) roundGem(m, new CFrame(0, 1.02, 0), 0.06);
	}
	if (t >= 3) {
		// Grey horsehair plume from the crown, rising and sweeping back over the nape (fuller on the legendary).
		const H = t === 4 ? 1.4 : 0.8;
		const root = V3(0, t === 4 ? 1.0 : 1.06, t === 4 ? 0.1 : 0.02);
		const n = t === 4 ? 9 : 5;
		for (let i = 0; i < n; i++) {
			const sx = (i / (n - 1)) * 2 - 1;
			const r0 = root.add(V3(sx * 0.05, 0, 0));
			const mid = r0.add(V3(sx * 0.16, 0.85 * H, 0.12 * H));
			const tip = r0.add(V3(sx * 0.36, (0.05 - 0.3 * math.abs(sx)) * H, (1.0 - 0.15 * math.abs(sx)) * H));
			const flat = i % 2 === 0 ? Vector3.xAxis : V3(sx * 0.3, 1, -0.4).Unit;
			blade(m, along((q) => bez(r0, mid, tip, q), 9), (q) => (t === 4 ? 0.1 : 0.075) * (1 - q) ** 0.5 + 0.014, 0.035, flat, "fur");
		}
		lathe(m, new CFrame(root.sub(V3(0, 0.03, 0))), [[0.075, -0.03], [0.075, 0.05, "dgold"], [0.055, 0.08, "hi"], [0, 0.09]], 8);
	}
	if (t === 4) {
		// Swept-back wings at the temples: long gold feathers over engraved slate coverts, a gold rosette at the root.
		const from = m.p.size();
		const flat = V3(0.5, 0.15, -0.85).Unit;
		const tips = [V3(1.12, 1.8, 0.5), V3(1.36, 1.52, 0.68), V3(1.48, 1.22, 0.82), V3(1.42, 0.94, 0.92)];
		const shape = (w: number) => (q: number) => w * (0.55 + 0.45 * math.min(1, q * 2.5)) * math.sqrt(math.max(0.002, 1 - math.max(0, (q - 0.8) / 0.2) ** 2));
		tips.forEach((tip, i) => {
			const root = V3(0.64, 0.64 - i * 0.05, 0.1 + i * 0.06);
			const mid = root.Lerp(tip, 0.5).add(V3(0.08, 0.1, -0.1));
			blade(m, along((q) => bez(root, mid, tip, 1 - (1 - q) ** 1.5), 9), shape(0.095), 0.03, flat, "gold");
			if (i < 3) {
				const o = flat.mul(-0.045);
				const e = root.Lerp(tip, 0.62);
				blade(m, along((q) => bez(root.add(o), root.Lerp(e, 0.5).add(V3(0.05, 0.06, -0.05)).add(o), e.add(o), q), 7), shape(0.08), 0.026, flat, "red");
			}
		});
		lathe(m, facing(V3(0.66, 0.6, 0.14), V3(1, 0, -0.2).Unit), [[0.15, -0.02], [0.15, 0.05, "dgold"], [0.125, 0.08, "hi"], [0.095, 0.06], [0, 0.1, "red"]], 10);
		m.mirror(from, true);
	}
	// Brow plate: a hexagonal scute on tier 2; a gilt-edged shield with a gold wolf relief on tier 3; on the legendary a larger shield
	// carrying a small gold wolf's-head badge (its eyes are lit red by the legend FX), flanked by gold scrolls.
	const bend: Bend = (x, y, h) => BROW.PointToWorldSpace(V3(x, y, -h + 0.9 * x * x));
	if (t === 2) {
		plate(m, polygon(6, 0.13, PI / 6), new Vector2(0, 0), [...edge(0.03, 0.045), [0.045, 0.045, "black"]], "red", 0.02, bend, 2);
		rivet(m, bend(0, 0, 0.045), BROW.LookVector, 0.036);
	} else {
		const sc = t === 4 ? 0.82 : 0.66;
		const shield = [v2(0, -0.3), v2(0.17, -0.24), v2(0.31, 0.02), v2(0.19, 0.3), v2(0, 0.36), v2(-0.19, 0.3), v2(-0.31, 0.02), v2(-0.17, -0.24)].map((q) => q.mul(sc));
		plate(m, shield, v2(0, 0), [...edge(0.035, 0.055), [0.055, 0.055, "black"], [0.08, 0.06, "black"]], "red", 0.015, bend, 1);
		if (t === 3) medallion(m, bend(0, 0.01, 0.05), BROW.LookVector, 0.11, t);
		else {
			lathe(m, facing(bend(0, 0, 0.05), BROW.LookVector), [[0.15, -0.03], [0.15, 0.02, "dgold"], [0.14, 0.035, "hi"], [0.125, 0.03, "gold"], [0.115, 0.015, "dgold"], [0, 0.015, "black"]], 18);
			wolfSnout(m, emblemCF(), EMBLEM_K, 0, 0.3, false, 0, false, false, SNOUT, EMBLEM_LZ, "gold", true);
			// Its pricked ears, standing up the plate above the brow.
			for (const s of [-1, 1]) {
				const r = bend(s * 0.075, 0.12, 0.07);
				blade(m, [r, bend(s * 0.1, 0.19, 0.075), bend(s * 0.115, 0.255, 0.07)], (q) => 0.05 * (1 - q) ** 0.8 + 0.004, 0.03, BROW.LookVector, "gold");
			}
			for (const s of [-1, 1]) {
				scroll(m, bend(s * 0.2, -0.1, 0.07), BROW.RightVector, BROW.UpVector, 0.05, 1.3, s);
				scroll(m, bend(s * 0.19, 0.13, 0.07), BROW.RightVector, BROW.UpVector, 0.04, 1.2, -s);
			}
		}
	}
	// Right side, mirrored: cheek guard, ear crest.
	const from = m.p.size();
	// Cheek guard hanging from the brow band in front of the ear, flaring a little at the foot.
	const cheek: Surface = (u, v) => {
		const a = rad(60 + 18 * v ** 1.5 + (112 - 60 - 18 * v ** 1.5) * u);
		const r = 0.715 + 0.06 * v * v;
		return V3(r * sin(a), 0.36 - v * (0.56 + 0.07 * sin(u * PI)), -r * cos(a));
	};
	sheet(m, cheek, 10, [{ to: 1, rows: 6, s: "red", ur: 1 }], 0.03);
	const rim: Vector3[] = [];
	for (let i = 0; i <= 6; i++) rim.push(cheek(0, i / 6));
	for (let i = 1; i <= 10; i++) rim.push(cheek(i / 10, 1));
	for (let i = 5; i >= 0; i--) rim.push(cheek(1, i / 6));
	tube(m, rim, 0.026);
	const cn = (u: number, v: number) => {
		const p = cheek(u, v);
		return V3(p.X, 0, p.Z).Unit;
	};
	if (t === 2) {
		for (const v of [0.3, 0.7]) rivet(m, cheek(0.5, v).add(cn(0.5, v).mul(0.03)), cn(0.5, v), 0.028);
	} else {
		medallion(m, cheek(0.5, 0.42).add(cn(0.5, 0.42).mul(0.03)), cn(0.5, 0.42), 0.1, t);
		// An inner gold line following the rim (legendary only).
		const lines = t === 4 ? [0.12] : [];
		for (const d of lines) {
			const inset: Vector3[] = [];
			for (let i = 0; i <= 6; i++) inset.push(cheek(d, (i / 6) * (1 - d)));
			for (let i = 1; i <= 8; i++) inset.push(cheek(d + (i / 8) * (1 - 2 * d), 1 - d));
			for (let i = 5; i >= 0; i--) inset.push(cheek(1 - d, (i / 6) * (1 - d)));
			tube(m, inset.map((p) => p.add(V3(p.X, 0, p.Z).Unit.mul(0.02))), 0.011, false, 4, "gold");
		}
	}
	// Ear crest: a small pricked wolf's ear standing on the bowl, engraved plate in a trim rim, fur inside, a ring at its root from tier 3.
	const eh = t === 2 ? 0.3 : t === 3 ? 0.32 : 0.42;
	const ew = eh * 0.38;
	const base = WB(rad(84), rad(60)).mul(0.98);
	const ec = new CFrame(base).mul(CFrame.Angles(rad(-12), rad(-22), rad(-24)));
	const eo = [v2(-ew, 0), v2(ew, 0), v2(ew * 0.86, eh * 0.3), v2(ew * 0.42, eh * 0.7), v2(0, eh), v2(-ew * 0.42, eh * 0.62), v2(-ew * 0.86, eh * 0.28)];
	plate(m, eo, v2(0, eh * 0.34), [...edge(0.025, 0.045), [0.035, 0.04, "black"]], "red", 0.035, (x, y, hh) => ec.PointToWorldSpace(V3(x, y, -hh + 0.9 * x * x)), 2);
	plate(m, eo, v2(0, eh * 0.34), thin(0.02, 0.03), "red", 0.02, (x, y, hh) => ec.PointToWorldSpace(V3(x, y, hh + 0.9 * x * x + 0.02)), 1);
	plate(m, eo.map((q) => q.mul(0.55).add(v2(0, eh * 0.06))), v2(0, eh * 0.24), thin(0.015, 0.03), "fur", 0.02, (x, y, hh) => ec.PointToWorldSpace(V3(x, y, -hh - 0.05 + 0.9 * x * x)), 2);
	if (t >= 3) lathe(m, facing(ec.PointToWorldSpace(V3(0, 0.01, -0.01)), ec.UpVector), [[ew * 1.05, -0.02], [ew * 1.1, 0.01, "dgold"], [ew * 1.05, 0.035, "hi"], [ew * 0.95, 0.04], [ew * 0.9, 0.02, "dgold"]], 12);
	m.mirror(from, true);
	// Lamellar neck guard behind the cheek guards.
	const A0 = rad(106);
	const A1 = rad(254);
	const curtain: Surface = (u, v) => {
		const a = A1 + (A0 - A1) * u;
		const back = math.sin(((a - A0) / (A1 - A0)) * PI);
		const r = 0.69 + 0.03 * v + 0.13 * v * v * (0.4 + 0.6 * back);
		return V3(r * sin(a), 0.36 - v * ((t === 4 ? 0.62 : 0.54) + 0.08 * back), -r * cos(a));
	};
	sheet(m, curtain, 16, [{ to: 0.42, rows: 2, s: "lam", ur: 1.25 }, { to: 0.84, rows: 2, s: "lam", ur: 1.25, uo: 1 / 32 }, { to: 1, rows: 1, s: t === 4 ? "fil" : "plain", ur: 4 }], 0.04);
	const nrim: Vector3[] = [];
	for (let i = 0; i <= 5; i++) nrim.push(curtain(0, i / 5));
	for (let i = 1; i <= 16; i++) nrim.push(curtain(i / 16, 1));
	for (let i = 4; i >= 0; i--) nrim.push(curtain(1, i / 5));
	tube(m, nrim, 0.034);
}

function wolfTorso(m: Soup, t: WolfTier): void {
	const shell: Surface = (u, v) => {
		const y = 1.18 - v * 2.32;
		const [sx, sz] = shellAt(y);
		const [x, z] = boxy(u * 2 * PI + PI, sx, sz, 0.4);
		return V3(x, y, z);
	};
	sheet(m, shell, 40, [{ to: 0.5, rows: 5, s: "red", ur: 4 }, { to: 1, rows: 4, s: "black", ur: 2 }], 0.03, false);
	{
		const [sx, sz] = shellAt(-1.12);
		tube(m, loop(sx, sz, -1.12, 0.4, 40), 0.05, true);
		tube(m, along((q) => V3(0.66 * sin(q * 2 * PI), 1.3 - 0.07 * cos(q * 2 * PI), -0.66 * cos(q * 2 * PI) - 0.02), 32).filter((_, i) => i < 32), 0.045, true);
	}
	// One breastplate, a trim rim.
	const half = [v2(0.0, 1.02), v2(0.4, 1.06), v2(0.74, 0.98), v2(0.9, 0.7), v2(0.9, 0.32), v2(0.78, 0.0), v2(0.5, -0.16), v2(0.0, -0.22)];
	const outline: Vector2[] = [...half];
	for (let i = half.size() - 2; i >= 1; i--) outline.push(v2(-half[i].X, half[i].Y));
	plate(m, outline, v2(0, 0.42), [...edge(0.07, 0.1), [0.085, 0.07, "plain"], [0.105, 0.08, "gold"], [0.115, 0.07, "dgold"], [0.15, 0.09, "dgold"]], "red", 0.08, chestBend, 4);
	if (t === 4 && glow) {
		// Thin ice inlay on the breastplate's cap: a line inset round its edge, and one down the sternum.
		const capH = (q: Vector2, f: number) => {
			const v = q.sub(v2(0, 0.42));
			const g = f / math.max(0.2, 1 - 0.15 / v.Magnitude);
			return 0.09 + 0.08 * (1 - math.min(1, g) ** 2) + 0.014;
		};
		const ring: Vector3[] = [];
		const n = outline.size();
		for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) {
			const q = outline[i].Lerp(outline[(i + 1) % n], j / 3);
			const f = 0.74;
			const at = v2(0, 0.42).add(q.sub(v2(0, 0.42)).mul(f));
			ring.push(chestBend(at.X, at.Y, capH(q, f)));
		}
		tube(glow, ring, 0.013, true, 4);
	}
	if (t === 2) {
		// Tier 2: two more raised plates stacked on the breastplate (a pectoral shield and a sternum guard), each with a bright iron rim.
		const inner = outline.map((q) => v2(q.X * 0.74, 0.5 + (q.Y - 0.42) * 0.66));
		plate(m, inner, v2(0, 0.5), [...edge(0.05, 0.07), [0.06, 0.05, "black"], [0.075, 0.06, "gold"], [0.085, 0.05, "hi"], [0.1, 0.06, "dgold"]], "red", 0.06, (x, y, h) => chestBend(x, y, h + 0.1), 3);
		const core = outline.map((q) => v2(q.X * 0.4, 0.62 + (q.Y - 0.42) * 0.4));
		plate(m, core, v2(0, 0.62), [...edge(0.04, 0.06), [0.05, 0.04, "black"], [0.065, 0.05, "gold"], [0.075, 0.04, "hi"], [0.09, 0.05, "dgold"]], "red", 0.05, (x, y, h) => chestBend(x, y, h + 0.2), 3);
	}
	// Claw rake torn diagonally from the right shoulder to the left hip: bone claws over blued cuts (two on tier 2, three above).
	const nC = 3;
	for (let i = 0; i < nC; i++) {
		const o = (i - (nC - 1) / 2) * 0.15;
		const at = (q: number, lift: number) => {
			const x = 0.66 - 1.3 * q + o * 0.9 + 0.04 * sin(q * PI);
			const y = 0.96 - 0.98 * q - o * 0.5;
			const f = math.min(1, math.sqrt(x * x + (y - 0.42) * (y - 0.42)) / 0.9);
			return chestBend(x, y, lift + 0.14 * (1 - f * f));
		};
		blade(m, along((q) => at(q, 0.1), 14), (q) => 0.07 * sin(math.min(1, q * 1.08) * PI) ** 0.6 + 0.004, 0.012, V3(0, 0, -1), "black");
		blade(m, along((q) => at(0.04 + 0.92 * q, 0.125 + 0.02 * sin(q * PI)), 14), (q) => 0.058 * sin(math.max(0.03, q) * PI) ** 0.7 + 0.004, 0.032, V3(0.3, 0, -1).Unit, "bone");
	}
	// Belly: laminar hoops, each over the one below, a trim rim on each; a row of bone fangs hangs from the lowest (two on tier 4).
	const rows = t === 2 ? 2 : 3;
	const pitch = 0.84 / rows;
	for (let row = rows - 1; row >= 0; row--) {
		const top = -0.1 - row * pitch;
		const band = (u: number, v: number) => {
			const y = top - v * (pitch + 0.04);
			const [sx, sz] = shellAt(y);
			const o = 0.015 + 0.016 * (rows - 1 - row) + 0.025 * v;
			const [x, z] = boxy(u * 2 * PI + PI, sx + o, sz + o, 0.4);
			return V3(x, y, z);
		};
		sheet(m, band, 40, [{ to: 1, rows: 2, s: t === 4 || (t === 2 && row % 2 === 0) ? "fil" : "plain", ur: 6 }], 0.03);
		tube(m, along((q) => band(q, 1), 28).filter((_, i) => i < 28), t >= 3 ? 0.028 : 0.02, true, 4, t >= 3 ? "gold" : "dgold");
		const fangRow = row === rows - 1 || (t === 4 && row === rows - 3);
		if (!fangRow) continue;
		const nF = t === 2 ? 7 : t === 3 ? 9 : 11;
		const span = t === 2 ? 0.14 : t === 3 ? 0.18 : 0.21;
		for (let i = 0; i < nF; i++) {
			const u = 0.5 + ((i / (nF - 1)) * 2 - 1) * span;
			const p = band(u, 0.97);
			const out = V3(p.X, 0, p.Z).Unit;
			const L = (row === rows - 1 ? 0.3 : 0.2) * (t === 4 ? 1.1 : 1) * (i % 2 === 0 ? 1 : 0.7) * (1 - 0.35 * math.abs((i / (nF - 1)) * 2 - 1));
			claw(m, p.add(out.mul(0.012)), V3(0, -L * 0.5, 0).add(out.mul(0.01)), V3(0, -L, 0).add(out.mul(0.07)), 0.055, out);
		}
	}
	// Fur mantle round the shoulders (smaller and thinner on the lower tiers), open at the throat, ragged pointed fringe.
	const mantle: [number, number, number, number, number, number, number, number][] = t === 2
		? [[0.95, 0.78, 1.2, 0.42, 0.46, 0.9, 18, 0.24], [0.64, 0.58, 1.38, 0.62, 0.3, 0.45, 20, 0.22]]
		: t === 3
			? [[0.82, 0.68, 1.28, 0.55, 0.52, 0.55, 18, 0.22]]
			: [[0.9, 0.72, 1.24, 0.62, 0.5, 0.62, 22, 0.2]];
	for (const [rx, rz, y, reach, drop, gap, n, tuft] of mantle) {
		const at = (u: number) => gap + u * (2 * PI - 2 * gap);
		furBand(m, (u) => {
			const [x, z] = boxy(at(u), rx, rz, 0.7);
			return V3(x, y, z);
		}, (u) => {
			const [x, z] = boxy(at(u), rx, rz, 0.7);
			return V3(x, 0, z).Unit;
		}, reach, drop, n, tuft);
		if (t >= 3) {
			// Gold piping along the root of the mantle.
			tube(m, along((q) => {
				const [x, z] = boxy(at(q), rx, rz, 0.7);
				return V3(x, y + 0.01, z);
			}, 28), 0.03, false, 5, "gold");
		}
	}
	if (t === 4) {
		// A small ice stone clasping the throat (the legendary glow rests here). The back is covered by the wolf hide (wolfHide).
		roundGem(m, facing(chestBend(0, 1.0, 0.17), V3(0, 0.25, -1)), 0.06);
	}
}

function wolfWaist(m: Soup, t: WolfTier): void {
	const belt: Surface = (u, v) => {
		const [x, z] = boxy(u * 2 * PI + PI, 0.93, 0.68, 0.55);
		return V3(x, 0.17 - v * 0.32, z - 0.04);
	};
	sheet(m, belt, 36, [{ to: 1, rows: 1, s: t === 3 ? "plain" : "fil", ur: 4 }], 0.03, false);
	tube(m, loop(0.94, 0.69, 0.17, 0.55, 40, -0.04), 0.04, true);
	tube(m, loop(0.94, 0.69, -0.15, 0.55, 40, -0.04), 0.04, true);
	// A row of bone fangs hangs from the belt across the front (no buckle).
	const nF = t === 2 ? 7 : t === 3 ? 11 : 15;
	const span = t === 2 ? 0.17 : t === 3 ? 0.24 : 0.3;
	for (let i = 0; i < nF; i++) {
		const f = (i / (nF - 1)) * 2 - 1;
		if (t >= 3 && math.abs(f) < 0.3) continue; // the gold plaque hangs there
		const a = 2 * PI * (0.5 + f * span);
		const [x, z] = boxy(a, 0.95, 0.7, 0.55);
		const p = V3(x, -0.14, z - 0.04);
		const out = V3(x, 0, z).Unit;
		const L = (t === 4 ? 0.5 : t === 3 ? 0.42 : 0.36) * (i % 2 === 0 ? 1 : 0.66) * (1 - 0.3 * math.abs(f)) * (i === (nF - 1) / 2 ? 1.2 : 1);
		claw(m, p.add(out.mul(0.01)), V3(0, -L * 0.5, 0).add(out.mul(0.01)), V3(0, -L, 0).add(out.mul(0.06)), 0.065, out);
	}
	if (t === 2) return;
	// A gold wolf plaque hanging on two short chains from the front of the belt.
	{
		const r = t === 4 ? 0.22 : 0.18;
		const c = V3(0, -0.3 - r, -0.8);
		for (const sx of [-1, 1]) tube(m, [V3(sx * 0.08, -0.12, -0.75), c.add(V3(sx * 0.08, r * 0.8, 0))], 0.022, false, 5, "gold");
		medallion(m, c, V3(0, 0.1, -1).Unit, r, t);
	}
	// Fur at the hips.
	for (const s of [-1, 1]) {
		const a0 = s * 1.45;
		furBand(m, (u) => {
			const a = PI + a0 + (u - 0.5) * 0.6 * s;
			const [x, z] = boxy(a, 0.96, 0.72, 0.55);
			return V3(x, -0.1, z - 0.04);
		}, (u) => {
			const a = PI + a0 + (u - 0.5) * 0.6 * s;
			const [x, z] = boxy(a, 0.96, 0.72, 0.55);
			return V3(x, 0, z).Unit;
		}, 0.1, t === 4 ? 0.6 : 0.46, 4, 0.16);
	}
	// The tail: a fur brush hanging from the small of the back, dark at the root, pale at the tip.
	const len = t === 4 ? 1.0 : 0.85;
	const c0 = V3(0, 0.0, 0.6);
	const c1 = V3(0, -0.5 * len, 1.55);
	const c2 = V3(0.1, -1.75 * len, 1.5);
	const spine = (q: number) => bez(c0, c1, c2, q);
	const nrmAt = (q: number) => spine(math.min(1, q + 0.02)).sub(spine(math.max(0, q - 0.02))).Unit;
	const tail: Surface = (u, v) => {
		const T = nrmAt(v);
		const other = T.Cross(Vector3.xAxis).Unit;
		const side = other.Cross(T).Unit;
		const r = (t === 4 ? 0.32 : 0.28) * (1 - v) ** 0.55 * (0.45 + 0.55 * sin(math.min(1, v * 3) * PI * 0.5));
		const a = u * 2 * PI;
		return spine(v).add(side.mul(cos(a) * r)).add(other.mul(sin(a) * r));
	};
	sheet(m, tail, 16, [{ to: 1, rows: 12, s: "fur", ur: (9 * 40) / 1024 }], 0.03);
	for (let i = 0; i < 5; i++) {
		const p = tail(i / 5, 0.9);
		const d = spine(1).sub(spine(0.9)).Unit;
		blade(m, curve(p, p.add(d.mul(0.12)), p.add(d.mul(0.26 * len)), 5), (q) => 0.05 * (1 - q) + 0.003, 0.02, p.sub(spine(0.9)).Unit, "fur");
	}
}

const CREST_HEAD_K = 1.3;
/** A wolf head on the point of the right shoulder, snarling outward and forward: muzzle, tall ears, open jaw full of fangs, a fur ruff. */
function shoulderHead(m: Soup, k: number, body: Strip): void {
	wolfSnout(m, crestHeadCF(), k, 3, 0.3, false, 0.5, true, true, SNOUT, 1.2, body);
	const hc = crestHeadCF();
	furBand(m, (u) => hc.PointToWorldSpace(V3((u * 2 - 1) * 0.46 * k, 0.24 * k, 0.08)), () => hc.VectorToWorldSpace(V3(0, 0.2, 1)).Unit, 0.18 * k, 0.34 * k, 7, 0.18);
}
const crestHeadCF = () => frameOn(V3(-0.26, 0.45, -0.02).add(V3(1.2, 0.33, 0.1)).add(V3(0.74, 0.5, -0.06)), V3(0.85, -0.16, -0.5).Unit.mul(-1));
/** A raised gold medallion: rim, bevel, dark sunk field and a gold wolf's head in relief (ice eyes on tier 4). axis = out of the plate. */
function medallion(m: Soup, at: Vector3, axis: Vector3, r: number, t: WolfTier): void {
	const cf = facing(at, axis);
	lathe(m, cf, [[r * 1.02, -0.03], [r * 1.02, r * 0.16, "dgold"], [r * 0.94, r * 0.3, "hi"], [r * 0.84, r * 0.28, "gold"], [r * 0.76, r * 0.12, "dgold"], [r * 0.72, r * 0.1, "black"], [0, r * 0.1, "black"]], 18);
	// The wolf's head in relief: a raised gold mask (ears, brow, tapering muzzle) standing on the sunk field, ice eyes on tier 4.
	const fr = frameOn(at.add(axis.Unit.mul(r * 0.1)), axis);
	const head = [v2(0, -0.62), v2(0.16, -0.5), v2(0.3, -0.12), v2(0.46, 0.08), v2(0.58, 0.62), v2(0.3, 0.32), v2(0, 0.36), v2(-0.3, 0.32), v2(-0.58, 0.62), v2(-0.46, 0.08), v2(-0.3, -0.12), v2(-0.16, -0.5)].map((q) => q.mul(r * 0.95));
	plate(m, head, v2(0, 0), [[0, -0.01, "dgold"], [0, r * 0.12, "dgold"], [r * 0.08, r * 0.24, "hi"]], "gold", r * 0.22, (x, y, h) => fr.PointToWorldSpace(V3(x, y, h)), 2);
	for (const s of [-1, 1]) {
		const e = fr.PointToWorldSpace(V3(s * r * 0.2, r * 0.06, r * 0.47));
		blade(m, [e.add(fr.RightVector.mul(-s * r * 0.1)).add(fr.UpVector.mul(r * 0.04)), e, e.add(fr.RightVector.mul(s * r * 0.1)).add(fr.UpVector.mul(r * 0.06))], (q) => r * 0.07 * sin(q * PI) ** 0.6 + 0.002, 0.012, fr.LookVector, t === 4 ? "gem" : "black");
	}
}
function wolfShoulder(m: Soup, crest: boolean, ks: number[], nClaw: number, t: WolfTier, head = true): void {
	const J = V3(-0.26, 0.45, -0.02).add(crest ? V3(1.2, 0.33, 0.1) : Vector3.zero);
	const lames: [Vector3, Vector3, Vector3, number][] = [
		[V3(0.15, -0.16, 0), V3(0.7, -0.14, 0), V3(0.69, -0.52, 0), 0.48],
		[V3(0.1, 0.06, 0), V3(0.79, 0.1, 0), V3(0.79, -0.22, 0), 0.53],
		[V3(-0.04, 0.5, 0), V3(0.76, 0.5, 0), V3(0.73, 0.22, 0), 0.56],
		[V3(-0.11, 0.57, 0), V3(0.72, 0.58, 0), V3(1.12, 0.7, 0), 0.6],
	];
	let lowest = 9;
	for (const k of ks) lowest = math.min(lowest, k);
	lames.forEach(([a, b, c, rz], k) => {
		if (k >= 2 !== crest || !ks.includes(k)) return;
		const f: Surface = (u, v) => {
			const phi = (u * 2 - 1) * rad(82);
			const q = bez(a, b, c, v);
			const s = cos(phi);
			const pull = s ** 0.6;
			const x = a.X - 0.05 + (q.X - a.X + 0.05) * pull;
			const lift = v * v * 0.2 * (1 - s);
			return J.add(V3(x, q.Y - (k === 3 ? 0.34 : 0.26) * (1 - s) - lift, rz * sin(phi) * (0.8 + 0.2 * v)));
		};
		const bands: Band[] = k === 3 ? [{ to: 0.8, rows: 5, s: "red", ur: 1 }, { to: 1, rows: 1, s: "fil", ur: 3 }] : [{ to: 1, rows: 6, s: k === 1 || ks.size() < 3 ? "red" : "plain", ur: 1 }];
		sheet(m, (u, v) => f(1 - u, v), 14, bands, 0.035);
		const nrm = (u: number, v: number) => {
			const n = f(u + 0.02, v).sub(f(u - 0.02, v)).Cross(f(u, math.min(1, v + 0.04)).sub(f(u, v - 0.04))).Unit;
			return n.Dot(f(u, v).sub(J.sub(V3(0, 0.3, 0)))) < 0 ? n.mul(-1) : n;
		};
		for (const u of [0.13, 0.87]) stud(m, f(u, 0.86).add(nrm(u, 0.86).mul(0.006)), nrm(u, 0.86), 0.04);
		tube(m, along((q) => f(0.03 + 0.94 * q, 1), 16), (q) => 0.026 * math.min(1, 0.2 + 8 * math.min(q, 1 - q)), false, 5, "gold");
		if (t === 4 && glow) tube(glow, along((q) => f(0.1 + 0.8 * q, 0.72).add(nrm(0.1 + 0.8 * q, 0.72).mul(0.04)), 14), 0.012, false, 4);
		const back = V3(0, 0, 1);
		if (k < 3) {
			// Hooked bone claws from the lower edge, sweeping back.
			const len = k === 0 ? 0.5 : k === 1 ? 0.44 : 0.36;
			for (let i = 0; i < nClaw; i++) {
				const u = nClaw === 3 ? 0.36 + 0.2 * i : 0.42 + 0.3 * i;
				const p = f(u, 0.96);
				const down = p.sub(f(u, 0.8)).Unit;
				claw(m, p.sub(down.mul(0.05)), down.mul(0.1).add(back.mul(len * 0.35)), down.mul(0.06).add(back.mul(len)).add(V3(0, 0.04, 0)), 0.115 - 0.01 * i, nrm(u, 0.97));
			}
			if (k === lowest) {
				// Fur trim along the lower edge of the lowest lame (a thick pelt on the low tier, which has no paw or wolf head).
				const big = t === 2;
				furBand(m, (u) => f(0.06 + 0.88 * u, 0.93).add(nrm(0.06 + 0.88 * u, 0.93).mul(0.03)), (u) => nrm(0.06 + 0.88 * u, 0.93), big ? 0.16 : 0.1, big ? 0.42 : 0.26, 8, big ? 0.26 : 0.18);
				if (big) furBand(m, (u) => f(0.04 + 0.92 * u, 0.06).add(nrm(0.04 + 0.92 * u, 0.06).mul(0.04)), (u) => nrm(0.04 + 0.92 * u, 0.06).add(V3(0, 0.4, 0)).Unit, 0.14, 0.34, 9, 0.22);
			}
			if (k === 1 && t === 4) medallion(m, f(0.5, 0.42), nrm(0.5, 0.42), 0.15, t);
		} else {
			for (let i = 0; i < 3; i++) {
				const r = f(0.34 + 0.16 * i, 0.5).add(V3(0.02, 0.02, 0));
				// Claw spikes rearing up and out from the shoulder, so they break the outline seen from the front.
				const len = 0.78 - 0.12 * i;
				claw(m, r, V3(0.1, len * 0.4, len * 0.2), V3(0.26, len * 0.85, len * 0.45), 0.12 - 0.012 * i, V3(1, -0.3, 0.2).Unit);
			}
		}
	});
	// Tier 3 stays plain (lames and claw spikes only); the legendary carries a red-eyed wolf head on each shoulder.
	if (crest && t === 4 && head) shoulderHead(m, CREST_HEAD_K, "red");
}

/** Catmull-Rom through points, t in 0..1. */
function spline(P: Vector3[], t: number): Vector3 {
	const n = P.size() - 1;
	const f = math.clamp(t, 0, 1) * n;
	const i = math.min(math.floor(f), n - 1);
	const q = f - i;
	const a = P[math.max(0, i - 1)];
	const b = P[i];
	const c = P[i + 1];
	const d = P[math.min(n, i + 2)];
	return b.mul(2).add(c.sub(a).mul(q)).add(a.mul(2).sub(b.mul(5)).add(c.mul(4)).sub(d).mul(q * q)).add(b.mul(3).sub(a).sub(c.mul(3)).add(d).mul(q * q * q)).mul(0.5);
}
/** A wolf's leg of the pelt hanging from `at` along `down`: a fur flap ending in three bone claws. */
function peltLeg(m: Soup, at: Vector3, down: Vector3, out: Vector3, L: number): void {
	const tip = at.add(down.mul(L));
	blade(m, curve(at, at.Lerp(tip, 0.5).add(out.mul(0.04)), tip, 5), (q) => 0.075 * (1 - 0.35 * q) + 0.01, 0.035, out, "fur");
	const side = down.Cross(out).Unit;
	for (let i = -1; i <= 1; i++) claw(m, tip.add(side.mul(i * 0.04)), down.mul(0.05).add(out.mul(0.02)), down.mul(0.1).sub(out.mul(0.02)), 0.03, out);
}
/** The legendary's wolf hide spread over the upper back, across both shoulder blades, outside the cape, with ragged edges and hind legs. */
function wolfHide(m: Soup): void {
	const hide: Surface = (u, v) => {
		const w = u * 2 - 1;
		const x = w * (0.8 - 0.16 * v) + 0.03 * sin(v * 30) * w ** 3;
		const y = 1.1 - 1.2 * v - 0.1 * w * w * v;
		return V3(x, y, 1.0 + 0.1 * v + 0.12 * (1 - w * w) * (1 - 0.5 * v));
	};
	// Layered locks: the fur strip (dark root, pale tip) repeated down the hide.
	const locks: Band[] = [];
	for (let i = 1; i <= 5; i++) locks.push({ to: i / 5, rows: 2, s: "fur", ur: 0.35 });
	sheet(m, hide, 12, locks, 0.03);
	furBand(m, (u) => hide(0.04 + 0.92 * u, 1), () => V3(0, -0.4, 1).Unit, 0.06, 0.22, 7, 0.16);
	for (const u of [0.1, 0.9]) peltLeg(m, hide(u, 1), V3(0, -1, 0.15).Unit, V3(0, 0, 1), 0.36);
}

/** Long splints hanging from a band round the thigh, `len` studs long, and a laminar knee. */
function wolfTasset(m: Soup, len: number, gold = false, a0 = -40, a1 = 165, knee = true, out = 0): void {
	const A0 = rad(a0);
	const A1 = rad(a1);
	const spot = (ang: number, y: number, h: number) => {
		const t = math.clamp((0.95 - y) / 1.6, 0, 1.2);
		const [x, z] = polar(ang, 0.45 + 0.13 * t + h + out, 0.49 + 0.13 * t + h + out, 3.4);
		return V3(x + 0.02, y, z);
	};
	sheet(m, (u, v) => spot(A1 + (A0 - A1) * u, 0.95 - v * (len + 0.1), -0.015), 16, [{ to: 1, rows: 4, s: "black", ur: 1 }], 0.03);
	sheet(m, (u, v) => spot(A1 + (A0 - A1) * u, 0.96 - v * 0.16, 0.03), 16, [{ to: 1, rows: 1, s: gold && out === 0 ? "plain" : "fil", ur: 4 }], 0.03);
	tube(m, along((q) => spot(A1 + (A0 - A1) * q, 0.96, 0.035), 16), 0.02, false, 5, "dgold");
	tube(m, along((q) => spot(A1 + (A0 - A1) * q, 0.8, 0.035), 16), 0.02, false, 5, "dgold");
	const n = gold ? 5 : 6;
	const half = (A1 - A0) / n / 2;
	for (let c = 0; c < n; c++) {
		const mid = A0 + (A1 - A0) * ((c + 0.5) / n);
		const lift = 0.02 + 0.018 * (c % 2);
		const L = len * (1 - 0.06 * math.abs(c - 1.5));
		const o = [v2(-1, 0), v2(-1, -0.7), v2(-0.92, -0.84), v2(-0.7, -0.94), v2(-0.36, -0.99), v2(0, -1), v2(0.36, -0.99), v2(0.7, -0.94), v2(0.92, -0.84), v2(1, -0.7), v2(1, 0)].map((q) => v2(q.X * (gold ? 0.2 : 0.13), q.Y * L));
		const bend: Bend = (x, y, h) => spot(mid + (x / (gold ? 0.2 : 0.13)) * half * 0.94, 0.82 + y, lift + h + (-y / L) * 0.05);
		plate(m, o, v2(0, -L * 0.5), [[0, -0.02, "dgold"], [0, 0.03, "dgold"], [0.014, 0.04, "dgold"], [0.024, 0.03, "dgold"]], "red", 0.03, bend, 3);
		if (glow && !gold) tube(glow, along((q) => bend(0, -0.16 - q * L * 0.72, 0.072), 8), 0.011, false, 4);
		rivet(m, bend(0, -0.08, 0.05), bend(0, -0.08, 1).sub(bend(0, -0.08, 0)).Unit, 0.035);
	}
	if (a0 !== -40 || !knee) return; // the rear arc has no knee cop, nor the low tier
	const cop: Surface = (u, v) => {
		const a = rad(82) * (1 - 2 * u);
		const e = rad(48 - 128 * v);
		return V3(0.45 * sin(a) * cos(e) ** 0.35, -0.8 + 0.44 * sin(e), -0.52 * cos(a) ** 0.6 * cos(e) ** 0.6);
	};
	sheet(m, cop, 12, [{ to: 1, rows: 7, s: gold ? "red" : "plain", ur: 0.6 }], 0.03);
	tube(m, along((q) => cop(q, 0), 12), 0.028, false, 5, gold ? "dgold" : "gold");
	const outOf = (p: Vector3) => p.sub(V3(0, -0.8, 0)).Unit;
	for (let k = 0; k < (gold ? 2 : 3); k++) {
		const pts = along((q) => {
			const p = cop(0.18 + 0.64 * q, 0.42 + 0.14 * k);
			return p.add(outOf(p).mul(0.03));
		}, 7);
		blade(m, pts, (q) => 0.036 * math.sin(math.max(0.04, q) * PI) ** 0.5 + 0.004, 0.024, V3(0, 0.2, -1).Unit, "gold");
	}
	const c0 = cop(0.5, 0.32);
	stud(m, c0.add(outOf(c0).mul(0.02)), outOf(c0), 0.06);
}

function wolfGreave(m: Soup, t: WolfTier): void {
	greave(m, [{ to: 0.8, rows: t === 2 ? 3 : 4, s: "red", ur: 1.4 }, { to: 1, rows: 1, s: t === 4 ? "fil" : "plain", ur: 3 }]);
	// Bone claws hang over the shin from its top edge: three, five on the higher tiers.
	const nC = t === 2 ? 3 : 5;
	for (let i = 0; i < nC; i++) {
		const x = (i - (nC - 1) / 2) * (t === 2 ? 0.13 : 0.1);
		const z = -0.54 * (1 - (math.abs(x) / 0.43) ** 4.6) ** (1 / 4.6) - 0.045;
		const L = (t === 2 ? 0.44 : 0.36) * (1 - 0.3 * math.abs(i - (nC - 1) / 2) / ((nC - 1) / 2 || 1));
		claw(m, V3(x, 0.3, z + 0.01), V3(0, -L * 0.5, -0.015), V3(x * 0.15, -L, -0.075), 0.06, V3(0, 0, -1));
	}
	if (t === 2) return;
	medallion(m, V3(0, -0.2, -0.585), V3(0, 0.08, -1).Unit, 0.13, t);
	for (const sx of [-1, 1]) {
		const rail = along((q) => {
			const [x, z] = polar(sx * rad(62), 0.455, 0.53, 4.6);
			return V3(x, 0.26 - q * 0.5, z);
		}, 10);
		tube(m, rail, 0.02, false, 5, "dgold");
	}
}

function wolfBoot(m: Soup, t: WolfTier): void {
	boot(m, t >= 3);
	if (t < 4) return;
	// Fur cuff round the ankle.
	const ring = (u: number) => {
		const [x, z] = polar(u * 2 * PI, 0.44, 0.52, 4);
		return V3(x, 0.26, z + 0.22);
	};
	furBand(m, ring, (u) => {
		const p = ring(u);
		return V3(p.X, 0.6, p.Z - 0.22).Unit;
	}, 0.1, 0.18, 9, 0.1);
}

function wolfBracer(m: Soup, t: WolfTier): void {
	if (t === 4) {
		// Gauntlet: a flared, gilt-rimmed cuff over the back of the hand, and a fur cuff at the elbow (same frame as bracer()).
		const E = V3(-0.16, 0.39, 0);
		const W = V3(0.08, -0.6, -0.23);
		const y = E.sub(W).Unit;
		const x = Vector3.xAxis.sub(y.mul(y.X)).Unit;
		const cf = CFrame.fromMatrix(W, x, y);
		const flare: Surface = (u, v) => {
			const [bx, bz] = polar(rad(-90) + u * 2 * PI, 0.445, 0.485, 4);
			const k = 1.06 + 0.32 * v;
			return cf.PointToWorldSpace(V3(bx * k, 0.06 - v * 0.2, bz * k + 0.11));
		};
		sheet(m, flare, 20, [{ to: 0.75, rows: 2, s: "red", ur: 1.4 }, { to: 1, rows: 1, s: "fil", ur: 5 }], 0.03);
		tube(m, along((q) => flare(q, 1), 20).filter((_, i) => i < 20), 0.032, true, 5);
		tube(m, along((q) => flare(q, 0), 20).filter((_, i) => i < 20), 0.026, true, 4);
		const axis = (v: number) => cf.PointToWorldSpace(V3(0, 0.06 - v * 0.2, 0.11));
		for (let i = 0; i < 6; i++) {
			const u = (i + 0.5) / 6;
			const p = flare(u, 0.42);
			const o = p.sub(axis(0.42)).Unit;
			const tan = flare(u + 0.01, 0.42).sub(flare(u - 0.01, 0.42)).Unit;
			scroll(m, p.add(o.mul(0.02)), tan, y, 0.05, 1.3, i % 2 === 0 ? 1 : -1);
		}
		if (glow) tube(glow, along((q) => flare(q, 0.72).add(flare(q, 0.72).sub(axis(0.72)).Unit.mul(0.02)), 24).filter((_, i) => i < 24), 0.012, true, 4);
		const ring = (u: number) => {
			const [bx, bz] = polar(rad(-90) + u * 2 * PI, 0.48, 0.52, 4);
			return cf.PointToWorldSpace(V3(bx, 0.76, bz + 0.11));
		};
		furBand(m, ring, (u) => ring(u).sub(cf.PointToWorldSpace(V3(0, 0.76, 0.11))).Unit.add(y.mul(0.3)).Unit, 0.1, 0.16, 8, 0);
	}
	bracer(m, (at, out, up) => {
		const side = out.Cross(up).Unit;
		const nC = t === 4 ? 3 : 1;
		for (let i = 0; i < nC; i++) {
			const o = (i - (nC - 1) / 2) * 0.13;
			const base = at.add(out.mul(0.04)).add(side.mul(o)).add(up.mul(0.2));
			claw(m, base, up.mul(-0.12), up.mul(-0.34).add(out.mul(0.06)), 0.055, out);
		}
	});
}

/** Long, nearly straight sabre with a clipped point. Frame as sabre(): grip (0.0855, -1.82), edge +X (the convex side). Guard of two bone fangs, a wolf head for pommel. */
function wolfSword(m: Soup, t: WolfTier): void {
	const X = 0.08;
	// y, spine x, edge x: the edge stays convex all the way, the spine is clipped towards the point.
	const st: [number, number, number][] = [
		[-0.95, -0.07, 0.15], [-0.5, -0.08, 0.155], [0, -0.09, 0.162], [0.5, -0.1, 0.172], [1, -0.11, 0.182], [1.4, -0.12, 0.186], [1.7, -0.13, 0.18], [1.95, -0.1, 0.165], [2.15, -0.03, 0.14], [2.32, 0.03, 0.11], [2.46, 0.07, 0.077],
	];
	for (let i = 0; i < st.size() - 1; i++) {
		const sect = (e: [number, number, number]) => {
			const sp = e[1] * 1.3;
			const ed = e[2] * 1.55;
			const at = (f: number, z: number) => V3(sp + (ed - sp) * f, e[0], z);
			const k = math.min(1, (e[2] - e[1]) / 0.2) * 1.15;
			return [at(0, 0.04 * k), at(0.1, 0.052 * k), at(0.42, 0.05 * k), at(0.5, 0.04 * k), at(0.78, 0.032 * k), at(1, 0)];
		};
		const A = sect(st[i]);
		const B = sect(st[i + 1]);
		// Spine in trim metal, polished flat with the ice engraving, a bright ridge, the bevel, then the white cutting edge.
		const strips: Strip[] = ["steel", "etch", "steel", "steel", "steel"];
		const va = [0.04, 0.04, 0.04, 0, 0.7];
		const vb = [0.96, 0.96, 0.96, 0.62, 1];
		for (let k = 0; k < 5; k++) {
			const ua = (st[i][0] + 1) * 0.62;
			const ub = (st[i + 1][0] + 1) * 0.62;
			const q = [uvIn(strips[k], ua, va[k]), uvIn(strips[k], ua, vb[k]), uvIn(strips[k], ub, vb[k]), uvIn(strips[k], ub, va[k])];
			m.quad(A[k], A[k + 1], B[k + 1], B[k], q[0], q[1], q[2], q[3]);
			const bk = (p: Vector3) => V3(p.X, p.Y, -p.Z);
			m.quad(bk(B[k]), bk(B[k + 1]), bk(A[k + 1]), bk(A[k]), q[3], q[2], q[1], q[0]);
		}
		const w = uvIn("steel", st[i][0], 0.3);
		m.quad(A[0], B[0], V3(B[0].X, B[0].Y, -B[0].Z), V3(A[0].X, A[0].Y, -A[0].Z), w, w, w, w);
	}
	const q = t === 4 ? 1 : t === 3 ? 0.85 : 0.7;
	lathe(m, new CFrame(X, -1.06, 0), [[0.1, -0.07], [0.15, -0.07], [0.2, -0.05, "black"], [0.22, -0.05, "dgold"], [0.23, 0, "hi"], [0.22, 0.05, "dgold"], [0.2, 0.05, "black"], [0.15, 0.08], [0.1, 0.1]], 14, 2);
	// Guard: two bone fangs curving up beside the blade (and a small third on tier 4).
	for (const z of [-1, 1]) {
		blade(m, curve(V3(X + z * 0.17, -1.05, 0), V3(X + z * 0.44 * q, -1.02, 0), V3(X + z * 0.38 * q, -0.66 - 0.1 * q, 0), 8), (u) => 0.085 * q * (1 - u) ** 1.0 + 0.003, 0.045, Vector3.zAxis, "bone");
		if (t === 4) blade(m, curve(V3(X + z * 0.15, -1.1, 0), V3(X + z * 0.3, -1.2, 0), V3(X + z * 0.3, -1.4, 0), 6), (u) => 0.05 * (1 - u) + 0.003, 0.035, Vector3.zAxis, "bone");
	}
	// Grip in leather bands, and the wolf-head pommel facing down.
	lathe(m, new CFrame(X, 0, 0), [[0.1, -1.1], [0.112, -1.6, "black"], [0.1, -2.06, "black"]], 10, 0.3);
	for (let i = 0; i < 3; i++) lathe(m, new CFrame(X, -1.28 - i * 0.34, 0), [[0.1, -0.025], [0.125, 0], [0.1, 0.025]], 10);
	lathe(m, new CFrame(X, -2.08, 0), [[0.09, 0.04], [0.15, 0.0, "dgold"], [0.16, -0.04, "hi"], [0.1, -0.09], [0.06, -0.1]], 12);
	wolfSnout(m, CFrame.fromMatrix(V3(X, -2.16, 0), Vector3.xAxis, V3(0, 0, -1), Vector3.yAxis), t === 4 ? 0.62 : t === 3 ? 0.52 : 0.42, t - 1, 0.24, t === 4, t === 2 ? 0.18 : 0.26);
}

// ---------------------------------------------------------------------------------------------------------------------
// Designs, cache, fitting
// ---------------------------------------------------------------------------------------------------------------------
interface PieceDef {
	name: string;
	limb: string;
	ref: string;
	mirror: boolean;
	build: (m: Soup) => void;
}
interface Design {
	pieces: PieceDef[];
	/** Replaces the look of the stored weapon mesh, which stays as the invisible grip and trail carrier. */
	weapon: PieceDef[];
	/** Atlas layout, when not the standard one. */
	strips?: Record<Strip, [number, number]>;
}
function pair(name: string, ref: string, build: (m: Soup) => void): PieceDef[] {
	return [
		{ name: `${name}_Right`, limb: `Right${ref}`, ref, mirror: false, build },
		{ name: `${name}_Left`, limb: `Left${ref}`, ref, mirror: true, build },
	];
}
/** One tier of the Grey Wolf: the same parts built by the same wolf builders, more of them (and a wolf-head pauldron instead of a paw) higher up. */
function addAll<T extends defined>(to: T[], from: T[]): void {
	for (const x of from) to.push(x);
}
function wolfDesign(t: WolfTier): Design {
	const pieces: PieceDef[] = [
		{ name: "helm", limb: "Head", ref: "Head", mirror: false, build: (m) => wolfHelm(m, t) },
		{ name: "cuirass", limb: "UpperTorso", ref: "UpperTorso", mirror: false, build: (m) => wolfTorso(m, t) },
		{ name: "belt", limb: "LowerTorso", ref: "LowerTorso", mirror: false, build: (m) => wolfWaist(m, t) },
	];
	if (t >= 3) {
		// Crest lames with claw spikes; the legendary adds a red-eyed wolf head on each shoulder.
		const crests = (m: Soup) => {
			wolfShoulder(m, true, [2], 3, t, false);
			if (t === 4) shoulderHead(m, CREST_HEAD_K, "red");
			m.mirror(0, true);
		};
		pieces.push({ name: "crests", limb: "UpperTorso", ref: "UpperTorso", mirror: false, build: crests });
		if (t === 4) pieces.push({ name: "inlay_crests", limb: "UpperTorso", ref: "UpperTorso", mirror: false, build: inlayOf(crests) });
	}
	const pauldron = (m: Soup) => wolfShoulder(m, false, t === 2 ? [1] : [0, 1], 3, t);
	addAll(pieces, pair("pauldron", "UpperArm", pauldron));
	if (t === 4) {
		pieces.push({ name: "hide", limb: "UpperTorso", ref: "UpperTorso", mirror: false, build: wolfHide });
		addAll(pieces, pair("bracer", "LowerArm", (m) => wolfBracer(m, t)));
		// A long layered skirt: long splints under a shorter gilt row.
		const tasset = (m: Soup) => {
			wolfTasset(m, 1.6);
			wolfTasset(m, 0.8, true, -40, 165, false, 0.075);
		};
		addAll(pieces, pair("tasset", "UpperLeg", tasset));
		pieces.push({ name: "inlay_helm", limb: "Head", ref: "Head", mirror: false, build: inlayOf((m) => wolfHelm(m, t)) });
		pieces.push({ name: "inlay_cuirass", limb: "UpperTorso", ref: "UpperTorso", mirror: false, build: inlayOf((m) => wolfTorso(m, t)) });
		addAll(pieces, pair("inlay_pauldron", "UpperArm", inlayOf(pauldron)));
		addAll(pieces, pair("inlay_bracer", "LowerArm", inlayOf((m) => wolfBracer(m, t))));
		addAll(pieces, pair("inlay_tasset", "UpperLeg", inlayOf(tasset)));
	} else if (t === 3) {
		addAll(pieces, pair("tasset", "UpperLeg", (m) => wolfTasset(m, 1.0, true)));
	} else {
		addAll(pieces, pair("tasset", "UpperLeg", (m) => wolfTasset(m, 0.7, true, -40, 165, false)));
	}
	addAll(pieces, pair("greave", "LowerLeg", (m) => wolfGreave(m, t)));
	addAll(pieces, pair("boot", "Foot", (m) => wolfBoot(m, t)));
	return { strips: WOLF_STRIPS, pieces, weapon: [{ name: "blade", limb: "", ref: "Weapon", mirror: false, build: (m) => wolfSword(m, t) }] };
}
const DESIGNS: Record<string, Design> = {
	tortoise_white: {
		pieces: [
			{ name: "helm", limb: "Head", ref: "Head", mirror: false, build: helmWhite },
			{ name: "cuirass", limb: "UpperTorso", ref: "UpperTorso", mirror: false, build: torsoWhite },
			{ name: "belt", limb: "LowerTorso", ref: "LowerTorso", mirror: false, build: waistWhite },
			...pair("boot", "LowerLeg", bootWhite),
		],
		// The stored tortoise_1_weapon mesh stays as it is.
		weapon: [],
	},
	tortoise_blue: {
		pieces: [
			{ name: "helm", limb: "Head", ref: "Head", mirror: false, build: helmBlue },
			{ name: "cuirass", limb: "UpperTorso", ref: "UpperTorso", mirror: false, build: torsoBlue },
			{ name: "belt", limb: "LowerTorso", ref: "LowerTorso", mirror: false, build: waistBlue },
			...pair("pauldron", "UpperArm", pauldron),
			...pair("tasset", "UpperLeg", (m) => tasset(m, 2, 4, 0.78, 0.6, false, "black", "gold")),
			...pair("greave", "LowerLeg", (m) => greave(m, [{ to: 0.8, rows: 3, s: "black", ur: 1 }, { to: 1, rows: 1, s: "fil", ur: 3 }], true)),
			...pair("boot", "Foot", (m) => boot(m, false)),
		],
		// The stored tortoise_2_weapon mesh stays as it is.
		weapon: [],
	},
	tortoise_red: {
		pieces: [
			{ name: "helm", limb: "Head", ref: "Head", mirror: false, build: helm },
			{ name: "cuirass", limb: "UpperTorso", ref: "UpperTorso", mirror: false, build: torso },
			{ name: "belt", limb: "LowerTorso", ref: "LowerTorso", mirror: false, build: waist },
			{ name: "crests", limb: "UpperTorso", ref: "UpperTorso", mirror: false, build: crests },
			...pair("pauldron", "UpperArm", pauldron),
			...pair("bracer", "LowerArm", bracer),
			...pair("tasset", "UpperLeg", tortoiseSkirt),
			...pair("greave", "LowerLeg", greave),
			...pair("boot", "Foot", boot),
			// Thin glowing jade inlay lines (legendary only).
			{ name: "inlay_helm", limb: "Head", ref: "Head", mirror: false, build: inlayOf(helm) },
			{ name: "inlay_cuirass", limb: "UpperTorso", ref: "UpperTorso", mirror: false, build: inlayOf(torso) },
			{ name: "inlay_crests", limb: "UpperTorso", ref: "UpperTorso", mirror: false, build: inlayOf(crests) },
			...pair("inlay_tasset", "UpperLeg", inlayOf(tortoiseSkirt)),
		],
		weapon: [{ name: "blade", limb: "", ref: "Weapon", mirror: false, build: sabre }],
	},
	wolf_red: wolfDesign(4),
	wolf_gold: wolfDesign(3),
	wolf_blue: wolfDesign(2),
};

interface Proto {
	part: MeshPart;
	centre: Vector3;
	size: Vector3;
	limb: string;
	ref: string;
	name: string;
	tris: number;
}
const CREASE = cos(rad(40));
const keyOf = (p: Vector3) => `${math.round(p.X * 2000)},${math.round(p.Y * 2000)},${math.round(p.Z * 2000)}`;

/** Turns a soup into a MeshPart with crease-aware smooth normals. Yields. */
function bake(s: Soup): { part: MeshPart; centre: Vector3; size: Vector3; mesh: EditableMesh; tris: number } {
	let mn = s.p[0];
	let mx = s.p[0];
	for (const p of s.p) {
		mn = mn.Min(p);
		mx = mx.Max(p);
	}
	const centre = mn.add(mx).div(2);
	const em = AssetService.CreateEditableMesh() as EditableMesh | undefined;
	if (em === undefined) error("mesh budget");
	let tris = 0;
	// Normals and UVs are shared between corners that agree: per-corner copies tripled the mesh memory against the budget.
	const normIds = new Map<string, number>();
	const uvIds = new Map<string, number>();
	const normalId = (n: Vector3) => {
		const k = `${math.round(n.X * 1000)},${math.round(n.Y * 1000)},${math.round(n.Z * 1000)}`;
		let id = normIds.get(k);
		if (id === undefined) {
			id = em.AddNormal(n);
			normIds.set(k, id);
		}
		return id;
	};
	const uvId = (uv: Vector2) => {
		const k = `${math.round(uv.X * 16384)},${math.round(uv.Y * 16384)}`;
		let id = uvIds.get(k);
		if (id === undefined) {
			id = em.AddUV(uv);
			uvIds.set(k, id);
		}
		return id;
	};
	const verts = new Map<string, number>();
	const around = new Map<string, number[]>();
	const keys: string[] = [];
	const faceN: Vector3[] = [];
	for (let i = 0; i < s.p.size(); i++) {
		const k = keyOf(s.p[i]);
		keys.push(k);
		if (!verts.has(k)) {
			verts.set(k, em.AddVertex(s.p[i].sub(centre)));
			around.set(k, []);
		}
		if (i % 3 === 0) faceN.push(s.p[i + 1].sub(s.p[i]).Cross(s.p[i + 2].sub(s.p[i])));
		around.get(k)!.push(math.floor(i / 3));
	}
	for (let f = 0; f < faceN.size(); f++) {
		const ids = [0, 1, 2].map((j) => verts.get(keys[f * 3 + j])!);
		if (ids[0] === ids[1] || ids[1] === ids[2] || ids[0] === ids[2]) continue;
		const face = em.AddTriangle(ids[0], ids[1], ids[2]);
		tris++;
		const own = faceN[f].Unit;
		const norms: number[] = [];
		const uvs: number[] = [];
		for (let j = 0; j < 3; j++) {
			let n = Vector3.zero;
			for (const o of around.get(keys[f * 3 + j])!) if (faceN[o].Unit.Dot(own) > CREASE) n = n.add(faceN[o]);
			norms.push(normalId(n.Magnitude > 0 ? n.Unit : own));
			let uv = s.uv[f * 3 + j];
			// Polished gold: the strip runs light to dark. Fronts take the light end, backs (which face the sun in a match) the dark one.
			const row = uv.Y * 1024;
			if (row >= STRIPS.gold[0] && row <= STRIPS.gold[1]) {
				const dir = n.Magnitude > 0 ? n.Unit : own;
				uv = uvIn("gold", uv.X, 0.5 - 0.15 * dir.Y + 0.28 * dir.Z);
			}
			uvs.push(uvId(uv));
		}
		em.SetFaceNormals(face, norms);
		em.SetFaceUVs(face, uvs);
		if (f % 1500 === 1499) task.wait(); // spread the work over frames
	}
	// A growable EditableMesh books the worst case against the client's small mesh budget; a fixed-size copy only what it holds.
	const [okCopy, fixed] = pcall(() => AssetService.CreateEditableMeshAsync(Content.fromObject(em), { FixedSize: true }));
	em.Destroy();
	// Out of budget shows either as an error or as a nil mesh.
	if (!okCopy || (fixed as EditableMesh | undefined) === undefined) error(okCopy ? "mesh budget" : fixed);
	const [okPart, part] = pcall(() => AssetService.CreateMeshPartAsync(Content.fromObject(fixed)));
	if (!okPart || (part as MeshPart | undefined) === undefined) {
		fixed.Destroy();
		error(okPart ? "mesh budget" : part);
	}
	part.Anchored = false;
	part.CanCollide = false;
	part.CanTouch = false;
	part.CanQuery = false;
	part.Massless = true;
	return { part, centre, size: mx.sub(mn), mesh: fixed, tris };
}

/**
 * Built designs. Each holds fixed-size EditableMeshes, which count against the client's small EditableMesh memory budget for as
 * long as they live, so a design nobody wears any more is freed before another is built (the fitting room previews many sets
 * in a row; without this the budget ran out and later sets fell back to the stored meshes).
 */
interface Built {
	protos: Proto[];
	meshes: EditableMesh[];
	tris: number;
	/** The clones welded onto wearers; the design is in use while any of them is still in the game. */
	users: BasePart[];
}
const cache = new Map<string, Built | "building">();

function inUse(b: Built): boolean {
	const live = b.users.filter((u) => u.IsDescendantOf(game));
	b.users = live;
	return live.size() > 0;
}

function free(id: string, b: Built): void {
	for (const p of b.protos) p.part.Destroy();
	for (const m of b.meshes) m.Destroy();
	cache.delete(id);
}

/** Frees every built design (other than `keep`) that no one wears. Returns how many it freed. */
function freeUnused(keep: string): number {
	let n = 0;
	const ids: string[] = [];
	cache.forEach((_, k) => ids.push(k));
	for (const k of ids) {
		const b = cache.get(k);
		if (k === keep || b === undefined || b === "building" || inUse(b)) continue;
		free(k, b);
		n++;
	}
	return n;
}

function build(designId: string, kind: "pieces" | "weapon"): Built {
	const design = DESIGNS[designId];
	const out: Built = { protos: [], meshes: [], tris: 0, users: [] };
	const [ok, err] = pcall(() => {
		for (const d of design[kind]) {
			const m = new Soup();
			layout = design.strips ?? STRIPS;
			d.build(m);
			layout = STRIPS;
			if (d.mirror) m.mirror(0, false);
			const b = bake(m);
			out.meshes.push(b.mesh);
			out.tris += b.tris;
			b.part.Name = `GearMesh_${d.name}`;
			out.protos.push({ part: b.part, centre: b.centre, size: b.size, limb: d.limb, ref: d.ref, name: d.name, tris: b.tris });
			task.wait();
		}
	});
	layout = STRIPS;
	if (!ok) {
		for (const p of out.protos) p.part.Destroy();
		for (const m of out.meshes) m.Destroy();
		error(err, 0);
	}
	return out;
}

/** The design's meshes, built on first use. Yields. Undefined when the engine refuses even after freeing unused designs. */
function builtOf(designId: string, kind: "pieces" | "weapon"): Built | undefined {
	const id = `${designId}/${kind}`;
	while (cache.get(id) === "building") task.wait();
	const hit = cache.get(id);
	if (hit !== undefined && hit !== "building") return hit;
	cache.set(id, "building");
	freeUnused(id);
	let [ok, result] = pcall(build, designId, kind);
	if (!ok) {
		// Out of budget: drop everything nobody wears (a design just taken off may only now be unparented) and try once more.
		task.wait();
		freeUnused(id);
		[ok, result] = pcall(build, designId, kind);
	}
	if (!ok) {
		warn(`[ornate] ${id} build failed: ${result}`);
		cache.delete(id); // not sticky: a later equip tries again
		return undefined;
	}
	const b = result as Built;
	cache.set(id, b);
	return b;
}

/** Triangles held by each built design, for budget checks. */
export function ornateBudget(): Record<string, number> {
	const out: Record<string, number> = {};
	cache.forEach((b, k) => {
		if (b === "building") return;
		out[k] = b.tris;
		for (const p of b.protos) out[`${k}:${p.name}`] = p.tris;
	});
	return out;
}

/** True when `id` names a design in this module. */
export function hasOrnateDesign(id: unknown): id is string {
	return typeIs(id, "string") && DESIGNS[id] !== undefined;
}

/** The gear slot of an ornate piece by its design name (helm, pauldron_Left, ...). The cuirass, belt, bracers, tassets, greaves and boots are chest. */
export function ornatePieceSlot(name: string): GearPieceSlot {
	if (name.sub(1, 6) === "inlay_") return ornatePieceSlot(name.sub(7));
	if (name === "helm") return "helmet";
	if (name === "crests" || name === "pauldron_Left" || name === "pauldron_Right") return "shoulder";
	return "chest";
}

/** The distinct gear slots the pieces of a design fill (empty for an unknown design). */
export function ornatePieceSlots(id: string): GearPieceSlot[] {
	const out: GearPieceSlot[] = [];
	const design = DESIGNS[id];
	if (design === undefined) return out;
	for (const d of design.pieces) {
		const slot = ornatePieceSlot(d.name);
		if (!out.includes(slot)) out.push(slot);
	}
	return out;
}

function attach(p: Proto, limb: BasePart, parent: Instance, surface: SurfaceAppearance, users: BasePart[], inlay = Color3.fromRGB(130, 205, 255)): void {
	const k = limb.Size.div(REF[p.ref]);
	const part = p.part.Clone();
	users.push(part);
	part.Size = p.size.mul(k);
	const rel = new CFrame(p.centre.mul(k));
	part.CFrame = limb.CFrame.mul(rel);
	if (p.name.sub(1, 6) === "inlay_") {
		// Thin glowing ice inlay lines (the legendary's).
		part.Material = Enum.Material.Neon;
		part.Color = inlay;
		part.CastShadow = false;
	} else {
		part.Material = Enum.Material.Metal;
		surface.Clone().Parent = part;
	}
	const weld = new Instance("Weld");
	weld.Part0 = limb;
	weld.Part1 = part;
	weld.C0 = rel;
	weld.Parent = part;
	part.Parent = parent;
}

/**
 * Welds the design's armour to the avatar's limbs, inside `gear`. surface = the atlas SurfaceAppearance of the set. keep = which
 * pieces (by design name) to put on; undefined puts on all. Yields while the meshes are built the first time. Returns false
 * (nothing attached) when they cannot be built or the gear is gone.
 */
export function equipOrnate(avatar: Model, gear: Folder, id: string, surface: SurfaceAppearance, keep?: (pieceName: string) => boolean): boolean {
	const built = builtOf(id, "pieces");
	if (built === undefined || gear.Parent === undefined) return false;
	const protos = built.protos;
	gear.SetAttribute("OrnateDesign", id); // read by the legendary fx for their theme
	for (const p of protos) {
		if (keep !== undefined && !keep(p.name)) continue;
		const limb = avatar.FindFirstChild(p.limb);
		if (limb === undefined || !limb.IsA("BasePart")) continue;
		attach(p, limb, gear, surface, built.users, id.sub(1, 9) === "tortoise_" ? Color3.fromRGB(70, 235, 170) : undefined);
	}
	return true;
}

/** Shows the design's weapon on the (then invisible) stored weapon part. Yields on first use; keeps the stored look on failure. */
export function equipOrnateWeapon(weapon: BasePart, id: string, surface: SurfaceAppearance): void {
	const built = builtOf(id, "weapon");
	if (built === undefined || built.protos.size() === 0 || weapon.Parent === undefined) return;
	for (const p of built.protos) attach(p, weapon, weapon, surface, built.users);
	weapon.Transparency = 1;
	weapon.CastShadow = false;
}

/** A point of the authored geometry on a wearer's limb, in that limb's space. */
function onLimb(limb: BasePart, ref: string, p: Vector3): Vector3 {
	return p.mul(limb.Size.div(REF[ref]));
}
/** Where the chest ruby sits (UpperTorso space) and the guard ruby (space of the stored weapon part). */
export const chestGemAt = (torso: BasePart) => onLimb(torso, "UpperTorso", chestBend(0, 1.03, 0.3));
export const guardGemAt = (weapon: BasePart) => onLimb(weapon, "Weapon", V3(0.08, -0.88, -0.2));
