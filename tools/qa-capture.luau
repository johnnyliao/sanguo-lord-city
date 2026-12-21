-- Run in an isolated Studio Play server via tools/qa_studio.py execute_luau.
-- Keep the actual score ledger, substitute only the RemoteEvent for simulated players.
local ts = game.ServerScriptService.TS
require(game.ReplicatedStorage.TS.captureRules).testCaptureRules()
local module = ts.contribution:Clone()
local source, count = module.Source:gsub("local remote = getCityRemotes%(%)%.CaptureProgress", [[
local remote = { FireClient = function(_, player, model, fraction)
	player[model] = fraction
end }
]])
assert(count == 1, "CaptureProgress binding changed")
module.Source = source
module.Name = "QAContribution"
module.Parent = ts
local c = require(module)
local a, b, last = {Parent=game.Players}, {Parent=game.Players}, {Parent=game.Players}
local function battle()
	local model = Instance.new("Model")
	model:SetAttribute("CharId", "zhaoyun")
	c.startFight(model, 100)
	return model
end
local first, second = battle(), battle()
assert(first:GetAttribute("BattleId") ~= second:GetAttribute("BattleId"))
c.recordHit(first, a, 10)
c.recordHit(first, b, 2)
c.recordHit(first, b, 8)
c.recordHit(first, last, 1)
c.recordHit(second, last, 9)
local winners = c.finishFight(first)
assert(#winners == 2 and table.find(winners, a) and table.find(winners, b))
assert(#c.finishFight(first) == 0)
assert(#c.finishFight(second) == 0)
local third = battle()
local hum = Instance.new("Humanoid")
hum.Parent = third
hum.Health = 80
c.healLord(a, hum, 100)
assert(a[third] == nil)
c.applyBlow(third, a, hum, 15, 5)
assert(a[third] == 0.25)
hum.Health += 5
c.healLord(a, hum, 100)
assert(a[third] == 0.75)
hum.Health -= 20
c.healLord(a, hum, 20)
assert(a[third] == 0.75)
c.applyBlow(third, a, hum, 5, 0)
c.healLord(a, hum, 5)
assert(a[third] == 1 and #c.finishFight(third) == 1)
for _, model in {first, second, third, module} do model:Destroy() end
-- Use a separate camp-free target to exercise the real lethal hit and deferred death.
local enemies = require(ts.enemies)
local live = require(ts.contribution)
local player = assert(game.Players:GetPlayers()[1])
local pos = Vector3.new(0, 300, 0)
for _, hp in { 29, 30 } do
	local target = enemies.spawnWildGeneral(pos, pos, "guanyu")
	assert(target.Humanoid.MaxHealth == 300)
	target.Humanoid.Health = hp
	enemies.damageEnemy(target, 1000, player)
	assert(#live.finishFight(target) == (if hp == 30 then 1 else 0))
end
return "P1-15 passed"
