"""Bake the gold sample, or use --all to rebuild all mutation body maps from Studio."""
from pathlib import Path
import runpy, math, json
png = runpy.run_path(str(Path(__file__).with_name("bake-heads.py")))["png"]
root = Path("art-src/mutation/gold-zhaoyun")
N = 256

def bake(name, b, output=root, variants=False):
    assert len(b) == N*N*4
    y = [(b[i]*.26+b[i+1]*.62+b[i+2]*.12)/255 for i in range(0,len(b),4)]
    def clamp(x):
        return min(1.,max(0.,x))
    def sample(x,t):
        return y[min(N-1,max(0,t))*N+min(N-1,max(x,0))]
    maps = {k:bytearray() for k in ("Color","Metalness","Roughness","Normal")}
    if variants:
        for key in ("Silver", "Thunder", "Demon"):
            maps[key] = bytearray()
    for i,v in enumerate(y):
        x,t = i%N,i//N
        dx = sample(x-1,t)-sample(x+1,t)
        dy = sample(x,t+1)-sample(x,t-1)
        local = (sample(x-3,t)+sample(x+3,t)+sample(x,t-3)+sample(x,t+3))*.25
        relief = v-local
        h = clamp(.09+.98*v+.45*relief)
        edge = clamp(relief*2.3+(dx+dy)*.35)
        shine = clamp((h-.62)*1.7+edge*.55)
        r = 69+186*clamp(h*1.62+edge*.3)
        g = 31+176*h+40*shine
        blue = 5+63*h+102*shine**2
        metal = int(153+95*clamp(.2+h+relief))
        rough = int(165-118*clamp(h+.95*relief+edge*.3))
        z = .78
        k = 127/math.sqrt(dx*dx+dy*dy+z*z)
        maps["Color"].extend((int(r),int(g),int(blue),255))
        maps["Metalness"].extend((metal,metal,metal,255))
        maps["Roughness"].extend((rough,rough,rough,255))
        maps["Normal"].extend((round(128+k*dx),round(128+k*dy),round(128+k*z),255))
        if variants:
            # Preserve common engraved relief, with different shadow and ridge hues.
            v = clamp(h + .18*edge)
            maps["Silver"].extend((int(32+221*v),int(43+212*v),int(56+199*v),255))
            maps["Thunder"].extend((int(10+245*v**2.4),int(32+223*v),int(94+161*clamp(v*1.55)),255))
            maps["Demon"].extend((int(17+127*v**2),int(6+70*v**3),int(34+186*v),255))
    for key,data in maps.items():
        if variants and name.startswith("zhaoyun_") and key not in ("Silver","Thunder","Demon"):
            continue
        png(output/(name+"_"+key+".png"),N,N,data)

def extract(studio, uid, uri):
    # Each MCP text reply is capped at 100k characters. Read 64 rows per call.
    data = bytearray()
    for offset in range(0, N, 64):
        code = f"""
local a=game.AssetService
local source=a:CreateEditableImageAsync(Content.fromUri("{uri}"))
local v=Vector2.new({N},{N})
local image=a:CreateEditableImage({{Size=v}})
image:DrawImageTransformed(v/2,v/source.Size,0,source,{{PivotPoint=source.Size/2}})
source:Destroy()
local pixels=image:ReadPixelsBuffer(Vector2.new(0,{offset}),Vector2.new({N},64))
image:Destroy()
return buffer.tostring(game.EncodingService:Base64Encode(pixels))"""
        result = studio.rpc("tools/call", dict(name="execute_luau", arguments=dict(
            studio_id=uid, datamodel_type="Edit", code=code)))
        data.extend(base64.b64decode(result["content"][0]["text"], validate=True))
    return data

if __name__ == "__main__":
    from qa_studio import Studio
    from collections import Counter
    import argparse, base64, time
    parser = argparse.ArgumentParser()
    parser.add_argument("--all", action="store_true", help="Bake the body variants, keeping the gold sample")
    args = parser.parse_args()
    output = root.parent/"armor" if args.all else root
    s = Studio(45)
    try:
        s.connect()
        for _ in range(3):
            time.sleep(3)
            places = s.call(Counter(), "list_roblox_studios")["studios"]
            if places:
                break
        uid, = [p["id"] for p in places if (p.get("file") == "lord-city.rbxl" or p.get("placeId") == 93066359830413) and p["mode"]=="Edit"]
        for name, (_, uri) in json.loads((output/"sources.json").read_text()).items():
            bake(name, extract(s, uid, uri), output, args.all)
    finally:
        s.close()
