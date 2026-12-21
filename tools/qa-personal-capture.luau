-- Run on a dedicated Studio play server only. Clone the compiled service to isolate the dice and battle clock.
assert(game:GetService("RunService"):IsStudio())
local ts = game.ServerScriptService.TS
local p = game.Players:GetPlayers()[1]
local root = p.Character.HumanoidRootPart
local hum = p.Character.Humanoid
local profile = require(ts.profile)
assert(profile.isMemoryMode())
local data = profile.getProfile(p) or profile.loadProfile(p)
local mod = ts.captureService:Clone()
mod.Name = "QA_Capture"
local source = mod.Source:gsub("local rarity = rarityOf%(charId%)", 'local rarity = "legendary"')
source = source:gsub("math.random%(1, 100%)", "100")
source = source:gsub("return {%s+prepareCapture", "return { battles=battles, offers=offers, prepareCapture")
mod.Source = source
mod.Parent = ts
local svc = require(mod)
svc.prepareCapture("machao")
local count = #data.generals
local id = game.HttpService:GenerateGUID(false)
svc.offerCapture({p}, "machao", root.Position + Vector3.new(0,0,-8), id)
local battle = svc.battles[id]
local function reject()
	svc.tryCapture(p, id)
	assert(not root.Anchored and not p:GetAttribute("Capturing") and #data.generals == count)
end
local expiry = battle.expires
battle.expires = 0
reject()
battle.expires = expiry
svc.offers[id][p] = nil
reject()
svc.offers[id][p] = true
hum.PlatformStand = true
reject()
hum.PlatformStand = false
profile.freezeCarried("qa16",p.UserId)
reject()
profile.releaseCarried("qa16")
local pos = battle.position
battle.position = Vector3.zero
reject()
battle.position = pos
data.nextLegendaryCaptureAt = os.time()+60
reject()
data.nextLegendaryCaptureAt = 0
data.capturePity.legendary = 0
workspace:SetAttribute("DebugForceMutation","silver")
task.wait(0.6)
svc.tryCapture(p,id)
svc.tryCapture(p,id)
assert(root.Anchored and p:GetAttribute("Capturing") and p.Character:FindFirstChildWhichIsA("ForceField"))
assert(#data.generals == count and data.capturePity.legendary == 1 and data.nextLegendaryCaptureAt >= os.time()+3599)
assert(workspace:GetAttribute("DebugForceMutation") == "silver")
return "rejected expired/ineligible/down/carry/distance/cooldown; protected; failed once without mutation"
