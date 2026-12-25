// 龍焰穿雲槍: code-authored low-poly mesh of art-src/dragon-spear/ref.png. Usage: node tools/make-dragon-spear.mjs [outDir]
// Writes one OBJ + GLB per colour group (shared weapon origin), dragon-spear.json and preview.png; exits 1 if a check fails.
// Studs, Y along the spear, dragon looks to +X, blade width in XY, symmetric in Z.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'art-src/dragon-spear';
mkdirSync(out, { recursive: true });
const { PI, sin, cos, min, max, abs, hypot, round, floor, ceil } = Math;
const TIP = 4.83, BUTT = -2.81, BUDGET = 500;

const GROUPS = {
  Gold: ['#F2B632', 'Metal'], BladeEdge: ['#FF6A14', 'SmoothPlastic'], BladeCore: ['#B5121B', 'SmoothPlastic'],
  Shaft: ['#2B2626', 'SmoothPlastic'], Flame: ['#FFC22E', 'SmoothPlastic'], Ribbon: ['#D4161C', 'SmoothPlastic'],
  Gem: ['#E0141E', 'Glass'], Glow: ['#FF4A0A', 'Neon'], Mouth: ['#7A0E12', 'SmoothPlastic'], Teeth: ['#FFF0CC', 'SmoothPlastic'],
  Pupil: ['#FFE93B', 'Neon'],
};

// ---- geometry kit. A "part" is a list of [group, a, b, c]; closed parts are wound outward.
const tris = [], parts = [];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const volume = (f) => f.reduce((s, t) => s + dot(t[1], cross(t[2], t[3])) / 6, 0);
const mz = (p) => [p[0], p[1], -p[2]];
/** Point traced on the sheet's side view (crop of ref.png at 165,145, 4x) with depth z. */
const P = (cx, cy, z = 0) => [(cx - 455) / 452, 4.453 - cy / 452, z];

function add(name, faces, closed = true) {
  if (closed && volume(faces) < 0) faces = faces.map(([g, a, b, c]) => [g, a, c, b]);
  parts.push({ name, faces, closed });
  tris.push(...faces);
}
/** Adds the part and its mirror image across the XY plane. */
function pair(name, faces, closed = true) {
  add(name + '+', faces, closed);
  add(name + '-', faces.map(([g, a, b, c]) => [g, mz(a), mz(c), mz(b)]), closed);
}
const fan = (g, ring) => ring.slice(2).map((_, i) => [g, ring[0], ring[i + 1], ring[i + 2]]);
/** Loft through rings of equal size; a ring of one point closes to a tip. */
function loft(g, rings) {
  const f = [];
  for (let s = 0; s + 1 < rings.length; s++) {
    const a = rings[s], b = rings[s + 1], n = max(a.length, b.length);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (b.length === 1) f.push([g, a[i], a[j], b[0]]);
      else if (a.length === 1) f.push([g, a[0], b[j], b[i]]);
      else f.push([g, a[i], a[j], b[j]], [g, a[i], b[j], b[i]]);
    }
  }
  if (rings[0].length > 2) f.push(...fan(g, [...rings[0]].reverse()));
  if (rings.at(-1).length > 2) f.push(...fan(g, rings.at(-1)));
  return f;
}
/** Tetrahedron a-b-c with apex d. */
const tet = (g, a, b, c, d) => [[g, a, b, c], [g, a, d, b], [g, b, d, c], [g, c, d, a]];
/** Octagonal prism (or n-gon) around the Y axis with corner radii rx, rz; flats face +-X and +-Z. */
function ring(y0, y1, rx, rz, n = 8, phase = PI / n) {
  const at = (y) => Array.from({ length: n }, (_, i) => [rx * cos(phase + i * 2 * PI / n), y, rz * sin(phase + i * 2 * PI / n)]);
  return loft('Gold', [at(y0), at(y1)]);
}
/** Ear clipping of a simple polygon in the XY plane; returns index triples, counter-clockwise. */
function earclip(pts) {
  const area = pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
  const idx = pts.map((_, i) => i);
  if (area < 0) idx.reverse();
  const c2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const res = [];
  while (idx.length > 3) {
    const n = idx.length;
    const k = idx.findIndex((v, i) => {
      const u = idx[(i + n - 1) % n], w = idx[(i + 1) % n], [a, b, c] = [pts[u], pts[v], pts[w]];
      return c2(a, b, c) > 1e-9 && !idx.some((q) => q !== u && q !== v && q !== w && c2(a, b, pts[q]) >= 0 && c2(b, c, pts[q]) >= 0 && c2(c, a, pts[q]) >= 0);
    });
    if (k < 0) throw new Error('earclip failed');
    res.push([idx[(k + n - 1) % n], idx[k], idx[(k + 1) % n]]);
    idx.splice(k, 1);
  }
  res.push([...idx]);
  return res;
}

// how far a point sits outside its parent part, measured sideways along Z
function gap(name, [x, y, z]) {
  let surf = -Infinity;
  for (const [, a, b, c] of parts.find((p) => p.name === name).faces) {
    const e = (p, q) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
    const w = [e(b, c), e(c, a), e(a, b)], area = w[0] + w[1] + w[2];
    if (abs(area) < 1e-9 || min(...w.map((v) => v / area)) < -1e-6) continue;
    surf = max(surf, (w[0] * a[2] + w[1] * b[2] + w[2] * c[2]) / area);
  }
  return abs(z) - surf;
}

// ---- flame blade: sharp edge at z=0, bevel up to the raised core (stepped lightning outline, two notches a side)
{
  // traced at 1.43 high (tip y 4.40), then stretched along Y from the lowest point up to TIP
  const tip = P(502, 0); tip[1] = 4.4;
  const base = P(0, 672)[1], k = (TIP - base) / (4.4 - base);
  const tall = (p) => [p[0], base + (p[1] - base) * k, p[2]];
  // clockwise from the tip: [outer x, outer y, core x, core y, core half thickness]
  const rows = [
    [502, null, 502, 140, 0.05], [622, 320, 560, 322, 0.1], [560, 430, 510, 425, 0.085], [634, 520, 566, 522, 0.11],
    [535, 672, 505, 625, 0.11], [390, 668, 438, 625, 0.11], [276, 472, 374, 490, 0.11], [392, 408, 455, 405, 0.085], [352, 312, 418, 314, 0.1],
  ];
  const o = rows.map((r) => (r[1] === null ? tip : P(r[0], r[1]))).map(tall);
  const c = rows.map((r) => tall(P(r[2], r[3], r[4])));
  const f = [];
  for (let i = 0; i < o.length; i++) {
    const j = (i + 1) % o.length;
    f.push(['BladeEdge', o[i], c[j], o[j]], ['BladeEdge', o[i], c[i], c[j]]);
    f.push(['BladeEdge', o[i], o[j], mz(c[j])], ['BladeEdge', o[i], mz(c[j]), mz(c[i])]);
  }
  for (const [a, b, d] of earclip(c)) f.push(['BladeCore', c[a], c[b], c[d]], ['BladeCore', mz(c[a]), mz(c[d]), mz(c[b])]);
  add('blade', f);
}

// ---- dragon head
/** Six-point cross section between a top and a bottom point of the side view: ridge, cheek (widest), underside. */
const hex = (top, bot, w, cheek = 0.5) => {
  const t = P(...top), b = P(...bot), m = [t[0] + (b[0] - t[0]) * cheek, t[1] + (b[1] - t[1]) * cheek];
  return [[t[0], t[1], w * 0.45], [m[0], m[1], w], [b[0], b[1], w * 0.55], [b[0], b[1], -w * 0.55], [m[0], m[1], -w], [t[0], t[1], -w * 0.45]];
};
add('skull', loft('Gold', [
  hex([292, 668], [345, 812], 0.14),
  hex([432, 612], [452, 778], 0.265, 0.4),
  hex([574, 545], [566, 648], 0.17, 0.45),
  hex([638, 578], [640, 628], 0.11),
]));
{ // lower jaw, ending in the chin point
  const sec = (top, bot, w) => { const t = P(...top), b = P(...bot); return [[t[0], t[1], w], [b[0], b[1], w * 0.6], [b[0], b[1], -w * 0.6], [t[0], t[1], -w]]; };
  add('jaw', loft('Gold', [sec([392, 735], [405, 845], 0.2), sec([535, 772], [590, 866], 0.165), [P(652, 768)]]));
}
{ // S neck: [left/lower outline point, right/upper outline point, half width]; flat face to the front of each bend
  const st = [[[398, 1190], [532, 1190], 0.12], [[440, 1108], [632, 1078], 0.165], [[418, 1078], [556, 962], 0.14], [[214, 976], [420, 936], 0.17], [[292, 778], [424, 772], 0.135]];
  add('neck', loft('Gold', st.map(([a, b, w]) => {
    const p = P(...a), q = P(...b), at = (u, z) => [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, z];
    return [at(0, 0), at(0.4, w), at(1, w * 0.55), at(1, -w * 0.55), at(0.4, -w)];
  })));
}
// swept-back mane: three blades a side, each with a ridge facing out
for (const [i, [top, bot, mid, tip, z0, z1]] of [
  [[345, 655], [335, 730], [300, 700], [96, 706], 0.11, 0.3],
  [[350, 735], [325, 828], [305, 782], [42, 862], 0.13, 0.36],
  [[300, 838], [290, 945], [262, 895], [88, 1036], 0.1, 0.28],
].entries()) pair('mane' + i, tet('Gold', P(...top, z0), P(...bot, z0), P(...mid, z1 + 0.04), P(...tip, z1)));
// angry brow: high at the back, falling toward the snout, its lower lip overhanging the eye
// its under faces are dark, so the gold brow stands out from the gold skull and the eye
{
  const under = P(440, 670, 0.2);
  for (let i = 1; i < 8; i++) {
    const u = i / 8, h = gap('skull', P(436 + 76 * u, 646 + 28 * u)) + 0.31 - 0.13 * u;
    if (h < 0.005) throw new Error(`brow edge sinks into the skull at ${u}: ${h.toFixed(3)}`);
  }
  pair('brow', loft('Gold', [[P(332, 614, 0.2)], [P(424, 602, 0.21), P(436, 646, 0.31), under], [P(512, 674, 0.18)]])
    .map((t) => (t.includes(under) && t.some((p) => p[2] === 0.31) ? ['Mouth', ...t.slice(1)] : t)));
}
{ // eyes: slanted almond with a flat raised top that is the pupil; a dark liner underneath
  // every eye point sits a set height above the skull facet under it, so nothing floats or sinks
  const on = (cx, cy, h) => P(cx, cy, gap('skull', P(cx, cy)) * -1 + h);
  const l = on(366, 662, 0.014), t = on(436, 642, 0.02), r = on(510, 667, 0.014), b = on(438, 703, 0.014);
  const m = on(416, 690, 0.014), mo = on(402, 697, 0.008), n = on(361, 673, 0.008); // on the cheek ridge, so the lower lid does not sink between l and b
  // a narrow slit, its top tilted so that it also shows from the front
  const L = on(428, 680, 0.062), T = on(450, 657, 0.048), R = on(466, 678, 0.028), B = on(440, 695, 0.042);
  const f = [];
  f.push(['Glow', l, m, B], ['Glow', m, b, B], ['Glow', l, B, L]);
  for (const [p, q, P1, Q1] of [[b, r, B, R], [r, t, R, T], [t, l, T, L]]) f.push(['Glow', p, q, Q1], ['Glow', p, Q1, P1]);
  f.push(['Pupil', L, B, R], ['Pupil', L, R, T], ['Glow', l, t, r], ['Glow', l, r, m], ['Glow', m, r, b]);
  pair('eye', f);
  const lo = on(342, 662, 0.008), bo = on(438, 718, 0.008), ro = on(530, 668, 0.008);
  const liner = [[l, lo, n], [l, n, mo], [l, mo, m], [m, mo, bo], [m, bo, b], [b, bo, ro], [b, ro, r]].map((v) => {
    if (cross(sub(v[1], v[0]), sub(v[2], v[0]))[2] < 0) v.reverse();
    return ['Mouth', ...v];
  });
  pair('eyeLiner', liner, false);
}
{ // mouth interior: a dark wedge between the jaws
  const o = [[430, 752], [582, 630], [528, 720], [616, 784]];
  const z = [0.11, 0.11, 0.11, 0.045]; // the front lower corner is narrowed to stay inside the jaw
  add('mouth', loft('Mouth', [o.map((p, i) => P(...p, z[i])), o.map((p, i) => P(...p, -z[i]))]));
}
// fangs: [base front, base back, tip, z of the base, z of the tip]; roots are buried in the jaws
const roots = [];
for (const [i, [a, b, t, z, zt]] of [
  [[630, 624], [606, 627], [620, 692], 0.065, 0.11], [[526, 672], [502, 700], [530, 718], 0.132, 0.15],
  [[620, 783], [598, 786], [608, 724], 0.045, 0.095], [[545, 778], [520, 777], [534, 738], 0.14, 0.14],
].entries()) {
  const root = [P(...a, z), P(...b, z), P((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, max(0.005, z - 0.085))];
  roots.push([i < 2 ? 'skull' : 'jaw', root]);
  pair('tooth' + i, tet('Teeth', ...root, P(...t, zt)));
}

// ---- collar: two octagonal rings and a diamond gem in a gold frame front and back
add('collarTop', ring(1.69, 1.875, 0.275, 0.195));
add('collarLow', ring(1.45, 1.61, 0.18, 0.16));
{
  const y = 1.775, d = (w, h, z) => [[0, y + h, z], [-w, y, z], [0, y - h, z], [w, y, z]];
  const back = d(0.15, 0.23, 0.16), lip = d(0.092, 0.142, 0.235), apex = [0, y, 0.285], f = fan('Gold', [...back].reverse());
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    f.push(['Gold', back[i], back[j], lip[j]], ['Gold', back[i], lip[j], lip[i]], ['Gem', lip[i], lip[j], apex]);
  }
  pair('collarGem', f);
}

// ---- ribbons: each side one forked ribbon (upper and lower tail) trailing to -X
for (const [i, pts] of [
  [[-0.06, 1.72, 0.08], [-0.07, 1.61, 0.08], [-0.85, 1.12, 0.33], [-0.98, 1.37, 0.3]],
  [[-0.06, 1.60, 0.06], [-0.07, 1.49, 0.06], [-0.55, 0.92, 0.22], [-0.74, 1.03, 0.2]],
].entries()) {
  const [a, b, e, m] = pts;
  const front = [['Ribbon', a, m, b], ['Ribbon', m, e, b]];
  pair('ribbon' + i, [...front, ...front.map(([g, p, q, r]) => [g, p, r, q])], false);
}

// ---- shaft: hexagonal, 0.17 across flats, flats facing +-Z
const APO = 0.085, R = APO / cos(PI / 6);
{
  const at = (y) => Array.from({ length: 6 }, (_, i) => [R * cos(i * PI / 3), y, R * sin(i * PI / 3)]);
  add('shaft', loft('Shaft', [at(-2.15), at(1.72)]));
}
// flame marks, lying on the facets. facet = angle of its normal; points are [u across the facet -1..1, y]
function mark(facet, pts, faces) {
  const n = [cos(facet), 0, sin(facet)], s = [sin(facet), 0, -cos(facet)];
  const at = ([u, y]) => [n[0] * (APO + 0.004) + s[0] * u * R / 2, y, n[2] * (APO + 0.004) + s[2] * u * R / 2];
  const f = faces.map((t) => {
    const v = t.map((k) => at(pts[k]));
    if (dot(cross(sub(v[1], v[0]), sub(v[2], v[0])), n) < 0) v.reverse();
    return ['Flame', ...v];
  });
  pair('mark', f, false);
}
// three tongues of fire, each sweeping up across three facets (as on the sheet)
const D30 = PI / 6;
for (const [y, h] of [[0.5, 0.95], [-0.57, 0.95], [-1.52, 0.82]]) {
  mark(5 * D30, [[-0.3, y], [1, y + 0.16 * h], [1, y + 0.48 * h]], [[0, 1, 2]]);
  mark(3 * D30, [[-1, y + 0.16 * h], [1, y + 0.45 * h], [1, y + 0.76 * h], [-1, y + 0.48 * h]], [[0, 1, 2], [0, 2, 3]]);
  mark(D30, [[-1, y + 0.45 * h], [0.25, y + h], [-1, y + 0.76 * h]], [[0, 1, 2]]);
}

// ---- lower ring and butt
add('lowerRing', ring(-1.82, -1.625, 0.15, 0.14, 6, 0));
add('buttRing', ring(-2.25, -2.02, 0.21, 0.19, 6, 0));
const BM = -2.42, BX = 0.235, BZ = 0.15;
add('buttCone', loft('Gold', [[[0, -2.16, 0]], [[BX, BM, 0], [BX * 0.45, BM, BZ], [-BX * 0.45, BM, BZ], [-BX, BM, 0], [-BX * 0.45, BM, -BZ], [BX * 0.45, BM, -BZ]], [[0, BUTT, 0]]]));
{
  const top = [0, -2.25, 0.1], left = [-0.12, BM - 0.02, 0.145], bot = [0, -2.68, 0.06], right = [0.12, BM - 0.02, 0.145], apex = [0, BM - 0.02, 0.23];
  pair('buttGem', [['Gem', top, left, apex], ['Gem', left, bot, apex], ['Gem', bot, right, apex], ['Gem', right, top, apex], ['Gem', top, bot, left], ['Gem', top, right, bot]]);
}

// ---- checks
const errors = [], check = (ok, msg) => { if (!ok) errors.push(msg); };
const key = (p) => p.map((v) => (round(v * 1e5) / 1e5 || 0).toFixed(5)).join(',');
check(tris.length <= BUDGET, `total ${tris.length} > ${BUDGET}`);
const allY = tris.flatMap((t) => t.slice(1).map((p) => p[1]));
check(abs(max(...allY) - TIP) < 1e-6, `tip y ${max(...allY)}`);
check(abs(min(...allY) - BUTT) < 1e-6, `butt y ${min(...allY)}`);
check(tris.every(([, a, b, c]) => hypot(...cross(sub(b, a), sub(c, a))) > 1e-5), 'degenerate triangle');
for (const { name, faces, closed } of parts) {
  if (!closed) continue;
  const edges = new Map();
  for (const [, a, b, c] of faces) for (const [p, q] of [[a, b], [b, c], [c, a]]) edges.set(key(p) + '>' + key(q), (edges.get(key(p) + '>' + key(q)) ?? 0) + 1);
  const bad = [...edges].filter(([e, n]) => n !== 1 || edges.get(e.split('>').reverse().join('>')) !== 1).length;
  check(bad === 0, `${name}: ${bad} open or misordered edges`);
  check(volume(faces) > 1e-7, `${name}: volume not positive`);
}
const verts = new Set(tris.flatMap(([g, ...v]) => v.map((p) => g + key(p))));
check(tris.every(([g, ...v]) => v.every((p) => verts.has(g + key(mz(p))))), 'not Z symmetric');
check(tris.every(([g, ...v]) => g === 'Shaft' || g === 'Flame' || max(...v.map((p) => p[1])) < -1.6 || min(...v.map((p) => p[1])) > 0.9), 'grip zone not clear');
check(Object.keys(GROUPS).every((g) => tris.some((t) => t[0] === g)), 'empty group');

{
  const worst = max(...roots.flatMap(([n, pts]) => pts.map((p) => gap(n, p))));
  console.log('largest tooth root gap', worst.toFixed(4));
  check(worst <= 0.01, `tooth root outside jaw by ${worst}`);
  const mouth = parts.find((p) => p.name === 'mouth').faces.flatMap((t) => t.slice(1));
  const front = [P(582, 630)[0], P(616, 784)[0]]; // the two corners at the lips; the others are the open throat
  const mg = max(...mouth.filter((p) => front.includes(p[0])).map((p) => min(gap('skull', p), gap('jaw', p))));
  console.log('largest mouth corner gap', mg.toFixed(4));
  check(mg <= 0.01, `mouth corner outside jaws by ${mg}`);
  const eye = parts.find((p) => p.name === 'eyeLiner+').faces.flatMap((t) => t.slice(1));
  const eg = max(...eye.map((p) => gap('skull', p)));
  console.log('largest eye edge gap', eg.toFixed(4));
  check(eg <= 0.025, `eye floats ${eg} off the skull`);
}

// ---- export
function glb(name, colour, pos, nor) {
  const bin = Buffer.alloc(pos.length * 4 * 2);
  [...pos, ...nor].forEach((v, i) => bin.writeFloatLE(v, i * 4));
  const axis = (k) => pos.filter((_, i) => i % 3 === k).map(Math.fround);
  const lin = [1, 3, 5].map((i) => (parseInt(colour.slice(i, i + 2), 16) / 255) ** 2.2);
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name }],
    meshes: [{ name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, material: 0 }] }],
    materials: [{ name, pbrMetallicRoughness: { baseColorFactor: [...lin, 1], metallicFactor: 0, roughnessFactor: 0.6 } }],
    accessors: [0, 1].map((i) => ({ bufferView: i, componentType: 5126, count: pos.length / 3, type: 'VEC3', ...(i ? {} : { min: [0, 1, 2].map((k) => min(...axis(k))), max: [0, 1, 2].map((k) => max(...axis(k))) }) })),
    bufferViews: [0, 1].map((i) => ({ buffer: 0, byteOffset: i * pos.length * 4, byteLength: pos.length * 4, target: 34962 })),
    buffers: [{ byteLength: bin.length }],
  };
  let text = JSON.stringify(json);
  text += ' '.repeat((4 - (text.length % 4)) % 4);
  const u32 = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeUInt32LE(x, i * 4)); return b; };
  return Buffer.concat([u32(0x46546c67, 2, 28 + text.length + bin.length, text.length, 0x4e4f534a), Buffer.from(text), u32(bin.length, 0x004e4942), bin]);
}
const manifest = { name: '龍焰穿雲槍', units: 'studs', tipY: TIP, buttY: BUTT, triangles: tris.length, groups: [] };
for (const [name, [colour, material]] of Object.entries(GROUPS)) {
  const list = tris.filter((t) => t[0] === name), pos = [], nor = [];
  let obj = `# 龍焰穿雲槍 ${name} ${colour}\no ${name}\n`;
  list.forEach(([, ...v], i) => {
    const n = unit(cross(sub(v[1], v[0]), sub(v[2], v[0])));
    for (const p of v) { pos.push(...p); nor.push(...n); obj += `v ${p.map((x) => x.toFixed(5)).join(' ')}\n`; }
    obj += `vn ${n.map((x) => x.toFixed(5)).join(' ')}\nf ${[1, 2, 3].map((k) => `${i * 3 + k}//${i + 1}`).join(' ')}\n`;
  });
  writeFileSync(`${out}/${name}.obj`, obj);
  writeFileSync(`${out}/${name}.glb`, glb(name, colour, pos, nor));
  const range = [0, 1, 2].map((k) => { const v = pos.filter((_, i) => i % 3 === k); return [min(...v), max(...v)]; });
  const r4 = (x) => round(x * 1e4) / 1e4;
  manifest.groups.push({ name, colour, material, triangles: list.length, size: range.map(([a, b]) => r4(b - a)), center: range.map(([a, b]) => r4((a + b) / 2)) });
}
writeFileSync(`${out}/dragon-spear.json`, JSON.stringify(manifest, null, 2) + '\n');

// ---- preview: orthographic z-buffer, flat shading, 2x supersampling
const W = 2250, H = 1300, SS = 2, BG = [236, 227, 214];
const img = new Float64Array(W * SS * H * SS * 3), depth = new Float64Array(W * SS * H * SS).fill(-Infinity);
for (let i = 0; i < img.length; i++) img[i] = BG[i % 3];
const LIGHT = unit([-0.35, 0.6, 0.72]);
const rotY = (a) => (p) => [p[0] * cos(a) + p[2] * sin(a), p[1], -p[0] * sin(a) + p[2] * cos(a)];
const rotZ = (a) => (p) => [p[0] * cos(a) - p[1] * sin(a), p[0] * sin(a) + p[1] * cos(a), p[2]];
/** rect [x, y, w, h]; view maps model to camera space (camera looks along -z); centre in camera space. */
function render([x0, y0, w, h], view, [cx, cy], scale) {
  for (const [g, ...v] of tris) {
    const q = v.map(view), n = unit(cross(sub(q[1], q[0]), sub(q[2], q[0])));
    if (n[2] <= 0) continue;
    const base = [1, 3, 5].map((i) => parseInt(GROUPS[g][0].slice(i, i + 2), 16));
    const lit = g === 'Glow' || g === 'Pupil' ? 1.1 : 0.5 + 0.62 * max(0, dot(n, LIGHT));
    const s = q.map((p) => [(x0 + w / 2 + (p[0] - cx) * scale) * SS, (y0 + h / 2 - (p[1] - cy) * scale) * SS, p[2]]);
    const e = (a, b, x, y) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    const area = e(s[0], s[1], s[2][0], s[2][1]);
    if (abs(area) < 1e-9) continue;
    for (let y = max(y0 * SS, floor(min(...s.map((p) => p[1])))); y <= min((y0 + h) * SS - 1, ceil(max(...s.map((p) => p[1])))); y++)
      for (let x = max(x0 * SS, floor(min(...s.map((p) => p[0])))); x <= min((x0 + w) * SS - 1, ceil(max(...s.map((p) => p[0])))); x++) {
        const b = [e(s[1], s[2], x + 0.5, y + 0.5) / area, e(s[2], s[0], x + 0.5, y + 0.5) / area, e(s[0], s[1], x + 0.5, y + 0.5) / area];
        if (min(...b) < -1e-9) continue;
        const z = b[0] * s[0][2] + b[1] * s[1][2] + b[2] * s[2][2], i = y * W * SS + x;
        if (z <= depth[i]) continue;
        depth[i] = z;
        for (let k = 0; k < 3; k++) img[i * 3 + k] = min(255, base[k] * lit);
      }
  }
}
const side = (p) => p, front = rotY(-PI / 2), back = rotY(PI / 2);
const sheet = (p) => rotZ(-32 * PI / 180)(rotY(-18 * PI / 180)(p));
const all = tris.flatMap((t) => t.slice(1));
/** Frames the selected model points inside the rect so nothing is cut off. */
function fit(rect, view, keep = () => true, zoom = 0.94) {
  const q = all.filter(keep).map(view), range = [0, 1].map((k) => [min(...q.map((p) => p[k])), max(...q.map((p) => p[k]))]);
  const scale = zoom * min(rect[2] / (range[0][1] - range[0][0]), rect[3] / (range[1][1] - range[1][0]));
  render(rect, view, range.map(([a, b]) => (a + b) / 2), scale);
}
const head = (p) => p[1] > 1.4, butt = (p) => p[1] < -1.5, eyeArea = (p) => p[0] > -0.3 && p[0] < 0.2 && p[1] > 2.68 && p[1] < 3.16;
fit([0, 0, 300, 1300], side);
fit([300, 0, 200, 1300], front);
fit([500, 0, 800, 760], sheet, (p) => p[1] > 0.6);
fit([1300, 0, 300, 660], front, head);
fit([1600, 0, 300, 660], back, head);
fit([500, 760, 540, 540], side, eyeArea, 1);
fit([1040, 760, 540, 540], sheet, eyeArea, 0.8);
fit([1600, 660, 300, 420], side, butt);
fit([1900, 0, 350, 660], front, eyeArea, 1);
const px = (n) => n / (TIP - BUTT), mid = (TIP + BUTT) / 2;
render([1590, 1100, 70, 180], side, [-0.2, mid], px(120));
render([1660, 1100, 60, 180], front, [0, mid], px(120));
render([1720, 1100, 110, 180], sheet, sheet([0, mid, 0]), px(120));
render([1830, 1100, 70, 180], side, [-0.2, mid], px(170));
{
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 3; k++) {
    let s = 0;
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) s += img[((y * SS + j) * W * SS + x * SS + i) * 3 + k];
    raw[y * (W * 3 + 1) + 1 + x * 3 + k] = round(s / (SS * SS));
  }
  const T = new Uint32Array(256).map((_, k) => { let c = k; for (let q = 0; q < 8; q++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = ~0; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(H, 4); h[8] = 8; h[9] = 2;
  writeFileSync(`${out}/preview.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}

console.table(manifest.groups.map((g) => ({ group: g.name, tris: g.triangles, size: g.size.join(' x '), center: g.center.join(', ') })));
console.log('total triangles', tris.length);
if (errors.length) { console.error('FAIL\n' + errors.join('\n')); process.exit(1); }
console.log('checks PASS');
