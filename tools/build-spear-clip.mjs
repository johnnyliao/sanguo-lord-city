// Builds src/client/spearClip.ts from hand-read key angles (scratch-shots/spear-ref/key-angles.json),
// planted-feet leg IK and tip labels; the video is only used for a small refinement.
// Usage: node tools/build-spear-clip.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadFrames, makeCam, render, rbuf, CW, CH, fk } from './fit-spear.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REF = path.join(ROOT, 'scratch-shots/spear-ref');
const FFMPEG = process.env.FFMPEG || 'C:/Users/Johnny/AppData/Local/Programs/Peach/tools/ffmpeg/bin/ffmpeg.exe';
const W = 456, H = 562, ST = 2, D = Math.PI / 180, FLOOR = -3, ANKLE = .252, L1 = .822, L2 = .926;
const json = JSON.parse(fs.readFileSync(path.join(REF, 'key-angles.json')));
const tips = JSON.parse(fs.readFileSync(path.join(REF, 'tips.json')));
const cal = JSON.parse(fs.readFileSync(path.join(REF, 'work/calib.json')));
const camP = { ...cal.cam };
let cam = makeCam(camP);
const G = { ...cal.G, len: 8, grip: .38 }, NOSPEAR = { ...G, len: .01, thick: .001, bwidth: .001 };
const { raw, labels } = loadFrames();
const label = f => labels[(f || 80) - 1];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---------------- math ----------------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(...a), unit = a => mul(a, 1 / (len(a) || 1)), acos = c => Math.acos(clamp(c, -1, 1));
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const conj = q => [-q[0], -q[1], -q[2], q[3]], qnorm = q => { const n = Math.hypot(...q); return q.map(v => v / n); };
const qy = a => [0, Math.sin(a / 2), 0, Math.cos(a / 2)], qx = a => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
const qrot = (q, v) => qmul(qmul(q, [...v, 0]), conj(q)).slice(0, 3);
function fromAxes(x, y, z) { // quaternion of the rotation with columns x, y, z
  const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2], t = m00 + m11 + m22;
  let q;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]; }
  return qnorm(q);
}
function fromTo(a, b) {
  const c = dot(a, b);
  if (c < -.9999) { const x = unit(Math.abs(a[0]) < .9 ? [0, a[2], -a[1]] : [-a[2], 0, a[0]]); return [...x, 0]; }
  return qnorm([...cross(a, b), 1 + c]);
}
const dirOf = (az, el) => [Math.sin(az * D) * Math.cos(el * D), Math.sin(el * D), -Math.cos(az * D) * Math.cos(el * D)];
const imgPt = X => { const d = sub(X, cam.pos), z = Math.max(dot(d, cam.fwd), 1); return [cam.cx + cam.f * dot(d, cam.rt) / z, cam.cy - cam.f * dot(d, cam.up) / z]; };

// ---------------- key channels ----------------
// [torsoYaw, pelvisYaw, lean, drop, rUAz, rUEl, rFAz, rFEl, lUAz, lUEl, lFAz, lFEl]
const KF = Object.keys(json).filter(k => /^\d+$/.test(k)).map(Number).sort((a, b) => a - b);
const AZ = [4, 6, 8, 10];
const PRIOR = KF.map(f => { const v = json[f]; return [v[0], v[1], v[2], v[3], ...v[4], ...v[5], ...v[6], ...v[7]]; });
for (let i = 1; i < KF.length; i++) for (const c of AZ) { while (PRIOR[i][c] - PRIOR[i - 1][c] > 180) PRIOR[i][c] -= 360; while (PRIOR[i][c] - PRIOR[i - 1][c] < -180) PRIOR[i][c] += 360; }
const keys0 = PRIOR;
function pchip(y0, y1, y2, y3, h0, h1, h2, u) {
  const d = (y2 - y1) / h1, slope = (a, b) => a * b <= 0 ? 0 : 2 * a * b / (a + b);
  const m1 = y0 === null ? 0 : slope((y1 - y0) / h0, d), m2 = y3 === null ? 0 : slope(d, (y3 - y2) / h2), u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * y1 + (u3 - 2 * u2 + u) * h1 * m1 + (-2 * u3 + 3 * u2) * y2 + (u3 - u2) * h1 * m2;
}
function channels(f) {
  let i = 0; while (i < KF.length - 2 && KF[i + 1] <= f) i++;
  const u = (f - KF[i]) / (KF[i + 1] - KF[i]), h = n => KF[n + 1] !== undefined && KF[n] !== undefined ? KF[n + 1] - KF[n] : 1;
  return keys0[i].map((v, c) => pchip(i > 0 ? keys0[i - 1][c] : null, v, keys0[i + 1][c], i + 2 < KF.length ? keys0[i + 2][c] : null, h(i - 1), h(i), h(i + 1), u));
}

// ---------------- feet ----------------
// stance: [rightX, rightZ, rightYaw, leftX, leftZ, leftYaw]; +x = character right, -z = camera
const IDLE = [1, 0, -8, -1, 0, 8], LUNGE = [-1, -.2, 80, 1.05, .25, 60], STRADDLE = [1.25, 0, -12, -1.25, 0, 12];
const WIDE = [1.05, .7, -40, -.9, -.9, -15], DEEP = [-1.45, -.15, 85, 1.45, .25, 60];
const LUNGE2 = LUNGE.slice(), STEPS = [[5, 10, LUNGE], [16, 21, STRADDLE], [26, 28, LUNGE2], [34, 37, WIDE], [50, 53, DEEP], [63, 70, IDLE]];
function feet(f) {
  let cur = IDLE;
  for (const [a, b, to] of STEPS) {
    if (f >= b) { cur = to; continue; }
    if (f > a) {
      const u = (f - a) / (b - a), s = u * u * (3 - 2 * u), v = cur.map((x, i) => x + (to[i] - x) * s);
      const moved = k => Math.hypot(to[k] - cur[k], to[k + 1] - cur[k + 1]) > .05;
      return [0, 3].map(k => ({ x: v[k], z: v[k + 1], yaw: v[k + 2], lift: moved(k) ? .22 * Math.sin(Math.PI * u) : 0, planted: !moved(k) }));
    }
    break;
  }
  return [0, 3].map(k => ({ x: cur[k], z: cur[k + 1], yaw: cur[k + 2], lift: 0, planted: true }));
}

// ---------------- pose ----------------
function armJoints(uw, fw, U, prevX, maxTwist, forceX) {
  const u = unit(qrot(conj(U), uw)), v = unit(qrot(conj(U), fw));
  const bend = Math.min(acos(dot(u, v)), 145 * D), n = cross(u, v);
  const proj = x => unit(sub(x, mul(u, dot(x, u))));
  const def = proj(prevX || qrot(fromTo([0, -1, 0], u), [1, 0, 0]));
  const w = clamp(len(n) / Math.sin(35 * D), 0, 1) ** 2;
  let x = len(n) > 1e-4 ? unit(add(mul(proj(n), w), mul(def, 1 - w + .02))) : def;
  if (prevX) { const a = acos(dot(def, x)), lim = maxTwist * D; if (a > lim) x = unit(add(mul(def, Math.sin(a - lim)), mul(x, Math.sin(lim)))); }
  if (forceX) x = unit(add(mul(x, 1 - forceX[1]), mul(proj(forceX[0]), forceX[1])));
  const y = mul(u, -1);
  return { q: fromAxes(x, y, cross(x, y)), bend, x };
}
function legJoints(hip, ankle, yaw, R) {
  const dv = sub(ankle, hip), d = clamp(len(dv), .5, L1 + L2 - 1e-4), n = unit(dv);
  const b = acos((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2)), al = Math.atan2(L2 * Math.sin(b), L1 + L2 * Math.cos(b));
  const fwd = [-Math.sin(yaw * D), 0, -Math.cos(yaw * D)], fp = unit(sub(fwd, mul(n, dot(fwd, n))));
  const t = add(mul(n, Math.cos(al)), mul(fp, Math.sin(al)));
  const z = unit(mul(sub(fwd, mul(t, dot(fwd, t))), -1)), y = mul(t, -1);
  const th = fromAxes(cross(y, z), y, z), sh = qmul(th, qx(-b));
  return [qmul(conj(R), th), -b, qmul(conj(sh), qy(yaw * D))];
}
const hipAt = (R, o, side) => add(add([0, -.8, 0], o), qrot(R, [side * .5, -.2, 0]));
const ankleOf = ft => [ft.x, FLOOR + ANKLE + ft.lift, ft.z];
// move the pelvis horizontally / down until both feet are reachable
function reach(R, o, ft) {
  o = o.slice();
  for (let it = 0; it < 60; it++) {
    let worst = 0;
    ft.forEach((foot, k) => {
      const h = hipAt(R, o, k ? -1 : 1), a = ankleOf(foot), dv = sub(a, h), d = len(dv), max = L1 + L2 - .004;
      if (d <= max) return;
      worst = Math.max(worst, d - max);
      const hz = Math.hypot(dv[0], dv[2]), need = Math.sqrt(Math.max(0, max * max - dv[1] * dv[1]));
      if (hz > need && it < 30) { o[0] += dv[0] / hz * (hz - need) * .7; o[2] += dv[2] / hz * (hz - need) * .7; }
      else o[1] -= (d - max) * .8;
    });
    o[0] = clamp(o[0], -1.2, 1.2); o[2] = clamp(o[2], -1.2, 1.2);
    if (worst < 1e-4) break;
  }
  return o;
}
function pose(f, ch, off, prev, home) {
  const [ty, py, lean, drop] = ch;
  const R = qmul(qy(py * D), qx(-lean / 3 * D)), roll = 16 * clamp(Math.min((f - 38) / 3, (51 - f) / 3), 0, 1);
  const U = qmul(qmul(qy(ty * D), qx(-lean * D)), [0, 0, Math.sin(roll * D / 2), Math.cos(roll * D / 2)]);
  const q = Array.from({ length: 15 }, () => [0, 0, 0, 1]), a = new Array(15).fill(0);
  q[0] = R; q[1] = qmul(conj(R), U);
  // head: look to the front, level
  const hy = ty + clamp(-ty, -70, 70), want = qmul(conj(U), qmul(qy(hy * D), qx(-lean * .15 * D)));
  let b = conj(qmul(q[0], q[1])); if (b[3] < 0) b = b.map(v => -v);
  const ang = 2 * acos(b[3]), max = 78 * D;
  if (ang > max) { const n = Math.hypot(b[0], b[1], b[2]) || 1, k = Math.sin(max / 2) / n; b = [b[0] * k, b[1] * k, b[2] * k, Math.cos(max / 2)]; }
  q[2] = qmul(conj(b), want);
  const x = [];
  [[3, 4, 4], [6, 7, 8]].forEach(([s, e, c], k) => {
    const r = armJoints(dirOf(ch[c], ch[c + 1]), dirOf(ch[c + 2], ch[c + 3]), U, prev && prev.x[k], slow(f) ? 30 : 80, home && f > 68 ? [home.x[k], Math.min(1, (f - 68) / 12)] : null);
    q[s] = r.q; a[e] = r.bend; x.push(r.x);
  });
  const ft = feet(f).map((t, k) => t.planted || ch.length < 18 ? t : { ...t, x: t.x + ch[14 + 2 * k], z: t.z + ch[15 + 2 * k] });
  const o = reach(R, [off[0], -drop, off[1]], ft);
  ft.forEach((foot, k) => {
    const j = k ? 12 : 9, [hq, knee, aq] = legJoints(hipAt(R, o, k ? -1 : 1), ankleOf(foot), foot.yaw, R);
    q[j] = hq; a[j + 1] = knee; q[j + 2] = aq;
  });
  return { o, q, a, s: [0, 0, 0, 1], x };
}

// ---------------- head blob in the video ----------------
function blobs(L) {
  const seen = new Uint8Array(CW * CH), out = [];
  for (let i = 0; i < CW * CH; i++) {
    if (L[i] !== 7 || seen[i]) continue;
    const st = [i], c = []; seen[i] = 1;
    while (st.length) { const j = st.pop(); c.push(j); for (const k of [j - 1, j + 1, j - CW, j + CW]) if (k >= 0 && k < CW * CH && L[k] === 7 && !seen[k]) { seen[k] = 1; st.push(k); } }
    if (c.length >= 60 && c.length < 900) out.push([c.reduce((s, j) => s + j % CW, 0) / c.length * ST + .5, c.reduce((s, j) => s + (j / CW | 0), 0) / c.length * ST + .5]);
  }
  return out;
}
const headBlobs = Array.from({ length: 81 }, (_, f) => blobs(label(f)));
function headTarget(f, pred) {
  let best = null, bd = 60;
  for (const b of headBlobs[f]) { const d = Math.hypot(b[0] - pred[0], b[1] - pred[1]); if (d < bd) { bd = d; best = b; } }
  return best;
}

// ---------------- fit: every frame stays near the hand-read curve; camera from the idle frame ----------------
// channels 0..11 as above, 3 = hip drop (free, the video wins), 12/13 = pelvis x/z
const BASE = Array.from({ length: 81 }, (_, f) => [...channels(f), 0, 0, 0, 0, 0, 0]);
const keys = BASE.map(k => k.slice());
const extra = Array.from({ length: 81 }, () => new Array(18).fill(0));
function bounds(f, c) {
  const e = extra[f][c];
  if (c === 3) return [-.1, 1];
  if (c >= 14) return [-.5, .5];
  if (c >= 12) return [-1.2, 1.2];
  const w = (f % 80 === 0 ? 15 : c === 2 ? 10 : 20);
  let lo = BASE[f][c] - w - (e < 0 ? -e : 0), hi = BASE[f][c] + w + (e > 0 ? e : 0);
  if (c === 2 && f >= 54 && f <= 61) lo = Math.max(lo, 33);
  if (c === 5 && f >= 41 && f <= 48) lo = Math.max(lo, 66);
  return [lo, hi];
}
for (let f = 0; f <= 80; f++) for (const c of [2, 5]) { const [lo, hi] = bounds(f, c); keys[f][c] = clamp(keys[f][c], lo, hi); }
const posed = (f, ch) => pose(f, ch, [ch[12], ch[13]]);
function measure(f, ch) {
  const p = posed(f, ch);
  render(cam, p, NOSPEAR);
  const L = label(f); let m = 0, u = 0, inter = 0, uni = 0;
  for (let k = 0; k < L.length; k++) {
    const t = L[k], r = rbuf[k];
    if (t >= 8 || t === 10 || (!t && !r)) continue;
    uni++; if (t && r) inter++;
    if (t === 7 && r !== 7) continue;
    u++; if (t === r) m++;
  }
  const F = fk(p), lab = tips[f || 80], h = imgPt(F.P[5]), hd = imgPt(F.P[2]), t = headTarget(f, hd);
  return { p, F, ov: m / u, iou: inter / uni, hand: lab ? Math.hypot(h[0] - lab.hand[0], h[1] - lab.hand[1]) : null, head: t ? Math.hypot(hd[0] - t[0], hd[1] - t[1]) : null };
}
const NAMES = ['torsoYaw', 'pelvisYaw', 'lean', 'drop', 'rUaz', 'rUel', 'rFaz', 'rFel', 'lUaz', 'lUel', 'lFaz', 'lFel', 'px', 'pz', 'rfx', 'rfz', 'lfx', 'lfz'];
const SCALE = [15, 15, 8, .15, 18, 18, 18, 18, 18, 18, 18, 18, .15, .15, .25, .25, .25, .25];
function cost(f, ch) {
  const r = measure(f, ch), F = r.F;
  let v = (1 - r.ov) + .5 * (1 - r.iou);
  if (r.hand !== null) v += .01 * Math.min(60, Math.max(0, r.hand - 5));
  v += r.head !== null ? .006 * Math.min(60, Math.max(0, r.head - 3)) : 0;
  for (let c = 0; c < 12; c++) if (c !== 3) v += .006 * ((ch[c] - BASE[f][c]) / 20) ** 2;
  v += .004 * ch[13] ** 2;
  const hand = F.P[5], head = F.P[2];
  v += .5 * Math.max(0, .95 - len(sub(hand, head)));
  if (f >= 41 && f <= 48) v += 4 * Math.max(0, head[1] + .6 + .52 - hand[1]);
  return v;
}
// temporal smoothness of the corrections
function rough(f) {
  let v = 0;
  for (const n of [f - 1, f + 1]) {
    if (n < 0 || n > 80) continue;
    const w = (slow(f) && slow(n) ? .02 : .006) * (f >= 41 && f <= 48 ? 2 : 1);
    for (let c = 0; c < 18; c++) v += w * Math.min(9, (((keys[f][c] - BASE[f][c]) - (keys[n][c] - BASE[n][c])) / SCALE[c]) ** 2);
  }
  // slow phases must not jump
  for (const n of [f - 1, f + 1]) {
    if (n < 0 || n > 80 || !slow(f) || !slow(n)) continue;
    for (const c of [4, 6, 8, 10]) v += .04 * Math.max(0, acos(dot(dirOf(keys[f][c], keys[f][c + 1]), dirOf(keys[n][c], keys[n][c + 1]))) / D - 14) / 2;
    for (const c of [0, 1]) v += .03 * Math.max(0, Math.abs(keys[f][c] - keys[n][c]) - 12) / 2;
  }
  return v;
}
let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
// random restarts inside the bounds (short descent on the best few)
function restart(only, tries) {
  const done = new Set();
  for (const f of only) {
    const ids = groupOf(f);
    if (done.has(ids[0])) continue;
    done.add(ids[0]);
    const total = () => ids.reduce((s, n) => s + cost(n, keys[n]) + rough(n), 0);
    const best0 = ids.map(n => keys[n].slice()), pool = [];
    for (let t = 0; t < tries; t++) {
      const k = t % 3 === 0 ? 1 : .5, mv = NAMES.map((_, c) => rand() < .5 ? (rand() * 2 - 1) * SCALE[c] * 1.6 * k : 0);
      ids.forEach((n, i) => keys[n] = best0[i].map((v, c) => { const [lo, hi] = bounds(n, c); return clamp(v + mv[c], Math.min(lo, v), Math.max(hi, v)); }));
      pool.push([total(), ids.map(n => keys[n].slice())]);
    }
    pool.sort((a, b) => a[0] - b[0]);
    ids.forEach((n, i) => keys[n] = best0[i].slice());
    let best = total(), bk = best0;
    for (const [, start] of pool.slice(0, 3)) {
      ids.forEach((n, i) => keys[n] = start[i].slice());
      const s = descend(ids, ALL, [8, 4, 2], total);
      if (s < best - 1e-4) { best = s; bk = ids.map(n => keys[n].slice()); }
    }
    ids.forEach((n, i) => keys[n] = bk[i].slice());
  }
}
const HOLDS = [[54, 55, 56, 57, 58, 59, 60, 61]];
const groupOf = f => HOLDS.find(h => h.includes(f)) || [f];
function descend(ids, chans, steps, total) {
  let best = total();
  for (const st of steps) {
    for (let it = 0; it < 3; it++) {
      let moved = false;
      for (const c of chans) {
        const d = c === 3 || c >= 12 ? st / 60 : st;
        for (const sg of [1, -1]) {
          const save = ids.map(n => keys[n][c]);
          ids.forEach((n, k) => { const [lo, hi] = bounds(n, c); keys[n][c] = clamp(save[k] + sg * d, Math.min(lo, save[k]), Math.max(hi, save[k])); });
          const s = total();
          if (s < best - 1e-4) { best = s; moved = true; break; }
          ids.forEach((n, k) => keys[n][c] = save[k]);
        }
      }
      if (!moved) break;
    }
  }
  return best;
}
const ALL = [12, 3, 13, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 14, 15, 16, 17];
const t0 = Date.now();
const report = (tag, m) => console.log(`${tag} overlap ${m.ov.toFixed(3)} head ${m.head?.toFixed(1)} hand ${m.hand?.toFixed(1)}`);

// 1. idle frame 80: camera distance/offset + hips + stance, then the idle angles
const syncIdle = () => { keys[0] = keys[80].slice(); };
const idleTotal = () => cost(80, keys[80]);
report('idle before', measure(80, keys[80]));
function camDescend(steps) {
  let best = idleTotal();
  for (const k0 of steps) for (let it = 0; it < 20; it++) {
    let moved = false;
    for (const [k, st] of [['dist', 1], ['ox', 8], ['oy', 8]]) for (const sg of [1, -1]) {
      const save = camP[k]; camP[k] += sg * st * k0; cam = makeCam(camP);
      const s = idleTotal();
      if (s < best - 1e-4) { best = s; moved = true; break; }
      camP[k] = save; cam = makeCam(camP);
    }
    if (!moved) break;
  }
}
function stanceDescend(st, frames) {
  const base = st.base || (st.base = st.slice());
  const total = () => frames.reduce((s, f) => s + cost(f, keys[f]), 0);
  let best = total();
  for (const k0 of [1, .5, .25]) for (let it = 0; it < 4; it++) {
    let moved = false;
    for (let i = 0; i < 6; i++) for (const sg of [1, -1]) {
      const yaw = i % 3 === 2, save = st[i], nv = clamp(save + sg * k0 * (yaw ? 10 : .2), base[i] - (yaw ? 20 : .5), base[i] + (yaw ? 20 : .5));
      if (nv === save) continue;
      st[i] = nv; const s = total();
      if (s < best - 1e-4) { best = s; moved = true; break; }
      st[i] = save;
    }
    if (!moved) break;
  }
}
for (let round = 0; round < 3; round++) {
  descend([80], [3, 12, 13], [12, 6, 3, 1], idleTotal);
  camDescend([1, .5, .2]);
  descend([80], [3, 12, 13], [6, 3, 1], idleTotal);
  stanceDescend(IDLE, [80]);
  descend([80], ALL, [8, 4, 2], idleTotal);
}
syncIdle();
report('idle after', measure(80, keys[80]));
console.log(`camera ${JSON.stringify(camP)} idle drop ${keys[80][3].toFixed(2)} pelvis ${keys[80][12].toFixed(2)},${keys[80][13].toFixed(2)} stance ${IDLE.map(v => v.toFixed(2))}`);

// 2. camera frozen: per frame pelvis first, then angles; stances shared by their planted frames
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const STANCES = [[LUNGE, range(10, 16)], [STRADDLE, range(21, 26)], [LUNGE2, range(28, 34)], [WIDE, range(37, 50)], [DEEP, range(53, 63)]];
function frameSweep(steps, only) {
  const done = new Set();
  for (let f = 1; f < 80; f++) {
    const ids = groupOf(f);
    if (done.has(ids[0]) || (only && !ids.some(n => only.includes(n)))) continue;
    done.add(ids[0]);
    const total = () => ids.reduce((s, n) => s + cost(n, keys[n]) + rough(n), 0);
    // try the neighbours' corrections as alternative starts
    let start = ids.map(n => keys[n].slice()), best = total();
    for (const m of [ids[0] - 1, ids[ids.length - 1] + 1]) {
      ids.forEach(n => keys[n] = keys[n].map((v, c) => { const [lo, hi] = bounds(n, c); return clamp(BASE[n][c] + keys[m][c] - BASE[m][c], lo, hi); }));
      const s = total();
      if (s < best) { best = s; start = ids.map(n => keys[n].slice()); }
      ids.forEach((n, k) => keys[n] = start[k].slice());
    }
    descend(ids, [12, 3, 13], [12, 6, 3], total);
    descend(ids, ALL, steps, total);
  }
}
frameSweep([14, 7, 3]);
for (const [st, fr] of STANCES) stanceDescend(st, fr.filter((_, i) => i % 2 === 0));
frameSweep([10, 5, 2]);
for (const [st, fr] of STANCES) stanceDescend(st, fr.filter((_, i) => i % 2 === 0));
frameSweep([6, 3, 1.5]);

// 3. bad frames: which channel is stuck at its bound; give it 15 more
const atBound = f => NAMES.map((n, c) => { const [lo, hi] = bounds(f, c); return keys[f][c] >= hi - .02 ? [c, 1] : keys[f][c] <= lo + .02 ? [c, -1] : null; }).filter(Boolean);
const low = () => range(1, 79).filter(f => measure(f, keys[f]).ov < .5);
const bad = low();
const lines = bad.map(f => { const b = atBound(f); b.forEach(([c, sg]) => extra[f][c] = 15 * sg); return [f, b.map(([c, sg]) => NAMES[c] + (sg > 0 ? '+' : '-')).join(' ')]; });
for (let round = 0; round < 8 && Date.now() - t0 < 420000; round++) {
  restart(round % 2 ? low() : range(1, 79), round % 2 ? 60 : 24);
  for (const [st, fr] of STANCES) stanceDescend(st, fr.filter((_, i) => i % 2 === round % 2));
  stanceDescend(IDLE, [1, 2, 3, 4, 72, 76, 80]); 
  frameSweep([6, 3, 1.5]);
  console.log(`round ${round} ${((Date.now() - t0) / 1000) | 0}s median ${[...range(1, 80).map(f => measure(f, keys[f % 80 || 80]).ov)].sort((a, b) => a - b)[40].toFixed(3)} below.5 ${low().length}`);
  if (round === 0) syncIdle();
}
console.log(`frames with body overlap < 0.50 before widening: ${bad.length}`);
for (const [f, b] of lines) if (BASE[f] && (json[f] || f % 4 === 0)) console.log(`  f${f} now ${measure(f, keys[f]).ov.toFixed(2)} at bound: ${b || '-'}`);
const tally = {}; lines.forEach(([, b]) => b.split(' ').filter(Boolean).forEach(n => tally[n] = (tally[n] || 0) + 1));
console.log('bound tally', JSON.stringify(tally));
console.log(`fit ${((Date.now() - t0) / 1000) | 0}s`);

// ---------------- body frames ----------------
const poses = [];
for (let f = 0; f <= 80; f++) poses.push(pose(f, keys[f], [keys[f][12], keys[f][13]], poses[f - 1], poses[0]));
poses[80] = { ...poses[0] };
// remove one-frame out-and-back wobbles on the arms and on stepping legs (planted legs are left alone)
const qdeg = (a, b) => 2 * acos(Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])) / D;
const jointQ = (p, j) => j === 4 || j === 7 || j === 10 || j === 13 ? qx(p.a[j]) : p.q[j];
for (let pass = 0; pass < 4; pass++) for (let f = 1; f < 80; f++) {
  const ft = feet(f);
  for (const j of [3, 4, 5, 6, 7, 8]) {
    if (j >= 9 && ft[j >= 12 ? 1 : 0].planted) continue;
    const a = jointQ(poses[f - 1], j), b = jointQ(poses[f], j), c = jointQ(poses[f + 1], j), d = qdeg(a, b), e = qdeg(b, c);
    if (!(d > 11 && e > 11 && qdeg(a, c) < .55 * Math.min(d, e))) continue;
    if (j === 4 || j === 7 || j === 10 || j === 13) poses[f].a[j] = (poses[f - 1].a[j] + 2 * poses[f].a[j] + poses[f + 1].a[j]) / 4;
    else { const s = c[0] * a[0] + c[1] * a[1] + c[2] * a[2] + c[3] * a[3] < 0 ? -1 : 1, t = b[0] * a[0] + b[1] * a[1] + b[2] * a[2] + b[3] * a[3] < 0 ? -1 : 1; poses[f].q[j] = qnorm(a.map((v, i) => (v + 2 * t * b[i] + s * c[i]) / 4)); }
  }
}

// ---------------- spear directions ----------------
const segSeg = (p1, q1, p2, q2) => { // distance between two segments
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2), den = a * e - b * b;
  let s = den > 1e-9 ? clamp((b * f - c * e) / den, 0, 1) : 0, t = (b * s + f) / (e || 1);
  if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
  return len(sub(add(p1, mul(d1, s)), add(p2, mul(d2, t))));
};
function bodyParts(F) {
  const legs = [9, 12].map(j => {
    const at = (n, y) => add(F.P[n], [F.R[n][1] * y, F.R[n][4] * y, F.R[n][7] * y]);
    return [at(j, .421), at(j + 1, .379), at(j + 1, -.547)];
  });
  return { g: F.P[5], head: F.P[2], torso: [F.P[0], F.P[1]], legs };
}
function clear(B, d) { // [head, torso, legs, lowest end] clearances of the shaft
  const t = add(B.g, mul(d, G.len * (1 - G.grip))), u = add(B.g, mul(d, -G.len * G.grip));
  return [segSeg(u, t, B.head, B.head), segSeg(u, t, ...B.torso), Math.min(...B.legs.flatMap(l => [segSeg(u, t, l[0], l[1]), segSeg(u, t, l[1], l[2])])), Math.min(t[1], u[1])];
}
const headTopGap = (B, d) => { // vertical gap between head top and the shaft where it passes over the head
  const k = clamp(dot(sub(B.head, B.g), [d[0], 0, d[2]]) / (d[0] * d[0] + d[2] * d[2] || 1), -G.len * G.grip, G.len * (1 - G.grip));
  return B.g[1] + d[1] * k - (B.head[1] + .6);
};
const clearCost = c => 12 * Math.max(0, .78 - c[0]) + 16 * Math.max(0, .63 - c[1]) + 6 * Math.max(0, .38 - c[2]) + 3 * Math.max(0, FLOOR - .05 - c[3]);
const labelAt = f => {
  const k = f || 80;
  if (tips[k]) return tips[k];
  let a = k, b = k; while (!tips[a]) a--; while (!tips[b]) b++;
  const u = (k - a) / (b - a), mix = n => tips[a][n].map((v, i) => v + (tips[b][n][i] - v) * u);
  return { tip: mix('tip'), hand: mix('hand'), tipOffscreen: true };
};
function imgErr(B, d, lab) {
  const a = imgPt(B.g), b = imgPt(add(B.g, mul(d, 1.5)));
  const e = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(lab.tip[1] - lab.hand[1], lab.tip[0] - lab.hand[0]);
  return Math.abs(Math.atan2(Math.sin(e), Math.cos(e))) / D;
}
const SPIN = f => f >= 41 && f <= 49;
const SPINAZ = { 41: 0, 42: -90, 43: -180, 44: -300, 45: -390, 46: -450, 47: -540, 48: -630, 49: -685 };
function candidates(f, B) {
  const lab = labelAt(f);
  if (SPIN(f)) {
    const out = [];
    for (let daz = -24; daz <= 24; daz += 6) for (let el = -4; el <= 15; el += 1.5) {
      const d = dirOf(SPINAZ[f] + daz, el);
      out.push({ d, c: (daz / 20) ** 2 + ((el - 6) / 12) ** 2 + clearCost(clear(B, d)) + 60 * Math.max(0, .52 - headTopGap(B, d)) });
    }
    return out;
  }
  const out = [], h = imgPt(B.g), view = unit(sub(B.g, cam.pos)), base = Math.atan2(lab.tip[1] - lab.hand[1], lab.tip[0] - lab.hand[0]);
  const want = Math.hypot(lab.tip[0] - lab.hand[0], lab.tip[1] - lab.hand[1]);
  for (let off = -30; off <= 30; off += 5) {
    const an = base + off * D;
    let side = add(mul(cam.rt, Math.cos(an)), mul(cam.up, -Math.sin(an)));
    side = unit(sub(side, mul(view, dot(side, view))));
    for (let phi = -84; phi <= 84; phi += 4) {
      const d = unit(add(mul(side, Math.cos(phi * D)), mul(view, Math.sin(phi * D))));
      const tip = imgPt(add(B.g, mul(d, G.len * (1 - G.grip)))), L = Math.hypot(tip[0] - h[0], tip[1] - h[1]);
      let c = (imgErr(B, d, lab) / 12) ** 2 + clearCost(clear(B, d));
      if (!lab.tipOffscreen) c += Math.min(6, ((L - want) / 45) ** 2);
      else if (tip[0] < W && tip[0] > 0 && tip[1] > 0 && tip[1] < H) c += .6;
      out.push({ d, c });
    }
  }
  return out;
}
// the game's idle carry uses this root-space direction: frames 0/80 must match it, 66..80 stay in front-right of the body
const CARRY = dirOf(60, -20), azDeg = d => Math.atan2(d[0], -d[2]) / D;
function landing(f, B) {
  if (f <= 4) return candidates(f, B).map(n => ({ d: n.d, c: n.c + (5 - f) / 4 * (acos(dot(n.d, CARRY)) / D / 12) ** 2 }));
  if (f < 63 || f > 79) return candidates(f, B);
  if (f < 66) return candidates(f, B).map(n => ({ d: n.d, c: n.c + 8 * Math.max(0, n.d[2]) }));
  const out = [], lab = labelAt(f), pull = Math.max(0, f - 70) / 10;
  for (let az = 42; az <= 98; az += 2) for (let el = -36; el <= 4; el += 2) {
    const d = dirOf(az, el);
    out.push({ d, c: (1 - pull) * (imgErr(B, d, lab) / 12) ** 2 + clearCost(clear(B, d)) + pull * (acos(dot(d, CARRY)) / D / 8) ** 2 });
  }
  return out;
}
const bodies = poses.map(p => bodyParts(fk(p)));
const cands = bodies.map((B, f) => f % 80 ? landing(f, B) : [{ d: CARRY, c: 0 }]);
// phases where the clip should barely move
function slow(f) { return (f <= 2) || (f >= 11 && f <= 14) || (f >= 22 && f <= 26) || (f >= 29 && f <= 34) || (f >= 38 && f <= 40) || (f >= 54 && f <= 62) || f >= 66; }
let acc = [0]; const back = [null];
for (let f = 1; f <= 80; f++) {
  const bk = [];
  acc = cands[f].map(n => {
    let best = Infinity, bi = 0;
    cands[f - 1].forEach((m, j) => {
      const g = acos(dot(m.d, n.d)) / D;
      const c = acc[j] + (SPIN(f) && SPIN(f - 1) ? 0 : (g / 30) ** 2 + (slow(f) ? Math.max(0, g - 26) : Math.max(0, g - 110) / 5));
      if (c < best) { best = c; bi = j; }
    });
    bk.push(bi); return best + n.c;
  });
  back.push(bk);
}
const dirs = [];
for (let f = 80, k = 0; f >= 0; f--) { dirs[f] = cands[f][k].d; if (f) k = back[f][k]; }
for (let f = 56; f <= 61; f++) if (acos(dot(dirs[f], dirs[58])) < 8 * D) dirs[f] = dirs[58];

// ---------------- spear in the hand frame ----------------
const toHand = (F, d) => { const m = F.R[5]; return [m[0] * d[0] + m[3] * d[1] + m[6] * d[2], m[1] * d[0] + m[4] * d[1] + m[7] * d[2], m[2] * d[0] + m[5] * d[1] + m[8] * d[2]]; };
const hd = poses.map((p, f) => toHand(fk(p), dirs[f]));
poses[0].s = fromTo([0, 0, -1], hd[0]);
for (let f = 1; f <= 80; f++) poses[f].s = qnorm(qmul(fromTo(qrot(poses[f - 1].s, [0, 0, -1]), hd[f]), poses[f - 1].s));
const rel = qmul(conj(poses[80].s), poses[0].s);
let roll = 2 * Math.atan2(rel[2], rel[3]); roll = Math.atan2(Math.sin(roll), Math.cos(roll));
for (let f = 1; f <= 80; f++) poses[f].s = qnorm(qmul(poses[f].s, [0, 0, Math.sin(roll * f / 160), Math.cos(roll * f / 160)]));
poses[80].s = poses[0].s;

// ---------------- write clip ----------------
const JN = ['Root', 'Waist', 'Neck', 'RightShoulder', 'RightElbow', 'RightWrist', 'LeftShoulder', 'LeftElbow', 'LeftWrist', 'RightHip', 'RightKnee', 'RightAnkle', 'LeftHip', 'LeftKnee', 'LeftAnkle'];
const neck = p => { let b = conj(qmul(p.q[0], p.q[1])); if (b[3] < 0) b = b.map(v => -v); const ang = 2 * acos(b[3]), max = 78 * D; if (ang > max) { const n = Math.hypot(b[0], b[1], b[2]) || 1, k = Math.sin(max / 2) / n; b = [b[0] * k, b[1] * k, b[2] * k, Math.cos(max / 2)]; } return qnorm(qmul(b, p.q[2])); };
const prevQ = [], rows = poses.map(p => {
  const row = [...p.o];
  for (let j = 0; j <= 15; j++) {
    let q = j === 2 ? neck(p) : j === 4 || j === 7 || j === 10 || j === 13 ? qx(p.a[j]) : j < 15 ? p.q[j] : p.s;
    const last = prevQ[j] || [0, 0, 0, 1];
    if (q[0] * last[0] + q[1] * last[1] + q[2] * last[2] + q[3] * last[3] < 0) q = q.map(v => -v);
    prevQ[j] = q; row.push(...q);
  }
  return row.map(v => Math.round(v * 1e4) / 1e4 || 0);
});
const file = path.join(ROOT, 'src/client/spearClip.ts');
const head = fs.readFileSync(file, 'utf8').split('export const CLIP_FRAMES')[0].replace(/^\/\/ Generated by .*$/m, '// Generated by tools/build-spear-clip.mjs from hand-read key angles. Do not edit by hand.');
fs.writeFileSync(file, `${head}export const CLIP_FRAMES: number[][] = [\n${rows.map(r => `\t[${r.join(', ')}],`).join('\n')}\n];\n/** Spear frame: shaft points to the tip along -Z. Fraction of the total spear length from the butt to the grip point. */\nexport const CLIP_GRIP = ${G.grip.toFixed(3)};\n`);

// ---------------- compare sheets ----------------
const COL = [[0, 0, 0], [255, 24, 0], [20, 30, 210], [225, 202, 0], [0, 190, 40], [25, 225, 245], [255, 130, 0], [190, 200, 210], [125, 90, 55], [45, 60, 90]];
const grid = new Uint8Array(W * H);
for (let g = -5; g <= 5; g++) for (let k = -500; k <= 500; k++) for (const X of [[g, FLOOR, k / 100], [k / 100, FLOOR, g]]) { const [x, y] = imgPt(X); if (x >= 0 && y >= 0 && x < W && y < H) grid[(y | 0) * W + (x | 0)] = 1; }
const overlap = [];
const cw = 420, ch = 380, x0 = 18, y0 = 120, SW = cw * 5, SH = ch * 8;
for (let s = 0; s < 4; s++) {
  const img = Buffer.alloc(SW * SH * 3, 255);
  for (let n = 0; n < 20; n++) {
    const f = s * 20 + n + 1, col = n % 5, row = (n / 5 | 0) * 2;
    render(cam, poses[f], G);
    const L = label(f); let m = 0, u = 0;
    for (let k = 0; k < L.length; k++) { const t = L[k], r = rbuf[k]; if (t === 10 || (!t && !r) || (t === 7 && r !== 7)) continue; u++; if (t === r || (t >= 8 && r >= 8)) m++; }
    overlap.push(m / u);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const sx = x + x0, sy = y + y0, a = ((row * ch + y) * SW + col * cw + x) * 3, b = (((row + 1) * ch + y) * SW + col * cw + x) * 3, q = ((f - 1) * W * H + sy * W + sx) * 3;
      if (sx < W && sy < H) raw.copy(img, a, q, q + 3);
      const c = rbuf[(sy / ST | 0) * CW + (sx / ST | 0)];
      const rgb = c ? COL[c] : sy < H && grid[sy * W + sx] ? [170, 170, 180] : [90, 90, 95];
      img[b] = rgb[0]; img[b + 1] = rgb[1]; img[b + 2] = rgb[2];
      if (x < 2 || y < 2) img[a] = img[a + 1] = img[a + 2] = 0;
    }
    const tens = f / 10 | 0;
    for (let k = 0; k < tens + f % 10; k++) for (let y = 4; y < (k < tens ? 24 : 14); y++) for (let x = 0; x < 4; x++) { const o = (((row + 1) * ch + y) * SW + col * cw + 8 + k * 8 + x) * 3; img[o] = img[o + 1] = img[o + 2] = 255; }
  }
  execFileSync(FFMPEG, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${SW}x${SH}`, '-i', '-', '-q:v', '4', path.join(REF, `fit-compare-${s + 1}.jpg`)], { input: img });
}

// ---------------- acceptance (measured on the written pose) ----------------
const spearAt = f => { const F = fk(poses[f]), m = F.R[5], v = qrot(rows[f].slice(63, 67), [0, 0, -1]); return unit([m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]]); };
const headDy = [];
const FK = poses.map(fk), stat = a => { const s = [...a].sort((x, y) => x - y); return `${s[s.length >> 1].toFixed(1)} / ${s[s.length - 1].toFixed(1)}`; };
const hp = [], se = [], headErr = [], se_bad = [];
for (let f = 1; f <= 80; f++) {
  const lab = tips[f], B = bodyParts(FK[f]);
  const h = imgPt(B.g), t = headTarget(f, imgPt(B.head));
  if (t) { headErr.push(Math.abs(imgPt(B.head)[0] - t[0])); headDy.push(imgPt(B.head)[1] - t[1]); }
  if (!lab) continue;
  hp.push(Math.hypot(h[0] - lab.hand[0], h[1] - lab.hand[1]));
  if (!SPIN(f)) { const e = imgErr(B, dirs[f], lab); se.push(e); if (e > 20) se_bad.push(`${f}:${e.toFixed(0)}`); }
}
const down = j => FK.map(F => unit([-F.R[j][1], -F.R[j][4], -F.R[j][7]]));
const arm = [3, 4, 6, 7].map(down);
const dev = { torsoYaw: 0, pelvisYaw: 0, lean: 0, drop: 0, rUpper: 0, rFore: 0, lUpper: 0, lFore: 0 }, at = {};
const note = (k, v, f) => { if (v > dev[k]) { dev[k] = v; at[k] = f; } };
KF.forEach((f, i) => {
  const P = PRIOR[i], F = FK[f], fy = j => Math.atan2(F.R[j][2], F.R[j][8]) / D, wrap = a => Math.abs(((a % 360) + 540) % 360 - 180);
  note('torsoYaw', wrap(fy(1) - P[0]), f); note('pelvisYaw', wrap(fy(0) - P[1]), f);
  note('lean', Math.abs(acos(F.R[1][4]) / D - Math.abs(P[2])), f); note('drop', Math.abs(-poses[f].o[1] - P[3]), f);
  ['rUpper', 'rFore', 'lUpper', 'lFore'].forEach((k, n) => note(k, acos(dot(arm[n][f], dirOf(P[4 + 2 * n], P[5 + 2 * n]))) / D, f));
});
const soles = { planted: [9, -9], all: [9, -9] }; let slide = 0; const last = [];
for (let f = 0; f <= 80; f++) feet(f).forEach((ft, k) => {
  const j = k ? 14 : 11, R = FK[f].R[j], P = FK[f].P[j];
  let low = 9; for (const x of [-.5, .5]) for (const z of [-.5, .5]) low = Math.min(low, P[1] + R[3] * x - R[4] * .15 + R[5] * z);
  for (const key of ft.planted ? ['planted', 'all'] : ['all']) { soles[key][0] = Math.min(soles[key][0], low - FLOOR); soles[key][1] = Math.max(soles[key][1], low - FLOOR); }
  if (ft.planted && last[k] && last[k].planted) slide = Math.max(slide, len(sub(P, last[k].P)));
  last[k] = { P, planted: ft.planted };
});
const viol = [[], [], []], minc = [9, 9, 9], LIM = [.75, .6, .35];
for (let f = 0; f <= 80; f++) clear(bodyParts(FK[f]), dirs[f]).slice(0, 3).forEach((v, n) => { minc[n] = Math.min(minc[n], v); if (v < LIM[n] - .005) viol[n].push(`${f}:${v.toFixed(2)}`); });
let slowMax = 0, slowAt = '';
let plainMax = 0, plainAt = '';
const qd = (a, b) => 2 * acos(Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])) / D;
for (let f = 1; f <= 80; f++) if (slow(f)) for (let j = 0; j <= 15; j++) { const g = qd(rows[f - 1].slice(3 + 4 * j, 7 + 4 * j), rows[f].slice(3 + 4 * j, 7 + 4 * j)); if (g > slowMax) { slowMax = g; slowAt = `${f}:${JN[j] || 'Spear'}`; } if (g > plainMax && !STEPS.some(([x, y]) => f > x && f <= y)) { plainMax = g; plainAt = `${f}:${JN[j] || 'Spear'}`; } }
const az = range(41, 49).map(f => Math.atan2(dirs[f][0], -dirs[f][2]) / D);
let turn = 0, mono = true; for (let i = 1; i < az.length; i++) { const d = ((az[i] - az[i - 1]) % 360 - 360) % 360; turn += d; if (d < -200) mono = false; }
const ov = [...overlap].sort((a, b) => a - b);
console.log([
  `hand px med/max ${stat(hp)}   head x px med/max ${stat(headErr)}`,
  `spear dir deg med/max ${stat(se)} (non-spin) over20: ${se_bad.join(' ') || '-'}`,
  `max dev from JSON: ${Object.entries(dev).map(([k, v]) => `${k} ${v.toFixed(k === 'drop' ? 2 : 0)}@${at[k] ?? '-'}`).join(', ')}`,
  `lean@58 ${(acos(FK[58].R[1][4]) / D).toFixed(1)}   rUpper el 42-48 min ${Math.min(...range(42, 48).map(f => Math.asin(arm[0][f][1]) / D)).toFixed(1)}`,
  `hand above head top 41-48 min ${Math.min(...range(41, 48).map(f => FK[f].P[5][1] - FK[f].P[2][1] - .6)).toFixed(2)}   shaft over head top min ${Math.min(...range(41, 48).map(f => headTopGap(bodyParts(FK[f]), dirs[f]))).toFixed(2)}`,
  `spin turns ${(-turn / 360).toFixed(2)} monotone ${mono}, el ${range(41, 49).map(f => Math.round(Math.asin(dirs[f][1]) / D)).join(' ')}`,
  `soles vs floor planted ${soles.planted.map(v => v.toFixed(2)).join('..')}, all ${soles.all.map(v => v.toFixed(2)).join('..')}   planted slide ${slide.toFixed(3)}`,
  `carry dir err f0 ${(acos(dot(spearAt(0), CARRY)) / D).toFixed(1)} f80 ${(acos(dot(spearAt(80), CARRY)) / D).toFixed(1)}   az 66-80 ${Math.min(...range(66, 80).map(f => azDeg(spearAt(f)))).toFixed(0)}..${Math.max(...range(66, 80).map(f => azDeg(spearAt(f)))).toFixed(0)}`,
  `az 58-80 ${range(58, 80).map(f => azDeg(spearAt(f)).toFixed(0)).join(' ')}`,
  `head px med/max ${stat(range(1, 80).map(f => measure(f, keys[f]).head).filter(v => v !== null))}`,
  `head y px (model-video) median ${[...headDy].sort((a, b) => a - b)[headDy.length >> 1].toFixed(1)}`,
  `clearance min head/torso/legs ${minc.map(v => v.toFixed(2)).join('/')}`,
  `violations head[${viol[0].join(' ')}] torso[${viol[1].join(' ')}] legs[${viol[2].join(' ')}]`,
  `overlap by frame ${[2, 10, 21, 28, 33, 37, 45, 50, 58, 66, 80].map(f => `${f}:${overlap[f - 1].toFixed(2)}`).join(' ')}`,
  `slow max deg/frame ${slowMax.toFixed(1)} @${slowAt}, outside step windows ${plainMax.toFixed(1)} @${plainAt}   overlap median ${ov[40].toFixed(3)}   ${((Date.now() - t0) / 1000) | 0}s`,
].join('\n'));
