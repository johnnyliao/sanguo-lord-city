// Paints the lightning warlord helmet texture so its violet eye slits and trim lines glow.
// Usage: node tools/make-helmet-glow.mjs
// Input:  art-src/lightning/helmet/helmet_orig.png (1024 x 1024 RGBA, 8-bit).
// Output: art-src/lightning/helmet/helmet_glow.png (same size).
//         art-src/lightning/helmet/preview.png (original | processed, 1024 x 512).
// Dependency-free: PNG is decoded with node:zlib inflate (filters 0-4) and encoded with a hand-written CRC32.
import { deflateSync, inflateSync } from 'node:zlib';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = resolve(repoRoot, 'art-src/lightning/helmet');
const inPath = resolve(dir, 'helmet_orig.png');
const outPath = resolve(dir, 'helmet_glow.png');
const previewPath = resolve(dir, 'preview.png');

// Violet detail thresholds (hue in degrees, saturation and value in 0..1).
const VIOLET_HUE_LO = 265;
const VIOLET_HUE_HI = 310;
const VIOLET_SAT_MIN = 0.4;
const VIOLET_VAL_MIN = 0.35;

// Pink metal thresholds and desaturation strength.
const PINK_HUE_LO = 300;
const PINK_HUE_HI = 345;
const PINK_SAT_MIN = 0.15;
const PINK_DESAT = 0.4;

// Glow halo: non-violet pixels within HALO_R px of a violet pixel get blended toward HALO_COL.
const HALO_R = 2;
const HALO_MIX = 0.35;
const HALO_COL = [150, 70, 255];

// Brightness ramp for violet detail, keyed by original value (0..1).
const RAMP_V_LO = 0.2;
const RAMP_V_HI = 0.8;
const RAMP = [
  [120, 40, 230],
  [175, 95, 255],
  [235, 200, 255],
];

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// ---------- PNG decode (RGBA 8-bit only) ----------
function decodePng(buf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) if (buf[i] !== sig[i]) throw new Error('not a PNG');
  let pos = 8;
  let width = 0;
  let height = 0;
  const idats = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[9] !== 6 || data[12] !== 0) {
        throw new Error('only non-interlaced 8-bit RGBA PNG is supported');
      }
    } else if (type === 'IDAT') {
      idats.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idats));
  const bpp = 4;
  const stride = width * bpp;
  const out = new Uint8Array(width * height * bpp);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = new Uint8Array(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? row[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let pred;
      if (filter === 0) pred = 0;
      else if (filter === 1) pred = a;
      else if (filter === 2) pred = b;
      else if (filter === 3) pred = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else throw new Error(`unknown filter ${filter}`);
      row[x] = (src[x] + pred) & 0xff;
    }
    out.set(row, y * stride);
    prev = row;
  }
  return { width, height, px: out };
}

// ---------- colour helpers ----------
// RGB 0..255 -> [hue degrees 0..360, saturation 0..1, value 0..1].
function rgbToHsv(r, g, b) {
  const rf = r / 255;
  const gf = g / 255;
  const bf = b / 255;
  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rf) h = 60 * (((gf - bf) / d) % 6);
    else if (max === gf) h = 60 * ((bf - rf) / d + 2);
    else h = 60 * ((rf - gf) / d + 4);
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return [h, s, max];
}

function hsvToRgb(h, s, v) {
  const c = v * s;
  const hp = (h % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hp < 1) [r1, g1, b1] = [c, x, 0];
  else if (hp < 2) [r1, g1, b1] = [x, c, 0];
  else if (hp < 3) [r1, g1, b1] = [0, c, x];
  else if (hp < 4) [r1, g1, b1] = [0, x, c];
  else if (hp < 5) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  const m = v - c;
  return [(r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255];
}

function rampColour(v) {
  const t = clamp((v - RAMP_V_LO) / (RAMP_V_HI - RAMP_V_LO), 0, 1) * (RAMP.length - 1);
  const i = Math.min(Math.floor(t), RAMP.length - 2);
  return mix3(RAMP[i], RAMP[i + 1], t - i);
}

// ---------- process ----------
const { width: W, height: H, px } = decodePng(readFileSync(inPath));
const N = W * H;

const isViolet = new Uint8Array(N);
const isPink = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  const o = i * 4;
  const [h, s, v] = rgbToHsv(px[o], px[o + 1], px[o + 2]);
  if (h >= VIOLET_HUE_LO && h <= VIOLET_HUE_HI && s > VIOLET_SAT_MIN && v > VIOLET_VAL_MIN) {
    isViolet[i] = 1;
  } else if (h >= PINK_HUE_LO && h <= PINK_HUE_HI && s > PINK_SAT_MIN) {
    isPink[i] = 1;
  }
}

// Halo mask: non-violet pixels within HALO_R (disk) of a violet pixel.
const isHalo = new Uint8Array(N);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (isViolet[i]) continue;
    let near = false;
    for (let dy = -HALO_R; dy <= HALO_R && !near; dy++) {
      for (let dx = -HALO_R; dx <= HALO_R && !near; dx++) {
        if (dx * dx + dy * dy > HALO_R * HALO_R) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        if (isViolet[ny * W + nx]) near = true;
      }
    }
    if (near) isHalo[i] = 1;
  }
}

const out = new Uint8Array(px);
let nViolet = 0;
let nPink = 0;
let nHalo = 0;
for (let i = 0; i < N; i++) {
  const o = i * 4;
  if (px[o + 3] === 0) continue;
  const r0 = px[o];
  const g0 = px[o + 1];
  const b0 = px[o + 2];

  if (isViolet[i]) {
    nViolet++;
    const [, , v] = rgbToHsv(r0, g0, b0);
    const c = rampColour(v);
    out[o] = Math.round(c[0]);
    out[o + 1] = Math.round(c[1]);
    out[o + 2] = Math.round(c[2]);
    continue;
  }

  let r = r0;
  let g = g0;
  let b = b0;
  if (isPink[i]) {
    nPink++;
    const [h, s, v] = rgbToHsv(r0, g0, b0);
    const c = hsvToRgb(h, s * (1 - PINK_DESAT), v);
    r = c[0];
    g = c[1];
    b = c[2];
  }
  if (isHalo[i]) {
    nHalo++;
    const c = mix3([r, g, b], HALO_COL, HALO_MIX);
    r = c[0];
    g = c[1];
    b = c[2];
  }
  out[o] = Math.round(clamp(r, 0, 255));
  out[o + 1] = Math.round(clamp(g, 0, 255));
  out[o + 2] = Math.round(clamp(b, 0, 255));
}

// Downscale a 2x2 box for the preview.
function downscaledPreview(src) {
  const pw = W / 2;
  const ph = H / 2;
  const dst = new Uint8Array(pw * ph * 4);
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      for (let k = 0; k < 4; k++) {
        let sum = 0;
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            sum += src[((y * 2 + dy) * W + (x * 2 + dx)) * 4 + k];
          }
        }
        dst[(y * pw + x) * 4 + k] = Math.round(sum / 4);
      }
    }
  }
  return dst;
}

// Side by side: original | processed, each downscaled to 512 x 512.
const half = downscaledPreview(px);
const halfOut = downscaledPreview(out);
const PW = W;
const PH = H / 2;
const preview = new Uint8Array(PW * PH * 4);
const hw = W / 2;
for (let y = 0; y < PH; y++) {
  for (let x = 0; x < PW; x++) {
    const srcArr = x < hw ? half : halfOut;
    const sx = x < hw ? x : x - hw;
    const sw = W / 2;
    const oi = (y * PW + x) * 4;
    const si = (y * sw + sx) * 4;
    preview[oi] = srcArr[si];
    preview[oi + 1] = srcArr[si + 1];
    preview[oi + 2] = srcArr[si + 2];
    preview[oi + 3] = srcArr[si + 3];
  }
}

// ---------- PNG encode ----------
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

function encodePng(w, h, pixels) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const rowBytes = w * 4;
  const raw = Buffer.alloc((rowBytes + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (rowBytes + 1)] = 0;
    raw.set(pixels.subarray(y * rowBytes, (y + 1) * rowBytes), y * (rowBytes + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(dir, { recursive: true });
writeFileSync(outPath, encodePng(W, H, out));
writeFileSync(previewPath, encodePng(PW, PH, preview));

const pct = (n) => ((n / N) * 100).toFixed(2);
console.log(`violet ${nViolet} (${pct(nViolet)}%), pink-desat ${nPink} (${pct(nPink)}%), halo ${nHalo} (${pct(nHalo)}%)`);
console.log(`${outPath}`);
console.log(`${previewPath} ${PW}x${PH}`);
