// Flow-line texture of the companion generals' swing arc (src/client/companionSwing.ts), white on alpha, tinted in game.
// Usage: node tools/make-buddy-arc-texture.mjs [outDir]. A Beam runs rows along its length: the lines are columns, tiling vertically.
// Look after 00GameDevs "weapon smear" (MIT, docs/THIRD-PARTY.md): translucent body with fine flow lines.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'art-src';
mkdirSync(out, { recursive: true });
const W = 256, H = 256;
const cl = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
// [centre (0..1 across), half width, alpha, phase of the slow swell along the length]
const LINES = [
	[0.14, 0.010, 0.55, 0.1], [0.23, 0.022, 0.8, 0.7], [0.33, 0.008, 0.5, 0.4], [0.42, 0.016, 0.95, 0.9], [0.5, 0.006, 0.6, 0.2],
	[0.58, 0.028, 0.85, 0.55], [0.68, 0.009, 0.7, 0.0], [0.76, 0.018, 1.0, 0.35], [0.86, 0.008, 0.6, 0.8],
];
const raw = Buffer.alloc((W * 4 + 1) * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
	const v = (x + 0.5) / W;
	// body: fades out at both sides
	let a = 0.34 * cl(Math.min(v, 1 - v) / 0.22);
	for (const [c, half, al, ph] of LINES) {
		const swell = 0.78 + 0.22 * Math.sin(2 * Math.PI * ((y + 0.5) / H + ph));
		a = Math.max(a, al * swell * cl(1.5 - Math.abs(v - c) / half));
	}
	const at = y * (W * 4 + 1) + 1 + x * 4;
	raw[at] = raw[at + 1] = raw[at + 2] = 255;
	raw[at + 3] = Math.round(255 * cl(a));
}
const crcT = new Uint32Array(256); for (let k = 0; k < 256; k++) { let c = k; for (let q = 0; q < 8; q++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[k] = c >>> 0; }
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(H, 4); h[8] = 8; h[9] = 6;
writeFileSync(`${out}/buddy-arc.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
console.log(`${out}/buddy-arc.png ${W}x${H}`);
