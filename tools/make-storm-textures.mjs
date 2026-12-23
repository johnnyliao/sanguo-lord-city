// Textures of the sword ultimate 一瞬千斬 (src/client/thousandSlashesFx.ts). Usage: node tools/make-storm-textures.mjs [outDir] [neutral]
// The shader maths is ported from 00GameDevs "Thousand Slashes" (MIT, docs/THIRD-PARTY.md), evaluated per pixel on the CPU.
// A Beam runs its texture's rows along its length (top row = Attachment0) and the left column on the +Y side, so u (along the arc)
// is the image height and v (across the blade, 0 = outer rim) its width. _h / _t are the two halves of one arc (u 0..0.5, 0.5..1).
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

// neutral: the same shapes in light greys, to be tinted by Beam.Color (weapon tiers 1-3): art-src/storm-neutral.
const neutral = process.argv[3] === 'neutral';
const out = process.argv[2] ?? 'art-src/storm';
/** Luminance with the orange body lifted to near white; the inner shading stays. */
const grey = (r, g, b) => 255 * Math.pow(Math.min(1, (0.299 * r + 0.587 * g + 0.114 * b) / 140), 0.6);
mkdirSync(out, { recursive: true });
const { PI, sin, exp, pow, min, max, floor, abs, round, hypot, atan2 } = Math;
const cl = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
/** GLSL smoothstep, also with edge0 > edge1. */
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const mul = (a, k) => a.map((x) => x * k);
const fract = (x) => x - floor(x);
const CORE = [255, 244, 207], MID = [255, 85, 20], DEEP = [158, 9, 12], INK = [20, 2, 3];

function hash21(x, y) {
  let px = fract(x * 123.34), py = fract(y * 456.21);
  const d = px * (px + 45.32) + py * (py + 45.32);
  px += d; py += d;
  return fract(px * py);
}
function vnoise(x, y) {
  const ix = floor(x), iy = floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash21(ix, iy), b = hash21(ix + 1, iy), c = hash21(ix, iy + 1), d = hash21(ix + 1, iy + 1);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}
function fbm(x, y) {
  let v = 0, amp = 0.5;
  for (let i = 0; i < 4; i++) { v += amp * vnoise(x, y); x *= 2.04; y *= 2.04; amp *= 0.5; }
  return v;
}

// ---- PNG (RGBA)
const crcT = new Uint32Array(256); for (let k = 0; k < 256; k++) { let c = k; for (let q = 0; q < 8; q++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[k] = c >>> 0; }
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
function png(name, W, H, px) {
  const raw = Buffer.alloc((W * 4 + 1) * H); for (let y = 0; y < H; y++) for (let x = 0; x < W * 4; x++) raw[y * (W * 4 + 1) + 1 + x] = round(cl(px[y * W * 4 + x], 0, 255));
  const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(H, 4); h[8] = 8; h[9] = 6;
  writeFileSync(`${out}/${name}.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}
const made = [];
/** f(u, v) -> [alpha, rgb]; u down the image, v across. The outer columns are clear; so are the rows that `ends` names. */
function tex(name, W, H, f, u0 = 0, u1 = 1) {
  const s = 2, px = new Float32Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0; const c = [0, 0, 0], c0 = [0, 0, 0];
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
      const [al0, col] = f(u0 + ((y + (j + 0.5) / s) / H) * (u1 - u0), (x + (i + 0.5) / s) / W), al = cl(al0);
      a += al; for (let k = 0; k < 3; k++) { c[k] += cl(col[k], 0, 255) * al; c0[k] += cl(col[k], 0, 255); }
    }
    const i4 = (y * W + x) * 4;
    const border = x < 1 || x >= W - 1 || (y < 1 && u0 === 0) || (y >= H - 1 && u1 === 1);
    for (let k = 0; k < 3; k++) px[i4 + k] = a > 1e-3 ? c[k] / a : c0[k] / (s * s);
    px[i4 + 3] = border ? 0 : 255 * a / (s * s);
  }
  if (neutral) for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = grey(px[i], px[i + 1], px[i + 2]);
  png(name, W, H, px);
  made.push({ name, W, H, px });
}

// ---- the crescent. The blade tapers to two points; its outer rim stays near the left column.
const RIM = 0.07;
const taper = (u) => pow(max(0, sin(PI * cl(u * 0.94 + 0.03))), 0.6);
const tip = (u) => sm(0, 0.07, u) * sm(1, 0.8, u);
/** v across the blade from the rim, and the soft coverage of the rim's outer side. */
function blade(u, col) {
  const w = max(0.02, taper(u)) * (1 - RIM - 0.03);
  return [(col - RIM) / w, sm(RIM - 0.05, RIM + 0.004, col)];
}

function body(seed) {
  return (u, col) => {
    const [v, soft] = blade(u, col);
    if (v > 1) return [0, DEEP];
    const vv = max(0, v);
    const streakA = fbm(u * 4.4 + seed * 17.3, vv * 12 + seed * 5.1);
    const streakB = fbm(u * 9.5 + seed * 9.7, vv * 24);
    const brush = (streakA + streakB) * 0.5;
    const midBand = sm(0.5, 0.04, vv) * (0.55 + 0.7 * streakA);
    const veil = sm(1, 0.05, vv) * (0.3 + 0.7 * brush);
    const edgeCore = exp(-vv * 20) * (0.88 + 0.32 * streakB);
    const shape = sm(0.14, 0.38, veil + edgeCore * 0.95);
    const veilAlpha = 0.96 + (0.46 - 0.96) * sm(0.06, 0.78, vv);
    const inkN = fbm(u * 6.4 + seed * 13, vv * 16.5);
    const inkA = sm(0.45, 0.6, inkN) * sm(0.14, 0.24, vv) * sm(0.96, 0.34, vv);
    const inkB = sm(0.55, 0.68, streakB) * sm(0.14, 0.26, vv) * sm(0.92, 0.3, vv);
    const ink = cl((inkA * 0.95 + inkB) * 0.98, 0, 0.97);
    let c = mix(DEEP, MID, cl(midBand));
    c = mix(c, mul(MID, 1.15), pow(1 - cl(vv), 4) * 0.6);
    c = mix(c, INK, ink);
    c = mix(c, CORE, cl(exp(-vv * 24) * 0.85));
    const alpha = (shape * veilAlpha + ink * shape * 0.4) * tip(u) * soft * sm(1, 0.82, v);
    return [alpha, c];
  };
}

function edge(u, col) {
  const [v, soft] = blade(u, col);
  if (v > 0.45) return [0, MID];
  const vv = max(0, v);
  const n = fbm(u * 9.5 + 31, vv * 24);
  const hot = exp(-vv * 30) * (0.9 + 0.3 * n);
  const line = sm(0.07, 0, vv) * sm(1, 0.9, u);
  const halo = exp(-vv * 9) * 0.35;
  const a = cl(hot + line + halo) * tip(u) * (v < 0 ? sm(-0.12, 0, v) : soft);
  return [a, mix(MID, CORE, cl(hot * 1.2 + line))];
}

function ink(u, col) {
  const [v, soft] = blade(u, col);
  if (v > 1) return [0, INK];
  const vv = max(0, v);
  const n = fbm(u * 8.2 + 11, vv * 14);
  const ribbon = sm(0.2, 0.44, n * (1 - abs(vv - 0.36) * 1.8));
  let c = mix(mul(INK, 0.65), mul(DEEP, 0.5), sm(0.52, 0.86, n) * 0.4);
  c = mix(c, mul(MID, 0.88), sm(0.07, 0, vv) * 0.6);
  return [cl(ribbon * 1.2 + sm(0.06, 0.01, vv) * 0.5) * tip(u) * soft * sm(1, 0.85, v), c];
}

tex('body0_h', 256, 512, body(1.1), 0, 0.5);
tex('body0_t', 256, 512, body(1.1), 0.5, 1);
tex('body1_h', 256, 512, body(6.4), 0, 0.5);
tex('body1_t', 256, 512, body(6.4), 0.5, 1);
tex('edge_h', 256, 512, edge, 0, 0.5);
tex('edge_t', 256, 512, edge, 0.5, 1);
tex('ink_h', 256, 512, ink, 0, 0.5);
tex('ink_t', 256, 512, ink, 0.5, 1);
// the small crescents: one picture each, body and edge together
for (const [name, seed] of [['flurry0', 3.7], ['flurry1', 9.2]]) {
  const b = body(seed);
  tex(name, 128, 512, (u, col) => {
    const [a1, c1] = b(u, col), [a2, c2] = edge(u, col);
    return [a1 + a2 * (1 - cl(a1)), mix(c1, c2, cl(a2))];
  });
}
tex('flurry_ink', 128, 512, ink);

// needle: thin streak pointed at both ends
tex('needle', 64, 512, (u, col) => {
  const along = pow(max(0, sin(PI * u)), 0.72), across = max(0, 1 - abs(col - 0.5) * 2);
  const n = fbm(u * 8, col * 6);
  const b = sm(0.1, 0.85, across * along * (0.72 + 0.45 * n));
  const core = pow(across, 2.4) * along;
  let c = mix(DEEP, MID, sm(0.15, 0.65, across));
  c = mix(c, mul(CORE, 1.1), cl(core * 1.5));
  return [b * 0.8 + core, c];
});

// gouge: dark cut in the ground with a hot seam
tex('gouge', 128, 512, (u, col) => {
  const along = pow(max(0, sin(PI * u)), 0.58);
  const wob = col - 0.5 + (fbm(u * 5, 2.3) - 0.47) * 0.3;
  const across = max(0, 1 - abs(wob) * 2.3);
  const n1 = fbm(u * 7.5, col * 4.2), n2 = fbm(u * 16, col * 9);
  const gouge = sm(0.12, 0.5, across * along * (0.62 + 0.78 * n1));
  const seam = pow(cl(across * along * (0.75 + 0.45 * n2)), 2.6);
  const hot = pow(cl(across * along), 6);
  let c = mix(mul(INK, 0.65), mul(DEEP, 0.92), sm(0.25, 0.75, n1));
  c = mix(c, mul(MID, 1.25), cl(seam * 1.2));
  c = mix(c, mul(CORE, 1.1), hot * 0.8);
  return [gouge * 0.96, c];
});

// fissure: jagged, starts near the top (the lord) and thins outward
tex('fissure', 128, 512, (u, col) => {
  const along = sm(0, 0.14, u) * sm(1, 0.25, u);
  const wob = col - 0.5 + (fbm(u * 9, 7.7) - 0.47) * 0.55 * sm(0, 0.2, u);
  const across = max(0, 1 - abs(wob) * 2.4);
  const n = fbm(u * 10, col * 7);
  const crack = sm(0.14, 0.62, across * along * (0.7 + 0.8 * n));
  const hot = pow(cl(across * along * 1.15), 3);
  let c = mix(DEEP, mul(MID, 1.2), crack);
  c = mix(c, mul(CORE, 1.2), hot);
  return [crack, c];
});

// pool: soft orange ground glow with a broken rim at 0.92 of the half width (= the hit radius)
tex('pool', 512, 512, (u, col) => {
  const x = col * 2 - 1, y = u * 2 - 1, r = hypot(x, y), ang = atan2(y, x);
  if (r >= 1) return [0, DEEP];
  const turb = fbm(ang * 3 + 20, r * 4.5);
  const pool = pow(1 - r, 1.6) * (0.75 + 0.35 * turb);
  const rn = fbm(ang * 9 + 40, 3.1);
  const rim = exp(-pow((r - 0.92) / 0.018, 2)) * sm(0.2, 0.55, rn) + exp(-pow((r - 0.9) / 0.07, 2)) * 0.22;
  const fill = sm(0.95, 0.8, r) * 0.1;
  let c = mix(DEEP, MID, cl(pow(1 - r, 1.2)));
  c = mix(c, CORE, pow(1 - r, 4) * 0.3);
  c = mix(c, mix(MID, CORE, 0.25), cl(rim));
  return [cl(pool * 0.8 + rim * 0.85 + fill) * sm(1, 0.96, r), c];
});

// ---- one sheet of everything over grey green (box filtered into cells)
{
  const CW = 180, CH = 520, COLS = 8, ROWS = Math.ceil(made.length / COLS), SW = CW * COLS, SH = CH * ROWS;
  const sheet = new Float32Array(SW * SH * 4);
  for (let i = 0; i < sheet.length; i += 4) { sheet[i] = 70; sheet[i + 1] = 100; sheet[i + 2] = 72; sheet[i + 3] = 255; }
  made.forEach((m, n) => {
    const k = min(1, (CW - 4) / m.W, (CH - 4) / m.H), w = round(m.W * k), h = round(m.H * k);
    const ox = (n % COLS) * CW + floor((CW - w) / 2), oy = floor(n / COLS) * CH + floor((CH - h) / 2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (floor(y / k) * m.W + floor(x / k)) * 4, o = ((oy + y) * SW + ox + x) * 4, al = m.px[i + 3] / 255;
      for (let q = 0; q < 3; q++) sheet[o + q] = sheet[o + q] * (1 - al) + m.px[i + q] * al;
    }
  });
  png('_sheet', SW, SH, sheet);
}
console.log(made.map((m) => m.name).join(' '));
