-- Play, Client. Casts 一瞬千斬 once and watches what is left: when the last CutArc / storm effect beam was on and when the pose
-- last advanced (seconds after the cast).
local P = game.Players.LocalPlayer
local ch = P.Character or P.CharacterAdded:Wait()
ch:WaitForChild("Weapon", 10)
P:SetAttribute("FieldInputLocked", false)
local action = game.ReplicatedStorage.FieldCombat.Ultimate
local t0, lastArc, lastFx, lastPose, phase, casts = nil, -1, -1, -1, nil, 0
local c1 = action.Pressed:Connect(function() t0 = t0 or os.clock() end)
local c2 = game:GetService("RunService").Heartbeat:Connect(function()
	if not t0 then return end
	local t = os.clock() - t0
	for _, d in ch:GetDescendants() do
		if d:IsA("Beam") and d.Enabled and d.Parent.Name == "CutArc" then lastArc = t end
	end
	local folder = workspace:FindFirstChild("ThousandSlashesFx")
	if folder then
		for _, d in folder:GetDescendants() do
			if d:IsA("Beam") and d.Enabled then lastFx = t break end
		end
	end
	local p = ch:GetAttribute("SlashDbgPhase")
	if p ~= phase then phase, lastPose = p, t end
end)
action:Fire(true)
task.wait()
action:Fire(false)
task.wait(4.2)
c1:Disconnect() c2:Disconnect()
local beams = 0
for _, d in ch:GetDescendants() do
	if d:IsA("Beam") and d.Enabled and d.Parent.Name == "CutArc" then beams += 1 end
end
return string.format("cast %s weapon %s lastArc %.2f lastStormFx %.2f lastPose %.2f arcsNow %d alive %s", tostring(t0 ~= nil),
	tostring(ch:GetAttribute("FieldWeapon")), lastArc, lastFx, lastPose, beams, tostring(ch.Humanoid.Health > 0))
