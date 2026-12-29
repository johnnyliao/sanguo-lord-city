import fs from 'node:fs'; import { parse, fk } from './fk.mjs';
const { rows } = parse(fs.readFileSync(process.argv[2], 'utf8')); let low = [], gap = [];
rows.forEach((r, i) => { const o = fk(r); const f = (v) => v.map((x) => x.toFixed(1).padStart(6)).join(''); low.push([Math.min(o.tip[1], o.butt[1]), i / 3]); gap.push([o.gap, i / 3]);
 if (i % 6 === 0) console.log(String(i / 3).padStart(4), 'tip', f(o.tip), ' rh', f(o.rh), ' lh', f(o.lh), 'gap', o.gap.toFixed(2), 'butt', f(o.butt)); });
console.log('lowest', low.sort((a, b) => a[0] - b[0]).slice(0, 4).map((v) => v.map((x) => x.toFixed(2)).join('@')).join(' '), 'gap', gap.sort((a, b) => b[0] - a[0]).slice(0, 5).map((v) => v.map((x) => x.toFixed(2)).join('@')).join(' '));
