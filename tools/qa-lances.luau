-- Client chunk of tools/qa-lances.py. MODE is "setup", "view" (AGE, SIDE) or "real".
local P = game.Players.LocalPlayer
local ch = P.Character
local root, cam = ch.HumanoidRootPart, workspace.CurrentCamera
local SPOT = Vector3.new(300, 3.85, 300)
local C = SPOT + Vector3.new(0, -2.8, -13)
local action = game.ReplicatedStorage.FieldCombat.Ultimate
local function errors()
	local found = {}
	for _, m in game:GetService("LogService"):GetLogHistory() do
		if m.messageType == Enum.MessageType.MessageError then table.insert(found, m.message:sub(1, 160)) end
	end
	return #found .. " " .. table.concat(found, " // "):sub(1, 600)
end
local function view(side)
	cam.CameraType = Enum.CameraType.Scriptable
	cam.FieldOfView = 70
	if side then
		cam.CFrame = CFrame.lookAt(C + Vector3.new(-21, 14, 32), C + Vector3.new(0, 10, 0))
	else
		cam.CFrame = CFrame.lookAt(SPOT + Vector3.new(0, 8, 17), SPOT + Vector3.new(0, 2.5, -12))
	end
end
if MODE == "setup" then
	for _, g in P.PlayerGui:GetChildren() do if g:IsA("ScreenGui") then g.Enabled = false end end
	pcall(function() game.StarterGui:SetCoreGuiEnabled(Enum.CoreGuiType.All, false) end)
	root.CFrame = CFrame.lookAt(SPOT, SPOT + Vector3.new(0, 0, -1))
	ch.Archivable = true
	for i, o in { Vector3.new(-3.8, 0, 1.5), Vector3.new(4, 0, -3.5), Vector3.new(2.2, 0, 4.5) } do
		local d = ch:Clone()
		d.Name = "QADummy" .. i
		for _, x in d:GetDescendants() do
			if x:IsA("LuaSourceContainer") or x:IsA("BillboardGui") then x:Destroy()
			elseif x:IsA("BasePart") then x.Anchored = true end
		end
		d.Parent = workspace
		local at = C + o + Vector3.new(0, 2.8, 0)
		d:PivotTo(CFrame.lookAt(at, Vector3.new(SPOT.X, at.Y, SPOT.Z)))
		local h = Instance.new("Highlight")
		h.FillColor = Color3.fromRGB(190, 40, 40)
		h.FillTransparency = 0.45
		h.DepthMode = Enum.HighlightDepthMode.Occluded
		h.Parent = d
	end
	view(false)
	task.wait(1)
	return "setup err " .. errors()
elseif MODE == "magenta" then
	local g = Instance.new("ScreenGui")
	g.Name, g.DisplayOrder, g.ScreenInsets = "QAMagenta", 1000, Enum.ScreenInsets.None
	local f = Instance.new("Frame")
	f.Size, f.BorderSizePixel, f.BackgroundColor3 = UDim2.fromScale(1, 1), 0, Color3.fromRGB(255, 0, 255)
	f.Parent = g
	g.Parent = P.PlayerGui
	task.wait(0.6)
	return 1
elseif MODE == "unmagenta" then
	P.PlayerGui.QAMagenta:Destroy()
	task.wait(0.3)
	return 1
elseif MODE == "start" then
	view(false)
	workspace:SetAttribute("QALanceAge", 0.01)
	require(P.PlayerScripts:FindFirstChild("thunderLancesFx", true)).startLances(root.Position, Vector3.new(0, 0, -1), true)
	task.wait(1)
	return "rig " .. tostring(workspace:FindFirstChild("ThunderLances") ~= nil) .. " err " .. errors()
elseif MODE == "assets" then
	-- Through a Beam with a status callback: an ImageLabel or GetAssetFetchStatus passes ids that draw a white card.
	local CP = game:GetService("ContentProvider")
	local ids = require(P.PlayerScripts:FindFirstChild("thunderLancesFx", true)).LANCE_TEXTURES
	local bad = {}
	for _, id in ids do
		local beam = Instance.new("Beam")
		beam.Texture = id
		local status = "no callback"
		pcall(function() CP:PreloadAsync({ beam }, function(_, s) status = s.Name end) end)
		if status ~= "Success" then table.insert(bad, id .. " " .. status) end
	end
	return string.format("assets through a Beam: %d, bad %d %s", #ids, #bad, table.concat(bad, "; "))
elseif MODE == "seal" then
	-- A copy of the seal alone over black, seen straight from above: screen right = right, screen up = ahead.
	workspace:SetAttribute("QALanceAge", 1.1)
	task.wait(0.4)
	local rig = workspace.ThunderLances
	local seal
	for _, x in rig.Host:GetChildren() do if x:IsA("Beam") and x.Texture == "rbxassetid://73367590695549" then seal = x break end end
	local at = rig.Host.Position
	local host = Instance.new("Part")
	host.Name, host.Anchored, host.CanCollide, host.Transparency, host.Size = "QASeal", true, false, 1, Vector3.one
	host.CFrame = CFrame.new(at)
	local back = host:Clone()
	back.Name, back.Transparency, back.Size, back.Color, back.Material = "QABack", 0, Vector3.new(36, 0.05, 36), Color3.new(0, 0, 0), Enum.Material.SmoothPlastic
	back.CFrame = CFrame.new(at - Vector3.new(0, 0.06, 0))
	local copy = seal:Clone()
	local a0, a1 = Instance.new("Attachment"), Instance.new("Attachment")
	a0.Parent, a1.Parent = host, host
	a0.WorldCFrame, a1.WorldCFrame = seal.Attachment0.WorldCFrame, seal.Attachment1.WorldCFrame
	copy.Attachment0, copy.Attachment1, copy.Parent = a0, a1, host
	workspace:SetAttribute("QALanceAge", 4)
	task.wait(0.2)
	host.Parent, back.Parent = workspace, workspace
	cam.CameraType = Enum.CameraType.Scriptable
	cam.FieldOfView = 20
	cam.CFrame = CFrame.lookAt(at + Vector3.new(0, 70, 0), at, Vector3.new(0, 0, -1))
	task.wait(0.8)
	-- Where the seal's centre and ten studs to the right and ahead fall on the screen, in viewport pixels.
	local out = { cam.ViewportSize.X, cam.ViewportSize.Y }
	for _, d in { Vector3.zero, Vector3.new(10, 0, 0), Vector3.new(0, 0, -10) } do
		local p = cam:WorldToViewportPoint(at + d)
		table.insert(out, p.X)
		table.insert(out, p.Y)
	end
	local moved = cam.CFrame.Position - (at + Vector3.new(0, 70, 0))
	return string.format("seal %s fov %.1f at %.1f %.1f %.1f moved %.1f %.1f %.1f up %s map %s", copy.Texture, cam.FieldOfView, at.X, at.Y, at.Z, moved.X, moved.Y, moved.Z, tostring(cam.CFrame.UpVector), table.concat(out, " "))
elseif MODE == "sealoff" then
	workspace.QASeal:Destroy()
	workspace.QABack:Destroy()
	return 1
elseif MODE == "noload" then
	view(false)
	workspace:SetAttribute("QALanceAge", 4)
	task.wait(0.3)
	workspace:SetAttribute("QALanceNoLoad", true)
	workspace:SetAttribute("QALanceAge", 1.9)
	require(P.PlayerScripts:FindFirstChild("thunderLancesFx", true)).startLances(root.Position, Vector3.new(0, 0, -1), true)
	task.wait(1.5)
	return "noload rig " .. tostring(workspace:FindFirstChild("ThunderLances") ~= nil)
elseif MODE == "view" then
	view(SIDE)
	workspace:SetAttribute("QALanceAge", AGE)
	task.wait(0.55)
	local p = cam:WorldToViewportPoint(C + Vector3.new(0, 10, 0))
	return string.format("%.0f %.0f %s", p.X, p.Y, cam.CameraType.Name)
else
	workspace:SetAttribute("QALanceAge", 4)
	task.wait(0.3)
	workspace:SetAttribute("QALanceAge", nil)
	workspace:SetAttribute("QALanceNoLoad", nil)
	view(false)
	task.wait(2)
	local RS = game:GetService("RunService")
	local function frames(seconds, each)
		local sum, n, worst, t = 0, 0, 0, os.clock()
		while os.clock() - t < seconds do
			local dt = RS.RenderStepped:Wait()
			sum += dt n += 1 worst = math.max(worst, dt)
			if each then each() end
		end
		return string.format("%.1fms worst %.1fms", sum / n * 1000, worst * 1000)
	end
	local idle = frames(2)
	local count = #workspace:GetDescendants()
	local beams, parts, allBeams, seen, plain = 0, 0, 0, 0, 0
	P:SetAttribute("FieldInputLocked", false)
	task.wait(0.3) -- the context re-enables on a deferred signal
	local diag = {}
	for k, v in P:GetAttributes() do if string.find(k, "Field") or string.find(k, "Tutorial") or string.find(k, "Weapon") then table.insert(diag, k .. "=" .. tostring(v)) end end
	for k, v in ch:GetAttributes() do table.insert(diag, "ch." .. k .. "=" .. tostring(v)) end
	local heard = {}
	for _, r in game.ReplicatedStorage.FieldCombat:GetChildren() do
		if r:IsA("RemoteEvent") then r.OnClientEvent:Connect(function(...)
			if #heard < 12 then local t = {} for _, a in { ... } do table.insert(t, tostring(a)) end table.insert(heard, r.Name .. "(" .. table.concat(t, ","):sub(1, 60) .. ")") end
		end) end
	end
	local newFx = {}
	workspace.ChildAdded:Connect(function(x) if #newFx < 12 then table.insert(newFx, x.Name) end end)
	action:Fire(true) task.wait() action:Fire(false)
	local began = os.clock()
	local busy = frames(4.3, function()
		local m = workspace:FindFirstChild("ThunderLances")
		if not m then return end
		seen = os.clock() - began
		local b, p, a = 0, 0, 0
		for _, x in m:GetDescendants() do
			if x:IsA("Beam") then a += 1 if x.Enabled then b += 1 end
			elseif x:IsA("BasePart") then p += 1 end
		end
		beams, parts, allBeams = math.max(beams, b), math.max(parts, p), math.max(allBeams, a)
		local bare = 0
		for _, x in m:GetDescendants() do if x:IsA("Beam") and x.Enabled and x.Texture == "" then bare += 1 end end
		plain = math.max(plain, bare)
	end)
	task.wait(1)
	local left = 0
	for _, x in workspace:GetChildren() do if x.Name == "ThunderLances" or x.Name == "FieldUltimate_spear" then left += 1 end end
	return "untextured beams peak " .. plain .. " | diag " .. table.concat(diag, " ") .. " | heard " .. table.concat(heard, " ") .. " | new " .. table.concat(newFx, " ") .. " | " .. string.format("idle %s | cast %s | beams peak %d of %d, parts %d, seen %.2fs, leftover %d, descendants %d->%d | err %s",
		idle, busy, beams, allBeams, parts, seen, left, count, #workspace:GetDescendants(), errors())
end
