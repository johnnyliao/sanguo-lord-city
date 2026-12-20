-- qa-v5 的單一魔化測試角色，只供 Studio 專用試玩 Server 執行。
local rs=game:GetService("RunService")
assert(rs:IsStudio() and rs:IsRunning() and rs:IsServer(), "Studio play server only")
local build=require(game.ServerScriptService.TS.generalModel).generalModel
local char,id=qaChar or "zhaoyun",qaMutation or "demon"
local template=game.ServerStorage.Avatars:FindFirstChild(char)
assert(template and template:IsA("Model") and template:FindFirstChildOfClass("Humanoid"), "Unknown general")
local def=require(game.ReplicatedStorage.TS.mutationRules).mutationDef(id)
assert(def.id==id, "Unknown mutation")
local old=workspace:FindFirstChild("QA_DemonV5")
local previous=old and old:FindFirstChild("M5")
if previous and previous:GetAttribute("CharId")==char
    and (previous:GetAttribute("MutationId") or "normal")==id then
    return "already"
end
local f=Instance.new("Folder")
f.Name="QA_DemonV5"
local stage=Instance.new('Model',f) stage.ModelStreamingMode=Enum.ModelStreamingMode.Persistent local ground=Instance.new("Part",stage) ground.Anchored=true ground.Size=Vector3.new(160,1,100) ground.Position=Vector3.new(0,219.5,0) ground.Color=Color3.fromRGB(92,101,116) ground.Material=Enum.Material.Slate
local m=build(char,Color3.new(.5,.5,.5))
require(game.ReplicatedStorage.TS.mutationVisual).scaleDisplay(m,id)
m.Name="M5"
m.ModelStreamingMode=Enum.ModelStreamingMode.Persistent
m:SetAttribute("CharId",char)
if id~="normal" then m:SetAttribute('MutationId',id) m:AddTag('MutationFx') end
m.Humanoid.DisplayDistanceType=Enum.HumanoidDisplayDistanceType.None
local x=-2
m:PivotTo(CFrame.new(x,220,0))
local c,s=m:GetBoundingBox()
m:PivotTo(m:GetPivot()+Vector3.new(x-c.X,220+s.Y/2-c.Y,-c.Z)) m.HumanoidRootPart.Anchored=true
m.Parent=f
if old then old:Destroy() end
f.Parent=workspace
return m.Name
