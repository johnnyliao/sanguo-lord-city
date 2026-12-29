// The hips when the clip's pelvis is mixed with the run animation (spearPoseLongdan.ts `gate`): biggest jump between two rows.
import fs from 'node:fs'; import { parse, get, dot } from './fk.mjs';
const { rows } = parse(fs.readFileSync(process.argv[2], 'utf8'));
const mix = (q, t) => { let [x, y, z, w] = q; if (w < 0) [x, y, z, w] = [-x, -y, -z, -w]; const a = Math.acos(Math.min(1, w)), s = Math.sin(a) || 1; return [x / s * Math.sin(a * t), y / s * Math.sin(a * t), z / s * Math.sin(a * t), Math.cos(a * t)]; };
for (const t of [1, 0.75, 0.5, 0.25]) { let worst = [0]; for (let i = 41 * 3 + 1; i <= 61 * 3; i++) { const d = 2 * Math.acos(Math.min(1, Math.abs(dot(mix(get(rows[i - 1], 'Root'), t), mix(get(rows[i], 'Root'), t))))) * 57.3; if (d > worst[0]) worst = [d, i / 3]; }
  console.log(`clip share ${t}: largest hip jump ${worst[0].toFixed(0)} deg at frame ${worst[1].toFixed(1)}`); }
