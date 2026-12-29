// Palm and hand heights: node palm.mjs clip.ts f0 f1 ...  An R15 right hand has the palm on -X, the thumb on -Z (left hand: palm +X).
// down: 1 = palm straight down, -1 = up; thumb: 1 = thumb along the shaft to the tip; elbow: height above the hand; front-rear: height of the left hand above the right
import fs from 'node:fs'; import { parse, fk, rot, dot, sub, unit } from './fk.mjs';
const { rows } = parse(fs.readFileSync(process.argv[2], 'utf8'));
for (const f of process.argv.slice(3).map(Number)) { const o = fk(rows[f * 3]), d = unit(sub(o.tip, o.butt)), t = (n, v) => rot(o[n].q, v), x = (v) => v.toFixed(2);
  console.log(String(f).padStart(3), 'R down', x(-t('RightWrist', [-1, 0, 0])[1]), 'thumb', x(dot(t('RightWrist', [0, 0, -1]), d)), 'fingers', x(dot(t('RightWrist', [0, -1, 0]), d)), 'elbow', x(o.RightElbow.p[1] - o.rh[1]), '| L down', x(-t('LeftWrist', [1, 0, 0])[1]), 'thumb', x(dot(t('LeftWrist', [0, 0, -1]), d)), '| front-rear', x(o.lh[1] - o.rh[1])); }
