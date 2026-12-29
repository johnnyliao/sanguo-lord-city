// How far the legs go into the ground: node floor.mjs clip.ts from to
import fs from 'node:fs'; import { parse, fk, rot, add } from './fk.mjs';
const { rows } = parse(fs.readFileSync(process.argv[2], 'utf8')); const SIZE = { Hip: [0.5, 0.6, 0.5], Knee: [0.5, 0.6, 0.5], Ankle: [0.5, 0.15, 0.5] };
for (let i = +process.argv[3] * 3; i <= +process.argv[4] * 3; i++) { const o = fk(rows[i]), bad = [];
  for (const s of ['Left', 'Right']) for (const [n, h] of Object.entries(SIZE)) { let y = 99;
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) y = Math.min(y, add(o[s + n].p, rot(o[s + n].q, [a * h[0], b * h[1], c * h[2]]))[1] + 3);
    if (y < -0.12) bad.push(`${s}${n} ${y.toFixed(2)}`); }
  if (bad.length) console.log((i / 3).toFixed(1), bad.join(' ')); }
