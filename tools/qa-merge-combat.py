"""python -B -X utf8 tools/qa-merge-combat.py <phase> [arg]

Studio Play measurements of field combat (merged branch). One Play kept across invocations: `setup` starts it, `stop` ends it.
Phases: setup, weapon sword|spear|fan, ult, lock, dodge, lordhit, companion, radar, console, stop.
Needs QA_STUDIO_ID. Uses only key/mouse input, remotes, attributes and reads; never requires game modules.
The lord stays in the new-account tutorial arena (tutorial UI hidden); enemies come from the Studio hook DevSpawnBandits.
"""
import json
import os
import subprocess
import sys
import time
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent))
from qa_studio import Studio

SID = os.environ["QA_STUDIO_ID"]
studio = Studio(timeout=200)


def tool(name, **args):
    if not studio.process:
        studio.connect()
    r = studio.rpc("tools/call", dict(name=name, arguments=args))
    text = r["content"][0]["text"] if r.get("content") else ""
    if r.get("isError"):
        raise RuntimeError(f"{name}: {text[:600]}")
    try:
        return json.loads(text)
    except ValueError:
        return text


def free_gb():
    out = subprocess.run(["powershell", "-NoProfile", "-Command", "(Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory"],
                         capture_output=True, text=True, timeout=60).stdout.strip()
    return round(int(out) / 1024 / 1024, 2)


def mode():
    for s in tool("list_roblox_studios")["studios"]:
        if s["id"] == SID:
            return s.get("mode")


COMMON = r'''
local Players=game:GetService("Players")
local RS=game:GetService("ReplicatedStorage")
local RunService=game:GetService("RunService")
local CS=game:GetService("CollectionService")
local P=Players:GetPlayers()[1]
local function hrp() return P.Character and P.Character:FindFirstChild("HumanoidRootPart") end
local function hum() return P.Character and P.Character:FindFirstChildOfClass("Humanoid") end
local function flat(v) return Vector3.new(v.X,0,v.Z) end
local function r2(v) return math.floor(v*100+0.5)/100 end
local function target() for _,m in ipairs(CS:GetTagged("FieldEnemy")) do if m:GetAttribute("QaTarget") then return m end end end
'''

SERVER = COMMON + r'''
local function clearEnemies()
	for _,m in ipairs(CS:GetTagged("FieldEnemy")) do
		local h=m:FindFirstChildOfClass("Humanoid")
		if h and (m:GetAttribute("QaSpawn") or (hrp() and (m:GetPivot().Position-hrp().Position).Magnitude<200)) then
			m:RemoveTag("QaTarget") m:SetAttribute("QaTarget",nil) h.Health=0
		end
	end
end
local function spawn(hp,dist,anchor)
	local old={}
	for _,m in ipairs(CS:GetTagged("FieldEnemy")) do old[m]=true end
	workspace:SetAttribute("DevSpawnBandits",1)
	local t0=os.clock()
	local made
	while not made and os.clock()-t0<8 do
		task.wait(0.05)
		for _,m in ipairs(CS:GetTagged("FieldEnemy")) do if not old[m] and m:FindFirstChild("HumanoidRootPart") then made=m end end
	end
	assert(made,"no bandit spawned")
	made:SetAttribute("QaSpawn",true)
	local h=made:FindFirstChildOfClass("Humanoid")
	if hp then h.MaxHealth=hp h.Health=hp end
	if dist then
		local r=hrp()
		local at=r.Position+flat(r.CFrame.LookVector).Unit*dist
		made:PivotTo(CFrame.lookAt(at,Vector3.new(r.Position.X,at.Y,r.Position.Z)))
	end
	if anchor then
		local root=made.HumanoidRootPart root.Anchored=true
		local hold=root.CFrame
		local c c=RunService.Heartbeat:Connect(function() if not root.Parent or h.Health<=0 then c:Disconnect() return end root.CFrame=hold end)
	end
	return made
end
'''

# Heal keeper and server-side remote counters. Lives only in this Play.
KEEPER = SERVER + r'''
workspace:SetAttribute("QaHeal",true)
if not workspace:FindFirstChild("QaKeeper") then
	local tag=Instance.new("Folder") tag.Name="QaKeeper" tag.Parent=workspace
	RunService.Heartbeat:Connect(function()
		local h=hum()
		if workspace:GetAttribute("QaHeal") and h and h.Health>0 then h.Health=h.MaxHealth end
	end)
end
local t0=os.clock()
while not (hum() and hrp()) and os.clock()-t0<30 do task.wait(0.2) end
task.wait(1)
local near=0
for _,m in ipairs(CS:GetTagged("FieldEnemy")) do if (m:GetPivot().Position-hrp().Position).Magnitude<160 then near+=1 end end
return {pos=tostring(hrp().Position),hp=hum().MaxHealth,enemiesWithin160=near,debugQuickStart=tostring(workspace:GetAttribute("DebugQuickStart"))}
'''

CLIENT = COMMON + r'''
local function closeUi()
	for _,n in ipairs({"TutorialUi","DailyUi"}) do local g=P.PlayerGui:FindFirstChild(n) if g then g.Enabled=false end end
	P:SetAttribute("InTutorial",false) P:SetAttribute("DailyOpen",false) P:SetAttribute("FieldInputLocked",false)
end
local UIS=game:GetService("UserInputService")
if not _G.QA then
	local q={}
	_G.QA=q
	local function reset() q.keys={} q.hits={} q.flash={} q.marks={} q.drops={} q.lordDrops={} q.buddy={} q.knocks={} q.preview={} q.cam={kick=0,n=0,kicked=0} end
	q.reset=reset reset()
	RunService.RenderStepped:Connect(function()
		for _,n in ipairs({"TutorialUi","DailyUi"}) do local g=P.PlayerGui:FindFirstChild(n) if g then g.Enabled=false end end
		if q.pin and hrp() and flat(hrp().Position-q.pin.Position).Magnitude>3 then hrp().CFrame=q.pin end
	end)
	UIS.InputBegan:Connect(function(io)
		local k=io.KeyCode.Name
		if k=="J" or k=="Q" or k=="L" or k=="R" or k=="Escape" then
			local e={k=k,t=os.clock(),p=hrp() and hrp().Position}
			table.insert(q.keys,e)
			if k=="Q" then task.delay(0.6,function() if hrp() and e.p then e.moved=r2(flat(hrp().Position-e.p).Magnitude) end end) end
		end
	end)
	local hit=RS:WaitForChild("FieldNet"):WaitForChild("Hit")
	hit.OnClientEvent:Connect(function(t,dmg,point,id,kind,count,kill,source,absorbed,knock)
		table.insert(q.hits,{t=os.clock(),onTarget=t~=nil and t:GetAttribute("QaTarget")==true,onLord=t~=nil and t==P.Character,dmg=dmg,kind=kind,count=count,src=source and source.Name,knock=typeof(knock)=="Vector3" and r2(knock.Magnitude) or nil})
	end)
	local function watchHl(h)
		local last=0
		local function mark()
			local n=os.clock()
			if n-last>0.005 then table.insert(q.flash,{t=n,name=h.Name}) end
			last=n
		end
		if h.Enabled then mark() end
		h:GetPropertyChangedSignal("Enabled"):Connect(function() if h.Enabled then mark() end end)
		h:GetPropertyChangedSignal("OutlineTransparency"):Connect(function() if h.Enabled and h.OutlineTransparency==0 then mark() end end)
		local fill=h.FillTransparency
		h:GetPropertyChangedSignal("FillTransparency"):Connect(function() if h.Enabled and h.FillTransparency<fill-0.15 then mark() end fill=h.FillTransparency end)
	end
	q.watched={}
	function q.watch(m)
		if q.watched[m] then return end
		q.watched[m]=true
		for _,d in ipairs(m:GetDescendants()) do if d:IsA("Highlight") then watchHl(d) end end
		m.DescendantAdded:Connect(function(d) if d:IsA("Highlight") then watchHl(d) end end)
		local h=m:FindFirstChildOfClass("Humanoid")
		local hp=h.Health
		h.HealthChanged:Connect(function(v) if v<hp then table.insert(q.drops,{t=os.clock(),d=hp-v}) end hp=v end)
	end
	local function watchBeam(b)
		if b:IsA("Beam") and b.Parent.Name=="HitMark" then
			b:GetPropertyChangedSignal("Enabled"):Connect(function() if b.Enabled then table.insert(q.marks,os.clock()) end end)
			if b.Enabled then table.insert(q.marks,os.clock()) end
		end
	end
	for _,d in ipairs(workspace.Terrain:GetDescendants()) do watchBeam(d) end
	workspace.Terrain.DescendantAdded:Connect(watchBeam)
	workspace.ChildAdded:Connect(function(c) if c.Name=="UltimateAimPreview" then table.insert(q.preview,{t=os.clock(),on=true}) end end)
	workspace.ChildRemoved:Connect(function(c) if c.Name=="UltimateAimPreview" then table.insert(q.preview,{t=os.clock(),on=false}) end end)
	local function watchChar(ch)
		local h=ch:WaitForChild("Humanoid")
		local hp=h.Health
		h.HealthChanged:Connect(function(v) if v<hp-0.01 then table.insert(q.lordDrops,{t=os.clock(),d=r2(hp-v)}) end hp=v end)
		local root=ch:WaitForChild("HumanoidRootPart")
		root.ChildAdded:Connect(function(c)
			if c.Name=="EnemyHitKnock" then
				local e={t=os.clock(),p=root.Position}
				table.insert(q.knocks,e)
				task.delay(0.8,function() e.dist=r2(flat(root.Position-e.p).Magnitude) end)
			end
		end)
	end
	task.spawn(watchChar,P.Character) P.CharacterAdded:Connect(watchChar)
	local pre
	RunService:BindToRenderStep("QaCamPre",Enum.RenderPriority.Camera.Value+0.6,function() pre=workspace.CurrentCamera.CFrame end)
	RunService:BindToRenderStep("QaCamPost",Enum.RenderPriority.Last.Value+1,function()
		local c=workspace.CurrentCamera.CFrame
		if pre then
			local d=(c.Position-pre.Position).Magnitude+math.deg(math.acos(math.clamp(c.LookVector:Dot(pre.LookVector),-1,1)))
			q.cam.n+=1
			if d>0.01 then q.cam.kicked+=1 end
			if d>q.cam.kick then q.cam.kick=d end
		end
	end)
end
local Q=_G.QA
closeUi()
'''

# Stands the lord still beside the pinned target and arms the listeners.
ARM = CLIENT + r'''
local t0=os.clock()
while not target() and os.clock()-t0<8 do task.wait(0.1) end
local m=target() assert(m,"target not replicated")
local tr=m:WaitForChild("HumanoidRootPart")
task.wait(0.5)
local at=Vector3.new(tr.Position.X,hrp().Position.Y,tr.Position.Z)
local back=flat(hrp().Position-tr.Position) back=back.Magnitude>0.1 and back.Unit or Vector3.zAxis
Q.pin=CFrame.lookAt(at+back*6,at)
hrp().CFrame=Q.pin
workspace.CurrentCamera.CFrame=CFrame.lookAt(Q.pin.Position-Q.pin.LookVector*14+Vector3.new(0,7,0),Q.pin.Position)
task.wait(0.8)
Q.watch(m)
Q.reset()
return {dist=r2(flat(hrp().Position-tr.Position).Magnitude),autoRotate=hum().AutoRotate,weapon=P.Character:GetAttribute("FieldWeapon")}
'''


def S(code):
    return tool("execute_luau", studio_id=SID, datamodel_type="Server", code=SERVER + code)


def C(code):
    return tool("execute_luau", studio_id=SID, datamodel_type="Client", code=CLIENT + code)


def out(tag, value):
    print(tag, json.dumps(value, ensure_ascii=False, separators=(",", ":")), flush=True)


def keys(actions):
    return tool("user_keyboard_input", studio_id=SID, datamodel_type="Client", actions=actions)


def press(k):
    return dict(action="keyPress", key_code=k)


def down(k):
    return dict(action="keyDown", key_code=k)


def up(k):
    return dict(action="keyUp", key_code=k)


def wait(ms):
    return dict(action="wait", wait_time_ms=ms)


def arm(anchor=True, weapon=None, hp=1000000):
    C("Q.pin=nil hrp().CFrame=CFrame.new(2000,4,2000) return 1")
    w = f'P:SetAttribute("DebugFieldWeapon","{weapon}") ' if weapon else ""
    S(f'workspace:SetAttribute("QaHeal",true) {w}clearEnemies() task.wait(1.2) local m=spawn({hp},6,{str(anchor).lower()}) m:SetAttribute("QaTarget",true) return 1')
    out("armed", tool("execute_luau", studio_id=SID, datamodel_type="Client", code=ARM))


def setup():
    free = free_gb()
    out("freeGB", free)
    if free < 5:
        sys.exit("under 5 GB")
    if mode() != "Edit":
        sys.exit("not in Edit")
    tool("start_stop_play", studio_id=SID, is_start=True)
    time.sleep(18)
    out("server", tool("execute_luau", studio_id=SID, datamodel_type="Server", code=KEEPER))
    out("client", C('return {phaseUi=P.PlayerGui:FindFirstChild("FieldCombatHud")~=nil,hudOn=P.PlayerGui.FieldCombatHud.Enabled}'))


def weapon(kind):
    arm(weapon=kind)
    keys([a for _ in range(12) for a in (press("J"), wait(800))] + [wait(3000)])
    out(kind, C(r'''
local sw={} for _,k in ipairs(Q.keys) do if k.k=="J" then table.insert(sw,k.t) end end
local hits={} for _,h in ipairs(Q.hits) do if h.onTarget and not h.src and h.dmg>0 then table.insert(hits,h) end end
local fMs,mMs,hMs,fPer,early,after={}, {}, {}, {}, 0, {}
for i,t in ipairs(sw) do
	local e=sw[i+1] or t+1.2
	local f,fn,mk,ht=nil,0,nil,nil
	for _,x in ipairs(Q.flash) do if x.t>=t and x.t<e then fn+=1 f=f or x.t end end
	for _,x in ipairs(Q.marks) do if x>=t and x<e then mk=mk and math.min(mk,x) or x end end
	for _,h in ipairs(hits) do if h.t>=t and h.t<e then ht=ht or h.t end end
	table.insert(fPer,fn)
	if f then table.insert(fMs,math.floor((f-t)*1000)) end
	table.insert(mMs,mk and math.floor((mk-t)*1000) or -1)
	if ht then table.insert(hMs,math.floor((ht-t)*1000)) end
	if mk and (not ht or mk<ht-0.001) then early+=1 end
	if mk and ht then table.insert(after,math.floor((mk-ht)*1000)) end
end
local names={} for _,x in ipairs(Q.flash) do names[x.name]=(names[x.name] or 0)+1 end
local left={beams=0,highlights=0,billboards=0,particles=0}
for _,d in ipairs(workspace.Terrain:GetDescendants()) do
	if d:IsA("Beam") and d.Enabled and (d.Parent.Name=="HitMark" or d.Parent.Name=="SweepArc") then left.beams+=1 end
	if d:IsA("ParticleEmitter") and d.Enabled and (d.Parent.Name=="BurstFx" or d.Parent.Name:match("^Field")) then left.particles+=1 end
end
for _,d in ipairs(target():GetDescendants()) do if d:IsA("Highlight") and d.Enabled and d.OutlineTransparency<1 then left.highlights+=1 end end
for _,d in ipairs(P.PlayerGui:GetDescendants()) do if d:IsA("BillboardGui") and d.Name=="FieldImpact" and d.Enabled then left.billboards+=1 end end
local sum=0 for _,h in ipairs(hits) do sum+=h.dmg end
local dsum=0 for _,d in ipairs(Q.drops) do dsum+=d.d end
return {swings=#sw,hits=#hits,flashes=#Q.flash,flashPerSwing=table.concat(fPer,","),flashNames=names,flashMs=table.concat(fMs,","),markMs=table.concat(mMs,","),hitMs=table.concat(hMs,","),markMinusHitMs=table.concat(after,","),marksBeforeHit=early,hpDrops=#Q.drops,hpDropSum=r2(dsum),hitDmgSum=r2(sum),left=left}
'''))


def ult():
    arm(weapon="sword")
    S(r'''if not workspace:GetAttribute("QaUltHooked") then workspace:SetAttribute("QaUltHooked",true) workspace:SetAttribute("QaUlt",0)
RS.FieldNet.Ultimate.OnServerEvent:Connect(function() workspace:SetAttribute("QaUlt",workspace:GetAttribute("QaUlt")+1) end) end return 1''')
    probe = r'''local f=workspace:FindFirstChild("UltimateAimPreview")
return {preview=f~=nil,autoRotate=hum().AutoRotate,serverUlt=workspace:GetAttribute("QaUlt"),hits=#Q.hits,menu=game:GetService("GuiService").MenuIsOpen}'''
    out("before", C(probe))
    keys([down("L"), wait(1200)])
    out("holding", C(probe))
    keys([up("L"), wait(4000)])
    out("released", C(probe))
    keys([wait(10000)])
    keys([down("L"), wait(1200)])
    out("holding2", C(probe))
    keys([press("Escape"), wait(600)])
    out("afterEsc_stillHeld", C(probe))
    keys([up("L"), wait(1500)])
    r = C(probe)
    out("afterRelease2", r)
    if r.get("menu"):
        keys([press("Escape"), wait(500)])
        out("menuClosed", C(probe))
    out("events", C(r'''local k={} for _,e in ipairs(Q.keys) do table.insert(k,e.k) end
local p={} for _,e in ipairs(Q.preview) do table.insert(p,e.on and 1 or 0) end
return {keys=table.concat(k,","),preview=table.concat(p,",")}'''))


def lock():
    arm(weapon="sword")
    state = r'''local tr=target() and target().HumanoidRootPart
local ang=-1 if tr then ang=r2(math.deg(math.acos(math.clamp(flat(hrp().CFrame.LookVector).Unit:Dot(flat(tr.Position-hrp().Position).Unit),-1,1)))) end
return {autoRotate=hum().AutoRotate,faceErr=ang,pitch=r2(math.deg(math.asin(workspace.CurrentCamera.CFrame.LookVector.Y)))}'''
    keys([press("R"), wait(1000)])
    out("lockOn", C(state))
    C('Q.pin=nil hrp().CFrame=hrp().CFrame*CFrame.Angles(0,math.rad(120),0) return 1')
    out("lockOn_turnedAway", C('task.wait(0.6) ' + state))
    keys([press("R"), wait(800)])
    out("lockOff", C('hrp().CFrame=hrp().CFrame*CFrame.Angles(0,math.rad(120),0) task.wait(0.6) ' + state))
    C('local tr=target().HumanoidRootPart Q.pin=CFrame.lookAt(hrp().Position,Vector3.new(tr.Position.X,hrp().Position.Y,tr.Position.Z)) hrp().CFrame=Q.pin return 1')
    keys([press("R"), wait(1500)])
    out("lockStart", C('Q.reset() Q.pitch={} local c c=RunService.Heartbeat:Connect(function() table.insert(Q.pitch,math.deg(math.asin(workspace.CurrentCamera.CFrame.LookVector.Y))) end) Q.pconn=c task.wait(0.1) ' + state))
    keys([a for _ in range(20) for a in (press("J"), wait(600))] + [wait(1500)])
    out("lock20", C(r'''Q.pconn:Disconnect()
local lo,hi=1e9,-1e9 for _,v in ipairs(Q.pitch) do lo=math.min(lo,v) hi=math.max(hi,v) end
local n=0 for _,h in ipairs(Q.hits) do if h.onTarget then n+=1 end end
return {hits=n,pitchStart=r2(Q.pitch[1]),pitchEnd=r2(Q.pitch[#Q.pitch]),pitchMin=r2(lo),pitchMax=r2(hi),kickFrames=Q.cam.kicked,kickMax=r2(Q.cam.kick),frames=Q.cam.n,autoRotate=hum().AutoRotate}'''))
    S('local m=target() m:FindFirstChildOfClass("Humanoid").Health=0 return 1')
    out("targetDied", C('task.wait(1.5) Q.pin=nil return {autoRotate=hum().AutoRotate,camType=workspace.CurrentCamera.CameraType.Name,pitch=r2(math.deg(math.asin(workspace.CurrentCamera.CFrame.LookVector.Y)))}'))


def lockdiag(locked):
    """camera pitch/pose sampled once a second over 20 attacks, locked or not"""
    arm(weapon="sword")
    if locked == "1":
        keys([press("R"), wait(1500)])
    out("locked", C("return {ar=hum().AutoRotate,type=workspace.CurrentCamera.CameraType.Name,btn=P.PlayerGui:FindFirstChild('LockButton',true).Visible}"))
    C(r"""Q.reset() Q.s={} local tr=target().HumanoidRootPart
local function add() local c=workspace.CurrentCamera local rel=c.CFrame.Position-hrp().Position
	local f=c.Focus.Position-hrp().Position
	table.insert(Q.s,{pitch=r2(math.deg(math.asin(c.CFrame.LookVector.Y))),type=c.CameraType.Name,camDy=r2(rel.Y),camFlat=r2(flat(rel).Magnitude),focusDy=r2(f.Y),enemyDy=r2(tr.Position.Y-hrp().Position.Y),enemyFlat=r2(flat(tr.Position-hrp().Position).Magnitude),ar=hum().AutoRotate}) end
add() Q.sthread=task.spawn(function() while true do task.wait(2) add() end end) return 1""")
    keys([a for _ in range(20) for a in (press("J"), wait(600))] + [wait(1500)])
    out("lockdiag locked=" + locked, C(r"""task.cancel(Q.sthread) local n=0 for _,h in ipairs(Q.hits) do if h.onTarget then n+=1 end end return {hits=n,samples=Q.s}"""))
    if locked == "1":
        keys([press("R"), wait(800)])
        out("after unlock", C("return {pitch=r2(math.deg(math.asin(workspace.CurrentCamera.CFrame.LookVector.Y))),type=workspace.CurrentCamera.CameraType.Name}"))


def dodge():
    S(r'''P:SetAttribute("DebugFieldWeapon","sword") clearEnemies() workspace:SetAttribute("QaHeal",false) hum().Health=hum().MaxHealth
if not workspace:GetAttribute("QaDodgeHooked") then workspace:SetAttribute("QaDodgeHooked",true) workspace:SetAttribute("QaDodge",0) workspace:SetAttribute("QaAttack",0) workspace:SetAttribute("QaProbe","")
	RS.DodgeNet.Dodge.OnServerEvent:Connect(function()
		workspace:SetAttribute("QaDodge",workspace:GetAttribute("QaDodge")+1)
		for _,d in ipairs({0.1,0.22,0.5}) do task.delay(d,function()
			local h=hum() local b=h.Health h:TakeDamage(5) workspace:SetAttribute("QaProbe",workspace:GetAttribute("QaProbe")..d.."s:"..(b-h.Health)..";") h.Health=h.MaxHealth
		end) end
	end)
	RS.FieldNet.Attack.OnServerEvent:Connect(function() workspace:SetAttribute("QaAttack",workspace:GetAttribute("QaAttack")+1) end)
end return 1''')
    C('Q.pin=nil task.wait(1.5) Q.reset() return 1')
    keys([press("Q"), wait(900), press("Q"), wait(2500), press("Q"), wait(360), press("J"), wait(1200)])
    out("dodge", C(r'''local k={} local t0=Q.keys[1] and Q.keys[1].t
for _,e in ipairs(Q.keys) do table.insert(k,{k=e.k,at=r2(e.t-t0),moved=e.moved}) end
return {keys=k,serverDodges=workspace:GetAttribute("QaDodge"),serverAttacks=workspace:GetAttribute("QaAttack"),probe=workspace:GetAttribute("QaProbe")}'''))
    S('workspace:SetAttribute("QaHeal",true) return 1')


def lordhit():
    S('workspace:SetAttribute("QaHeal",true) clearEnemies() return 1')
    C('Q.pin=nil task.wait(1.5) Q.reset() return 1')
    out("server", S(r'''workspace:SetAttribute("QaHeal",false) local h=hum() h.Health=h.MaxHealth local b=h.Health
local m=spawn(nil,6,false) local t0=os.clock()
while h.Health>=b and os.clock()-t0<15 do RunService.Heartbeat:Wait() end
local after=h.Health
m:PivotTo(CFrame.new(m:GetPivot().Position+Vector3.new(0,0,600))) m:FindFirstChildOfClass("Humanoid").Health=0
return {kind=m:GetAttribute("EnemyKind"),before=b,after=r2(after),waited=r2(os.clock()-t0),state=h:GetState().Name}'''))
    C('task.wait(1.5) Q.p0=hrp().Position return 1')
    keys([down("W"), wait(900), up("W"), wait(400)])
    out("lordhit", C(r'''local k={} for _,e in ipairs(Q.knocks) do table.insert(k,e.dist or -1) end
local h={} for _,e in ipairs(Q.hits) do if e.onLord then table.insert(h,{dmg=r2(e.dmg),knock=e.knock}) end end
local d={} for _,e in ipairs(Q.lordDrops) do table.insert(d,e.d) end
return {hitEvents=h,hpDrops=d,knockForces=#Q.knocks,knockDist=k,movedByW=r2(flat(hrp().Position-Q.p0).Magnitude),autoRotate=hum().AutoRotate,platformStand=hum().PlatformStand,walkSpeed=hum().WalkSpeed}'''))
    S('workspace:SetAttribute("QaHeal",true) return 1')


def companion():
    S('workspace:SetAttribute("QaHeal",true) clearEnemies() return 1')
    out("give", C(r'''local net=RS.CityNet local gm=RS.LordCityGM
local given=gm:InvokeServer("general","關羽") task.wait(1.6)
local got local c=net.Roster.OnClientEvent:Connect(function(r) got=r end)
net.RequestRoster:FireServer() local t0=os.clock() while not got and os.clock()-t0<5 do task.wait(0.05) end c:Disconnect()
local uid for _,g in ipairs(got and got.generals or {}) do uid=uid or (g.charId=="guanyu" and g.uid) end
uid=uid or (got and got.generals[#got.generals].uid)
if not P:GetAttribute("CompanionChar") then task.wait(1.5) net.Companion:FireServer(uid) end
local t1=os.clock() while not P:GetAttribute("CompanionChar") and os.clock()-t1<8 do task.wait(0.2) end
task.wait(1)
return {given=given,companion=P:GetAttribute("CompanionChar")}'''))
    arm(anchor=(len(sys.argv) > 3 and sys.argv[3] == "1"))
    out("companion", C(r'''local contact=CONTACT
local buddy=workspace:FindFirstChild("Companion_"..P.UserId,true)
assert(buddy,"no companion model")
local br=buddy.HumanoidRootPart
local tr=target().HumanoidRootPart
local function err() return r2(math.deg(math.acos(math.clamp(flat(br.CFrame.LookVector).Unit:Dot(flat(tr.Position-br.Position).Unit),-1,1)))) end
local swings,atStart,atContact,dists={},{},{},{}
local c=RS.FieldNet.BuddySwing.OnClientEvent:Connect(function(m)
	if m~=buddy then return end
	table.insert(swings,os.clock()) table.insert(atStart,err())
	task.delay(contact,function() table.insert(atContact,err()) table.insert(dists,r2(flat(tr.Position-br.Position).Magnitude)) end)
end)
Q.reset()
local turn,maxTurnSec,sec,acc,t0,last=0,0,os.clock(),0,os.clock(),nil
local states,lastState={},0
while os.clock()-t0<30 do
	RunService.Heartbeat:Wait()
	if os.clock()-lastState>5 then lastState=os.clock() local t=target()
		table.insert(states,t and {lt=r2(flat(tr.Position-hrp().Position).Magnitude),bt=r2(flat(tr.Position-br.Position).Magnitude),dy=r2(tr.Position.Y-br.Position.Y),bl=r2(flat(br.Position-hrp().Position).Magnitude),thp=t.Humanoid.Health,fight=r2(os.clock()-(P:GetAttribute("FieldCombatAt") or 0))} or "noTarget")
	end
	local yaw=math.atan2(br.CFrame.LookVector.X,br.CFrame.LookVector.Z)
	if last then local d=math.abs((yaw-last+math.pi)%(2*math.pi)-math.pi) turn+=d acc+=d end
	last=yaw
	if os.clock()-sec>=1 then maxTurnSec=math.max(maxTurnSec,acc) acc=0 sec=os.clock() end
end
c:Disconnect()
local bins={0,0,0} local gap=0 local prev=t0
for _,s in ipairs(swings) do bins[math.min(3,math.floor((s-t0)/10)+1)]+=1 gap=math.max(gap,s-prev) prev=s end
gap=math.max(gap,t0+30-prev)
local n,dmg=0,0 for _,h in ipairs(Q.hits) do if h.src and h.onTarget then n+=1 dmg+=h.dmg end end
return {states=states,swingsPer10s=bins,hits=n,dmg=r2(dmg),faceErrStart=table.concat(atStart,","),faceErrContact=table.concat(atContact,","),distAtContact=table.concat(dists,","),maxGap=r2(gap),totalTurnDeg=r2(math.deg(turn)),maxTurnDegPerSec=r2(math.deg(maxTurnSec))}'''.replace("CONTACT", sys.argv[2] if len(sys.argv) > 2 else "0.3")))


def radar():
    S('workspace:SetAttribute("QaHeal",true) clearEnemies() task.wait(1.5) for i=1,3 do spawn(nil,nil,false) task.wait(0.3) end return 1')
    count = r'''task.wait(1.2)
local gui=P.PlayerGui.RadarMinimap
local disc,pill=gui.Radar,gui.RadarPill
local dots=0 for _,d in ipairs(disc:GetDescendants()) do if d.Name:match("^Enemy%d+$") and d.Visible then dots+=1 end end
local inRange,all=0,0 for _,m in ipairs(CS:GetTagged("FieldEnemy")) do
	local r=m:FindFirstChild("HumanoidRootPart") local h=m:FindFirstChildOfClass("Humanoid")
	if r and h and h.Health>0 and m:IsDescendantOf(workspace) then all+=1 local d=flat(r.Position-hrp().Position).Magnitude if d<=160 then inRange+=1 end end
end
return {dots=dots,enemiesInRange=inRange,enemiesTotal=all,disc=disc.Visible,pill=pill.Visible}'''
    out("radar", C(count))
    for name in ("Radar", "RadarPill"):
        tool("user_mouse_input", studio_id=SID, datamodel_type="Client",
             actions=[dict(action="mouseButtonClick", mouse_button="left", instance_path="LocalPlayer.PlayerGui.RadarMinimap." + name)])
        out("clicked " + name, C(count))


def console():
    code = r'''local e,n={},{asset=0}
for _,m in ipairs(game:GetService("LogService"):GetLogHistory()) do
	if m.messageType==Enum.MessageType.MessageError or m.messageType==Enum.MessageType.MessageWarning then
		if m.message:find("Asset type does not match") or m.message:find("does not have permission") then n.asset+=1
		else local k=m.message:sub(1,220) e[k]=(e[k] or 0)+1 end
	end
end
return {asset=n.asset,other=e}'''
    for dm in ("Server", "Client"):
        out(dm, tool("execute_luau", studio_id=SID, datamodel_type=dm, code=code))


def stop():
    console()
    tool("start_stop_play", studio_id=SID, is_start=False)
    time.sleep(5)
    out("mode", mode())
    out("edit", tool("execute_luau", studio_id=SID, datamodel_type="Edit", code=r'''local t={} for k,v in pairs(workspace:GetAttributes()) do if k:match("^Debug") or k:match("^Qa") or k:match("^Dev") then t[k]=tostring(v) end end
return {attrs=t,keeper=workspace:FindFirstChild("QaKeeper")~=nil}'''))


if __name__ == "__main__":
    phase = sys.argv[1]
    try:
        if phase not in ("stop", "console"):
            free = free_gb()
            if free < 3:
                out("ABORT freeGB", free)
                stop()
                sys.exit(2)
        if phase == "weapon":
            weapon(sys.argv[2])
        else:
            lockdiag(sys.argv[2]) if phase == "lockdiag" else globals()[phase]()
    finally:
        studio.close()
