"""python -B -X utf8 tools/qa-merge-skills.py <phase> [...]

Studio Play measurements of the enemy skills (red zones, archers, pushes, halberd). Needs QA_STUDIO_ID.
The lord is moved by the client, casts are read from the EnemySkillNet remotes, damage from FieldNet.Hit.
A Play-only RemoteEvent (ReplicatedStorage.QaCmd) lets the client script ask the server to kill / isolate enemies.
Never requires game modules.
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

SERVER_SETUP = base.COMMON + r'''
if not RS:FindFirstChild("QaCmd") then
	local ev=Instance.new("RemoteEvent") ev.Name="QaCmd" ev.Parent=RS
	local born={} _G.QaBorn=born
	local function note(m) table.insert(born,{t=os.clock(),m=m,kind=m:GetAttribute("EnemyKind"),role=m:GetAttribute("EnemyRole") or "melee",owner=m:GetAttribute("TutorialOwner")}) end
	for _,m in ipairs(CS:GetTagged("FieldEnemy")) do note(m) end
	CS:GetInstanceAddedSignal("FieldEnemy"):Connect(note)
	ev.OnServerEvent:Connect(function(_,cmd,m,arg)
		if cmd=="kill" then m:FindFirstChildOfClass("Humanoid").Health=0
		elseif cmd=="hp" then local h=m:FindFirstChildOfClass("Humanoid") h.Health=h.MaxHealth*arg
		elseif cmd=="big" then local h=m:FindFirstChildOfClass("Humanoid") h.MaxHealth=1e6 h.Health=1e6
		elseif cmd=="weapon" then P:SetAttribute("DebugFieldWeapon",arg)
		elseif cmd=="isolate" then
			local at=m:GetPivot().Position
			for _,o in ipairs(CS:GetTagged("FieldEnemy")) do
				local r=o:FindFirstChild("HumanoidRootPart")
				if o~=m and r and (r.Position-at).Magnitude<110 then r.Anchored=true o:PivotTo(r.CFrame+Vector3.new(600,40,0)) o:SetAttribute("QaAway",true) end
			end
		end
	end)
	RunService.Heartbeat:Connect(function() local h=hum() if workspace:GetAttribute("QaHeal") and h and h.Health>0 then h.Health=h.MaxHealth end end)
end
workspace:SetAttribute("QaHeal",true)
local t0=os.clock() while not (hum() and hrp()) and os.clock()-t0<30 do task.wait(0.2) end
task.wait(4)
return {born=#_G.QaBorn,hp=hum().MaxHealth}
'''

LIB = base.COMMON + r'''
local Remotes=RS:WaitForChild("EnemySkillNet")
local Dodge=RS:WaitForChild("DodgeNet"):WaitForChild("Dodge")
local Cmd=RS:FindFirstChild("QaCmd")
local function now() return os.clock() end
local function quiet() for _,n in ipairs({"TutorialUi","DailyUi"}) do local g=P.PlayerGui:FindFirstChild(n) if g then g.Enabled=false end end
	P:SetAttribute("InTutorial",false) P:SetAttribute("DailyOpen",false) P:SetAttribute("FieldInputLocked",false) end
if not _G.K then
	local k={tel={},cancel={},impact={},hits={},knocks={},arrows={},flash={},errs={}}
	_G.K=k
	Remotes.Telegraph.OnClientEvent:Connect(function(p) local c=table.clone(p) c.t=now() table.insert(k.tel,c) end)
	Remotes.Cancel.OnClientEvent:Connect(function(id) k.cancel[id]=now() end)
	Remotes.Impact.OnClientEvent:Connect(function(p) local c=table.clone(p) c.t=now() table.insert(k.impact,c) end)
	RS.FieldNet.Hit.OnClientEvent:Connect(function(t,dmg,point,id,kind,count,kill,source,absorbed,knock)
		table.insert(k.hits,{t=now(),m=t,onLord=t==P.Character,dmg=dmg,src=source,kind=kind,count=count,kill=kill,knock=typeof(knock)=="Vector3" and Vector3.new(knock.X,0,knock.Z).Magnitude or nil})
	end)
	local function watchHl(h) local last=0
		local function mark() local n=now() if n-last>0.005 then table.insert(k.flash,{t=n,m=h.Parent}) end last=n end
		if h.Enabled and h.OutlineTransparency==0 then mark() end
		h:GetPropertyChangedSignal("Enabled"):Connect(function() if h.Enabled then mark() end end)
		h:GetPropertyChangedSignal("OutlineTransparency"):Connect(function() if h.Enabled and h.OutlineTransparency==0 then mark() end end)
	end
	workspace.DescendantAdded:Connect(function(d)
		if d:IsA("Highlight") then watchHl(d) end
		if d.Name=="EnemyHitKnock" and d:IsA("Attachment") and d.Parent and d.Parent.Parent==P.Character then
			local r=d.Parent local e={t=now(),p=r.Position,maxD=0,minY=1e9} table.insert(k.knocks,e)
			local c c=RunService.Heartbeat:Connect(function()
				e.maxD=math.max(e.maxD,flat(r.Position-e.p).Magnitude) e.minY=math.min(e.minY,r.Position.Y-e.p.Y) e.fin=r.Position
				if now()-e.t>0.5 then c:Disconnect() end end)
		end
		if d.Name=="EnemyArrow" and d:IsA("Model") then
			local a={born=now()} table.insert(k.arrows,a)
			local c c=RunService.Heartbeat:Connect(function()
				if not d.Parent then a.gone=now() c:Disconnect() return end
				local s=d.PrimaryPart
				if s and s.Transparency<1 then a.shownUntil=now() local h=hrp() if h then local q=flat(s.Position-h.Position).Magnitude a.minD=math.min(a.minD or 1e9,q)
					if flat(s.Position-h.Position):Dot(flat(s.CFrame.LookVector))>0 then a.pastBy=math.max(a.pastBy or 0,q) end end end
			end)
		end
	end)
end
local K=_G.K
quiet()
local function campCentre(i) for _,m in ipairs(workspace:GetDescendants()) do if m:IsA("Model") and (m.Name=="BanditCamp" or m.Name=="BossCamp") and (i==nil or m:GetAttribute("CampIndex")==i) then return m end end end
local function alive(m) local h=m.Parent and m:FindFirstChildOfClass("Humanoid") return h and h.Health>0 and m:FindFirstChild("HumanoidRootPart") end
local function place(at) local h=hrp() h.CFrame=CFrame.new(Vector3.new(at.X,h.Position.Y,at.Z)) h.AssemblyLinearVelocity=Vector3.zero end
local function face(p) local h=hrp() h.CFrame=CFrame.lookAt(h.Position,Vector3.new(p.X,h.Position.Y,p.Z)) end
local function camBehind(p) local h=hrp().Position local back=flat(h-p) back=back.Magnitude>0.1 and back.Unit or Vector3.zAxis
	workspace.CurrentCamera.CFrame=CFrame.lookAt(h+back*14+Vector3.new(0,10,0),p) end
'''

# One cast of `E` (global _G.E) with the lord at a chosen test point. opts: hold (distance while waiting), at(tel)->pos, dodgeAt(tel)->seconds, move, kill
CAST = LIB + r'''
local function visual(tel)
	local f=workspace.EnemySkillFx:FindFirstChild("Tel_"..tel.id)
	if not f then return nil end
	local v={}
	local c,l=f:FindFirstChild("Circle"),f:FindFirstChild("Lane")
	if c then v.r=r2(c.Size.X/2) v.off=r2(flat(c.Position-tel.origin).Magnitude) v.y=r2(c.Position.Y)
	elseif l then v.w=r2(l.Size.X) v.len=r2(l.Size.Z) v.off=r2(flat(l.Position-(tel.origin+tel.dir*(tel.radius/2))).Magnitude) v.ang=r2(math.deg(math.acos(math.clamp(flat(l.CFrame.LookVector).Unit:Dot(tel.dir),-1,1)))) v.y=r2(l.Position.Y)
	elseif f:FindFirstChild("Edge") then
		local rmin,rmax,amax=1e9,0,0
		for _,p in ipairs(f:GetChildren()) do if p.Name=="Arc" then local d=flat(p.Position-tel.origin) rmin=math.min(rmin,d.Magnitude) rmax=math.max(rmax,d.Magnitude)
			amax=math.max(amax,math.deg(math.acos(math.clamp(d.Unit:Dot(tel.dir),-1,1)))+math.deg(math.atan((p.Size.X/2-0.09)/d.Magnitude))) v.y=r2(p.Position.Y) end end
		v.r=r2(rmax) v.rmin=r2(rmin) v.halfAng=r2(amax)
	elseif f:FindFirstChild("AimLine") then local a=f.AimLine v.len=r2(a.Size.Z) v.off=r2(flat(a.CFrame*Vector3.new(0,0,a.Size.Z/2)-tel.origin).Magnitude) end
	return v
end
local function cast(E,o)
	local idx=#K.tel+1
	local t0=now() local tel
	local r=E.HumanoidRootPart
	while not tel and now()-t0<(o.timeout or 14) do
		if not alive(E) then return {err="enemy gone"} end
		if o.hold then
			local centre=o.centre or hrp().Position
			K.dir=K.dir or Vector3.xAxis
			local want=r.Position+K.dir*o.hold
			if flat(want-centre).Magnitude>26 then local d=flat(centre-r.Position) K.dir=d.Magnitude>0.1 and d.Unit or Vector3.xAxis want=r.Position+K.dir*o.hold end
			if flat(hrp().Position-want).Magnitude>1.2 then place(want) end
			face(r.Position)
		end
		for i=idx,#K.tel do if K.tel[i].enemyModel==E then tel=K.tel[i] break end end
		if not tel then task.wait() end
	end
	if not tel then return {err="no cast",dist=r2(flat(hrp().Position-r.Position).Magnitude)} end
	local right=tel.dir:Cross(Vector3.yAxis)
	local hitFrom,knockFrom,impFrom,arrowFrom=#K.hits+1,#K.knocks+1,#K.impact+1,#K.arrows+1
	local posAt
	if o.at then posAt=o.at(tel,right) place(posAt) end
	local rec={kind=tel.kind,dur=r2(tel.duration),r=r2(tel.radius),w=tel.width,ang=tel.angleDeg,lag=r2(workspace:GetServerTimeNow()-tel.serverTime)}
	rec.castDist=r2(flat(r.Position-tel.origin).Magnitude)
	task.wait(0.15) rec.vis=visual(tel)
	rec.floor=(function() local rp=RaycastParams.new() rp.FilterType=Enum.RaycastFilterType.Exclude rp.FilterDescendantsInstances={P.Character,E,workspace.EnemySkillFx} rp.RespectCanCollide=true
		local h=workspace:Raycast(Vector3.new(tel.origin.X,tel.origin.Y+4,tel.origin.Z),Vector3.new(0,-60,0),rp) return h and r2(h.Position.Y) end)()
	task.delay(math.max(0,tel.duration-(now()-tel.t)-0.03),function() if E.Parent and r.Parent then local d=r.Position-tel.origin rec.atFire={along=r2(flat(d):Dot(tel.dir)),lat=r2(flat(d):Dot(right))}
		local to=flat(hrp().Position-r.Position) if to.Magnitude>0.1 then rec.atFire.aimErr=r2(math.deg(math.acos(math.clamp(flat(r.CFrame.LookVector).Unit:Dot(to.Unit),-1,1)))) end end end)
	if tel.kind=="lane" or tel.kind=="circle" then local at=tel.kind=="lane" and tel.origin+tel.dir*(tel.radius/2) or tel.origin
		local rp=RaycastParams.new() rp.FilterType=Enum.RaycastFilterType.Exclude rp.FilterDescendantsInstances={workspace.EnemySkillFx,E,P.Character} rp.RespectCanCollide=true
		local h=workspace:Raycast(Vector3.new(at.X,at.Y+4,at.Z),Vector3.new(0,-60,0),rp) if h and h.Position.Y>1 then rec.zoneOn=h.Instance:GetFullName().." y="..r2(h.Position.Y) end end
	if o.kill then task.wait(0.2) Cmd:FireServer("kill",E) end
	if o.moveAt then task.delay(math.max(0,o.moveAt-(now()-tel.t)),function() posAt=posAt+right*o.moveBy place(posAt) end) end
	if o.dodgeAt then task.delay(math.max(0,o.dodgeAt(tel)-(now()-tel.t)),function() rec.dodgedAt=r2(now()-tel.t) Dodge:FireServer(flat(hrp().CFrame.LookVector)) end) end
	local f=workspace.EnemySkillFx:FindFirstChild("Tel_"..tel.id)
	local removed
	local endBy=tel.duration+(tel.kind=="lane" and 1.2 or tel.kind=="aimLine" and 1.0 or 0.6)
	while now()-tel.t<endBy do
		if f and not removed and not f.Parent then removed=now()-tel.t end
		if o.shot and not o.shotDone and now()-tel.t>tel.duration*o.shot then o.shotDone=true end
		task.wait()
	end
	rec.zoneGone=removed and r2(removed) or (workspace.EnemySkillFx:FindFirstChild("Tel_"..tel.id) and "STILL" or "?")
	rec.cancel=K.cancel[tel.id] and r2(K.cancel[tel.id]-tel.t) or nil
	local hits={} for i=hitFrom,#K.hits do local h=K.hits[i] if h.onLord then table.insert(hits,{at=r2(h.t-tel.t),dmg=r2(h.dmg),knock=h.knock and r2(h.knock)}) end end
	rec.hits=hits
	local kn={} for i=knockFrom,#K.knocks do local e=K.knocks[i] table.insert(kn,{at=r2(e.t-tel.t),dist=r2(e.maxD),dy=r2(e.minY)}) end
	rec.knocks=kn
	local imp={} for i=impFrom,#K.impact do local p=K.impact[i] table.insert(imp,p.kind.."@"..r2(p.t-tel.t)) end
	rec.impact=table.concat(imp,",")
	local ar={} for i=arrowFrom,#K.arrows do local a=K.arrows[i] table.insert(ar,{shown=a.shownUntil and r2(a.shownUntil-a.born),life=a.gone and r2(a.gone-a.born) or "STILL",minD=a.minD and r2(a.minD),pastBy=a.pastBy and r2(a.pastBy)}) end
	if #ar>0 then rec.arrows=ar end
	local left=flat(hrp().Position-tel.origin)
	rec.rel={along=r2(left:Dot(tel.dir)),lat=r2(left:Dot(right))}
	return rec,tel
end
local function pick(kind,role,campIndex)
	local camp=campCentre(campIndex) local c=camp:GetPivot().Position
	hrp().CFrame=CFrame.new(c+Vector3.new(18,6,0)) task.wait(1)
	local t0=now() while now()-t0<15 do
		for _,m in ipairs(CS:GetTagged("FieldEnemy")) do
			if m:GetAttribute("EnemyKind")==kind and (m:GetAttribute("EnemyRole") or "melee")==role and alive(m) and flat(m:GetPivot().Position-c).Magnitude<70 then return m,c end
		end
		task.wait(0.5)
	end
	return nil,c
end
local function rot(v,deg) return CFrame.fromAxisAngle(Vector3.yAxis,math.rad(deg)):VectorToWorldSpace(v) end
'''


def S(code, pre=base.SERVER):
    return tool("execute_luau", studio_id=SID, datamodel_type="Server", code=pre + code)


def C(code, pre=LIB):
    return tool("execute_luau", studio_id=SID, datamodel_type="Client", code=pre + code)


def mem(tag):
    out(tag + " freeGB", base.free_gb())


def start():
    free = base.free_gb()
    out("freeGB before", free)
    if free < 5 or base.mode() != "Edit":
        sys.exit("cannot start")
    tool("start_stop_play", studio_id=SID, is_start=True)
    time.sleep(20)


def stop():
    mem("before stop")
    tool("start_stop_play", studio_id=SID, is_start=False)
    time.sleep(8)
    mem("after stop")


def console():
    text = tool("get_console_output", studio_id=SID)
    if not isinstance(text, str):
        text = json.dumps(text, ensure_ascii=False)
    lines = text.splitlines()
    bad = [l for l in lines if any(w in l for w in ("rror", "arn", "Stack ", "Script '", "exception", "attempt to", "Infinite yield"))]
    seen = {}
    for l in bad:
        seen[l[:260]] = seen.get(l[:260], 0) + 1
    out("console lines", len(lines))
    for l, n in list(seen.items())[:30]:
        print(n, "x", l)


if __name__ == "__main__":
    phase = sys.argv[1]
    if phase == "start":
        start()
        out("server", tool("execute_luau", studio_id=SID, datamodel_type="Server", code=SERVER_SETUP))
    elif phase == "stop":
        stop()
    elif phase == "console":
        console()
    elif phase == "lua":
        print(json.dumps(C(Path(sys.argv[3]).read_text(encoding="utf8"), CAST) if sys.argv[2] == "C" else S(Path(sys.argv[3]).read_text(encoding="utf8")), ensure_ascii=False, separators=(",", ":")))
