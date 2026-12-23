"""Run after npm.cmd run build from the city root. Bake local PNGs only."""
import base64, struct, zlib
import argparse, json, subprocess, sys, time, re, os
from collections import Counter
from pathlib import Path
from qa_studio import Studio

OUT = Path("art-src/mutation/heads")
def png(path,w,h,rgba):
    rows=b"".join(b"\x00"+rgba[y*w*4:(y+1)*w*4] for y in range(h))
    def chunk(t,d):
        return struct.pack(">I",len(d))+t+d+struct.pack(">I",zlib.crc32(t+d))
    path.write_bytes(b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",w,h,8,6,0,0,0))+chunk(b"IDAT",zlib.compress(rows,9))+chunk(b"IEND",b""))

def section(name, begin, end):
    text = Path("out/client", name+".luau").read_text(encoding="utf8")
    i = text.index(begin)
    return text[i:text.index(end, i)]

def bake(studio, uid, names):
    atlas = dict(re.findall(r'\["(rbxassetid://\d+)", "(rbxassetid://\d+)"\]', Path("src/client/silverAtlas.ts").read_text(encoding="utf8")))
    assert len(atlas)>15
    common = section("silverLook","local assets =", "local function request(")
    common += section("demonHead","local function regrade(", "local function shadeWarriorHead(")
    common += section("mutationEyes","local fits =", "\nreturn {")
    common += """
local http=game:GetService("HttpService")
local enc=game:GetService("EncodingService")
local output={}
local function save(image,name)
 local pixels=image:ReadPixelsBuffer(Vector2.zero,image.Size)
 table.insert(output,buffer.tostring(enc:Base64Encode(pixels)))
end
"""
    def run(code):
        result=studio.rpc("tools/call",dict(name="execute_luau", arguments=dict(studio_id=uid,datamodel_type="Edit",code=code)))
        return result["content"][0]["text"]
    data=json.loads(run("""local result={}
for _,m in game.ServerStorage.Avatars:GetChildren() do
 if not m.Name:match("^xiaobing") then
 for _,n in {"Head","TigerPelt","FaceMask"} do
 local p=m:FindFirstChild(n,true)
 if p and p:IsA("MeshPart") then result[m.Name.."_"..n]={p.MeshId,p.TextureID} end
 end end end
return game.HttpService:JSONEncode(result)"""))
    manifest={}
    for key,(mesh,tex) in data.items():
        char,part=key.split("_")
        uri=atlas.get(mesh) or tex
        assert uri,key
        manifest[key]=dict(mesh=mesh,uri=uri)
    assert len(manifest)==17
    (OUT/"sources.json").write_text(json.dumps(manifest,indent=2,sort_keys=True)+"\n")
    for key,info in sorted(manifest.items()):
        char,part=key.split("_")
        if names and char not in names: continue
        if all((OUT/(key+"_"+f+".png")).exists() for f in ("silver","gold","thunder","demon")):continue
        args=json.dumps([key,info["mesh"],info["uri"],part,char])
        result=run(common+f'\nlocal key,mesh,uri,part,char=unpack(http:JSONDecode([=[{args}]=]))\n'+"""
local robes=table.find({"zhugeliang","simayi","daqiao","xiaoqiao","zhenji","zhouyu"},char)
local batch={jobs={1,2,3,4}}
for _,finish in {"silver","gold","thunder","demon"} do
 local shader=nil
 if finish=="demon" and not robes then shader=function(img) regrade(img,part=="Head") end end
 local image=assert(metalMap(uri,true,finish,batch,shader),key)
 if (finish=="thunder" or finish=="demon") and fits[uri] then
  local glow=assert(paintEyes(image,mesh,uri,finish=="demon"),"eye projection failed")
  glow.surface:Destroy()
  glow.mask:Destroy()
 end
 save(image,key.."_"..finish)
 image:Destroy()
end
_G.LordCityBake=table.concat(output)
return tostring(#_G.LordCityBake)
""")
        if result!="1398112":raise RuntimeError(result[:500])
        data="".join(run(f'return _G.LordCityBake:sub({i+1},{i+99000})') for i in range(0,1398112,99000))
        run('_G.LordCityBake=nil return "done"')
        for i,finish in enumerate(("silver","gold","thunder","demon")):
            rgba=base64.b64decode(data[i*349528:(i+1)*349528],validate=True)
            assert len(rgba)==262144
            png(OUT/(key+"_"+finish+".png"),256,256,rgba)
        print(key,"OK",flush=True)

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("names",nargs="*")
    args=parser.parse_args()
    OUT.mkdir(parents=True,exist_ok=True)
    s=Studio(90)
    try:
        if os.getenv("STUDIO_MCP"):
            s.process=subprocess.Popen([os.environ["STUDIO_MCP"]],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,encoding="utf8")
            s.rpc("initialize",dict(protocolVersion="2025-03-26",capabilities={},clientInfo=dict(name="qa",version="2")))
            s.rpc("notifications/initialized",{},True)
        else:s.connect()
        for i in range(3):
            time.sleep(3)
            targets=[v for v in s.call(Counter(),"list_roblox_studios")["studios"] if (v.get("file") == "lord-city.rbxl" or v.get("placeId") == 93066359830413) and v["mode"]=="Edit"]
            if targets:break
        assert len(targets)==1
        bake(s,targets[0]["id"],args.names)
    finally:
        s.close()
