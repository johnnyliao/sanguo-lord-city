import fs from 'node:fs'; import { parse, fk } from './fk.mjs';
const { rows } = parse(fs.readFileSync(process.argv[2], 'utf8')); let last = 0;
console.log(rows.slice(126, 169).map((r, i) => { const d = fk(r).tip; let a = Math.atan2(d[0], -d[2]) * 57.3; while (a - last > 180) a -= 360; while (a - last < -180) a += 360; last = a; return ((i + 126) / 3).toFixed(1) + ':' + a.toFixed(0) + '/' + d[1].toFixed(1); }).join(' '));
