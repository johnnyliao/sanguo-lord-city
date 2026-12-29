// Roblox Beam 的長軸沿 PNG 的列，x 是橫截面。node tools/make-flying-art.mjs
import { deflateSync, crc32 } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
const out = process.argv[2] ?? "art-src/flying";
mkdirSync(out, {recursive:true});
function block(tag, data) {
	const bytes = Buffer.concat([Buffer.from(tag),data]);
	const n = Buffer.alloc(4), c = Buffer.alloc(4);
	n.writeUInt32BE(data.length);
	c.writeUInt32BE(crc32(bytes));
	return Buffer.concat([n,bytes,c]);
}
const clamp = x => Math.min(1, Math.max(0,x));
const mix = (a,b,t) => a.map((v,i) => v + (b[i]-v)*clamp(t));
const hash = n => {
	const v = Math.sin(n*75.541+32)*30146.72;
	return 2*(v-Math.floor(v)) - 1;
};
const noise = x => {
	const a=Math.floor(x);
	return hash(a)+(hash(a+1)-hash(a))*(x-a);
};
// 刀鋒單獨取樣，避免細線在遠處縮圖時跟筆刷一起糊掉。
function slashPixel(u, v) {
	const x = (u - .5) * 2.1;
	if (Math.abs(x) >= 1) return [0, 0, 0, 0];
	const dome = Math.sqrt(1 - x*x);
	const lip = .065 + .33*(1-dome) + .16*x + .043*x*x;
	const z = v - lip;
	const rim = clamp(1-Math.abs(z+.019)*235)*clamp((.65-x)*6)*clamp((x+.96)*6);
	if (z < 0) return [221, 196, 255, rim*220];
	const taper = dome * Math.max(.05, 1 - .68*x);
	const d = z / taper;
	// 不同尺度的鬃毛沿弧線匯聚，長短由每束的落筆點決定。
	const q = (x + .75*z - .54*z*z + .07*z*Math.sin(6*x+z*3)) / (1-.54*z);
	const coarse = noise(q*10);
	const strand = noise(q*43 + .3*Math.sin(11*z));
	const hair = noise(q*162 + .3*Math.sin(21*z));
	const texture = .46*coarse + .34*strand + .2*hair;
	const cut = .094 + .025*texture + .022*Math.sin(7*x);
	const edge = clamp((cut-d)*110);
	const ridge = clamp(1-Math.abs(d-cut-.018)*115);
	const glint = clamp(1-Math.abs(d-.019)*150);
	const t = Math.min(d, v*.73) - (.23*texture+.08*hair)*clamp(d*8);
	const tip = mix([255,255,255],[188,156,248],d*10);
	const base = mix([161,89,251],[55,19,119],(t-.08)*3.5);
	const body = mix(base,[14,4,34],(t-.31)*3);
	const lit = mix(body,[251,225,255],clamp((strand+hair*.55-.38)*3)*clamp(1.26-t*2.3+noise(17*v+8*x)*.32));
	const col = mix(mix(lit,tip,edge),[255,255,255],Math.max(glint,ridge*.91));
	const tail = .53 + .18*coarse + .14*strand + .1*hair;
	const baseAlpha = clamp((.72 - v + .07*coarse - .24*x*x)*7)*clamp(dome*8);
	const alpha = clamp(z*510)*clamp((1-v)*16)*Math.max(edge,baseAlpha,clamp((tail-d)*16)*clamp(1.36-d*1.5));
	return [...col,alpha*255];
}

for (const drop of [false,true]) {
	const w = drop ? 512 : 256, h = 1024;
	const raw = Buffer.alloc((w*4+1)*h);
	for (let y=0;y<h;y++) for(let x=0;x<w;x++) {
		const u=(x+.5)/w,v=(y+.5)/h;
		if (drop) {
			const pixel = slashPixel(u,v);
			const offset = y*(w*4+1)+1+4*x;
			for(let c=0;c<4;c++) raw[offset+c]=Math.round(pixel[c]);
			continue;
		}
		const s=v*2-1;
		const belly=Math.sqrt(1-s*s);
		const front=.06+.37*(1-belly);
		const d=(u-front)/(.92*belly);
		const fiber=s*214+1.1*Math.sin(4*d+5*s);
		const hair=noise(fiber)*.16+noise(fiber*.28)*.1+noise(fiber*.063)*.11;
		const t=d-hair*clamp(d*3);
		const a=clamp(d*95)*clamp((.98-t)*5)*clamp(belly*10)*clamp((1-u)*35);
		const base=mix([255,255,255],[237,221,255],t*5);
		const lilac=mix(base,[173,95,255],(t-.13)*4);
		const col=mix(lilac,[22,6,46],(t-.33)*3);
		const i=y*(4*w+1)+1+x*4;
		for(let c=0;c<3;c++) raw[i+c]=Math.round(col[c]);
		raw[i+3]=Math.round(a*255);
	}
	const header=Buffer.alloc(13);
	header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=6;
	writeFileSync(out+"/"+(drop?"drop":"arc")+".png",Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),
		block("IHDR",header),block("IDAT",deflateSync(raw)),block("IEND",Buffer.alloc(0))]));
}
