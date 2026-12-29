-- Studio Play / Server。停止試玩即清除。
assert(game:GetService("RunService"):IsStudio())
local ts=game.ServerScriptService.TS
local cast=require(ts.swordFanDemo).cast
local weapon=require(ts.enemyWeapon).attachEnemyWeapon
local player=game.Players:GetPlayers()[1]
local stage=Instance.new("Model")
stage.Name="SwordFanStage"
stage.ModelStreamingMode=Enum.ModelStreamingMode.Persistent
stage.Parent=workspace
local base=CFrame.new(0,1000,0)
local function tile(cf,size,color,mat)
 local p=Instance.new("Part")
 p.Anchored=true p.Size=size p.CFrame=base*cf p.Color=Color3.fromHex(color) p.Material=mat p.Parent=stage
 return p
end
tile(CFrame.new(0,-1,-10),Vector3.new(220,1.95,220),"242134",Enum.Material.Slate)
for i=-6,6 do
 for j=-8,4 do
  tile(CFrame.new(i*6,-.5,j*6),Vector3.new(5.94,1,5.94),(i+j)%2==0 and "484961" or "44455c",Enum.Material.Pavement)
 end
end
for _,x in {-17,17} do
 for z=-32,6,9 do
  tile(CFrame.new(x,3,z),Vector3.new(1,6,1),"402032",Enum.Material.Wood)
  tile(CFrame.new(x,6,z),Vector3.new(1.6,.3,1.6),"bf8945",Enum.Material.Metal)
  local lamp=tile(CFrame.new(x,5,z),Vector3.new(1.3,1.5,1.3),"ff9839",Enum.Material.Neon)
  local l=Instance.new("PointLight",lamp) l.Color=lamp.Color l.Range=14 l.Brightness=2
 end
end
local function rig(id,cf)
 local m=require(ts.generalModel).generalModel(id,Color3.new())
 m:SetAttribute("CharId",id)
 m.Name=id
 local h=m.Humanoid
 h.DisplayDistanceType=Enum.HumanoidDisplayDistanceType.None
 local r=m.HumanoidRootPart
 r.Anchored=true
 m.PrimaryPart=r
 weapon(m,id)
 m:PivotTo(base*cf*CFrame.new(0,h.HipHeight+r.Size.Y/2,0))
 local f=m.LeftFoot
 m:PivotTo(m:GetPivot()+Vector3.new(0,1000-f.Position.Y+f.Size.Y*.5,0))
 m.Parent=stage
 return m
end
local caster=rig("caocao",CFrame.identity)
local targets={}
for i=-2,2 do
 local t=rig("zhangfei",CFrame.Angles(0,math.rad(i*15),0)*CFrame.new(0,0,-16)*CFrame.Angles(0,math.pi,0))
 table.insert(targets,t)
end
player.ReplicationFocus=caster.PrimaryPart
task.spawn(function()
 task.wait(3)
 while stage.Parent do
  for _,t in targets do t.Humanoid.Health=100 end
  local now=workspace:GetServerTimeNow()
  local last=stage:GetAttribute("Start")
  if cast(caster,targets) then
   if last then stage:SetAttribute("Interval",now-last) end
   stage:SetAttribute("Start",now)
   stage:SetAttribute("Blocked",not cast(caster,targets))
   task.wait(8)
  else task.wait(.05) end
 end
end)
return {caster.PrimaryPart.Position.Y,#targets,caster:FindFirstChild("Weapon")~=nil}
