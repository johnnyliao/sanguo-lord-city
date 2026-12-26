from pathlib import Path
import subprocess,struct,json,math,base64,ctypes,tempfile
root=Path(__file__).resolve().parents[2]
here=Path(__file__).resolve().parent
png=here/'CarrotSpear.png'
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
    subprocess.run([r'C:\Program Files\Google\Chrome\Application\chrome.exe','--headless','--no-first-run','--disable-gpu','--hide-scrollbars','--user-data-dir='+profile,'--window-size=512,1024','--screenshot='+str(png),here.joinpath('CarrotSpear.svg').as_uri()],check=True)
raw=subprocess.check_output(['powershell','-NoProfile','-Command',"""
Add-Type -AssemblyName System.Drawing
$i=[Drawing.Bitmap]::new((Resolve-Path 'art-src/carrot-spear/CarrotSpear.png').Path)
$b=$i.LockBits([Drawing.Rectangle]::new(0,0,512,1024),1,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
$d=New-Object byte[] (512*1024*4)
[Runtime.InteropServices.Marshal]::Copy($b.Scan0,$d,0,$d.Length)
[Console]::OpenStandardOutput().Write($d,0,$d.Length)
"""],cwd=root)
pixels=bytearray(raw)
pixels[::4],pixels[2::4]=raw[2::4],raw[::4]
# Coordinates are in the drawing plane, +Z towards the viewer.
faces=[]
def tri(a,b,c,uv):
    faces.append(((a,b,c),uv))

def lathe(rows,n,uv,x=130):
    rings=[[(x+r*math.sin(i*2*math.pi/n),y,r*math.cos(i*2*math.pi/n)) for i in range(n)] for y,r in rows]
    for top,bottom in zip(rings,rings[1:]):
        for i in range(n):
            a,b,c,d=top[i-1],top[i],bottom[i],bottom[i-1]
            if a!=b: tri(a,d,b,uv)
            if c!=d: tri(b,d,c,uv)

def gem(points,peak,uv,edge=0):
    for sign in [-1,1]:
        p=(*peak[:2],sign*peak[2])
        for i,(x,y) in enumerate(points):
            rim=edge if callable(edge) else lambda y:edge
            a=(*points[i-1],rim(points[i-1][1])*sign)
            b=(x,y,rim(y)*sign)
            if sign==1: tri(b,a,p,uv)
            else: tri(a,b,p,uv)

def gold(t,b):
    return lambda x,y,z:(360,178+64*(y-t)/(b-t))

def red(x,y,z): return (350,295)
def dark(x,y,z): return (291,457)
def leaf(x,y,z): return (350,8+(y-228)*1.05)
lathe([(12,0),(122,34),(237,60),(270,64),(325,0)],6,lambda x,y,z:(x,y))
# Five creased leaves, on both faces.
for s in [-1,1]:
    def point(x,y): return (130+s*x,y)
    for outline,peak,depth in [
        ([(0,343),(15,271),(46,247),(97,240),(53,310)],(42,275,47),0),
        ([(0,351),(12,289),(63,264),(105,286),(54,322)],(53,295,72),lambda y:42 if y==289 else 0)]:
        pts=[point(*p) for p in outline]
        gem(pts[::s],(*point(*peak[:2]),peak[2]),leaf,depth)
gem([(130,226),(154,275),(130,345),(106,275)],(130,269,86),leaf,lambda y:35 if y==345 else 65)
lathe([(313,0),(336,46),(357,43),(367,21),(405,25),(409,0)],6,gold(313,409))
def diamond(x,y,w,h):
    return [(x,y-h),(x+w,y),(x,y+h),(x-w,y)]
gem(diamond(130,346,22,27),(130,346,58),gold(319,373),39)
gem(diamond(130,346,14,18),(130,346,68),red,49)
# Unwrap the shaft around its circumference so the green ribbon spirals continuously.
for i in range(6):
    def shaft(j,y):
        angle=j*math.pi/3
        return (130+17*math.sin(angle),y,17*math.cos(angle))
    a,b,c,d=[shaft(j,y) for j,y in [(i,400),(i+1,400),(i+1,930),(i,930)]]
    # The wrap tile uses a vertical phase shift for each face.
    phase={a:i,b:i+1,c:i+1,d:i}
    def uv(x,y,z,phase=phase): return (120, y-16*phase[x,y,z])
    tri(a,d,b,uv)
    tri(b,d,c,uv)
for y in [838,902]:
    lathe([(y,16),(y+4,27),(y+18,27),(y+22,16)],4,gold(y,y+22))
gem(diamond(130,959,34,53),(130,959,17),lambda x,y,z:(370+(x-130)*1.23,590+(y-959)*1.24))
# Red Hare pendant.
lathe([(334,0),(349,10),(395,4)],4,red,177)
for s in [-1,1]:
    x=184+s*16
    gem([(x-10,409),(x+s*7,377),(x+10,409)],(x,397,14),red)
gem([(191,390),(223,404),(237,413),(227,421),(241,437),(193,444)],(214,419,15),dark)
gem([(184+35*math.sin(i*math.pi/6),424-34*math.cos(i*math.pi/6)) for i in range(12)],
    (184,424,26),lambda x,y,z:(370+1.8*(x-184),430+1.8*(y-424)))
lathe([(450,0),(459,10),(467,5)],4,gold(450,467),184)
lathe([(464,5),(501,15),(501,0)],4,red,184)
print(len(faces),'triangles')
assert len(faces)<=300
def geometry(mid=None):
    positions=[]; normals=[]; uvs=[]
    for face,uv in faces:
        vs=[((x-130)*.0075,4.83-(y-12)*.0075 if mid is None else (mid-y)*.0075,z*.0075) for x,y,z in face]
        a,b,c=vs
        n=[(b[i]-a[i])*(c[j]-a[j])-(b[j]-a[j])*(c[i]-a[i]) for i,j in [(1,2),(2,0),(0,1)]]
        assert math.hypot(*n)>1e-9
        normals.extend([[v/math.hypot(*n) for v in n]]*3)
        positions.extend(vs)
        for pt in face:
            x,y=uv(*pt)
            assert 0<x<512 and 0<y<1024
            uvs.append((x/512,y/1024))
    return positions,normals,uvs

positions,normals,uvs=geometry()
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
g=dict(asset=dict(version='2.0'),scene=0,scenes=[dict(nodes=[0])],nodes=[dict(name='CarrotSpear',mesh=0)],meshes=[dict(name='CarrotSpear',primitives=[dict(attributes=dict(POSITION=0,NORMAL=1,TEXCOORD_0=2),material=0)])],materials=[dict(doubleSided=True,pbrMetallicRoughness=dict(baseColorTexture=dict(index=0),metallicFactor=0,roughnessFactor=.72))],textures=[dict(source=0)],images=[dict(bufferView=3,mimeType='image/png')],buffers=[dict(byteLength=len(blob))],bufferViews=views,accessors=access)
header=json.dumps(g).encode()
header+=b' '*(-len(header)%4)
(here/'CarrotSpear.glb').write_bytes(struct.pack('<4s4I',b'glTF',2,28+len(header)+len(blob),len(header),0x4e4f534a)+header+struct.pack('<I4s',len(blob),b'BIN\0')+blob)
# Studio preview, without publishing a Roblox asset.
z=ctypes.CDLL(r'C:\Program Files\Git\mingw64\bin\libzstd.dll')
def pack(data):
    out=ctypes.create_string_buffer(len(data)+1024)
    size=z.ZSTD_compress(out,len(out),bytes(data),len(data),15)
    assert 0<size<=len(out)
    return base64.b64encode(out[:size]).decode()
# Keep the runtime mesh origin at its bounding box center, independent of import behavior.
center=[(min(axis)+max(axis))/2 for axis in zip(*positions)]
for i,point in enumerate(positions):
    struct.pack_into('<3f',blob,12*i,*(a-b for a,b in zip(point,center)))
# Ultimate: a plump root and a radial crown. The tip is +Y, like the lance.
faces.clear()
lathe([(12,0),(115,32),(213,56),(267,62),(294,52),(309,0)],10,lambda x,y,z:(x,min(y,291)))
def greens(x,y,z): return (350,144-(y-283)*.93)
def sprout(angle,spread,height,width):
    def point(r,y,t):
        return (130+r*math.sin(angle)+t*math.cos(angle),y,r*math.cos(angle)-t*math.sin(angle))
    rim=[point(0,283,0),point(spread*.55,height-52,-width),point(spread,height,0),point(spread*.55,height-52,width)]
    for side in [-1,1]:
        peak=point(spread*.55+side*13,height-46,0)
        for i in range(4):
            tri(rim[i],rim[(i-side)%4],peak,greens)
for i in range(6):
    sprout(i*math.pi/3,86,370 if i%2 else 388,30)
for i in range(3):
    sprout(i*2*math.pi/3,30,421,23)
drop=geometry((12+421)/2)
assert len(faces)==152
print(len(faces),'ultimate triangles')
drop_bytes=b''.join(struct.pack('<'+'f'*len(v),*v) for arr in drop for v in arr)
data=dict(drop=pack(drop_bytes),mesh=pack(blob[:len(positions)*32]),pixels=pack(pixels),center=center)
(root/'src/client/CarrotSpearPreview.model.json').write_text(json.dumps(dict(className='StringValue',properties=dict(Value=json.dumps(data))),indent=2)+'\n')
