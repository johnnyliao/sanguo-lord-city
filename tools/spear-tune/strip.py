"""Pose strips of one clip: python strip.py clip.json out.png f0 f1 ... (rear three-quarter, right side, front)"""
import sys,json,math
from PIL import Image,ImageDraw
import importlib.util,os
src=open(os.path.join(os.path.dirname(__file__),'sheet.py'),encoding='utf8').read().split("sets=[")[0]
exec(src)
W,H,K=250,250,14
def view(p,side):
    a=math.radians([25,90,180][side]); x,y,z=p; X=x*math.cos(a)-z*math.sin(a); Z=x*math.sin(a)+z*math.cos(a); e=math.radians(18)
    return X,y*math.cos(e)-Z*math.sin(e),y*math.sin(e)+Z*math.cos(e)
D=json.load(open(sys.argv[1])); fr=[float(v) for v in sys.argv[3:]]
im=Image.new('RGB',(W*len(fr),H*3))
for r in range(3):
    for c,f in enumerate(fr):
        cell=Image.new('RGB',(W,H),(240,243,246)); d=ImageDraw.Draw(cell); draw(d,D[round(f*3)],0,0,r); d.text((6,6),f"f{f:g}",fill=(0,0,0)); im.paste(cell,(c*W,r*H))
im.save(sys.argv[2])
