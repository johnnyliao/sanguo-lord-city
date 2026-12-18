// Textures of the four general mutation (異變) looks, src/client/mutationLooks.ts. Usage: node tools/make-mutation-textures.mjs <outDir> [--preview]
//   star4        256x256   gold 4-point glint (gold version)
//   mote         128x128   soft round dot with a bright core (holy motes, embers, sparks; tinted by ParticleEmitter.Color)
//   bolt_a/b/c   512x256   horizontal jagged blue-white arc with forks and glow (Beam texture, thunder)
//   emblem       256x256   lightning-bolt roundel, blue-white (thunder chest)
//   halo         512x512   clean ring with a soft glow (holy, flat on a part, seen from above and the side)
//   wing_l/wing_r 512x512  fan of feathers, white-gold, glow in alpha (holy)
//   rune         512x512   black-red rune circle: rings, ticks, hexagram (demon, flat under the feet; no flame, no dragon)
// Everything is signed-distance drawn at 3x3 supersampling, true alpha, glow carried in alpha, RGB kept under alpha = 0.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
const out = process.argv[2], PREVIEW = process.argv.includes('--preview');
mkdirSync(out, { recursive: true });
const { PI, sin, cos, hypot, min, max, floor, abs, exp, pow, sqrt, atan2 } = Math, TAU = 2 * PI;
const cl = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const crcT = new Uint32Array(256); for (let k = 0; k < 256; k++) { let c = k; for (let q = 0; q < 8; q++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[k] = c >>> 0; }
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
function png(name, W, H, px) {
  const raw = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W * 4; x++) raw[y * (W * 4 + 1) + 1 + x] = Math.round(cl(px[y * W * 4 + x], 0, 255));
  const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(H, 4); h[8] = 8; h[9] = 6;
  writeFileSync(`${out}/${name}.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}
/** f(x, y) in 0..1 coordinates -> [r, g, b, a(0..1)] with straight colour. */
function render(name, W, H, f, SS = 3, dark = false) {
  const px = new Float32Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0; const c = [0, 0, 0], c0 = [0, 0, 0];
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
      const [r, g, b, al] = f((x + (i + 0.5) / SS) / W, (y + (j + 0.5) / SS) / H);
      a += al; c[0] += r * al; c[1] += g * al; c[2] += b * al; c0[0] += r; c0[1] += g; c0[2] += b;
    }
    const o = (y * W + x) * 4, n = SS * SS;
    for (let k = 0; k < 3; k++) px[o + k] = a > 1e-4 ? c[k] / a : c0[k] / n;
    px[o + 3] = 255 * a / n;
    if (dark) for (let k = 0; k < 3; k++) px[o + k] *= Math.sqrt(a / n); // additive Beams: no colour where there is no alpha
  }
  png(name, W, H, px); px.W = W; px.H = H; return px;
}
const segDist = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, t = cl(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)); return hypot(px - ax - dx * t, py - ay - dy * t); };
/** Two-layer line: bright core of half-width w (units of the texture), glow falloff g. Returns coverage 0..1 split into core/glow. */
const line = (d, w, g, aa) => ({ core: 1 - sm(w - aa, w + aa, d), glow: exp(-max(0, d - w) / g) });
// composite helper: colour ramp over core (hot) / glow (tint)
function shade(core, glow, hot, mid, tint, glowAmt = 0.55) {
  const g = glow * glowAmt * (1 - core);
  const a = cl(core + g);
  const t = core > 0.001 ? core : 0;
  const col = mix(mix(tint, mid, cl(glow * 1.2)), hot, t);
  return [col[0], col[1], col[2], a];
}
let seed = 7; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const previews = [];

// ---------- star4: gold four-point glint ----------
previews.push(['star4', render('star4', 256, 256, (u, v) => {
  const x = (u - 0.5) * 2, y = (v - 0.5) * 2, r = hypot(x, y);
  const ray = (p, q, l) => exp(-abs(q) * 46 * (1 + abs(p) * 2.2)) * pow(cl(1 - abs(p) / l), 1.3);
  const star = max(ray(x, y, 0.98), ray(y, x, 0.98) * 0.92) + 0.45 * max(ray((x + y) * 0.7071, (x - y) * 0.7071, 0.45), ray((x - y) * 0.7071, (x + y) * 0.7071, 0.45)) * 0.6;
  const core = exp(-r * r * 90), halo = exp(-r * r * 9) * 0.22;
  const a = cl(star + core + halo) * (1 - sm(0.92, 1, r)), t = cl(star * 0.8 + core);
  const col = mix([255, 196, 70], [255, 252, 225], t);
  return [col[0], col[1], col[2], a];
})]);

// ---------- mote: soft dot ----------
previews.push(['mote', render('mote', 128, 128, (u, v) => {
  const r = hypot(u - 0.5, v - 0.5) * 2;
  const a = cl(exp(-r * r * 14) + 0.55 * exp(-r * r * 60)) * (1 - sm(0.8, 1, r));
  const col = mix([255, 236, 190], [255, 255, 255], exp(-r * r * 60));
  return [col[0], col[1], col[2], a];
})]);

// ---------- bolt_a/b/c: horizontal jagged arc ----------
for (const [name, seedv] of [['bolt_a', 3], ['bolt_b', 17], ['bolt_c', 41]]) {
  seed = seedv;
  const W = 512, H = 256, pts = [];
  let y = 0.5; pts.push([0.02, y]);
  const n = 16; for (let i = 1; i <= n; i++) { y = cl(0.5 + (rnd() - 0.5) * 0.52, 0.2, 0.8); pts.push([0.02 + 0.96 * i / n, i === n ? 0.5 : y]); }
  const forks = [];
  for (let k = 0; k < 3; k++) { const i = 3 + floor(rnd() * 10), p = pts[i], dir = rnd() < 0.5 ? -1 : 1; forks.push([p, [p[0] + 0.07 + rnd() * 0.05, cl(p[1] + dir * (0.15 + rnd() * 0.12), 0.1, 0.9)], [p[0] + 0.14 + rnd() * 0.04, cl(p[1] + dir * (0.18 + rnd() * 0.14), 0.08, 0.92)]]); }
  previews.push([name, render(name, W, H, (u, v) => {
    const px = u * W, py = v * H; let d = 1e9, df = 1e9;
    for (let i = 0; i + 1 < pts.length; i++) d = min(d, segDist(px, py, pts[i][0] * W, pts[i][1] * H, pts[i + 1][0] * W, pts[i + 1][1] * H));
    for (const f of forks) for (let i = 0; i + 1 < f.length; i++) df = min(df, segDist(px, py, f[i][0] * W, f[i][1] * H, f[i + 1][0] * W, f[i + 1][1] * H));
    const edge = sm(0, 0.06, u) * (1 - sm(0.94, 1, u)), vfade = 1 - sm(0.55, 0.95, abs(v - 0.5) * 2);
    const m = line(d, 4.2, 16, 1.2), f = line(df, 2.2, 9, 1.2);
    const core = max(m.core, f.core * 0.9) * 1, glow = max(m.glow, f.glow * 0.6) * edge * vfade;
    return shade(core * edge, glow, [240, 252, 255], [120, 210, 255], [40, 120, 255], 0.42);
  }, 3, true)]);
}

// ---------- emblem: lightning bolt in a roundel ----------
{
  const bolt = [[0.58, 0.1], [0.3, 0.54], [0.47, 0.54], [0.38, 0.92], [0.7, 0.44], [0.52, 0.44], [0.64, 0.1]];
  const inside = (x, y) => { let c = false; for (let i = 0, j = bolt.length - 1; i < bolt.length; j = i++) { const [xi, yi] = bolt[i], [xj, yj] = bolt[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  const bd = (x, y) => { let d = 1e9; for (let i = 0; i < bolt.length; i++) { const a = bolt[i], b = bolt[(i + 1) % bolt.length]; d = min(d, segDist(x, y, a[0], a[1], b[0], b[1])); } return inside(x, y) ? -d : d; };
  previews.push(['emblem', render('emblem', 256, 256, (u, v) => {
    const r = hypot(u - 0.5, v - 0.5), d = bd(u, v), px = 1 / 256;
    const ringD = abs(r - 0.43), disc = r < 0.43 ? 0.5 : 0;
    const ring = 1 - sm(0.02, 0.02 + px * 1.5, ringD), ring2 = 1 - sm(0.006, 0.006 + px * 1.5, abs(r - 0.37));
    const fill = 1 - sm(-px, px, d), glow = exp(-max(0, d) * 28) * 0.7;
    const bgA = (r < 0.43 ? 0.62 * (1 - sm(0.2, 0.43, r) * 0.4) : 0);
    // layers: dark navy disc, cyan ring lines, white-blue bolt with halo
    let a = bgA, c = [10, 24, 70];
    const lay = (col, al) => { const na = al + a * (1 - al); if (na > 1e-4) c = c.map((x, i) => (col[i] * al + x * a * (1 - al)) / na); a = na; };
    lay([60, 160, 255], ring * 0.95); lay([150, 220, 255], ring2 * 0.7);
    lay([70, 170, 255], glow * (1 - fill) * 0.8); lay([245, 252, 255], fill);
    return [c[0], c[1], c[2], a];
  })]);
}

// ---------- bolt_solid: big filled lightning bolt (thunder shoulder crowns) ----------
{
  const W = 256, H = 512, B = [[0.64, 0.02], [0.2, 0.55], [0.47, 0.55], [0.3, 0.98], [0.82, 0.4], [0.55, 0.4], [0.8, 0.02]].map(([x, y]) => [x * W, y * H]);
  const inside = (x, y) => { let c = false; for (let i = 0, j = B.length - 1; i < B.length; j = i++) { const [xi, yi] = B[i], [xj, yj] = B[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  previews.push(['bolt_solid', render('bolt_solid', W, H, (u, v) => {
    const x = u * W, y = v * H; let d = 1e9; for (let i = 0; i < B.length; i++) { const p = B[i], q = B[(i + 1) % B.length]; d = min(d, segDist(x, y, p[0], p[1], q[0], q[1])); }
    const ins = inside(x, y), sd = ins ? -d : d;
    const fill = 1 - sm(-1.2, 1.2, sd), rim = ins ? 1 - sm(7, 11, d) : 0, glow = exp(-max(0, sd) / 14) * 0.75;
    const a = cl(fill + glow * (1 - fill)), core = mix([245, 252, 255], [80, 190, 255], rim);
    const col = fill > 0.5 ? core : [60, 160, 255];
    return [col[0], col[1], col[2], a * (1 - sm(0.9, 1, max(abs(u - 0.5), abs(v - 0.5)) * 2))];
  })]);
}

// ---------- halo: clean ring ----------
previews.push(['halo', render('halo', 512, 512, (u, v) => {
  const r = hypot(u - 0.5, v - 0.5) * 2, px = 2 / 512;
  const d = abs(r - 0.82), core = 1 - sm(0.04, 0.04 + px * 1.6, d), inner = (1 - sm(0.008, 0.008 + px * 1.6, abs(r - 0.72))) * 0.8;
  const glow = exp(-max(0, d - 0.04) * 16) * 0.55 * (1 - sm(0.97, 1, r));
  const hot = cl(core), a = cl(max(hot, inner * 0.8) + glow * (1 - hot));
  const col = mix(mix([255, 190, 70], [255, 226, 140], cl(glow * 2)), [255, 252, 232], max(core, inner * 0.6));
  return [col[0], col[1], col[2], a * (1 - sm(0.96, 1, r))];
})]);

// ---------- wings ----------
function wing(name, flip) {
  // root at the lower inner corner; feathers fan up and outwards. u 0..1 across, v 0..1 down.
  const root = [0.05, 0.74], F = [];
  const prim = [[-10, 0.9, 0.062], [0, 0.95, 0.064], [8, 0.9, 0.064], [19, 0.86, 0.064], [30, 0.8, 0.062], [42, 0.72, 0.06], [54, 0.64, 0.058], [66, 0.55, 0.055], [78, 0.46, 0.05]];
  for (const [deg, L, w] of prim) F.push({ a: -deg * PI / 180, L: L * 0.9, w, layer: 0 });
  const cov = [[-6, 0.62, 0.05], [8, 0.58, 0.05], [22, 0.54, 0.05], [36, 0.5, 0.048], [50, 0.45, 0.046], [64, 0.4, 0.044], [78, 0.34, 0.04]];
  for (const [deg, L, w] of cov) F.push({ a: -deg * PI / 180, L, w, layer: 1 });
  const cov2 = [[0, 0.3, 0.04], [18, 0.28, 0.04], [36, 0.26, 0.038], [54, 0.23, 0.036], [72, 0.2, 0.034]];
  for (const [deg, L, w] of cov2) F.push({ a: -deg * PI / 180, L, w, layer: 2 });
  previews.push([name, render(name, 512, 512, (u0, v) => {
    const u = flip ? 1 - u0 : u0, px = 1 / 512;
    const dx = u - root[0], dy = v - root[1];
    let best = null, glowD = 1e9;
    for (const f of F) {
      const c = cos(f.a), s = sin(f.a), lu = dx * c + dy * s, lv = -dx * s + dy * c; // along the feather, across it
      const t = lu / f.L;
      const hw = t < 0 || t > 1 ? -1 : f.w * 1.25 * (t < 0.55 ? 0.3 + 0.7 * sin(PI / 2 * t / 0.55) : pow(max(0, 1 - ((t - 0.55) / 0.45) ** 2.2), 0.45)) * (t < 0.05 ? t / 0.05 : 1);
      const inner = hw - abs(lv); // > 0 inside
      { const tt = cl(lu / f.L), ax = hypot(lu - tt * f.L, lv); glowD = min(glowD, ax - f.w * 0.9); }
      if (inner > -px * 1.2 && (best === null || f.layer > best.f.layer || (f.layer === best.f.layer && inner > best.inner))) best = { f, inner, t, lv, hw };
    }
    const glow = exp(-max(0, glowD) * 60) * 0.10 * (1 - sm(0.8, 0.98, max(abs(u - 0.5), abs(v - 0.5)) * 2));
    if (best === null) return [255, 214, 120, glow * 0.55];
    const { f, inner, t, lv, hw } = best;
    const px2 = 1 / 512, fillA = sm(-px2 * 0.9, px2 * 0.9, inner);
    const edge = 1 - sm(0.0, 0.017, inner), shaft = 1 - sm(0.0018, 0.0048, abs(lv)), vane = 0.5 + 0.5 * sin(lv / hw * 11 + t * 2);
    // three bands: gold primaries, cream coverts, white lesser coverts; each outlined in deep gold so the layers read at a distance
    const tone = f.layer === 0 ? [[255, 224, 122], [255, 190, 70]] : f.layer === 1 ? [[255, 240, 196], [255, 214, 120]] : [[255, 253, 240], [255, 236, 190]];
    let col = mix(tone[0], tone[1], pow(t, 0.9));
    col = mix(col, [196, 112, 16], edge * 0.9);
    col = mix(col, [255, 255, 246], shaft * 0.75 + (1 - vane) * 0.1);
    const a2 = cl(fillA + glow * (1 - fillA));
    return [col[0], col[1], col[2], a2];
  }, 3)]);
}
wing('wing_l', false); wing('wing_r', true);

// ---------- rune: black-red circle with hexagram ----------
{
  const N = 512, hexa = [];
  for (let k = 0; k < 6; k++) hexa.push([0.5 + 0.37 * cos(k * PI / 3 - PI / 2), 0.5 + 0.37 * sin(k * PI / 3 - PI / 2)]);
  const tri = [[0, 2, 4], [1, 3, 5]];
  const spikes = [];
  for (let i = 0; i < 24; i++) { const a = i / 24 * TAU, big = i % 3 === 0, r0 = 0.405, r1 = big ? 0.488 : 0.45; spikes.push([[0.5 + r0 * cos(a - 0.05), 0.5 + r0 * sin(a - 0.05)], [0.5 + r1 * cos(a + 0.012), 0.5 + r1 * sin(a + 0.012)], [0.5 + r0 * cos(a + 0.07), 0.5 + r0 * sin(a + 0.07)]]); }
  const inTri = (p, t) => { const s = (a, b) => (p[0] - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (p[1] - b[1]); const d1 = s(t[0], t[1]), d2 = s(t[1], t[2]), d3 = s(t[2], t[0]); return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)); };
  previews.push(['rune', render('rune', N, N, (u, v) => {
    const r = hypot(u - 0.5, v - 0.5), px = 1 / N, ang = atan2(v - 0.5, u - 0.5);
    let d = 1e9;
    d = min(d, abs(r - 0.395)); d = min(d, abs(r - 0.372) + 0.0035); d = min(d, abs(r - 0.205) - 0.0); d = min(d, abs(r - 0.075) + 0.001);
    for (const [a, b] of [[0, 2], [2, 4], [4, 0], [1, 3], [3, 5], [5, 1]]) d = min(d, segDist(u, v, hexa[a][0], hexa[a][1], hexa[b][0], hexa[b][1]) - 0.0015);
    for (let k = 0; k < 6; k++) { const a = k * PI / 3 - PI / 2; d = min(d, segDist(u, v, 0.5 + 0.075 * cos(a), 0.5 + 0.075 * sin(a), 0.5 + 0.205 * cos(a + PI / 6 * 0), 0.5 + 0.205 * sin(a)) + 0.0025); }
    for (let k = 0; k < 12; k++) { const aa = k * TAU / 12; d = min(d, segDist(u, v, 0.5 + 0.215 * cos(aa), 0.5 + 0.215 * sin(aa), 0.5 + 0.27 * cos(aa), 0.5 + 0.27 * sin(aa)) + 0.002); }
    const dots = (() => { let m = 1e9; for (let k = 0; k < 12; k++) { const a = k * TAU / 12 + PI / 12; m = min(m, hypot(u - 0.5 - 0.30 * cos(a), v - 0.5 - 0.30 * sin(a)) - 0.011); } return m; })();
    let spike = false; if (r > 0.39 && r < 0.51) for (const s of spikes) if (inTri([u, v], s)) { spike = true; break; }
    const L = line(d, 0.0072, 0.02, px * 1.2), Dt = 1 - sm(0, px * 1.4, dots);
    // dark bed inside the outer ring (black with a hint of crimson), bright crimson lines on top
    const bed = r < 0.392 ? 0.92 * (1 - 0.25 * sm(0.0, 0.39, r)) : 0;
    const sp = spike ? 1 : 0;
    const lineA = max(L.core, Dt, sp);
    const hot = max(L.core, Dt);
    let a = bed, c = [58, 4, 12];
    const lay = (col, al) => { const na = al + a * (1 - al); if (na > 1e-4) c = c.map((x, i) => (col[i] * al + x * a * (1 - al)) / na); a = na; };
    lay([150, 10, 24], L.glow * 0.45 * (1 - lineA)); lay([210, 22, 36], sp * 0.95); lay([255, 70, 60], hot);
    return [c[0], c[1], c[2], a * (1 - sm(0.505, 0.5, 0.5 - (0.5 - r) * 0) * 0) * (1 - sm(0.497, 0.512, r))];
  }, 3)]);
}

// ---------- plume: one glowing wing tendril (holy v2; Beam strip, u = root..tip, v = across) ----------
// A bright rachis down the middle, soft vanes either side with fine slanted barbs, a gold rim; fades in at the root and out at
// the tip (the beam's Width0/Width1 taper does the rest). White-gold, glow in alpha, tinted by Beam.Color.
previews.push(['plume', render('plume', 512, 128, (u, v) => {
  const y = (v - 0.5) * 2, ay = abs(y);
  const along = sm(0, 0.07, u) * (1 - sm(0.8, 1, u));
  const halfW = 0.78 * (0.55 + 0.45 * sin(PI * min(1, u * 1.15)));
  const rach = exp(-(y * y) * 900) + 0.45 * exp(-(y * y) * 120);
  const barb = 0.55 + 0.45 * sin((u * 46 - ay * 3.2) * TAU * 0.5);
  const vane = (1 - sm(halfW * 0.82, halfW, ay)) * (0.42 + 0.28 * barb) * (0.75 + 0.25 * (1 - ay / max(halfW, 0.01)));
  const rim = exp(-abs(ay - halfW * 0.9) * 26) * 0.35 * (ay < halfW ? 1 : 0.4);
  const glow = exp(-ay * 3.2) * 0.22;
  const core = cl(rach);
  const a = cl(core + vane * (1 - core) + rim * 0.5 + glow) * along;
  let col = mix([255, 206, 120], [255, 240, 200], cl(vane * 1.4));
  col = mix(col, [255, 255, 250], cl(core * 1.2));
  return [col[0], col[1], col[2], a];
})]);

// ---------- quill: one sharp light-feather blade (holy v3; Beam strip, u = root..tip, v = across) ----------
// A hard white spine with a fast falloff, narrow gold vanes that end in a point, fine barbs and a darker gold edge line so each
// blade stays readable against a bright sky. Nothing outside the vane (no glow), so neighbouring blades keep clear gaps.
previews.push(['quill', render('quill', 512, 128, (u, v) => {
  const y = (v - 0.5) * 2, ay = abs(y);
  const halfW = 0.92 * sm(0, 0.12, u) * pow(cl(1 - u), 0.55) + 0.02;
  const inside = 1 - sm(halfW - 0.035, halfW, ay);
  const spine = exp(-pow(y / 0.07, 2)) * (1 - sm(0.85, 1, u));
  const barb = 0.5 + 0.5 * sin((u * 60 - ay * 4) * TAU * 0.5);
  const edge = exp(-pow((ay - halfW * 0.88) / 0.05, 2)) * inside;
  const a = cl(inside * (0.78 + 0.22 * barb) + spine) * sm(0, 0.04, u);
  let col = mix([255, 214, 110], [255, 236, 170], barb * 0.5);
  col = mix(col, [205, 132, 26], edge * 0.85);
  col = mix(col, [255, 255, 248], cl(spine * 1.3));
  return [col[0], col[1], col[2], a];
})]);

// ---------- halo2: crisp double ring with rune ticks (holy v2) ----------
previews.push(['halo2', render('halo2', 512, 512, (u, v) => {
  const r = hypot(u - 0.5, v - 0.5) * 2, ang = atan2(v - 0.5, u - 0.5), px = 2 / 512;
  const ringA = 1 - sm(0.028, 0.028 + px * 1.5, abs(r - 0.86));
  const ringB = 1 - sm(0.009, 0.009 + px * 1.5, abs(r - 0.70));
  const ringC = 1 - sm(0.005, 0.005 + px * 1.5, abs(r - 0.955));
  const k = (ang / TAU + 1) * 24, fk = k - floor(k), i = floor(k) % 24;
  const tw = abs(fk - 0.5) / 24 * TAU * r;
  const long = i % 2 === 0;
  const tick = (1 - sm(0.012, 0.012 + px * 1.5, tw)) * (1 - sm(0, px * 1.5, abs(r - 0.78) - (long ? 0.05 : 0.02)));
  const q = (ang / TAU + 1) * 4, fq = (q - floor(q) - 0.5) / 4 * TAU * 0.86;
  const dia = 1 - sm(0, px * 1.5, abs(fq) + abs(r - 0.86) - 0.06);
  const hot = cl(max(ringA, ringB * 0.9, ringC * 0.7, tick * 0.85, dia));
  const glow = (exp(-abs(r - 0.86) * 14) * 0.45 + exp(-abs(r - 0.7) * 22) * 0.2) * (1 - sm(0.97, 1, r));
  const a = cl(hot + glow * (1 - hot)) * (1 - sm(0.985, 1, r));
  const col = mix(mix([255, 196, 80], [255, 228, 150], cl(glow * 1.6)), [255, 253, 238], hot);
  return [col[0], col[1], col[2], a];
})]);

// ---------- rune_v: black-violet demon circle (demon v2): rings, glyph band, star, spikes ----------
{
  const N = 512, star = [];
  for (let k = 0; k < 7; k++) star.push([0.5 + 0.335 * cos(k * TAU / 7 - PI / 2), 0.5 + 0.335 * sin(k * TAU / 7 - PI / 2)]);
  seed = 99; const glyphs = [];
  for (let g = 0; g < 30; g++) { const a0 = g / 30 * TAU; const strokes = []; for (let s = 0; s < 3; s++) { const r0 = 0.365 + rnd() * 0.06, r1 = 0.365 + rnd() * 0.06, da0 = (rnd() - 0.5) * 0.12, da1 = (rnd() - 0.5) * 0.12; strokes.push([r0, a0 + da0, r1, a0 + da1]); } glyphs.push(strokes); }
  const spikes = [];
  for (let i = 0; i < 16; i++) { const a = i / 16 * TAU, big = i % 2 === 0, r0 = 0.452, r1 = big ? 0.5 : 0.478; spikes.push([[0.5 + r0 * cos(a - 0.07), 0.5 + r0 * sin(a - 0.07)], [0.5 + r1 * cos(a), 0.5 + r1 * sin(a)], [0.5 + r0 * cos(a + 0.07), 0.5 + r0 * sin(a + 0.07)]]); }
  const inTri = (p, t) => { const s = (a, b) => (p[0] - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (p[1] - b[1]); const d1 = s(t[0], t[1]), d2 = s(t[1], t[2]), d3 = s(t[2], t[0]); return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)); };
  previews.push(['rune_v', render('rune_v', N, N, (u, v) => {
    const r = hypot(u - 0.5, v - 0.5), px = 1 / N;
    let d = 1e9;
    d = min(d, abs(r - 0.445)); d = min(d, abs(r - 0.432) + 0.003); d = min(d, abs(r - 0.355) + 0.001); d = min(d, abs(r - 0.335) + 0.003); d = min(d, abs(r - 0.12) + 0.002);
    for (let k = 0; k < 7; k++) { const a = star[k], b = star[(k + 2) % 7]; d = min(d, segDist(u, v, a[0], a[1], b[0], b[1]) - 0.0012); }
    if (r > 0.355 && r < 0.435) for (const g of glyphs) for (const [r0, a0, r1, a1] of g) d = min(d, segDist(u, v, 0.5 + r0 * cos(a0), 0.5 + r0 * sin(a0), 0.5 + r1 * cos(a1), 0.5 + r1 * sin(a1)) + 0.0028);
    for (let k = 0; k < 10; k++) { const a = k * TAU / 10; d = min(d, segDist(u, v, 0.5 + 0.12 * cos(a), 0.5 + 0.12 * sin(a), 0.5 + 0.2 * cos(a + 0.3), 0.5 + 0.2 * sin(a + 0.3)) + 0.003); }
    let spike = false; if (r > 0.44 && r < 0.51) for (const s of spikes) if (inTri([u, v], s)) { spike = true; break; }
    const L = line(d, 0.0068, 0.022, px * 1.2);
    const bed = r < 0.445 ? 0.88 * (1 - 0.35 * sm(0.05, 0.44, r)) : 0;
    const hot = L.core, sp = spike ? 1 : 0;
    let a = bed, c = [14, 4, 22];
    const lay = (col, al) => { const na = al + a * (1 - al); if (na > 1e-4) c = c.map((x, i) => (col[i] * al + x * a * (1 - al)) / na); a = na; };
    lay([120, 30, 220], L.glow * 0.5 * (1 - hot)); lay([60, 14, 90], sp * 0.95); lay([196, 110, 255], hot);
    return [c[0], c[1], c[2], a * (1 - sm(0.497, 0.512, r))];
  }, 3)]);
}

// ---------- crest: gold helmet crest (gold v2): two upswept engraved blades and a lower pair from a boss with a red gem ----------
{
  const W = 512, H = 384;
  const blade = (x0, y0, x1, y1, bend, w0) => { const pts = []; for (let i = 0; i <= 140; i++) { const t = i / 140; const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * pow(t, 1.5) + bend * sin(PI * t); pts.push([x, y, w0 * pow(1 - t, 0.75) + 0.006]); } return pts; };
  const B = [blade(0.06, 0.42, 0.6, 0.96, -0.06, 0.08), blade(0.07, 0.36, 0.6, 0.3, 0.1, 0.05)];
  const sdBlade = (x, y, pts) => { let best = 1e9, bw = 0, bt = 0; for (let i = 0; i < pts.length; i++) { const [px, py, w] = pts[i]; const d = hypot(x - px, y - py) - w; if (d < best) { best = d; bw = w; bt = i / (pts.length - 1); } } return [best, bw, bt]; };
  previews.push(['crest', render('crest', W, H, (u, v) => {
    const x = abs(u - 0.5) * (W / H), y = 1 - v; // x: distance from the centre line (in units of H), y: up
    const px = 1 / H;
    let d = 1e9, w = 1, t = 0, layer = -1;
    for (let k = 0; k < B.length; k++) { const [dd, ww, tt] = sdBlade(x, y, B[k]); if (dd < d) { d = dd; w = ww; t = tt; layer = k; } }
    const boss = hypot(x, y - 0.4) - 0.13, gem = hypot(x, y - 0.4) - 0.075;
    const sd = min(d, boss);
    const fill = 1 - sm(-px, px, sd);
    const glow = exp(-max(0, sd) * 60) * 0.18;
    // metallic shading across the blade: bright ridge, darker flanks, a crisp engraved groove and a dark rim
    const q = cl(-d / w); // 0 at the edge .. 1 at the spine
    let col = mix([150, 86, 12], [255, 214, 92], pow(q, 0.6));
    col = mix(col, [255, 248, 200], exp(-pow((q - 0.82) * 7, 2)) * 0.8);
    const groove = exp(-pow((q - 0.45) * 14, 2)) * (t > 0.05 && t < 0.9 ? 1 : 0);
    col = mix(col, [120, 66, 8], groove * 0.75);
    col = mix(col, [110, 60, 6], 1 - sm(0, 0.18, q));
    if (boss < d) { const bq = cl(-boss / 0.13); col = mix([150, 86, 12], [255, 220, 110], bq); col = mix(col, [110, 60, 6], exp(-pow((boss + 0.03) * 70, 2))); }
    if (gem < 0) { const gq = cl(-gem / 0.075); col = mix([140, 80, 10], [255, 236, 160], pow(gq, 0.7)); col = mix(col, [255, 255, 240], exp(-hypot(x + 0.025, y - 0.43) * 60)); } // gold cabochon (no red, gold v3)
    const a = cl(fill + glow * (1 - fill));
    if (fill < 0.5) col = [255, 210, 110];
    return [col[0], col[1], col[2], a];
  })]);
}

// ---------- eye: horizontal glowing slit with a bright core (demon eyes) ----------
previews.push(['eye', render('eye', 256, 128, (u, v) => {
  const x = (u - 0.5) * 2, y = (v - 0.5) * 2;
  const e = hypot(x / 0.62, y / 0.2), core = 1 - sm(0.55, 1, e);
  const glow = exp(-hypot(x / 0.95, y / 0.55) * 3.4);
  const a = cl(core + glow * 0.9) * (1 - sm(0.9, 1, max(abs(x), abs(y))));
  const col = mix([255, 120, 220], [255, 250, 255], cl(core));
  return [col[0], col[1], col[2], a];
})]);

// ---------- cape_th_a/b: lightning cape (thunder v3): navy cloth flaring to a jagged hem, glowing cyan outline, forked bolts ----------
// u across (0..1), v down (0 = shoulders). Two variants with different bolts; the client swaps them to make the cape crackle.
for (const [name, sd] of [['cape_th_a', 11], ['cape_th_b', 23]]) {
  seed = sd;
  const bolts = [];
  const walk = (x, y, dx, len, depth) => { const pts = [[x, y]]; let cx = x, cy = y; const n = 9; for (let i = 0; i < n; i++) { cx += dx * len / n + (rnd() - 0.5) * 0.09; cy += len / n * (0.8 + rnd() * 0.4); pts.push([cx, cy]); if (depth < 1 && rnd() < 0.3) walk(cx, cy, (rnd() - 0.5) * 0.9, len * 0.35, depth + 1); } bolts.push([pts, depth]); };
  walk(0.5 + (rnd() - 0.5) * 0.1, 0.08, (rnd() - 0.5) * 0.3, 0.8, 0);
  walk(0.3 + rnd() * 0.05, 0.18, -0.15, 0.55, 0);
  walk(0.68 + rnd() * 0.05, 0.15, 0.15, 0.6, 0);
  previews.push([name, render(name, 256, 512, (u, v) => {
    const half = 0.29 + 0.19 * pow(v, 0.8);
    const k = 9, f = (u - 0.5 + half) / (2 * half) * k, tri = abs(f - floor(f) - 0.5) * 2;
    const hem = 0.9 + 0.07 * tri;
    const dx = abs(u - 0.5) - half;
    const sdc = max(dx, v - hem, 0.03 - v);
    const fill = 1 - sm(-0.004, 0.004, sdc);
    let d = 1e9, dep = 0;
    for (const [pts, depth] of bolts) for (let i = 0; i + 1 < pts.length; i++) { const dd = segDist(u, v * 0.5, pts[i][0], pts[i][1] * 0.5, pts[i + 1][0], pts[i + 1][1] * 0.5); if (dd < d) { d = dd; dep = depth; } }
    const L = line(d, dep ? 0.0035 : 0.006, 0.02, 0.002);
    const rim = exp(-abs(sdc) / 0.012);
    let col = mix([16, 28, 78], [34, 58, 140], 1 - v * 0.7);
    col = mix(col, [70, 150, 255], cl(L.glow * 0.8 + rim * 0.9));
    col = mix(col, [235, 248, 255], cl(L.core + rim * 0.5 * (sdc < 0 ? 1 : 0)));
    const a = cl(fill * 0.96 + rim * 0.8 * (1 - fill));
    return [col[0], col[1], col[2], a * (sdc < 0.05 ? 1 : 0)];
  })]);
}

if (PREVIEW) { // contact sheet over mid-grey green
  const cell = 256, cols = 5, rows = Math.ceil(previews.length / cols), W = cell * cols, H = cell * rows, g = new Float32Array(W * H * 4);
  for (let i = 0; i < g.length; i += 4) { g[i] = 70; g[i + 1] = 96; g[i + 2] = 70; g[i + 3] = 255; }
  previews.forEach(([name, px], k) => {
    const sw = px.W, sh = px.H;
    const sc = cell / max(sw, sh), ox = (k % cols) * cell, oy = floor(k / cols) * cell;
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const sx = floor(x / sc), sy = floor(y / sc); if (sx >= sw || sy >= sh) continue;
      const i = (sy * sw + sx) * 4, a = px[i + 3] / 255, o = ((oy + y) * W + ox + x) * 4;
      for (let q = 0; q < 3; q++) g[o + q] += (px[i + q] - g[o + q]) * a;
    }
  });
  png('preview_sheet', W, H, g);
}
