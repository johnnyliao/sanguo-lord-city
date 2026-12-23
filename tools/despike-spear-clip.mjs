// node tools/despike-spear-clip.mjs：把 spearClip.ts 裡只跳一格又彈回的關節換成前後兩格的中間值（41～49 格的轉槍不動）。在 build-spear-clip.mjs 之後跑。
import fs from 'fs';
const P='src/client/spearClip.ts';let s=fs.readFileSync(P,'utf8');
const m=s.match(/(CLIP_FRAMES[^=]*=\s*)(\[[\s\S]*\n\])(;)/);const F=eval(m[2]);
const dot=(a,b)=>a.reduce((t,x,i)=>t+x*b[i],0),ang=(a,b)=>2*Math.acos(Math.min(1,Math.abs(dot(a,b))))*57.3;
const get=(f,k)=>F[f].slice(3+4*k,7+4*k);let n=0;
for(let pass=0;pass<4;pass++)for(let k=0;k<16;k++)for(let f=1;f<F.length-1;f++){
 if(k===15&&f>=40&&f<=49)continue;
 const a=get(f-1,k),b=get(f,k),c=get(f+1,k),d=ang(a,b),e=ang(b,c),g=ang(a,c);
 if(d>9&&e>9&&g<0.6*Math.min(d,e)){const q=dot(a,c)<0?-1:1;let r=a.map((x,i)=>x+q*c[i]);const l=Math.hypot(...r);r=r.map(x=>x/l);if(dot(r,a)<0)r=r.map(x=>-x);
  r.forEach((x,i)=>F[f][3+4*k+i]=+x.toFixed(4));n++;console.log('fixed frame',f,'joint',k,Math.round(d))}}
s=s.replace(m[0],()=>m[1]+'[\n'+F.map(r=>'\t['+r.join(', ')+'],').join('\n')+'\n]'+m[3]);fs.writeFileSync(P,s);console.log(n);
