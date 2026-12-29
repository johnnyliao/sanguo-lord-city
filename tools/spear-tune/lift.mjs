// A rising or falling stroke frame by frame: node lift.mjs clip.ts from to
import fs from 'node:fs'; import { parse, fk, sub, unit } from './fk.mjs';
const { rows } = parse(fs.readFileSync(process.argv[2], 'utf8'));
for (let f = +process.argv[3]; f <= +process.argv[4]; f++) { const o = fk(rows[f * 3]), d = unit(sub(o.tip, o.butt)), x = (v) => v.toFixed(2);
  console.log(`${f}: shaft up ${(Math.asin(d[1]) * 57.3).toFixed(0)} side ${(Math.atan2(d[0], -d[2]) * 57.3).toFixed(0)} tip ahead ${x(-o.tip[2])} height ${x(o.tip[1] + 3)} butt height ${x(o.butt[1] + 3)} pelvis up ${x(o.Root.p[1] + 1)} ahead ${x(-o.Root.p[2])} feet L ${x(-o.LeftAnkle.p[2])}/${x(o.LeftAnkle.p[1] + 3)} R ${x(-o.RightAnkle.p[2])}/${x(o.RightAnkle.p[1] + 3)}`); }
