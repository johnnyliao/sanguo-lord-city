// 虎風將軍狂風特效貼圖（白色＋alpha）：node tools/make-gale-textures.mjs <輸出資料夾>
import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
const OUT = process.argv[2]; mkdirSync(OUT, { recursive: true });
const { sin, cos, exp, abs, min, max, hypot, atan2, log, floor, PI } = Math;
const clamp = (x, a = 0, b = 1) => min(b, max(a, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mod = (a, n) => ((a % n) + n) % n;
const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
/** value noise, x periodic with px cells */
const noise = (x, y, px) => { const xi = floor(x), yi = floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const h = (a, b) => hash(mod(a, px), b); return (h(xi, yi) * (1 - u) + h(xi + 1, yi) * u) * (1 - v) + (h(xi, yi + 1) * (1 - u) + h(xi + 1, yi + 1) * u) * v; };
const fbm = (x, y, px) => (noise(x, y, px) * 4 + noise(x * 2, y * 2 + 17, px * 2) * 2 + noise(x * 4, y * 4 + 31, px * 4)) / 7;
/** thin bright filaments from noise */
const ridge = (x, y, px, p = 7) => (1 - abs(2 * fbm(x, y, px) - 1)) ** p;
function png(name, w, h, f) {
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const r = f((x + .5) / w, (y + .5) / h); const [a, s] = Array.isArray(r) ? r : [r, 1]; const o = y * (w * 4 + 1) + 1 + x * 4; raw[o] = raw[o + 1] = raw[o + 2] = 255 * clamp(s); raw[o + 3] = 255 * clamp(a); }
  const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([l, b, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
  writeFileSync(`${OUT}/${name}.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', deflateSync(raw, { level: 9 })), ch('IEND', Buffer.alloc(0))]));
}
// Roblox Beam 的長度方向是貼圖的 V（直向），所以氣流帶與風刃都畫成直向。
// 氣流帶：沿 V 無縫
png('gale_streak', 256, 1024, (v, u) => { const env = sin(PI * v) ** 1.4; const w = v + .05 * sin(2 * PI * u + v * 5); return env * (ridge(u * 3, w * 9, 3, 4) * 1.15 + ridge(u * 5 + 2, w * 22 + 40, 5, 7) * .8 + .12 * fbm(u * 4, v * 4, 4)); });
// 腳下旋渦
png('gale_swirl', 1024, 1024, (u, v) => { const x = u * 2 - 1, y = v * 2 - 1, r = hypot(x, y) + 1e-4, a = (atan2(y, x) + 2.6 * log(r)) / (2 * PI); const env = smooth(.12, .5, r) * (1 - smooth(.72, .99, r)); return env * (1.2 * ridge(a * 5, r * 5, 5, 4) + ridge(a * 9, r * 11 + 20, 9, 9) * .8 + .12 * fbm(a * 6, r * 4, 6)); });
// 風刃：弧面朝上
png('gale_blade', 1024, 1024, (v, u0) => { const u = 1 - u0, x = u - .38, y = v - .5, r = hypot(x, y), p = atan2(y, x), t = 1 - r / .47; if (abs(p) > 1.75) return 0; const taper = cos(p * .89) ** 1.1; const q = p / PI + 1; if (t < 0) return taper * exp(t / .02) * .6; const th = max(.02, taper); return taper * (exp(-t / (.03 * th)) + exp(-t / (.13 * th)) * (.1 + 1.1 * ridge(q * 14, t * 2.5, 99, 5))); });
// 羽毛
png('gale_feather', 256, 256, (u, v) => { const y = v * 2 - 1, bend = .12 * (1 - y * y), x = (u * 2 - 1) - bend + .06; const w = .3 * max(0, 1 - abs(y * 1.08) ** 2.6) * (y > .55 ? max(0, (1 - y) / .45) : 1); const quill = abs(x) < .022 && abs(y) < .95 ? 1 : 0; const edge = w - abs(x) + .03 * sin((y + abs(x) * 1.5) * 60); const barb = .72 + .28 * sin((y * 1.2 + abs(x) * 1.8) * 85); return [max(quill, smooth(0, .03, edge)), quill ? 1 : barb * (.65 + .35 * (1 - abs(x) / .3))]; });
// 風煙
png('gale_wisp', 512, 512, (u, v) => { const x = u * 2 - 1, y = v * 2 - 1, r = hypot(x, y), a = atan2(y, x) + 1.8 * r, X = r * cos(a), Y = r * sin(a); return (1 - smooth(.25, .95, r)) * (.75 * ridge(X * 2 + 9, Y * 3.5 + 9, 99, 3) + .25 * fbm(X * 4 + 5, Y * 4 + 5, 99)); });
// 風痕粒子：四邊淡出，沿 U
png('gale_dash', 512, 512, (u, v) => { const eu = sin(PI * u) ** 1.2, y = (v - .5) / (.02 + .3 * eu); if (abs(y) >= 1) return 0; return eu * (1 - y * y) ** 2 * (exp(-y * y * 30) * .9 + ridge(u * 2 + 3, v * 26, 99, 4) * .9); });
