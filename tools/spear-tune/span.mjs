// Distance between the fists, and how far forward the tip, pelvis and feet are: node span.mjs clip.ts [step]
import fs from 'node:fs'; import { parse, fk } from './fk.mjs';
const { rows } = parse(fs.readFileSync(process.argv[2], 'utf8')), s = +(process.argv[3] ?? 2);
console.log(rows.map((r, i) => [r, i]).filter(([, i]) => i % (3 * s) === 0).map(([r, i]) => { const o = fk(r); return `${i / 3}: span ${o.along.toFixed(2)} tip ${(-o.tip[2]).toFixed(1)} pelvis ${(-o.Root.p[2]).toFixed(2)} L ${(-o.LeftAnkle.p[2]).toFixed(1)} R ${(-o.RightAnkle.p[2]).toFixed(1)}`; }).join('\n'));
