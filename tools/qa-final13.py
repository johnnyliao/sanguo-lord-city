"""Final check 13. python -B -X utf8 tools/qa-final13.py phone|pc|tower  (QA_STUDIO_ID)"""
import json, os, sys, threading, time
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "scratch-shots"
WANT = sys.argv[1]
SRCCHECK = r'''local o = { hold = false, ring = false }
for _, d in game:GetService("StarterPlayer"):GetDescendants() do if d:IsA("LocalScript") then
if d.Name == "landingView" and d.Source:find("LandingViewHold") then o.hold = true end
if d.Name == "tower" and d.Source:find("0.35 - drop", 1, true) then o.ring = true end end end
return game:GetService("HttpService"):JSONEncode(o)'''

if WANT in ("phone", "pc"):
    s = (ROOT / "tools/qa-phone12.py").read_text(encoding="utf-8")
    s = s.replace('"tut-phone-{tag}12"', '"tut-phone-{tag}13"').replace('"tutorial-phone12"', '"tutorial-phone13"').replace('"qa-phone12-"', '"qa-final13-"').replace('f"qa-phone12-{WANT}', 'f"qa-final13-{WANT}')
    a, b = s.index('    put("landingView taken"'), s.index('    if MODE == "phone":\n        put("device"')
    s = s[:a] + '    put("src", get(SRCCHECK, "Edit"))\n' + s[b:]
    a, b = s.index('    put("armory"'), s.index('except SystemExit:')
    if os.environ.get("QA_SKIP"):
        x, y = s.index("        screens()\n        sheet()"), s.index('    elif MODE == "pc":')
        s = s[:x] + '        turns("home2")\n        walk("home2")\n' + s[y:]
        s = s.replace('"qa-final13-"', '"qa-final13b-"').replace('f"qa-final13-{WANT}', 'f"qa-final13b-{WANT}')
        a, b = s.index('    put("armory"'), s.index('except SystemExit:')
    s = s[:a] + '''    if MODE == "phone":
        z = get(ZONES, "Server")[0]
        lua(CLEAR % z, "Server")
        pad("home", z, "plot")
        turns("padhome")
        pad("market", z, "market")
        walk("padmarket")
        put("die", client(DIE % 200))
''' + s[b:]
    exec(compile(s, "qa-phone12.py", "exec"), {"__file__": str(ROOT / "tools/qa-phone12.py"), "__name__": "__main__", "SRCCHECK": SRCCHECK})
    sys.exit()

v = (ROOT / "tools/qa-verify10.py").read_text(encoding="utf-8").split("\n# cam8's session does the boot")[0].replace("qa-verify10-", "qa-final13-")
G = {"__file__": str(ROOT / "tools/qa-verify10.py"), "__name__": "qav"}
sys.argv = ["x", "tower"]
exec(compile(v, "qa-verify10.py", "exec"), G)
C, tm, lua, put, keys = (G[k] for k in ("C", "tm", "lua", "put", "keys"))

# spot: open ground beside the tower (nothing but floor within 4 studs)
SPOT = r'''
closeUi() freeCam()
local base=towerOf().Base
local f=flatten(base.CFrame.LookVector).Unit
local floor=myPlot().Floor
local top=floor.Position.Y+floor.Size.Y/2
local comp=workspace:FindFirstChild("Companion_"..P.UserId,true)
local out={}
for _,d in ipairs({11,13}) do for _,ang in ipairs({0,25,-25,45,-45,65,-65}) do
	local p=base.Position+CFrame.Angles(0,math.rad(ang),0):VectorToWorldSpace(f)*d
	local op=OverlapParams.new() op.FilterType=Enum.RaycastFilterType.Exclude op.FilterDescendantsInstances={ch(),comp,workspace:FindFirstChild("TowerFx")}
	local rp=RaycastParams.new() rp.FilterType=Enum.RaycastFilterType.Exclude rp.FilterDescendantsInstances=op.FilterDescendantsInstances
	local n=0
	for _,q in ipairs(workspace:GetPartBoundsInBox(CFrame.new(p.X,top+3.5,p.Z),Vector3.new(8,6,8),op)) do if q.Transparency<0.9 then n+=1 end end
	local down=workspace:Raycast(Vector3.new(p.X,top+8,p.Z),Vector3.new(0,-20,0),rp)
	table.insert(out,{ang=ang,d=d,near=n,y=down and math.floor((down.Position.Y-top)*100)/100})
end end
table.sort(out,function(a,b) return a.near<b.near end)
return {list=out}
'''
PLACE = r'''
local base=towerOf().Base
local f=flatten(base.CFrame.LookVector).Unit
local p=base.Position+CFrame.Angles(0,math.rad(@ANG@),0):VectorToWorldSpace(f)*@D@
local y=myPlot().Floor.Position.Y+3.3
ch():PivotTo(CFrame.lookAt(Vector3.new(p.X,y,p.Z),Vector3.new(base.Position.X,y,base.Position.Z)))
task.wait(1.5) return {}
'''
SIDEINFO = r'''local c=workspace.CurrentCamera local base=towerOf().Base
local to=flatten(base.Position-hrp().Position).Unit
local want=CFrame.Angles(0,math.rad(@SIDE@),0):VectorToWorldSpace(to)
local l=flatten(c.CFrame.LookVector).Unit
return {err=math.deg(math.atan2(want:Cross(l).Y,want:Dot(l))),dist=math.floor((c.CFrame.Position-c.Focus.Position).Magnitude*10)/10,pitch=math.floor(math.deg(math.asin(c.CFrame.LookVector.Y)))}
'''
VIEW = r'''
local c=workspace.CurrentCamera local base=towerOf().Base
local comp=workspace:FindFirstChild("Companion_"..P.UserId,true)
local function see(point,skip)
	local v,on=c:WorldToViewportPoint(point) if not on then return "off" end
	local rp=RaycastParams.new() rp.FilterType=Enum.RaycastFilterType.Exclude
	local ig={ch(),skip,workspace:FindFirstChild("TowerFx")}
	for _=1,8 do rp.FilterDescendantsInstances=ig local r=workspace:Raycast(c.CFrame.Position,point-c.CFrame.Position,rp)
		if not r then return nil end if r.Instance.Transparency<0.7 then return r.Instance.Name end table.insert(ig,r.Instance) end
end
local bad={}
for k,q in pairs({mid=base.Position,top=base.Position+Vector3.new(0,base.Size.Y/2-0.5,0),head=ch().Head.Position,chest=hrp().Position,foot=hrp().Position-Vector3.new(0,2.5,0)}) do
	local b=see(q,(k=="mid" or k=="top") and towerOf() or nil) if b then bad[k]=b end end
return {bad=bad,n=(function() local n=0 for _ in pairs(bad) do n+=1 end return n end)()}
'''
RING = r'''
closeUi()
local WALK=@WALK@
local floor=myPlot().Floor
local top=floor.Position.Y+floor.Size.Y/2
local c=workspace.CurrentCamera
local function ms() return DateTime.now().UnixTimestampMillis/1000 end
local start=hrp().Position
local side=flatten(towerOf().Base.Position-start).Unit:Cross(Vector3.yAxis)
local t0=os.clock()
if WALK then RunService:BindToRenderStep("QaMove",Enum.RenderPriority.Input.Value+1,function()
	ch().Humanoid:Move(side*((math.floor((os.clock()-t0)/0.5+0.5)%2==0) and 1 or -1)) end) end
local out={shots={},hits={},frames={}}
local c1=net.TowerShot.OnClientEvent:Connect(function(_,_,flight) table.insert(out.shots,{ms(),flight}) end)
local c2=net.StealHit.OnClientEvent:Connect(function(_,kind) if kind=="arrow" then table.insert(out.hits,ms()) end end)
local runs,cur,lp={},nil,nil
local c3=RunService.RenderStepped:Connect(function()
	local rec={t=ms()}
	local fx=workspace:FindFirstChild("TowerFx")
	for _,m in ipairs(fx and fx:GetChildren() or {}) do if m.Name=="TowerArrow" then
		local sum,n,tr=Vector3.zero,0,1
		for _,q in ipairs(m:GetChildren()) do if q:IsA("BasePart") then sum+=q.Position n+=1 tr=math.min(tr,q.Transparency) end end
		if n>0 and tr<1 then local v,on=c:WorldToViewportPoint(sum/n) rec.arrow={on=on,x=math.floor(v.X),y=math.floor(v.Y)} end
	end end
	local ring=hrp():FindFirstChild("TowerSlowRing")
	rec.ring=ring~=nil
	table.insert(out.frames,rec)
	if not ring then cur=nil lp=nil return end
	if not cur then cur={frames=0,blockedFrames=0,floorFrames=0,maxPts=0,by={},gapMin=99,moved=0,off=0} table.insert(runs,cur) end
	cur.frames+=1
	local center=(hrp().CFrame*ring.CFrame).Position
	cur.gapMin=math.min(cur.gapMin,math.floor((center.Y-top)*100)/100)
	if lp then cur.moved+=(hrp().Position-lp).Magnitude end lp=hrp().Position
	local pts,fl,off=0,false,false
	for i=0,7 do
		local q=center+Vector3.new(math.cos(i*math.pi/4),0,math.sin(i*math.pi/4))*(ring.Radius+ring.InnerRadius)/2
		local _,on=c:WorldToViewportPoint(q) if not on then off=true end
		local rp=RaycastParams.new() rp.FilterType=Enum.RaycastFilterType.Exclude
		local ig={ch(),fx}
		for _=1,8 do rp.FilterDescendantsInstances=ig local r=workspace:Raycast(c.CFrame.Position,q-c.CFrame.Position,rp)
			if not r then break end
			if r.Instance.Transparency<0.7 then pts+=1 local nm=r.Instance.Name cur.by[nm]=(cur.by[nm] or 0)+1
				if r.Instance==floor or nm:find("Floor") or r.Instance.Position.Y+r.Instance.Size.Y/2<=top+0.3 then fl=true end break end
			table.insert(ig,r.Instance) end
	end
	if pts>0 then cur.blockedFrames+=1 end if fl then cur.floorFrames+=1 end if off then cur.off+=1 end
	cur.maxPts=math.max(cur.maxPts,pts)
end)
while os.clock()-t0<14 and #out.shots<@SHOTS@ do task.wait(0.05) end
task.wait(2)
c1:Disconnect() c2:Disconnect() c3:Disconnect()
if WALK then RunService:UnbindFromRenderStep("QaMove") ch().Humanoid:Move(Vector3.zero) end
for _,r in ipairs(runs) do r.moved=math.floor(r.moved*10)/10 end
out.runs=runs out.carried=#carried()
return out
'''


def ensure_general():
    if not lua("return {n=#carried()}").get("n"):
        put("carry again", tm.take_general())


def tower():
    put("repair", tm.repair_tower().get("state"))
    put("equip", tm.equip("sword_4").get("arm"))
    put("carry", tm.take_general())
    spots = lua(SPOT)["list"]
    put("spots", spots[:5])
    C["mouse"]([dict(action="moveTo", x=400, y=250), dict(action="scrollDown"), dict(action="moveTo", x=3, y=3)])  # one notch out
    time.sleep(1)
    chosen, best = None, None
    for sp in spots[:5]:
        for side in (65, -65):
            lua(PLACE, **{"@ANG@": sp["ang"], "@D@": sp["d"]})
            C["CAMINFO"] = SIDEINFO.replace("@SIDE@", str(side))
            cam = C["align"]()
            lua(PLACE, **{"@ANG@": sp["ang"], "@D@": sp["d"]})
            time.sleep(1.5)
            vw = lua(VIEW)
            key = (vw["n"], sp["near"])
            if best is None or key < best[0]:
                best = (key, sp, side, cam, vw)
            if vw["n"] == 0:
                break
        if best and best[0][0] == 0:
            break
    _, sp, side, cam, vw = best
    lua(PLACE, **{"@ANG@": sp["ang"], "@D@": sp["d"]})
    C["CAMINFO"] = SIDEINFO.replace("@SIDE@", str(side))
    cam = C["align"]()
    put("chosen", dict(spot=sp, side=side, cam=cam, view=lua(VIEW)))
    C["mouse"]([dict(action="moveTo", x=3, y=3)])
    # part 4 + 5b: the same recording, screenshots running beside it
    for tag, walk in (("stand", "false"), ("walk", "true")):
        ensure_general()
        lua(PLACE, **{"@ANG@": sp["ang"], "@D@": sp["d"]})
        box = {}
        th = threading.Thread(target=lambda: box.update(r=lua(RING, **{"@WALK@": walk, "@SHOTS@": 3})))
        th.start()
        frames = []
        while th.is_alive() and len(frames) < 500:
            a = time.time()
            im = C["grab_img"]()
            frames.append(((a + time.time()) / 2, im))
            if walk == "true":
                time.sleep(0.2)
        th.join()
        r = box["r"]
        put("ring " + tag, dict(shots=len(r.get("shots") or []), hits=len(r.get("hits") or []), carried=r.get("carried"), runs=r.get("runs")))
        if tag != "stand":
            continue
        recs = r["frames"]
        sets = []
        for t, fl in r.get("shots") or []:
            h = next((x for x in r.get("hits") or [] if x > t), None)
            if h is None:
                continue
            want = dict(leave=t + 0.04, half=t + fl / 2, hit=h + 0.02, ring=h + 0.3)
            pick = {k: min(frames, key=lambda f: abs(f[0] - w)) for k, w in want.items()}
            off = {k: int((pick[k][0] - w) * 1000) for k, w in want.items()}
            info = {}
            for k, (ft, _) in pick.items():
                q = min(recs, key=lambda x: abs(x["t"] - ft))
                info[k] = [off[k], bool(q.get("arrow")), q["ring"], round((ft - t) * 1000)]
            distinct = len({id(p[1]) for p in pick.values()})
            sets.append(((-distinct, max(map(abs, off.values()))), pick, info, fl))
        if not sets:
            put("shots", "no hit recorded")
            continue
        _, pick, info, fl = min(sets, key=lambda x: x[0])
        put("frame info [off_ms,arrow,ring,ms_since_shot]", dict(flight=round(fl, 2), grabMs=int((frames[-1][0] - frames[0][0]) / max(1, len(frames) - 1) * 1000), **info))
        font = ImageFont.truetype("C:/Windows/Fonts/msjh.ttc", 22)
        cells = []
        for k, cap in (("leave", "離塔"), ("half", "半途"), ("hit", "命中"), ("ring", "圈出現後 0.3 秒")):
            im = pick[k][1]
            path = SHOTS / f"tower13-{k}.png"
            im.save(path)
            small = im.resize((720, round(im.height * 720 / im.width)), Image.LANCZOS)
            cell = Image.new("RGB", (720, small.height + 34), (20, 20, 20))
            cell.paste(small, (0, 34))
            ImageDraw.Draw(cell).text((8, 3), cap, font=font, fill=(255, 255, 255))
            cells.append(cell)
        h = cells[0].height
        out = Image.new("RGB", (1446, 2 * (h + 6)), (60, 60, 60))
        for i, c in enumerate(cells):
            out.paste(c, (i % 2 * 726, i // 2 * (h + 6)))
        out.save(SHOTS / "tower13-overview.png")
        put("overview", str(SHOTS / "tower13-overview.png"))


C["stills"] = tower
C["BAR"] = 'return {}'
C["run_server_hp"] = lambda hp: None
C["WHAT"] = "stills"
C["session"]()
