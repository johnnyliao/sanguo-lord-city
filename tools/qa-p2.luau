assert(game:GetService("RunService"):IsStudio() and game:GetService("RunService"):IsRunning())
local server = game.ServerScriptService.TS
local profile = require(server.profile)
local ledger = require(server.transferLedger)
local rules = require(game.ReplicatedStorage.TS.transferRules)
local defaults = require(game.ReplicatedStorage.TS.profileTypes).defaultProfile
for _,test in {profile.selfTestSessions,profile.selfTestMigrate,rules.selfTestTransfer,ledger.debugTransferTest} do
	local failures = test()
	assert(#failures == 0, table.concat(failures,", "))
end
local owner, thief = {UserId=-918271}, {UserId=-918272}
local info = {from=owner.UserId,to=thief.UserId,charId="zhaoyun",mutationId="gold",value=37}
local now = os.time()
local old = now - 12*86400
local function reset()
	for _,p in {owner,thief} do ledger.update(p.UserId,function() return {} end) end
end
reset()
assert(ledger.writeHold(owner.UserId,"g","first",now,now+60,info))
assert(ledger.read(owner.UserId).ledger.g.dir == "hold","dictionary write failed")
assert(ledger.settleOnJoin(owner,defaults()))
assert(not rules.claimOut(ledger.read(owner.UserId).ledger,"g","first",now,info,true).ok)
for phase=1,3 do
	reset()
	local a,b = defaults(),defaults()
	a.generals={rules.receivedGeneral("g","zhaoyun","gold",11,old,37)}
	a.city.slots={{uid="g",settledAt=old,remainder=0}}
	ledger.update(thief.UserId,function(l) return rules.addIn(l,"g","t","pending",old,info).ledger end)
	if phase>=2 then ledger.update(owner.UserId,function(l) return rules.claimOut(l,"g","t",old,info).ledger end) end
	if phase==3 then ledger.update(thief.UserId,function(l) return rules.addIn(l,"g","t","done",old,info).ledger end) end
	assert(ledger.settleOnJoin(thief,b) and ledger.settleOnJoin(owner,a))
	assert(#a.generals+#b.generals==1 and #a.city.slots==#a.generals)
	assert(#b.generals==(phase>=2 and 1 or 0))
	if phase>=2 then
		assert(b.generals[1].salvageValue==25 and b.receipts.t==old)
		b.generals={}
		assert(ledger.settleOnJoin(thief,b) and ledger.settleOnJoin(thief,b) and #b.generals==0)
	end
end
reset()
assert(profile.isMemoryMode())
local player = assert(game.Players:GetPlayers()[1])
local data = profile.loadProfile(player)
local original = data.coins
local deadline = now + 3600
profile.updateProfile(player,function(p)
	p.coins = original + 173
	p.nextLegendaryCaptureAt = deadline
	p.thefts[rules.theftKey("zhaoyun","gold",now)] = 3
end)
assert(profile.saveProfile(player))
profile.releaseProfile(player)
assert(not profile.getProfile(player) and not profile.saveProfile(player))
local loaded = profile.loadProfile(player)
assert(loaded ~= data and loaded.coins == original+173 and loaded.nextLegendaryCaptureAt == deadline)
assert(not rules.canDeliver(loaded,"zhaoyun","gold",now))
return {releaseReload=true,sessions=true, migration=true, rejoin=true, crashPoints=3, absenceDays=12}
