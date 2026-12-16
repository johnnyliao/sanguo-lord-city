// Deterministic gold -> crimson recolour of the Black Tortoise textures.
// Usage: node tools/recolor-tortoise-red.mjs <in.b64|in.rgba> <W> <H> <out.png> [--max N] [--gain X] [--black0] [--goldfix]
//   input = raw RGBA (top-down), optionally base64 text (.b64). --max N box-downsamples to at most N px.
//   --gain X   multiplies the crimson value (clamped to 1)
//   --black0   pure-black pixels (v==0) get the crimson floor 0.2 too; v<0.08 uses 0.20 + 0.16*(v/0.08)
//   --goldfix  gold/cream pixels (wG class, plus hue 25-65 s>0.08 v>0.45) re-hued to hue 41, s>=0.62, v x0.95
// Gold pixels stay gold (V x0.92); dark neutral pixels become crimson lacquer; the rest is untouched.
import { deflateSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
const [inp, W0s, H0s, outp, ...rest] = process.argv.slice(2);
let W = +W0s, H = +H0s;
const maxI = rest.indexOf('--max'); const MAX = maxI >= 0 ? +rest[maxI + 1] : 0;
const gainI = rest.indexOf('--gain'); const GAIN = gainI >= 0 ? +rest[gainI + 1] : 1;
const REDGOLD = rest.includes('--redgold') ? +rest[rest.indexOf('--redgold') + 1] : 0;
const BLACK0 = rest.includes('--black0');
const GOLDFIX = rest.includes('--goldfix');
let src = inp.endsWith('.b64') ? Buffer.from(readFileSync(inp, 'latin1'), 'base64') : readFileSync(inp);
if (src.length !== W * H * 4) throw new Error('size mismatch ' + src.length);
if (MAX && W > MAX) { // box downsample
  const f = W / MAX, nW = MAX, nH = H / f, d = Buffer.alloc(nW * nH * 4);
  for (let y = 0; y < nH; y++) for (let x = 0; x < nW; x++) for (let c = 0; c < 4; c++) {
    let s = 0; for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) s += src[((y * f + j) * W + x * f + i) * 4 + c];
    d[(y * nW + x) * 4 + c] = Math.round(s / (f * f));
  }
  src = d; W = nW; H = nH;
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function hsv2rgb(h, s, v) { const c = v * s, hp = (h % 360) / 60, x = c * (1 - Math.abs(hp % 2 - 1)); let r = 0, g = 0, b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0]; else if (hp < 2) [r, g, b] = [x, c, 0]; else if (hp < 3) [r, g, b] = [0, c, x]; else if (hp < 4) [r, g, b] = [0, x, c]; else if (hp < 5) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x];
  const m = v - c; return [r + m, g + m, b + m]; }
const out = Buffer.alloc(W * H * 4);
let nG = 0, nC = 0, nO = 0, n = 0; const mb = [0, 0, 0], ma = [0, 0, 0];
for (let p = 0; p < W * H; p++) {
  const i = p * 4, R = src[i] / 255, G = src[i + 1] / 255, B = src[i + 2] / 255, A = src[i + 3];
  const mx = Math.max(R, G, B), mn = Math.min(R, G, B), d = mx - mn, v = mx, s = mx ? d / mx : 0;
  let h = 0; if (d) { h = mx === R ? 60 * (((G - B) / d + 6) % 6) : mx === G ? 60 * ((B - R) / d + 2) : 60 * ((R - G) / d + 4); }
  const wG = sm(15, 28, h) * (1 - sm(62, 75, h)) * sm(0.12, 0.28, s) * sm(0.12, 0.28, v);
  const wCraw = (1 - sm(0.30, 0.46, v)) * (1 - sm(0.28, 0.5, s));
  const cream = GOLDFIX && h >= 25 && h <= 65 && s > 0.08 && v > 0.45;
  const wG0 = cream ? 1 : wG;
  const wGf = REDGOLD ? wG0 * sm(REDGOLD - 0.08, REDGOLD + 0.08, v) : wG0; // --redgold T: gold darker than T turns crimson; // gold class used for the blend (wG alone unless --goldfix adds cream)
  const wC = Math.min(Math.max(wCraw, wG0 - wGf), 1 - wGf), wO = Math.max(0, 1 - wGf - wC);
  // gold
  let gR = R * 0.92, gG = G * 0.92, gB = B * 0.92;
  if (GOLDFIX) [gR, gG, gB] = hsv2rgb(41, Math.max(s, 0.62), v * 0.95);
  // crimson
  const v2 = v === 0 ? (BLACK0 ? 0.2 : 0) : v < 0.08 ? (BLACK0 ? 0.2 + 0.16 * (v / 0.08) : 0.17 + 0.13 * (v / 0.08)) : 0.30 + (v - 0.08) * (0.35 / 0.32);
  const [cR, cG, cB] = hsv2rgb(357, 0.85, clamp(v2 * GAIN, 0, 1));
  const oR = wGf * gR + wC * cR + wO * R, oG = wGf * gG + wC * cG + wO * G, oB = wGf * gB + wC * cB + wO * B;
  out[i] = Math.round(clamp(oR, 0, 1) * 255); out[i + 1] = Math.round(clamp(oG, 0, 1) * 255); out[i + 2] = Math.round(clamp(oB, 0, 1) * 255); out[i + 3] = A;
  if (A > 0) { n++; if (wGf >= wC && wGf >= wO) nG++; else if (wC >= wO) nC++; else nO++;
    mb[0] += R; mb[1] += G; mb[2] += B; ma[0] += out[i] / 255; ma[1] += out[i + 1] / 255; ma[2] += out[i + 2] / 255; }
}
const f = (a) => a.map((x) => Math.round(x / n * 255)).join(',');
console.log(`${outp} ${W}x${H} gold ${(nG / n * 100).toFixed(1)}% crimson ${(nC / n * 100).toFixed(1)}% other ${(nO / n * 100).toFixed(1)}% meanRGB before [${f(mb)}] after [${f(ma)}]`);
const crcT = new Uint32Array(256);
for (let k = 0; k < 256; k++) { let c = k; for (let q = 0; q < 8; q++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[k] = c >>> 0; }
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, dd) => { const len = Buffer.alloc(4); len.writeUInt32BE(dd.length); const td = Buffer.concat([Buffer.from(t), dd]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const raw = Buffer.alloc((W * 4 + 1) * H);
for (let y = 0; y < H; y++) out.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4);
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
writeFileSync(outp, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]));
