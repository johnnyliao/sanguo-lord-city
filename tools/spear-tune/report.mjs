import fs from 'node:fs';
import { parse, fk, CLIP, get, qm, qi, J } from './fk.mjs';
const { rows } = parse(fs.readFileSync(process.argv[2] ?? CLIP, 'utf8'));
const f = (v) => v.map((x) => x.toFixed(2).padStart(6)).join('');
let prev;
for (let i = 0; i <= 42; i += 1) { const o = fk(rows[i]);
  const sp = prev ? Math.hypot(...o.tip.map((v, k) => v - prev.tip[k])) * 3 * 16.8 : 0; prev = o;
  if (i % (Number(process.argv[3] ?? 2)) === 0) console.log((i/3).toFixed(2).padStart(5), 'tip', f(o.tip), 'rh', f(o.rh), 'lh', f(o.lh), 'gap', o.gap.toFixed(2), 'al', o.along.toFixed(2), 'v', sp.toFixed(0).padStart(4), 'head', f(o.Neck.p), 'pelvY', o.Root.p[1].toFixed(2), 'feet', o.RightAnkle.p[1].toFixed(2), o.LeftAnkle.p[1].toFixed(2), 'waist', get(rows[i],'Waist').map(x=>x.toFixed(2)).join(','), 'dir', f(o.dir)); }
