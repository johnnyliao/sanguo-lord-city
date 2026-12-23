-- Client, Play. Film strip of a weapon's combo (sword / fan four cuts, spear five strokes) as frozen copies on one wall: rows = strokes (top to bottom),
-- columns = ticks over the whole length of the stroke.
-- Set before running: local qaKind, qaView = "sword" | "fan" | "spear", "front" (30 deg to one side) | "left" (40 deg to the other) | "side"
local kind,view=qaKind or "sword",qaView or "front"
local COLS={sword={2,4,6,7,9,14,20},fan={2,4,6,7,10,18,30},spear={}}
local SPEAR_COLS={{2,5,7,9,11,16,22,29,40},{3,7,10,12,15,19,23,34,46},{4,8,13,16,19,22,30,36,50},{3,6,9,11,14,18,22,34,46},{5,11,16,21,25,28,36,44,62}}
local CD={sword=21,fan=36,spear=30}
local P=game.Players.LocalPlayer
local ch=P.Character or P.CharacterAdded:Wait()
local TS=P.PlayerScripts:WaitForChild("TS",10)
ch:WaitForChild("RightHand",10)
if not ch.Humanoid.RootPart or time()<8 then task.wait(3) end
local FW=require(TS.fieldWeapon)
local RS=game:GetService("RunService")
local old=workspace:FindFirstChild("QA_Sheet") if old then old:Destroy() end
local f=Instance.new("Folder") f.Name="QA_Sheet" f.Parent=workspace
local O=Vector3.new(0,1500,0)
local wall=Instance.new("Part") wall.Anchored=true wall.CanCollide=false wall.Size=Vector3.new(140,90,1) wall.Color=Color3.fromRGB(150,160,172) wall.Material=Enum.Material.SmoothPlastic wall.Position=O+Vector3.new(0,0,14) wall.Parent=f
FW.equipFieldWeapon(ch,kind,kind.."_3")
local clock={time=0,speed=1}
local sw=FW.createWeaponSwing(ch,kind,clock)
task.wait(0.6)
local root=ch.HumanoidRootPart
ch.Archivable=true
local spear=kind=="spear"
local DX,DY=11.5,10.5
local rows,cols=spear and 5 or 4,spear and 9 or 7
if spear then DX,DY=11,8.6 end
local cd=CD[kind]
for cut=1,rows do
 sw.play(cut)
 local ticks=spear and SPEAR_COLS[cut] or COLS[kind]
 for t=0,(spear and ticks[#ticks]+1 or cd)-1 do
  RS.Heartbeat:Wait()
  local col=table.find(ticks,t)
  if col then
   local c=ch:Clone()
   for _,d in c:GetDescendants() do
    if d:IsA("BasePart") then d.Anchored=true d.CanCollide=false d.CanQuery=false d.CanTouch=false
    elseif d:IsA("LuaSourceContainer") or d:IsA("Constraint") or d:IsA("JointInstance") or d:IsA("Trail") or d:IsA("ParticleEmitter") or d:IsA("Beam") or d:IsA("BillboardGui") or d:IsA("Humanoid") or d:IsA("Highlight") then d:Destroy() end
   end
   -- The camera stands at -Z and looks to +Z, so screen right is -X. A copy at yaw 0 faces the camera.
   local at=CFrame.new(O+Vector3.new(-(col-(cols+1)/2)*DX,((rows+1)/2-cut)*DY,0))*CFrame.Angles(0,math.rad(view=="side" and -90 or view=="left" and -40 or view=="back" and 140 or 30),0)
   for _,d in ch:GetDescendants() do if d:IsA("BasePart") then d:SetAttribute("QA",nil) end end
   local a,b=ch:GetDescendants(),nil
   local rel={}
   local function key(x,top) local s=x.Name x=x.Parent while x and x~=top do s=x.Name.."/"..s x=x.Parent end return s end
   for _,d in a do if d:IsA("BasePart") then local k=key(d,ch) rel[k]=rel[k] or {} table.insert(rel[k],root.CFrame:ToObjectSpace(d.CFrame)) end end
   for _,d in c:GetDescendants() do if d:IsA("BasePart") then local k=key(d,c) local q=rel[k] and table.remove(rel[k],1) if q then d.CFrame=at*q end end end
   c.Name="C"..cut.."_"..t c.Parent=f
   local bar=Instance.new("Part") bar.Anchored=true bar.CanCollide=false bar.Size=Vector3.new(DX-0.5,0.15,6) bar.Color=Color3.fromRGB(70,80,95) bar.Position=at.Position-Vector3.new(0,3.72,0) bar.Parent=f
  end
  clock.time+=1/60
 end
end
sw.destroy()
for _,g in P.PlayerGui:GetChildren() do if g:IsA("ScreenGui") then g.Enabled=false end end
pcall(function() game.StarterGui:SetCoreGuiEnabled(Enum.CoreGuiType.All,false) end)
local cam=workspace.CurrentCamera
RS:UnbindFromRenderStep("QASheet")
RS:BindToRenderStep("QASheet",3000,function() cam.CameraType=Enum.CameraType.Scriptable cam.FieldOfView=20 local q=workspace:GetAttribute("QAQuad") or 1
 -- Quarter q of the wall (1 2 / 3 4), each filling the view.
 local h=22 local w=h*cam.ViewportSize.X/cam.ViewportSize.Y
 local c=O+Vector3.new((q%2==1 and 0.5 or -0.5)*w,(q<=2 and 0.5 or -0.5)*h,0)
 -- The spear strip is shown whole.
 if spear then h=math.max(rows*DY,cols*DX*cam.ViewportSize.Y/cam.ViewportSize.X) c=O end
 cam.FieldOfView=2*math.deg(math.atan(h/2/150)) cam.CFrame=CFrame.lookAt(c+Vector3.new(0,0,-150),c) end)
local L=game.Lighting L.Brightness=3 L.Ambient=Color3.fromRGB(150,150,150) L.OutdoorAmbient=Color3.fromRGB(150,150,150)
task.wait(0.6)
return kind.." "..view.." copies "..#f:GetChildren().." vp "..tostring(cam.ViewportSize)
