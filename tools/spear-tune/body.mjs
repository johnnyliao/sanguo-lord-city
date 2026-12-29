import fs from 'node:fs';
import { parse, fk, CLIP, rot, add, C0, get } from './fk.mjs';
const { rows } = parse(fs.readFileSync(CLIP, 'utf8')); const f = (v) => v.map((x) => x.toFixed(2).padStart(6)).join('');
for (let i = 0; i <= 42; i += 3) { const o = fk(rows[i]), c = o.Waist, s = (n) => add(c.p, rot(c.q, C0[n]));
 console.log(i/3, 'pelvisFwd', f(rot(o.Root.q,[0,0,-1])), 'chestFwd', f(rot(c.q,[0,0,-1])), 'chestUp', f(rot(c.q,[0,1,0])), 'Rsh', f(s('RightShoulder')), 'Lsh', f(s('LeftShoulder')), 'root', f(rows[i].slice(0,3)), 'RF', f(o.RightAnkle.p), 'LF', f(o.LeftAnkle.p), 'wr', f(get(rows[i],'RightWrist')), 'shift', rows[i][67].toFixed(2)); }
