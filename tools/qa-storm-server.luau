-- Play, Server datamodel. 一瞬千斬 QA setup: DebugFieldWeapon=sword, clears bandits, spawns 4 test bandits with 100000 HP around
-- SPOT: 4 studs in front (-Z), 14 behind (+Z), 14 to the side (+X), 18.5 outside (-X) (STORM_RADIUS 15 + BODY_RADIUS 1.5 + 2). Bandits are NOT anchored (the pushes must move
-- them). DevSpawnBandits spawns them 18 studs out and walks them home, so the spots are set again after the spawn settles, and their
-- walking is off: the storm's pushes are the only movement under test. The lord gets 100000 HP so bandit swings cannot end the test.
-- Test objects only, Play only, nothing saved.
local SPOT = Vector3.new(300, 3.85, 300)
local LIST = { { 0, 4 }, { 180, 14 }, { 90, 14 }, { 270, 18.5 } }
local P = game.Players:GetPlayers()[1]
local CS = game:GetService("CollectionService")
P:SetAttribute("DebugFieldWeapon", "sword")
local lordHum = P.Character:FindFirstChildOfClass("Humanoid")
lordHum.MaxHealth, lordHum.Health = 100000, 100000
workspace:SetAttribute("DevClearBandits", true)
task.wait(0.5)
workspace:SetAttribute("DevSpawnBandits", #LIST)
local t = os.clock()
while #CS:GetTagged("FieldEnemy") < #LIST and os.clock() - t < 6 do task.wait(0.1) end
-- Feet on the ground: the root height comes from the floor under each spot, not from SPOT.
local ignore = { P.Character }
for _, m in CS:GetTagged("FieldEnemy") do ignore[#ignore + 1] = m end
local ray = RaycastParams.new()
ray.FilterType = Enum.RaycastFilterType.Exclude
ray.FilterDescendantsInstances = ignore
ray.RespectCanCollide = true

local function place(m: Model, i: number)
	local root = m.HumanoidRootPart
	local hum = m:FindFirstChildOfClass("Humanoid")
	local a, d = math.rad(LIST[i][1]), LIST[i][2]
	local at = SPOT + Vector3.new(math.sin(a) * d, 0, -math.cos(a) * d)
	local floor = workspace:Raycast(at + Vector3.new(0, 4, 0), Vector3.new(0, -60, 0), ray)
	if floor then at = Vector3.new(at.X, floor.Position.Y + hum.HipHeight + root.Size.Y / 2, at.Z) end
	local face = CFrame.lookAt(at, Vector3.new(SPOT.X, at.Y, SPOT.Z))
	m:PivotTo(face * root.CFrame:ToObjectSpace(m:GetPivot()))
end

local models = {}
for _, m in CS:GetTagged("FieldEnemy") do
	if #models < #LIST then
		local i = #models + 1
		local hum = m:FindFirstChildOfClass("Humanoid")
		hum.MaxHealth, hum.Health = 100000, 100000
		m:SetAttribute("QaIndex", i)
		models[i] = m
		place(m, i)
	end
end
task.wait(1.5)
local report = {}
for i, m in models do
	place(m, i)
	m:FindFirstChildOfClass("Humanoid").WalkSpeed = 0
	local root = m.HumanoidRootPart
	local v = root.Position - SPOT
	report[#report + 1] = string.format("%d@%.1f", i, Vector3.new(v.X, 0, v.Z).Magnitude)
end
return "bandits " .. #models .. " flat dist from SPOT " .. table.concat(report, " ")
