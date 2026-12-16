import {deflateSync} from 'node:zlib';import {writeFileSync} from 'node:fs';
const W=1024,raw=Buffer.alloc((W*3+1)*W);
for(let y=0;y<W;y++){raw[y*(W*3+1)]=0;for(let x=0;x<W;x++){
const n=Math.sin(x*0.09)*Math.sin(y*0.09)*1.5+((x*7+y*13)%5)*0.3;
const o=y*(W*3+1)+1+x*3;raw[o]=Math.round(20+n);raw[o+1]=Math.round(19+n);raw[o+2]=Math.round(25+n);}}
const t=new Int32Array(256).map((_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c});
const crc=b=>{let c=-1;for(const v of b)c=t[(c^v)&255]^(c>>>8);return (c^-1)>>>0};
const ch=(ty,d)=>{const l=Buffer.alloc(4);l.writeUInt32BE(d.length);const td=Buffer.concat([Buffer.from(ty),d]);const c=Buffer.alloc(4);c.writeUInt32BE(crc(td));return Buffer.concat([l,td,c])};
const ih=Buffer.alloc(13);ih.writeUInt32BE(W,0);ih.writeUInt32BE(W,4);ih[8]=8;ih[9]=2;
writeFileSync('skirt_plain.png',Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),ch('IHDR',ih),ch('IDAT',deflateSync(raw)),ch('IEND',Buffer.alloc(0))]));
