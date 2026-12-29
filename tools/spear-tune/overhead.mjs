// Fist heights against the top of the head: node overhead.mjs clip.ts from to
import fs from 'node:fs'; import { parse, fk, rot, add } from './fk.mjs';
const { rows } = parse(fs.readFileSync(process.argv[2], 'utf8'));
for (let f = +process.argv[3]; f <= +process.argv[4]; f++) { const o = fk(rows[f * 3]); let top = -99;
  for (const x of [-0.6, 0.6]) for (const z of [-0.6, 0.6]) top = Math.max(top, add(o.Neck.p, rot(o.Neck.q, [x, 0.6, z]))[1]);
  console.log(`${f}: over head R ${(o.rh[1] - top).toFixed(2)} L ${(o.lh[1] - top).toFixed(2)} side R ${(o.rh[0] - o.Neck.p[0]).toFixed(2)} L ${(o.lh[0] - o.Neck.p[0]).toFixed(2)} head ${(top + 3).toFixed(1)} feet ${(Math.min(o.LeftAnkle.p[1], o.RightAnkle.p[1]) + 3 - 0.15).toFixed(2)}`); }
