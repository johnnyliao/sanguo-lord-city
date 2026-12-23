-- Paste into execute_luau (Client, Play): drives every combo cut tick by tick on a test clock and reports what looks wrong.
-- Sword / fan lines: cut/tick, knees, feet and pelvis in root space (y,z), joints that jump in one tick.
-- Spear (five strokes, each started at its own cooldown): per stroke the worst shaft gaps, wrist bends, clearances and jumps, and the tip at each contact
-- (az from forward, + = right; y, horizontal distance in root space). Set qaKind to run one weapon only, qaBrief to drop the sword / fan pose lines.
local P=game.Players.LocalPlayer
local ch=P.Character or P.CharacterAdded:Wait()
local TS=P.PlayerScripts:WaitForChild("TS",10)
ch:WaitForChild("RightHand",10) task.wait(3)
local FW=require(TS.fieldWeapon)
local RS=game:GetService("RunService")
local root,hum=ch.HumanoidRootPart,ch.Humanoid
local out={"state "..hum:GetState().Name.." hip "..hum.HipHeight.." scale "..ch:GetScale()}
local function r(x) return math.round(x*100)/100 end
local function l(p) local v=root.CFrame:PointToObjectSpace(p) return r(v.Y)..","..r(v.Z) end
local J={}
for _,d in ch:GetDescendants() do if d:IsA("AnimationConstraint") then J[#J+1]=d end end
local function kn(s) local h=ch[s.."UpperLeg"][s.."HipRigAttachment"].WorldPosition local k=ch[s.."UpperLeg"][s.."KneeRigAttachment"].WorldPosition local a=ch[s.."LowerLeg"][s.."AnkleRigAttachment"].WorldPosition return math.round(math.deg(math.acos(math.clamp((h-k).Unit:Dot((a-k).Unit),-1,1)))) end
local leg={RightHip=1,RightKnee=1,RightAnkle=1,LeftHip=1,LeftKnee=1,LeftAnkle=1}
local SPEAR_CD={29,34,36,34,60}
local CONTACT={{9},{12},{8,19},{11},{28}}
local function angle(a,b) return math.deg(math.acos(math.clamp(a.Unit:Dot(b.Unit),-1,1))) end
local function boxGap(p,cf,size)
 local q=cf:PointToObjectSpace(p) local h=size/2
 local d=Vector3.new(math.max(math.abs(q.X)-h.X,0),math.max(math.abs(q.Y)-h.Y,0),math.max(math.abs(q.Z)-h.Z,0)).Magnitude
 if d==0 then d=-math.min(h.X-math.abs(q.X),h.Y-math.abs(q.Y),h.Z-math.abs(q.Z)) end
 return d
end
local function spearFrame()
 local w=ch.Weapon
 local trail=w:FindFirstChild("StrikeTrail",true)
 local shaft=trail.Parent
 local tip,butt=trail.Attachment1.WorldPosition,shaft.CFrame:PointToWorldSpace(Vector3.new(0,-shaft.Size.Y/2-0.2,0))
 local d=(tip-butt).Unit
 local m={trail=trail.Enabled,tip=root.CFrame:PointToObjectSpace(tip),butt=root.CFrame:PointToObjectSpace(butt)}
 for _,s in {"Right","Left"} do
  local hand,low=ch[s.."Hand"],ch[s.."LowerArm"]
  local g=hand[s.."GripAttachment"].WorldPosition
  m["gap"..s]=((g-butt)-d*(g-butt):Dot(d)).Magnitude
  local wrist=hand[s.."WristRigAttachment"].WorldPosition
  local elbow=low[s.."ElbowRigAttachment"].WorldPosition
  m["wrist"..s]=angle(wrist-elbow,-hand.CFrame.UpVector)
  m["elbow"..s]=boxGap(elbow,ch.UpperTorso.CFrame,ch.UpperTorso.Size)
 end
 local head,torso,low=9,9,9
 for i=0,80 do
  local p=butt:Lerp(tip,i/80)
  head=math.min(head,(p-ch.Head.Position).Magnitude-ch.Head.Size.X/2)
  torso=math.min(torso,boxGap(p,ch.UpperTorso.CFrame,ch.UpperTorso.Size),boxGap(p,ch.LowerTorso.CFrame,ch.LowerTorso.Size))
  low=math.min(low,root.CFrame:PointToObjectSpace(p).Y)
 end
 m.head,m.torso,m.low=head,torso,low
 m.lh=ch.LeftHand.LeftGripAttachment.WorldPosition
 return m
end
for _,case in {{"sword","sword_3",21},{"fan","fan_3",36},{"spear","spear_3"},{"sword","sword_4",21,true},{"spear","spear_4",nil,true}} do
 local kind,id,cd,run=table.unpack(case)
 if qaKind and qaKind~=kind then continue end
 local spear=kind=="spear"
 FW.equipFieldWeapon(ch,kind,id)
 local clock={time=0,speed=1}
 local sw=FW.createWeaponSwing(ch,kind,clock)
 task.wait(0.8)
 local spin=0
 local mover=run and RS.Stepped:Connect(function() spin+=0.02 local v=root.AssemblyLinearVelocity root.AssemblyLinearVelocity=Vector3.new(16*math.cos(spin),v.Y,16*math.sin(spin)) end)
 if run then task.wait(0.4) end
 local prev,n,worst={},0,0
 out[#out+1]="== "..kind..(run and " run" or "")
 local starts,total={},0
 for i=1,spear and 5 or 4 do starts[total]=i total+=spear and SPEAR_CD[i] or cd end
 local lt,stat=0,nil
 local function flush()
  if not stat then return end
  out[#out+1]=string.format("s%d gap R%.2f L%.2f(n%d) wrist R%d L%d elbow %.2f/%.2f head %.2f torso %.2f low %.2f jmax %d(%s) trail %s%s",stat.n,stat.gr,stat.gl,stat.ln,stat.wr,stat.wl,stat.er,stat.el,stat.head,stat.torso,stat.low,stat.j,stat.jn,stat.trail,stat.c)
  stat=nil
 end
 for t=0,total+(spear and 45 or 20) do
  if starts[t] then if spear then flush() end n=starts[t] sw.play(n) lt=0 if spear then stat={n=n,gr=0,gl=0,ln=0,wr=0,wl=0,er=9,el=9,head=9,torso=9,low=9,j=0,jn="-",trail="",c="",on=false} end end
  RS.Heartbeat:Wait()
  local s={}
  for _,j in J do
   local p=prev[j]
   if p then
    local _,a=(p:Inverse()*j.Transform):ToAxisAngle() a=math.deg(math.abs(a)) if a>180 then a=360-a end
    if stat and a>stat.j and not (run and leg[j.Name]) then stat.j=math.round(a) stat.jn=j.Name.."@"..lt end
    if a>(leg[j.Name] and (run and 40 or 25) or 50) then s[#s+1]=j.Name..math.round(a) end
   end
   prev[j]=j.Transform
  end
  if spear then
   local m=spearFrame()
   stat.gr=math.max(stat.gr,m.gapRight)
   -- The left hand counts as gripping while it is near the shaft; frames where it has clearly let go are counted apart.
   if m.gapLeft<0.35 then stat.gl=math.max(stat.gl,m.gapLeft) else stat.ln+=1 end
   stat.wr=math.max(stat.wr,math.round(m.wristRight)) stat.wl=math.max(stat.wl,math.round(m.wristLeft))
   stat.er=math.min(stat.er,m.elbowRight) stat.el=math.min(stat.el,m.elbowLeft)
   stat.head=math.min(stat.head,m.head) stat.torso=math.min(stat.torso,m.torso) stat.low=math.min(stat.low,m.low)
   if m.trail~=stat.on then stat.on=m.trail stat.trail..=(m.trail and " " or "-")..lt end
   if table.find(CONTACT[n],lt) then
    local p=m.tip
    stat.c..=string.format(" | @%d az %d y %.1f d %.1f lgap %.2f",lt,math.round(math.deg(math.atan2(p.X,-p.Z))),p.Y,math.sqrt(p.X*p.X+p.Z*p.Z),m.gapLeft)
   end
   if #s>0 then out[#out+1]=" JUMP "..n.."/"..lt.." "..table.concat(s," ") end
  else
   local u=t<cd*4 and t%cd or t-cd*3
   if #s>0 or (not qaBrief and not run and u<50 and (u==0 or u==5 or u==8 or u==12 or u==20 or u==40)) then
    out[#out+1]=n.."/"..u.." kn "..kn("Right").." "..kn("Left").." RF "..l(ch.RightFoot.Position).." LF "..l(ch.LeftFoot.Position).." pel "..l(ch.LowerTorso.Position).." kneeY "..l(ch.RightLowerLeg.RightKneeRigAttachment.WorldPosition).." | "..table.concat(s," ")
   end
  end
  lt+=1
  clock.time+=1/60
 end
 flush()
 if spear then
  local m=spearFrame()
  out[#out+1]=string.format("end: trail %s tip %.1f,%.1f,%.1f gapR %.2f",tostring(m.trail),m.tip.X,m.tip.Y,m.tip.Z,m.gapRight)
 end
 if mover then out[#out+1]="speed "..r(root.AssemblyLinearVelocity.Magnitude) mover:Disconnect() end
 sw.destroy() task.wait(0.3)
end
return table.concat(out,"\n")
