// A turning stroke frame by frame: node turn.mjs clip.ts from to
import fs from 'node:fs'; import { parse, fk, rot } from './fk.mjs';
const { rows } = parse(fs.readFileSync(process.argv[2], 'utf8')); const last = {}, un = (k, a) => { while (a - (last[k] ?? a) > 180) a -= 360; while (a - (last[k] ?? a) < -180) a += 360; return (last[k] = a); };
let before; for (let f = +process.argv[3]; f <= +process.argv[4]; f++) { const o = fk(rows[f * 3]), yaw = (n) => { const d = rot(o[n].q, [0, 0, -1]); return un(n, Math.atan2(d[0], -d[2]) * 57.3); }, t = o.tip, s = un('s', Math.atan2(t[0] - o.butt[0], -(t[2] - o.butt[2])) * 57.3);
  console.log(`${f}: shaft ${s.toFixed(0)} (${before === undefined ? '-' : (s - before).toFixed(0)}) chest ${yaw('Waist').toFixed(0)} hips ${yaw('Root').toFixed(0)} head ${yaw('Neck').toFixed(0)} tip r ${Math.hypot(t[0], t[2]).toFixed(1)} y ${t[1].toFixed(1)} pelvis y ${o.Root.p[1].toFixed(2)}`); before = s; }
