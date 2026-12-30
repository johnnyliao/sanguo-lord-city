local old=workspace:FindFirstChild("ZhangJiao Work") if old then old:Destroy() end
local m=workspace["ZhangJiao Draft v1"]:Clone() m.Name="ZhangJiao Work"
m.Humanoid.DisplayDistanceType=Enum.HumanoidDisplayDistanceType.None
m.Parent=workspace m:PivotTo(CFrame.new(950,3500,-700))
for _,d in m:GetDescendants() do if d:IsA("BasePart") then d.Anchored=true end end
local out={}
for n,id in {Head="100943352572333",UpperTorso="123575448750235",LowerTorso="75376712489495",RightUpperLeg="122910371646986"} do m[n]:FindFirstChildOfClass("SurfaceAppearance").ColorMap="rbxassetid://"..id end
-- mouth depth from render mesh
local h=m.Head local depth
local ok,em=pcall(function() return game:GetService("AssetService"):CreateEditableMeshAsync(h.MeshContent) end)
if ok and em then local k=h.Size/h.MeshSize
 local b={} for _,id in em:GetVertices() do local q=em:GetPosition(id)*k if math.abs(q.X-0.046)<0.17 and q.Z<0 then local key=math.floor(q.Y*20+0.5)/20 if key<=-0.5 and key>=-1 then b[key]=math.min(b[key] or 9,q.Z) end end end
 local ks={} for y in b do table.insert(ks,y) end table.sort(ks) for _,y in ks do table.insert(out,string.format("y%.2f z%.3f",y,b[y])) end
 depth=9 for y,z in b do if y>=-0.66 and y<=-0.6 then depth=math.min(depth,z) end end if depth==9 then depth=-0.97 end em:Destroy()
else table.insert(out,"em fail "..tostring(em)) end
-- teeth
local src=workspace["ZhangJiaoTeeth Draft"]:FindFirstChildWhichIsA("MeshPart",true)
local t=src:Clone() t.Name="BuckTeeth" t.Size=Vector3.new(0.235,0.19,0.12)
t.Anchored=true t.CanCollide=false t.CanTouch=false t.CanQuery=false t.CastShadow=false t.Massless=true
local rel=CFrame.new(0.004,-0.672,(depth or -1.0)-0.005)*CFrame.Angles(math.rad(6),math.rad(0),math.pi)
t.TextureID="" t.Material=Enum.Material.SmoothPlastic t.Color=Color3.fromRGB(226,224,212) t.CFrame=h.CFrame*rel t.Parent=m
-- FK pose
local J={} for _,d in m:GetDescendants() do if d:IsA("AnimationConstraint") then J[d.Name]=d end end
local order={"Root","Waist","Neck","LeftShoulder","LeftElbow","LeftWrist","RightShoulder","RightElbow","RightWrist","LeftHip","LeftKnee","LeftAnkle","RightHip","RightKnee","RightAnkle"}
local function A(x,y,z) return CFrame.Angles(math.rad(x),math.rad(y),math.rad(z)) end
local P={Root=A(-6,0,0),Waist=A(-42,0,0),Neck=CFrame.new(0,-0.03,-0.14)*A(41,0,9),LeftHip=A(20,0,0),RightHip=A(20,0,0),LeftKnee=A(-24,0,0),RightKnee=A(-24,0,0),LeftAnkle=A(10,0,0),RightAnkle=A(10,0,0),LeftWrist=A(22,0,0),RightWrist=A(10,30,0)}
local function step(n) local j=J[n] local a0,a1=j.Attachment0,j.Attachment1 local r=a0.CFrame.Rotation
 a1.Parent.CFrame=a0.WorldCFrame*(r:Inverse()*(P[n] or CFrame.identity)*r)*a1.CFrame:Inverse() end
for _,n in order do step(n) end
local ut=m.UpperTorso
for _,s in {"Left","Right"} do
 local sx=(s=="Right") and 1 or -1
 local g=ut.CFrame:PointToObjectSpace(m.HumanoidRootPart.CFrame:PointToWorldSpace(sx==1 and Vector3.new(1.35,-0.35,-1.45) or Vector3.new(-0.15,-0.4,-1.75)))
 local v={30,0,0,50,0}
 local function err(w) P[s.."Shoulder"]=A(w[1],w[2],w[3]) P[s.."Elbow"]=A(w[4],w[5],0) step(s.."Shoulder") step(s.."Elbow") step(s.."Wrist")
  local e=(ut.CFrame:PointToObjectSpace(m[s.."Hand"].Position)-g).Magnitude local reg=0 for i=1,5 do reg+=math.abs(w[i])*0.0008 end return e+reg end
 local best=err(v) local st=20 while st>1 do local imp=false for i=1,5 do for _,q in {st,-st} do local w=table.clone(v) w[i]=math.clamp(w[i]+q,-110,110) local e=err(w) if e<best-1e-4 then best=e v=w imp=true end end end if not imp then st/=2 end end
 err(v) table.insert(out,s.." arm "..table.concat(v,"/").." err "..string.format("%.2f",best))
end
t.CFrame=h.CFrame*rel
local w=workspace["ZhangJiaoStaff Draft v3b"]:FindFirstChildWhichIsA("MeshPart",true) local sf=w:Clone() sf.Name="Weapon" local k=5.9/w.Size.Y
local em=game:GetService("AssetService"):CreateEditableMeshAsync(w.MeshContent) local kk=w.Size/w.MeshSize*k local xs,zs={},{} local sx,sz,c,lo,hi=0,0,1,9,-9 for _,id in em:GetVertices() do local q=em:GetPosition(id)*kk if q.Y>-2.7 and q.Y<-0.9 then table.insert(xs,q.X) table.insert(zs,q.Z) lo=math.min(lo,q.X) hi=math.max(hi,q.X) end end em:Destroy() table.sort(xs) table.sort(zs) sx=xs[#xs//2] sz=zs[#zs//2]
sf.Size=w.Size*k sf.CanCollide=false sf.CanTouch=false sf.CanQuery=false sf.CastShadow=false sf.Anchored=true
local a=Instance.new("SurfaceAppearance") a.ColorMap=sf.TextureID a.Color=Color3.fromRGB(255,226,160) a.Parent=sf
local hp=m.RightHand.CFrame*CFrame.new(-0.12,-0.1,-0.05) local ft=math.min(m.LeftFoot.Position.Y,m.RightFoot.Position.Y)-0.16
sf.CFrame=CFrame.new(hp.X-sx/c,ft+2.95,hp.Z-sz/c) sf.Parent=m table.insert(out,string.format("pole x %.2f..%.2f mean %.2f,%.2f",lo,hi,sx/c,sz/c))
local f=math.min(m.LeftFoot.Position.Y-m.LeftFoot.Size.Y/2,m.RightFoot.Position.Y-m.RightFoot.Size.Y/2)
table.insert(out,"height "..tostring(m:GetExtentsSize()))
return table.concat(out,"\n")
