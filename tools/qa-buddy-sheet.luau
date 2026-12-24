-- Client, Play. Frozen copies of companion generals (Companion_test<id> models, spawned by the server beforehand) through the
-- single heavy swing, on a light wall: rows = generals, columns = BUDDY_TIMES. Uses the real swing (attribute BuddyFreeze).
-- Set before running: local qaIds, qaView = {"zhaoyun","caocao"}, "front" | "back" | "left" (left-back 3/4)
-- Then set workspace attribute QAShot = 1 (first 4 columns) or 2 (last 4), QARow = first row shown (two rows per shot).
local ids,view=qaIds or {"zhaoyun","caocao"},qaView or "front"
local TIMES={0.05,0.15,0.29,0.35,0.42,0.52,0.66,0.85}
local YAW={front=30,back=140,left=-135}
local RS=game:GetService("RunService")
local P=game.Players.LocalPlayer
local old=workspace:FindFirstChild("QA_Sheet") if old then old:Destroy() end
local f=Instance.new("Folder") f.Name="QA_Sheet" f.Parent=workspace
local O=Vector3.new(0,1500,0)
local DX,DY=11.5,10.5
local wall=Instance.new("Part") wall.Anchored=true wall.CanCollide=false wall.Size=Vector3.new(420,160,1) wall.Color=Color3.fromRGB(190,196,204) wall.Material=Enum.Material.SmoothPlastic wall.Position=O+Vector3.new(0,0,14) wall.Parent=f
local models={}
for i,id in ids do models[i]=workspace:WaitForChild("Companion_test"..id,10) assert(models[i],"no model "..id) end
local function key(x,top) local s=x.Name x=x.Parent while x and x~=top do s=x.Name.."/"..s x=x.Parent end return s end
local ground={}
for _,m in models do m:SetAttribute("BuddyFreeze",nil) end
task.wait(0.3)
for i,m in models do local foot=m.LeftFoot ground[i]=m.HumanoidRootPart.Position.Y-math.min(foot.Position.Y-foot.Size.Y/2,m.RightFoot.Position.Y-m.RightFoot.Size.Y/2) end
for col,t in TIMES do
 for _,m in models do m:SetAttribute("BuddyFreeze",t) end
 task.wait(0.6)
 for row,m in models do
  m.Archivable=true
  for _,d in m:GetDescendants() do d.Archivable=true end
  local c=m:Clone()
  for _,d in c:GetDescendants() do
   if d:IsA("BasePart") then d.Anchored=true d.CanCollide=false d.CanQuery=false d.CanTouch=false
   elseif d:IsA("LuaSourceContainer") or d:IsA("Constraint") or d:IsA("JointInstance") or d:IsA("Trail") or d:IsA("ParticleEmitter") or d:IsA("Beam") or d:IsA("BillboardGui") or d:IsA("Humanoid") or d:IsA("Highlight") then d:Destroy() end
  end
  local root=m.HumanoidRootPart
  local rel={}
  for _,d in m:GetDescendants() do if d:IsA("BasePart") then local k=key(d,m) rel[k]=rel[k] or {} table.insert(rel[k],root.CFrame:ToObjectSpace(d.CFrame)) end end
  -- The camera stands at -Z and looks to +Z, so screen right is -X. A copy at yaw 0 faces the camera.
  local slot=(col-1)%4
  local at=CFrame.new(O+Vector3.new((col>4 and -100 or 0)-(slot-1.5)*DX,-(row-1)*DY,0))*CFrame.Angles(0,math.rad(YAW[view]),0)
  for _,d in c:GetDescendants() do if d:IsA("BasePart") then local q=rel[key(d,c)] local cf=q and table.remove(q,1) if cf then d.CFrame=at*cf end end end
  c.Name=ids[row].."_"..col c:SetAttribute("Col",col) c:SetAttribute("Row",row) c.Parent=f
  local bar=Instance.new("Part") bar.Anchored=true bar.CanCollide=false bar.Size=Vector3.new(DX-0.6,0.15,6) bar.Color=Color3.fromRGB(95,105,120) bar.Position=at.Position-Vector3.new(0,ground[row]+0.08,0) bar.Parent=f
  local tag=Instance.new("Part") tag.Anchored=true tag.Transparency=1 tag.Size=Vector3.one tag.Position=at.Position-Vector3.new(0,ground[row]+0.8,3) tag.Parent=f
  local bb=Instance.new("BillboardGui") bb.Size=UDim2.fromOffset(150,18) bb.AlwaysOnTop=true bb.Parent=tag
  local tl=Instance.new("TextLabel") tl.Size=UDim2.fromScale(1,1) tl.BackgroundTransparency=1 tl.TextColor3=Color3.new(0,0,0) tl.TextSize=15 tl.Font=Enum.Font.GothamBold tl.Text=ids[row].."  "..string.format("%.2f",t) tl.Parent=bb
 end
end
for _,m in models do m:SetAttribute("BuddyFreeze",nil) end
for _,g in P.PlayerGui:GetChildren() do if g:IsA("ScreenGui") then g.Enabled=false end end
pcall(function() game.StarterGui:SetCoreGuiEnabled(Enum.CoreGuiType.All,false) end)
local cam=workspace.CurrentCamera
workspace:SetAttribute("QAShot",1) workspace:SetAttribute("QARow",1)
RS:UnbindFromRenderStep("QASheet")
RS:BindToRenderStep("QASheet",3000,function()
 cam.CameraType=Enum.CameraType.Scriptable
 local shot,row=workspace:GetAttribute("QAShot") or 1,workspace:GetAttribute("QARow") or 1
 local aspect=cam.ViewportSize.X/cam.ViewportSize.Y
 local h=math.max(2*DY+1,(4*DX+1)/aspect)
 local c=O+Vector3.new(shot==2 and -100 or 0,-(row-0.5)*DY,0)
 cam.FieldOfView=2*math.deg(math.atan(h/2/150)) cam.CFrame=CFrame.lookAt(c+Vector3.new(0,0,-150),c) end)
local L=game.Lighting L.Brightness=3 L.Ambient=Color3.fromRGB(150,150,150) L.OutdoorAmbient=Color3.fromRGB(150,150,150)
task.wait(0.5)
return ids[1].." "..view.." vp "..tostring(cam.ViewportSize)
