// Textures of the spear ultimate (src/client/thunderLancesFx.ts). Usage: node tools/make-lance-textures.mjs [outDir] [neutral]
// `neutral` writes grey-to-white copies (same alpha) into art-src/lance-neutral, for the tiers that tint their own colour.
// Ported from the shaders of 00GameDevs "Ultimate Thunder Lance Array" (MIT, docs/THIRD-PARTY.md): the ground seal, pillar
// bolt network, dark veins, helix blade and blast ring, baked on the CPU. A Beam runs rows along its length.
import { deflateSync, inflateSync } from 'node:zlib';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const neutral = process.argv.includes('neutral');
const out = process.argv.slice(2).find((a) => a !== 'neutral') ?? (neutral ? 'art-src/lance-neutral' : 'art-src/lance');
mkdirSync(out, { recursive: true });
const { PI, sin, cos, exp, pow, max, min, floor, abs, round, hypot, atan2, sqrt } = Math;
const cl = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * cl(t));
const fract = (x) => x - floor(x);
const CORE = [255, 248, 226], MID = [255, 184, 41], OUTER = [29, 78, 216], SKY = [70, 140, 255];
const hash = (x, y) => fract(sin(x * 127.1 + y * 311.7) * 43758.5453);
/** Value noise whose y repeats every `p` cells. */
function noise(x, y, p = 1e6) {
  const ix = floor(x), iy = floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const y0 = ((iy % p) + p) % p, y1 = (y0 + 1) % p;
  const a = hash(ix, y0), b = hash(ix + 1, y0), c = hash(ix, y1), d = hash(ix + 1, y1);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}
const fbm = (x, y, p) => 0.57 * noise(x, y, p) + 0.285 * noise(x * 2 + 17, y * 2 + 31, p * 2) + 0.145 * noise(x * 4 + 5, y * 4 + 9, p * 4);
// ---- PNG (RGBA)
const crcT = new Uint32Array(256); for (let k = 0; k < 256; k++) { let c = k; for (let q = 0; q < 8; q++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[k] = c >>> 0; }
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
/** f(u, v) -> [alpha, rgb]; u down the image (0..1), v across (0..1). */
function tex(name, W, H, f) {
  const raw = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [a, c] = f((y + 0.5) / H, (x + 0.5) / W);
    const i = y * (W * 4 + 1) + 1 + x * 4;
    for (let k = 0; k < 3; k++) raw[i + k] = round(cl(c[k], 0, 255));
    raw[i + 3] = round(255 * cl(a));
  }
  save(name, W, H, raw);
}
/** Colour to luminance; the brightest of the body (98th percentile by alpha) becomes white, shades are lifted. */
function grey(raw, W, H) {
  const hist = new Float64Array(256);
  const luma = (i) => 0.299 * raw[i] + 0.587 * raw[i + 1] + 0.114 * raw[i + 2];
  let total = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * (W * 4 + 1) + 1 + x * 4; hist[round(luma(i))] += raw[i + 3]; total += raw[i + 3]; }
  let top = 255, above = 0;
  while (top > 1 && (above += hist[top]) < total * 0.02) top--;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * (W * 4 + 1) + 1 + x * 4; raw.fill(round(255 * pow(cl(luma(i) / top), 0.6)), i, i + 3); }
}
function save(name, W, H, raw) {
  if (neutral && name === 'kink') return; // white already
  if (neutral) grey(raw, W, H);
  const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(H, 4); h[8] = 8; h[9] = 6;
  raw[raw.length - 1] = name === "blade" ? 9 : 2; // The first upload of this set never loaded in Beams; Roblox gives an identical image its old id again.
  writeFileSync(`${out}/${name}.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}
const ramp = (v, lo, hi, hlo, hhi) => mix(mix(OUTER, MID, sm(lo, hi, v)), CORE, sm(hlo, hhi, v));

// ---- ground seal (GROUND_FRAG, uChargeRing = 1); p = (dx, dz) / 14
// The shader's strokes are widened 1.5x so they stay crisp but readable at game distance.
const stroke = (d, w) => 1 - sm(w * 0.6, w * 1.5, d);
const seg = (p, a, b) => { const px = p[0] - a[0], py = p[1] - a[1], bx = b[0] - a[0], by = b[1] - a[1]; const h = cl((px * bx + py * by) / (bx * bx + by * by)); return hypot(px - bx * h, py - by * h); };
const rot = (a, p) => [cos(a) * p[0] - sin(a) * p[1], sin(a) * p[0] + cos(a) * p[1]];
function sigil(x, y) {
  const r = hypot(x, y), ang = atan2(y, x);
  const pa = rot(-0.08815, [x, y]); // GLSL mat2 is column major: rot2(a) turns by -a
  const aa = [abs(pa[0]), abs(pa[1])], q4 = [max(...aa), min(...aa)];
  const pd = rot(-0.78539816, pa), ad = [abs(pd[0]), abs(pd[1])], dq = [max(...ad), min(...ad)];
  let s = stroke(abs(r - 0.775), 0.0028) * 0.65 + stroke(abs(r - 0.742), 0.0062) * 1.15 + stroke(abs(r - 0.708), 0.0036) * 0.88
    + stroke(abs(r - 0.648), 0.0046) * 0.98 + stroke(abs(r - 0.527), 0.0034) * 0.72;
  if (r >= 0.654 && r <= 0.704) s += sm(0.962, 0.988, cos(ang * 16)) * 0.95;
  if (r >= 0.676 && r <= 0.702) s += sm(0.968, 0.992, cos(ang * 64)) * 0.62;
  s += stroke(abs(r - 0.678), 0.0038) * sm(0.32, 0.4, cos(ang * 8)) * 0.78;
  const manh = aa[0] + aa[1];
  s += stroke(abs(manh - 0.527), 0.0056) * 1.12 + stroke(abs(manh - 0.486), 0.0032) * 0.82 + stroke(abs(dq[0] - 0.456), 0.0042) * 0.86;
  const node = abs(dq[0] - 0.456) + abs(dq[1]);
  s += stroke(abs(node - 0.036), 0.004) * 0.95 + (1 - sm(0.01, 0.016, node)) * 1.05;
  s += stroke(seg(q4, [0.225, 0], [0.392, 0]), 0.0048) * 1.05 + stroke(seg(q4, [0.242, 0.02], [0.382, 0.02]), 0.003) * 0.85
    + stroke(seg(q4, [0.28, 0.036], [0.315, 0]), 0.0036) * 0.92 + stroke(seg(q4, [0.33, 0.036], [0.365, 0]), 0.0036) * 0.92
    + stroke(seg(q4, [0.742, 0], [0.875, 0]), 0.0052) * 1.08 + stroke(seg(q4, [0.742, 0.044], [0.815, 0]), 0.0036) * 0.88
    + stroke(seg(dq, [0.742, 0], [0.825, 0]), 0.0038) * 0.78;
  s += stroke(abs(r - 0.232), 0.0054) * 1.1 + stroke(abs(r - 0.204), 0.0032) * 0.84 + stroke(abs(r - 0.122), 0.0042) * 0.95
    + stroke(abs(r - 0.164), 0.0048) * sm(0.25, 0.34, cos(ang * 12)) * 0.88
    + stroke(seg(q4, [0.055, 0], [0.198, 0]), 0.0042) * 0.95 + stroke(abs(manh - 0.145), 0.0034) * 0.85;
  for (const sc of [[-0.0464, 0.525], [0.0464, -0.525], [-0.525, -0.0464], [0.525, 0.0464]]) {
    const dx = x - sc[0], dy = y - sc[1], sr = hypot(dx, dy);
    if (sr >= 0.175) continue;
    const sang = atan2(dy, dx);
    return (1 - sm(0.036, 0.046, sr)) * 1.7 + stroke(abs(sr - 0.112), 0.0075) * 0.95 + stroke(abs(sr - 0.15), 0.01) * 1.05
      + stroke(abs(sr - 0.131), 0.009) * sm(0.8, 0.9, cos(sang * 4)) * 0.9;
  }
  return s;
}
tex('seal', 1024, 1024, (u, v) => {
  const x = v * 2 - 1, y = u * 2 - 1, r = hypot(x, y);
  if (r > 1) return [0, OUTER];
  // 2x2 supersampling keeps the hairlines unbroken.
  let t = 0;
  for (const a of [-0.25, 0.25]) for (const b of [-0.25, 0.25]) t += sigil(x + a / 512, y + b / 512) / 4;
  const glow = exp(-pow((r - 0.742) * 26, 2)) * 0.22 + exp(-pow((r - 0.232) * 26, 2)) * 0.18 + sm(1, 0.2, r) * 0.07;
  const col = t > 0.12 ? ramp(t, 0.1, 0.42, 1.2, 1.6) : OUTER;
  return [cl(max(t * 1.05, glow)) * sm(1, 0.86, r), col];
});
// ---- radial ground cracks
tex('cracks', 512, 512, (u, v) => {
  const x = v * 2 - 1, y = u * 2 - 1, r = hypot(x, y), a = atan2(y, x);
  const warp = fbm(x * 7 + 1.3, y * 7 + 2.7, 1e5) * 0.36;
  // Angular distance to the spoke, in image units, so the crack keeps its width.
  const spoke = (n, off) => abs(sin((a + off) * n)) / n * r;
  const A = (1 - sm(0.004, 0.011, spoke(9, warp * 1.3))) * sm(0.96, 0.1, r);
  const B = (1 - sm(0.002, 0.007, spoke(19, -warp * 1.8 + 0.06))) * sm(0.78, 0.08, r);
  const glow = (1 - sm(0.006, 0.05, spoke(9, warp * 1.3))) * sm(0.8, 0.1, r);
  const t = A + B * 0.75;
  return [cl(t + glow * 0.3) * sm(0.04, 0.12, r) * sm(1, 0.82, r), t > 0.2 ? mix(MID, CORE, sm(0.7, 1.1, t)) : OUTER];
});
// ---- pillar body: the bolt network of PILLAR_CORE_FRAG on a cylinder seen face on, tiling along its length. Gold
// only: the white of a pillar is the thin kinked bolts.
const veins = (u, v, sx, seed) => {
  const warpA = (fbm(v * 6 + seed, u * 9, 9) - 0.5) * 2.4;
  const warpB = (fbm(v * 13 - seed, u * 18, 18) - 0.5) * 1.9;
  const vein = (z, k) => pow(cl(1 - abs(sin(z * PI))), k);
  return vein(v * 5 * sx + u * 2 + warpA, 8) * 1.15 + vein(v * 11 * sx - u * 3 + warpB, 10) * 0.9
    + vein(v * 19 * sx + warpA * 1.3 - warpB, 12) * 0.55;
};
tex('netA', 256, 1024, (u, v) => {
  const e = abs(v * 2 - 1), ndv = sqrt(max(0, 1 - e * e));
  const i = pow(ndv, 2) * 0.34 + veins(u, v, 1, 3.1) * (0.35 + 0.6 * ndv);
  return [cl(i * 1.1 + 0.55 * sqrt(ndv)) * sm(1, 0.72, e), mix([222, 130, 14], MID, sm(0.3, 0.75, i))];
});
// ---- pillar edge: two ragged blue flanks, hollow in the middle
tex('netB', 256, 1024, (u, v) => {
  const e = abs(v * 2 - 1);
  const wob = (fbm(v * 3 + 8.7, u * 14, 14) - 0.5) * 0.45;
  const bolts = veins(u, v, 0.7, 8.7);
  const band = exp(-pow((e + wob - 0.66) / 0.17, 2));
  return [cl(band * 0.95 + bolts * 0.5 * sm(0.3, 0.7, e)) * sm(1, 0.88, e), mix(OUTER, SKY, sm(0.7, 1.2, bolts) * 0.7)];
});
// ---- stroke of one segment of a kinked bolt, white so that each beam tints it
tex('kink', 64, 32, (u, v) => {
  const e = abs(v * 2 - 1);
  return [max(1 - sm(0.28, 0.4, e), 0.5 * exp(-pow(e / 0.55, 2))) * sm(1, 0.8, e), [255, 255, 255]];
});
// ---- dark contrast veins (PILLAR_DARK_FRAG), drawn without additive light
tex('dark', 256, 1024, (u, v) => {
  const e = abs(v * 2 - 1);
  const n1 = fbm(v * 5 + noise(v * 3, u * 8, 8) * 2, u * 12, 12);
  const n2 = fbm(v * 11 + 4, u * 20, 20);
  const field = n1 * 0.62 + n2 * 0.48;
  const band = sm(0.56, 0.68, field), hot = sm(0.49, 0.57, field) * (1 - band);
  return [(band * 0.9 + hot * 0.6) * sm(1, 0.55, e), mix(mix([24, 44, 130], [8, 6, 24], sm(0.15, 0.55, band)), SKY, hot)];
});
// ---- jagged bolts: midpoint displacement with forks; ends stay on the centre line
function bolt(name, seed) {
  let n = 0;
  const rnd = () => hash(seed, ++n * 1.37) - 0.5;
  const split = (a, b, amp, levels) => {
    if (levels === 0) return [a, b];
    const m = [(a[0] + b[0]) / 2 + rnd() * amp, (a[1] + b[1]) / 2 + rnd() * amp * 0.5];
    return [...split(a, m, amp * 0.56, levels - 1).slice(0, -1), ...split(m, b, amp * 0.56, levels - 1)];
  };
  const W = 256, H = 1024;
  const lines = [];
  const main = split([128, 6], [128, 1018], 170, 7).map((p) => [cl(p[0], 40, 216), p[1]]);
  lines.push([main, 1]);
  for (let i = 0; i < 5; i++) {
    const from = main[floor((0.1 + 0.16 * i + (rnd() + 0.5) * 0.08) * (main.length - 1))];
    const side = i % 2 === 0 ? 1 : -1;
    const to = [cl(from[0] + side * (45 + (rnd() + 0.5) * 55), 24, 232), min(1000, from[1] + 70 + (rnd() + 0.5) * 120)];
    lines.push([split(from, to, 44, 4), 0.55]);
  }
  const field = new Float32Array(W * H).fill(1e9), weight = new Float32Array(W * H);
  for (const [pts, w] of lines) for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const fork = w < 1 ? 1 - 0.6 * (i / pts.length) : 1;
    for (let y = max(0, floor(min(a[1], b[1]) - 30)); y < min(H, max(a[1], b[1]) + 30); y++)
      for (let x = max(0, floor(min(a[0], b[0]) - 30)); x < min(W, max(a[0], b[0]) + 30); x++) {
        const d = seg([x, y], a, b) / (w * fork);
        if (d < field[y * W + x]) { field[y * W + x] = d; weight[y * W + x] = w; }
      }
  }
  tex(name, W, H, (u, v) => {
    const x = floor(v * W), y = floor(u * H), d = field[y * W + x];
    const core = exp(-pow(d / 3.6, 2)), aura = exp(-pow(d / 13, 2)), halo = exp(-pow(d / 24, 2));
    const col = mix(mix(SKY, MID, sm(0.45, 0.85, aura)), CORE, sm(0.25, 0.75, core));
    return [(core + aura * 0.55 + halo * 0.25) * min(1, 0.45 + weight[y * W + x]) * sm(1, 0.82, abs(v * 2 - 1)) * sm(0, 0.02, u) * sm(1, 0.98, u), col];
  });
}
bolt('boltA', 11);
bolt('boltB', 29);
bolt('boltC', 53);
// ---- helix blade (HELIX_BLADE_FRAG): hot leading edge at the left, ragged tail
tex('blade', 128, 512, (u, v) => {
  const n1 = fbm(v * 3.5, u * 14, 14);
  const zig = fbm(v * 5 + 1.7, u * 22, 22);
  const crack = pow(cl(1 - abs(sin((v * 3 + zig * 2.2) * PI))), 6);
  const edge = sm(0, 0.1, v) * sm(1, 0.24 + n1 * 0.58, v);
  const val = (edge * 0.48 + crack * 1.05) * sm(1, 0.08, v) * sm(-0.1, 0.16, n1 * 0.82 + crack * 0.45 - 0.2);
  const hot = exp(-pow((v - 0.12) * 9, 2)) + crack * 0.75;
  return [val + hot * 0.3 * sm(0, 0.06, v), mix(mix(OUTER, MID, sm(0.14, 0.52, val + hot * 0.3)), CORE, sm(0.52, 0.92, hot * 0.92 + val * 0.32))];
});
// ---- blast ring (BLAST_RING_FRAG)
tex('ring', 512, 512, (u, v) => {
  const x = v * 2 - 1, y = u * 2 - 1, r = hypot(x, y), a = atan2(y, x);
  if (r > 1 || r < 0.32) return [0, OUTER];
  const band = (d, w) => 1 - sm(w * 0.55, w * 1.6, d);
  const swirl = fbm(a * 4 + 20, r * 10, 1e5);
  let val = band(abs(r - 0.9), 0.011) * (0.55 + 0.45 * sm(-0.15, 0.08, sin(a * 2))) + band(abs(r - 0.855), 0.006) * 0.85
    + band(abs(r - 0.73), 0.01) * (0.5 + 0.5 * sm(-0.12, 0.1, sin(a * 3))) * 0.95 + band(abs(r - 0.57), 0.008) * (0.65 + 0.35 * swirl) * 0.8;
  if (r >= 0.75 && r <= 0.84) val += sm(0.92, 0.97, cos(a * 30)) * 0.85;
  if (r >= 0.68 && r <= 0.78) val += sm(0.96, 0.99, cos(a * 5)) * 0.95;
  val += exp(-pow((r - 0.89) * 18, 2)) * 0.35 + exp(-pow((r - 0.73) * 22, 2)) * 0.2;
  return [val * sm(1, 0.95, r), ramp(val, 0.14, 0.52, 0.72, 1.1)];
});
// ---- soft blue column glow and storm cloud
tex('halo', 128, 8, (u, v) => {
  const e = abs(v * 2 - 1);
  return [exp(-e * e * 3.4) * (1 - sm(0.7, 1, e)), mix(OUTER, SKY, 1 - e * 1.6)];
});
// Thin blue-grey cloud, its underside lit gold.
tex('cloud', 256, 256, (u, v) => {
  const x = v * 2 - 1, y = u * 2 - 1, r = hypot(x, y * 1.35);
  const n = fbm(v * 6, u * 6, 1e5);
  const a = sm(1, 0.05, r + (0.5 - n) * 0.8) * sm(1, 0.6, hypot(x, y));
  return [a * 0.85, mix(mix([78, 96, 150], [128, 146, 190], sm(0.45, 0.75, n)), MID, sm(0.48, 0.7, u + (n - 0.5) * 0.3))];
});
// ---- the mote, flare and streak of make-beam-textures.mjs are warm: grey copies of them.
/** Rows of an 8 bit RGBA PNG, each behind a zero filter byte. */
function load(path) {
  const file = readFileSync(path), data = [];
  let W = 0, H = 0;
  for (let at = 8; at < file.length;) {
    const n = file.readUInt32BE(at), type = file.toString('latin1', at + 4, at + 8), body = file.subarray(at + 8, at + 8 + n);
    if (type === 'IHDR') { W = body.readUInt32BE(0); H = body.readUInt32BE(4); if (body[8] !== 8 || body[9] !== 6) throw new Error(`${path}: not RGBA8`); }
    if (type === 'IDAT') data.push(body);
    at += n + 12;
  }
  const raw = inflateSync(Buffer.concat(data)), row = W * 4 + 1;
  for (let y = 0; y < H; y++) {
    const filter = raw[y * row];
    for (let x = 1; x < row; x++) {
      const i = y * row + x, a = x > 4 ? raw[i - 4] : 0, b = y > 0 ? raw[i - row] : 0, c = x > 4 && y > 0 ? raw[i - row - 4] : 0;
      const p = a + b - c, pa = abs(p - a), pb = abs(p - b), pc = abs(p - c);
      const add = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
      raw[i] = (raw[i] + add) & 255;
    }
    raw[y * row] = 0;
  }
  return [W, H, raw];
}
if (neutral) for (const name of ['streak', 'flare', 'mote']) save(name, ...load(`art-src/beam/${name}.png`));
