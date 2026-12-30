import sys; sys.path.insert(0,sys.argv[1]); sys.argv=[sys.argv[0],sys.argv[1]]
from ren import *; import os,json
from concurrent.futures import ProcessPoolExecutor
OUT='art-src/zhangjiao/demon/'; REP={'Head','UpperTorso','LowerTorso','RightUpperLeg'}
ALL=['Head','UpperTorso','LowerTorso']+[s+p for s in('Left','Right') for p in('UpperArm','LowerArm','Hand','UpperLeg','LowerLeg','Foot')]
def bake(n):
    P,U,I=load(n)
    if n in REP: I=np.asarray(Image.open(f'art-src/zhangjiao/zhangjiao-{n}.png').convert('RGB'))
    A=I.astype(float); r,g,b=A[...,0],A[...,1],A[...,2]; pk=A.max(-1); mn=A.min(-1)
    v=np.clip((.7*pk+.3*g)/255,0,1)**1.5*.86
    D=np.stack([22+206*v*v,7+162*v**3,40+247*v],-1).clip(0,255)
    if n=='Head' or n.endswith('Hand'):
        k=((r>=g)&(r>b)&(b>=.36*r)&(g>=.42*r)&(pk>62)).astype(float)
        k=np.asarray(Image.fromarray((k*255).astype('uint8')).filter(__import__('PIL.ImageFilter',fromlist=['x']).GaussianBlur(1.2)))/255.; k=k[...,None]
        D=D*(1-k)+A*k
    if n=='UpperTorso':
        J=json.load(open('docs/ref/zhangjiao-boss/model-drafts.json',encoding='utf-8'))['ZhangJiao Draft v1']; c=np.mean([J[m]['cf'][:3] for m in ALL],0); off=J[n]['cf'][1]-c[1]; z=A.shape[0]
        def e(i,y,x,u,vv,w):
            q=u*P[i,0,1]+vv*P[i,1,1]+w*P[i,2,1]+off; Y,X=y[q>1.22],x[q>1.22]; R,G,B,K=r[Y,X],g[Y,X],b[Y,X],pk[Y,X]
            m=(R>=G)&(R>B)&(B>=.36*R)&(G>=.42*R)&(K>62)|((K>105)&(np.minimum(np.minimum(R,G),B)>.72*K)); D[Y[m],X[m]]=A[Y[m],X[m]]
        raster(U*z-.5,z,z,e)
    if n=='Staff':
        z=A.shape[0]; lo,hi=P[...,1].min(),P[...,1].max(); F=np.zeros((z,z))
        def e(i,y,x,u,vv,w): F[y,x]=(u*P[i,0,1]+vv*P[i,1,1]+w*P[i,2,1]-lo)/(hi-lo)
        raster(U*z-.5,z,z,e); g2=(np.clip((v-.1)/.75,0,1))[...,None]
        shaft=np.array([26,10,52.])+np.array([92,34,150.])*g2; ring=np.array([48,14,96.])+np.array([172,104,150.])*g2
        t=np.clip((F-.70)/.02,0,1)[...,None]; D=shaft*(1-t)+ring*t
        red=(r>1.7*g)&(r>95)&(F>.45)&(F<.72); D[red]=[244,128,255]
        band=(F>.47)&(F<.70)&~red&(r>120); D[band]=D[band]*.55+np.array([128,58,222.])*.55
    if n=='Head':
        z=A.shape[0]; T=U*z-.5
        n3=np.cross(P[:,1]-P[:,0],P[:,2]-P[:,0]); n3/=np.linalg.norm(n3,axis=1)[:,None]+1e-9
        def e(i,y,x,u,vv,w):
            q=u[:,None]*P[i,0]+vv[:,None]*P[i,1]+w[:,None]*P[i,2]
            if q[:,2].mean()>-.3 : return
            px=450-q[:,0]*450; py=350-(q[:,1]+.45)*450
            m=(px>245)&(px<625)&(py>380)&(py<500)&(pk[y,x]>95); D[y[m],x[m]]=A[y[m],x[m]]
            for cx,s in((278,-1),(587,1)):
                t=np.radians(11)*s; dx,dy=px-cx,py-201; a=abs(dx*np.cos(t)-dy*np.sin(t))/88; h=abs(dx*np.sin(t)+dy*np.cos(t))/50
                R=np.hypot(a/.98,h/.95); L=(a/.72)**1.6+(h/.36)**1.3; f=lambda q:(lambda c:c*c*(3-2*c))(np.clip(q,0,1))
                al=f((1-R)*2.2)[:,None]; C=np.array([17,3,32.])+(np.array([132,14,245.])-np.array([17,3,32.]))*f((2.1-L)*.85)[:,None]
                C=C+(np.array([228,116,255.])-C)*f((1.25-L)*1.9)[:,None]; C=C+(255-C)*f((.6-L)*2.2)[:,None]
                D[y,x]=D[y,x]*(1-al)+C*al
        raster(T,z,z,e)
    o=Image.fromarray(D.clip(0,255).astype('uint8')); sz=1024 if (n in REP and n!='RightUpperLeg') or n=='Staff' else 512
    o=o.resize((sz,sz),Image.LANCZOS); o.save(OUT+f'zhangjiao-demon-{n}.png'); return n
if __name__=='__main__':
    os.makedirs(OUT,exist_ok=True)
    with ProcessPoolExecutor(5) as ex: print(list(ex.map(bake,ALL+(['Staff'] if os.path.exists(S0+'tex/Staff.img.zst') else []))))
    J=json.load(open('docs/ref/zhangjiao-boss/model-drafts.json',encoding='utf-8'))['ZhangJiao Draft v1']; Q=[]
    for n in ALL:
        P,U,_=load(n); Q.append((P,U,np.asarray(Image.open(OUT+f'zhangjiao-demon-{n}.png')),np.array(J[n]['cf'][:3])))
    c=np.mean([np.r_[q[3]] for q in Q],0); Q=[(p,u,i,o-c) for p,u,i,o in Q]
    a=view(Q,0,W=700,H=800,c=(0,.2),sc=125); h=view([(Q[0][0],Q[0][1],Q[0][2],0)],0,W=700,H=800,c=(0,-.1),sc=260)
    P,U,_=load('Staff'); k=view([(P,U,np.asarray(Image.open(OUT+'zhangjiao-demon-Staff.png')),0)],0,W=300,H=800,sc=125)
    o=Image.new('RGB',(1700,800)); o.paste(k,(1400,0)); o.paste(a,(0,0)); o.paste(h,(700,0)); o.save(S0+'demon_prev.png')
