-- Client, Play. The spear carry as frozen copies on one wall: top row idle (front, side, back), bottom row running (side, five moments).
local P=game.Players.LocalPlayer
local ch=P.Character or P.CharacterAdded:Wait()
local TS=P.PlayerScripts:WaitForChild("TS",10)
local FW=require(TS.fieldWeapon)
local RS=game:GetService("RunService")
local old=workspace:FindFirstChild("QA_Sheet") if old then old:Destroy() end
local f=Instance.new("Folder") f.Name="QA_Sheet" f.Parent=workspace
local O=Vector3.new(0,1500,0)
local wall=Instance.new("Part") wall.Anchored=true wall.CanCollide=false wall.Size=Vector3.new(140,90,1) wall.Color=Color3.fromRGB(150,160,172) wall.Material=Enum.Material.SmoothPlastic wall.Position=O+Vector3.new(0,0,14) wall.Parent=f
FW.equipFieldWeapon(ch,"spear","spear_3")
ch.Archivable=true
local root,hum=ch.HumanoidRootPart,ch.Humanoid
task.wait(1.5)
local notes={}
local function copy(x,y,yaw)
 local c=ch:Clone()
 local at=CFrame.new(O+Vector3.new(x,y,0))*CFrame.Angles(0,math.rad(yaw),0)
 local rel={}
 local function key(o,top) local s=o.Name o=o.Parent while o and o~=top do s=o.Name.."/"..s o=o.Parent end return s end
 for _,d in ch:GetDescendants() do if d:IsA("BasePart") then local k=key(d,ch) rel[k]=rel[k] or {} table.insert(rel[k],root.CFrame:ToObjectSpace(d.CFrame)) end end
 local parts={}
 for _,d in c:GetDescendants() do if d:IsA("BasePart") then local k=key(d,c) local q=rel[k] and table.remove(rel[k],1) if q then parts[d]=at*q end end end
 for _,d in c:GetDescendants() do if d:IsA("LuaSourceContainer") or d:IsA("Constraint") or d:IsA("JointInstance") or d:IsA("Trail") or d:IsA("ParticleEmitter") or d:IsA("Beam") or d:IsA("BillboardGui") or d:IsA("Humanoid") or d:IsA("Highlight") then d:Destroy() end end
 for d,cf in parts do d.Anchored=true d.CanCollide=false d.CanQuery=false d.CanTouch=false d.CFrame=cf end
 c.Parent=f
 local bar=Instance.new("Part") bar.Anchored=true bar.CanCollide=false bar.Size=Vector3.new(10.5,0.15,6) bar.Color=Color3.fromRGB(70,80,95) bar.Position=at.Position-Vector3.new(0,3.72,0) bar.Parent=f
 local w=ch:FindFirstChild("Weapon")
 local tr=w and w:FindFirstChild("StrikeTrail",true)
 if tr then local t=root.CFrame:PointToObjectSpace(tr.Attachment1.WorldPosition) local hand=root.CFrame:PointToObjectSpace(ch.RightHand.Position) notes[#notes+1]=string.format("tip %.1f,%.1f,%.1f hand %.1f,%.1f,%.1f trail %s speed %.0f",t.X,t.Y,t.Z,hand.X,hand.Y,hand.Z,tostring(tr.Enabled),root.AssemblyLinearVelocity.Magnitude) end
end
copy(11,5,30) copy(0,5,-90) copy(-11,5,140)
local from=root.CFrame
local run=RS.RenderStepped:Connect(function() hum:Move(from.LookVector,false) end)
task.wait(0.6)
for i=1,5 do copy((3-i)*11,-5,-90) task.wait(0.11) end
run:Disconnect() hum:Move(Vector3.zero,false)
task.wait(0.3) root.CFrame=from
for _,g in P.PlayerGui:GetChildren() do if g:IsA("ScreenGui") then g.Enabled=false end end
pcall(function() game.StarterGui:SetCoreGuiEnabled(Enum.CoreGuiType.All,false) end)
local cam=workspace.CurrentCamera
RS:UnbindFromRenderStep("QASheet")
RS:BindToRenderStep("QASheet",3000,function() cam.CameraType=Enum.CameraType.Scriptable
 local h=math.max(20,56*cam.ViewportSize.Y/cam.ViewportSize.X)
 cam.FieldOfView=2*math.deg(math.atan(h/2/150)) cam.CFrame=CFrame.lookAt(O+Vector3.new(0,0,-150),O) end)
local L=game.Lighting L.Brightness=3 L.Ambient=Color3.fromRGB(150,150,150) L.OutdoorAmbient=Color3.fromRGB(150,150,150)
task.wait(0.6)
return table.concat(notes,"\n")
