"""Screenshots and measurements for the red spear looks, its ultimate and the hit marks. One Play for all of them.

python -B -X utf8 tools/qa-looks.py all|look|ult|hits|hitch   (needs Pillow; lord-city.rbxl open, Rojo connected, Studio not minimised)
Raw frames: scratch-shots/{look,ult,hitmark}-*.png, stitched overviews next to them, numbers in scratch-shots/qa-looks.json.
The game is driven by attributes, keys and remotes only (no require of game modules)."""
import collections, contextlib, ctypes, json, re, sys, threading, time
from collections import Counter
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageGrab
ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "scratch-shots"
sys.path.append(str(ROOT / "tools"))
from qa_studio import Studio

ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
LOOKS = ["thunder", "fire"]
NAMES = {"thunder": "雷電", "fire": "火焰"}

# ---------------------------------------------------------------- Luau
PRELUDE = r'''
local Http = game:GetService("HttpService")
local rs = game:GetService("ReplicatedStorage")
local run = game:GetService("RunService")
local CS = game:GetService("CollectionService")
local me = game.Players.LocalPlayer
local S = Vector3.new(300, 3.85, 300)
local function ms() return DateTime.now().UnixTimestampMillis end
local function J(v) return Http:JSONEncode(v) end
local function char() return me.Character end
local function root() return me.Character.HumanoidRootPart end
local function toStand() char():PivotTo(CFrame.lookAt(S, S - Vector3.zAxis)) root().AssemblyLinearVelocity = Vector3.zero end
local function cam(fn, fov)
	run:UnbindFromRenderStep("QaCam")
	run:BindToRenderStep("QaCam", Enum.RenderPriority.Camera.Value + 3, function()
		local c = workspace.CurrentCamera
		c.CameraType = Enum.CameraType.Scriptable
		c.FieldOfView = fov or 50
		c.CFrame = fn()
	end)
end
local function side() cam(function() local o = root().Position return CFrame.lookAt(o + Vector3.new(14, 7, 5), o + Vector3.new(0, 0, -4)) end, 50) end
local attack = rs.FieldCombat.Attack
local function enemies() return CS:GetTagged("FieldEnemy") end
local ext
local function geo()
	local w = char():FindFirstChild("Weapon")
	if not w or not w.PrimaryPart then return nil end
	local p = w.PrimaryPart.CFrame
	if not ext or ext.w ~= w then
		ext = { w = w, lo = 0, hi = 0 }
		for _, d in w:GetDescendants() do
			if d:IsA("BasePart") and d.Transparency < 0.9 then
				local h = d.Size / 2
				for i = 0, 7 do
					local q = p:PointToObjectSpace(d.CFrame * Vector3.new(i % 2 == 0 and h.X or -h.X, (i // 2) % 2 == 0 and h.Y or -h.Y, i < 4 and h.Z or -h.Z))
					ext.lo = math.min(ext.lo, q.Y) ext.hi = math.max(ext.hi, q.Y)
				end
			end
		end
	end
	return p:PointToWorldSpace(Vector3.new(0, ext.hi, 0)), p:PointToWorldSpace(Vector3.new(0, ext.lo, 0)), p.UpVector
end
local function vp(p)
	local c = workspace.CurrentCamera
	local v = c:WorldToViewportPoint(p)
	local x, y = v.X / c.ViewportSize.X, v.Y / c.ViewportSize.Y
	return x, y, v.Z > 0 and x >= 0.05 and x <= 0.95 and y >= 0.05 and y <= 0.95
end
'''

SERVER = r'''
local P = game.Players:GetPlayers()[1]
local CS = game:GetService("CollectionService")
local S = Vector3.new(300, 3.85, 300)
local hum = P.Character.Humanoid
local function shield(on)
	local f = P.Character:FindFirstChild("QaShield")
	if on and not f then f = Instance.new("ForceField") f.Name = "QaShield" f.Visible = false f.Parent = P.Character end
	if not on and f then f:Destroy() end
	hum.MaxHealth = 1e6 hum.Health = 1e6
end
local function spawn(n)
	workspace:SetAttribute("DevClearBandits", true) task.wait(0.4)
	P.Character:PivotTo(CFrame.lookAt(S, S - Vector3.zAxis))
	task.wait(0.3)
	workspace:SetAttribute("DevSpawnBandits", n)
	local t = os.clock()
	repeat task.wait(0.1) until #CS:GetTagged("FieldEnemy") >= n or os.clock() - t > 5
	task.wait(0.5)
	local list = {}
	for _, m in CS:GetTagged("FieldEnemy") do
		if (m:GetPivot().Position - S).Magnitude < 60 then table.insert(list, m) end
	end
	return list
end
-- spots: {x, z} relative to the lord, who faces -Z
local function place(list, spots)
	for i, m in list do
		local h, r = m:FindFirstChildOfClass("Humanoid"), m:FindFirstChild("HumanoidRootPart")
		if h and r then
			local sp = spots[i]
			h.WalkSpeed = 0 h.MaxHealth = 1e6 h.Health = 1e6
			if sp then
				local y = S.Y - (hum.HipHeight - h.HipHeight)
				local pos = Vector3.new(S.X + sp[1], y, S.Z + sp[2])
				m:PivotTo(CFrame.lookAt(pos, Vector3.new(S.X, y, S.Z)))
			else
				m:PivotTo(CFrame.new(S + Vector3.new(i * 7, 0, 90)))
			end
			r.Anchored = true
		end
	end
end
local function cluster(n)
	local out = {}
	for i = 1, n do
		local col, row = (i - 1) % 4, (i - 1) // 4
		out[i] = { (col - 1.5) * 1.3, -5 - row * 1.1 }
	end
	return out
end
'''

SETUP = r'''
_G.qaErrors = {}
if not me:GetAttribute("QaGuard") then
	me:SetAttribute("QaGuard", true)
	run.Heartbeat:Connect(function()
		for _, a in { "InTutorial", "FieldInputLocked", "DailyOpen", "StarterPackOpen", "InventoryOpen", "ArmoryOpen", "RosterOpen" } do
			if me:GetAttribute(a) then me:SetAttribute(a, false) end
		end
		for _, g in me.PlayerGui:GetChildren() do
			if g:IsA("ScreenGui") and g.Name ~= "QaMagenta" and g.Enabled then g.Enabled = false end
		end
	end)
end
local info = { arm = me:GetAttribute("FieldArm"), look = workspace:GetAttribute("SpearLook"), quick = workspace:GetAttribute("DebugQuickStart") }
local c = workspace.CurrentCamera
local off = c.CFrame.Position - root().Position
info.follow = { math.sqrt(off.X ^ 2 + off.Z ^ 2), off.Y, c.FieldOfView }
info.gm = tostring(rs:WaitForChild("LordCityGM"):InvokeServer("add", 40000))
toStand()
return J(info)
'''

EQUIP = r'''
if me:GetAttribute("FieldArm") ~= ARM then
	local smith = workspace.World.Armory["軍械官"].HumanoidRootPart
	local prompt = smith.TalkSmith
	for _ = 1, 3 do
		char():PivotTo(CFrame.new(smith.Position + smith.CFrame.LookVector * 5 + Vector3.new(0, 1, 0)))
		task.wait(0.7)
		prompt:InputHoldBegin() task.wait(prompt.HoldDuration + 0.2) prompt:InputHoldEnd()
		task.wait(0.5)
		rs.ArmoryTalk:FireServer(ARM, true)
		task.wait(0.7)
		rs.ArmoryTalk:FireServer("close", false)
		task.wait(0.3)
		if me:GetAttribute("FieldArm") == ARM then break end
	end
end
toStand()
task.wait(1.2)
return J({ arm = me:GetAttribute("FieldArm"), held = char():GetAttribute("FieldWeapon") })
'''

MAGENTA = r'''
local g = Instance.new("ScreenGui") g.Name = "QaMagenta" g.DisplayOrder = 999999 g.ScreenInsets = Enum.ScreenInsets.None g.IgnoreGuiInset = true
local fr = Instance.new("Frame") fr.Size = UDim2.fromScale(1, 1) fr.BackgroundColor3 = Color3.fromRGB(255, 0, 255) fr.BorderSizePixel = 0 fr.Parent = g g.Parent = me.PlayerGui
task.delay(2.5, function() g:Destroy() end)
local v = workspace.CurrentCamera.ViewportSize
return J({ v.X, v.Y })
'''

STATE = r'''
local w = char():FindFirstChild("Weapon")
local weapons, idle, playing = 0, 0, 0
for _, ch in char():GetChildren() do if ch.Name == "Weapon" then weapons += 1 end end
local ids = {}
for _, d in char():GetDescendants() do
	if d:IsA("Sound") and d.Name == "ArmIdle" then idle += 1 if d.Playing then playing += 1 end table.insert(ids, d.SoundId) end
end
return { look = workspace:GetAttribute("SpearLook") or "nil", weapons = weapons, inWeapon = w and #w:GetDescendants() or -1,
	inChar = #char():GetDescendants(), idle = idle, playing = playing, terrain = #workspace.Terrain:GetChildren(), id = ids[1] }
'''

SWITCH = r'''
local function state() ''' + STATE + r''' end
local out = { first = state(), rows = {} }
for i = 1, 20 do
	local look = i % 2 == 1 and "fire" or "thunder"
	workspace:SetAttribute("SpearLook", look)
	task.wait(0.45)
	table.insert(out.rows, state())
end
return J(out)
'''

NOTICE = r'''
local n = me.PlayerGui:FindFirstChild("SpearLookNotice")
local text = n and n:FindFirstChildOfClass("TextLabel") and n:FindFirstChildOfClass("TextLabel").Text
return J({ look = workspace:GetAttribute("SpearLook"), notice = text })
'''

# static views of the held spear
HEAD = r'''
toStand()
cam(function()
	local w = char():FindFirstChild("Weapon")
	if not w or not w.PrimaryPart then return workspace.CurrentCamera.CFrame end
	local p, k = w.PrimaryPart.CFrame, w:GetScale()
	local axis = p.UpVector
	local target = p:PointToWorldSpace(Vector3.new(0, 3.75, 0) * k)
	local n = p.LookVector
	if n:Dot(root().CFrame.RightVector) < 0 then n = -n end
	n *= SIGN
	local right = axis * SIGN
	local up = n:Cross(right).Unit
	return CFrame.fromMatrix(target + n * 2.7 * k, right, up)
end, 40)
task.wait(1.2)
local w = char().Weapon
local v, on = workspace.CurrentCamera:WorldToViewportPoint(w.PrimaryPart.CFrame:PointToWorldSpace(Vector3.new(0, 4.7, 0) * w:GetScale()))
return J({ tipInView = on })
'''

FRAMED = r'''
toStand()
task.wait(1.0)
local KIND = KINDV
local tip, butt, axis = geo()
local rh, lh = char():FindFirstChild("RightHand"), char():FindFirstChild("LeftHand")
local two = (lh.Position - butt):Cross(axis).Magnitude < 1.2
local hands = { rh.Position }
if two then table.insert(hands, lh.Position) end
local mid = (tip + butt) / 2
local o = root().Position
local side = axis:Cross(Vector3.yAxis)
side = side.Magnitude > 0.2 and side.Unit or root().CFrame.RightVector
local sgn = (mid - o):Dot(root().CFrame.RightVector) >= 0 and 1 or -1
if side:Dot(root().CFrame.RightVector) * sgn < 0 then side = -side end
local body = {}
for _, d in char():GetDescendants() do
	if d:IsA("BasePart") and d.Transparency < 0.5 and not d:FindFirstAncestor("Weapon") and not d.Name:match("Hand$") and not d.Name:match("LowerArm$") and d.Name ~= "HumanoidRootPart" then table.insert(body, d) end
end
local params = RaycastParams.new() params.FilterType = Enum.RaycastFilterType.Include params.FilterDescendantsInstances = body
local need, look, fov = {}, {}, 45
if KIND == "whole" then need = { tip, butt, table.unpack(hands) } for i = 0, 8 do table.insert(look, butt:Lerp(tip, i / 8)) end
elseif KIND == "hands" then need = hands look = hands
elseif KIND == "butt" then need = { butt, butt + axis * 1.1 } look = need
else need = { tip, butt, table.unpack(hands) } for i = 0, 8 do table.insert(look, butt:Lerp(tip, i / 8)) end fov = FOVV end
local best
local function try(cf)
	cam(function() return cf end, fov)
	run.RenderStepped:Wait() run.RenderStepped:Wait()
	local inside = true
	for _, p in need do local _, _, ok = vp(p) inside = inside and ok end
	local hidden = 0
	for _, p in look do if workspace:Raycast(cf.Position, p - cf.Position, params) then hidden += 1 end end
	return inside, hidden / #look
end
if KIND == "behind" then
	for _, s in { sgn, -sgn } do
		local d = Vector3.new(s * 0.7071, 0, 0.7071) * DISTV
		local cf = CFrame.lookAt(o + d + Vector3.new(0, HEIGHTV, 0), o + Vector3.new(0, 1.5, 0))
		local inside, hidden = try(cf)
		local score = (inside and 0 or 10) + hidden
		if not best or score < best.score then best = { score = score, cf = cf, inside = inside, hidden = hidden, yaw = s * 45 } end
		if score == 0 then break end
	end
else
	local target, start = mid, 4
	if KIND == "hands" then target = two and (rh.Position + lh.Position) / 2 or rh.Position start = two and 3 or 2.2
	elseif KIND == "butt" then target = butt + axis * 0.55 start = 2.6 end
	for _, yaw in { 0, 25, -25, 50, -50, 180, 150, -150 } do
		local dir = CFrame.Angles(0, math.rad(yaw), 0) * side
		local dist, inside, hidden, cf = start, false, 1, nil
		repeat
			cf = CFrame.lookAt(target + dir * dist, target)
			inside, hidden = try(cf)
			if not inside then dist += 0.3 end
		until inside or dist > 20
		local score = (inside and 0 or 10) + hidden
		if not best or score < best.score then best = { score = score, cf = cf, inside = inside, hidden = hidden, yaw = yaw, dist = dist } end
		if score == 0 then break end
	end
end
cam(function() return best.cf end, fov)
task.wait(0.8)
tip, butt = geo()
local function xy(p) local x, y = vp(p) return { math.floor(x * 100) / 100, math.floor(y * 100) / 100 } end
local inside = true
for _, p in need do local _, _, ok = vp(p) inside = inside and ok end
return J({ inside = inside, hidden = math.floor(best.hidden * 100) / 100, yaw = best.yaw, dist = best.dist, tip = xy(tip), butt = xy(butt), hand = xy(rh.Position), two = two, len = (tip - butt).Magnitude })
'''

# hold the attack key and record own hits, hit-mark ribbons and frame times
COMBO = r'''
workspace:SetAttribute("DebugOldHitFx", OLD)
if ALLVIEW == 1 then side() elseif ALLVIEW == 2 then
	cam(function() local o = root().Position return CFrame.lookAt(o + Vector3.new(9, 3, -8), o + Vector3.new(0, 0.8, -2)) end, 50)
elseif ALLVIEW == 3 then
	cam(function() local o = root().Position return CFrame.lookAt(o + Vector3.new(18, 6, 0), o + Vector3.new(0, 0.8, -2.5)) end, 50)
elseif ALLVIEW == 4 then
	cam(function() local o = root().Position return CFrame.lookAt(o + Vector3.new(0, HEIGHTV, DISTV), o + Vector3.new(0, 1.5, 0)) end, FOVV)
end
task.wait(1.7)
local hits, ribbons, watched = {}, {}, {}
local function watch(d)
	if d:IsA("Beam") and d.Parent and d.Parent.Name == "HitMark" and not watched[d] then
		watched[d] = d:GetPropertyChangedSignal("Enabled"):Connect(function() if d.Enabled then table.insert(ribbons, ms()) end end)
	end
end
for _, d in workspace.Terrain:GetDescendants() do watch(d) end
local add = workspace.Terrain.DescendantAdded:Connect(watch)
local strokes, last = 0, 0
local conn = rs.FieldNet.Hit.OnClientEvent:Connect(function(target, damage, point, id, kind, count, kill, source, absorbed)
	if source ~= nil then return end
	local t = ms()
	if t - last > 160 then strokes += 1 end
	last = t
	table.insert(hits, { t = t, s = strokes, damage = damage, count = count, kill = kill, target = tostring(target) .. tostring(target and target:GetDebugId()) })
end)
local worst, sum, frames = 0, 0, 0
local samples = {}
local arcBeams = {}
local blade = "SweepArc"
local function arcWatch(d) if d:IsA("Beam") and d.Parent and d.Parent.Name == blade then arcBeams[d] = true end end
for _, d in workspace:GetDescendants() do arcWatch(d) end
local arcAdd = workspace.DescendantAdded:Connect(arcWatch)
local arcs = {}
local widths, texts, spins, lines = {}, {}, {}, {}
local stars = {}
local function starWatch(d) if d.Name == "FieldImpact" and d:IsA("BillboardGui") then stars[d] = true end end
for _, d in game:GetDescendants() do pcall(starWatch, d) end
local starAdd = game.DescendantAdded:Connect(function(d) pcall(starWatch, d) end)
local want
local lineConn = rs.FieldNet.Hit.OnClientEvent:Connect(function(_, _, _, _, _, count, _, source)
	if source == nil and count == 5 then want = { tip = geo(), n = 0 } end
end)
local arcConn = run.Heartbeat:Connect(function()
	if want then
		want.n += 1
		local tip = geo()
		local best, bestNow, len
		for b in watched do
			if b.Enabled and b.Width0 == 0 and b.Attachment0 then
				local d = (b.Attachment0.WorldPosition - want.tip).Magnitude
				if not best or d < best then best = d bestNow = (b.Attachment0.WorldPosition - tip).Magnitude len = (b.Attachment1.WorldPosition - b.Attachment0.WorldPosition).Magnitude * 2 end
			end
		end
		if best then
			table.insert(lines, { beat = want.n, atHit = math.floor(best * 100) / 100, atDraw = math.floor(bestNow * 100) / 100, len = math.floor(len * 10) / 10 })
			want = nil
		elseif want.n > 20 then
			table.insert(lines, { none = true }) want = nil
		end
	end
	local shownText = {}
	for g in stars do
		if g.Parent and g.Enabled then
			for _, l in g:GetDescendants() do
				if l:IsA("TextLabel") and l.Visible and l.Text:find("連擊") and l.TextTransparency < 0.95 then table.insert(shownText, l.Text) end
			end
		end
	end
	table.sort(shownText)
	table.insert(texts, { t = ms(), s = table.concat(shownText, "+"), n = #shownText })
	local trails, sweeps, marks = 0, 0, 0
	for _, d in char():GetDescendants() do if d:IsA("Trail") and d.Enabled then trails += 1 end end
	for b in arcBeams do
		if b.Enabled then
			sweeps += 1
			local key = string.format("e%.2f w0=%.2f w1=%.2f", b.LightEmission, b.Width0, b.Width1)
			widths[key] = (widths[key] or 0) + 1
		end
	end
	for b in watched do if b.Enabled then marks += 1 end end
	table.insert(spins, { t = ms(), trails = trails, sweeps = sweeps, marks = marks })
	local score, n, ins, x0, y0, x1, y1 = 0, 0, 0, 9, 9, -9, -9
	for b in arcBeams do
		if b.Enabled and b.Attachment0 and b.Attachment1 then
			local p, q = b.Attachment0.WorldPosition, b.Attachment1.WorldPosition
			local tr = b.Transparency.Keypoints
			local low = 1
			for _, k in tr do low = math.min(low, k.Value) end
			score += (q - p).Magnitude * (1 - low)
			for _, w in { p, q } do
				local x, y = vp(w)
				n += 1
				if x >= 0 and x <= 1 and y >= 0 and y <= 1 then ins += 1 end
				x0, y0, x1, y1 = math.min(x0, x), math.min(y0, y), math.max(x1, x), math.max(y1, y)
			end
		end
	end
	if n > 0 then table.insert(arcs, { t = ms(), score = math.floor(score * 10) / 10, inside = math.floor(ins / n * 100), box = { x0, y0, x1, y1 } }) end
end)
if ALLVIEW == 3 then
	run:BindToRenderStep("QaSample", Enum.RenderPriority.Last.Value, function()
		local tip, butt = geo()
		if not tip then return end
		local x0, y0, a = vp(tip) local x1, y1, b = vp(butt)
		table.insert(samples, { t = ms(), ok = a and b, len = math.sqrt(((x1 - x0) * 1.78) ^ 2 + (y1 - y0) ^ 2) })
	end)
end
local beat = run.RenderStepped:Connect(function(dt) worst = math.max(worst, dt) sum += dt frames += 1 end)
local t0 = os.clock()
attack:Fire(true)
while strokes < STROKES and os.clock() - t0 < 6 do task.wait() end
attack:Fire(false)
task.wait(0.7)
arcConn:Disconnect() arcAdd:Disconnect()
conn:Disconnect() lineConn:Disconnect() starAdd:Disconnect() add:Disconnect() beat:Disconnect() run:UnbindFromRenderStep("QaSample")
for _, c in watched do c:Disconnect() end
local c = workspace.CurrentCamera
local pts = { root().Position }
for _, m in enemies() do
	local r = m:FindFirstChild("HumanoidRootPart")
	if r and (r.Position - root().Position).Magnitude < 20 then table.insert(pts, r.Position) end
end
local xs, ys = {}, {}
for _, p in pts do for _, dy in { 4, -3 } do local v = c:WorldToViewportPoint(p + Vector3.new(0, dy, 0)) table.insert(xs, v.X / c.ViewportSize.X) table.insert(ys, v.Y / c.ViewportSize.Y) end end
return J({ widths = widths, texts = texts, spins = spins, lines = lines, arcs = arcs, samples = samples, hits = hits, ribbons = ribbons, minFps = worst > 0 and 1 / worst or 0, avgFps = sum > 0 and frames / sum or 0,
	arm = me:GetAttribute("FieldArm"), box = { math.min(table.unpack(xs)), math.min(table.unpack(ys)), math.max(table.unpack(xs)), math.max(table.unpack(ys)) } })
'''

INCOMING = r'''
side()
local got
local conn = rs.FieldNet.Hit.OnClientEvent:Connect(function(target, damage, point, id, kind, count, kill, source, absorbed)
	if source ~= nil and not got then got = { t = ms(), kind = kind, damage = damage } end
end)
local t0 = os.clock()
while not got and os.clock() - t0 < 10 do task.wait() end
task.wait(0.5)
conn:Disconnect()
local c = workspace.CurrentCamera
local xs, ys = {}, {}
for _, p in { root().Position, root().Position + Vector3.new(0, 0, -5) } do for _, dy in { 4, -3 } do local v = c:WorldToViewportPoint(p + Vector3.new(0, dy, 0)) table.insert(xs, v.X / c.ViewportSize.X) table.insert(ys, v.Y / c.ViewportSize.Y) end end
return J({ got = got, box = { math.min(table.unpack(xs)), math.min(table.unpack(ys)), math.max(table.unpack(xs)), math.max(table.unpack(ys)) } })
'''

CAST = r'''
workspace:SetAttribute("SpearLook", LOOK)
toStand()
cam(function() return CFrame.lookAt(S + Vector3.new(0, 8, 17), S + Vector3.new(0, 2.5, -12)) end, 70)
task.wait(0.8)
local heard, tracked, old = {}, {}, {}
local function track(d) if d:IsA("Sound") then tracked[d] = true end end
local watch = {}
for _, place in { workspace, game:GetService("SoundService"), rs, me } do
	for _, d in place:GetDescendants() do track(d) end
	table.insert(watch, place.DescendantAdded:Connect(track))
end
for d in tracked do if d.IsPlaying then old[d] = true end end
local t0 = ms() + 1200
local beat
task.delay(1.2, function()
	t0 = ms()
	beat = run.RenderStepped:Connect(function()
		for d in tracked do
			if d.IsPlaying and not old[d] then heard[d.Name .. " " .. d.SoundId] = true end
		end
	end)
	rs.FieldCombat.Ultimate:Fire(true) task.wait() rs.FieldCombat.Ultimate:Fire(false)
end)
task.delay(6.5, function()
	beat:Disconnect()
	for _, w in watch do w:Disconnect() end
	local list = {}
	for k in heard do table.insert(list, k) end
	table.sort(list)
	me:SetAttribute("QaSounds", J(list))
end)
me:SetAttribute("QaSounds", nil)
return J({ t0 = t0 })
'''

# ---------------------------------------------------------------- host
studio = Studio(timeout=120)
counts = Counter()
report = {}


def find():
    for _ in range(20):
        found = [s for s in studio.call(counts, "list_roblox_studios")["studios"] if s.get("file") == "lord-city.rbxl"]
        if found:
            return found[0]
        time.sleep(1)
    raise RuntimeError("no studio")


def tool(name, **a):
    r = studio.rpc("tools/call", dict(name=name, arguments=dict(studio_id=SID, **a)))
    text = r["content"][0]["text"] if r.get("content") else ""
    if r.get("isError"):
        raise RuntimeError(text[:900])
    return text


def lua(code, kind="Client", **subs):
    if code is COMBO:
        f = report["setup"]["follow"]
        subs.update(DISTV=str(f[0]), HEIGHTV=str(f[1]), FOVV=str(f[2]))
    for k, v in subs.items():
        code = code.replace(k, v)
    head = SERVER if kind == "Server" else PRELUDE
    return tool("execute_luau", datamodel_type=kind, code=head + code)


def get(code, kind="Client", **subs):
    value = json.loads(lua(code, kind, **subs))
    return json.loads(value) if isinstance(value, str) else value


def window():
    u = ctypes.windll.user32
    out = []

    @ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
    def cb(h, _):
        b = ctypes.create_unicode_buffer(300)
        u.GetWindowTextW(ctypes.c_void_p(h), b, 300)
        if "Roblox Studio" in b.value and "lord-city" in b.value and u.IsWindowVisible(ctypes.c_void_p(h)):
            out.append(h)
        return True
    u.EnumWindows(cb, 0)
    if len(out) != 1:
        raise RuntimeError(f"Studio windows: {len(out)}")
    u.ShowWindow(ctypes.c_void_p(out[0]), 9) if u.IsIconic(ctypes.c_void_p(out[0])) else None
    return out[0]


def grab():
    return ImageGrab.grab(window=HWND).convert("RGB").crop(VP)


def viewport():
    global VP
    size = get(MAGENTA)
    time.sleep(0.8)
    r, g, b = ImageGrab.grab(window=HWND).convert("RGB").split()
    mask = ImageChops.multiply(ImageChops.multiply(r.point(lambda v: 255 if v > 230 else 0), b.point(lambda v: 255 if v > 230 else 0)),
                               g.point(lambda v: 255 if v < 30 else 0))
    VP = mask.getbbox()
    if not VP:
        raise RuntimeError("viewport not found in the window capture")
    time.sleep(2)
    return size, [VP[2] - VP[0], VP[3] - VP[1]]


class Film:
    def __enter__(self):
        self.frames, self.stop = collections.deque(maxlen=220), False

        def loop():
            while not self.stop:
                t = time.time() * 1000
                im = grab()
                self.frames.append(((t + time.time() * 1000) / 2, im))
                time.sleep(max(0, 0.033 - (time.time() * 1000 - t) / 1000))
        self.th = threading.Thread(target=loop)
        self.th.start()
        return self

    def __exit__(self, *a):
        self.stop = True
        self.th.join()

    def at(self, t):
        return min(self.frames, key=lambda f: abs(f[0] - t))


def cut(im, box, pad=0.06, aspect=1.5):
    """Crop around a normalised box, widened to `aspect`."""
    w, h = im.size
    x0, y0, x1, y1 = [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad]
    cx, cy = (x0 + x1) / 2 * w, (y0 + y1) / 2 * h
    cw, ch = max((x1 - x0) * w, 200), max((y1 - y0) * h, 130)
    if cw / ch < aspect:
        cw = ch * aspect
    else:
        ch = cw / aspect
    cw, ch = min(cw, w), min(ch, h)
    left, top = min(max(cx - cw / 2, 0), w - cw), min(max(cy - ch / 2, 0), h - ch)
    return im.crop((int(left), int(top), int(left + cw), int(top + ch)))


def sheet(path, rows, width, cols=None):
    """rows: [[(caption, image or path or None), ...], ...]"""
    font = ImageFont.truetype("C:/Windows/Fonts/msjh.ttc", max(18, width // 30))
    bar = font.size + 14
    cols = cols or max(len(r) for r in rows)
    tiles, heights = [], []
    for row in rows:
        line = []
        for caption, im in row:
            if isinstance(im, (str, Path)):
                im = Image.open(im) if Path(im).exists() else None
            if im is not None:
                im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
            line.append((caption, im))
        tiles.append(line)
        heights.append(max([i.height for _, i in line if i is not None] or [bar]) + bar)
    out = Image.new("RGB", (cols * (width + 6), sum(heights) + 6 * len(rows)), (24, 24, 24))
    draw = ImageDraw.Draw(out)
    y = 0
    for line, h in zip(tiles, heights):
        for k, (caption, im) in enumerate(line):
            x = k * (width + 6)
            draw.text((x + 8, y + 4), caption + ("" if im is not None else "（未取得）"), font=font, fill=(255, 230, 150))
            if im is not None:
                out.paste(im, (x, y + bar))
        y += h + 6
    out.save(path)
    print("sheet", path, out.size, flush=True)


def equip(arm):
    got = get(EQUIP, ARM=f'"{arm}"')
    if got.get("arm") != arm:
        raise RuntimeError(f"could not equip {arm}: {got}")
    return got


def near_white(im):
    small = im.resize((192, 108))
    return round(100 * sum(1 for p in small.getdata() if min(p) > 235) / (192 * 108), 1)


# ---------------------------------------------------------------- ult
BAD_IDS = "9114447022 9117982785 9117982781 9117988736 9117982449 9114554567 9114554766 9114554564".split()
POW_IDS = dict(re.findall(r"(pow_(?:zap\d|thunder|rumble)): cue\((\d+)", (ROOT / "src" / "client" / "sfx.ts").read_text(encoding="utf-8")))
HOLD = r'''
workspace:SetAttribute("SpearLook", LOOK)
toStand()
cam(function() return CFrame.lookAt(S + Vector3.new(0, 8, 17), S + Vector3.new(0, 2.5, -12)) end, 70)
task.wait(0.8)
workspace:SetAttribute("QALanceAge", 0.3)
rs.FieldCombat.Ultimate:Fire(true) task.wait() rs.FieldCombat.Ultimate:Fire(false)
return "1"
'''
CHARBOX = r'''
local xs, ys = {}, {}
local tip, butt = geo()
local pts = { tip, butt }
for _, d in { -1.8, 1.8 } do for _, dy in { -3.2, 3.2 } do table.insert(pts, root().Position + Vector3.new(d, dy, 0)) end end
for _, p in pts do if p then local x, y = vp(p) table.insert(xs, x) table.insert(ys, y) end end
return J({ math.min(table.unpack(xs)), math.min(table.unpack(ys)), math.max(table.unpack(xs)), math.max(table.unpack(ys)) })
'''
AGES = [0.3, 0.8, 1.1, 1.35, 2.0, 3.2, 3.6]


def pixdiff(a, b, box):
    """Percent of pixels differing by more than 40 (any channel) outside the lord's box."""
    w, h = a.size
    d = ImageChops.difference(a, b)
    r, g, bl = d.split()
    m = ImageChops.lighter(ImageChops.lighter(r, g), bl).point(lambda v: 255 if v > 40 else 0)
    cover = Image.new("L", a.size, 255)
    ImageDraw.Draw(cover).rectangle([max(0, box[0]) * w, max(0, box[1]) * h, min(1, box[2]) * w, min(1, box[3]) * h], fill=0)
    m = ImageChops.multiply(m, cover)
    return round(100 * m.histogram()[255] / max(1, cover.histogram()[255]), 2)


def spawn_ult():
    lua("shield(true) place(spawn(6), {{-7,-13},{-3,-16},{1,-12},{4,-17},{7,-13},{0,-20}}) return 1", "Server")


def run_ult():
    equip("spear_4")
    out, last = {}, 0
    for look in LOOKS:
        spawn_ult()
        time.sleep(max(0, 13 - (time.time() - last)))
        t0 = get(CAST, LOOK=f'"{look}"')["t0"]
        last = t0 / 1000
        time.sleep(max(0, t0 / 1000 + 6.8 - time.time()))
        sounds = get('local t = os.clock() while not me:GetAttribute("QaSounds") and os.clock() - t < 8 do task.wait(0.2) end return me:GetAttribute("QaSounds") or "[]"')
        if isinstance(sounds, str):
            sounds = json.loads(sounds)
        ids = " ".join(sounds)
        out[look] = dict(sounds=sounds, badIds=[b for b in BAD_IDS if b in ids], powIds=sorted(n for n, i in POW_IDS.items() if i in ids))
        print("ult sounds", look, json.dumps(out[look], ensure_ascii=False), flush=True)
    held, box = {}, None
    for tag, look in (("thunder", "thunder"), ("fire", "fire"), ("repeat", "thunder")):
        spawn_ult()
        time.sleep(max(0, 13.5 - (time.time() - last)))
        lua(HOLD, LOOK=f'"{look}"')
        last = time.time()
        time.sleep(0.5)
        shots = []
        for age in AGES:
            lua(f'workspace:SetAttribute("QALanceAge", {age}) task.wait(0.5) return 1')
            shots.append(grab())
            if age == 2.0 and box is None:
                box = get(CHARBOX)
        lua('workspace:SetAttribute("QALanceAge", nil) return 1')
        held[tag] = shots
        if tag != "repeat":
            for age, im in zip(AGES, shots):
                im.save(SHOTS / f"ult-{tag}-{str(age).replace('.', '_')}6.png")
            out[tag]["nearWhite"] = [near_white(i) for i in shots]
            stamp(f"{look}-ult")
    out["diffThunderFire"] = [pixdiff(a, b, box) for a, b in zip(held["thunder"], held["fire"])]
    out["diffThunderThunder"] = [pixdiff(a, b, box) for a, b in zip(held["thunder"], held["repeat"])]
    out["ages"] = AGES
    print("ult diff", json.dumps({k: out[k] for k in ("ages", "diffThunderFire", "diffThunderThunder")}), "box", box, {l: out[l]["nearWhite"] for l in LOOKS}, flush=True)
    sheet(SHOTS / "ult-overview6.png", [[(f"{NAMES[l]}版 大招 {a} 秒", i) for a, i in zip(AGES, held[l])] for l in LOOKS], 520)
    report["ult"] = out


# rear 45 degree views of the idle spear; the first look picks the camera, the second reuses it
REAR = r'''
toStand()
task.wait(1.0)
local CLOSE, SAVED = CLOSEV, SAVEDV
local tip, butt, axis = geo()
local o = root().Position
local rel, fov = nil, 35
if SAVED ~= "" then
	rel = CFrame.new(table.unpack(Http:JSONDecode(SAVED)))
else
	local s = ((tip + butt) / 2 - o):Dot(root().CFrame.RightVector) >= 0 and 1 or -1
	local dir = (root().CFrame:VectorToWorldSpace(Vector3.new(s * 0.7071, 0, 0.7071)) + Vector3.new(0, 0.22, 0)).Unit
	local target = CLOSE and butt:Lerp(tip, 0.74) or (tip + butt) / 2
	local need = CLOSE and { tip, butt:Lerp(tip, 0.5) } or { tip, butt, o + Vector3.new(0, 2.5, 0), o - Vector3.new(0, 3, 0) }
	local dist = CLOSE and 4 or 8
	local cf
	repeat
		cf = CFrame.lookAt(target + dir * dist, target)
		cam(function() return cf end, fov)
		run.RenderStepped:Wait() run.RenderStepped:Wait()
		local inside = true
		for _, p in need do local _, _, ok = vp(p) inside = inside and ok end
		dist += 0.4
	until inside or dist > 30
	rel = CFrame.new(o):ToObjectSpace(cf)
end
cam(function() return CFrame.new(root().Position):ToWorldSpace(rel) end, fov)
task.wait(0.8)
tip, butt = geo()
local function xy(p) local x, y = vp(p) return { math.floor(x * 100) / 100, math.floor(y * 100) / 100 } end
return J({ rel = J({ rel:GetComponents() }), tip = xy(tip), butt = xy(butt) })
'''
STAMP = r'''
return J({ look = workspace:GetAttribute("SpearLook") or "nil", weapon = char():GetAttribute("FieldWeapon"), arm = me:GetAttribute("FieldArm"), daily = me:GetAttribute("DailyOpen") or false })
'''
CMP = {}


def stamp(name, **extra):
    CMP[name] = dict(get(STAMP), **extra)
    (SHOTS / "qa-compare6.json").write_text(json.dumps(CMP, ensure_ascii=False), encoding="utf-8")
    print("STAMP", name, json.dumps(CMP[name]), flush=True)


def fixed(film, d, name, stroke, delay):
    hit = [h["t"] for h in d["hits"] if h["s"] == stroke]
    if not hit:
        print("MISSING", name, flush=True)
        return
    t, im = film.at(hit[0] + delay)
    im.save(SHOTS / f"cmp6-{name}.png")
    stamp(name, off=round(t - hit[0]), box=d["box"])


# ---------------------------------------------------------------- look
def run_look():
    out = {}
    lua('workspace:SetAttribute("SpearLook", nil) return 1')
    equip("sword_1")
    equip("spear_4")
    lua("shield(true) spawn(0) return 1", "Server")
    time.sleep(1)
    out["switch"] = get(SWITCH)
    lua('workspace:SetAttribute("SpearLook", nil) return 1')
    time.sleep(0.6)
    presses = []
    for _ in range(2):
        tool("user_keyboard_input", datamodel_type="Client", actions=[dict(action="keyPress", key_code="F6")])
        time.sleep(0.5)
        presses.append(get(NOTICE))
        out.setdefault("f6state", []).append(get("return J((function() " + STATE + " end)())"))
    out["f6"] = presses
    print("switch", json.dumps(out, ensure_ascii=False)[:3500], flush=True)

    follow = report["setup"]["follow"]
    views = ["head-right", "head-left", "whole", "hands", "butt", "behind", "stroke1", "stroke3", "stroke5"]
    captions = dict(zip(views, ["槍頭 右側特寫", "槍頭 左側特寫", "整支槍（側面，槍尖到槍尾）", "握槍的手 特寫", "槍尾 特寫", "平常遊玩距離（斜後 45 度）", "第 1 招（刀光掃出）", "第 3 招（刀光掃出）", "第 5 招（終結技）"]))
    shots, frame = {}, {}
    for look in LOOKS:
        lua(f'workspace:SetAttribute("SpearLook", "{look}") return 1')
        lua("spawn(0) return 1", "Server")
        time.sleep(1)
        for name, sign in (("head-right", "1"), ("head-left", "-1")):
            print(name, look, lua(HEAD, SIGN=sign), flush=True)
            shots[name, look] = grab()
        for name in ("whole", "hands", "butt", "behind"):
            frame[f"{look}-{name}"] = get(FRAMED, KINDV=f'"{name}"', HEIGHTV=str(follow[1]), DISTV=str(follow[0]), FOVV=str(follow[2]))
            print("frame", look, name, json.dumps(frame[f"{look}-{name}"]), flush=True)
            shots[name, look] = grab()
        for part, flag in (("idle", "false"), ("close", "true")):
            r = get(REAR, CLOSEV=flag, SAVEDV=f"[==[{CMP.get('rear-' + part, '')}]==]")
            CMP.setdefault("rear-" + part, r["rel"])
            grab().save(SHOTS / f"cmp6-{look}-{part}.png")
            stamp(f"{look}-{part}", tip=r["tip"], butt=r["butt"])
        lua("place(spawn(1), {{0,-10.5}}) return 1", "Server")
        with Film() as film:
            d = get(COMBO, OLD="false", ALLVIEW="3", STROKES="5")
            for st in (1, 3, 5):
                hit = [h["t"] for h in d["hits"] if h["s"] == st]
                if not hit:
                    continue
                k = arcpick(film, d, hit[0])
                shots[f"stroke{st}", look] = k["full"]
                frame[f"{look}-stroke{st}"] = {x: k[x] for x in ("off", "arc", "full_pct", "inside")}
                print("frame", look, "stroke", st, json.dumps(frame[f"{look}-stroke{st}"]), flush=True)
        for name in views:
            if (name, look) in shots:
                shots[name, look].save(SHOTS / f"look-{look}-{name}6.png")
    sheet(SHOTS / "look-overview6.png", [[(f"{NAMES[l]}版・{captions[v]}", shots.get((v, l))) for l in LOOKS] for v in views], 800)
    sheet(SHOTS / "look-close6.png", [[(f"{NAMES[l]}版・{captions[v]}", shots.get((v, l))) for l in LOOKS] for v in views[:5]], 1100)
    out["frame"] = frame
    report["look"] = out


def arcpick(film, d, t_hit):
    """The frame from 50 ms before to 80 ms after the hit with the most drawn arc (beam length x opacity)."""
    arcs = d["arcs"]
    near = lambda t: min(arcs, key=lambda a: abs(a["t"] - t)) if arcs else None
    def score(t):
        a = near(t)
        return (a["score"], a["inside"], a["box"]) if a and abs(a["t"] - t) < 40 else (0, None, None)
    win = [f for f in film.frames if t_hit - 50 <= f[0] <= t_hit + 80] or [min(film.frames, key=lambda f: abs(f[0] - t_hit - 20))]
    t, im = max(win, key=lambda f: (score(f[0])[0], -abs(f[0] - t_hit - 20)))
    sc, inside, abox = score(t)
    peak = max([a["score"] for a in arcs if t_hit - 150 <= a["t"] <= t_hit + 200] or [0])
    box = d["box"]
    if abox:
        box = [min(box[0], abox[0]), min(box[1], abox[1]), max(box[2], abox[2]), max(box[3], abox[3])]
    box = [max(0, box[0]), max(0, box[1]), min(1, box[2]), min(1, box[3])]
    return dict(full=im, cut=cut(im, box, pad=0.03), off=round(t - t_hit), arc=sc, full_pct=round(100 * sc / peak) if peak else None, inside=inside)


# ---------------------------------------------------------------- hits
WEAPONS = [("sword_1", "thunder", "白階劍", 4, 5.0), ("sword_4", "thunder", "紅階劍", 4, 5.0), ("spear_1", "thunder", "白階槍", 5, 7.5),
           ("spear_4", "thunder", "紅階槍 雷電", 5, 7.5), ("spear_4", "fire", "紅階槍 火焰", 5, 7.5), ("fan_1", "thunder", "白階扇", 4, 9.0), ("fan_4", "thunder", "紅階扇", 4, 9.0)]


def after(film, t):
    """The frame 40-80 ms after a hit nearest 60 ms, else the nearest one."""
    win = [f for f in film.frames if t + 40 <= f[0] <= t + 80]
    return min(win or film.frames, key=lambda f: abs(f[0] - t - 60))


def keep(film, d, stroke, name):
    hit = [h["t"] for h in d["hits"] if h["s"] == stroke]
    if not hit:
        return None
    t, im = after(film, hit[0])
    im.save(SHOTS / f"hitmark-{name}6.png")
    return dict(full=im, cut=cut(im, d["box"]), off=round(t - hit[0]))


FLASH = {("sword_1", 3), ("sword_4", 2), ("fan_1", 3), ("fan_4", 2)}


def brightest(film, d, t_hit):
    """The brightest of the frames in the first two frames or so after a hit (the target flash)."""
    win = [f for f in film.frames if t_hit <= f[0] <= t_hit + 75]
    if not win:
        return None
    def luma(im):
        c = cut(im, d["box"]).convert("L").resize((200, 130))
        return sum(1 for v in c.getdata() if v > 215) / 260
    t, im = max(win, key=lambda f: luma(f[1]))
    return dict(full=im, cut=cut(im, d["box"]), off=round(t - t_hit), luma=round(luma(im), 2))


def run_hits():
    out = {"damage": {}, "offsets": {}, "arc": {}, "side": {}}
    big, rows, side = {}, [], {}
    blank = ("—", Image.new("RGB", (300, 200), (24, 24, 24)))
    previous = None
    flash = {}
    spin = {}
    for arm, look, label, strokes, dist in WEAPONS:
        key = arm if arm != "spear_4" else f"spear_4-{look}"
        lua(f'workspace:SetAttribute("SpearLook", "{look}") return 1')
        if arm != previous:
            equip(arm)
            previous = arm
        for view, cam_id in (("back", "4"), ("side", "1")):
            want = (list(range(1, strokes + 1)) if arm[:3] in ("spe", "fan") or arm == "sword_4" else None) if view == "side" else list(range(1, strokes + 1))
            if not want:
                continue
            lua(f"shield(true) place(spawn(1), {{{{0,{-dist}}}}}) return 1", "Server")
            with Film() as film:
                d = get(COMBO, OLD="false", ALLVIEW=cam_id, STROKES=str(max(want)))
                tiles = {}
                for n in want:
                    hit = [h["t"] for h in d["hits"] if h["s"] == n]
                    tiles[n] = arcpick(film, d, hit[0]) if hit else None
                    if view == "back" and (key, n) in FLASH and hit:
                        flash[key] = brightest(film, d, hit[0])
                        if flash[key]:
                            flash[key]["full"].save(SHOTS / f"hitmark-flash-{key}-s{n}6.png")
                            print("flash", key, n, "off", flash[key]["off"], "luma", flash[key]["luma"], flush=True)
                    if tiles[n]:
                        tiles[n]["full"].save(SHOTS / f"hitmark-{key}-s{n}{'' if view == 'back' else '-side'}6.png")
                if arm == "spear_4" and view == "back":
                    fixed(film, d, f"{look}-s3", 3, 40)
                    fixed(film, d, f"{look}-hit", 2, 60)
                if arm == "spear_4" and view == "side":
                    fixed(film, d, f"{look}-s5", 5, 60)
                if arm == "sword_4":
                    seen = [x["t"] for x in d["texts"] if "四連擊" in x["s"]]
                    if seen:
                        t, im = film.at(seen[0] + 50)
                        im.save(SHOTS / f"cmp6-sword-ring-{view}.png")
                        stamp(f"sword-ring-{view}", off=round(t - seen[0]), box=d["box"])
                    else:
                        print("MISSING sword ring", view, flush=True)
                    for n in (1, 2, 3):
                        if tiles.get(n):
                            tiles[n]["full"].save(SHOTS / f"cmp6-sword-slash-{view}-s{n}.png")
                            stamp(f"sword-slash-{view}-s{n}", off=tiles[n]["off"], box=d["box"])
                print("WIDTHS", view, key, json.dumps(d["widths"]), flush=True)
                seq = []
                for x in d["texts"]:
                    if not seq or seq[-1] != x["s"]:
                        seq.append(x["s"])
                print("TEXT", view, key, "max", max([x["n"] for x in d["texts"]] or [0]), json.dumps(seq, ensure_ascii=False), flush=True)
                if arm.startswith("spear"):
                    print("LINE", view, key, d["lines"], flush=True)
                    hit5 = [h["t"] for h in d["hits"] if h["s"] == 5]
                    if hit5:
                        got = {}
                        for f in (43, 46, 49):
                            at = hit5[0] - (51.6 - f) / 30 * 1000
                            sm = min(d["spins"], key=lambda x: abs(x["t"] - at))
                            ft, im = film.at(at)
                            got[f] = dict(off=round(ft - at), trails=sm["trails"], sweeps=sm["sweeps"], marks=sm["marks"])
                            im.save(SHOTS / f"hitmark-spin-{key}-{view}-f{f}6.png")
                            spin[key, view, f] = (f"{label} 頭上旋轉 約{f}格（{'平常視角' if view == 'back' else '側面'}）", cut(im, d["box"]))
                        print("SPIN", view, key, got, flush=True)
            info = {n: {x: t[x] for x in ("off", "arc", "full_pct", "inside")} if t else None for n, t in tiles.items()}
            print(view, key, "dmg", [h["damage"] for h in d["hits"]], json.dumps(info), flush=True)
            if view == "back":
                out["damage"][key] = [h["damage"] for h in d["hits"]]
                out["arc"][key] = info
                big[key] = tiles
                row = [(f"{label} 第{n}招（平常視角）", tiles[n]["cut"] if tiles[n] else None) for n in want]
                rows.append(row + [blank] * (5 - len(row)))
            else:
                out["side"][key] = info
                for n in want:
                    side[key, n] = (f"{label} 第{n}招（側面）", tiles[n]["cut"] if tiles[n] else None)
    # missed swing: nobody in reach
    lua('workspace:SetAttribute("SpearLook", nil) return 1')
    equip("spear_1")
    lua("shield(true) spawn(0) return 1", "Server")
    with Film() as film:
        d = get(COMBO.replace("while strokes < STROKES and os.clock() - t0 < 6 do task.wait() end", "task.wait(0.15)"), OLD="false", ALLVIEW="4", STROKES="1",
                DISTV=str(report["setup"]["follow"][0]), HEIGHTV=str(report["setup"]["follow"][1]), FOVV=str(report["setup"]["follow"][2]))
        miss = None
        if d["arcs"]:
            top = max(d["arcs"], key=lambda a: a["score"])
            t, im = film.at(top["t"])
            im.save(SHOTS / "hitmark-miss6.png")
            box = [min(d["box"][0], top["box"][0]), min(d["box"][1], top["box"][1]), max(d["box"][2], top["box"][2]), max(d["box"][3], top["box"][3])]
            miss = cut(im, box, pad=0.03)
    out["miss"] = dict(hits=len(d["hits"]), arcFrames=len(d["arcs"]), arcPeak=max([a["score"] for a in d["arcs"]] or [0]))
    print("miss", out["miss"], flush=True)
    equip("sword_1")
    lua('workspace:SetAttribute("SpearLook", nil) return 1')
    # kill
    lua("shield(true) local l = spawn(1) place(l, {{0,-5}}) l[1].Humanoid.Health = 1 return 1", "Server")
    with Film() as film:
        d = get(COMBO, OLD="false", ALLVIEW="1", STROKES="1")
        k = [h["t"] for h in d["hits"]]
        kill = arcpick(film, d, k[0]) if k else None
        if kill:
            kill["full"].save(SHOTS / "hitmark-kill6.png")
    out["kill"] = [h["kill"] for h in d["hits"]]
    out["offsets"]["kill"] = kill["off"] if kill else None
    # incoming: a bandit (polearm), then the same bandit given a sword general's id and blade
    incoming = {}
    for name, extra in (("enemy-polearm", ""), ("enemy-sword", r'''
local m = l[1]
m:SetAttribute("CharId", "caocao")
local tpl = game.ServerStorage.Weapons:FindFirstChild("caocao")
local hand = m:FindFirstChild("RightHand")
if tpl and hand then
	m:FindFirstChild("Weapon"):Destroy()
	local w = tpl:Clone() w.Name = "Weapon"
	for _, d in w:GetDescendants() do if d:IsA("BasePart") then d.Anchored = false d.CanCollide = false d.Massless = true end end
	local at = w:FindFirstChild("RightGrip", true)
	if at then local weld = Instance.new("Weld") weld.Part0 = hand weld.Part1 = at.Parent weld.C0 = hand.RightGripAttachment.CFrame weld.C1 = at.CFrame weld.Parent = at.Parent end
	w.Parent = m
end
''')):
        lua("shield(true) spawn(0) return 1", "Server")
        lua("local l = spawn(1) place(l, {{0,-5}}) " + extra + " task.delay(1.2, function() shield(false) end) return 1", "Server")
        with Film() as film:
            d = get(INCOMING)
            tile = None
            if d.get("got"):
                t, im = after(film, d["got"]["t"])
                out["offsets"][name] = round(t - d["got"]["t"])
                im.save(SHOTS / f"hitmark-{name}6.png")
                tile = cut(im, d["box"])
        incoming[name] = d.get("got")
        big[name] = tile
    out["incoming"] = incoming
    lua("shield(true) spawn(0) return 1", "Server")
    rows.append([("擊殺（白階劍）", kill["cut"] if kill else None), ("敵人劍打主公", big.get("enemy-sword")),
                 ("敵人長柄打主公", big.get("enemy-polearm")), ("白階槍 第1招揮空", miss), blank])
    sides = list(side.values())
    for i in range(0, len(sides), 5):
        rows.append((sides[i:i + 5] + [blank] * 5)[:5])
    sheet(SHOTS / "hitmark-overview6.png", rows, 420, cols=5)

    def large(key, n, label):
        t = big.get(key, {}).get(n)
        return (label, t["cut"] if t else None)
    def side_cut(key, n, label):
        t = side.get((key, n))
        return (label, t[1] if t else None)
    close = []
    for key, name in (("spear_1", "白階槍"), ("spear_4-thunder", "紅階槍 雷電"), ("spear_4-fire", "紅階槍 火焰")):
        close.append([large(key, n, f"{name} 第{n}招（平常視角）") for n in (1, 2, 3)])
        close.append([large(key, 4, f"{name} 第4招（平常視角）"), large(key, 5, f"{name} 第5招（平常視角）"), side_cut(key, 5, f"{name} 第5招 穿敵光線（側面）")])
        close.append([spin.get((key, "side", f), ("—", None)) for f in (43, 46, 49)])
        close.append([side_cut(key, n, f"{name} 第{n}招（側面）") for n in (1, 2, 3)])
    close.append([large("sword_4", n, f"紅階劍 第{n}招 刀光最亮") for n in (1, 2, 3)])
    close.append([large("sword_4", 4, "紅階劍 第4招（終結環）"), large("fan_4", 2, "紅階扇 第2招"), large("fan_4", 3, "紅階扇 第3招")])
    close.append([side_cut("fan_4", n, f"紅階扇 第{n}招（側面）") for n in (1, 2, 3)])
    close.append([large("fan_4", 1, "紅階扇 第1招"), ("擊殺（白階劍）", kill["cut"] if kill else None), large("sword_1", 4, "一般終結技（白階劍 第4招）")])
    close.append([("受擊閃光 白階劍 第3招", flash.get("sword_1", {}).get("cut")), ("受擊閃光 紅階劍 第2招", flash.get("sword_4", {}).get("cut")), ("受擊閃光 白階扇 第3招", flash.get("fan_1", {}).get("cut"))])
    close.append([("受擊閃光 紅階扇 第2招", flash.get("fan_4", {}).get("cut")), side_cut("spear_4-thunder", 4, "紅階槍 雷電 第4招（側面）"), side_cut("spear_4-fire", 4, "紅階槍 火焰 第4招（側面）")])
    sheet(SHOTS / "hitmark-close6.png", close, 800)
    out["flash"] = {k: (v and {x: v[x] for x in ("off", "luma")}) for k, v in flash.items()}
    print("offsets", json.dumps(out["offsets"]), flush=True)
    print("kill", out["kill"], "incoming", incoming, flush=True)
    report["hits"] = out


HITCH_SERVER = r'''
workspace:SetAttribute("QaServerHitch", nil)
task.spawn(function()
	local list, events = {}, {}
	local function now() return DateTime.now().UnixTimestampMillis end
	local a = game:GetService("RunService").Heartbeat:Connect(function(dt) if dt > 0.035 then table.insert(list, { t = now(), ms = math.floor(dt * 1000) }) end end)
	local b = CS:GetInstanceAddedSignal("FieldEnemy"):Connect(function() table.insert(events, { t = now(), e = "spawn" }) end)
	local c = CS:GetInstanceRemovedSignal("FieldEnemy"):Connect(function() table.insert(events, { t = now(), e = "remove" }) end)
	task.wait(8)
	a:Disconnect() b:Disconnect() c:Disconnect()
	workspace:SetAttribute("QaServerHitch", game:GetService("HttpService"):JSONEncode({ beats = list, events = events }))
end)
return 1
'''

# the fight runs by itself after the call returns: no MCP call or capture while it lasts
HITCH = r'''
workspace:SetAttribute("DebugOldHitFx", OLDV)
side()
me:SetAttribute("QaHitch", nil)
task.delay(1.5, function()
	local stats = game:GetService("Stats")
	local made, soundsMade, spawned = 0, 0, 0
	local function added(d) made += 1 if d:IsA("Sound") then soundsMade += 1 end end
	local conns = {}
	for _, place in { workspace, me.PlayerGui, game:GetService("SoundService") } do table.insert(conns, place.DescendantAdded:Connect(added)) end
	table.insert(conns, CS:GetInstanceAddedSignal("FieldEnemy"):Connect(function() spawned += 1 end))
	local mark = {}
	for _, n in { "PreRender", "PreAnimation", "PreSimulation", "PostSimulation" } do
		table.insert(conns, run[n]:Connect(function() mark[n] = os.clock() end))
	end
	local hits, slow = {}, {}
	table.insert(conns, rs.FieldNet.Hit.OnClientEvent:Connect(function(target, damage, point, id, kind, count, kill, source) if source == nil then table.insert(hits, ms()) end end))
	local frames, sum, worst, worstT = 0, 0, 0, 0
	local gc, inst, mem = gcinfo(), stats.InstanceCount, stats:GetTotalMemoryUsageMb()
	local prev = {}
	table.insert(conns, run.PreRender:Connect(function(dt)
		local t = ms()
		frames += 1 sum += dt
		if dt > worst then worst, worstT = dt, t end
		local g, i, m = gcinfo(), stats.InstanceCount, stats:GetTotalMemoryUsageMb()
		if dt > 0.04 then
			local function seg(a, b) return a and b and math.floor((b - a) * 1000) or -1 end
			table.insert(slow, { t = t, ms = math.floor(dt * 1000), made = made, sounds = soundsMade, spawned = spawned, gc = math.floor(g - gc), inst = i - inst, mem = math.floor(m - mem),
				scripts = seg(prev.PreRender, prev.PreAnimation), sim = seg(prev.PreSimulation, prev.PostSimulation), tail = seg(prev.PostSimulation, os.clock()), hbStat = math.floor(stats.HeartbeatTimeMs) })
		end
		gc, inst, mem, made, soundsMade, spawned = g, i, m, 0, 0, 0
		prev = table.clone(mark)
		prev.PreRender = os.clock()
	end))
	local strokes, last, seen = 0, 0, 0
	attack:Fire(true)
	local t0 = os.clock()
	while strokes < STROKES and os.clock() - t0 < 6 do
		task.wait()
		while seen < #hits do seen += 1 if hits[seen] - last > 160 then strokes += 1 end last = hits[seen] end
	end
	attack:Fire(false)
	task.wait(0.7)
	for _, c in conns do c:Disconnect() end
	me:SetAttribute("QaHitch", J({ first = hits[1], strokes = strokes, hits = #hits, worst = math.floor(worst * 1000), worstT = worstT, fps = math.floor(frames / sum * 10) / 10, frames = frames, slow = slow }))
end)
return "1"
'''


def run_hitch(pending=False):
    lua('workspace:SetAttribute("SpearLook", nil) return 1')
    out = {}
    for name, arm, n, strokes, old in (("spear_1x12", "spear_1", 12, 5, False), ("spear_4x12", "spear_4", 12, 5, False), ("fan_4x12", "fan_4", 12, 4, False)):
        equip(arm)
        out[name] = []
        for r in range(3):
            lua(f"shield(true) place(spawn({n}), cluster({n})) return 1", "Server")
            time.sleep(1)
            lua(HITCH_SERVER, "Server")
            if pending:  # same fight, but the MCP call stays open while it runs
                lua(HITCH.replace('return "1"', 'while not me:GetAttribute("QaHitch") do task.wait(0.2) end return "1"'), OLDV="false", STROKES=str(strokes))
                time.sleep(2)
            else:
                lua(HITCH, OLDV="true" if old else "false", STROKES=str(strokes))
                time.sleep(9.5)
            d = get('return me:GetAttribute("QaHitch") or "null"')
            d = json.loads(d) if isinstance(d, str) else d
            srv = get('return workspace:GetAttribute("QaServerHitch") or "null"')
            srv = json.loads(srv) if isinstance(srv, str) else srv
            first = d.get("first")
            d["server"] = srv
            out[name].append(d)
            slow = [dict(x, t=x["t"] - first) for x in d["slow"]] if first else d["slow"]
            beats = [(b["t"] - first, b["ms"]) for b in srv["beats"]] if srv and first else []
            events = dict(Counter(e["e"] for e in srv["events"])) if srv else None
            print(name, r + 1, "worst", d["worst"], "at", d["worstT"] - first if first else None, "fps", d["fps"], "str", d["strokes"], "hits", d["hits"], flush=True)
            big = sorted(slow, key=lambda x: -x["ms"])[:4]
            if d["worst"] > 60:
                print("   slow", json.dumps(big, separators=(",", ":")), "srv", beats[:6], events, flush=True)
        lua('workspace:SetAttribute("DebugOldHitFx", nil) return 1')
    report["hitchPending" if pending else "hitch"] = out


def run_probe():
    """Attribution: an instrumented crowd fight straight after a single-target combo, filmed or not."""
    lua('workspace:SetAttribute("SpearLook", nil) return 1')
    out = {}
    for name, arm, n, strokes in (("spear_1x12", "spear_1", 12, 5), ("spear_4x6", "spear_4", 6, 5)):
        equip(arm)
        for filmed in (True, False):
            key = name + ("-filmed" if filmed else "-unfilmed")
            out[key] = []
            for r in range(3):
                lua("shield(true) place(spawn(1), {{0,-7.5}}) return 1", "Server")
                with (Film() if filmed else contextlib.nullcontext()) as film:
                    get(COMBO, OLD="false", ALLVIEW="1", STROKES=str(strokes))
                lua(f"shield(true) place(spawn({n}), cluster({n})) return 1", "Server")
                lua(HITCH_SERVER, "Server")
                lua(HITCH, OLDV="false", STROKES=str(strokes))
                time.sleep(9.5)
                e = get('return me:GetAttribute("QaHitch") or "null"')
                e = json.loads(e) if isinstance(e, str) else e
                srv = get('return workspace:GetAttribute("QaServerHitch") or "null"')
                srv = json.loads(srv) if isinstance(srv, str) else srv
                slow = sorted(e["slow"], key=lambda x: -x["ms"])[:3]
                for x in slow:
                    x["t"] -= e["first"]
                rec = dict(worst=e["worst"], at=e["worstT"] - e["first"], fps=e["fps"], slow=slow, serverBeats=[(x["t"] - e["first"], x["ms"]) for x in srv["beats"]][:5], events=dict(Counter(x["e"] for x in srv["events"])), spawnAt=sorted({(x["t"] - e["first"]) // 100 * 100 for x in srv["events"] if x["e"] == "spawn"}))
                out[key].append(rec)
                print(key, r + 1, json.dumps(rec, separators=(",", ":")), flush=True)
    report["probe"] = out


COUNT = r"""
local n = { terrain = #workspace.Terrain:GetDescendants(), sweep = 0, mark = 0 }
for _, d in workspace.Terrain:GetChildren() do
	if d.Name == "SweepArc" then n.sweep += 1 elseif d.Name == "HitMark" then n.mark += 1 end
end
return J(n)
"""
FANLOG = r"""
local list = spawn(12)
place(list, cluster(12))
workspace:SetAttribute("QaFan", nil)
local S0 = S
local rows, conns, start = {}, {}, {}
for i, m in list do
	local h, r = m:FindFirstChildOfClass("Humanoid"), m.HumanoidRootPart
	local last = h.Health
	start[i] = { id = m:GetDebugId(), hp = h.Health, x = r.Position.X - S0.X, z = r.Position.Z - S0.Z, kind = m:GetAttribute("EnemyKind") or m.Name }
	table.insert(conns, h.HealthChanged:Connect(function(v)
		table.insert(rows, { i = i, t = DateTime.now().UnixTimestampMillis, from = math.floor(last), to = math.floor(v), max = h.MaxHealth, x = math.floor((r.Position.X - S0.X) * 10) / 10, z = math.floor((r.Position.Z - S0.Z) * 10) / 10 })
		last = v
	end))
end
task.delay(8, function()
	for _, c in conns do c:Disconnect() end
	workspace:SetAttribute("QaFan", game:GetService("HttpService"):JSONEncode({ start = start, rows = rows }))
end)
return 1
"""


def run_num():
    out = {}
    lua('workspace:SetAttribute("SpearLook", nil) return 1')
    equip("spear_4")
    lua("shield(true) place(spawn(1), {{0,-7.5}}) return 1", "Server")
    get(COMBO, OLD="false", ALLVIEW="1", STROKES="10")
    time.sleep(2)
    out["before"] = get(COUNT)
    done = 0
    for _ in range(6):
        d = get(COMBO, OLD="false", ALLVIEW="1", STROKES="10")
        done += len({h["s"] for h in d["hits"]})
    time.sleep(2)
    out["after"], out["strokes"] = get(COUNT), done
    print("pool", json.dumps(out), flush=True)
    equip("fan_1")
    for rnd in range(2):
        lua("shield(true) return 1", "Server")
        lua(FANLOG, "Server")
        time.sleep(0.5)
        d = get(COMBO, OLD="false", ALLVIEW="1", STROKES="4")
        time.sleep(3)
        srv = get('return workspace:GetAttribute("QaFan") or "null"')
        srv = json.loads(srv) if isinstance(srv, str) else srv
        per = {}
        for h in d["hits"]:
            per.setdefault(h["s"], []).append((h["damage"], h["count"]))
        print("fan", rnd, "client", {k: (len(v), dict(Counter(v))) for k, v in per.items()}, flush=True)
        if srv:
            t0 = srv["rows"][0]["t"] if srv["rows"] else 0
            print(" start n", len(srv["start"]), "hp", sorted({x["hp"] for x in srv["start"]}), "kinds", dict(Counter(x["kind"] for x in srv["start"])), flush=True)
            odd = [dict(r, t=r["t"] - t0) for r in srv["rows"] if r["from"] - r["to"] != 22]
            groups = {}
            for r in srv["rows"]:
                groups.setdefault((r["t"] - t0) // 400, []).append(r)
            for g, v in groups.items():
                print("  wave", g, "n", len(v), "ids", sorted(r["i"] for r in v), "dmg", dict(Counter(r["from"] - r["to"] for r in v)), "z", min(r["z"] for r in v), max(r["z"] for r in v), flush=True)
            print("  odd", json.dumps(odd[:8], separators=(",", ":")), flush=True)
            out[f"fan{rnd}"] = srv
    report["num"] = out


AIMLOG = r"""
workspace:SetAttribute("QaAim", nil)
local rows = {}
local remote
for _, d in game:GetDescendants() do local ok, yes = pcall(function() return d.Name == "Attack" and d:IsA("RemoteEvent") end) if ok and yes then remote = d break end end
local c = remote.OnServerEvent:Connect(function(pl, aim, target)
	table.insert(rows, { deg = math.floor(math.deg(math.atan2(aim.X, -aim.Z)) * 10) / 10, target = target and tostring(typeof(target)) or "none", t = DateTime.now().UnixTimestampMillis })
end)
task.delay(8, function() c:Disconnect() workspace:SetAttribute("QaAim", game:GetService("HttpService"):JSONEncode(rows)) end)
return 1
"""


def run_why():
    lua('workspace:SetAttribute("SpearLook", nil) return 1')
    equip("fan_1")
    for rnd in range(3):
        lua("shield(true) return 1", "Server")
        lua(FANLOG, "Server")
        lua(AIMLOG, "Server")
        time.sleep(0.5)
        d = get(COMBO, OLD="false", ALLVIEW="1", STROKES="4")
        time.sleep(3)
        aim = get('return workspace:GetAttribute("QaAim") or "[]"')
        srv = get('return workspace:GetAttribute("QaFan") or "null"')
        per = {}
        for h in d["hits"]:
            per.setdefault(h["s"], []).append(h["count"])
        print("fan", rnd, "aim deg(+right)", [a["deg"] for a in aim], "hits", {k: len(v) for k, v in per.items()}, "idx per wave", [sorted({r["i"] for r in srv["rows"] if a["t"] <= r["t"] < a["t"] + 500}) for a in aim], flush=True)
    equip("spear_4")
    for look in LOOKS:
        lua(f'workspace:SetAttribute("SpearLook", "{look}") return 1')
        lua("shield(true) place(spawn(1), {{0,-7.5}}) return 1", "Server")
        d = get(COMBO, OLD="true", ALLVIEW="4", STROKES="4")
        for n in (1, 2, 3, 4):
            hit = [h["t"] for h in d["hits"] if h["s"] == n]
            if hit:
                print("arc", look, n, "hits", [t - hit[0] for t in hit], [(a["t"] - hit[0], a["score"]) for a in d["arcs"] if -250 <= a["t"] - hit[0] <= 250][::2], flush=True)


SLASHDEF = r'''
local function ser(b)
	local c = {}
	for _, k in b.Color.Keypoints do table.insert(c, k.Value:ToHex()) end
	return b.Texture:match("%d+") .. "|" .. table.concat(c, ",")
end
local function beams()
	local out = {}
	for _, d in workspace:GetDescendants() do if d:IsA("Beam") and d.Parent and d.Parent.Name == "LegendSlash" then table.insert(out, d) end end
	return out
end
local function shown(b)
	if not b.Enabled then return false end
	for _, k in b.Transparency.Keypoints do if k.Value < 0.95 then return true end end
	return false
end
'''
SLASHEQUIP = SLASHDEF + r'''
local t = {} for _, b in beams() do table.insert(t, ser(b)) end table.sort(t)
return J(t)
'''
SLASHREC = SLASHDEF + r'''
local seen, frames = {}, 0
local conn = run.Heartbeat:Connect(function()
	local any = false
	for _, b in beams() do if shown(b) then seen[ser(b)] = true any = true end end
	if any then frames += 1 end
end)
if ULT then rs.FieldCombat.Ultimate:Fire(true) task.wait() rs.FieldCombat.Ultimate:Fire(false) task.wait(6)
else attack:Fire(true) task.wait(2.2) attack:Fire(false) task.wait(0.6) end
conn:Disconnect()
local list = {} for k in seen do table.insert(list, k) end table.sort(list)
return J({ frames = frames, seen = list })
'''


def run_slash():
    lua('workspace:SetAttribute("SpearLook", nil) return 1')
    equip("spear_1")
    equip("sword_4")
    at_equip = get(SLASHEQUIP)
    out = {"atEquip": at_equip}
    def phase(name, ult):
        lua("shield(true) place(spawn(1), {{0,-5}}) return 1", "Server")
        r = get(SLASHREC, ULT="true" if ult else "false")
        seen = r["seen"] or []
        r["notAtEquip"] = [x for x in seen if x not in at_equip]
        out[name] = r
        print("slash", name, "frames", r["frames"], "seen", len(seen), "notAtEquip", r["notAtEquip"], flush=True)
    started = time.time()
    phase("ultBefore", True)
    phase("basic", False)
    time.sleep(max(0, 15 - (time.time() - started)))
    phase("ultAfter", True)
    print("slash atEquip", at_equip, flush=True)
    report["slash"] = out


def smoke():
    got = get('local t = os.clock() while not rs:FindFirstChild("FieldCombat") and os.clock() - t < 15 do task.wait(0.2) end return J(rs:FindFirstChild("FieldCombat") ~= nil)')
    bad = [l for l in tool("get_console_output").splitlines() if any(k in l.lower() for k in ("attempt to", "experienced an error", "infinite yield"))]
    print("SMOKE FieldCombat", got, "bad", len(bad), bad[:8], flush=True)
    report["smoke"] = dict(fieldCombat=got, bad=bad)
    if not got or any("experienced an error" in l.lower() for l in bad):
        raise RuntimeError("smoke failed")


def main():
    global SID, HWND
    what = sys.argv[1] if len(sys.argv) > 1 else "all"
    started = False
    studio.connect()
    info = find()
    SID = info["id"]
    try:
        if info["mode"] != "Play":
            tool("start_stop_play", is_start=True)
            started = True
            time.sleep(5)
        HWND = window()
        smoke()
        report["setup"] = get('local t = os.clock() while not (char() and char():FindFirstChild("Weapon")) and os.clock() - t < 20 do task.wait(0.2) end ' + SETUP)
        report["viewport"] = viewport()
        print("setup", report["setup"], report["viewport"], flush=True)
        for name, fn in (("look", run_look), ("ult", run_ult), ("hits", run_hits), ("num", run_num), ("why", run_why), ("hitch", run_hitch), ("pending", lambda: run_hitch(True)), ("slash", run_slash), ("probe", run_probe)):
            if what == name or name in what.split(",") or (what == "all" and name not in ("pending", "probe", "why")):
                fn()
    finally:
        try:
            log = tool("get_console_output")
            bad = [l for l in log.splitlines() if any(k in l.lower() for k in ("error", "stack begin", "attempt to", "failed", "warn", "infinite yield"))]
            report["console"] = bad[-30:]
            print("CONSOLE", len(bad), "\n".join(bad[-20:]), flush=True)
        except Exception as exc:
            print("console unreadable", exc)
        saved = json.loads((SHOTS / "qa-looks.json").read_text(encoding="utf-8")) if (SHOTS / "qa-looks.json").exists() else {}
        (SHOTS / "qa-looks.json").write_text(json.dumps({**saved, **report}, ensure_ascii=False), encoding="utf-8")
        if started:
            tool("start_stop_play", is_start=False)
            time.sleep(2)
        left = tool("execute_luau", datamodel_type="Edit", code='return game:GetService("HttpService"):JSONEncode({look=tostring(workspace:GetAttribute("SpearLook")),old=tostring(workspace:GetAttribute("DebugOldHitFx")),age=tostring(workspace:GetAttribute("QALanceAge")),quick=tostring(workspace:GetAttribute("DebugQuickStart"))})') if started else "not stopped"
        print("EDIT attributes", left, flush=True)
        studio.close()


if __name__ == "__main__":
    main()
