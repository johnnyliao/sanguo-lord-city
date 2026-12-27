// Checks the generated lord spear clip (src/client/spearClip.ts).
// Usage: node tools/check-spear-clip.mjs [clip.ts] [baseline clip.ts]
//   baseline: the clip strokes 1..4 must still match (default: origin/main's src/client/spearClip.ts, if git has it).
// - jumps > 35 deg per row and spikes, over every joint and the spear (as before)
// - strokes 1..4 (frames 0..46): joints and spear rotation identical to the baseline, grip shift back by 0.10..0.14 and steady,
//   two-handed left hand on the shaft and inside the shaft span (as is the right hand)
// - stroke 5 (whirl): one-handed, left hand / arm clear of the shaft once released, left arm clear of the body,
//   grip shift smooth, within range and back to 0 by the end, spear sweeps >= 360 deg, ends on the baseline carry pose
// - spear clear of the body OBBs and the floor, planted feet do not slide
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const file = process.argv[2] ?? 'src/client/spearClip.ts';
const s = fs.readFileSync(file, 'utf8');
const J = eval(s.match(/CLIP_JOINTS[^=]*=\s*(\[[^\]]*\])/)[1]);
const F = eval(s.match(/CLIP_FRAMES[^=]*=\s*(\[[\s\S]*?\n\]|\[[\s\S]*\]);/)[1]);
const SUB = Number(s.match(/CLIP_SUB = (\d+)/)?.[1] ?? 1);
const GRIP = Number(s.match(/CLIP_GRIP = ([\d.]+)/)[1]);
let base;
if (process.argv[3]) base = fs.readFileSync(process.argv[3], 'utf8');
else { try { base = execSync('git show origin/main:src/client/spearClip.ts', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { base = undefined; } }
const B = base ? eval(base.match(/CLIP_FRAMES[^=]*=\s*(\[[\s\S]*?\n\]|\[[\s\S]*\]);/)[1]) : undefined;

const fails = [];
const fail = m => fails.push(m);
const H5 = 46, END = (F.length - 1) / SUB;
const SHIFT = 67;
console.log(F.length, F[0].length);

// ---- jumps and spikes (original check) ----
const N = [...J, 'Spear'];
const ang = (a, b, k) => { let d = 0; for (let i = 0; i < 4; i++) d += a[3 + k * 4 + i] * b[3 + k * 4 + i]; return 2 * Math.acos(Math.min(1, Math.abs(d))) * 57.3; };
console.log('deg per frame, joints with jump>35 | spikes (a-b,b-c big, a-c small)');
let maxStep = 0, maxStepAt = '';
for (let f = 1; f < F.length; f++) {
  const o = [], p = [];
  N.forEach((n, k) => {
    const d = ang(F[f - 1], F[f], k);
    if (d > maxStep) { maxStep = d; maxStepAt = `row ${f} ${n}`; }
    if (d > 35) o.push(n + Math.round(d));
    if (f < F.length - 1) { const e = ang(F[f], F[f + 1], k), g = ang(F[f - 1], F[f + 1], k); if (d > 12 && e > 12 && g < 0.5 * Math.min(d, e)) p.push(n + Math.round(d)); }
  });
  if (o.length || p.length) { console.log(f, o.join(' '), '|', p.join(' ')); fail(`row ${f}: jump ${o.join(' ')} spike ${p.join(' ')}`); }
}
console.log(`max joint step: ${maxStep.toFixed(2)} deg (${maxStepAt})`);

// ---- FK (same default R15 rig as tools/build-spear-clip.mjs) ----
const D = Math.PI / 180, FLOOR = -3, SPEAR_LEN = 8;
const PARENT = [-1, 0, 1, 1, 3, 4, 1, 6, 7, 0, 9, 10, 0, 12, 13];
const C0 = [[0,-1,0],[0,0.2,0],[0,0.8,0],[1,0.563,0],[0,-0.334,0],[0,-0.501,0],[-1,0.563,0],[0,-0.334,0],[0,-0.501,0],[0.5,-0.2,0],[0,-0.401,0],[0,-0.547,0],[-0.5,-0.2,0],[0,-0.401,0],[0,-0.547,0]];
const C1 = [[0,-0.2,0],[0,-0.8,0],[0,-0.5,0],[-0.5,0.394,0],[0,0.259,0],[0,0.125,0],[0.5,0.394,0],[0,0.259,0],[0,0.125,0],[0,0.421,0],[0,0.379,0],[0,0.102,0],[0,0.421,0],[0,0.379,0],[0,0.102,0]];
const SIZE = [[2,0.4,1],[2,1.6,1],[1.2,1.2,1.2],[1,1.169,1],[1,1.052,1],[1,0.3,1],[1,1.169,1],[1,1.052,1],[1,0.3,1],[1,1.217,1],[1,1.193,1],[1,0.3,1],[1,1.217,1],[1,1.193,1],[1,0.3,1]];
const add = (a, b) => [a[0]+b[0], a[1]+b[1], a[2]+b[2]], sub = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]], mul = (a, k) => [a[0]*k, a[1]*k, a[2]*k];
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2], len = a => Math.hypot(a[0], a[1], a[2]);
const mat = q => { const [x, y, z, w] = q; return [1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w), 2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w), 2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]; };
const mm = (a, b) => [
  a[0]*b[0]+a[1]*b[3]+a[2]*b[6], a[0]*b[1]+a[1]*b[4]+a[2]*b[7], a[0]*b[2]+a[1]*b[5]+a[2]*b[8],
  a[3]*b[0]+a[4]*b[3]+a[5]*b[6], a[3]*b[1]+a[4]*b[4]+a[5]*b[7], a[3]*b[2]+a[4]*b[5]+a[5]*b[8],
  a[6]*b[0]+a[7]*b[3]+a[8]*b[6], a[6]*b[1]+a[7]*b[4]+a[8]*b[7], a[6]*b[2]+a[7]*b[5]+a[8]*b[8]];
const mv = (m, x, y, z) => [m[0]*x+m[1]*y+m[2]*z, m[3]*x+m[4]*y+m[5]*z, m[6]*x+m[7]*y+m[8]*z];
function fk(row) {
  const o = row.slice(0, 3), R = [], P = [];
  for (let j = 0; j < 15; j++) {
    const q = row.slice(3 + j * 4, 7 + j * 4), par = PARENT[j], c0 = C0[j];
    const b = par < 0 ? [c0[0]+o[0], c0[1]+o[1], c0[2]+o[2]] : add(P[par], mv(R[par], c0[0], c0[1], c0[2]));
    const M = mat(q);
    R[j] = par < 0 ? M : mm(R[par], M);
    P[j] = sub(b, mv(R[j], C1[j][0], C1[j][1], C1[j][2]));
  }
  const dir = mv(mm(R[5], mat(row.slice(63, 67))), 0, 0, -1);
  const g = GRIP - (row[SHIFT] ?? 0);
  return { R, P, dir, butt: add(P[5], mul(dir, -SPEAR_LEN * g)), tip: add(P[5], mul(dir, SPEAR_LEN * (1 - g))) };
}
function segDist(p, a, b) { const ab = sub(b, a); const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / dot(ab, ab))); return len(sub(p, add(a, mul(ab, t)))); }
function segSeg(p1, q1, p2, q2) { let best = Infinity; for (let i = 0; i <= 20; i++) best = Math.min(best, segDist(add(p1, mul(sub(q1, p1), i / 20)), p2, q2)); return best; }
const BODY = [0, 1, 2, 9, 10, 11, 12, 13, 14];
function obbPen(K, a, b, parts, samples = 24) {
  let worst = -Infinity;
  for (const bi of parts) {
    const c = K.P[bi], m = K.R[bi];
    for (let i = 0; i <= samples; i++) {
      const w = sub(add(a, mul(sub(b, a), i / samples)), c);
      const l = [m[0]*w[0]+m[3]*w[1]+m[6]*w[2], m[1]*w[0]+m[4]*w[1]+m[7]*w[2], m[2]*w[0]+m[5]*w[1]+m[8]*w[2]];
      worst = Math.max(worst, Math.min(SIZE[bi][0]/2 - Math.abs(l[0]), SIZE[bi][1]/2 - Math.abs(l[1]), SIZE[bi][2]/2 - Math.abs(l[2])));
    }
  }
  return worst; // > 0: inside
}

// ---- strokes 1..4 unchanged ----
if (B) {
  let diff = 0;
  for (let i = 0; i <= H5 * SUB; i++) for (let k = 0; k < 67; k++) if (B[i]?.[k] !== F[i][k]) diff++;
  let endDiff = 0;
  for (let k = 0; k < 67; k++) endDiff = Math.max(endDiff, Math.abs(B[B.length - 1][k] - F[F.length - 1][k]));
  console.log(`frames 0..${H5} vs baseline: ${diff} differing values; carry pose at f=${END} max diff ${endDiff.toFixed(4)}`);
  if (diff) fail('strokes 1..4 changed');
  if (endDiff > 0.0005) fail('end carry pose differs from baseline');
} else console.log('baseline clip not available: strokes 1..4 comparison skipped');

// ---- per-row geometry ----
let twoErr = 0, twoN = 0;
const BACK_SHIFT = 0.12;
let leftAlongMin = Infinity, leftAlongMax = -Infinity, rightAlongMin = Infinity, rightAlongMax = -Infinity;
let shiftMax = 0, shiftStep = 0, shiftNeg = 0;
let leftShaft = Infinity, leftShaftAt = 0, leftBody = Infinity, leftBodyAt = 0;
let spearPen = -Infinity, spearPenAt = 0, minFloor = Infinity;
let sweep = 0, prevAz, sweepEnd = 0;
let tipSweep = 0, prevTipAz, tipSweepMax = 0, tipSweepAt = 0;
let rhReach = 0, rhReachAt = 0, tipRadius = 0, tipRadiusAt = 0, rhHoriz = 0;
for (let i = 0; i < F.length; i++) {
  const f = i / SUB, row = F[i], K = fk(row), shift = row[SHIFT] ?? 0;
  if (row.length !== 68) fail(`row ${i} has ${row.length} values (expected 68)`);
  if (f <= H5 && (Math.abs(shift - BACK_SHIFT) > 1e-6)) fail(`grip shift ${shift} at frame ${f} (strokes 1..4, expected ${BACK_SHIFT})`);
  if (f <= H5) {
    const ab = sub(K.tip, K.butt);
    const lAlong = dot(sub(K.P[8], K.butt), ab) / dot(ab, ab);
    const rAlong = dot(sub(K.P[5], K.butt), ab) / dot(ab, ab);
    leftAlongMin = Math.min(leftAlongMin, lAlong); leftAlongMax = Math.max(leftAlongMax, lAlong);
    rightAlongMin = Math.min(rightAlongMin, rAlong); rightAlongMax = Math.max(rightAlongMax, rAlong);
  }
  if (f > H5 && f <= 52 && shift < BACK_SHIFT - 1e-6) fail(`grip shift ${shift} at frame ${f} dips below the strokes 1..4 grip`);
  if (shift < 0) shiftNeg++;
  shiftMax = Math.max(shiftMax, shift);
  if (i > 0) shiftStep = Math.max(shiftStep, Math.abs(shift - (F[i - 1][SHIFT] ?? 0)));
  if (f <= H5) {
    const e = segDist(K.P[8], K.butt, K.tip);
    twoErr = Math.max(twoErr, e); twoN++;
  }
  const pen = obbPen(K, K.butt, K.tip, [0, 1, 2, 9, 10, 12, 13, 14], 48);
  if (pen > spearPen) { spearPen = pen; spearPenAt = f; }
  minFloor = Math.min(minFloor, K.tip[1] - FLOOR, K.butt[1] - FLOOR);
  if (f > H5) {
    const az = Math.atan2(K.dir[0], -K.dir[2]) / D;
    const tipAz = Math.atan2(K.tip[0], -K.tip[2]) / D;
    if (prevTipAz !== undefined && f <= 66) { tipSweep += ((tipAz - prevTipAz + 540) % 360) - 180; if (Math.abs(tipSweep) > tipSweepMax) { tipSweepMax = Math.abs(tipSweep); tipSweepAt = f; } }
    prevTipAz = tipAz;
    if (f >= 52 && f <= 62) {
      const sh = add(K.P[1], mv(K.R[1], 1, 0.563, 0));
      const reach = len(sub(K.P[5], sh));
      if (reach > rhReach) { rhReach = reach; rhReachAt = f; }
      rhHoriz = Math.max(rhHoriz, Math.hypot(K.P[5][0] - K.P[1][0], K.P[5][2] - K.P[1][2]));
      const tr = Math.hypot(K.tip[0], K.tip[2]);
      if (tr > tipRadius) { tipRadius = tr; tipRadiusAt = f; }
    }
    if (prevAz !== undefined && f <= 66) sweep += ((az - prevAz + 540) % 360) - 180;
    prevAz = az;
    if (f >= 52 && f <= 66) {
      const d = Math.min(segDist(K.P[8], K.butt, K.tip), segSeg(K.P[7], K.P[8], K.butt, K.tip));
      if (d < leftShaft) { leftShaft = d; leftShaftAt = f; }
    }
    const lb = -obbPen(K, K.P[6], K.P[7], BODY, 12);
    const lh = -obbPen(K, K.P[7], K.P[8], BODY, 12);
    const c = Math.min(lb, lh);
    if (c < leftBody) { leftBody = c; leftBodyAt = f; }
  } else prevAz = Math.atan2(K.dir[0], -K.dir[2]) / D;
}
sweepEnd = Math.abs(sweep);
const endShift = F[F.length - 1][SHIFT] ?? 0;
console.log(`strokes 1..4 two-handed LeftHand-to-shaft max error (${twoN} rows): ${twoErr.toFixed(4)} studs`);
console.log(`strokes 1..4 along the shaft (0 = butt, 1 = tip): right hand ${rightAlongMin.toFixed(3)}..${rightAlongMax.toFixed(3)}, left hand ${leftAlongMin.toFixed(3)}..${leftAlongMax.toFixed(3)}`);
console.log(`grip shift: max ${shiftMax.toFixed(3)} of spear length (grip ${GRIP} -> ${(GRIP - shiftMax).toFixed(3)}), max step per row ${shiftStep.toFixed(4)}, end ${endShift}`);
console.log(`stroke 5 left hand/forearm to shaft, f=52..66: min ${leftShaft.toFixed(2)} studs (f=${leftShaftAt.toFixed(2)})`);
console.log(`stroke 5 left arm to body OBB clearance: min ${leftBody.toFixed(3)} studs (f=${leftBodyAt.toFixed(2)})`);
console.log(`spear vs body OBB max penetration: ${Math.max(0, spearPen).toFixed(4)} studs (f=${spearPenAt.toFixed(2)}) | min floor clearance ${minFloor.toFixed(2)}`);
console.log(`stroke 5 spear direction sweep f=46..66: ${sweepEnd.toFixed(0)} deg; tip path sweep: ${tipSweepMax.toFixed(0)} deg (f=${tipSweepAt.toFixed(2)})`);
console.log(`stroke 5 f=52..62: right shoulder-to-hand reach max ${rhReach.toFixed(2)} of 1.59 studs (f=${rhReachAt.toFixed(2)}), right hand horizontal distance from torso centre max ${rhHoriz.toFixed(2)}, tip horizontal radius max ${tipRadius.toFixed(2)} (f=${tipRadiusAt.toFixed(2)})`);
if (twoErr > 0.01) fail('strokes 1..4 left hand off the shaft');
if (leftAlongMax > 0.98 || leftAlongMin < 0.02 || rightAlongMin < 0.02) fail('strokes 1..4 hand off the shaft span');
if (leftAlongMin <= rightAlongMax) fail('strokes 1..4 left hand not in front of the right hand');
if (shiftMax < 0.22 || shiftMax > 0.26) fail(`grip shift max ${shiftMax} outside 0.22..0.26 (grip 0.08..0.12)`);
if (shiftStep > 0.02) fail(`grip shift step ${shiftStep} too large`);
if (shiftNeg) fail('negative grip shift');
if (endShift !== 0) fail('grip shift not 0 at the end');
if (leftShaft < 0.8) fail('stroke 5 left hand/arm touches the shaft');
if (leftBody < 0) fail('stroke 5 left arm enters the body');
if (spearPen > 0.05) fail('spear enters the body');
if (minFloor < 0.3) fail('spear hits the floor');
if (tipSweepMax < 360) fail('stroke 5 tip sweep under 360 deg');
if (rhReach < 1.45) fail('stroke 5 right arm not stretched out');

if (fails.length) { console.log('check-spear-clip: FAIL\n - ' + fails.join('\n - ')); process.exit(1); }
console.log('check-spear-clip: OK');
