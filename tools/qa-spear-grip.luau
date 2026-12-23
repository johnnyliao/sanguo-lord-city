-- Client, Play. Spear grip: numbers for idle / run / five strokes / recovery, then a wall of frozen copies (8 x 5) to photograph.
-- Row 1: idle, 4 run phases, 3 recovery moments. Rows 2-5: 32 moments through the combo. Workspace attribute QAYaw turns the copies (30 = front right, 150 = behind right).
-- Afterwards: workspace attribute QAQuad 1..10 shows four copies (half a row), 0 the whole wall.
local yaw=qaYaw or 30
local P=game.Players.LocalPlayer
local ch=P.Character or P.CharacterAdded:Wait()
local TS=P.PlayerScripts:WaitForChild("TS",20)
ch:WaitForChild("RightHand",20) if time()<12 then task.wait(6) end ch=P.Character
local FW=require(TS.fieldWeapon) local RS=game:GetService("RunService")
local root,hum=ch.HumanoidRootPart,ch.Humanoid
-- require() here gives this script its own module copies. Swap the weapon first, so that the game's own controller lets go of it.
FW.equipFieldWeapon(ch,"spear","spear_3") task.wait(.2) FW.equipFieldWeapon(ch,"spear","spear_1") task.wait(.8)
local out,poses={},{}
local function tick() RS.PreRender:Wait() end
local function m()
 local tr=ch.Weapon:FindFirstChild("StrikeTrail",true) local d=tr.Parent.CFrame.UpVector local h=ch.RightHand
 local a=math.deg(math.acos(math.clamp(h.CFrame.LookVector:Dot(d),-1,1)))
 local g,tip=h.RightGripAttachment.WorldPosition,tr.Attachment1.WorldPosition
 return a,(tip-g).Magnitude,root.CFrame:PointToObjectSpace(tip),math.deg(math.acos(math.clamp(h.CFrame.UpVector:Dot(ch.RightLowerArm.CFrame.UpVector),-1,1))),d
end
local function shot(name) local s={} for _,d in ch:GetDescendants() do if d:IsA("BasePart") then s[d]=root.CFrame:ToObjectSpace(d.CFrame) end end poses[#poses+1]={name,s} end
local function rep(n,dur,shots) local mx,mw,lo,hi,ln,lx=0,0,99,-99,99,0 local st=os.clock() local k=0 local t
 while os.clock()-st<dur do tick() local a,l,tt,w=m() t=tt mx=math.max(mx,a) mw=math.max(mw,w) lo=math.min(lo,tt.Y) hi=math.max(hi,tt.Y) ln=math.min(ln,l) lx=math.max(lx,l) if k<shots and os.clock()-st>k*0.14 then k+=1 shot(n..k) end end
 out[#out+1]=string.format("%s fist<=%.0f wrist<=%.0f grip-tip %.2f..%.2f tipY %.1f..%.1f tip %.1f,%.1f,%.1f",n,mx,mw,ln,lx,lo,hi,t.X,t.Y,t.Z) end
rep("idle",2,1)
local on=true
task.spawn(function() local s=os.clock() while on do hum:Move(Vector3.new(math.cos((os.clock()-s)*2),0,math.sin((os.clock()-s)*2))) tick() end end)
task.wait(.6) rep("run",2.5,4) on=false task.wait(.8)
local SC=require(game.ReplicatedStorage.TS.spearCombo).SPEAR_STROKES
local clock={time=0,speed=1} local sw=FW.createWeaponSwing(ch,"spear",clock) task.wait(.3)
local want,wi={},1 for i=0,31 do want[i+1]=math.round(2+i*4.35) end
local T,combo=0,{}
local ph,pd,jh,jd
for n,s in SC do local hit=math.round(s.contacts[1]*60) sw.play(n) local mx,low,mw,ln,lx=0,99,0,99,0 local cs=""
 for t=0,math.round(s.cooldown*60)-1 do tick() local a,l,tt,w=m() local e=math.min(a,180-a) mx=math.max(mx,e) mw=math.max(mw,w) low=math.min(low,tt.Y) ln=math.min(ln,l) lx=math.max(lx,l)
  if t==hit then cs=string.format("hit fist %.0f reach %.1f y %.1f az %.0f",e,Vector2.new(tt.X,tt.Z).Magnitude,tt.Y,math.deg(math.atan2(tt.X,-tt.Z))) end
  if T==want[wi] then wi+=1 shot("s"..n.." "..t) end T+=1 clock.time+=1/60 end
 out[#out+1]=string.format("s%d fist<=%.0f wrist<=%.0f grip-tip %.2f..%.2f lowest %.1f | %s",n,mx,mw,ln,lx,low,cs) end
local tr="" jh,jd=0,0 local rec={}
for t=1,45 do tick() local a,_,tt,_,d=m() d=root.CFrame:VectorToObjectSpace(d) local h=root.CFrame:ToObjectSpace(ch.RightHand.CFrame)
 if pd then jd=math.max(jd,math.deg(math.acos(math.clamp(pd:Dot(d),-1,1)))) local _,x=(ph:Inverse()*h):ToAxisAngle() jh=math.max(jh,math.deg(math.abs(x))) end pd,ph=d,h
 if t%4==1 then tr..=string.format(" %d:%.0f/%.0f f%.0f",t,math.deg(math.atan2(d.X,-d.Z)),math.deg(math.asin(d.Y)),a) end
 if t==10 or t==20 or t==27 then shot("rec"..t) end clock.time+=1/60 end
out[#out+1]=string.format("recovery step/tick shaft %.0f hand %.0f; az/el fist:%s",jd,jh,tr)
sw.destroy()
-- wall
local order={} for _,p in poses do if not p[1]:match("^s%d") then order[#order+1]=p end end for _,p in poses do if p[1]:match("^s%d") then order[#order+1]=p end end
local old=workspace:FindFirstChild("QA_Sheet") if old then old:Destroy() end
local f=Instance.new("Folder") f.Name="QA_Sheet" f.Parent=workspace
local O=Vector3.new(0,1500,0) local DX,DY=13,11
local wall=Instance.new("Part") wall.Anchored=true wall.Size=Vector3.new(160,100,1) wall.Color=Color3.fromRGB(150,160,172) wall.Material=Enum.Material.SmoothPlastic wall.Position=O+Vector3.new(0,0,16) wall.Parent=f
ch.Archivable=true
local parts={} for _,d in ch:GetDescendants() do if d:IsA("BasePart") then d:SetAttribute("QAK",#parts+1) parts[#parts+1]=d end end
for i,p in order do local col,row=(i-1)%8,math.floor((i-1)/8)
 local c=ch:Clone() local at=CFrame.new(O+Vector3.new((3.5-col)*DX,(2-row)*DY,0))*CFrame.Angles(0,math.rad(yaw),0)
 for _,d in c:GetDescendants() do if d:IsA("BasePart") then d.Anchored=true d.CanCollide=false local q=p[2][parts[d:GetAttribute("QAK") or 0]] if q then d.CFrame=at*q end
  elseif d:IsA("LuaSourceContainer") or d:IsA("Constraint") or d:IsA("JointInstance") or d:IsA("Trail") or d:IsA("ParticleEmitter") or d:IsA("Beam") or d:IsA("BillboardGui") or d:IsA("Humanoid") or d:IsA("Highlight") then d:Destroy() end end
 c.Name="C"..i c.Parent=f c:SetAttribute("At",at.Position)
 local b=Instance.new("Part") b.Anchored=true b.Size=Vector3.new(DX-.6,.15,6) b.Color=Color3.fromRGB(70,80,95) b.Position=at.Position-Vector3.new(0,hum.HipHeight+root.Size.Y/2+.08,0) b.Parent=f
 local g=Instance.new("BillboardGui") g.Size=UDim2.fromOffset(90,18) g.StudsOffsetWorldSpace=Vector3.new(0,-.6,-3.2) g.AlwaysOnTop=true g.Parent=b
 local l=Instance.new("TextLabel") l.Size=UDim2.fromScale(1,1) l.Text=i.." "..p[1] l.TextSize=14 l.BackgroundColor3=Color3.new() l.TextColor3=Color3.new(1,1,1) l.Parent=g end
for _,g in P.PlayerGui:GetChildren() do if g:IsA("ScreenGui") then g.Enabled=false end end
pcall(function() game.StarterGui:SetCoreGuiEnabled(Enum.CoreGuiType.All,false) end)
local cam=workspace.CurrentCamera pcall(function() RS:UnbindFromRenderStep("QASheet") end)
workspace:GetAttributeChangedSignal("QAYaw"):Connect(function() for _,c in f:GetChildren() do local p=c:GetAttribute("At") if p then
 local to=CFrame.new(p)*CFrame.Angles(0,math.rad(workspace:GetAttribute("QAYaw")),0) local from=c.HumanoidRootPart.CFrame
 for _,d in c:GetDescendants() do if d:IsA("BasePart") then d.CFrame=to*from:ToObjectSpace(d.CFrame) end end end end end)
RS:BindToRenderStep("QASheet",3000,function() cam.CameraType=Enum.CameraType.Scriptable
 local q=workspace:GetAttribute("QAQuad") or 1 local asp=cam.ViewportSize.X/cam.ViewportSize.Y
 -- 1..10: four copies of one row (odd = left half); 0: everything.
 local w,h,c if q==0 then w,h,c=8*DX,5*DY,O else w,h=4*DX,DY c=O+Vector3.new((q%2==1 and 2 or -2)*DX,(2-math.floor((q-1)/2))*DY,0) end
 h=math.max(h,w/asp) cam.FieldOfView=2*math.deg(math.atan(h/2/150)) cam.CFrame=CFrame.lookAt(c+Vector3.new(0,0,-150),c)
 -- QANear = copy number: its head and hands alone; with QATop from straight above.
 local near=f:FindFirstChild("C"..tostring(workspace:GetAttribute("QANear"))) if near then local t=near:GetAttribute("At")+Vector3.new(0,2,0) cam.FieldOfView=12
  for _,x in f:GetChildren() do if x~=near and x~=wall then x.Parent=nil end end
  cam.CFrame=workspace:GetAttribute("QATop") and CFrame.lookAt(t+Vector3.new(0,28,-.01),t) or CFrame.lookAt(t+Vector3.new(0,1,-28),t) end end)
local L=game.Lighting L.Brightness=3 L.Ambient=Color3.fromRGB(150,150,150) L.OutdoorAmbient=Color3.fromRGB(150,150,150)
-- What the spear passes through (studs inside, @ = along the shaft from its middle; the right arm itself is left out).
local function gap(p,b) local q=b.CFrame:PointToObjectSpace(p) local h=b.Size/2 return math.max(math.abs(q.X)-h.X,math.abs(q.Y)-h.Y,math.abs(q.Z)-h.Z) end
local hits={}
for i=1,#order do local c=f:FindFirstChild("C"..i) local s=c.Weapon:FindFirstChild("Shaft",true)
 for _,b in c:GetDescendants() do if b:IsA("BasePart") and not b:IsDescendantOf(c.Weapon) and b.Transparency<1 and b.Name~="RightHand" and b.Name~="RightLowerArm" and b.Name~="HumanoidRootPart" then
  local g,at=0,0 for k=0,100 do local y=-2.62+6.48*k/100 local v=gap(s.CFrame:PointToWorldSpace(Vector3.new(0,y,0)),b) if v<g then g=v at=y end end
  if g<-0.02 then hits[#hits+1]=string.format("%d %s %.2f@%.1f",i,b.Parent:IsA("Accessory") and b.Parent.Name:sub(1,14) or b.Name,g,at) end end end end
out[#out+1]="through: "..(#hits>0 and table.concat(hits,", ") or "nothing")
out[#out+1]="copies "..#order.." feet "..(hum.HipHeight+root.Size.Y/2).." vp "..tostring(cam.ViewportSize)
return table.concat(out,"\n")
