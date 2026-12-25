"""python -B -X utf8 tools/qa-merge-dungeon.py <phase>

Studio Play measurements of the Yellow Turban dungeon (merged branch). One Play across invocations.
Phases: setup, tutorial, entrance, enter, hit, clear, fail, death, console, stop. Needs QA_STUDIO_ID.
The tutorial is finished through its own remotes and real key presses; DebugQuickStart is never set.
"""
import importlib.util
import json
import sys
import time
from pathlib import Path

here = Path(__file__).resolve().parent
sys.path.append(str(here))
spec = importlib.util.spec_from_file_location("combat", here / "qa-merge-combat.py")
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
tool, out, keys, press, down, up, wait = base.tool, base.out, base.keys, base.press, base.down, base.up, base.wait
SID = base.SID

COMMON = base.COMMON + r'''
local TOP=200
local function dungeonEnemies() local t={} for _,m in ipairs(CS:GetTagged("FieldEnemy")) do
	local h=m:FindFirstChildOfClass("Humanoid") if m:GetAttribute("DungeonRun") and h and h.Health>0 and m:FindFirstChild("HumanoidRootPart") then table.insert(t,m) end end return t end
'''

SERVER = COMMON + r'''
local function profile() local ok,p=pcall(function() return RS.CityNet.GetProfile end) return ok end
'''

CLIENT = COMMON + r'''
local Lighting=game:GetService("Lighting")
local gui=P.PlayerGui
local function hideTut() for _,n in ipairs({"TutorialUi","DailyUi"}) do local g=gui:FindFirstChild(n) if g then g.Enabled=false end end end
local function unlock() hideTut() P:SetAttribute("InTutorial",false) P:SetAttribute("DailyOpen",false) P:SetAttribute("FieldInputLocked",false) end
local function prof() local p=RS.ProfileNet.GetProfile:InvokeServer() return {coins=p.coins,shards=p.shards.common} end
local function lighting()
	local t={clock=r2(Lighting.ClockTime),bright=r2(Lighting.Brightness),amb=tostring(Lighting.Ambient),out=tostring(Lighting.OutdoorAmbient),top=tostring(Lighting.ColorShift_Top),fog=tostring(Lighting.FogColor),fogEnd=r2(Lighting.FogEnd)}
	local a=Lighting:FindFirstChildOfClass("Atmosphere") t.atmo=a and (a.Name.." d="..r2(a.Density).." h="..r2(a.Haze).." c="..tostring(a.Color)) or "none"
	local fx={} for _,c in ipairs({Lighting,workspace.CurrentCamera}) do for _,d in ipairs(c:GetChildren()) do
		if d:IsA("PostEffect") then local s=d.Name..(d.Enabled and ":on" or ":off") if d:IsA("ColorCorrectionEffect") then s=s..":s"..r2(d.Saturation)..":b"..r2(d.Brightness) end table.insert(fx,s) end end end
	table.sort(fx) t.fx=table.concat(fx,",")
	return t
end
local function texts(g) local t={} if not g then return t end for _,d in ipairs(g:GetDescendants()) do
	if (d:IsA("TextLabel") or d:IsA("TextButton")) and d.Text~="" then local v=true local x=d while x and x~=g do if x:IsA("GuiObject") and not x.Visible then v=false end x=x.Parent end
		if v then table.insert(t,d.Text) end end end return t end
local function state()
	local hud,menu,top=gui:FindFirstChild("DungeonHud"),gui:FindFirstChild("DungeonMenu"),gui:FindFirstChild("DungeonTopbar")
	local ptr=gui:FindFirstChild("DungeonPointers")
	local ptrs=0 if ptr and ptr.Enabled then for _,d in ipairs(ptr:GetChildren()) do if d:IsA("GuiObject") and d.Visible then ptrs+=1 end end end
	local arenas=0 for _,c in ipairs(workspace:GetChildren()) do if c:IsA("Model") and c.Name:find("Arena") and c:GetPivot().Position.X>2500 then arenas+=1 end end
	return {pos=hrp() and tostring(Vector3.new(r2(hrp().Position.X),r2(hrp().Position.Y),r2(hrp().Position.Z))),inDungeon=P:GetAttribute("InDungeon")==true,
		locked=P:GetAttribute("FieldInputLocked")==true,daily=P:GetAttribute("DailyOpen")==true,menu=menu and menu.Enabled,banner=hud and hud.Result.Visible,topbar=top and top.Enabled,pointers=ptrs,
		dungeonEnemies=#dungeonEnemies(),arenas=arenas,walk=hum() and hum().WalkSpeed,autoRotate=hum() and hum().AutoRotate,camSubjectOk=workspace.CurrentCamera.CameraSubject==hum()}
end
if not _G.QD then
	local q={msgs={},notes={},toast={},hits={},flash={},sparks={},marks={}}
	_G.QD=q
	RS.DungeonNet.DungeonState.OnClientEvent:Connect(function(m)
		local c=table.clone(m) c.t=os.clock() c.members=nil c.lobby=m.lobby and #m.lobby.members
		if m.kind=="notice" then table.insert(q.notes,m.message) else table.insert(q.msgs,c) end
		if m.kind=="result" then task.delay(1,function() q.bannerText=texts(gui.DungeonHud.Result) q.resultState=state() end) end
	end)
	RS.TutorialNet.State.OnClientEvent:Connect(function(s) q.tut=s end)
	for _,d in ipairs(RS:GetDescendants()) do if d:IsA("RemoteEvent") and d.Name=="Toast" and d.Parent.Name:find("Teleport") then d.OnClientEvent:Connect(function(x) table.insert(q.toast,x) end) end end
	RS.FieldNet.Hit.OnClientEvent:Connect(function(t,dmg,point,id,kind,count,kill,source)
		table.insert(q.hits,{t=os.clock(),m=t,onLord=t==P.Character,dmg=dmg,kill=kill,src=source and source.Name})
	end)
	game:GetService("ProximityPromptService").PromptShown:Connect(function(p) q.prompt={name=p.Name,action=p.ActionText,object=p.ObjectText} end)
	RunService.RenderStepped:Connect(function() if q.hide then hideTut() end end)
	local function hl(h)
		local last=0
		local function mark() local n=os.clock() if n-last>0.005 then table.insert(q.flash,{t=n,m=h.Parent}) end last=n end
		if h.Enabled and h.OutlineTransparency==0 then mark() end
		h:GetPropertyChangedSignal("OutlineTransparency"):Connect(function() if h.Enabled and h.OutlineTransparency==0 then mark() end end)
		h:GetPropertyChangedSignal("Enabled"):Connect(function() if h.Enabled then mark() end end)
	end
	workspace.DescendantAdded:Connect(function(d) if d:IsA("Highlight") then hl(d) end end)
	local function spark(a)
		if not (a:IsA("Attachment") and a.Name=="FieldSparks") then return end
		table.insert(q.sparks,os.clock())
		local born=os.clock()
		a:GetPropertyChangedSignal("CFrame"):Connect(function() if os.clock()-born>0.03 then table.insert(q.sparks,os.clock()) end end)
	end
	workspace.Terrain.ChildAdded:Connect(spark)
	for _,a in ipairs(workspace.Terrain:GetChildren()) do
		if a.Name=="FieldSparks" then a:GetPropertyChangedSignal("CFrame"):Connect(function() table.insert(q.sparks,os.clock()) end) end
	end
end
local Q=_G.QD
'''

# Server-side sampler of one Play: feet height of every dungeon enemy, swing start -> lord damage delay, new red parts.
SAMPLER = SERVER + r'''
if not _G.QS then
	local s={e={},order={},swings={},delays={},red={},lord={},n=0}
	_G.QS=s
	local CENTRE=Vector3.new(3000,200,0)
	RunService.Heartbeat:Connect(function()
		for _,m in ipairs(dungeonEnemies()) do
			local h=m:FindFirstChildOfClass("Humanoid") local r=m.HumanoidRootPart
			local e=s.e[m]
			if not e then
				e={kind=m:GetAttribute("EnemyKind"),born=os.clock(),hp=h.MaxHealth,min=1e9,max=-1e9,anch=false,moved=0,swings=0,name=m.Name,last=r.Position}
				s.e[m]=e table.insert(s.order,m)
				h.Parent=m
				m.DescendantAdded:Connect(function(d) if d:IsA("BasePart") and d.Color.R>0.8 and d.Color.G<0.45 and d.Material==Enum.Material.Neon then table.insert(s.red,d.Name) end end)
				h:GetPropertyChangedSignal("AutoRotate"):Connect(function() if not h.AutoRotate and h.Health>0 then e.swings+=1 s.swings[m]=os.clock() end end)
			end
			local feet=r.Position.Y-r.Size.Y/2-h.HipHeight-200
			if os.clock()-e.born>1 then e.min=math.min(e.min,feet) e.max=math.max(e.max,feet) end
			e.anch=e.anch or r.Anchored
			e.moved+=flat(r.Position-e.last).Magnitude e.last=r.Position
			e.lived=os.clock()-e.born
		end
	end)
	local function watch(ch)
		local h=ch:WaitForChild("Humanoid") local hp=h.Health
		h.HealthChanged:Connect(function(v)
			if v<hp-0.01 then
				local best,bt
				for m,t in pairs(s.swings) do local d=os.clock()-t if d<1.2 and (not bt or d<bt) then best,bt=m,d end end
				if best and s.e[best] then table.insert(s.delays,{k=s.e[best].kind,d=math.floor(bt*1000),dmg=r2(hp-v)}) else table.insert(s.delays,{k="?",dmg=r2(hp-v)}) end
			end
			hp=v
		end)
	end
	task.spawn(watch,P.Character) P.CharacterAdded:Connect(watch)
end
local s=_G.QS
'''

REPORT = SAMPLER + r'''
local kinds={} for _,m in ipairs(s.order) do local e=s.e[m]
	local key=e.kind or "boss:"..e.name local k=kinds[key] or {n=0,feetMin=1e9,feetMax=-1e9,anchored=0,hp=e.hp,swings=0,maxMoved=0,name=e.name} kinds[key]=k
	k.n+=1 k.swings+=e.swings if e.anch then k.anchored+=1 end
	if e.min<1e8 then k.feetMin=r2(math.min(k.feetMin,e.min)) k.feetMax=r2(math.max(k.feetMax,e.max)) end
	k.maxMoved=r2(math.max(k.maxMoved,e.moved))
end
local d={} for _,x in ipairs(s.delays) do local k=d[x.k or "boss"] or {n=0,minMs=1e9,maxMs=0,dmg=x.dmg} d[x.k or "boss"]=k k.n+=1 if x.d then k.minMs=math.min(k.minMs,x.d) k.maxMs=math.max(k.maxMs,x.d) end end
return {kinds=kinds,damage=d,redParts=#s.red,total=#s.order}
'''


def S(code, pre=SERVER):
    return tool("execute_luau", studio_id=SID, datamodel_type="Server", code=pre + code)


def C(code):
    return tool("execute_luau", studio_id=SID, datamodel_type="Client", code=CLIENT + code)


def click(path):
    tool("user_mouse_input", studio_id=SID, datamodel_type="Client",
         actions=[dict(action="mouseButtonClick", mouse_button="left", instance_path=path)])


PANEL = "LocalPlayer.PlayerGui.DungeonMenu.Panel."


def setup():
    free = base.free_gb()
    out("freeGB", free)
    if free < 5 or base.mode() != "Edit":
        sys.exit("cannot start")
    tool("start_stop_play", studio_id=SID, is_start=True)
    time.sleep(18)
    out("server", tool("execute_luau", studio_id=SID, datamodel_type="Server", code=base.KEEPER))
    out("sampler", S("return 1", SAMPLER))
    out("client", C(r'''Q.hide=true hideTut() RS.TutorialNet.Ready:FireServer() task.wait(1)
return {tut=Q.tut and Q.tut.phase,prof=prof(),state=state()}'''))


def tutorial():
    if C("return Q.tut.phase") == "faction":
        C('unlock() RS.TutorialNet.PickFaction:FireServer("shu") task.wait(2.5) return 1')
    face = r'''unlock() if Q.tut.phase~="trial" then return {phase=Q.tut.phase} end
local best,bd for _,m in ipairs(CS:GetTagged("FieldEnemy")) do local h=m:FindFirstChildOfClass("Humanoid") local r=m:FindFirstChild("HumanoidRootPart")
	if r and h and h.Health>0 and m:GetAttribute("TutorialOwner") then local d=(r.Position-hrp().Position).Magnitude if not bd or d<bd then best,bd=r,d end end end
if best then local at=Vector3.new(best.Position.X,hrp().Position.Y,best.Position.Z) local back=flat(hrp().Position-at) back=back.Magnitude>0.1 and back.Unit or Vector3.zAxis
	hrp().CFrame=CFrame.lookAt(at+back*5,at) workspace.CurrentCamera.CFrame=CFrame.lookAt(at+back*18+Vector3.new(0,8,0),at) end
return {phase=Q.tut.phase,weapon=Q.tut.trial and Q.tut.trial.weapon,a=Q.tut.trial and Q.tut.trial.attack,u=Q.tut.trial and Q.tut.trial.ultimate}'''
    r = None
    for i in range(40):
        r = C(face)
        if r.get("phase") != "trial":
            break
        keys([press("J"), wait(700)] + ([down("L"), wait(500), up("L"), wait(2500)] if not r.get("u") else []))
    out("trialEnd", dict(iterations=i, last=r))
    if r.get("phase") == "choose":
        C('RS.TutorialNet.ConfirmWeapon:FireServer("sword") task.wait(3) return 1')
    out("city", C(r'''if Q.tut.phase=="recruit" or Q.tut.phase=="cityPrompt" then RS.TutorialNet.CityGo:FireServer() end task.wait(5) unlock()
return {phase=Q.tut.phase,prof=prof(),state=state(),companion=P:GetAttribute("CompanionChar")}'''))


WALK = r'''unlock() Q.prompt=nil
local E=Vector3.new(35,0,55)
local start=E-E.Unit*24
hrp().CFrame=CFrame.new(start+Vector3.new(0,6,0)) task.wait(1.5)
local t0=os.clock()
while flat(hrp().Position-E).Magnitude>7 and os.clock()-t0<10 do hum():MoveTo(Vector3.new(E.X,hrp().Position.Y,E.Z)) task.wait(0.2) end
hum():MoveTo(hrp().Position) task.wait(1)
workspace.CurrentCamera.CFrame=CFrame.lookAt(hrp().Position+Vector3.new(0,8,0)-E.Unit*14,E+Vector3.new(0,5,0))
task.wait(0.8)
return {walked=r2(os.clock()-t0),dist=r2(flat(hrp().Position-E).Magnitude),prompt=Q.prompt}'''


def open_menu():
    out("walk", C(WALK))
    keys([down("E"), wait(900), up("E"), wait(900)])


def panel_state(tag):
    out(tag, C('task.wait(0.6) return {menu=gui.DungeonMenu.Enabled,texts=texts(gui.DungeonMenu.Panel),notes=Q.notes,locked=P:GetAttribute("FieldInputLocked")==true,inDungeon=P:GetAttribute("InDungeon")==true}'))
    C("table.clear(Q.notes) return 1")


def entrance():
    open_menu()
    panel_state("opened")
    for name in ("Invite", "Team"):
        click(PANEL + name)
        time.sleep(1)
        panel_state(name)
    click(PANEL + "Recruit")
    time.sleep(1)
    panel_state("Recruit")
    click(PANEL + "Close")
    time.sleep(1)
    panel_state("closed")
    keys([down("W"), wait(500), up("W")])
    out("afterClose", C("task.wait(0.5) return state()"))


def teleport_prep():
    out("tpPrep", C(r'''unlock() local folder for _,c in ipairs(RS:GetChildren()) do if c.Name:find("Teleport") then folder=c end end
local got local c=folder.Menu.OnClientEvent:Connect(function(pad,list) if list and #list>0 then got={pad=pad,dest=list[1].id} end end)
for _,m in ipairs(workspace:GetDescendants()) do
	if not got and m:IsA("Model") and m.Name:sub(1,12)=="TeleportPad_" then
		hrp().CFrame=CFrame.new(m:GetPivot().Position+Vector3.new(0,5,0)) task.wait(1.2)
		folder.RequestMenu:FireServer(m.Name:sub(13)) task.wait(0.8)
	end
end
c:Disconnect() Q.tp=got return got or "none"'''))


START = 'workspace:SetAttribute("DebugDungeonStart","solo") return 1'


def enter():
    teleport_prep()
    out("before", C("unlock() table.clear(Q.msgs) Q.before={lighting=lighting(),prof=prof(),pos=hrp().Position} return {lighting=Q.before.lighting,prof=Q.before.prof,state=state()}"))
    S(START)
    out("entry10s", C(r'''local t0=os.clock() while not P:GetAttribute("InDungeon") and os.clock()-t0<10 do task.wait(0.1) end
local ys={} for i=1,21 do table.insert(ys,r2(hrp().Position.Y-TOP)) task.wait(0.5) end
return {rootAboveFloor=table.concat(ys,","),floorState=hum().FloorMaterial.Name,state=state(),lighting=lighting(),notes=Q.notes,
buddyDist=(function() local b=workspace:FindFirstChild("Companion_"..P.UserId,true) return b and r2((b:GetPivot().Position-hrp().Position).Magnitude) or "none" end)(),companion=P:GetAttribute("CompanionChar")}'''))
    C('for i=1,10 do local a=i*1.3 hum():MoveTo(Vector3.new(3000+math.cos(a)*18,hrp().Position.Y,math.sin(a)*18)) task.wait(2) end hum():MoveTo(hrp().Position) return 1')
    out("sample", tool("execute_luau", studio_id=SID, datamodel_type="Server", code=REPORT))
    if (tp := C("return Q.tp or false")):
        out("teleportInRun", C('table.clear(Q.toast) local f for _,c in ipairs(RS:GetChildren()) do if c.Name:find("Teleport") then f=c end end f.Go:FireServer(Q.tp.pad,Q.tp.dest) task.wait(1.5) return {toast=Q.toast,state=state()}'))


FACE = r'''unlock() local best,bd for _,m in ipairs(dungeonEnemies()) do local d=(m.HumanoidRootPart.Position-hrp().Position).Magnitude if not bd or d<bd then best,bd=m,d end end
if best then local t=best.HumanoidRootPart.Position local at=Vector3.new(t.X,hrp().Position.Y,t.Z) local back=flat(Vector3.new(3000,0,0)-flat(at)) back=back.Magnitude>0.5 and back.Unit or Vector3.zAxis
	hrp().CFrame=CFrame.lookAt(at+back*4.5,at) workspace.CurrentCamera.CFrame=CFrame.lookAt(at+back*18+Vector3.new(0,9,0),at) Q.target=best end
return best~=nil'''


def hit():
    """lock-on + normal hits, companion hits, then one killing blow"""
    C(FACE)
    C("table.clear(Q.hits) table.clear(Q.flash) table.clear(Q.sparks) return 1")
    keys([press("R"), wait(800)])
    out("lock", C(r'''local t for _,m in ipairs(dungeonEnemies()) do local a=math.deg(math.acos(math.clamp(flat(hrp().CFrame.LookVector).Unit:Dot(flat(m.HumanoidRootPart.Position-hrp().Position).Unit),-1,1))) if not t or a<t then t=a end end
return {autoRotate=hum().AutoRotate,faceErr=t and r2(t)}'''))
    keys([a for _ in range(6) for a in (press("J"), wait(700))])
    out("attacks", C(r'''local n,dmg,bn,bd=0,0,0,0 for _,h in ipairs(Q.hits) do if h.m and h.m:GetAttribute("DungeonRun") then if h.src then bn+=1 bd+=h.dmg else n+=1 dmg+=h.dmg end end end
local b=workspace:FindFirstChild("Companion_"..P.UserId,true)
return {lordHits=n,lordDmg=r2(dmg),buddyHits=bn,buddyDmg=r2(bd),buddyDist=b and r2((b:GetPivot().Position-hrp().Position).Magnitude),flashes=#Q.flash,sparkBursts=#Q.sparks}'''))
    keys([press("R"), wait(600)])
    # one non-killing swing, then one killing swing, each counted on its own
    for tag, low in (("singleNormalHit", False), ("killingHit", True), ("killingHit2", True)):
        time.sleep(1.2)
        C(FACE)
        if low:
            S('for _,m in ipairs(dungeonEnemies()) do m:FindFirstChildOfClass("Humanoid").Health=1 end return 1')
        C("task.wait(0.3) table.clear(Q.hits) table.clear(Q.flash) table.clear(Q.sparks) return 1")
        C(FACE)
        keys([press("J"), wait(900)])
        out(tag, C(r'''local t=Q.target local f=0 for _,x in ipairs(Q.flash) do if x.m==t then f+=1 end end
local h,k=0,false for _,x in ipairs(Q.hits) do if x.m==t and not x.src then h+=1 k=k or x.kill end end
return {targetFlashes=f,allFlashes=#Q.flash,sparkBursts=#Q.sparks,serverHits=h,kill=k,otherTargets=#Q.hits-h}'''))


def clear():
    log, seen_wave, rest = [], None, None
    for i in range(90):
        r = C(r'''local run,res for _,m in ipairs(Q.msgs) do if m.kind=="run" then run=m elseif m.kind=="result" then res=m end end
return {wave=run and run.wave,rem=run and run.remaining,boss=run and run.boss,result=res~=nil,enemies=#dungeonEnemies(),hp=hum() and hum().Health}''')
        if r.get("result"):
            break
        if r.get("wave") != seen_wave:
            seen_wave = r.get("wave")
            log.append(r)
            time.sleep(14 if r.get("boss") else 7)
            continue
        if not r.get("enemies"):
            time.sleep(1)
            continue
        S('for _,m in ipairs(dungeonEnemies()) do local h=m:FindFirstChildOfClass("Humanoid") if h.Health>1 then h.Health=1 end end return 1')
        C(FACE)
        keys([press("J"), wait(600)])
    out("waves", log)
    out("result", C('task.wait(0.3) local res,runs=nil,{} for _,m in ipairs(Q.msgs) do if m.kind=="result" then res=m elseif m.kind=="run" then table.insert(runs,m.wave..":"..m.remaining) end end return {res=res,runs=table.concat(runs," "),banner=Q.bannerText,atResult=Q.resultState,prof=prof(),before=Q.before.prof}'))
    out("sample", tool("execute_luau", studio_id=SID, datamodel_type="Server", code=REPORT))
    left("afterWin")


def left(tag):
    out(tag, C('task.wait(7) return {state=state(),lighting=lighting(),before=Q.before.lighting,posBefore=tostring(Q.before.pos),prof=prof()}'))
    out(tag + "_server", S('local n=0 for _,c in ipairs(workspace:GetChildren()) do if c:IsA("Model") and c:GetPivot().Position.X>2500 then n+=1 end end return {farModels=n,enemies=#dungeonEnemies(),pos=tostring(hrp().Position)}'))
    keys([down("W"), wait(600), up("W")])
    out(tag + "_walk", C('task.wait(0.5) return {pos=state().pos,locked=state().locked}'))


def second_entry():
    C("unlock() table.clear(Q.msgs) Q.before={lighting=lighting(),prof=prof(),pos=hrp().Position} return 1")
    S(START)
    out("entered", C('local t0=os.clock() while not P:GetAttribute("InDungeon") and os.clock()-t0<10 do task.wait(0.1) end task.wait(6) return {state=state(),notes=Q.notes}'))


def fail():
    second_entry()
    S('workspace:SetAttribute("DebugDungeonEnd",true) return 1')
    out("failResult", C('task.wait(2) local res for _,m in ipairs(Q.msgs) do if m.kind=="result" then res=m end end return {res=res,ui=gui.DungeonHud.Result.Visible and table.concat(texts(gui.DungeonHud.Result)," / ") or "hidden",prof=prof(),before=Q.before.prof}'))
    left("afterFail")


def death():
    second_entry()
    S('workspace:SetAttribute("QaHeal",false) hum().Health=1 return 1')
    out("dead", C(r'''local t0=os.clock() while hum() and hum().Health>0 and os.clock()-t0<30 do task.wait(0.05) end
Q.deadChar=P.Character task.wait(1.2)
return {waited=r2(os.clock()-t0),deathUi=gui.DeathScreen.Enabled,texts=texts(gui.DeathScreen),lighting=lighting().fx,pos=state().pos}'''))
    S('workspace:SetAttribute("QaHeal",true) return 1')
    out("respawned", C(r'''local t0=os.clock() while (P.Character==Q.deadChar or not hum() or hum().Health<=0) and os.clock()-t0<15 do task.wait(0.1) end
task.wait(3) local ys={} for i=1,6 do table.insert(ys,r2(hrp().Position.Y-TOP)) task.wait(0.5) end
return {deathUi=gui.DeathScreen.Enabled,lighting=lighting(),rootAboveFloor=table.concat(ys,","),state=state()}'''))
    out("teleportAfterRespawn", C('table.clear(Q.toast) local f for _,c in ipairs(RS:GetChildren()) do if c.Name:find("Teleport") then f=c end end if not Q.tp then return "no pad" end f.Go:FireServer(Q.tp.pad,Q.tp.dest) task.wait(1.5) return Q.toast'))
    C(FACE)
    keys([press("J"), wait(800)])
    out("attackAfterRespawn", C('local n=0 for _,h in ipairs(Q.hits) do if h.t>os.clock()-2 and not h.onLord and not h.src then n+=1 end end return n'))
    lockcheck()
    log = []
    for i in range(90):
        r = C(r'''local run,res for _,m in ipairs(Q.msgs) do if m.kind=="run" then run=m elseif m.kind=="result" then res=m end end
return {wave=run and run.wave,result=res~=nil,enemies=#dungeonEnemies()}''')
        if r.get("result"):
            break
        if not r.get("enemies"):
            time.sleep(1)
            continue
        S('for _,m in ipairs(dungeonEnemies()) do local h=m:FindFirstChildOfClass("Humanoid") if h.Health>1 then h.Health=1 end end return 1')
        C(FACE)
        keys([press("J"), wait(600)])
    out("winAfterDeath", C('task.wait(0.5) local res for _,m in ipairs(Q.msgs) do if m.kind=="result" then res=m end end return {res=res,ui=gui.DungeonHud.Result.Visible and table.concat(texts(gui.DungeonHud.Result)," / ") or "hidden",prof=prof(),before=Q.before.prof}'))
    left("afterDeathRun")


def companion():
    out("assign", C(r'''unlock() local net=RS.CityNet
local function roster() local got local c=net.Roster.OnClientEvent:Connect(function(r) got=r end) net.RequestRoster:FireServer() local t0=os.clock() while not got and os.clock()-t0<5 do task.wait(0.05) end c:Disconnect() return got end
local function list(r) local t={} for _,g in ipairs(r.generals) do table.insert(t,g.charId..(g.slot and ("@slot"..tostring(g.slot)) or "")..(g.isStarter and ":starter" or "")) end return table.concat(t,",") end
local r=roster() local before=list(r) local first=r.generals[1]
task.wait(1) net.Companion:FireServer(first.uid) task.wait(3)
local afterFirst=P:GetAttribute("CompanionChar")
if not afterFirst then RS.LordCityGM:InvokeServer("general","關羽") task.wait(1.6) r=roster() for _,g in ipairs(r.generals) do if g.charId=="guanyu" then first=g end end task.wait(1.5) net.Companion:FireServer(first.uid) task.wait(4) end
r=roster()
local raw={} for k,v in pairs(r.generals[1]) do raw[k]=tostring(v) end
return {before=before,after=list(r),firstAssign=afterFirst,companion=P:GetAttribute("CompanionChar"),companionId=tostring(r.companionId),slots=r.slots,raw=raw}'''))


def lockcheck():
    C('task.wait(1) return 1')
    t0 = time.time()
    while not C("return #dungeonEnemies()>0") and time.time() - t0 < 15:
        time.sleep(0.5)
    C(FACE)
    C('local r=hrp() r.CFrame=r.CFrame*CFrame.Angles(0,math.pi,0) return 1')
    read = r'''local t local n=0 for _,m in ipairs(dungeonEnemies()) do local a=math.deg(math.acos(math.clamp(flat(hrp().CFrame.LookVector).Unit:Dot(flat(m.HumanoidRootPart.Position-hrp().Position).Unit),-1,1))) if not t or a<t then t=a end n+=1 end
return {enemies=n,autoRotate=hum().AutoRotate,faceErr=t and r2(t)}'''
    out("lockOff", C(read))
    keys([press("R"), wait(900)])
    out("lockOn", C(read))
    keys([press("R"), wait(600)])
    out("lockReleased", C(read))
    out("dodge", C('Q.p=hrp().Position return 1'))
    keys([press("Q"), wait(800)])
    out("dodgeMoved", C('return r2((hrp().Position-Q.p).Magnitude)'))


def respawnhit():
    srv = 'return {pos=tostring(hrp().Position)}'
    time.sleep(2)
    out("posBeforeEntry", [C("unlock() table.clear(Q.msgs) Q.before={pos=hrp().Position} return tostring(Q.before.pos)"), S(srv)])
    S(START)
    C('local t0=os.clock() while not P:GetAttribute("InDungeon") and os.clock()-t0<10 do task.wait(0.1) end task.wait(6) return 1')
    hits = 'local n,b=0,0 for _,h in ipairs(Q.hits) do if not h.onLord and h.m and h.m:GetAttribute("DungeonRun") then if h.src then b+=1 else n+=1 end end end return {lord=n,buddy=b,locked=P:GetAttribute("FieldInputLocked")==true,enemies=#dungeonEnemies(),walk=hum().WalkSpeed,state=hum():GetState().Name}'
    def swing(tag):
        C(FACE)
        C("table.clear(Q.hits) return 1")
        for _ in range(3):
            C(FACE)
            keys([press("J"), wait(700)])
        out(tag, C(hits))
    swing("hitsBeforeDeath")
    S('workspace:SetAttribute("QaHeal",false) hum().Health=1 return 1')
    C('local t0=os.clock() while hum() and hum().Health>0 and os.clock()-t0<30 do task.wait(0.05) end Q.deadChar=P.Character return 1')
    S('workspace:SetAttribute("QaHeal",true) return 1')
    C('local t0=os.clock() while (P.Character==Q.deadChar or not hum() or hum().Health<=0) and os.clock()-t0<15 do task.wait(0.1) end task.wait(2) return 1')
    swing("hitsAfterRespawn1")
    swing("hitsAfterRespawn2")
    S('workspace:SetAttribute("DebugDungeonEnd",true) return 1')
    time.sleep(9)
    out("posAfterLeave", [C('return {client=tostring(hrp().Position),before=tostring(Q.before.pos),state=state()}'), S(srv)])


def buttons():
    open_menu()
    C(r'''Q.act={} Q.inp={} local UIS=game:GetService("UserInputService")
for _,n in ipairs({"Close","Solo","Team","Start","Invite","Recruit"}) do local b=gui.DungeonMenu.Panel:FindFirstChild(n,true) if b then b.Activated:Connect(function() Q.act[n]=(Q.act[n] or 0)+1 end) end end
UIS.InputBegan:Connect(function(i,g) if i.UserInputType==Enum.UserInputType.MouseButton1 then local at={} for _,o in ipairs(gui:GetGuiObjectsAtPosition(i.Position.X,i.Position.Y)) do if #at<3 then table.insert(at,o:GetFullName():gsub("^.-PlayerGui%.","")) end end table.insert(Q.inp,{x=i.Position.X,y=i.Position.Y,gpe=g,top=table.concat(at,"|")}) end end)
return 1''')
    radar = "LocalPlayer.PlayerGui.RadarMinimap.RadarPill"
    read = 'task.wait(0.5) local g=gui.RadarMinimap local r={disc=g.Radar.Visible,menu=gui.DungeonMenu.Enabled,inp=Q.inp[#Q.inp]} table.clear(Q.inp) return r'
    out("radarBefore", C(read))
    click(radar)
    out("radarClickPanelOpen", C(read))
    click(PANEL + "Close")
    out("closeClick", C('task.wait(0.6) local r={menu=gui.DungeonMenu.Enabled,act=Q.act,inp=Q.inp[#Q.inp],center=tostring(gui.DungeonMenu.Panel.Close.AbsolutePosition+gui.DungeonMenu.Panel.Close.AbsoluteSize/2)} table.clear(Q.inp) return r'))
    click(radar)
    out("radarClickAfter", C(read))


def select(name):
    """mouse click a panel button; if Activated never fires, fall back to GuiService.SelectedObject + Return"""
    n = C(f'unlock() return Q.act["{name}"] or 0')
    click(PANEL + name)
    how = "click"
    if C(f'task.wait(0.6) return Q.act["{name}"] or 0') == n:
        how = "return"
        C(f'local g=game:GetService("GuiService") g.SelectedObject=gui.DungeonMenu.Panel:FindFirstChild("{name}",true) return 1')
        keys([press("Return"), wait(500)])
    out(name, [how, C('game:GetService("GuiService").SelectedObject=nil task.wait(0.8) local r={menu=gui.DungeonMenu.Enabled,n=Q.act["'+name+'"] or 0,notes=table.clone(Q.notes),inDungeon=P:GetAttribute("InDungeon")==true,locked=P:GetAttribute("FieldInputLocked")==true,texts=gui.DungeonMenu.Enabled and table.concat(texts(gui.DungeonMenu.Panel),"/") or nil} table.clear(Q.notes) return r')])


def menu_again():
    if not C("return gui.DungeonMenu.Enabled"):
        open_menu()


def buttons2():
    menu_again()
    select("Close")
    out("moveAfterClose", C('local a=hrp().Position hum():MoveTo(a+Vector3.new(0,0,8)) task.wait(1.2) return {moved=r2((hrp().Position-a).Magnitude),state=state()}'))
    menu_again()
    for name in ("Invite", "Team", "Recruit", "Team", "Team"):
        select(name)
    select("Start")
    out("started", C('task.wait(2) return state()'))
    S('workspace:SetAttribute("DebugDungeonEnd",true) return 1')
    time.sleep(12)
    menu_again()
    select("Solo")
    out("soloStarted", C('task.wait(2) return state()'))
    S('workspace:SetAttribute("DebugDungeonEnd",true) return 1')
    out("soloEnd", C('task.wait(8) return state()'))


if __name__ == "__main__":
    phase = sys.argv[1]
    try:
        if phase not in ("stop", "console", "setup"):
            free = base.free_gb()
            if free < 3:
                out("ABORT freeGB", free)
                base.stop()
                sys.exit(2)
        getattr(base, phase)() if phase in ("stop", "console") else globals()[phase]()
    finally:
        base.studio.close()
