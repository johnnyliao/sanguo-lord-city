// node tools/grip-spear-clip.mjs：讓拳頭跟著槍桿轉。在 build、despike 之後跑一次。
// 每格槍在世界中的方向不變；前臂分擔一半轉動、手腕負責其餘，槍再換算回新的手座標。握點改到槍尾，槍尖太低的格抬到離地。
import fs from 'node:fs';
const P = process.argv[2] ?? 'src/client/spearClip.ts', GRIP = 0.13, SUB = 3;
let s = fs.readFileSync(P, 'utf8');
const m = s.match(/(CLIP_FRAMES[^=]*=\s*)(\[[\s\S]*?\n\]);/), K = eval(m[2]);
const RE = 4, RW = 5, SP = 15, MAXT = 130, MAXB = 50, D = Math.PI / 180;
let F = K;
const get = (f, k) => F[f].slice(3 + 4 * k, 7 + 4 * k);
if (F.some((_, f) => Math.abs(get(f, RW)[3]) < 0.9999)) throw new Error('手腕已經有角度：先重跑 build 與 despike');
const mul = (a, b) => [a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1], a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0], a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3], a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
const conj = q => [-q[0], -q[1], -q[2], q[3]], rot = (q, v) => mul(mul(q, [...v, 0]), conj(q)).slice(0, 3);
const Y = a => [0, Math.sin(a*D/2), 0, Math.cos(a*D/2)], X = a => [Math.sin(a*D/2), 0, 0, Math.cos(a*D/2)];
const dot = (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2], cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const unit = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); }, add = (a, b) => a.map((x, i) => x + b[i]);
const ac = x => Math.acos(Math.max(-1, Math.min(1, x))) / D;

// SUB rows per clip frame. The joints turn the short way; the shaft is turned in root space, not in the hand: the arm whips
// round by 150 degrees within one frame, and a shaft interpolated in the hand would tumble in the fist.
const qdot = (a, b) => a.reduce((t, x, i) => t + x * b[i], 0);
const slerp = (a, b, t) => { let c = qdot(a, b); if (c < 0) { b = b.map(x => -x); c = -c; } if (c > .9999) return b.map((x, i) => a[i] + (x - a[i]) * t); const w = Math.acos(c), u = Math.sin(w); return a.map((x, i) => (x * Math.sin((1 - t) * w) + b[i] * Math.sin(t * w)) / u); };
const armOf = r => [0, 1, 3, RE].reduce((q, k) => mul(q, r.slice(3 + 4 * k, 7 + 4 * k)), [0, 0, 0, 1]);
const worldSpear = K.map(r => mul(armOf(r), r.slice(3 + 4 * SP, 7 + 4 * SP)));
const dense = [];
for (let f = 0; f < K.length - 1; f++) for (let j = 0; j < SUB; j++) {
  const t = j / SUB, r = [0, 1, 2].map(i => K[f][i] + (K[f+1][i] - K[f][i]) * t);
  for (let k = 0; k < SP; k++) r.push(...slerp(K[f].slice(3+4*k, 7+4*k), K[f+1].slice(3+4*k, 7+4*k), t));
  r.push(...mul(conj(armOf([...r, 0, 0, 0, 1])), slerp(worldSpear[f], worldSpear[f+1], t)));
  dense.push(r);
}
dense.push([...K[K.length - 1]]); F = dense;
const N = F.length, arms = F.map(armOf);

// Shaft direction in the forearm frame.
const dirs = F.map((_, f) => rot(get(f, SP), [0, 0, -1]));
// Cheapest path through (twist, bend): the fist follows the shaft, without jumps and without a strained wrist.
const S = []; for (let t = -MAXT; t <= MAXT; t += 10) for (let b = -MAXB; b <= MAXB; b += 10) { const h = mul(Y(t), X(b)); S.push([t, b, rot(h, [0, 0, -1]), rot(h, [0, 1, 0])]); }
const own = (f, st) => {
  const a = ac(dot(st[2], dirs[f])), spin = f >= 40 * SUB && f <= 50 * SUB ? 0.12 : 1; // overhead the shaft turns through the fingers
  return spin * Math.min(a, 180 - a + 22) ** 2 + 0.03 * st[0] ** 2 + 0.12 * st[1] ** 2;
};
const best = [S.map(x => own(0, x))], from = [];
// The fist must not jump as seen from outside; its angle to the forearm may change fast while the arm whips.
let seenBefore = S.map(y => [rot(arms[0], y[2]), rot(arms[0], y[3])]);
for (let f = 1; f < N; f++) {
  best.push([]); from.push([]);
  const seen = S.map(y => [rot(arms[f], y[2]), rot(arms[f], y[3])]);
  S.forEach((x, i) => {
    let c = Infinity, w = 0; const [a, u] = seen[i];
    S.forEach((y, j) => { const v = best[f-1][j] + 0.35 * ((x[0]-y[0]) ** 2 + (x[1]-y[1]) ** 2) + 3500 * (2 - dot(a, seenBefore[j][0]) - dot(u, seenBefore[j][1])); if (v < c) { c = v; w = j; } });
    best[f].push(c + own(f, x)); from[f-1].push(w);
  });
  seenBefore = seen;
}
// Frame 80 is frame 0 again.
let j = best[N-1].indexOf(Math.min(...best[N-1]));
let path = [S[j]]; for (let f = N - 2; f >= 0; f--) { j = from[f][j]; path.unshift(S[j]); }
let T = path.map(p => p[0]), B = path.map(p => p[1]);
for (let k = 0; k < 2; k++) for (const A of [T, B]) { const o = [...A]; for (let f = 1; f < N - 1; f++) A[f] = (o[f-1] + 2 * o[f] + o[f+1]) / 4; }

// Tip height, R15 default size, root space (floor -3).
const LEN = +(process.argv[3] ?? 6.55), FLOOR = -2.85;
const grip = f => {
  let p = add([0, -1, 0], F[f].slice(0, 3)), q = get(f, 0);
  const go = v => { p = add(p, rot(q, v)); };
  go([0, .2, 0]); q = mul(q, get(f, 1)); go([1, 1.36, 0]); q = mul(q, get(f, 3)); go([.25, -.73, 0]); q = mul(q, get(f, RE)); go([0, -.76, 0]); q = mul(q, get(f, RW)); go([0, -.275, 0]);
  return [p, q];
};
// Grip point and head centre for the default body (k 1) and a tall one (k 1.37 on torso and arms, the head stays as it is).
const headOf = (f, k) => {
  let p = [0, 0, 0], q = mul(get(f, 0), get(f, 1)), h = q, g = [0, 0, 0];
  h = add(rot(q, [0, 1.6 * k, 0]), rot(mul(q, get(f, 2)), [0, .6, 0]));
  p = rot(q, [1 * k, 1.36 * k, 0]); q = mul(q, get(f, 3)); p = add(p, rot(q, [.25 * k, -.73 * k, 0])); q = mul(q, get(f, RE)); p = add(p, rot(q, [0, -.76 * k, 0]));
  q = mul(q, get(f, RW)); g = add(p, rot(q, [0, -.275 * k, 0]));
  let u = mul(get(f, 0), get(f, 1)), l = rot(u, [-1 * k, 1.36 * k, 0]); u = mul(u, get(f, 6)); l = add(l, rot(u, [-.25 * k, -.73 * k, 0])); u = mul(u, get(f, 7)); l = add(l, rot(u, [0, -.76 * k, 0]));
  u = mul(u, get(f, 8)); l = add(l, rot(u, [0, -.275 * k, 0]));
  return [g, [h, CLEAR], [l, CLEAR_LEFT]];
};
const CLEAR = 1.3, CLEAR_LEFT = .8; // head with hair; left hand
let maxE = 0, turned = 0; const rows = [];
for (let f = 0; f < N; f++) {
  const before = ac(-dirs[f][2]);
  const put = (k, q) => { if (f > 0) { const p = get(f-1, k); if (p.reduce((a, x, i) => a + x * q[i], 0) < 0) q = q.map(x => -x); } q.forEach((x, i) => F[f][3+4*k+i] = +x.toFixed(4)); };
  const W = mul(Y(T[f] / 2), X(B[f])), hand = mul(Y(T[f]), X(B[f]));
  let sp = mul(conj(hand), get(f, SP));
  put(RE, mul(get(f, RE), Y(T[f] / 2))); put(RW, W);
  const [p, q] = grip(f), w = rot(mul(q, sp), [0, 0, -1]), reach = LEN * (1 - GRIP), tip = p[1] + w[1] * reach;
  let lift = 0;
  if (tip < FLOOR) {
    const y = Math.max(-1, (FLOOR - p[1]) / reach); lift = Math.asin(y) / D - Math.asin(w[1]) / D;
    const ax = unit(rot(conj(q), cross(w, [0, 1, 0]))), h = lift * D / 2;
    sp = mul([...ax.map(x => x * Math.sin(h)), Math.cos(h)], sp);
  }
  // Turn the shaft about the grip just far enough to pass beside the head.
  for (let pass = 0; pass < 12; pass++) for (const k of [1, 1.37]) for (const o of [2, 1]) {
    const things = headOf(f, k), g = things[0], [h, CLEAR] = things[o], to = add(h, g.map(x => -x)), dir = rot(mul(q, sp), [0, 0, -1]), L = Math.hypot(...to), along = dot(to, dir);
    if (along < 0 || along > reach || L <= CLEAR) continue;
    const need = Math.asin(CLEAR / L) / D, have = ac(along / L);
    if (have >= need) continue;
    let ax = cross(to, dir); if (Math.hypot(...ax) < 1e-3) ax = [0, 0, 1];
    const a = rot(conj(q), unit(ax)), t = (need - have + .1) * D / 2;
    sp = mul([...a.map(x => x * Math.sin(t)), Math.cos(t)], sp); turned = Math.max(turned, need - have);
    if (process.argv.includes('-v')) console.log(o === 1 ? 'head' : 'left', pass, (f / SUB).toFixed(1), 'k', k, 'turn', Math.round(need - have));
  }
  put(SP, sp);
  const d = rot(sp, [0, 0, -1]), a = ac(-d[2]), e = Math.min(a, 180 - a); if (f < 40 * SUB || f > 50 * SUB) maxE = Math.max(maxE, e);
  rows.push([(f / SUB).toFixed(1), 'before', Math.round(before), 'after', Math.round(a), 'twist', Math.round(T[f]), 'bend', Math.round(B[f]), 'lift', Math.round(lift)].join(' '));
}
if (process.argv.includes('-v')) console.log(rows.join('\n'));
console.log('largest turn away from the head', Math.round(turned));
console.log('worst fist-to-shaft outside the whirl', Math.round(maxE), ' largest step twist/bend', Math.round(Math.max(...T.slice(1).map((t, i) => Math.abs(t - T[i])))), Math.round(Math.max(...B.slice(1).map((t, i) => Math.abs(t - B[i])))));
s = s.replace(m[0], () => m[1] + '[\n' + F.map(r => '\t[' + r.join(', ') + '],').join('\n') + '\n];').replace('export const CLIP_FPS = 30;', 'export const CLIP_FPS = 30;\n/** Rows of CLIP_FRAMES per clip frame. */\nexport const CLIP_SUB = ' + SUB + ';').replace('Per frame 0..80:', 'Per row (frame = row / CLIP_SUB, 0..80):').replace(/CLIP_GRIP = [\d.]+/, 'CLIP_GRIP = ' + GRIP);
fs.writeFileSync(P, s);
