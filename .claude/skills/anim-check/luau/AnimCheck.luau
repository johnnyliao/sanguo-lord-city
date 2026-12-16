-- ReplicatedStorage.AnimCheck (ModuleScript)
-- 動畫檢測核心：逐格取樣數據、產生殘影圖、慢速錄影模式。

local RunService = game:GetService("RunService")
local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")

local M = {}

-- ───────── 工具函式 ─────────

local function resolve(root: Instance, path: string): Instance?
	local node: Instance? = root
	for seg in string.gmatch(path, "[^/]+") do
		node = node and node:FindFirstChild(seg)
		if not node then
			return nil
		end
	end
	return node
end

local function worldPos(inst: Instance): Vector3
	if inst:IsA("Attachment") then
		return inst.WorldPosition
	end
	return (inst :: BasePart).Position
end

local function r2(x: number): number
	return math.round(x * 100) / 100
end

-- {7,8,9,12} -> "7-9,12"
local function ranges(list: { number }): string
	if #list == 0 then
		return ""
	end
	local out = {}
	local s, p = list[1], list[1]
	for i = 2, #list + 1 do
		local v = list[i]
		if v ~= p + 1 then
			table.insert(out, if s == p then tostring(s) else (s .. "-" .. p))
			s = v
		end
		p = v
	end
	return table.concat(out, ",")
end

local function settle()
	-- 等動畫與 IKControl 都套用到骨架上
	RunService.Heartbeat:Wait()
	RunService.Heartbeat:Wait()
end

local function poseAt(track: AnimationTrack, f: number, fps: number)
	track.TimePosition = math.min(f / fps, math.max(track.Length - 1e-3, 0))
	settle()
end

local function frameCount(track: AnimationTrack, fps: number): number
	return math.floor(track.Length * fps + 0.5)
end

-- ───────── 準備 ─────────

function M.prepare(char: Model, cfg)
	local hum = char:WaitForChild("Humanoid") :: Humanoid
	local animator = hum:WaitForChild("Animator") :: Animator

	-- 關掉預設 Animate，停掉所有播放中的動畫，避免干擾
	local animate = char:FindFirstChild("Animate")
	if animate and animate:IsA("BaseScript") then
		animate.Enabled = false
	end
	for _, t in ipairs(animator:GetPlayingAnimationTracks()) do
		t:Stop(0)
	end

	local hrp = char:WaitForChild("HumanoidRootPart") :: BasePart
	hrp.Anchored = true

	local anim = Instance.new("Animation")
	anim.AnimationId = cfg.AnimationId
	local track = animator:LoadAnimation(anim)
	track.Priority = Enum.AnimationPriority.Action4
	track.Looped = false
	track:Play(0)
	track:AdjustSpeed(0)

	local t0 = os.clock()
	while track.Length == 0 and os.clock() - t0 < 10 do
		RunService.Heartbeat:Wait()
	end
	assert(track.Length > 0, "動畫載入失敗（ID 錯誤或沒有權限）：" .. tostring(cfg.AnimationId))
	return track, hrp
end

-- ───────── 第 1 層：數據檢測 ─────────

local function readMarkers(cfg, fps: number)
	local ok, result = pcall(function()
		local KSP = game:GetService("KeyframeSequenceProvider")
		local kfs = KSP:GetKeyframeSequenceAsync(cfg.AnimationId)
		local list = {}
		for _, kf in ipairs(kfs:GetChildren()) do
			if kf:IsA("Keyframe") then
				local frame = math.round(kf.Time * fps)
				for _, m in ipairs(kf:GetMarkers()) do
					table.insert(list, { name = m.Name, frame = frame })
				end
				if kf.Name ~= "Keyframe" then
					table.insert(list, { name = kf.Name, frame = frame, legacy = true })
				end
			end
		end
		table.sort(list, function(a, b)
			return a.frame < b.frame
		end)
		return list
	end)
	if ok then
		return result
	end
	return "unavailable"
end

function M.probe(char: Model, cfg, track: AnimationTrack, hrp: BasePart)
	local fps = cfg.FPS or 30
	local n = frameCount(track, fps)

	local pts, missing = {}, {}
	for k, path in pairs(cfg.Points or {}) do
		local inst = resolve(char, path)
		if inst then
			pts[k] = inst
		else
			table.insert(missing, k .. "=" .. path)
		end
	end

	local samples = {}
	for f = 0, n do
		poseAt(track, f, fps)
		local row = {}
		for k, inst in pairs(pts) do
			row[k] = worldPos(inst)
		end
		samples[f] = row
	end

	local res = {
		name = cfg.Name,
		length = r2(track.Length),
		frames = n,
		fps = fps,
		missingPoints = missing,
		markers = readMarkers(cfg, fps),
		attach = {},
		feet = {},
		paths = {},
		hit = nil :: any,
		pass = true,
	}

	-- 貼合檢查
	for _, a in ipairs(cfg.Attach or {}) do
		local A, B, tol = a[1], a[2], a[3] or 0.1
		if pts[A] and pts[B] then
			local bad, maxE, maxF = {}, 0, 0
			for f = 0, n do
				local e = (samples[f][A] - samples[f][B]).Magnitude
				if e > maxE then
					maxE, maxF = e, f
				end
				if e > tol then
					table.insert(bad, f)
				end
			end
			local pass = #bad == 0
			res.pass = res.pass and pass
			table.insert(res.attach, {
				pair = A .. "~" .. B,
				tol = tol,
				maxErr = r2(maxE),
				maxFrame = maxF,
				badFrames = ranges(bad),
				pass = pass,
			})
		end
	end

	-- 腳底滑動檢查（以所有腳的最低點當地面）
	local groundY = math.huge
	for _, k in ipairs(cfg.Feet or {}) do
		if pts[k] then
			for f = 0, n do
				groundY = math.min(groundY, samples[f][k].Y)
			end
		end
	end
	local gTol, sTol = cfg.FootGroundTol or 0.15, cfg.FootSlideTol or 0.1
	for _, k in ipairs(cfg.Feet or {}) do
		if pts[k] then
			local bad, maxSlide, planted = {}, 0, {}
			local anchor: Vector3? = nil
			for f = 0, n do
				local p = samples[f][k]
				if p.Y - groundY <= gTol then
					table.insert(planted, f)
					if anchor then
						local d = Vector2.new(p.X - anchor.X, p.Z - anchor.Z).Magnitude
						maxSlide = math.max(maxSlide, d)
						if d > sTol then
							table.insert(bad, f)
						end
					else
						anchor = p
					end
				else
					anchor = nil
				end
			end
			local pass = #bad == 0
			res.pass = res.pass and pass
			table.insert(res.feet, {
				point = k,
				plantedFrames = ranges(planted),
				maxSlide = r2(maxSlide),
				slideFrames = ranges(bad),
				pass = pass,
			})
		end
	end

	-- 軌跡檢查
	for _, pc in ipairs(cfg.Paths or {}) do
		local k = pc.Point
		if pts[k] then
			local from = math.clamp(pc.From or 0, 0, n)
			local to = math.clamp(pc.To or n, 0, n)
			local peakV, peakF = 0, 0
			for f = 1, n do
				local v = (samples[f][k] - samples[f - 1][k]).Magnitude * fps
				if v > peakV then
					peakV, peakF = v, f
				end
			end
			local a, b = samples[from][k], samples[to][k]
			local len = (b - a).Magnitude
			local maxDev = 0
			if len > 1e-3 then
				local u = (b - a).Unit
				for f = from, to do
					local d = samples[f][k] - a
					maxDev = math.max(maxDev, (d - u * d:Dot(u)).Magnitude)
				end
			end
			table.insert(res.paths, {
				point = k,
				range = from .. "-" .. to,
				travel = r2(len),
				maxDeviation = r2(maxDev),
				deviationRatio = if len > 1e-3 then r2(maxDev / len) else 0,
				peakSpeed = r2(peakV),
				peakSpeedFrame = peakF,
			})
		end
	end

	-- 命中格檢查：命中點在角色正前方最遠的那一格
	local hp = cfg.HitPoint or "Tip"
	if pts[hp] then
		local look = hrp.CFrame.LookVector
		local best, bestF = -math.huge, 0
		for f = 0, n do
			local d = (samples[f][hp] - hrp.Position):Dot(look)
			if d > best then
				best, bestF = d, f
			end
		end
		local hit = { point = hp, maxReachFrame = bestF, expected = cfg.HitFrame }
		if cfg.HitFrame then
			hit.diff = bestF - cfg.HitFrame
			hit.pass = math.abs(hit.diff) <= 1
			res.pass = res.pass and hit.pass
		end
		res.hit = hit
	end

	print("ANIMCHECK_BEGIN " .. HttpService:JSONEncode(res))
	print("ANIMCHECK_END")
	return res
end

-- ───────── 第 2 層：殘影圖 ─────────

local function makeGhostPart(p: BasePart): BasePart?
	local ok, g = pcall(function()
		return p:Clone()
	end)
	if not ok or not g then
		return nil
	end
	for _, c in ipairs(g:GetChildren()) do
		if not c:IsA("DataModelMesh") then
			c:Destroy()
		end
	end
	g.Anchored = true
	g.CanCollide = false
	g.CastShadow = false
	g.Material = Enum.Material.SmoothPlastic
	if g:IsA("MeshPart") then
		pcall(function()
			(g :: any).TextureID = ""
		end)
	end
	return g
end

function M.ghost(char: Model, cfg, track: AnimationTrack, hrp: BasePart)
	local fps = cfg.FPS or 30
	local n = frameCount(track, fps)
	local step = math.max(1, cfg.GhostStep or 2)
	local hit = cfg.HitFrame

	local frames = {}
	for f = 0, n, step do
		table.insert(frames, f)
	end
	if frames[#frames] ~= n then
		table.insert(frames, n)
	end
	if hit and hit <= n and not table.find(frames, hit) then
		table.insert(frames, hit)
		table.sort(frames)
	end

	local parts = {}
	for _, d in ipairs(char:GetDescendants()) do
		if d:IsA("BasePart") and d.Transparency < 1 then
			table.insert(parts, d)
		end
	end

	-- 先記錄每格的姿勢
	local snaps = {}
	local minV = Vector3.new(math.huge, math.huge, math.huge)
	local maxV = -minV
	for _, f in ipairs(frames) do
		poseAt(track, f, fps)
		local cfs = {}
		for _, p in ipairs(parts) do
			cfs[p] = p.CFrame
			minV = minV:Min(p.Position)
			maxV = maxV:Max(p.Position)
		end
		table.insert(snaps, { f = f, cfs = cfs })
	end

	local center = (minV + maxV) / 2
	local extent = (maxV - minV).Magnitude / 2 + 1.5
	local fov = 30
	local dist = extent / math.tan(math.rad(fov / 2)) * 1.05
	local look = hrp.CFrame.LookVector
	local right = hrp.CFrame.RightVector
	local views = {
		{ "正面", look },
		{ "側面", right },
		{ "45°", (look + right).Unit },
	}

	local gui = Instance.new("ScreenGui")
	gui.Name = "AnimCheckGhost"
	gui.IgnoreGuiInset = true
	gui.ResetOnSpawn = false
	gui.DisplayOrder = 1000

	local bg = Instance.new("Frame")
	bg.Size = UDim2.fromScale(1, 1)
	bg.BackgroundColor3 = Color3.fromRGB(235, 235, 235)
	bg.BorderSizePixel = 0
	bg.Parent = gui

	local title = Instance.new("TextLabel")
	title.Size = UDim2.new(1, 0, 0.06, 0)
	title.BackgroundTransparency = 1
	title.TextScaled = true
	title.TextColor3 = Color3.new(0, 0, 0)
	title.Text = string.format(
		"%s | %d 格 @%dfps | 每 %d 格一個殘影 | 藍=起手 → 紅=收招%s",
		tostring(cfg.Name),
		n,
		fps,
		step,
		if hit then (" | 黃=命中格 " .. hit) else ""
	)
	title.Parent = bg

	local cStart, cEnd = Color3.fromRGB(40, 110, 255), Color3.fromRGB(255, 60, 40)
	for i, v in ipairs(views) do
		local vf = Instance.new("ViewportFrame")
		vf.Size = UDim2.new(1 / 3, -8, 0.92, 0)
		vf.Position = UDim2.new((i - 1) / 3, 4, 0.07, 0)
		vf.BackgroundColor3 = Color3.new(1, 1, 1)
		vf.BorderSizePixel = 0
		vf.Ambient = Color3.fromRGB(170, 170, 170)
		vf.LightColor = Color3.new(1, 1, 1)
		vf.LightDirection = Vector3.new(-1, -1, -1)
		vf.Parent = bg

		local wm = Instance.new("WorldModel")
		wm.Parent = vf

		for si, snap in ipairs(snaps) do
			local t = if #snaps == 1 then 0 else (si - 1) / (#snaps - 1)
			local isHit = snap.f == hit
			local color = if isHit then Color3.fromRGB(255, 200, 0) else cStart:Lerp(cEnd, t)
			local trans = if isHit then 0.1 elseif (si == 1 or si == #snaps) then 0.35 else 0.7
			for p, cf in pairs(snap.cfs) do
				local g = makeGhostPart(p)
				if g then
					g.CFrame = cf
					g.Color = color
					g.Transparency = trans
					g.Parent = wm
				end
			end
		end

		local cam = Instance.new("Camera")
		cam.FieldOfView = fov
		cam.CFrame = CFrame.lookAt(center + v[2] * dist, center)
		cam.Parent = vf
		vf.CurrentCamera = cam

		local label = Instance.new("TextLabel")
		label.Size = UDim2.new(0.3, 0, 0.06, 0)
		label.BackgroundTransparency = 1
		label.TextScaled = true
		label.TextColor3 = Color3.new(0, 0, 0)
		label.Text = v[1]
		label.Parent = vf
	end

	gui.Parent = Players.LocalPlayer:WaitForChild("PlayerGui")
	print("ANIMCHECK_GHOST_READY")
end

-- ───────── 第 3 層：慢速錄影 ─────────

function M.record(char: Model, cfg, track: AnimationTrack, hrp: BasePart)
	local fps = cfg.FPS or 30
	local rc = cfg.Record or {}
	local speed = rc.Speed or 0.25

	local look = hrp.CFrame.LookVector
	local right = hrp.CFrame.RightVector
	local dir = if rc.View == "front" then look elseif rc.View == "45" then (look + right).Unit else right
	local center = hrp.Position + Vector3.new(0, 0.5, 0)

	local cam = workspace.CurrentCamera
	cam.CameraType = Enum.CameraType.Scriptable
	cam.FieldOfView = 30
	cam.CFrame = CFrame.lookAt(center + dir * (rc.Distance or 22), center)

	local gui = Instance.new("ScreenGui")
	gui.Name = "AnimCheckRecord"
	gui.IgnoreGuiInset = true
	gui.ResetOnSpawn = false
	gui.DisplayOrder = 1000
	local label = Instance.new("TextLabel")
	label.Size = UDim2.new(0.4, 0, 0.1, 0)
	label.Position = UDim2.fromScale(0.02, 0.02)
	label.BackgroundColor3 = Color3.new(0, 0, 0)
	label.BackgroundTransparency = 0.3
	label.TextColor3 = Color3.fromRGB(255, 230, 0)
	label.TextScaled = true
	label.Font = Enum.Font.GothamBold
	label.Parent = gui
	gui.Parent = Players.LocalPlayer:WaitForChild("PlayerGui")

	RunService.RenderStepped:Connect(function()
		label.Text = string.format("%s  F%02d", tostring(cfg.Name), math.floor(track.TimePosition * fps + 0.5))
	end)

	track.Looped = true
	track.TimePosition = 0
	track:AdjustSpeed(speed)
	print(string.format("ANIMCHECK_RECORD_READY loop_seconds=%.2f", track.Length / speed))
end

return M
