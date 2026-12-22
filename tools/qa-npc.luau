assert(game:GetService("RunService"):IsStudio())
local ts=game.ServerScriptService.TS
local n=require(ts.npcCities)
local p=require(ts.plotService)
local t={0,0,0}
local models=0
for _,v in n.cities do
	t[v.tier]+=1
	local plot=workspace.World[("Plot%02d"):format(v.plot)]
	assert(plot:GetAttribute("OwnerUserId")==v.id)
	for _,m in plot:GetDescendants() do if m.Name=="StealPrompt" then models+=1 end end
end
for count=0,12 do
	local free={}
	for i=count+1,12 do table.insert(free,i) end
	local k=0
	for _,tier in n.desiredCities(free) do k+=1 assert(count<4 or tier==3) end
	assert(k==(count<4 and #free or math.min(3,#free)))
end
return {tiers=t,models=models,owner=p.getPlotOf(game.Players:GetPlayers()[1].UserId)}
