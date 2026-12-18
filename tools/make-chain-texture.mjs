// Draws the steel chain texture (for the Roblox Beams of the escorted general's chain) as a PNG.
// Usage: node tools/make-chain-texture.mjs
// Output: art-src/chain/chain_link.png (256 x 64 RGBA, transparent background).
//   Two full links side by side: a face-on oval ring (left) and an edge-on flat ring (right).
//   Upload this PNG as a Decal/Image and put its rbxassetid into CHAIN_TEXTURE (stealService.ts).
// Dependency-free: PNG is encoded with node:zlib and a hand-written CRC32. The output is deterministic.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const W = 256;
const H = 64;

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outPath = resolve(repoRoot, 'art-src/chain/chain_link.png');

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const norm3 = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
};

// Steel palette: mid steel grey, deep steel outline, pale highlight (the old one washed out on the grass).
const STEEL = [138, 144, 153];
const OUTLINE = [43, 47, 54];
const SHINE = [230, 233, 238];

// Light from the upper left, in front of the picture.
const LIGHT = norm3([-0.55, -0.65, 0.6]);
const VIEW = [0, 0, 1];
const HALF = norm3([LIGHT[0] + VIEW[0], LIGHT[1] + VIEW[1], LIGHT[2] + VIEW[2]]);

/**
 * Shades one point of a tube. n2 is the outward unit direction in the picture plane, s is how far across the tube the point
 * is (0 at the centre line, 1 at the silhouette edge). Returns [r, g, b, edgeDarkness] with edgeDarkness 0..1.
 */
function shadeTube(n2x, n2y, s) {
  const sc = clamp(s, 0, 1);
  const N = [n2x * sc, n2y * sc, Math.sqrt(Math.max(0, 1 - sc * sc))];
  const diff = Math.max(0, N[0] * LIGHT[0] + N[1] * LIGHT[1] + N[2] * LIGHT[2]);
  const spec = Math.pow(Math.max(0, N[0] * HALF[0] + N[1] * HALF[1] + N[2] * HALF[2]), 26);
  // Darker toward the rim (the bevel turns away from the light), with a faint warm-cool split for the metal look.
  const rim = clamp((sc - 0.55) / 0.45, 0, 1);
  const lum = 0.34 + 0.8 * diff;
  const cool = [0, 1, 2].map((k) => STEEL[k] * lum * (1 - 0.35 * rim));
  const shine = spec * 0.85;
  return [
    clamp(cool[0] + SHINE[0] * shine, 0, 255),
    clamp(cool[1] + SHINE[1] * shine, 0, 255),
    clamp(cool[2] + SHINE[2] * shine, 0, 255),
    rim,
  ];
}

function blendOutline(col, t) {
  return [0, 1, 2].map((k) => col[k] * (1 - t) + OUTLINE[k] * t);
}

const px = new Uint8Array(W * H * 4);

// Face-on oval link centred at (64, 32): mid curve rx 50 / ry 24, tube half thickness 6.
const FX = 64;
const FY = 32;
const FRX = 50;
const FRY = 24;
const FTH = 6;

// Edge-on link centred at (192, 32): a vertical stadium, tube radius 7, straight part from y 14.5 to 49.5.
const EX = 192;
const ERAD = 7;
const EY0 = 14.5;
const EY1 = 49.5;

for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4;
    const cx = x + 0.5;
    const cy = y + 0.5;

    // Face-on ring: signed distance to the mid ellipse, approximated as f / |grad f|.
    const dx = cx - FX;
    const dy = cy - FY;
    const f = (dx / FRX) ** 2 + (dy / FRY) ** 2 - 1;
    const gx = dx / (FRX * FRX);
    const gy = dy / (FRY * FRY);
    const gl = Math.hypot(gx, gy) || 1e-6;
    const dist = f / (2 * gl);
    const absD = Math.abs(dist);
    const aFace = clamp(FTH + 0.5 - absD, 0, 1);

    // Edge-on link: distance to the vertical stadium.
    const qy = clamp(cy, EY0, EY1);
    const ex = cx - EX;
    const ey = cy - qy;
    const eDist = Math.hypot(ex, ey);
    const aEdge = clamp(ERAD + 0.5 - eDist, 0, 1);

    let rgba = null;
    let alpha = 0;
    if (aFace > 0 && aFace >= aEdge) {
      const s = absD / FTH;
      const sign = dist < 0 ? -1 : 1;
      const ux = gl > 0 ? gx / gl : 0;
      const uy = gl > 0 ? gy / gl : 0;
      const sh = shadeTube(ux * sign, uy * sign, s);
      const col = sh[3] > 0.6 ? blendOutline(sh, clamp((sh[3] - 0.6) / 0.4, 0, 1)) : sh;
      rgba = col;
      alpha = aFace;
    } else if (aEdge > 0) {
      const s = eDist / ERAD;
      const ux = eDist > 1e-6 ? ex / eDist : 0;
      const uy = eDist > 1e-6 ? ey / eDist : 0;
      const sh = shadeTube(ux, uy, s);
      const col = sh[3] > 0.6 ? blendOutline(sh, clamp((sh[3] - 0.6) / 0.4, 0, 1)) : sh;
      rgba = col;
      alpha = aEdge;
    }

    if (rgba === null || alpha <= 0) {
      px[o] = 0;
      px[o + 1] = 0;
      px[o + 2] = 0;
      px[o + 3] = 0;
      continue;
    }
    px[o] = Math.round(rgba[0]);
    px[o + 1] = Math.round(rgba[1]);
    px[o + 2] = Math.round(rgba[2]);
    // Solid links: no semi-transparent pixels (a hard edge), so the steel is never faded by the alpha.
    px[o + 3] = alpha >= 0.5 ? 255 : 0;
  }
}

// PNG encoding (same layout as make-cape-texture.mjs).
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // colour type: RGBA
ihdr[10] = 0; // compression
ihdr[11] = 0; // filter method
ihdr[12] = 0; // interlace

const rowBytes = W * 4;
const raw = Buffer.alloc((rowBytes + 1) * H);
for (let y = 0; y < H; y++) {
  raw[y * (rowBytes + 1)] = 0; // filter type 0 (none)
  raw.set(px.subarray(y * rowBytes, (y + 1) * rowBytes), y * (rowBytes + 1) + 1);
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, png);
console.log(`${outPath} ${W}x${H} ${png.length} bytes`);
