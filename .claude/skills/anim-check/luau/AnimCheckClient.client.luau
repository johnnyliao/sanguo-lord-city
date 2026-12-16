-- StarterPlayer.StarterPlayerScripts.AnimCheckClient (LocalScript)
-- 只在 Studio 且 AnimCheckConfig.Enabled = true 時執行；正式遊戲不會跑。

local RunService = game:GetService("RunService")
if not RunService:IsStudio() then
	return
end

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Players = game:GetService("Players")

local cfg = require(ReplicatedStorage:WaitForChild("AnimCheckConfig"))
if not cfg.Enabled then
	return
end
local AnimCheck = require(ReplicatedStorage:WaitForChild("AnimCheck"))

local plr = Players.LocalPlayer
local char = plr.Character or plr.CharacterAdded:Wait()
char:WaitForChild("HumanoidRootPart")
task.wait(cfg.StartDelay or 2)

local ok, err = pcall(function()
	local track, hrp = AnimCheck.prepare(char, cfg)
	if cfg.Mode == "record" then
		AnimCheck.record(char, cfg, track, hrp)
	else
		AnimCheck.probe(char, cfg, track, hrp)
		AnimCheck.ghost(char, cfg, track, hrp)
	end
end)
if not ok then
	warn("ANIMCHECK_ERROR " .. tostring(err))
end
