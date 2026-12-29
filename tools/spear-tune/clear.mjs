// Does the shaft (0.16 thick) run through the head or the chest? node clear.mjs clip.ts
import fs from 'node:fs'; import { parse, fk, rot, qi, sub, add, mul } from './fk.mjs';
const { rows } = parse(fs.readFileSync(process.argv[2], 'utf8')); const bad = {};
rows.forEach((r, i) => { const o = fk(r); for (const [n, s] of [['Neck', [0.6, 0.6, 0.6]], ['Waist', [1, 0.8, 0.5]]]) { let d = 0;
  for (let k = 0; k <= 200; k++) { const p = rot(qi(o[n].q), sub(add(o.butt, mul(sub(o.tip, o.butt), k / 200)), o[n].p)); d = Math.max(d, Math.min(...s.map((v, j) => v - Math.abs(p[j])))); }
  if (d > 0.08) (bad[n] ??= []).push((i / 3).toFixed(1) + ':' + d.toFixed(2)); } });
console.log('through head', (bad.Neck ?? []).join(' ') || 'never', '\nthrough chest', (bad.Waist ?? []).join(' ') || 'never');
