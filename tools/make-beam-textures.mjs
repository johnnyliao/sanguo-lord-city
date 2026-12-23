// Textures of the fan ultimate, the charged beam (src/client/chargedBeamFx.ts). Usage: node tools/make-beam-textures.mjs [outDir] [neutral]
// `neutral`: same alpha and shapes, colour as luminance only, for tiers that tint the beam (default outDir art-src/beam-neutral).
// Ported from 00GameDevs "Charged Light Cannon" (MIT, docs/THIRD-PARTY.md): the gaussian core / sheath / halo of its arc shader
// and the noise fibres of its variant 2, baked on the CPU. A Beam runs rows along its length, so body and streak tile vertically.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const neutral = process.argv.includes('neutral');
const out = process.argv.slice(2).find((a) => a !== 'neutral') ?? (neutral ? 'art-src/beam-neutral' : 'art-src/beam');
mkdirSync(out, { recursive: true });
const { PI, sin, cos, exp, pow, max, floor, abs, round, hypot, atan2 } = Math;
const cl = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * cl(t));
const fract = (x) => x - floor(x);
const WHITE = [255, 255, 250], PALE = [255, 236, 176], GOLD = [247, 199, 108], DEEP = [214, 128, 26];
const hash = (x, y) => fract(sin(x * 127.1 + y * 311.7) * 43758.5453);
/** Value noise whose y repeats every `p` cells. */
function noise(x, y, p) {
  const ix = floor(x), iy = floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const y0 = ((iy % p) + p) % p, y1 = (y0 + 1) % p;
  const a = hash(ix, y0), b = hash(ix + 1, y0), c = hash(ix, y1), d = hash(ix + 1, y1);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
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
/** f(u, v) -> [alpha, rgb]; u down the image (0..1), v across (0..1). */
function tex(name, W, H, f) {
  const px = new Float32Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [a, c] = f((y + 0.5) / H, (x + 0.5) / W);
    const i = (y * W + x) * 4;
    // PALE and brighter become white, so GOLD is light grey and DEEP keeps its shading.
    const grey = neutral ? (c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114) * (255 / 235) : 0;
    for (let k = 0; k < 3; k++) px[i + k] = neutral ? grey : c[k];
    px[i + 3] = 255 * cl(a);
  }
  png(name, W, H, px);
}

const across = (v) => abs(v * 2 - 1);
tex('core', 128, 8, (u, v) => {
  const e = across(v);
  const core = exp(-e * e * 7), sheath = exp(-e * e * 2.5);
  return [(core + sheath * 0.6) * (1 - sm(0.8, 1, e)), mix(PALE, WHITE, core * 1.6)];
});
tex('body', 256, 512, (u, v) => {
  const e = across(v);
  const warp = noise(v * 4, u * 8, 8) - 0.5;
  const fibre = noise(v * 16 + warp * 3, u * 10, 10) * 0.65 + noise(v * 38 + warp * 5, u * 20, 20) * 0.35;
  const hot = sm(0.55, 0.82, fibre);
  const solid = 1 - sm(0.62 + warp * 0.3, 0.98, e);
  let c = mix(DEEP, GOLD, sm(0.25, 0.6, fibre));
  c = mix(c, PALE, hot);
  c = mix(c, WHITE, exp(-e * e * 9) * 0.8);
  return [solid * (0.62 + 0.38 * sm(0.3, 0.7, fibre)), c];
});
tex('streak', 256, 512, (u, v) => {
  const e = across(v);
  let a = 0;
  for (let i = 0; i < 6; i++) {
    const at = 0.14 + 0.72 * hash(i, 3) + 0.07 * sin(u * PI * 2 * (1 + (i % 3)) + i * 2.1);
    const d = abs(v - at);
    const dash = sm(0.3, 0.75, noise(i * 7.3, u * 6, 6));
    a += (exp(-d * d * 9000) + exp(-d * d * 900) * 0.4) * dash;
  }
  return [a * (1 - sm(0.75, 1, e)), mix(PALE, WHITE, a - 0.4)];
});
tex('glow', 128, 8, (u, v) => {
  const e = across(v);
  return [exp(-e * e * 3.6) * (1 - sm(0.7, 1, e)), mix(DEEP, GOLD, 1.2 - e)];
});
tex('flare', 256, 256, (u, v) => {
  const x = v * 2 - 1, y = u * 2 - 1, r = hypot(x, y), a = atan2(y, x);
  const core = exp(-r * r * 22), halo = exp(-r * r * 5) * 0.6;
  const rays = (pow(abs(cos(a * 2)), 60) + pow(abs(cos(a * 3 + 0.6)), 40) * 0.5) * exp(-r * 3.2) * 0.9;
  return [(core + halo + rays) * (1 - sm(0.8, 1, r)), mix(GOLD, WHITE, core * 1.5 + rays * 0.6)];
});
tex('ring', 256, 256, (u, v) => {
  const x = v * 2 - 1, y = u * 2 - 1, r = hypot(x, y), d = r - 0.76;
  const line = exp(-d * d * 1400), soft = d < 0 ? exp(-d * d * 40) * 0.45 : exp(-d * d * 300) * 0.4;
  return [(line + soft) * (1 - sm(0.9, 1, r)), mix(GOLD, WHITE, line)];
});
tex('mote', 64, 64, (u, v) => {
  const r = hypot(v * 2 - 1, u * 2 - 1);
  return [(exp(-r * r * 14) + exp(-r * r * 4) * 0.45) * (1 - sm(0.8, 1, r)), mix(GOLD, WHITE, exp(-r * r * 10))];
});
