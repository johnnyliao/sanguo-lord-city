// Paints the Black Tortoise "armor clothing" (black quilted cloth, gold lamellar hex scales, leather with stitching, gold
// rim bands with rivets) straight onto the lord's limb UV layouts. Dependency-free (node:zlib + hand-written CRC32).
// Input : <geoDir>/<Part>.json  exported from Studio (part-space vertices, uv, faces, size, rest cframe).
// Output: <outDir>/<Part>_color.png, _normal.png, _metal.png, _rough.png  (SIZE x SIZE)
// Usage : node tools/make-tortoise-cloth.mjs <geoDir> <outDir> [Part ...] [--tier N] [--color-only]
//   --tier N      gear tier whose colour palette to paint (1 white, 2 blue, 3 gold = default, 4 red)
//   --color-only  write only <Part>_color.png (normal/metal/rough are shared across tiers; tier 4 also writes _metal.png)
import { deflateSync } from 'node:zlib';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

let SIZE = 1024;
let TIER = 3;
let COLOR_ONLY = false;
const positional = [];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--tier') TIER = Number(argv[++i]);
  else if (argv[i] === '--color-only') COLOR_ONLY = true;
  else positional.push(argv[i]);
}
if (![1, 2, 3, 4, 5, 6, 7].includes(TIER)) { console.error('--tier must be 1, 2, 3, 4 or 5 (5 = Grey Wolf legendary, 6 = Grey Wolf gold, 7 = Grey Wolf blue)'); process.exit(1); }
const [geoDir, outDir, ...only] = positional;
mkdirSync(outDir, { recursive: true });
const PARTS = ['UpperTorso', 'LowerTorso', 'LeftUpperArm', 'LeftLowerArm', 'RightUpperArm', 'RightLowerArm', 'LeftUpperLeg', 'LeftLowerLeg', 'RightUpperLeg', 'RightLowerLeg', 'LeftFoot', 'RightFoot'];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (A, B, t) => [mix(A[0], B[0], t), mix(A[1], B[1], t), mix(A[2], B[2], t)];
function hash(ix, iy) { let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y) { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy; const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy); return mix(mix(hash(ix, iy), hash(ix + 1, iy), sx), mix(hash(ix, iy + 1), hash(ix + 1, iy + 1), sx), sy); }

// Colour palettes per tier. GOLD* = metal trim slots, BLACK* = cloth slots, LEATHER*, THREAD = stitches,
// GROOVE = quilt seam shadow, SOLE = foot tread, EMPTY = texels outside every island. Tier 3 is the original gold/black set.
const PALETTES = {
	// 1, 2, 3, 4: the Black Tortoise, ONE palette on all four tiers (user 2026-12-16: no colour theme per tier): the tier 3 black quilt and
	// dark leather; only the trim metal differs (1 forged iron, 2 silver, 3 and 4 gold). Tier 1 has dark leather where the others have scales.
	1: { GOLD: [92, 90, 86], GOLD_HI: [140, 137, 130], GOLD_LO: [48, 46, 44], BLACK: [19, 18, 24], BLACK_HI: [52, 50, 62], LEATHER: [34, 30, 28], LEATHER_HI: [74, 66, 58], THREAD: [64, 118, 106], GROOVE: [8, 8, 10], SOLE: [12, 11, 12], EMPTY: [18, 17, 22] },
	2: { GOLD: [190, 200, 214], GOLD_HI: [240, 246, 252], GOLD_LO: [98, 108, 126], BLACK: [19, 18, 24], BLACK_HI: [52, 50, 62], LEATHER: [30, 24, 22], LEATHER_HI: [74, 58, 46], THREAD: [150, 176, 176], GROOVE: [8, 8, 10], SOLE: [12, 11, 12], EMPTY: [18, 17, 22] },
	3: { GOLD: [214, 170, 66], GOLD_HI: [255, 232, 150], GOLD_LO: [118, 82, 22], BLACK: [19, 18, 24], BLACK_HI: [52, 50, 62], LEATHER: [30, 24, 22], LEATHER_HI: [74, 58, 46], THREAD: [150, 118, 60], GROOVE: [8, 8, 10], SOLE: [12, 11, 12], EMPTY: [18, 17, 22] },
	// 5, 6, 7: the Grey Wolf, one palette on all three tiers: charcoal quilt with a muted blue-grey highlight, charcoal leather, slate
	// steel fang scales (WOLF_STEEL), slate thread. Only the trim metal differs: 5 (legendary) and 6 gold, 7 bright silver over blackened iron.
	5: { GOLD: [214, 168, 74], GOLD_HI: [255, 234, 160], GOLD_LO: [96, 66, 24], BLACK: [36, 42, 58], BLACK_HI: [78, 90, 118], LEATHER: [28, 28, 32], LEATHER_HI: [62, 62, 70], THREAD: [118, 134, 164], GROOVE: [8, 10, 14], SOLE: [14, 14, 16], EMPTY: [18, 17, 22] },
	6: { GOLD: [214, 168, 74], GOLD_HI: [255, 234, 160], GOLD_LO: [96, 66, 24], BLACK: [36, 42, 58], BLACK_HI: [78, 90, 118], LEATHER: [28, 28, 32], LEATHER_HI: [62, 62, 70], THREAD: [118, 134, 164], GROOVE: [8, 10, 14], SOLE: [14, 14, 16], EMPTY: [18, 17, 22] },
	7: { GOLD: [112, 122, 144], GOLD_HI: [196, 206, 226], GOLD_LO: [48, 54, 68], BLACK: [36, 42, 58], BLACK_HI: [78, 90, 118], LEATHER: [26, 26, 30], LEATHER_HI: [56, 56, 64], THREAD: [118, 134, 164], GROOVE: [8, 10, 14], SOLE: [14, 14, 16], EMPTY: [18, 17, 22] },
	4: { GOLD: [214, 168, 70], GOLD_HI: [255, 232, 150], GOLD_LO: [108, 74, 20], BLACK: [19, 18, 24], BLACK_HI: [52, 50, 62], LEATHER: [30, 24, 22], LEATHER_HI: [74, 58, 46], THREAD: [222, 180, 80], GROOVE: [8, 8, 10], SOLE: [12, 11, 12], EMPTY: [18, 17, 22] },
};
const { GOLD, GOLD_HI, GOLD_LO, BLACK, BLACK_HI, LEATHER, LEATHER_HI, THREAD, GROOVE, SOLE, EMPTY } = PALETTES[TIER];
// Tier 4 only: crimson lacquer faces for the hex scales (used when goldScales(..., crimsonFace = true))
const CRIM = { LO: [6, 36, 32], MID: [16, 80, 70], HI: [44, 136, 118] }; // dark jade lacquer (was crimson; name kept)
// Tier 2 only: blue-grey steel faces with a growth ring, so the scales read as tortoise scutes rather than mail.
const STEEL = { LO: [24, 28, 32], MID: [52, 58, 66], HI: [96, 104, 114] }; // blackened steel (was blue)
// Tier 5 only: cold blue-grey steel faces on fang-shaped scales (fangCell).
const WOLF_STEEL = { LO: [26, 30, 44], MID: [58, 68, 92], HI: [110, 122, 150] };
// Tier 6 (gold wolf): dark blued steel faces; bright steel faces on the worn limbs render red under the match lighting.
const WOLF_BLUE = { LO: [16, 34, 94], MID: [38, 76, 166], HI: [96, 142, 224] };
const WOLF_NAVY = { LO: [20, 30, 60], MID: [44, 64, 112], HI: [88, 116, 172] };
// Rows of scales with a flat top and a pointed foot, upper rows over lower ones; same fields as hexCell.
function fangCell(a, y, period) {
  const cols = Math.max(1, Math.round(period / 0.19)), cw = period / cols, rh = 0.15, hw = cw * 0.49, P = rh * 0.75, top = rh * 0.62;
  const r0 = Math.floor(y / rh);
  let fall = null;
  for (let r = r0 + 1; r >= r0 - 1; r--) {
    const off = r & 1 ? cw / 2 : 0, cx = Math.round((a - off) / cw) * cw + off, yc = r * rh, dx = a - cx, dy = y - yc, ax = Math.abs(dx);
    const e = Math.min(hw - ax, top - dy, dy < 0 ? (hw * (1 + dy / P) - ax) * 0.8 : 1e9);
    if (e > 0) return { dx, dy: dy - (top - P) / 2, e, k: rh * 0.7, cw, rr: r };
    if (fall === null || e > fall.e) fall = { dx, dy, e: 0, k: rh * 0.7, cw, rr: r };
  }
  return fall;
}

// ----- material evaluators: each returns {c:[r,g,b], h:height(studs), m:metal 0..1, r:rough 0..1}
// Pointy-top hex grid; returns {dx,dy,e} with e = distance (studs) to the nearest cell border.
function hexCell(a, y, R, period) {
  const w = Math.sqrt(3) * R;
  const cols = Math.max(1, Math.round(period / w));
  const cw = period / cols; // adjusted so the lattice wraps around the limb exactly
  const k = cw / Math.sqrt(3);
  const row = Math.round(y / (1.5 * k));
  let best = null;
  for (let rr = row - 1; rr <= row + 1; rr++) {
    const off = (rr & 1) ? cw / 2 : 0;
    const cx = Math.round((a - off) / cw) * cw + off;
    const cy = rr * 1.5 * k;
    const dx = a - cx, dy = y - cy;
    const d2 = dx * dx + dy * dy;
    if (best === null || d2 < best.d2) best = { dx, dy, d2, k, cw, rr };
  }
  const { dx, dy } = best;
  const ax = Math.abs(dx), ay = Math.abs(dy);
  const e = Math.min(cw / 2 - ax, (k * 1.0 - ay) * Math.sqrt(3) / 2 + (cw / 2 - ax) * 0.5 * 0 + 0, 1e9);
  // exact hex edge distance: max over the three axes
  const m = Math.max(ay, ax * Math.sqrt(3) / 2 + ay * 0.5);
  const edge = (k * Math.sqrt(3) / 2) - Math.max(ax, ax * 0.5 + ay * Math.sqrt(3) / 2) * 1.0;
  void e; void m;
  return { dx, dy, e: Math.max(0, edge), k, cw, rr: best.rr };
}

function goldScales(a, y, ds, period, tone, crimsonFace = false) {
  const R = 0.11;
  const c = (TIER === 5 || TIER === 6 || TIER === 7) ? fangCell(a, y, period) : hexCell(a, y, R, period);
  const r = Math.hypot(c.dx, c.dy);
  const body = sstep(0.0, 0.06 * c.cw, c.e); // 0 in the groove, 1 on the plate
  let h = 0.018 * Math.sqrt(body) * (1 - 0.35 * (r / c.k)) + 0.006 * sstep(0.2, 0.9, c.dy / c.k);
  // light from the upper left: bright on the top-left of each plate, shaded toward the lower right
  const lit = clamp(0.55 + (-c.dx * 0.6 - c.dy * 0.9) / c.k * 0.55, 0, 1);
  // crimson faces (tier 4): plate colour is crimson lacquer, the groove/border stays gold
  const scute = TIER === 2 && crimsonFace;
  const FACE = scute ? STEEL : (TIER === 5 || TIER === 6 || TIER === 7) ? WOLF_STEEL : CRIM;
  const FLO = crimsonFace ? FACE.LO : GOLD_LO, FMID = crimsonFace ? FACE.MID : GOLD, FHI = crimsonFace ? FACE.HI : GOLD_HI;
  let col = mix3(FLO, FMID, sstep(0.0, 0.5, lit));
  col = mix3(col, FHI, sstep(0.55, 1.0, lit) * 0.85);
  // plate rim highlight and groove darkening
  col = mix3(col, crimsonFace && !scute ? GOLD : GOLD_LO, (1 - body) * 0.9);
  col = mix3(col, GOLD_HI, sstep(0.05 * c.cw, 0.09 * c.cw, c.e) * (1 - sstep(0.09 * c.cw, 0.14 * c.cw, c.e)) * 0.35);
  // rivet at the plate centre; tier 2 scutes get an engraved growth ring instead
  const rv = scute ? 0 : 1 - sstep(0.016, 0.026, r);
  col = mix3(col, GOLD_HI, rv * 0.7);
  h += 0.01 * rv;
  if (scute) {
    const ring = 1 - sstep(0.006, 0.012, Math.abs(c.e - 0.32 * c.k));
    col = mix3(col, FACE.LO, ring * 0.75);
    col = mix3(col, GOLD, (1 - sstep(0.0, 0.004, Math.abs(c.e - 0.32 * c.k - 0.012))) * 0.35);
  }
  // brushed wear
  const wear = vnoise(a * 90, y * 90) * 0.5 + vnoise(a * 400, y * 400) * 0.5;
  const wearT = sstep(0.62, 0.95, wear) * 0.35 * tone;
  col = mix3(col, FLO, crimsonFace ? wearT * body : wearT);
  col = col.map((v) => v * (0.94 + 0.12 * vnoise(a * 25, y * 25)));
  // crimson faces are lacquer (metal 0.25); the gold border keeps the gold metal value
  return { c: col, h, m: crimsonFace ? mix(0.55, 0.25, body) : mix(0.55, 1, body), r: mix(0.65, 0.28, body) + 0.15 * wear };
}

function quiltedCloth(a, y, ds, period) {
  const cell = 0.2;
  const n = Math.max(1, Math.round(period / cell));
  const cs = period / n; // wrap-safe cell size
  // diamond lattice: rotate 45 degrees
  const u = (a + y) / Math.SQRT2, v = (a - y) / Math.SQRT2;
  const cu = cs / Math.SQRT2;
  const fu = ((u / cu) % 1 + 1) % 1, fv = ((v / cu) % 1 + 1) % 1;
  const du = Math.abs(fu - 0.5) * 2, dv = Math.abs(fv - 0.5) * 2; // 0 centre .. 1 seam
  const pillow = (1 - du * du) * (1 - dv * dv);
  const seam = Math.max(du, dv);
  const h = 0.012 * pillow - 0.006 * sstep(0.85, 1, seam);
  let col = mix3(BLACK, BLACK_HI, pillow * 0.8);
  const wv = vnoise(a * 620, y * 620) * 0.5 + vnoise(a * 1500, y * 1500) * 0.5; // woven grain
  col = col.map((x) => x * (0.86 + 0.28 * wv));
  // stitched seam: thin dark groove with a dashed gold-brown thread
  const groove = 1 - sstep(0.88, 0.97, seam);
  col = mix3(GROOVE, col, groove);
  const along = (seam === du ? v : u) / cu;
  const dash = sstep(0.35, 0.5, Math.abs(((along * 9) % 1 + 1) % 1 - 0.5) * 2);
  const stitch = (1 - sstep(0.93, 0.99, seam)) * sstep(0.84, 0.9, seam) * dash;
  col = mix3(col, THREAD, stitch * 0.55);
  return { c: col, h, m: 0, r: 0.82 + 0.1 * wv };
}

function leather(a, y, ds, period) {
  const g = vnoise(a * 200, y * 200) * 0.5 + vnoise(a * 55, y * 55) * 0.5; // pebble grain
  let col = mix3(LEATHER, LEATHER_HI, sstep(0.45, 0.9, g) * 0.6);
  return { c: col, h: 0.004 * g, m: 0, r: 0.5 + 0.2 * g };
}

// Horizontal embossed gold rim band centred at yc (studs from the part bottom), half height hw, with rivets.
function band(c, a, d, yc, hw, ds, period) {
  const t = (d - yc) / hw;
  if (Math.abs(t) > 1.0 + ds / hw) return c;
  const cover = 1 - sstep(1 - 2 * ds / hw, 1, Math.abs(t));
  const bump = Math.cos(clamp(t, -1, 1) * Math.PI / 2);
  const lit = clamp(0.5 - t * 0.45 + 0.1 * Math.sin(a * 40), 0, 1);
  let col = mix3(GOLD_LO, GOLD, sstep(0, 0.6, lit));
  col = mix3(col, GOLD_HI, sstep(0.55, 1, lit) * 0.8);
  col = mix3(col, GOLD_LO, sstep(0.78, 1, Math.abs(t)) * 0.7);
  // rivets along the middle
  const rp = 0.14;
  const n = Math.max(1, Math.round(period / rp));
  const rs = period / n;
  const rx = (((a / rs) % 1 + 1) % 1 - 0.5) * rs;
  const rr = Math.hypot(rx, (d - yc));
  const rv = 1 - sstep(hw * 0.28, hw * 0.4, rr);
  col = mix3(col, GOLD_HI, rv * 0.75);
  const h = 0.022 * bump + 0.01 * rv;
  const w = vnoise(a * 300, d * 300);
  col = col.map((x) => x * (0.95 + 0.1 * w));
  const nc = { c: mix3(c.c, col, cover), h: mix(c.h, h, cover), m: mix(c.m, 1, cover), r: mix(c.r, 0.3, cover) };
  return nc;
}

// Dashed stitch line across the part at distance d from the part bottom.
function stitchLine(c, a, d, yc, ds, period) {
  const dd = Math.abs(d - yc);
  if (dd > 0.02) return c;
  const dash = sstep(0.4, 0.55, Math.abs((((a / 0.05) % 1) + 1) % 1 - 0.5) * 2);
  const k = (1 - sstep(0.004, 0.009, dd)) * dash;
  return { ...c, c: mix3(c.c, THREAD, k * 0.8), h: c.h - 0.004 * k };
}

// Per-part recipes. d = studs from the part bottom (distal end), top = H - d.
function evalPart(name, a, yl, p, ds) {
  const Hh = p.size[1];
  const d = yl + Hh / 2;
  const top = Hh - d;
  const R = (p.size[0] + p.size[2]) / 4;
  const period = 2 * Math.PI * R;
  // yG: height in avatar space continues the lattice phase across joints
  const yG = p.yg0 + yl * p.ygs;
  let c;
  const gold = (m) => (TIER === 1 ? leather(a, yG, ds, period) : goldScales(a, yG, ds, period, 1, TIER === 4 || TIER === 2 || TIER === 5 || TIER === 6 || TIER === 7));
  const cloth = () => quiltedCloth(a, yG, ds, period);
  const lea = () => leather(a, yG, ds, period);
  const base = name.replace(/^(Left|Right)/, '');
  if (base === 'UpperArm') {
    c = cloth();
    if (TIER === 1) {
      // tier 1: leather cuff at the sleeve end, so the elbow overlap with the leather forearm stays leather on leather
      const l = lea(), k = 1 - sstep(0.56, 0.59, d); // the forearm swallows about the lowest 0.45 stud
      c = { c: mix3(c.c, l.c, k), h: mix(c.h, l.h, k), m: 0, r: mix(c.r, l.r, k) };
    }
    c = band(c, a, d, 0.07, 0.07, ds, period);
    c = band(c, a, d, 0.22, 0.025, ds, period);
    c = stitchLine(c, a, d, TIER === 1 ? 0.54 : 0.36, ds, period);
    c = band(c, a, top, 0.05, 0.05, ds, period);
  } else if (base === 'LowerArm') {
    // wrist cuff (distal) in black leather, gold vambrace above it
    const g = gold();
    const l = lea();
    const k = sstep(0.17, 0.2, d);
    c = { c: mix3(l.c, g.c, k), h: mix(l.h, g.h, k), m: mix(l.m, g.m, k), r: mix(l.r, g.r, k) };
    c = stitchLine(c, a, d, 0.1, ds, period);
    c = band(c, a, d, 0.22, 0.03, ds, period);
    c = band(c, a, top, 0.06, 0.06, ds, period);
    c = band(c, a, d, 0.03, 0.03, ds, period);
  } else if (base === 'UpperLeg') {
    const cl = cloth();
    const g = gold();
    const k = 1 - sstep(0.3 * Hh, 0.3 * Hh + 0.04, d); // gold cuisse scales on the lower third
    c = { c: mix3(cl.c, g.c, k), h: mix(cl.h, g.h, k), m: mix(cl.m, g.m, k), r: mix(cl.r, g.r, k) };
    c = band(c, a, d, 0.3 * Hh + 0.05, 0.035, ds, period);
    c = band(c, a, d, 0.06, 0.06, ds, period);
    c = band(c, a, top, 0.05, 0.05, ds, period);
  } else if (base === 'LowerLeg') {
    const g = gold();
    const l = lea();
    const k = sstep(0.32, 0.36, d); // black leather boot cuff on the lower part
    c = { c: mix3(l.c, g.c, k), h: mix(l.h, g.h, k), m: mix(l.m, g.m, k), r: mix(l.r, g.r, k) };
    c = stitchLine(c, a, d, 0.12, ds, period);
    c = stitchLine(c, a, d, 0.24, ds, period);
    c = band(c, a, d, 0.34, 0.03, ds, period);
    c = band(c, a, top, 0.07, 0.07, ds, period);
    // gold buckle strap tab on the boot cuff
    const tab = (1 - sstep(0.03, 0.045, Math.abs(((a + period) % period) - period * 0.5))) * (1 - sstep(0.02, 0.03, Math.abs(d - 0.19)));
    c = { c: mix3(c.c, GOLD, tab), h: c.h + 0.012 * tab, m: mix(c.m, 1, tab), r: mix(c.r, 0.3, tab) };
  } else if (base === 'Foot') {
    c = lea();
    // gold toe cap on the front (negative local z) and heel trim, tread at the sole
    const front = clamp((-p.q[2]) / (p.size[2] / 2), -1, 1);
    const g = TIER === 1 ? leather(a, yG, ds, period) : goldScales(a, yG, ds, period, 1); // toe trim stays gold on tier 4; plain leather on tier 1
    const kt = sstep(0.35, 0.5, front) * sstep(0.1 * Hh, 0.2 * Hh, d);
    c = { c: mix3(c.c, g.c, kt), h: mix(c.h, g.h, kt), m: mix(c.m, g.m, kt), r: mix(c.r, g.r, kt) };
    c = stitchLine(c, a, d, 0.45 * Hh, ds, period);
    if (TIER === 1) {
      // tier 1: paint a rounded toe onto the block foot: shade the front corners and the top front edge, and stitch a
      // curved toe-cap seam across the vamp
      const side = clamp(Math.abs(p.q[0]) / (p.size[0] / 2), 0, 1);
      const shade = Math.max(sstep(0.5, 1, front) * sstep(0.45, 1, side), 0.7 * sstep(0.55, 1, front) * sstep(0.7 * Hh, Hh, d));
      const seamD = Math.abs(front - (0.42 + 0.35 * side * side)) * (p.size[2] / 2);
      const seam = (1 - sstep(0.006, 0.012, seamD)) * sstep(0.2 * Hh, 0.3 * Hh, d);
      const dash = sstep(0.4, 0.55, Math.abs((((a / 0.05) % 1) + 1) % 1 - 0.5) * 2);
      const col = mix3(c.c.map((v) => v * (1 - 0.5 * shade)), LEATHER_HI, 0.25 * sstep(0.1, 0.45, front) * (1 - sstep(0.6, 0.9, front)) * (1 - side));
      c = { ...c, c: mix3(mix3(col, GOLD_LO, seam * 0.6), THREAD, seam * dash * 0.8), h: c.h - 0.006 * seam };
    }
    const sole = 1 - sstep(0.06 * Hh, 0.08 * Hh, d);
    const tread = sstep(0.3, 0.5, Math.abs((((a / 0.08) % 1) + 1) % 1 - 0.5) * 2);
    c = { c: mix3(c.c, SOLE, sole), h: c.h + 0.01 * sole * tread, m: 0, r: mix(c.r, 0.9, sole) };
    c = band(c, a, top, 0.04, 0.04, ds, period);
  } else if (name === 'UpperTorso') {
    // tier 1: leather under the leather cuirass, so the body corners that poke through its shell do not show as linen flecks
    c = TIER === 1 ? lea() : cloth();
    if (TIER !== 1) c = band(c, a, top, 0.06, 0.06, ds, period); // tier 1: no iron bands, all of it hides under the cuirass
    if (TIER !== 1) c = band(c, a, d, 0.05, 0.05, ds, period);
    c = stitchLine(c, a, d, 0.5, ds, period);
  } else {
    // LowerTorso: leather belt on top, quilted skirt cloth below, gold trim at the hem
    const cl = cloth();
    const l = lea();
    const k = sstep(Hh - 0.3, Hh - 0.27, d);
    c = { c: mix3(cl.c, l.c, k), h: mix(cl.h, l.h, k), m: 0, r: mix(cl.r, l.r, k) };
    c = stitchLine(c, a, d, Hh - 0.1, ds, period);
    c = stitchLine(c, a, d, Hh - 0.25, ds, period);
    c = band(c, a, d, Hh - 0.18, 0.035, ds, period);
    c = band(c, a, d, 0.05, 0.05, ds, period);
  }
  return c;
}

// ----- geometry / rasterizer
function loadPart(name) {
  const p = JSON.parse(readFileSync(join(geoDir, name + '.json'), 'utf8'));
  // yg0 + yl * ygs: avatar-space height of the part centre and how much it changes per local-Y stud
  const cf = p.cf; // [x,y,z, r00 r01 r02 r10 r11 r12 r20 r21 r22]
  p.yg0 = cf[1];
  p.ygs = cf[7]; // R[1][1]: world Y per local Y
  return p;
}
function getV(p, i) { return [p.v[3 * i], p.v[3 * i + 1], p.v[3 * i + 2]]; }
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

function bake(name) {
  SIZE = /Foot$/.test(name) ? 512 : 1024;
  const p = loadPart(name);
  const N = SIZE;
  const color = new Uint8Array(N * N * 4), normal = new Uint8Array(N * N * 3), metal = new Uint8Array(N * N), rough = new Uint8Array(N * N);
  const filled = new Uint8Array(N * N);
  const R = (p.size[0] + p.size[2]) / 4;
  const E = 0.004;
  for (let f = 0; f < p.f.length; f += 6) {
    const v0 = getV(p, p.f[f]), v1 = getV(p, p.f[f + 1]), v2 = getV(p, p.f[f + 2]);
    const uv = [0, 1, 2].map((i) => [p.uv[2 * p.f[f + 3 + i]] * N, p.uv[2 * p.f[f + 3 + i] + 1] * N]);
    const [A, B, C] = uv;
    const det = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
    if (Math.abs(det) < 1e-9) continue;
    // tangent frame from the uv gradients (T along +u, Bt along +v)
    const e1 = sub(v1, v0), e2 = sub(v2, v0);
    const du1 = B[0] - A[0], dv1 = B[1] - A[1], du2 = C[0] - A[0], dv2 = C[1] - A[1];
    const T = norm([(e1[0] * dv2 - e2[0] * dv1) / det, (e1[1] * dv2 - e2[1] * dv1) / det, (e1[2] * dv2 - e2[2] * dv1) / det]);
    const Bt = norm([(e2[0] * du1 - e1[0] * du2) / det, (e2[1] * du1 - e1[1] * du2) / det, (e2[2] * du1 - e1[2] * du2) / det]);
    const studsPerTexel = Math.hypot(...e1) / Math.max(1e-6, Math.hypot(du1, dv1));
    const ds = Math.max(0.0015, studsPerTexel);
    const minx = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]) - 1)), maxx = Math.min(N - 1, Math.ceil(Math.max(A[0], B[0], C[0]) + 1));
    const miny = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]) - 1)), maxy = Math.min(N - 1, Math.ceil(Math.max(A[1], B[1], C[1]) + 1));
    for (let y = miny; y <= maxy; y++) for (let x = minx; x <= maxx; x++) {
      const px = x + 0.5, py = y + 0.5;
      const l1 = ((px - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (py - A[1])) / det;
      const l2 = ((B[0] - A[0]) * (py - A[1]) - (px - A[0]) * (B[1] - A[1])) / det;
      const l0 = 1 - l1 - l2;
      const eps = -0.02;
      if (l0 < eps || l1 < eps || l2 < eps) continue;
      const q = [l0 * v0[0] + l1 * v1[0] + l2 * v2[0], l0 * v0[1] + l1 * v1[1] + l2 * v2[1], l0 * v0[2] + l1 * v1[2] + l2 * v2[2]];
      const th = Math.atan2(q[2], q[0]);
      const a = th * R;
      const yl = q[1];
      const pp = { ...p, q };
      const ev = (da, dy) => evalPart(name, a + da, yl + dy, pp, ds);
      const c0 = ev(0, 0);
      const ha = ev(E, 0).h, hy = ev(0, E).h;
      const ea = [-Math.sin(th), 0, Math.cos(th)], ey = [0, 1, 0];
      const sa = (ha - c0.h) / E, sy = (hy - c0.h) / E;
      const sT = sa * dot(T, ea) + sy * dot(T, ey);
      const sB = sa * dot(Bt, ea) + sy * dot(Bt, ey);
      const K = 4.0;
      let nx = -sT * K, ny = sB * K, nz = 1;
      const nl = Math.hypot(nx, ny, nz);
      nx /= nl; ny /= nl; nz /= nl;
      const i = y * N + x;
      color[i * 4] = clamp(c0.c[0], 0, 255); color[i * 4 + 1] = clamp(c0.c[1], 0, 255); color[i * 4 + 2] = clamp(c0.c[2], 0, 255); color[i * 4 + 3] = 255;
      normal[i * 3] = Math.round((nx * 0.5 + 0.5) * 255); normal[i * 3 + 1] = Math.round((ny * 0.5 + 0.5) * 255); normal[i * 3 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      metal[i] = Math.round(clamp(c0.m, 0, 1) * 255); rough[i] = Math.round(clamp(c0.r, 0, 1) * 255);
      filled[i] = 1;
    }
  }
  // bleed the island borders outward so bilinear filtering and mips never show background
  for (let pass = 0; pass < 8; pass++) {
    const add = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x;
      if (filled[i]) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
        const j = yy * N + xx;
        if (filled[j]) { add.push([i, j]); break; }
      }
    }
    for (const [i, j] of add) {
      color.copyWithin(i * 4, j * 4, j * 4 + 4); normal.copyWithin(i * 3, j * 3, j * 3 + 3); metal[i] = metal[j]; rough[i] = rough[j]; filled[i] = 1;
    }
  }
  // texels still empty (outside every island): neutral values
  for (let i = 0; i < N * N; i++) if (!filled[i]) { color[i * 4] = EMPTY[0]; color[i * 4 + 1] = EMPTY[1]; color[i * 4 + 2] = EMPTY[2]; color[i * 4 + 3] = 255; normal[i * 3] = 128; normal[i * 3 + 1] = 128; normal[i * 3 + 2] = 255; metal[i] = 0; rough[i] = 200; }
  writePng(join(outDir, name + '_color.png'), N, N, 6, color, 4);
  if (COLOR_ONLY) {
    if (TIER === 4 || TIER === 5 || TIER === 6 || TIER === 7 || TIER === 1) writePng(join(outDir, name + '_metal.png'), N, N, 0, metal, 1); // tier 4 and tier 1 (leather, not metal) always write it
    return;
  }
  writePng(join(outDir, name + '_normal.png'), N, N, 2, normal, 3);
  writePng(join(outDir, name + '_metal.png'), N, N, 0, metal, 1);
  writePng(join(outDir, name + '_rough.png'), N, N, 0, rough, 1);
}

// ----- PNG
const crcT = new Uint32Array(256);
for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
function writePng(path, w, h, colorType, data, ch) {
  const raw = Buffer.alloc((w * ch + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * ch + 1)] = 0; Buffer.from(data.buffer, data.byteOffset + y * w * ch, w * ch).copy(raw, y * (w * ch + 1) + 1); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = colorType;
  writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]));
}

for (const name of only.length ? only : PARTS) {
  if (!existsSync(join(geoDir, name + '.json'))) { console.log('missing', name); continue; }
  const t0 = Date.now();
  bake(name);
  console.log('baked', name, (Date.now() - t0) + 'ms');
}
