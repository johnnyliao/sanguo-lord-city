"""Studio Play: python -B tools/qa-steal.py
Two-player checkpoints: --instance ID --owner USER_ID [--holder USER_ID].
Use the original owner while carrying or after recovery, the new owner after delivery.
"""
import argparse
from collections import Counter
import json
from qa_studio import Studio

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--instance")
parser.add_argument("--owner", type=int)
parser.add_argument("--holder", type=int)
args = parser.parse_args()
if (args.owner is not None or args.holder is not None or args.instance is not None) and (
    not args.instance or args.owner is None or args.owner == args.holder
):
    parser.error("Specify --instance and --owner, with a different optional --holder")

code = """
assert(game:GetService("RunService"):IsStudio())
local shared = game.ReplicatedStorage.TS
local server = game.ServerScriptService.TS
local checks = {
    gate = require(shared.gateRules).selfTestGate,
    steal = require(shared.stealRules).selfTestSteal,
    transfer = require(shared.transferRules).selfTestTransfer,
    delivery = require(server.transferLedger).debugTransferTest,
}
for name, test in checks do
    local failures = test()
    assert(#failures == 0, name .. ": " .. table.concat(failures, ", "))
end
local physics = game:GetService("PhysicsService")
local plots = require(server.plotService)
local profile = require(server.profile)
local players = game.Players:GetPlayers()
assert(#players > 0, "No players")
local occupied, instances, holders, targets, capacities = {}, {}, {}, {}, {}
for _, player in players do
    local id = player.UserId
    local plot = assert(plots.getPlotOf(id), "No city assigned")
    assert(not occupied[plot], "Shared plot")
    occupied[plot] = true
    local group = string.format("CityGate%02d", plot)
    assert(physics:CollisionGroupsAreCollidable(group, "Players"))
    assert(not physics:CollisionGroupsAreCollidable(group, "Escorted"))
    for i = 1, require(shared.mapLayout).PLOT_COUNT do
        assert(physics:CollisionGroupsAreCollidable(group, string.format("CityLord%02d", i)) == (i ~= plot))
    end
    local data = assert(profile.getProfile(player), "Profile not loaded")
    assert(#data.city.slots <= data.slotCapacity, "Too many occupied stands")
    local model = workspace.World[string.format("Plot%02d", plot)]
    assert((model:FindFirstChild("Stand4") ~= nil) == (data.slotCapacity == 4), "Fourth stand mismatch")
    local level = model:FindFirstChild("PlotSign", true).Board.Level
    assert(level.Text:sub(-1) == tostring(plots.cityLevel(id)), "City sign mismatch")
    table.insert(capacities, data.slotCapacity)
    for _, g in data.generals do
        if g.charId == "zhaoyun" and not g.bound and not g.isStarter then
            table.insert(targets, {id=g.instanceId, owner=id})
        end
        assert(not instances[g.instanceId], "Duplicate general instance " .. g.instanceId)
        instances[g.instanceId] = {owner=id, carried=profile.isCarried(g.uid)}
    end
    if profile.isHolding(id) then table.insert(holders, id) end
end
local result = {players=#players, rules=true, collision=true, checkpoint=false, zhaoyun=targets, capacities=capacities, holding=#holders}
"""
if args.instance:
    code += f"""
assert(#players == 2, "Requires exactly two players")
local target = assert(instances[{json.dumps(args.instance, ensure_ascii=False)}], "Missing instance")
assert(target.owner == {args.owner}, "Wrong owner")
local holder = {args.holder if args.holder is not None else 'nil'}
local carriedCount = 0
for _, g in instances do
    if g.carried then carriedCount += 1 end
end
assert(carriedCount == (holder and 1 or 0), "Unexpected concurrent carries")
assert(target.carried == (holder ~= nil), "Wrong carry state")
assert(#holders == (holder and 1 or 0) and holders[1] == holder, "Wrong holder")
result.checkpoint = true
"""
code += "return result"
# The MCP command VM can have its own module cache. Require the live services in
# a temporary server Script so a check cannot initialize a second set of plots.
probe = """
local function check()
""" + code + """
end
local ok, report = pcall(check)
script:SetAttribute("Report", game:GetService("HttpService"):JSONEncode(ok and report or {error=tostring(report)}))
"""
code = """
local run = game:GetService("RunService")
assert(run:IsStudio() and run:IsRunning() and run:IsServer())
local probe = Instance.new("Script")
probe.Name = "QA_StealCheckpoint"
probe.Source = """ + json.dumps(probe, ensure_ascii=False) + """
probe.Parent = game.ServerScriptService
local deadline = os.clock() + 8
repeat task.wait() until probe:GetAttribute("Report") or os.clock() >= deadline
local raw = probe:GetAttribute("Report")
probe:Destroy()
if not raw then return {error="Server checkpoint timed out"} end
return game:GetService("HttpService"):JSONDecode(raw)
"""
studio = Studio()
counts = Counter()
try:
    studio.connect()
    cities = studio.call(counts, "list_roblox_studios")["studios"]
    city, = [c for c in cities if c["file"] == "lord-city.rbxl" and c["mode"] == "Play"]
    report = studio.call(counts, "execute_luau", studio_id=city["id"], datamodel_type="Server", code=code)
    if "error" in report:
        raise AssertionError(report["error"])
    if not report["rules"] or not report["collision"] or report["checkpoint"] != bool(args.instance):
        raise AssertionError(report)
    print(report)
finally:
    studio.close()
