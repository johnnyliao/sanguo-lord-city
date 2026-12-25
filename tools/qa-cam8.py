"""python -B -X utf8 tools/qa-cam8.py cam|stills|phone|sheet   (QA_STUDIO_ID; needs Pillow)
cam: hit shake must not tilt the camera (sword/spear/fan, 30+ hits and 2 ultimates each) and a turn by the player must stick.
stills: normal-view tower frames on PC (the camera is turned and zoomed only by player input). phone: tower bar on iphone_14.
Frames scratch-shots/tower8-*.png, numbers qa-cam8-*.json."""
import importlib.util, json, math, os, sys, threading, time
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageGrab

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "scratch-shots"
sys.path.append(str(ROOT / "tools"))
WHAT = sys.argv[1]


def load(n):
    spec = importlib.util.spec_from_file_location(n.replace("-", "_"), ROOT / "tools" / f"{n}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


tm, p7 = load("qa-tower-more"), None
qt, qp = tm.qt, tm.qp
report = {}


def put(k, v):
    report[k] = v
    print(f"[{k}] {json.dumps(v, ensure_ascii=False, separators=(',', ':'))}", flush=True)
    (SHOTS / f"qa-cam8-{WHAT}.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")


def lua(code, side="Client", **subs):
    return tm.lua(code, side, **subs)


def mouse(actions):
    tm.run.tool("user_mouse_input", datamodel_type="Client", actions=actions)


def keys(actions):
    tm.run.tool("user_keyboard_input", datamodel_type="Client", actions=actions)


def grab_img():
    return ImageGrab.grab(window=qp.HWND).convert("RGB").crop(qp.VP)


def save(img, name, caption):
    path = SHOTS / f"tower8-{name}.png"
    n = 1
    while path.exists():
        n += 1
        path = SHOTS / f"tower8-{name}-{n}.png"
    img.save(path)
    report.setdefault("shots", []).append([str(path), caption])
    put("saved " + name, path.name)


# ---------------------------------------------------------------- camera kick
KEEP = r'''
local CS=game:GetService("CollectionService")
local p=game:GetService("Players"):GetPlayers()[1]
if _G.qaKeep then _G.qaKeep:Disconnect() end
_G.qaKeep=game:GetService("RunService").Heartbeat:Connect(function()
	for _,m in ipairs(CS:GetTagged("FieldEnemy")) do local h=m:FindFirstChildOfClass("Humanoid") if h and h.Health>0 and h.Health<h.MaxHealth then h.Health=h.MaxHealth end end
	local h=p.Character and p.Character:FindFirstChildOfClass("Humanoid") if h and h.Health>0 then h.MaxHealth=5000 h.Health=5000 end
end)
return {n=#CS:GetTagged("FieldEnemy")}
'''
GOFIELD = r'''
local CS=game:GetService("CollectionService")
local p=game:GetService("Players"):GetPlayers()[1]
local best,score
local all={}
for _,m in ipairs(CS:GetTagged("FieldEnemy")) do local h=m:FindFirstChildOfClass("Humanoid") local r=m:FindFirstChild("HumanoidRootPart")
	if h and h.Health>0 and r and m:IsDescendantOf(workspace) and not m:GetAttribute("TutorialOwner") then table.insert(all,r) end end
for _,r in ipairs(all) do local n=0 for _,o in ipairs(all) do if (o.Position-r.Position).Magnitude<25 then n+=1 end end if not score or n>score then best,score=r,n end end
if not best then return {none=true} end
p:RequestStreamAroundAsync(best.Position,8)
p.Character:PivotTo(CFrame.lookAt(best.Position+Vector3.new(5,1,0),best.Position+Vector3.new(0,1,0)))
return {near=score,at=tostring(best.Position)}
'''
FIGHT = r'''
closeUi()
local CS=game:GetService("CollectionService")
local ctx for _,c in ipairs(RS:GetChildren()) do if c:IsA("InputContext") and c.Name=="FieldCombat" then ctx=c end end
local hitEvent for _,f in ipairs(RS:GetChildren()) do if f:IsA("Folder") and f:FindFirstChild("Ultimate") and f:FindFirstChild("Hit") then hitEvent=f.Hit end end
local cam=workspace.CurrentCamera
local function pitch() return math.deg(math.asin(math.clamp(cam.CFrame.LookVector.Y,-1,1))) end
local function yaw() local l=cam.CFrame.LookVector return math.deg(math.atan2(l.X,l.Z)) end
local o={hits=0,ults=0,attacks=0,peak=0,peakUlt=0,frames=0,maxDrift=0,kickFrames=0}
_G.qaCam=o
local base,ultUntil=nil,0
RunService:BindToRenderStep("QaCamA",Enum.RenderPriority.Camera.Value-4,function()
	base=cam.CFrame.LookVector
	local v=pitch()
	if not o.p0 then o.p0,o.y0=v,yaw() end
	o.p1,o.y1=v,yaw() o.frames+=1
	o.maxDrift=math.max(o.maxDrift,math.abs(v-o.p0))
end)
RunService:BindToRenderStep("QaCamB",Enum.RenderPriority.Last.Value,function()
	if not base then return end
	local a=math.deg(math.acos(math.clamp(base:Dot(cam.CFrame.LookVector),-1,1)))
	if a>0.05 then o.kickFrames+=1 end
	if os.clock()<ultUntil then o.peakUlt=math.max(o.peakUlt,a) else o.peak=math.max(o.peak,a) end
end)
local c=hitEvent.OnClientEvent:Connect(function() o.hits+=1 end)
local t0=os.clock()
local function run()
	while os.clock()-t0<@MAX@ and (o.hits<@HITS@ or o.ults<@ULTS@) do
		local me,best,d=hrp().Position
		for _,m in ipairs(CS:GetTagged("FieldEnemy")) do local h=m:FindFirstChildOfClass("Humanoid") local r=m:FindFirstChild("HumanoidRootPart")
			if h and h.Health>0 and r and m:IsDescendantOf(workspace) then local x=(r.Position-me).Magnitude if not d or x<d then best,d=r,x end end end
		if best then
			local to=flatten(best.Position-me)
			local dir=to.Magnitude>0.5 and to.Unit or Vector3.xAxis
			local at=(d>6 or d<2.5) and Vector3.new(best.Position.X,me.Y,best.Position.Z)-dir*4.5 or me
			ch():PivotTo(CFrame.lookAt(at,at+dir))
		else o.noEnemy=true end
		if o.ults<@ULTS@ and P:GetAttribute("UltimateReady") then
			ultUntil=os.clock()+3.5
			local before=o.hits
			ctx.Ultimate:Fire(true) task.wait() ctx.Ultimate:Fire(false)
			o.ults+=1
			task.wait(3.5)
			o.ultHits=(o.ultHits or 0)+o.hits-before
		else
			ctx.Attack:Fire(true) task.wait(0.05) ctx.Attack:Fire(false) o.attacks+=1
			task.wait(0.12)
		end
	end
	task.wait(1)
	c:Disconnect()
	RunService:UnbindFromRenderStep("QaCamA") RunService:UnbindFromRenderStep("QaCamB")
	o.secs=math.floor((os.clock()-t0)*10)/10
	o.fps=math.floor(o.frames/(os.clock()-t0))
	o.arm=P:GetAttribute("FieldArm")
	o.done=true
end
if @ASYNC@ then task.spawn(run) return {started=true} end
run()
return o
'''
LOOK = r'''local c=workspace.CurrentCamera local l=c.CFrame.LookVector
return {pitch=math.floor(math.deg(math.asin(l.Y))*100)/100,yaw=math.floor(math.deg(math.atan2(l.X,l.Z))*100)/100,type=c.CameraType.Name,hits=_G.qaCam and _G.qaCam.hits or 0}'''
DRAG = [dict(action="moveTo", x=300, y=200), dict(action="mouseButtonDown", mouse_button="right"), dict(action="wait", wait_time_ms=80)] + \
    [a for i in range(1, 7) for a in (dict(action="moveTo", x=300 + 15 * i, y=200 + 4 * i), dict(action="wait", wait_time_ms=40))] + \
    [dict(action="mouseButtonUp", mouse_button="right")]


def fight_lua(hits, ults, secs, run_async=False):
    return lua(FIGHT, **{"@HITS@": hits, "@ULTS@": ults, "@MAX@": secs, "@ASYNC@": "true" if run_async else "false"})


def round2(v):
    return {k: (round(x, 3) if isinstance(x, float) else x) for k, x in v.items()}


def turn(tag):
    """Right-drag by the player: before, just after, and 1.5 s later."""
    a = lua(LOOK)
    mouse(DRAG)
    b = lua(LOOK)
    time.sleep(1.5)
    c = lua(LOOK)
    put("turn " + tag, dict(before=a, after=b, later=c))


def cam_test():
    put("keep", lua(KEEP, "Server"))
    turn("idle control")
    for arm in ("sword_4", "spear_4", "fan_4"):
        e = tm.equip(arm)
        put("equip " + arm, {k: e.get(k) for k in ("arm", "tries", "reply")})
        put("field " + arm, lua(GOFIELD, "Server"))
        time.sleep(3)
        lua('closeUi() freeCam() return {}')
        put("cam " + arm, round2(fight_lua(30, 2, 90)))
        fight_lua(1000, 0, 7, True)
        time.sleep(1.2)
        turn("fighting " + arm)
        time.sleep(4)
        put("cam turned " + arm, round2(lua('local t=tick() repeat task.wait(0.2) until _G.qaCam.done or tick()-t>10 return _G.qaCam')))
    lua('if _G.qaKeep then _G.qaKeep:Disconnect() end return {}', "Server")


def arrow_turn(tag):
    a = lua(LOOK)
    keys([dict(action="keyDown", key_code="Left"), dict(action="wait", wait_time_ms=500), dict(action="keyUp", key_code="Left")])
    b = lua(LOOK)
    time.sleep(1.5)
    put("keyturn " + tag, dict(before=a, after=b, later=lua(LOOK)))


def turn_test():
    put("keep", lua(KEEP, "Server"))
    arrow_turn("idle control")
    put("equip", {"arm": tm.equip("sword_4").get("arm")})
    put("field", lua(GOFIELD, "Server"))
    time.sleep(3)
    lua('closeUi() freeCam() return {}')
    fight_lua(1000, 0, 9, True)
    time.sleep(1.2)
    arrow_turn("fighting")
    put("cam turned", round2(lua('local t=tick() repeat task.wait(0.2) until _G.qaCam.done or tick()-t>10 return _G.qaCam')))
    lua('if _G.qaKeep then _G.qaKeep:Disconnect() end return {}', "Server")


# ---------------------------------------------------------------- normal view stills (PC)
CAMINFO = r'''local c=workspace.CurrentCamera local base=towerOf().Base
local f=flatten(base.CFrame.LookVector).Unit
local l=flatten(c.CFrame.LookVector).Unit
local want=-f
return {err=math.deg(math.atan2(want:Cross(l).Y,want:Dot(l))),dist=math.floor((c.CFrame.Position-hrp().Position).Magnitude),pitch=math.floor(math.deg(math.asin(c.CFrame.LookVector.Y))),height=base.Size.Y}'''
STAND = r'''
closeUi() freeCam()
local base=towerOf().Base
local f=flatten(base.CFrame.LookVector).Unit
local d=CFrame.Angles(0,math.rad(@ANG@),0):VectorToWorldSpace(f)
local p=base.Position+d*@D@
local at=Vector3.new(p.X,myPlot().Floor.Position.Y+3.3,p.Z)
hrp().CFrame=CFrame.lookAt(at,Vector3.new(base.Position.X,at.Y,base.Position.Z))
task.wait(1.5)
return {}
'''
# Projected targets of the frame: tower (foot, middle, top), its bar, the lord; what covers each of them.
CHECK = r'''
local c=workspace.CurrentCamera
local tw=towerOf() local base=tw.Base
local vp=c.ViewportSize
local rp=RaycastParams.new() rp.FilterType=Enum.RaycastFilterType.Exclude
local function drawnAt(x,y)
	for _,g in ipairs(P.PlayerGui:GetGuiObjectsAtPosition(x,y)) do
		local s=g:FindFirstAncestorOfClass("ScreenGui")
		if s and s.Name~="TowerHealth" and (g.BackgroundTransparency<0.9 or (g:IsA("TextLabel") and g.Text~="") or (g:IsA("ImageLabel") and g.Image~="")) and g.AbsoluteSize.X<vp.X*0.9 then return s.Name.."."..g.Name end
	end
end
local function see(point,skip)
	local v,on=c:WorldToViewportPoint(point)
	if not on then return {off=true} end
	local ignore={ch(),workspace:FindFirstChild("TowerFx"),skip}
	local from=c.CFrame.Position
	local block
	for _=1,8 do
		rp.FilterDescendantsInstances=ignore
		local r=workspace:Raycast(from,point-from,rp)
		if not r then break end
		if r.Instance.Transparency<0.7 then block=r.Instance:GetFullName():gsub("^Workspace%.","") break end
		table.insert(ignore,r.Instance)
	end
	local s=c:WorldToScreenPoint(point)
	return {x=math.floor(v.X/vp.X*100)/100,y=math.floor(v.Y/vp.Y*100)/100,block=block,gui=drawnAt(s.X,s.Y)}
end
local h=base.Size.Y/2
local out={foot=see(base.Position+Vector3.new(0,-h+1.5,0),tw),mid=see(base.Position,tw),top=see(base.Position+Vector3.new(0,h-0.5,0),tw),
	lord=see(hrp().Position+Vector3.new(0,1.5,0),tw),state=stateOf(tw),hp=hpOf(tw),camDist=math.floor((c.CFrame.Position-hrp().Position).Magnitude),
	pitch=math.floor(math.deg(math.asin(c.CFrame.LookVector.Y))),guards=#garr()}
for _,g in ipairs(P.PlayerGui:GetChildren()) do if g.Name=="TowerHealth" and g.Adornee then
	out.barOffset=g.StudsOffsetWorldSpace.Y
	out.bar=see(g.Adornee.Position+g.StudsOffsetWorldSpace,tw) end end
return out
'''


def align():
    log = []
    for _ in range(6):
        v = lua(CAMINFO)
        log.append(v)
        err = v["err"]
        if abs(err) < 8:
            break
        k = "Left" if err < 0 else "Right"
        keys([dict(action="keyDown", key_code=k), dict(action="wait", wait_time_ms=max(30, min(1500, int(abs(err) / 120 * 1000)))),
              dict(action="keyUp", key_code=k)])
        time.sleep(0.6)
        w = lua(CAMINFO)
        if abs(w["err"]) > abs(err) + 3:  # other key turns the right way
            k = "Right" if k == "Left" else "Left"
            keys([dict(action="keyDown", key_code=k), dict(action="wait", wait_time_ms=max(30, int(abs(w["err"]) / 120 * 1000))),
                  dict(action="keyUp", key_code=k)])
    return log[-1]


def good(v):
    return all(not (p.get("off") or p.get("block") or p.get("gui")) for p in (v.get(k) or {} for k in ("mid", "top", "lord", "bar")))


def frame(name, caption, d=11):
    """Tries a few spots beside the tower; keeps the first where nothing covers tower, bar or lord."""
    best = None
    for ang, dist in ((28, d), (-28, d), (40, d + 2), (-40, d + 2), (18, d + 4)):
        lua(STAND, **{"@ANG@": ang, "@D@": dist})
        cam = align()
        lua(STAND, **{"@ANG@": ang, "@D@": dist})
        v = lua(CHECK)
        bad = sum(1 for k in ("foot", "mid", "top", "lord", "bar") for p in [v.get(k)] if p and (p.get("off") or p.get("block") or p.get("gui")))
        if best is None or bad < best[0]:
            best = (bad, ang, dist, v)
        if good(v):
            break
    bad, ang, dist, v = best
    lua(STAND, **{"@ANG@": ang, "@D@": dist})
    v = lua(CHECK)
    put("frame " + name, dict(spot=[ang, dist], camErr=round(cam["err"]), check=v))
    save(grab_img(), name, caption)


ARROWS = r'''
closeUi()
local base=towerOf().Base
local f=flatten(base.CFrame.LookVector).Unit
local d=CFrame.Angles(0,math.rad(@ANG@),0):VectorToWorldSpace(f)
local p=base.Position+d*@D@
hrp().CFrame=CFrame.lookAt(Vector3.new(p.X,myPlot().Floor.Position.Y+3.3,p.Z),Vector3.new(base.Position.X,myPlot().Floor.Position.Y+3.3,base.Position.Z))
local c=workspace.CurrentCamera
local rp=RaycastParams.new() rp.FilterType=Enum.RaycastFilterType.Exclude
local function clear(point)
	local v,on=c:WorldToViewportPoint(point)
	if not on or v.X>c.ViewportSize.X*0.72 and v.Y<c.ViewportSize.Y*0.15 then return false end
	rp.FilterDescendantsInstances={ch(),workspace:FindFirstChild("TowerFx"),towerOf()}
	local from=c.CFrame.Position
	local r=workspace:Raycast(from,point-from,rp)
	return not r or r.Instance.Transparency>=0.7
end
local function ms() return DateTime.now().UnixTimestampMillis/1000 end
local out={shots={},hits={},frames={}}
local c1=net.TowerShot.OnClientEvent:Connect(function() table.insert(out.shots,ms()) end)
local c2=net.StealHit.OnClientEvent:Connect(function(v,kind) if kind=="arrow" then table.insert(out.hits,ms()) end end)
local c3=RunService.RenderStepped:Connect(function()
	local fx=workspace:FindFirstChild("TowerFx")
	local a
	for _,m in ipairs(fx and fx:GetChildren() or {}) do if m.Name=="TowerArrow" then local part=m:IsA("BasePart") and m or m:FindFirstChildWhichIsA("BasePart") if part then a=clear(part.Position) end end end
	local ring=false for _,x in ipairs(ch():GetDescendants()) do if x.Name=="TowerSlowRing" then ring=true end end
	local view=clear(hrp().Position+Vector3.new(0,1.5,0)) and clear(base.Position) and clear(base.Position+Vector3.new(0,base.Size.Y/2-0.5,0))
	table.insert(out.frames,{t=ms(),arrow=a,ring=ring,view=view})
end)
local t0=os.clock()
while os.clock()-t0<@SECS@ and #out.shots<4 do task.wait(0.05) end
task.wait(1.6)
c1:Disconnect() c2:Disconnect() c3:Disconnect()
out.carried=#carried()
return out
'''


def arrows(ang, d):
    box = {}

    def work():
        box["r"] = lua(ARROWS, **{"@ANG@": ang, "@D@": d, "@SECS@": 12})
    thread = threading.Thread(target=work)
    thread.start()
    frames = []
    while thread.is_alive() and len(frames) < 700:
        t = time.time()
        frames.append((t, grab_img()))
        time.sleep(0.02)
    thread.join()
    r = box["r"]
    found = {}
    recs = r.get("frames") or []

    def near(t):
        return min(frames, key=lambda f: abs(f[0] - t))

    def rec(t):
        return min(recs, key=lambda x: abs(x["t"] - t))
    for t, img in frames:
        x = rec(t)
        if "arrow" not in found and x.get("arrow") and x.get("view"):
            found["arrow"] = (img, x)
    for h in r.get("hits") or []:
        for tag, off in (("hit", 0.08), ("ring", 0.5)):
            t, img = near(h + off)
            x = rec(t)
            if tag not in found and x.get("view") and (tag != "ring" or x.get("ring")):
                found[tag] = (img, x)
    return r, found


def stills():
    put("repair 0", {k: v for k, v in tm.repair_tower().items() if k != "presses"})
    mouse([dict(action="moveTo", x=400, y=250), dict(action="scrollDown"), dict(action="moveTo", x=3, y=3)])  # one notch out
    time.sleep(1)
    put("zoom", lua(CAMINFO))
    frame("whole", "完好")
    put("damage", run_server_hp(150))
    time.sleep(1.5)
    frame("damaged", "受損血條")
    run_server_hp(350)
    put("equip", {"arm": tm.equip("sword_4").get("arm")})
    picked, result = tm.fight()
    put("broke", {k: result.get(k) for k in ("start", "left", "hits", "secs", "err")})
    put("left", lua(tm.LEAVE_CITY))
    time.sleep(1)
    frame("broken", "打壞")
    put("repair 1", {k: v for k, v in tm.repair_tower().items() if k != "presses"})
    put("carry", tm.take_general())
    got = {}
    for ang, d in ((28, 12), (-28, 12), (40, 14)):
        lua(STAND, **{"@ANG@": ang, "@D@": d})
        align()
        r, found = arrows(ang, d)
        put(f"arrows {ang}", dict(shots=len(r.get("shots") or []), hits=len(r.get("hits") or []), carried=r.get("carried"), found=sorted(found)))
        for tag, (img, x) in found.items():
            if tag not in got:
                got[tag] = img
                save(img, tag, dict(arrow="射箭（箭在空中）", hit="小偷中箭", ring="減速圈")[tag])
        if len(got) == 3 or not r.get("carried"):
            break
    put("arrow stills", dict(got=sorted(got), check=lua(CHECK)))


def run_server_hp(hp):
    return tm.run.lua("Server", '''local p=game:GetService("Players"):GetPlayers()[1]
for _,m in ipairs(workspace.World:GetDescendants()) do if m.Name=="ArrowTower" and m.Parent:GetAttribute("OwnerUserId")==p.UserId then m:SetAttribute("TowerHp",%d) return {hp=%d} end end return {hp="none"}''' % (hp, hp))


# ---------------------------------------------------------------- phone bar (iphone_14)
BAR = r'''
closeUi() freeCam()
local base=towerOf().Base
local c=workspace.CurrentCamera
-- touch cameras follow the lord: placed along the camera's own heading, so the camera is never written
local f=-flatten(c.CFrame.LookVector).Unit
local p=base.Position+f*@D@
local at=Vector3.new(p.X,myPlot().Floor.Position.Y+3.3,p.Z)
hrp().CFrame=CFrame.lookAt(at,Vector3.new(base.Position.X,at.Y,base.Position.Z))
task.wait(12)
local bar for _,g in ipairs(P.PlayerGui:GetChildren()) do if g.Name=="TowerHealth" and g.Adornee then bar=g end end
if not bar then return {nobar=true} end
local vp=c.ViewportSize
local o={vp={vp.X,vp.Y},offsetStart=bar.StudsOffsetWorldSpace.Y,n=0,outside=0,maxStepY=0,minY=1e9,maxY=-1e9}
local last
local t0=os.clock()
while o.n<60 do
	RunService.RenderStepped:Wait() o.n+=1
	local v=c:WorldToViewportPoint(bar.Adornee.Position+bar.StudsOffsetWorldSpace)
	local s=bar.AbsoluteSize
	local r={v.X-s.X/2,v.Y-s.Y/2,v.X+s.X/2,v.Y+s.Y/2}
	if v.Z<=0 or r[1]<0 or r[2]<0 or r[3]>vp.X or r[4]>vp.Y then o.outside+=1 end
	if last then o.maxStepY=math.max(o.maxStepY,math.abs(v.Y-last)) end
	last=v.Y o.minY=math.min(o.minY,v.Y) o.maxY=math.max(o.maxY,v.Y)
	o.rect={math.floor(r[1]),math.floor(r[2]),math.floor(r[3]),math.floor(r[4])}
end
o.fps=math.floor(60/(os.clock()-t0))
o.offsetEnd=bar.StudsOffsetWorldSpace.Y
o.enabled=bar.Enabled
local b=c:WorldToViewportPoint(base.Position) o.towerOnScreen=b.Z>0 and b.X>0 and b.X<vp.X
o.dist=math.floor((hrp().Position-base.Position).Magnitude*10)/10
return o
'''
DEVICE = 'local s=game:GetService("StudioDeviceSimulatorService") s:SetDeviceAsync("iphone_14") task.wait(1) s:SetOrientationAsync(Enum.ScreenOrientation.LandscapeRight) task.wait(1) pcall(function() s:SetScalingModeAsync(Enum.DeviceSimulatorScalingMode.ActualResolution) end) task.wait(1) return {d=tostring(s:GetDeviceAsync()),vp=tostring(workspace.CurrentCamera.ViewportSize)}'


def bars(tag, shots):
    for d in (8, 15, 25):
        v = lua(BAR, **{"@D@": d})
        put(f"{tag} bar{d}", v)
        if shots and d == 15:
            save(grab_img(), "phone-damaged", "手機 iphone_14：受損血條")


def phone():
    lua('closeUi() freeCam() hrp().CFrame=nearTower(3) task.wait(3) return {}')
    put("build ui", lua('local t={} for _,g in ipairs(P.PlayerGui.PromptUi:GetChildren()) do if g.Visible then table.insert(t,{math.floor(g.Shell.AbsolutePosition.X),math.floor(g.Shell.AbsolutePosition.Y)}) end end return {pills=t,state=stateOf(towerOf())}'))
    save(grab_img(), "phone-build", "手機 iphone_14：建造提示")
    if (report["build ui"].get("pills") or None) is not None:
        put("built", tm.repair_tower().get("state"))
    put("damage", run_server_hp(200))
    time.sleep(1)
    bars("phone", True)


# ---------------------------------------------------------------- session
def session():
    run = qt.Run(os.environ["QA_STUDIO_ID"])
    tm.run = run
    run.studio.connect()
    qp.studio, qp.SID = run.studio, run.sid
    qp.HWND = qp.window()
    if run.mode() != "Edit":
        sys.exit("needs Edit")
    qt.check_memory("before Play", 4 * 1024 * 1024)
    started = False
    try:
        if WHAT == "phone":
            put("device", run.lua("Edit", DEVICE))
        run.tool("start_stop_play", is_start=True)
        started = True
        qt.wait_until(lambda: run.mode() == "Play", 60, "Play")
        qt.wait_until(lambda: run.lua("Server", qt.OWNED)["ready"], 60, "city")
        run.lua("Server", qt.SERVER_DEBUG_ON)
        put("setup", [run.lua("Server", qt.HOME), lua(qt.SETUP)])
        put("daily", lua('local t=tick() repeat task.wait(0.5) until P:GetAttribute("DailyOpen") or tick()-t>14 local o=P:GetAttribute("DailyOpen")==true task.wait(0.5) closeUi() return {open=o,secs=tick()-t}'))
        lua('return {gm=tostring(gm:InvokeServer("add",200000))}')
        put("card", qp.clear_card() or {})
        qp.viewport()
        qt.check_memory("before test", 3 * 1024 * 1024)
        if WHAT == "cam":
            cam_test()
        elif WHAT == "turn":
            turn_test()
        elif WHAT == "stills":
            stills()
            run_server_hp(200)
            put("pc bar", [lua(BAR, **{"@D@": d}) for d in (8, 15, 25)])
        else:
            phone()
    except Exception as exc:
        put("DRIVER ERROR", repr(exc)[:700])
    finally:
        try:
            if started:
                text = run.tool("get_console_output")
                (SHOTS / f"qa-cam8-{WHAT}-console.txt").write_text(text, encoding="utf-8")
                put("console", [x for x in text.splitlines() if any(k in x.lower() for k in ("error", "stack begin", "attempt to", "infinite yield"))][-10:])
                run.lua("Server", qt.SERVER_DEBUG_OFF)
                run.tool("start_stop_play", is_start=False)
                time.sleep(3)
        finally:
            if WHAT == "phone":
                put("device restored", run.lua("Edit", 'local s=game:GetService("StudioDeviceSimulatorService") s:StopSimulationAsync() task.wait(1) return {d=tostring(s:GetDeviceAsync())}'))
            run.studio.close()


def sheet():
    font = ImageFont.truetype("C:/Windows/Fonts/msjh.ttc", 22)
    seen = {}
    for name in ("stills", "phone"):
        p = SHOTS / f"qa-cam8-{name}.json"
        if p.exists():
            for f, c in json.loads(p.read_text(encoding="utf-8")).get("shots", []):
                seen[c] = f
    cells = []
    for caption, f in seen.items():
        im = Image.open(f)
        im = im.resize((720, round(im.height * 720 / im.width)), Image.LANCZOS)
        cell = Image.new("RGB", (720, im.height + 34), (20, 20, 20))
        cell.paste(im, (0, 34))
        ImageDraw.Draw(cell).text((8, 3), caption, font=font, fill=(255, 255, 255))
        cells.append(cell)
    h = max(c.height for c in cells)
    out = Image.new("RGB", (1446, (len(cells) + 1) // 2 * (h + 6)), (60, 60, 60))
    for i, c in enumerate(cells):
        out.paste(c, (i % 2 * 726, i // 2 * (h + 6)))
    path = SHOTS / "tower8-overview.png"
    if path.exists():
        path = SHOTS / "tower8-overview-2.png"
    out.save(path)
    print(path, list(seen))


if WHAT == "sheet":
    sheet()
else:
    session()
