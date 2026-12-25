from pathlib import Path
import subprocess,struct,json,math,base64,ctypes,tempfile
root=Path(__file__).resolve().parents[2]
here=Path(__file__).resolve().parent
png=here/'SaltedFish.png'
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
    subprocess.run([r'C:\Program Files\Google\Chrome\Application\chrome.exe','--headless','--no-first-run','--disable-gpu','--hide-scrollbars','--user-data-dir='+profile,'--window-size=320,1024','--screenshot='+str(png),here.joinpath('SaltedFish.svg').as_uri()],check=True)
raw=subprocess.check_output(['powershell','-NoProfile','-Command',"""
Add-Type -AssemblyName System.Drawing
$i=[Drawing.Bitmap]::new((Resolve-Path 'art-src/salted-fish/SaltedFish.png').Path)
$b=$i.LockBits([Drawing.Rectangle]::new(0,0,320,1024),1,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
$d=New-Object byte[] (320*1024*4)
[Runtime.InteropServices.Marshal]::Copy($b.Scan0,$d,0,$d.Length)
[Console]::OpenStandardOutput().Write($d,0,$d.Length)
"""],cwd=root)
pixels=bytearray(raw)
pixels[::4],pixels[2::4]=raw[2::4],raw[::4]
# Coordinates are in the drawing plane, +Z towards the viewer.
faces=[]
def tri(a,b,c):
    faces.append((a,b,c))
def ring(x,y,w,d,n):
    return [(x+w*math.cos(i*math.tau/n),y,d*math.sin(i*math.tau/n)) for i in range(n)]
def lathe(rows,n):
    rings=[ring(*r,n) for r in rows]
    for top,bot in zip(rings,rings[1:]):
        for i in range(n):
            tri(top[i-1],top[i],bot[i])
            tri(top[i-1],bot[i],bot[i-1])
    for i in range(2,n):
        tri(rings[0][0],rings[0][i],rings[0][i-1])
        tri(rings[-1][0],rings[-1][i-1],rings[-1][i])
def relief(points,peak,depth,edge=0):
    for s in (1,-1):
        for i,p in enumerate(points):
            a,b=(*points[i-1],s*edge),(*p,s*edge)
            if s*( (b[0]-a[0])*(peak[1]-a[1])-(b[1]-a[1])*(peak[0]-a[0]) )>0:a,b=b,a
            tri(a,b,(*peak,s*depth))
def oval(x,y,w,h,n,depth,edge=0):
    relief([(x+w*math.cos(i*math.tau/n),y+h*math.sin(i*math.tau/n)) for i in range(n)],(x,y),depth,edge)
# Round the snout, then join the original hexagonal body without T junctions.
head=[ring(139,61,14,16,12),ring(139,72,26,21,12),ring(139,108,39,25,12)]
for top,bot in zip(head,head[1:]):
    for i in range(12):
        tri(top[i-1],top[i],bot[i])
        tri(top[i-1],bot[i],bot[i-1])
for i in range(2,12):
    tri(head[0][0],head[0][i],head[0][i-1])
a,b=head[-1],ring(138,198,68,39,6)
for i in range(6):
    tri(a[2*i-2],a[2*i-1],b[i-1])
    tri(a[2*i-1],b[i],b[i-1])
    tri(a[2*i-1],a[2*i],b[i])
lathe([(138,198,68,39),(140,302,63,36),(142,444,40,26),(140,641,7,8)],6)
del faces[-8::2]  # remove internal top cap
relief([(191,189),(237,266),(255,314),(222,390),(183,365)],(210,292),13)
for s in (-1,1):
    relief([(140,526),(140+s*74,645),(140+s*34,631),(140,661)],(140+s*26,604),15)
# Slight forward tilt follows the taper of the head. Mirror across Z=0.
eye_normals={}
eye_uv={}
for side in (1,-1):
    def eye(t,i):
        r=22*math.sin(t)
        x,y=r*math.cos(i*math.tau/20),r*math.sin(i*math.tau/20)
        z=11*math.cos(t)
        c,s=math.cos(.34),math.sin(.34)
        point=(141+x,108+y*c-z*s,side*(25+z*c+y*s))
        normal=(x/484,-y*c/484+z*s/121,side*(z*c/121+y*s/484))
        eye_normals[point]=tuple(v/math.hypot(*normal) for v in normal)
        eye_uv[point]=(260+x*52/22,68+y*52/22)
        return point
    pole=eye(0,0)
    prev=None
    for t in (.4,.8,1.16,1.5,1.85,2.3,math.pi):
        row=[eye(t,i) for i in range(20)] if t<math.pi else [eye(t,0)]*20
        for i in range(20):
            j=(i+side)%20
            if not prev: tri(pole,row[j],row[i])
            else:
                tri(prev[i],prev[j],row[i])
                if t<math.pi: tri(prev[j],row[j],row[i])
        prev=row
assert all((x,y,-z) in eye_uv for x,y,z in eye_uv)
for x in (94,186):oval(x,677,39,30,8,29)
relief([(140,621),(172,664),(140,707),(108,664)],(140,664),42,18)
lathe([(140,692,26,26),(140,729,26,26),(140,730,19,19),(140,852,19,19),(140,853,23,23),(140,913,29,29),(140,965,1,1)],4)
charm_start=len(faces)
# Red cord, bow, fish and tassel.
def sheet(a,b,c):
    if (b[0]-a[0])*(c[1]-a[1])>(c[0]-a[0])*(b[1]-a[1]): b,c=c,b
    tri((*a,0),(*b,0),(*c,0))
sheet((187,690),(207,763),(215,763))
sheet((187,690),(215,763),(198,690))
for s in (-1,1):
    sheet((203,728),(203+s*17,718),(203+s*15,737))
oval(209,774,27,21,7,13)
sheet((230,775),(255,758),(251,775))
sheet((230,775),(251,775),(255,792))
relief([(211,790),(224,840),(199,840)],(211,824),10)
# Cross section from the buried skirt to the wine-red bowl.
# Depth, forward travel, closed/open half-height and closed/open half-width.
# Flare the whole lip from its buried root. Leave a thick rim around the
# open bowl, with a 30/70 split in the outer contour's vertical travel.
profile=[(69,0,14,15,17,17),(58,0,15,28,22,23),(51,3,13,36,23,26.5),
         (47,6,9,33,21,25),(48,6,4,25,16,20),(52,3,.45,20,12,16),(57,1,.25,15,9,12)]
def mouth(opening):
    verts=[]
    for y,push,h,H,w,W in profile:
        width=w+(W-w)*opening
        for i in range(16):
            angle=i*math.tau/16
            x=(h+(H-h)*opening)*math.cos(angle)-.4*(H-h)*opening
            # Shift the widest section below the pupils during the gasp.
            span=width*(1-.36*opening*math.cos(angle)*math.sin(angle)**2) if y!=69 else width
            verts.append((139+x,y-push*opening,span*math.sin(angle)))
    return verts+[(139-6*opening,59,0)]
closed,opened=mouth(0),mouth(1)
groups=dict(UpperLip=[],LowerLip=[],MouthInner=[])
for k in range(len(profile)):
    for i in range(16):
        a,b=k*16+i,k*16+(i+1)%16
        group='MouthInner' if k>=5 else ('UpperLip' if i<4 or i>=12 else 'LowerLip')
        if k==len(profile)-1:
            groups[group].append([a,len(closed)-1,b])
        else:
            groups[group].extend([[a,a+16,b],[b,a+16,b+16]])
from collections import Counter
edges=Counter()
for triangles in groups.values():
    for f in triangles:
        for a,b in zip(f,f[1:]+f[:1]): edges[tuple(sorted((a,b)))]+=1
assert all(n==(1 if b<16 else 2) for (a,b),n in edges.items())
body_count=len(faces)
for name,triangles in groups.items():
    for f in triangles: tri(*(opened[i] for i in f))
print(len(faces),'triangles')
positions=[]; normals=[]; uvs=[]
for index,face in enumerate(faces):
    # Swing the cord away from the knuckles without shifting its UVs.
    def position(x,y,z):
        if charm_start<=index<body_count:
            x+=min(46,13+max(0,y-690)*.8)
        return ((x-140)/185,(512-y)/185,z/185)
    vs=[position(*point) for point in face]
    a,b,c=vs
    n=[(b[i]-a[i])*(c[j]-a[j])-(b[j]-a[j])*(c[i]-a[i]) for i,j in [(1,2),(2,0),(0,1)]]
    assert math.hypot(*n)>1e-9
    normals.extend(eye_normals.get(pt,[v/math.hypot(*n) for v in n]) for pt in face)
    positions.extend(vs)
    for pt in face:
        x,y=eye_uv.get(pt,pt[:2])
        if index>=body_count:
            x,y=(268 if index>=len(faces)-len(groups['MouthInner']) else 230),150
        uvs.append((x/320,y/1024))
blob=bytearray()
views=[]; access=[]
def append(data):
    views.append(dict(buffer=0,byteOffset=len(blob),byteLength=len(data)))
    blob.extend(data)
    blob.extend(bytes(-len(blob)%4))
for arr in [positions,normals,uvs]:
    dim=len(arr[0])
    access.append(dict(bufferView=len(views),componentType=5126,count=len(arr),type='VEC'+str(dim),min=list(map(min,zip(*arr))),max=list(map(max,zip(*arr)))))
    append(b''.join(struct.pack('<'+'f'*dim,*v) for v in arr))
append(png.read_bytes())
g=dict(asset=dict(version='2.0'),scene=0,scenes=[dict(nodes=[0])],nodes=[dict(name='SaltedFish',mesh=0)],meshes=[dict(name='SaltedFish',primitives=[dict(attributes=dict(POSITION=0,NORMAL=1,TEXCOORD_0=2),material=0)])],materials=[dict(doubleSided=True,pbrMetallicRoughness=dict(baseColorTexture=dict(index=0),metallicFactor=0,roughnessFactor=.72))],textures=[dict(source=0)],images=[dict(bufferView=3,mimeType='image/png')],buffers=[dict(byteLength=len(blob))],bufferViews=views,accessors=access)
header=json.dumps(g).encode()
header+=b' '*(-len(header)%4)
(here/'SaltedFish.glb').write_bytes(struct.pack('<4s4I',b'glTF',2,28+len(header)+len(blob),len(header),0x4e4f534a)+header+struct.pack('<I4s',len(blob),b'BIN\0')+blob)
# Studio preview, without publishing a Roblox asset.
z=ctypes.CDLL(r'C:\Program Files\Git\mingw64\bin\libzstd.dll')
def pack(data):
    out=ctypes.create_string_buffer(len(data)+1024)
    size=z.ZSTD_compress(out,len(out),bytes(data),len(data),15)
    assert 0<size<=len(out)
    return base64.b64encode(out[:size]).decode()
body=b''.join(blob[v['byteOffset']:v['byteOffset']+body_count*3*d] for v,d in zip(views,[12,12,8]))
def local_points(points):
    return [[round((x-139)/185,7),round((60-y)/185,7),round(z/185,7)] for x,y,z in points]
data=dict(mesh=pack(body),pixels=pack(pixels),mouth=dict(closed=local_points(closed),opened=local_points(opened),groups=groups))
(root/'src/client/SaltedFishPreview.model.json').write_text(json.dumps(dict(className='StringValue',properties=dict(Value=json.dumps(data))),indent=2)+'\n')
