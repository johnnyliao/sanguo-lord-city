// Draws the Black Tortoise gold cape texture as a PNG (dependency-free: node:zlib + hand-written CRC32).
// Usage: node tools/make-tortoise-cape-texture.mjs   ->  art-src/tortoise/cape.png (512 x 768 RGBA)
//   u = across the cape (matches the mesh pleats: xn = 2u-1), v = down (0 = collar, 1 = hem).
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const W = 512, H = 768;
const RED = process.argv.includes('--red'); // crimson cloth variant -> cape-red.png
const out = resolve(dirname(fileURLToPath(import.meta.url)), '..', RED ? 'art-src/tortoise/cape-red.png' : 'art-src/tortoise/cape.png');
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const r = rng(77);
const noise = new Float32Array(W * H); for (let i = 0; i < noise.length; i++) noise[i] = r();
const nz = (x, y) => noise[((y + H) % H) * W + ((x + W) % W)];

// Distance (px) to the nearest border of a pointy-top hex grid with circumradius S.
const S = 40;
function hexEdge(px, py) {
  const q = (Math.sqrt(3) / 3 * px - py / 3) / S, rr = (2 / 3 * py) / S;
  const x = q, z = rr, y = -x - z;
  let rx = Math.round(x), ry = Math.round(y), rz = Math.round(z);
  const dx = Math.abs(rx - x), dy = Math.abs(ry - y), dz = Math.abs(rz - z);
  if (dx > dy && dx > dz) rx = -ry - rz; else if (dy > dz) ry = -rx - rz; else rz = -rx - ry;
  const cx = S * Math.sqrt(3) * (rx + rz / 2), cy = S * 1.5 * rz;
  const lx = px - cx, ly = py - cy;
  const a = Math.abs(ly);
  const b = Math.abs(lx * Math.sqrt(3) / 2 + ly / 2);
  const c = Math.abs(lx * Math.sqrt(3) / 2 - ly / 2);
  return S * Math.sqrt(3) / 2 - Math.max(a, b, c);
}

const BAND = 17;
const gold = [196, 152, 54];
const px = Buffer.alloc(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const u = (x + 0.5) / W, v = (y + 0.5) / H;
  const xn = 2 * u - 1;
  // black cloth with woven grain
  const weave = 0.5 + 0.25 * Math.sin(x * Math.PI) * Math.sin(y * Math.PI * 0.5) + 0.25 * Math.sin((x + y) * 1.3);
  const base = 13 + 7 * weave + 5 * nz(x, y) + 3 * nz(x >> 2, y >> 2);
  let R = base, G = base, B = base + 3;
  // pleats (same phase as the mesh): z = amp * cos(3*pi*(xn+1)); slope drives light, valleys get occlusion
  const slope = -Math.sin(3 * Math.PI * (xn + 1)) * v;
  const valley = (1 - Math.cos(3 * Math.PI * (xn + 1))) * 0.5;
  const light = clamp(1 + 0.5 * slope - 0.45 * valley * v, 0.35, 1.9);
  // gold hexagon tortoise pattern, fading up from the hem
  const fade = smooth(0.38, 0.98, v);
  const e = hexEdge(x, y);
  const hexLine = (1 - smooth(1.2, 2.8, e)) * fade;
  const hexFill = (0.07 + 0.05 * nz(x >> 3, y >> 3)) * fade * smooth(2.8, 7, e);
  const k = hexLine * 0.75 + hexFill;
  R += (gold[0] - R) * k; G += (gold[1] - G) * k; B += (gold[2] - B) * k;
  if (RED) { // cloth keeps a compressed light range so lit folds stay ~[168,30,34]; gold keeps the full light
    const lc = 1 + 0.5 * (light - 1), cw = 0.85 + 0.3 * clamp((weave * 0.5 + nz(x, y) * 0.5), 0, 1);
    const cl = [112 * cw * lc, 14 * cw * lc, 20 * cw * lc];
    R = cl[0] * (1 - k) + gold[0] * k * light; G = cl[1] * (1 - k) + gold[1] * k * light; B = cl[2] * (1 - k) + gold[2] * k * light;
  } else { R *= light; G *= light; B *= light; }
  // embossed gold border on both sides, the collar and a wider hem band
  const dHem = (H - 1 - y) * BAND / 26;
  const lim = Math.min(x, W - 1 - x, y, dHem);
  if (lim < BAND) {
    const t = lim / BAND; // 0 outer edge .. 1 inner edge
    const profile = Math.sin(Math.PI * t);
    const tilt = (t < 0.5 ? 1 : -1) * 0.35 * profile;
    const grain = 0.92 + 0.16 * nz(x, y);
    const kk = (0.55 + 0.55 * profile + tilt) * grain * (0.9 + 0.2 * clamp(slope * 0.5 + 0.5, 0, 1));
    const inner = smooth(0.82, 0.98, t) * 0.6;
    R = R * inner + gold[0] * kk * (1 - inner);
    G = G * inner + gold[1] * kk * (1 - inner);
    B = B * inner + gold[2] * kk * (1 - inner);
    if (t > 0.92) { R *= 0.5; G *= 0.5; B *= 0.5; }
  }
  const i = (y * W + x) * 4;
  px[i] = clamp(R, 0, 255); px[i + 1] = clamp(G, 0, 255); px[i + 2] = clamp(B, 0, 255); px[i + 3] = 255;
}

const crcT = new Uint32Array(256);
for (let n = 0; n < 256; n++) { let c = n; for (let q = 0; q < 8; q++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const raw = Buffer.alloc((W * 4 + 1) * H);
for (let y = 0; y < H; y++) { raw[y * (W * 4 + 1)] = 0; px.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4); }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
console.log('wrote', out);
