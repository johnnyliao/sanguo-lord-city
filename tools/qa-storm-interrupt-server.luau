-- Play, Server. Watches one 一瞬千斬 cast: how = "weapon" (change weapon 0.9 s after the first hit), "death" (Health = 0 then) or
-- "none". Returns at once; the result goes to workspace attribute QaInt. Run after qa-storm-server.luau. Prefix: qaHow.
local P = game.Players:GetPlayers()[1]
local CS = game:GetService("CollectionService")
local root = P.Character.HumanoidRootPart
local model
for _, m in CS:GetTagged("FieldEnemy") do if m:GetAttribute("QaIndex") == 1 then model = m end end
if not model then return "no bandit" end
local at = root.Position + root.CFrame.LookVector * 4
model:PivotTo(CFrame.lookAt(at, Vector3.new(root.Position.X, at.Y, root.Position.Z)))
local hum = model:FindFirstChildOfClass("Humanoid")
hum.MaxHealth, hum.Health = 100000, 100000
workspace:SetAttribute("QaInt", nil)
local how = qaHow
task.spawn(function()
	local hits, last = {}, hum.Health
	local c = hum.HealthChanged:Connect(function(h) if h < last then hits[#hits + 1] = os.clock() end last = h end)
	local wait0 = os.clock()
	while #hits == 0 and os.clock() - wait0 < 8 do task.wait() end
	local first = hits[1] or os.clock()
	local cut
	if how ~= "none" then
		task.wait(0.9)
		cut = os.clock()
		if how == "weapon" then P:SetAttribute("DebugFieldWeapon", "spear")
		else P.Character:FindFirstChildOfClass("Humanoid").Health = 0 end
	end
	task.wait(2.5)
	c:Disconnect()
	local after = 0
	for _, t in hits do if cut and t > cut + 0.1 then after += 1 end end
	workspace:SetAttribute("QaInt", string.format("how %s hits %d cutAt %.2f hitsAfter %d lastHit %.2f", how, #hits,
		cut and cut - first or -1, after, (hits[#hits] or first) - first))
end)
return "watching " .. how
