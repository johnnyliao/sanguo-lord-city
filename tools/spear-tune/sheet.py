"""Contact sheet of clip frames: python sheet.py before.json after.json out.png (json from dump.mjs)"""
import json,sys,math
from PIL import Image,ImageDraw
SIZE=dict(Root=(2,.4,1),Waist=(2,1.6,1),Neck=(1.2,1.2,1.2),Shoulder=(1,1.169,1),Elbow=(1,1.052,1),Wrist=(1,.3,1),Hip=(1,1.217,1),Knee=(1,1.193,1),Ankle=(1,.3,1))
COL=dict(Root=(40,90,170),Waist=(60,120,210),Neck=(245,205,60),RightShoulder=(200,50,50),RightElbow=(225,90,80),RightWrist=(250,140,120),LeftShoulder=(50,160,70),LeftElbow=(90,190,100),LeftWrist=(150,220,140),RightHip=(230,130,30),RightKnee=(240,165,70),RightAnkle=(250,200,120),LeftHip=(130,70,180),LeftKnee=(160,110,205),LeftAnkle=(195,160,230))
def rot(q,v):
    x,y,z,w=q; t=(2*(y*v[2]-z*v[1]),2*(z*v[0]-x*v[2]),2*(x*v[1]-y*v[0]))
    return (v[0]+w*t[0]+y*t[2]-z*t[1],v[1]+w*t[1]+z*t[0]-x*t[2],v[2]+w*t[2]+x*t[1]-y*t[0])
W,H,K=300,300,17
def view(p,side):
    a=math.radians(35 if side==0 else 90) # rear three-quarter / from the right side
    x,y,z=p; X=x*math.cos(a)-z*math.sin(a); Z=x*math.sin(a)+z*math.cos(a); e=math.radians(15)
    return X,y*math.cos(e)-Z*math.sin(e),y*math.sin(e)+Z*math.cos(e)
def draw(d,o,ox,oy,side):
    s=lambda p:(ox+W*.40+view(p,side)[0]*K,oy+H*.66-view(p,side)[1]*K)
    for g in range(-12,13,3):
        d.line([s((g,-3,-12)),s((g,-3,6))],fill=(205,210,215)); 
        if g<=6: d.line([s((-12,-3,g)),s((12,-3,g))],fill=(205,210,215))
    F=[]
    for n,b in o['parts'].items():
        k=[v*.5 for v in SIZE.get(n) or SIZE[n.replace('Right','').replace('Left','')]]; 
        for ax in range(3):
            for sg in (-1,1):
                u,v=[i for i in range(3) if i!=ax]; pts=[]
                for a,c in((-1,-1),(1,-1),(1,1),(-1,1)):
                    l=[0,0,0]; l[ax]=sg*k[ax]; l[u]=a*k[u]; l[v]=c*k[v]; q=rot(b['q'],l); pts.append(tuple(q[i]+b['p'][i] for i in range(3)))
                F.append((sum(view(p,side)[2] for p in pts)/4,pts,COL[n],(.75,1,.88)[ax]))
    A,B=o['butt'],o['tip']
    for i in range(24):
        a=[A[j]+(B[j]-A[j])*i/24 for j in range(3)]; b=[A[j]+(B[j]-A[j])*(i+1)/24 for j in range(3)]
        F.append(((view(a,side)[2]+view(b,side)[2])/2,[a,b],(230,60,20) if i>19 else (60,40,30),1))
    for _,pts,c,m in sorted(F,key=lambda f:f[0]):
        c=tuple(int(v*m) for v in c)
        if len(pts)==2: d.line([s(p) for p in pts],fill=c,width=5)
        else: d.polygon([s(p) for p in pts],fill=c,outline=tuple(int(v*.6) for v in c))
sets=[json.load(open(f)) for f in sys.argv[1:3]]; fr=[0,1.3333,2.6667,4,5.3333,6.3333,7.3333,9,10.3333,12]
im=Image.new('RGB',(W*len(fr)//1,H*4),(240,243,246)); d=ImageDraw.Draw(im)
for r in range(4):
    for c,f in enumerate(fr):
        cell=Image.new('RGB',(W,H),(240,243,246)); dd=ImageDraw.Draw(cell); draw(dd,sets[r%2][round(f*3)],0,0,r//2)
        dd.text((6,6),f"{'BEFORE' if r%2==0 else 'AFTER'} f{f:.1f} {'rear' if r<2 else 'side'}",fill=(0,0,0)); im.paste(cell,(c*W,r*H))
im.save(sys.argv[3])
