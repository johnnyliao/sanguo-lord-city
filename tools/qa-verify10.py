"""python -B -X utf8 tools/qa-verify10.py cam|tower   (QA_STUDIO_ID; needs Pillow). Landing camera, tower arrow / slow ring."""
import json, sys, threading, time
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
MODE = sys.argv[1]
C = {"__file__": str(ROOT / "tools/qa-cam8.py"), "__name__": "qac"}
src = (ROOT / "tools/qa-cam8.py").read_text(encoding="utf-8").split('\nif WHAT == "sheet":')[0].replace('qa-cam8-', 'qa-verify10-' + ('tp-' if 'tp' in sys.argv else ''))
exec(compile(src, "qa-cam8.py", "exec"), C)
tm, qt, qp, lua, put, keys = (C[k] for k in ("tm", "qt", "qp", "lua", "put", "keys"))
SHOTS = C["SHOTS"]
KEEP, GOFIELD = C["KEEP"], C["GOFIELD"]
ADV = (ROOT / "tools/qa-phone10.py").read_text(encoding="utf-8").split("ADV = r'''")[1].split("'''")[0]
ADV = "local me=P local function root() return hrp() end\n" + ADV

PADPOS = r'''
local p=game:GetService("Players"):GetPlayers()[1]
local pads=workspace.World.TeleportPads
local id="@ID@"
if id=="field" then for _,m in ipairs(pads:GetChildren()) do if m.Name~="TeleportPad_market" then id=m.Name:sub(13) break end end end
local m=pads["TeleportPad_"..id]
local at=m:GetPivot().Position
p:RequestStreamAroundAsync(at,8)
p.Character:PivotTo(CFrame.new(at+Vector3.new(0,4,0)))
return {id=id,zones=(function() local t={} for _,x in ipairs(pads:GetChildren()) do table.insert(t,x.Name:sub(13)) end return t end)()}
'''
# Turns the camera (once) to the wanted yaw, asks for the teleport, reads the camera 0.5 s after the landing.
GO = ADV + r'''
closeUi()
local remotes=RS:FindFirstChild("Go",true)
local cam=workspace.CurrentCamera
local function yawOf(v) return math.deg(math.atan2(-v.X,-v.Z)) end
local function pitch() return math.deg(math.asin(cam.CFrame.LookVector.Y)) end
local function diff(a,b) return math.abs((a-b+180)%360-180) end
if @YAW@<999 then
	local f=cam.Focus.Position
	cam.CFrame=CFrame.new(f)*CFrame.Angles(0,math.rad(@YAW@-yawOf(cam.CFrame.LookVector)),0)*CFrame.new(-f)*cam.CFrame
end
task.wait(0.6)
local toast
local folder=remotes.Parent
local c=folder.Toast.OnClientEvent:Connect(function(t) toast=tostring(t) end)
local yaw0,pitch0,from=yawOf(cam.CFrame.LookVector),pitch(),hrp().Position
remotes:FireServer("@PAD@","@DEST@")
local t0=os.clock()
local last=from
while os.clock()-t0<10 do
	RunService.RenderStepped:Wait()
	local at=hrp().Position
	if (at-last).Magnitude>40 then break end
	last=at
end
local moved=(hrp().Position-from).Magnitude
if moved<40 then c:Disconnect() return {moved=moved,toast=toast} end
local jumpAt=os.clock()
while os.clock()-jumpAt<0.5 do RunService.RenderStepped:Wait() end
c:Disconnect()
local lk=yawOf(hrp().CFrame.LookVector)
local o={moved=math.floor(moved),err=math.floor(diff(yawOf(cam.CFrame.LookVector),lk)*10)/10,startOff=math.floor(diff(yaw0,lk)),lordYaw=lk,
	pitch0=math.floor(pitch0*10)/10,pitch1=math.floor(pitch()*10)/10,type=cam.CameraType.Name}
task.wait(0.5) o.adv1=_G.qaAdv()
task.wait(2) o.adv3=_G.qaAdv()
o.err3=math.floor(diff(yawOf(cam.CFrame.LookVector),yawOf(hrp().CFrame.LookVector))*10)/10
return o
'''
COMBAT = r'''
closeUi()
local CS=game:GetService("CollectionService")
local ctx for _,c in ipairs(RS:GetChildren()) do if c:IsA("InputContext") and c.Name=="FieldCombat" then ctx=c end end
local hitEvent for _,f in ipairs(RS:GetChildren()) do if f:IsA("Folder") and f:FindFirstChild("Ultimate") and f:FindFirstChild("Hit") then hitEvent=f.Hit end end
local cam=workspace.CurrentCamera
local function yaw() local l=cam.CFrame.LookVector return math.deg(math.atan2(l.X,l.Z)) end
local o={hits=0,ults=0,attacks=0,drift=0,maxStep=0,maxMove=0,jumps=0,frames=0}
local y0,ly,lp
local w=RunService.RenderStepped:Connect(function()
	local y,p=yaw(),hrp().Position
	y0=y0 or y
	o.frames+=1
	o.drift=math.max(o.drift,math.abs((y-y0+180)%360-180))
	if ly then o.maxStep=math.max(o.maxStep,math.abs((y-ly+180)%360-180)) local m=(p-lp).Magnitude o.maxMove=math.max(o.maxMove,m) if m>40 then o.jumps+=1 end end
	ly,lp=y,p
end)
local c=hitEvent.OnClientEvent:Connect(function() o.hits+=1 end)
local t0=os.clock()
local ultAt
while os.clock()-t0<45 and (os.clock()-t0<10 or (o.ults==0 and os.clock()-t0<30) or (ultAt and os.clock()-ultAt<4)) do
	local me,best,d=hrp().Position
	for _,m in ipairs(CS:GetTagged("FieldEnemy")) do local h=m:FindFirstChildOfClass("Humanoid") local r=m:FindFirstChild("HumanoidRootPart")
		if h and h.Health>0 and r and m:IsDescendantOf(workspace) then local x=(r.Position-me).Magnitude if x<35 and (not d or x<d) then best,d=r,x end end end
	if best then
		local to=flatten(best.Position-me)
		local dir=to.Magnitude>0.5 and to.Unit or Vector3.xAxis
		local at=(d>6 or d<2.5) and Vector3.new(best.Position.X,me.Y,best.Position.Z)-dir*4.5 or me
		ch():PivotTo(CFrame.lookAt(at,at+dir))
	end
	if o.ults<1 and P:GetAttribute("UltimateReady") and os.clock()-t0>3 then
		ctx.Ultimate:Fire(true) task.wait() ctx.Ultimate:Fire(false) o.ults+=1 ultAt=os.clock() task.wait(3)
	else ctx.Attack:Fire(true) task.wait(0.05) ctx.Attack:Fire(false) o.attacks+=1 task.wait(0.12) end
end
w:Disconnect() c:Disconnect()
o.secs=math.floor((os.clock()-t0)*10)/10 o.arm=P:GetAttribute("FieldArm")
for k,v in pairs(o) do if type(v)=="number" then o[k]=math.floor(v*100)/100 end end
return o
'''
LOOK = C["LOOK"]


CLEAR = r'''
local at=workspace.World.TeleportPads["TeleportPad_@ID@"]:GetPivot().Position
local n=0
for _,m in ipairs(game:GetService("CollectionService"):GetTagged("FieldEnemy")) do local r=m:FindFirstChild("HumanoidRootPart") if r and (r.Position-at).Magnitude<150 then m:Destroy() n+=1 end end
task.wait(6)
return {n=n}
'''


def go(pad, dest, yaw):
    got = lua(PADPOS.replace("@ID@", pad), "Server")
    time.sleep(7)
    return lua(GO, **{"@PAD@": got["id"], "@DEST@": dest, "@YAW@": yaw}), got


def cam():
    if "combat" not in sys.argv:
        pass
    zones = [z for z in lua(PADPOS.replace("@ID@", "market"), "Server")["zones"].__iter__() if z != "market"]
    time.sleep(2)
    put("zones", zones)
    z = sorted(zones)[0]
    for tag, pad, dest in [t for t in (("camp", "market", "camp:" + z), ("home", z, "plot"), ("market", z, "market")) if "homeonly" not in sys.argv or t[0] == "home"]:
        if tag != "camp":  # playtest only: nothing may hit the lord on the camp pad
            put("cleared", lua(CLEAR.replace("@ID@", z), "Server"))
        first, _ = go(pad, dest, 999)
        put(f"{tag} calib", first)
        if "lordYaw" not in first:
            continue
        for off in (90, 180):
            r, _ = go(pad, dest, round(first["lordYaw"] + off, 2))
            put(f"{tag} {off}", r)
        a = lua(LOOK)
        keys([dict(action="keyDown", key_code="Left"), dict(action="wait", wait_time_ms=500), dict(action="keyUp", key_code="Left")])
        b = lua(LOOK)
        time.sleep(1.5)
        put(f"{tag} turn after", dict(before=a["yaw"], after=b["yaw"], later=lua(LOOK)["yaw"]))
    if "tp" in sys.argv:
        return
    put("keep", lua(KEEP, "Server"))
    for arm in ("sword_4", "spear_4", "fan_4"):
        put("equip " + arm, tm.equip(arm).get("arm"))
        put("field " + arm, lua(GOFIELD, "Server"))
        time.sleep(3)
        lua('closeUi() freeCam() return {}')
        put("combat " + arm, lua(COMBAT))
    lua('if _G.qaKeep then _G.qaKeep:Disconnect() end return {}', "Server")


# ---------------------------------------------------------------- tower
REC = r'''
closeUi()
local base=towerOf().Base
local f=flatten(base.CFrame.LookVector).Unit
local d=CFrame.Angles(0,math.rad(@ANG@),0):VectorToWorldSpace(f)
local p=base.Position+d*@D@
hrp().CFrame=CFrame.lookAt(Vector3.new(p.X,myPlot().Floor.Position.Y+3.3,p.Z),Vector3.new(base.Position.X,myPlot().Floor.Position.Y+3.3,base.Position.Z))
local c=workspace.CurrentCamera
local function ms() return DateTime.now().UnixTimestampMillis/1000 end
local function comp() return workspace:FindFirstChild("Companion_"..P.UserId,true) end
local function blocker(point,extra)
	local rp=RaycastParams.new() rp.FilterType=Enum.RaycastFilterType.Exclude
	local ignore={ch(),workspace:FindFirstChild("TowerFx"),extra}
	for _=1,8 do
		rp.FilterDescendantsInstances=ignore
		local r=workspace:Raycast(c.CFrame.Position,point-c.CFrame.Position,rp)
		if not r then return nil end
		if r.Instance.Transparency<0.7 then return r.Instance:GetFullName() end
		table.insert(ignore,r.Instance)
	end
end
local function compCovers(point)
	local m=comp() if not m then return false end
	local cf,s=m:GetBoundingBox()
	local x0,y0,x1,y1,near=1e9,1e9,-1e9,-1e9,1e9
	for i=-1,1,2 do for j=-1,1,2 do for k=-1,1,2 do local v=c:WorldToViewportPoint(cf:PointToWorldSpace(Vector3.new(i*s.X,j*s.Y,k*s.Z)/2))
		if v.Z>0 then x0,y0,x1,y1=math.min(x0,v.X),math.min(y0,v.Y),math.max(x1,v.X),math.max(y1,v.Y) near=math.min(near,v.Z) end end end end
	local v=c:WorldToViewportPoint(point)
	return v.X>x0 and v.X<x1 and v.Y>y0 and v.Y<y1 and near<v.Z
end
local out={shots={},hits={},frames={}}
local c1=net.TowerShot.OnClientEvent:Connect(function(_,_,flight) table.insert(out.shots,{ms(),flight}) end)
local c2=net.StealHit.OnClientEvent:Connect(function(v,kind) if kind=="arrow" then table.insert(out.hits,ms()) end end)
local c3=RunService.RenderStepped:Connect(function()
	local vp=c.ViewportSize
	local rec={t=ms()}
	local fx=workspace:FindFirstChild("TowerFx")
	for _,m in ipairs(fx and fx:GetChildren() or {}) do if m.Name=="TowerArrow" then
		local x0,y0,x1,y1,tr,n,sum=1e9,1e9,-1e9,-1e9,1,0,Vector3.zero
		for _,q in ipairs(m:GetChildren()) do if q:IsA("BasePart") then
			n+=1 sum+=q.Position tr=math.min(tr,q.Transparency)
			for i=-1,1,2 do for k=-1,1,2 do local v=c:WorldToViewportPoint(q.CFrame:PointToWorldSpace(Vector3.new(0,i*q.Size.Y,k*q.Size.Z)/2))
				x0,y0,x1,y1=math.min(x0,v.X),math.min(y0,v.Y),math.max(x1,v.X),math.max(y1,v.Y) end end
		end end
		if n>0 and tr<1 then
			local mid=sum/n local v,on=c:WorldToViewportPoint(mid)
			local muzzle=towerOf():FindFirstChild("Muzzle",true)
			local a,b=(muzzle and (mid-muzzle.WorldPosition).Magnitude or 0),(mid-hrp().Position).Magnitude
			rec.arrow={x=math.floor(v.X),y=math.floor(v.Y),w=math.floor(x1-x0),h=math.floor(y1-y0),tr=tr,on=on,block=blocker(mid),prog=math.floor(a/math.max(0.1,a+b)*100)/100}
		end
	end end
	local ring=hrp():FindFirstChild("TowerSlowRing")
	if ring then
		local center=(hrp().CFrame*ring.CFrame).Position
		local x0,y0,x1,y1,blocked,off=1e9,1e9,-1e9,-1e9,0,0
		local by
		for i=0,7 do
			local q=center+Vector3.new(math.cos(i*math.pi/4),0,math.sin(i*math.pi/4))*(ring.Radius+ring.InnerRadius)/2
			local v,on=c:WorldToViewportPoint(q) if not on then off+=1 end
			x0,y0,x1,y1=math.min(x0,v.X),math.min(y0,v.Y),math.max(x1,v.X),math.max(y1,v.Y)
			local b=blocker(q) if b then blocked+=1 by=b end
		end
		rec.ring={tr=math.floor(ring.Transparency*100)/100,w=math.floor(x1-x0),h=math.floor(y1-y0),off=off,blocked=blocked,by=by,x=math.floor((x0+x1)/2),y=math.floor((y0+y1)/2)}
	end
	local chest=hrp().Position+Vector3.new(0,0.5,0)
	local head=ch().Head.Position
	rec.lordOk=not blocker(chest) and not blocker(head) and not compCovers(chest) and not compCovers(head)
	table.insert(out.frames,rec)
end)
local t0=os.clock()
while os.clock()-t0<@SECS@ and #out.shots<4 do task.wait(0.05) end
task.wait(1.8)
c1:Disconnect() c2:Disconnect() c3:Disconnect()
out.carried=#carried()
out.vp={c.ViewportSize.X,c.ViewportSize.Y}
out.comp=comp() and comp():GetFullName()
return out
'''
BOARDS = r'''
local c=workspace.CurrentCamera
local out={}
local all={}
for _,r in ipairs({workspace,P.PlayerGui}) do for _,g in ipairs(r:GetDescendants()) do if g:IsA("BillboardGui") then table.insert(all,g) end end end
for i,g in ipairs(all) do
	local ad=g.Adornee or g.Parent
	if not g.Enabled or not ad then continue end
	local pos=ad:IsA("BasePart") and ad.Position or ad:IsA("Attachment") and ad.WorldPosition or ad:IsA("Model") and ad:GetPivot().Position
	if not pos or (pos-c.CFrame.Position).Magnitude>math.min(g.MaxDistance,120) then continue end
	local v,on=c:WorldToViewportPoint(pos+g.StudsOffsetWorldSpace+g.StudsOffset)
	if not on then continue end
	local kids={}
	for _,k in ipairs(g:GetDescendants()) do
		if k:IsA("GuiObject") and k.Visible and #kids<8 then
			local info={k.ClassName,k.Name,math.floor(k.AbsoluteSize.X),math.floor(k.AbsoluteSize.Y),bg=k.BackgroundTransparency<0.95 and "#"..k.BackgroundColor3:ToHex() or nil}
			if k:IsA("TextLabel") then info.text=k.Text info.color="#"..k.TextColor3:ToHex() info.bounds={math.floor(k.TextBounds.X),math.floor(k.TextBounds.Y)} info.tt=k.TextTransparency end
			if k:IsA("ImageLabel") then info.image=k.Image info.loaded=k.IsLoaded info.it=k.ImageTransparency end
			table.insert(kids,info)
		end
	end
	g:SetAttribute("QaIdx",i)
	table.insert(out,{i=i,path=g:GetFullName(),x=math.floor(v.X),y=math.floor(v.Y),w=g.AbsoluteSize.X,h=g.AbsoluteSize.Y,kids=kids})
end
return {list=out,comp=workspace:FindFirstChild("Companion_"..P.UserId,true)~=nil}
'''
TOGGLE = r'''
for _,r in ipairs({workspace,P.PlayerGui}) do for _,g in ipairs(r:GetDescendants()) do if g:IsA("BillboardGui") and g:GetAttribute("QaIdx")==@I@ then g.Enabled=@ON@ end end end
task.wait(0.25) return {}
'''


def yellow_mask(im):
    return [(r > 200 and g > 150 and b < 100) for r, g, b in im.getdata()]


def blobs(im):
    W, H = im.size
    m = yellow_mask(im)
    seen, out = set(), []
    for start, v in enumerate(m):
        if not v or start in seen:
            continue
        stack, pts = [start], []
        seen.add(start)
        while stack:
            p = stack.pop()
            pts.append(p)
            for q in (p - 1, p + 1, p - W, p + W):
                if 0 <= q < W * H and m[q] and q not in seen:
                    seen.add(q)
                    stack.append(q)
        xs, ys = [p % W for p in pts], [p // W for p in pts]
        box = (min(xs), min(ys), max(xs) + 1, max(ys) + 1)
        fill = len(pts) / ((box[2] - box[0]) * (box[3] - box[1]))
        if len(pts) > 60:
            out.append(dict(box=box, n=len(pts), fill=round(fill, 2)))
    return sorted(out, key=lambda b: -b["n"])[:14]


def count(im, box):
    return sum(yellow_mask(im.crop(box)))


def tower():
    put("repair", tm.repair_tower().get("state"))
    put("equip", tm.equip("sword_4").get("arm"))
    put("carry", tm.take_general())
    grab = C["grab_img"]
    got = {}
    for ang, d in ((28, 12), (-28, 12), (40, 14), (0, 14)):
        lua(C["STAND"], **{"@ANG@": ang, "@D@": d})
        C["align"]()
        box = {}
        th = threading.Thread(target=lambda: box.update(r=lua(REC, **{"@ANG@": ang, "@D@": d, "@SECS@": 12})))
        th.start()
        frames = []
        while th.is_alive() and len(frames) < 600:
            a = time.time()
            im = grab()
            frames.append(((a + time.time()) / 2, im))
            time.sleep(0.01)
        th.join()
        r = box["r"]
        recs = r.get("frames") or []
        arrows = [x for x in recs if x.get("arrow")]
        rings = [x for x in recs if x.get("ring")]
        # runs of consecutive frames
        def runs(key):
            out, cur = [], []
            for x in recs:
                if x.get(key):
                    cur.append(x)
                elif cur:
                    out.append(cur)
                    cur = []
            if cur:
                out.append(cur)
            return out
        stat = dict(vp=r.get("vp"), comp=r.get("comp"), shots=len(r.get("shots") or []), flight=[round(s[1], 2) for s in r.get("shots") or []], hits=len(r.get("hits") or []), frames=len(recs),
                    lordOk=sum(x["lordOk"] for x in recs))
        for key, lst in (("arrow", arrows), ("ring", rings)):
            rr = runs(key)
            stat[key] = dict(runs=len(rr), secs=[round(q[-1]["t"] - q[0]["t"], 2) for q in rr][:5])
            if lst:
                vals = [x[key] for x in lst]
                stat[key].update(frames=len(vals), tr=[min(v["tr"] for v in vals), max(v["tr"] for v in vals)],
                                 w=[min(v["w"] for v in vals), max(v["w"] for v in vals)], h=[min(v["h"] for v in vals), max(v["h"] for v in vals)],
                                 blocked=sum(1 for v in vals if v.get("block") or v.get("blocked")), off=sum(1 for v in vals if v.get("on") is False or v.get("off")),
                                 by=next((v.get("block") or v.get("by") for v in vals if v.get("block") or v.get("by")), None), sample=vals[len(vals) // 2])
        put(f"rec {ang}", stat)
        for tag in ("arrow", "ring"):
            if tag in got:
                continue
            cands = []
            for t, im in frames:
                x = min(recs, key=lambda q: abs(q["t"] - t))
                if abs(x["t"] - t) > 0.08 or not x.get(tag) or not x["lordOk"]:
                    continue
                if tag == "arrow":
                    cands.append((abs(x["arrow"]["prog"] - 0.5), t, im, x))
                else:
                    first = next(q[0]["t"] for q in runs("ring") if x in q)
                    cands.append((abs(t - first - 0.08), t, im, x))
            if cands:
                _, t, im, x = min(cands, key=lambda q: q[0])
                path = SHOTS / f"tower10-{tag}.png"
                n = 1
                while path.exists():
                    n += 1
                    path = SHOTS / f"tower10-{tag}-{n}.png"
                im.save(path)
                got[tag] = (path, im)
                put("saved " + tag, dict(path=str(path), rec=x[tag], off_ms=int((t - x["t"]) * 1000)))
        if len(got) == 2 or not r.get("carried"):
            break
    # the yellow blocks: which billboard (or part) paints them
    time.sleep(1)
    im = grab()
    bl = blobs(im)
    info = lua(BOARDS)
    put("blobs", bl)
    put("boards", info)
    hide = []
    for b in info.get("list") or []:
        near = [k for k, q in enumerate(bl) if q["box"][0] < b["x"] + b["w"] / 2 and q["box"][2] > b["x"] - b["w"] / 2 and q["box"][1] < b["y"] + b["h"] / 2 + 10 and q["box"][3] > b["y"] - b["h"] / 2 - 10]
        if not near:
            continue
        base = [count(grab(), bl[k]["box"]) for k in near]
        lua(TOGGLE, **{"@I@": b["i"], "@ON@": "false"})
        off = [count(grab(), bl[k]["box"]) for k in near]
        lua(TOGGLE, **{"@I@": b["i"], "@ON@": "true"})
        hide.append(dict(path=b["path"], blobs=near, on=base, off=off))
    put("hide test", hide)
    pts = [[(q["box"][0] + q["box"][2]) // 2, (q["box"][1] + q["box"][3]) // 2] for q in bl]
    code = "local c=workspace.CurrentCamera local o={} " + "".join(
        f'do local r=c:ViewportPointToRay({x},{y}) local h=workspace:Raycast(r.Origin,r.Direction*300) local s=c:WorldToScreenPoint(c.CFrame.Position+c.CFrame.LookVector*5) local v=c:WorldToViewportPoint(c.CFrame.Position+c.CFrame.LookVector*5) local g={{}} for _,e in ipairs(P.PlayerGui:GetGuiObjectsAtPosition({x}-(v.X-s.X),{y}-(v.Y-s.Y))) do if #g<3 then table.insert(g,e:GetFullName()) end end table.insert(o,{{part=h and h.Instance:GetFullName() or "none",gui=g}}) end ' for x, y in pts) + "return o"
    put("blob rays", lua(code))
    if got:
        font = ImageFont.truetype("C:/Windows/Fonts/msjh.ttc", 22)
        cells = []
        for tag, cap in (("arrow", "射箭（箭飛到一半）"), ("ring", "減速圈剛出現")):
            if tag in got:
                im = got[tag][1]
                im = im.resize((720, round(im.height * 720 / im.width)), Image.LANCZOS)
                cell = Image.new("RGB", (720, im.height + 34), (20, 20, 20))
                cell.paste(im, (0, 34))
                ImageDraw.Draw(cell).text((8, 3), cap, font=font, fill=(255, 255, 255))
                cells.append(cell)
        out = Image.new("RGB", (len(cells) * 726, max(c.height for c in cells)), (60, 60, 60))
        for i, c in enumerate(cells):
            out.paste(c, (i * 726, 0))
        path = SHOTS / "tower10-overview.png"
        if path.exists():
            path = SHOTS / "tower10-overview-2.png"
        out.save(path)
        put("overview", str(path))


# cam8's session does the boot, the console and the clean stop.
C["cam_test"] = cam
C["stills"] = tower
C["BAR"] = 'return {}'
C["run_server_hp"] = lambda hp: None
C["WHAT"] = "cam" if MODE == "cam" else "stills"
C["put"] = put
C["session"]()
