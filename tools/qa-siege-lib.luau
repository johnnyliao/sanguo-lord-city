local Players=game:GetService("Players") local CS=game:GetService("CollectionService")
local RunService=game:GetService("RunService")
local P=Players.LocalPlayer or Players:GetPlayers()[1]
local function ch() return P.Character end
local function hrp() return ch() and ch():FindFirstChild("HumanoidRootPart") end
local function hum() return ch() and ch():FindFirstChildOfClass("Humanoid") end
local function plot(n) return workspace.World:FindFirstChild(string.format("Plot%02d",n)) end
local function stands(n) local t={} local d=plot(n):FindFirstChild("Displays")
	for _,m in ipairs(d and d:GetChildren() or {}) do if m:FindFirstChild("HumanoidRootPart") then table.insert(t,m) end end return t end
local function garr() local t={} for _,m in ipairs(workspace:GetChildren()) do if m.Name:sub(1,9)=="Garrison_" then table.insert(t,m) end end table.sort(t,function(a,b) return a.Name<b.Name end) return t end
local function flat(v) return Vector3.new(v.X,0,v.Z) end
local function promptOf(m) return m:FindFirstChildWhichIsA("ProximityPrompt",true) end
local function carried() local f=workspace:FindFirstChild("StealGenerals") local t={} for _,m in ipairs(f and f:GetChildren() or {}) do if m.Name:sub(1,10)~="NpcCaptive" then table.insert(t,m) end end return t end
local function front(m,d) local r=m:FindFirstChild("HumanoidRootPart")
	local pos=r.Position+flat(r.CFrame.LookVector).Unit*(d or 6)
	return CFrame.lookAt(pos,Vector3.new(r.Position.X,pos.Y,r.Position.Z)) end
local function err(m) return m end
local function J(t) return game:GetService("HttpService"):JSONEncode(t) end
-- camera: execute_luau resets CameraType on return, so it is held by a render-step binding until freeCam()
local function hold(cf) RunService:UnbindFromRenderStep("QaCam")
	RunService:BindToRenderStep("QaCam",Enum.RenderPriority.Camera.Value+1,function() local c=workspace.CurrentCamera c.CameraType=Enum.CameraType.Scriptable c.CFrame=cf end) end
local function blocked(from,to,m) local params=RaycastParams.new() params.FilterType=Enum.RaycastFilterType.Exclude local ex={m}
	for _=1,10 do params.FilterDescendantsInstances=ex local hit=workspace:Raycast(from,to-from,params) if not hit then return nil end
		if hit.Instance.Transparency>0.7 then table.insert(ex,hit.Instance) else return hit.Instance end end return nil end
-- the direction / height with the fewest rays (torso, head, feet of every subject) blocked
local function frame(target,base,angles,dist,h,subjects)
	base=flat(base).Unit
	if not subjects then subjects={} for _,m in ipairs(garr()) do table.insert(subjects,m) end end
	local best,bn
	for _,k in ipairs({h,h+1.5,h+3}) do for _,a in ipairs(angles) do
		local p=target+CFrame.Angles(0,math.rad(a),0):VectorToWorldSpace(base)*dist+Vector3.new(0,k,0) local n=0
		for _,m in ipairs(subjects) do local r=m:FindFirstChild("HumanoidRootPart") local head=m:FindFirstChild("Head")
			for _,q in ipairs({r and r.Position,head and head.Position,r and r.Position-Vector3.new(0,2.4,0)}) do if blocked(p,q,m) then n+=1 end end end
		if not bn or n<bn then best,bn=p,n end
	end end
	hold(CFrame.lookAt(best,target))
end
local function freeCam() RunService:UnbindFromRenderStep("QaCam") workspace.CurrentCamera.CameraType=Enum.CameraType.Custom end
local function remote(n) for _,d in ipairs(game:GetService("ReplicatedStorage"):GetDescendants()) do if d.Name==n and d:IsA("RemoteEvent") then return d end end end
-- client: hit the nearest standing guard until none is left
local function attack(limit)
	local atk=remote("Attack") local t0=os.clock()
	while os.clock()-t0<(limit or 30) do
		local r=hrp() local best,bd
		for _,m in ipairs(CS:GetTagged("FieldEnemy")) do
			if m.Name:sub(1,9)=="Garrison_" and m:FindFirstChild("HumanoidRootPart") then
				local d=(m.HumanoidRootPart.Position-r.Position).Magnitude if not bd or d<bd then best,bd=m,d end end
		end
		if not best then return os.clock()-t0 end
		local dir=flat(best.HumanoidRootPart.Position-r.Position).Unit
		if bd>7 then r.CFrame=CFrame.lookAt(best.HumanoidRootPart.Position-dir*5,best.HumanoidRootPart.Position-dir*5+dir)
		else r.CFrame=CFrame.lookAt(r.Position,r.Position+dir) end
		atk:FireServer(dir) task.wait(0.45)
	end
	return -1
end
-- client: on-screen evidence for an image (subject head/feet, height share, blockers, big GUI over it)
local function shows(g) while g and g:IsA("GuiObject") do if not g.Visible then return false end g=g.Parent end return g~=nil and (not g:IsA("ScreenGui") or g.Enabled) end
local function evidence(models)
	local cam=workspace.CurrentCamera local vp=cam.ViewportSize local out={vp=tostring(vp),camType=cam.CameraType.Name,subjects={},guis={},big={}}
	local boxes={}
	for _,m in ipairs(models) do
		local head=m:FindFirstChild("Head") local feet,fy={},math.huge local x0,y0,x1,y1=math.huge,math.huge,-math.huge,-math.huge
		for _,n in ipairs({"LeftFoot","RightFoot"}) do local f=m:FindFirstChild(n) if f and f.Position.Y<fy then feet,fy=f,f.Position.Y end end
		for _,p in ipairs(m:GetDescendants()) do if p:IsA("BasePart") and p.Transparency<0.9 and not p:FindFirstAncestor("Weapon") then
			for _,a in ipairs({-1,1}) do for _,b in ipairs({-1,1}) do for _,c in ipairs({-1,1}) do
				local v=cam:WorldToViewportPoint(p.CFrame:PointToWorldSpace(p.Size/2*Vector3.new(a,b,c))) if v.Z>0 then x0,y0,x1,y1=math.min(x0,v.X),math.min(y0,v.Y),math.max(x1,v.X),math.max(y1,v.Y) end end end end end end
		local function pt(part) if not part or not part.Position then return "none" end local v=cam:WorldToViewportPoint(part.Position)
			local inside=v.Z>0 and v.X>=0 and v.Y>=0 and v.X<=vp.X and v.Y<=vp.Y
			local params=RaycastParams.new() params.FilterType=Enum.RaycastFilterType.Exclude local ex={m} local block
			for _=1,10 do params.FilterDescendantsInstances=ex local o=cam.CFrame.Position local hit=workspace:Raycast(o,part.Position-o,params) if not hit then break end
				if hit.Instance.Transparency>0.7 then table.insert(ex,hit.Instance) else block=hit.Instance:GetFullName():sub(-50) break end end
			return string.format("%d,%d %s%s",v.X,v.Y,inside and "in" or "OUT",block and (" blocked:"..block) or "") end
		table.insert(boxes,{x0,y0,x1,y1})
		table.insert(out.subjects,{camDist=m:FindFirstChild("HumanoidRootPart") and math.floor((m.HumanoidRootPart.Position-cam.CFrame.Position).Magnitude*10)/10,n=m.Name,head=pt(head),feet=pt(feet),h=math.floor((math.min(y1,vp.Y)-math.max(y0,0))/vp.Y*100)/100})
	end
	for _,sg in ipairs(P.PlayerGui:GetChildren()) do if sg:IsA("ScreenGui") and sg.Enabled then local any=false
		for _,g in ipairs(sg:GetDescendants()) do if g:IsA("GuiObject") and shows(g) and (g.BackgroundTransparency<0.95 or ((g:IsA("TextLabel") or g:IsA("TextButton")) and g.Text~="") or ((g:IsA("ImageLabel") or g:IsA("ImageButton")) and g.Image~="" and g.ImageTransparency<0.95)) then
			any=true local p,s=g.AbsolutePosition,g.AbsoluteSize if s.X*s.Y>vp.X*vp.Y*0.2 then
				for _,b in ipairs(boxes) do if p.X<b[3] and b[1]<p.X+s.X and p.Y<b[4] and b[2]<p.Y+s.Y then table.insert(out.big,sg.Name.."."..g.Name) break end end end end end
		if any then table.insert(out.guis,sg.Name) end end end
	local s=P.PlayerGui:FindFirstChild("SiegeUi") local pill=s and s.Siege if pill and pill.Visible then local l=pill:FindFirstChildWhichIsA("TextLabel",true) out.line=l.Text.." fits="..tostring(l.TextFits) end
	local pp=P.PlayerGui:FindFirstChild("ProximityPrompts") if pp then local t={} for _,d in ipairs(pp:GetDescendants()) do if d:IsA("TextLabel") and d.Text~="" then table.insert(t,d.Text) end end out.prompt=table.concat(t,"/") end
	return J(out)
end
