"""Real-time preview: python gif.py clip.json out.gif (left: rear three-quarter, right: from the right side)
One stroke in slow motion: python gif.py clip.json out.gif first last slow
Another move: --labels labels.json, {"names": [[0, "text shown from this frame"], ...], "hits": [7, ...]}"""
import os,sys,json,math
src=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'sheet.py'),encoding='utf8').read().split("sets=[")[0]
exec(src)
from PIL import ImageFont
labels=None
if '--labels' in sys.argv:
    i=sys.argv.index('--labels'); labels=json.load(open(sys.argv[i+1],encoding='utf8')); del sys.argv[i:i+2]
W,H,K=440,440,25
def view(p,side):
    a=math.radians([25,90][side]); x,y,z=p; X=x*math.cos(a)-z*math.sin(a); Z=x*math.sin(a)+z*math.cos(a); e=math.radians(16)
    return X-(2.2 if side else 1),y*math.cos(e)-Z*math.sin(e)-1,y*math.sin(e)+Z*math.cos(e)
D=json.load(open(sys.argv[1])); names=[(0,'1  踏步直刺'),(20,'2  連刺兩下'),(41,'3  轉身橫掃'),(61,'4  由下挑起'),(79,'5  躍起下刺' if 'stab' in os.path.basename(sys.argv[2]) else '5  迴旋砸地')]; hits={7,27,33,51,69,94}
if 'charge1' in sys.argv[2]: names=[(0,'蓄力中…'),(30,'第 1 階  3 連刺'),(46,'收槍')]; hits={33,38,43}
if 'charge2' in sys.argv[2]: names=[(0,'蓄力中…'),(28,'蓄滿！'),(31,'第 2 階  7 連刺'),(59,'踏步轉身橫掃'),(77,'收槍')]; hits={33,37,41,45,49,53,57,70}
if labels: names,hits=labels['names'],set(labels['hits'])
FONTS=['C:/Windows/Fonts/msjhbd.ttc','/System/Library/Fonts/PingFang.ttc','/System/Library/Fonts/STHeiti Medium.ttc','/System/Library/Fonts/Hiragino Sans GB.ttc']
font=next((ImageFont.truetype(p,24) for p in FONTS if os.path.exists(p)),None) or ImageFont.load_default(24); out=[]
a0,a1,slow=(int(sys.argv[3]),int(sys.argv[4]),float(sys.argv[5])) if len(sys.argv)>5 else (0,len(D)//3,1)
for f in range(a0,a1+1):
    im=Image.new('RGB',(W*2,H),(240,243,246))
    for s in (0,1):
        c=Image.new('RGB',(W,H),(240,243,246)); draw(ImageDraw.Draw(c),D[f*3],0,0,s); im.paste(c,(s*W,0))
    d=ImageDraw.Draw(im); d.text((14,10),[n for a,n in names if f>=a][-1],font=font,fill=(20,30,50))
    if any(0<=f-h<=2 for h in hits): d.text((W*2-90,10),'命中',font=font,fill=(220,40,20))
    # the held pose lasts as long as the button
    out+=[im.quantize(64)]*(10 if f==29 and 'charge2' in sys.argv[2] else 1)
out[0].save(sys.argv[2],save_all=True,append_images=out[1:],duration=[int(33*slow)]*(len(out)-1)+[500],loop=0,optimize=False)
