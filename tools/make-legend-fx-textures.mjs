// Deterministic textures of the legendary (tier 4) tortoise fx, roblox/src/client/gearLegendFx.ts. Usage: node tools/make-legend-fx-textures.mjs <outDir> [--preview]
//   seal_ring / seal_gua / seal_shell  1024 x 1024 line art with bloom: cloud-scroll border, eight trigrams, carapace (layers of the foot seal)
//   slash_0..3 (body, ever more eroded), slash_edge, slash_glow  256 x 1024: top = tail, bottom = blade, left = tip side
//   spark (needle), glint (crescent star)
// Lines are stamped at 4 x and box filtered; true alpha, RGB carried under alpha = 0. --preview also writes everything over dark green.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
const out = process.argv[2], PREVIEW = process.argv.includes('--preview');
// --wolf: the Grey Wolf set (cold ice-blue and white only, no red): ice-silver lines with white-ice accents, a crescent and claw marks in place of the carapace, ice-blue slash.
const WOLF = process.argv.includes('--wolf');
// --jade: the Black Tortoise in its one set palette (user 2026-12-16): gold line work with dark-jade silk in place of the crimson.
const JADE = process.argv.includes('--jade');
mkdirSync(out, { recursive: true });
const { PI, sin, cos, hypot, min, max, floor, abs, exp, pow, sqrt, atan2 } = Math, TAU = 2 * PI;
const cl = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
// ---- PNG (RGBA)
const crcT = new Uint32Array(256); for (let k = 0; k < 256; k++) { let c = k; for (let q = 0; q < 8; q++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[k] = c >>> 0; }
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
function png(name, W, H, px) {
  const raw = Buffer.alloc((W * 4 + 1) * H); for (let y = 0; y < H; y++) for (let x = 0; x < W * 4; x++) raw[y * (W * 4 + 1) + 1 + x] = Math.round(cl(px[y * W * 4 + x], 0, 255));
  const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(H, 4); h[8] = 8; h[9] = 6;
  writeFileSync(`${out}/${name}.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}
const over = (dst, src) => { for (let i = 0; i < src.length; i += 4) { const a = cl(src[i + 3] / 255); for (let k = 0; k < 3; k++) dst[i + k] += (src[i + k] - dst[i + k]) * a; } };
const green = (W, H) => { const b = new Float32Array(W * H * 4); for (let i = 0; i < b.length; i += 4) { b[i] = 24; b[i + 1] = 62; b[i + 2] = 30; b[i + 3] = 255; } return b; };

// ================= foot seal =================
const N = 1024, SS = 4, M = N * SS, C = N / 2, GOLD = WOLF ? [176, 214, 255] : [255, 206, 92], PALE = WOLF ? [236, 246, 255] : [255, 240, 200], RED = WOLF ? [226, 242, 255] : JADE ? [30, 196, 150] : [226, 28, 40];
let ink, red; // 4 x coverage of gold and crimson strokes
const reset = () => { ink = new Uint8Array(M * M); red = new Uint8Array(M * M); };
function disc(buf, x, y, r, a) { // centre and radius in final pixels
  x *= SS; y *= SS; r = max(0.75, r * SS); const A = Math.round(a * 255);
  for (let j = floor(y - r); j <= y + r; j++) { if (j < 0 || j >= M) continue; const w2 = r * r - (j + 0.5 - y) ** 2; if (w2 <= 0) continue; const w = sqrt(w2); for (let i = max(0, Math.ceil(x - w - 0.5)); i < x + w - 0.5 && i < M; i++) if (buf[j * M + i] < A) buf[j * M + i] = A; }
}
/** Stroke along f(t) -> [x, y] from the centre; w(t) = line width px, a(t) = opacity, keep(x, y) = clip. */
function stroke(f, w, a = 1, buf = ink, keep) {
  const W = typeof w === 'function' ? w : () => w, A = typeof a === 'function' ? a : () => a;
  let L = 0, p = f(0); for (let i = 1; i <= 64; i++) { const q = f(i / 64); L += hypot(q[0] - p[0], q[1] - p[1]); p = q; }
  const n = Math.ceil(L * SS / 1.2) + 2; for (let i = 0; i <= n; i++) { const t = i / n, q = f(t); if (!keep || keep(q[0], q[1])) disc(buf, C + q[0], C + q[1], W(t) / 2, A(t)); }
}
const pol = (r, a) => [r * cos(a), r * sin(a)];
const arc = (r, a0, a1, w, a, buf, keep) => stroke((t) => pol(r, a0 + (a1 - a0) * t), w, a, buf, keep);
const ring = (r, w, a, buf) => arc(r, 0, TAU, w, a, buf);
const taper = (w, e = 0.35) => (t) => max(0.7, w * pow(sin(PI * cl(t, 0.001, 0.999)), e));
function lozenge(buf, r, ang, hr, ha, a = 1) { // filled diamond on the circle r: hr along the radius, ha across
  for (let i = -60; i <= 60; i++) { const t = i / 60, w = (1 - abs(t)) * ha; stroke((s) => { const x = r + t * hr, y = (s * 2 - 1) * w; return [x * cos(ang) - y * sin(ang), x * sin(ang) + y * cos(ang)]; }, 0.8, a, buf); }
}
function blur(src, s) { // gaussian
  const R = Math.ceil(s * 3), k = []; let sum = 0; for (let i = -R; i <= R; i++) { const v = exp(-i * i / (2 * s * s)); k.push(v); sum += v; }
  const tmp = new Float32Array(N * N), dst = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let v = 0; for (let i = -R; i <= R; i++) { const xx = x + i; if (xx >= 0 && xx < N) v += src[y * N + xx] * k[i + R]; } tmp[y * N + x] = v / sum; }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let v = 0; for (let i = -R; i <= R; i++) { const yy = y + i; if (yy >= 0 && yy < N) v += tmp[yy * N + x] * k[i + R]; } dst[y * N + x] = v / sum; }
  return dst;
}
const down = (buf) => { const d = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let v = 0; for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) v += buf[(y * SS + j) * M + x * SS + i]; d[y * N + x] = v / (SS * SS * 255); } return d; };
function finish(name, fade) {
  const g = down(ink), r = down(red), g1 = blur(g, 2.2), g2 = blur(g, 9), r1 = blur(r, 3), r2 = blur(r, 12), px = new Float32Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, rr = hypot(x + 0.5 - C, y + 0.5 - C) / C, f = fade(rr) * (1 - sm(0.985, 1, rr));
    const gl = 0.28 * g1[i] + 0.04 * g2[i], rl = 0.5 * r1[i] + 1.1 * r2[i], halo = 1 - (1 - cl(gl)) * (1 - cl(rl));
    const core = cl(g[i] + r[i]), a = 1 - (1 - core) * (1 - 0.7 * halo);
    const redness = cl((r[i] + rl * 0.8 + 1e-4) / (r[i] + g[i] + (rl + gl) * 0.8 + 4e-4)), bright = g[i] * (1 - redness);
    const c = mix(mix(GOLD, RED, redness), PALE, 0.7 * bright); for (let k = 0; k < 3; k++) px[i * 4 + k] = c[k]; px[i * 4 + 3] = 255 * a * f;
  }
  png(name, N, N, px); return px;
}

// ---- layer 1: border ring
reset();
ring(502, 7, 1); ring(493, 1.8, 0.7);
for (let i = 0; i < 144; i++) { const a = i / 144 * TAU, big = i % 18 === 0, midt = i % 6 === 0; if (big) continue; stroke((t) => pol(492 - (midt ? 14 : 7) * t, a), (t) => (midt ? 3.4 : 2) * (1 - 0.5 * t), midt ? 0.9 : 0.55); }
ring(474, 1.7, 0.6);
for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; lozenge(red, 485, a, 17, 9); for (const s of [-1, 1]) disc(ink, C + pol(485, a + s * 0.034)[0], C + pol(485, a + s * 0.034)[1], 1.8, 1); }
{ // cloud scroll: a sinuous vine (16 periods) with a tapering curl in every bend; local s along the circle, h outwards, in pixels
  const K = 32, R0 = 441, L = TAU * R0 / K, at = (k, s, h) => pol(R0 + h, (k * L + s) / R0);
  for (let k = 0; k < K; k++) {
    const m = k & 1 ? -1 : 1, vine = (s) => 21 * sin(PI * s / L), cx = L * 0.52, cy = -10;
    stroke((t) => at(k, t * L, m * vine(t * L)), (t) => 1.6 + 2.2 * sin(PI * t), 1);
    const a0 = PI * 0.76, curl = (t) => { const a = a0 - t * 1.75 * TAU, r = 29 * pow(1 - t, 1.25) + 2.6; return [cx + r * cos(a), cy + r * sin(a) * 0.86]; };
    stroke((t) => at(k, curl(t)[0], m * curl(t)[1]), (t) => 0.9 + 3.4 * pow(sin(PI * pow(t, 0.75)), 1), 1);
    const eye = curl(1), e = at(k, eye[0], m * eye[1]); disc(ink, C + e[0], C + e[1], 2.5, 1);
    for (const [x0, h0, l, w] of [[-9, 10, 22, 2.6], [-16, 17, 17, 1.7], [-22, 23, 11, 1.2]]) stroke((t) => at(k, x0 + l * t * 0.9, m * (h0 + 13 * t * t - 2 * t)), (t) => max(0.7, w * (1 - t)), 0.85); // comma leaves at the crossing
    if (k % 4 === 0) lozenge(red, R0 + 30 * 0.0 + m * 27, ((k + 0.5) * L) / R0, 8, 5);
  }
}
ring(409, 1.8, 0.65); ring(401, 6.5, 1);
const A = finish('seal_ring', () => 1);

// ---- layer 2: eight trigrams (bagua order round the circle) on a bead line
reset();
const GUA = [0b111, 0b011, 0b101, 0b001, 0b000, 0b100, 0b010, 0b110];
for (let i = 0; i < 8; i++) {
  const a = i / 8 * TAU + PI / 8, half = 0.12;
  for (let b = 0; b < 3; b++) {
    const r = 341 + b * 17, h = half * (341 / r), w = taper(9.5, 0.1);
    if ((GUA[i] >> b) & 1) arc(r, a - h, a + h, w, 1); else { arc(r, a - h, a - h * 0.17, w, 1); arc(r, a + h * 0.17, a + h, w, 1); }
  }
  const m = a + PI / 8, g = PI / 8 - half - 0.03; // linking flourish between trigrams
  for (const s of [-1, 1]) { arc(358, m + s * 0.06, m + s * g, (t) => 2.2 - 1.5 * t, (t) => 1 - 0.5 * t); stroke((t) => { const q = t * 0.8 * TAU, r = 9 * (1 - t) + 1.5; return pol(358 + s * 0 + 9 - r * cos(q), m + s * (0.065 + (r * sin(q)) / 358 + 0.02)); }, (t) => 2 - 1.1 * t, 0.85); }
  lozenge(red, 358, m, 19, 10); arc(381, m - 0.05, m + 0.05, taper(1.3), 0.7); arc(335, m - 0.05, m + 0.05, taper(1.3), 0.7);
}
ring(390, 1.5, 0.4); ring(323, 4.6, 0.95); ring(316, 1.6, 0.55);
const B = finish('seal_gua', () => 1);

// ---- layer 3: carapace oval (head up), tapered seams, hair-thin growth rings, faint sea waves around it
reset();
if (WOLF) {
  // crescent moon in the middle, three sets of claw marks round it, swept wind lines between them
  const cres = (t) => { const a = PI * 0.15 + t * PI * 1.2, w = 46 * sin(PI * t); return pol(160 - w / 2, a); };
  stroke(cres, (t) => 2 + 46 * pow(sin(PI * t), 1.05), 1);
  stroke((t) => { const a = PI * 0.1 + t * PI * 1.3; return pol(176, a); }, (t) => 0.6 + 1.6 * sin(PI * t), 0.6);
  for (let i = 0; i < 3; i++) {
    const a = PI / 2 + i * TAU / 3 + PI / 3;
    for (let k = -1; k <= 1; k++) {
      const c0 = pol(255, a + k * 0.16), dir = a + PI / 2 + 0.5;
      stroke((t) => { const l = (t - 0.5) * (90 - 18 * abs(k)); return [c0[0] + l * cos(dir) + 10 * (t - 0.5) ** 2 * cos(a), c0[1] + l * sin(dir) + 10 * (t - 0.5) ** 2 * sin(a)]; }, (t) => max(0.7, 9 * pow(sin(PI * t), 0.6) * (1 - 0.4 * t)), 1, k === 0 ? red : ink);
    }
    for (let j = 0; j < 3; j++) { const a0 = a + PI / 3 - 0.32, r = 228 + j * 22; arc(r, a0, a0 + 0.62, (t) => max(0.7, (3.2 - j * 0.7) * sin(PI * t)), 0.8 - j * 0.15); }
  }
  ring(312, 1.4, 0.5); ring(196, 1.2, 0.45);
} else {
const RX = 206, RY = 268, oval = (k, t) => [RX * k * cos(t), RY * k * sin(t) * (1 + 0.035 * sin(t))];
const inOval = (x, y, k) => (x / (RX * k)) ** 2 + (y / (RY * k)) ** 2 < 1;
for (let j = -23; j <= 23; j++) for (let i = -8; i <= 8; i++) { // seigaiha, only between oval and ring
  const cx = i * 44 + (j & 1 ? 22 : 0), cy = j * 15;
  const keep = (x, y) => hypot(x, y) < 312 && !inOval(x, y, 1.06);
  const low = (x, y) => { for (const [dx, dy] of [[-22, 15], [22, 15]]) if (hypot(x - cx - dx, y - cy - dy) < 22 && y <= cy + dy) return false; return true; };
  for (const r of [21, 14, 7.5]) stroke((t) => [cx - r * cos(PI * t), cy - r * sin(PI * t)], r > 20 ? 1.2 : 0.9, (t) => (r > 20 ? 0.32 : 0.2), ink, (x, y) => keep(x, y) && low(x, y));
}
stroke((t) => oval(1, t * TAU), (t) => 6.5 + 1.6 * sin(t * TAU), 1); stroke((t) => oval(1.045, t * TAU), 1, 0.6); stroke((t) => oval(0.965, t * TAU), 0.9, 0.45);
const IN = 0.82; stroke((t) => oval(IN, t * TAU), (t) => 3 + 1 * sin(t * TAU), 1);
for (let i = 0; i < 26; i++) { const a = (i + 0.5) / 26 * TAU; stroke((t) => oval(IN + (1 - IN) * t, a + 0.03 * sin(PI * t) * Math.sign(cos(a))), (t) => 3.9 - 2.4 * t, 0.95); const b = (i + 1) / 26 * TAU; stroke((t) => oval(0.885, b + (t - 0.5) * 0.15), taper(1.1), 0.55); }
const P = (x, y) => [x * RX * IN, y * RY * IN * (1 + 0.035 * y)];
const onRim = (y) => [sqrt(max(0, 1 - y * y)), y];
function seam(a, b, w, bow = 0) { const [x0, y0] = P(...a), [x1, y1] = P(...b), nx = y0 - y1, ny = x1 - x0; stroke((t) => { const q = bow * 4 * t * (1 - t); return [x0 + (x1 - x0) * t + nx * q, y0 + (y1 - y0) * t + ny * q]; }, w, 1); }
const VS = [-0.66, -0.235, 0.235, 0.66], VM = [-0.84, -0.45, 0, 0.45, 0.84], xs = 0.21, xm = [0.27, 0.43, 0.47, 0.43, 0.27], CR = [-0.9, -0.56, 0, 0.56, 0.9];
for (const y of VS) seam([-xs, y], [xs, y], taper(4.7, 0.5), y < 0 ? 0.06 : -0.06);
const scutes = [];
for (const s of [-1, 1]) {
  const edge = []; for (let i = 0; i < 5; i++) { edge.push([s * xm[i], VM[i]]); if (i < 4) edge.push([s * xs, VS[i]]); }
  for (let i = 0; i + 1 < edge.length; i++) seam(edge[i], edge[i + 1], (t) => 2.4 + 2.6 * sin(PI * t), 0.07 * s * (i % 2 ? 1 : 1));
  for (let i = 0; i < 5; i++) { const r = onRim(CR[i]); seam([s * xm[i], VM[i]], [s * r[0], r[1]], (t) => 5.2 - 3.2 * t, (i === 2 ? 0 : s * (i < 2 ? 1 : -1) * 0.05)); }
  for (let i = 0; i < 4; i++) { const rim = []; for (let q = 0; q <= 6; q++) rim.push([s, CR[i] + (CR[i + 1] - CR[i]) * q / 6]); scutes.push([[s * xm[i], VM[i]], ...rim.map(([, y]) => [s * onRim(y)[0], y]), [s * xm[i + 1], VM[i + 1]], [s * xs, VS[i]]]); }
}
for (let i = 0; i < 5; i++) {
  const top = i === 0 ? [[-0.36, -0.92], [0, -0.995], [0.36, -0.92]].map(([x, y]) => [x * 0.9, y]) : [[-xs, VS[i - 1]], [xs, VS[i - 1]]], bot = i === 4 ? [[0.32, 0.92], [0, 0.995], [-0.32, 0.92]] : [[xs, VS[i]], [-xs, VS[i]]];
  scutes.push([...top, [xm[i], VM[i]], ...bot, [-xm[i], VM[i]]]);
}
for (const poly of scutes) { // growth rings: the scute's own outline, rounded and shrunk towards its centre
  let q = poly.map((v) => P(...v)), cx = 0, cy = 0; for (const v of q) { cx += v[0] / q.length; cy += v[1] / q.length; }
  for (let it = 0; it < 3; it++) q = q.flatMap((v, i) => { const u = q[(i + 1) % q.length]; return [[v[0] * 0.8 + u[0] * 0.2, v[1] * 0.8 + u[1] * 0.2], [v[0] * 0.2 + u[0] * 0.8, v[1] * 0.2 + u[1] * 0.8]]; });
  [[0.8, 1.1, 0.5], [0.65, 0.9, 0.36], [0.5, 0.9, 0.28], [0.2, 1.6, 0.7]].forEach(([k, w, a]) => { for (let i = 0; i < q.length; i++) { const v = q[i], u = q[(i + 1) % q.length]; stroke((t) => [cx + (v[0] + (u[0] - v[0]) * t - cx) * k, cy + (v[1] + (u[1] - v[1]) * t - cy) * k], w, a); } });
}
for (const [y, k] of [[0, 1], [-0.45, 0.7], [0.45, 0.7]]) { const [x0, y0] = P(0, y); for (let i = -40; i <= 40; i++) { const t = i / 40; stroke((s) => [x0 + (s * 2 - 1) * (1 - abs(t)) * 10 * k, y0 + t * 19 * k], 0.8, 1, red); } }
}
const D = finish('seal_shell', (r) => 0.55 + 0.45 * sm(0.0, 0.5, r));
// ---- layer 0: soft dark-crimson bed
const bed = new Float32Array(N * N * 4); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const r = hypot(x + 0.5 - C, y + 0.5 - C) / C; bed.set([...(WOLF ? [14, 26, 52] : JADE ? [2, 40, 32] : [92, 2, 14]), 255 * (0.36 + 0.14 * sm(0.2, 0.8, r)) * (1 - sm(0.86, 1, r))], (y * N + x) * 4); }
png('seal_bed', N, N, bed);
if (PREVIEW) { const g = green(N, N); over(g, bed); over(g, A); over(g, B); over(g, D); png('preview_seal', N, N, g); }

// ================= slash =================
const W = 1024, H = 256;
let seed = 11; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const LG = 256, lat = new Float32Array(LG * LG).map(() => rnd());
const vn = (x, y) => { const ix = floor(x), iy = floor(y), a = sm(0, 1, x - ix), b = sm(0, 1, y - iy), g = (i, j) => lat[(j & 255) * LG + (i & 255)]; return (g(ix, iy) * (1 - a) + g(ix + 1, iy) * a) * (1 - b) + (g(ix, iy + 1) * (1 - a) + g(ix + 1, iy + 1) * a) * b; };
/** Silk fibres running along u in crescent coordinates: w = 0 outer edge .. 1 inner edge. */
function fibre(u, w) {
  const bend = w + 0.05 * (vn(u * 5, 7.3) - 0.5) + 0.03 * vn(u * 11, w * 3 + 40);
  const a = vn(u * 5 + 3, bend * 26), b = vn(u * 8 + 60, bend * 58 + 9), c = vn(u * 14 + 90, bend * 120 + 31);
  return cl((0.5 * a + 0.32 * b + 0.18 * c - 0.28) / 0.46);
}
const TOP = 0.12, thick = (u) => 0.82 * pow(sin(PI * pow(cl(u, 0.0001, 0.9999), 1.5)), 0.85);
const RAMP = JADE ? [[0, [255, 242, 210]], [0.045, [255, 226, 168]], [0.1, [60, 196, 150]], [0.2, [16, 150, 112]], [0.6, [6, 96, 72]], [1, [2, 58, 44]]] : WOLF ? [[0, [252, 254, 255]], [0.06, [226, 244, 255]], [0.14, [176, 222, 255]], [0.3, [124, 190, 252]], [0.6, [90, 152, 240]], [1, [64, 116, 218]]] : [[0, [255, 242, 210]], [0.045, [255, 226, 168]], [0.1, [186, 52, 54]], [0.2, [160, 10, 28]], [0.6, [112, 2, 20]], [1, [70, 0, 14]]];
const THREAD = WOLF ? [226, 242, 255] : [255, 222, 150], WARM = WOLF ? [206, 232, 255] : [255, 216, 146], HOT = WOLF ? [246, 251, 255] : [255, 250, 232];
const ramp = (x) => { for (let i = 1; i < RAMP.length; i++) if (x <= RAMP[i][0]) return mix(RAMP[i - 1][1], RAMP[i][1], (x - RAMP[i - 1][0]) / (RAMP[i][0] - RAMP[i - 1][0])); return RAMP[5][1]; };
function body(u, v, e) {
  const th = thick(u), w = (v - TOP) / th, f = fibre(u, w); if (w < -0.2 || w > 1.15) return [0, ramp(cl(w))];
  const reach = 1 - sm(0.1 + 0.6 * f, 0.6 + 0.6 * f, w); // each fibre ends at its own depth
  const lead = sm(0, 0.05, w) * 0.15 + 0.85, dens = pow(cl(1 - w), 1.7) * (0.25 + 0.85 * f);
  let a = sm(-0.02, 0.015, w) * reach * cl(dens * 1.25) * lead;
  a *= sm(0, 0.12, u) * (1 - sm(0.97, 1, u)) ;
  if (e > 0) { const q = 0.62 * f + 0.22 * (1 - w) + 0.26 * u - 0.05; a *= sm(e * 0.95, e * 0.95 + 0.14, q); }
  // a few hair-thin pale-gold threads in the crimson
  let th2 = 0; for (const [c, s] of [[0.1, 0.85], [0.18, 0.6], [0.28, 0.75], [0.4, 0.4], [0.55, 0.28]]) th2 = max(th2, s * exp(-(((w - c - 0.03 * sin(u * 7 + c * 40)) / 0.009) ** 2)));
  th2 *= sm(0.1, 0.4, u) * (1 - sm(0.8, 1, u)) * (1 - sm(0.55, 0.95, e)) * sm(0.1 + 0.4 * e, 0.4 + 0.4 * e, vn(u * 6, w * 9 + 5));
  return [cl(a + th2 * 0.9), mix(ramp(cl(w + 0.05 * (0.55 - f))), THREAD, th2 / (th2 + a + 1e-3))];
}
function tex(name, f, w = W, h = H, s = 3) {
  const px = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0; const c = [0, 0, 0], c0 = [0, 0, 0];
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) { const [al, col] = f((x + (i + 0.5) / s) / w, (y + (j + 0.5) / s) / h); a += al; for (let k = 0; k < 3; k++) { c[k] += col[k] * al; c0[k] += col[k]; } }
    const i4 = (y * w + x) * 4; for (let k = 0; k < 3; k++) px[i4 + k] = a > 1e-3 ? c[k] / a : c0[k] / (s * s); px[i4 + 3] = 255 * a / (s * s);
  }
  if (w > h) { // a Beam runs its texture's rows along its length (top row = Attachment0) and the left column on the +Y side: store it transposed
    const tr = new Float32Array(px.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) tr[(x * h + y) * 4 + k] = px[(y * w + x) * 4 + k];
    png(name, h, w, tr);
  } else png(name, w, h, px);
  return px;
}
const frames = [0.32, 0.46, 0.6, 0.74].map((e, i) => tex(`slash_${i}`, (u, v) => body(u, v, e)));
const edge = tex('slash_edge', (u, v) => {
  const p = sin(PI * pow(cl(u, 0.0001, 0.9999), 2.1)), hw = 0.004 + 0.018 * p, d = v - TOP, m = sm(0.02, 0.5, u) * (1 - sm(0.96, 1, u));
  const core = 1 - sm(hw * 0.5, hw, abs(d)), g = exp(-abs(d) / (0.012 + 0.03 * p)) * 0.5;
  return [cl(core + g) * m, mix(WARM, HOT, core)];
});
const glow = tex('slash_glow', (u, v) => { const th = thick(u) * 1.0 + 0.02, w = (v - 0.2) / th; const a = exp(-((w - 0.3) ** 2) * 6) * sin(PI * cl(u)) * sm(0, 0.12, v) * (1 - sm(0.75, 1, v)); return [0.55 * a, WOLF ? [120, 186, 255] : JADE ? [12, 160, 120] : [170, 10, 24]]; }, 512, 128, 2);
const spark = tex('spark', (u, v) => { const x = abs(u - 0.5) * 2, y = abs(v - 0.5) * 2, r = hypot(x * 4, y); const c = exp(-x * 26 * (1 + 2 * y)) * pow(cl(1 - y), 1.2) + 0.25 * exp(-r * r * 5); return [cl(c) * (1 - sm(0.85, 1, max(x, y))), mix(WOLF ? [170, 214, 255] : [255, 205, 110], HOT, cl(c))]; }, 128, 128);
const glint = tex('glint', (u, v) => {
  const x = (u - 0.5) * 2, y = (v - 0.5) * 2, r = hypot(x, y), ray = (p, q, l) => exp(-abs(q) * 70 * (1 + abs(p) * 1.5)) * pow(cl(1 - abs(p) / l), 1.4);
  const px = (x * 0.94 + y * 0.34), py = (y * 0.94 - x * 0.34) - 0.16 * (px * px) + 0.0, t = cl(1 - abs(px) / 0.92); // thin blade-like arc through a four-point star
  const star = 0.75 * ray(x, y, 0.5) + ray(y, x, 0.62) + 0.8 * exp(-r * r * 260) + 0.1 * exp(-r * r * 14), hw = 0.03 * pow(t, 1.3) + 0.002, cres = t > 0 ? (1 - sm(hw * 0.6, hw, abs(py))) * pow(t, 0.5) + 0.25 * exp(-abs(py) * 24) * t : 0;
  const a = cl(star + 0.8 * cres) * (1 - sm(0.9, 1, r)); return [a, mix(WOLF ? [160, 206, 255] : [255, 200, 100], HOT, cl(star + 0.6 * cres))];
}, 256, 256);
if (PREVIEW) { // body frames with the edge and glow over green, stacked; then bent into an arc
  const g = green(W, H * 4); frames.forEach((f, i) => { const t = green(W, H); const gl = new Float32Array(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 4; k++) gl[(y * W + x) * 4 + k] = glow[((y >> 1) * 512 + (x >> 1)) * 4 + k]; over(t, gl); over(t, f); if (i < 2) over(t, edge); g.set(t, W * H * 4 * i); }); png('preview_slash', W, H * 4, g);
  const q = green(512, 256); for (const [src, s, ox] of [[spark, 128, 40], [glint, 256, 230]]) for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const o = (y * 512 + x + ox) * 4, i = (y * s + x) * 4, a = src[i + 3] / 255; for (let k = 0; k < 3; k++) q[o + k] += (src[i + k] - q[o + k]) * a; } png('preview_glint', 512, 256, q);
}
