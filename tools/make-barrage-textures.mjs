// Textures of the sword ultimate's waves (src/client/swordBarrageFx.ts). Usage: node tools/make-barrage-textures.mjs [outDir]
// The shader maths is ported from energy-blade-flying-slash (MIT, see docs/THIRD-PARTY.md), evaluated per pixel on the CPU.
//   blade_0..3 (4 time stages), shard, aura, ink, edge   one flat crescent each, all on the same plane (PLANE below)
//   scar (razor flash), trench (ground cut), needle (streak), spark, crack_0..1, star (4-ray), ring (double gathering ring)
// A Beam runs its texture's rows along its length (top row = Attachment0) and the left column on the +Y side.
// Also writes _sheet.png: every texture over dark green, for one look.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'art-src/barrage';
mkdirSync(out, { recursive: true });
const { PI, sin, cos, asin, atan2, hypot, min, max, floor, abs, exp, pow, sqrt, round } = Math;
const cl = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
/** GLSL smoothstep, also with edge0 > edge1. */
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const fract = (x) => x - floor(x);

// Palette of the source.
const DEEP = [0x00, 0x33, 0xcc], MID = [0x00, 0x95, 0xff], CORE = [0xe6, 0xff, 0xff], ACCENT = [0xff, 0xa9, 0x33], INK = [0x08, 0x0c, 0x1a];
const scaled = (c, k) => c.map((x) => x * k);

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
/** f(u, v) -> [alpha, rgb], u and v in 0..1 of the image as stored; s x s supersampling; the outermost pixels are always clear. */
function tex(name, W, H, f, s = 2) {
  const px = new Float32Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0; const c = [0, 0, 0], c0 = [0, 0, 0];
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
      const [al0, col] = f((x + (i + 0.5) / s) / W, (y + (j + 0.5) / s) / H), al = cl(al0);
      a += al; for (let k = 0; k < 3; k++) { c[k] += cl(col[k], 0, 255) * al; c0[k] += cl(col[k], 0, 255); }
    }
    const i4 = (y * W + x) * 4, border = x < 1 || y < 1 || x >= W - 1 || y >= H - 1;
    for (let k = 0; k < 3; k++) px[i4 + k] = a > 1e-3 ? c[k] / a : c0[k] / (s * s); // un-premultiplied, colour carried under alpha 0
    px[i4 + 3] = border ? 0 : 255 * a / (s * s);
  }
  png(name, W, H, px);
  made.push({ name, W, H, px });
}

// ---- the source's shared noise texture (256 x 256 RGBA, repeat + linear)
const NS = 256, noise = new Float32Array(NS * NS * 4);
{
  const hash = (x, y, p) => {
    const xi = (x % p + p) % p, yi = (y % p + p) % p;
    let n = Math.imul(xi, 374761393) + Math.imul(yi, 668265263) + Math.imul(p, 1442695041);
    n = Math.imul(n ^ n >>> 13, 1274126177);
    return ((n ^ n >>> 16) >>> 0) / 4294967295;
  };
  const vnoise = (u, v, freq) => {
    const fx = u * freq, fy = v * freq, x0 = floor(fx), y0 = floor(fy);
    let tx = fx - x0, ty = fy - y0; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const a = hash(x0, y0, freq), b = hash(x0 + 1, y0, freq), c = hash(x0, y0 + 1, freq), d = hash(x0 + 1, y0 + 1, freq);
    return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  };
  for (let y = 0; y < NS; y++) for (let x = 0; x < NS; x++) {
    const u = x / NS, v = y / NS, i = (y * NS + x) * 4;
    noise[i] = round(cl(vnoise(u, v, 8) * 0.65 + vnoise(u, v, 16) * 0.35) * 255) / 255;
    noise[i + 1] = round(cl(vnoise(u, v, 16) * 0.55 + vnoise(u, v, 32) * 0.45) * 255) / 255;
    noise[i + 2] = round(cl(vnoise(u, v, 4) * 0.55 + vnoise(u, v, 8) * 0.3 + vnoise(u, v, 16) * 0.15) * 255) / 255;
    noise[i + 3] = round(cl(vnoise(u, v, 12) * 0.65 + vnoise(u, v, 24) * 0.35) * 255) / 255;
  }
}
/** texture2D(uNoiseTex, vec2(u, v))[ch] */
function sample(u, v, ch) {
  const x = u * NS - 0.5, y = v * NS - 0.5, x0 = floor(x), y0 = floor(y), tx = x - x0, ty = y - y0;
  const g = (i, j) => noise[((j & 255) * NS + (i & 255)) * 4 + ch];
  return lerp(lerp(g(x0, y0), g(x0 + 1, y0), tx), lerp(g(x0, y0 + 1), g(x0 + 1, y0 + 1), tx), ty);
}

// ---- the flat crescent. Studs at scale 1; -z flies forward. swordBarrageFx.ts uses the same PLANE.
const PLANE = { halfWidth: 3.9, front: -3.7, back: 2.7 };
const HALF = 3.5, BULGE = 3.2, ARC = 1.3, W = 1024, H = round(W * (PLANE.back - PLANE.front) / (2 * PLANE.halfWidth));
// The crescents are stored turned: rows run along x (the -x tip on top, at Attachment0), so that a Transparency sequence on the
// beam can draw the arc from tip to tip; the left column is the leading edge (-z).
const plane = (f) => (tu, tv) => f(lerp(-PLANE.halfWidth, PLANE.halfWidth, tv), lerp(PLANE.front, PLANE.back, tu));

// The crescent: outer edge on the leading arc, inner edge a shallower one; both meet in two sharp points at x = +-HALF.
// u runs along the arc (0 = the -x tip, which trails: the blade drew it first), v across it (0 outer rim, 1 inner). Everything
// painted is a function of (u, v), so every strand follows the arc: nothing runs radially.
const THICK = 4.1;
function cres(x, z, half = HALF, thick = THICK) {
  if (abs(x) >= half) return undefined;
  const th = asin((x / half) * sin(ARC)), u = (th + ARC) / (2 * ARC);
  const d = z + (cos(th) - cos(ARC)) / (1 - cos(ARC)) * BULGE;
  const slope = BULGE * 2 * abs(x) / (half * half), n = sqrt(1 + slope * slope);
  const belly = pow(max(0, sin(PI * u)), 1.15), t = thick * belly;
  return { u, d, t, belly, dn: d / n, v: d / max(t, 1e-3) };
}
/** Elongated noise: `along` features per arc, `across` per thickness, sliding to the trailing tip with time. */
const fibre = (u, v, along, across, t, ch, seed) => sample(u * along + t * 0.3 + seed, v * across + seed * 1.7 + (u - 0.5) * 0.1 * across, ch);

/** A filament torn off near the trailing tip: at `off` studs from the outer rim (or beyond the inner one), over u0..u1. */
function torn(c, off, inner, u0, u1, width) {
  const k = (c.u - u0) / (u1 - u0);
  if (k <= 0 || k >= 1) return 0;
  const at = inner ? c.t + off : -off;
  const w = width * pow(sin(PI * k), 0.8);
  return sm(w, w * 0.25, abs(c.d - at - (k - 0.5) * 0.18)) * sm(0, 0.3, k) * sm(1, 0.55, k);
}

function blade(x, z, t) {
  const c = cres(x, z);
  if (!c) return [0, MID];
  const { u, v, dn, belly } = c;
  const s1 = fibre(u, v, 0.38, 1.8, t, 0, 0.13), s2 = fibre(u, v, 0.3, 1.0, t * 1.6, 1, 0.57), s3 = fibre(u, v, 0.7, 0.5, t * 1.3, 2, 0.31);
  let a = 0, col = DEEP;
  if (c.d > -0.02 && v < 1.08) {
    const strand = sm(0.36, 0.64, s1 * 0.65 + s2 * 0.35);
    const thin = sm(0.6, 0.74, s2);
    const solid = sm(0.62, 0.2, v + (s3 - 0.5) * 0.4); // the thick of the blade near the outer rim
    const tail = sm(1.04, 0.42, v + (s3 - 0.5) * 0.7); // the inner rim fades out, unevenly
    a = max(solid * (0.8 + 0.2 * strand), tail * (0.08 + 0.92 * strand) * (0.55 + 0.6 * s3));
    col = mix([0, 36, 160], [0, 92, 238], cl(strand * 0.8 + (s3 - 0.5)));
    col = mix(col, [30, 176, 255], cl(thin * 0.9 + sm(0.32, 0.04, v) * 0.6));
    col = mix(col, [150, 232, 255], sm(0.72, 0.86, s1) * sm(0.7, 0.15, v) * 0.8);
  }
  // the white-hot outer rim: thin, gone at the points
  const rimW = 0.03 + 0.13 * pow(belly, 0.7) * (0.75 + 0.5 * s2);
  const hot = sm(rimW, rimW * 0.45, abs(dn - rimW * 0.55));
  col = mix(col, scaled(CORE, 1.1), hot);
  a = max(a, hot);
  // loose strands at the trailing tip, further gone with every stage
  const f = max(torn(c, 0.3, false, 0.05 - t * 0.04, 0.27 - t * 0.04, 0.075), torn(c, 0.22 + t * 0.2, true, 0.07, 0.36 - t * 0.05, 0.11),
    torn(c, 0.62 + t * 0.2, true, 0.14 - t * 0.05, 0.27, 0.065), torn(c, 0.2, false, 0.17 - t * 0.06, 0.34 - t * 0.04, 0.04));
  if (f > a) { a = f; col = [40, 150, 255]; }
  a *= sm(0, 0.035, u) * sm(1, 0.965, u);
  return [a < 0.015 ? 0 : a, col];
}
[0, 0.25, 0.5, 0.75].forEach((t, i) => tex(`blade_${i}`, H, W, plane((x, z) => blade(x, z, t))));

// the small arcs riding with the wave: a broken, lopsided bundle of strands, no filled crescent
tex('shard', round(H / 2), W / 2, plane((x, z) => {
  const c = cres(x, z, HALF, 2.6);
  if (!c) return [0, MID];
  const { u, v, dn } = c;
  if (c.d < -0.05 || v > 1) return [0, MID];
  const s1 = fibre(u, v, 0.55, 1.5, 0, 0, 0.83), s2 = fibre(u, v, 1.1, 0.7, 0, 2, 0.21);
  const heavy = sm(0.02, 0.3, u) * sm(0.97, 0.5, u); // weighted to one end
  const strand = sm(0.5, 0.66, s1) * sm(0.3, 0.55, s2) * sm(1, 0.3, v) * heavy;
  const rim = sm(0.11, 0.04, abs(dn - 0.06)) * sm(0.34, 0.5, s2) * heavy;
  const a = cl(max(strand, rim));
  return [a < 0.02 ? 0 : a, mix(mix([0, 60, 200], [30, 170, 255], cl(s1 * 2 - 0.9)), scaled(CORE, 1.1), rim)];
}));

tex('aura', round(H / 2), W / 2, plane((x, z) => {
  const c = cres(x, z, HALF * 1.045);
  if (!c) return [0, MID];
  const { d, belly, u } = c;
  const glow = d >= 0 ? exp(-d * 1.9) : exp(d * 7);
  const a = glow * 0.55 * belly * sm(0, 0.06, u) * sm(1, 0.94, u) * sm(-0.35, -0.1, d);
  return [a, mix(DEEP, MID, cl(exp(-abs(d) * 1.5) * 1.2))];
}));

// dark ink under the body, showing past the inner rim: long strokes along the arc
tex('ink', round(H / 2), W / 2, plane((x, z) => {
  const c = cres(x, z, HALF, THICK * 1.12);
  if (!c) return [0, INK];
  const { u, v } = c;
  if (v < 0.04 || v > 1) return [0, INK];
  const s = fibre(u, v, 0.45, 0.9, 0, 3, 0.71), s2 = fibre(u, v, 0.8, 1.6, 0, 0, 0.44);
  const a = (sm(0.75, 0.45, v) * 0.55 + sm(0.5, 0.64, s * 0.6 + s2 * 0.4) * 0.6) * sm(0.04, 0.14, v) * sm(1, 0.7, v) * sm(0, 0.1, u) * sm(1, 0.9, u);
  return [a, INK];
}));

// the white-hot razor on the leading edge, its own layer so that it can stay bright while the body breaks up
tex('edge', H, W, plane((x, z) => {
  const c = cres(x, z);
  if (!c) return [0, MID];
  const { u, dn, belly } = c;
  const hw = 0.012 + 0.05 * belly, off = dn - hw;
  const core = sm(hw * 1.25, hw * 0.55, abs(off));
  const halo = exp(-abs(off) / (0.04 + 0.08 * belly)) * 0.5 * sm(-0.3, -0.08, c.d);
  const a = cl(core + halo) * sm(0, 0.05, u) * sm(1, 0.95, u);
  return [a, mix(MID, CORE, cl(core * 1.2))];
}), 3);

// spark: white, so that the tint alone gives the colour (a blue texture tinted orange came out dark green); the rim is darker
tex('spark', 64, 256, (tu, tv) => {
  const x = abs(tu - 0.5) * 2, w = sm(0, 0.1, tv) * sm(1, 0.3, tv);
  const a = sm(0.78 * w + 0.001, 0.5 * w, x) * sm(0, 0.12, w);
  return [a, scaled([1, 1, 1], lerp(255, 165, sm(0.3 * w, 0.65 * w, x)))];
});

// cracks: rows run outward from the centre of the blow. A jagged black fissure with branches inside a glowing blue rim.
[0, 1].forEach((n) => {
  let seed = 17 + n * 131;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const segs = []; // [x0, y0, x1, y1, w0, w1] in studs of a 3 x 9 field
  const walk = (x, y, dx, steps, step, w, branch) => {
    for (let i = 0; i < steps; i++) {
      const nx = cl(x + dx * step + (i % 2 ? 1 : -1) * (0.14 + rnd() * 0.34), 0.45, 2.55), ny = y + step * (0.7 + rnd() * 0.6);
      if (ny > 8.7) break;
      const w0 = w * (1 - i / steps), w1 = w * (1 - (i + 1) / steps) + 0.015;
      segs.push([x, y, nx, ny, w0, w1]);
      if (branch && i % 3 === 1) walk(nx, ny, (nx < 1.5 ? 1 : -1) * 0.8, 3, 0.55, w1 * 0.65, false);
      x = nx; y = ny;
    }
  };
  walk(1.5, 0.15, 0, 13, 0.66, 0.3, true);
  tex(`crack_${n}`, 256, 768, (tu, tv) => {
    const x = tu * 3, y = tv * 9;
    let edge = 9;
    for (const [x0, y0, x1, y1, w0, w1] of segs) {
      const dx = x1 - x0, dy = y1 - y0, k = cl(((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy));
      edge = min(edge, hypot(x - x0 - dx * k, y - y0 - dy * k) - lerp(w0, w1, k));
    }
    const core = sm(0.03, -0.015, edge), rim = sm(0.17, 0.07, edge), glow = exp(-max(0, edge) * 6) * 0.45;
    const fade = sm(1, 0.8, tv) * sm(0, 0.02, tv) * sm(1, 0.85, abs(tu * 2 - 1));
    let col = mix([0, 70, 230], [70, 200, 255], sm(0.12, 0.04, edge));
    col = mix(col, [3, 5, 14], core);
    return [cl(max(rim, glow, core)) * fade, col];
  });
});

// ---- simplex noise of the source (GLSL snoise)
function snoise(vx, vy) {
  const C = [0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439];
  const mod289 = (x) => x - floor(x / 289) * 289, permute = (x) => mod289((x * 34 + 1) * x);
  const s = (vx + vy) * C[1];
  let ix = floor(vx + s), iy = floor(vy + s);
  const t = (ix + iy) * C[0], x0 = vx - ix + t, y0 = vy - iy + t;
  const i1x = x0 > y0 ? 1 : 0, i1y = x0 > y0 ? 0 : 1;
  const xs = [x0, x0 + C[0] - i1x, x0 + C[2]], ys = [y0, y0 + C[0] - i1y, y0 + C[2]];
  ix = mod289(ix); iy = mod289(iy);
  const ox = [0, i1x, 1], oy = [0, i1y, 1];
  let sum = 0;
  for (let k = 0; k < 3; k++) {
    const p = permute(permute(iy + oy[k]) + ix + ox[k]);
    let m = max(0.5 - (xs[k] * xs[k] + ys[k] * ys[k]), 0); m *= m; m *= m;
    const gx = 2 * fract(p * C[3]) - 1, h = abs(gx) - 0.5, a0 = gx - floor(gx + 0.5);
    m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
    sum += m * (a0 * xs[k] + h * ys[k]);
  }
  return 130 * sum;
}

// scar: rows run along the cut, columns across it
tex('scar', 128, 512, (tu, tv) => {
  const px = tv * 2 - 1, py = tu * 2 - 1, phase = 0.3;
  const span = sm(1, 0.12, abs(px)), n = snoise(px * 8, phase * 6) * 0.05;
  const razor = exp(-abs(py + n) * lerp(28, 14, phase)) * span;
  const energy = exp(-abs(py + n * 1.4) * lerp(9, 5, phase)) * span * 0.6;
  const flash = exp(-hypot(px * 2.4, py * 5.2) * 4.2) * (1 - phase * 0.78);
  const m = razor + energy + flash;
  return [cl(m) * sm(1, 0.75, abs(py)), mix(scaled(MID, 1.15), scaled(CORE, 1.48), cl(razor * 1.1 + flash * 0.85))];
});

// trench: 3 studs across, about 16 long (rows run along the flight)
tex('trench', 256, 1024, (tu, tv) => {
  const x = (tu - 0.5) * 3, z = tv * 16, ax = abs(x);
  const edgeNoise = snoise(z * 0.75, 1.7) * 0.34 + snoise(z * 2.1, 4.2) * 0.14;
  const ends = sm(0, 0.12, tv) * sm(1, 0.93, tv);
  const width = (0.8 + edgeNoise * 0.6) * (0.25 + 0.75 * ends);
  const mask = sm(width, width * 0.4, ax) * ends;
  const cracks = sm(0.09, 0.02, abs(snoise(x * 2.4, z * 1.45))) * sm(width * 0.95, width * 0.35, ax) * sm(-0.1, 0.45, snoise(x * 0.9 + 5, z * 0.55));
  const seamX = ax - abs(snoise(z * 1.9, 7.1)) * 0.07;
  const seam = sm(0.085, 0.02, seamX) * ends, halo = exp(-max(0, seamX) * 7) * 0.45 * ends;
  let col = scaled([0.03, 0.035, 0.05], 255);
  col = col.map((c, i) => c + lerp(MID[i], ACCENT[i], 0.82) * cracks * 1.2);
  col = mix(col, MID, cl(halo));
  col = mix(col, mix(MID, CORE, 0.75), seam);
  return [cl(mask * 0.85 + seam + halo * 0.5), col];
});

// needle: a thin streak, head at the top, long in y
tex('needle', 64, 256, (tu, tv) => {
  const x = abs(tu - 0.5) * 2, w = sm(0, 0.3, tv) * sm(1, 0.45, tv);
  const core = exp(-pow(x / (0.11 * w + 0.01), 2)) * sm(0, 0.2, w);
  const halo = exp(-x * 6) * 0.45 * w;
  return [cl(core + halo) * sm(1, 0.7, x), mix(MID, CORE, cl(core))];
});

// star: the source's four-ray glint
tex('star', 256, 256, (tu, tv) => {
  let px = tu * 2 - 1, py = tv * 2 - 1;
  const c = cos(0.32), s = sin(0.32);
  [px, py] = [c * px + s * py, -s * px + c * py];
  const d = hypot(px, py);
  const h = exp(-abs(py) * 26) * exp(-abs(px) * 1.6), v = exp(-abs(px) * 26) * exp(-abs(py) * 2.2);
  const core = exp(-d * 6.2), halo = exp(-d * 2.5) * 0.3;
  const i = h * 1.3 + v + core * 1.55 + halo;
  return [cl(i) * sm(1, 0.55, d), mix(MID, CORE, cl(core * 1.3 + h * 0.7 + v * 0.5))];
}, 3);

// ring: the thin double gathering ring (source progress 0.25)
tex('ring', 512, 512, (tu, tv) => {
  const px = tu * 2 - 1, py = tv * 2 - 1, r = hypot(px, py), ang = atan2(py, px), p = 0.25;
  const r1 = sm(0.04, 0, abs(r - lerp(0.88, 0.2, p)));
  const r2 = sm(0.025, 0, abs(r - lerp(0.96, 0.52, p))) * (0.55 + 0.45 * sin(ang * 12 + p * 8));
  const m = (r1 * 1.2 + r2 * 0.85) * sm(1, 0.9, r);
  return [cl(m), mix(MID, CORE, r1 * 0.8)];
});

// ---- one sheet of everything over dark green (box filtered into cells)
{
  const CW = 400, CH = 400, COLS = 4, ROWS = Math.ceil(made.length / COLS), SW = CW * COLS, SH = CH * ROWS;
  const sheet = new Float32Array(SW * SH * 4);
  for (let i = 0; i < sheet.length; i += 4) { sheet[i] = 24; sheet[i + 1] = 62; sheet[i + 2] = 30; sheet[i + 3] = 255; }
  made.forEach((m, n) => {
    const k = min(1, (CW - 8) / m.W, (CH - 8) / m.H), w = round(m.W * k), h = round(m.H * k);
    const ox = (n % COLS) * CW + floor((CW - w) / 2), oy = floor(n / COLS) * CH + floor((CH - h) / 2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = [0, 0, 0]; let a = 0, cnt = 0;
      for (let sy = floor(y / k); sy < min(m.H, max(floor(y / k) + 1, floor((y + 1) / k))); sy++)
        for (let sx = floor(x / k); sx < min(m.W, max(floor(x / k) + 1, floor((x + 1) / k))); sx++) {
          const i = (sy * m.W + sx) * 4, al = m.px[i + 3] / 255; a += al; cnt++; for (let q = 0; q < 3; q++) c[q] += m.px[i + q] * al;
        }
      const o = ((oy + y) * SW + ox + x) * 4, al = a / cnt;
      for (let q = 0; q < 3; q++) sheet[o + q] = sheet[o + q] * (1 - al) + (a > 0 ? c[q] / a : 0) * al;
    }
  });
  png('_sheet', SW, SH, sheet);
}
console.log(`PLANE ${PLANE.halfWidth * 2} x ${PLANE.back - PLANE.front} studs, ${W} x ${H} px`);
console.log(made.map((m) => `${m.name} ${m.W}x${m.H}`).join(', '));
