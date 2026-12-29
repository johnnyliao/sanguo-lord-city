// Largest per-row (1/3 frame) turns of each joint in frames a..b: node jumps.mjs clip.ts [a] [b]
import fs from 'node:fs'; import { parse, get, J, dot, fk, len, sub, add, rot, C0 } from './fk.mjs';
const { rows } = parse(fs.readFileSync(process.argv[2], 'utf8')); const a = +(process.argv[3] ?? 0) * 3, b = +(process.argv[4] ?? 12) * 3; const out = [];
for (let i = Math.max(1, a); i <= b; i++) for (const n of [...J, 'Spear']) out.push([Math.round(2 * Math.acos(Math.min(1, Math.abs(dot(get(rows[i], n), get(rows[i - 1], n))))) * 57.3), n, +(i / 3).toFixed(2)]);
console.log(out.sort((x, y) => y[0] - x[0]).slice(0, 12).map((v) => v.join(' ')).join(' | '));
console.log('left hand to shoulder:', Array.from({ length: b - a + 1 }, (_, k) => { const o = fk(rows[a + k]); return len(sub(o.lh, add(o.Waist.p, rot(o.Waist.q, C0.LeftShoulder)))).toFixed(2); }).join(' '));
