#!/usr/bin/env node
// [TEST ONLY test/spear-3way-compare] Converts a Roblox Studio Animation Editor KeyframeSequence back into
// src/client/flyingDragonV6Clip.ts format (V6 spear combo, 16.8 fps, 241 rows).
//
// Usage:
//   node tools/import-studio-kf-to-v6.mjs <path-to.rbxmx|.rbxm> [--seq FlyingDragonV6] [--out <path>] [--dry-run]
//
// Input may be a standalone KeyframeSequence saved from Studio (right-click > 另存到檔案 / Save to File, .rbxmx),
// or the whole V6SpearEditorRig model containing AnimSaves/<KeyframeSequence>. Binary .rbxm is converted with lune.
// Default sequence: --seq if given, else FlyingDragonV6, else the first KeyframeSequence found.
// Default output: src/client/flyingDragonV6Clip.ts (use --out to write elsewhere; --dry-run writes nothing).
//
// Pose conventions (see tools/export-v6-studio-rig.mjs):
//   LowerTorso pose = CFrame(offset) * Root rotation
//   other part poses = joint Transform rotation
//   SpearRef pose rotation = clip spear quaternion (SpearRef local -Z = tip, +Y = flat normal)
//   SpearRef pose position (RightHand frame) = Q * (0, 0, -gripShift * spearLength)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const input = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--seq' && args[i - 1] !== '--out');
if (!input) {
  console.error('usage: node tools/import-studio-kf-to-v6.mjs <path-to.rbxmx> [--seq name] [--out path] [--dry-run]');
  process.exit(2);
}
const dryRun = args.includes('--dry-run');
const seqName = opt('--seq');
const outPath = path.resolve(ROOT, opt('--out') ?? 'src/client/flyingDragonV6Clip.ts');

const CLIP_SUB = 3;
const LAST_FRAME = 80;
const JOINTS = ['Root', 'Waist', 'Neck', 'RightShoulder', 'RightElbow', 'RightWrist', 'LeftShoulder', 'LeftElbow', 'LeftWrist',
  'RightHip', 'RightKnee', 'RightAnkle', 'LeftHip', 'LeftKnee', 'LeftAnkle'];
const JOINT_PART = {
  Root: 'LowerTorso', Waist: 'UpperTorso', Neck: 'Head',
  RightShoulder: 'RightUpperArm', RightElbow: 'RightLowerArm', RightWrist: 'RightHand',
  LeftShoulder: 'LeftUpperArm', LeftElbow: 'LeftLowerArm', LeftWrist: 'LeftHand',
  RightHip: 'RightUpperLeg', RightKnee: 'RightLowerLeg', RightAnkle: 'RightFoot',
  LeftHip: 'LeftUpperLeg', LeftKnee: 'LeftLowerLeg', LeftAnkle: 'LeftFoot',
};
const modeText = fs.readFileSync(path.join(ROOT, 'src/shared/spearTestMode.ts'), 'utf8');
const FPS = 30 * Number(/V6_SPEED = ([\d.]+)/.exec(modeText)[1]);

// spear length, same measurement as spearPoseV6 / export-v6-studio-rig.mjs
const spearData = fs.readFileSync(path.join(ROOT, 'src/client/dragonSpearData.ts'), 'utf8');
let BUTT = -5.25 / 2, TIP = 5.25 / 2;
for (const m of spearData.matchAll(/size: new Vector3\(([^)]*)\), centre: new Vector3\(([^)]*)\)/g)) {
  const s = m[1].split(',').map(Number), c = m[2].split(',').map(Number);
  BUTT = Math.min(BUTT, c[1] - s[1] / 2);
  TIP = Math.max(TIP, c[1] + s[1] / 2);
}
const SPEAR_LENGTH = TIP - BUTT;

// ---------------- original clip (fallback for missing poses) ----------------
function readRows(file) {
  const text = fs.readFileSync(file, 'utf8');
  const start = text.indexOf('export const FLYING_DRAGON_V6_FRAMES');
  const open = text.indexOf('= [', start) + 2;
  let depth = 0, end = open;
  for (; end < text.length; end++) {
    if (text[end] === '[') depth++;
    else if (text[end] === ']') { depth--; if (depth === 0) break; }
  }
  return JSON.parse(text.slice(open, end + 1).replace(/,(\s*[\]])/g, '$1'));
}
const ORIGINAL = readRows(path.join(ROOT, 'src/client/flyingDragonV6Clip.ts'));

// ---------------- load model XML ----------------
function loadXml(file) {
  const buf = fs.readFileSync(file);
  if (buf.subarray(0, 8).toString('latin1') === '<roblox!') {
    const lune = process.env.LUNE ?? ['/workspace/lune-bin/lune', 'lune'].find((c) => { try { execFileSync(c, ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } });
    if (!lune) throw new Error('binary .rbxm needs lune to convert; save as .rbxmx instead');
    const tmp = path.join('/tmp', 'v6-import-' + process.pid + '.luau');
    fs.writeFileSync(tmp, 'local fs = require("@lune/fs")\nlocal roblox = require("@lune/roblox")\nprint(roblox.serializeModel(roblox.deserializeModel(fs.readFile(' + JSON.stringify(path.resolve(file)) + ')), true))\n');
    try { return execFileSync(lune, ['run', tmp], { encoding: 'utf8', maxBuffer: 1 << 28 }); }
    finally { fs.rmSync(tmp, { force: true }); }
  }
  return buf.toString('utf8');
}

// ---------------- tiny XML parser ----------------
function parseXml(xml) {
  const root = { tag: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*"[^"]*")*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(xml))) {
    if (m[2]) { stack.pop(); continue; }
    if (m[3]) {
      const attrs = {};
      for (const a of (m[4] ?? '').matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) attrs[a[1]] = a[2];
      const node = { tag: m[3], attrs, children: [], text: '' };
      stack[stack.length - 1].children.push(node);
      if (!m[5]) stack.push(node);
      continue;
    }
    if (m[1] !== undefined) stack[stack.length - 1].text += m[1];
    else if (m[6] !== undefined) stack[stack.length - 1].text += m[6];
  }
  return root;
}
const kids = (node, tag) => node.children.filter((c) => c.tag === tag);
const prop = (item, name) => kids(item, 'Properties')[0]?.children.find((p) => p.attrs.name === name);
const propText = (item, name) => prop(item, name)?.text.trim();
const items = (node) => node.children.filter((c) => c.tag === 'Item');
function allItems(node, cls, out = []) {
  for (const c of node.children.filter((c) => c.tag !== 'Properties')) {
    if (c.tag !== 'Item') { allItems(c, cls, out); continue; } if (c.attrs.class === cls) out.push(c); allItems(c, cls, out); }
  return out;
}
const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

function readCF(item) {
  const cf = prop(item, 'CFrame');
  if (!cf) return { pos: [0, 0, 0], m: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
  const v = (tag) => Number(cf.children.find((c) => c.tag === tag)?.text ?? 0);
  return { pos: [v('X'), v('Y'), v('Z')], m: [v('R00'), v('R01'), v('R02'), v('R10'), v('R11'), v('R12'), v('R20'), v('R21'), v('R22')] };
}

// ---------------- rotation math ----------------
function matToQuat(m) {
  const [r00, r01, r02, r10, r11, r12, r20, r21, r22] = m;
  const tr = r00 + r11 + r22;
  let q;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [(r21 - r12) / s, (r02 - r20) / s, (r10 - r01) / s, 0.25 * s];
  } else if (r00 > r11 && r00 > r22) {
    const s = Math.sqrt(1 + r00 - r11 - r22) * 2;
    q = [0.25 * s, (r01 + r10) / s, (r02 + r20) / s, (r21 - r12) / s];
  } else if (r11 > r22) {
    const s = Math.sqrt(1 + r11 - r00 - r22) * 2;
    q = [(r01 + r10) / s, 0.25 * s, (r12 + r21) / s, (r02 - r20) / s];
  } else {
    const s = Math.sqrt(1 + r22 - r00 - r11) * 2;
    q = [(r02 + r20) / s, (r12 + r21) / s, 0.25 * s, (r10 - r01) / s];
  }
  const l = Math.hypot(...q) || 1;
  return q.map((v) => v / l);
}
const dot4 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
function slerp(a, b, t) {
  let d = dot4(a, b);
  let bb = b;
  if (d < 0) { bb = b.map((v) => -v); d = -d; }
  if (d > 0.9995) { const q = a.map((v, i) => v + (bb[i] - v) * t); const l = Math.hypot(...q) || 1; return q.map((v) => v / l); }
  const th = Math.acos(Math.min(1, d)), s = Math.sin(th);
  const wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return a.map((v, i) => v * wa + bb[i] * wb);
}
function qangle(a, b) {
  const d = Math.min(1, Math.abs(dot4(a, b)));
  return 2 * Math.acos(d);
}
/** v rotated by inverse of q: R^T v */
function unrotate(m, v) {
  return [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
}
const finite = (arr) => arr.every((v) => Number.isFinite(v));

// ---------------- find sequence ----------------
const xml = loadXml(input);
const doc = parseXml(xml);
const seqs = allItems(doc, 'KeyframeSequence');
if (seqs.length === 0) throw new Error('no KeyframeSequence in ' + input);
let seq = seqName ? seqs.find((s) => unescape(propText(s, 'Name') ?? '') === seqName) : undefined;
if (seqName && !seq) throw new Error('KeyframeSequence "' + seqName + '" not found; have: ' + seqs.map((s) => propText(s, 'Name')).join(', '));
if (!seq) seq = seqs.find((s) => propText(s, 'Name') === 'FlyingDragonV6') ?? seqs[0];
console.log('sequence:', unescape(propText(seq, 'Name') ?? ''), '(available:', seqs.map((s) => unescape(propText(s, 'Name') ?? '')).join(', ') + ')');

const keyframes = items(seq).filter((k) => k.attrs.class === 'Keyframe').map((k) => {
  const poses = {};
  const walk = (node) => { for (const c of items(node)) { if (c.attrs.class === 'Pose') { const n = unescape(propText(c, 'Name') ?? ''); if (!(n in poses)) poses[n] = readCF(c); } walk(c); } };
  walk(k);
  return { time: Number(propText(k, 'Time') ?? 0), poses };
}).sort((a, b) => a.time - b.time);
if (keyframes.length < 2) throw new Error('need at least 2 keyframes');

// ---------------- per keyframe decode ----------------
const warnings = [];
let missingSpear = 0;
const decoded = keyframes.map((kf, ki) => {
  const frame = kf.time * FPS;
  const orig = ORIGINAL[Math.max(0, Math.min(ORIGINAL.length - 1, Math.round(frame * CLIP_SUB)))];
  const offset = kf.poses.LowerTorso ? kf.poses.LowerTorso.pos : orig.slice(0, 3);
  const joints = JOINTS.map((j, idx) => {
    const pose = kf.poses[JOINT_PART[j]];
    if (!pose) { warnings.push('keyframe ' + ki + ': missing pose ' + JOINT_PART[j] + ', kept original'); return orig.slice(3 + idx * 4, 7 + idx * 4); }
    return { m: pose.m };
  });
  let spear, shift;
  const sp = kf.poses.SpearRef;
  if (sp) {
    spear = { m: sp.m };
    const local = unrotate(sp.m, sp.pos);
    shift = -local[2] / SPEAR_LENGTH;
  } else {
    missingSpear++;
    spear = orig.slice(63, 67);
    shift = orig[67];
  }
  return { frame, offset, joints, spear, shift };
});
if (missingSpear) warnings.push(missingSpear + ' keyframe(s) without SpearRef pose: kept original spear rotation / gripShift');

// matrices -> quaternions with shortest-path continuity
const tracks = [];
for (let j = 0; j < JOINTS.length; j++) tracks.push(decoded.map((d) => d.joints[j]));
tracks.push(decoded.map((d) => d.spear));
for (const track of tracks) {
  let prev = null;
  track.forEach((entry, i) => {
    let q = Array.isArray(entry) ? entry : matToQuat(entry.m);
    if (prev && dot4(prev, q) < 0) q = q.map((v) => -v);
    if (!prev && q[3] < 0) q = q.map((v) => -v);
    track[i] = q;
    prev = q;
  });
}

// ---------------- resample to 241 rows ----------------
function sampleAt(frame) {
  let k = 0;
  while (k < decoded.length - 2 && decoded[k + 1].frame <= frame + 1e-6) k++;
  const a = decoded[k], b = decoded[Math.min(k + 1, decoded.length - 1)];
  const span = b.frame - a.frame;
  let t = span > 1e-9 ? (frame - a.frame) / span : 0;
  t = Math.max(0, Math.min(1, t));
  if (frame <= decoded[0].frame) return { a: decoded[0], b: decoded[0], t: 0, ka: 0 };
  if (frame >= decoded[decoded.length - 1].frame) { const last = decoded.length - 1; return { a: decoded[last], b: decoded[last], t: 0, ka: last }; }
  return { a, b, t, ka: k };
}
const rows = [];
for (let r = 0; r <= LAST_FRAME * CLIP_SUB; r++) {
  const frame = r / CLIP_SUB;
  const { a, b, t, ka } = sampleAt(frame);
  const kb = Math.min(ka + 1, decoded.length - 1);
  const row = [0, 1, 2].map((c) => a.offset[c] + (b.offset[c] - a.offset[c]) * t);
  for (let j = 0; j < JOINTS.length; j++) row.push(...slerp(tracks[j][ka], tracks[j][kb], t));
  row.push(...slerp(tracks[JOINTS.length][ka], tracks[JOINTS.length][kb], t));
  row.push(a.shift + (b.shift - a.shift) * t);
  if (!finite(row)) throw new Error('non-finite value at row ' + r);
  rows.push(row.map((v) => Math.round(v * 1e5) / 1e5));
}

// ---------------- compare with original ----------------
let maxAng = 0, maxOff = 0, maxShift = 0, maxSpearAng = 0;
rows.forEach((row, r) => {
  const o = ORIGINAL[r];
  maxOff = Math.max(maxOff, Math.hypot(row[0] - o[0], row[1] - o[1], row[2] - o[2]));
  for (let j = 0; j < JOINTS.length; j++) maxAng = Math.max(maxAng, qangle(row.slice(3 + j * 4, 7 + j * 4), o.slice(3 + j * 4, 7 + j * 4)));
  maxSpearAng = Math.max(maxSpearAng, qangle(row.slice(63, 67), o.slice(63, 67)));
  maxShift = Math.max(maxShift, Math.abs(row[67] - o[67]));
});

const fmt = (v) => String(v);
const header = fs.readFileSync(path.join(ROOT, 'src/client/flyingDragonV6Clip.ts'), 'utf8').split('export const FLYING_DRAGON_V6_FRAMES')[0];
let out = header + 'export const FLYING_DRAGON_V6_FRAMES: number[][] = [\n';
out += rows.map((row) => '\t[' + row.map(fmt).join(', ') + '],').join('\n') + '\n];\n';
const tail = fs.readFileSync(path.join(ROOT, 'src/client/flyingDragonV6Clip.ts'), 'utf8').split(/^];$/m).slice(1).join('];');
out += tail;

console.log('keyframes:', decoded.length, 'time', (decoded[0].frame / FPS).toFixed(4) + 's ..', (decoded[decoded.length - 1].frame / FPS).toFixed(4) + 's',
  '(frames', decoded[0].frame.toFixed(2), '..', decoded[decoded.length - 1].frame.toFixed(2) + ')');
console.log('rows written:', rows.length);
console.log('vs current flyingDragonV6Clip.ts: max joint angle error', (maxAng * 180 / Math.PI).toFixed(4), 'deg; max spear angle error',
  (maxSpearAng * 180 / Math.PI).toFixed(4), 'deg; max root offset error', maxOff.toFixed(5), 'studs; max gripShift error', maxShift.toFixed(5));
for (const w of [...new Set(warnings)].slice(0, 10)) console.log('warning:', w);
if (dryRun) console.log('dry run: nothing written');
else { fs.writeFileSync(outPath, out); console.log('wrote', outPath); }
