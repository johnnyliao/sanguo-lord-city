import fs from 'node:fs'; import { parse, fk, J } from './fk.mjs';
const { rows } = parse(fs.readFileSync(process.argv[2], 'utf8'));
fs.writeFileSync(process.argv[3], JSON.stringify(rows.map((r) => { const o = fk(r); return { parts: Object.fromEntries(J.map((n) => [n, { p: o[n].p, q: o[n].q }])), tip: o.tip, butt: o.butt }; })));
