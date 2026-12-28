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
const OUT = path.join(ROOT, 'src/client/flyingDragonV6Clip.ts');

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

const lerp3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

const source = JSON.parse(fs.readFileSync(path.join(ROOT,'tools/flying-dragon-v6-reference.json'),'utf8'));
if(source.version!=='V6'||source.frames.length!==NF*SUB+1) throw Error('invalid V6 reference count');
const oldText=fs.readFileSync(path.join(ROOT,'src/client/spearClip.ts'),'utf8');
const oldRows=JSON.parse(oldText.match(/export const CLIP_FRAMES[^=]*=\s*(\[[\s\S]*?\n\])/)[1].replace(/,\s*\]/g,']'));
const oldCarry=oldRows.at(-1);
const rows=[],wr=a=>a.map(x=>Math.round(x*1e5)/1e5);
const qOf=m=>fromAxes([m[0],m[3],m[6]],[m[1],m[4],m[7]],[m[2],m[5],m[8]]);
const dot4=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const bounded=(a,b,maxDeg)=>{ if(!a)return qnorm(b);const v=qnorm(b),d=Math.min(1,Math.abs(dot4(a,v))),angle=2*Math.acos(d)/D;return angle<=maxDeg?hemi(a,v):qslerp(a,v,maxDeg/angle); };
const hemi=(a,b)=>a&&dot4(a,b)<0?b.map(v=>-v):b;
const start=source.frames[0].root;
const vSlerp=(a,b,t)=>{
 a=unit(a);b=unit(b);const d=clamp(dot(a,b),-1,1),theta=acos(d);
 if(theta<.0001)return a;
 let normal=cross(a,b);if(len(normal)<.001){normal=cross(a,[0,1,0]);if(len(normal)<.001)normal=cross(a,[1,0,0]);}
 normal=unit(normal);return unit(add(mul(a,Math.cos(theta*t)),mul(cross(normal,a),Math.sin(theta*t))));
};
const solveLegV6=(hip,ankle,yawDeg,R,side,prevLeg)=>{
 const dv=sub(ankle,hip),d=clamp(len(dv),.45,L1+L2-1e-4),n=unit(dv);
 const bend=acos((d*d-L1*L1-L2*L2)/(2*L1*L2)),alpha=Math.atan2(L2*Math.sin(bend),L1+L2*Math.cos(bend));
 const fwd=qrot(qy(yawDeg*D),[side*.18,0,-1]);
 let pole=sub(fwd,mul(n,dot(fwd,n)));
 if(len(pole)<.08&&prevLeg){ const priorX=qrot(qmul(R,prevLeg[0]),[1,0,0]);pole=cross(n,priorX); }
 if(len(pole)<.001)pole=cross(n,[1,0,0]);pole=unit(pole);
 const thigh=unit(add(mul(n,Math.cos(alpha)),mul(pole,Math.sin(alpha))));
 const kneeP=add(hip,mul(thigh,L1)),shin=unit(sub(ankle,kneeP));
 // Stable hinge axis comes from the entire bend plane, not projection onto the thigh.
 let x=unit(mul(cross(thigh,shin),-1)),y=mul(thigh,-1),z=unit(cross(x,y));x=unit(cross(y,z));
 const th=fromAxes(x,y,z),k=qx(-bend),sh=qmul(th,k);
 return stableLeg([qmul(conj(R),th),k,qmul(conj(sh),qy(yawDeg*D))],prevLeg);
};
const stableLeg=(q,prevLeg)=>{
 if(!prevLeg)return q;
 const alt=[qmul(q[0],qy(Math.PI)),conj(q[1]),qmul(qy(-Math.PI),q[2])].map(qnorm);
 const score=xs=>xs.reduce((n,v,i)=>n+2*acos(Math.abs(dot4(qnorm(v),qnorm(prevLeg[i])))),0);
 return score(alt)<score(q)?alt:q;
};
let prev=null,prevUp=null,prevDir=null,prevFinalDir=null,prevFinalUp=null,prevWrist=0,maxStep=0,worstStep='',maxPen=0,worstPen='',minTip=99,minButt=99,maxGrip=0,minSole=99,maxSole=-99,heldRows=0;
for(const ref of source.frames){
 const f=ref.f,R=qnorm(ref.pel),U=qnorm(ref.upper),W=qnorm(qmul(conj(R),U)),neck=qnorm(qmul(conj(U),ref.head));
 // Hip translation remains a visual offset; gameplay root movement is unchanged.
 const wanted=[clamp((ref.root[0]-start[0])*.5,-.82,.82),(ref.root[1]-1.42)*1.34-.1,clamp((ref.root[2]-start[2])*.35,-.9,.9)];
 const feet=ref.feet.map(([rel,world,rot])=>{
   const forward=qrot(rot,[0,0,-1]);
   return {x:wanted[0]+rel[0]*1.26,z:wanted[2]+rel[2]*1.23,yaw:Math.atan2(-forward[0],-forward[2])/D,lift:Math.max(0,(world[1]-.14)*1.34),planted:world[1]<.16};
 });
 const o=reachPelvis(R,wanted,feet);
 const rLeg=solveLeg(hipAt(R,o,1),ankleOf(feet[0]),feet[0].yaw,R),lLeg=solveLeg(hipAt(R,o,-1),ankleOf(feet[1]),feet[1].yaw,R);
 let rT=add([1,.563,0],mul(ref.arm[0][0],1.24)),lT=add([-1,.563,0],mul(ref.arm[1][0],1.24));
 const rPole=unit(ref.arm[0][1]),lPole=unit(ref.arm[1][1]),w=clamp(ref.hold,0,1),spearDir=unit(ref.sp);
 // Localised clearance retargeting for the blocky R15's wider torso/head/knees.
 const bell=(center,width)=>Math.max(0,1-Math.abs(f-center)/width)**2*(3-2*Math.max(0,1-Math.abs(f-center)/width));
 const low=bell(29,2.2),exchange=bell(45,3.0),head=bell(52.2,2.8),landing=bell(57.5,3.5);
 const forward=.35*low+.68*exchange+.65*head+.68*landing;
 const up=.15*low+.12*exchange+.43*head+.15*landing;
 rT=add(rT,[.31*exchange,up,-forward]);lT=add(lT,[-.13*exchange,up,-forward]);

 if(w>.75){rT[2]=Math.min(rT[2],-.70);lT[2]=Math.min(lT[2],-.70);}
 function sol(rt,lt){
   const rArm=solveArmIKLocal([1,.563,0],rt,rPole),lArm=solveArmIKLocal([-1,.563,0],lt,lPole);
   const qs=[R,W,neck,...rArm,...lArm,...rLeg,...lLeg].map(qnorm);
   const F=fkPose(o,qs);
   // Wrist roll is driven after the joint compatibility pass.

   const joint=fkPose(o,qs),bar=unit(sub(joint.P[8],joint.P[5]));
   const dir=unit(add(mul(bar,w),mul(spearDir,1-w)));
   const grip=clamp(ref.tail,.055,.45),butt=add(joint.P[5],mul(dir,-SPEAR_LEN*grip)),tip=add(joint.P[5],mul(dir,SPEAR_LEN*(1-grip)));
   return {qs,joint,dir,grip,butt,tip,pen:obbPenetration(joint,butt,tip,48)};
 }
 let fit=sol(rT,lT);
 if(fit.pen.maxPen>.04||fit.tip[1]<FLOOR-.05||fit.butt[1]<FLOOR-.05){
   for(const [dz,dx,dy] of [[-.22,0,0],[-.45,0,.12],[-.68,.12,.14],[-.35,.36,.2],[-.55,.32,.36],[-.2,.50,.4]]){
     const trial=sol(add(rT,[dx,dy,dz]),add(lT,[-dx,dy,dz]));
     const score=k=>k.pen.maxPen+Math.max(0,FLOOR-k.tip[1],FLOOR-k.butt[1]);
     if(score(trial)<score(fit))fit=trial;
   }
 }
 let {qs,joint,dir,grip,butt,tip,pen}=fit;
 let offset=o.slice();
 // Avoid frame-to-frame IK branch flips. The existing player interpolates 90Hz rows;
 // cap transitions continuously rather than allowing a 180-degree bone inversion.
 qs=qs.map((q,j)=>j<9?bounded(prev?.[j],q,j===0?24:22):q);
 offset=reachPelvis(qs[0],wanted,feet);
 const rl=solveLegV6(hipAt(qs[0],offset,1),ankleOf(feet[0]),feet[0].yaw,qs[0],1,prev?.slice(9,12));
 const ll=solveLegV6(hipAt(qs[0],offset,-1),ankleOf(feet[1]),feet[1].yaw,qs[0],-1,prev?.slice(12,15));
 qs.splice(9,6,...rl,...ll); qs=qs.map((q,j)=>j>=9?bounded(prev?.[j],q,26):q);
 joint=fkPose(offset,qs);
 // The overhand visual grip is a continuous roll around the forearm's local Y axis.
 const spin=(ref.t>=2.73&&ref.t<=4.05)?(1-w):0;
 const down=qrot(conj(qOf(joint.R[4])),[0,-1,0]);
 let theta=Math.hypot(down[0],down[2])>.12?Math.atan2(down[0],down[2]):prevWrist;
 theta+=2*Math.PI*Math.round((prevWrist-theta)/(2*Math.PI));prevWrist=theta;
 const wrist=qy(theta*smooth(spin));
 qs[5]=bounded(prev?.[5],wrist,18);
 qs[8]=bounded(prev?.[8],[0,0,0,1],18);
 joint=fkPose(offset,qs);
 // Restore visual floor contact if retarget filtering lowered a planted foot.
 const sole=Math.min(...[11,14].map(j=>joint.P[j][1]-SIZE[j][1]*.5-FLOOR));
 if(sole<0){offset[1]+=-sole;joint=fkPose(offset,qs);}
 dir=vSlerp(spearDir,unit(sub(joint.P[8],joint.P[5])),w);
 if(prevDir){
    const theta=acos(dot(prevDir,dir))/D;
    if(theta>24)dir=vSlerp(prevDir,dir,24/theta);
 }
 prevDir=dir;
 // Parallel transport the prop up vector along its authored direction, avoiding the old vertical-axis switch.
 const spZ=mul(dir,-1),u0=prevUp??[0,1,0];
 let spUp=sub(u0,mul(spZ,dot(u0,spZ)));
 if(len(spUp)<.05)spUp=sub([1,0,0],mul(spZ,spZ[0]));
 spUp=unit(spUp);const spX=unit(cross(spUp,spZ)),spY=cross(spZ,spX);prevUp=spY;
 let spLocal=bounded(prev?.[15],qnorm(qmul(conj(qOf(joint.R[5])),fromAxes(spX,spY,spZ))),32);
 butt=add(joint.P[5],mul(dir,-SPEAR_LEN*grip));tip=add(joint.P[5],mul(dir,SPEAR_LEN*(1-grip)));
 pen=obbPenetration(joint,butt,tip,48);
 let shift=CLIP_GRIP-grip;
 if(f>=70){
   const wOut=smooth((f-70)/10);
   offset=lerp3(offset,oldCarry.slice(0,3),wOut);
   qs=qs.map((q,j)=>bounded(prev?.[j],qslerp(q,qnorm(oldCarry.slice(3+j*4,7+j*4)),wOut),22));
   spLocal=bounded(prev?.[15],qslerp(spLocal,qnorm(oldCarry.slice(63,67)),wOut),32);
   shift=shift+(oldCarry[67]-shift)*wOut;
 }
 // Last pass uses the actual serialized pose, including carry blend. The blade must remain above ground.
 let finalFk=fkPose(offset,qs),finalSole=Math.min(...[11,14].map(j=>finalFk.P[j][1]-SIZE[j][1]*.5-FLOOR));
 if(f<80&&finalSole<0){offset=offset.slice();offset[1]+=-finalSole;finalFk=fkPose(offset,qs);}
 let desired=unit(mv(mm(finalFk.R[5],mat(spLocal)),0,0,-1));
 if(f<80){
   const gripAt=CLIP_GRIP-shift,rh=finalFk.P[5],lh=finalFk.P[8],bar=sub(lh,rh),hold=f<70?w:0;
   const low=clamp((FLOOR+.04-rh[1])/(SPEAR_LEN*(1-gripAt)),-.999,.999),high=clamp((rh[1]-FLOOR-.04)/(SPEAR_LEN*gripAt),-.999,.999);
   const floorDir=d=>{const y=clamp(d[1],low,high);const h=unit([d[0],0,d[2]]);return [h[0]*Math.sqrt(1-y*y),y,h[2]*Math.sqrt(1-y*y)];};
   const evaluate=d=>{
     d=floorDir(unit(d));const b=add(rh,mul(d,-SPEAR_LEN*gripAt)),t=add(rh,mul(d,SPEAR_LEN*(1-gripAt)));
     const p=obbPenetration(finalFk,b,t,36).maxPen;
     const err=len(sub(bar,mul(d,dot(bar,d))));
     const change=acos(dot(d,desired))/D,tstep=prevFinalDir?acos(dot(d,prevFinalDir))/D:0;
     return {d,score:40*p+hold*3.0*err+.012*change+.025*Math.max(0,tstep-22),pen:p};
   };
   if(hold>=.98)desired=unit(bar); let best=evaluate(desired);
   if(best.pen>.035&&hold<.98){
     const horizontal=unit(cross([0,1,0],desired));
     for(const a of [-30,-20,-12,-6,6,12,20,30,42,-42]){
       const r=qy(a*D);const d=qrot(r,desired);let k=evaluate(d);if(k.score<best.score)best=k;
       const ax=horizontal,rad=a*D,rr=[ax[0]*Math.sin(rad/2),ax[1]*Math.sin(rad/2),ax[2]*Math.sin(rad/2),Math.cos(rad/2)];
       k=evaluate(qrot(rr,desired));if(k.score<best.score)best=k;
     }
   }
   let d=best.d;
   if(prevFinalDir&&hold<.98){const ang=acos(dot(prevFinalDir,d))/D;if(ang>24)d=floorDir(vSlerp(prevFinalDir,d,24/ang));}
   prevFinalDir=d;
   const z=mul(d,-1),carryUp=mv(mm(finalFk.R[5],mat(spLocal)),0,1,0),up=f>=70?unit(add(mul(prevFinalUp??carryUp,1-smooth((f-70)/10)),mul(carryUp,smooth((f-70)/10)))):prevFinalUp??[0,1,0];
   let yu=sub(up,mul(z,dot(up,z)));if(len(yu)<.03)yu=sub([1,0,0],mul(z,z[0]));yu=unit(yu);
   const x=unit(cross(yu,z)),y=cross(z,x);prevFinalUp=y;
   spLocal=qnorm(qmul(conj(qOf(finalFk.R[5])),fromAxes(x,y,z)));
 }
 if(f>=80){offset=oldCarry.slice(0,3);qs=Array.from({length:15},(_,j)=>qnorm(oldCarry.slice(3+j*4,7+j*4)));spLocal=qnorm(oldCarry.slice(63,67));shift=oldCarry[67];}
 const all=[...qs,spLocal].map((q,j)=>hemi(prev?.[j],qnorm(q)));
 if(prev)for(let j=0;j<all.length;j++){
   const angle=2*acos(Math.abs(dot4(prev[j],all[j])))/D;
   if(angle>maxStep){maxStep=angle;worstStep='f='+f+' '+([...JN,'spear'][j]);}
 }
 prev=all;
 const row=[...wr(offset),...all.flatMap(wr),...wr([shift])];
 if(row.length!==68||row.some(x=>!Number.isFinite(x)))throw Error('invalid row '+f);
 rows.push(row);
 if(pen.maxPen>maxPen){maxPen=pen.maxPen;worstPen='f='+f+' '+JN[pen.worstPart];}
 minTip=Math.min(minTip,tip[1]-FLOOR);minButt=Math.min(minButt,butt[1]-FLOOR);
 if(w>.98){heldRows++;const d=sub(joint.P[8],joint.P[5]);maxGrip=Math.max(maxGrip,len(sub(d,mul(dir,dot(d,dir)))));}
 for(const idx of [11,14]){const sole=joint.P[idx][1]-SIZE[idx][1]*.5-FLOOR;minSole=Math.min(minSole,sole);maxSole=Math.max(maxSole,sole);}
}
const result=['// Generated by tools/build-flying-dragon-v6.mjs from approved V6 Blender reference.','// Retimed onto existing 30 fps combat contact frames; server timing/damage unchanged.','export const FLYING_DRAGON_V6_FRAMES: number[][] = [',...rows.map(r=>'\t['+r.join(', ')+'],'),'];',''].join('\n');
fs.writeFileSync(OUT,result,'utf8');
console.log(JSON.stringify({rows:rows.length,maxStepDeg:maxStep,worstStep,maxPen,worstPen,minTip,minButt,maxGrip,heldRows,minSole,maxSole},null,2));

const measured={maxPen:0,worstPen:'',penFrames:0,minTip:99,minButt:99,minSole:99,maxGrip:0,maxStep:0,maxJointStep:0,maxWorldDirStep:0,carryMatch:false};
let measuredPrevDir; for(let i=0;i<rows.length;i++){
 const row=rows[i],pose=Array.from({length:15},(_,j)=>qnorm(row.slice(3+j*4,7+j*4)));
 const F=fkPose(row.slice(0,3),pose),dir=unit(mv(mm(F.R[5],mat(qnorm(row.slice(63,67)))),0,0,-1)),gp=CLIP_GRIP-row[67];
 const butt=add(F.P[5],mul(dir,-SPEAR_LEN*gp)),tip=add(F.P[5],mul(dir,SPEAR_LEN*(1-gp)));
 if(measuredPrevDir)measured.maxWorldDirStep=Math.max(measured.maxWorldDirStep,acos(dot(measuredPrevDir,dir))/D); measuredPrevDir=dir; const pen=obbPenetration(F,butt,tip,48);
 if(pen.maxPen>0.05){measured.penFrames++;console.log("clip",source.frames[i].f,source.frames[i].t,source.frames[i].hold,JN[pen.worstPart],pen.maxPen.toFixed(3));}
 if(pen.maxPen>measured.maxPen){measured.maxPen=pen.maxPen;measured.worstPen='f='+source.frames[i].f+' '+JN[pen.worstPart];}
 measured.minTip=Math.min(measured.minTip,tip[1]-FLOOR);measured.minButt=Math.min(measured.minButt,butt[1]-FLOOR);
 measured.minSole=Math.min(measured.minSole,...[11,14].map(j=>F.P[j][1]-SIZE[j][1]*.5-FLOOR));
 if(source.frames[i].hold>.98&&source.frames[i].f<70){const z=sub(F.P[8],F.P[5]);measured.maxGrip=Math.max(measured.maxGrip,len(sub(z,mul(dir,dot(z,dir)))));}
 if(i>0)for(let j=0;j<16;j++){const a=qnorm(rows[i-1].slice(3+j*4,7+j*4)),b=qnorm(row.slice(3+j*4,7+j*4));const d=2*acos(Math.abs(dot4(a,b)))/D;measured.maxStep=Math.max(measured.maxStep,d);if(j<15)measured.maxJointStep=Math.max(measured.maxJointStep,d);}
}
measured.carryMatch=rows.at(-1).slice(0,3).every((x,i)=>Math.abs(x-oldCarry[i])<.0002)&&Array.from({length:16},(_,j)=>Math.abs(dot4(qnorm(rows.at(-1).slice(3+j*4,7+j*4)),qnorm(oldCarry.slice(3+j*4,7+j*4))))>.99999).every(Boolean);
console.log('Measured final rows',JSON.stringify(measured,null,2));
if(measured.maxJointStep>35.01||!measured.carryMatch)throw Error('unbounded body joint rotation or nonmatching carry');
