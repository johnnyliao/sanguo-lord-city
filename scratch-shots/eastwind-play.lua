local s=game:GetService("AssetService")
local function decode(str) return game:GetService("EncodingService"):Base64Decode(buffer.fromstring(str)) end
local r=decode(_G.EastWindData)
local pix=buffer.create(1048576)
local at=0
for i=0,buffer.len(r)-1,6 do
 local n=buffer.readu16(r,i)
 local v=buffer.readu32(r,i+2)
 for j=1,n do buffer.writeu32(pix,at,v) at+=4 end
end
assert(at==1048576)
local im=s:CreateEditableImage({Size=Vector2.new(512,512)})
im:WritePixelsBuffer(Vector2.zero,im.Size,pix)
local geo=decode("GEODATA")
local parts={}
local a=0
_G.EastWindData=nil
for _,count in {NFRONT,NROTOR} do
 local m=s:CreateEditableMesh()
 for i=1,count do
  local vs,uv={},{}
  for j=1,3 do
   vs[j]=m:AddVertex(Vector3.new(buffer.readf32(geo,a),buffer.readf32(geo,a+4),buffer.readf32(geo,a+8)))
   uv[j]=m:AddUV(Vector2.new(buffer.readf32(geo,a+12),buffer.readf32(geo,a+16)))
   a+=20
  end
  local f=m:AddTriangle(vs[1],vs[2],vs[3])
  m:SetFaceUVs(f,uv)
 end
 local mp=s:CreateMeshPartAsync(Content.fromObject(m))
 mp.Anchored=false mp.Massless=true mp.CanTouch=false mp.CanQuery=false mp.CanCollide=false mp.DoubleSided=true mp.Color=Color3.new(1,1,1)
 local app=Instance.new("SurfaceAppearance")
 app.AlphaMode=Enum.AlphaMode.Transparency
 app.ColorMapContent=Content.fromObject(im) app.Parent=mp

 mp.Name=#parts==0 and "EastWindBody" or "EastWindRotor"
 table.insert(parts,mp)
end
local p=game.Players.LocalPlayer
local rs=game:GetService("RunService")
rs:UnbindFromRenderStep("EastWindPreviewRotor")
local rotor,joint,base
rs:BindToRenderStep("EastWindPreviewRotor",Enum.RenderPriority.Character.Value+1,function()
 if not rotor or not rotor:IsDescendantOf(workspace) then
  local ch=p.Character
  local weapon=ch and ch:FindFirstChild("Weapon")
  rotor=weapon and weapon:FindFirstChild("EastWindRotor")
  joint=rotor and rotor:FindFirstChildOfClass("Weld")
  base=joint and joint.C0
 end
 if joint and joint.Parent then
  joint.C0=base*CFrame.Angles(0,0,-(os.clock()%1)*math.pi*2)
 end
end)
local function equip(ch)
 local function bind(weapon)
  if weapon.Name~="Weapon" then return end
  task.defer(function()
   if weapon.Parent~=ch or ch:GetAttribute("FieldWeapon")~="fan_1" or weapon:FindFirstChild("EastWindBody") then return end
   local grip=weapon:FindFirstChild("WeaponGrip",true)
   if not grip or not grip.Part1 then return end
   for _,v in weapon:GetDescendants() do
    if v:IsA("BasePart") then v.Transparency=1 end
   end
   for _,part in parts do
    local copy=part:Clone()
    local joint=Instance.new("Weld")
    joint.Part0=grip.Part1
    joint.C0=grip.C1*CFrame.new(0,0,.09)*CFrame.Angles(0,math.pi,0)*CFrame.new(0,1.65,0)
    copy.CFrame=joint.Part0.CFrame*joint.C0
    joint.Part1=copy
    joint.Parent=copy
    copy.Parent=weapon
   end
  end)
 end
 ch.ChildAdded:Connect(bind)
 local current=ch:FindFirstChild("Weapon")
 if current then bind(current) end
end
p.CharacterAdded:Connect(equip)
if p.Character then equip(p.Character) end
task.wait(.6)

local gui=p.PlayerGui:FindFirstChild("TutorialUi")
if gui then gui.Enabled=false end
p:SetAttribute("FieldInputLocked",false)
local root=p.Character.HumanoidRootPart
local cam=workspace.CurrentCamera
local target=root.Position+Vector3.new(0,.2,0)
cam.CFrame=CFrame.lookAt(target+root.CFrame.LookVector*9+Vector3.new(0,1,0),target)
cam.Focus=CFrame.new(target)
return {p:GetAttribute("FieldArm"),p.Character:GetAttribute("FieldWeapon"),p.Character.Weapon:FindFirstChild("EastWindBody")~=nil}
