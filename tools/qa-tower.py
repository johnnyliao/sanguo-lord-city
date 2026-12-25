"""python -B -X utf8 tools/qa-tower.py [phase ...]

Studio Play test of the arrow tower (防禦塔) in the lord city. One Play for all phases; Play is always stopped at the end.
Phases (default all, run in this order): selftest poor build idle shoot break repair rejoin.
Needs QA_STUDIO_ID = the lord-city Studio id. Refuses to start under 5 GB free commit memory, aborts under 3 GB.
The lord steals his own general with the Studio-only Workspace attribute DebugSelfSteal (set in Play only, cleared at the end).
Test code uses only key input, remotes, attributes and reads. It never requires game modules.
"""
import argparse
import json
import os
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent))
from qa_studio import Studio

ROOT = Path(__file__).resolve().parent.parent
PHASES = ["selftest", "poor", "build", "idle", "shoot", "break", "repair", "rejoin"]
START_MIN_KB = 5 * 1024 * 1024
ABORT_KB = 3 * 1024 * 1024
TOLERANCE = 50
TOWER_HP = 350
LIB = (ROOT / "tools/qa-siege-lib.luau").read_text(encoding="utf-8")

# Client helpers: the tower, gold through the GM remote and the roster, shot/hit/alert listeners kept in _G.QA_TOWER.
KIT = r'''
local RS=game:GetService("ReplicatedStorage")
local RunService=game:GetService("RunService")
local net=RS:WaitForChild("CityNet")
local gm=RS:WaitForChild("LordCityGM")
local function closeGui()
	for _,n in ipairs({"TutorialUi","DailyUi"}) do local g=P.PlayerGui:FindFirstChild(n) if g then g.Enabled=false end end
end
local function closeUi()
	closeGui()
	P:SetAttribute("DailyOpen",false) P:SetAttribute("FieldInputLocked",false)
end
if not _G.QA_TOWER then
	local q={n=0,shots={},hits={},alerts={}}
	_G.QA_TOWER=q
	q.ui=RunService.RenderStepped:Connect(closeGui)
	net.TowerShot.OnClientEvent:Connect(function() q.n=q.n+1 table.insert(q.shots,tick()) end)
	net.StealHit.OnClientEvent:Connect(function(victim,kind,knock)
		if victim==P.UserId and kind=="arrow" then table.insert(q.hits,{t=tick(),knock=knock}) end
	end)
	net.StealAlert.OnClientEvent:Connect(function(_,text) table.insert(q.alerts,tostring(text)) end)
end
local function resetQa()
	_G.QA_TOWER.n=0 _G.QA_TOWER.shots={} _G.QA_TOWER.hits={} _G.QA_TOWER.alerts={}
end
local function flatten(v) return Vector3.new(v.X,0,v.Z) end
local function myPlot()
	for _,m in ipairs(workspace.World:GetChildren()) do
		if m.Name:match("^Plot%d+$") and m:GetAttribute("OwnerUserId")==P.UserId then return m end
	end
	return nil
end
local function towerOf() local pm=myPlot() return pm and pm:FindFirstChild("ArrowTower") end
local function stateOf(tw) return tw and tw:GetAttribute("TowerState") or "none" end
local function hpOf(tw) return tw and tw:GetAttribute("TowerHp") or -1 end
local function towerPrompt(tw) return tw and tw:FindFirstChild("TowerPrompt",true) end
local function attrsOf(m)
	local o={}
	if m then for k,v in pairs(m:GetAttributes()) do o[k]=tostring(v) end end
	return o
end
local function roster()
	local got
	local c=net.Roster.OnClientEvent:Connect(function(r) got=r end)
	net.RequestRoster:FireServer()
	local t0=tick()
	while not got and tick()-t0<5 do task.wait(0.05) end
	c:Disconnect()
	return got
end
local function gold()
	local r=roster()
	return (r and r.gold) or -1, (r and r.incomePerMin) or 0
end
local function setGold(v) return gm:InvokeServer("set",v) end
-- A spot `dist` studs in front of the tower base, on its ground, facing the tower.
local function nearTower(dist)
	local base=towerOf():FindFirstChild("Base")
	local f=flatten(base.CFrame.LookVector).Unit
	local at=Vector3.new(base.Position.X,base.Position.Y-base.Size.Y/2+3,base.Position.Z)+f*(base.Size.Z/2+dist)
	return CFrame.lookAt(at,Vector3.new(base.Position.X,at.Y,base.Position.Z))
end
local function insideFloor(fl,pos)
	local lp=fl.CFrame:PointToObjectSpace(pos)
	return math.abs(lp.X)<=fl.Size.X/2 and math.abs(lp.Z)<=fl.Size.Z/2
end
-- Two points 10 studs either side of the plot floor centre.
local function cityPoints()
	local fl=myPlot():FindFirstChild("Floor")
	local r=fl.CFrame.RightVector*10
	return fl, fl.Position+r, fl.Position-r
end
local function patrol(secs,a,b,samples)
	local h=hum()
	local t0=tick()
	local goal=b
	while tick()-t0<secs do
		h:MoveTo(Vector3.new(goal.X,hrp().Position.Y,goal.Z))
		local t1=tick()
		while tick()-t1<4 and tick()-t0<secs and flatten(hrp().Position-goal).Magnitude>2.5 do
			if samples then table.insert(samples,{t=tick(),ws=h.WalkSpeed,p=hrp().Position}) end
			task.wait(0.1)
		end
		if goal==b then goal=a else goal=b end
	end
end
'''

SERVER_DEBUG_ON = r'''
assert(game:GetService("RunService"):IsStudio() and game:GetService("RunService"):IsRunning() and game:GetService("RunService"):IsServer())
workspace:SetAttribute("DebugSelfSteal", true)
workspace:SetAttribute("DebugDisableNewPlayerProtection", true)
return {debugSelfSteal=workspace:GetAttribute("DebugSelfSteal")}
'''

SERVER_DEBUG_OFF = r'''
workspace:SetAttribute("DebugSelfSteal", nil)
workspace:SetAttribute("DebugDisableNewPlayerProtection", nil)
return {ok=true}
'''

OWNED = r'''
local p=game:GetService("Players"):GetPlayers()[1]
local ok=false
local w=workspace:FindFirstChild("World")
for _,m in ipairs(p and p.Character and w and w:GetChildren() or {}) do
	if m:GetAttribute("OwnerUserId")==p.UserId and m:FindFirstChild("ArrowTower") then ok=true end
end
return {ready=ok}
'''

# The lord starts in the market, too far for the own city to be streamed in: carry them home first.
HOME = r'''
local p=game:GetService("Players"):GetPlayers()[1]
for _,m in ipairs(workspace.World:GetChildren()) do
	if m.Name:match("^Plot%d+$") and m:GetAttribute("OwnerUserId")==p.UserId then
		local f=m.Floor
		p:RequestStreamAroundAsync(f.Position,8)
		p.Character:PivotTo(CFrame.new(f.Position+Vector3.new(0,4,0)))
		return {plot=m.Name}
	end
end
return {plot="none"}
'''

# A general on a stand of the own city, given by the GM remote when there is none.
SETUP = r'''
local t1=tick()
local function ready() local pm=myPlot() local tw=towerOf() return pm and pm:FindFirstChild("Floor") and tw and tw:FindFirstChild("Base") end
repeat task.wait(0.2) until ready() or tick()-t1>15
if not ready() then return {err="own city not streamed in"} end
local function count() local n=0 local d=myPlot():FindFirstChild("Displays") for _,m in ipairs(d and d:GetChildren() or {}) do if m:FindFirstChild("HumanoidRootPart") then n=n+1 end end return n end
t1=tick()
repeat task.wait(0.2) until count()>0 or tick()-t1>3
local given
local function open() local d=myPlot():FindFirstChild("Displays") for _,m in ipairs(d and d:GetChildren() or {}) do local pr=m:FindFirstChildWhichIsA("ProximityPrompt",true) if pr and pr.Enabled then return true end end return false end
if not open() then
	local have={}
	for _,g in ipairs((roster() or {}).generals or {}) do have[g.uid]=true end
	task.wait(1.5)
	given=gm:InvokeServer("general","關羽")
	task.wait(1.6)
	local uid
	for _,g in ipairs((roster() or {}).generals or {}) do if not have[g.uid] then uid=g.uid end end
	task.wait(1.5) -- the roster request and the assign share one cooldown
	if uid then net.Assign:FireServer(uid,"vacant") end
	t1=tick()
	repeat task.wait(0.2) until open() or tick()-t1>6
end
return {stands=count(),given=given,state=stateOf(towerOf()),secs=math.floor((tick()-t1)*10)/10}
'''

LOG_CHECK = r'''
local found=false
local tests={}
local errs={}
for _,m in ipairs(game:GetService("LogService"):GetLogHistory()) do
	if m.message:find("[garrison] self-test passed",1,true) then found=true end
	if m.message:find("self-test",1,true) then table.insert(tests,m.message:sub(1,90)) end
	if m.messageType==Enum.MessageType.MessageError and m.message:lower():find("tower",1,true) then
		table.insert(errs,m.message:sub(1,160))
	end
end
return {garrisonPassed=found,towerErrors=errs,tests=tests}
'''

POOR_A = r'''
closeUi()
resetQa()
local tw=towerOf()
local st=stateOf(tw)
local set=setGold(1500)
local g,inc=gold()
hrp().CFrame=nearTower(3)
local pr=towerPrompt(tw)
return {state=st,set=set,gold=g,inc=inc,t=tick(),enabled=pr and pr.Enabled,action=pr and pr.ActionText}
'''

POOR_C = r'''
closeUi()
task.wait(2)
local tw=towerOf()
local g,inc=gold()
local pr=towerPrompt(tw)
return {state=stateOf(tw),gold=g,inc=inc,t=tick(),enabled=pr and pr.Enabled,alerts=_G.QA_TOWER.alerts}
'''

BUILD_A = r'''
closeUi()
resetQa()
local st=stateOf(towerOf())
if st~="site" then return {state=st} end
local set=setGold(5000)
local g,inc=gold()
hrp().CFrame=nearTower(3)
return {state=st,set=set,g0=g,inc=inc,t0=tick()}
'''

BUILD_C = r'''
closeUi()
local t1=tick()
repeat task.wait(0.1) until stateOf(towerOf())=="whole" or tick()-t1>5
task.wait(0.3)
local tw=towerOf()
local g,inc=gold()
local pr=towerPrompt(tw)
return {state=stateOf(tw),hp=hpOf(tw),g1=g,inc=inc,t1=tick(),enabled=pr and pr.Enabled,action=pr and pr.ActionText,alerts=_G.QA_TOWER.alerts}
'''

IDLE = r'''
closeUi()
resetQa()
local st=stateOf(towerOf())
local nCar=#carried()
local fl,a,b=cityPoints()
hrp().CFrame=CFrame.new(a.X,a.Y+4,a.Z)
local t0=tick()
patrol(6,a,b,nil)
return {state=st,carried=nCar,shots=_G.QA_TOWER.n,walkSecs=math.floor((tick()-t0)*10)/10,inside=insideFloor(fl,hrp().Position)}
'''

SHOOT_A = r'''
closeUi()
resetQa()
-- A locked gate refuses every challenge.
net.UnlockGate:FireServer()
local tg=tick()
repeat task.wait(0.2) until myPlot():GetAttribute("GateKind")~="locked" or tick()-tg>8
local displays=myPlot():FindFirstChild("Displays")
local list=displays and displays:GetChildren() or {}
local picked
for _,m in ipairs(list) do
	local hr=m:FindFirstChild("HumanoidRootPart")
	local pr=m:FindFirstChildWhichIsA("ProximityPrompt",true)
	if not picked and hr and pr and pr.Enabled then picked=m end
end
if not picked then return {picked=false,stands=#list} end
local hr=picked.HumanoidRootPart
hrp().CFrame=CFrame.lookAt(hr.Position+hr.CFrame.LookVector*5,hr.Position)
return {picked=picked.Name,carried=#carried()}
'''

# The own city is guarded too: the first press starts a siege, and only a beaten garrison lets a general go.
BUFF = r'''
local h=game:GetService("Players"):GetPlayers()[1].Character:FindFirstChildOfClass("Humanoid")
h.MaxHealth=5000 h.Health=5000
return {ok=true}
'''

SIEGE = r'''
closeUi()
local t1=tick()
repeat task.wait(0.2) until #garr()>0 or tick()-t1>5
local guards=#garr()
if guards==0 then return {guards=0,alerts=_G.QA_TOWER.alerts} end
local secs=attack(60)
task.wait(1.2)
local shots=_G.QA_TOWER.n
local m
for _,g in ipairs(garr()) do if CS:HasTag(g,"GarrisonDown") then m=g break end end
if m then
	local pr=promptOf(m)
	local at=pr and pr.Parent and ((pr.Parent:IsA("Attachment") and pr.Parent.WorldPosition) or (pr.Parent:IsA("BasePart") and pr.Parent.Position)) or m.HumanoidRootPart.Position
	local look=Vector3.new(at.X,hrp().Position.Y,at.Z)
	hrp().CFrame=CFrame.lookAt(look+Vector3.new(4,0,0),look)
end
return {guards=guards,secs=secs,down=m and m.Name or "none",shots=shots}
'''

# Beside the beaten general, on another side each try (@X@,@Z@).
AIM = r'''
local m
for _,g in ipairs(garr()) do if CS:HasTag(g,"GarrisonDown") then m=g break end end
if not m then return {down=false} end
local pr=promptOf(m)
local spot=pr and pr.Parent
local at=spot and ((spot:IsA("Attachment") and spot.WorldPosition) or (spot:IsA("BasePart") and spot.Position)) or m.HumanoidRootPart.Position
local y=myPlot().Floor.Position.Y+3.3
hrp().CFrame=CFrame.lookAt(Vector3.new(at.X+(@X@),y,at.Z+(@Z@)),Vector3.new(at.X,y,at.Z))
task.wait(0.4)
return {down=true,enabled=pr and pr.Enabled,hold=pr and pr.HoldDuration,text=pr and pr.ActionText,dist=(hrp().Position-at).Magnitude}
'''

SHOOT_C = r'''
closeUi()
local t1=tick()
repeat task.wait(0.2) until #carried()>0 or tick()-t1>1.5
return {carried=#carried(),alerts=_G.QA_TOWER.alerts}
'''

SHOOT_D = r'''
closeUi()
local car=carried()
if #car==0 then return {err="no carry"} end
local fl,a,b=cityPoints()
local before=attrsOf(car[1])
local hp0=hum().Health
resetQa()
hrp().CFrame=CFrame.new(a.X,a.Y+4,a.Z)
local samples={}
patrol(9,a,b,samples)
local hits=_G.QA_TOWER.hits
local shots=_G.QA_TOWER.shots
local gaps={}
for i=2,#shots do table.insert(gaps,math.floor((shots[i]-shots[i-1])*100)/100) end
local function near(t,lo,hi)
	for _,h in ipairs(hits) do if t>=h.t+lo and t<=h.t+hi then return true end end
	return false
end
local ns,nc,ss,sc=0,0,0,0
for _,s in ipairs(samples) do
	if near(s.t,0.1,0.9) then
		ss=ss+s.ws sc=sc+1
	elseif not near(s.t,-0.2,1.0) then
		ns=ns+s.ws nc=nc+1
	end
end
local function posAt(t)
	local best,bd
	for _,s in ipairs(samples) do
		local d=math.abs(s.t-t)
		if not bd or d<bd then best,bd=s,d end
	end
	return best and best.p
end
local outs,maxd=0,0
for _,h in ipairs(hits) do
	local p0,p1=posAt(h.t),posAt(h.t+0.6)
	if p0 and p1 then
		if not insideFloor(fl,p1) then outs=outs+1 end
		maxd=math.max(maxd,(p1-p0).Magnitude)
	end
end
local after=attrsOf(carried()[1] or car[1])
local diffs={}
for k,v in pairs(before) do if after[k]~=v then table.insert(diffs,k) end end
for k,_ in pairs(after) do if before[k]==nil then table.insert(diffs,k) end end
return {shots=#shots,gaps=gaps,hits=#hits,normalWs=ns/math.max(nc,1),slowWs=ss/math.max(sc,1),normalN=nc,slowN=sc,
	hp0=hp0,hp1=hum().Health,carried0=#car,carried1=#carried(),attrDiff=diffs,outAfterHits=outs,maxDisp=math.floor(maxd*100)/100,
	insideEnd=insideFloor(fl,hrp().Position)}
'''

SHOOT_E = r'''
closeUi()
local fl=myPlot():FindFirstChild("Floor")
local out=fl.Position+fl.CFrame.RightVector*(fl.Size.X/2+20)
hrp().CFrame=CFrame.new(out.X,out.Y+4,out.Z)
-- The server learns of the jump a moment later: arrows of the first 0.6 s are listed apart, with their time.
local t0=tick()
local n0=_G.QA_TOWER.n
task.wait(6.6)
local late,times=0,{}
for i=n0+1,_G.QA_TOWER.n do
	local t=_G.QA_TOWER.shots[i]-t0
	table.insert(times,math.floor(t*100)/100)
	if t>0.6 then late=late+1 end
end
return {shots=late,times=times,carried=#carried(),insideEnd=insideFloor(fl,hrp().Position)}
'''

# Playing lord and thief at once, three swings free the general (a lord's hits on the thief), so the tower is broken during
# the fight with the garrison, before a general is taken.
BREAK_FREE = r'''
closeUi()
local atk=remote("Attack")
local t0=tick()
while #carried()>0 and tick()-t0<12 do atk:FireServer(flatten(hrp().CFrame.LookVector).Unit) task.wait(0.45) end
task.wait(1)
return {carried=#carried(),alerts=_G.QA_TOWER.alerts}
'''

BREAK_A = r'''
closeUi()
resetQa()
local atk=remote("Attack")
local t0=tick()
repeat task.wait(0.1) until #garr()>0 or tick()-t0>4
local guards=#garr()
t0=tick()
local attacks=0
local hpLog={}
local last=hpOf(towerOf())
while guards>0 and stateOf(towerOf())=="whole" and tick()-t0<50 and (#hpLog>0 or tick()-t0<12) do
	local base=towerOf().Base
	hrp().CFrame=base.CFrame*CFrame.new(4.5,-base.Size.Y/2+3,0)
	local dir=flatten(base.Position-hrp().Position).Unit
	hrp().CFrame=CFrame.lookAt(hrp().Position,hrp().Position+dir)
	atk:FireServer(dir)
	attacks=attacks+1
	task.wait(0.45)
	local now=hpOf(towerOf())
	if now~=last then table.insert(hpLog,now) last=now end
end
return {guards=guards,attacks=attacks,secs=math.floor((tick()-t0)*10)/10,state=stateOf(towerOf()),hp=hpOf(towerOf()),hpLog=hpLog,alerts=_G.QA_TOWER.alerts}
'''

BREAK_QUIET = r'''
closeUi()
resetQa()
local fl,a,b=cityPoints()
hrp().CFrame=CFrame.new(a.X,a.Y+4,a.Z)
patrol(6,a,b,nil)
return {shots=_G.QA_TOWER.n,carried=#carried(),state=stateOf(towerOf())}
'''

REPAIR_A = r'''
closeUi()
resetQa()
local tw=towerOf()
local st=stateOf(tw)
if st~="broken" then return {state=st} end
hrp().CFrame=nearTower(3)
local g,inc=gold()
local pr=towerPrompt(tw)
return {state=st,g0=g,inc=inc,t0=tick(),enabled=pr and pr.Enabled,action=pr and pr.ActionText,carried=#carried()}
'''

REPAIR_C = r'''
closeUi()
task.wait(2)
local tw=towerOf()
local g,inc=gold()
return {state=stateOf(tw),hp=hpOf(tw),g1=g,inc=inc,t1=tick(),carried=#carried(),alerts=_G.QA_TOWER.alerts}
'''

KILL_THIEF = r'''
local p=game:GetService("Players"):GetPlayers()[1]
p.Character:FindFirstChildOfClass("Humanoid").Health=0
return {ok=true}
'''

REPAIR_FREE = r'''
local t1=tick()
task.wait(2)
local function alive() local c=P.Character local h=c and c:FindFirstChildOfClass("Humanoid") return h~=nil and h.Health>0 and c:FindFirstChild("HumanoidRootPart")~=nil end
repeat task.wait(0.2) until (alive() and #carried()==0) or tick()-t1>25
task.wait(1.5)
closeUi()
resetQa()
if not alive() then return {alive=false,carried=#carried()} end
hrp().CFrame=nearTower(3)
local g=gold()
return {alive=true,carried=#carried(),g0=g,t0=tick()}
'''


class ScriptError(RuntimeError):
    pass


class Abort(RuntimeError):
    pass


def free_kb():
    out = subprocess.run(["powershell", "-NoProfile", "-Command", "(Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory"],
                         capture_output=True, text=True, timeout=60).stdout.strip()
    return int(out)


def gb(kb):
    return round(kb / 1024 / 1024, 2)


def check_memory(stage, abort_below):
    free = free_kb()
    print(f"[memory] {stage}: free commit {gb(free)} GB", flush=True)
    if free < abort_below:
        raise Abort(f"free commit memory {gb(free)} GB is under {gb(abort_below)} GB at {stage}")


def plain(v):
    """Luau arrays come back as {"1": a, "2": b}."""
    if isinstance(v, list):
        return [plain(x) for x in v]
    if not isinstance(v, dict):
        return v
    if v and all(k.isdigit() for k in v):
        return [plain(v[k]) for k in sorted(v, key=int)]
    return {k: plain(x) for k, x in v.items()}


class Run:
    def __init__(self, sid):
        self.sid = sid
        self.studio = Studio(timeout=240)
        self.counts = Counter()

    def mode(self):
        for s in self.studio.call(self.counts, "list_roblox_studios")["studios"]:
            if s.get("id") == self.sid:
                return s.get("mode")
        return None

    def tool(self, name, **args):
        result = self.studio.rpc("tools/call", dict(name=name, arguments=dict(studio_id=self.sid, **args)))
        text = "".join(c.get("text", "") for c in result["content"])
        if result.get("isError"):
            raise ScriptError(f"{name} failed: {text[:400]}")
        return text

    def lua(self, datamodel, code, kit=False):
        body = (LIB + "\n" + KIT + "\n" if kit else "") + code
        text = self.tool("execute_luau", datamodel_type=datamodel, code=body)
        try:
            return plain(json.loads(text))
        except json.JSONDecodeError:
            raise ScriptError(text[:300])

    def press_e(self, hold_ms=2000):
        self.tool("user_keyboard_input", datamodel_type="Client", actions=[
            dict(action="wait", wait_time_ms=500), dict(action="keyDown", key_code="E"),
            dict(action="wait", wait_time_ms=hold_ms), dict(action="keyUp", key_code="E")])


def report(name, status, data, reason=""):
    tail = f" reason: {reason}" if reason else ""
    print(f"[{name}] {status} {json.dumps(data, ensure_ascii=False)}{tail}", flush=True)
    return status


def phase_selftest(run):
    srv = run.lua("Server", LOG_CHECK)
    cli = run.lua("Client", LOG_CHECK)
    errors = list(srv["towerErrors"]) + list(cli["towerErrors"])
    data = dict(garrisonPassed=srv["garrisonPassed"], towerErrors=errors, tests=srv["tests"])
    if not srv["garrisonPassed"]:
        return report("selftest", "FAIL", data, "[garrison] self-test passed not in log history")
    if errors:
        return report("selftest", "FAIL", data, "tower errors in log")
    return report("selftest", "PASS", data)


def phase_poor(run):
    a = run.lua("Client", POOR_A, kit=True)
    if a["state"] != "site":
        return report("poor", "UNVERIFIED", a, f"precondition: tower state is {a['state']}, need site")
    run.press_e()
    c = run.lua("Client", POOR_C, kit=True)
    income = c["inc"] * (c["t"] - a["t"]) / 60
    delta = c["gold"] - a["gold"]
    data = dict(state=c["state"], goldBefore=a["gold"], goldAfter=c["gold"], income=round(income, 1), prompt=c["enabled"], alerts=c["alerts"])
    ok = c["state"] == "site" and abs(delta - income) <= TOLERANCE
    return report("poor", "PASS" if ok else "FAIL", data)


def phase_build(run):
    a = run.lua("Client", BUILD_A, kit=True)
    if a.get("state") != "site":
        return report("build", "UNVERIFIED", a, f"precondition: tower state is {a.get('state')}, need site")
    run.press_e()
    c = run.lua("Client", BUILD_C, kit=True)
    window = c["t1"] - a["t0"]
    income = c["inc"] * window / 60
    taken = a["g0"] + income - c["g1"]
    data = dict(state=c["state"], hp=c["hp"], goldBefore=a["g0"], goldAfter=c["g1"], windowSecs=round(window, 2),
                incomePerMin=c["inc"], incomeInWindow=round(income, 1), taken=round(taken, 1), prompt=c["enabled"],
                action=c["action"], alerts=c["alerts"])
    ok = c["state"] == "whole" and c["hp"] == TOWER_HP and abs(taken - 2000) <= TOLERANCE and c["enabled"] is False
    return report("build", "PASS" if ok else "FAIL", data)


def phase_idle(run):
    a = run.lua("Client", IDLE, kit=True)
    if a["state"] != "whole":
        return report("idle", "UNVERIFIED", a, "precondition: tower must be whole (run build first)")
    if a["carried"] > 0:
        return report("idle", "UNVERIFIED", a, "precondition: a general is already carried")
    ok = a["shots"] == 0
    return report("idle", "PASS" if ok else "FAIL", a)


def grab(run):
    """Take a beaten general, from another side each try."""
    aims = []
    for x, z in ((3, 0), (0, 3), (-3, 0)):
        aims.append(run.lua("Client", AIM.replace("@X@", str(x)).replace("@Z@", str(z)), kit=True))
        run.press_e()
        c = run.lua("Client", SHOOT_C, kit=True)
        if c["carried"]:
            break
    c["aims"] = aims
    return c


def phase_shoot(run):
    pick = run.lua("Client", SHOOT_A, kit=True)
    if not pick.get("picked"):
        return report("shoot", "UNVERIFIED", pick, "no general with a steal prompt on the own stands")
    run.lua("Server", BUFF)
    run.press_e()
    siege = run.lua("Client", SIEGE, kit=True)
    if siege.get("down", "none") == "none":
        return report("shoot", "UNVERIFIED", siege, "no siege started, or no guard was beaten")
    if siege["shots"]:
        return report("shoot", "FAIL", siege, "the tower shot before a general was taken")
    c = grab(run)
    if c["carried"] == 0:
        return report("shoot", "UNVERIFIED", c, "no carry started by the key press")
    d = run.lua("Client", SHOOT_D, kit=True)
    if d.get("err"):
        return report("shoot", "UNVERIFIED", d, d["err"])
    e = run.lua("Client", SHOOT_E, kit=True)
    gaps = d["gaps"]
    checks = {
        "shotsIn9s>=3": d["shots"] >= 3,
        "gapsNear2s": all(1.8 <= g <= 2.2 for g in gaps),
        "slowRatio0.8": d["normalN"] > 0 and d["slowN"] > 0 and abs(d["slowWs"] / max(d["normalWs"], 0.01) - 0.8) <= 0.05,
        "hitsSeen": d["hits"] > 0,
        "healthNotLost": d["hp1"] >= d["hp0"],
        "carriedSame": d["carried0"] == d["carried1"] and d["carried1"] > 0,
        "stateSame": not d["attrDiff"],
        "notOutAfterHits": d["outAfterHits"] == 0,
        "noShotsOutside": e["shots"] == 0,
    }
    data = dict(picked=pick["picked"], shots=d["shots"], gapsSecs=gaps,
                walkSpeedNormal=round(d["normalWs"], 2), walkSpeedSlowed=round(d["slowWs"], 2),
                hp=[d["hp0"], d["hp1"]], carried=[d["carried0"], d["carried1"]], attrDiff=d["attrDiff"],
                maxDispAfterHit=d["maxDisp"], shotsOutside=e["shots"], shotTimesAfterJump=e["times"], failed=[k for k, v in checks.items() if not v])
    return report("shoot", "PASS" if all(checks.values()) else "FAIL", data)


def phase_break(run):
    free = run.lua("Client", BREAK_FREE, kit=True)
    if free["carried"]:
        return report("break", "UNVERIFIED", free, "the last carry did not end")
    run.lua("Server", HOME)
    pick = run.lua("Client", SHOOT_A, kit=True)
    if not pick.get("picked"):
        return report("break", "UNVERIFIED", pick, "no general to challenge")
    run.lua("Server", BUFF)
    run.press_e()
    a = run.lua("Client", BREAK_A, kit=True)
    a["freed"] = free["alerts"]
    if a["state"] != "broken":
        return report("break", "FAIL" if a["hpLog"] else "UNVERIFIED", a, "tower not broken")
    siege = run.lua("Client", SIEGE, kit=True)
    c = grab(run)
    if not c["carried"]:
        return report("break", "UNVERIFIED", dict(a, siege=siege, grab=c), "broken PASS; no general taken afterwards")
    q = run.lua("Client", BREAK_QUIET, kit=True)
    ok = a["hp"] == 0 and q["shots"] == 0 and q["carried"] >= 1 and q["state"] == "broken"
    return report("break", "PASS" if ok else "FAIL", dict(a, quiet=q))


def phase_repair(run):
    a = run.lua("Client", REPAIR_A, kit=True)
    if a.get("state") != "broken":
        return report("repair", "UNVERIFIED", a, f"precondition: tower state is {a.get('state')}, need broken")
    if a["carried"] == 0:
        return report("repair", "UNVERIFIED", a, "precondition: no carry in progress")
    run.press_e()
    c = run.lua("Client", REPAIR_C, kit=True)
    window = c["t1"] - a["t0"]
    income = c["inc"] * window / 60
    taken = a["g0"] + income - c["g1"]
    data = dict(state=c["state"], hp=c["hp"], goldBefore=a["g0"], goldAfter=c["g1"], taken=round(taken, 1),
                carried=c["carried"], action=a["action"], alerts=c["alerts"])
    refused = abs(taken) <= TOLERANCE and c["state"] == "broken" and c["carried"] >= 1
    if not refused:
        return report("repair", "FAIL", data, "repair not refused while carrying")
    # The death of the thief ends the carry; the lord respawns and pays.
    run.lua("Server", KILL_THIEF)
    b = run.lua("Client", REPAIR_FREE, kit=True)
    if b["carried"] > 0 or not b["alive"]:
        return report("repair", "UNVERIFIED", dict(data, free=b), "refusal PASS; the carry did not end after the death")
    run.press_e()
    e = run.lua("Client", REPAIR_C, kit=True)
    paid = b["g0"] + e["inc"] * (e["t1"] - b["t0"]) / 60 - e["g1"]
    data["afterCarry"] = dict(state=e["state"], hp=e["hp"], taken=round(paid, 1), alerts=e["alerts"])
    ok = e["state"] == "whole" and e["hp"] == TOWER_HP and abs(paid - 200) <= TOLERANCE
    return report("repair", "PASS" if ok else "FAIL", data)


def phase_rejoin(run):
    return report("rejoin", "UNVERIFIED", {}, "no save round-trip helper in tools/ (qa-p2.luau only has a rejoin flag in a module self-test); not invented")


PHASE_FUNCS = {
    "selftest": phase_selftest, "poor": phase_poor, "build": phase_build, "idle": phase_idle,
    "shoot": phase_shoot, "break": phase_break, "repair": phase_repair, "rejoin": phase_rejoin,
}


def wait_until(check, seconds, what):
    end = time.time() + seconds
    while time.time() < end:
        if check():
            return
        time.sleep(1)
    raise Abort(f"timed out waiting for {what}")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("phases", nargs="*", metavar="phase",
                        help="phases to run, default all: " + " ".join(PHASES))
    args = parser.parse_args()
    unknown = [p for p in args.phases if p not in PHASES]
    if unknown:
        parser.error(f"unknown phase: {unknown}")
    sid = os.environ.get("QA_STUDIO_ID", "").strip()
    if not sid:
        sys.exit("QA_STUDIO_ID is not set (the lord-city Studio id)")
    chosen = [p for p in PHASES if not args.phases or p in args.phases]

    run = Run(sid)
    status_code = 0
    started = False
    try:
        check_memory("before Play", START_MIN_KB)
        run.studio.connect()
        mode = run.mode()
        if mode != "Edit":
            sys.exit(f"Studio is in {mode}; stop Play first")
        started = True
        run.tool("start_stop_play", is_start=True)
        wait_until(lambda: run.mode() == "Play", 60, "Play")
        wait_until(lambda: run.lua("Server", OWNED)["ready"], 60, "the lord's city")
        run.lua("Server", SERVER_DEBUG_ON)
        print("[setup]", run.lua("Server", HOME), run.lua("Client", SETUP, kit=True), flush=True)
        results = []
        for name in chosen:
            check_memory(f"before {name}", ABORT_KB)
            try:
                results.append(PHASE_FUNCS[name](run))
            except Abort:
                raise
            except Exception as exc:
                results.append(report(name, "UNVERIFIED", {}, f"script error: {exc}"))
        print("[summary] " + " ".join(f"{name}={status}" for name, status in zip(chosen, results)), flush=True)
        status_code = 1 if "FAIL" in results else 0
    except Abort as exc:
        print(f"[ABORT] {exc}; stopping Play", flush=True)
        status_code = 2
    finally:
        if started:
            try:
                run.lua("Server", SERVER_DEBUG_OFF)
            except (ScriptError, RuntimeError, TimeoutError, OSError):
                pass
            try:
                run.tool("start_stop_play", is_start=False)
            except (ScriptError, RuntimeError, TimeoutError, OSError) as exc:
                print(f"[warn] could not stop Play: {exc}", flush=True)
        if started or run.studio.process:
            run.studio.close()
    sys.exit(status_code)


if __name__ == "__main__":
    main()
