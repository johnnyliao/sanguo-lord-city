// Forward kinematics of the spear clips on the default R15.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { C0, C1 } from './rig.mjs';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const CLIP = path.join(ROOT, 'src/client/longdanClip.ts');
export function parse(text) {
  const i = text.indexOf('= [', text.search(/export const \w+_FRAMES/)) + 2, e = text.lastIndexOf(']') + 1;
  return { head: text.slice(0, i), rows: JSON.parse(text.slice(i, e).replace(/,(\s*\])/g, '$1')), tail: text.slice(e) };
}
export const J = ['Root','Waist','Neck','RightShoulder','RightElbow','RightWrist','LeftShoulder','LeftElbow','LeftWrist','RightHip','RightKnee','RightAnkle','LeftHip','LeftKnee','LeftAnkle'];
export { C0, C1 };
const PAR = { Waist:'Root', Neck:'Waist', RightShoulder:'Waist', RightElbow:'RightShoulder', RightWrist:'RightElbow', LeftShoulder:'Waist', LeftElbow:'LeftShoulder', LeftWrist:'LeftElbow', RightHip:'Root', RightKnee:'RightHip', RightAnkle:'RightKnee', LeftHip:'Root', LeftKnee:'LeftHip', LeftAnkle:'LeftKnee' };
export const qm = (a, b) => [a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1], a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0], a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3], a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
export const qi = (q) => [-q[0], -q[1], -q[2], q[3]];
export const add = (a, b) => a.map((v, i) => v + b[i]), sub = (a, b) => a.map((v, i) => v - b[i]), mul = (a, k) => a.map((v) => v * k);
export const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), len = (a) => Math.hypot(...a), unit = (a) => mul(a, 1 / (len(a) || 1));
export const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
export const rot = (q, v) => { const r = qm(qm(q, [...v, 0]), qi(q)); return r.slice(0, 3); };
export const aa = (ax, rad) => { const u = unit(ax), s = Math.sin(rad / 2); return [u[0]*s, u[1]*s, u[2]*s, Math.cos(rad / 2)]; };
export const get = (r, name) => { const j = name === 'Spear' ? 15 : J.indexOf(name); return unit(r.slice(3 + j * 4, 7 + j * 4)); };
export const set = (r, name, q) => { const j = name === 'Spear' ? 15 : J.indexOf(name); unit(q).forEach((v, k) => { r[3 + j * 4 + k] = v; }); };
export const LENGTH = 7.64, GRIP = Number(/CLIP_GRIP = ([\d.]+)/.exec(fs.readFileSync(path.join(ROOT, 'src/client/spearClip.ts'), 'utf8'))[1]);
/** Part frames in HumanoidRootPart space (ground = y -3 at rest). */
export function fk(r) {
  const out = {};
  for (const n of J) {
    const p = PAR[n] ? out[PAR[n]] : { p: [0, 0, 0], q: [0, 0, 0, 1] };
    let at = add(p.p, rot(p.q, C0[n]));
    if (n === 'Root') at = add(at, rot(p.q, r.slice(0, 3)));
    const q = unit(qm(p.q, get(r, n)));
    out[n] = { q, p: sub(at, rot(q, C1[n])), at };
  }
  const h = out.RightWrist, sq = qm(h.q, get(r, 'Spear')), dir = rot(sq, [0, 0, -1]);
  const grip = GRIP - (r[67] ?? 0);
  out.dir = dir; out.rh = h.p; out.lh = out.LeftWrist.p;
  out.tip = add(h.p, mul(dir, (1 - grip) * LENGTH)); out.butt = sub(h.p, mul(dir, grip * LENGTH));
  const rel = sub(out.lh, h.p); out.along = dot(rel, dir); out.gap = len(sub(rel, mul(dir, out.along)));
  return out;
}
