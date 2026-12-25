"""python -B -X utf8 tools/qa-tower-more.py [dps] [stills] [leave] [phone]   (QA_STUDIO_ID; needs Pillow)
Arrow tower: hits to break per weapon, stills, arrows after the thief leaves, phone pills. Numbers: scratch-shots/qa-tower-more.json."""
import importlib.util, json, os, re, sys, threading, time
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageGrab

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "scratch-shots"
sys.path.append(str(ROOT / "tools"))


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), ROOT / "tools" / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


qt, qp = load("qa-tower"), load("qa-prompts")
report, shots = {}, []
run = None


def lua(code, side="Client", kit=True, **subs):
    for k, v in subs.items():
        code = code.replace(k, str(v))
    return run.lua(side, code, kit=kit and side == "Client")


def put(key, value):
    report[key] = value
    print(f"[{key}] {json.dumps(value, ensure_ascii=False)}", flush=True)
    (SHOTS / "qa-tower-more.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")


GOLD = 'return {gm=tostring(gm:InvokeServer("add",40000))}'
EQUIP = r'''
if P:GetAttribute("FieldArm")~="@ARM@" then
	local smith=workspace.World.Armory["軍械官"].HumanoidRootPart
	local prompt=smith.TalkSmith
	for _=1,3 do
		ch():PivotTo(CFrame.new(smith.Position+smith.CFrame.LookVector*5+Vector3.new(0,1,0)))
		task.wait(0.8)
		prompt:InputHoldBegin() task.wait(prompt.HoldDuration+0.2) prompt:InputHoldEnd()
		task.wait(0.5)
		RS.ArmoryTalk:FireServer("@ARM@",true) task.wait(0.7)
		RS.ArmoryTalk:FireServer("close",false) task.wait(0.3)
		if P:GetAttribute("FieldArm")=="@ARM@" then break end
	end
end
return {arm=P:GetAttribute("FieldArm")}
'''
LEAVE_CITY = r'''
local fl=myPlot():FindFirstChild("Floor")
local out=fl.Position+fl.CFrame.RightVector*(fl.Size.X/2+25)
hrp().CFrame=CFrame.new(out.X,out.Y+4,out.Z)
local t=tick()
repeat task.wait(0.5) until #garr()==0 or tick()-t>18
return {guards=#garr(),secs=math.floor(tick()-t),carried=#carried()}
'''
DIAG = r'''
local open={}
for _,n in ipairs({"DailyOpen","FieldInputLocked","InTutorial","RosterOpen","ArmoryOpen","InventoryOpen","StarterPackOpen","RecruitCardOpen"}) do
	if P:GetAttribute(n) then table.insert(open,n) end
end
local pills={}
local ui=P.PlayerGui:FindFirstChild("PromptUi")
for _,g in ipairs(ui and ui:GetChildren() or {}) do
	if g:IsA("GuiObject") and g.Visible then
		local t={} for _,l in ipairs(g:GetDescendants()) do if l:IsA("TextLabel") and l.Visible and l.Text~="" then table.insert(t,l.Text) end end
		table.insert(pills,table.concat(t," "))
	end
end
local tw=towerOf()
local at=tw and tw:FindFirstChild("Base")
return {open=open,cam=workspace.CurrentCamera.CameraType.Name,pills=pills,dist=at and math.floor((hrp().Position-at.Position).Magnitude*10)/10,state=stateOf(tw),hp=hpOf(tw)}
'''
SMITH = r'''
local p=game:GetService("Players"):GetPlayers()[1]
local a=workspace.World.Armory
local r=a:FindFirstChild("軍械官",true).HumanoidRootPart
p:RequestStreamAroundAsync(r.Position,8)
p.Character:PivotTo(CFrame.lookAt(r.Position+r.CFrame.LookVector*5+Vector3.new(0,1,0),r.Position))
return {ok=true}
'''


def equip(arm):
    out = {}
    for attempt in range(3):
        before = lua('return {arm=P:GetAttribute("FieldArm")}').get("arm")
        if before == arm:
            return dict(arm=arm, tries=attempt)
        lua('closeUi() freeCam() return {}')
        run.lua("Server", SMITH)
        time.sleep(1.5)
        out["diag"] = lua('closeUi() ' + DIAG)
        run.press_e(900)
        time.sleep(0.8)
        out = dict(out, **lua(BUY, **{"@ARM@": arm}))
        if out.get("arm") == arm:
            break
        time.sleep(1)
    return out


BUY = r'''
gm:InvokeServer("add",200000)
local got
local c=RS.ArmoryTalk.OnClientEvent:Connect(function(text) got=text end)
task.wait(0.4)
RS.ArmoryTalk:FireServer("@ARM@",true) task.wait(0.8)
RS.ArmoryTalk:FireServer("close",false) task.wait(0.5)
c:Disconnect()
closeUi()
return {arm=P:GetAttribute("FieldArm"),reply=got}
'''
STAND_TOWER = 'closeUi() hrp().CFrame=nearTower(3) task.wait(0.6) local tw=towerOf() return {state=stateOf(tw),hp=hpOf(tw),enabled=towerPrompt(tw).Enabled}'
DPS = r'''
closeUi()
local atk,ult=remote("Attack"),remote("Ultimate")
local t0=os.clock()
repeat task.wait(0.1) until #garr()>0 or os.clock()-t0>5
if #garr()==0 then return {err="no siege",alerts=_G.QA_TOWER.alerts} end
local function place()
	local base=towerOf().Base
	local p=(base.CFrame*CFrame.new(4.5,-base.Size.Y/2+3,0)).Position
	local dir=flatten(base.Position-p).Unit
	hrp().CFrame=CFrame.lookAt(p,p+dir)
	hum().Health=hum().MaxHealth
	return dir
end
place() task.wait(0.4)
local log,last={},hpOf(towerOf())
local start=last
local t1,nextA,first,fired=os.clock(),0,nil,false
local stop=@STOP@
while os.clock()-t1<60 do
	local tw=towerOf()
	if stateOf(tw)~="whole" then
		table.insert(log,{t=os.clock(),d=last}) last=0 break
	end
	local hp=hpOf(tw)
	if hp~=last then table.insert(log,{t=os.clock(),d=last-hp}) last=hp end
	if hp<=stop then break end
	local dir=place()
	if os.clock()>=nextA then
		first=first or os.clock()
		if @ULT@ and not fired then ult:FireServer(dir) fired=true end
		atk:FireServer(dir) nextA=os.clock()+0.05
	end
	task.wait()
end
local ds={}
for _,h in ipairs(log) do table.insert(ds,math.floor(h.d*10)/10) end
return {start=start,left=last,hits=#log,secs=#log>0 and math.floor((log[#log].t-first)*100)/100,damages=ds}
'''

WEAPONS = [("sword_1", False), ("spear_1", False), ("fan_1", False), ("sword_4", False), ("spear_4", False), ("fan_4", False)]


def repair_tower():
    """Ends the war, then pays at the tower (real E press) until it is whole at full health."""
    if lua("return {n=#carried()}")["n"] > 0:  # only death or delivery ends a carry
        run.lua("Server", qt.KILL_THIEF)
        lua('local t=tick() task.wait(3) repeat task.wait(0.5) until (hum() and hum().Health>0 and hrp() and #carried()==0) or tick()-t>25 task.wait(1) closeUi() return {}')
        run.lua("Server", qt.HOME)
        run.lua("Server", qt.BUFF)
        time.sleep(1)
    lua(LEAVE_CITY)
    s = lua(STAND_TOWER)
    log = []
    for _ in range(3):
        if s["state"] == "whole" and s["hp"] >= qt.TOWER_HP:
            break
        lua('closeUi() freeCam() return {}')
        time.sleep(0.8)
        before = lua(DIAG)
        run.press_e()
        time.sleep(1)
        s = lua(STAND_TOWER)
        log.append(dict(before=before, after=dict(s)))
    s["presses"] = log
    return s


def challenge():
    run.lua("Server", qt.HOME)
    pick = lua(qt.SHOOT_A)
    run.lua("Server", qt.BUFF)
    run.press_e()
    return pick


def dps(stop=0, ult=False):
    return lua(DPS, **{"@STOP@": stop, "@ULT@": "true" if ult else "false"})


def fight(stop=0, ult=False):
    """Challenge and hit the tower; waits out the garrison cooldown ('N 秒後再挑戰')."""
    for _ in range(3):
        picked = challenge().get("picked")
        result = dps(stop=stop, ult=ult)
        wait = re.findall(r"(\d+) 秒後再挑戰", " ".join(result.get("alerts") or []))
        if result.get("err") != "no siege" or not wait:
            break
        time.sleep(int(wait[-1]) + 2)
    return picked, result


def phase_generals():
    out = {}
    for plot, d in (("Plot11", "Display2"), ("Plot11", "Display3"), ("Plot12", "Display1"), ("Plot12", "Display2")):
        r = qp.scene(qp.G.format(plot, d), k=3)
        out[plot + "." + d] = dict(pills=[x["text"] for x in r["pills"]], near=r["near"][:4])
    lua('P:SetAttribute("QaGen",(P:GetAttribute("QaGen") or 0)+1) task.wait(0.2) freeCam() return {}')
    put("generals near", out)


def phase_dps():
    only = os.environ.get("QA_ARMS")
    for arm, ult in WEAPONS:
        if only and arm not in only.split(","):
            continue
        name = arm + ("+ult" if ult else "")
        try:
            row = dict(tower=repair_tower(), equip=equip(arm))
            if row["equip"].get("arm") != arm:
                put("dps " + name, row)
                continue
            row["pick"], row["result"] = fight(ult=ult)
        except Exception as exc:
            row = dict(error=str(exc)[:300])
        put("dps " + name, row)


# ---------------------------------------------------------------- stills
grab_frames = []


def capture(seconds):
    frames, end = [], time.time() + seconds
    while time.time() < end:
        t = time.time()
        frames.append((t, ImageGrab.grab(window=qp.HWND).convert("RGB").crop(qp.VP)))
        time.sleep(0.03)
    return frames


def save(img, name, caption):
    img.save(SHOTS / f"tower3-{name}.png")
    shots.append((SHOTS / f"tower3-{name}.png", caption))


def shot(name, caption):
    save(ImageGrab.grab(window=qp.HWND).convert("RGB").crop(qp.VP), name, caption)


CLOSE_CAM = r'''
local tw=towerOf()
local base=tw.Base
if "@WHAT@"=="tower" then
	local at=base.Position+Vector3.new(0,@UP@,0)
	local f=flatten(base.CFrame.LookVector).Unit
	local eye=base.Position+(CFrame.Angles(0,math.rad(35),0):VectorToWorldSpace(f))*26+Vector3.new(0,10,0)
	hold(CFrame.lookAt(eye,at))
elseif "@WHAT@"=="thief" then
	local r=hrp().Position
	local to=flatten(base.Position-r).Unit
	local side=Vector3.new(-to.Z,0,to.X)
	hold(CFrame.lookAt(r+side*11-to*4+Vector3.new(0,4,0),r+to*2))
else freeCam() end
task.wait(0.4)
local bar
for _,g in ipairs(P.PlayerGui:GetChildren()) do
	if g.Name=="TowerHealth" then
		local v,on=workspace.CurrentCamera:WorldToViewportPoint(g.Adornee.Position+g.StudsOffsetWorldSpace)
		bar={on=on,x=math.floor(v.X),y=math.floor(v.Y),w=math.floor(g.AbsoluteSize.X),h=math.floor(g.AbsoluteSize.Y),fill=math.floor((g:FindFirstChild("fill",true) or g:FindFirstChild("Fill",true) or {Size=UDim2.new(-1,0,0,0)}).Size.X.Scale*100)}
	end
end
return {bar=bar,state=stateOf(tw),hp=hpOf(tw),clock=game:GetService("Lighting").ClockTime,vp=tostring(workspace.CurrentCamera.ViewportSize)}
'''

# stand the thief a few studs from the tower and record arrows, hits and marks for @SECS@ s
WATCH_ARROWS = r'''
closeUi()
local base=towerOf().Base
local f=flatten(myPlot().Floor.Position-base.Position).Unit
local p=base.Position+f*14 p=Vector3.new(p.X,base.Position.Y-base.Size.Y/2+3.2,p.Z)
hrp().CFrame=CFrame.lookAt(p,Vector3.new(base.Position.X,p.Y,base.Position.Z))
local ms=function() return DateTime.now().UnixTimestampMillis/1000 end
local out={shots={},hits={},arrows={},rings={}}
local c1=net.TowerShot.OnClientEvent:Connect(function() table.insert(out.shots,ms()) end)
local c2=net.StealHit.OnClientEvent:Connect(function(v,kind) if kind=="arrow" then table.insert(out.hits,ms()) end end)
local seen,rings={},{}
local c3=RunService.RenderStepped:Connect(function()
	local fx=workspace:FindFirstChild("TowerFx")
	for _,m in ipairs(fx and fx:GetChildren() or {}) do
		if m.Name=="TowerArrow" then
			local s=seen[m] if not s then s={t0=ms(),n=0,on=0} seen[m]=s end
			local part=m:FindFirstChildWhichIsA("BasePart")
			if part then local _,on=workspace.CurrentCamera:WorldToViewportPoint(part.Position) s.n+=1 if on then s.on+=1 end s.t1=ms() end
		end
	end
	for _,d in ipairs(ch():GetDescendants()) do
		if d.Name=="TowerSlowRing" then local s=rings[d] if not s then s={t0=ms()} rings[d]=s end s.t1=ms() end
	end
end)
local t0=os.clock()
while os.clock()-t0<@SECS@ and #out.shots<@N@ do task.wait(0.05) end
task.wait(1.6)
c1:Disconnect() c2:Disconnect() c3:Disconnect()
local fx=workspace:FindFirstChild("TowerFx")
out.fxLeft={} for _,c in ipairs(fx and fx:GetChildren() or {}) do table.insert(out.fxLeft,c.Name) end
out.marksLeft=0 for _,d in ipairs(workspace:GetDescendants()) do if d.Name=="TowerSlowRing" or d.Name=="TowerSlowSpot" then out.marksLeft+=1 end end
out.ws=hum().WalkSpeed
for _,s in pairs(seen) do table.insert(out.arrows,{life=math.floor((s.t1-s.t0)*100)/100,onShare=math.floor(s.on/math.max(s.n,1)*100)/100}) end
for _,s in pairs(rings) do table.insert(out.rings,math.floor((s.t1-s.t0)*100)/100) end
return out
'''
LEFTOVER = r'''
task.wait(3)
local fx=workspace:FindFirstChild("TowerFx")
local names,rings={},0
for _,c in ipairs(fx and fx:GetChildren() or {}) do table.insert(names,c.Name) end
for _,d in ipairs(workspace:GetDescendants()) do if d.Name=="TowerSlowRing" or d.Name=="TowerSlowSpot" then rings+=1 end end
return {fx=names,marks=rings}
'''


def cam(what, up=5):
    return lua(CLOSE_CAM, **{"@WHAT@": what, "@UP@": up})


def pair(name, caption, up=5, what="tower"):
    """Normal follow camera, then a close view."""
    rows = [cam("none")]
    time.sleep(0.6)
    shot(name + "-day", caption + "（一般遊玩鏡頭）")
    rows.append(cam(what, up))
    shot(name + "-close", caption + "（近景）")
    cam("none")
    return rows


def arrows(tag, caption, n):
    box = {}

    def work():
        box["r"] = lua(WATCH_ARROWS, **{"@SECS@": 2.2 * n + 2, "@N@": n})
    thread = threading.Thread(target=work)
    thread.start()
    frames = []
    while thread.is_alive() and len(frames) < 700:
        t = time.time()
        frames.append((t, ImageGrab.grab(window=qp.HWND).convert("RGB").crop(qp.VP)))
        time.sleep(0.04)
    thread.join()
    r = box["r"]

    def near(t):
        return min(frames, key=lambda f: abs(f[0] - t))
    picked = []
    for i, s in enumerate(r["shots"][:2]):
        t, img = near(s + 0.22)
        save(img, f"{tag}-arrow{i + 1}", f"{caption}：箭在空中 {i + 1}（射出後 {t - s:.2f} 秒）")
        picked.append(round(t - s, 2))
    if r["hits"]:
        h = r["hits"][0]
        for off, name, text in ((0.08, "hit", "小偷中箭"), (0.5, "ring", "減速圈")):
            t, img = near(h + off)
            save(img, f"{tag}-{name}", f"{caption}：{text}（命中後 {t - h:.2f} 秒）")
    return dict(fxLeft=r.get("fxLeft"), marksLeft=r.get("marksLeft"), walkSpeedAfter=r.get("ws"), shots=len(r["shots"]), hits=len(r["hits"]), flight=[round(h - s, 2) for s, h in zip(r["shots"], r["hits"])],
                arrows=r["arrows"], ringSecs=r["rings"], pickedOffsets=picked, frames=len(frames))


def take_general():
    for _ in range(3):
        challenge()
        siege = lua(qt.SIEGE)
        wait = re.findall(r"(\d+) 秒後再挑戰", " ".join(siege.get("alerts") or []))
        if siege.get("guards") or not wait:
            break
        time.sleep(int(wait[-1]) + 2)
    c = qt.grab(run)
    return dict(siege=siege.get("down"), carried=c["carried"])


def phase_stills():
    put("stills repair", repair_tower())
    qp.viewport()
    equip("sword_1")
    put("stills fight", fight(stop=315)[1])
    out = {}
    for stop, tag, caption in ((315, "hp90", "血條約九成"), (175, "hp50", "血條約五成"), (40, "hp10", "血條約一成")):
        out[tag] = dict(dps=dps(stop=stop))
        lua('closeUi() hrp().CFrame=nearTower(11) task.wait(0.8) return {}')
        out[tag]["views"] = pair(tag, caption, up=8)
        put("stills " + tag, out[tag])
    broke = dps()
    lua('closeUi() hrp().CFrame=nearTower(11) task.wait(1.5) return {}')
    put("stills broken", dict(dps=broke, views=pair("broken", "打壞狀態", up=2)))
    put("stills repaired", dict(tower=repair_tower()))
    time.sleep(1.5)
    lua('closeUi() hrp().CFrame=nearTower(11) task.wait(0.8) return {}')
    put("stills repaired views", pair("repaired", "修理後", up=5))
    put("stills carry", take_general())
    put("arrows day", arrows("day", "一般遊玩鏡頭", 10))
    put("leftover after 10 shots, still carrying", lua(LEFTOVER))
    cam("thief")
    lua('closeUi() local b=towerOf().Base local f=flatten(myPlot().Floor.Position-b.Position).Unit local p=b.Position+f*14 p=Vector3.new(p.X,b.Position.Y-b.Size.Y/2+3.2,p.Z) hrp().CFrame=CFrame.new(p) return {}')
    cam("thief")
    put("arrows close", arrows("close", "近景", 2))
    cam("none")
    put("leftover after leaving", dict(lua(LEAVE_CITY), **lua(LEFTOVER)))


# ---------------------------------------------------------------- arrows after leaving
RECORD = r'''
local Run=game:GetService("RunService")
local p=game:GetService("Players"):GetPlayers()[1]
local fl
for _,m in ipairs(workspace.World:GetChildren()) do if m.Name:match("^Plot%d+$") and m:GetAttribute("OwnerUserId")==p.UserId then fl=m.Floor end end
_G.qaHist={}
if _G.qaRec then _G.qaRec:Disconnect() end
_G.qaRec=Run.Heartbeat:Connect(function()
	local c=p.Character local r=c and c:FindFirstChild("HumanoidRootPart") local h=c and c:FindFirstChildOfClass("Humanoid")
	if not r or not h then return end
	local l=fl.CFrame:PointToObjectSpace(r.Position)
	table.insert(_G.qaHist,{workspace:GetServerTimeNow(),math.max(math.abs(l.X)-fl.Size.X/2,math.abs(l.Z)-fl.Size.Z/2),h.WalkSpeed})
end)
return {floor=tostring(fl.Size)}
'''
ONE_EXIT = r'''
closeUi()
local fl=myPlot().Floor
local look=flatten(fl.CFrame.LookVector).Unit
local gate=fl.Position+look*(fl.Size.Z/2)
local y=fl.Position.Y+fl.Size.Y/2+3
local function at(d) local v=gate+look*d return Vector3.new(v.X,y,v.Z) end
local function signed(pos) local l=fl.CFrame:PointToObjectSpace(pos) return math.floor(math.max(math.abs(l.X)-fl.Size.X/2,math.abs(l.Z)-fl.Size.Z/2)*10)/10 end
local ev={}
local function now() return workspace:GetServerTimeNow() end
local c1=net.TowerShot.OnClientEvent:Connect(function() table.insert(ev,{k="shot",t=now(),client=signed(hrp().Position)}) end)
local c2=net.StealHit.OnClientEvent:Connect(function(v,kind,knock) if kind=="arrow" then
	table.insert(ev,{k="hit",t=now(),client=signed(hrp().Position),knock=typeof(knock)=="Vector3" and math.floor(knock.Magnitude) or tostring(knock)}) end end)
hum().Health=hum().MaxHealth
ch():PivotTo(CFrame.lookAt(at(-@IN@),at(20)))
local t0=os.clock()
repeat task.wait() until #ev>0 or os.clock()-t0>5
task.wait(@DELAY@)
local left=now()
if "@MODE@"=="walk" then
	local t1=os.clock()
	while signed(hrp().Position)<9 and os.clock()-t1<5 do hum():MoveTo(at(14)) task.wait() end
else
	ch():PivotTo(CFrame.lookAt(at(14),at(30)))
end
local reached=signed(hrp().Position)
task.wait(5)
c1:Disconnect() c2:Disconnect()
return {ev=ev,left=left,reached=reached,final=signed(hrp().Position),carried=#carried()}
'''
AT = r'''
local out={}
local ts=game:GetService("HttpService"):JSONDecode('@TS@')
for i,t in ipairs(ts) do
	local best
	for _,s in ipairs(_G.qaHist) do if s[1]<=t then best=s else break end end
	out[i]=best and {math.floor(best[2]*10)/10,math.floor(best[3]*10)/10} or {0,0}
end
local cross
for _,s in ipairs(_G.qaHist) do if s[1]>=@LEFT@ and s[2]>0 then cross=s[1] break end end
return {at=out,cross=cross or -1}
'''


def phase_leave():
    put("leave repair", repair_tower())
    put("leave carry", take_general())
    put("leave recorder", run.lua("Server", RECORD))
    trials = [("walk", 8, d) for d in (0.0, 0.5, 1.0, 1.35, 1.7)] + [("tp", 8, d) for d in (0.3, 1.1, 1.9)]
    rows = []
    for mode, inset, delay in trials:
        r = lua(ONE_EXIT, **{"@MODE@": mode, "@IN@": inset, "@DELAY@": delay})
        ev = r.get("ev") or []
        ts = []
        for e in ev:
            ts.append(e["t"])
        s = run.lua("Server", AT.replace("@TS@", json.dumps(ts)).replace("@LEFT@", repr(r["left"])))
        cross = s["cross"]
        out = []
        for e, (server, ws) in zip(ev, s["at"] or []):
            out.append(dict(k=e["k"], sinceCross=round(e["t"] - cross, 2) if cross > 0 else None, server=server, client=e["client"],
                            ws=ws, knock=e.get("knock")))
        rows.append(dict(mode=mode, delay=delay, reached=r["reached"], carried=r["carried"], events=out))
        put(f"leave {mode} {delay}", rows[-1])


def phase_leftover():
    """Outside the city (no more arrows), 3 s later nothing of the tower's effects may remain."""
    out = lua('''local fl=myPlot().Floor local o=fl.Position+fl.CFrame.RightVector*(fl.Size.X/2+25)
hrp().CFrame=CFrame.new(o.X,o.Y+4,o.Z) task.wait(4) return {carried=#carried(),ws=hum().WalkSpeed}''')
    put("leftover outside", dict(out, **lua(LEFTOVER)))


# ---------------------------------------------------------------- phone
PHONE_UI = r'''
local function shown(g) while g and g:IsA("GuiObject") do if not g.Visible then return false end g=g.Parent end return g==nil or not g:IsA("LayerCollector") or g.Enabled end
local function rect(g) local p,s=g.AbsolutePosition,g.AbsoluteSize return {math.floor(p.X),math.floor(p.Y),math.floor(p.X+s.X),math.floor(p.Y+s.Y)} end
local function covers(r,skip)
	local out={}
	for _,sg in ipairs(P.PlayerGui:GetChildren()) do
		if sg:IsA("ScreenGui") and sg.Enabled and sg.Name~=skip then
			for _,d in ipairs(sg:GetDescendants()) do
				if d:IsA("GuiObject") and shown(d) and (d.BackgroundTransparency<0.9 or (d:IsA("TextLabel") and d.Text~="" and d.TextTransparency<0.9) or (d:IsA("ImageLabel") and d.Image~="" and d.ImageTransparency<0.9) or d:IsA("GuiButton")) then
					local q=rect(d)
					local w,h=math.min(q[3],r[3])-math.max(q[1],r[1]),math.min(q[4],r[4])-math.max(q[2],r[2])
					if w>2 and h>2 then table.insert(out,d:GetFullName():match("PlayerGui%.(.*)")) end
				end
			end
		end
	end
	return out
end
local out={vp=tostring(workspace.CurrentCamera.ViewportSize),pills={}}
local tw=towerOf()
out.state,out.hp=stateOf(tw),hpOf(tw)
out.buttons={}
for _,d in ipairs(P.PlayerGui:GetDescendants()) do
	if (d.Name=="AttackButton" or d.Name=="JumpButton" or d.Name=="UltimateButton") and d:IsA("GuiObject") and shown(d) then out.buttons[d.Name]=rect(d) end
end
for _,g in ipairs(P.PlayerGui.PromptUi:GetChildren()) do
	if g.Visible then
		local s,t=g.Shell,g.Tap
		local texts={}
		for _,l in ipairs(s.Row:GetDescendants()) do if l:IsA("TextLabel") and l.Visible then table.insert(texts,l.Text) end end
		local tc=t.AbsolutePosition+t.AbsoluteSize/2
		local r=rect(s)
		table.insert(out.pills,{text=table.concat(texts," "),r=r,size={math.floor(s.AbsoluteSize.X),math.floor(s.AbsoluteSize.Y)},
			tap={math.floor(t.AbsoluteSize.X),math.floor(t.AbsoluteSize.Y)},at={math.floor(tc.X),math.floor(tc.Y)},covered=covers(r,"PromptUi")})
	end
end
for _,g in ipairs(P.PlayerGui:GetChildren()) do
	if g.Name=="TowerHealth" then
		local v,on=workspace.CurrentCamera:WorldToViewportPoint(g.Adornee.Position+g.StudsOffsetWorldSpace)
		local s=g.AbsoluteSize
		local r={math.floor(v.X-s.X/2),math.floor(v.Y-s.Y/2),math.floor(v.X+s.X/2),math.floor(v.Y+s.Y/2)}
		out.bar={on=on,w=math.floor(s.X),h=math.floor(s.Y),r=r,covered=covers(r,"")}
	end
end
return out
'''
DEVICE = 'local s=game:GetService("StudioDeviceSimulatorService") s:SetDeviceAsync("iphone_14") task.wait(1) s:SetOrientationAsync(Enum.ScreenOrientation.LandscapeRight) task.wait(1) return {d=tostring(s:GetDeviceAsync())}'
RESTORE = 'local s=game:GetService("StudioDeviceSimulatorService") s:StopSimulationAsync() task.wait(1) return {d=tostring(s:GetDeviceAsync())}'


def tap(ui, hold=1500):
    x, y = ui["pills"][0]["at"]
    run.tool("user_mouse_input", datamodel_type="Client", actions=[
        dict(action="mouseButtonDown", mouse_button="left", x=x + 47, y=y), dict(action="wait", wait_time_ms=hold),
        dict(action="mouseButtonUp", mouse_button="left")])
    time.sleep(1)


def pill_action(name, caption):
    lua('closeUi() freeCam() hrp().CFrame=nearTower(3) task.wait(1.5) return {}')
    before = lua(PHONE_UI)
    shot("phone-" + name, "手機橫向：" + caption + "膠囊")
    g0 = lua('local g=gold() return {g=g}')["g"]
    row = dict(before=before)
    if before["pills"]:
        at = before["pills"][0]["at"]
        x, y = at[0] + 47, at[1]  # Studio's simulated pointer is 47 px left of the safe-area GUI
        run.tool("user_mouse_input", datamodel_type="Client", actions=[
            dict(action="mouseButtonDown", mouse_button="left", x=x, y=y), dict(action="wait", wait_time_ms=1500),
            dict(action="mouseButtonUp", mouse_button="left")])
        time.sleep(1.5)
        after = lua(PHONE_UI)
        row["touch"] = dict(state=after["state"], hp=after["hp"], paid=g0 - lua('local g=gold() return {g=g}')["g"])
    put("phone " + name, row)
    return row


def phase_phone():
    pill_action("build", "建造")
    shot("phone-built", "手機橫向：按下後建成")
    pick = lua(qt.SHOOT_A)
    run.lua("Server", qt.BUFF)
    time.sleep(1)
    ui = lua(PHONE_UI)
    put("phone challenge pill", dict(pick=pick, pills=ui["pills"]))
    if ui["pills"]:
        tap(ui)
    put("phone damage", dps(stop=200))
    lua('closeUi() hrp().CFrame=nearTower(11) task.wait(0.8) return {}')
    put("phone bar", lua(PHONE_UI))
    shot("phone-bar", "手機橫向：受損血條")
    put("phone leave", lua(LEAVE_CITY))
    pill_action("repair", "修理")


def session(phases, keep=False, stop=False):
    started = run.mode() == "Edit"
    if started:
        qt.check_memory("before Play", 4 * 1024 * 1024)
        run.tool("start_stop_play", is_start=True)
    ok = False
    try:
        if started:
            qt.wait_until(lambda: run.mode() == "Play", 60, "Play")
            qt.wait_until(lambda: run.lua("Server", qt.OWNED)["ready"], 60, "city")
            run.lua("Server", qt.SERVER_DEBUG_ON)
            print("[setup]", run.lua("Server", qt.HOME), lua(qt.SETUP), flush=True)
            put("daily", lua('local t=tick() repeat task.wait(0.5) until P:GetAttribute("DailyOpen") or tick()-t>15 return {open=P:GetAttribute("DailyOpen")==true,secs=math.floor(tick()-t)}', kit=False) if False else
                lua('local t=tick() repeat task.wait(0.5) until P:GetAttribute("DailyOpen") or tick()-t>12 local o=P:GetAttribute("DailyOpen")==true local s=math.floor(tick()-t) closeUi() return {open=o,secs=s}'))
            lua(GOLD)
            put("card", qp.clear_card() or {})
        qp.viewport()
        for p in phases:
            qt.check_memory("before " + p, 3 * 1024 * 1024)
            try:
                globals()["phase_" + p]()
            except qt.Abort:
                raise
            except Exception as exc:
                put(p + " error", str(exc)[:500])
        ok = True
    finally:
        if stop or not keep or not ok:
            try:
                run.lua("Server", qt.SERVER_DEBUG_OFF)
            finally:
                run.tool("start_stop_play", is_start=False)


def stitch():
    font = ImageFont.truetype("C:/Windows/Fonts/msjh.ttc", 22)
    cells = []
    listing = SHOTS / "qa-tower-more-shots.json"
    seen = dict(json.loads(listing.read_text(encoding="utf-8"))) if listing.exists() else {}
    seen.update({str(f): c for f, c in shots})
    listing.write_text(json.dumps(list(seen.items()), ensure_ascii=False), encoding="utf-8")
    for f, caption in seen.items():
        img = Image.open(f)
        img = img.resize((720, round(img.height * 720 / img.width)))
        cell = Image.new("RGB", (720, img.height + 34), (20, 20, 20))
        cell.paste(img, (0, 34))
        ImageDraw.Draw(cell).text((8, 3), caption, font=font, fill=(255, 255, 255))
        cells.append(cell)
    h = max(c.height for c in cells)
    sheet = Image.new("RGB", (1446, ((len(cells) + 1) // 2) * (h + 6)), (60, 60, 60))
    for i, c in enumerate(cells):
        sheet.paste(c, ((i % 2) * 726, (i // 2) * (h + 6)))
    sheet.save(SHOTS / "tower3-overview.png")


if __name__ == "__main__":
    args = sys.argv[1:]
    keep, stop = "--keep" in args, "--stop" in args
    want = [a for a in args if not a.startswith("--")] or ["generals", "dps", "stills", "leave", "phone"]
    out = SHOTS / "qa-tower-more.json"
    if out.exists():
        report.update(json.loads(out.read_text(encoding="utf-8")))
    run = qt.Run(os.environ["QA_STUDIO_ID"])
    run.studio.connect()
    qp.studio, qp.SID = run.studio, run.sid
    qp.HWND = qp.window()
    try:
        pc = [p for p in want if p != "phone"]
        if pc or (stop and "phone" not in want):
            session(pc, keep, stop)
        if "phone" in want:
            if run.mode() != "Edit":
                sys.exit("phone needs Edit")
            put("device", run.lua("Edit", DEVICE))
            try:
                session(["phone"])
            finally:
                put("device restored", run.lua("Edit", RESTORE))
    finally:
        if shots:
            stitch()
        run.studio.close()
