-- 註：高空草稿（ZhangJiao Work、Draft v1、ZhangJiaoGourd Draft）已於 2026-12-30 清掉。正式模型在 ServerStorage.Avatars/Weapons 的 zhangjiao。
--     要重跑本腳本，先用 model-drafts.json 的素材編號重建草稿。
-- 組正式模型 + 解關鍵姿勢
for _,n in {"zhangjiao","ZJPoses","ZJWeaponTpl"} do local o=workspace:FindFirstChild(n) if o then o:Destroy() end end
local out={} local HS=game:GetService("HttpService")
local work=workspace["ZhangJiao Work"]
local m=workspace["ZhangJiao Draft v1"]:Clone() m.Name="zhangjiao"
for n,id in {Head="100943352572333",UpperTorso="123575448750235",LowerTorso="75376712489495",RightUpperLeg="122910371646986"} do m[n]:FindFirstChildOfClass("SurfaceAppearance").ColorMap="rbxassetid://"..id end
local function A(x,y,z) return CFrame.Angles(math.rad(x),math.rad(y),math.rad(z)) end
m.Parent=workspace m:PivotTo(CFrame.new(950,4000,-700))
local restFoot=math.min(m.LeftFoot.Position.Y-m.LeftFoot.Size.Y/2,m.RightFoot.Position.Y-m.RightFoot.Size.Y/2)-m.HumanoidRootPart.Position.Y
-- teeth
local t=work.BuckTeeth:Clone() t.CFrame=m.Head.CFrame*(work.Head.CFrame:Inverse()*work.BuckTeeth.CFrame) t.Parent=m
local w=Instance.new("WeldConstraint") w.Part0=m.Head w.Part1=t w.Parent=t
-- weapon template: grip so that it sits exactly like the approved pose
local tpl=Instance.new("Model") tpl.Name="ZJWeaponTpl" local wp=work.Weapon:Clone() wp.Name="Staff" wp.Anchored=false wp.Massless=true wp.Parent=tpl tpl.PrimaryPart=wp
local g=Instance.new("Attachment") g.Name="RightGrip" local hg=work.RightHand:FindFirstChild("RightGripAttachment") table.insert(out,"handgrip "..tostring(hg~=nil))
g.CFrame=work.Weapon.CFrame:Inverse()*work.RightHand.CFrame*hg.CFrame g.Parent=wp tpl.Parent=workspace
local Hidle=work.HumanoidRootPart.CFrame.Rotation:Inverse()*work.RightHand.CFrame.Rotation
local order={"Root","Waist","Neck","LeftHip","LeftKnee","LeftAnkle","RightHip","RightKnee","RightAnkle"}
local legs={LeftHip={20,0,0},RightHip={20,0,0},LeftKnee={-24,0,0},RightKnee={-24,0,0},LeftAnkle={10,0,0},RightAnkle={10,0,0}}
-- r/l: hand targets in root space; rt: staff tilt; lw: left wrist
local POSES={
 idle={waist={-42,0,0},neck={41,0,9},r={1.35,-0.35,-1.45},l={-0.15,-0.4,-1.75},lw={22,0,0}},
 rub={waist={-48,10,0},neck={46,-10,20},r={1.3,-0.4,-1.45},l={0.0,0.0,-1.95},lw={45,0,0}},
 walk={waist={-56,0,0},neck={54,0,4},r={1.45,-0.1,-1.7},l={-0.95,-0.55,-1.2},lw={10,0,0},rt={-14,0,0},legs={LeftHip={42,0,0},LeftKnee={-30,0,0},LeftAnkle={-6,0,0},RightHip={-14,0,0},RightKnee={-22,0,0},RightAnkle={26,0,0}}},
 thunder={waist={2,-8,0},neck={18,6,0},r={1.5,1.6,-0.8},l={-1.85,1.35,-0.6},lw={-20,0,0},rt={8,0,-8}},
 thunderHit={waist={-58,6,0},neck={52,0,-4},r={1.2,-0.5,-2.2},l={-1.0,-0.6,-2.1},lw={-30,0,0},rt={-34,0,0},legs={LeftHip={46,0,0},LeftKnee={-44,0,0},LeftAnkle={4,0,0},RightHip={-6,0,0},RightKnee={-30,0,0},RightAnkle={30,0,0}}},
 sealWind={waist={-18,40,0},neck={20,-36,8},r={1.45,-0.3,-1.0},l={-1.35,0.85,-1.3},lw={10,0,0},rt={6,0,0}},
 sealThrow={waist={-42,-30,0},neck={40,28,0},r={1.5,-0.3,-0.7},l={-0.55,0.25,-2.6},lw={-10,0,0},rt={6,0,0},legs={LeftHip={40,0,0},LeftKnee={-32,0,0},LeftAnkle={-2,0,0},RightHip={-8,0,0},RightKnee={-22,0,0},RightAnkle={26,0,0}}},
 drink={waist={10,0,0},neck={36,0,-8},r={1.5,-0.3,-0.8},l={-0.25,1.0,-1.45},lw={50,0,0}},
 stagger={waist={46,16,8},neck={-40,-12,-14},r={2.0,0.35,0.1},l={-2.1,0.75,-0.3},lw={0,0,0},rt={22,0,-28},legs={LeftHip={34,0,0},LeftKnee={-20,0,0},LeftAnkle={-4,0,0},RightHip={-24,0,0},RightKnee={-26,0,0},RightAnkle={34,0,0}}},
 transform={waist={16,0,0},neck={22,0,0},r={1.95,1.25,-0.3},l={-1.95,1.3,-0.3},lw={-30,0,0},rt={6,0,-16}},
}
local F=Instance.new("Folder") F.Name="ZJPoses" F.Parent=workspace local col=1 local res={}
local names={} for n in POSES do table.insert(names,n) end table.sort(names)
-- 符水葫蘆（mesh 76663434066907）：壺嘴在嘴邊、壺底朝上，左手托在腰身下方；焊在左手，平常透明
local GL=1.5 local gsrc=workspace["ZhangJiaoGourd Draft"]:FindFirstChildWhichIsA("MeshPart",true)
if ONLY then names=ONLY end
for _,name in names do local D=POSES[name]
 local c=m:Clone() c.Name=name c.Humanoid.DisplayDistanceType=Enum.HumanoidDisplayDistanceType.None for _,d in c:GetDescendants() do if d:IsA("BasePart") then d.Anchored=true end end c.Parent=F
 c:PivotTo(CFrame.new(950+col*200,4000,-700)) col+=1 local rcf=c.HumanoidRootPart.CFrame
 local J={} for _,d in c:GetDescendants() do if d:IsA("AnimationConstraint") then J[d.Name]=d end end
 local P={Root={0,0,0},Waist=D.waist,Neck=D.neck,LeftWrist=D.lw} for k,v in legs do P[k]=(D.legs and D.legs[k]) or v end
 local neckOff=(name=="idle" or name=="rub" or name=="walk") and CFrame.new(0,-0.03,-0.14) or CFrame.identity local drop=0
 local function step(n) local j=J[n] local a0,a1=j.Attachment0,j.Attachment1 local r=a0.CFrame.Rotation local p=P[n] or {0,0,0} local M=A(p[1],p[2],p[3]) if n=="Neck" then M=neckOff*M elseif n=="Root" then M=CFrame.new(0,-drop,0)*M end
  a1.Parent.CFrame=a0.WorldCFrame*(r:Inverse()*M*r)*a1.CFrame:Inverse() end
 for _,n in order do step(n) end
 local foot=math.min(c.LeftFoot.Position.Y-c.LeftFoot.Size.Y/2,c.RightFoot.Position.Y-c.RightFoot.Size.Y/2)-rcf.Position.Y drop=foot-restFoot for _,n in order do step(n) end
 local errs="" local ut=c.UpperTorso
 local rt=D.rt or {0,0,0} local H=rcf.Rotation*A(rt[1],rt[2],rt[3])*Hidle local jw=J.RightWrist local rw=jw.Attachment0.CFrame.Rotation local a1w=jw.Attachment1.CFrame.Rotation
 local MI=A(5,28,8) local function wristM() return c.RightLowerArm.CFrame.Rotation:Inverse()*H*a1w*rw:Inverse() end
 local function dev() local _,ang=(MI:Inverse()*wristM()):ToAxisAngle() return math.deg(ang) end
 local gcf if name=="drink" then local hd=c.Head.CFrame local d=hd:VectorToWorldSpace(Vector3.new(-0.12,-0.12,-1)).Unit local p=hd*Vector3.new(0,-0.78,-1.12) local ctr=p+d*(GL/2)
  local up=-d local rgt=(hd.RightVector-up*hd.RightVector:Dot(up)).Unit gcf=CFrame.fromMatrix(ctr,rgt,up)
  local side=(-rcf.RightVector*0.6-Vector3.yAxis) side=(side-d*side:Dot(d)).Unit local q=rcf:PointToObjectSpace(p+d*0.72+side*0.42) D.l={q.X,q.Y+drop,q.Z} errs..=string.format(" gourd target %.2f %.2f %.2f",q.X,q.Y,q.Z) end
 for _,s in {"Left","Right"} do local T=s=="Right" and D.r or D.l local gp=rcf:PointToWorldSpace(Vector3.new(T[1],T[2]-drop,T[3])) local v={30,0,0,50,0}
  local function err(q) P[s.."Shoulder"]={q[1],q[2],q[3]} P[s.."Elbow"]={q[4],q[5],0} step(s.."Shoulder") step(s.."Elbow") step(s.."Wrist") local e=(c[s.."Hand"].Position-gp).Magnitude local reg=0 for i=1,5 do reg+=math.abs(q[i])*0.0008 end if s=="Right" then reg+=math.max(0,dev()-12)*0.006 end return e+reg end
  local best,bv=9 for _,st0 in {{30,0,0,50,0},{100,0,0,30,0},{60,0,(s=="Right" and 60 or -60),40,0}} do local v=st0 local b=err(v) local st=20 while st>1 do local imp=false for i=1,5 do for _,q in {st,-st} do local z=table.clone(v) z[i]=math.clamp(z[i]+q,(i==4) and -5 or -150,(i==4) and 130 or 150) local e=err(z) if e<b-1e-4 then b=e v=z imp=true end end end if not imp then st/=2 end end if b<best then best=b bv=v end end
  err(bv) errs..=string.format(" %s %.2f",s,best) end
 local M=wristM() local dv=dev() if dv>40 then M=MI:Lerp(M,40/dv) end errs..=string.format(" wrist %.0f",dv)  local x,y,z=M:ToEulerAnglesXYZ() P.RightWrist={math.deg(x),math.deg(y),math.deg(z)} step("RightWrist")
 c.BuckTeeth.CFrame=c.Head.CFrame*(m.Head.CFrame:Inverse()*m.BuckTeeth.CFrame) local W=wp:Clone() W.Anchored=true W.CFrame=c.RightHand.CFrame*c.RightHand.RightGripAttachment.CFrame*g.CFrame:Inverse() W.Parent=c

 if gcf then local g0=gsrc:Clone() g0.Name="Gourd" g0.Size=gsrc.Size*(GL/gsrc.Size.Y) g0.CanCollide=false g0.CanQuery=false g0.CanTouch=false g0.Massless=true g0.Anchored=true g0.CFrame=gcf g0.Parent=c
  local g1=g0:Clone() g1.Anchored=false g1.Transparency=1 g1.CFrame=m.LeftHand.CFrame*c.LeftHand.CFrame:ToObjectSpace(gcf) g1.Parent=m local gw=Instance.new("WeldConstraint") gw.Part0=m.LeftHand gw.Part1=g1 gw.Parent=g1 end
 for k,v in P do for i=1,3 do v[i]=math.round(v[i]*10)/10 end end P.Root=nil res[name]=P res[name].drop=math.round(drop*1000)/1000
 table.insert(out,name..errs.." drop "..string.format("%.3f",drop)) end
workspace.ZJPoses:SetAttribute("n",col)
return table.concat(out,"\n").."\nJSON"..HS:JSONEncode(res)
