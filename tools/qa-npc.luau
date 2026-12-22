assert(game:GetService("RunService"):IsStudio() and game:GetService("RunService"):IsRunning())
local n=require(game.ServerScriptService.TS.npcCities)
local t={0,0,0}
local models,real,empty=0,0,0
for i=1,12 do
	local plot=workspace.World[("Plot%02d"):format(i)]
	local tier=plot:GetAttribute("NpcTier")
	if tier then
		t[tier]+=1
		assert(plot:GetAttribute("OwnerName"):find("NPC"))
		assert(plot:FindFirstChild("PlotSign",true).Board.Text.Text:find("NPC"))
		for _,m in plot:GetDescendants() do
			if m.Name=="StealPrompt" then
				assert(m.Parent.Parent:GetAttribute("OwnerUserId")==plot:GetAttribute("OwnerUserId"))
				models+=1
			end
		end
	elseif plot:GetAttribute("OwnerUserId") then real+=1
	else empty+=1 end
end
for count=0,12 do
	local free={}
	for i=count+1,12 do table.insert(free,i) end
	local k=0
	for _,tier in n.desiredCities(free) do k+=1 assert(count<4 or tier==3) end
	assert(k==(count<4 and #free or math.min(3,#free)))
end
-- Run on a settled server before picking up a general.
assert(models==t[1]+2*t[2]+3*t[3])
assert(real>=4 and t[1]+t[2]==0 and t[3]==math.min(3,12-real) or real<4 and empty==0)
return {tiers=t,models=models,real=real,empty=empty}
