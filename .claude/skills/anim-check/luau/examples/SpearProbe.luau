-- Example from the lightning spear job (2026-12-03). It was used as ReplicatedStorage.SpearProbe and run in the Client datamodel.
-- It is project-specific (previewUi, ProbeGripRear/Front, SpearThrustProbe), so copy the pattern and do not reuse it blind:
--   setup()  : opens the preview, finds the rig and keeps the context in _G.__ctx for later execute_luau calls
--   probe()  : freezes each frame with a 0..1 attribute and measures hand-to-grip distance, wrist swing/twist,
--              forearm roll (swing-twist split), foot drift, glove gap, and idle drift over 30 frames, then returns ONE line
--   cam()    : a fixed camera bound at RenderPriority.Last+10. Pairs (idle and hit) must reuse the same dir.
--   fxOff()  : WARNING: leaves Beams on in some versions. Use AnimShot.fxOff instead.
local RS=game:GetService("RunService")
local M={}
local function w(n) for i=1,n do RS.Heartbeat:Wait() end end
local function J(body,n) for _,d in body:GetDescendants() do if d.Name==n and d:IsA("AnimationConstraint") then return d end end end
-- swing/twist decomposition of a joint Transform around a bone axis: returns swingDeg, twistDeg, totalDeg
local function decomp(T,axis) local ax,a=T:ToAxisAngle() local v=ax*math.sin(a/2) local qw=math.cos(a/2)
 local pa=v:Dot(axis) local n=math.sqrt(pa*pa+qw*qw) local tw=n<1e-6 and 0 or math.deg(2*math.atan2(pa/n,qw/n))
 return math.deg(2*math.acos(math.clamp(n,-1,1))),tw,math.deg(math.abs(a)) end
function M.setup()
 local pl=game.Players.LocalPlayer local pg=pl:WaitForChild("PlayerGui") task.wait(3)
 require(pl.PlayerScripts.TS.previewUi).openLookPreview(pg,function() end)
 local gui=pg:WaitForChild("LookPreviewGui",10) gui:SetAttribute("DebugOutfit","lightning") gui:SetAttribute("DebugEquip","lightning")
 local rear for i=1,100 do for _,d in workspace:GetDescendants() do if d.Name=="ProbeGripRear" then rear=d end end if rear then break end task.wait(0.1) end
 local c={gui=gui,rear=rear,root=rear.Parent,body=rear.Parent.Parent,gear=rear.Parent.Parent.Parent,front=rear.Parent.ProbeGripFront,tpl=game.ReplicatedStorage.LookMeshes.lightning_weapon}
 c.A={} for _,s in {"Right","Left"} do local e,wr=J(c.body,s.."Elbow"),J(c.body,s.."Wrist")
  c.A[s]={e=e,w=wr,L2=(e.Attachment1.CFrame:Inverse()*wr.Attachment0.CFrame).Position.Unit,c=c.body:FindFirstChild("OutfitHand"..s,true).ProbeContact} end
 c.lf,c.rf=c.body:FindFirstChild("LeftFoot",true),c.body:FindFirstChild("RightFoot",true)
 w(30) _G.__ctx=c return c
end
function M.arm(c,side) local a=c.A[side] local tgt=side=="Right" and c.rear.WorldPosition or c.front.WorldPosition
 local ws,wt=decomp(a.w.Transform,a.L2) local es,et,etot=decomp(a.e.Transform,a.L2)
 return {det=(a.c.WorldPosition-tgt).Magnitude,wsw=ws,wtw=wt,el=etot,etw=et} end
function M.probe(c,verbose)
 local out={} local lf0,rf0 local X={det=0,wsw=0,wtw=0,etw=0,foot=0,elRmin=999,elRmax=0}
 for f=0,15 do c.gear:SetAttribute("SpearThrustProbe",f/15) w(3)
  if f==0 then lf0,rf0=c.lf.Position,c.rf.Position end
  local s=string.format("F%02d",f)
  for _,side in {"Right","Left"} do local m=M.arm(c,side)
   X.det=math.max(X.det,m.det) X.wsw=math.max(X.wsw,m.wsw) X.wtw=math.max(X.wtw,math.abs(m.wtw)) X.etw=math.max(X.etw,math.abs(m.etw))
   s=s..string.format(" %s det%.3f wSw%.0f wTw%.0f el%.0f elTw%.0f",side:sub(1,1),m.det,m.wsw,m.wtw,m.el,m.etw) end
  X.gap=math.min(X.gap or 99,(c.body:FindFirstChild('OutfitHandRight',true).Position-c.body:FindFirstChild('OutfitHandLeft',true).Position).Magnitude) X.foot=math.max(X.foot,(c.lf.Position-lf0).Magnitude,(c.rf.Position-rf0).Magnitude)
  table.insert(out,s.." d="..string.format("%.2f",c.gear:GetAttribute("ProbeThrustD"))) end
 c.gear:SetAttribute("SpearThrustProbe",nil) w(5)
 local idle=0 for i=1,30 do w(1) idle=math.max(idle,M.arm(c,"Right").det,M.arm(c,"Left").det) end
 local sum=string.format("MAX det=%.3f wristSwing=%.0f wristTwist=%.0f forearmRoll=%.0f foot=%.3f idle30=%.3f minGloveGap=%.2f",X.det,X.wsw,X.wtw,X.etw,X.foot,idle,X.gap)
 if verbose then table.insert(out,sum) return table.concat(out,"\n") end return sum
end
function M.cam(c,dir) local root=c.root local cf=root.CFrame local t=cf.Position+cf.LookVector*1.5 _G.__camDir=dir
 pcall(function() RS:UnbindFromRenderStep("LookPreviewCamera") end) pcall(function() RS:UnbindFromRenderStep("SpearShotCam") end) c.gui.Enabled=false
 local cam=workspace.CurrentCamera
 RS:BindToRenderStep("SpearShotCam",Enum.RenderPriority.Last.Value+10,function() local d=_G.__camDir cam.CameraType=Enum.CameraType.Scriptable cam.CFrame=CFrame.lookAt(t+cf.RightVector*d.X+cf.LookVector*d.Z+Vector3.new(0,d.Y,0),t+Vector3.new(0,_G.__camLift or 0,0)) end)
end
function M.fxOff(c) for _,d in c.gear:GetDescendants() do if d:IsA("ParticleEmitter") then d.Enabled=false d:Clear() elseif d:IsA("Beam") or d:IsA("Trail") or d:IsA("Light") then d.Enabled=false end end end
return M
