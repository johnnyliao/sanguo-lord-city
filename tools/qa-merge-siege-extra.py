# Extra phases for tools/qa-merge-siege.py (exec'd inside its globals): blow lock parry gate die leave.
import time, json

ALERTS = r'''if not _G.QA_AL then _G.QA_AL={} game:GetService("ReplicatedStorage").CityNet.StealAlert.OnClientEvent:Connect(function(_,t) table.insert(_G.QA_AL,tostring(t)) end) end
'''


def buff():
    S('local h=hum() h.MaxHealth=5000 h.Health=5000 return 1')


def camfix():
    C('task.delay(0.3,function() workspace.CurrentCamera.CameraType=Enum.CameraType.Custom end) return 1')
    time.sleep(0.8)


def start(n):
    camfix()
    ok = challenge(n)
    if not ok:
        time.sleep(62)
        camfix()
        ok = challenge(n)
    buff()
    return ok


def freeplot(i=0):
    ps = plots()
    return ps[i % len(ps)]


def blow(arg="0,-1,1"):
    idx, sx, sz = map(int, arg.split(","))
    n = freeplot(idx)
    if not start(n):
        return say("blow", "no siege")
    say("blow", C(f'''local f=plot({n}).Floor local hx,hz=f.Size.X/2,f.Size.Z/2 local top=f.Position.Y+f.Size.Y/2
local corner=f.CFrame*Vector3.new({sx}*(hx-2),0,{sz}*(hz-2))
local root,h=hrp(),hum()
local function put() root.CFrame=CFrame.lookAt(Vector3.new(corner.X,top+3,corner.Z),Vector3.new(f.Position.X,top+3,f.Position.Z)) end
put() task.wait(0.3)
local atk=remote("Attack")
local knocks,drops,pushes,acts=0,0,{{}},{{}}
local maxOver,minY=-99,99
local last=h.Health
local c1=h.HealthChanged:Connect(function(v) if v<last then drops+=1 end last=v end)
local function nearest() local b,bd for _,m in ipairs(garr()) do if CS:HasTag(m,"FieldEnemy") and m:FindFirstChild("HumanoidRootPart") then local d=(m.HumanoidRootPart.Position-root.Position).Magnitude if not bd or d<bd then b,bd=m,d end end end return b,bd end
local pending=nil
local c2=root.ChildAdded:Connect(function(x) if x.Name~="EnemyHitKnock" then return end knocks+=1 local p0=root.Position local k=knocks
 local lv=x:FindFirstChildWhichIsA("LinearVelocity") or x:WaitForChild("LinearVelocity",0.05)
 local sp=lv and lv.VectorVelocity.Magnitude
 task.delay(0.22,function() local p1=root.Position pushes[#pushes+1]={{d=math.floor(flat(p1-p0).Magnitude*100)/100,v=sp and math.floor(sp*10)/10}} end)
 pending=k end)
local tl={{}} local lastT=-9 local prevKind if not _G.QA_AL then _G.QA_AL={{}} game:GetService("ReplicatedStorage").CityNet.StealAlert.OnClientEvent:Connect(function(_,t) table.insert(_G.QA_AL,tostring(t)) end) end table.clear(_G.QA_AL)
local c3=game:GetService("RunService").Heartbeat:Connect(function() local l=f.CFrame:PointToObjectSpace(root.Position) local kk=tostring(P:GetAttribute("SiegeKind")) if os.clock()-lastT>2 or kk~=prevKind then lastT=os.clock() prevKind=kk tl[#tl+1]=string.format("%.1f %d,%d %s g%d %s",os.clock()%1000,l.X,l.Z,kk,#garr(),tostring(plot({n}):GetAttribute("GateKind"))) end maxOver=math.max(maxOver,math.abs(l.X)-hx,math.abs(l.Z)-hz) minY=math.min(minY,root.Position.Y-top) end)
local t0=os.clock() local done={{}}
while os.clock()-t0<30 and (knocks<12) and h.Health>0 do
 task.wait()
 if pending and (pending==3 or pending==6 or pending==9) and not done[pending] then done[pending]=true
  task.wait(0.16)
  local g=nearest() local r={{after=pending,ps=h.PlatformStand,anch=root.Anchored,ws=h.WalkSpeed}}
  local p0=root.Position local to=flat(f.Position-p0).Unit h:MoveTo(p0+to*5) task.wait(0.3) r.moved=math.floor(flat(root.Position-p0).Magnitude*10)/10 h:MoveTo(root.Position)
  g=nearest() if g then local gh=g:FindFirstChildOfClass("Humanoid") local dir=flat(g.HumanoidRootPart.Position-root.Position) local a=gh and gh.Health or 0
   r.gdist=math.floor(dir.Magnitude*10)/10 root.CFrame=CFrame.lookAt(root.Position,root.Position+dir.Unit) atk:FireServer(dir.Unit) task.wait(0.6) r.garrDmg=a-(gh and gh.Health or 0) end
  acts[#acts+1]=r put()
 end
 if knocks==0 and os.clock()-t0>12 then break end
end
task.wait(0.4) c1:Disconnect() c2:Disconnect() c3:Disconnect()
return J({{plot={n},knocks=knocks,drops=drops,pushes=pushes,acts=acts,maxOverEdge=math.floor(maxOver*100)/100,minRootAboveFloor=math.floor(minY*100)/100,corner={{ {sx},{sz} }},secs=math.floor(os.clock()-t0),tl=tl,al=_G.QA_AL,half={{hx,hz}},garr=#garr(),kind=P:GetAttribute("SiegeKind")}})'''))
    leavecity(n)


def leavecity(n):
    """abandon the current siege"""
    C(f'local f=plot({n}).Floor hrp().CFrame=f.CFrame+f.CFrame.RightVector*(f.Size.X/2+25)+Vector3.new(0,4,0) return 1')
    say("abandoned", S('local t=os.clock() while #garr()>0 and os.clock()-t<15 do task.wait(0.5) end return J({garr=#garr()})'))


def lock(idx="1"):
    n = freeplot(int(idx))
    if not start(n):
        return say("lock", "no siege")
    ring = 'local function ring() local g=P.PlayerGui:FindFirstChild("LockRing") local a=g and g.Adornee local m=a and (a:IsA("Model") and a or a:FindFirstAncestorWhichIsA("Model")) return m and m.Name or "none", g and g.Enabled end\n'
    C('local g=garr()[1] local d=flat(g.HumanoidRootPart.Position-hrp().Position).Unit hrp().CFrame=CFrame.lookAt(g.HumanoidRootPart.Position-d*6,g.HumanoidRootPart.Position) return 1')
    say("apart", S('local l=garr()[1].HumanoidRootPart.Position local m=garr()[2] local f=plot(tonumber(m.Name:match("_(%d+)_"))).Floor local dir=flat(f.Position-hrp().Position).Unit local at=hrp().Position+dir*22 m.HumanoidRootPart.Anchored=true m:PivotTo(CFrame.new(at.X,m:GetPivot().Position.Y,at.Z)) task.wait(0.3) return J({far=m.Name,d=(m.HumanoidRootPart.Position-l).Magnitude})'))
    d.keys([d.press("R"), d.wait(500)])
    say("lockOn", C(ring + 'local a,e=ring() return J({ring=a,enabled=e,garr=#garr()})'))
    say("lockKill", C(ring + r'''local atk=remote("Attack") local t0=os.clock() local seq={} local prev
local function down(m) return CS:HasTag(m,"GarrisonDown") or not CS:HasTag(m,"FieldEnemy") end
while os.clock()-t0<30 do
 local name=ring() local st={} for _,m in ipairs(garr()) do st[#st+1]=m.Name:sub(-3)..(down(m) and ":down" or ":up") end
 local key=name.." "..table.concat(st,",")
 if key~=prev then prev=key seq[#seq+1]=string.format("%.1f %s",os.clock()-t0,key) end
 local tgt=name~="none" and workspace:FindFirstChild(name)
 local alive=0 for _,m in ipairs(garr()) do if not down(m) then alive+=1 tgt=tgt and not down(tgt) and tgt or m end end
 if alive==0 then break end
 local other for _,m in ipairs(garr()) do if m~=tgt and not down(m) then other=m end end
 local tp=tgt.HumanoidRootPart.Position local side=flat(hrp().Position-tp)
 if other then local l=flat(other.HumanoidRootPart.Position-tp) if l.Magnitude>0.3 then local perp=Vector3.new(-l.Z,0,l.X).Unit side=(perp-l.Unit*0.6).Unit end end
 hrp().CFrame=CFrame.lookAt(tp+side.Unit*5,tp)
 local to=flat(tp-hrp().Position)
 atk:FireServer(to.Unit) task.wait(0.45)
end
task.wait(0.6) local name,e=ring() seq[#seq+1]="end "..name.." "..tostring(e).." cam="..workspace.CurrentCamera.CameraType.Name
return J(seq)'''))
    say("camNextCall", C('return J({cam=workspace.CurrentCamera.CameraType.Name})'))
    camfix()
    leavecity(n)


def parry(idx="2"):
    n = freeplot(int(idx))
    if not start(n):
        return say("parry", "no siege")
    d.keys([d.press("Q"), d.wait(100)])
    say("realQ", C('return J({inv=P.Character:GetAttribute("DodgeInvulnUntil")~=nil,dash=hrp():FindFirstChild("DodgeDash")~=nil})'))
    buff()
    time.sleep(2.2)
    say("parry", C(r'''local ev=remote("BuddySwing") local dodge=game:GetService("ReplicatedStorage").DodgeNet.Dodge
local h=hum() local swings,drops={},{} local last=h.Health local lastD=-9 local t0=os.clock() local turn=0
local c1=h.HealthChanged:Connect(function(v) if v<last then drops[#drops+1]={t=os.clock()-t0,d=last-v} end last=v end)
local c2=ev.OnClientEvent:Connect(function(m) if not m or m.Name:sub(1,9)~="Garrison_" then return end
 local s={t=os.clock()-t0,m=m.Name} swings[#swings+1]=s turn+=1
 local r=m:FindFirstChild("HumanoidRootPart") s.dist=math.floor(flat(r.Position-hrp().Position).Magnitude*10)/10
 if turn%2==1 and os.clock()-lastD>2.1 then s.dodge=true lastD=os.clock() task.delay(0.22,function() dodge:FireServer(flat(hrp().CFrame.LookVector).Unit) end) end end)
while os.clock()-t0<40 and #swings<20 and h.Health>0 do
 local b,bd for _,m in ipairs(garr()) do local d=(m.HumanoidRootPart.Position-hrp().Position).Magnitude if not bd or d<bd then b,bd=m,d end end
 if b and bd>8 then local to=flat(b.HumanoidRootPart.Position-hrp().Position) hrp().CFrame=CFrame.lookAt(b.HumanoidRootPart.Position-to.Unit*5,b.HumanoidRootPart.Position) end
 task.wait(0.1) end
task.wait(1) c1:Disconnect() c2:Disconnect()
local used={} local res={dodged=0,dodgedHit=0,plain=0,plainHit=0} local rows={}
for _,s in ipairs(swings) do local hit for i,dr in ipairs(drops) do local off=dr.t-s.t if not used[i] and off>0.3 and off<0.62 then used[i]=true hit=math.floor(off*100)/100 break end end
 if s.dodge then res.dodged+=1 if hit then res.dodgedHit+=1 end else res.plain+=1 if hit then res.plainHit+=1 end end
 rows[#rows+1]=(s.dodge and "D " or "- ")..s.m:sub(-3).." d"..s.dist.." "..tostring(hit) end
res.rows=table.concat(rows,";") res.drops=#drops
return J(res)'''))
    leavecity(n)


def gate(arg=""):
    q = S(r'''local t0=os.clock() local o
repeat o={} for _,p in ipairs(workspace.World:GetChildren()) do if p.Name:match("^Plot%d%d$") and tostring(p:GetAttribute("OwnerName")):find("強") and p:GetAttribute("GateKind")=="locked" then o[#o+1]={n=tonumber(p.Name:sub(5)),left=(p:GetAttribute("GateUntil") or 0)-workspace:GetServerTimeNow()} end end
 table.sort(o,function(a,b) return a.left>b.left end) if #o==0 then task.wait(2) end until #o>0 or os.clock()-t0>100
return J(o)''')
    if not q:
        return say("gate", "no locked strong city in 100 s")
    n = q[0]["n"]
    say("gatePlot", q[0])
    say("gateParts", S(f'''local f=plot({n}).Floor P:RequestStreamAroundAsync(f.Position,8) ch():PivotTo(f.CFrame*CFrame.new(0,4,-f.Size.Z/2-12)) task.wait(1.5)
local o={{}} for _,x in ipairs(plot({n}):GetDescendants()) do if x:IsA("BasePart") and x.CanCollide and x.CollisionGroup:find("Gate") then local l=f.CFrame:PointToObjectSpace(x.Position) if l.Z<-f.Size.Z/2+4 and math.abs(l.X)<12 then o[#o+1]=x.Name.." size="..tostring(x.Size).." z="..string.format("%.1f",l.Z+f.Size.Z/2) end end end
return J({{parts=o,kind=plot({n}):GetAttribute("GateKind")}})'''))
    # x offset, outward distance, yaw from straight-in (deg)
    for x, dist, yaw in ((0, 6, 0), (0, 1.2, 0), (3, 5, 30), (-3, 5, -30), (2, 1.2, 55), (-2, 1.2, -55), (7, 3, 20), (0, 0.8, 0)):
        C(f'''local f=plot({n}).Floor local top=f.Position.Y+f.Size.Y/2 local hz=f.Size.Z/2
local at=f.CFrame*Vector3.new({x},0,-hz-{dist}) local dir=(f.CFrame*CFrame.Angles(0,math.rad({yaw}),0)):VectorToWorldSpace(Vector3.zAxis)
hum():MoveTo(hrp().Position) hrp().AssemblyLinearVelocity=Vector3.zero hrp().CFrame=CFrame.lookAt(Vector3.new(at.X,top+3,at.Z),Vector3.new(at.X,top+3,at.Z)+dir)
if _G.QA_G then _G.QA_G.c:Disconnect() end local q={{max=-99,dash=false,s=hrp().Position}} _G.QA_G=q
task.wait(0.4) q.start=(f.CFrame:PointToObjectSpace(hrp().Position).Z+hz) q.s=hrp().Position
q.c=game:GetService("RunService").Heartbeat:Connect(function() local r=hrp() if not r then return end q.max=math.max(q.max,f.CFrame:PointToObjectSpace(r.Position).Z+hz) if r:FindFirstChild("DodgeDash") then q.dash=true end end)
return 1''')
        d.keys([d.press("Q"), d.wait(900)])
        say(f"gate x={x} dist={dist} yaw={yaw}", C('local q=_G.QA_G q.c:Disconnect() return J({start=math.floor(q.start*100)/100,deepest=math.floor(q.max*100)/100,dash=q.dash,moved=math.floor((hrp().Position-q.s).Magnitude*10)/10,kind=plot(' + str(n) + '):GetAttribute("GateKind")})'))
        time.sleep(1.5)


def die(idx="3"):
    n = freeplot(int(idx))
    say("standsBefore", S(f'P:RequestStreamAroundAsync(plot({n}).Floor.Position,8) return J({{stands=#stands({n})}})'))
    if not start(n):
        return say("die", "no siege")
    before = S(f'return J({{stands=#stands({n}),garr=#garr(),kind=P:GetAttribute("SiegeKind")}})')
    say("beforeDeath", before)
    C(ALERTS + r'''table.clear(_G.QA_AL) _G.QA_DS=0 local g=P.PlayerGui.DeathScreen _G.QA_DSc=g:GetPropertyChangedSignal("Enabled"):Connect(function() if g.Enabled then _G.QA_DS+=1 end end) return 1''')
    S('hum().Health=1 return 1')
    say("death", C(r'''local old=P.Character local t0=os.clock() while hum() and hum().Health>0 and os.clock()-t0<15 do task.wait(0.05) end
local died=os.clock()-t0 task.wait(1) local kind,garrN=P:GetAttribute("SiegeKind"),#garr()
t0=os.clock() while (P.Character==old or not hum() or hum().Health<=0 or not hrp()) and os.clock()-t0<20 do task.wait(0.1) end task.wait(3)
local sp=workspace:FindFirstChildOfClass("SpawnLocation")
return J({waited=math.floor(died*10)/10,kindAt1s=kind,garrAt1s=garrN,opens=_G.QA_DS,openNow=P.PlayerGui.DeathScreen.Enabled,pos=tostring(hrp().Position),spawn=sp and tostring(sp.Position),kind=P:GetAttribute("SiegeKind"),alerts=_G.QA_AL,maxHp=hum().MaxHealth})'''))
    say("displays", S(f'P:RequestStreamAroundAsync(plot({n}).Floor.Position,8) local f=plot({n}).Floor ch():PivotTo(f.CFrame+Vector3.new(0,4,0)) task.wait(1.5) return J({{stands=#stands({n}),garr=#garr()}})'))
    C('table.clear(_G.QA_AL) return 1')
    camfix()
    say("retryNow", challenge(n))
    say("retryAlerts", C('task.wait(0.5) return J({alerts=_G.QA_AL,opens=_G.QA_DS})'))
    time.sleep(50)
    ok = start(n)
    say("retryAfter60", ok)
    if ok:
        leavecity(n)


def leave(idx="4"):
    n = freeplot(int(idx))
    C(ALERTS + 'return 1')
    if not start(n):
        return say("leave", "no siege")
    C('table.clear(_G.QA_AL) return 1')
    say("leave", C(f'''local f=plot({n}).Floor local home=hrp().CFrame local out=f.CFrame+f.CFrame.RightVector*(f.Size.X/2+25)+Vector3.new(0,4,0)
hrp().CFrame=out task.wait(6) local k6=P:GetAttribute("SiegeKind") local u=P:GetAttribute("SiegeLeft")
hrp().CFrame=home task.wait(2) local back=P:GetAttribute("SiegeKind") local g=#garr()
table.clear(_G.QA_AL) hrp().CFrame=out local t0=os.clock() while P:GetAttribute("SiegeKind") and os.clock()-t0<20 do task.wait(0.1) end local secs=os.clock()-t0 task.wait(1)
return J({{after6sOut=k6,left=u,afterReturn=back,garrAfterReturn=g,endedAfter=math.floor(secs*10)/10,kind=P:GetAttribute("SiegeKind"),garr=#garr(),alerts=_G.QA_AL,hp=hum().Health}})'''))


def errs():
    code = r'''local o,seen={},{} for _,e in ipairs(game:GetService("LogService"):GetLogHistory()) do local t=e.messageType
if t==Enum.MessageType.MessageError or t==Enum.MessageType.MessageWarning then local k=e.message:sub(1,220) if not seen[k] then seen[k]=1 o[#o+1]=(t==Enum.MessageType.MessageError and "E " or "W ")..k else seen[k]+=1 end end end
local r={} for i,s in ipairs(o) do if i<=25 then r[#r+1]=s.." x"..seen[s:sub(3)] end end return J({n=#o,list=r})'''
    say("log_server", S(code))
    say("log_client", C(code))


def walls(n="12"):
    say("walls", S(f'''local f=plot({n}).Floor P:RequestStreamAroundAsync(f.Position,8) local top=f.Position.Y+f.Size.Y/2 local out={{}}
local params=RaycastParams.new() params.FilterType=Enum.RaycastFilterType.Exclude params.FilterDescendantsInstances={{ch()}} params.RespectCanCollide=true
for _,c in ipairs({{ {{-1,1}},{{1,1}},{{-1,-1}},{{1,-1}} }}) do local a=f.CFrame*Vector3.new(c[1]*(f.Size.X/2-4),0,c[2]*(f.Size.Z/2-4)) a=Vector3.new(a.X,top+2.5,a.Z)
 for _,axis in ipairs({{"x","z"}}) do local dir=(axis=="x" and f.CFrame.RightVector*c[1] or -f.CFrame.LookVector*c[2])*8 local h=workspace:Raycast(a,dir,params)
 out[#out+1]=c[1]..","..c[2]..axis.." "..(h and (h.Instance.Name.." @"..string.format("%.1f",h.Distance).." grp="..h.Instance.CollisionGroup) or "none") end end
return J({{gate=plot({n}):GetAttribute("GateKind"),size=tostring(f.Size),hits=out}})'''))


def retry(idx="1"):
    n = freeplot(int(idx))
    if not start(n):
        return say("retry", "no siege")
    S('hum().Health=0 return 1')
    time.sleep(9)
    camfix()
    C(ALERTS + 'table.clear(_G.QA_AL) _G.QA_T={} _G.QA_S={} local S=game:GetService("ProximityPromptService") S.PromptTriggered:Connect(function(p) table.insert(_G.QA_T,p.ActionText) end) S.PromptShown:Connect(function(p) table.insert(_G.QA_S,p.ActionText) end) return 1')
    for k in range(3):
        say("try", challenge(n))
        say("tryState", C('return J({alerts=_G.QA_AL,trig=_G.QA_T,shown=_G.QA_S,cam=workspace.CurrentCamera.CameraType.Name,dead=P.PlayerGui.DeathScreen.Enabled})'))
        say("tryS", S(f'local m=stands({n})[1] return J({{gate=plot({n}):GetAttribute("GateKind"),d=m and (m.HumanoidRootPart.Position-hrp().Position).Magnitude,kind=P:GetAttribute("SiegeKind"),garr=#garr()}})'))
        if S('return J({g=#garr()})')["g"]:
            leavecity(n)
            break
        camfix()


class RunAdapter:
    def __init__(self, qt):
        self.qt = qt

    def lua(self, dm, code, kit=False):
        body = (self.qt.LIB + "\n" + self.qt.KIT + "\n" if kit else "") + code
        return d.tool("execute_luau", studio_id=d.SID, datamodel_type=dm, code=body)

    def press_e(self, hold_ms=2000):
        d.keys([d.wait(500), d.down("E"), d.wait(hold_ms), d.up("E")])


def qtm_load():
    import types
    if "PIL" not in sys.modules:
        stub = types.ModuleType("PIL")
        for n in ("Image", "ImageDraw", "ImageFont", "ImageGrab", "ImageChops", "ImageFilter", "ImageEnhance", "ImageStat"):
            setattr(stub, n, types.ModuleType(n))
        sys.modules["PIL"] = stub
    m = load("qa-tower-more")
    m.run = RunAdapter(m.qt)
    return m


def build():
    m = qtm_load()
    r = m.run
    camfix()
    say("debugOn", r.lua("Server", m.qt.SERVER_DEBUG_ON))
    r.lua("Server", m.qt.BUFF)
    say("home", r.lua("Server", m.qt.HOME))
    say("setup", r.lua("Client", m.qt.SETUP, kit=True))
    say("buildA", r.lua("Client", m.qt.BUILD_A, kit=True))
    r.press_e()
    say("buildC", r.lua("Client", m.qt.BUILD_C, kit=True))


def arrows():
    m = qtm_load()
    r = m.run
    camfix()
    picked = m.challenge()
    say("pick", picked)
    say("siegeOwn", r.lua("Client", m.qt.SIEGE, kit=True))
    for x, z in ((4, 0), (-4, 0), (0, 4)):
        a = r.lua("Client", m.qt.AIM.replace("@X@", str(x)).replace("@Z@", str(z)), kit=True)
        say("aim", a)
        if not a.get("enabled"):
            continue
        r.press_e(2000)
        c = r.lua("Client", m.qt.SHOOT_C, kit=True)
        say("took", c)
        if c["carried"]:
            break
    say("arrows", r.lua("Client", r'''closeUi() resetQa()
local f=myPlot().Floor local top=f.Position.Y+f.Size.Y/2 local rows={} local knocks=0 local cur
local rc=hrp().ChildAdded:Connect(function(x) if x.Name~="StealKnock" then return end knocks+=1 local p0=hrp().Position
 local lv=x:FindFirstChildWhichIsA("LinearVelocity") or x:WaitForChild("LinearVelocity",0.05) local v=lv and lv.VectorVelocity or Vector3.zero
 local toC=flatten(f.Position-p0).Unit local look=f.CFrame.LookVector
 task.delay(0.35,function() local mv=flatten(hrp().Position-p0) rows[#rows+1]={v=math.floor(v.Magnitude*10)/10,d=math.floor(mv.Magnitude*100)/100,
  toCentre=math.floor((v.Magnitude>0 and flatten(v).Unit:Dot(toC) or 0)*100)/100,inward=math.floor((v.Magnitude>0 and flatten(v).Unit:Dot(-look) or 0)*100)/100,
  lz=math.floor(f.CFrame:PointToObjectSpace(p0).Z*10)/10,lx=math.floor(f.CFrame:PointToObjectSpace(p0).X*10)/10} end) end)
for _,p in ipairs({{0,-30},{12,-20},{-12,-20},{0,0},{20,10},{-20,25}}) do
 if #carried()==0 then break end
 local w=f.CFrame*Vector3.new(p[1],0,p[2]) hrp().CFrame=CFrame.new(w.X,top+3,w.Z) task.wait(4.3)
end
task.wait(0.6) rc:Disconnect()
local h=_G.QA_TOWER.hits
return {shots=#_G.QA_TOWER.shots,stealHits=#h,knockInstances=knocks,rows=rows,carried=#carried()}''', kit=True))


def dps(arms="sword_1,spear_1,fan_1"):
    m = qtm_load()
    out = {}
    path = Path(ROOT).parent / "scratch-shots" / "merge-1225"
    path.mkdir(parents=True, exist_ok=True)
    for arm in arms.split(","):
        camfix()
        row = dict(tower=m.repair_tower(), equip=m.equip(arm))
        row["tower"].pop("presses", None)
        if row["equip"].get("arm") == arm:
            time.sleep(65)
            row["pick"], row["result"] = m.fight()
        out[arm] = row
        res = row.get("result") or {}
        say("dps " + arm, dict(tower=row["tower"], arm=row["equip"].get("arm"), hits=res.get("hits"), secs=res.get("secs"), start=res.get("start"), left=res.get("left"), err=res.get("err"), alerts=res.get("alerts")))
        (path / "qa-tower-dps.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
