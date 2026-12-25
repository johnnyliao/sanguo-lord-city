import pathlib,base64,itertools,struct,time
d=pathlib.Path.cwd()
studio,=[s for s in json.loads(ls["content"][0]["text"])["studios"] if s["file"]=="lord-city.rbxl"]
assert studio["mode"]=="Edit","Stop Play first."
sid=studio["id"]
def run(code,kind="Client"):
 r=call("execute_luau",studio_id=sid,datamodel_type=kind,code=code)
 result=r["content"][0]["text"]
 if r.get("isError"): raise RuntimeError(result[:350])
 return result
art=d.parent.parent/'sanguo-battle-soccer/art-src/east-wind'
raw=sp.check_output(["powershell.exe","-NoProfile","-Command",r"""
Add-Type -AssemblyName System.Drawing
$b=[Drawing.Bitmap]::FromFile((Resolve-Path '../../sanguo-battle-soccer/art-src/east-wind/EastWind.png').Path)
$p=$b.LockBits([Drawing.Rectangle]::new(0,0,512,512),1,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
$a=New-Object byte[] 1048576
[Runtime.InteropServices.Marshal]::Copy($p.Scan0,$a,0,$a.Length)
$b.UnlockBits($p)
$b.Dispose()
[Console]::OpenStandardOutput().Write($a,0,$a.Length)
"""])
assert len(raw)==1048576
rgba=bytes(v for b,g,r,a in struct.iter_unpack('4B',raw) for v in (r,g,b,a))
def enc(b):return base64.b64encode(b).decode()
data=enc(b''.join(struct.pack('<H',len(list(it)))+pix for pix,it in itertools.groupby(rgba[i:i+4] for i in range(0,len(rgba),4))))
f=open(art/'EastWind.glb','rb')
f.seek(12)
j=json.loads(f.read(struct.unpack('<I',f.read(4))[0]+4)[4:])
f.read(8)
b=f.read()
def arr(i,n):
 a=j['accessors'][i]; v=j['bufferViews'][a['bufferView']]
 return struct.iter_unpack('<%df'%n,b[v.get('byteOffset',0):][:a['count']*n*4])
geo=enc(b''.join(struct.pack('<5f',*v,*u) for i in (0,3) for v,u in zip(arr(i,3),arr(i+2,2))))

r=call("start_stop_play",studio_id=sid,is_start=True)
assert not r.get("isError"),r
time.sleep(3)
print(run("""
local ps=game.Players
local p=ps:GetPlayers()[1] or ps.PlayerAdded:Wait()
assert(#ps:GetPlayers()==1)
local service=require(game.ServerScriptService.TS.fieldCombatService)
local deadline=os.clock()+12
repeat task.wait(.1) until (p.Character and p:GetAttribute("FieldArm")) or os.clock()>deadline
service.setTrialArm(p,"fan_1")
return p:GetAttribute("FieldArm")
""","Server"))
for i in range(0,len(data),100000):
 run(('_G.EastWindData="" ' if i==0 else '')+'_G.EastWindData ..= "'+data[i:i+100000]+'" return #_G.EastWindData')
s=(d/'eastwind-play.lua').read_text().replace('GEODATA',geo).replace('NFRONT','506').replace('NROTOR','90')
print(run(s))
