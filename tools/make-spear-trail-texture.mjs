// White streak texture of the field spear's ribbon (src/client/spearClipPose.ts). Usage: node tools/make-spear-trail-texture.mjs [outDir]
// A Trail runs its texture's width along its length (left column = newest end) and its height across it.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'fx-upload';
mkdirSync(out, { recursive: true });
const W = 512, H = 256, S = 4;
const cl = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// [centre (0..1 across), thickness px, alpha, end (0..1 along)]
const LINES = [
  [0.07, 5, 0.9, 0.72],
  [0.17, 16, 1.0, 0.96],
  [0.27, 4, 0.7, 0.55],
  [0.38, 24, 1.0, 1.0],
  [0.51, 8, 0.85, 0.8],
  [0.62, 19, 0.95, 0.9],
  [0.73, 4, 0.75, 0.62],
  [0.82, 12, 1.0, 0.98],
  [0.93, 6, 0.8, 0.68],
];

function alpha(u, y) {
  let a = 0;
  for (const [c, thick, al, end] of LINES) {
    if (u >= end) continue;
    const t = u / end;
    const half = (thick / 2) * (t < 0.4 ? 1 : 1 - 0.85 * ((t - 0.4) / 0.6));
    if (Math.abs(y - c * H) <= half) a = Math.max(a, al * (t < 0.55 ? 1 : 1 - (t - 0.55) / 0.45));
  }
  return a;
}

const raw = Buffer.alloc((W * 4 + 1) * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  let a = 0;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) a += alpha((x + (i + 0.5) / S) / W, y + (j + 0.5) / S);
  const at = y * (W * 4 + 1) + 1 + x * 4;
  raw[at] = raw[at + 1] = raw[at + 2] = 255;
  raw[at + 3] = Math.round(255 * cl(a / (S * S)));
}

const crcT = new Uint32Array(256); for (let k = 0; k < 256; k++) { let c = k; for (let q = 0; q < 8; q++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[k] = c >>> 0; }
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(H, 4); h[8] = 8; h[9] = 6;
writeFileSync(`${out}/spear.trail.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
console.log(`${out}/spear.trail.png ${W}x${H}`);
