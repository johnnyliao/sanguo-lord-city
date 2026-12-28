#!/usr/bin/env node
// [TEST ONLY test/spear-3way-compare] Exports the V6 spear combo (src/client/flyingDragonV6Clip.ts, 0.56x = 16.8 fps)
// as a Roblox Studio Animation Editor rig: tools/V6SpearEditorRig.rbxmx
//   Model V6SpearEditorRig = default blocky R15 (Motor6D) + reference spear on RightHand (Motor6D "SpearJoint")
//   + AnimSaves/FlyingDragonV6 (sparse, editable) and AnimSaves/FlyingDragonV6_Full (every clip frame 0..80).
// Usage: node tools/export-v6-studio-rig.mjs [--out tools/V6SpearEditorRig.rbxmx]
//
// Mapping (see src/client/spearPoseV6.ts / weaponPose.ts):
//   Root.Transform      = CFrame(offset) * rotation(turns[0])          (translation first, then pelvis rotation)
//   other joints        = rotation(turns[j])                          (= Motor6D.Transform, identity = R15 rest pose)
//   spear quaternion Q  = spear in the RightHand frame, spear local -Z = tip, +Y = flat normal
//   SpearRef            = weapon-origin point of the game spear, turned so that its local -Z = tip and +Y = flat normal
//                         (the clip's spear frame), hence SpearRef rotation relative to RightHand = Q.
//   SpearJoint C0 = RightGripAttachment (0,0,0 on the default R15 hand), C1 = CFrame.new(0, 0, -(butt + CLIP_GRIP * length)),
//   so the SpearRef pose is  CFrame.new(Q * (0, 0, -gripShift * spearLength)) * Q: rotation = Q, and the translation
//                         (in the RightHand frame) is the grip slide along the shaft.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const outArg = args.indexOf('--out');
const OUT = path.resolve(ROOT, outArg >= 0 ? args[outArg + 1] : 'tools/V6SpearEditorRig.rbxmx');

// ---------------- clip data ----------------
function readArray(file, name) {
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const start = text.indexOf('export const ' + name);
  if (start < 0) throw new Error(name + ' not found in ' + file);
  const open = text.indexOf('= [', start) + 2;
  let depth = 0, end = open;
  for (; end < text.length; end++) {
    if (text[end] === '[') depth++;
    else if (text[end] === ']') { depth--; if (depth === 0) break; }
  }
  return JSON.parse(text.slice(open, end + 1).replace(/,(\s*[\]])/g, '$1'));
}
const ROWS = readArray('src/client/flyingDragonV6Clip.ts', 'FLYING_DRAGON_V6_FRAMES');
const clipText = fs.readFileSync(path.join(ROOT, 'src/client/spearClip.ts'), 'utf8');
const CLIP_SUB = Number(/CLIP_SUB = (\d+)/.exec(clipText)[1]);
const CLIP_GRIP = Number(/CLIP_GRIP = ([\d.]+)/.exec(clipText)[1]);
const modeText = fs.readFileSync(path.join(ROOT, 'src/shared/spearTestMode.ts'), 'utf8');
const V6_SPEED = Number(/V6_SPEED = ([\d.]+)/.exec(modeText)[1]);
const FPS = 30 * V6_SPEED;
const JOINTS = ['Root', 'Waist', 'Neck', 'RightShoulder', 'RightElbow', 'RightWrist', 'LeftShoulder', 'LeftElbow', 'LeftWrist',
  'RightHip', 'RightKnee', 'RightAnkle', 'LeftHip', 'LeftKnee', 'LeftAnkle'];
const SPEAR_AT = 3 + JOINTS.length * 4; // 63
const SHIFT_AT = SPEAR_AT + 4; // 67
const LAST_FRAME = (ROWS.length - 1) / CLIP_SUB;
if (ROWS.length !== 241 || ROWS.some((r) => r.length !== 68)) throw new Error('unexpected clip shape');

// ---------------- spear geometry (龍焰穿雲槍 spear_4, as spearPoseV6 measures it) ----------------
// spearPoseV6: butt/tip = extents of every weapon part along the shaft's Y; slideBy = grip.Y - (butt + CLIP_GRIP * length).
const spearData = fs.readFileSync(path.join(ROOT, 'src/client/dragonSpearData.ts'), 'utf8');
let BUTT = -5.25 / 2, TIP = 5.25 / 2; // invisible Shaft root, Size.Y 5.25 (armoryModels.ts)
for (const m of spearData.matchAll(/size: new Vector3\(([^)]*)\), centre: new Vector3\(([^)]*)\)/g)) {
  const s = m[1].split(',').map(Number), c = m[2].split(',').map(Number);
  BUTT = Math.min(BUTT, c[1] - s[1] / 2);
  TIP = Math.max(TIP, c[1] + s[1] / 2);
}
const SPEAR_LENGTH = TIP - BUTT;
const GRIP_LOCAL_Y = -1.05; // RightGrip on the Shaft root (armoryModels.ts gripY)
const SLIDE_BY = GRIP_LOCAL_Y - (BUTT + CLIP_GRIP * SPEAR_LENGTH);
const CLIP_GRIP_Y = GRIP_LOCAL_Y - SLIDE_BY; // = butt + CLIP_GRIP * length (clip grip point, weapon Y)
const SPEAR_C1_Z = -CLIP_GRIP_Y; // SpearJoint C1
const HAND_GRIP = [0, 0, 0]; // default blocky R15 RightHand.RightGripAttachment

// ---------------- default blocky R15 (tools/build-spear-clip.mjs) ----------------
const PARENT_PART = {
  Root: ['HumanoidRootPart', 'LowerTorso'], Waist: ['LowerTorso', 'UpperTorso'], Neck: ['UpperTorso', 'Head'],
  RightShoulder: ['UpperTorso', 'RightUpperArm'], RightElbow: ['RightUpperArm', 'RightLowerArm'], RightWrist: ['RightLowerArm', 'RightHand'],
  LeftShoulder: ['UpperTorso', 'LeftUpperArm'], LeftElbow: ['LeftUpperArm', 'LeftLowerArm'], LeftWrist: ['LeftLowerArm', 'LeftHand'],
  RightHip: ['LowerTorso', 'RightUpperLeg'], RightKnee: ['RightUpperLeg', 'RightLowerLeg'], RightAnkle: ['RightLowerLeg', 'RightFoot'],
  LeftHip: ['LowerTorso', 'LeftUpperLeg'], LeftKnee: ['LeftUpperLeg', 'LeftLowerLeg'], LeftAnkle: ['LeftLowerLeg', 'LeftFoot'],
};
const C0 = {
  Root: [0, -1, 0], Waist: [0, 0.2, 0], Neck: [0, 0.8, 0],
  RightShoulder: [1, 0.563, 0], RightElbow: [0, -0.334, 0], RightWrist: [0, -0.501, 0],
  LeftShoulder: [-1, 0.563, 0], LeftElbow: [0, -0.334, 0], LeftWrist: [0, -0.501, 0],
  RightHip: [0.5, -0.2, 0], RightKnee: [0, -0.401, 0], RightAnkle: [0, -0.547, 0],
  LeftHip: [-0.5, -0.2, 0], LeftKnee: [0, -0.401, 0], LeftAnkle: [0, -0.547, 0],
};
const C1 = {
  Root: [0, -0.2, 0], Waist: [0, -0.8, 0], Neck: [0, -0.5, 0],
  RightShoulder: [-0.5, 0.394, 0], RightElbow: [0, 0.259, 0], RightWrist: [0, 0.125, 0],
  LeftShoulder: [0.5, 0.394, 0], LeftElbow: [0, 0.259, 0], LeftWrist: [0, 0.125, 0],
  RightHip: [0, 0.421, 0], RightKnee: [0, 0.379, 0], RightAnkle: [0, 0.102, 0],
  LeftHip: [0, 0.421, 0], LeftKnee: [0, 0.379, 0], LeftAnkle: [0, 0.102, 0],
};
const SIZE = {
  HumanoidRootPart: [2, 2, 1], LowerTorso: [2, 0.4, 1], UpperTorso: [2, 1.6, 1], Head: [1.2, 1.2, 1.2],
  RightUpperArm: [1, 1.169, 1], RightLowerArm: [1, 1.052, 1], RightHand: [1, 0.3, 1],
  LeftUpperArm: [1, 1.169, 1], LeftLowerArm: [1, 1.052, 1], LeftHand: [1, 0.3, 1],
  RightUpperLeg: [1, 1.217, 1], RightLowerLeg: [1, 1.193, 1], RightFoot: [1, 0.3, 1],
  LeftUpperLeg: [1, 1.217, 1], LeftLowerLeg: [1, 1.193, 1], LeftFoot: [1, 0.3, 1],
};
const COLOR = {
  HumanoidRootPart: [120, 120, 120], LowerTorso: [40, 90, 170], UpperTorso: [60, 120, 210], Head: [245, 205, 60],
  RightUpperArm: [200, 50, 50], RightLowerArm: [225, 90, 80], RightHand: [250, 140, 120],
  LeftUpperArm: [50, 160, 70], LeftLowerArm: [90, 190, 100], LeftHand: [150, 220, 140],
  RightUpperLeg: [230, 130, 30], RightLowerLeg: [240, 165, 70], RightFoot: [250, 200, 120],
  LeftUpperLeg: [130, 70, 180], LeftLowerLeg: [160, 110, 205], LeftFoot: [195, 160, 230],
};
const PART_ORDER = ['HumanoidRootPart', 'LowerTorso', 'UpperTorso', 'Head', 'RightUpperArm', 'RightLowerArm', 'RightHand',
  'LeftUpperArm', 'LeftLowerArm', 'LeftHand', 'RightUpperLeg', 'RightLowerLeg', 'RightFoot', 'LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot'];

// Pose hierarchy: parent pose -> child poses (part driven by the joint named like... stored per pose)
const POSE_TREE = {
  HumanoidRootPart: ['LowerTorso'],
  LowerTorso: ['UpperTorso', 'RightUpperLeg', 'LeftUpperLeg'],
  UpperTorso: ['Head', 'RightUpperArm', 'LeftUpperArm'],
  RightUpperArm: ['RightLowerArm'], RightLowerArm: ['RightHand'], RightHand: ['SpearRef'],
  LeftUpperArm: ['LeftLowerArm'], LeftLowerArm: ['LeftHand'],
  RightUpperLeg: ['RightLowerLeg'], RightLowerLeg: ['RightFoot'],
  LeftUpperLeg: ['LeftLowerLeg'], LeftLowerLeg: ['LeftFoot'],
};

// ---------------- strokes (shared/spearTestMode.ts CLASSIC_SPEAR_STROKES frame numbers) ----------------
const STROKES = [
  { n: 1, start: 0, hit: 6.5, ready: 12 },
  { n: 2, start: 12, hit: 17.5, ready: 23 },
  { n: 3, start: 23, hit: 29.0, ready: 35 },
  { n: 4, start: 35, hit: 40.5, ready: 46 },
  { n: 5, start: 46, hit: 57.0, ready: 70 },
];
const MARKERS = [];
for (const s of STROKES) {
  MARKERS.push({ frame: s.start, name: 'S' + s.n + '_Start' });
  MARKERS.push({ frame: s.hit, name: 'S' + s.n + (s.n === 5 ? '_Slam' : '_Hit') });
}
MARKERS.push({ frame: LAST_FRAME, name: 'End' });

// ---------------- math ----------------
const qnorm = (q) => { const l = Math.hypot(...q) || 1; return q.map((v) => v / l); };
function qmul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
function slerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  let bb = b;
  if (d < 0) { bb = b.map((v) => -v); d = -d; }
  if (d > 0.9995) return qnorm(a.map((v, i) => v + (bb[i] - v) * t));
  const th = Math.acos(Math.min(1, d)), s = Math.sin(th);
  const wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return qnorm(a.map((v, i) => v * wa + bb[i] * wb));
}
function qmat(q) {
  const [x, y, z, w] = q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
}
/** Sample at clip frame f (may be fractional), same as spearPoseV6 sample(): lerp between rows f*CLIP_SUB. */
function sample(f) {
  const last = ROWS.length - 1;
  const x = Math.max(0, Math.min(last, f * CLIP_SUB));
  const i = Math.min(Math.floor(x), last - 1), t = x - i;
  const p = ROWS[i], q = ROWS[i + 1];
  const offset = [0, 1, 2].map((k) => p[k] + (q[k] - p[k]) * t);
  const joints = JOINTS.map((_, j) => slerp(qnorm(p.slice(3 + j * 4, 7 + j * 4)), qnorm(q.slice(3 + j * 4, 7 + j * 4)), t));
  const spear = slerp(qnorm(p.slice(SPEAR_AT, SPEAR_AT + 4)), qnorm(q.slice(SPEAR_AT, SPEAR_AT + 4)), t);
  const shift = p[SHIFT_AT] + (q[SHIFT_AT] - p[SHIFT_AT]) * t;
  return { offset, joints, spear, shift };
}

// ---------------- XML helpers ----------------
let refCounter = 0;
const ref = () => 'RBX' + String(refCounter++).padStart(8, '0');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmt = (v) => { if (!Number.isFinite(v)) throw new Error('non-finite number'); const r = Math.abs(v) < 1e-9 ? 0 : v; return String(Math.round(r * 1e7) / 1e7); };
const IND = (n) => '  '.repeat(n);
function cfXml(name, pos, m, ind) {
  const R = m ?? [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const keys = ['R00', 'R01', 'R02', 'R10', 'R11', 'R12', 'R20', 'R21', 'R22'];
  return IND(ind) + '<CoordinateFrame name="' + name + '">\n'
    + IND(ind + 1) + '<X>' + fmt(pos[0]) + '</X>\n' + IND(ind + 1) + '<Y>' + fmt(pos[1]) + '</Y>\n' + IND(ind + 1) + '<Z>' + fmt(pos[2]) + '</Z>\n'
    + keys.map((k, i) => IND(ind + 1) + '<' + k + '>' + fmt(R[i]) + '</' + k + '>').join('\n') + '\n'
    + IND(ind) + '</CoordinateFrame>\n';
}
const vec3Xml = (name, v, ind) => IND(ind) + '<Vector3 name="' + name + '">\n'
  + IND(ind + 1) + '<X>' + fmt(v[0]) + '</X>\n' + IND(ind + 1) + '<Y>' + fmt(v[1]) + '</Y>\n' + IND(ind + 1) + '<Z>' + fmt(v[2]) + '</Z>\n'
  + IND(ind) + '</Vector3>\n';
const strXml = (name, v, ind) => IND(ind) + '<string name="' + name + '">' + esc(v) + '</string>\n';
const boolXml = (name, v, ind) => IND(ind) + '<bool name="' + name + '">' + (v ? 'true' : 'false') + '</bool>\n';
const floatXml = (name, v, ind) => IND(ind) + '<float name="' + name + '">' + fmt(v) + '</float>\n';
const tokenXml = (name, v, ind) => IND(ind) + '<token name="' + name + '">' + v + '</token>\n';
const refXml = (name, v, ind) => IND(ind) + '<Ref name="' + name + '">' + v + '</Ref>\n';
const color = ([r, g, b]) => (r << 16) | (g << 8) | b;

// ---------------- rest pose placement ----------------
const partRef = {}, motorRef = {};
for (const p of PART_ORDER) partRef[p] = ref();
const spearRef = ref();
const modelRef = ref(), humRef = ref(), animatorRef = ref(), animSavesRef = ref();
const restPos = { HumanoidRootPart: [0, 0, 0] };
// part = parent * C0 * C1^-1 (identity Transform)
for (const j of JOINTS) {
  const [p0, p1] = PARENT_PART[j];
  restPos[p1] = restPos[p0].map((v, k) => v + C0[j][k] - C1[j][k]);
}
// Spear at rest: carry pose is not in the clip; place it as clip frame 0 so the rig opens holding the spear as V6 starts.
const rest = sample(0);
function spearRestCF() {
  const hand = restPos.RightHand;
  const m = qmat(rest.spear);
  const local = [HAND_GRIP[0], HAND_GRIP[1], HAND_GRIP[2] + CLIP_GRIP_Y - rest.shift * SPEAR_LENGTH];
  const pos = [0, 1, 2].map((r) => hand[r] + HAND_GRIP[r] * 0 + m[r * 3] * local[0] + m[r * 3 + 1] * local[1] + m[r * 3 + 2] * local[2]);
  return { pos, m };
}

let xml = '<roblox version="4">\n';
xml += IND(1) + '<Item class="Model" referent="' + modelRef + '">\n' + IND(2) + '<Properties>\n'
  + strXml('Name', 'V6SpearEditorRig', 3) + refXml('PrimaryPart', partRef.HumanoidRootPart, 3) + IND(2) + '</Properties>\n';

function motorXml(name, p0, p1, c0, c1, parentIndent, id) {
  let s = IND(parentIndent) + '<Item class="Motor6D" referent="' + id + '">\n' + IND(parentIndent + 1) + '<Properties>\n'
    + strXml('Name', name, parentIndent + 2)
    + cfXml('C0', c0, null, parentIndent + 2) + cfXml('C1', c1, null, parentIndent + 2)
    + refXml('Part0', p0, parentIndent + 2) + refXml('Part1', p1, parentIndent + 2)
    + IND(parentIndent + 1) + '</Properties>\n' + IND(parentIndent) + '</Item>\n';
  return s;
}

const spearCF = spearRestCF();
for (const p of PART_ORDER) {
  xml += IND(2) + '<Item class="Part" referent="' + partRef[p] + '">\n' + IND(3) + '<Properties>\n'
    + strXml('Name', p, 4)
    + cfXml('CFrame', restPos[p], null, 4)
    + vec3Xml('size', SIZE[p], 4)
    + IND(4) + '<Color3uint8 name="Color3uint8">' + color(COLOR[p]) + '</Color3uint8>\n'
    + boolXml('Anchored', p === 'HumanoidRootPart', 4)
    + boolXml('CanCollide', false, 4)
    + boolXml('CanTouch', false, 4)
    + boolXml('Massless', p !== 'HumanoidRootPart', 4)
    + (p === 'HumanoidRootPart' ? floatXml('Transparency', 1, 4) : '')
    + tokenXml('TopSurface', 0, 4) + tokenXml('BottomSurface', 0, 4)
    + IND(3) + '</Properties>\n';
  // joints whose Part1 is this part
  for (const j of JOINTS) {
    if (PARENT_PART[j][1] !== p) continue;
    motorRef[j] = ref();
    xml += motorXml(j, partRef[PARENT_PART[j][0]], partRef[p], C0[j], C1[j], 3, motorRef[j]);
  }
  if (p === 'RightHand') {
    xml += IND(3) + '<Item class="Attachment" referent="' + ref() + '">\n' + IND(4) + '<Properties>\n'
      + strXml('Name', 'RightGripAttachment', 5) + cfXml('CFrame', HAND_GRIP, null, 5)
      + IND(4) + '</Properties>\n' + IND(3) + '</Item>\n';
  }
  if (p === 'Head') {
    xml += IND(3) + '<Item class="Decal" referent="' + ref() + '">\n' + IND(4) + '<Properties>\n'
      + strXml('Name', 'face', 5) + tokenXml('Face', 5, 5)
      + IND(4) + '<Content name="Texture"><url>rbxasset://textures/face.png</url></Content>\n'
      + IND(4) + '</Properties>\n' + IND(3) + '</Item>\n';
  }
  xml += IND(2) + '</Item>\n';
}

// Reference spear: SpearRef origin = weapon origin of the game spear; local -Z = tip, +Y = flat normal.
const bladeLen = 1.6;
xml += IND(2) + '<Item class="Part" referent="' + spearRef + '">\n' + IND(3) + '<Properties>\n'
  + strXml('Name', 'SpearRef', 4)
  + cfXml('CFrame', spearCF.pos, spearCF.m, 4)
  + vec3Xml('size', [0.16, 0.16, SPEAR_LENGTH], 4)
  + IND(4) + '<Color3uint8 name="Color3uint8">' + color([60, 45, 40]) + '</Color3uint8>\n'
  + boolXml('Anchored', false, 4) + boolXml('CanCollide', false, 4) + boolXml('CanTouch', false, 4) + boolXml('Massless', true, 4)
  + tokenXml('TopSurface', 0, 4) + tokenXml('BottomSurface', 0, 4)
  + IND(3) + '</Properties>\n';
xml += IND(3) + '<Item class="SpecialMesh" referent="' + ref() + '">\n' + IND(4) + '<Properties>\n'
  + strXml('Name', 'ShaftMesh', 5) + tokenXml('MeshType', 6, 5) + vec3Xml('Offset', [0, 0, -(TIP + BUTT) / 2], 5)
  + IND(4) + '</Properties>\n' + IND(3) + '</Item>\n';
motorRef.SpearJoint = ref();
xml += motorXml('SpearJoint', partRef.RightHand, spearRef, HAND_GRIP, [0, 0, SPEAR_C1_Z], 3, motorRef.SpearJoint);
// blade: tip end (-Z)
const bladeRef = ref(), gripMarkRef = ref();
const bladePos = spearCF.pos.map((v, r) => v - spearCF.m[r * 3 + 2] * (TIP - bladeLen / 2));
xml += IND(3) + '<Item class="Part" referent="' + bladeRef + '">\n' + IND(4) + '<Properties>\n'
  + strXml('Name', 'SpearBlade', 5)
  + cfXml('CFrame', bladePos, spearCF.m, 5)
  + vec3Xml('size', [0.5, 0.12, bladeLen], 5)
  + IND(5) + '<Color3uint8 name="Color3uint8">' + color([255, 106, 20]) + '</Color3uint8>\n'
  + boolXml('Anchored', false, 5) + boolXml('CanCollide', false, 5) + boolXml('CanTouch', false, 5) + boolXml('Massless', true, 5)
  + tokenXml('TopSurface', 0, 5) + tokenXml('BottomSurface', 0, 5)
  + IND(4) + '</Properties>\n' + IND(3) + '</Item>\n';
// grip marker at the RightGrip (weapon Y -1.05 = local Z +1.05), so the carry hold point is visible
const gripPos = spearCF.pos.map((v, r) => v - spearCF.m[r * 3 + 2] * GRIP_LOCAL_Y);
xml += IND(3) + '<Item class="Part" referent="' + gripMarkRef + '">\n' + IND(4) + '<Properties>\n'
  + strXml('Name', 'SpearGripMark', 5)
  + cfXml('CFrame', gripPos, spearCF.m, 5)
  + vec3Xml('size', [0.26, 0.26, 0.3], 5)
  + IND(5) + '<Color3uint8 name="Color3uint8">' + color([242, 182, 50]) + '</Color3uint8>\n'
  + boolXml('Anchored', false, 5) + boolXml('CanCollide', false, 5) + boolXml('CanTouch', false, 5) + boolXml('Massless', true, 5)
  + tokenXml('TopSurface', 0, 5) + tokenXml('BottomSurface', 0, 5)
  + IND(4) + '</Properties>\n' + IND(3) + '</Item>\n';

for (const [nm, other] of [['BladeWeld', bladeRef], ['GripMarkWeld', gripMarkRef]]) {
  xml += IND(3) + '<Item class="WeldConstraint" referent="' + ref() + '">\n' + IND(4) + '<Properties>\n'
    + strXml('Name', nm, 5) + refXml('Part0Internal', spearRef, 5) + refXml('Part1Internal', other, 5)
    + IND(4) + '</Properties>\n' + IND(3) + '</Item>\n';
}
xml += IND(2) + '</Item>\n';

// Humanoid
xml += IND(2) + '<Item class="Humanoid" referent="' + humRef + '">\n' + IND(3) + '<Properties>\n'
  + strXml('Name', 'Humanoid', 4) + tokenXml('RigType', 1, 4) + floatXml('HipHeight', 2, 4)
  + IND(3) + '</Properties>\n'
  + IND(3) + '<Item class="Animator" referent="' + animatorRef + '">\n' + IND(4) + '<Properties>\n' + strXml('Name', 'Animator', 5)
  + IND(4) + '</Properties>\n' + IND(3) + '</Item>\n'
  + IND(2) + '</Item>\n';

// ---------------- keyframes ----------------
function poseXml(partName, poses, ind) {
  const pose = poses[partName];
  let s = IND(ind) + '<Item class="Pose" referent="' + ref() + '">\n' + IND(ind + 1) + '<Properties>\n'
    + strXml('Name', partName, ind + 2)
    + cfXml('CFrame', pose.pos, pose.m, ind + 2)
    + floatXml('Weight', 1, ind + 2)
    + tokenXml('EasingStyle', 0, ind + 2)
    + tokenXml('EasingDirection', 1, ind + 2)
    + IND(ind + 1) + '</Properties>\n';
  for (const child of POSE_TREE[partName] ?? []) s += poseXml(child, poses, ind + 1);
  s += IND(ind) + '</Item>\n';
  return s;
}
function posesAt(f) {
  const s = sample(f);
  const poses = { HumanoidRootPart: { pos: [0, 0, 0], m: null } };
  JOINTS.forEach((j, idx) => {
    const part = PARENT_PART[j][1];
    poses[part] = { pos: j === 'Root' ? s.offset : [0, 0, 0], m: qmat(s.joints[idx]) };
  });
  // Pose translation is in the RightHand frame (Motor6D: Part1 = Part0 * C0 * Transform * C1^-1),
  // so the slide along the shaft is Q * (0, 0, -gripShift * length).
  const sm = qmat(s.spear);
  const lz = -s.shift * SPEAR_LENGTH;
  poses.SpearRef = { pos: [sm[2] * lz, sm[5] * lz, sm[8] * lz], m: sm };
  return poses;
}
function sequenceXml(name, frames) {
  let s = IND(3) + '<Item class="KeyframeSequence" referent="' + ref() + '">\n' + IND(4) + '<Properties>\n'
    + strXml('Name', name, 5) + boolXml('Loop', false, 5) + tokenXml('Priority', 2, 5)
    + IND(4) + '</Properties>\n';
  for (const f of frames) {
    s += IND(4) + '<Item class="Keyframe" referent="' + ref() + '">\n' + IND(5) + '<Properties>\n'
      + strXml('Name', 'F' + String(f).replace('.', '_'), 6) + floatXml('Time', f / FPS, 6)
      + IND(5) + '</Properties>\n';
    s += poseXml('HumanoidRootPart', posesAt(f), 5);
    for (const mk of MARKERS) {
      if (Math.abs(mk.frame - f) < 1e-9) {
        s += IND(5) + '<Item class="KeyframeMarker" referent="' + ref() + '">\n' + IND(6) + '<Properties>\n'
          + strXml('Name', mk.name, 7) + IND(6) + '</Properties>\n' + IND(5) + '</Item>\n';
      }
    }
    s += IND(4) + '</Item>\n';
  }
  s += IND(3) + '</Item>\n';
  return s;
}
const fullSet = new Set();
for (let f = 0; f <= LAST_FRAME; f++) fullSet.add(f);
for (const mk of MARKERS) fullSet.add(mk.frame); // half-frame hits 6.5 / 17.5 / 40.5 carry their markers
const fullFrames = [...fullSet].sort((a, b) => a - b);
const sparse = new Set();
for (let f = 0; f <= LAST_FRAME; f += 4) sparse.add(f);
sparse.add(LAST_FRAME);
for (const mk of MARKERS) sparse.add(mk.frame);
const sparseFrames = [...sparse].sort((a, b) => a - b);

xml += IND(2) + '<Item class="Model" referent="' + animSavesRef + '">\n' + IND(3) + '<Properties>\n' + strXml('Name', 'AnimSaves', 4)
  + IND(3) + '</Properties>\n';
xml += sequenceXml('FlyingDragonV6', sparseFrames);
xml += sequenceXml('FlyingDragonV6_Full', fullFrames);
xml += IND(2) + '</Item>\n';
xml += IND(1) + '</Item>\n</roblox>\n';

fs.writeFileSync(OUT, xml);
const t = (f) => (f / FPS).toFixed(4);
console.log('wrote', path.relative(ROOT, OUT));
console.log('V6 fps', FPS, 'rows', ROWS.length, 'CLIP_SUB', CLIP_SUB, 'CLIP_GRIP', CLIP_GRIP);
console.log('spear butt', BUTT.toFixed(4), 'tip', TIP.toFixed(4), 'length', SPEAR_LENGTH.toFixed(4), 'slideBy', SLIDE_BY.toFixed(4), 'clip grip Y', CLIP_GRIP_Y.toFixed(4), 'SpearJoint C1 z', SPEAR_C1_Z.toFixed(4));
console.log('sparse keyframes', sparseFrames.length, sparseFrames.join(','));
console.log('full keyframes', fullFrames.length);
for (const s of STROKES) console.log('S' + s.n, 'start', s.start, t(s.start) + 's', 'hit', s.hit, t(s.hit) + 's', 'end', s.n === 5 ? LAST_FRAME : s.ready, t(s.n === 5 ? LAST_FRAME : s.ready) + 's');
