-- 僅在 Studio Client 試玩讀取畫面。先待機，再執行腳本並按 J。
local rs = game:GetService("RunService")
assert(rs:IsStudio() and rs:IsClient() and rs:IsRunning(), "需要 Studio Client 試玩")
local player = game.Players.LocalPlayer
local model = assert(player.Character, "尚未生成角色")
local root = model.HumanoidRootPart
local sh = model.RightUpperArm.RightShoulderRigAttachment
local el = model.RightLowerArm.RightElbowRigAttachment
local wr = model.RightHand.RightWristRigAttachment
local old = _G.LordMotionProbe
if old then old.finish() end
local probe = { rows = {}, shots = {}, hits = {} }
_G.LordMotionProbe = probe
local n, last, start = 0, model:GetAttribute("SlashDbgPhase"), os.clock()
local connections = {}
local wave, running = nil, true
local function round(x) return math.round(x * 100) / 100 end
local function sample()
    local cf = root.CFrame
    local shoulder, elbow, wrist = sh.WorldPosition, el.WorldPosition, wr.WorldPosition
    local upper, fore = shoulder - elbow, wrist - elbow
    local feet = (model.LeftFoot.Position + model.RightFoot.Position) / 2
    local look = cf:VectorToObjectSpace(model.LowerTorso.CFrame.LookVector)
    return {
        ms = math.round((os.clock() - start) * 1000),
        phase = model:GetAttribute("SlashDbgPhase"),
        x = round(cf:PointToObjectSpace(model.RightHand.Position).X),
        wrist = round(wrist.Y - elbow.Y),
        elbow = round(math.deg(math.acos(math.clamp(upper.Unit:Dot(fore.Unit), -1, 1)))),
        chest = round((model.UpperTorso.Position - feet):Dot(cf.LookVector)),
        yaw = round(math.deg(math.atan2(look.X, -look.Z)) % 360),
        clear = model:GetAttribute("SlashDbgBladeClear"),
        wave = wave and wave.Parent and round((wave.Position - root.Position):Dot(cf.LookVector)) or nil,
    }
end
function probe.finish()
    running = false
    for _, conn in connections do conn:Disconnect() end
    local swings = {}
    for i, frames in probe.rows do
        local summary = { frames = #frames }
        for _, key in {"x", "elbow", "wrist", "chest", "clear"} do
            local low, high = math.huge, -math.huge
            for _, frame in frames do
                local v = frame[key]
                if v then low, high = math.min(low, v), math.max(high, v) end
            end
            if low <= high then summary[key] = {round(low), round(high)} end
        end
        swings[i] = summary
    end
    return {swings = swings, shots = probe.shots, hits = probe.hits}
end
table.insert(connections, workspace.ChildAdded:Connect(function(obj)
    if n > 0 and obj:IsA("BasePart") and obj.Name:match("^FanShot%d+$") then
        wave = obj
        local row = sample()
        row.swing = n
        table.insert(probe.shots, row)
    end
end))
local net = game.ReplicatedStorage:FindFirstChild("FieldNet")
local hit = net and net:FindFirstChild("Hit")
if hit and hit:IsA("RemoteEvent") then
    table.insert(connections, hit.OnClientEvent:Connect(function(target, damage, _, arm, kind, count, _, source)
        if not source and target ~= model and type(count) == "number" and count > 0 then
            table.insert(probe.hits, {ms=math.round((os.clock()-start)*1000), arm=arm, kind=kind, count=count, damage=damage})
        end
    end))
end
table.insert(connections, rs.RenderStepped:Connect(function()
    if not model.Parent or player.Character ~= model then probe.finish() return end
    local u = model:GetAttribute("SlashDbgPhase")
    if not u or u == last then return end
    if not last or u < last - 0.1 then
        n += 1
        probe.rows[n] = {}
        wave = nil
    end
    last = u
    if n > 0 then table.insert(probe.rows[n], sample()) end
end))
task.delay(15, function() if running then probe.finish() end end)
return "armed"
