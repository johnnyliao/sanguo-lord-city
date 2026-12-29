-- Studio Play / Client。搭配 qa-sword-fan-server.luau。
assert(game:GetService("RunService"):IsStudio())
local stage=workspace:WaitForChild("SwordFanStage",10)
local p=game.Players.LocalPlayer
local gui=Instance.new("ScreenGui")
gui.Name="FanPreview"
gui.IgnoreGuiInset=true
gui.DisplayOrder=999
gui.Parent=p.PlayerGui
local function label(parent,size)
 local t=Instance.new("TextLabel")
 t.BackgroundTransparency=1 t.Size=UDim2.fromScale(1,1)
 t.Font=Enum.Font.GothamBold t.TextSize=size t.TextColor3=Color3.fromHex("fff2cd")
 t.TextStrokeTransparency=.2 t.Parent=parent
 return t
end
local title=label(gui,32)
title.Position=UDim2.fromScale(0,.045)
title.Size=UDim2.fromScale(1,.07)
title.Text="劍 氣 縱 橫"
local cd=label(gui,19)
cd.Position=UDim2.fromScale(0,.9)
cd.Size=UDim2.fromScale(1,.06)
for _,m in stage:GetChildren() do
 if m.Name=="zhangfei" then
  local tag=Instance.new("BillboardGui",m.Head)
  tag.Size=UDim2.fromOffset(100,46) tag.StudsOffset=Vector3.new(0,2,0) tag.AlwaysOnTop=true
  local t=label(tag,26)
  t.Text=""
  m.Humanoid.HealthChanged:Connect(function(h)
   if h>=100 then return end
   t.Text="−"..tostring(100-h)
   local glow=Instance.new("Highlight",m)
   glow.FillColor=Color3.new(1,1,1) glow.FillTransparency=.12 glow.OutlineTransparency=1
   game.Debris:AddItem(glow,.12)
   task.delay(1.2,function() t.Text="" end)
  end)
 end
end
local camera=workspace.CurrentCamera
local light=game.Lighting
light.ClockTime=18.6
light.Ambient=Color3.fromRGB(115,110,150)
game:GetService("RunService"):BindToRenderStep("SwordDemo",2000,function()
 for _,g in p.PlayerGui:GetChildren() do if g:IsA("ScreenGui") and g~=gui and g.Enabled then g.Enabled=false end end
 camera.CameraType=Enum.CameraType.Scriptable
 camera.FieldOfView=47
 camera.CFrame=gui:GetAttribute("View") or CFrame.lookAt(Vector3.new(8,1013,8),Vector3.new(0,1002.7,-9))
 local t=workspace:GetServerTimeNow()-(stage:GetAttribute("Start") or 0)
 cd.Text=string.format("曹操   ·   冷卻  %.1f 秒",math.max(0,8-t))
end)
return stage:GetAttributes()
