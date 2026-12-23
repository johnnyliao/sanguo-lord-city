-- Client, Play, after the server has DebugFieldWeapon=sword. Stills of 一瞬千斬 on the player's own body: a fake clock
-- drives the sword swing to workspace.QAT (frames of 1/60 since the cast) and holds it there; the camera is locked to
-- workspace.QAView (front / right / behind) with workspace.QAHigh studs of picture height. Driven by qa-storm-stills.py.
local P = game.Players.LocalPlayer
local ch = P.Character
local TS = P.PlayerScripts:WaitForChild("TS", 10)
local FW = require(TS.fieldWeapon)
local STROKES = require(TS.stormStrokes).STORM_STROKES
local RS = game:GetService("RunService")
local root = ch.HumanoidRootPart
local AT = Vector3.new(300, 1500, 300)
root.Anchored = true
ch:PivotTo(CFrame.lookAt(AT, AT + Vector3.new(0, 0, -1)))
local f = Instance.new("Folder") f.Name = "QA_Sheet" f.Parent = workspace
local function slab(size, color)
	local p = Instance.new("Part") p.Anchored = true p.CanCollide = false p.CanQuery = false p.Size = size p.Color = color
	p.Material = Enum.Material.SmoothPlastic p.Parent = f return p
end
task.wait(0.3)
local sole = math.min(ch.LeftFoot.Position.Y - ch.LeftFoot.Size.Y / 2, ch.RightFoot.Position.Y - ch.RightFoot.Size.Y / 2)
local top = ch.Head.Position.Y + ch.Head.Size.Y / 2
slab(Vector3.new(16, 0.2, 16), Color3.fromRGB(80, 90, 105)).Position = Vector3.new(AT.X, sole - 0.1, AT.Z)
local wall = slab(Vector3.new(120, 70, 1), Color3.fromRGB(150, 160, 172))
for _, g in P.PlayerGui:GetChildren() do if g:IsA("ScreenGui") then g.Enabled = false end end
for _, g in ch:GetDescendants() do if g:IsA("BillboardGui") then g.Enabled = false end end
pcall(function() game.StarterGui:SetCoreGuiEnabled(Enum.CoreGuiType.All, false) end)
local clock = { time = 0, speed = 1 }
local sw = FW.createWeaponSwing(ch, "sword", clock)
task.wait(1.8)
local tick, stroke = 0, 1
workspace:SetAttribute("QAT", 0)
workspace:SetAttribute("QADone", 0)
RS.Heartbeat:Connect(function()
	if tick >= (workspace:GetAttribute("QAT") or 0) then workspace:SetAttribute("QADone", tick) return end
	while stroke <= #STROKES and clock.time >= STROKES[stroke].start - 1e-4 do
		sw.barrage(stroke - 1)
		stroke += 1
	end
	tick += 1
	clock.time = tick / 60
end)
local cam = workspace.CurrentCamera
local DIR = { front = Vector3.new(0, 0, -1), right = Vector3.new(1, 0, 0), behind = Vector3.new(0, 0, 1) }
RS:BindToRenderStep("QASheet", 3000, function()
	cam.CameraType = Enum.CameraType.Scriptable
	local dir = DIR[workspace:GetAttribute("QAView") or "front"]
	local h = workspace:GetAttribute("QAHigh") or 8
	local look = Vector3.new(AT.X, sole + h / 2 - 0.35, AT.Z)
	cam.FieldOfView = 2 * math.deg(math.atan(h / 2 / 80))
	cam.CFrame = CFrame.lookAt(look + dir * 80, look)
	wall.CFrame = CFrame.lookAt(look - dir * 14, look)
end)
return string.format("vp %s body %.2f weapon %s", tostring(cam.ViewportSize), top - sole, tostring(ch:GetAttribute("FieldWeapon")))
