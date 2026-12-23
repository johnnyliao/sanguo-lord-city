-- Play, Client datamodel, after tools/qa-storm-server.luau. Casts 一瞬千斬 twice: cast 1 with the lord standing, cast 2 while the lord
-- walks toward the outside bandit (-X). Per bandit: hit times and damage, distance to the lord after each tick (+0.1 s, the nudge is
-- over by then, the stun has not ended), distance at the end. Lord and bandit height / tilt, errors, Workspace instances before and
-- 4 s after the end.
local SPOT = Vector3.new(300, 3.85, 300)
local N = 4
local P = game.Players.LocalPlayer
local RS = game:GetService("RunService")
local CS = game:GetService("CollectionService")
local LS = game:GetService("LogService")
local ch = P.Character
local root = ch.HumanoidRootPart
local action = game.ReplicatedStorage.FieldCombat.Ultimate
root.CFrame = CFrame.lookAt(SPOT, SPOT + Vector3.new(0, 0, -1))
task.wait(1.5)
-- The tutorial page locks field input; this client-only change ends with Play.
P:SetAttribute("FieldInputLocked", false)
task.wait(0.2)

local function worldCount()
	local n, names = 0, {}
	for _, d in workspace:GetDescendants() do
		local m = d:FindFirstAncestorOfClass("Model")
		while m and not CS:HasTag(m, "FieldEnemy") do m = m:FindFirstAncestorOfClass("Model") end
		if not m and not CS:HasTag(d, "FieldEnemy") then
			n += 1
			names[d.ClassName .. ":" .. d.Name] = (names[d.ClassName .. ":" .. d.Name] or 0) + 1
		end
	end
	return n, names
end
local before, namesBefore = worldCount()
local enemies = {}
for _, m in CS:GetTagged("FieldEnemy") do
	local i = m:GetAttribute("QaIndex")
	if i then enemies[i] = m end
end
for i = 1, N do
	if not enemies[i] then error("bandit " .. i .. " missing, run tools/qa-storm-server.luau first") end
end

local samples, hits, errors, castAt = {}, {}, {}, {}
local cur = 0
local y0 = {}
for i = 1, N do y0[i] = enemies[i].HumanoidRootPart.Position.Y end
local lordY0 = root.Position.Y
local remote = game.ReplicatedStorage:FindFirstChild("Hit", true)
local c1 = remote.OnClientEvent:Connect(function(target, damage, _, _, _, count)
	if count and count <= -10 and cur > 0 then
		hits[#hits + 1] = { c = cur, e = target and target:GetAttribute("QaIndex") or 0, t = os.clock(), w = -count - 10, d = damage }
	end
end)
local c2 = LS.MessageOut:Connect(function(text, kind)
	if kind == Enum.MessageType.MessageError or kind == Enum.MessageType.MessageWarning then errors[#errors + 1] = text:sub(1, 120) end
end)
local c3 = RS.Heartbeat:Connect(function()
	local lp = root.Position
	local d, y, up = {}, {}, {}
	for i = 1, N do
		local r = enemies[i].HumanoidRootPart
		local v = r.Position - lp
		d[i] = Vector3.new(v.X, 0, v.Z).Magnitude
		y[i] = r.Position.Y
		up[i] = r.CFrame.UpVector.Y
	end
	samples[#samples + 1] = { t = os.clock(), d = d, y = y, up = up, lordY = lp.Y, lordUp = root.CFrame.UpVector.Y }
end)

local function sampleAt(t)
	local best = samples[1]
	for _, s in samples do
		if s.t > t then break end
		best = s
	end
	return best
end

local function cast(id)
	cur = id
	castAt[id] = os.clock()
	action:Fire(true)
	task.wait()
	action:Fire(false)
end

-- Cast 1: standing still.
cast(1)
task.wait(12.5 - (os.clock() - castAt[1]))
-- Cast 2 (cooldown is 12 s): the lord walks toward -X for the whole storm.
cast(2)
-- Walking by CFrame (Humanoid:Move is overwritten by the control script): 16 studs/s toward -X for 2.5 s.
local walking = true
local c4 = RS.Heartbeat:Connect(function(dt)
	if walking then root.CFrame += Vector3.new(-16 * dt, 0, 0) end
end)
task.wait(2.5)
walking = false
c4:Disconnect()
task.wait(math.max(0, castAt[2] + 2.5 + 4 - os.clock()))
local after, namesAfter = worldCount()
c1:Disconnect() c2:Disconnect() c3:Disconnect()

local out = {}
local function fmt(list, spec)
	local s = {}
	for _, v in list do s[#s + 1] = string.format(spec, v) end
	return "[" .. table.concat(s, " ") .. "]"
end
for c = 1, 2 do
	out[#out + 1] = "== cast " .. c .. (c == 2 and " (walking -X)" or " (standing)")
	for i = 1, N do
		local times, dmg, after1, atHit, sum = {}, {}, {}, {}, 0
		for _, h in hits do
			if h.c == c and h.e == i then
				times[#times + 1] = h.t - castAt[c]
				dmg[#dmg + 1] = h.d
				sum += h.d
				after1[#after1 + 1] = sampleAt(h.t + 0.1).d[i]
				atHit[#atHit + 1] = sampleAt(h.t).d[i]
			end
		end
		local start = sampleAt(castAt[c]).d[i]
		local stop = sampleAt(castAt[c] + 2.5).d[i]
		out[#out + 1] = string.format("E%d hits %d sum %.0f | t %s | dmg %s", i, #times, sum, fmt(times, "%.2f"), fmt(dmg, "%.0f"))
		if c == 1 then
			out[#out + 1] = string.format("  dist0 %.1f -> +0.1s after each tick %s -> end %.1f", start, fmt(after1, "%.1f"), stop)
		else
			out[#out + 1] = string.format("  dist0 %.1f | dist at each hit %s | end %.1f", start, fmt(atHit, "%.1f"), stop)
		end
	end
	local maxLift, minUp, lordLift, lordMinUp = 0, 1, 0, 1
	for _, s in samples do
		if s.t >= castAt[c] and s.t <= castAt[c] + 2.5 then
			for i = 1, N do
				maxLift = math.max(maxLift, s.y[i] - y0[i])
				minUp = math.min(minUp, s.up[i])
			end
			lordLift = math.max(lordLift, math.abs(s.lordY - lordY0))
			lordMinUp = math.min(lordMinUp, s.lordUp)
		end
	end
	out[#out + 1] = string.format("  bandit max rise %.2f, min UpY %.2f | lord max |dY| %.2f, min UpY %.2f", maxLift, minUp, lordLift, lordMinUp)
end
local pieces = {}
for _, e in errors do pieces[#pieces + 1] = e end
out[#out + 1] = string.format("errors %d %s", #errors, table.concat(pieces, " ; "):sub(1, 400))
out[#out + 1] = string.format("workspace instances before %d after %d", before, after)
local grew = {}
for k, v in namesAfter do
	if v > (namesBefore[k] or 0) then grew[#grew + 1] = string.format("%s +%d", k, v - (namesBefore[k] or 0)) end
end
out[#out + 1] = "instances grew by name: " .. table.concat(grew, ", "):sub(1, 400)
return table.concat(out, "\n")
