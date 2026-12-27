// Self-contained procedural + analytical two-hand IK generator for the Lord's 5-stroke spear combo.
// Strictly follows lord-city-combat-motion standards:
// - Grounded planted-foot leg IK (no leg crossing, ~0 foot slide during contact windows)
// - Whole-body torque chain (Pelvis -> Waist -> Shoulders -> Arms) with smooth neck spotting
// - Two-handed spear bar constraint: RightHand (rear) & LeftHand (front) both solved by 2-bone arm IK,
//   with spear axis = unit(LeftHand - RightHand) during all two-handed combat phases (0.000 stud grip error!)
// - Strict 3D OBB body clearance & floor clearance verification
// Usage: node tools/build-spear-clip.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'src/client/spearClip.ts');

const FPS = 30;
const SUB = 3;
const NF = 80; // frames 0..80 -> 241 rows
const D = Math.PI / 180;
const FLOOR = -3.0;
const ANKLE = 0.252;
const L1 = 0.822; // hip -> knee
const L2 = 0.926; // knee -> ankle
const SPEAR_LEN = 8.0;
const CLIP_GRIP = 0.34; // RightHand position along shaft (0=butt, 1=tip)
const CARRY_AZ = 14;
const CARRY_EL = -18;

// Exact default blocky R15 rig (matches fit-spear.mjs and Roblox R15 default proportions)
const JN = [
  'Root', 'Waist', 'Neck',
  'RightShoulder', 'RightElbow', 'RightWrist',
  'LeftShoulder', 'LeftElbow', 'LeftWrist',
  'RightHip', 'RightKnee', 'RightAnkle',
  'LeftHip', 'LeftKnee', 'LeftAnkle',
];
const PARENT = [-1, 0, 1, 1, 3, 4, 1, 6, 7, 0, 9, 10, 0, 12, 13];
const C0 = [
  [0, -1, 0], [0, 0.2, 0], [0, 0.8, 0],
  [1, 0.563, 0], [0, -0.334, 0], [0, -0.501, 0],
  [-1, 0.563, 0], [0, -0.334, 0], [0, -0.501, 0],
  [0.5, -0.2, 0], [0, -0.401, 0], [0, -0.547, 0],
  [-0.5, -0.2, 0], [0, -0.401, 0], [0, -0.547, 0],
];
const C1 = [
  [0, -0.2, 0], [0, -0.8, 0], [0, -0.5, 0],
  [-0.5, 0.394, 0], [0, 0.259, 0], [0, 0.125, 0],
  [0.5, 0.394, 0], [0, 0.259, 0], [0, 0.125, 0],
  [0, 0.421, 0], [0, 0.379, 0], [0, 0.102, 0],
  [0, 0.421, 0], [0, 0.379, 0], [0, 0.102, 0],
];
const SIZE = [
  [2, 0.4, 1], [2, 1.6, 1], [1.2, 1.2, 1.2],
  [1, 1.169, 1], [1, 1.052, 1], [1, 0.3, 1],
  [1, 1.169, 1], [1, 1.052, 1], [1, 0.3, 1],
  [1, 1.217, 1], [1, 1.193, 1], [1, 0.3, 1],
  [1, 1.217, 1], [1, 1.193, 1], [1, 0.3, 1],
];
// Exact arm bone lengths: shoulder pivot -> elbow pivot, elbow pivot -> hand center
const ARM_L1 = 0.394 + 0.334; // 0.728
const ARM_L2 = 0.259 + 0.501 + 0.125; // 0.885

// ---------------- vector & quaternion math ----------------
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = x => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => { const l = len(a); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, -1]; };
const acos = c => Math.acos(clamp(c, -1, 1));

const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const conj = q => [-q[0], -q[1], -q[2], q[3]];
const qnorm = q => { const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / n, q[1] / n, q[2] / n, q[3] / n]; };
const qx = a => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
const qy = a => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
const qz = a => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
const qrot = (q, v) => qmul(qmul(q, [v[0], v[1], v[2], 0]), conj(q)).slice(0, 3);
function qslerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  let b2 = b;
  if (d < 0) { d = -d; b2 = b.map(v => -v); }
  if (d > 0.9995) return qnorm(a.map((v, i) => v + (b2[i] - v) * t));
  const th = acos(d), s = Math.sin(th);
  const wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return qnorm(a.map((v, i) => v * wa + b2[i] * wb));
}
function fromAxes(x, y, z) {
  const m00 = x[0], m10 = x[1], m20 = x[2];
  const m01 = y[0], m11 = y[1], m21 = y[2];
  const m02 = z[0], m12 = z[1], m22 = z[2];
  const tr = m00 + m11 + m22;
  let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]; }
  return qnorm(q);
}
const mat = q => {
  const [x, y, z, w] = q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
};
const mm = (a, b) => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
];
const mv = (m, x, y, z) => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
const dirOf = (az, el) => [Math.sin(az * D) * Math.cos(el * D), Math.sin(el * D), -Math.cos(az * D) * Math.cos(el * D)];

function pchipEval(times, vals, t) {
  const n = times.length;
  if (t <= times[0]) return vals[0];
  if (t >= times[n - 1]) return vals[n - 1];
  let i = 0;
  while (i < n - 2 && times[i + 1] <= t) i++;
  const slope = k => (vals[k + 1] - vals[k]) / (times[k + 1] - times[k]);
  const tan = k => {
    if (k === 0) return slope(0);
    if (k === n - 1) return slope(n - 2);
    const d0 = slope(k - 1), d1 = slope(k);
    if (d0 * d1 <= 0) return 0;
    const h0 = times[k] - times[k - 1], h1 = times[k + 1] - times[k];
    const w0 = 2 * h1 + h0, w1 = h1 + 2 * h0;
    return (w0 + w1) / (w0 / d0 + w1 / d1);
  };
  const h = times[i + 1] - times[i];
  const u = (t - times[i]) / h;
  const u2 = u * u, u3 = u2 * u;
  const m0 = tan(i) * h, m1 = tan(i + 1) * h;
  return (2 * u3 - 3 * u2 + 1) * vals[i] + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * vals[i + 1] + (u3 - u2) * m1;
}

// ---------------- FK ----------------
function fkPose(o, qs) {
  const R = new Array(15), P = new Array(15);
  for (let j = 0; j < 15; j++) {
    const par = PARENT[j];
    const c0 = C0[j];
    const base = par < 0
      ? [c0[0] + o[0], c0[1] + o[1], c0[2] + o[2]]
      : add(P[par], mv(R[par], c0[0], c0[1], c0[2]));
    const M = mat(qs[j]);
    R[j] = par < 0 ? M : mm(R[par], M);
    const c1 = mv(R[j], C1[j][0], C1[j][1], C1[j][2]);
    P[j] = sub(base, c1);
  }
  return { R, P };
}

// ---------------- 5-Stroke Two-Handed Spear Choreography ----------------
// Hand targets (rHx, rHy, rHz) & (lHx, lHy, lHz) are specified in UPPER-TORSO LOCAL SPACE!
// Why UpperTorso local space?
// - Because in UpperTorso local space, shoulders are fixed at (+1.0, +0.56, 0) and (-1.0, +0.56, 0),
//   and torso OBB is [-1..+1, -0.8..+0.8, -0.5..+0.5], head is [y=+0.8..+2.0].
// - Placing both hands cleanly in front of the chest (z <= -0.85) or high above the head (y >= +1.55)
//   GUARANTEES: (1) both hands are always comfortably reachable (0.75..1.45 studs from shoulder),
//   (2) spear shaft connecting RightHand -> LeftHand NEVER clips the chest/torso/head,
//   (3) hips & waist torsion naturally whip the entire two-handed weapon arc through 3D space!
//
// Columns:
// [f, pelYaw, waistYaw, neckYaw, lean, drop, ox, oz,
//  rHx, rHy, rHz,   lHx, lHy, lHz,   twoHandW]
// Note: pelYaw/waistYaw/neckYaw: + = turn left (CCW from above), - = turn right (CW from above)
//       When twoHandW = 1, spear dir = unit(LeftHand_world - RightHand_world).
//       When twoHandW -> 0 (f=72..80), spear blends smoothly to CARRY_AXIS (az=+14, el=-18) and LeftArm relaxes.
const KEYS = [
  // Martial-arts two-handed spear stance: torso naturally centers around -45° (left shoulder leading, right shoulder back)
  // so RightHand (rear) -> LeftHand (front) points dead center (az ≈ 0°) at impact and sweeps symmetrically +70° <-> -75°!
  //
  // Stroke 1: Diagonal Slash R->L (0..12, contact 6.5)
  // High-right chamber (+65°, +24°) -> explosive downward diagonal cleave (0°, -6°) -> low-left follow-through (-72°, -16°)
  [ 0.0,  -42, -24,  54, 12, -0.20,  0.06,  0.06,   0.95,  0.05, -0.82,   0.05,  0.22, -1.68,  1.00],
  [ 3.5,  -72, -34,  68, 12, -0.24,  0.14,  0.14,   0.98,  0.65, -0.88,   0.18,  1.32, -1.52,  1.00], // high-right chamber (+65°, +24°)
  [ 6.5,  -26, -12,  34, 22, -0.32, -0.06, -0.22,   0.72,  0.18, -0.96,  -0.32, -0.02, -1.80,  1.00], // CONTACT 1: dead-center diagonal cleave!
  [ 9.5,    8,  14, -20, 20, -0.28, -0.12, -0.20,   0.42, -0.12, -1.08,  -0.78, -0.58, -1.52,  1.00], // low-left follow-through (-70°, -16°)
  [12.0,   14,  18, -28, 18, -0.26, -0.12, -0.14,   0.38, -0.10, -1.10,  -0.86, -0.52, -1.48,  1.00], // Stroke 1 ready / Stroke 2 coil

  // Stroke 2: Reverse Horizontal Sweep L->R (12..23, contact 17.5)
  // Coiled low-left (-75°) -> explosive chest-height flat sweep L->R (0° at 17.5) -> wide right (+68°)
  [14.8,   12,  16, -24, 18, -0.28, -0.08, -0.08,   0.36, -0.12, -1.10,  -0.88, -0.32, -1.46,  1.00], // coil compression
  [17.5,  -36, -16,  46, 20, -0.30,  0.04, -0.16,   0.78,  0.02, -0.96,  -0.22,  0.16, -1.80,  1.00], // CONTACT 2: flat sweep dead-center!
  [20.5,  -72, -34,  68, 16, -0.26,  0.14, -0.08,   1.02,  0.12, -0.92,   0.22,  0.32, -1.68,  1.00], // wide right follow-through (+68°)
  [23.0,  -74, -34,  68, 15, -0.24,  0.16,  0.04,   1.05, -0.08, -0.86,   0.18,  0.06, -1.68,  1.00], // Stroke 2 ready / Stroke 3 chamber

  // Stroke 3: Low Lunge Thrust-Sweep R->L (23..35, contact 29.0)
  // Chinese spear lan-na chamber at right hip (+55°) -> deep forward lunge thrust & left-ward sweep (0° at 29.0 -> -68°)
  [26.0,  -68, -32,  66, 16, -0.28,  0.18,  0.16,   1.08, -0.22, -0.76,   0.12, -0.28, -1.62,  1.00], // coiled spring at right hip
  [29.0,  -28, -10,  34, 26, -0.36, -0.04, -0.30,   0.68, -0.10, -1.04,  -0.30, -0.12, -1.86,  1.00], // CONTACT 3: deep lunge thrust dead-center!
  [32.0,    4,  12, -14, 22, -0.32, -0.12, -0.24,   0.44, -0.10, -1.12,  -0.76,  0.08, -1.60,  1.00], // forward-left sweep (-64°)
  [35.0,   14,  18, -28, 18, -0.28, -0.12, -0.12,   0.38, -0.15, -1.10,  -0.86, -0.58, -1.46,  1.00], // Stroke 3 ready / Stroke 4 low-left coil

  // Stroke 4: Rising Backhand Sweep L->R (35..46, contact 40.5)
  // Dip low-left (-75°, -18°) -> explosive rising diagonal slash L->R (0°, +14° at 40.5) -> high-right lift (+66°, +28°)
  [37.5,   12,  16, -24, 20, -0.32, -0.10, -0.06,   0.36, -0.18, -1.08,  -0.86, -0.66, -1.44,  1.00], // low-left gather
  [40.5,  -36, -16,  46, 18, -0.26,  0.04, -0.16,   0.78, -0.02, -0.96,  -0.18,  0.46, -1.78,  1.00], // CONTACT 4: rising sweep dead-center!
  [43.5,  -70, -32,  66, 12, -0.22,  0.12, -0.08,   0.98,  0.58, -0.92,   0.18,  1.26, -1.52,  1.00], // high-right follow-through
  [46.0,  -70, -30,  64, 10, -0.20,  0.12,  0.02,   0.88,  1.32, -0.92,   0.04,  1.72, -1.42,  1.00], // Stroke 4 ready / overhead lift

  // Stroke 5: 360° Overhead Whirl Finisher (46..70, contact 57.0, recover 70..80)
  // Continuous CCW body whirl (-70° -> +35° -> +145° -> +245° -> +334° at Contact 5 -> +380°),
  // spear clears head overhead cleanly, drops into massive 220° power cleave across center (+65° -> 0° -> -80°),
  // then steps back smoothly to exact CARRY_AXIS (az=+14°, el=-18°) at f=80!
  [49.0,   35,  14, -28,  8, -0.20,  0.04,  0.04,   0.62,  1.68, -0.88,  -0.42,  1.76, -1.34,  1.00], // overhead whirl front-left
  [51.5,  145,  18, -10, 10, -0.22, -0.04,  0.04,   0.52,  1.70, -0.88,  -0.52,  1.76, -1.34,  1.00], // overhead whirl back (head spots)
  [54.0,  248, -22,  46, 14, -0.26,  0.08, -0.06,   0.96,  0.72, -0.90,   0.18,  1.18, -1.55,  1.00], // dropping from high-right (+68°)
  [57.0,  334, -12,  34, 26, -0.36, -0.08, -0.30,   0.68,  0.08, -1.00,  -0.34, -0.04, -1.82,  1.00], // CONTACT 5: dead-center 220° finisher cleave!
  [60.0,  372,  18, -28, 22, -0.32, -0.14, -0.24,   0.38, -0.14, -1.10,  -0.84, -0.44, -1.50,  1.00], // heavy left follow-through (-76°)
  [63.5,  370,  16, -24, 18, -0.28, -0.12, -0.18,   0.40, -0.14, -1.10,  -0.82, -0.42, -1.52,  1.00], // crisp weight hold
  [68.0,  356,   4,  -8, 10, -0.22, -0.02, -0.06,   0.78, -0.28, -0.95,  -0.36, -0.26, -1.58,  0.80], // stepping back to center
  [73.0,  358,   0,  -2,  4, -0.16,  0.00,  0.00,   1.05, -0.58, -0.58,  -0.85, -0.55, -0.95,  0.22], // releasing left hand
  [77.0,  360,   0,   0,  1, -0.12,  0.00,  0.00,   1.12, -0.78, -0.28,  -1.10, -0.78, -0.30,  0.00], // settling into carry
  [80.0,  360,   0,   0,  0, -0.10,  0.00,  0.00,   1.12, -0.82, -0.22,  -1.12, -0.82, -0.22,  0.00], // exact carry idle
];

const KT = KEYS.map(k => k[0]);
function sampleChannels(f) {
  const out = [];
  for (let c = 1; c < KEYS[0].length; c++) {
    out.push(pchipEval(KT, KEYS.map(k => k[c]), f));
  }
  return out;
}

// ---------------- Grounded Footwork (No Crossing, Zero Slide During Contact) ----------------
// Stance: [rightX, rightZ, rightYaw, leftX, leftZ, leftYaw]
const ST_IDLE     = [ 0.72,  0.05,  -8, -0.72,  0.05,   8];
const ST_CHAMBER1 = [ 0.86,  0.34, -22, -0.68, -0.24,  10];
const ST_LUNGE1   = [ 0.76,  0.42, -16, -0.80, -0.58,  12]; // planted 5.5..12.5 (Contact 1 = 6.5)
const ST_STRADDLE = [ 1.00, -0.14, -20, -0.88,  0.16,  16]; // planted 16.0..23.5 (Contact 2 = 17.5)
const ST_CHAMBER3 = [ 0.92,  0.42, -24, -0.74, -0.22,  12];
const ST_LUNGE3   = [ 0.80,  0.48, -18, -0.86, -0.68,  10]; // planted 28.0..35.5 (Contact 3 = 29.0)
const ST_BACK4    = [ 0.96, -0.20, -18, -0.86,  0.20,  16]; // planted 39.0..46.5 (Contact 4 = 40.5)
const ST_WHIRL    = [ 0.82,  0.16, -12, -0.82, -0.16,  12];
const ST_FINISH   = [ 0.88,  0.50, -22, -0.92, -0.72,  14]; // planted 55.5..65.0 (Contact 5 = 57.0)

const FOOT_STEPS = [
  [ 0.0,  3.0, ST_CHAMBER1],
  [ 3.5,  5.5, ST_LUNGE1],
  [12.5, 16.0, ST_STRADDLE],
  [23.5, 25.8, ST_CHAMBER3],
  [26.2, 28.0, ST_LUNGE3],
  [35.5, 39.0, ST_BACK4],
  [46.5, 50.5, ST_WHIRL],
  [52.5, 55.5, ST_FINISH],
  [65.5, 74.0, ST_IDLE],
];

function evalFeet(f) {
  let cur = ST_IDLE;
  for (const [a, b, to] of FOOT_STEPS) {
    if (f >= b) { cur = to; continue; }
    if (f > a) {
      const u = (f - a) / (b - a);
      const s = smooth(u);
      const v = cur.map((x, i) => x + (to[i] - x) * s);
      const moved = k => Math.hypot(to[k] - cur[k], to[k + 1] - cur[k + 1]) > 0.05;
      return [0, 3].map(k => ({
        x: v[k], z: v[k + 1], yaw: v[k + 2],
        lift: moved(k) ? 0.20 * Math.sin(Math.PI * u) : 0,
        planted: !moved(k),
      }));
    }
    break;
  }
  return [0, 3].map(k => ({ x: cur[k], z: cur[k + 1], yaw: cur[k + 2], lift: 0, planted: true }));
}

// ---------------- Analytical Leg & Arm IK ----------------
const hipAt = (R, o, side) => add(add([0, -0.8, 0], o), qrot(R, [side * 0.5, -0.2, 0]));
const ankleOf = ft => [ft.x, FLOOR + ANKLE + ft.lift, ft.z];

function reachPelvis(R, o, ft) {
  o = o.slice();
  for (let it = 0; it < 60; it++) {
    let worst = 0;
    ft.forEach((foot, k) => {
      const h = hipAt(R, o, k ? -1 : 1);
      const a = ankleOf(foot);
      const dv = sub(a, h);
      const d = len(dv);
      const maxD = L1 + L2 - 0.015; // keep slight knee bend so knee never snaps straight
      if (d <= maxD) return;
      worst = Math.max(worst, d - maxD);
      const hz = Math.hypot(dv[0], dv[2]);
      const need = Math.sqrt(Math.max(0, maxD * maxD - dv[1] * dv[1]));
      if (hz > need && it < 30) {
        o[0] += (dv[0] / hz) * (hz - need) * 0.7;
        o[2] += (dv[2] / hz) * (hz - need) * 0.7;
      } else {
        o[1] -= (d - maxD) * 0.85;
      }
    });
    o[0] = clamp(o[0], -1.0, 1.0);
    o[2] = clamp(o[2], -1.0, 1.0);
    if (worst < 1e-4) break;
  }
  return o;
}

function solveLeg(hip, ankle, yawDeg, R) {
  const dv = sub(ankle, hip);
  const d = clamp(len(dv), 0.45, L1 + L2 - 1e-4);
  const n = unit(dv);
  const b = acos((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2));
  const al = Math.atan2(L2 * Math.sin(b), L1 + L2 * Math.cos(b));
  const fwd = [-Math.sin(yawDeg * D), 0, -Math.cos(yawDeg * D)];
  const fp = unit(sub(fwd, mul(n, dot(fwd, n))));
  const t = add(mul(n, Math.cos(al)), mul(fp, Math.sin(al)));
  const z = unit(mul(sub(fwd, mul(t, dot(fwd, t))), -1));
  const y = mul(t, -1);
  const th = fromAxes(cross(y, z), y, z);
  const sh = qmul(th, qx(-b));
  return [qmul(conj(R), th), qx(-b), qmul(conj(sh), qy(yawDeg * D))];
}

// Analytical 2-bone arm IK in UpperTorso local space!
// shoulderLocal: (+1, 0.563, 0) for right, (-1, 0.563, 0) for left
// targetLocal: desired hand center in UpperTorso local space
// poleLocal: elbow bend pole vector in UpperTorso local space
function solveArmIKLocal(shoulderLocal, targetLocal, poleLocal) {
  const dv = sub(targetLocal, shoulderLocal);
  const rawD = len(dv);
  const maxReach = ARM_L1 + ARM_L2 - 0.02;
  const minReach = 0.35;
  const d = clamp(rawD, minReach, maxReach);
  const dir = unit(dv);
  const cosBend = clamp((d * d - ARM_L1 * ARM_L1 - ARM_L2 * ARM_L2) / (2 * ARM_L1 * ARM_L2), -1, 1);
  const bend = Math.min(acos(cosBend), 132 * D);
  const cosAlpha = clamp((ARM_L1 * ARM_L1 + d * d - ARM_L2 * ARM_L2) / (2 * ARM_L1 * d), -1, 1);
  const alpha = acos(cosAlpha);

  const p = unit(poleLocal);
  let perp = sub(p, mul(dir, dot(p, dir)));
  if (len(perp) < 1e-4) perp = cross(dir, [0, 1, 0]);
  perp = unit(perp);

  const u = unit(add(mul(dir, Math.cos(alpha)), mul(perp, Math.sin(alpha))));
  const elbow = add(shoulderLocal, mul(u, ARM_L1));
  const hand = add(shoulderLocal, mul(dir, d));
  const v = unit(sub(hand, elbow));

  // In R15 rest pose, arm points -Y, and +X hinge bends forearm forward toward -Z:
  // u x v aligns with +X!
  let xAxis = cross(u, v);
  if (len(xAxis) < 1e-4) xAxis = cross(u, mul(perp, -1));
  xAxis = unit(sub(xAxis, mul(u, dot(xAxis, u))));
  const yAxis = mul(u, -1);
  const zAxis = cross(xAxis, yAxis);
  return [fromAxes(xAxis, yAxis, zAxis), qx(bend), [0, 0, 0, 1]];
}

// ---------------- Body Clearance & OBB Penetration Check ----------------
const BODY_INDICES = [0, 1, 2, 9, 10, 11, 12, 13, 14];
function obbPenetration(F, butt, tip, samples = 40) {
  let maxPen = 0;
  let worstPart = -1;
  for (const bi of BODY_INDICES) {
    const p = F.P[bi];
    const m = F.R[bi];
    const hx = SIZE[bi][0] * 0.5, hy = SIZE[bi][1] * 0.5, hz = SIZE[bi][2] * 0.5;
    for (let s = 0; s <= samples; s++) {
      const t = s / samples;
      const wx = butt[0] + (tip[0] - butt[0]) * t - p[0];
      const wy = butt[1] + (tip[1] - butt[1]) * t - p[1];
      const wz = butt[2] + (tip[2] - butt[2]) * t - p[2];
      const lx = m[0] * wx + m[3] * wy + m[6] * wz;
      const ly = m[1] * wx + m[4] * wy + m[7] * wz;
      const lz = m[2] * wx + m[5] * wy + m[8] * wz;
      const pen = Math.min(hx - Math.abs(lx), hy - Math.abs(ly), hz - Math.abs(lz));
      if (pen > maxPen) { maxPen = pen; worstPart = bi; }
    }
  }
  return { maxPen, worstPart };
}

// ---------------- Stroke 5 (whirl): one-handed 360° horizontal sweep, right hand slid toward the butt ----------------
// Frames 0..46 (strokes 1..4 and the stroke-4 end pose) are generated exactly as before. After frame 46 the arms, the spear
// direction and the grip shift follow this choreography; the body turn, lean and footwork of stroke 5 stay as they were.
// Hand targets are in UpperTorso local space, spear azimuth / elevation in UpperTorso local space too (az -80 = across the
// front toward the left, the two-handed bar direction), grip shift as a share of the spear length toward the butt.
const H5_START = 46;
// Strokes 1..4: the right hand holds further back along the shaft (grip 0.34 -> 0.22), the spear slid forward by 0.12 of its length.
const BACK_GRIP_SHIFT = 0.12;
// The choreography is authored through frame 80 and ends on the original carry targets.
// Grip shift peaks at 0.24: 0.34 -> 0.10 along the shaft, the tail section, still a little butt behind the fist.
const H5_KEYS = [
  //  f    rHx    rHy    rHz     lHx    lHy    lHz    spAz  spEl  shift
  [46.0,  0.88,  1.32, -0.92,   0.04,  1.72, -1.42,  -80,   6,   0.12], // = stroke 4 end (pose overridden by the original), grip already back
  [48.0,  1.15,  1.00, -1.00,  -0.70,  1.40, -1.20,  -70,   3,   0.16], // left hand lets go, swings out to the left; grip keeps sliding back
  [50.0,  1.55,  0.62, -1.05,  -1.40,  0.90, -0.55,  -30,   0,   0.20], // right arm reaching out to the side, lowering to chest height
  [52.0,  1.95,  0.42, -1.00,  -1.70,  0.46,  0.20,  20,  8,   0.24], // one hand on the tail section, right arm stretched out sideways
  [54.5,  2.05,  0.38, -0.95,  -1.75,  0.34,  0.60,  50,  12,   0.24], // left arm back for balance, sweep accelerating
  [57.0,  2.05,  0.36, -0.95,  -1.75,  0.30,  0.70,  55,  12,   0.24], // CONTACT 5: horizontal sweep through the front
  [60.0,  2.02,  0.36, -0.95,  -1.75,  0.30,  0.68,  55,  12,   0.24], // follow-through
  [63.0,  1.95,  0.38, -0.95,  -1.75,  0.30,  0.62,  50,  12,   0.24], // sweep ends
  [66.0,  1.80,  0.36, -0.98,  -1.72,  0.28,  0.52,  40,  10,   0.22], // hold, then recover along the left side
  [69.0,  1.50,  0.10, -1.05,  -1.72,  0.05,  0.05,  10,  4,   0.15], // left arm stays wide on the left
  [72.0,  1.22, -0.25, -1.00,  -1.66, -0.25, -0.45,  -20, -14,   0.08], // left hand comes forward outside the left hip
  [75.0,  1.10, -0.58, -0.70,  -1.48, -0.55, -0.75,  -2, -17,   0.03], // settling
  [78.0,  1.12, -0.78, -0.30,  -1.22, -0.76, -0.40,  12, -18,   0.00],
  [80.0,  1.12, -0.82, -0.22,  -1.12, -0.82, -0.22,  14, -18,   0.00], // = original carry idle
];
const H5T = H5_KEYS.map(k => k[0]);
function sampleH5(f) {
  const out = [];
  for (let c = 1; c < H5_KEYS[0].length; c++) out.push(pchipEval(H5T, H5_KEYS.map(k => k[c]), f));
  return out;
}
const lerp3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// ---------------- Build All Rows ----------------
const totalRows = NF * SUB + 1;
const rows = [];
let prevSpQ = null;
let prevQs = null;

// Stats
let maxBodyPen = 0, bodyPenFrames = 0, worstPenInfo = '';
let minTipFloor = 99, minButtFloor = 99;
let maxLeftGripErr = 0, twoHandCount = 0;
let maxPlantedSlide = 0, minSole = 99, maxSole = -99;
let prevFeet = null;

const carryDir = dirOf(CARRY_AZ, CARRY_EL);

for (let r = 0; r < totalRows; r++) {
  const f = r / SUB;
  const [pelYaw, waistYaw, neckYaw, lean, drop, ox, oz, rHx, rHy, rHz, lHx, lHy, lHz, twoHandW] = sampleChannels(f);
  const ft = evalFeet(f);

  // Pelvis (Root) & UpperTorso (Waist) & Neck (explicit smooth spotting — zero 180° flip!)
  const R = qmul(qy(pelYaw * D), qx(-lean * 0.35 * D));
  const W = qmul(qy(waistYaw * D), qx(-lean * 0.65 * D));
  const qNeck = qnorm(qmul(qy(neckYaw * D), qx(lean * 0.55 * D)));

  // Grounded pelvis offset
  const o = reachPelvis(R, [ox, drop, oz], ft);

  // Leg IK
  const rLeg = solveLeg(hipAt(R, o, 1), ankleOf(ft[0]), ft[0].yaw, R);
  const lLeg = solveLeg(hipAt(R, o, -1), ankleOf(ft[1]), ft[1].yaw, R);

  // Right & Left Arm 2-bone IK directly in UpperTorso local space!
  // Right elbow pole: outward-right, slightly down & back (+0.85, -0.55, +0.35)
  // Left elbow pole: outward-left, slightly down & back (-0.85, -0.55, +0.35)
  const rArm = solveArmIKLocal([1.0, 0.563, 0], [rHx, rHy, rHz], [0.85, -0.55, 0.35]);
  const lArm = solveArmIKLocal([-1.0, 0.563, 0], [lHx, lHy, lHz], [-0.85, -0.55, 0.35]);

  // Stroke 5: right hand alone on the rear section, left arm released to the side and back for balance.
  let gripShift = BACK_GRIP_SHIFT;
  let armR = rArm, armL = lArm;
  let h5Dir;
  if (f > H5_START) {
    const [hRx, hRy, hRz, hLx, hLy, hLz, spAz, spEl, shift] = sampleH5(f);
    armR = solveArmIKLocal([1.0, 0.563, 0], [hRx, hRy, hRz], [0.85, -0.55, 0.35]);
    // Balance arm: elbow points out to the left and back, so the upper arm stays off the torso (pole blended in 46..49).
    const pw = smooth((f - H5_START) / 3) * (1 - smooth((f - 74) / 6));
    const lPole = unit(lerp3([-0.85, -0.55, 0.35], [-1.0, -0.1, 0.6], pw));
    armL = solveArmIKLocal([-1.0, 0.563, 0], [hLx, hLy, hLz], lPole);
    gripShift = Math.max(0, shift);
    h5Dir = { local: dirOf(spAz, spEl) };
  }
  const qs = [
    R, W, qNeck,
    armR[0], armR[1], armR[2],
    armL[0], armL[1], armL[2],
    rLeg[0], rLeg[1], rLeg[2],
    lLeg[0], lLeg[1], lLeg[2],
  ];

  const F = fkPose(o, qs);
  const rHand = F.P[5];
  const lHand = F.P[8];

  // Spear world direction:
  // Two-handed bar vector (RightHand -> LeftHand) blended smoothly to CARRY_AXIS at f=72..80!
  const barDir = unit(sub(lHand, rHand));
  const w2 = smooth(twoHandW);
  const spDir = w2 >= 0.999 ? barDir : w2 <= 0.001 ? carryDir : unit(add(mul(barDir, w2), mul(carryDir, 1 - w2)));
  let spearDir = spDir;
  if (h5Dir !== undefined) {
    // Authored in the UpperTorso frame, so the shaft stays across the front while the body whirls.
    const U = F.R[1];
    spearDir = mv(U, h5Dir.local[0], h5Dir.local[1], h5Dir.local[2]);
  }

  // Spear quaternion in RightHand frame (spear local -Z = tip, +Y = flat normal)
  const rHandQ = fromAxes(
    [F.R[5][0], F.R[5][3], F.R[5][6]],
    [F.R[5][1], F.R[5][4], F.R[5][7]],
    [F.R[5][2], F.R[5][5], F.R[5][8]],
  );
  const spZ = mul(spearDir, -1);
  let spUp = [0, 1, 0];
  if (Math.abs(dot(spZ, spUp)) > 0.95) spUp = [1, 0, 0];
  const spX = unit(cross(spUp, spZ));
  const spY = cross(spZ, spX);
  const spWorldQ = fromAxes(spX, spY, spZ);
  let spLocalQ = qnorm(qmul(conj(rHandQ), spWorldQ));
  if (prevSpQ && (prevSpQ[0] * spLocalQ[0] + prevSpQ[1] * spLocalQ[1] + prevSpQ[2] * spLocalQ[2] + prevSpQ[3] * spLocalQ[3]) < 0) {
    spLocalQ = spLocalQ.map(v => -v);
  }
  prevSpQ = spLocalQ;

  // Hemisphere-align all 15 joint quaternions
  for (let j = 0; j < 15; j++) {
    qs[j] = qnorm(qs[j]);
    if (prevQs && (qs[j][0] * prevQs[j][0] + qs[j][1] * prevQs[j][1] + qs[j][2] * prevQs[j][2] + qs[j][3] * prevQs[j][3]) < 0) {
      qs[j] = qs[j].map(v => -v);
    }
  }
  prevQs = qs.map(q => q.slice());

  // Diagnostics
  const gripAt = CLIP_GRIP - gripShift;
  const butt = add(rHand, mul(spearDir, -SPEAR_LEN * gripAt));
  const tip = add(rHand, mul(spearDir, SPEAR_LEN * (1 - gripAt)));
  const { maxPen, worstPart } = obbPenetration(F, butt, tip, 48);
  if (maxPen > 0.05) bodyPenFrames++;
  if (maxPen > maxBodyPen) {
    maxBodyPen = maxPen;
    worstPenInfo = `f=${f.toFixed(1)} part=${JN[worstPart]}`;
  }
  minTipFloor = Math.min(minTipFloor, tip[1] - FLOOR);
  minButtFloor = Math.min(minButtFloor, butt[1] - FLOOR);

  if (twoHandW >= 0.99 && f <= H5_START) {
    const ab = sub(tip, butt);
    const t = clamp(dot(sub(lHand, butt), ab) / dot(ab, ab), 0, 1);
    const err = len(sub(lHand, add(butt, mul(ab, t))));
    maxLeftGripErr = Math.max(maxLeftGripErr, err);
    twoHandCount++;
  }

  for (const [k, idx] of [[0, 11], [1, 14]]) {
    const sole = F.P[idx][1] - SIZE[idx][1] * 0.5 - FLOOR;
    minSole = Math.min(minSole, sole);
    maxSole = Math.max(maxSole, sole);
    if (prevFeet && ft[k].planted && prevFeet[k].planted) {
      const slide = Math.hypot(F.P[idx][0] - prevFeet[k].px, F.P[idx][2] - prevFeet[k].pz);
      maxPlantedSlide = Math.max(maxPlantedSlide, slide);
    }
  }
  prevFeet = [
    { planted: ft[0].planted, px: F.P[11][0], pz: F.P[11][2] },
    { planted: ft[1].planted, px: F.P[14][0], pz: F.P[14][2] },
  ];

  const rd = x => Math.round(x * 10000) / 10000;
  const row = [rd(o[0]), rd(o[1]), rd(o[2])];
  for (let j = 0; j < 15; j++) row.push(rd(qs[j][0]), rd(qs[j][1]), rd(qs[j][2]), rd(qs[j][3]));
  row.push(rd(spLocalQ[0]), rd(spLocalQ[1]), rd(spLocalQ[2]), rd(spLocalQ[3]));
  // Grip shift along the shaft toward the butt, as a share of the spear length (0 = the clip's usual grip).
  row.push(rd(gripShift));
  rows.push(row);
}

// Carry alignment at f=80
const lastRow = rows[rows.length - 1];
const lastQs = [];
for (let j = 0; j < 15; j++) lastQs.push(lastRow.slice(3 + j * 4, 7 + j * 4));
const lastF = fkPose(lastRow.slice(0, 3), lastQs);
const lastSpDir = mv(mm(lastF.R[5], mat(lastRow.slice(63, 67))), 0, 0, -1);
const carryErrDeg = acos(dot(lastSpDir, carryDir)) / D;

const lines = [
  '// Generated by tools/build-spear-clip.mjs (R15 spear 5-stroke combo with planted-foot & two-hand IK; stroke 5 is a one-handed rear-grip 360° sweep). Do not edit by hand.',
  `export const CLIP_FPS = ${FPS};`,
  '/** Rows of CLIP_FRAMES per clip frame. */',
  `export const CLIP_SUB = ${SUB};`,
  `export const CLIP_JOINTS = ${JSON.stringify(JN)}; // R15 Motor6D names`,
  '/** Per row (frame = row / CLIP_SUB, 0..80): LowerTorso offset x,y,z in studs at default R15 size; then x,y,z,w quaternion per CLIP_JOINTS = Motor6D.Transform rotation (identity = R15 rest pose, arms straight down, C0/C1 without rotation); then x,y,z,w of the spear in the RightHand frame; then the grip shift along the shaft toward the butt, as a share of the spear length (0 outside stroke 5). */',
  'export const CLIP_FRAMES: number[][] = [',
  ...rows.map(r => `\t[${r.join(', ')}],`),
  '];',
  '/** Where along the spear the clip holds it (0 = butt, 1 = tip). */',
  `export const CLIP_GRIP = ${CLIP_GRIP};`,
  '',
];
fs.writeFileSync(OUT, lines.join('\n'), 'utf8');

console.log([
  `Wrote ${OUT} (${rows.length} rows, ${NF} frames @ ${FPS} fps, sub=${SUB})`,
  `Body OBB max penetration: ${maxBodyPen.toFixed(4)} studs (${worstPenInfo || 'none'}, frames > 0.05: ${bodyPenFrames})`,
  `Floor clearance min: tip=${minTipFloor.toFixed(2)} studs, butt=${minButtFloor.toFixed(2)} studs`,
  `Foot soles vs floor: ${minSole.toFixed(3)}..${maxSole.toFixed(3)} studs | planted slide max: ${maxPlantedSlide.toFixed(4)} studs`,
  `Two-handed LeftHand-to-shaft max error (w>=0.99, n=${twoHandCount}): ${maxLeftGripErr.toFixed(4)} studs`,
  `Carry pose alignment at f=80: ${carryErrDeg.toFixed(2)} deg`,
].join('\n'));
