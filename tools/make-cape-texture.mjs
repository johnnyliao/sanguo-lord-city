// Draws the Inferno warlord cape texture (for a Roblox Beam) as a PNG.
// Usage: node tools/make-cape-texture.mjs
// Output: art-src/inferno/cape_beam.png (512 x 256 RGBA).
//   X = cape length (x = 0 is the shoulder edge, x = 511 is the burnt hem).
//   Y = cape width (y = 0 one side, y = 255 the other side).
// Dependency-free: PNG is encoded with node:zlib and a hand-written CRC32.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const W = 512;
const H = 256;
const SEED = 20261130;

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outPath = resolve(repoRoot, 'art-src/inferno/cape_beam.png');

// mulberry32: small seeded PRNG so the output is identical on every run.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(SEED);

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// Smooth 1D value noise on a seeded lattice.
const LATTICE = Array.from({ length: 256 }, () => rand());
function valueNoise(t) {
  const i = Math.floor(t);
  const f = t - i;
  return lerp(LATTICE[i & 255], LATTICE[(i + 1) & 255], smooth(f));
}

// 3-octave fbm, normalised to 0..1.
function fbm(y) {
  const n = valueNoise(y / 40) * 0.5 + valueNoise(y / 20) * 0.25 + valueNoise(y / 10) * 0.125;
  return n / 0.875;
}

// Deeper notches in the burnt hem: each is a 20 px wide V that lifts the cut line by up to 70 px.
const notches = Array.from({ length: 4 }, () => ({
  y: rand() * H,
  depth: 25 + rand() * 45,
}));

const cutAt = new Float64Array(H);
for (let y = 0; y < H; y++) {
  let c = 430 + 35 * fbm(y);
  for (const n of notches) {
    const d = Math.abs(y - n.y);
    if (d < 10) c -= n.depth * (1 - d / 10);
  }
  cutAt[y] = c;
}

// Orange ember specks scattered inside the charred band.
const speckMask = new Uint8Array(W * H);
for (let i = 0; i < 40; i++) {
  const sy = Math.floor(rand() * H);
  const sx = Math.floor(cutAt[sy] - 12 - rand() * 20);
  for (let dx = 0; dx < 2; dx++) {
    const x = sx + dx;
    if (x >= 0 && x < W) speckMask[sy * W + x] = 1;
  }
}

const CLOTH_A = [110, 16, 14];
const CLOTH_B = [70, 10, 10];
const GOLD = [225, 165, 60];
const DARK_GOLD = [150, 95, 30];
const COLLAR_LINE = [70, 40, 15];
const BORDER_GOLD = [200, 145, 50];
const CHAR = [25, 10, 8];
const EMBER_IN = [255, 130, 35];
const EMBER_OUT = [255, 200, 90];
const SPECK = [255, 140, 40];

const px = new Uint8Array(W * H * 4);
for (let y = 0; y < H; y++) {
  const c = cutAt[y];
  for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4;
    const grain = (rand() * 2 - 1) * 4;

    // Past the cut line: fully transparent.
    if (x > c) {
      px[o + 3] = 0;
      continue;
    }

    // Base cloth with fold shading and grain.
    const u = clamp(x / 460, 0, 1);
    const base = mix3(CLOTH_A, CLOTH_B, u);
    const shade = 0.85 + 0.15 * (0.5 + 0.5 * Math.sin((y / 256) * 2 * Math.PI * 3.5 + x * 0.004));
    let col = [0, 1, 2].map((k) => clamp(base[k] * shade + grain, 0, 255));

    // Gold collar band at the shoulder: diamond meander with a dark line at x = 24..25.
    if (x < 26) {
      if (x === 24 || x === 25) {
        col = COLLAR_LINE;
      } else {
        const py = ((y + 16) % 32) - 16;
        const dx = Math.abs(x - 12) / 12;
        const dy = Math.abs(py) / 16;
        col = dx + dy < 0.5 ? DARK_GOLD : GOLD;
      }
    }

    // Gold embroidered border along both long edges (not over the ember rim).
    if ((y < 6 || y > 249) && x <= c - 6) {
      col = BORDER_GOLD;
    }

    // Burnt hem: ember rim at the cut, then a charred gradient inward.
    if (x > c - 6) {
      const t = clamp((x - (c - 6)) / 6, 0, 1);
      col = mix3(EMBER_IN, EMBER_OUT, t);
    } else if (x > c - 40) {
      const t = smooth(clamp((x - (c - 40)) / 34, 0, 1));
      col = mix3(col, CHAR, t);
      if (speckMask[y * W + x]) col = SPECK;
    }

    px[o] = Math.round(col[0]);
    px[o + 1] = Math.round(col[1]);
    px[o + 2] = Math.round(col[2]);
    px[o + 3] = 255;
  }
}

// PNG encoding.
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
