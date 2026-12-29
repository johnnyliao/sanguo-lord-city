#!/usr/bin/env node
// 龍膽五式: writes src/client/longdanClip.ts from the key poses below.
//   1 step-in thrust | 2 pull back, two quick thrusts | 3 full turn into a sweep | 4 rising flick | 5 leap with a full turn, smash
// 30 fps frames, 3 rows per frame. Row = offset(3), 15 joint quaternions, spear quaternion, grip shift (same as spearClip.ts).
//   node tools/spear-tune/longdan.mjs [--stab | --charge 1 | --charge 2] [--out file]     --charge: the held attack, released early (1) or full (2)
//       --stab: the other stroke 5, jump and stab straight down (not in the game), written to longdanStabClip.ts
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, J, C0, C1, fk, set, qm, qi, aa, rot, add, sub, mul, dot, len, unit, cross, LENGTH, GRIP } from './fk.mjs';
export const STROKES = [
  { n: 1, start: 0, hits: [7], ready: 20 }, { n: 2, start: 20, hits: [27, 33], ready: 41 }, { n: 3, start: 41, hits: [51], ready: 61 },
  { n: 4, start: 61, hits: [69], ready: 79 }, { n: 5, start: 79, hits: [94], ready: 104 }];
const CHARGE = process.argv.includes('--charge') ? Number(process.argv[process.argv.indexOf('--charge') + 1]) : 0;
/** The held attack: drops low and draws the spear back by frame 10, holds to 30, then the thrusts (hits), and for the full one a turning sweep. */
export const CHARGE_HITS = { 1: [33, 38, 43], 2: [33, 37, 41, 45, 49, 53, 57, 70] };
export const LAST = CHARGE === 1 ? 58 : CHARGE === 2 ? 96 : 112;
const R = Math.PI / 180;
// Angles in degrees: yaw + right, pitch + forward / down for the body, elevation + up for the shaft. Positions in studs: [right, up, ahead].
// pelvis: [frame, right, up, ahead, yaw, pitch]
const PELVIS = [
  [0, 0, -0.45, 0, 54, 0], [3, 0, -0.6, -0.3, 62, 0], [7, 0, -1.0, 1.6, 42, 6], [10, 0, -1.03, 1.68, 41, 6], [14, 0, -1.03, 1.68, 41, 6], [20, 0, -0.55, 0.6, 46, 2],
  [23.5, 0, -0.62, -0.02, 60, 0], [26.7, 0, -0.75, 0.95, 43, 5], [27.7, 0, -0.75, 0.97, 43, 5], [30.2, 0, -0.8, 0.32, 55, 0], [33.2, 0, -1.05, 1.75, 41, 8], [37, 0, -1.07, 1.8, 41, 8], [41, 0, -0.7, 0.6, 54, 2],
  [44, 0, -0.88, 0.12, 66, 0], [46, 0, -0.62, 0.25, 6, 2], [48, 0, -0.45, 0.4, -136, 2], [51, 0, -0.9, 0.78, -318, 6], [54, 0, -1.08, 0.8, -377, 8], [57.5, 0, -1.08, 0.78, -378, 8], [61, 0, -1.1, 0.6, -362, 12], [64.7, 0, -1.3, 0.4, -342, 18], [67, 0, -0.95, 0.62, -336, 10], [69, 0, -0.35, 0.95, -330, 0], [72.6, 0, -0.02, 1.1, -324, -10], [75.5, 0, -0.12, 0.95, -324, -8], [79, 0, -0.7, 0.5, -322, 4],
  [83, 0, -1.1, 0.2, -322, 14], [85.7, 0, 0.12, 0.32, -322, 0], [89, 0, 3.7, 0.7, -326, -8], [90.8, 0, 3.8, 0.85, -329, -8], [92.4, 0, 2.1, 1.05, -336, 6], [94, 0, -0.95, 1.2, -340, 19], [95.6, 0, -1.28, 1.22, -340, 23], [97.6, 0, -1.12, 1.2, -340, 20], [100.5, 0, -1.15, 1.18, -340, 20], [105, 0, -0.72, 0.65, -328, 8], [112, 0, -0.45, 0, -306, 0]];
// chest: [frame, yaw, pitch, roll]
const CHEST = [
  [0, 78, 2, 0], [3, 84, -2, 0], [7, 75, 8, 0], [10, 75, 9, 0], [14, 75, 9, 0], [20, 76, 4, 0], [23.5, 85, -3, 0], [26.7, 75, 7, 0], [27.7, 75, 7, 0], [30.2, 83, -2, 0], [33.2, 75, 11, 0], [37, 75, 12, 0], [41, 91, 2, 0],
  [44, 105, -1, 0], [46, 66, 2, 0], [48, -76, 4, 0], [51, -273, 8, 0], [54, -350, 10, 0], [57.5, -354, 10, 0], [61, -330, 17, 0], [64.7, -293, 25, 0], [67, -288, 16, 0], [69, -286, 1, 0], [72.6, -284, -20, 0], [75.5, -284, -17, 0], [79, -284, 3, 0],
  [83, -284, 14, 0], [86, -286, -4, -6], [89, -287, -12, -16], [90.6, -288, -12, -16], [92.4, -292, 5, 0], [94, -294, 27, 0], [95.6, -294, 32, 0], [97.6, -294, 28, 0], [100.5, -294, 28, 0], [105, -287, 13, 0], [112, -282, 2, 0]];
// shaft: [frame, azimuth, elevation, roll of the blade, grip shift]
const SHAFT = [
  [0, 2, 12, 0, 0.111], [3, 2, 13, 0, 0.111], [7, 0, 11, 0, 0.115], [14, 0, 11, 0, 0.115], [20, 2, 12, 0, 0.111], [23.5, 3, 13, 0, 0.111], [26.7, 1, 12, 0, 0.115], [27.7, 1, 12, 0, 0.115], [30.2, 2, 13, 0, 0.111], [33.2, 0, 9, 0, 0.115], [37, 0, 9, 0, 0.115], [41, 15, 9, 0, 0.115],
  [44, 29, 8, 0, 0.115], [46, 0, 9, 0, 0.115], [48, -138, 9, 0, 0.115], [51, -354, 8, 0, 0.115], [54, -430, 5, 0, 0.115], [57.5, -433, 2, 12, 0.115], [61, -407, -14, 45, 0.115], [64.7, -367, -16, 90, 0.111], [69, -360, 15, 90, 0.111], [72.6, -356, 70, 90, 0.111], [75.5, -354, 73, 80, 0.111], [79, -352, 62, 60, 0.111],
  [83, -352, 52, 20, 0.105], [86, -356, 46, 0, 0.09], [89, -360, 27, 0, 0.05], [90.6, -360, 22, 0, 0.03], [92.4, -360, -24, 0, -0.05], [94, -360, -54, 0, -0.08], [100.5, -360, -53, 0, -0.08], [103.2, -360, -26, 0, 0.01], [107, -359, 6, 0, 0.105], [112, -358, 12, 0, 0.111]];
// right fist from the middle of the shoulders, axes of the chest's yaw: [frame, right, up, ahead]
const FIST = [
  [0, 1.1, -0.5, 0.9], [3, 1.15, -0.45, 0.88], [7, -0.05, -0.4, 1.03], [10, -0.08, -0.4, 1.03], [14, -0.08, -0.4, 1.03], [20, 1.0, -0.5, 0.9], [23.5, 1.22, -0.45, 0.88], [26.7, 0.0, -0.35, 0.98], [27.7, 0.0, -0.35, 0.98], [30.2, 1.2, -0.42, 0.88], [33.2, -0.1, -0.4, 1.03], [37, -0.1, -0.4, 1.03], [41, 0.6, -0.5, 0.98],
  [44, 0.75, -0.5, 0.95], [46, 0.45, -0.48, 1.0], [48, 0.25, -0.45, 1.05], [51, 0.0, -0.4, 1.13], [54, 0.35, -0.55, 1.08], [61, 0.6, -0.6, 0.98],
  [65, 0.95, -0.6, 0.93], [69, 0.8, -0.5, 0.98], [73, 0.7, -0.35, 1.03], [79, 0.7, -0.35, 1.03],
  [83, 0.9, -0.35, 0.98], [86, 0.95, 0.35, 0.9], [88.4, 0.98, 1.3, 0.5], [90, 1.0, 1.52, 0.2], [90.6, 1.0, 1.52, 0.2], [92.4, 0.98, 0.95, 0.95], [94, 0.85, 0.5, 1.13], [95.6, 0.85, 0.76, 1.13], [97.6, 0.85, 0.62, 1.13], [100.5, 0.85, 0.62, 1.13], [105, 0.98, -0.5, 0.98], [112, 1.1, -0.5, 0.9]];
// wished distance of the left fist ahead of the right one on the shaft
const SPAN = [[0, 2.05], [3, 2.1], [7, 1.75], [14, 1.75], [20, 1.95], [23, 2.05], [27, 1.75], [30, 1.95], [33, 1.7], [36, 1.7], [41, 1.75], [48, 1.6], [61, 1.7], [73, 1.6], [83, 1.5], [90, 1.3], [93, 1.3], [98, 1.3], [104, 1.7], [112, 2.05]];
// feet: [frame, right, height, ahead, yaw, heel lift]
const LEFT = [
  [0, -0.45, 0, 0.9, 20, 0], [2.5, -0.45, 0.1, 1.0, 18, -5], [4.5, -0.42, 0.5, 2.2, 8, -16], [6.5, -0.4, 0, 3.3, 5, 0], [15, -0.4, 0, 3.3, 5, 0], [18, -0.42, 0.22, 2.3, 10, 0], [21, -0.44, 0, 1.55, 14, 0],
  [24.5, -0.44, 0.15, 1.65, 12, -6], [26.5, -0.42, 0, 2.1, 8, 0], [29.7, -0.42, 0, 2.1, 8, 0], [31.4, -0.42, 0.28, 2.7, 8, -12], [32.9, -0.42, 0, 3.3, 5, 0], [37.3, -0.42, 0, 3.3, 5, 0], [39.6, -0.4, 0.2, 2.2, 4, 0], [41.5, -0.35, 0, 1.3, 0, 0],
  [44.5, -0.32, 0, 1.15, 0, 8], [48.2, -0.1, 0.05, 0.55, -190, 22], [49.6, -0.35, 0.08, 0.0, -285, 18], [52, -0.6, 0, -0.68, -325, 24], [61, -0.6, 0, -0.68, -330, 26], [64.3, -0.6, 0, -0.5, -335, 24], [66.6, -0.55, 0.32, 0.75, -345, -4], [68.6, -0.5, 0, 1.75, -352, 0], [72.6, -0.5, 0, 1.75, -352, 12], [75.5, -0.5, 0, 1.75, -352, 6], [78.4, -0.5, 0.14, 1.45, -350, 0], [80.5, -0.5, 0, 1.2, -350, 0], [84, -0.5, 0, 1.2, -350, 0], [86, -0.5, 0.6, 1.05, -350, 34], [89, -0.55, 4.6, 1.35, -350, 14], [90.8, -0.55, 4.75, 1.55, -350, 8], [92.4, -0.55, 2.6, 2.0, -350, 0], [94, -0.5, 0, 2.35, -350, 0], [101, -0.5, 0, 2.35, -350, 0], [104, -0.48, 0.25, 1.65, -346, -4], [107, -0.45, 0, 0.9, -340, 0], [112, -0.45, 0, 0.9, -340, 0]];
const RIGHT = [
  [0, 0.5, 0, -0.75, 58, 0], [4, 0.5, 0, -0.75, 55, 10], [7, 0.45, 0, -0.5, 44, 30], [16, 0.45, 0, -0.5, 44, 30], [21, 0.45, 0, -0.55, 46, 8], [27, 0.45, 0, -0.55, 38, 20], [30, 0.45, 0, -0.55, 42, 12], [33.2, 0.45, 0, -0.35, 44, 30], [37.3, 0.45, 0, -0.35, 44, 30],
  [41.5, 0.48, 0, -0.55, 48, 14], [44, 0.5, 0, -0.55, 52, 8], [45.4, 0.95, 0.35, 0.3, -20, 12], [46.9, 0.35, 0.5, 1.5, -130, 8], [48.4, -0.6, 0.4, 1.0, -220, 6], [49.7, 0.15, 0.32, 1.45, -295, 0], [51.6, 0.55, 0, 1.95, -345, 0], [61, 0.55, 0, 1.95, -345, 0], [63, 0.55, 0.14, 1.4, -338, 0], [65, 0.55, 0, 0.75, -330, 4], [69, 0.55, 0, 0.62, -326, 26], [72.6, 0.55, 0, 0.55, -324, 38], [75, 0.55, 0.06, 0.35, -320, 30], [78, 0.55, 0, -0.45, -312, 10], [84, 0.55, 0, -0.45, -312, 14], [86, 0.55, 0.6, -0.5, -312, 46], [89, 0.5, 4.25, -0.7, -315, 66], [90.8, 0.5, 4.4, -0.7, -316, 66], [92.4, 0.5, 2.35, -0.45, -318, 52], [94, 0.5, 0, -0.25, -318, 38], [100.5, 0.5, 0, -0.25, -318, 38], [105, 0.5, 0, -0.45, -312, 20], [112, 0.5, 0, -0.75, -302, 0]];

// Stroke 5 of the game: sinks low out of the flick, leaps with a full turn to the left and smashes the head down in front.
// LEAN tips body and spear forward together, so that the turn draws a slanted circle: high behind, low in front.
const SPIN = !process.argv.includes('--stab');
const after = (keys, frame, more) => [...keys.filter((k) => k[0] < frame), ...more];
/** Same keys one full turn further on; `c` is the column of the yaw. */
const turned = (keys, from, c) => keys.filter((k) => k[0] >= from).map((k) => k.map((v, i) => (i === c ? v - 360 : v)));
function spinSet() {
  const pelvis = after(PELVIS, 78, [[79.5, 0, -0.95, 0.5, -318, 8], [82.3, 0, -1.3, 0.3, -304, 18], [84.3, 0, -0.45, 0.4, -322, 4], [86.5, 0, 1.6, 0.6, -430, 0], [88.6, 0, 2.3, 0.8, -536, 0],
    [90.6, 0, 1.7, 1.0, -628, 0], [92.5, 0, 0.2, 1.15, -690, 4], [94, 0, -1.0, 1.25, -706, 12], [95.6, 0, -1.3, 1.28, -708, 14], [97.6, 0, -1.15, 1.25, -706, 12], [100.5, 0, -1.15, 1.2, -704, 12], [105, 0, -0.72, 0.65, -688, 8], [112, 0, -0.45, 0, -666, 0]]);
  const feet = (side, up, land) => { // carried round with the hips while in the air: [right, ahead] of the pelvis at take-off and landing
    const [r0, a0, w0] = up, [r1, a1, w1] = land, keys = [];
    const local = (r, a, yaw) => [r * Math.cos(yaw * R) - a * Math.sin(yaw * R), r * Math.sin(yaw * R) + a * Math.cos(yaw * R)];
    const p0 = curve(pelvis, 84.3), p1 = curve(pelvis, 94), from = local(r0, a0 - p0[2], p0[3]), to = local(r1, a1 - p1[2], p1[3]);
    for (let f = 85; f <= 93; f += 0.5) {
      const p = curve(pelvis, f), t = (f - 84.3) / 9.7, tuck = Math.sin(Math.PI * t), e = t * t * (3 - 2 * t), x = (from[0] + (to[0] - from[0]) * e) * (1 - 0.35 * tuck), z = (from[1] + (to[1] - from[1]) * e) * (1 - 0.35 * tuck);
      const y = p[3] * R, high = Math.max(0, p[1] + 0.55) + 0.55 * tuck;
      keys.push([f, p[0] + x * Math.cos(y) + z * Math.sin(y), high, p[2] - x * Math.sin(y) + z * Math.cos(y), p[3] + (w0 - p0[3]) * (1 - e) + (w1 - p1[3]) * e, (side === 'Right' ? 50 : 20) * tuck]);
    }
    return keys;
  };
  return {
    PELVIS: pelvis,
    CHEST: after(CHEST, 78, [[79.5, -280, 4, 0], [82.3, -260, 18, 0], [84.3, -286, 6, 0], [86.5, -392, -4, 0], [88.6, -486, -6, 0], [90.6, -574, -4, 0], [92.5, -640, 6, 0], [94, -656, 17, 0], [95.6, -658, 20, 0], [97.6, -656, 17, 0], [100.5, -655, 17, 0], ...turned(CHEST, 105, 1)]),
    SHAFT: after(SHAFT, 78, [[79.5, -350, 62, 60, 0.111], [82.3, -330, 42, 40, 0.111], [84.3, -350, 34, 20, 0.111], [86.5, -458, 16, 0, 0.1], [88.6, -556, 12, 0, 0.08], [90.6, -640, 16, 0, 0.06], [92.5, -704, 14, 0, 0.05], [94, -722, -13, 0, 0.04], [95.6, -723, -12, 0, 0.04], [100.5, -722, -12, 0, 0.04], [103.2, -721, -8, 0, 0.06], ...turned(SHAFT, 107, 1)]),
    FIST: after(FIST, 78, [[79.5, 0.75, -0.35, 1.03], [82.3, 0.95, -0.45, 0.95], [84.3, 0.85, -0.3, 1.0], [88.6, 0.7, -0.1, 1.05], [92.5, 0.65, 0.1, 1.05], [94, 0.5, -0.45, 1.15], [95.6, 0.5, -0.35, 1.15], [100.5, 0.5, -0.45, 1.15], [105, 0.98, -0.5, 0.98], [112, 1.1, -0.5, 0.9]]),
    SPAN: after(SPAN, 78, [[83, 1.6], [94, 1.6], [100, 1.6], [104, 1.7], [112, 2.05]]),
    LEAN: [[0, 0], [83, 0], [86.5, 24], [88.6, 34], [91, 34], [94, 18], [100.5, 18], [105, 0], [112, 0]],
    LEFT: [...after(LEFT, 79, [[80, -0.5, 0, 1.3, -350, 0], [84.3, -0.5, 0, 1.3, -350, 6]]), ...feet('Left', [-0.5, 1.3, -350], [-0.5, 2.5, -710]), [94, -0.5, 0, 2.5, -710, 0], [101, -0.5, 0, 2.5, -710, 0], ...turned(LEFT, 104, 4)],
    RIGHT: [...after(RIGHT, 79, [[79.3, 0.56, 0.08, -0.62, -312, 12], [81, 0.58, 0, -1.0, -312, 30], [84.3, 0.58, 0, -1.0, -316, 40]]), ...feet('Right', [0.58, -1.0, -316], [0.5, -0.45, -678]), [94, 0.5, 0, -0.45, -678, 38], [100.5, 0.5, 0, -0.45, -678, 38], ...turned(RIGHT, 105, 4)],
  };
}
const CHARGE_TURN = 19; // the sweep is stroke 3, this many frames later
function chargeSet(full) {
  // [azimuth, elevation, depth of the thrust]
  const fan = full ? [[-18, 8, 1], [15, 3, 1], [-3, 21, 0.95], [20, 12, 1], [-21, 0, 1], [9, -3, 1.05], [0, 9, 1.3]] : [[-12, 9, 1], [12, 3, 1], [0, 9, 1.3]];
  const hits = CHARGE_HITS[full ? 2 : 1].slice(0, fan.length), out = { PELVIS: [], CHEST: [], SHAFT: [], FIST: [], SPAN: [] };
  const key = (f, p, c, s, h, n) => { out.PELVIS.push([f, ...p]); out.CHEST.push([f, ...c]); out.SHAFT.push([f, ...s]); out.FIST.push([f, ...h]); out.SPAN.push([f, n]); };
  key(0, [0, -0.45, 0, 54, 0], [78, 2, 0], [2, 12, 0, 0.111], [1.1, -0.5, 0.9], 2.05);
  const low = [[0, -1.2, 0.1, 66, 8], [102, 9, 0], [22, -3, 0, 0.111], [1.2, -0.45, 0.88], 2.0];
  key(8, ...low); key(12, [0, -1.27, 0.02, 68, 9], [104, 11, 0], [24, -4, 0, 0.111], [1.24, -0.43, 0.87], 2.0);
  const held = [[0, -1.32, -0.04, 70, 10], [106, 12, 0], [26, -5, 0, 0.111], [1.27, -0.42, 0.86], 2.0]; key(28, ...held); key(30, ...held);
  hits.forEach((f, i) => {
    const [az, el, deep] = fan[i], big = i === hits.length - 1;
    const thrust = [[0, big ? -1.05 : -0.92, 0.3 + 0.68 * deep, 42 + az * 0.4, 6], [75 + az, 9 - el * 0.25, 0], [az, el, 0, 0.115], [-0.02, -0.36, 1.0], 1.75];
    key(f - 0.2, ...thrust); key(f + (big ? 2.2 : 0.5), ...thrust);
    if (!big) { const [a2, e2] = fan[i + 1], a = (az + a2) / 2, half = (f + hits[i + 1]) / 2 + 0.2; key(half, [0, -1.12, 0.2, 56 + a * 0.4, 1], [88 + a, 1 - (el + e2) * 0.1, 0], [a, (el + e2) / 2, 0, 0.111], [1.25, -0.42, 0.87], 1.95); }
  });
  let LEFT = [[0, -0.45, 0, 0.9, 20, 0], [2.5, -0.44, 0.22, 1.4, 14, -10], [6, -0.42, 0, 2.1, 8, 0]], RIGHT = [[0, 0.5, 0, -0.75, 58, 0], [6, 0.47, 0, -0.65, 54, 0], [30, 0.47, 0, -0.65, 54, 2], [33, 0.45, 0, -0.55, 40, 20]];
  if (!full) {
    key(58, [0, -0.45, 0, 54, 0], [78, 2, 0], [2, 12, 0, 0.111], [1.1, -0.5, 0.9], 2.05);
    LEFT = [...LEFT, [47, -0.42, 0, 2.1, 8, 0], [51, -0.44, 0.2, 1.4, 14, 0], [54.5, -0.45, 0, 0.9, 20, 0], [58, -0.45, 0, 0.9, 20, 0]];
    RIGHT = [...RIGHT, [46, 0.45, 0, -0.55, 40, 24], [54, 0.5, 0, -0.75, 58, 4], [58, 0.5, 0, -0.75, 58, 0]];
    return { ...out, LEFT, RIGHT, LAST };
  }
  const later = (keys, from, to) => keys.filter((k) => k[0] >= from && k[0] <= to).map((k) => [k[0] + CHARGE_TURN, ...k.slice(1)]);
  const stance = { PELVIS: [[82, 0, -0.95, 0.6, -366, 6], [90, 0, -0.6, 0.12, -314, 2], [96, 0, -0.45, 0, -306, 0]], CHEST: [[82, -340, 7, 0], [90, -286, 3, 0], [96, -282, 2, 0]], SHAFT: [[82, -416, 6, 8, 0.113], [90, -362, 11, 0, 0.111], [96, -358, 12, 0, 0.111]], FIST: [[82, 0.55, -0.52, 1.02], [90, 1.05, -0.5, 0.92], [96, 1.1, -0.5, 0.9]], SPAN: [[82, 1.75], [96, 2.05]] };
  for (const [n, keys] of Object.entries({ PELVIS, CHEST, SHAFT, FIST })) out[n].push(...later(keys, 44, n === 'FIST' ? 54 : 57.5), ...stance[n]);
  out.SPAN.push(...later(SPAN, 48, 48), ...stance.SPAN);
  return { ...out, LAST, TURN: CHARGE_TURN,
    LEFT: [...LEFT, [59, -0.42, 0, 2.1, 8, 0], [61, -0.36, 0.16, 1.6, 3, 0], ...later(LEFT_ALL, 44.5, 52), [77.5, -0.6, 0, -0.68, -328, 24], [80.5, -0.62, 0.25, 0.25, -336, 6], [84, -0.45, 0, 0.9, -340, 0], [96, -0.45, 0, 0.9, -340, 0]],
    RIGHT: [...RIGHT, [59, 0.45, 0, -0.55, 40, 24], ...later(RIGHT_ALL, 44, 51.6), [83, 0.55, 0, 1.95, -345, 0], [87, 0.62, 0.28, 0.5, -325, 0], [91, 0.5, 0, -0.75, -302, 0], [96, 0.5, 0, -0.75, -302, 0]] };
}
const LEFT_ALL = LEFT, RIGHT_ALL = RIGHT;
const SET = CHARGE ? chargeSet(CHARGE === 2) : SPIN ? spinSet() : { PELVIS, CHEST, SHAFT, FIST, SPAN, LEFT, RIGHT };
/** Monotone cubic through the keys: passes them at speed, never overshoots. */
function curve(keys, x) {
  const n = keys.length; let i = 0; while (i < n - 2 && x > keys[i + 1][0]) i++;
  const h = (k) => keys[k + 1][0] - keys[k][0], d = (k, c) => (keys[k + 1][c] - keys[k][c]) / h(k);
  const m = (k, c) => { if (k === 0 || k === n - 1) return 0; const a = d(k - 1, c), b = d(k, c); if (a * b <= 0) return 0; const u = 2 * h(k) + h(k - 1), v = h(k) + 2 * h(k - 1); return (u + v) / (u / a + v / b); };
  const t = Math.max(0, Math.min(1, (x - keys[i][0]) / h(i))), t2 = t * t, t3 = t2 * t;
  return keys[0].slice(1).map((_, k) => { const c = k + 1; return (2*t3-3*t2+1)*keys[i][c] + (t3-2*t2+t)*h(i)*m(i, c) + (-2*t3+3*t2)*keys[i+1][c] + (t3-t2)*h(i)*m(i+1, c); });
}
const Y = (deg) => aa([0, 1, 0], -deg * R), X = (deg) => aa([1, 0, 0], -deg * R), Z = (deg) => aa([0, 0, 1], deg * R);
const body = (yaw, pitch, roll = 0) => qm(qm(Y(yaw), X(pitch)), Z(roll));
const at = (v) => [v[0], v[1], -v[2]]; // [right, up, ahead] -> studs
const align = (a, b) => { const c = cross(a, b); return len(c) < 1e-7 ? [0, 0, 0, 1] : aa(c, Math.atan2(len(c), dot(a, b))); };
/** Ball joint, hinge about X (bend towards `side`), end at `target`; the hinge axis is turned as close to `axis` as it goes. */
function limb(parentQ, pivot, upper, lower, target, axis, side) {
  const goal = rot(qi(parentQ), sub(target, pivot)), hint = rot(qi(parentQ), axis);
  const end = (a) => add(upper, rot(aa([1, 0, 0], a), lower));
  let lo = 0, hi = 2.6; for (let k = 0; k < 40; k++) { const a = (lo + hi) / 2; if (len(end(a * side)) > len(goal)) lo = a; else hi = a; }
  const g = unit(goal), q = align(unit(end(lo * side)), g), flat = (v) => { const p = sub(v, mul(g, dot(v, g))); return len(p) < 1e-4 ? null : unit(p); };
  const have = flat(rot(q, [1, 0, 0])), want = flat(hint);
  const turn = have && want ? aa(g, Math.atan2(dot(g, cross(have, want)), dot(have, want))) : [0, 0, 0, 1];
  return { top: qm(turn, q), mid: aa([1, 0, 0], lo * side), miss: Math.max(0, len(goal) - len(end(0))) };
}
// frames of stroke 5 in which the shaft is held over the head, not beside it
const OVERHEAD = [89.2, 91.2];
const DOWN = [0, -1, 0], WRIST_BEND = 40, ELBOW_UP = 0.4, FRONT_TURN = 1;
/** Rotation whose X and Z axes are the given unit vectors. */
function frame(x, z) {
  const first = align([1, 0, 0], x), have = rot(first, [0, 0, 1]);
  return qm(aa(x, Math.atan2(dot(x, cross(have, z)), dot(have, z))), first);
}
/** The same turn, cut to at most `most` radians. */
function within(q, most) {
  const p = q[3] < 0 ? q.map((v) => -v) : q, a = 2 * Math.acos(Math.min(1, p[3]));
  return a <= most ? p : aa(unit(p.slice(0, 3)), most);
}
export function build() {
  const first = pass(), smoothGrip = first.grips.map((_, i, g) => { let sum = 0; const out = [0, 0, 0, 0]; for (let k = -4; k <= 4; k++) { const w = Math.exp(-k * k / 5), v = g[Math.max(0, Math.min(g.length - 1, i + k))]; sum += w; v.forEach((x, c) => { out[c] += x * w; }); } return out.map((x) => x / sum); });
  return pass(smoothGrip);
}
function pass(ready) {
  const rows = [], grips = [], stats = { arm: [], leg: [], span: [] };
  for (let i = 0; i <= LAST * 3; i++) {
    const f = i / 3, r = new Array(68).fill(0); for (const n of [...J, 'Spear']) set(r, n, [0, 0, 0, 1]);
    const [px, py, pz, pyaw, ppitch] = curve(SET.PELVIS, f), [cyaw, cpitch, croll] = curve(SET.CHEST, f);
    r[0] = px; r[1] = py; r[2] = -pz;
    const tilt = X(SET.LEAN ? curve(SET.LEAN, f)[0] : 0), UP = rot(tilt, [0, 1, 0]);
    const hips = qm(tilt, body(pyaw, ppitch)), chest = qm(tilt, body(cyaw, cpitch, croll));
    set(r, 'Root', hips); set(r, 'Waist', qm(qi(hips), chest));
    let o = fk(r);
    // legs
    for (const [s, keys] of [['Left', SET.LEFT], ['Right', SET.RIGHT]]) {
      const [x, y, z, yaw, lift] = curve(keys, f), q = body(yaw, lift);
      // the heel turns up about the toes: 0.5 ahead of the middle of the foot, 0.15 under it
      const toe = add(at([x, y - 3, z]), rot(Y(yaw), [0, 0, -0.5])), centre = lift >= 0 ? add(toe, rot(q, [0, 0.15, 0.5])) : add(at([x, y - 2.85, z]), [0, 0, 0]);
      const ankle = add(centre, rot(q, C1[s + 'Ankle'])), pivot = add(o.Root.p, rot(hips, C0[s + 'Hip']));
      const leg = limb(hips, pivot, sub(C0[s + 'Knee'], C1[s + 'Hip']), sub(C0[s + 'Ankle'], C1[s + 'Knee']), ankle, rot(Y(yaw), [1, 0, 0]), -1);
      set(r, s + 'Hip', leg.top); set(r, s + 'Knee', leg.mid);
      set(r, s + 'Ankle', qm(qi(qm(qm(hips, leg.top), leg.mid)), q)); stats.leg.push([leg.miss, f, s]);
    }
    // head looks ahead, as far as the neck turns; during the full turn it leads the chest
    const off = Math.max(-70, Math.min(70, Math.round(cyaw / 360) * 360 - cyaw)), ease = (t) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };
    const g = CHARGE ? f - (SET.TURN ?? 1000) : f, spin = ease((g - 41) / 4) * ease((55 - g) / 4), turnTo = g < 48 ? Math.max(-62, -cyaw) : Math.min(62, -360 - cyaw), look = (g > 41 && g < 55 ? Math.max(-70, Math.min(70, turnTo)) : off) * (1 - spin) - 45 * spin;
    const whirl = SET.LEAN && f > 81 && f < 97, w = whirl ? ease((f - 82) / 3) * ease((97 - f) / 4) : 0;
    const gaze = whirl ? Math.max(-65, Math.min(65, f < 88.5 ? Math.max(-62, -360 - cyaw) : Math.min(62, -720 - cyaw))) * (1 - w) - 45 * w : look;
    set(r, 'Neck', qm(qi(chest), qm(X(SET.LEAN ? curve(SET.LEAN, f)[0] * 0.6 : 0), body(cyaw + gaze, cpitch * 0.25))));
    o = fk(r);
    // shaft and arms
    const [az, el, roll, shift] = curve(SET.SHAFT, f), shaft = qm(tilt, qm(qm(Y(az), X(-el)), Z(roll))), dir = rot(shaft, [0, 0, -1]);
    const mid = mul(add(add(o.Waist.p, rot(chest, C0.RightShoulder)), add(o.Waist.p, rot(chest, C0.LeftShoulder))), 0.5);
    let fist = add(mid, rot(qm(tilt, Y(cyaw)), at(curve(SET.FIST, f))));
    // both fists have to reach the shaft: where the left arm is too short, the whole grip comes nearer
    const wish = curve(SET.SPAN, f)[0], sh = (n) => add(o.Waist.p, rot(chest, C0[n + 'Shoulder'])), from = sh('Left'), own = sh('Right'); let span = wish;
    for (let k = 0; k < 24; k++) {
      // the shaft slides along the front of the chest (half depth 0.5) and past the head, never through them
      for (const [part, size, way] of [['Waist', [1, 0.8, 0.5], [0, 0, -1]], ['Neck', [0.6, 0.6, 0.6], !CHARGE && OVERHEAD[0] < f && f < OVERHEAD[1] ? [0, 1, 0] : [1, 0, 0]]]) {
        const box = o[part], butt = -(GRIP - shift) * LENGTH, m = 0.12; let push = 0;
        for (let t = 0; t <= 60; t++) { const p = rot(qi(box.q), sub(add(fist, mul(dir, butt + (LENGTH * t) / 60)), box.p));
          if (size.every((v, j) => Math.abs(p[j]) < v + m)) push = Math.max(push, part === 'Waist' ? size[2] + m + p[2] : way[1] ? size[1] + m - p[1] : size[0] + m - p[0]); }
        if (push > 0) fist = add(fist, mul(rot(box.q, way), push));
      }
      let best = Infinity;
      for (let a = 0.5; a <= 2.1; a += 0.01) { const c = Math.max(0, len(sub(add(fist, mul(dir, a)), from)) - 1.64) * 6 + Math.abs(a - wish); if (c < best) { best = c; span = a; } }
      const v = sub(add(fist, mul(dir, span)), from), over = len(v) - 1.64; if (over > 0) fist = sub(fist, mul(unit(v), over));
      if (span < wish) fist = sub(fist, mul(dir, (wish - span) * 0.5));
      const w = sub(fist, own), far = len(w) - 1.66; if (far > 0) fist = sub(fist, mul(unit(w), far));
      if (len(w) < 0.56) fist = add(own, mul(unit(w), 0.56)); // the elbow folds no further
    }
    // grip relative to the chest, so that smoothing does not lag behind the body
    const local = [...rot(qi(chest), sub(fist, o.Waist.p)), span]; grips.push(local);
    if (ready) { fist = add(o.Waist.p, rot(chest, ready[i].slice(0, 3))); span = ready[i][3]; }
    const arm = (s, target, axis) => limb(chest, add(o.Waist.p, rot(chest, C0[s + 'Shoulder'])), sub(C0[s + 'Elbow'], C1[s + 'Shoulder']), sub(sub(C0[s + 'Wrist'], C1[s + 'Elbow']), C1[s + 'Wrist']), target, axis, 1);
    // Both thumbs point to the tip. The forearm rolls and the wrist bends (up to WRIST_BEND) until the hand's X axis stands up from the
    // shaft, which is palm down for the right hand (palm on -X) and palm up for the left one (palm on +X).
    const over = unit(sub(UP, mul(dir, dot(UP, dir)))), reach = cross(dir, over);
    const hold = (s, fistAt, axisFor) => {
      const palm = mul(C1[s + 'Wrist'], -1); let limbs, wrist, aim = fistAt;
      for (let k = 0; k < 8; k++) {
        limbs = arm(s, aim, axisFor(aim)); const fore = qm(qm(chest, limbs.top), limbs.mid), along = rot(fore, DOWN);
        const fingers = rot(within(align(along, reach), WRIST_BEND * R), along), x = unit(sub(over, mul(fingers, dot(over, fingers))));
        wrist = qm(qi(fore), frame(x, cross(x, mul(fingers, -1)))); aim = add(fistAt, sub(rot(fore, palm), rot(qm(fore, wrist), palm)));
      }
      return { ...limbs, wrist };
    };
    // rear hand over the shaft, elbow out and back
    const out = rot(qm(tilt, Y(cyaw)), at([1, ELBOW_UP, -0.2])), right = hold('Right', fist, (aim) => cross(out, unit(sub(aim, own)))), wrist = right.wrist;
    set(r, 'RightShoulder', right.top); set(r, 'RightElbow', right.mid); set(r, 'RightWrist', wrist); stats.arm.push([right.miss, f, 'Right']);
    o = fk(r);
    // front hand under the shaft, elbow down and a little in
    const under = rot(chest, unit([1, FRONT_TURN, 0])), left = hold('Left', add(o.rh, mul(dir, span)), () => under);
    set(r, 'LeftShoulder', left.top); set(r, 'LeftElbow', left.mid); set(r, 'LeftWrist', left.wrist); stats.arm.push([left.miss, f, 'Left']); stats.span.push([Math.abs(span - wish), f]);
    set(r, 'Spear', qm(qi(fk(r).RightWrist.q), shaft)); r[67] = shift;
    if (rows.length) for (let j = 0; j < 16; j++) { const a = 3 + j * 4, p = rows[rows.length - 1]; if (dot(r.slice(a, a + 4), p.slice(a, a + 4)) < 0) for (let k = 0; k < 4; k++) r[a + k] *= -1; }
    rows.push(r);
  }
  return { rows, stats, grips };
}
if (process.argv[1]?.endsWith('longdan.mjs')) {
  const { rows, stats } = build(); if (rows.flat().some((v) => !Number.isFinite(v))) throw new Error('non-finite');
  const k = process.argv.indexOf('--out'), out = k >= 0 ? process.argv[k + 1] : path.join(ROOT, CHARGE ? `src/client/longdanCharge${CHARGE}Clip.ts` : SPIN ? 'src/client/longdanClip.ts' : 'src/client/longdanStabClip.ts');
  fs.writeFileSync(out, '// 龍膽五式. Generated by tools/spear-tune/longdan.mjs; edit the key poses there.\n// 30 fps frames 0..' + LAST + ', 3 rows per frame, same row layout as spearClip.ts.\nexport const LONGDAN_FRAMES: number[][] = [\n' + rows.map((r) => '\t[' + r.map((v) => String(Math.round(v * 1e5) / 1e5 || 0)).join(', ') + '],\n').join('') + '];\n');
  const top = (a) => a.sort((x, y) => y[0] - x[0]).slice(0, 5).map((v) => v[0].toFixed(2) + '@' + v.slice(1).map((q) => (q.toFixed ? q.toFixed(1) : q)).join('')).join(' ');
  console.log('wrote', out, rows.length, 'rows\narm short', top(stats.arm), '\nleg short', top(stats.leg), '\nspan off', top(stats.span));
}
