local ts=game.ReplicatedStorage.TS
local m=require(ts.merge)
local t=require(ts.transferRules)
local f=require(ts.fieldCombat)
local p=require(ts.profileTypes).defaultProfile()
local results={m.selfTestMerge(),#t.selfTestTransfer(),#f.selfTestFieldCombat(),#require(ts.mutationRules).selfTestMutation(),#require(ts.stealRules).selfTestSteal(),#require(game.ServerScriptService.TS.profile).selfTestMigrate()}
local function free() return false end
for i=1,3 do
 local uid="id"..i
 local info={from=11,to=22,charId="zhaoyun",mutationId="gold",value=37}
 local l=t.parseLedger(t.addIn({},uid,"tid"..i,"done",100,info).ledger)
 t.accountTransfers(p,l,100)
 local g=p.generals[1]
 assert(g.salvageValue==25 and g.preTheftSalvageValue==37 and g.mergeUnlockAt==700)
 assert(t.receivedGeneral(uid,"zhaoyun","gold",22,101,g.preTheftSalvageValue,true).salvageValue==37)
 assert(t.receivedGeneral(uid,"zhaoyun","gold",22,701,g.salvageValue).salvageValue==25)
 local q=m.quote(p,uid,700,free)
 assert(not m.salvage(p,q,699,free) and not m.salvage(p,q,700,function()return true end))
 for _,k in {"bound","isStarter","isLocked"} do g[k]=true assert(not m.salvage(p,q,700,free)) g[k]=false end
 p.companionId=uid assert(not m.salvage(p,q,700,free)) p.companionId=nil
 p.city.slots={{uid=uid}} assert(not m.salvage(p,q,700,free)) p.city.slots={}
 assert(m.salvage(p,q,700,free) and not m.salvage(p,q,700,free))
 t.accountTransfers(p,l,800)
 assert(#p.generals==0 and p.shards.common==25*i and p.shards.rare==0)
end
assert(p.thefts[t.theftKey("zhaoyun","gold",800)]==3)
assert(not t.canDeliver(p,"zhaoyun","gold",86399,false))
assert(t.canDeliver(p,"zhaoyun","gold",86399,true))
assert(t.canDeliver(p,"zhaoyun","gold",86400,false))
assert(t.canDeliver(p,"zhaoyun","silver",800,false))
assert(t.canDeliver(p,"guanyu","gold",800,false))
local owner=require(ts.profileTypes).defaultProfile()
local info={from=11,to=22,charId="zhaoyun",mutationId="gold",value=37}
local out=t.claimOut({},"one","first",100,info).ledger
t.accountTransfers(owner,out,100)
assert(#owner.revenge==1 and owner.revenge[1].generalUid=="one")
owner.revenge[1].usedPass=true
t.accountTransfers(owner,out,101)
assert(#owner.revenge==1 and owner.revenge[1].usedPass)
local restored=t.addIn(out,"one","return","done",150,{from=22,to=11,charId="zhaoyun",mutationId="gold",value=37,reclaim=true})
assert(restored.ok)
t.accountTransfers(owner,t.parseLedger(restored.ledger),151)
assert(#owner.revenge==0 and #owner.generals==1 and owner.generals[1].salvageValue==37 and next(owner.thefts)==nil)
assert(#require(game.ServerScriptService.TS.transferLedger).debugTransferTest()==0)
t.accountTransfers(p,{},86400)
assert(next(p.thefts)==nil)
for i=1,10 do table.insert(p.generals,t.receivedGeneral(tostring(i),"zhaoyun","normal",11,100)) end
assert(m.merge(p,m.quote(p,"1",801,free),801,free) and p.generals[1].salvageValue==0)
assert(m.salvage(p,m.quote(p,"1",802,free),802,free) and p.shards.common==75)
return results
