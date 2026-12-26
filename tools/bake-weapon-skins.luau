-- Edit 模式執行（execute_luau 或命令列）。把三款武器外觀的已上傳網格做成固定零件，存進
-- ReplicatedStorage.WeaponSkins，之後要存檔 lord-city.rbxl 才會留下。遊戲只複製這些零件，不在執行時建模。
-- 尺寸是 art-src 各 build.py 的原始大小。id 空白的零件會跳過。
local FISH, CARROT = "rbxassetid://85103711374814", "rbxassetid://111363257730057"
local parts = {
	{ "EastWindBody", "71748877012410", Vector3.new(1.96157, 3.695785, 0.803) },
	{ "EastWindRotor", "109728762171555", Vector3.new(1.592401, 1.528688, 0.15184) },
	{ "CarrotSpear", "125736892282860", Vector3.new(1.62, 7.5, 1.29), CARROT },
	{ "GiantCarrot", "70470404420945", Vector3.new(1.1171728, 3.0675, 1.29), CARROT },
	{ "SaltedFish", "114959583043820", Vector3.new(1.3297297, 4.8864865, 0.4540541), FISH },
	{ "FishMouth0", "128265924127701", Vector3.new(0.1621622, 0.1189189, 0.2486486), FISH },
	{ "FishMouth1", "90514319734238", Vector3.new(0.2054054, 0.127027, 0.2581081), FISH },
	{ "FishMouth2", "121429138256558", Vector3.new(0.2648649, 0.1351351, 0.2675676), FISH },
	{ "FishMouth3", "111799399648543", Vector3.new(0.327027, 0.1432432, 0.2785117), FISH },
	{ "FishMouth4", "127412721429512", Vector3.new(0.3891892, 0.1513514, 0.2958028), FISH },
}
local storage = game:GetService("ReplicatedStorage")
local folder = storage:FindFirstChild("WeaponSkins") or Instance.new("Folder")
folder.Name = "WeaponSkins"
folder.Parent = storage
local out = {}
for _, row in parts do
	local name, id, size, texture = row[1], row[2], row[3], row[4]
	if id == "" then
		table.insert(out, name .. " 沒有 id，跳過")
		continue
	end
	local part = game:GetService("AssetService"):CreateMeshPartAsync(Content.fromUri("rbxassetid://" .. id))
	part.Name = name
	local fit = part.MeshSize
	part.Size = size
	part.Color = Color3.new(1, 1, 1)
	part.DoubleSided = true
	part.Anchored = true
	part.CanCollide = false
	if texture then
		part.TextureID = texture
	else
		storage.TS.EastWindSurface:Clone().Parent = part
	end
	local old = folder:FindFirstChild(name)
	if old then old:Destroy() end
	part.Parent = folder
	table.insert(out, ("%s 比例 %.4f %.4f %.4f"):format(name, fit.X / size.X, fit.Y / size.Y, fit.Z / size.Z))
end
return table.concat(out, "\n")
