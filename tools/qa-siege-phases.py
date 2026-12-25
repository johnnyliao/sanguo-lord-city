#== prompt
play()
buff()
marker()
approach(10)
snap("siege-prompt")
#== fight
buff()
challenge(10)
time.sleep(1.5)
C('''local r=hrp() local mid,c=Vector3.zero,0 for _,m in ipairs(garr()) do mid+=m.HumanoidRootPart.Position c+=1 end mid=(mid/c+r.Position)/2
frame(mid,r.CFrame.RightVector,{0,180,35,145,-35,215,90,270},17,8) return 1''')
time.sleep(0.5)
snap("siege-fight")
say("c1", S('''local s={} for _,m in ipairs(stands(10)) do local p=promptOf(m) table.insert(s,p and tostring(p.Enabled) or "noprompt") end
return J({stands=#stands(10),promptEnabled=s,garr=#garr(),left=P:GetAttribute("SiegeLeft")})'''))
say("c1_swing", C('''local ev=remote("BuddySwing") local t={} local c=ev.OnClientEvent:Connect(function(m) if m and m.Name:sub(1,9)=="Garrison_" then t[m.Name]=t[m.Name] or {} table.insert(t[m.Name],os.clock()) end end)
task.wait(5) c:Disconnect() local o={} for k,v in pairs(t) do local d={} for i=2,#v do table.insert(d,math.floor((v[i]-v[i-1])*100)/100) end o[k]=d end return J(o)'''))
say("c2", C('''local ev=remote("BuddySwing") local got local c=ev.OnClientEvent:Connect(function(m) if m and m.Name:sub(1,9)=="Garrison_" then got=m end end)
local t0=os.clock() while not got and os.clock()-t0<5 do task.wait() end c:Disconnect() if not got then return "no swing" end
local r=hrp() local back=r.CFrame local away=flat(r.Position-got.HumanoidRootPart.Position).Unit
r.CFrame=back+away*12 local drops={} local last=hum().Health local h=hum().HealthChanged:Connect(function(v) if v<last-1 then table.insert(drops,last-v) end last=v end)
task.wait(0.9) h:Disconnect() local d=(r.Position-got.HumanoidRootPart.Position).Magnitude r.CFrame=back return J({swinger=got.Name,drops=drops,dist=d})'''))
#== swing
buff()
C('''local m=garr()[1] m:SetAttribute("BuddyFreeze",0.42) local ev=remote("BuddySwing") local got
local c=ev.OnClientEvent:Connect(function(x) if x==m then got=true end end) local t0=os.clock() while not got and os.clock()-t0<6 do task.wait() end c:Disconnect() task.wait(0.7)
local r=m.HumanoidRootPart frame(r.Position+Vector3.new(0,0.3,0),r.CFrame.LookVector,{45,-45,65,-65,30,-30},9,2.5) return tostring(got)''')
snap("siege-swing")
C('for _,m in ipairs(garr()) do m:SetAttribute("BuddyFreeze",nil) end return 1')
state(10)
#== down
buff()
kill()
say("c3", S('''task.wait(2) local o={} for _,m in ipairs(garr()) do local t=m:FindFirstChild("UpperTorso") local low=math.huge
for _,p in ipairs(m:GetDescendants()) do if p:IsA("BasePart") and p.Transparency<0.9 and not p:FindFirstAncestor("Weapon") then local c,s=p.CFrame,p.Size
local e=(math.abs(c.RightVector.Y)*s.X+math.abs(c.UpVector.Y)*s.Y+math.abs(c.LookVector.Y)*s.Z)/2 low=math.min(low,p.Position.Y-e) end end
local f=plot(10):FindFirstChild("Floor") table.insert(o,{n=m.Name,hp=m:FindFirstChildOfClass("Humanoid").Health,down=CS:HasTag(m,"GarrisonDown"),plate=m:FindFirstChild("EnemyPlate",true)~=nil,
tilt=math.floor(math.deg(math.acos(math.clamp(t.CFrame.UpVector.Y,-1,1)))),lowAboveFloor=math.floor((low-(f.Position.Y+f.Size.Y/2))*100)/100,
prompt=promptOf(m) and (promptOf(m).ActionText..tostring(promptOf(m).Enabled))}) end return J(o)'''))
state(10, "c4")
C('''local m=garr()[1] local t=m.UpperTorso local axis=flat(t.CFrame.UpVector) if axis.Magnitude<0.1 then axis=Vector3.xAxis end
local side=Vector3.new(-axis.Z,0,axis.X) frame(t.Position,side,{0,180,30,150,-30,210},9,5) return 1''')
snap("siege-down")
S('local m=garr()[1] local t=m.UpperTorso local side=flat(t.CFrame.RightVector).Unit local pos=t.Position+Vector3.new(5,2.5,3) ch():PivotTo(CFrame.lookAt(pos,Vector3.new(t.Position.X,pos.Y,t.Position.Z))) return 1')
C('''task.wait(0.5) local m=garr()[1] local r=m.HumanoidRootPart local mid=(r.Position+hrp().Position)/2 local d=flat(r.Position-hrp().Position)
frame(mid,Vector3.new(-d.Z,0,d.X),{0,180,30,150,-30,210},15,7) task.wait(0.6) return 1''')
snap("siege-clear")
#== carry
pressNear('garr()[1]')
say("picked", S('return J({carried=#carried(),kind=P:GetAttribute("SiegeKind")})'))
tm=threading.Timer(4.5, snap, ["siege-carry"]); tm.start()
say("c5", C('''local f=plot(10).Floor local start=hrp().Position local mid=Vector3.new(f.Position.X,start.Y,f.Position.Z)
local dir=flat(mid-start) if dir.Magnitude<8 then dir=Vector3.zAxis end dir=dir.Unit
local function g() return carried()[1] end
local conn=RunService.RenderStepped:Connect(function() local m=g() if not m or not m:FindFirstChild("HumanoidRootPart") then return end
local a,b=hrp().Position,m.HumanoidRootPart.Position local c=(a+b)/2 local d=flat(a-b) if d.Magnitude<1 then d=hrp().CFrame.LookVector end d=d.Unit
local cam=workspace.CurrentCamera cam.CameraType=Enum.CameraType.Scriptable cam.CFrame=CFrame.lookAt(c+Vector3.new(-d.Z,0,d.X)*14+Vector3.new(0,6,0),c) end)
local t0=os.clock() local maxd,tilt2,weapon=0,nil,nil local legs={start+dir*16,start,start+dir*16} local i=1
while os.clock()-t0<8 do hum():MoveTo(legs[i]) if flat(hrp().Position-legs[i]).Magnitude<2 then i=i%3+1 end
local m=g() if m then maxd=math.max(maxd,(m.HumanoidRootPart.Position-hrp().Position).Magnitude) weapon=m:FindFirstChild("Weapon",true)~=nil
if not tilt2 and os.clock()-t0>2 then tilt2=math.deg(math.acos(math.clamp(m.UpperTorso.CFrame.UpVector.Y,-1,1))) end end task.wait(0.1) end
conn:Disconnect() return J({maxDist=maxd,tilt2=tilt2,weapon=weapon,carried=#carried(),kind=P:GetAttribute("SiegeKind"),gate=plot(10):GetAttribute("GateKind")})'''))
tm.join()
C('freeCam() return 1')
#== deliver
tool("start_stop_play", is_start=False)
time.sleep(3)
play()
buff()
challenge(10)
kill()
pressNear('garr()[1]')
deliver(10)
say("raid_state", S('return J({garr=#garr(),kind=P:GetAttribute("SiegeKind"),own=plot(1):GetAttribute("GateKind"),stands=#stands(10),gate=plot(10):GetAttribute("GateKind")})'))
C('task.wait(1) remote("LockGate"):FireServer() return 1')
say("after_raid_stop", S('''local t0=os.clock() while #garr()>0 and os.clock()-t0<20 do task.wait(0.2) end local t=os.clock()-t0 task.wait(3) return J({garrGone=#garr()==0,waited=t,stands=#stands(10),gate=plot(10):GetAttribute("GateKind"),own=plot(1):GetAttribute("GateKind")})'''))
#== third
buff()
challenge(11)
say("c2_control", C('local drops={} local last=hum().Health local h=hum().HealthChanged:Connect(function(v) if v<last-1 then table.insert(drops,math.floor(last-v)) end last=v end) task.wait(4) h:Disconnect() return J(drops)'))
kill()
pressNear('stands(11)[1]')
state(11, "c7")
say("c7_uid", S('local t={} for _,m in ipairs(carried()) do table.insert(t,m:GetAttribute("GeneralUid")) end return J({carried=t,pressed=workspace:GetAttribute("QaGen")})'))
deliver(11)
#== lossA
buff()
challenge(12)
say("a", S('local f=plot(1).Floor ch():PivotTo(f.CFrame+Vector3.new(0,4,0)) task.wait(12.5) return J({kind=P:GetAttribute("SiegeKind"),stands=#stands(12),garr=#garr()})'))
challenge(12)
state(12, "a_again")
#== lossB
buff()
challenge(10)
kill()
say("b", S('task.wait(21.5) return J({kind=P:GetAttribute("SiegeKind"),stands=#stands(10),garr=#garr()})'))
#== lossC
buff()
challenge(11)
say("c", S('hum().Health=0 task.wait(2) return J({kind=P:GetAttribute("SiegeKind"),stands=#stands(11),garr=#garr()})'))
time.sleep(8)
#== tier1
buff()
approach(2)
E(1900)
time.sleep(0.5)
state(2, "c9")
S('if #carried()>0 then hum().Health=0 end task.wait(2) return #carried()')
time.sleep(8)
#== gate
say("c10", S('''local f=plot(1).Floor ch():PivotTo(f.CFrame+Vector3.new(0,4,0)) local t0=os.clock() while plot(1):GetAttribute("GateKind")=="locked" and os.clock()-t0<45 do task.wait(0.5) end return tostring(plot(1):GetAttribute("GateKind"))'''))
say("c10_after", C('task.wait(1) remote("LockGate"):FireServer() task.wait(1.5) return tostring(plot(1):GetAttribute("GateKind"))'))
#== errors
for side, fn in (("server", S), ("client", C)):
    say("c11_" + side, fn('''local o,seen={},{} for _,e in ipairs(game:GetService("LogService"):GetLogHistory()) do if (e.messageType==Enum.MessageType.MessageError or e.messageType==Enum.MessageType.MessageWarning) and not e.message:find("ContentId") then
local k=e.message:sub(1,160) if not seen[k] then seen[k]=true table.insert(o,k) end end end return #o.." :: "..table.concat(o," | ",1,math.min(8,#o))'''))
#== iprompt
play()
buff()
marker()
approach(10)
shot("siege-prompt", '(function() for _,m in ipairs(stands(10)) do if m:GetAttribute("GeneralUid")==workspace:GetAttribute("QaGen") then return {m} end end return {} end)()')
#== ifight
buff()
challenge(10)
lure()
C('''local r=hrp() local mid,c=Vector3.zero,0 for _,m in ipairs(garr()) do mid+=m.HumanoidRootPart.Position c+=1 end mid=(mid/c+r.Position)/2
frame(mid,r.CFrame.RightVector,{0,180,35,145,-35,215,90,270},15,7) return 1''')
shot("siege-fight", "garr()")
#== iswing
buff()
C('''local m=garr()[1] m:SetAttribute("BuddyFreeze",0.42) local ev=remote("BuddySwing") local got
local c=ev.OnClientEvent:Connect(function(x) if x==m then got=true end end) local t0=os.clock() while not got and os.clock()-t0<5 do task.wait() end c:Disconnect() task.wait(0.7)
local r=m.HumanoidRootPart frame(r.Position,r.CFrame.LookVector,{30,-30,45,-45,15,-15,65,-65,90,-90},6.4,1.2,{m}) return tostring(got)''')
shot("siege-swing", "{garr()[1]}")
C('for _,m in ipairs(garr()) do m:SetAttribute("BuddyFreeze",nil) end return 1')
#== idown
buff()
kill()
S('local m=garr()[1] local t=m.UpperTorso local side=flat(t.CFrame.RightVector).Unit local pos=t.Position+side*7+Vector3.new(0,2.5,0) ch():PivotTo(CFrame.lookAt(pos,Vector3.new(t.Position.X,pos.Y,t.Position.Z))) return 1')
topdown = '''task.wait(2) local m=garr()[1] local t=m.UpperTorso local axis=flat(t.CFrame.UpVector).Unit local mid=(m.Head.Position+(m.LeftFoot.Position+m.RightFoot.Position)/2)/2 hold(CFrame.lookAt(mid+Vector3.new(0,%s,0)-axis*%s,mid,axis)) return 1'''
C(topdown % (6.5, 1.5))
shot("siege-down", "{garr()[1]}")
C('freeCam() return 1')
S('local m=garr()[1] local mid=(m.Head.Position+m.LeftFoot.Position)/2 local side=flat(m.UpperTorso.CFrame.RightVector).Unit local pos=Vector3.new(mid.X,m.UpperTorso.Position.Y+2.5,mid.Z)+side*5 ch():PivotTo(CFrame.lookAt(pos,Vector3.new(mid.X,pos.Y,mid.Z))) return 1')
C('''task.wait(0.5) local m=garr()[1] local mid=(m.Head.Position+m.LeftFoot.Position)/2 local d=flat(mid-hrp().Position)
frame(mid,d,{35,-35,60,-60,15,-15,90,-90,130,-130},11,7,{m,ch()}) task.wait(0.8) return 1''')
shot("siege-clear", "{garr()[1]}")
#== icarry
pressNear('garr()[1]')
say("picked", S('return J({carried=#carried(),kind=P:GetAttribute("SiegeKind")})'))
say("walk", C('''local f=plot(10).Floor local start=hrp().Position local dir=flat(f.Position-start) if dir.Magnitude<8 then dir=Vector3.zAxis end dir=dir.Unit
freeCam() hum():MoveTo(start+dir*14) task.wait(3.5) local m=carried()[1] local g=m.HumanoidRootPart
local d=flat(hrp().Position-g.Position) if d.Magnitude<1 then d=hrp().CFrame.LookVector end d=d.Unit
frame(g.Position,d,{110,-110,135,-135,90,-90,180,60,-60},6.4,1.2,{m}) task.wait(0.8) return J({carried=#carried(),dist=(g.Position-hrp().Position).Magnitude,weapon=m:FindFirstChild("Weapon",true)~=nil,tilt=math.deg(math.acos(math.clamp(m.UpperTorso.CFrame.UpVector.Y,-1,1)))})'''))
shot("siege-carry", "{carried()[1]}")
C('freeCam() return 1')
#== stop
tool("start_stop_play", is_start=False)
time.sleep(3)
#== v1
play()
buff()
say("pre", S('return J({raidAt=P:GetAttribute("NpcRaidAt"),own=plot(1):GetAttribute("GateKind"),s10=#stands(10),s11=#stands(11),s12=#stands(12)})'))
challenge(10)
kill()
pressNear('garr()[1]')
say("picked", S('return J({carried=#carried(),kind=P:GetAttribute("SiegeKind"),gate=plot(10):GetAttribute("GateKind"),garr=#garr()})'))
say("v1", S('''local f=plot(1).Floor ch():PivotTo(f.CFrame+Vector3.new(0,4,0)) local t0=os.clock() while #carried()>0 and os.clock()-t0<8 do task.wait() end
if #carried()>0 then return "not delivered" end local d=os.clock() workspace:SetAttribute("QaDel",workspace:GetServerTimeNow()) local o={}
local raid="NpcRaid"..P.UserId
while os.clock()-d<7 do local t=math.floor((os.clock()-d)*100)/100
if not o.garrGone and #garr()==0 then o.garrGone=t end
if not o.two and #stands(10)==2 then o.two=t end
if not o.locked and plot(10):GetAttribute("GateKind")=="locked" then o.locked=t end
if not o.raid and workspace:FindFirstChild(raid,true) then o.raid=t end
task.wait(0.05) end
o.raidAt=P:GetAttribute("NpcRaidAt")~=nil o.kind=P:GetAttribute("SiegeKind") or "nil" o.garr=#garr() o.stands=#stands(10) o.gate=plot(10):GetAttribute("GateKind") o.own=plot(1):GetAttribute("GateKind") return J(o)'''))
buff()
challenge(11)
say("v2", S('return J({kind=P:GetAttribute("SiegeKind"),garr=#garr(),raid=workspace:FindFirstChild("NpcRaid"..P.UserId,true)~=nil,since=workspace:GetServerTimeNow()-workspace:GetAttribute("QaDel")})'))
say("v3", S('''local o={} local function el() return workspace:GetServerTimeNow()-workspace:GetAttribute("QaDel") end
while el()<50 do if not o.three and #stands(10)==3 then o.three=el() end hum().Health=hum().MaxHealth task.wait(0.25) end
o.stands=#stands(10) o.at=el() o.kind=P:GetAttribute("SiegeKind") or "nil" o.garr=#garr() o.raid=workspace:FindFirstChild("NpcRaid"..P.UserId,true)~=nil return J(o)'''))
#== v4
buff()
challenge(12)
kill()
pressNear('garr()[1]')
say("v4", S('''task.wait(1) local function st() return {carried=#carried(),kind=P:GetAttribute("SiegeKind") or "nil",stands=#stands(12),garr=#garr(),gate=plot(12):GetAttribute("GateKind")} end
local o={before=st()} hum().Health=0 task.wait(2) o.after=st() return J(o)'''))
time.sleep(8)
#== phone
buff()
say("dev", C('''local sv=game:GetService("StudioDeviceSimulatorService") local R=settings().Rendering local cur=sv:GetDeviceAsync() workspace:SetAttribute("QaPrev",cur)
return J({cur=cur,q=tostring(R.QualityLevel),eq=tostring(R.EditQualityLevel)})'''))
challenge(10)
lure()
buff()
say("setdev", C('''local sv=game:GetService("StudioDeviceSimulatorService") sv:SetDeviceAsync("iphone_14") task.wait(0.3)
local before=sv:GetOrientationAsync() workspace:SetAttribute("QaOrient",before.Name)
if not before.Name:find("Landscape") then sv:SetOrientationAsync(Enum.ScreenOrientation.LandscapeRight) end task.wait(1.5)
return J({before=before.Name,now=sv:GetOrientationAsync().Name,vp=tostring(workspace.CurrentCamera.ViewportSize)})'''))
buff()
hide()
say("ui", C('''task.wait(0.5) local m=garr()[1] if not m then return "no garrison" end local r=hrp() local dir=flat(m.HumanoidRootPart.Position-r.Position).Unit
r.CFrame=CFrame.lookAt(m.HumanoidRootPart.Position-dir*6,m.HumanoidRootPart.Position) for _=1,3 do remote("Attack"):FireServer(dir) task.wait(0.5) end
local mid,c=Vector3.zero,0 for _,g in ipairs(garr()) do mid+=g.HumanoidRootPart.Position c+=1 end frame((mid/c+r.Position)/2,r.CFrame.RightVector,{0,180,35,145,-35,215,90,270},15,7) task.wait(0.3)
local list={{"siege",P.PlayerGui.SiegeUi.Siege}} for _,d in ipairs(P.PlayerGui:GetDescendants()) do if (d.Name=="Notice" or d.Name=="Target" or d.Name=="Coins") and d:IsA("GuiObject") then table.insert(list,{d.Name,d}) end end
local o,rects={},{} for _,e in ipairs(list) do local g=e[2] local p,s,v=g.AbsolutePosition,g.AbsoluteSize,shows(g)
table.insert(o,string.format("%s v=%s pos=%d,%d size=%d,%d",e[1],tostring(v),p.X,p.Y,s.X,s.Y)) if v then table.insert(rects,{e[1],p,s}) end end
local hit={} for i=1,#rects do for k=i+1,#rects do local a,b=rects[i],rects[k] if a[2].X<b[2].X+b[3].X and b[2].X<a[2].X+a[3].X and a[2].Y<b[2].Y+b[3].Y and b[2].Y<a[2].Y+a[3].Y then table.insert(hit,a[1].."x"..b[1]) end end end
return J({o=o,overlap=hit,screen=tostring(P.PlayerGui.SiegeUi.AbsoluteSize)})'''))
shot("siege-phone", "garr()")
say("restore", C('''local sv=game:GetService("StudioDeviceSimulatorService") local prev=workspace:GetAttribute("QaPrev") freeCam()
local o=workspace:GetAttribute("QaOrient") if o and sv:GetOrientationAsync().Name~=o then pcall(function() sv:SetOrientationAsync(Enum.ScreenOrientation[o]) end) end
if prev=="default" then sv:StopSimulationAsync() else sv:SetDeviceAsync(prev) end task.wait(1) local R=settings().Rendering
return J({dev=sv:GetDeviceAsync(),q=tostring(R.QualityLevel),eq=tostring(R.EditQualityLevel),vp=tostring(workspace.CurrentCamera.ViewportSize)})'''))
#== iplay
play()
buff()
#== diag
say("diag", C('''local g=P.PlayerGui.FieldCombatHud local c=g:FindFirstChild("Coins",true) local chain={} local x=c while x and x~=g do table.insert(chain,x.Name.."="..tostring(x.Visible)) x=x.Parent end
return J({inTut=P:GetAttribute("InTutorial"),enabled=g.Enabled,coins=chain,pos=tostring(c.AbsolutePosition)})'''))
#== stand
buff()
challenge(10)
kill()
say("stand", S('''task.wait(2) local m=garr()[1] local o={name=m.Name} local f=plot(10):FindFirstChild("Floor") local top=f.Position.Y+f.Size.Y/2
for _,s in ipairs(plot(10):GetChildren()) do if s.Name:match("^Stand%d") and s:IsA("BasePart") then local inside,total=0,0
for _,p in ipairs(m:GetDescendants()) do if p:IsA("BasePart") and p.Transparency<0.9 and not p:FindFirstAncestor("Weapon") then total+=1 local l=s.CFrame:PointToObjectSpace(p.Position)
if math.abs(l.X)<s.Size.X/2 and math.abs(l.Y)<s.Size.Y/2 and math.abs(l.Z)<s.Size.Z/2 then inside+=1 end end end
if inside>0 then o[s.Name]=inside.."/"..total.." parts inside, standTop="..(s.Position.Y+s.Size.Y/2-top) .." collide="..tostring(s.CanCollide) end end end
o.torsoY=m.UpperTorso.Position.Y-top o.headY=m.Head.Position.Y-top o.rootAnchored=m.HumanoidRootPart.Anchored return J(o)'''))
#== v4b
buff()
challenge(12)
say("c4_fight", S('local t={} for _,m in ipairs(garr()) do table.insert(t,m.Name) end return J({garr=t,stands=#stands(12)})'))
kill()
pressNear('garr()[1]')
say("c4", S('''task.wait(1) local function st() local t={} for _,m in ipairs(garr()) do table.insert(t,m.Name) end return {carried=#carried(),stands=#stands(12),garr=t,gate=plot(12):GetAttribute("GateKind"),kind=P:GetAttribute("SiegeKind") or "nil"} end
local o={before=st()} hum().Health=0 task.wait(3) o.after=st() return J(o)'''))

#== standfix
play()
buff()
approach(10)
E(1100)
time.sleep(0.3)
C('freeCam() return 1')
PRE = '''local function sts() local t={} for i=1,4 do local s=plot(10):FindFirstChild("Stand"..i) if s then table.insert(t,s) end end return t end
local function inFoot(q) local fl=plot(10).Floor.CFrame for _,s in ipairs(sts()) do local at=q-s.Position local z=s.Size
local function span(a) return (math.abs(a:Dot(s.CFrame.RightVector))*z.X+math.abs(a:Dot(s.CFrame.UpVector))*z.Y+math.abs(a:Dot(s.CFrame.LookVector))*z.Z)/2 end
if math.abs(at:Dot(fl.RightVector))<span(fl.RightVector) and math.abs(at:Dot(fl.LookVector))<span(fl.LookVector) then return true end end return false end
local function nearest(q) local b,d for _,s in ipairs(sts()) do local x=flat(q-s.Position).Magnitude if not d or x<d then b,d=s,x end end return b,d end
local function R(x) return math.floor(x*100+0.5)/100 end
'''
say("reach_and_stands", C(PRE + '''local ev=remote("BuddySwing") local swings={}
local conn=ev.OnClientEvent:Connect(function(m) if m and m.Name:sub(1,9)=="Garrison_" then swings[m.Name]=(swings[m.Name] or 0)+1 end end)
local start=hrp().CFrame local s0=nearest(start.Position) local dir=flat(start.Position-s0.Position).Unit
local pairA,pairB,pd for i,a in ipairs(sts()) do for j,b in ipairs(sts()) do if i<j then local d=flat(a.Position-b.Position).Magnitude if not pd or d<pd then pairA,pairB,pd=a,b,d end end end end
local y=start.Position.Y
local between=(pairA.Position+pairB.Position)/2 between=Vector3.new(between.X,y,between.Z)
local half=math.max(s0.Size.X,s0.Size.Z)/2 local behind=s0.Position-dir*(half+1.5) behind=Vector3.new(behind.X,y,behind.Z)
local out={gap=R(pd),stand=tostring(s0.Size),startFromStand=R(flat(start.Position-s0.Position).Magnitude),runs={}}
for k,spot in ipairs({start.Position,between,behind}) do
 if k>1 then hrp().CFrame=CFrame.lookAt(spot,Vector3.new(s0.Position.X,spot.Y,s0.Position.Z)) end
 local t0=os.clock() local reached=false
 while os.clock()-t0<8 do local g=garr() local n=0 for _,m in ipairs(g) do if flat(m.HumanoidRootPart.Position-hrp().Position).Magnitude<9 then n+=1 end end if #g>0 and n==#g then reached=true break end task.wait(0.1) end
 local reachT=os.clock()-t0 if k>1 then task.wait(2) end
 table.clear(swings) local drops,last=0,hum().Health local h=hum().HealthChanged:Connect(function(v) if v<last-1 then drops+=1 end last=v end)
 local rec={} for _,m in ipairs(garr()) do local q=m.HumanoidRootPart.Position rec[m]={n=0,inside=0,path=0,prev=q,anchor=q,big=0,lo=q,hi=q} end
 local T=(k==1) and 10 or 5 local t1=os.clock() local me=hrp().Position local drift=0 local nextS=0
 while os.clock()-t1<T do
  drift=math.max(drift,flat(hrp().Position-me).Magnitude)
  local sample=os.clock()-t1>=nextS if sample then nextS+=0.2 end
  for m,e in pairs(rec) do local q=m.HumanoidRootPart.Position
   e.path+=flat(q-e.prev).Magnitude e.prev=q e.lo=e.lo:Min(q) e.hi=e.hi:Max(q)
   if flat(q-e.anchor).Magnitude>0.5 then e.big+=1 e.anchor=q end
   if sample then e.n+=1 if inFoot(q) then e.inside+=1 end end end
  RunService.Heartbeat:Wait() end
 h:Disconnect()
 local o={spot=({"beside","between","behind"})[k],reached=reached,reachT=R(reachT),playerInFoot=inFoot(spot),playerDrift=R(drift),drops=drops,g={}}
 for m,e in pairs(rec) do table.insert(o.g,{id=m.Name:sub(-6),inPct=R(e.inside/math.max(e.n,1)*100),path=R(e.path),extent=R(flat(e.hi-e.lo).Magnitude),moves05=e.big,dist=R(flat(e.prev-hrp().Position).Magnitude),swings=swings[m.Name] or 0}) end
 table.insert(out.runs,o)
end
conn:Disconnect() hrp().CFrame=start workspace:SetAttribute("QaHome",start.Position) return J(out)'''))
buff()
say("fall", C(PRE + '''task.wait(3) local hist,fell={},{}
local conn=RunService.Heartbeat:Connect(function() for _,m in ipairs(garr()) do local r=m:FindFirstChild("HumanoidRootPart") if r then
 hist[m]=hist[m] or {} table.insert(hist[m],{os.clock(),r.Position}) if not fell[m] and CS:HasTag(m,"GarrisonDown") then fell[m]=os.clock() end end end end)
local took=attack(30) task.wait(2) conn:Disconnect()
local o={took=R(took),g={}} for _,m in ipairs(garr()) do local t=fell[m] local a,b
 for _,e in ipairs(hist[m]) do if t and e[1]<=t-0.25 then a=e[2] end if t and e[1]<=t+0.5 then b=e[2] end end
 table.insert(o.g,{id=m.Name:sub(-6),jump=a and b and R(flat(b-a).Magnitude),standDist=R(select(2,nearest(m.HumanoidRootPart.Position)))}) end return J(o)'''))
say("overlap", C(PRE + '''task.wait(0.5) local o={} local f=plot(10).Floor local top=f.Position.Y+f.Size.Y/2
local params=OverlapParams.new() params.FilterType=Enum.RaycastFilterType.Include params.FilterDescendantsInstances=sts()
local function inside(s,q) local l=s.CFrame:PointToObjectSpace(q) local h=s.Size/2
 if s:IsA("Part") and s.Shape==Enum.PartType.Cylinder then return math.abs(l.X)<h.X-0.02 and (l.Y/h.Y)^2+(l.Z/h.Z)^2<0.995 end
 return math.abs(l.X)<h.X-0.02 and math.abs(l.Y)<h.Y-0.02 and math.abs(l.Z)<h.Z-0.02 end
for _,m in ipairs(garr()) do local low,parts,math_,api=math.huge,0,0,0
 for _,p in ipairs(m:GetDescendants()) do if p:IsA("BasePart") and p.Transparency<0.9 and not p:FindFirstAncestor("Weapon") then parts+=1
  local c,s=p.CFrame,p.Size low=math.min(low,p.Position.Y-(math.abs(c.RightVector.Y)*s.X+math.abs(c.UpVector.Y)*s.Y+math.abs(c.LookVector.Y)*s.Z)/2)
  local hit=false for i=0,6 do for j=0,6 do for k=0,6 do local q=c:PointToWorldSpace(s*Vector3.new(i/6-0.5,j/6-0.5,k/6-0.5)) for _,st in ipairs(sts()) do if inside(st,q) then hit=true end end end end end
  if hit then math_+=1 end if #workspace:GetPartsInPart(p,params)>0 then api+=1 end end end
 local t=m:FindFirstChild("UpperTorso") table.insert(o,{id=m.Name:sub(-6),parts=parts,inStandMath=math_,inStandApi=api,low=R(low-top),tilt=math.floor(math.deg(math.acos(math.clamp(t.CFrame.UpVector.Y,-1,1))))}) end
local s=sts()[1] return J({g=o,shape=s:IsA("Part") and s.Shape.Name or s.ClassName,canQuery=s.CanQuery,standTopAboveFloor=R(s.Position.Y-top)})'''))
say("frame_down", C(PRE + '''local best,bd,bs for _,m in ipairs(garr()) do local s,d=nearest(m.UpperTorso.Position) if not bd or d<bd then best,bd,bs=m,d,s end end
local t=best.UpperTorso.Position local mid=(t+Vector3.new(bs.Position.X,t.Y,bs.Position.Z))/2 local d=flat(t-bs.Position)
hrp().CFrame=hrp().CFrame+flat(t-bs.Position).Unit*0 frame(mid,Vector3.new(-d.Z,0,d.X),{0,180,30,150,-30,210},11,7,{best}) workspace:SetAttribute("QaDown",best.Name) return J({n=best.Name:sub(-6),d=R(bd)})'''))
shot("siege-down-stand", '(function() for _,m in ipairs(garr()) do if m.Name==workspace:GetAttribute("QaDown") then return {m} end end return {} end)()')
C('freeCam() return 1')
pressNear('garr()[1]')
say("picked", S('return J({carried=#carried(),kind=P:GetAttribute("SiegeKind")})'))
say("chain", C('''local f=plot(10).Floor local start=hrp().Position local mid=Vector3.new(f.Position.X,start.Y,f.Position.Z) local dir=flat(mid-start) if dir.Magnitude<8 then dir=Vector3.zAxis end dir=dir.Unit
local m=carried()[1] if not m then return "none" end local p0=m.HumanoidRootPart.Position local prev,path,maxd=p0,0,0 local legs={start+dir*16,start} local i=1 local t0=os.clock()
while os.clock()-t0<7 do hum():MoveTo(legs[i]) if flat(hrp().Position-legs[i]).Magnitude<2 then i=i%2+1 end local q=m.HumanoidRootPart.Position path+=flat(q-prev).Magnitude prev=q maxd=math.max(maxd,flat(q-hrp().Position).Magnitude) task.wait(0.1) end
return J({path=path,maxDist=maxd,endDist=flat(prev-hrp().Position).Magnitude,tilt=math.deg(math.acos(math.clamp(m.UpperTorso.CFrame.UpVector.Y,-1,1))),carried=#carried()})'''))
say("die", S('hum().Health=0 task.wait(4) return J({kind=P:GetAttribute("SiegeKind"),stands=#stands(10),garr=#garr(),carried=#carried()})'))
for side, fn in (("server", S), ("client", C)):
    say("errors_" + side, fn('''local o,seen={},{} for _,e in ipairs(game:GetService("LogService"):GetLogHistory()) do if e.messageType==Enum.MessageType.MessageError and not e.message:find("ContentId") then
local k=e.message:sub(1,160) if not seen[k] then seen[k]=true table.insert(o,k) end end end return #o.." :: "..table.concat(o," | ",1,math.min(5,#o))'''))
tool("start_stop_play", is_start=False)

#== stills
tool("start_stop_play", is_start=False)
time.sleep(3)
play()
buff()
CAM = '''local Lighting=game:GetService("Lighting")
local function sunF() return flat(Lighting:GetSunDirection()).Unit end
local function parts(m) local t={} for _,p in ipairs(m:GetDescendants()) do if p:IsA("BasePart") and p.Transparency<0.9 then table.insert(t,p) end end return t end
local function pts(subs,extra) local t={} for _,m in ipairs(subs) do for _,p in ipairs(m:IsA("BasePart") and {m} or parts(m)) do for a=-1,1,2 do for b=-1,1,2 do for c=-1,1,2 do table.insert(t,p.CFrame:PointToWorldSpace(p.Size/2*Vector3.new(a,b,c))) end end end end end for _,q in ipairs(extra or {}) do table.insert(t,q) end return t end
local function box(cf,fov,list) local vp=workspace.CurrentCamera.ViewportSize local tn=math.tan(math.rad(fov)/2) local x0,y0,x1,y1=9,9,-9,-9
 for _,q in ipairs(list) do local v=cf:PointToObjectSpace(q) local z=math.max(-v.Z,0.1) local x,y=v.X/(z*tn*vp.X/vp.Y),v.Y/(z*tn) x0,x1,y0,y1=math.min(x0,x),math.max(x1,x),math.min(y0,y),math.max(y1,y) end return x0,y0,x1,y1 end
local function fit(dir,fov,list,hmax,wmax) local lo,hi=list[1],list[1] for _,q in ipairs(list) do lo=lo:Min(q) hi=hi:Max(q) end local aim=(lo+hi)/2 local d=20 local cf
 local tn=math.tan(math.rad(fov)/2) local vp=workspace.CurrentCamera.ViewportSize
 for _=1,8 do cf=CFrame.lookAt(aim+dir*d,aim) local x0,y0,x1,y1=box(cf,fov,list)
  aim+=cf.RightVector*((x0+x1)/2*d*tn*vp.X/vp.Y)+cf.UpVector*((y0+y1)/2*d*tn)
  d*=math.max((y1-y0)/2/hmax,(x1-x0)/2/wmax) end return CFrame.lookAt(aim+dir*d,aim),d end
local function topModel(p) local m=p while m.Parent and m.Parent~=workspace do m=m.Parent end return m end
local function humans() local t={} for _,m in ipairs(garr()) do table.insert(t,m) end for _,m in ipairs(carried()) do table.insert(t,m) end for n=10,10 do for _,m in ipairs(stands(n)) do table.insert(t,m) end end table.insert(t,ch()) return t end
local hidden={}
local function unhide() RunService:UnbindFromRenderStep("QaHide") for _,h in ipairs(hidden) do if h:IsA("BasePart") then h.LocalTransparencyModifier=0 else h.Enabled=true end end table.clear(hidden) end
local function hideModels(keep) local list={} for _,m in ipairs(humans()) do if not table.find(keep,m) then table.insert(list,m) end end
 RunService:BindToRenderStep("QaHide",Enum.RenderPriority.Last.Value,function() for _,m in ipairs(list) do for _,d in ipairs(m:GetDescendants()) do if d:IsA("BasePart") then d.LocalTransparencyModifier=1 elseif (d:IsA("BillboardGui") or d:IsA("Highlight")) and d.Enabled then d.Enabled=false end end end end) return list end
local function set(cf,fov) RunService:UnbindFromRenderStep("QaCam") RunService:BindToRenderStep("QaCam",Enum.RenderPriority.Camera.Value+1,function() local c=workspace.CurrentCamera c.CameraType=Enum.CameraType.Scriptable c.CFrame=cf c.FieldOfView=fov end) end
local function blockers(cf,subs,skip) local n,who=0,{} local from=cf.Position
 for _,m in ipairs(subs) do for _,p in ipairs(m:IsA("BasePart") and {m} or parts(m)) do if not p:FindFirstAncestor("Weapon") then
  local params=RaycastParams.new() params.FilterType=Enum.RaycastFilterType.Exclude local ex={} for _,s in ipairs(subs) do table.insert(ex,s) end for _,s in ipairs(skip or {}) do table.insert(ex,s) end
  for _=1,8 do params.FilterDescendantsInstances=ex local hit=workspace:Raycast(from,p.Position-from,params) if not hit then break end
   if hit.Instance.Transparency>0.7 then table.insert(ex,hit.Instance) else n+=1 who[hit.Instance.Name.."<"..topModel(hit.Instance).Name]=true break end end end end end
 local w={} for k in pairs(who) do table.insert(w,k) end return n,table.concat(w,",",1,math.min(#w,3)) end
local function near(pos,r,skip) local params=OverlapParams.new() params.FilterType=Enum.RaycastFilterType.Exclude params.FilterDescendantsInstances=skip or {}
 local t={} for _,p in ipairs(workspace:GetPartBoundsInRadius(pos,r,params)) do if p.Transparency<0.9 and p.LocalTransparencyModifier<0.9 then table.insert(t,p) end end return t end
-- dirs: candidate directions subject->camera, in order of preference
local function shoot(subs,extra,dirs,fov,hmax,skip)
 local list=pts(subs,extra) local best,bs,bd,bi
 for i,dir in ipairs(dirs) do local cf,d=fit(dir.Unit,fov,list,hmax,0.8) local n=blockers(cf,subs,skip)
  local score=n*10+#near(cf.Position,6,skip)*5+i*0.1-dir.Unit:Dot(sunF())*3
  if not bs or score<bs then best,bs,bd,bi=cf,score,d,i end end
 set(best,fov) task.wait(0.3)
 local x0,y0,x1,y1=box(best,fov,list) local n,w=blockers(best,subs,skip) local nn={} for _,p in ipairs(near(best.Position,6,skip)) do table.insert(nn,p.Name) end
 local function r(v) return math.floor(v*100+0.5)/100 end
 return {dist=r(bd),pick=bi,h=r((y1-y0)/2),marginLRTB={r((x0+1)/2),r((1-x1)/2),r((1-y1)/2),r((y0+1)/2)},rayBlocked=n,by=w,near6=nn,sunOnCamSide=r((best.Position-list[1]).Unit:Dot(Lighting:GetSunDirection())),vp=tostring(workspace.CurrentCamera.ViewportSize)}
end
local function far(m) local t={} local r=m:FindFirstChild("HumanoidRootPart") for _,p in ipairs(m:GetDescendants()) do if p:IsA("BasePart") and (p.Position-r.Position).Magnitude>8 then table.insert(t,p.Name) end end return t end
local function yaw(v,a) return CFrame.Angles(0,math.rad(a),0):VectorToWorldSpace(v) end
'''
def HIDEUI(): hide()
approach(10)
E(1100)
time.sleep(0.4)
say("fightpos", S('''task.wait(2.5) local sun=flat(game:GetService("Lighting"):GetSunDirection()).Unit local f=plot(10).Floor
local o={} for _,m in ipairs(garr()) do table.insert(o,{id=m.Name:sub(-6),mut=m:GetAttribute("MutationId") or m:GetAttribute("Mutation"),hl=m:FindFirstChildWhichIsA("Highlight",true)~=nil}) end
return J({sun=tostring(game:GetService("Lighting"):GetSunDirection()),g=o})'''))
say("fight", C(CAM + '''freeCam() task.wait(0.5) local g=garr() local subs={g[1],g[2],ch()} local mid=Vector3.zero for _,m in ipairs(subs) do mid+=m.HumanoidRootPart.Position/3 end
local axis=flat((g[1].HumanoidRootPart.Position+g[2].HumanoidRootPart.Position)/2-hrp().Position).Unit local side=Vector3.new(-axis.Z,0,axis.X)
local best,bs for _,a in ipairs({0,180,25,155,-25,205,50,130,-50,230}) do local dir=yaw(side,a) local pos=mid+dir*15+Vector3.new(0,1.2,0) local cf=CFrame.lookAt(pos,mid)
 local n=blockers(cf,subs) local s=n*10+#near(pos,6)*5+math.abs(a)%180*0.02-dir:Dot(sunF())*3 if not bs or s<bs then best,bs=cf,s end end
set(best,45) task.wait(0.8) local x0,y0,x1,y1=box(best,45,pts(subs)) local chips={} 
for _,root in ipairs({workspace,P.PlayerGui}) do for _,d in ipairs(root:GetDescendants()) do if d:IsA("TextLabel") and d.Text=="守將" then table.insert(chips,{h=d.AbsoluteSize.Y,textH=d.TextBounds.Y}) end end end
local n,w=blockers(best,subs) local hs={} for _,m in ipairs(subs) do local a,b,c,d=box(best,45,pts({m})) table.insert(hs,math.floor((d-b)/2*100)) end
return J({chips=chips,union={x0,y0,x1,y1},hPct=hs,rayBlocked=n,by=w,camDist=(best.Position-mid).Magnitude,vp=tostring(workspace.CurrentCamera.ViewportSize)})'''))
HIDEUI()
snap("siege-fight")
C('freeCam() workspace.CurrentCamera.FieldOfView=70 return 1')
buff()
say("swingprep", C(CAM + '''local g=garr() local sun=sunF() local mid=(g[1].HumanoidRootPart.Position+g[2].HumanoidRootPart.Position)/2
local y=hrp().Position.Y local pos=mid+sun*6 pos=Vector3.new(pos.X,y,pos.Z) hrp().CFrame=CFrame.lookAt(pos,Vector3.new(mid.X,y,mid.Z)) task.wait(2.5)
local m=g[1] local bd for _,x in ipairs(g) do local d=flat(x.HumanoidRootPart.Position-hrp().Position).Magnitude if not bd or d<bd then m,bd=x,d end end
m:SetAttribute("BuddyFreeze",0.42) local ev=remote("BuddySwing") local got local c=ev.OnClientEvent:Connect(function(x) if x==m then got=true end end)
local t0=os.clock() while not got and os.clock()-t0<6 do task.wait() end c:Disconnect() task.wait(0.8) workspace:SetAttribute("QaSwing",m.Name)
local r=m.HumanoidRootPart frame(r.Position,r.CFrame.LookVector,{30,-30,45,-45,15,-15,65,-65,90,-90},6.4,1.2,{m}) task.wait(0.4)
local cam=workspace.CurrentCamera local list={} for _,p in ipairs(near(cam.CFrame.Position,8)) do local v,on=cam:WorldToViewportPoint(p.Position) table.insert(list,{p.Name,topModel(p).Name:sub(1,16),p.Parent.Name:sub(1,14),math.floor((p.Position-cam.CFrame.Position).Magnitude*10)/10,string.format("%d/%d/%d",p.Color.R*255,p.Color.G*255,p.Color.B*255),on}) end
table.sort(list,function(a,b) return a[4]<b[4] end) local o={} for i=1,math.min(#list,9) do o[i]=list[i] end
local fars={} for _,x in ipairs(garr()) do fars[x.Name:sub(-6)]=far(x) end
return J({got=got,total=#list,oldCamNear8=o,far=fars})'''))
for name, dirs in (("siege-swing", "{yaw(f,-45)+Vector3.new(0,0.12,0)}"), ("siege-swing-side", "{yaw(f,-90)+Vector3.new(0,0.1,0),yaw(f,90)+Vector3.new(0,0.1,0)}")):
    say(name, C(CAM + f'''unhide() local m for _,x in ipairs(garr()) do if x.Name==workspace:GetAttribute("QaSwing") then m=x end end local f=flat(m.HumanoidRootPart.CFrame.LookVector).Unit
local skip=hideModels({{m}}) task.wait(0.2) return J(shoot({{m}},nil,{dirs},40,0.7,skip))'''))
    HIDEUI()
    snap(name)
say("kill", C(CAM + 'unhide() freeCam() workspace.CurrentCamera.FieldOfView=70 for _,m in ipairs(garr()) do m:SetAttribute("BuddyFreeze",nil) end local t=attack(30) task.wait(1.8) return tostring(t)'))
say("down", C(CAM + '''local f=plot(10).Floor local best,bd for _,m in ipairs(garr()) do local d for i=1,4 do local s=plot(10):FindFirstChild("Stand"..i) if s then local x=flat(m.UpperTorso.Position-s.Position).Magnitude if not d or x<d then d=x end end end if not bd or d<bd then best,bd=m,d end end
workspace:SetAttribute("QaDown",best.Name) local t=best.UpperTorso local axis=flat(t.CFrame.UpVector).Unit local side=Vector3.new(-axis.Z,0,axis.X)
local skip=hideModels({best}) task.wait(0.2) local up=Vector3.new(0,1,0)
local r=shoot({best},{best.Head.Position+Vector3.new(0,3,0)},{side+up,-side+up,yaw(side,35)+up,yaw(-side,35)+up,yaw(side,-35)+up,yaw(-side,-35)+up},40,0.7,skip)
r.standDist=bd r.id=best.Name:sub(-6) return J(r)'''))
HIDEUI()
snap("siege-down")
say("downstand", C(CAM + '''unhide() local m for _,x in ipairs(garr()) do if x.Name==workspace:GetAttribute("QaDown") then m=x end end local s,bd
for i=1,4 do local p=plot(10):FindFirstChild("Stand"..i) if p then local d=flat(m.UpperTorso.Position-p.Position).Magnitude if not bd or d<bd then s,bd=p,d end end end
local d=flat(m.UpperTorso.Position-s.Position).Unit local side=Vector3.new(-d.Z,0,d.X) local up=Vector3.new(0,0.6,0)
local skip=hideModels({m}) task.wait(0.2) return J(shoot({m,s},nil,{side+up,-side+up,yaw(side,30)+up,yaw(-side,30)+up,yaw(side,-30)+up,yaw(-side,-30)+up},40,0.65,skip))'''))
HIDEUI()
snap("siege-down-stand")
C(CAM + 'unhide() freeCam() workspace.CurrentCamera.FieldOfView=70 return 1')
pick = 'local function pick() local g=garr() for _,m in ipairs(g) do local mu=m:GetAttribute("MutationId") or m:GetAttribute("Mutation") if (not mu or mu=="normal" or mu=="") and not m:FindFirstChildWhichIsA("Highlight",true) then return m end end return g[1] end '
S(pick + 'local m=pick() ch():PivotTo(front(m,5)+Vector3.new(0,0.5,0)) return 1')
E(1900)
time.sleep(0.4)
say("picked", S('local t={} for _,m in ipairs(carried()) do table.insert(t,{m.Name,m:GetAttribute("MutationId") or m:GetAttribute("Mutation") or "nil",m:FindFirstChildWhichIsA("Highlight",true)~=nil}) end return J({kind=P:GetAttribute("SiegeKind"),c=t})'))
tm = threading.Timer(5.0, snap, ["siege-carry"])
C(CAM + 'return 1')
HIDEUI()
tm.start()
say("carry", C(CAM + '''local m=carried()[1] local g=m.HumanoidRootPart local f=plot(10).Floor local sun=sunF() local walk=Vector3.new(-sun.Z,0,sun.X)
local y=hrp().Position.Y local c=Vector3.new(f.Position.X,y,f.Position.Z) local a,b=c-walk*16,c+walk*16
hrp().CFrame=CFrame.lookAt(a,b) local fov=40 local d local out={} local p0=g.Position local prev,path,maxd=p0,0,0 local skip
skip=hideModels({m,ch()})
RunService:BindToRenderStep("QaCam",Enum.RenderPriority.Camera.Value+1,function()
 local x,z=hrp().Position,g.Position local mid=(x+z)/2 local line=flat(x-z) if line.Magnitude<0.5 then line=walk end line=line.Unit local side=Vector3.new(-line.Z,0,line.X) if side:Dot(sun)<0 then side=-side end
 local cf,dist=fit((side+Vector3.new(0,0.08,0)).Unit,fov,pts({ch(),m}),0.68,0.82) local cam=workspace.CurrentCamera cam.CameraType=Enum.CameraType.Scriptable cam.FieldOfView=fov cam.CFrame=cf d=dist end)
local goal=b local t0=os.clock() local nextE=4.6
while os.clock()-t0<10 do hum():MoveTo(goal) if flat(hrp().Position-goal).Magnitude<3 then goal=(goal==b) and a or b end
 local q=g.Position path+=flat(q-prev).Magnitude prev=q maxd=math.max(maxd,flat(q-hrp().Position).Magnitude)
 if os.clock()-t0>=nextE and #out<4 then nextE+=0.8 local cf=workspace.CurrentCamera.CFrame local x0,y0,x1,y1=box(cf,fov,pts({ch(),m})) local n,w=blockers(cf,{ch(),m},skip)
  table.insert(out,{t=math.floor((os.clock()-t0)*10)/10,h=math.floor((y1-y0)*50),m=math.floor((1-math.max(-x0,x1,-y0,y1))*50),blocked=n,by=w,near6=#near(cf.Position,6,skip),sep=math.floor(flat(q-hrp().Position).Magnitude*10)/10,moving=hrp().AssemblyLinearVelocity.Magnitude>2}) end
 task.wait(0.1) end
local chain=0 for _,p in ipairs(workspace:GetDescendants()) do if p.Name=="ChainLink" then chain+=1 end end
return J({ev=out,path=path,maxDist=maxd,tilt=math.deg(math.acos(math.clamp(m.UpperTorso.CFrame.UpVector.Y,-1,1))),chainLinks=chain,far=far(m),camDist=d})'''))
tm.join()
C(CAM + 'unhide() freeCam() workspace.CurrentCamera.FieldOfView=70 return 1')
say("die", S('hum().Health=0 task.wait(4) return J({kind=P:GetAttribute("SiegeKind"),stands=#stands(10),garr=#garr(),carried=#carried()})'))
for side, fn in (("server", S), ("client", C)):
    say("errors_" + side, fn('''local o,seen={},{} for _,e in ipairs(game:GetService("LogService"):GetLogHistory()) do if e.messageType==Enum.MessageType.MessageError and not e.message:find("ContentId") then
local k=e.message:sub(1,160) if not seen[k] then seen[k]=true table.insert(o,k) end end end return #o.." :: "..table.concat(o," | ",1,math.min(5,#o))'''))
tool("start_stop_play", is_start=False)
r = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(ROOT / "tools/qa-siege-sheet.ps1")], capture_output=True, text=True)
say("sheet", (r.stdout + r.stderr)[-200:])

#== carry2
play()
buff()
CAM = '''local Lighting=game:GetService("Lighting")
local function sunF() return flat(Lighting:GetSunDirection()).Unit end
local function parts(m) local t={} for _,p in ipairs(m:GetDescendants()) do if p:IsA("BasePart") and p.Transparency<0.9 then table.insert(t,p) end end return t end
local function pts(subs,extra) local t={} for _,m in ipairs(subs) do for _,p in ipairs(m:IsA("BasePart") and {m} or parts(m)) do for a=-1,1,2 do for b=-1,1,2 do for c=-1,1,2 do table.insert(t,p.CFrame:PointToWorldSpace(p.Size/2*Vector3.new(a,b,c))) end end end end end for _,q in ipairs(extra or {}) do table.insert(t,q) end return t end
local function box(cf,fov,list) local vp=workspace.CurrentCamera.ViewportSize local tn=math.tan(math.rad(fov)/2) local x0,y0,x1,y1=9,9,-9,-9
 for _,q in ipairs(list) do local v=cf:PointToObjectSpace(q) local z=math.max(-v.Z,0.1) local x,y=v.X/(z*tn*vp.X/vp.Y),v.Y/(z*tn) x0,x1,y0,y1=math.min(x0,x),math.max(x1,x),math.min(y0,y),math.max(y1,y) end return x0,y0,x1,y1 end
local function fit(dir,fov,list,hmax,wmax) local lo,hi=list[1],list[1] for _,q in ipairs(list) do lo=lo:Min(q) hi=hi:Max(q) end local aim=(lo+hi)/2 local d=20 local cf
 local tn=math.tan(math.rad(fov)/2) local vp=workspace.CurrentCamera.ViewportSize
 for _=1,8 do cf=CFrame.lookAt(aim+dir*d,aim) local x0,y0,x1,y1=box(cf,fov,list)
  aim+=cf.RightVector*((x0+x1)/2*d*tn*vp.X/vp.Y)+cf.UpVector*((y0+y1)/2*d*tn)
  d*=math.max((y1-y0)/2/hmax,(x1-x0)/2/wmax) end return CFrame.lookAt(aim+dir*d,aim),d end
local function topModel(p) local m=p while m.Parent and m.Parent~=workspace do m=m.Parent end return m end
local function humans() local t={} for _,m in ipairs(garr()) do table.insert(t,m) end for _,m in ipairs(carried()) do table.insert(t,m) end for n=10,10 do for _,m in ipairs(stands(n)) do table.insert(t,m) end end table.insert(t,ch()) return t end
local hidden={}
local function unhide() RunService:UnbindFromRenderStep("QaHide") for _,h in ipairs(hidden) do if h:IsA("BasePart") then h.LocalTransparencyModifier=0 else h.Enabled=true end end table.clear(hidden) end
local function hideModels(keep) local list={} for _,m in ipairs(humans()) do if not table.find(keep,m) then table.insert(list,m) end end
 RunService:BindToRenderStep("QaHide",Enum.RenderPriority.Last.Value,function() for _,m in ipairs(list) do for _,d in ipairs(m:GetDescendants()) do if d:IsA("BasePart") then d.LocalTransparencyModifier=1 elseif (d:IsA("BillboardGui") or d:IsA("Highlight")) and d.Enabled then d.Enabled=false end end end end) return list end
local function set(cf,fov) RunService:UnbindFromRenderStep("QaCam") RunService:BindToRenderStep("QaCam",Enum.RenderPriority.Camera.Value+1,function() local c=workspace.CurrentCamera c.CameraType=Enum.CameraType.Scriptable c.CFrame=cf c.FieldOfView=fov end) end
local function blockers(cf,subs,skip) local n,who=0,{} local from=cf.Position
 for _,m in ipairs(subs) do for _,p in ipairs(m:IsA("BasePart") and {m} or parts(m)) do if not p:FindFirstAncestor("Weapon") then
  local params=RaycastParams.new() params.FilterType=Enum.RaycastFilterType.Exclude local ex={} for _,s in ipairs(subs) do table.insert(ex,s) end for _,s in ipairs(skip or {}) do table.insert(ex,s) end
  for _=1,8 do params.FilterDescendantsInstances=ex local hit=workspace:Raycast(from,p.Position-from,params) if not hit then break end
   if hit.Instance.Transparency>0.7 then table.insert(ex,hit.Instance) else n+=1 who[hit.Instance.Name.."<"..topModel(hit.Instance).Name]=true break end end end end end
 local w={} for k in pairs(who) do table.insert(w,k) end return n,table.concat(w,",",1,math.min(#w,3)) end
local function near(pos,r,skip) local params=OverlapParams.new() params.FilterType=Enum.RaycastFilterType.Exclude params.FilterDescendantsInstances=skip or {}
 local t={} for _,p in ipairs(workspace:GetPartBoundsInRadius(pos,r,params)) do if p.Transparency<0.9 and p.LocalTransparencyModifier<0.9 then table.insert(t,p) end end return t end
-- dirs: candidate directions subject->camera, in order of preference
local function shoot(subs,extra,dirs,fov,hmax,skip)
 local list=pts(subs,extra) local best,bs,bd,bi
 for i,dir in ipairs(dirs) do local cf,d=fit(dir.Unit,fov,list,hmax,0.8) local n=blockers(cf,subs,skip)
  local score=n*10+#near(cf.Position,6,skip)*5+i*0.1-dir.Unit:Dot(sunF())*3
  if not bs or score<bs then best,bs,bd,bi=cf,score,d,i end end
 set(best,fov) task.wait(0.3)
 local x0,y0,x1,y1=box(best,fov,list) local n,w=blockers(best,subs,skip) local nn={} for _,p in ipairs(near(best.Position,6,skip)) do table.insert(nn,p.Name) end
 local function r(v) return math.floor(v*100+0.5)/100 end
 return {dist=r(bd),pick=bi,h=r((y1-y0)/2),marginLRTB={r((x0+1)/2),r((1-x1)/2),r((1-y1)/2),r((y0+1)/2)},rayBlocked=n,by=w,near6=nn,sunOnCamSide=r((best.Position-list[1]).Unit:Dot(Lighting:GetSunDirection())),vp=tostring(workspace.CurrentCamera.ViewportSize)}
end
local function far(m) local t={} local r=m:FindFirstChild("HumanoidRootPart") for _,p in ipairs(m:GetDescendants()) do if p:IsA("BasePart") and (p.Position-r.Position).Magnitude>8 then table.insert(t,p.Name) end end return t end
local function yaw(v,a) return CFrame.Angles(0,math.rad(a),0):VectorToWorldSpace(v) end
'''
approach(10)
E(1100)
time.sleep(0.4)
say("parts", C(CAM + '''freeCam() task.wait(2.5) local g=garr() local m=g[1] local bd for _,x in ipairs(g) do local d=flat(x.HumanoidRootPart.Position-hrp().Position).Magnitude if not bd or d<bd then m,bd=x,d end end
local o={} for _,mm in ipairs({ch(),m}) do local t={} for _,p in ipairs(mm:GetDescendants()) do if p:IsA("BasePart") and p.Transparency<0.9 and not (p.Parent==mm) then local c=p.Color local sz=math.max(p.Size.X,p.Size.Y,p.Size.Z)
table.insert(t,{p.Parent.Name:sub(1,18)..(p.Name=="Handle" and "" or "."..p.Name),math.floor(sz*10)/10,string.format("%d/%d/%d",c.R*255,c.G*255,c.B*255)}) end end table.sort(t,function(a,b) return a[2]>b[2] end) o[mm==ch() and "player" or "guard"]={n=#t,top={t[1],t[2],t[3],t[4]}} end return J(o)'''))
say("kill", C('local t=attack(30) task.wait(1.5) return tostring(t)'))
say("topick", S('local n,o for _,m in ipairs(garr()) do local mu=m:GetAttribute("MutationId") or m:GetAttribute("Mutation") if mu=="silver" or mu=="gold" then o=m else n=m end end n=n or garr()[1] local t=n.UpperTorso.Position local d=o and flat(t-o.UpperTorso.Position).Unit or Vector3.xAxis local p=Vector3.new(t.X,n.HumanoidRootPart.Position.Y+0.5,t.Z)+d*5 ch():PivotTo(CFrame.lookAt(p,Vector3.new(t.X,p.Y,t.Z))) return n.Name'))
E(1900)
time.sleep(0.4)
say("picked", S('local t={} for _,m in ipairs(carried()) do table.insert(t,{m.Name,m:GetAttribute("MutationId") or m:GetAttribute("Mutation") or "nil",m:FindFirstChildWhichIsA("Highlight",true)~=nil}) end return J(t)'))
hide()
tm = threading.Timer(4.0, snap, ["siege-carry"]); tm.start()
say("carry", C(CAM + '''local m=carried()[1] local g=m.HumanoidRootPart local f=plot(10).Floor local sun=sunF() local walk=Vector3.new(-sun.Z,0,sun.X)
local y=hrp().Position.Y local mid=Vector3.zero local ns=0 for i=1,4 do local s=plot(10):FindFirstChild("Stand"..i) if s then mid+=s.Position ns+=1 end end mid/=ns
local away=flat(f.Position-mid) if away.Magnitude<1 then away=sun end local c=Vector3.new(f.Position.X,y,f.Position.Z)+away.Unit*10 local R0=9
hrp().CFrame=CFrame.lookAt(c+Vector3.new(R0,0,0),c+Vector3.new(R0,0,5)) local fov=40 local d local out={} local p0=g.Position local prev,path,maxd=p0,0,0 local skip
skip=hideModels({m,ch()})
RunService:BindToRenderStep("QaCam",Enum.RenderPriority.Camera.Value+1,function()
 local x,z=hrp().Position,g.Position local mid=(x+z)/2 local line=flat(x-z) if line.Magnitude<0.5 then line=walk end line=line.Unit local side=Vector3.new(-line.Z,0,line.X) if side:Dot(sun)<0 then side=-side end
 local cf,dist=fit((side+Vector3.new(0,0.08,0)).Unit,fov,pts({ch(),m}),0.68,0.82) local cam=workspace.CurrentCamera cam.CameraType=Enum.CameraType.Scriptable cam.FieldOfView=fov cam.CFrame=cf d=dist end)
local t0=os.clock() local nextE=4
while os.clock()-t0<10 do local rel=flat(hrp().Position-c) local ang=math.atan2(rel.Z,rel.X)+0.7 hum():MoveTo(c+Vector3.new(math.cos(ang),0,math.sin(ang))*R0)
 local q=g.Position path+=flat(q-prev).Magnitude prev=q maxd=math.max(maxd,flat(q-hrp().Position).Magnitude)
 if os.clock()-t0>=nextE and #out<8 then nextE+=0.6 local cf=workspace.CurrentCamera.CFrame local x0,y0,x1,y1=box(cf,fov,pts({ch(),m})) local n,w=blockers(cf,{ch(),m},skip)
  table.insert(out,{t=math.floor((os.clock()-t0)*10)/10,h=math.floor((y1-y0)*50),m=math.floor((1-math.max(-x0,x1,-y0,y1))*50),blocked=n,by=w,near6=(function() local t={} for _,p in ipairs(near(cf.Position,6,skip)) do table.insert(t,p.Name) end return table.concat(t,",",1,math.min(#t,3)) end)(),sep=math.floor(flat(q-hrp().Position).Magnitude*10)/10,moving=hrp().AssemblyLinearVelocity.Magnitude>2}) end
 task.wait(0.1) end
local chain=0 for _,p in ipairs(workspace:GetDescendants()) do if p.Name=="EscortLink" then chain+=1 end end
return J({ev=out,endSep=flat(g.Position-hrp().Position).Magnitude,path=path,maxDist=maxd,tilt=math.deg(math.acos(math.clamp(m.UpperTorso.CFrame.UpVector.Y,-1,1))),chainLinks=chain,far=far(m),camDist=d})'''))
tm.join()
C(CAM + 'unhide() freeCam() workspace.CurrentCamera.FieldOfView=70 return 1')
tool("start_stop_play", is_start=False)
r = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(ROOT / "tools/qa-siege-sheet.ps1")], capture_output=True, text=True)
say("sheet", (r.stdout + r.stderr)[-200:])

#== behind
play()
buff()
PRE = '''local function sts() local t={} for i=1,4 do local s=plot(10):FindFirstChild("Stand"..i) if s then table.insert(t,s) end end return t end
local function inFoot(q) local fl=plot(10).Floor.CFrame for _,s in ipairs(sts()) do local at=q-s.Position local z=s.Size
local function span(a) return (math.abs(a:Dot(s.CFrame.RightVector))*z.X+math.abs(a:Dot(s.CFrame.UpVector))*z.Y+math.abs(a:Dot(s.CFrame.LookVector))*z.Z)/2 end
if math.abs(at:Dot(fl.RightVector))<span(fl.RightVector) and math.abs(at:Dot(fl.LookVector))<span(fl.LookVector) then return true end end return false end
local function nearest(q) local b,d for _,s in ipairs(sts()) do local x=flat(q-s.Position).Magnitude if not d or x<d then b,d=s,x end end return b,d end
local function R(x) return math.floor(x*100+0.5)/100 end
'''
approach(10)
say("layout", C(PRE + '''local o={} local n=0 for _,m in ipairs(stands(10)) do local r=m.HumanoidRootPart local s=nearest(r.Position) local look=flat(r.CFrame.LookVector).Unit
n+=1 workspace:SetAttribute("QaS"..n,s.Position) workspace:SetAttribute("QaL"..n,look) table.insert(o,{s.Name,tostring(s.Size)}) end local f=plot(10).Floor return J({s=o,floor=tostring(f.Size)})'''))
E(1100)
time.sleep(0.4)
say("start", S('return J({kind=P:GetAttribute("SiegeKind"),garr=#garr()})'))
say("runs", C(PRE + '''freeCam() local ev=remote("BuddySwing") local pend,rec={},{} local t0=os.clock()
local conn=ev.OnClientEvent:Connect(function(m) local e=rec[m] if not e then return end e.sw+=1 if not e.first then e.first=os.clock()-t0 end table.insert(pend,{m,os.clock()}) end)
local last=hum().Health local h=hum().HealthChanged:Connect(function(v) if v<last-1 then while pend[1] and os.clock()-pend[1][2]>1.2 do table.remove(pend,1) end local q=table.remove(pend,1) if q and rec[q[1]] then rec[q[1]].hit+=1 end end last=v end)
local f=plot(10).Floor local y=hrp().Position.Y local back=Vector3.zero local mid=Vector3.zero local S,L={},{}
for i=1,3 do S[i]=workspace:GetAttribute("QaS"..i) L[i]=workspace:GetAttribute("QaL"..i) back-=L[i] mid+=S[i]/3 end back=flat(back).Unit local right=Vector3.new(-back.Z,0,back.X)
local function atY(v) return Vector3.new(v.X,y,v.Z) end
local function half(dir,size) return (math.abs(dir:Dot(f.CFrame.RightVector))*size.X+math.abs(dir:Dot(f.CFrame.LookVector))*size.Z)/2 end
local spots={} for i=1,3 do local s=nearest(S[i]) table.insert(spots,{"behind"..i,atY(S[i]-L[i]*(half(L[i],s.Size)+1.5)),L[i]}) end
local a,b,pd for i=1,3 do for j=i+1,3 do local d=flat(S[i]-S[j]).Magnitude if not pd or d<pd then a,b,pd=S[i],S[j],d end end end
table.insert(spots,{"between",atY((a+b)/2),L[1]})
table.insert(spots,{"corner",atY(f.Position+back*(half(back,f.Size)-3)+right*(half(right,f.Size)-3)),-back})
table.insert(spots,{"open",atY(mid+flat(f.Position-mid).Unit*14),L[1]})
local out={}
for _,sp in ipairs(spots) do
 hum().Health=hum().MaxHealth last=hum().Health table.clear(pend) table.clear(rec)
 for _,m in ipairs(garr()) do local q=m.HumanoidRootPart.Position rec[m]={sw=0,hit=0,n=0,inside=0,path=0,late=0,prev=q} end
 hrp().CFrame=CFrame.lookAt(sp[2],sp[2]+flat(sp[3])) t0=os.clock() local ns=0
 while os.clock()-t0<8 do local sample=os.clock()-t0>=ns if sample then ns+=0.2 end
  for m,e in pairs(rec) do local q=m.HumanoidRootPart.Position if e.first then e.path+=flat(q-e.prev).Magnitude end if os.clock()-t0>=4 then e.late+=flat(q-e.prev).Magnitude end e.prev=q if sample then e.n+=1 if inFoot(q) then e.inside+=1 end end end RunService.Heartbeat:Wait() end
 local row={at=sp[1],drift=R(flat(hrp().Position-sp[2]).Magnitude),g={}} 
 for _,m in ipairs(garr()) do local e=rec[m] table.insert(row.g,{m.Name:sub(-1),e.sw,e.hit,e.first and R(e.first) or -1,R(flat(e.prev-hrp().Position).Magnitude),math.floor(e.inside/math.max(e.n,1)*100),R(e.path),R(e.late)}) end
 table.insert(out,row) end
conn:Disconnect() h:Disconnect() local t={} for _,r in ipairs(out) do local g={} for _,v in ipairs(r.g) do table.insert(g,"g"..table.concat(v," ")) end table.insert(t,r.at.." d"..r.drift.." | "..table.concat(g," | ")) end
return table.concat(t,"; ").." ;; kind="..tostring(P:GetAttribute("SiegeKind"))'''))
buff()
say("kill", C('local t=attack(30) task.wait(2) return tostring(t)'))
say("overlap", C(PRE + '''task.wait(0.5) local o={} local f=plot(10).Floor local top=f.Position.Y+f.Size.Y/2
local params=OverlapParams.new() params.FilterType=Enum.RaycastFilterType.Include params.FilterDescendantsInstances=sts()
local function inside(s,q) local l=s.CFrame:PointToObjectSpace(q) local h=s.Size/2
 if s:IsA("Part") and s.Shape==Enum.PartType.Cylinder then return math.abs(l.X)<h.X-0.02 and (l.Y/h.Y)^2+(l.Z/h.Z)^2<0.995 end
 return math.abs(l.X)<h.X-0.02 and math.abs(l.Y)<h.Y-0.02 and math.abs(l.Z)<h.Z-0.02 end
for _,m in ipairs(garr()) do local low,parts,math_,api=math.huge,0,0,0
 for _,p in ipairs(m:GetDescendants()) do if p:IsA("BasePart") and p.Transparency<0.9 and not p:FindFirstAncestor("Weapon") then parts+=1
  local c,s=p.CFrame,p.Size low=math.min(low,p.Position.Y-(math.abs(c.RightVector.Y)*s.X+math.abs(c.UpVector.Y)*s.Y+math.abs(c.LookVector.Y)*s.Z)/2)
  local hit=false for i=0,6 do for j=0,6 do for k=0,6 do local q=c:PointToWorldSpace(s*Vector3.new(i/6-0.5,j/6-0.5,k/6-0.5)) for _,st in ipairs(sts()) do if inside(st,q) then hit=true end end end end end
  if hit then math_+=1 end if #workspace:GetPartsInPart(p,params)>0 then api+=1 end end end
 local t=m:FindFirstChild("UpperTorso") table.insert(o,{id=m.Name:sub(-6),parts=parts,inStandMath=math_,inStandApi=api,low=R(low-top),tilt=math.floor(math.deg(math.acos(math.clamp(t.CFrame.UpVector.Y,-1,1))))}) end
local s=sts()[1] return J({g=o,shape=s:IsA("Part") and s.Shape.Name or s.ClassName,canQuery=s.CanQuery,standTopAboveFloor=R(s.Position.Y-top)})'''))
for side, fn in (("server", S), ("client", C)):
    say("errors_" + side, fn('''local o,seen={},{} for _,e in ipairs(game:GetService("LogService"):GetLogHistory()) do if e.messageType==Enum.MessageType.MessageError and not e.message:find("ContentId") then
local k=e.message:sub(1,160) if not seen[k] then seen[k]=true table.insert(o,k) end end end return #o.." :: "..table.concat(o," | ",1,math.min(5,#o))'''))
tool("start_stop_play", is_start=False)

#== hard
ATTR = r'''local function dump(t) local x={} for k,v in pairs(t:GetAttributes()) do x[k]=tostring(v) end return x end
local function TOOLS() local w={} for _,c in ipairs({ch() or workspace,P.Backpack}) do for _,t in ipairs(c:GetChildren()) do if t:IsA("Tool") then w[t.Name]=dump(t) end end end return w end
'''
FIGHT = r'''local function fightLog(n,limit,stepOut)
local ev=remote("BuddySwing") local atk=remote("Attack") local t0=os.clock()
local swingBy,fell,swings,lastSwing,stepUntil,deathT,hpMin={},{},0,-9,-9,nil,math.huge
local conn=ev.OnClientEvent:Connect(function(m) swings+=1 swingBy[m.Name]=(swingBy[m.Name] or 0)+1 lastSwing=os.clock() if stepOut then stepUntil=os.clock()+1.2 end end)
local function alive(m) local h=m:FindFirstChildOfClass("Humanoid") return m:FindFirstChild("HumanoidRootPart")~=nil and CS:HasTag(m,"FieldEnemy") and (not h or h.Health>0) end
local function markFell() for _,m in ipairs(garr()) do if fell[m.Name]==nil and not alive(m) then fell[m.Name]=math.floor((os.clock()-t0)*10)/10 end end end
while os.clock()-t0<limit do
 local r=hrp() if not r or not hum() or hum().Health<=0 then deathT=math.floor((os.clock()-t0)*10)/10 break end
 hpMin=math.min(hpMin,hum().Health) markFell()
 local best,bd for _,m in ipairs(CS:GetTagged("FieldEnemy")) do if m.Name:sub(1,9)=="Garrison_" and m:FindFirstChild("HumanoidRootPart") then local d=(m.HumanoidRootPart.Position-r.Position).Magnitude if not bd or d<bd then best,bd=m,d end end end
 if not best then break end
 local bp=best.HumanoidRootPart.Position local dir=flat(bp-r.Position).Unit
 if stepOut and os.clock()<stepUntil then local away=flat(r.Position-bp) if away.Magnitude>0.5 then away=away.Unit else away=-dir end
  r.CFrame=CFrame.lookAt(bp+away*12,bp) task.wait(0.1)
 elseif bd>7 then r.CFrame=CFrame.lookAt(bp-dir*5,bp-dir*5+dir) atk:FireServer(dir) task.wait(0.45)
 else r.CFrame=CFrame.lookAt(r.Position,r.Position+dir) atk:FireServer(dir) task.wait(0.45) end
end
markFell() conn:Disconnect()
return J({fell=fell,dead=deathT,hpEnd=hum() and hum().Health,hpMin=(hpMin==math.huge) and -1 or hpMin,swings=swings,swingBy=swingBy,t=math.floor((os.clock()-t0)*10)/10})
end
'''
WEAP = r'''local function sts(n) local t={} for i=1,4 do local s=plot(n):FindFirstChild("Stand"..i) if s then table.insert(t,s) end end return t end
local function gap(s,q) local l=s.CFrame:PointToObjectSpace(q) local h=s.Size/2
 if s:IsA("Part") and s.Shape==Enum.PartType.Cylinder then local rr=(l.Y/h.Y)^2+(l.Z/h.Z)^2
  if math.abs(l.X)<h.X and rr<1 then return -math.min(h.X-math.abs(l.X),(1-math.sqrt(rr))*math.min(h.Y,h.Z)) end
  local dx=math.max(math.abs(l.X)-h.X,0) local dr=math.max(math.sqrt(rr)-1,0)*math.min(h.Y,h.Z) return math.sqrt(dx*dx+dr*dr) end
 local d1,d2,d3=math.abs(l.X)-h.X,math.abs(l.Y)-h.Y,math.abs(l.Z)-h.Z
 if d1<0 and d2<0 and d3<0 then return -math.min(-d1,-d2,-d3) end
 return math.sqrt(math.max(d1,0)^2+math.max(d2,0)^2+math.max(d3,0)^2) end
local function weap(m,n) local parts,cnt,dep,gp=0,0,0,math.huge
 for _,p in ipairs(m:GetDescendants()) do if p:IsA("BasePart") and p.Transparency<0.9 and p:FindFirstAncestor("Weapon") then parts+=1
  local hit=false local c,s=p.CFrame,p.Size
  for i=0,4 do for j=0,4 do for k=0,4 do local q=c:PointToWorldSpace(s*Vector3.new(i/4-0.5,j/4-0.5,k/4-0.5))
   for _,st in ipairs(sts(n)) do local g=gap(st,q) if g<0 then hit=true if -g>dep then dep=-g end elseif g<gp then gp=g end end end end end
  if hit then cnt+=1 end end end
 return {parts=parts,inside=cnt,depth=math.floor(dep*100)/100,gap=(gp==math.huge) and -1 or math.floor(gp*100)/100} end
'''
WSHOT = r'''freeCam() local m=garr()[1] local r=m.HumanoidRootPart local best,bd
for _,st in ipairs(sts(CITYN)) do local d=(st.Position-r.Position).Magnitude if not bd or d<bd then best,bd=st,d end end
frame((r.Position+best.Position)/2,r.CFrame.RightVector,{0,180,35,145,-35,215,90,270},13,5,{garr()[1],garr()[2]}) task.wait(0.8) return "ok"
'''
STAR = r'''freeCam() local m=garr()[IDX] local h=m:FindFirstChild("Head") local b=m:FindFirstChild("StealDizzy",true)
local info={m=m.Name,down=tostring(m:GetAttribute("Down")),bb=b and b.ClassName or "none",en=b and tostring(b.Enabled) or "-",sy=b and tostring(b.StudsOffset) or "-",sz=b and tostring(b.Size) or "-"}
frame(h.Position,m.HumanoidRootPart.CFrame.RightVector,{0,180},9,2,{m}) task.wait(0.8)
return J(info)..evidence({m})'''
ERRS = '''for side, fn in (("server", S), ("client", C)):
    say("errors_" + side, fn(\'\'\'local o,seen={},{} for _,e in ipairs(game:GetService("LogService"):GetLogHistory()) do if e.messageType==Enum.MessageType.MessageError and not e.message:find("ContentId") then
local k=e.message:sub(1,160) if not seen[k] then seen[k]=true table.insert(o,k) end end end return #o.." :: "..table.concat(o," | ",1,math.min(5,#o))\'\'\'))
'''
def hardSiege(n, label, stepOut=False):
    say("restore" + label, S('local h=hum() local b=h.Health h.Health=h.MaxHealth return J({before=b,max=h.MaxHealth})'))
    approach(n)
    E(1100)
    time.sleep(0.4)
    C('freeCam() return 1')
    say("start" + label, S('return J({kind=P:GetAttribute("SiegeKind"),hp=hum().Health,max=hum().MaxHealth,garr=#garr(),stands=#stands(' + str(n) + ')})'))
    say("fight" + label, C(FIGHT + 'freeCam() return fightLog(' + str(n) + ',30,' + ('true' if stepOut else 'false') + ')'))
    say("end" + label, S('return J({kind=P:GetAttribute("SiegeKind"),hp=hum() and hum().Health,garr=#garr(),carried=#carried()})'))
play()
say("attr", C(ATTR + 'return J({player=dump(P),char=ch() and dump(ch()) or {},tools=TOOLS(),maxHp=hum() and hum().MaxHealth,hp=hum() and hum().Health})'))
T3 = json.loads(S('local o={} for _,p in ipairs(workspace.World:GetChildren()) do if p.Name:match("^Plot%d%d$") and tostring(p:GetAttribute("OwnerName")):find("強") then table.insert(o,tonumber(p.Name:sub(5))) end end return J(o)'))
say("tier3", T3)
A = T3[0] if T3 else 10
B = T3[1] if len(T3) > 1 else A
hardSiege(A, "1")
hide()
for i in (1, 2):
    say("star" + str(i - 1), C(STAR.replace("IDX", str(i))))
    snap("siege3-star-" + str(i - 1))
say("weap", C(WEAP + 'return J({g1=weap(garr()[1],' + str(A) + '),g2=weap(garr()[2],' + str(A) + ')})'))
say("weapshot", C((WEAP + WSHOT).replace("CITYN", str(A))))
snap("siege3-weapon-stand")
if len(T3) < 2:
    time.sleep(62)
hardSiege(B, "2")
time.sleep(62)
hardSiege(A, "3s", True)
say("hp_final", S('return J({hp=hum() and hum().Health,max=hum() and hum().MaxHealth})'))
exec(ERRS)
tool("start_stop_play", is_start=False)

#== portrait
PRECT = r'''local vp=workspace.CurrentCamera.ViewportSize local rs={}
local function add(nm,g) if g and g:IsA("GuiObject") and shows(g) then table.insert(rs,{nm,g}) end end
add("siege",P.PlayerGui.SiegeUi.Siege)
for _,d in ipairs(P.PlayerGui:GetDescendants()) do local k=d.Name if k:find("Notice") or k=="Target" or k=="Coins" or k:find("Event") or k:find("World") or k:find("Attack") or k:find("Skill") or k:find("Jump") then add(k,d) end end
local rl,ov,off={},{},{}
for i,a in ipairs(rs) do local p,s=a[2].AbsolutePosition,a[2].AbsoluteSize
 table.insert(rl,string.format("%s %.0f,%.0f %.0fx%.0f",a[1],p.X,p.Y,s.X,s.Y))
 if p.X<0 or p.Y<0 or p.X+s.X>vp.X or p.Y+s.Y>vp.Y then table.insert(off,a[1]) end
 for k=i+1,#rs do local b=rs[k] if not b[2]:IsDescendantOf(a[2]) and not a[2]:IsDescendantOf(b[2]) then local q,t=b[2].AbsolutePosition,b[2].AbsoluteSize
  if p.X<q.X+t.X and q.X<p.X+s.X and p.Y<q.Y+t.Y and q.Y<p.Y+s.Y then table.insert(ov,a[1].."x"..b[1]) end end end end
local l=P.PlayerGui.SiegeUi.Siege:FindFirstChildWhichIsA("TextLabel",true)
return J({vp=tostring(vp),rects=rl,overlap=ov,offscreen=off,line=l and l.Text or "none"})'''
PFIGHT = r'''local t0=os.clock() while #garr()==0 and os.clock()-t0<5 do task.wait(0.2) end
local m=garr()[1] if not m then return "no garrison" end local r=hrp() local dir=flat(m.HumanoidRootPart.Position-r.Position).Unit
r.CFrame=CFrame.lookAt(m.HumanoidRootPart.Position-dir*6,m.HumanoidRootPart.Position) for _=1,3 do remote("Attack"):FireServer(dir) task.wait(0.5) end
local mid,c=Vector3.zero,0 for _,g in ipairs(garr()) do mid+=g.HumanoidRootPart.Position c+=1 end
frame((mid/c+r.Position)/2,r.CFrame.RightVector,{0,180,35,145,-35,215,90,270},15,7) task.wait(0.3)
'''
play()
buff()
say("dev", C('''local sv=game:GetService("StudioDeviceSimulatorService") local R=settings().Rendering local cur=sv:GetDeviceAsync() workspace:SetAttribute("QaPrev",cur)
return J({cur=cur,q=tostring(R.QualityLevel),eq=tostring(R.EditQualityLevel)})'''))
say("setdev", C('''local sv=game:GetService("StudioDeviceSimulatorService") sv:SetDeviceAsync("iphone_14") task.wait(0.3)
local before=sv:GetOrientationAsync() workspace:SetAttribute("QaOrient",before.Name)
sv:SetOrientationAsync(Enum.ScreenOrientation.Portrait) task.wait(1.5)
return J({before=before.Name,now=sv:GetOrientationAsync().Name,vp=tostring(workspace.CurrentCamera.ViewportSize)})'''))
buff()
hide()
approach(10)
snap("siege3-portrait-prompt")
say("prompt", C('return evidence({})'))
E(1100)
time.sleep(0.4)
say("fight", C(PFIGHT + PRECT))
snap("siege3-portrait-fight")
say("restore", C('''local sv=game:GetService("StudioDeviceSimulatorService") local prev=workspace:GetAttribute("QaPrev") freeCam()
local o=workspace:GetAttribute("QaOrient") if o and sv:GetOrientationAsync().Name~=o then pcall(function() sv:SetOrientationAsync(Enum.ScreenOrientation[o]) end) end
if prev=="default" then sv:StopSimulationAsync() else sv:SetDeviceAsync(prev) end task.wait(1) local R=settings().Rendering
return J({dev=sv:GetDeviceAsync(),q=tostring(R.QualityLevel),eq=tostring(R.EditQualityLevel),vp=tostring(workspace.CurrentCamera.ViewportSize)})'''))
tool("start_stop_play", is_start=False)

#== redo
HEAD = open(str(ROOT / "tools/qa-siege-phases.py"), encoding="utf-8").read().split("#" + "== hard\n")[1].split("\nplay()\n")[0]
exec(HEAD)
def rep(src, old, new):
    assert src.count(old) == 1, old
    return src.replace(old, new)
FIGHT2 = rep(FIGHT, "local swingBy,fell,", "local kinds,lastK,maxFar={},nil,0 local swingBy,fell,")
FIGHT2 = rep(FIGHT2, "hpMin=math.min(hpMin,hum().Health) markFell()", "hpMin=math.min(hpMin,hum().Health) markFell() local kk=tostring(P:GetAttribute('SiegeKind')) if kk~=lastK then lastK=kk table.insert(kinds,kk..'@'..string.format('%.1f',os.clock()-t0)) end local st=plot(n):FindFirstChild('Stand1') if st then maxFar=math.max(maxFar,flat(r.Position-st.Position).Magnitude) end")
FIGHT2 = rep(FIGHT2, "return J({fell=fell,", "return J({kinds=kinds,maxFar=math.floor(maxFar*10)/10,fell=fell,")
def hardSiege2(n, label, stepOut=False):
    say("restore" + label, S('local h=hum() local b=h.Health h.Health=h.MaxHealth return J({before=b,max=h.MaxHealth})'))
    approach(n)
    E(1100)
    time.sleep(0.4)
    C('freeCam() return 1')
    say("start" + label, S('return J({kind=P:GetAttribute("SiegeKind"),hp=hum().Health,garr=#garr(),stands=#stands(' + str(n) + ')})'))
    say("fight" + label, C(FIGHT2 + 'freeCam() return fightLog(' + str(n) + ',30,' + ('true' if stepOut else 'false') + ')'))
    say("end" + label, S('return J({kind=P:GetAttribute("SiegeKind"),hp=hum() and hum().Health,garr=#garr(),carried=#carried()})'))
play()
T3 = json.loads(S('local o={} for _,p in ipairs(workspace.World:GetChildren()) do if p.Name:match("^Plot%d%d$") and tostring(p:GetAttribute("OwnerName")):find("強") then table.insert(o,tonumber(p.Name:sub(5))) end end return J(o)'))
A = T3[0] if T3 else 10
B = T3[1] if len(T3) > 1 else A
hardSiege(A, "1")
hide()
for i in (1, 2):
    say("star" + str(i - 1), C(STAR.replace("IDX", str(i))))
    snap("siege3-star-" + str(i - 1))
say("weap", C(WEAP + 'return J({g1=weap(garr()[1],' + str(A) + '),g2=weap(garr()[2],' + str(A) + ')})'))
say("weapshot", C((WEAP + WSHOT).replace("CITYN", str(A))))
snap("siege3-weapon-stand")
hardSiege2(B, "3s", True)
say("hp_final", S('return J({hp=hum() and hum().Health,max=hum() and hum().MaxHealth})'))
exec(ERRS)
tool("start_stop_play", is_start=False)

#== portrait2
PORT = open(str(ROOT / "tools/qa-siege-phases.py"), encoding="utf-8").read().split("#" + "== portrait\n")[1].split("#" + "== ")[0]
ANCHOR = 'E(1100)\ntime.sleep(0.4)\nsay("fight"'
assert PORT.count(ANCHOR) == 1
PORT2 = PORT.replace(ANCHOR, 'for _k in range(3):\n    E(1500)\n    time.sleep(0.6)\n    if int(S("return #garr()")) > 0: break\nsay("fight"')
exec(PORT2)
#== close
def enter(n):
    """strong gates run locked 30 s / open 15 s and throw visitors out on locking: walk in right after an opening"""
    S(f'local g=plot({n}).Gate:GetPivot().Position local c=plot({n}).Floor.Position ch():PivotTo(CFrame.new(g+flat(g-c).Unit*25+Vector3.new(0,4,0))) return 1')
    say("enter", S(f'''local t0=os.clock() local function k() return plot({n}):GetAttribute("GateKind") end
while k()~="locked" and os.clock()-t0<40 do task.wait(0.1) end while k()=="locked" and os.clock()-t0<80 do task.wait(0.1) end
local m=stands({n})[1] ch():PivotTo(front(m,6)+Vector3.new(0,0.5,0)) workspace:SetAttribute("QaGen",m:GetAttribute("GeneralUid")) return J({{gate=k(),t=os.clock()-t0}})'''))
CLOSE = r'''local m=garr()[IDX] if not m then return "gone" end local tgt=m.TARGET if tgt:IsA("Model") or tgt:IsA("Accessory") or tgt:IsA("Folder") then tgt=tgt:FindFirstChildWhichIsA("BasePart",true) end
for _,d in ipairs(ch():GetDescendants()) do if d:IsA("BasePart") or d:IsA("Decal") then d.LocalTransparencyModifier=1 end end
local p=tgt.Position local s,bd for _,q in ipairs(plot(10):GetChildren()) do if q.Name:match("^Stand%d") then local d=flat(p-q.Position).Magnitude if not bd or d<bd then s,bd=q,d end end end
workspace.CurrentCamera.FieldOfView=FOV frame(p+Vector3.new(0,LIFT,0),flat(p-s.Position),{0,30,-30,60,-60,90,-90},9,HH,{m}) task.wait(0.35)
local hd=m.Head local dz=hd:FindFirstChild("StealDizzy") local v=workspace.CurrentCamera:WorldToViewportPoint(hd.Position) local st=dz and dz:FindFirstChild("Star1")
return J({n=m.Name,down=CS:HasTag(m,"GarrisonDown"),stars=dz~=nil,head=string.format("%d,%d",v.X,v.Y),star=st and string.format("%d,%d",st.AbsolutePosition.X,st.AbsolutePosition.Y),floorGap=math.floor((p.Y-plot(10).Floor.Position.Y-plot(10).Floor.Size.Y/2)*100)/100,kind=P:GetAttribute("SiegeKind")})'''
def close(name, idx, target, fov, lift, h):
    say(name, C(CLOSE.replace("IDX", str(idx)).replace("TARGET", target).replace("FOV", str(fov)).replace("LIFT", str(lift)).replace("HH", str(h))))
    snap(name)
play()
buff()
marker()
enter(10)
E(1100)
say("kind", S('return tostring(P:GetAttribute("SiegeKind"))'))
kill()
hide()
close("siege4-star-0", 1, "Head", 32, 0.6, 2)
close("siege4-star-1", 2, "Head", 32, 0.6, 2)
close("siege4-body-0", 1, "HumanoidRootPart", 55, 0, 5)
close("siege4-body-1", 2, "HumanoidRootPart", 55, 0, 5)
tool("start_stop_play", is_start=False)
#== touch
exec((ROOT / "tools/qa-siege-phases.py").read_text(encoding="utf-8").split("#=" + "= close\n")[1].split("CLOSE" + " = ")[0])
def D(code): return tool("execute_luau", datamodel_type="Edit", code='local sv=game:GetService("StudioDeviceSimulatorService") ' + code)
time.sleep(3)
prev = D('return tostring(sv:GetDeviceAsync()).."|"..sv:GetOrientationAsync().Name')
say("device", prev)
try:
    D('sv:SetDeviceAsync("iphone_14") task.wait(0.5) sv:SetOrientationAsync(Enum.ScreenOrientation.Portrait) task.wait(1) return 1')
    play()
    buff()
    C('local g=Instance.new("ScreenGui") g.Name="QaMark" g.IgnoreGuiInset=true g.ScreenInsets=Enum.ScreenInsets.None g.DisplayOrder=999 local f=Instance.new("Frame",g) f.Size=UDim2.fromScale(1,1) f.BorderSizePixel=0 f.BackgroundColor3=Color3.new(1,0,1) g.Parent=P.PlayerGui task.wait(1) return 1')
    snap("siege4-mark-phone")
    C('P.PlayerGui.QaMark:Destroy() return 1')
    C('''task.spawn(function() while true do for _,n in ipairs({"TutorialUi","DailyUi"}) do local g=P.PlayerGui:FindFirstChild(n) if g then g.Enabled=false end end P:SetAttribute("DailyOpen",false) P:SetAttribute("FieldInputLocked",false) task.wait(0.1) end end) return 1''')  # the daily panel opens late and covers the prompt
    enter(12)
    where = C('''task.wait(1.5) local uid=workspace:GetAttribute("QaGen") local m for _,x in ipairs(stands(12)) do if x:GetAttribute("GeneralUid")==uid then m=x end end if not m then return "no general" end
local r=m.HumanoidRootPart local me=hrp().Position hold(CFrame.lookAt(me+flat(me-r.Position).Unit*7+Vector3.new(0,5,0),r.Position)) local p=promptOf(m)
_G.qa={} p.PromptButtonHoldBegan:Connect(function() table.insert(_G.qa,"began") end) p.Triggered:Connect(function() table.insert(_G.qa,"triggered") end) p.PromptButtonHoldEnded:Connect(function() table.insert(_G.qa,"ended") end) task.wait(0.6)
local inset=game:GetService("GuiService"):GetGuiInset() local o={} for _,g in ipairs(P.PlayerGui.ProximityPrompts:GetChildren()) do for _,f in ipairs(g:GetDescendants()) do if f:IsA("GuiButton") and shows(f) then local c=f.AbsolutePosition+f.AbsoluteSize/2 table.insert(o,{x=math.floor(c.X),y=math.floor(c.Y),w=math.floor(f.AbsoluteSize.X)}) end end end
local v=workspace.CurrentCamera:WorldToScreenPoint(r.Position) return J({o=o,inset=inset.Y,gen={math.floor(v.X),math.floor(v.Y)},vp=tostring(workspace.CurrentCamera.ViewportSize),gate=plot(12):GetAttribute("GateKind"),touch=game:GetService("UserInputService").TouchEnabled})''')
    say("prompt", where)
    snap("siege4-phone-prompt")
    try:
        w = json.loads(where)
        for dy in (58, 0, 29):
            x, y = w["gen"][0], w["gen"][1] + dy
            tool("user_mouse_input", datamodel_type="Client", actions=[dict(action="moveTo", x=x, y=y), dict(action="mouseButtonDown", mouse_button="left", x=x, y=y),
                dict(action="wait", wait_time_ms=850), dict(action="mouseButtonUp", mouse_button="left", x=x, y=y)])
            r = C('task.wait(0.3) return J({kind=tostring(P:GetAttribute("SiegeKind")),ev=_G.qa,last=game:GetService("UserInputService"):GetLastInputType().Name})')
            say(f"press y+{dy}", r)
            if '"fight"' in r: break
    except Exception as e: say("press_error", e)
    time.sleep(0.5)
    say("touch_result", C('return J({kind=tostring(P:GetAttribute("SiegeKind")),ev=_G.qa,gate=plot(12):GetAttribute("GateKind")})'))
    if "fight" not in S('return tostring(P:GetAttribute("SiegeKind"))'):
        E(900)
        say("key_first", C('return J({kind=tostring(P:GetAttribute("SiegeKind")),ev=_G.qa})'))
        E(900)
        say("key_result", C('return J({kind=tostring(P:GetAttribute("SiegeKind")),ev=_G.qa,gate=plot(12):GetAttribute("GateKind"),at=tostring(hrp().Position)})'))
    buff()
    time.sleep(1.5)
    C('freeCam() return 1')
    time.sleep(0.6)
    snap("siege4-phone-fight")
finally:
    tool("start_stop_play", is_start=False)
    time.sleep(3)
    dev, ori = prev.strip().split("|")[0].split()[-1], prev.strip().split("|")[1].split()[0]
    say("restored", D(f'pcall(function() sv:SetOrientationAsync(Enum.ScreenOrientation.{ori}) end) ' + ('sv:StopSimulationAsync()' if dev == "default" else f'sv:SetDeviceAsync("{dev}")') + ' task.wait(1) return tostring(sv:GetDeviceAsync()).."|"..sv:GetOrientationAsync().Name'))
#== close5
def enter(n):
    S(f'local g=plot({n}).Gate:GetPivot().Position local c=plot({n}).Floor.Position ch():PivotTo(CFrame.new(g+flat(g-c).Unit*25+Vector3.new(0,4,0))) return 1')
    say("enter", S(f'''local t0=os.clock() local function k() return plot({n}):GetAttribute("GateKind") end
while k()~="locked" and os.clock()-t0<40 do task.wait(0.1) end while k()=="locked" and os.clock()-t0<80 do task.wait(0.1) end
local m=stands({n})[1] ch():PivotTo(front(m,6)+Vector3.new(0,0.5,0)) workspace:SetAttribute("QaGen",m:GetAttribute("GeneralUid")) return J({{gate=k(),t=os.clock()-t0}})'''))
KIT = r'''local function q6set(i,k,v) local r=_G.q6 or {} _G.q6=r table.insert(r,{i,k,i[k]}) i[k]=v end
local function q6undo() local r=_G.q6 or {} for j=#r,1,-1 do local e=r[j] pcall(function() e[1][e[2]]=e[3] end) end _G.q6={} return #r end
local function q6thaw() if _G.q6fz then _G.q6fz:Disconnect() _G.q6fz=nil end end
local function q6parts(m) local t={} for _,d in ipairs(m:GetDescendants()) do if d:IsA("BasePart") and d.Transparency<0.9 then table.insert(t,d) end end return t end
local function q6pts(p) local o={p.Position} for _,a in ipairs({-1,1}) do for _,b in ipairs({-1,1}) do for _,c in ipairs({-1,1}) do table.insert(o,p.CFrame:PointToWorldSpace(p.Size/2*Vector3.new(a,b,c))) end end end return o end
local function q6isW(d) return d.Name=="Weapon" or d:FindFirstAncestor("Weapon")~=nil end
local function q6quiet(m,eff)
	if eff then for _,d in ipairs(m:GetDescendants()) do if (d:IsA("ParticleEmitter") or d:IsA("Beam") or d:IsA("Trail") or d:IsA("Highlight")) and d.Enabled then q6set(d,"Enabled",false) end end end
	for _,sg in ipairs(P.PlayerGui:GetChildren()) do if sg:IsA("ScreenGui") and sg.Enabled then q6set(sg,"Enabled",false) end end
	for _,d in ipairs(ch():GetDescendants()) do if d:IsA("BasePart") or d:IsA("Decal") then q6set(d,"LocalTransparencyModifier",1) end end
end
local function q6freeze(m)
	local root=m:FindFirstChild("HumanoidRootPart") local cf=m:GetPivot()
	q6thaw() q6set(root,"Anchored",true)
	_G.q6fz=RunService.RenderStepped:Connect(function() m:PivotTo(cf) end)
end
local function q6stands() local t={} for _,q in ipairs(plot(10):GetChildren()) do if q.Name:match("^Stand%d") and q:IsA("BasePart") then table.insert(t,q) end end return t end
local function q6depth(sts,m)
	local o={body=0,weapon=0,bodyWho="",weaponWho=""}
	for _,d in ipairs(q6parts(m)) do local w=q6isW(d)
		for _,p in ipairs(q6pts(d)) do for _,s in ipairs(sts) do
			local q=s.CFrame:PointToObjectSpace(p) local hx,hy,hz=s.Size.X/2,s.Size.Y/2,s.Size.Z/2
			if math.abs(q.X)<=hx and math.abs(q.Y)<=hy and math.abs(q.Z)<=hz then
				local dep=math.min(hx-math.abs(q.X),hy-math.abs(q.Y),hz-math.abs(q.Z))
				if w and dep>o.weapon then o.weapon=dep o.weaponWho=s.Name..">"..d.Name
				elseif (not w) and dep>o.body then o.body=dep o.bodyWho=s.Name..">"..d.Name end
			end
		end end
	end
	return {body=math.floor(o.body*100)/100,weapon=math.floor(o.weapon*100)/100,bodyWho=o.bodyWho,weaponWho=o.weaponWho}
end
local function q6near(m,sts) local b=math.huge for _,s in ipairs(sts) do b=math.min(b,flat(m.HumanoidRootPart.Position-s.Position).Magnitude) end return math.floor(b*10)/10 end
local function q6box(m) local lo,hi=Vector3.new(1e9,1e9,1e9),Vector3.new(-1e9,-1e9,-1e9)
	for _,p in ipairs(q6parts(m)) do for _,w in ipairs(q6pts(p)) do lo=lo:Min(w) hi=hi:Max(w) end end
	return (lo+hi)/2 end
local function q6hit(from,to,ex)
	local list={} for _,e in ipairs(ex) do table.insert(list,e) end
	local params=RaycastParams.new() params.FilterType=Enum.RaycastFilterType.Exclude
	for _=1,12 do params.FilterDescendantsInstances=list
		local h=workspace:Raycast(from,to-from,params) if not h then return nil end if (h.Position-to).Magnitude<0.6 then return nil end
		if h.Instance.Transparency>0.7 or h.Instance.Name:lower():find('helmet') then table.insert(list,h.Instance) else return h.Instance.Name end
	end return nil end
local function q6fit(m,cam)
	local vp=cam.ViewportSize local x0,y0,x1,y1=1e9,1e9,-1e9,-1e9 local behind=false local nw=0
	local ex={m,ch()}
	for _,p in ipairs(q6parts(m)) do for _,w in ipairs(q6pts(p)) do local v=cam:WorldToViewportPoint(w)
		if v.Z<=0 then behind=true end
		x0=math.min(x0,v.X) y0=math.min(y0,v.Y) x1=math.max(x1,v.X) y1=math.max(y1,v.Y) end end
	local inside=(not behind) and x0>=0 and y0>=0 and x1<=vp.X and y1<=vp.Y
	local probes={}
	local hd=m:FindFirstChild("Head") if hd then table.insert(probes,hd.Position) end
	for _,n in ipairs({"LeftFoot","RightFoot"}) do local f=m:FindFirstChild(n) if f then table.insert(probes,f.Position-Vector3.new(0,f.Size.Y/2,0)) end end
	for _,p in ipairs(q6parts(m)) do if q6isW(p) then nw+=1 for _,w in ipairs(q6pts(p)) do table.insert(probes,w) end end end
	local blk={} local nb=0
	for _,q in ipairs(probes) do local r=q6hit(cam.CFrame.Position,q,ex) if r then nb+=1 blk[r]=true end end
	local bl={} for k in pairs(blk) do table.insert(bl,k) end
	return {ok=inside and nb==0,inside=inside,nb=nb,blk=bl,box={math.floor(x0),math.floor(y0),math.floor(x1),math.floor(y1)},vp={vp.X,vp.Y},weaponParts=nw}
end
local function q6shoot(m,dirv,elev,dist)
	local cam=workspace.CurrentCamera cam.CameraType=Enum.CameraType.Scriptable
	local c=q6box(m) local e=math.rad(elev) local last local lr
	for _,fov in ipairs({50,60,70,80,90}) do cam.FieldOfView=fov
		for _,yaw in ipairs({0,15,-15,30,-30,45,-45}) do
			local d=CFrame.Angles(0,math.rad(yaw),0):VectorToWorldSpace(dirv)
			local cf=CFrame.lookAt(c+d*(dist*math.cos(e))+Vector3.new(0,dist*math.sin(e),0),c)
			cam.CFrame=cf
			local r=q6fit(m,cam) r.fov=fov r.yaw=yaw r.elev=elev
			if r.ok then hold(cf) return r end
			last=cf lr=r
		end
	end
	hold(last) return lr
end
if not _G.q6rule then _G.q6rule=RunService.RenderStepped:Connect(function() for _,n in ipairs({"TutorialUi","DailyUi"}) do local g=P.PlayerGui:FindFirstChild(n) if g then g.Enabled=false end end end) end
'''
RULE = "local t=P.PlayerGui:FindFirstChild(\"TutorialUi\") local d=P.PlayerGui:FindFirstChild(\"DailyUi\") return J({tut=t and t.Enabled,daily=d and d.Enabled,rule=_G.q6rule~=nil})"
UNDO = "q6thaw() local n=q6undo() freeCam() return J({undone=n})"
FRONT = "flat(m.HumanoidRootPart.CFrame.LookVector).Unit"
SIDE = "flat(m.HumanoidRootPart.CFrame.RightVector).Unit"
SHOT = r'''local i=@I@ local m=garr()[i] q6thaw() q6quiet(m,@EFF@) if @FZ@ then q6freeze(m) end
local r=q6shoot(m,@DIR@,@ELEV@,8) task.wait(0.35)
local tg=P.PlayerGui:FindFirstChild("TutorialUi") local dg=P.PlayerGui:FindFirstChild("DailyUi")
return J({n=m.Name,fit=r,tut=tg and tg.Enabled,daily=dg and dg.Enabled,ev=evidence({m}),st=q6depth(q6stands(),m),near=q6near(m,q6stands())})'''
SAMPLEB = r'''local i=@I@ local sts=q6stands() local best={body=0,weapon=0} local n=0 local t0=os.clock() local nearMin=1e9
while os.clock()-t0<3 do local m=garr()[i] if m and m:FindFirstChild("HumanoidRootPart") then n+=1 local d=q6depth(sts,m) if d.body>best.body then best.body=d.body best.bodyWho=d.bodyWho end if d.weapon>best.weapon then best.weapon=d.weapon best.weaponWho=d.weaponWho end nearMin=math.min(nearMin,q6near(m,sts)) end task.wait(0.15) end
return J({samples=n,maxBody=best.body,maxBodyWho=best.bodyWho,maxWeapon=best.weapon,maxWeaponWho=best.weaponWho,nearMin=nearMin})'''
DSHOT = r'''local CS=game:GetService("CollectionService") local m for _,g in ipairs(garr()) do if CS:HasTag(g,"GarrisonDown") then m=g break end end
if not m then return J({err="no down"}) end
q6thaw() q6quiet(m,false)
local dz=m.Head:FindFirstChild("StealDizzy") local ns=0 if dz then ns=#dz:GetDescendants() end
local r=q6shoot(m,flat(m.HumanoidRootPart.CFrame.LookVector).Unit,@ELEV@,8) task.wait(0.35)
local tg=P.PlayerGui:FindFirstChild("TutorialUi") local dg=P.PlayerGui:FindFirstChild("DailyUi")
return J({n=m.Name,fit=r,stars=ns,tut=tg and tg.Enabled,daily=dg and dg.Enabled,ev=evidence({m}),st=q6depth(q6stands(),m)})'''
CLOSE = r'''local m=garr()[1] q6thaw() q6undo() freeCam() ch():PivotTo(front(m,8)+Vector3.new(0,0.5,0)) task.wait(0.8) q6freeze(m) task.wait(0.8)
local cam=workspace.CurrentCamera local bbs={}
for _,b in ipairs(m:GetDescendants()) do if b:IsA("BillboardGui") and b.Enabled then
	local ad=b.Adornee local base=(ad and ad:IsA("BasePart")) and ad.CFrame or m:GetPivot()
	local sc=cam:WorldToViewportPoint(base:PointToWorldSpace(b.StudsOffset))
	local x0,y0,x1,y1=1e9,1e9,-1e9,-1e9
	for _,g in ipairs(b:GetDescendants()) do if g:IsA("GuiObject") and g.Visible then
		local px,py=g.Position.X.Offset,g.Position.Y.Offset
		x0=math.min(x0,px) y0=math.min(y0,py) x1=math.max(x1,px+g.Size.X.Offset) y1=math.max(y1,py+g.Size.Y.Offset) end end
	local w,h=x1-x0,y1-y0
	table.insert(bbs,{n=b.Name,x=math.floor(sc.X-w/2),y=math.floor(sc.Y-h/2),w=math.floor(w),h=math.floor(h),z=math.floor(sc.Z)})
end end
local sg=P.PlayerGui:FindFirstChild("SiegeUi") local pill=sg and sg:FindFirstChild("Siege") local pr=nil
if pill then pr={x=pill.AbsolutePosition.X,y=pill.AbsolutePosition.Y,w=pill.AbsoluteSize.X,h=pill.AbsoluteSize.Y,vis=pill.Visible} local l=pill:FindFirstChildWhichIsA("TextLabel",true) pr.t=l and l.Text end
local tg=P.PlayerGui:FindFirstChild("TutorialUi") local dg=P.PlayerGui:FindFirstChild("DailyUi")
return J({bb=bbs,pill=pr,tut=tg and tg.Enabled,daily=dg and dg.Enabled,ev=evidence({m})})'''
DOWN = r'''local CS=game:GetService("CollectionService") local atk=remote("Attack") local t0=os.clock() local got
while os.clock()-t0<40 do
	for _,g in ipairs(garr()) do if CS:HasTag(g,"GarrisonDown") then got=g.Name break end end
	if got then break end
	local r=hrp() local best,bd
	for _,m in ipairs(CS:GetTagged("FieldEnemy")) do if m.Name:sub(1,9)=="Garrison_" and m:FindFirstChild("HumanoidRootPart") then local d=(m.HumanoidRootPart.Position-r.Position).Magnitude if not bd or d<bd then best,bd=m,d end end end
	if not best then break end
	local dir=flat(best.HumanoidRootPart.Position-r.Position).Unit
	if bd>7 then r.CFrame=CFrame.lookAt(best.HumanoidRootPart.Position-dir*5,best.HumanoidRootPart.Position-dir*5+dir) else r.CFrame=CFrame.lookAt(r.Position,r.Position+dir) end
	atk:FireServer(dir) task.wait(0.45)
end
return J({down=got,t=os.clock()-t0})'''
def C2(code): return tool("execute_luau", datamodel_type="Client", code=LIB + "\n" + KIT + "\n" + code)
def J2(text):
    i, j = text.find("{"), text.rfind("}")
    return json.loads(text[i:j + 1]) if i >= 0 else {"raw": text[:300]}
def shoot(tag, tmpl, i, dirv, elev, fz, eff):
    code0 = tmpl.replace("@I@", str(i)).replace("@DIR@", dirv).replace("@FZ@", "true" if fz else "false").replace("@EFF@", "true" if eff else "false")
    r = {}
    for k, e in enumerate((0, 8, -6)):
        r = J2(C2(code0.replace("@ELEV@", str(elev + e))))
        fit = r.get("fit", {})
        ev = json.loads(r["ev"]) if isinstance(r.get("ev"), str) else {}
        ok = bool(fit.get("ok")) and not ev.get("big") and r.get("tut") in (False, None) and r.get("daily") in (False, None)
        say(tag, f"try{k} ok={ok} fit={json.dumps(fit, ensure_ascii=False)} big={ev.get('big')} tut={r.get('tut')} daily={r.get('daily')} st={r.get('st')} near={r.get('near')} stars={r.get('stars')}")
        if ok:
            break
    snap(tag)
    C2(UNDO)
    return r
EXTRA = r"""local function q6hideFx(m) local root=m:FindFirstChild("HumanoidRootPart") local c=root and root.Position or m:GetPivot().Position
for _,d in ipairs(workspace:GetDescendants()) do
	if d:IsA("ParticleEmitter") or d:IsA("Beam") or d:IsA("Trail") or d:IsA("Highlight") or d:IsA("PointLight") or d:IsA("SpotLight") or d:IsA("BillboardGui") or d:IsA("ProximityPrompt") then
		local p=d.Parent if d:IsA("BillboardGui") and d.Adornee then p=d.Adornee end
		local pos if p and p:IsA("BasePart") then pos=p.Position elseif p and p:IsA("Attachment") then pos=p.WorldPosition elseif p and p:IsA("Model") then pos=p:GetPivot().Position end
		if pos and (pos-c).Magnitude<40 and d.Enabled then q6set(d,"Enabled",false) end
	end
end end
"""
KIT = KIT + EXTRA
SHOT7 = SHOT.replace("q6quiet(m,@EFF@)", "q6hideFx(m) q6quiet(m,@EFF@)")
DSHOT7 = DSHOT.replace("q6quiet(m,false)", "q6hideFx(m) q6quiet(m,false)")
MEAS = r"""local CS=game:GetService("CollectionService")
local function fl(v) return Vector3.new(v.X,0,v.Z) end
local function isSw(n) local l=n:lower() return (l:find("swing") or l:find("attack") or l:find("strike") or l:find("slash")) ~= nil end
local function isRun(n) local l=n:lower() return (l:find("run") or l:find("walk")) ~= nil end
local function segs(rec,gn,fd,wd)
	local out={} local cur=nil
	for _,row in ipairs(rec) do local s=row.g[gn]
		if s and s[fd]>0.05 then
			if not cur or cur.who~=s[wd] then if cur then table.insert(out,cur) end cur={who=s[wd],t0=row.t,t1=row.t,max=0,air=false,down=false} end
			cur.t1=row.t cur.max=math.max(cur.max,s[fd]) if math.abs(s.vy)>1.5 then cur.air=true end if s.d then cur.down=true end
		elseif cur then table.insert(out,cur) cur=nil end
	end
	if cur then table.insert(out,cur) end
	return out
end
local function fmt(c,kind)
	local tag=c.down and "DOWN" or (c.air and "AIR" or "SETTLE")
	if kind=="W" and c.t1-c.t0<0.45 then tag="SWEEP" end
	return string.format("  %s %s %.1f-%.1f max%.2f %s",kind,c.who,c.t0,c.t1,c.max,tag)
end
function measureRun(secs,mode)
	local sts=q6stands() local t0=os.clock() local rec={}
	local h0=hum() local hp0=h0 and h0.Health or 0 local hpMin=hp0
	local base=ch():GetPivot() local pA=base*CFrame.new(0,0,-5) local pB=base*CFrame.new(0,0,5)
	while os.clock()-t0<secs do
		local t=os.clock()-t0
		if mode=="walk" then local h=hum() if h then h:MoveTo((math.floor(t/2)%2==0) and pA.Position or pB.Position) end end
		local h=hum() if h then hpMin=math.min(hpMin,h.Health) end
		local row={t=t,g={}}
		for _,m in ipairs(garr()) do
			local hr=m:FindFirstChild("HumanoidRootPart") local h2=m:FindFirstChildWhichIsA("Humanoid",true)
			local an=h2 and h2:FindFirstChildOfClass("Animator")
			local names={} if an then for _,tr in ipairs(an:GetPlayingAnimationTracks()) do table.insert(names,tr.Name) end end
			local dep=q6depth(sts,m) local v=hr and hr.AssemblyLinearVelocity or Vector3.zero
			row.g[m.Name]={p=hr and hr.Position or Vector3.zero,vy=v.Y,b=dep.body,bw=dep.bodyWho,w=dep.weapon,ww=dep.weaponWho,d=CS:HasTag(m,"GarrisonDown"),names=names}
		end
		table.insert(rec,row) task.wait(0.1)
	end
	local lines={string.format("MEAS %s %ds hpDrop=%.0f",mode,secs,hp0-hpMin)}
	local gns={} local seen={}
	for _,row in ipairs(rec) do for k in pairs(row.g) do if not seen[k] then seen[k]=true table.insert(gns,k) end end end
	table.sort(gns)
	for _,gn in ipairs(gns) do
		local swings,first,runT,prevS,prevR=0,nil,0,false,false
		local nm={} local seenN={} local p0=nil local jit=0
		for _,row in ipairs(rec) do local s=row.g[gn]
			if s then
				local sw,rn=false,false
				for _,n in ipairs(s.names) do if not seenN[n] then seenN[n]=true table.insert(nm,n) end if isSw(n) then sw=true end if isRun(n) then rn=true end end
				if sw and not prevS then swings+=1 if not first then first=row.t end end
				if rn~=prevR then runT+=1 end
				prevS=sw prevR=rn
				if row.t>=3 and not s.d and math.abs(s.vy)<=1.5 then if not p0 then p0=s.p else jit=math.max(jit,(s.p-p0).Magnitude) end end
			end
		end
		table.insert(lines,string.format("G %s swings=%d first=%s runToggles=%d jit3s=%.2f names=%s",gn,swings,first and string.format("%.1f",first) or "none",runT,jit,table.concat(nm,"/")))
		for _,c in ipairs(segs(rec,gn,"b","bw")) do table.insert(lines,fmt(c,"B")) end
		for _,c in ipairs(segs(rec,gn,"w","ww")) do table.insert(lines,fmt(c,"W")) end
	end
	return table.concat(lines,"\n")
end
"""
POSN = r"""local s1=plot(10):FindFirstChild("Stand1") local s2=plot(10):FindFirstChild("Stand2") local s3=plot(10):FindFirstChild("Stand3")
local F=plot(10).Floor local ft=F.Position.Y+F.Size.Y/2+3
local g1=stands(10)[1] local gd=flat(g1.HumanoidRootPart.Position-s1.Position).Unit
local hd=math.max(s1.Size.X,s1.Size.Z)/2 local k="@K@" local pos
if k=="a" then pos=front(g1,6)+Vector3.new(0,0.5,0)
elseif k=="b" then local mid=(s2.Position+s3.Position)/2 pos=Vector3.new(mid.X,ft,mid.Z)
elseif k=="c" then local q=s1.Position-gd*(hd+4) pos=Vector3.new(q.X,ft,q.Z)
elseif k=="cramp" then local q=s1.Position+gd*(hd+1.5) pos=Vector3.new(q.X,ft,q.Z)
else local bd,best=-1,nil
	for _,sx in ipairs({-1,1}) do for _,sz in ipairs({-1,1}) do
		local q=F.Position+Vector3.new(sx*(F.Size.X/2-3),0,sz*(F.Size.Z/2-3)) local dmin=1e9
		for _,g in ipairs(stands(10)) do dmin=math.min(dmin,(g.HumanoidRootPart.Position-q).Magnitude) end
		if dmin>bd then bd=dmin best=Vector3.new(q.X,ft,q.Z) end
	end end
	pos=best
end
ch():PivotTo(CFrame.lookAt(pos,Vector3.new(s1.Position.X,pos.Y,s1.Position.Z)))
task.wait(0.8) return J({k=k,pos=string.format("%.1f,%.1f,%.1f",pos.X,pos.Y,pos.Z)})
"""
DOWN7 = r"""local CS=game:GetService("CollectionService") local atk=remote("Attack") local t0=os.clock() local before=0 local got
for _,g in ipairs(garr()) do if CS:HasTag(g,"GarrisonDown") then before+=1 end end
while os.clock()-t0<40 do
	local n=0 for _,g in ipairs(garr()) do if CS:HasTag(g,"GarrisonDown") then n+=1 end end
	if n>before then got=true break end
	local r=hrp() local best,bd
	for _,m in ipairs(CS:GetTagged("FieldEnemy")) do if m.Name:sub(1,9)=="Garrison_" and m:FindFirstChild("HumanoidRootPart") and not CS:HasTag(m,"GarrisonDown") then local d=(m.HumanoidRootPart.Position-r.Position).Magnitude if not bd or d<bd then best,bd=m,d end end end
	if not best then break end
	local dir=flat(best.HumanoidRootPart.Position-r.Position).Unit
	if bd>7 then r.CFrame=CFrame.lookAt(best.HumanoidRootPart.Position-dir*5,best.HumanoidRootPart.Position-dir*5+dir) else r.CFrame=CFrame.lookAt(r.Position,r.Position+dir) end
	atk:FireServer(dir) task.wait(0.45)
end
return J({down=got,t=os.clock()-t0})"""
DOWNCHK = r"""local CS=game:GetService("CollectionService") local m for _,g in ipairs(garr()) do if CS:HasTag(g,"GarrisonDown") then m=g break end end
if not m then return J({err="no down"}) end
local p=promptOf(m) local F=plot(10).Floor local q=m.HumanoidRootPart.Position
local inside=math.abs(q.X-F.Position.X)<F.Size.X/2 and math.abs(q.Z-F.Position.Z)<F.Size.Z/2 and q.Y>F.Position.Y
return J({n=m.Name,prompt=p and p.ActionText or "none",on=p and p.Enabled or false,inside=inside,y=math.floor(q.Y*10)/10,fy=F.Position.Y})"""

try:
    play()
    buff()
    say("rule", C2(RULE))
    enter(10)
    E(1100)
    time.sleep(0.4)
    C2("freeCam() return 1")
    say("kind", S('return tostring(P:GetAttribute("SiegeKind"))'))
    hide()
    def pos(k): say("pos_" + k, C2(POSN.replace("@K@", k)))
    def meas(secs, mode): print(C2(MEAS + "\nreturn measureRun(%d,'%s')" % (secs, mode)), flush=True)
    for k in ("a", "b", "c"):
        pos(k); print("== still " + k, flush=True); meas(8, "still")
    pos("a"); print("== walk", flush=True); meas(8, "walk")
    pos("cramp"); print("== cramp", flush=True); meas(8, "still")
    pos("corner"); print("== corner", flush=True); meas(8, "still")
    pos("a")
    for i in (1, 2):
        shoot(f"siege7-g{i}-front", SHOT7, i, FRONT, 10, True, True)
        shoot(f"siege7-g{i}-side", SHOT7, i, SIDE, 10, True, True)
        shoot(f"siege7-g{i}-stand45", SHOT7, i, FRONT, 45, True, True)
    C2(UNDO)
    for k in (1, 2):
        print("== down " + str(k), flush=True)
        say("kill", C(DOWN7))
        print(C2(MEAS + "\nreturn measureRun(3,'still')"), flush=True)
        say("prompt", C(DOWNCHK))
        if k == 1:
            shoot("siege7-down-45deg", DSHOT7, 0, "", 45, False, False)
finally:
    C2(UNDO)
    tool("start_stop_play", is_start=False)
#== arrow
KIT = r'''local function q6set(i,k,v) local r=_G.q6 or {} _G.q6=r table.insert(r,{i,k,i[k]}) i[k]=v end
local function q6undo() local r=_G.q6 or {} for j=#r,1,-1 do local e=r[j] pcall(function() e[1][e[2]]=e[3] end) end _G.q6={} return #r end
local function q6own() for i=1,12 do local p=workspace.World:FindFirstChild(string.format("Plot%02d",i)) if p and p:GetAttribute("OwnerUserId")==P.UserId then return i end end return nil end
local function q6target(k) local rad=math.rad((k-1)*30) return Vector3.new(math.cos(rad)*140,0,math.sin(rad)*140) end
local function q6arrow() local a for _,g in ipairs(P.PlayerGui:GetDescendants()) do if g:IsA("TextLabel") and g.Text=="▲" then a=g end end return a end
local function q6rd(x) return math.floor(x*10+0.5)/10 end
local function q6exp(T)
	local M=60 local cam=workspace.CurrentCamera local sc,on=cam:WorldToViewportPoint(T) local size=cam.ViewportSize
	if on and sc.Z>0 then return {mode="on",x=sc.X,y=sc.Y-M,rot=180,z=sc.Z} end
	local cx,cy=size.X/2,size.Y/2 local dx,dy=sc.X-cx,sc.Y-cy
	if sc.Z<0 then dx,dy=-dx,-dy end
	local len=math.sqrt(dx*dx+dy*dy)
	local ux=len>0.001 and dx/len or 0 local uy=len>0.001 and dy/len or -1
	local big=cx+cy
	local tx=math.abs(ux)>0.001 and (cx-M)/math.abs(ux) or big
	local ty=math.abs(uy)>0.001 and (cy-M)/math.abs(uy) or big
	local t=math.min(tx,ty)
	return {mode=(sc.Z<0 and "edge-behind" or "edge"),x=cx+ux*t,y=cy+uy*t,rot=math.deg(math.atan2(ux,-uy)),z=sc.Z}
end
local function q6bigSg(a) local vp=workspace.CurrentCamera.ViewportSize local out={}
	for _,sg in ipairs(P.PlayerGui:GetChildren()) do if sg:IsA("ScreenGui") and sg.Enabled and not a:IsDescendantOf(sg) then
		for _,g in ipairs(sg:GetDescendants()) do if g:IsA("GuiObject") and shows(g) and g.AbsoluteSize.X*g.AbsoluteSize.Y>vp.X*vp.Y*0.2 then table.insert(out,sg) break end end
	end end return out end
'''
RULE = "if not _G.q6rule then _G.q6rule=RunService.RenderStepped:Connect(function() for _,n in ipairs({\"TutorialUi\",\"DailyUi\"}) do local g=P.PlayerGui:FindFirstChild(n) if g then g.Enabled=false end end end) end local t=P.PlayerGui:FindFirstChild(\"TutorialUi\") local d=P.PlayerGui:FindFirstChild(\"DailyUi\") return J({tut=t and t.Enabled,daily=d and d.Enabled})"
ARROW_SET = r'''local k=q6own() if not k then return J({own=false}) end
local T=q6target(k) local out=Vector3.new(T.X,0,T.Z).Unit local side=Vector3.new(-out.Z,0,out.X)
local mode=@MODE@ local cf
if mode==1 then cf=CFrame.lookAt(T-out*30+Vector3.new(0,10,0),T+Vector3.new(0,3,0))
elseif mode==2 then local look=out*math.cos(math.rad(60))+side*math.sin(math.rad(60)) local p=T-out*20+Vector3.new(0,8,0) cf=CFrame.lookAt(p,p+look)
else local p=T+out*6+Vector3.new(0,4,0) cf=CFrame.lookAt(p,p+out) end
hold(cf) task.wait(0.5)
return J({own=k,mode=mode})'''
ARROW_M = r'''local a=q6arrow() if not a then return J({arrow=false}) end
local k=q6own() if not k then return J({own=false}) end
local T=q6target(k) local closed={}
for _,sg in ipairs(q6bigSg(a)) do q6set(sg,"Enabled",false) table.insert(closed,sg.Name) end
task.wait(0.3)
local e=q6exp(T) local par=a.Parent local px,py=0,0
if par:IsA("GuiBase2d") then px=par.AbsolutePosition.X py=par.AbsolutePosition.Y end
local ax=a.AbsolutePosition.X+a.AbsoluteSize.X*a.AnchorPoint.X local ay=a.AbsolutePosition.Y+a.AbsoluteSize.Y*a.AnchorPoint.Y
local diff=((a.Rotation-e.rot+540)%360)-180
local tg=P.PlayerGui:FindFirstChild("TutorialUi") local dg=P.PlayerGui:FindFirstChild("DailyUi")
return J({own=k,mode=e.mode,vis=a.Visible,gateZ=q6rd(e.z),rot=q6rd(a.Rotation),expRot=q6rd(e.rot),rotDiff=q6rd(diff),expX=q6rd(px+e.x),expY=q6rd(py+e.y),actX=q6rd(ax),actY=q6rd(ay),dx=q6rd(ax-(px+e.x)),dy=q6rd(ay-(py+e.y)),closed=closed,tut=tg and tg.Enabled,daily=dg and dg.Enabled})'''
ALERT = r'''remote("StealAlert"):FireClient(Players:GetPlayers()[1],"TONE","MSG","TRACK") return 1'''
def alert(tone, msg, track):
    return S(ALERT.replace("TONE", tone).replace("MSG", msg).replace("TRACK", track))
def C2(code): return tool("execute_luau", datamodel_type="Client", code=LIB + "\n" + KIT + "\n" + code)
ARROW7_SET = r"""local k=q6own() if not k then return J({own=false}) end
local gate=plot(k).Gate local T=gate:GetPivot().Position local FL=plot(k):FindFirstChild("Floor",true) local F=FL and FL.Position or plot(k):GetPivot().Position
local out=Vector3.new(T.X-F.X,0,T.Z-F.Z).Unit local side=Vector3.new(-out.Z,0,out.X)
local mode=@MODE@ local cf
if mode==1 then local p=T-out*40+Vector3.new(0,12,0) cf=CFrame.lookAt(p,T+Vector3.new(0,3,0))
elseif mode==2 then local p=T-out*20+Vector3.new(0,8,0) cf=CFrame.lookAt(p,p+side)
else local p=T-out*20+Vector3.new(0,8,0) cf=CFrame.lookAt(p,p-out) end
hold(cf) task.wait(0.6)
local params=RaycastParams.new() params.FilterType=Enum.RaycastFilterType.Exclude params.FilterDescendantsInstances={ch(),gate}
local h=workspace:Raycast(cf.Position,T-cf.Position,params)
local sc,on=workspace.CurrentCamera:WorldToViewportPoint(T)
return J({own=k,mode=mode,gateOn=on,gateZ=math.floor(sc.Z),dist=math.floor((T-cf.Position).Magnitude),hit=h and h.Instance:GetFullName() or "clear",hitDist=h and math.floor((h.Position-cf.Position).Magnitude) or -1})"""
ARROW7_M = r"""local a=q6arrow() if not a then return J({arrow=false}) end
local k=q6own() if not k then return J({own=false}) end
local vp=workspace.CurrentCamera.ViewportSize
local ax,ay,aw,ah=a.AbsolutePosition.X,a.AbsolutePosition.Y,a.AbsoluteSize.X,a.AbsoluteSize.Y
local ov={}
for _,g in ipairs(P.PlayerGui:GetDescendants()) do
	if g:IsA("GuiObject") and g~=a and g.Visible and shows(g) and not g:IsDescendantOf(a) and g.AbsoluteSize.X>3 and g.AbsoluteSize.Y>3 then
		local x,y,w,h=g.AbsolutePosition.X,g.AbsolutePosition.Y,g.AbsoluteSize.X,g.AbsoluteSize.Y
		local anc=0 local q=g.Parent while q and not q:IsA("ScreenGui") do anc+=1 q=q.Parent end
		if q and anc<=1 and x<ax+aw and ax<x+w and y<ay+ah and ay<y+h then table.insert(ov,g.Name) end
	end
end
local closed={}
for _,sg in ipairs(q6bigSg(a)) do q6set(sg,"Enabled",false) table.insert(closed,sg.Name) end
task.wait(0.3)
local tg=P.PlayerGui:FindFirstChild("TutorialUi") local dg=P.PlayerGui:FindFirstChild("DailyUi")
return J({own=k,rect={math.floor(ax),math.floor(ay),math.floor(aw),math.floor(ah)},vp={vp.X,vp.Y},inside=ax>=0 and ay>=0 and ax+aw<=vp.X and ay+ah<=vp.Y,overlap=ov,closed=closed,tut=tg and tg.Enabled,daily=dg and dg.Enabled})"""
try:
    play()
    say("rule", C2(RULE))
    for mode, name in ((1, "gate"), (2, "left"), (3, "back")):
        say(f"alert{mode}", alert("bad", "測試 攻打你的城！快回去幫守將！", "gate"))
        time.sleep(0.5)
        say(f"set{mode}", C2(ARROW7_SET.replace("@MODE@", str(mode))))
        time.sleep(0.4)
        print(C2(ARROW7_M), flush=True)
        snap(f"siege7-arrow-{name}")
finally:
    C2("freeCam() q6undo() return 1")
    tool("start_stop_play", is_start=False)
