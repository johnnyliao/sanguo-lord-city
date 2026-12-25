// Cross-section of the sword's basic-attack smear (src/client/swordSmear.ts), white on alpha, tinted in game.
// Usage: node tools/make-smear-texture.mjs [outDir]. A Beam maps the image's x across its width: x = 0 guard, x = 1 blade tip.
// After the 00GameDevs "weapon smear" fragment shader (MIT, docs/THIRD-PARTY.md, art-src/weapon-smear.src.js):
// layer 0 body with flow lines, layer 1 halo at the tip. The soft line draws the outer halo and layer 2, the pale rim.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'art-src';
mkdirSync(out, { recursive: true });
const W = 512, H = 16;
const cl = (v) => Math.min(1, Math.max(0, v));
const step = (a, b, v) => { const t = cl((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Alpha across the width: the sheet (bolder, fewer lines than the original, which is seen from closer) and the soft line of rim and halo. */
const sheet = (y) => {
	let lines = 0;
	for (const [c, w, a] of [[0.36, 0.012, 0.6], [0.5, 0.02, 0.8], [0.63, 0.01, 0.7], [0.75, 0.022, 1], [0.86, 0.012, 0.8]]) lines += a * (1 - step(w * 0.5, w * 1.6, Math.abs(y - c)));
	const body = (0.42 + 0.16 * y + 0.4 * lines) * step(0, 0.2, y);
	return cl(body + 0.4 * Math.exp(-(((1 - y) * 7.5) ** 2))) * step(0, 0.008, 1 - y);
};
const soft = (y) => cl(1.15 * Math.exp(-(((y - 0.5) * 5) ** 2)) - 0.03) * step(0, 0.1, Math.min(y, 1 - y));
const crcT = new Uint32Array(256); for (let k = 0; k < 256; k++) { let c = k; for (let q = 0; q < 8; q++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[k] = c >>> 0; }
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(H, 4); h[8] = 8; h[9] = 6;
for (const [name, alpha] of [['sword-smear', sheet], ['sword-smear-soft', soft]]) {
	const raw = Buffer.alloc((W * 4 + 1) * H, 255);
	for (let row = 0; row < H; row++) {
		raw[row * (W * 4 + 1)] = 0;
		for (let x = 0; x < W; x++) raw[row * (W * 4 + 1) + 4 + x * 4] = Math.round(255 * alpha((x + 0.5) / W));
	}
	writeFileSync(`${out}/${name}.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
	console.log(`${out}/${name}.png ${W}x${H}`);
}
