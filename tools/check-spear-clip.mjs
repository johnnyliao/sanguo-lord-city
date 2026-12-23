import fs from 'fs';const s=fs.readFileSync(process.argv[2],'utf8');
const J=eval(s.match(/CLIP_JOINTS[^=]*=\s*(\[[^\]]*\])/)[1]);const F=eval(s.match(/CLIP_FRAMES[^=]*=\s*(\[[\s\S]*?\n\]|\[[\s\S]*\]);/)[1]);
console.log(F.length,F[0].length);const N=[...J,'Spear'];
const ang=(a,b,k)=>{let d=0;for(let i=0;i<4;i++)d+=a[3+k*4+i]*b[3+k*4+i];return 2*Math.acos(Math.min(1,Math.abs(d)))*57.3};
console.log('deg per frame, joints with jump>35 | spikes (a-b,b-c big, a-c small)');
for(let f=1;f<F.length;f++){const o=[],p=[];N.forEach((n,k)=>{const d=ang(F[f-1],F[f],k);if(d>35)o.push(n+Math.round(d));if(f<F.length-1){const e=ang(F[f],F[f+1],k),g=ang(F[f-1],F[f+1],k);if(d>12&&e>12&&g<0.5*Math.min(d,e))p.push(n+Math.round(d))}});if(o.length||p.length)console.log(f,o.join(' '),'|',p.join(' '))}
