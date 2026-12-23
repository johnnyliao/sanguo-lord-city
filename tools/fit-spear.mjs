// Offline fit of the R15 spear combo from reference frames -> src/client/spearClip.ts
// Usage: node tools/fit-spear.mjs            (full run)
//        node tools/fit-spear.mjs --calib    (camera / idle calibration only)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REF = path.join(ROOT, 'scratch-shots/spear-ref');
const FFMPEG = process.env.FFMPEG || 'C:/Users/Johnny/AppData/Local/Programs/Peach/tools/ffmpeg/bin/ffmpeg.exe';
const W = 456, H = 562, NF = 81, ST = 2, CW = W / ST, CH = H / ST, D2R = Math.PI / 180;
// classes: 0 bg, 1 R(front) 2 B(back) 3 Y(left) 4 G(right) 5 C(up) 6 O(down) 7 head 8 shaft 9 blade 10 ignore

// ---------------- target images ----------------
function classify(r, g, b, br, bgc, bb) {
  const diff = Math.abs(r - br) + Math.abs(g - bgc) + Math.abs(b - bb);
  const hs = (r, g, b) => { const mx = Math.max(r, g, b), c = mx - Math.min(r, g, b); let h = 0; if (c) { if (mx === r) h = ((g - b) / c + 6) % 6; else if (mx === g) h = (b - r) / c + 2; else h = (r - g) / c + 4; } return [h * 60, mx ? c / mx : 0, mx / 255]; };
  if (diff < 26) { const [h, s] = hs(br, bgc, bb); return s > 0.6 && h > 165 && h < 250 && diff > 20 ? 10 : 0; }
  const [h, s, v] = hs(r, g, b);
  if (h >= 13 && h < 48 && s > 0.6 && v > 0.1 && v < 0.62) return 8;   // lit spear shaft
  if (s > 0.72 && v > 0.3) {
    if (h < 13 || h > 340) return 1; if (h >= 15 && h < 40) return 6; if (h >= 40 && h < 80) return 3;
    if (h >= 85 && h < 168) return 4; if (h >= 170 && h < 191) return 5; if (h >= 191 && h < 262) return 2; // lit back faces are sky blue
    return 10;
  }
  if (h >= 8 && h < 48 && s > 0.25 && v > 0.1 && v < 0.62) return 8;
  if (v < 0.45 && b > r + 14 && s < 0.82) return 10;       // cast shadow on the floor
  if (s < 0.55 && v > 0.45) return 7;                      // grey head, or the white trail (weak class)
  return 10;
}
function loadFrames() {
  const raw = execFileSync(FFMPEG, ['-v', 'error', '-i', path.join(REF, 'frames/%03d.jpg'), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: W * H * 3 * (NF + 2) });
  const bg = Buffer.alloc(W * H * 3), t = new Uint8Array(NF);
  for (let i = 0; i < W * H * 3; i++) { for (let f = 0; f < NF; f++) t[f] = raw[f * W * H * 3 + i]; t.sort(); bg[i] = t[NF >> 1]; }
  const labels = [];
  for (let f = 0; f < NF; f++) {
    const L = new Uint8Array(CW * CH);
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
      // majority of the 2x2 block, preferring foreground
      const cnt = new Array(11).fill(0);
      for (let dy = 0; dy < ST; dy++) for (let dx = 0; dx < ST; dx++) {
        const q = ((y * ST + dy) * W + x * ST + dx) * 3, p = f * W * H * 3 + q;
        let c = classify(raw[p], raw[p + 1], raw[p + 2], bg[q], bg[q + 1], bg[q + 2]);
        // drifting clouds: sky-coloured changes high above the character are not evidence
        if (c && y * ST < 205 && bg[q + 1] > 150 && bg[q + 2] > 170 && raw[p + 1] > 175 && raw[p + 2] > 190) c = 10;
        cnt[c]++;
      }
      let best = 0, bn = cnt[0];
      for (let c = 1; c < 11; c++) { const n = cnt[c] + (c !== 10 ? 0.5 : 0); if (cnt[c] && n > bn) { best = c; bn = n; } }
      L[y * CW + x] = best;
    }
    // drop tiny blobs (noise)
    const seen = new Uint8Array(CW * CH);
    for (let i = 0; i < CW * CH; i++) {
      if (!L[i] || seen[i]) continue;
      const st = [i], comp = []; seen[i] = 1;
      while (st.length) { const j = st.pop(); comp.push(j); for (const k of [j - 1, j + 1, j - CW, j + CW, j - CW - 1, j - CW + 1, j + CW - 1, j + CW + 1]) if (k >= 0 && k < CW * CH && L[k] && !seen[k]) { seen[k] = 1; st.push(k); } }
      if (comp.length < 10) for (const j of comp) L[j] = 0;
    }
    labels.push(L);
  }
  return { raw, bg, labels };
}

// ---------------- math ----------------
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qexp = (x, y, z) => { const a = Math.hypot(x, y, z); if (a < 1e-9) return [0, 0, 0, 1]; const s = Math.sin(a / 2) / a; return [x * s, y * s, z * s, Math.cos(a / 2)]; };
const qnorm = q => { const n = Math.hypot(...q); return [q[0] / n, q[1] / n, q[2] / n, q[3] / n]; };
const qang = q => 2 * Math.acos(Math.min(1, Math.abs(q[3])));
const mat = q => { const [x, y, z, w] = q; return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]; };
const mm = (a, b) => [a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8], a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8], a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8]];
const mv = (m, x, y, z) => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];

// ---------------- rig (default blocky R15) ----------------
// joints: 0 Root 1 Waist 2 Neck 3 RSh 4 REl 5 RWr 6 LSh 7 LEl 8 LWr 9 RHip 10 RKnee 11 RAnk 12 LHip 13 LKnee 14 LAnk
const JN = ['Root', 'Waist', 'Neck', 'RightShoulder', 'RightElbow', 'RightWrist', 'LeftShoulder', 'LeftElbow', 'LeftWrist', 'RightHip', 'RightKnee', 'RightAnkle', 'LeftHip', 'LeftKnee', 'LeftAnkle'];
const PARENT = [-1, 0, 1, 1, 3, 4, 1, 6, 7, 0, 9, 10, 0, 12, 13];
const C0 = [[0, -1, 0], [0, .2, 0], [0, .8, 0], [1, .563, 0], [0, -.334, 0], [0, -.501, 0], [-1, .563, 0], [0, -.334, 0], [0, -.501, 0], [.5, -.2, 0], [0, -.401, 0], [0, -.547, 0], [-.5, -.2, 0], [0, -.401, 0], [0, -.547, 0]];
const C1 = [[0, -.2, 0], [0, -.8, 0], [0, -.5, 0], [-.5, .394, 0], [0, .259, 0], [0, .125, 0], [.5, .394, 0], [0, .259, 0], [0, .125, 0], [0, .421, 0], [0, .379, 0], [0, .102, 0], [0, .421, 0], [0, .379, 0], [0, .102, 0]];
const SIZE = [[2, .4, 1], [2, 1.6, 1], [1.2, 1.2, 1.2], [1, 1.169, 1], [1, 1.052, 1], [1, .3, 1], [1, 1.169, 1], [1, 1.052, 1], [1, .3, 1], [1, 1.217, 1], [1, 1.193, 1], [1, .3, 1], [1, 1.217, 1], [1, 1.193, 1], [1, .3, 1]];
const HINGE = { 4: 1, 7: 1, 10: -1, 13: -1 };
// pose: {o:[x,y,z], q:[15 quats] (hinge joints ignored), h:[rEl,rKn..] as a[15] angles, s: spear quat}
const clonePose = p => ({ o: p.o.slice(), q: p.q.map(q => q.slice()), a: p.a.slice(), s: p.s.slice() });
const restPose = () => ({ o: [0, 0, 0], q: JN.map(() => [0, 0, 0, 1]), a: new Array(15).fill(0), s: [0, 0, 0, 1] });
const jq = (p, j) => HINGE[j] ? [Math.sin(p.a[j] / 2), 0, 0, Math.cos(p.a[j] / 2)] : p.q[j];

// neck = "look forward, upright" relative to the upper torso (clamped), composed with a small fitted delta
function neckQ(p) {
  const u = qmul(p.q[0], p.q[1]);
  let b = [-u[0], -u[1], -u[2], u[3]];
  if (b[3] < 0) b = b.map(v => -v);
  const ang = qang(b), max = 78 * D2R;
  if (ang > max) { const n = Math.hypot(b[0], b[1], b[2]) || 1, k = Math.sin(max / 2) / n; b = [b[0] * k, b[1] * k, b[2] * k, Math.cos(max / 2)]; }
  return qnorm(qmul(b, p.q[2]));
}
function fk(p) {
  const R = new Array(15), P = new Array(15);
  for (let j = 0; j < 15; j++) {
    const par = PARENT[j];
    const PR = par < 0 ? null : R[par];
    let c0 = C0[j];
    const base = par < 0 ? [c0[0] + p.o[0], c0[1] + p.o[1], c0[2] + p.o[2]] : mv(PR, c0[0], c0[1], c0[2]);
    if (par >= 0) { base[0] += P[par][0]; base[1] += P[par][1]; base[2] += P[par][2]; }
    const M = mat(j === 2 ? neckQ(p) : jq(p, j));
    R[j] = par < 0 ? M : mm(PR, M);
    const c = mv(R[j], C1[j][0], C1[j][1], C1[j][2]);
    P[j] = [base[0] - c[0], base[1] - c[1], base[2] - c[2]];
  }
  return { R, P };
}

// ---------------- camera ----------------
function makeCam(c) {
  const az = c.az * D2R, el = c.el * D2R;
  const dir = [-Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
  const pos = [dir[0] * c.dist, dir[1] * c.dist, dir[2] * c.dist];
  const fwd = [-dir[0], -dir[1], -dir[2]];
  let rt = [-fwd[2], 0, fwd[0]]; const n = Math.hypot(...rt); rt = [rt[0] / n, 0, rt[2] / n];
  const up = [rt[1] * fwd[2] - rt[2] * fwd[1], rt[2] * fwd[0] - rt[0] * fwd[2], rt[0] * fwd[1] - rt[1] * fwd[0]];
  const f = (H / 2) / Math.tan(c.fov * D2R / 2);
  return { pos, fwd, rt, up, f, cx: W / 2 + c.ox, cy: H / 2 + c.oy };
}
// project to cell coordinates, returns [x, y, invz]
function proj(cam, X, Y, Z) {
  const dx = X - cam.pos[0], dy = Y - cam.pos[1], dz = Z - cam.pos[2];
  const z = dx * cam.fwd[0] + dy * cam.fwd[1] + dz * cam.fwd[2];
  const x = dx * cam.rt[0] + dy * cam.rt[1] + dz * cam.rt[2];
  const y = dx * cam.up[0] + dy * cam.up[1] + dz * cam.up[2];
  const iz = 1 / Math.max(z, 1);
  return [(cam.cx + cam.f * x * iz) / ST - 0.5, (cam.cy - cam.f * y * iz) / ST - 0.5, iz];
}

// ---------------- rasteriser ----------------
const zbuf = new Float64Array(CW * CH), rbuf = new Uint8Array(CW * CH), dirty = new Int32Array(CW * CH);
let ndirty = 0;
function fill(pts, cls) { // convex polygon, pts [x,y,invz]
  const n = pts.length, a = pts[0];
  let A = 0, B = 0, C = a[2], best = 0;
  for (let i = 1; i < n - 1; i++) {
    const b = pts[i], c = pts[i + 1];
    const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(det) > best) { best = Math.abs(det); A = ((b[2] - a[2]) * (c[1] - a[1]) - (c[2] - a[2]) * (b[1] - a[1])) / det; B = ((c[2] - a[2]) * (b[0] - a[0]) - (b[2] - a[2]) * (c[0] - a[0])) / det; C = a[2] - A * a[0] - B * a[1]; }
  }
  if (best < 1e-6) return;
  let y0 = 1e9, y1 = -1e9;
  for (const p of pts) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
  y0 = Math.max(0, Math.ceil(y0)); y1 = Math.min(CH - 1, Math.floor(y1));
  for (let y = y0; y <= y1; y++) {
    let xl = 1e9, xr = -1e9;
    for (let i = 0; i < n; i++) {
      const p = pts[i], q = pts[(i + 1) % n];
      if ((p[1] <= y && q[1] >= y) || (q[1] <= y && p[1] >= y)) {
        if (p[1] === q[1]) continue;
        const x = p[0] + (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]);
        if (x < xl) xl = x; if (x > xr) xr = x;
      }
    }
    const x0 = Math.max(0, Math.ceil(xl)), x1 = Math.min(CW - 1, Math.floor(xr));
    let idx = y * CW + x0, iz = A * x0 + B * y + C;
    for (let x = x0; x <= x1; x++, idx++, iz += A) {
      if (iz > zbuf[idx]) { if (zbuf[idx] === 0) dirty[ndirty++] = idx; zbuf[idx] = iz; rbuf[idx] = cls; }
    }
  }
}
const BOXFACES = [ // [class, axis, sign, corner signs]
  [1, 2, -1, [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1]]], [2, 2, 1, [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
  [3, 0, -1, [[-1, -1, -1], [-1, 1, -1], [-1, 1, 1], [-1, -1, 1]]], [4, 0, 1, [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]],
  [5, 1, 1, [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]]], [6, 1, -1, [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]]];
function drawBox(cam, R, P, size, cls) {
  const hx = size[0] / 2, hy = size[1] / 2, hz = size[2] / 2;
  const half = [hx, hy, hz];
  for (const [c, ax, sg, cs] of BOXFACES) {
    const nx = R[ax] * sg, ny = R[3 + ax] * sg, nz = R[6 + ax] * sg;
    const h = half[ax];
    if ((cam.pos[0] - P[0] - nx * h) * nx + (cam.pos[1] - P[1] - ny * h) * ny + (cam.pos[2] - P[2] - nz * h) * nz <= 0) continue;
    const pts = cs.map(s => { const v = mv(R, s[0] * hx, s[1] * hy, s[2] * hz); return proj(cam, P[0] + v[0], P[1] + v[1], P[2] + v[2]); });
    fill(pts, cls || c);
  }
}
const HEADRING = Array.from({ length: 10 }, (_, i) => [Math.cos(i * Math.PI / 5) * .6, Math.sin(i * Math.PI / 5) * .6]);
function drawHead(cam, R, P) {
  const at = (x, y, z) => { const v = mv(R, x, y, z); return [P[0] + v[0], P[1] + v[1], P[2] + v[2]]; };
  const top = HEADRING.map(([x, z]) => proj(cam, ...at(x, .58, z))), bot = HEADRING.map(([x, z]) => proj(cam, ...at(x, -.58, z)));
  for (let i = 0; i < 10; i++) { const j = (i + 1) % 10; fill([top[i], top[j], bot[j], bot[i]], 7); }
  fill(top, 7); fill(bot, 7);
}
function spearPoints(p, F, G) {
  const hm = mm(F.R[5], mat(p.s)), d = [-hm[2], -hm[5], -hm[8]], g = F.P[5];
  const at = t => [g[0] + d[0] * t, g[1] + d[1] * t, g[2] + d[2] * t];
  return { d, g, tip: at(G.len * (1 - G.grip)), butt: at(-G.len * G.grip), neck: at(G.len * (1 - G.grip) - G.blade), mid: at(G.len * (1 - G.grip) - G.blade * .55) };
}
function drawSpear(cam, p, F, G) {
  const s = spearPoints(p, F, G);
  const a = proj(cam, ...s.butt), n = proj(cam, ...s.neck), t = proj(cam, ...s.tip), m = proj(cam, ...s.mid);
  const line = (u, v, wu, wv, cls) => {
    let dx = v[0] - u[0], dy = v[1] - u[1]; const l = Math.hypot(dx, dy) || 1; const px = -dy / l, py = dx / l;
    fill([[u[0] + px * wu, u[1] + py * wu, u[2]], [v[0] + px * wv, v[1] + py * wv, v[2]], [v[0] - px * wv, v[1] - py * wv, v[2]], [u[0] - px * wu, u[1] - py * wu, u[2]]], cls);
  };
  const w = v => Math.max(.8, G.thick / 2 * cam.f * v[2] / ST);
  // split the shaft so that depth stays accurate
  let prev = a;
  for (let i = 1; i <= 4; i++) { const k = i / 4; const q = proj(cam, s.butt[0] + (s.neck[0] - s.butt[0]) * k, s.butt[1] + (s.neck[1] - s.butt[1]) * k, s.butt[2] + (s.neck[2] - s.butt[2]) * k); line(prev, q, w(prev), w(q), 8); prev = q; }
  const bw = G.bwidth / 2 * cam.f * m[2] / ST;
  line(n, m, w(n), Math.max(.8, bw), 9); line(m, t, Math.max(.8, bw), .5, 9);
  return { a, n, t };
}
function render(cam, p, G) {
  for (let i = 0; i < ndirty; i++) { zbuf[dirty[i]] = 0; rbuf[dirty[i]] = 0; }
  ndirty = 0;
  const F = fk(p);
  for (let j = 0; j < 15; j++) { if (j === 2) drawHead(cam, F.R[j], F.P[j]); else drawBox(cam, F.R[j], F.P[j], SIZE[j]); }
  const sp = drawSpear(cam, p, F, G);
  return { F, sp };
}

// ---------------- loss ----------------
const COST = [];
for (let t = 0; t <= 10; t++) {
  const row = new Float64Array(10);
  for (let r = 0; r <= 9; r++) {
    let c;
    if (t === 10) c = 0;
    else if (t === r) c = 0;
    else if (t === 0) c = r >= 8 ? .6 : 1;
    else if (t === 7) c = .25;                    // head or trail: only rewards a head there
    else if (t >= 8) c = r >= 8 ? .2 : r === 0 ? 1 : .6;
    else c = r >= 8 ? .7 : 1;
    row[r] = c;
  }
  COST.push(row);
}
function makeTarget(L) {
  let base = 0, fg = 0; const spear = [], blade = [];
  for (let i = 0; i < L.length; i++) {
    const t = L[i]; base += COST[t][0]; if (t && t !== 10 && t !== 7) fg++;
    if (t === 8) {
      spear.push([i % CW, (i / CW) | 0]);
      // leaf blade: spear-coloured area much thicker than the shaft
      let thick = true;
      for (let y = -1; y <= 2 && thick; y++) for (let x = -1; x <= 2; x++) if (L[i + y * CW + x] !== 8) { thick = false; break; }
      if (thick) blade.push(i);
    }
  }
  const step = Math.max(1, Math.floor(spear.length / 120));
  // biggest blade blob
  const set = new Set(blade); let bc = null, bn = 0;
  while (set.size) {
    const first = set.values().next().value; set.delete(first); const st = [first], comp = [];
    while (st.length) { const j = st.pop(); comp.push(j); for (const d of [-1, 1, -CW, CW, -CW - 1, -CW + 1, CW - 1, CW + 1, -2, 2, -2 * CW, 2 * CW]) if (set.has(j + d)) { set.delete(j + d); st.push(j + d); } }
    if (comp.length > bn) { bn = comp.length; bc = [comp.reduce((a, i) => a + i % CW, 0) / comp.length, comp.reduce((a, i) => a + ((i / CW) | 0), 0) / comp.length]; }
  }
  return { L, base, fg: Math.max(fg, 1500), spear: spear.filter((_, i) => i % step === 0), blade: bn >= 3 && bn < 120 ? bc : null };
}
const segDist = (px, py, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1]; const k = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(px - a[0] - dx * k, py - a[1] - dy * k); };

const relu = x => x > 0 ? x : 0;
function swingTwist(q) { // twist about local Y (limb axis), swing = angle of -Y
  const tw = 2 * Math.atan2(q[1], q[3]); const t = Math.atan2(Math.sin(tw), Math.cos(tw));
  const m = mat(q); return [Math.acos(Math.max(-1, Math.min(1, m[4]))), Math.abs(m[4] + 1) < .03 ? 0 : t];
}
function priors(p, F, cam) {
  let v = 0;
  const lim = (ang, max, w) => { const e = relu(ang - max * D2R); v += w * e * e; };
  const root = mat(p.q[0]); lim(Math.acos(Math.max(-1, Math.min(1, root[4]))), 50, .15);
  lim(qang(p.q[0]) * 0, 1, 0);
  const [ws, wt] = swingTwist(p.q[1]); lim(ws, 45, .2); lim(Math.abs(wt), 55, .2);
  lim(qang(p.q[2]), 30, .3); v += .06 * qang(p.q[2]) ** 2;
  for (const j of [3, 6]) { const [s, t] = swingTwist(p.q[j]); lim(Math.abs(t), 100, .03); v += .0004 * t * t; }
  lim(qang(p.q[5]), 70, .25); lim(qang(p.q[8]), 70, .25); v += .002 * qang(p.q[5]) ** 2 + .006 * qang(p.q[8]) ** 2;
  for (const j of [9, 12]) { const [s, t] = swingTwist(p.q[j]); lim(s, 95, .2); lim(Math.abs(t), 50, .1); v += .002 * t * t; }
  for (const j of [11, 14]) { lim(qang(p.q[j]), 40, .2); v += .004 * qang(p.q[j]) ** 2; }
  for (const j of [4, 7, 10, 13]) { const a = p.a[j] * HINGE[j]; const e = relu(-a) + relu(a - 145 * D2R); v += 2 * e * e; }
  // feet on/above floor
  let low = [9, 9];
  [11, 14].forEach((j, k) => {
    for (const sx of [-.5, .5]) for (const sz of [-.5, .5]) { const c = mv(F.R[j], sx, -.15, sz); const y = F.P[j][1] + c[1]; if (y < low[k]) low[k] = y; }
    v += .25 * relu(-3 - low[k]) ** 2 * 4 + .02 * relu(-3 - low[k]);
  });
  v += .03 * relu(Math.min(low[0], low[1]) + 3);
  v += .03 * relu(low[0] + 3 - .1) + .03 * relu(low[1] + 3 - .1);
  v += .004 * (p.o[0] * p.o[0] + p.o[2] * p.o[2]);
  // spear must not go under the floor
  const s = spearPoints(p, F, G_);
  v += .05 * relu(-3.1 - s.tip[1]) + .05 * relu(-3.1 - s.butt[1]);
  return v;
}
let G_ = null;
function evaluate(ctx, p) {
  const { cam, G, T } = ctx; G_ = G;
  const { F, sp } = render(cam, p, G);
  let s = T.base; const L = T.L;
  for (let i = 0; i < ndirty; i++) { const k = dirty[i], t = L[k]; s += COST[t][rbuf[k]] - COST[t][0]; }
  let loss = s / T.fg;
  if (T.spear.length > 8) {
    let d = 0; for (const [x, y] of T.spear) d += Math.min(segDist(x, y, sp.a, sp.t), 25);
    loss += .025 * d / T.spear.length;
  }
  if (T.blade) loss += .0012 * Math.min(segDist(T.blade[0], T.blade[1], sp.n, sp.t), 50);
  loss += priors(p, F, cam);
  if (ctx.ref) loss += ctx.ref(p, F);
  return loss;
}
function matchStats(ctx, p) {
  const { F, sp } = render(ctx.cam, p, ctx.G); const L = ctx.T.L;
  let m = 0, u = 0;
  for (let i = 0; i < L.length; i++) {
    const t = L[i], r = rbuf[i]; if (t === 10 || (!t && !r) || (t === 7 && r !== 7)) continue; u++;
    if (t === r || (t >= 8 && r >= 8)) m++;
  }
  // body-only (spear pixels excluded)
  let bm = 0, bu = 0;
  for (let i = 0; i < L.length; i++) { const t = L[i], r = rbuf[i]; if (t >= 8 || r >= 8 || t === 10 || (!t && !r) || (t === 7 && r !== 7)) continue; bu++; if (t === r) bm++; }
  let tipErr = null;
  const [tx, ty] = sp.t;
  if (ctx.T.spear.length > 8 && tx >= 0 && ty >= 0 && tx < CW && ty < CH && zbuf[(ty | 0) * CW + (tx | 0)] > 0 && rbuf[(ty | 0) * CW + (tx | 0)] >= 8) {
    let best = 1e9;
    for (let i = 0; i < L.length; i++) if (L[i] === 8) { const d = Math.hypot(i % CW - tx, ((i / CW) | 0) - ty); if (d < best) best = d; }
    tipErr = best * ST;
  }
  let line = null;
  if (ctx.T.spear.length > 8) { const d = ctx.T.spear.map(([x, y]) => segDist(x, y, sp.a, sp.t) * ST).sort((a, b) => a - b); line = d[d.length >> 1]; }
  return { ratio: m / u, body: bm / bu, tipErr, line };
}

// ---------------- optimiser ----------------
// dof: [type, joint, axis]; types o=offset q=joint rotation a=hinge s=spear
const DOF = [];
for (let i = 0; i < 3; i++) DOF.push(['o', 0, i]);
for (const j of [0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14]) for (let i = 0; i < 3; i++) DOF.push(['q', j, i]);
for (const j of [4, 7, 10, 13]) DOF.push(['a', j, 0]);
DOF.push(['s', 0, 0], ['s', 0, 1]);
const grp = js => DOF.map((d, i) => i).filter(i => { const [t, j] = DOF[i]; return js.includes(t === 'o' ? 'o' : t === 's' ? 's' : j); });
const GROUPS = { torso: grp(['o', 0, 1]), head: grp([2]), rarm: grp([3, 4, 5, 's']), larm: grp([6, 7, 8]), legs: grp([9, 10, 11, 12, 13, 14]), lower: grp(['o', 0, 9, 10, 11, 12, 13, 14]), spear: grp(['s', 5]), all: DOF.map((_, i) => i) };
function apply(p, i, d) {
  const [t, j, ax] = DOF[i];
  if (t === 'o') p.o[ax] += d * .8;
  else if (t === 'a') p.a[j] += d;
  else {
    const v = [0, 0, 0]; v[ax] = d; const e = qexp(...v);
    if (t === 's') p.s = qnorm(qmul(p.s, e)); else p.q[j] = qnorm(qmul(p.q[j], e));
  }
}
function descend(ctx, p, idx, step = .25, minStep = .02, loss = null) {
  if (loss === null) loss = evaluate(ctx, p);
  let guard = 0;
  while (step >= minStep && guard++ < 60) {
    let improved = 0;
    for (const i of idx) {
      const [t, j] = DOF[i];
      const save = t === 'o' ? p.o.slice() : t === 'a' ? p.a[j] : t === 's' ? p.s : p.q[j];
      for (const sg of [1, -1]) {
        apply(p, i, sg * step);
        const l = evaluate(ctx, p);
        if (l < loss - 1e-4) { loss = l; improved++; break; }
        if (t === 'o') p.o = save.slice(); else if (t === 'a') p.a[j] = save; else if (t === 's') p.s = save; else p.q[j] = save;
      }
    }
    if (improved < 2) step *= .55;
  }
  return loss;
}
let seed = 1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const randQ = () => qnorm([gauss(), gauss(), gauss(), gauss()]);
const qy = a => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
function turnTorso(p, a) { // rotate torso yaw keeping the legs where they are
  p.q[0] = qnorm(qmul(qy(a), p.q[0]));
  const half = qy(-a); p.q[9] = qnorm(qmul(half, p.q[9])); p.q[12] = qnorm(qmul(half, p.q[12]));
}
// spear direction given in character space (az: 0 fwd, +90 right; elev)
function setSpearDir(p, az, el) {
  const d = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
  const F = fk(p), m = F.R[5];
  const l = [m[0] * d[0] + m[3] * d[1] + m[6] * d[2], m[1] * d[0] + m[4] * d[1] + m[7] * d[2], m[2] * d[0] + m[5] * d[1] + m[8] * d[2]];
  // quat rotating (0,0,-1) onto l
  const c = -l[2];
  p.s = c < -.9999 ? [0, 1, 0, 0] : qnorm([l[1], -l[0], 0, 1 + c]);
}
const spearDir = p => { const F = fk(p); return spearPoints(p, F, { len: 1, grip: 0, blade: 0 }).d; };

function sampleLimb(ctx, p, which, n, keep) {
  const [sh, el, wr] = which === 'r' ? [3, 4, 5] : which === 'l' ? [6, 7, 8] : which === 'rl' ? [9, 10, 11] : [12, 13, 14];
  const out = [];
  const d0 = which === 'r' ? spearDir(p) : null;
  for (let k = 0; k < n; k++) {
    const c = clonePose(p);
    if (which[0] === 'r' || which === 'l' || which === 'll') { }
    if (sh >= 9) { c.q[sh] = qnorm(qexp(gauss() * .6, gauss() * .35, gauss() * .35)); c.a[el] = -rnd() * 1.6; }
    else { c.q[sh] = randQ(); c.a[el] = rnd() * 2.2; c.q[wr] = qexp(gauss() * .4, gauss() * .4, gauss() * .4); }
    if (d0) { // keep the spear direction in space while moving the arm
      setSpearDir(c, Math.atan2(d0[0], -d0[2]), Math.asin(Math.max(-1, Math.min(1, d0[1]))));
    }
    out.push([evaluate(ctx, c), c]);
  }
  out.push([evaluate(ctx, p), p]);
  out.sort((a, b) => a[0] - b[0]);
  return out.slice(0, keep);
}
function sampleSpear(ctx, p, keep) {
  const out = [[evaluate(ctx, p), p]];
  for (let i = 0; i < 240; i++) {
    const c = clonePose(p);
    const y = 1 - 2 * (i + .5) / 240, a = i * 2.39996;
    setSpearDir(c, a, Math.asin(y));
    out.push([evaluate(ctx, c), c]);
  }
  out.sort((a, b) => a[0] - b[0]);
  return out.slice(0, keep);
}
function evolve(ctx, p, loss, iters) {
  const names = ['torso', 'rarm', 'rarm', 'rarm', 'larm', 'larm', 'legs', 'legs', 'head', 'spear', 'lower'];
  for (let it = 0; it < iters; it++) {
    let c = clonePose(p);
    const g = names[(rnd() * names.length) | 0];
    const kind = rnd();
    if (g === 'torso') {
      if (kind < .5) turnTorso(c, gauss() * .7); else for (const i of GROUPS.torso) apply(c, i, gauss() * .2);
    } else if (g === 'rarm' || g === 'larm') {
      const w = g === 'rarm' ? 'r' : 'l';
      if (kind < .45) c = sampleLimb(ctx, c, w, 40, 1)[0][1];
      else if (kind < .6) { // swivel / twist flips of the arm
        const sh = w === 'r' ? 3 : 6, d = w === 'r' ? spearDir(c) : null;
        c.q[sh] = qnorm(qmul(c.q[sh], qy((rnd() < .5 ? -1 : 1) * (.8 + rnd() * 1.6))));
        if (d) setSpearDir(c, Math.atan2(d[0], -d[2]), Math.asin(Math.max(-1, Math.min(1, d[1]))));
      } else for (const i of GROUPS[g]) apply(c, i, gauss() * .3);
    } else if (g === 'spear') {
      if (kind < .3) { const d = spearDir(c); setSpearDir(c, Math.atan2(-d[0], d[2]), Math.asin(-d[1])); }
      else for (const i of GROUPS.spear) apply(c, i, gauss() * .5);
    } else if (g === 'legs') {
      if (kind < .4) c = sampleLimb(ctx, c, rnd() < .5 ? 'rl' : 'll', 30, 1)[0][1];
      else for (const i of GROUPS.legs) apply(c, i, gauss() * .25);
    } else for (const i of GROUPS[g]) apply(c, i, gauss() * .4);
    const l = descend(ctx, c, GROUPS[g], .2, .04);
    if (l < loss - 1e-4) { loss = l; p = c; }
    if (it % 12 === 11) loss = descend(ctx, p, GROUPS.all, .12, .025, loss);
  }
  loss = descend(ctx, p, GROUPS.all, .1, .01, loss);
  return [loss, p];
}

// ---------------- reading hints (init only, weak) ----------------
// frame: [torsoYaw(deg, + = turn left), spearAz(deg), spearElev(deg)]
const KEY = [[0, 0, -100, -15], [1, 0, 90, -30], [3, -10, 90, 30], [5, -30, 120, 60], [7, -40, 150, 30], [9, -40, 160, 20], [10, 125, -45, -20], [12, 125, -90, -30], [15, 100, -90, 60], [17, 80, 90, 60], [19, 30, -60, 20], [21, 0, 0, -30], [24, 0, 90, -30], [26, 0, 90, -30], [28, 110, -60, -20], [32, 110, -90, -10], [35, 20, -45, 0], [36, -25, 60, 0], [37, -25, 90, 0], [40, 0, 180, 40], [41, 0, 180, 0], [43, 0, 360, 0], [45, 0, 540, 0], [47, 0, 720, 0], [49, 0, 810, 0], [51, -20, 90, 40], [52, 100, -40, -30], [55, 125, -60, -20], [61, 125, -60, -20], [64, 60, 45, -25], [67, 30, 90, -20], [70, 0, 90, -20], [75, 0, -90, -20], [80, 0, -100, -15]];
function hint(f) {
  let i = 0; while (i < KEY.length - 2 && KEY[i + 1][0] < f) i++;
  const a = KEY[i], b = KEY[i + 1], k = Math.max(0, Math.min(1, (f - a[0]) / (b[0] - a[0] || 1)));
  return [1, 2, 3].map(n => (a[n] + (b[n] - a[n]) * k) * D2R);
}

function hintCost(f, p) {
  const [, az, el] = hint(f), d = spearDir(p);
  const c = d[0] * Math.sin(az) * Math.cos(el) + d[1] * Math.sin(el) - d[2] * Math.cos(az) * Math.cos(el);
  return (f >= 41 && f <= 49 ? .02 : .035) * (1 - c);
}
// ---------------- jobs ----------------
function fitIndependent(ctx, idle, f) {
  seed = 1000 + f * 77;
  const [hy, saz, sel] = hint(f);
  const yaws = [hy, hy - .6, hy + .6, hy + Math.PI, hy - 1.4, hy + 1.4, 0, 2.1];
  let pool = [];
  for (const yw of yaws) {
    const p = clonePose(idle); turnTorso(p, yw);
    let l = descend(ctx, p, GROUPS.lower, .35, .06);
    let c = sampleLimb(ctx, p, 'r', 250, 1)[0][1];
    c = sampleSpear(ctx, c, 1)[0][1];
    c = sampleLimb(ctx, c, 'l', 200, 1)[0][1];
    l = descend(ctx, c, GROUPS.all, .35, .05);
    pool.push([l, c]);
    // hint spear variant
    const h = clonePose(c); setSpearDir(h, saz, sel);
    let cands = sampleLimb(ctx, h, 'r', 200, 3);
    for (const [, q] of cands) { l = descend(ctx, q, GROUPS.rarm, .35, .06); pool.push([l, q]); }
  }
  pool.sort((a, b) => a[0] - b[0]);
  const res = [];
  for (const [l0, p0] of pool.slice(0, 5)) {
    const p = clonePose(p0);
    let l = descend(ctx, p, GROUPS.all, .25, .02);
    res.push(evolve(ctx, p, l, 70));
  }
  res.sort((a, b) => a[0] - b[0]);
  res[0] = evolve(ctx, res[0][1], res[0][0], 200);
  return res;
}

// ---------------- keyframe model ----------------
// body pose is free only at key frames; the two holds (spin 41-48, wind-up 54-61) share one pose each
const KEYF = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 48, 49, 50, 51, 52, 53, 54, 61, 62, 63, 64, 65, 66, 67, 68, 70, 75, 80];
const HOLD = { 48: 41, 61: 54, 80: 0 };
const KID = KEYF.map(f => HOLD[f] ?? f);
const QJ = [0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14], AJ = [4, 7, 10, 13];
const SLOW = f => (f <= 2) || (f >= 11 && f <= 14) || (f >= 22 && f <= 26) || (f >= 29 && f <= 34) || (f >= 38 && f <= 40) || (f >= 54 && f <= 62) || f >= 66;
const SPIN = f => f >= 42 && f <= 49;
// monotone cubic through y1..y2 (y0 / y3 are the outer neighbours, h* the segment lengths)
function pchip(y0, y1, y2, y3, h0, h1, h2, u) {
  const d = (y2 - y1) / h1;
  const slope = (a, b) => a * b <= 0 ? 0 : 2 * a * b / (a + b);
  const m1 = y0 === null ? 0 : slope((y1 - y0) / h0, d), m2 = y3 === null ? 0 : slope(d, (y3 - y2) / h2);
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * y1 + (u3 - 2 * u2 + u) * h1 * m1 + (-2 * u3 + 3 * u2) * y2 + (u3 - u2) * h1 * m2;
}
const near = (q, r) => q[0] * r[0] + q[1] * r[1] + q[2] * r[2] + q[3] * r[3] < 0 ? [-q[0], -q[1], -q[2], -q[3]] : q;
function poseAt(keys, f) {
  let i = 0; while (i < KEYF.length - 2 && KEYF[i + 1] <= f) i++;
  if (KEYF[i] === f) return clonePose(keys[KID[i]]);
  const P = [i - 1, i, i + 1, i + 2].map(n => n < 0 || n >= KEYF.length ? null : keys[KID[n]]);
  const h0 = i > 0 ? KEYF[i] - KEYF[i - 1] : 1, h1 = KEYF[i + 1] - KEYF[i], h2 = i + 2 < KEYF.length ? KEYF[i + 2] - KEYF[i + 1] : 1;
  const u = (f - KEYF[i]) / h1, ch = get => pchip(P[0] ? get(P[0]) : null, get(P[1]), get(P[2]), P[3] ? get(P[3]) : null, h0, h1, h2, u);
  const p = restPose();
  p.o = [0, 1, 2].map(n => ch(x => x.o[n]));
  for (const j of AJ) p.a[j] = ch(x => x.a[j]);
  for (const j of QJ) {
    const q1 = P[1].q[j], q2 = near(P[2].q[j], q1), q0 = P[0] ? near(P[0].q[j], q1) : null, q3 = P[3] ? near(P[3].q[j], q2) : null;
    p.q[j] = qnorm([0, 1, 2, 3].map(n => pchip(q0 && q0[n], q1[n], q2[n], q3 && q3[n], h0, h1, h2, u)));
  }
  return p;
}
const toHand = (F, d) => { const m = F.R[5]; return [m[0] * d[0] + m[3] * d[1] + m[6] * d[2], m[1] * d[0] + m[4] * d[1] + m[7] * d[2], m[2] * d[0] + m[5] * d[1] + m[8] * d[2]]; };
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const acos = c => Math.acos(c > 1 ? 1 : c < -1 ? -1 : c);
// shortest rotation taking unit vector a onto b
function fromTo(a, b) {
  const c = dot3(a, b);
  if (c < -.9999) { const x = Math.abs(a[0]) < .9 ? [0, a[2], -a[1]] : [-a[2], 0, a[0]]; const n = Math.hypot(...x); return [x[0] / n, x[1] / n, x[2] / n, 0]; }
  return qnorm([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], 1 + c]);
}
function setDir(p, d) { p.s = fromTo([0, 0, -1], toHand(fk(p), d)); return p; }

// ---------------- labels (tips.json, original pixels) ----------------
const imgPt = (cam, X) => { const v = proj(cam, ...X); return [(v[0] + .5) * ST, (v[1] + .5) * ST]; };
function tipError(cam, F, d, lab) { // degrees in the image between hand->tip of the model and of the label
  const g = F.P[5], a = imgPt(cam, g), b = imgPt(cam, [g[0] + d[0] * 1.5, g[1] + d[1] * 1.5, g[2] + d[2] * 1.5]);
  let e = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(lab.tip[1] - lab.hand[1], lab.tip[0] - lab.hand[0]);
  return Math.abs(Math.atan2(Math.sin(e), Math.cos(e))) / D2R;
}
function dirCost(cam, G, F, d, lab, f) {
  if (!lab) return 0;
  const e = tipError(cam, F, d, lab), w = f === 43 ? .15 : 1;
  let v = w * (.04 * (Math.min(e, 90) / 16) ** 2 + .06 * relu(Math.min(e, 90) - 18) / 6 + .001 * e);
  if (!lab.tipOffscreen) {
    const t = G.len * (1 - G.grip), g = F.P[5], a = imgPt(cam, g), b = imgPt(cam, [g[0] + d[0] * t, g[1] + d[1] * t, g[2] + d[2] * t]);
    v += w * .03 * Math.min(2, relu(Math.hypot(b[0] - a[0], b[1] - a[1]) - 0 - Math.hypot(lab.tip[0] - lab.hand[0], lab.tip[1] - lab.hand[1])) / 60 + relu(Math.hypot(lab.tip[0] - lab.hand[0], lab.tip[1] - lab.hand[1]) - Math.hypot(b[0] - a[0], b[1] - a[1]) - 20) / 60);
  }
  return v;
}
function frameLoss(env, f, p, d) {
  const { cam, G, tgt, tips } = env;
  const F = fk(p);
  p.s = fromTo([0, 0, -1], toHand(F, d));
  let v = 20 * evaluate({ cam, G, T: tgt(f) }, p); // pixel overlap (and pose priors)
  const lab = tips[f];
  if (lab) {
    const h = imgPt(cam, F.P[5]);
    v += .016 * Math.min(12, relu(Math.hypot(h[0] - lab.hand[0], h[1] - lab.hand[1]) - 10) / 8);
    v += dirCost(cam, G, F, d, lab, f);
  }
  for (const j of [5, 8]) { const w = qang(p.q[j]); v += .6 * relu(w - 58 * D2R) ** 2 + 8 * relu(w - 74 * D2R) ** 2; }
  return v;
}
// per-joint output rotations of one frame + spear direction in the hand
function outQ(p, d) {
  const out = [];
  for (let j = 0; j < 15; j++) out.push(j === 2 ? neckQ(p) : jq(p, j));
  out.push(toHand(fk(p), d));
  return out;
}
const qdist = (a, b) => 2 * acos(Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]));
const jdist = (j, a, b) => j === 15 ? acos(dot3(a, b)) : qdist(a, b);
const JW = [1.2, 1, .5, 1, 1, .7, 1, 1, .7, 1, 1, .7, 1, 1, .7, .8];
function limitOf(f, j) {
  if (f >= 41 && f <= 49 && j >= 3 && j <= 5) return 19.5 * D2R;
  if (f >= 42 && f <= 49 && j === 15) return 3.2;
  if (SLOW(f)) return 23 * D2R;
  return (j <= 1 ? 100 : 75) * D2R;
}
function pairCost(f, a, b) { // frame f-1 -> f
  let v = 0;
  for (let j = 0; j < 16; j++) {
    if (j === 15 && SPIN(f)) continue;
    const g = jdist(j, a[j], b[j]);
    v += JW[j] * (.0015 * (g / .5) ** 2 + .0005 * g) + 14 * relu(g - limitOf(f, j)) ** 2 + .6 * relu(g - limitOf(f, j));
  }
  return v;
}
function spikeCost(f, a, b, c) { // out-and-back at frame f
  let v = 0;
  for (let j = 0; j < 16; j++) {
    if (j === 15 && f >= 40 && f <= 50) continue;
    const d = jdist(j, a[j], b[j]), e = jdist(j, b[j], c[j]), m = Math.min(d, e), lo = 11 * D2R;
    if (m > lo && jdist(j, a[j], c[j]) < .6 * m) v += .5 * (m - lo) + .01;
  }
  return v;
}

// ---------------- key optimiser ----------------
const BODY = DOF.map((d, i) => i).filter(i => DOF[i][0] !== 's');
const LIMBS = [[3, 4, 5], [6, 7, 8], [9, 10, 11], [12, 13, 14], [0, 1, 'o'], [2]];
function optimiseKey(env, keys, dirs, id, step, pool, salt) {
  const occ = KID.map((k, i) => k === id ? i : -1).filter(i => i >= 0);
  const lo = Math.max(1, KEYF[Math.max(0, occ[0] - 2)] + 1), hi = Math.min(79, KEYF[Math.min(KEYF.length - 1, occ[occ.length - 1] + 2)] - 1);
  const q = {};
  for (let f = Math.max(0, lo - 2); f <= Math.min(80, hi + 2); f++) if (f < lo || f > hi) q[f] = outQ(poseAt(keys, f), dirs[f]);
  const loss = bound => {
    let v = 0;
    for (let f = lo; f <= hi; f++) q[f] = outQ(poseAt(keys, f), dirs[f]);
    for (let f = Math.max(1, lo); f <= Math.min(80, hi + 1); f++) v += pairCost(f, q[f - 1], q[f]);
    for (let f = Math.max(1, lo - 1); f <= Math.min(79, hi + 1); f++) v += spikeCost(f, q[f - 1], q[f], q[f + 1]);
    for (let f = lo; f <= hi && v < bound; f++) v += (f === 48 ? 1.9 : f === 47 ? 1.2 : 1) * frameLoss(env, f, poseAt(keys, f), dirs[f]); // 48 is the hardest frame of the shared spin pose
    return v;
  };
  let best = keys[id], bl = loss(1e9);
  const trial = c => { const save = best; keys[id] = c; const l = loss(bl); if (l < bl - 2e-4) { bl = l; best = c; return true; } keys[id] = save; return false; };
  // whole-limb swaps: from neighbouring keys and from the single-frame candidates
  if (pool) {
    const nb = [KID[Math.max(0, occ[0] - 1)], KID[Math.min(KEYF.length - 1, occ[occ.length - 1] + 1)]].map(k => keys[k]);
    for (const d of [...nb, ...pool]) for (const js of LIMBS) {
      const c = clonePose(best);
      for (const j of js) { if (j === 'o') c.o = d.o.slice(); else { c.q[j] = d.q[j].slice(); c.a[j] = d.a[j]; } }
      trial(c);
    }
    for (const a of [-.5, -.2, .2, .5]) { const c = clonePose(best); turnTorso(c, a); trial(c); }
    seed = 17 + id * 101 + salt * 7919;
    const hold = id === 41 || id === 54;
    if (hold) for (const d of pool) { // whole poses for the holds: settle each before judging it
      let c = clonePose(d), cl = Infinity;
      const save = keys[id];
      for (const s of [.25, .12, .06]) for (const i of BODY) for (const sg of [1, -1]) {
        const x = clonePose(c); apply(x, i, sg * s); keys[id] = x; const l = loss(Math.min(cl, bl + 3));
        if (l < cl) { cl = l; c = x; break; }
      }
      keys[id] = save; trial(c);
    }
    for (const js of LIMBS) for (let n = 0; n < (hold ? 30 : 10); n++) { // jump one limb, settle it, keep if better
      const own = BODY.filter(i => js.includes(DOF[i][0] === 'o' ? 'o' : DOF[i][1]));
      let c = clonePose(best), cl = Infinity;
      for (const i of own) apply(c, i, gauss() * (n % 2 ? .35 : .8) * (DOF[i][0] === 'o' ? .4 : 1));
      const save = keys[id];
      for (const s of [.25, .1]) for (const i of own) for (const sg of [1, -1]) {
        const x = clonePose(c); apply(x, i, sg * s); keys[id] = x; const l = loss(Math.min(cl, bl + 1.5));
        if (l < cl) { cl = l; c = x; break; }
      }
      keys[id] = save; trial(c);
    }
  }
  for (const s of [step, step * .4]) for (const i of BODY) {
    for (const sg of [1, -1]) { const c = clonePose(best); apply(c, i, sg * s); if (trial(c)) break; }
  }
  return best;
}

// ---------------- spear directions: states on the sphere ----------------
const NDIR = 2400;
const DIRS = Array.from({ length: NDIR }, (_, i) => { const y = 1 - 2 * (i + .5) / NDIR, r = Math.sqrt(1 - y * y), a = i * 2.39996323; return [r * Math.sin(a), y, -r * Math.cos(a)]; });
function emitDirs(env, f, p, lab) {
  const F = fk(p), spin = f >= 41 && f <= 49;
  let list = DIRS.map((d, i) => [dirCost(env.cam, env.G, F, d, lab, f), i]);
  if (spin) list = list.filter(([, i]) => Math.abs(DIRS[i][1]) < .8);
  list.sort((a, b) => a[0] - b[0]);
  return list.slice(0, f === 43 ? 1200 : 550).map(([, i]) => [i, frameLoss(env, f, clonePose(p), DIRS[i])]);
}
const azOf = d => Math.atan2(d[0], -d[2]);
// Viterbi over directions; sense = turning direction of the overhead spin
function spearPath(states, hands, fixed, sense) {
  let prev = [{ d: fixed, h: toHand(hands[0], fixed), c: 0 }]; const back = [];
  for (let f = 1; f <= 80; f++) {
    const list = f === 80 ? [[fixed, 0]] : states[f].map(([i, c]) => [DIRS[i], c]);
    const lim = limitOf(f, 15), spin = SPIN(f);
    const cur = list.map(([d, e]) => {
      const h = toHand(hands[f], d), az = azOf(d); let best = Infinity, bi = 0;
      for (let k = 0; k < prev.length; k++) {
        const s = prev[k]; let c = s.c;
        if (c >= best) continue;
        if (spin) {
          let t = (az - azOf(s.d)) * sense / D2R; t = ((t % 360) + 360) % 360;
          if (t < 68 || t > 118) c += 20; else c += .04 * ((t - 90) / 15) ** 2;
          c += .03 * ((d[1] - s.d[1]) / .4) ** 2;
        } else {
          const g = acos(dot3(h, s.h)), w = acos(dot3(d, s.d));
          c += .012 * (g / .5) ** 2 + .006 * (w / .7) ** 2 + 6 * relu(g - lim) ** 2 + (g > lim ? .3 : 0) + 6 * relu(w - (SLOW(f) ? .45 : 2.2)) ** 2;
        }
        if (c < best) { best = c; bi = k; }
      }
      return { d, h, c: best + e, bi };
    });
    back[f] = cur; prev = cur;
  }
  let k = 0; const path_ = [fixed];
  const total = back[80][0].c;
  for (let f = 80; f >= 1; f--) { path_[f] = back[f][k].d; k = back[f][k].bi; }
  return { path: path_, total };
}

// sub-grid refinement of one spear direction (a few degrees decide whether the thin shaft overlaps at all)
function polishDir(env, f, p, d, qa, qc) {
  const F = fk(p);
  const loss = x => {
    let v = frameLoss(env, f, clonePose(p), x);
    const q = toHand(F, x);
    for (const [g, ff] of [[qa && jdist(15, qa, q), f], [qc && jdist(15, q, qc), f + 1]]) if (g !== null && !SPIN(ff)) v += JW[15] * (.003 * (g / .5) ** 2 + .001 * g) + 14 * relu(g - limitOf(ff, 15)) ** 2 + .6 * relu(g - limitOf(ff, 15));
    return v;
  };
  let best = d, bl = loss(d);
  for (const step of [2.4, 1.2, .6, .3]) for (let it = 0; it < 3; it++) {
    let moved = false;
    for (let a = 0; a < 3; a++) for (const sg of [1, -1]) {
      const x = best.slice(); x[a] += sg * step * D2R; const l = Math.hypot(...x), n = x.map(v => v / l), v = loss(n);
      if (v < bl - 1e-4) { bl = v; best = n; moved = true; }
    }
    if (!moved) break;
  }
  return best;
}

// ---------------- worker ----------------
if (!isMainThread) {
  const { labels, tips } = workerData;
  const targets = [];
  const tgt = f => targets[f] || (targets[f] = makeTarget(labels[(f || 80) - 1]));
  parentPort.on('message', m => {
    const env = { cam: makeCam(m.cam), G: m.G, tgt, tips };
    G_ = m.G;
    let out;
    if (m.type === 'ind') out = fitIndependent({ cam: env.cam, G: m.G, T: tgt(m.f) }, m.idle, m.f);
    else if (m.type === 'key') out = optimiseKey(env, m.keys, m.dirs, m.id_, m.step, m.pool, m.salt);
    else if (m.type === 'polish') out = polishDir(env, m.f, m.pose, m.dir, m.qa, m.qc);
    else if (m.type === 'emit') out = emitDirs(env, m.f, m.pose, m.lab);
    else if (m.type === 'frame') out = m.cands.map(p => frameLoss(env, m.f, clonePose(p), m.dir));
    else if (m.type === 'eval') out = m.cands.map(p => [evaluate({ cam: env.cam, G: m.G, T: tgt(m.f) }, p), matchStats({ cam: env.cam, G: m.G, T: tgt(m.f) }, p)]);
    parentPort.postMessage({ id: m.id, out });
  });
}

// ---------------- calibration ----------------
const CAMKEYS = [['el', 4], ['dist', 4], ['fov', 4], ['ox', 8], ['oy', 8]];
const GKEYS = [['len', .5], ['grip', .08], ['blade', .2], ['bwidth', .08], ['thick', .04]];
// grip is nearer the butt: the leaf blade (long side) points to the character's low right at idle
const GLIM = { len: [6, 11], grip: [.25, .45], blade: [1.2, 1.7], bwidth: [.4, .6], thick: [.1, .22] };
// floor horizon row of the background image (pins the camera pitch)
const HORIZON = 207;
const horizonErr = cam => Math.abs(H / 2 + cam.oy - (H / 2) / Math.tan(cam.fov * D2R / 2) * Math.tan(cam.el * D2R) - HORIZON);
const idleSpear = p => { const d = spearDir(p); return .5 * relu(.75 - d[0]) + .5 * relu(d[1] + .1); };
function calibrate(ctx, cam0, s, start) {
  seed = s;
  let cam = { ...cam0 }, G = { ...ctx.G };
  let p;
  if (start) p = clonePose(start); else {
    p = restPose();
    turnTorso(p, gauss() * .5);
    p.q[3] = qexp(.2, 0, .5); p.q[6] = qexp(.2, 0, -.3); p.a[4] = .5; p.a[7] = .5; setSpearDir(p, 100 * D2R, -.3);
  }
  const C = () => ({ cam: makeCam(cam), G, T: ctx.T, ref: q => idleSpear(q) + .004 * horizonErr(cam) });
  const camStep = (scale) => {
    let l = evaluate(C(), p);
    for (let r = 0; r < 4; r++) for (const [obj, keys] of [[0, CAMKEYS], [1, GKEYS]]) for (const [k, st] of keys) for (const sg of [1, -1]) {
      const o = obj ? G : cam, save = o[k];
      o[k] += sg * st * scale / (1 + r);
      if (obj) o[k] = Math.max(GLIM[k][0], Math.min(GLIM[k][1], o[k]));
      else if (k === 'fov') o[k] = Math.max(27, Math.min(33, o[k]));
      const n = evaluate(C(), p);
      if (n < l - 1e-4) { l = n; break; } o[k] = save;
    }
    return l;
  };
  let l = camStep(2);
  for (let round = 0; round < 6; round++) {
    let c = C();
    if (round < 2) { p = sampleLimb(c, p, 'r', 300, 1)[0][1]; p = sampleSpear(c, p, 1)[0][1]; p = sampleLimb(c, p, 'l', 200, 1)[0][1]; }
    l = descend(c, p, GROUPS.all, .3, .02);
    [l, p] = evolve(c, p, l, 40);
    l = camStep(1);
  }
  return { loss: l, pose: p, cam, G, stats: matchStats(C(), p) };
}


// ---------------- main ----------------
async function main() {
  const t0 = Date.now(), BUDGET = +(process.env.BUDGET || 70);
  const { raw, labels } = loadFrames();
  const tips = JSON.parse(fs.readFileSync(path.join(REF, 'tips.json')));
  const N = Math.max(2, os.cpus().length - 2);
  const workers = [], queue = [], waiting = new Map(); let nid = 0;
  const idleW = [];
  const pump = () => { while (queue.length && idleW.length) { const w = idleW.pop(), m = queue.shift(); w.postMessage(m); } };
  for (let i = 0; i < N; i++) {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { labels, tips } });
    w.on('message', ({ id, out }) => { idleW.push(w); waiting.get(id)(out); waiting.delete(id); pump(); });
    w.on('error', e => { console.error(e); process.exit(1); });
    workers.push(w); idleW.push(w);
  }
  const job = m => new Promise(res => { m.id = ++nid; waiting.set(m.id, res); queue.push(m); pump(); });
  const work = path.join(REF, 'work'); fs.mkdirSync(work, { recursive: true });
  const log = s => console.log(`[${((Date.now() - t0) / 1000) | 0}s] ${s}`);

  // 1. calibration on idle frame 080
  const calFile = path.join(work, 'calib.json');
  let cal;
  if (fs.existsSync(calFile) && !process.argv.includes('--recalib')) cal = JSON.parse(fs.readFileSync(calFile));
  else {
    const cam0 = { az: 12, el: 3.5, dist: 32, fov: 30, ox: 25, oy: -7 };
    const G0 = { len: 8, grip: .4, blade: 1.4, bwidth: .48, thick: .16 };
    const ctx = { cam: makeCam(cam0), G: G0, T: makeTarget(labels[79]) };
    cal = calibrate(ctx, cam0, 11);
    fs.writeFileSync(calFile, JSON.stringify(cal));
  }
  const { cam, pose: idle } = cal;
  const G = { ...cal.G, len: 8, grip: .38 }; // whole-clip spear length / grip from the earlier all-frame fit
  if (process.argv.includes('--calib')) { for (const w of workers) w.terminate(); return; }

  // 2. single-frame candidates (only used to initialise the keys)
  const candFile = path.join(work, 'cands.json');
  let cands;
  const frames = Array.from({ length: 80 }, (_, i) => i + 1);
  if (fs.existsSync(candFile) && !process.argv.includes('--fresh')) cands = JSON.parse(fs.readFileSync(candFile));
  else {
    cands = [[[0, idle]], ...await Promise.all(frames.map(f => job({ type: 'ind', f, cam, G, idle })))];
    fs.writeFileSync(candFile, JSON.stringify(cands));
  }

  // 3. keyframe fit
  const camM = makeCam(cam);
  const idleDir = spearDir(idle);
  const labelAt = f => { // labels, interpolated where a frame was not labelled
    if (tips[f]) return tips[f];
    let a = f, b = f; while (!tips[a]) a--; while (!tips[b]) b++;
    const k = (f - a) / (b - a), mix = n => tips[a][n].map((v, i) => v + (tips[b][n][i] - v) * k);
    return { tip: mix('tip'), hand: mix('hand'), tipOffscreen: true };
  };
  const spearSolve = async (poses) => {
    const states = await Promise.all(poses.map((p, f) => f >= 1 && f < 80 ? job({ type: 'emit', f, cam, G, pose: p, lab: labelAt(f) }) : null));
    const hands = poses.map(fk);
    const both = [1, -1].map(s => spearPath(states, hands, idleDir, s));
    const d = (both[0].total <= both[1].total ? both[0] : both[1]).path;
    const sm = d.map((v, f) => { // remove the quantisation jitter outside the spin and fast moves
      if (f < 1 || f > 79 || (f >= 40 && f <= 50) || acos(dot3(d[f - 1], d[f + 1])) > .5) return v;
      const s = [0, 1, 2].map(n => d[f - 1][n] + 2 * v[n] + d[f + 1][n]), l = Math.hypot(...s); return s.map(x => x / l);
    });
    for (const parity of [1, 0]) {
      const list = frames.filter(f => f < 80 && f % 2 === parity);
      const res = await Promise.all(list.map(f => job({ type: 'polish', f, cam, G, pose: poses[f], dir: sm[f], qa: toHand(hands[f - 1], sm[f - 1]), qc: toHand(hands[f + 1], sm[f + 1]) })));
      list.forEach((f, i) => sm[f] = res[i]);
    }
    return sm;
  };

  const keyFile = path.join(work, 'keys.json');
  let keys, dirs;
  if (fs.existsSync(keyFile) && !process.argv.includes('--reinit')) ({ keys, dirs } = JSON.parse(fs.readFileSync(keyFile)));
  else {
    // rough spear directions from the labels alone, then a Viterbi over candidate body poses at the keys
    const rough = await spearSolve(Array.from({ length: 81 }, (_, f) => f >= 1 && f < 80 ? cands[f][0][1] : idle));
    const ids = [...new Set(KID)];
    const layers = [];
    for (const id of ids) {
      if (id === 0) { layers.push({ id, list: [idle], e: [0] }); continue; }
      const span = id === 41 ? [41, 42, 43, 44, 45, 46, 47, 48] : id === 54 ? [54, 55, 56, 57, 58, 59, 60, 61] : [id];
      const near_ = id === 41 ? span : [id - 2, id - 1, id, id + 1, id + 2].filter(f => f >= 1 && f <= 79);
      const list = [idle, ...near_.flatMap(f => cands[f].slice(0, f === id ? 14 : 5).map(c => c[1]))];
      const per = await Promise.all(span.map(f => job({ type: 'frame', f, cam, G, cands: list, dir: rough[f] })));
      layers.push({ id, list, e: list.map((_, i) => per.reduce((s, r) => s + r[i], 0) * (span.length > 1 ? .5 : 1.6)) });
    }
    layers.push({ id: 0, list: [idle], e: [0] });
    let acc = layers[0].e.slice(); const back = [null];
    for (let n = 1; n < layers.length; n++) {
      const a = layers[n - 1], b = layers[n];
      const gap = n === layers.length - 1 ? 5 : Math.max(1, KEYF[KID.indexOf(b.id)] - KEYF[KID.lastIndexOf(a.id)]);
      const qa = a.list.map((p, i) => outQ(p, rough[a.id])), qb = b.list.map(p => outQ(p, rough[b.id]));
      const bk = [];
      acc = qb.map((q, k) => {
        let best = Infinity, bi = 0;
        for (let j = 0; j < qa.length; j++) {
          let c = acc[j];
          for (let t = 0; t < 15; t++) { const g = jdist(t, qa[j][t], q[t]) / gap; c += JW[t] * gap * (.03 * (g / .5) ** 2 + .8 * relu(g - (SLOW(KEYF[KID.indexOf(b.id)]) ? .38 : 1.3)) ** 2) + .012 * JW[t] * g * gap; }
          if (c < best) { best = c; bi = j; }
        }
        bk.push(bi); return best + b.e[k];
      });
      back.push(bk);
    }
    keys = {}; let k = 0;
    for (let n = layers.length - 1; n >= 0; n--) { if (n < layers.length - 1) keys[layers[n].id] = layers[n].list[k]; if (n) k = back[n][k]; }
    keys[0] = idle;
    keys = JSON.parse(JSON.stringify(keys));
    dirs = rough;
    log('init done');
  }
  for (const id of new Set(KID)) if (!keys[id]) { // key added since the cache was written: start between its neighbours
    let a = id, b = id; while (!keys[a]) a--; while (!keys[b] && b < 80) b++;
    const x = keys[a], y = keys[b] || keys[0], k = (id - a) / (b - a), m = clonePose(x);
    m.o = m.o.map((v, i) => v + (y.o[i] - v) * k); m.a = m.a.map((v, i) => v + (y.a[i] - v) * k);
    m.q = m.q.map((q, j) => { const r = near(y.q[j], q); return qnorm(q.map((v, i) => v + (r[i] - v) * k)); });
    keys[id] = m;
  }

  const posesOf = () => Array.from({ length: 81 }, (_, f) => poseAt(keys, f));
  const ids = [...new Set(KID)].filter(k => k !== 0);
  const batches = [[41], [54]];
  for (let c = 0; c < 4; c++) batches.push(ids.filter(k => k !== 41 && k !== 54 && KID.indexOf(k) % 4 === c));
  let sweep = 0;
  while ((Date.now() - t0) / 1000 < BUDGET || sweep === 0) {
    if (sweep % 4 === 0) dirs = await spearSolve(posesOf());
    const withPool = sweep % 5 === 1;
    const step = [.3, .18, .1, .05, .025][sweep % 5] * (sweep % 10 < 5 ? 1 : .7);
    for (const batch of batches) {
      const salt = Math.floor(t0 / 1000) % 100000 + sweep;
      const res = await Promise.all(batch.map(id => job({ type: 'key', salt, id_: id, cam, G, keys, dirs, step, pool: withPool ? (id === 41 || id === 54 ? Array.from({ length: 8 }, (_, i) => cands[id + i].slice(0, 3)).flat() : cands[id].slice(0, 8)).map(c => c[1]) : null })));
      batch.forEach((id, i) => keys[id] = res[i]);
    }
    sweep++;
    fs.writeFileSync(keyFile, JSON.stringify({ keys, dirs }));
    if (sweep % 5 === 0) log('sweep ' + sweep);
  }
  dirs = await spearSolve(posesOf());
  fs.writeFileSync(keyFile, JSON.stringify({ keys, dirs }));
  log('sweeps this run ' + sweep);

  // spear quaternions: parallel transport in the hand so the per-frame change is only the direction change
  const sol = posesOf();
  const hd = sol.map((p, f) => toHand(fk(p), dirs[f]));
  const dirOfQ = q => { const m = mat(q); return [-m[2], -m[5], -m[8]]; };
  sol[0].s = qnorm(idle.s);
  for (let f = 1; f <= 80; f++) sol[f].s = qnorm(qmul(fromTo(dirOfQ(sol[f - 1].s), hd[f]), sol[f - 1].s));
  // close the loop: spread the leftover roll about the shaft (invisible) over the whole clip
  const s80 = sol[80].s, rel = qmul([-s80[0], -s80[1], -s80[2], s80[3]], sol[0].s);
  let roll = 2 * Math.atan2(rel[2], rel[3]); roll = Math.atan2(Math.sin(roll), Math.cos(roll));
  for (let f = 1; f <= 80; f++) sol[f].s = qnorm(qmul(sol[f].s, [0, 0, Math.sin(roll * f / 160), Math.cos(roll * f / 160)]));
  sol[80] = clonePose(sol[0]);

  const stats = await Promise.all(sol.map((p, f) => job({ type: 'eval', f, cam, G, cands: [p] })));
  for (const w of workers) w.terminate();
  writeOutputs(sol, stats.map(s => s[0][1]), cam, G, raw);

  // acceptance numbers
  const out = sol.map((p, f) => outQ(p, dirs[f]).slice(0, 15).concat([p.s]));
  const names = [...JN, 'Spear'], deg = r => r / D2R;
  const d = (f, j) => deg(qdist(out[f - 1][j], out[f][j]));
  const a1 = [], a2 = [], a4 = []; let w1 = 0, w4 = 0;
  for (let f = 1; f <= 80; f++) for (let j = 0; j < 16; j++) {
    const g = d(f, j);
    if (SLOW(f)) { w1 = Math.max(w1, g); if (g > 30) a1.push(`${f}:${names[j]} ${g.toFixed(0)}`); }
    if (f >= 41 && f <= 49 && j >= 3 && j <= 5) { w4 = Math.max(w4, g); if (g > 25) a4.push(`${f}:${names[j]} ${g.toFixed(0)}`); }
    if (f < 80 && !(j === 15 && f >= 41 && f <= 49)) { const e = d(f + 1, j), c = deg(qdist(out[f - 1][j], out[f + 1][j])); if (g > 12 && e > 12 && c < .5 * Math.min(g, e)) a2.push(`${f}:${names[j]} ${g.toFixed(0)}`); }
  }
  const te = [];
  for (let f = 1; f <= 80; f++) if (tips[f] && f !== 43) te.push([tipError(camM, fk(sol[f]), spearDir(sol[f]), tips[f]), f]);
  te.sort((a, b) => a[0] - b[0]);
  const r = stats.slice(1).map((s, i) => [s[0][1].ratio, i + 1]).sort((a, b) => a[0] - b[0]);
  const rep = [
    `A1 slow-frame changes >30: ${a1.length} (worst ${w1.toFixed(1)}) ${a1.slice(0, 12).join(', ')}`,
    `A2 spikes >12: ${a2.length} ${a2.slice(0, 12).join(', ')}`,
    `A3 tip direction deg: median ${te[te.length >> 1][0].toFixed(1)} max ${te[te.length - 1][0].toFixed(1)} over25: ${te.filter(t => t[0] > 25).map(t => `${t[1]}:${t[0].toFixed(0)}`).join(' ')}`,
    `A4 right arm 41-49 max deg/frame ${w4.toFixed(1)} ${a4.join(', ')}`,
    `A5 match median ${r[40][0].toFixed(3)} min ${r[0][0].toFixed(3)} worst ${r.slice(0, 6).map(x => `${x[1]}:${x[0].toFixed(2)}`).join(' ')}`,
  ].join('\n');
  fs.appendFileSync(path.join(REF, 'fit-report.txt'), rep + '\n');
  console.log(rep);
  log('done');
}

function writeOutputs(sol, stats, cam, G, raw) {
  // flatten to the clip format with sign-continuous quaternions
  const rows = [], prevQ = [];
  for (let f = 0; f <= 80; f++) {
    const p = sol[f], row = [p.o[0], p.o[1], p.o[2]];
    for (let j = 0; j <= 15; j++) {
      if (HINGE[j]) p.a[j] = HINGE[j] * Math.max(0, p.a[j] * HINGE[j]);
      let q = j === 2 ? neckQ(p) : j < 15 ? jq(p, j) : p.s;
      const last = prevQ[j] || [0, 0, 0, 1];
      if (q[0] * last[0] + q[1] * last[1] + q[2] * last[2] + q[3] * last[3] < 0) q = q.map(v => -v);
      prevQ[j] = q; row.push(...q);
    }
    rows.push(row.map(v => { const r = Math.round(v * 1e4) / 1e4; return r === 0 ? 0 : r; }));
  }
  const ts = `// Generated by tools/fit-spear.mjs from the reference video. Do not edit by hand.
export const CLIP_FPS = 30;
export const CLIP_JOINTS = [${JN.map(n => `"${n}"`).join(',')}];  // R15 Motor6D names
/** Per frame 0..80: LowerTorso offset x,y,z in studs at default R15 size; then x,y,z,w quaternion per CLIP_JOINTS = Motor6D.Transform rotation (identity = R15 rest pose, arms straight down, C0/C1 without rotation); then x,y,z,w of the spear in the RightHand frame. */
export const CLIP_FRAMES: number[][] = [
${rows.map(r => `\t[${r.join(', ')}],`).join('\n')}
];
/** Spear frame: shaft points to the tip along -Z. Fraction of the total spear length from the butt to the grip point. */
export const CLIP_GRIP = ${G.grip.toFixed(3)};
`;
  fs.writeFileSync(path.join(ROOT, 'src/client/spearClip.ts'), ts);

  const body = stats.slice(1);
  const sorted = body.map(s => s.ratio).sort((a, b) => a - b);
  const bsorted = body.map(s => s.body).sort((a, b) => a - b);
  const tips = body.map(s => s.tipErr).filter(v => v !== null).sort((a, b) => a - b);
  let rep = `frames 1..80: match median ${sorted[40].toFixed(3)} min ${sorted[0].toFixed(3)} below0.65 ${sorted.filter(x => x < .65).length}\nbody-only (spear pixels excluded): median ${bsorted[40].toFixed(3)} min ${bsorted[0].toFixed(3)}\ntip-to-spear-pixel px: median ${(tips[tips.length >> 1] ?? 0).toFixed(1)} p90 ${(tips[(tips.length * .9) | 0] ?? 0).toFixed(1)} (n=${tips.length})\n`;
  rep += `camera ${JSON.stringify(cam)}\nspear ${JSON.stringify(G)}\n`;
  rep += `spear line: median distance of spear-coloured pixels to fitted shaft, px: ${stats.slice(1).map(s => s.line).filter(v => v !== null).sort((a, b) => a - b).filter((v, i, a) => i === a.length >> 1)}\n`;
  rep += 'frame match body linePx rElbow lElbow rKnee lKnee rWrist lWrist neck torsoYaw spearAz spearEl\n';
  for (let f = 0; f <= 80; f++) {
    const p = sol[f], s = stats[f], d = spearDir(p), F = fk(p), ut = F.R[1];
    const deg = r => Math.round(r / D2R);
    rep += `${f} ${s.ratio.toFixed(3)} ${s.body.toFixed(3)} ${s.line === null ? '-' : s.line.toFixed(0)} ${deg(p.a[4])} ${deg(p.a[7])} ${deg(p.a[10])} ${deg(p.a[13])} ${deg(qang(p.q[5]))} ${deg(qang(p.q[8]))} ${deg(qang(p.q[2]))} ${deg(Math.atan2(ut[2], ut[8]))} ${deg(Math.atan2(d[0], -d[2]))} ${deg(Math.asin(Math.max(-1, Math.min(1, d[1]))))}\n`;
  }
  fs.writeFileSync(path.join(REF, 'fit-report.txt'), rep);
  console.log(rep.split('\n').slice(0, 5).join('\n'));

  // compare sheets: reference on top, render below, 20 frames each (5 x 2 pairs)
  const COL = [[0, 0, 0], [255, 24, 0], [20, 30, 210], [225, 202, 0], [0, 190, 40], [25, 225, 245], [255, 130, 0], [190, 200, 210], [125, 90, 55], [45, 60, 90]];
  const camM = makeCam(cam);
  const cw = 420, ch = 380, x0 = 18, y0 = 120;
  for (let s = 0; s < 4; s++) {
    const tw = cw * 5 / 1.5, pw = cw, sheetW = pw * 5, sheetH = ch * 8;
    const img = Buffer.alloc(sheetW * sheetH * 3, 255);
    for (let n = 0; n < 20; n++) {
      const f = s * 20 + n + 1, col = n % 5, row = (n / 5 | 0) * 2;
      render(camM, sol[f], G);
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
        const sx = x + x0, sy = y + y0;
        const a = ((row * ch + y) * sheetW + col * pw + x) * 3, b = (((row + 1) * ch + y) * sheetW + col * pw + x) * 3, q = ((f - 1) * W * H + sy * W + sx) * 3;
        if (sx < W && sy < H) raw.copy(img, a, q, q + 3);
        const c = rbuf[((sy / ST) | 0) * CW + ((sx / ST) | 0)];
        const rgb = c ? COL[c] : [90, 90, 95];
        img[b] = rgb[0]; img[b + 1] = rgb[1]; img[b + 2] = rgb[2];
        if (x < 2 || y < 2) { img[a] = img[a + 1] = img[a + 2] = 0; }
      }
      // frame number marks: small white ticks (tens long, units short)
      const tens = f / 10 | 0, units = f % 10;
      for (let k = 0; k < tens + units; k++) { const big = k < tens; for (let y = 4; y < (big ? 24 : 14); y++) for (let x = 0; x < 4; x++) { const o = (((row + 1) * ch + y) * sheetW + col * pw + 8 + k * 8 + x) * 3; img[o] = img[o + 1] = img[o + 2] = 255; } }
    }
    execFileSync(FFMPEG, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${sheetW}x${sheetH}`, '-i', '-', '-q:v', '4', path.join(REF, `fit-compare-${s + 1}.jpg`)], { input: img });
  }
}

export { loadFrames, makeTarget, makeCam, render, rbuf, CW, CH, fk };
if (isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e); process.exit(1); });
