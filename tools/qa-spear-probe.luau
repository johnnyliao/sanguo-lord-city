-- Mac mini / Studio Client 實拍與數值量測腳本（依 lord-city-combat-motion 規範）
-- 用法：Studio 進入 Play（F5），確保主公手持長槍（一般槍／spear_4／F4 胡蘿蔔槍皆可），
-- 在 Client execute_luau 或命令列執行本腳本：
--   1. 自動量測 idle + 5 連擊（stroke1..stroke5）的雙手握距、身體 9 部位穿模、槍尖／槍尾離地、支撐腳滑移、最大關節角跳。
--   2. 將結果存於 _G.SpearQaResult 並回傳 JSON 摘要。
--   3. 接著可呼叫 _G.SpearQaShow("stroke1".."stroke5", "front"|"side"|"behind") 在空中擺出該招 6 格連拍靜態分身（QaPose），方便直接截圖驗收；呼叫 _G.SpearQaClear() 清除。
local RunService = game:GetService("RunService")
local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
assert(RunService:IsStudio() and RunService:IsClient() and RunService:IsRunning(), "需要 Studio Client Play 模式")

local player = Players.LocalPlayer
local ch = assert(player.Character, "尚未生成角色")
local hum = assert(ch:FindFirstChildOfClass("Humanoid"), "找不到 Humanoid")
local hr = assert(ch:FindFirstChild("HumanoidRootPart"), "找不到 HumanoidRootPart")
local weapon = assert(ch:FindFirstChild("Weapon"), "尚未裝備長槍 Weapon")
local attack = ReplicatedStorage:WaitForChild("FieldCombat"):WaitForChild("Attack")

local BODY = { "Head", "UpperTorso", "LowerTorso", "LeftUpperLeg", "LeftLowerLeg", "LeftFoot", "RightUpperLeg", "RightLowerLeg", "RightFoot" }
local ALL = { "Head", "UpperTorso", "LowerTorso", "LeftUpperLeg", "LeftLowerLeg", "LeftFoot", "RightUpperLeg", "RightLowerLeg", "RightFoot",
	"LeftUpperArm", "LeftLowerArm", "LeftHand", "RightUpperArm", "RightLowerArm", "RightHand" }

local parts = {}
for _, d in ch:GetDescendants() do
	if d:IsA("BasePart") and d.Transparency < 0.95 then table.insert(parts, d) end
end
local ground = hr.Position.Y - hum.HipHeight - hr.Size.Y / 2

local function gripPos(side)
	local h = ch:FindFirstChild(side .. "Hand")
	local a = h and h:FindFirstChild(side .. "GripAttachment")
	return a and a.WorldPosition or (h and h.Position or hr.Position)
end

local function spearEnds()
	local grip = weapon:FindFirstChild("WeaponGrip", true)
	local rootPart = (grip and grip.Parent and grip.Parent:IsA("BasePart")) and grip.Parent or weapon.PrimaryPart
	if not rootPart then return nil, nil end
	local butt, tip = math.huge, -math.huge
	for _, p in weapon:GetDescendants() do
		if p:IsA("BasePart") and p.Transparency < 0.95 then
			local rel = rootPart.CFrame:ToObjectSpace(p.CFrame)
			local reach = (math.abs(rel.RightVector.Y) * p.Size.X + math.abs(rel.UpVector.Y) * p.Size.Y + math.abs(rel.LookVector.Y) * p.Size.Z) * 0.5
			butt = math.min(butt, rel.Position.Y - reach)
			tip = math.max(tip, rel.Position.Y + reach)
		end
	end
	if butt >= tip then return nil, nil end
	return rootPart.CFrame * Vector3.new(0, tip, 0), rootPart.CFrame * Vector3.new(0, butt, 0)
end

local function segDist(p, a, b)
	local ab = b - a
	local denom = ab:Dot(ab)
	if denom < 1e-6 then return (p - a).Magnitude end
	local t = math.clamp((p - a):Dot(ab) / denom, 0, 1)
	return (p - (a + ab * t)).Magnitude
end

local clips = {}
local current = nil
local conn = RunService.Heartbeat:Connect(function()
	if not current then return end
	local tip, butt = spearEnds()
	if not tip then return end
	local f = {
		t = os.clock(), root = hr.CFrame, tip = tip, butt = butt,
		gr = gripPos("Right"), gl = gripPos("Left"),
		right = segDist(gripPos("Right"), butt, tip),
		left = segDist(gripPos("Left"), butt, tip),
		body = {}, size = {}, cf = {},
	}
	for _, n in ALL do
		local p = ch:FindFirstChild(n)
		if p and p:IsA("BasePart") then f.body[n] = p.CFrame f.size[n] = p.Size end
	end
	for i, p in parts do f.cf[i] = p.CFrame end
	table.insert(current.frames, f)
end)

local function record(name, dur, fire)
	current = { name = name, frames = {}, t0 = os.clock() }
	clips[name] = current
	if fire then attack:Fire(true) task.wait() attack:Fire(false) end
	task.wait(dur)
	current = nil
end

local cd = { 12 / 30, 11 / 30, 12 / 30, 11 / 30, 1.4 }
record("idle", 0.6, false)
for i = 1, 5 do
	record("stroke" .. i, cd[i], true)
end
conn:Disconnect()

local summary = {}
for name, c in clips do
	local r = { frames = #c.frames, rightMax = 0, leftMin = 99, leftMax = 0, tipMin = 99, buttMin = 99, pen = {}, slideMax = 0, jumpMax = 0 }
	local prev = nil
	for k, f in c.frames do
		r.rightMax = math.max(r.rightMax, f.right)
		r.leftMin = math.min(r.leftMin, f.left)
		r.leftMax = math.max(r.leftMax, f.left)
		r.tipMin = math.min(r.tipMin, f.tip.Y - ground)
		r.buttMin = math.min(r.buttMin, f.butt.Y - ground)
		local nSeg = math.max(10, math.ceil((f.tip - f.butt).Magnitude / 0.15))
		for _, bn in BODY do
			local cf, sz = f.body[bn], f.size[bn]
			if cf and sz then
				local half, deep = sz * 0.5, 0
				for i = 0, nSeg do
					local p = cf:PointToObjectSpace(f.butt:Lerp(f.tip, i / nSeg))
					deep = math.max(deep, math.min(half.X - math.abs(p.X), half.Y - math.abs(p.Y), half.Z - math.abs(p.Z)))
				end
				if deep > 0.05 then
					r.pen[bn] = math.max(r.pen[bn] or 0, math.floor(deep * 100) / 100)
				end
			end
		end
		if prev then
			local dt = math.max(f.t - prev.t, 1 / 240)
			for _, foot in { "LeftFoot", "RightFoot" } do
				local fp, pp, fsz = f.body[foot], prev.body[foot], f.size[foot]
				if fp and pp and fsz and (fp.Position.Y - fsz.Y * 0.5 - ground) < 0.2 then
					local d = ((fp.Position - pp.Position) * Vector3.new(1, 0, 1)).Magnitude
					r.slideMax = math.max(r.slideMax, d)
				end
			end
			local scale = math.min(1, (1 / 60) / dt)
			for _, bn in ALL do
				if prev.body[bn] and f.body[bn] then
					local _, ang = (prev.root:ToObjectSpace(prev.body[bn]):ToObjectSpace(f.root:ToObjectSpace(f.body[bn]))):ToAxisAngle()
					local deg = math.deg(math.abs(ang))
					if deg > 180 then deg = 360 - deg end
					r.jumpMax = math.max(r.jumpMax, deg * scale)
				end
			end
		end
		prev = f
	end
	for k, v in r do if type(v) == "number" then r[k] = math.floor(v * 100 + 0.5) / 100 end end
	summary[name] = r
end

_G.SpearQaStore = { parts = parts, clips = clips, ground = ground }
_G.SpearQaResult = summary

_G.SpearQaClear = function()
	local old = workspace:FindFirstChild("QaPose")
	if old then old:Destroy() end
	workspace.CurrentCamera.CameraType = Enum.CameraType.Custom
end

_G.SpearQaShow = function(clipName, view)
	_G.SpearQaClear()
	local c = assert(clips[clipName], "找不到 clip: " .. tostring(clipName))
	local folder = Instance.new("Folder")
	folder.Name = "QaPose"
	folder.Parent = workspace
	local base = Vector3.new(300, 500, 300)
	local dirs = { front = Vector3.new(0, 0, -1), side = Vector3.new(1, 0, 0), behind = Vector3.new(0, 0, 1) }
	local d = dirs[view or "front"] or dirs.front
	local right = (-d):Cross(Vector3.yAxis)
	local nShow = math.min(6, #c.frames)
	local spacing = 9
	for s = 1, nShow do
		local idx = math.max(1, math.min(#c.frames, math.round(1 + (s - 1) * (#c.frames - 1) / math.max(1, nShow - 1))))
		local f = c.frames[idx]
		local slot = base + right * ((s - (nShow + 1) / 2) * spacing)
		local shift = slot - Vector3.new(f.root.Position.X, ground, f.root.Position.Z)
		for k, p in parts do
			local copy = p:Clone()
			for _, x in copy:GetDescendants() do
				if not (x:IsA("SpecialMesh") or x:IsA("SurfaceAppearance") or x:IsA("Decal") or x:IsA("Texture")) then x:Destroy() end
			end
			copy.Anchored = true copy.CanCollide = false copy.CanQuery = false
			copy.CFrame = f.cf[k] + shift
			copy.Parent = folder
		end
	end
	local floor = Instance.new("Part")
	floor.Anchored = true floor.Size = Vector3.new(nShow * spacing + 12, 0.1, 18)
	floor.Position = base - Vector3.new(0, 0.06, 0)
	floor.Color = Color3.fromRGB(70, 90, 70) floor.Material = Enum.Material.SmoothPlastic floor.Parent = folder
	local cam = workspace.CurrentCamera
	cam.CameraType = Enum.CameraType.Scriptable
	cam.FieldOfView = 26
	cam.CFrame = CFrame.lookAt(base + Vector3.new(0, 3.2, 0) + d * 42, base + Vector3.new(0, 2.5, 0))
	return "shown " .. clipName .. " (" .. (view or "front") .. ")"
end

return HttpService:JSONEncode(summary)
