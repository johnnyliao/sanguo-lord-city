import fs from 'fs';const s=fs.readFileSync(process.argv[2],'utf8');const F=eval(s.match(/CLIP_FRAMES[^=]*=\s*(\[[\s\S]*\n\]);/)[1]);
const q=(f,k)=>F[f].slice(3+4*k,7+4*k),mul=(a,b)=>[a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
const rot=(Q,v)=>{const r=mul(mul(Q,[...v,0]),[-Q[0],-Q[1],-Q[2],Q[3]]);return r.slice(0,3)};const D=57.3,r=x=>Math.round(x);
console.log('f  offY offZ | torsoYaw leanFromVertical | RupperArmElev RforearmElev | LupperElev LforearmElev | Rthigh Rshin Lthigh Lshin (deg off vertical) | tipY');
for(const f of [2,6,10,12,17,21,28,33,37,40,42,45,48,50,51,52,54,58,62,66,80]){const R=q(f,0),U=mul(R,q(f,1)),up=rot(U,[0,1,0]),fw=rot(U,[0,0,-1]);
const el=v=>r(Math.asin(Math.max(-1,Math.min(1,v[1])))*D),dn=[0,-1,0],off=v=>r(Math.acos(-v[1])*D);
const ra=mul(U,q(f,3)),rf=mul(ra,q(f,4)),rh=mul(rf,q(f,5)),la=mul(U,q(f,6)),lf=mul(la,q(f,7)),rt=mul(R,q(f,9)),rs=mul(rt,q(f,10)),lt=mul(R,q(f,12)),ls=mul(lt,q(f,13));
console.log(f,F[f][1].toFixed(2),F[f][2].toFixed(2),'|',r(Math.atan2(-fw[0],-fw[2])*D),r(Math.acos(up[1])*D),'|',el(rot(ra,dn)),el(rot(rf,dn)),'|',el(rot(la,dn)),el(rot(lf,dn)),'|',off(rot(rt,dn)),off(rot(rs,dn)),off(rot(lt,dn)),off(rot(ls,dn)),'|',rot(mul(rh,q(f,15)),[0,0,-1]).map(x=>x.toFixed(1)).join(','))}
