// Builds src/client/swordClip.ts: the five-cut sword combo as joint rotations, from the key poses read off the user's video
// (scratch-shots/sword-ref/key-angles.json). The clip is one loop of 105 rows (60 per second): cut n starts at row 21(n-1),
// lands 7 rows later and is ready for the next at 21n. Arms are solved so that the sword stays rigid in the fist.
// Solver order of priority: joint limits and no penetration, then the arm directions (and so the hand positions) as keyed,
// then the blade direction (tighter at the contacts).
// Usage: node tools/build-sword-clip.mjs [--no-sheets]   (prints the numeric check, writes scratch-shots/sword-ref/fix2-*.jpg)
//   BASE=<older swordClip.ts> also prints that clip's deviations from the same keys. SHEETS=<name> changes the sheet prefix.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REF = path.join(ROOT, 'scratch-shots/sword-ref');
const PY = process.env.PYTHON || 'C:/Users/Johnny/OpenAver/python/python.exe';
const D = Math.PI / 180, FPS = 60, N = 105, PER = 21, LEAD = 7, FLOOR = -3, ANKLE = .252, L1 = .822, L2 = .926;
/** Sword from the fist to the tip (studs, default R15). */
const BLADE = 4;
/** Fixed grip: the blade leans this far from square to the forearm toward the forearm's own direction. */
const GAMMA = Number(process.env.GAMMA || 34) * D;
const G_HAND = [0, -Math.sin(GAMMA), -Math.cos(GAMMA)], E_HAND = [0, -Math.cos(GAMMA), Math.sin(GAMMA)];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mod = i => ((i % N) + N) % N;

// ---------------- math ----------------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k], lerp = (a, b, t) => add(mul(a, 1 - t), mul(b, t));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.hypot(...a), unit = a => mul(a, 1 / (len(a) || 1));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const angle = (a, b) => Math.acos(clamp(dot(a, b), -1, 1));
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const conj = q => [-q[0], -q[1], -q[2], q[3]];
const qrot = (q, v) => { const t = mul(cross(q, v), 2); return add(add(v, mul(t, q[3])), cross(q, t)); };
const axisQ = (a, t) => { const s = Math.sin(t / 2); return [a[0] * s, a[1] * s, a[2] * s, Math.cos(t / 2)]; };
const qx = a => axisQ([1, 0, 0], a), qy = a => axisQ([0, 1, 0], a), qz = a => axisQ([0, 0, 1], a);
const qang = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])));
function fromTo(a, b) {
  const c = dot(a, b);
  if (c < -.99999) return [...unit(cross(a, Math.abs(a[0]) < .9 ? [1, 0, 0] : [0, 1, 0])), 0];
  const q = [...cross(a, b), 1 + c], n = Math.hypot(...q);
  return q.map(v => v / n);
}
function fromAxes(x, y, z) {
  const t = x[0] + y[1] + z[2];
  let q;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; }
  else if (x[0] > y[1] && x[0] > z[2]) { const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2; q = [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  else if (y[1] > z[2]) { const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2; q = [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
  else { const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2; q = [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s]; }
  return q;
}
const dirOf = ([az, el]) => [Math.sin(az * D) * Math.cos(el * D), Math.sin(el * D), -Math.cos(az * D) * Math.cos(el * D)];
function slerpDir(a, b, t) {
  const q = fromTo(a, b), w = 2 * Math.acos(clamp(q[3], -1, 1));
  return w < 1e-4 ? a : qrot(axisQ(unit(q.slice(0, 3)), w * t), a);
}

// ---------------- keys and timeline ----------------
const DATA = new Map(JSON.parse(fs.readFileSync(path.join(REF, 'key-angles.json'))).map(k => [k.f, k]));
const mix = (a, b, t) => typeof a === 'number' ? a + (b - a) * t : Array.isArray(a) ? a.map((v, i) => mix(v, b[i], t)) : a;
/** Frames between two keys (the contacts), with the blade read off the path pose-reading.md describes. */
function between(f, a, b, blade) {
  const A = DATA.get(a), B = DATA.get(b), t = (f - a) / (b - a), out = { f };
  for (const k in A) out[k] = mix(A[k], B[k], t);
  out.blade = blade;
  DATA.set(f, out);
}
between(60, 57, 64, [-90, 65]);
between(191, 189, 196, [15, 0]);
// The video holds the f228 pose up to f233 and chops right after it: the whole pose is repeated, and the cut lands one row late.
DATA.set(233, { ...DATA.get(228), f: 233 });

/** [source frame, rows after the contact of the cut before it]; each list ends on the next contact. */
const SEGMENTS = [
  [[82, 0], [84, 2], [93, 5], [104, 10], [117, 18], [119, 21]],
  [[120, 1.5], [128, 5], [133, 8], [140, 12], [144, 16], [148, 17.8], [153, 19.7], [154, 21]],
  [[156, 2], [169, 7], [181, 13], [184, 16], [189, 19], [191, 21]],
  [[196, 4], [204, 8], [214, 10], [219, 13], [228, 16], [233, 18]],
  [[234, 1], [241, 4], [269, 7], [285, 10], [57, 12], [60, 13.3], [64, 14.8], [77, 17.2], [80, 19.2]],
];
const KEYS = [];
SEGMENTS.forEach((s, i) => s.forEach(([f, at]) => KEYS.push({ t: Math.round(LEAD + PER * i + at), f, k: DATA.get(f) })));
for (const key of KEYS) key.t %= N;
KEYS.sort((a, b) => a.t - b.t);
const contacts = [0, 1, 2, 3, 4].map(i => LEAD + PER * i);

function around(row) {
  let i = KEYS.length - 1;
  for (let j = 0; j < KEYS.length; j++) if (KEYS[j].t <= row) i = j;
  const a = i, b = (i + 1) % KEYS.length;
  const span = mod(KEYS[b].t - KEYS[a].t) || N, u = mod(row - KEYS[a].t) / span;
  return { a, b, u, span };
}
/** Periodic monotone cubic through the keys. */
function curve(row, get) {
  const { a, b, u, span } = around(row), K = KEYS.length;
  const at = i => get(KEYS[(i + K) % K].k), gap = i => mod(KEYS[(i + 1 + K) % K].t - KEYS[(i + K) % K].t) || 1;
  const slope = i => { const d0 = (at(i) - at(i - 1)) / gap(i - 1), d1 = (at(i + 1) - at(i)) / gap(i); return d0 * d1 <= 0 ? 0 : 2 * d0 * d1 / (d0 + d1); };
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * at(a) + (u3 - 2 * u2 + u) * span * slope(a) + (-2 * u3 + 3 * u2) * at(b) + (u3 - u2) * span * slope(a + 1);
}
const dirCurve = (row, name) => { const { a, b, u } = around(row); return slerpDir(dirOf(KEYS[a].k[name]), dirOf(KEYS[b].k[name]), u); };
const srcAt = row => { const { a, b, u } = around(row); const [p, q] = [KEYS[a].f, KEYS[b].f]; return q < p ? (u < .5 ? p : q) : p + (q - p) * u; };
/** 0..1: how far both hands are on the hilt. */
const rawTwo = Array.from({ length: N }, (_, r) => { const f = srcAt(r); return f >= 213 && f <= 277 ? 1 : 0; });
const twoHand = rawTwo.map((_, r) => [-2, -1, 0, 1, 2].reduce((s, d) => s + rawTwo[mod(r + d)], 0) / 5);

// ---------------- torso ----------------
const TORSO = Array.from({ length: N }, (_, r) => {
  const chest = curve(r, k => k.chestYaw), lean = curve(r, k => k.lean), side = curve(r, k => k.side);
  // The waist cannot turn further than this: the hips come along.
  const hip = clamp(curve(r, k => k.hipYaw), chest - 80, chest + 80);
  const head = curve(r, k => k.headYaw);
  const R = qmul(qy(hip * D), qx(-lean * .3 * D));
  const U = qmul(qmul(qy(chest * D), qx(-lean * D)), qz(-side * D));
  let neck = qmul(conj(U), qmul(qy(clamp(head, chest - 75, chest + 75) * D), qx(-lean * .15 * D)));
  if (neck[3] < 0) neck = neck.map(v => -v);
  return { chest, hip, lean, R, U, waist: qmul(conj(R), U), neck };
});

// ---------------- feet and pelvis ----------------
const UNIT = 1.8;
const footAt = (k, side) => { const p = k[side + 'Foot']; return [p[0] * UNIT, p[1] * UNIT, -p[2] * UNIT]; };
/** A foot stays where it stands until a key wants it more than 0.3 studs away; then it lifts and travels there. */
function footTrack(side) {
  let planted = footAt(KEYS[0].k, side);
  const steps = [];
  for (let round = 0; round < 2; round++) for (let i = 1; i <= KEYS.length; i++) {
    const key = KEYS[i % KEYS.length], want = footAt(key.k, side);
    if (Math.hypot(want[0] - planted[0], want[2] - planted[2]) <= .3) continue;
    const end = key.t, span = Math.max(mod(key.t - KEYS[i - 1].t), 7);
    if (round === 1) steps.push({ start: mod(end - span), span, from: planted, to: want });
    planted = want;
  }
  // Steps that would overlap: the later one starts where the earlier one lands.
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i], prev = steps[(i + steps.length - 1) % steps.length];
    const into = mod(s.start - prev.start);
    if (steps.length > 1 && into < prev.span) { const cut = prev.span - into; s.start = mod(s.start + cut); s.span = Math.max(s.span - cut, 5); }
  }
  return Array.from({ length: N }, (_, r) => {
    const yaw = curve(r, k => k[side[0] + 'FootYaw']);
    let pos = steps.length ? null : planted, best = N + 1;
    for (const s of steps) {
      const d = mod(r - s.start);
      if (d < s.span) {
        const u = d / s.span, e = u * u * (3 - 2 * u), p = lerp(s.from, s.to, e);
        return { x: p[0], z: p[2], lift: .18 * Math.sin(Math.PI * u), yaw, planted: false };
      }
      if (d - s.span < best) { best = d - s.span; pos = s.to; }
    }
    return { x: pos[0], z: pos[2], lift: 0, yaw, planted: true };
  });
}
const FEET = [footTrack('r'), footTrack('l')];
const hipAt = (R, o, k) => add(add([0, -.8, 0], o), qrot(R, [k ? -.5 : .5, -.2, 0]));
const ankleOf = ft => [ft.x, FLOOR + ANKLE + ft.lift, ft.z];
let ROOTS = TORSO.map((t, r) => {
  const knee = (curve(r, k => k.rKnee) + curve(r, k => k.lKnee)) / 2;
  const drop = Math.max((L1 + L2) * (1 - Math.cos(knee * D / 2)), -curve(r, k => k.pelvis[1]) * UNIT, 0);
  return [curve(r, k => k.pelvis[0]) * UNIT, -drop, -curve(r, k => k.pelvis[2]) * UNIT];
});
function reach(r, o) {
  o = o.slice();
  for (let it = 0; it < 80; it++) {
    let worst = 0;
    for (let k = 0; k < 2; k++) {
      const dv = sub(ankleOf(FEET[k][r]), hipAt(TORSO[r].R, o, k)), d = len(dv), max = L1 + L2 - .04;
      if (d <= max) continue;
      worst = Math.max(worst, d - max);
      const hz = Math.hypot(dv[0], dv[2]), need = Math.sqrt(Math.max(0, max * max - dv[1] * dv[1]));
      if (hz > need && it < 25) { o[0] += dv[0] / hz * (hz - need) * .5; o[2] += dv[2] / hz * (hz - need) * .5; o[1] -= (d - max) * .3; }
      else o[1] -= (d - max) * .8;
    }
    if (worst < 1e-3) break;
  }
  return o;
}
ROOTS = ROOTS.map((o, r) => reach(r, o));
for (let pass = 0; pass < 5; pass++) ROOTS = ROOTS.map((o, r) => reach(r, mul(add(add(ROOTS[mod(r - 1)], mul(o, 2)), ROOTS[mod(r + 1)]), .25)));
function legJoints(r, k) {
  const ft = FEET[k][r], R = TORSO[r].R, hip = hipAt(R, ROOTS[r], k);
  const dv = sub(ankleOf(ft), hip), d = clamp(len(dv), .5, L1 + L2 - 1e-4), n = unit(dv);
  const b = Math.acos(clamp((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1)), al = Math.atan2(L2 * Math.sin(b), L1 + L2 * Math.cos(b));
  // The knee points the way the foot points, flared a little outward. The thigh's frame is built from the leg's own plane,
  // so it cannot flip when the thigh passes the direction of the foot.
  const fwd = [-Math.sin(ft.yaw * D), 0, -Math.cos(ft.yaw * D)], out = mul([Math.cos(ft.yaw * D), 0, -Math.sin(ft.yaw * D)], k ? -1 : 1);
  const pole = add(fwd, mul(out, .25)), fp = unit(sub(pole, mul(n, dot(pole, n))));
  const t = add(mul(n, Math.cos(al)), mul(fp, Math.sin(al)));
  const z = sub(mul(n, Math.sin(al)), mul(fp, Math.cos(al))), y = mul(t, -1);
  const th = fromAxes(cross(y, z), y, z), sh = qmul(th, qx(-b));
  const knee = add(hip, mul(t, L1)), ankle = add(knee, mul(qrot(sh, [0, -1, 0]), L2));
  return { q: [qmul(conj(R), th), qx(-b), qmul(conj(sh), qy(ft.yaw * D))], hip, knee, ankle };
}
const LEGS = TORSO.map((_, r) => [legJoints(r, 0), legJoints(r, 1)]);
// A nearly straight leg bends a lot for a small move: spread any turn past 42 degrees in one row over its neighbours.
const towards = (a, b, t) => { const s = dot4(a, b) < 0 ? -1 : 1, q = a.map((v, i) => v * (1 - t) + s * b[i] * t), n = Math.hypot(...q); return q.map(v => v / n); };
const dot4 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
for (let pass = 0; pass < 12; pass++) for (let r = 0; r < N; r++) for (let k = 0; k < 2; k++) for (let j = 0; j < 3; j++) {
  const a = LEGS[r][k].q[j], b = LEGS[mod(r + 1)][k].q[j], turn = qang(a, b);
  if (turn <= 42 * D) continue;
  const t = (turn - 41 * D) / turn / 2;
  LEGS[r][k].q[j] = towards(a, b, t);
  LEGS[mod(r + 1)][k].q[j] = towards(b, a, t);
}

// ---------------- body shapes for the arm solver ----------------
const BODY = TORSO.map((t, r) => {
  const lower = add([0, -.8, 0], ROOTS[r]);
  const waistAt = add(lower, qrot(t.R, [0, .2, 0]));
  const upper = add(waistAt, qrot(t.U, [0, .8, 0]));
  const neckAt = add(upper, qrot(t.U, [0, .8, 0]));
  const head = add(neckAt, qrot(qmul(t.U, t.neck), [0, .5, 0]));
  const sh = [0, 1].map(k => add(upper, qrot(t.U, [k ? -1.5 + .5 : 1.5 - .5, .563, 0])));
  // Upper arm frame: C0 is the shoulder on the torso, C1 the same point on the arm.
  const pivot = [0, 1].map(k => add(sh[k], [0, 0, 0]));
  return { lower, upper, head, sh: pivot, inv: conj(t.U), invL: conj(t.R) };
});
const boxDepth = (p, c, inv, half) => { const v = qrot(inv, sub(p, c)); return Math.max(0, Math.min(half[0] - Math.abs(v[0]), half[1] - Math.abs(v[1]), half[2] - Math.abs(v[2]))); };
function segDepth(p, a, b, r) {
  const ab = sub(b, a), t = clamp(dot(sub(p, a), ab) / (dot(ab, ab) || 1), 0, 1);
  return Math.max(0, r - len(sub(p, add(a, mul(ab, t)))));
}
/** How deep a point sits in head, torso or legs (studs), and the floor. */
function inside(p, r, legs = true) {
  const b = BODY[r];
  let d = Math.max(.66 - len(sub(p, b.head)), boxDepth(p, b.upper, b.inv, [1.05, .85, .55]), boxDepth(p, b.lower, b.invL, [1.05, .25, .55]), 0);
  if (legs) for (const g of LEGS[r]) d = Math.max(d, segDepth(p, g.hip, g.knee, .5), segDepth(p, g.knee, g.ankle, .5));
  return d;
}

// ---------------- arms ----------------
// v = [ux, uy, uz (upper arm in the torso frame), roll, elbow, forearm twist, wrist bend x, wrist bend z]
const DOWN = [0, -1, 0], WRIST_FREE = 30 * D, WRIST_SOFT = 40 * D, WRIST_MAX = 44.5 * D, TWIST_SOFT = 45 * D, TWIST_MAX = 75 * D;
const REFS = [1, -1].map(s => { const u0 = unit([s * .5, -.35, -.8]); return { u0, x0: qrot(fromTo(DOWN, u0), [1, 0, 0]) }; });
function armFrame(side, v) {
  const u = unit(v.slice(0, 3)), { u0, x0 } = REFS[side];
  const xr = qrot(fromTo(u0, u), x0), x = qrot(axisQ(u, v[3]), xr);
  const y = mul(u, -1);
  return fromAxes(x, y, cross(x, y));
}
function armChain(side, r, v) {
  const t = TORSO[r], shoulder = armFrame(side, v);
  const S = qmul(t.U, shoulder), F = qmul(S, qx(v[4]));
  let bend = Math.hypot(v[6], v[7]);
  const k = bend > WRIST_MAX ? WRIST_MAX / bend : 1;
  bend *= k;
  const swing = bend > 1e-6 ? axisQ(unit([v[6], 0, v[7]]), bend) : [0, 0, 0, 1];
  const wrist = qmul(qy(clamp(v[5], -TWIST_MAX, TWIST_MAX)), swing);
  return { shoulder, wrist, bend, roll: v[3], ...placed(side, t.U, BODY[r].upper, S, F, qmul(F, wrist)) };
}
/** Positions of an arm from the world turns of its three parts. */
function placed(side, U, upperC, S, F, H) {
  // Joint pivots as R15 places them (C0/C1 of shoulder, elbow, wrist).
  const pivot = add(upperC, qrot(U, [side ? -1 : 1, .563, 0]));
  const upperAt = sub(pivot, qrot(S, [side ? .5 : -.5, .394, 0]));
  const elbow = add(upperAt, qrot(S, [0, -.334, 0]));
  const foreAt = sub(elbow, qrot(F, [0, .259, 0]));
  const wristP = add(foreAt, qrot(F, [0, -.501, 0]));
  const hand = sub(wristP, qrot(H, [0, .125, 0]));
  return { S, F, H, pivot, upperAt, elbow, foreAt, wristP, hand };
}
const sq = x => x * x, over = (x, m) => Math.max(0, x - m);

// ---------------- solid boxes (separating axes) ----------------
const solid = (c, a, h) => ({ c, a, h, r: len(h) });
const box = (c, q, size, pad = 0) => solid(c, [qrot(q, [1, 0, 0]), qrot(q, [0, 1, 0]), qrot(q, [0, 0, 1])], size.map(v => v / 2 + pad));
/** How far two boxes overlap along the axis that parts them soonest (studs); 0 when they do not touch. */
function depth(A, B) {
  const d = sub(B.c, A.c);
  if (dot(d, d) >= sq(A.r + B.r)) return 0;
  const R = A.a.map(a => B.a.map(b => dot(a, b))), M = R.map(row => row.map(Math.abs)), t = A.a.map(a => dot(d, a)), ha = A.h, hb = B.h;
  let least = Infinity;
  for (let i = 0; i < 3; i++) {
    const o = ha[i] + hb[0] * M[i][0] + hb[1] * M[i][1] + hb[2] * M[i][2] - Math.abs(t[i]);
    if (o <= 0) return 0;
    least = Math.min(least, o);
    const p = hb[i] + ha[0] * M[0][i] + ha[1] * M[1][i] + ha[2] * M[2][i] - Math.abs(t[0] * R[0][i] + t[1] * R[1][i] + t[2] * R[2][i]);
    if (p <= 0) return 0;
    least = Math.min(least, p);
  }
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const i1 = (i + 1) % 3, i2 = (i + 2) % 3, j1 = (j + 1) % 3, j2 = (j + 2) % 3;
    const n = Math.sqrt(Math.max(0, 1 - R[i][j] * R[i][j]));
    if (n < .05) continue;
    const o = ha[i1] * M[i2][j] + ha[i2] * M[i1][j] + hb[j1] * M[i][j2] + hb[j2] * M[i][j1] - Math.abs(t[i2] * R[i1][j] - t[i1] * R[i2][j]);
    if (o <= 0) return 0;
    least = Math.min(least, o / n);
  }
  return least;
}
/** Blade, guard and hilt as boxes (the same shapes the sheets draw). */
function swordBoxes(grip, b, e, pad = 0) {
  const axes = [cross(b, e), e, b], at = (s, off = 0) => add(add(grip, mul(b, s)), mul(e, off));
  const make = (c, h) => solid(c, axes, h.map(v => v + pad));
  return { blade: make(at((BLADE + .15) / 2, .01), [.05, .15, (BLADE - .15) / 2]), guard: make(at(.14), [.15, .275, .05]), hilt: make(at(-.2), [.11, .11, .35]) };
}
const IDLE = [0, 0, 0, 1];
/** Torso, head and legs of one row of joint turns (the arms play no part). */
function bodyBoxes(o, turns, legTurns) {
  const P = partsOf([...o, ...turns.flat(), ...Array(6).fill(IDLE).flat(), ...legTurns.flat()], G_HAND);
  const list = [['loTorso', P.lower, [2, .4, 1]], ['upTorso', P.upper, [2, 1.6, 1]], ['head', P.head, [1.2, 1.2, 1.2]],
    ...P.legs.flatMap((g, k) => [[(k ? 'l' : 'r') + 'Thigh', g.th, [.96, 1.21, .96]], [(k ? 'l' : 'r') + 'Shin', g.sh, [.94, 1.19, .94]], [(k ? 'l' : 'r') + 'Foot', g.foot, [1, .3, 1]]])];
  return { list: list.map(([name, f, size]) => ({ name, ...box(f.c, f.q, size) })), upperC: P.upper.c };
}
const nlerpQ = (a, b, t) => { const k = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1, q = a.map((v, i) => v * (1 - t) + k * b[i] * t), n = Math.hypot(...q); return q.map(v => v / n); };
const SOLIDS = TORSO.map((t, r) => bodyBoxes(ROOTS[r], [t.R, t.waist, t.neck], [...LEGS[r][0].q, ...LEGS[r][1].q]));
/** Half a row on, as the game blends it. */
const HALF = TORSO.map((t, r) => {
  const n = mod(r + 1), u = TORSO[n];
  const turns = [[t.R, u.R], [t.waist, u.waist], [t.neck, u.neck]].map(([a, b]) => nlerpQ(a, b, .5));
  const legs = [0, 1].flatMap(k => [0, 1, 2].map(j => nlerpQ(LEGS[r][k].q[j], LEGS[n][k].q[j], .5)));
  return { ...bodyBoxes(lerp(ROOTS[r], ROOTS[n], .5), turns, legs), U: qmul(turns[0], turns[1]) };
});
function armBoxes(c, pad = 0) { return { upper: box(c.upperAt, c.S, [.96, 1.16, .96], pad), fore: box(c.foreAt, c.F, [.94, 1.05, .94], pad), hand: box(c.hand, c.H, [1, .3, 1], pad) }; }
const PAD = .03;
const dig = d => d > 0 ? 80 * d + 1200 * d * d : 0;
/** Sword and sword hand against the body and the sword arm itself. */
function rightDigs(c, bodies) {
  const w = swordBoxes(gripOf(c), qrot(c.H, G_HAND), qrot(c.H, E_HAND), PAD), arm = armBoxes(c, PAD);
  let e = 0;
  for (const o of bodies.list) e += dig(depth(w.blade, o)) + dig(depth(w.guard, o)) + dig(depth(w.hilt, o)) + dig(depth(arm.hand, o));
  return e + dig(depth(w.blade, arm.upper)) + dig(depth(w.blade, arm.fore));
}
const swordOf = c => { const a = armBoxes(c); return { ...swordBoxes(gripOf(c), qrot(c.H, G_HAND), qrot(c.H, E_HAND)), hand: a.hand }; };
/** The free arm against the sword and the sword hand. On grip rows the free hand may hold the hilt. */
function leftDigs(c, sword, gripping) {
  const a = armBoxes(c, PAD);
  let e = 0;
  for (const [name, part] of Object.entries(a)) for (const [what, o] of Object.entries(sword)) if (!(gripping && name === 'hand' && what !== 'blade')) e += dig(depth(part, o));
  return e;
}

/** Rows that are wanted with a straight wrist (the reviewer saw kinks). */
const STRAIGHT = Array.from({ length: N }, (_, r) => [63, 77, 80, 81, 82, 83, 84, 101].includes(r) ? 1 : [62, 64, 76, 78, 79, 85, 100, 102].includes(r) ? .4 : 0);
const keyWeight = field => { const out = Array(N).fill(1); for (const key of KEYS) if (key.k[field]) for (const d of [-1, 0, 1]) out[mod(key.t + d)] = key.k[field]; return out; };
const foreWeight = ['rForeW', 'lForeW'].map(keyWeight), bladeWeight = keyWeight('bladeW');
/** Which face of a forearm the video shows: key field rFace / lFace, held for two rows either side of the key. */
const NORMALS = { red: [0, 0, -1], blue: [0, 0, 1], green: [1, 0, 0], yellow: [-1, 0, 0] };
const VIEW = dirOf([-15, 15]);
const FACEPREF = ['rFace', 'lFace'].map(field => {
  const out = Array(N).fill(null);
  for (const reachTo of [2, 1, 0]) for (const key of KEYS) if (key.k[field]) for (const d of [-reachTo, reachTo]) out[mod(key.t + d)] = { n: NORMALS[key.k[field]], w: [5, 3.5, 2][reachTo] };
  return out;
});
/** The poses the video holds: the clip has to pass through them. */
const HELD_ROWS = new Set(KEYS.filter(k => [82, 119, 154, 191, 233].includes(k.f)).map(k => k.t));
const TARGET = Array.from({ length: N }, (_, r) => ({
  blade: dirCurve(r, 'blade'),
  u: [dirCurve(r, 'rUpper'), dirCurve(r, 'lUpper')],
  f: [dirCurve(r, 'rFore'), dirCurve(r, 'lFore')],
}));
// The sword's way at a row (first guessed from the keys, then taken from the solved sword).
const nearAny = r => Math.min(...contacts.map(c => Math.min(mod(r - c), mod(c - r))));
let MOTION = TARGET.map((t, r) => mul(sub(TARGET[mod(r + 1)].blade, TARGET[mod(r - 1)].blade), 3));
const motionOf = arm => {
  const tip = arm.map(c => add(gripOf(c), mul(qrot(c.H, G_HAND), 3)));
  return tip.map((_, r) => sub(tip[mod(r + 1)], tip[mod(r - 1)]));
};
/** Tip travel over two rows (studs) from which a swing counts as fast. */
const FAST = .5;
const gripOf = (c) => add(c.hand, qrot(c.H, [0, -.1, 0]));
/** Rows from a contact: -3..+2 is the fast part where the edge must lead. */
const inSwing = r => contacts.some(c => { const d = mod(r - c + 3); return d <= 5; });
/** Rows to the nearest contact. */
const nearContact = r => Math.min(...contacts.map(c => Math.min(mod(r - c), mod(c - r))));
/** 1 inside [from, to] source frames, ramping to 0 over two rows each side. */
function windowOf(from, to) {
  const raw = Array.from({ length: N }, (_, r) => { const f = srcAt(r); return f >= from && f <= to ? 1 : 0; });
  return raw.map((v, r) => Math.max(v, .5 * raw[mod(r + 1)], .5 * raw[mod(r - 1)]));
}
/** How hard the hands are held together: less where both arms reach out in the finish. */
const GRIP_HOLD = windowOf(227, 250).map(v => 1 - .7 * v);
/** Both hands over the head; hands coming down below the face. */
const OVERHEAD = windowOf(213.5, 221), UNDERFACE = windowOf(226, 229.5);
/** Both hands meet in front of the chest; the cut-5 hands end at the waist; the recovery hands stay low. */
const TOGETHER = windowOf(183, 185);
const headTop = r => BODY[r].head[1] + .6 * qrot(qmul(TORSO[r].U, TORSO[r].neck), [0, 1, 0])[1];
const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
/** Rows whose sword hand stays low (value = strength). */
const LOW = Array.from({ length: N }, (_, r) => r >= 92 && r <= 96 ? 1 : r >= 100 && r <= 102 ? .7 : 0);
/** Penetration for an arm point of the given thickness round the head. */
const armInside = (p, r, legs, headRadius) => Math.max(inside(p, r, legs), headRadius - len(sub(p, BODY[r].head)));
function cost(side, r, v, right) {
  const c = armChain(side, r, v), t = TARGET[r], two = twoHand[r];
  const upperDir = qrot(c.S, DOWN), foreDir = qrot(c.F, DOWN);
  const ua = angle(upperDir, t.u[side]), fa = angle(foreDir, t.f[side]);
  // Two hands on the hilt: where the arms point is settled by the hands, not by the reading.
  const loose = side === 1 ? 1 - .75 * two : 1 - .25 * two;
  const place = sub(add(mul(upperDir, .73), mul(foreDir, .89)), add(mul(t.u[side], .73), mul(t.f[side], .89)));
  const held = HELD_ROWS.has(r) ? 2.5 : 1;
  let e = held * loose * (5 * sq(ua) + 60 * sq(over(ua, 17 * D)) + foreWeight[side][r] * (5 * sq(fa) + 60 * sq(over(fa, 17 * D))) + 3 * dot(place, place));
  const bend = Math.hypot(v[6], v[7]), twist = Math.abs(v[5]);
  if (STRAIGHT[r]) e += STRAIGHT[r] * (300 * sq(over(bend, (r >= 82 && r <= 84 ? 27 : 24) * D)) + 40 * sq(over(twist, 25 * D)));
  const face = FACEPREF[side][r];
  if (face) {
    const seen = sub(VIEW, mul(foreDir, dot(VIEW, foreDir)));
    e += face.w * (side ? 3 : .2) * len(seen) * (1 - dot(qrot(c.F, face.n), unit(seen)));
  }
  e += .05 * sq(twist) + 25 * sq(over(twist, TWIST_SOFT));
  e += .1 * sq(bend) + 4 * sq(over(bend, WRIST_FREE)) + 40 * sq(over(bend, WRIST_SOFT)) + 40 * sq(over(bend, WRIST_MAX));
  // The roll of a straight arm is free: keep it neutral. A bent arm's roll is set by where the forearm goes.
  const straight = 1 - clamp(angle(t.u[side], t.f[side]) / (40 * D), 0, 1);
  const roll = Math.abs(wrapAngle(v[3]));
  e += (.03 + .4 * straight) * sq(roll) + 1.5 * sq(over(roll, 120 * D));
  e += 30 * (sq(over(.08, v[4])) + sq(over(v[4], 140 * D)));
  // An arm does not go far behind the back.
  e += 4 * sq(over(unit(v.slice(0, 3))[2], .55));
  const mid = lerp(c.elbow, c.wristP, .5);
  e += 300 * (sq(inside(c.elbow, r, false) * .7) + sq(armInside(mid, r, true, .74)) + sq(armInside(c.hand, r, true, .82)));
  if (OVERHEAD[r] > 0) e += OVERHEAD[r] * 300 * sq(over(headTop(r) + .32, c.hand[1]));
  if (OVERHEAD[r] > 0) e += OVERHEAD[r] * 90 * sq(over(.45, dot(sub(lerp(c.elbow, c.wristP, .7), BODY[r].head), qrot(TORSO[r].U, [0, 0, -1]))));
  if (UNDERFACE[r] > 0) e += UNDERFACE[r] * 60 * sq(over(c.hand[1], BODY[r].head[1] - .2));
  if (side === 0) {
    if (TOGETHER[r] > 0) e += TOGETHER[r] * 9 * sq(over(len(sub(sub(gripOf(c), mul(qrot(c.H, G_HAND), .42)), add(BODY[r].upper, qrot(TORSO[r].U, [-1.3, .563, 0])))), 1.1));
    const blade = qrot(c.H, G_HAND), edge = qrot(c.H, E_HAND), grip = gripOf(c);
    const miss = angle(blade, t.blade), near = nearContact(r);
    e += held * bladeWeight[r] * (near <= 2 ? 6 * sq(miss) + 45 * sq(over(miss, 10 * D)) : 7 * sq(miss) + 45 * sq(over(miss, 10 * D)));
    // A cut lands level with the chest; the last one lands low, hands at the waist.
    const rise = grip[1] - BODY[r].upper[1];
    if (near <= 1 && Math.abs(mod(r - contacts[4] + 50) - 50) > 1) e += 8 * (sq(over(rise, .35)) + sq(over(-.3, rise)));
    if (LOW[r]) e += LOW[r] * 12 * sq(over(rise, -.45));
    const way = sub(MOTION[r], mul(blade, dot(MOTION[r], blade)));
    if (len(way) > .05) {
      const off = angle(edge, unit(way));
      if (inSwing(r) && len(MOTION[r]) > FAST) e += 8 * (1 - Math.cos(off)) + 150 * sq(over(off, 25 * D));
      else e += (nearAny(r) <= 4 ? 1 : .08) * (1 - Math.cos(off));
    }
    e += rightDigs(c, SOLIDS[r]);
    let worst = 0, sum = 0;
    for (let s = .5; s <= BLADE; s += .35) {
      const p = add(grip, mul(blade, s)), d = Math.max(armInside(p, r, true, .75), over(FLOOR + .05, p[1]));
      sum += d * d; worst = Math.max(worst, d);
    }
    e += 60 * sum + 150 * worst * worst;
    if (two > 0) {
      const hilt = sub(grip, mul(blade, .42)), other = add(BODY[r].upper, qrot(TORSO[r].U, [-1.3, .563, 0]));
      e += two * GRIP_HOLD[r] * 45 * sq(over(len(sub(hilt, other)), 1.25)) + two * 100 * sq(armInside(hilt, r, true, .8));
      if (OVERHEAD[r] > 0) e += OVERHEAD[r] * 150 * sq(over(headTop(r) + .32, hilt[1]));
    }
  } else {
    if (right) e += leftDigs(c, swordOf(right), two > 0 || TOGETHER[r] > 0);
    if (TOGETHER[r] > 0 && right) e += TOGETHER[r] * 150 * sq(over(len(sub(gripOf(c), sub(gripOf(right), mul(qrot(right.H, G_HAND), .42)))), .1));
    if (two > 0 && right) {
      const hilt = sub(gripOf(right), mul(qrot(right.H, G_HAND), .42));
      e += two * GRIP_HOLD[r] * 70 * sq(len(sub(gripOf(c), hilt)));
    }
    if (right) {
      const blade = qrot(right.H, G_HAND), grip = gripOf(right);
      for (const p of [c.elbow, mid]) e += 60 * sq(segDepth(p, add(grip, mul(blade, .5)), add(grip, mul(blade, BLADE)), .45));
    }
  }
  return e;
}
/** How far apart two arm poses are (sum of squared joint turns). */
const apart = (a, b) => sq(qang(a.shoulder, b.shoulder)) + sq(a.v4 - b.v4) + sq(qang(a.wrist, b.wrist));
const pack = (side, r, v, right) => { const c = armChain(side, r, v); return { v, e: cost(side, r, v, right), shoulder: c.shoulder, wrist: c.wrist, v4: v[4] }; };
/** Penetration half way between two packed poses of rows r and r+1. */
function halfDigs(side, r, p, q, rights) {
  const h = HALF[r], S = qmul(h.U, nlerpQ(p.shoulder, q.shoulder, .5)), F = qmul(S, qx((p.v4 + q.v4) / 2));
  const c = placed(side, h.U, h.upperC, S, F, qmul(F, nlerpQ(p.wrist, q.wrist, .5)));
  if (side === 0) return rightDigs(c, h);
  const a = armChain(0, r, rights[r].v), b = armChain(0, mod(r + 1), rights[mod(r + 1)].v);
  const S0 = qmul(h.U, nlerpQ(a.shoulder, b.shoulder, .5)), F0 = qmul(S0, qx((rights[r].v[4] + rights[mod(r + 1)].v[4]) / 2));
  const two = twoHand[r] > 0 || twoHand[mod(r + 1)] > 0 || TOGETHER[r] > 0 || TOGETHER[mod(r + 1)] > 0;
  return leftDigs(c, swordOf(placed(0, h.U, h.upperC, S0, F0, qmul(F0, nlerpQ(a.wrist, b.wrist, .5)))), two);
}
const STEP = [.25, .25, .25, .35, .3, .4, .25, .25];
function descend(v, score, scale = 1) {
  v = v.slice();
  let best = score(v);
  const step = STEP.map(s => s * scale);
  for (let it = 0; it < 60; it++) {
    let moved = false;
    for (let i = 0; i < 10; i++) for (const s of [1, -1]) {
      const w = v.slice();
      // 8, 9: turn the upper arm and the forearm together or against each other.
      if (i > 7) { w[3] += s * step[3]; w[5] += s * step[3] * (i === 8 ? -1 : 1); } else w[i] += s * step[i];
      w[4] = clamp(w[4], 0, 145 * D);
      w[5] = clamp(w[5], -TWIST_MAX, TWIST_MAX);
      if (i < 3) { const u = unit(w.slice(0, 3)); w[0] = u[0]; w[1] = u[1]; w[2] = u[2]; }
      const e = score(w);
      if (e < best - 1e-5) { best = e; v = w; moved = true; break; }
    }
    if (!moved) { for (let i = 0; i < 8; i++) step[i] *= .5; if (step[0] < .006) break; }
  }
  return v;
}
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function randomStart(side, r) {
  const t = TARGET[r];
  const u = unit(add(qrot(BODY[r].inv, t.u[side]), [rnd() - .5, rnd() - .5, rnd() - .5]));
  return [...u, (rnd() - .5) * 3, rnd() * 2.2, (rnd() - .5) * 2.8, (rnd() - .5) * .8, (rnd() - .5) * .8];
}
/** Starts that put upper arm and forearm exactly as read, at several forearm twists and wrist bends. */
function readStarts(side, r) {
  const t = TARGET[r], u = qrot(BODY[r].inv, t.u[side]), f = qrot(BODY[r].inv, t.f[side]);
  const n = cross(u, f), x = len(n) > .05 ? unit(n) : qrot(armFrame(side, [...u, 0]), [1, 0, 0]);
  const xr = qrot(armFrame(side, [...u, 0]), [1, 0, 0]);
  const roll = Math.atan2(dot(cross(xr, x), u), dot(xr, x)), bend = clamp(angle(u, f), .08, 140 * D);
  const at = (tw, wx, wz) => [...u, roll, bend, tw * D, wx, wz];
  const list = [-70, -35, 0, 35, 70].map(tw => at(tw, 0, 0));
  if (side === 0) for (const tw of [-60, 0, 60]) for (const [wx, wz] of [[.7, 0], [-.7, 0], [0, .7], [0, -.7]]) list.push(at(tw, wx, wz));
  return list;
}
const HOLD = [86, 87, 88];
/** Several answers per row, then the cheapest loop through them that moves the joints gently. */
function solveArm(side, rights) {
  const scoreAt = r => v => cost(side, r, v, rights?.[r]);
  const cands = Array.from({ length: N }, (_, r) => [...readStarts(side, r), ...Array.from({ length: 12 }, () => randomStart(side, r))].map(v => pack(side, r, descend(v, scoreAt(r)), rights?.[r])));
  for (const way of [1, -1, 1, -1]) for (let i = 0; i < N * 1.3; i++) {
    const r = mod(way * i), from = cands[mod(r - way)];
    const top = [...from].sort((a, b) => a.e - b.e).slice(0, 5);
    for (const c of top) {
      const made = pack(side, r, descend(c.v, scoreAt(r), .5), rights?.[r]);
      if (!cands[r].some(o => apart(o, made) < .02 && o.e <= made.e + .05)) cands[r].push(made);
    }
    cands[r].sort((a, b) => a.e - b.e);
    cands[r].length = Math.min(cands[r].length, 26);
  }
  // Gentle between rows, and very dear past 38 degrees in one row on any joint.
  const SMOOTH = Number(process.env.SMOOTH || .6);
  const move = (a, b) => SMOOTH * apart(a, b) + 8000 * (sq(over(qang(a.shoulder, b.shoulder), 38 * D)) + sq(over(Math.abs(a.v4 - b.v4), 38 * D)) + sq(over(qang(a.wrist, b.wrist), 38 * D)));
  // Cyclic Viterbi: run over the loop twice and a bit, read the middle round.
  const rows = N * 3, acc = [cands[0].map(c => c.e)], back = [null];
  for (let i = 1; i < rows; i++) {
    const prev = cands[mod(i - 1)], cur = cands[mod(i)];
    back.push([]);
    acc.push(cur.map((c, j) => {
      let best = Infinity, at = 0;
      prev.forEach((p, k) => { const e = acc[i - 1][k] + move(p, c); if (e < best) { best = e; at = k; } });
      back[i][j] = at;
      return best + c.e;
    }));
  }
  let j = acc[rows - 1].indexOf(Math.min(...acc[rows - 1]));
  const chosen = new Array(N);
  for (let i = rows - 1; i >= 0; i--) { if (i >= N && i < 2 * N) chosen[mod(i)] = cands[mod(i)][j]; if (i > 0) j = back[i][j]; }
  // Polish: each row pulled toward its neighbours.
  const hold = () => { for (const r of HOLD.slice(0, -1)) chosen[r] = chosen[HOLD[HOLD.length - 1]]; };
  hold();
  for (let pass = 0; pass < 8; pass++, hold()) for (let r = 0; r < N; r++) {
    if (HOLD.slice(0, -1).includes(r)) continue;
    const [p, q] = [chosen[mod(r - 1)], chosen[mod(r + 1)]];
    const score = v => { const c = pack(side, r, v, rights?.[r]); return c.e + move(p, c) + move(c, q) + halfDigs(side, mod(r - 1), p, c, rightRows) + halfDigs(side, r, c, q, rightRows); };
    chosen[r] = pack(side, r, descend(chosen[r].v, score, pass < 6 ? .4 : .8), rights?.[r]);
  }
  if (side === 0) rightRows = chosen;
  return chosen.map((c, r) => armChain(side, r, c.v));
}
const started = Date.now();
let rightRows;
let RIGHT = solveArm(0);
// The edge follows where the sword really goes: solve again with the way the first answer takes.
for (let again = 0; again < Number(process.env.PASSES || 1); again++) { MOTION = motionOf(RIGHT); RIGHT = solveArm(0); }
const LEFT = solveArm(1, RIGHT);

// ---------------- rows ----------------
const hinge = q => [q[0], q[1], q[2], q[3]];
const Q = Array.from({ length: N }, (_, r) => {
  const t = TORSO[r], [a, b] = [RIGHT[r], LEFT[r]], [g, h] = LEGS[r];
  return [t.R, t.waist, t.neck, a.shoulder, hinge(qx(angle(qrot(a.S, DOWN), qrot(a.F, DOWN)))), a.wrist,
    b.shoulder, hinge(qx(angle(qrot(b.S, DOWN), qrot(b.F, DOWN)))), b.wrist, ...g.q, ...h.q];
});
for (let r = 0; r < N; r++) for (let j = 0; j < 15; j++) if (Q[r][j][3] < 0) Q[r][j] = Q[r][j].map(v => -v);
const SWORD = RIGHT.map(c => ({ grip: gripOf(c), dir: qrot(c.H, G_HAND), edge: qrot(c.H, E_HAND) }));

const round = v => Math.round(v * 1e4) / 1e4 || 0;
const rows = Q.map((q, r) => [...ROOTS[r], ...q.flat(), TORSO[r].hip, TORSO[r].chest, ...SWORD[r].grip, ...SWORD[r].dir, ...SWORD[r].edge].map(round));
const JN = ['Root', 'Waist', 'Neck', 'RightShoulder', 'RightElbow', 'RightWrist', 'LeftShoulder', 'LeftElbow', 'LeftWrist', 'RightHip', 'RightKnee', 'RightAnkle', 'LeftHip', 'LeftKnee', 'LeftAnkle'];
fs.writeFileSync(path.join(ROOT, 'src/client/swordClip.ts'), `// Generated by tools/build-sword-clip.mjs from the key poses of the reference video. Do not edit by hand.
/** Rows per second of the clip as authored; shared/swordCombo.ts says how fast a stroke plays it. */
export const CLIP_JOINTS = [${JN.map(n => `"${n}"`).join(', ')}];
/** The sword in the RightHand frame: blade and edge. The same in every row: it never turns in the fist. */
export const CLIP_BLADE: [number, number, number] = [${G_HAND.map(round)}];
export const CLIP_EDGE: [number, number, number] = [${E_HAND.map(round)}];
/**
 * One loop of the five cuts. Per row: LowerTorso offset x,y,z (studs, default R15); x,y,z,w per CLIP_JOINTS (Motor6D.Transform);
 * hip yaw and chest yaw (degrees, + = left, not wrapped); then in HumanoidRootPart space the grip point, blade and edge.
 */
export const CLIP_FRAMES: number[][] = [
${rows.map(r => `\t[${r.join(', ')}],`).join('\n')}
];
`);


// ---------------- forward kinematics of exported rows ----------------
/** World frames of every part from one exported row, with the default R15 joint offsets. */
function partsOf(row, bladeHand) {
  const q = j => row.slice(3 + j * 4, 7 + j * 4);
  const step = (p, c0, turn, c1) => { const rot = qmul(p.q, turn); return { q: rot, c: sub(add(p.c, qrot(p.q, c0)), qrot(rot, c1)) }; };
  const o = row.slice(0, 3), R = q(0);
  const lower = { q: R, c: add([0, -.8, 0], o) };
  const upper = step(lower, [0, .2, 0], q(1), [0, -.8, 0]);
  const head = step(upper, [0, .8, 0], q(2), [0, -.5, 0]);
  const arms = [0, 1].map(k => {
    const b = 3 + k * 3, s = k ? -1 : 1;
    const up = step(upper, [s, .563, 0], q(b), [-s * .5, .394, 0]);
    const fore = step(up, [0, -.334, 0], q(b + 1), [0, .259, 0]);
    const hand = step(fore, [0, -.501, 0], q(b + 2), [0, .125, 0]);
    return { up, fore, hand };
  });
  const legs = [0, 1].map(k => {
    const b = 9 + k * 3, hipAtP = add(lower.c, qrot(R, [k ? -.5 : .5, -.2, 0]));
    const th = step(lower, [k ? -.5 : .5, -.2, 0], q(b), [0, .421, 0]);
    const sh = step(th, [0, -.401, 0], q(b + 1), [0, .379, 0]);
    const foot = step(sh, [0, -.547, 0], q(b + 2), [0, .102, 0]);
    return { th, sh, foot, hip: hipAtP, knee: add(th.c, qrot(th.q, [0, -.401, 0])), ankle: add(sh.c, qrot(sh.q, [0, -.547, 0])) };
  });
  const hand = arms[0].hand;
  return { lower, upper, head, arms, legs, grip: add(hand.c, qrot(hand.q, [0, -.1, 0])), dir: qrot(hand.q, bladeHand) };
}
const BOXES = P => [[P.lower, [2, .4, 1]], [P.upper, [2, 1.6, 1]], [P.head, [1.2, 1.2, 1.2]],
  ...P.arms.flatMap(a => [[a.up, [.96, 1.16, .96]], [a.fore, [.94, 1.05, .94]], [a.hand, [1, .3, 1]]]),
  ...P.legs.flatMap(g => [[g.th, [.96, 1.21, .96]], [g.sh, [.94, 1.19, .94]], [g.foot, [1, .3, 1]]])];

// ---------------- numeric check ----------------
const deg = v => Math.round(v / D);
const rowOf = new Map(KEYS.map(k => [k.f, Math.round(k.t) % N]));
const PARTS = rows.map(row => partsOf(row, G_HAND));
const SEG = ['chest', 'blade', 'rUp', 'rFore', 'lUp', 'lFore', 'feet'];
function deviations(parts) {
  return [...rowOf].sort((a, b) => a[0] - b[0]).map(([f, r]) => {
    const k = DATA.get(f), P = parts[r], fw = qrot(P.upper.q, [0, 0, -1]);
    let cy = Math.atan2(-fw[0], -fw[2]) / D - k.chestYaw; cy = Math.abs(((cy % 360) + 540) % 360 - 180);
    const off = (frame, want) => angle(qrot(frame.q, DOWN), dirOf(want)) / D;
    return { f, r, v: [cy, angle(P.dir, dirOf(k.blade)) / D, off(P.arms[0].up, k.rUpper), off(P.arms[0].fore, k.rFore),
      off(P.arms[1].up, k.lUpper), off(P.arms[1].fore, k.lFore),
      Math.max(...[0, 1].map(i => { const w = footAt(k, i ? 'l' : 'r'); return Math.hypot(P.legs[i].ankle[0] - w[0], P.legs[i].ankle[2] - w[2]); }))] };
  });
}
function summary(name, list) {
  const cols = SEG.map((n, i) => { const s = list.map(x => x.v[i]).sort((a, b) => a - b); const top = list.reduce((a, b) => b.v[i] > a.v[i] ? b : a); const d = i === 6 ? 2 : 0; return `${n} ${s[s.length >> 1].toFixed(d)}/${s[Math.floor(s.length * .9)].toFixed(d)}/${top.v[i].toFixed(d)}@${top.f}`; });
  console.log(`${name} median/p90/max (deg, feet st): ${cols.join('  ')}`);
}
const NOW = deviations(PARTS);
if (process.env.BASE) {
  const text = fs.readFileSync(process.env.BASE, 'utf8');
  const blade = text.match(/CLIP_BLADE[^=]*= \[([^\]]*)\]/)[1].split(',').map(Number);
  const old = text.split('\n').filter(l => /^\t\[/.test(l)).map(l => JSON.parse(l.trim().replace(/,$/, '')));
  summary('BEFORE', deviations(old.map(row => partsOf(row, blade))));
}
summary('AFTER ', NOW);
console.log('rows', N, 'solve s', ((Date.now() - started) / 1000).toFixed(0));
const cells = NOW.map(x => `${x.f}:${x.v.slice(1, 6).map(Math.round).join('/')}`);
console.log('per key blade/rUp/rFore/lUp/lFore:'); for (let i = 0; i < cells.length; i += 6) console.log('  ' + cells.slice(i, i + 6).join('  '));
const tag = r => `r${r}~f${Math.round(srcAt(r))}`;
const all = Array.from({ length: N }, (_, r) => r);
const worst = list => list.reduce((b, x) => x[0] > b[0] ? x : b, [-Infinity, '']);
const show = (name, list, digits = 0) => { const w = worst(list); return `${name} ${w[0].toFixed(digits)}@${w[1]}`; };
for (const [name, arm] of [['right', RIGHT], ['left', LEFT]]) {
  const bends = all.map(r => [arm[r].bend / D, tag(r)]), twists = all.map(r => [2 * Math.atan2(Math.abs(arm[r].wrist[1]), Math.abs(arm[r].wrist[3])) / D, tag(r)]);
  console.log(`${name}: ${show('wrist max', bends)} (rows >50: ${bends.filter(x => x[0] > 50.5).length}), ${show('twist max', twists)} (rows >45: ${twists.filter(x => x[0] > 45.5).length})`);
}
console.log('elbow X [', deg(Math.min(...all.map(r => Math.min(2 * Math.atan2(Q[r][4][0], Q[r][4][3]), 2 * Math.atan2(Q[r][7][0], Q[r][7][3]))))), ',', deg(Math.max(...all.map(r => Math.max(2 * Math.atan2(Q[r][4][0], Q[r][4][3]), 2 * Math.atan2(Q[r][7][0], Q[r][7][3]))))), '] knee X min',
  deg(Math.min(...all.map(r => Math.min(2 * Math.atan2(Q[r][10][0], Q[r][10][3]), 2 * Math.atan2(Q[r][13][0], Q[r][13][3]))))), '| waist twist max', Math.round(Math.max(...all.map(r => Math.abs(TORSO[r].chest - TORSO[r].hip)))));
// joint change per 1/60 s, loop seam included
const jumps = [];
for (const r of all) JN.forEach((n, j) => { const a = qang(Q[r][j], Q[mod(r + 1)][j]) / D; if (a > 45) jumps.push(`${n} ${Math.round(a)}@r${r}~f${Math.round(srcAt(r))}`); });
console.log('max joint deg/row:', show('', all.flatMap(r => JN.map((n, j) => [qang(Q[r][j], Q[mod(r + 1)][j]) / D, `${n} r${r}`]))), '| over 45:', jumps.join(', ') || 'none');
console.log('seams max joint deg:', [0, 1, 2, 3, 4].map(i => { const r = mod(PER * i - 1); return `${((i + 4) % 5) + 1}->${i + 1} ${Math.round(Math.max(...Q[r].map((q, j) => qang(q, Q[mod(r + 1)][j]))) / D)}`; }).join(', '));
const pts = r => Array.from({ length: 15 }, (_, i) => add(PARTS[r].grip, mul(PARTS[r].dir, .5 + i * .25)));
const deep = all.map(r => [Math.max(...pts(r).map(p => inside(p, r))), tag(r)]);
console.log(show('blade inside body max st', deep, 2), '| rows >0.1:', all.filter(r => deep[r][0] > .1).map(tag).join(' ') || 'none');
for (const [name, arm] of [['right', RIGHT], ['left', LEFT]]) {
  const d = all.map(r => [Math.max(inside(lerp(arm[r].elbow, arm[r].wristP, .5), r), inside(arm[r].hand, r)), tag(r)]);
  console.log(show(`${name} forearm/hand inside body max st`, d, 2), '| rows >0.1:', d.filter(x => x[0] > .1).length);
}
console.log('lowest blade y', Math.min(...all.map(r => Math.min(...pts(r).map(p => p[1])))).toFixed(2), 'lowest ankle y', Math.min(...all.map(r => Math.min(LEGS[r][0].ankle[1], LEGS[r][1].ankle[1]))).toFixed(2), `(floor ${FLOOR})`);
const slides = all.flatMap(r => [0, 1].filter(k => FEET[k][r].planted && FEET[k][mod(r + 1)].planted).map(k => [len(sub(PARTS[mod(r + 1)].legs[k].ankle, PARTS[r].legs[k].ankle)), tag(r)]));
console.log(show('planted foot slide per row max st', slides, 3));
console.log('edge vs motion deg at contacts 1..5:', contacts.map(c => { const d = sub(SWORD[mod(c + 1)].grip, SWORD[mod(c - 1)].grip); const tip = add(d, mul(sub(SWORD[mod(c + 1)].dir, SWORD[mod(c - 1)].dir), 3)); const flat = sub(tip, mul(SWORD[c].dir, dot(tip, SWORD[c].dir))); return deg(angle(SWORD[c].edge, unit(flat))); }).join(' '));
// contacts: blade height against the chest centre, distance to the body, direction error
function clearance(p, r) {
  const b = BODY[r];
  const box = (c, inv, half) => { const v = qrot(inv, sub(p, c)); const o = v.map((x, i) => Math.abs(x) - half[i]); const out = len(o.map(x => Math.max(x, 0))); return out > 0 ? out : Math.max(...o); };
  const seg = (a, c, rad) => { const ab = sub(c, a), t = clamp(dot(sub(p, a), ab) / (dot(ab, ab) || 1), 0, 1); return len(sub(p, add(a, mul(ab, t)))) - rad; };
  return Math.min(len(sub(p, b.head)) - .66, box(b.upper, b.inv, [1, .8, .5]), box(b.lower, b.invL, [1, .2, .5]), ...LEGS[r].flatMap(g => [seg(g.hip, g.knee, .5), seg(g.knee, g.ankle, .5)]));
}
console.log('contacts (row~frame: hand y / tip y relative to chest centre, blade-body gap st, blade dev):', contacts.map(c => { const P = PARTS[c]; return `${tag(c)}: ${(P.grip[1] - P.upper.c[1]).toFixed(2)}/${(P.grip[1] + P.dir[1] * BLADE - P.upper.c[1]).toFixed(2)}, ${Math.min(...pts(c).map(p => clearance(p, c))).toFixed(2)}, ${deg(angle(P.dir, TARGET[c].blade))}`; }).join(' | '));
console.log('blade dev at contact +/-2 rows, max per cut:', contacts.map(c => Math.max(...[-2, -1, 0, 1, 2].map(d => deg(angle(PARTS[mod(c + d)].dir, TARGET[mod(c + d)].blade))))).join(' '));
for (const f of [214, 219]) {
  const best = [-1, 0, 1].map(d => mod(rowOf.get(f) + d)).map(r => ({ r, h: [0, 1].map(i => PARTS[r].arms[i].hand.c[1] - (PARTS[r].head.c[1] + .6 * qrot(PARTS[r].head.q, [0, 1, 0])[1])), hilt: len(sub(gripOf(LEFT[r]), sub(PARTS[r].grip, mul(PARTS[r].dir, .42)))) })).sort((a, b) => Math.min(...b.h) - Math.min(...a.h))[0];
  console.log(`f${f} (best row r${best.r}): hand centre above head top R ${best.h[0].toFixed(2)} L ${best.h[1].toFixed(2)} st, left hand to hilt ${best.hilt.toFixed(2)}`);
}
const two = all.filter(r => rawTwo[r] && twoHand[r] > .99).map(r => [len(sub(gripOf(LEFT[r]), sub(SWORD[r].grip, mul(SWORD[r].dir, .42)))), tag(r)]);
console.log('left hand to hilt, two-hand rows: median', two.map(x => x[0]).sort((a, b) => a - b)[two.length >> 1].toFixed(2), show('max', two, 2));
console.log('knees (row~f: R out/fwd, L out/fwd of hip-ankle line, st):', [120, 144, 148, 189, 196, 204, 285].map(f => { const r = rowOf.get(f); return `f${f} ` + [0, 1].map(k => { const g = PARTS[r].legs[k], n = unit(sub(g.ankle, g.hip)), o = sub(g.knee, g.hip), bulge = sub(o, mul(n, dot(o, n))), yaw = FEET[k][r].yaw * D; return dot(bulge, [-Math.sin(yaw), 0, -Math.cos(yaw)]).toFixed(2); }).join('/') + ` hipY ${PARTS[r].lower.c[1].toFixed(2)} feet ${len(sub(PARTS[r].legs[0].ankle, PARTS[r].legs[1].ankle)).toFixed(1)}`; }).join('; '));

// ---------------- audit of exported rows (also run on BASE) ----------------
const interpRow = (a, b) => { const out = a.map((v, i) => (v + b[i]) / 2); for (let j = 0; j < JN.length; j++) out.splice(3 + j * 4, 4, ...nlerpQ(a.slice(3 + j * 4, 7 + j * 4), b.slice(3 + j * 4, 7 + j * 4), .5)); return out; };
const gripRow = r => twoHand[r] > 0 || TOGETHER[r] > 0;
/** Whole blade, guard, hilt and sword hand as boxes against every other part; returns the overlaps of one posed figure. */
function overlaps(P, edgeHand, gripping) {
  const names = ['loTorso', 'upTorso', 'head', 'rUp', 'rFore', 'rHand', 'lUp', 'lFore', 'lHand', 'rThigh', 'rShin', 'rFoot', 'lThigh', 'lShin', 'lFoot'];
  const parts = BOXES(P).map(([f, size], i) => ({ name: names[i], ...box(f.c, f.q, size) }));
  const sword = swordBoxes(P.grip, P.dir, qrot(P.arms[0].hand.q, edgeHand));
  sword.hand = parts.find(x => x.name === 'rHand');
  const found = [];
  for (const [what, a] of Object.entries(sword)) for (const b of parts) {
    if (b.name === 'rHand' || (b.name.startsWith('r') && b.name.length < 6 && /^r(Up|Fore)$/.test(b.name) && what !== 'blade')) continue;
    if (gripping && b.name === 'lHand' && what !== 'blade') continue;
    const d = depth(a, b);
    if (d > .005) found.push({ pair: `${what}-${b.name}`, d });
  }
  return found;
}
function audit(name, list, G, E) {
  const P = list.map(row => partsOf(row, G)), mid = list.map((row, r) => partsOf(interpRow(row, list[mod(r + 1)]), G));
  console.log(`\n==== ${name} ====`);
  const bad = [];
  for (let r = 0; r < N; r++) for (const [half, part] of [[0, P[r]], [.5, mid[r]]]) {
    const found = overlaps(part, E, gripRow(r) || (half && gripRow(mod(r + 1))));
    if (found.length) bad.push({ at: r + half, found });
  }
  const deepest = bad.flatMap(x => x.found.map(f => ({ ...f, at: x.at }))).sort((a, b) => b.d - a.d);
  console.log(`sword/hand overlaps: ${bad.length} of ${N * 2} row+half samples`, deepest[0] ? `max ${deepest[0].d.toFixed(2)} ${deepest[0].pair}@${deepest[0].at}` : '');
  console.log('  ' + bad.slice(0, 40).map(x => `${x.at}:${x.found.map(f => `${f.pair} ${f.d.toFixed(2)}`).join('+')}`).join(' '));
  const edgeOf = r => qrot(P[r].arms[0].hand.q, E), tip = r => add(P[r].grip, mul(P[r].dir, 3));
  const rows6 = contacts.map(c => [-3, -2, -1, 0, 1, 2].map(o => { const r = mod(c + o), d = sub(tip(mod(r + 1)), tip(mod(r - 1))), flat = sub(d, mul(P[r].dir, dot(d, P[r].dir))); return { r, off: deg(angle(edgeOf(r), unit(flat))), v: len(d) }; }));
  console.log('edge vs motion, rows contact-3..+2 (deg, * = tip moves < 0.5 st in two rows):');
  console.log('  ' + rows6.map((l, i) => `cut${i + 1} ` + l.map(x => x.off + (x.v > FAST ? '' : '*')).join(' ')).join(' | '));
  const wr = (r, j) => { const q = list[r].slice(3 + j * 4, 7 + j * 4); return [Math.round(angle(qrot(q, [0, 1, 0]), [0, 1, 0]) / D), Math.round(2 * Math.atan2(Math.abs(q[1]), Math.abs(q[3])) / D)]; };
  console.log('wrist bend/twist R,L at: ' + [63, 77, 80, 81, 82, 83, 84, 101].map(r => `r${r} ${wr(r, 5).join('/')},${wr(r, 8).join('/')}`).join('  '));
  console.log('wrist bend max R', Math.max(...list.map((_, r) => wr(r, 5)[0])), 'L', Math.max(...list.map((_, r) => wr(r, 8)[0])), '| twist max R', Math.max(...list.map((_, r) => wr(r, 5)[1])), 'L', Math.max(...list.map((_, r) => wr(r, 8)[1])));
  const foreQ = (r, b) => qmul(list[r].slice(3 + b * 4, 7 + b * 4), list[r].slice(7 + b * 4, 11 + b * 4));
  const roll = [['R', 3], ['L', 6]].map(([n, b]) => { let worst = [0, 0]; for (let r = 0; r < N; r++) { const q = qmul(conj(foreQ(r, b)), foreQ(mod(r + 1), b)), a = 2 * Math.atan2(Math.abs(q[1]), Math.abs(q[3])) / D; if (a > worst[0]) worst = [a, r]; } return `${n} ${Math.round(worst[0])}@r${worst[1]}`; });
  console.log('forearm roll change per row max (joint space):', roll.join(' '));
  const twistOf = (r, j) => { const q = list[r].slice(3 + j * 4, 7 + j * 4); return 2 * Math.atan(q[1] / (q[3] || 1e-9)) / D; };
  console.log('wrist twist change per row max R,L:', [5, 8].map(j => Math.round(Math.max(...list.map((_, r) => Math.abs(twistOf(mod(r + 1), j) - twistOf(r, j)))))).join(','));
  const azel = v => `${Math.round(Math.atan2(v[0], -v[2]) / D)},${Math.round(Math.asin(clamp(v[1], -1, 1)) / D)}`;
  const off = (v, want) => Math.round(angle(v, dirOf(want)) / D);
  console.log('per key: f@row  blade ours(off) | rFore ours(off) | off rUp/lUp/lFore');
  const line = [...rowOf].sort((a, b) => a[0] - b[0]).filter(([f]) => [60, 77, 82, 119, 120, 133, 140, 144, 148, 153, 154, 181, 184, 189, 191, 214, 219, 228, 233, 234, 285].includes(f)).map(([f, r]) => {
    const k = DATA.get(f), p = P[r], fore = i => qrot(p.arms[i].fore.q, DOWN), up = i => qrot(p.arms[i].up.q, DOWN);
    return `${f}@${r} B ${azel(p.dir)}(${off(p.dir, k.blade)}) F ${azel(fore(0))}(${off(fore(0), k.rFore)}) ${off(up(0), k.rUpper)}/${off(up(1), k.lUpper)}/${off(fore(1), k.lFore)}`; });
  for (let i = 0; i < line.length; i += 3) console.log('  ' + line.slice(i, i + 3).join('  ||  '));
  const faces = [];
  for (const [f, r] of [...rowOf].sort((a, b) => a[0] - b[0])) for (const [i, field] of [[0, 'rFace'], [1, 'lFace']]) {
    const k = DATA.get(f); if (!k[field]) continue;
    const q = P[r].arms[i].fore.q, axis = qrot(q, DOWN), seen = unit(sub(VIEW, mul(axis, dot(VIEW, axis))));
    const best = Object.entries(NORMALS).map(([n, v]) => [dot(qrot(q, v), seen), n]).sort((a, b) => b[0] - a[0])[0];
    faces.push(`f${f} ${field[0]} want ${k[field]} off ${Math.round(Math.acos(clamp(dot(qrot(q, NORMALS[k[field]]), seen), -1, 1)) / D)} (shows ${best[1]})`);
  }
  console.log('forearm face toward camera (deg off):', faces.join('; '));
  const at = f => P[rowOf.get(f)], hand = (p, i) => p.arms[i].hand.c, v2 = v => v.toFixed(2);
  const headTopOf = p => p.head.c[1] + .6 * qrot(p.head.q, [0, 1, 0])[1], facing = p => qrot(p.upper.q, [0, 0, -1]);
  console.log(`f181 sword hand: x from head ${v2(hand(at(181), 0)[0] - at(181).head.c[0])} (char left = -), ${v2(hand(at(181), 0)[1] - headTopOf(at(181)))} above head top | f184 hands apart ${v2(len(sub(hand(at(184), 0), hand(at(184), 1))))}`);
  console.log(`f214/219 hands above head top R,L: ${[214, 219].map(f => [0, 1].map(i => v2(hand(at(f), i)[1] - headTopOf(at(f)))).join(',')).join(' / ')} | forearm mid in front of head centre R,L: ${[214, 219].map(f => [0, 1].map(i => v2(dot(sub(lerp(at(f).arms[i].fore.c, hand(at(f), i), .3), at(f).head.c), facing(at(f))))).join(',')).join(' / ')}`);
  const elbowBend = (p, i) => Math.round(angle(qrot(p.arms[i].up.q, DOWN), qrot(p.arms[i].fore.q, DOWN)) / D);
  console.log(`f228->f233 pose change max deg ${Math.round(Math.max(...JN.map((_, j) => qang(list[rowOf.get(228)].slice(3 + j * 4, 7 + j * 4), list[rowOf.get(233)].slice(3 + j * 4, 7 + j * 4)))) / D)} | f234@r${rowOf.get(234)} hands y from upper-torso centre R,L ${[0, 1].map(i => v2(hand(at(234), i)[1] - at(234).upper.c[1])).join(',')} elbows ${elbowBend(at(234), 0)},${elbowBend(at(234), 1)} | f285 hands y ${[0, 1].map(i => v2(hand(at(285), i)[1] - at(285).upper.c[1])).join(',')}`);
  console.log(`f120 left elbow bend ${elbowBend(at(120), 1)} | f204 ankle spread ${v2(len(sub(at(204).legs[0].ankle, at(204).legs[1].ankle)))} at r78, r77 ${v2(len(sub(P[77].legs[0].ankle, P[77].legs[1].ankle)))}, r79 ${v2(len(sub(P[79].legs[0].ankle, P[79].legs[1].ankle)))}`);
  let leg = [0, 0];
  for (let r = 60; r <= 84; r++) for (let j = 9; j < 15; j++) { const a = qang(list[r].slice(3 + j * 4, 7 + j * 4), list[r + 1].slice(3 + j * 4, 7 + j * 4)) / D; if (a > leg[0]) leg = [a, `${JN[j]} r${r}`]; }
  console.log('legs rows 60-84 max deg/row', Math.round(leg[0]), leg[1], '| contacts tip y rel floor min', v2(Math.min(...contacts.map(c => tip(c)[1] - FLOOR))));
}
if (process.env.BASE) {
  const text = fs.readFileSync(process.env.BASE, 'utf8');
  const vec = n => text.match(new RegExp(n + '[^=]*= \\[([^\\]]*)\\]'))[1].split(',').map(Number);
  audit('BEFORE', text.split('\n').filter(l => /^\t\[/.test(l)).map(l => JSON.parse(l.trim().replace(/,$/, ''))), vec('CLIP_BLADE'), vec('CLIP_EDGE'));
}
audit('AFTER', rows, G_HAND, E_HAND);
if (process.env.DIAG) {
  const azel = v => `${Math.round(Math.atan2(v[0], -v[2]) / D)},${Math.round(Math.asin(clamp(v[1], -1, 1)) / D)}`;
  for (const r of process.env.DIAG.split(',').flatMap(x => { const [a, b = a] = x.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); }))
    console.log(`r${r}~f${Math.round(srcAt(r))} B ${azel(TARGET[r].blade)}->${azel(SWORD[r].dir)} edge ${azel(SWORD[r].edge)} F ${azel(TARGET[r].f[0])}->${azel(qrot(RIGHT[r].F, DOWN))} wr ${Math.round(RIGHT[r].bend / D)}/${Math.round(2 * Math.atan2(RIGHT[r].wrist[1], RIGHT[r].wrist[3]) / D)} grip ${SWORD[r].grip.map(v => v.toFixed(1))}`);
}

// ---------------- compare sheets ----------------
if (!process.argv.includes('--no-sheets')) {
  // Figure boxes (x0, y0, x1, y1 in the 318x360 video frames), measured from the colour mask against the median background.
  const VIDEO = { 57: [82, 116, 225, 288], 144: [49, 132, 242, 279] };
  const BG = [150, 156, 162], FLOORC = [120, 126, 132], SHADOW = [78, 82, 88];
  const FACE = [[[0, 0, -1], [230, 40, 30]], [[0, 0, 1], [40, 60, 215]], [[1, 0, 0], [20, 185, 55]], [[-1, 0, 0], [235, 210, 20]], [[0, 1, 0], [40, 215, 235]], [[0, -1, 0], [255, 135, 20]]];
  const boxFaces = (frame, size, colours) => FACE.map(([n, col], i) => {
    const axis = n.findIndex(v => v !== 0), [u, w] = [0, 1, 2].filter(a => a !== axis);
    return { colour: colours ? colours[i] : col, pts: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const v = [0, 0, 0]; v[axis] = n[axis] * size[axis] / 2; v[u] = a * size[u] / 2; v[w] = b * size[w] / 2; return add(frame.c, qrot(frame.q, v)); }) };
  });
  function swordFaces(P, wide) {
    const b = P.dir, e = qrot(P.arms[0].hand.q, E_HAND), n = cross(b, e), q = fromAxes(n, e, mul(b, -1));
    const at = (s, off = 0) => add(add(P.grip, mul(b, s)), mul(e, off));
    const grey = Array(6).fill([205, 208, 215]), magenta = Array(6).fill([235, 0, 215]), dark = Array(6).fill([45, 35, 30]);
    return [...boxFaces({ c: at((BLADE + .15) / 2, -.04), q }, [.08, .2, BLADE - .15], grey), ...boxFaces({ c: at((BLADE + .15) / 2, wide ? .2 : .11), q }, [wide ? .16 : .1, wide ? .28 : .1, BLADE - .15], magenta),
      ...boxFaces({ c: at(-.2), q }, [.22, .22, .7], dark), ...boxFaces({ c: at(.14), q }, [.3, .55, .1], dark)];
  }
  /** Camera `az` degrees from dead front toward the character's right, looking down `el`. */
  function camera(az, el, dist = 30) {
    const back = dirOf([az, el]), pos = add([0, -1, 0], mul(back, dist)), fw = mul(back, -1), right = unit(cross(fw, [0, 1, 0])), up = cross(right, fw);
    return p => { const v = sub(p, pos), z = dot(v, fw); return [dot(v, right) / z, -dot(v, up) / z, 1 / z]; };
  }
  function draw(P, project, fit, W, H, opts = {}) {
    const img = Buffer.alloc(W * H * 3), z = new Float64Array(W * H), id = new Int32Array(W * H);
    const to = p => { const [x, y, iz] = project(p); return [x * fit.s + fit.x, y * fit.s + fit.y, iz]; };
    for (let i = 0; i < W * H; i++) img.set(BG, i * 3);
    let face = 1;
    const fill = (pts, colour, depth, mark) => {
      for (let i = 1; i < pts.length - 1; i++) {
        const [a, b, c] = [pts[0], pts[i], pts[i + 1]], area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
        if (Math.abs(area) < 1e-6) continue;
        for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))); y <= Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1]))); y++)
          for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))); x <= Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0]))); x++) {
            const w1 = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / area, w2 = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / area;
            if (w1 < -1e-4 || w2 < -1e-4 || w1 + w2 > 1.0001) continue;
            const k = y * W + x, d = a[2] + w1 * (b[2] - a[2]) + w2 * (c[2] - a[2]);
            if (depth) { if (d <= z[k]) continue; z[k] = d; id[k] = mark; }
            img.set(colour, k * 3);
          }
      }
    };
    fill([[-9, FLOOR, -9], [9, FLOOR, -9], [9, FLOOR, 9], [-9, FLOOR, 9]].map(to), FLOORC, false);
    const solids = [...BOXES(P).map(([frame, size]) => boxFaces(frame, size)), swordFaces(P, opts.wide)];
    // White pads on the thumb side of both hands.
    if (opts.thumbs) for (const a of P.arms) solids.push(boxFaces({ c: add(a.hand.c, qrot(a.hand.q, [0, 0, -.55])), q: a.hand.q }, [.5, .34, .12], Array(6).fill([255, 255, 255])));
    // Shadow straight down: the hull of each solid's corners on the floor.
    for (const faces of [...BOXES(P).map(([frame, size]) => boxFaces(frame, size))]) {
      const flat = faces.flatMap(f => f.pts).map(p => to([p[0], FLOOR, p[2]])).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
      const half = list => list.reduce((h, p) => { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); return h; }, []).slice(0, -1);
      fill([...half(flat), ...half([...flat].reverse())], SHADOW, false);
    }
    for (const faces of solids) for (const f of faces) fill(f.pts.map(to), f.colour, true, face++);
    for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) { const k = y * W + x; if (id[k] !== id[k + 1] || id[k] !== id[k + W]) img.set([15, 15, 15], k * 3); }
    return img;
  }
  // One scale and offset for the whole video camera (it is static): match the figure's height, centre and feet in a few frames.
  const bodyBox = (P, project) => { const p = BOXES(P).flatMap(([frame, size]) => boxFaces(frame, size).flatMap(f => f.pts)).map(project); const xs = p.map(v => v[0]), ys = p.map(v => v[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
  const game = camera(-15, 15);
  const fits = Object.entries(VIDEO).map(([f, box]) => { const ours = bodyBox(PARTS[rowOf.get(+f)], game); return { box, ours }; });
  const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
  const s0 = mean(fits.map(f => (f.box[3] - f.box[1]) / (f.ours[3] - f.ours[1])));
  const x0 = mean(fits.map(f => (f.box[0] + f.box[2]) / 2 - s0 * (f.ours[0] + f.ours[2]) / 2)), y0 = mean(fits.map(f => f.box[3] - s0 * f.ours[3]));
  console.log('sheet scale fit: figure height error on the fitted frames (video px)', fits.map(f => Math.round(s0 * (f.ours[3] - f.ours[1]) - (f.box[3] - f.box[1]))).join(' '), '| centre x', fits.map(f => Math.round(x0 + s0 * (f.ours[0] + f.ours[2]) / 2 - (f.box[0] + f.box[2]) / 2)).join(' '));
  // Both pictures are cut to the same window of the video frame: wide enough for every blade tip.
  const gameFull = { s: s0, x: x0, y: y0 };
  const side = camera(90, 10), front = camera(0, 10);
  const centred = project => ({ s: s0, x: 159 - s0 * project([0, -1, 0])[0], y: y0 });
  const inView = (P, project, fit) => [...BOXES(P).flatMap(([f, size]) => boxFaces(f, size).flatMap(x => x.pts)), ...swordFaces(P, true).flatMap(x => x.pts)]
    .map(q => { const [x, y] = project(q); return [x * fit.s + fit.x, y * fit.s + fit.y]; });
  const windowFor = (list, project, fit) => { const all = list.flatMap(r => inView(PARTS[r], project, fit)); const xs = all.map(v => v[0]), ys = all.map(v => v[1]);
    return [Math.floor(Math.min(...xs)) - 6, Math.floor(Math.min(...ys)) - 18, Math.ceil(Math.max(...xs)) + 6, Math.ceil(Math.max(...ys)) + 6]; };
  const cut = (win, fit, zoom) => ({ W: Math.round((win[2] - win[0]) * zoom), H: Math.round((win[3] - win[1]) * zoom), fit: { s: fit.s * zoom, x: (fit.x - win[0]) * zoom, y: (fit.y - win[1]) * zoom } });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'swordclip-'));
  const jobs = [];
  const put = (sheet, label, img, W, H, extra = {}) => { const file = path.join(tmp, `${jobs.length}.rgb`); fs.writeFileSync(file, img); jobs.push({ sheet, label, file, w: W, h: H, ...extra }); };
  const keyList = [...rowOf].sort((a, b) => a[0] - b[0]), keyRows = keyList.map(x => x[1]);
  const HELD = [82, 119, 154, 191, 233], others = keyList.filter(([f]) => !HELD.includes(f));
  const gameWin = windowFor(keyRows, game, gameFull), G = cut(gameWin, gameFull, 1.4);
  [...others, ...keyList.filter(([f]) => HELD.includes(f))].forEach(([f, r], i) => put(i < others.length ? `${Math.floor(i / 10) + 1}` : '3', `f${f}  video | clip r${r}`, draw(PARTS[r], game, G.fit, G.W, G.H), G.W, G.H,
    { video: path.join(REF, 'frames', String(f).padStart(3, '0') + '.jpg'), win: gameWin }));
  const sideFull = centred(side), S = cut(windowFor(keyRows, side, sideFull), sideFull, 1.2);
  keyList.forEach(([f, r]) => put('side', `f${f} r${r} from its right`, draw(PARTS[r], side, S.fit, S.W, S.H), S.W, S.H));
  const chopRows = Array.from({ length: 13 }, (_, i) => 85 + i), tip = r => add(PARTS[r].grip, mul(PARTS[r].dir, 3));
  const views = [['side', side], ['front', front]].map(([name, project]) => { const full = centred(project); return { name, project, ...cut(windowFor(chopRows, project, full), full, 1.3) }; });
  for (const r of chopRows) for (const v of views) {
    const d = sub(tip(r + 1), tip(r - 1)), at = p => { const [x, y] = v.project(p); return [x * v.fit.s + v.fit.x, y * v.fit.s + v.fit.y]; };
    const arrow = len(d) > .3 ? [at(tip(r)), at(add(tip(r), mul(unit(d), 1.2)))] : null;
    put('chop', `r${r} ${v.name}${arrow ? '' : ' (holding)'}`, draw(PARTS[r], v.project, v.fit, v.W, v.H, { wide: true }), v.W, v.H, { arrow });
  }
  for (const [tag, r] of [...contacts.map(c => [`contact r${c}`, c]), ...[181, 204, 214, 285].map(f => [`f${f} r${rowOf.get(f)}`, rowOf.get(f)])]) for (const [k, hand] of [[0, 'right'], [1, 'left']]) for (const [view, az] of [['game view', -15], ['its right', 60]]) {
    const P = PARTS[r], project = camera(az, 15), a = P.arms[k], mid = project(lerp(a.hand.c, a.fore.c, .5)), z = s0 * 4.2;
    put('hands', `${tag} ${hand} hand, ${view}`, draw(P, project, { s: z, x: 170 - z * mid[0], y: 170 - z * mid[1] }, 340, 340, { thumbs: true }), 340, 340);
  }
  for (const [n, v] of [['video window', G], ['side', S]]) console.log(`${n} cell ${v.W}x${v.H}`);
  const clipped = keyRows.filter(r => inView(PARTS[r], game, G.fit).some(([x, y]) => x < 0 || y < 0 || x > G.W || y > G.H) || inView(PARTS[r], side, S.fit).some(([x, y]) => x < 0 || y < 0 || x > S.W || y > S.H));
  console.log('key cells with anything outside:', clipped.length);
  fs.writeFileSync(path.join(tmp, 'jobs.json'), JSON.stringify(jobs));
  const py = `
import sys, os, json, math
from PIL import Image, ImageDraw, ImageStat
tmp, ref, prefix = sys.argv[1], sys.argv[2], sys.argv[3]
sheets = {}
for job in json.load(open(os.path.join(tmp, 'jobs.json'))):
    w, h = job['w'], job['h']
    cell = Image.frombytes('RGB', (w, h), open(job['file'], 'rb').read())
    d = ImageDraw.Draw(cell)
    if job.get('arrow'):
        (x0, y0), (x1, y1) = job['arrow']; a = math.atan2(y1 - y0, x1 - x0)
        head = [(x1, y1)] + [(x1 - 14 * math.cos(a + s), y1 - 14 * math.sin(a + s)) for s in (0.45, -0.45)]
        d.line((x0, y0, x1, y1), fill=(255, 255, 255), width=5); d.polygon(head, fill=(255, 255, 255))
    if job.get('video'):
        video = Image.open(job['video']).convert('RGB').crop(job['win']).resize((w, h), Image.LANCZOS)
        pair = Image.new('RGB', (w * 2 + 4, h), (0, 0, 0)); pair.paste(video, (0, 0)); pair.paste(cell, (w + 4, 0)); cell = pair
    d = ImageDraw.Draw(cell); d.rectangle((0, 0, 210, 15), fill=(0, 0, 0)); d.text((4, 2), job['label'], fill=(255, 255, 255))
    sheets.setdefault(job['sheet'], []).append(cell)
for name, cells in sheets.items():
    cols = {'side': 6, 'chop': 4, 'hands': 4}.get(name, 2)
    cw, ch = max(c.size[0] for c in cells), max(c.size[1] for c in cells)
    sheet = Image.new('RGB', ((cw + 6) * cols, (ch + 6) * ((len(cells) + cols - 1) // cols)), (255, 255, 255))
    for i, c in enumerate(cells):
        sheet.paste(c, ((i % cols) * (cw + 6), (i // cols) * (ch + 6)))
    out = prefix + '-' + name + '.jpg'
    sheet.save(os.path.join(ref, out), quality=90)
    print(out, sheet.size, 'cells', len(cells), 'std %.0f' % ImageStat.Stat(sheet.convert('L')).stddev[0])
`;
  process.stdout.write(execFileSync(PY, ['-I', '-c', py, tmp, REF, process.env.SHEETS || 'fix2']).toString());
  for (const job of jobs) fs.unlinkSync(job.file);
  fs.unlinkSync(path.join(tmp, 'jobs.json'));
  fs.rmdirSync(tmp);
}
