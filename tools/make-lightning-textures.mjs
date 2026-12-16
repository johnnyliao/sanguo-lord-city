// Procedurally draws electric lightning textures (Roblox ParticleEmitter flipbooks, Beam strips,
// ground cracks, glow dot) as PNG files, plus a preview composite.
// Usage: node tools/make-lightning-textures.mjs
// Output: art-src/lightning/{bolt_flip,arc_flip,beam_strip,beam_strip2,beam_strip3,ground_crack,glow_dot,preview}.png
// Colour lives in RGB (never black), shape lives in alpha, so LightEmission 1 works on any background.
// Dependency-free: PNG is encoded with node:zlib and a hand-written CRC32.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SEED = 20261130;

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(repoRoot, 'art-src/lightning');

const CORE_C = [245, 248, 255];
const MID_C = [170, 210, 255];
const OUTER_C = [150, 80, 255];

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

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// Midpoint displacement between a and b. Returns points from a (inclusive) up to b (exclusive).
// Each level halves the step, scaled by 2^-rough (roughness ~ Hurst exponent).
function fractal(rng, ax, ay, bx, by, depth, amp, rough) {
  if (depth === 0) return [[ax, ay]];
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  const off = (rng() * 2 - 1) * amp;
  const px = mx - (dy / len) * off;
  const py = my + (dx / len) * off;
  const next = amp * Math.pow(2, -rough);
  return fractal(rng, ax, ay, px, py, depth - 1, next, rough).concat(
    fractal(rng, px, py, bx, by, depth - 1, next, rough),
  );
}

// Jagged polyline from a to b, both endpoints included.
function polyline(rng, ax, ay, bx, by, depth, amp, rough) {
  const pts = fractal(rng, ax, ay, bx, by, depth, amp, rough);
  pts.push([bx, by]);
  return pts;
}

// Canvas holds three float layers in 0..1: thin hot core, mid glow, wide haze.
function makeCanvas(w, h) {
  return {
    w,
    h,
    core: new Float32Array(w * h),
    glow: new Float32Array(w * h),
    haze: new Float32Array(w * h),
  };
}

// Anti-aliased distance brush along each segment. Takes the max per pixel per layer (no overdraw blowout).
// o: coreR (half width of solid core), glowS (gaussian sigma), glowG (glow gain),
//    hazeS / hazeG (optional wide faint haze).
function stroke(cv, pts, o) {
  const { w, h, core, glow, haze } = cv;
  const hs = o.hazeS ?? 0;
  const hg = o.hazeG ?? 0;
  const rad = Math.max(o.coreR + 1.5, 2.6 * o.glowS, 2.6 * hs);
  for (let s = 0; s + 1 < pts.length; s++) {
    const [ax, ay] = pts[s];
    const [bx, by] = pts[s + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy || 1e-9;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - rad));
    const x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + rad));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - rad));
    const y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + rad));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const t = clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1);
        const qx = ax + t * dx - x;
        const qy = ay + t * dy - y;
        const d2 = qx * qx + qy * qy;
        const d = Math.sqrt(d2);
        const i = y * w + x;
        const c = clamp(o.coreR + 0.5 - d, 0, 1);
        if (c > core[i]) core[i] = c;
        const g = o.glowG * Math.exp(-d2 / (o.glowS * o.glowS));
        if (g > glow[i]) glow[i] = g;
        if (hs > 0) {
          const hv = hg * Math.exp(-d2 / (hs * hs));
          if (hv > haze[i]) haze[i] = hv;
        }
      }
    }
  }
}

// Layers -> RGBA. Violet outer glow, cyan-white mid, near-white core; alpha = shape.
// mask(x, y) optionally returns 0..1 to fade edges.
function finish(cv, mask) {
  const { w, h, core, glow, haze } = cv;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const c = core[i];
      const g = glow[i];
      const hz = haze[i];
      const m = mask ? mask(x, y) : 1;
      const a = clamp(Math.max(c, 0.9 * g, 0.45 * hz), 0, 1) * m;
      let col = mix3(OUTER_C, MID_C, clamp(g * 1.3, 0, 1));
      col = mix3(col, CORE_C, clamp(c, 0, 1));
      const o = i * 4;
      out[o] = Math.round(col[0]);
      out[o + 1] = Math.round(col[1]);
      out[o + 2] = Math.round(col[2]);
      out[o + 3] = Math.round(a * 255);
    }
  }
  return { w, h, rgba: out };
}

// Fades alpha to 0 within `fade` px of every tile edge (keeps an empty margin).
function edgeMask(w, h, fade) {
  return (x, y) => smooth(clamp(Math.min(x, y, w - 1 - x, h - 1 - y) / fade, 0, 1));
}

// Copies a whole RGBA image into dst at (ox, oy).
function copyRect(dst, dw, src, ox, oy) {
  for (let y = 0; y < src.h; y++) {
    const so = y * src.w * 4;
    const dO = ((oy + y) * dw + ox) * 4;
    dst.set(src.rgba.subarray(so, so + src.w * 4), dO);
  }
}

// Adds src (cropped at sx,sy, cw x ch, box-downscaled by integer f) onto a float RGB buffer,
// premultiplied by alpha (additive compositing).
function addScaled(dst, dw, dh, src, sx, sy, cw, ch, f, ox, oy) {
  const ow = Math.floor(cw / f);
  const oh = Math.floor(ch / f);
  for (let dy = 0; dy < oh; dy++) {
    for (let dx = 0; dx < ow; dx++) {
      const px = ox + dx;
      const py = oy + dy;
      if (px < 0 || py < 0 || px >= dw || py >= dh) continue;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let j = 0; j < f; j++) {
        for (let k = 0; k < f; k++) {
          const si = ((sy + dy * f + j) * src.w + (sx + dx * f + k)) * 4;
          const a = src.rgba[si + 3] / 255;
          r += src.rgba[si] * a;
          g += src.rgba[si + 1] * a;
          b += src.rgba[si + 2] * a;
        }
      }
      const n = f * f;
      const di = (py * dw + px) * 3;
      dst[di] += r / n;
      dst[di + 1] += g / n;
      dst[di + 2] += b / n;
    }
  }
}

// One bolt frame: jagged main path top-centre to bottom, plus 2–4 thinner branches.
function boltFrame(rng, cv) {
  const thick = rng() < 0.35;
  const coreR = thick ? 1.5 + rng() * 0.3 : 1.05 + rng() * 0.35;
  const glowG = 0.6 + rng() * 0.2;
  const x0 = 128 + (rng() - 0.5) * 12;
  const x1 = 128 + (rng() - 0.5) * 110;
  const clampPts = (pts) => pts.map(([x, y]) => [clamp(x, 10, 246), clamp(y, 10, 246)]);
  const main = clampPts(polyline(rng, x0, 8, x1, 248, 6, 34, 0.45));
  stroke(cv, main, { coreR, glowS: 6, glowG, hazeS: 18, hazeG: 0.12 });

  const nb = 2 + Math.floor(rng() * 3);
  for (let j = 0; j < nb; j++) {
    const idx = Math.floor(main.length * (0.15 + 0.6 * rng()));
    const [px, py] = main[idx];
    const [qx, qy] = main[idx - 1];
    const base = Math.atan2(py - qy, px - qx);
    const sign = rng() < 0.5 ? -1 : 1;
    const ang = base + sign * (0.5 + rng() * 0.5);
    const len = 45 + rng() * 60;
    const ex = px + Math.cos(ang) * len;
    const ey = py + Math.sin(ang) * len;
    const bp = clampPts(polyline(rng, px, py, ex, ey, 4, len * 0.18, 0.45));
    stroke(cv, bp, { coreR: coreR * 0.55, glowS: 5, glowG: 0.4 });
  }
}

// One arc frame: 3–6 short chaotic curly sparks clustered around the centre.
function arcFrame(rng, cv) {
  const n = 3 + Math.floor(rng() * 4);
  for (let k = 0; k < n; k++) {
    const a0 = rng() * Math.PI * 2;
    const r0 = 12 + rng() * 40;
    let x = 128 + Math.cos(a0) * r0;
    let y = 128 + Math.sin(a0) * r0;
    let heading = rng() * Math.PI * 2;
    const steps = 14 + Math.floor(rng() * 10);
    const pts = [[x, y]];
    for (let s = 0; s < steps; s++) {
      heading += (rng() - 0.5) * 2.4;
      x += Math.cos(heading) * 3.2;
      y += Math.sin(heading) * 3.2;
      pts.push([x, y]);
    }
    stroke(cv, pts, { coreR: 0.7, glowS: 2.8, glowG: 0.55 });
  }
}

// Ground cracks: 8–12 radial jagged cracks from the centre, each with branches.
function groundCanvas(rng) {
  const cv = makeCanvas(512, 512);
  const c = 256;
  const n = 8 + Math.floor(rng() * 5);
  for (let i = 0; i < n; i++) {
    const th = (i * Math.PI * 2) / n + (rng() - 0.5) * 0.4;
    const L = 190 + rng() * 45;
    const ex = c + Math.cos(th) * L;
    const ey = c + Math.sin(th) * L;
    const main = polyline(rng, c, c, ex, ey, 6, L * 0.07, 0.5);
    stroke(cv, main, { coreR: 0.9, glowS: 3, glowG: 0.6 });
    const nb = 2 + Math.floor(rng() * 3);
    for (let j = 0; j < nb; j++) {
      const idx = Math.floor(main.length * (0.2 + 0.6 * rng()));
      const [px, py] = main[idx];
      const rp = Math.hypot(px - c, py - c);
      const sign = rng() < 0.5 ? -1 : 1;
      const ang = th + sign * (0.4 + rng() * 0.6);
      const len = Math.min(40 + rng() * 50, Math.max(10, 236 - rp));
      const bp = polyline(rng, px, py, px + Math.cos(ang) * len, py + Math.sin(ang) * len, 3, len * 0.15, 0.5);
      stroke(cv, bp, { coreR: 0.55, glowS: 2.5, glowG: 0.45 });
    }
  }
  return cv;
}

// Horizontal beam strip, endpoints both at mid-height so it tiles; edges fade over 24 px.
function beamCanvas(rng) {
  const cv = makeCanvas(1024, 128);
  const pts = polyline(rng, 0, 64, 1023, 64, 8, 16, 0.45);
  stroke(cv, pts, { coreR: 1.3, glowS: 8, glowG: 0.65 });
  return cv;
}

function beamMask(w) {
  return (x) => smooth(Math.min(clamp(x / 24, 0, 1), clamp((w - 1 - x) / 24, 0, 1)));
}

// Soft radial glow: white centre to violet edge, alpha falls to 0 at the rim.
function glowDot() {
  const n = 128;
  const out = new Uint8Array(n * n * 4);
  const c = (n - 1) / 2;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const r = Math.hypot(x - c, y - c) / (n / 2);
      const a = clamp(1 - r, 0, 1);
      const col = mix3(CORE_C, OUTER_C, smooth(clamp((r - 0.1) / 0.6, 0, 1)));
      const o = (y * n + x) * 4;
      out[o] = Math.round(col[0]);
      out[o + 1] = Math.round(col[1]);
      out[o + 2] = Math.round(col[2]);
      out[o + 3] = Math.round(a * a * 255);
    }
  }
  return { w: n, h: n, rgba: out };
}

// PNG encoding (RGBA, 8-bit).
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

function encodePng(W, H, px) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowBytes = W * 4;
  const raw = Buffer.alloc((rowBytes + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (rowBytes + 1)] = 0; // filter type 0 (none)
    raw.set(px.subarray(y * rowBytes, (y + 1) * rowBytes), y * (rowBytes + 1) + 1);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(outDir, { recursive: true });
const outputs = {};
function save(name, img) {
  outputs[name] = img;
  const png = encodePng(img.w, img.h, img.rgba);
  writeFileSync(resolve(outDir, `${name}.png`), png);
  console.log(`${name}.png ${img.w}x${img.h} ${png.length} bytes`);
}

// Each asset gets its own seeded RNG so changing one does not reshuffle the others.
// bolt_flip and arc_flip use SEED / SEED+1; beam strips use SEED+2..SEED+4.
function flipbook(name, seed, drawFrame) {
  const rng = mulberry32(seed);
  const atlas = { w: 1024, h: 1024, rgba: new Uint8Array(1024 * 1024 * 4) };
  for (let f = 0; f < 16; f++) {
    const cv = makeCanvas(256, 256);
    drawFrame(rng, cv);
    const tile = finish(cv, edgeMask(256, 256, 8));
    copyRect(atlas.rgba, 1024, tile, (f % 4) * 256, Math.floor(f / 4) * 256);
  }
  save(name, atlas);
}

flipbook('bolt_flip', SEED, boltFrame);
flipbook('arc_flip', SEED + 1, arcFrame);

const beamNames = ['beam_strip', 'beam_strip2', 'beam_strip3'];
beamNames.forEach((name, i) => {
  const rng = mulberry32(SEED + 2 + i);
  save(name, finish(beamCanvas(rng), beamMask(1024)));
});

save('ground_crack', finish(groundCanvas(mulberry32(SEED + 5)), (x, y) => {
  const r = Math.hypot(x - 256, y - 256);
  return 1 - smooth(clamp((r - 170) / 70, 0, 1));
}));

save('glow_dot', glowDot());

// Preview: textures composited additively over dark green.
const PW = 1024;
const PH = 512;
const BG = [0x1c, 0x3a, 0x1c];
const acc = new Float32Array(PW * PH * 3);
const bolt = outputs.bolt_flip;
const arc = outputs.arc_flip;
addScaled(acc, PW, PH, bolt, 0, 0, 1024, 1024, 4, 0, 0);
addScaled(acc, PW, PH, arc, 0, 0, 1024, 1024, 4, 256, 0);
addScaled(acc, PW, PH, outputs.ground_crack, 0, 0, 512, 512, 2, 512, 0);
addScaled(acc, PW, PH, outputs.glow_dot, 0, 0, 128, 128, 1, 768, 0);
addScaled(acc, PW, PH, bolt, 0, 0, 256, 256, 1, 768, 128);
addScaled(acc, PW, PH, arc, 0, 0, 256, 256, 1, 512, 256);
beamNames.forEach((name, i) => {
  addScaled(acc, PW, PH, outputs[name], 0, 0, 1024, 128, 2, 0, 256 + i * 64);
});
const preview = new Uint8Array(PW * PH * 4);
for (let i = 0; i < PW * PH; i++) {
  for (let k = 0; k < 3; k++) {
    preview[i * 4 + k] = Math.round(clamp(BG[k] + acc[i * 3 + k], 0, 255));
  }
  preview[i * 4 + 3] = 255;
}
save('preview', { w: PW, h: PH, rgba: preview });
