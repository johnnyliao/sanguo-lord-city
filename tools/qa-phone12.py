"""Landing camera re-check + phone tutorial frames 12. python -B -X utf8 tools/qa-phone12.py phone|pc  (QA_STUDIO_ID)"""
import json, os, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
base = (ROOT / "tools/qa-phone11.py").read_text(encoding="utf-8").split('\nstudio = T["studio"]')[0]
base = base.replace("tut-phone-{tag}11", "tut-phone-{tag}12").replace("tutorial-phone11", "tutorial-phone12").replace("qa-phone11-", "qa-phone12-")
WANT = sys.argv[1]
if WANT in ("trace", "probe"):
    sys.argv[1] = "phone"
exec(compile(base, "qa-phone11.py", "exec"))

WATCH = ADV + r'''
_G.qa.home = nil
local from = root().Position
local function r1(x) return math.floor(x * 10 + 0.5) / 10 end
local function rectOf(c, part)
	local x0, y0, x1, y1 = 1e9, 1e9, -1e9, -1e9
	local s = part.Size / 2
	for i = -1, 1, 2 do for j = -1, 1, 2 do for k = -1, 1, 2 do
		local v = c:WorldToViewportPoint(part.CFrame:PointToWorldSpace(Vector3.new(i * s.X, j * s.Y, k * s.Z)))
		if v.Z <= 0 then return nil end
		x0, y0, x1, y1 = math.min(x0, v.X), math.min(y0, v.Y), math.max(x1, v.X), math.max(y1, v.Y)
	end end end
	return { x0, y0, x1, y1, c:WorldToViewportPoint(part.Position).Z }
end
local function cover(c)
	local adv
	for _, m in workspace:GetChildren() do if m.Name:match("^Advisor_") then adv = m end end
	if not adv then return { none = true } end
	local rects = {}
	for _, p in adv:GetDescendants() do if p:IsA("BasePart") and p.Transparency < 0.9 then local r = rectOf(c, p) if r then table.insert(rects, r) end end end
	local o = {}
	local ch = me.Character
	for key, part in { head = ch:FindFirstChild("Head"), chest = ch:FindFirstChild("UpperTorso") or ch:FindFirstChild("Torso") or root() } do
		local r = rectOf(c, part)
		if r then
			local hit = 0
			for i = 0, 6 do for j = 0, 6 do
				local x, y = r[1] + (r[3] - r[1]) * (i + 0.5) / 7, r[2] + (r[4] - r[2]) * (j + 0.5) / 7
				for _, a in rects do if x >= a[1] and x <= a[3] and y >= a[2] and y <= a[4] and a[5] < r[5] then hit += 1 break end end
			end end
			o[key] = math.floor(hit / 49 * 100)
		end
	end
	local cf = adv:GetBoundingBox()
	local rel = root().CFrame:PointToObjectSpace(cf.Position)
	local camRel = root().CFrame:PointToObjectSpace(c.CFrame.Position)
	o.advRightBack = { r1(rel.X), r1(rel.Z) }
	o.camRightUpBack = { r1(camRel.X), r1(camRel.Y), r1(camRel.Z) }
	o.parts = #rects
	return o
end
local function read()
	local c = workspace.CurrentCamera
	local a, b = c.CFrame.LookVector, root().CFrame.LookVector
	local err = math.deg(math.acos(math.clamp(Vector3.new(a.X, 0, a.Z).Unit:Dot(Vector3.new(b.X, 0, b.Z).Unit), -1, 1)))
	return { err = r1(err), pitch = r1(math.deg(math.asin(a.Y))), dist = r1((c.CFrame.Position - c.Focus.Position).Magnitude), type = c.CameraType.Name, cover = cover(c) }
end
local out = { before = read() }
out.before.cover = nil
task.spawn(function()
	local t = os.clock()
	while os.clock() - t < 30 and (root().Position - from).Magnitude < 100 do task.wait() end
	out.moved = math.floor((root().Position - from).Magnitude)
	local s = os.clock()
	for _, p in { { "t05", 0.5 }, { "t1", 1 }, { "t3", 3 }, { "t5", 5 } } do
		task.wait(p[2] - (os.clock() - s))
		out[p[1]] = read()
	end
	_G.qa.home = out
end)
return "1"
'''
READ_HOME = 'waitFor(function() return _G.qa.home ~= nil end, 40) return J(_G.qa.home or {})'
WALK = r'''
_G.qa.walk = nil
task.spawn(function()
	local c = workspace.CurrentCamera
	local from, t = root().Position, os.clock()
	local o = { off = 0, dmin = 1e9, dmax = 0, moved = 0 }
	while os.clock() - t < 6 do
		game:GetService("RunService").RenderStepped:Wait()
		local d = (c.CFrame.Position - c.Focus.Position).Magnitude
		o.off = math.max(o.off, (c.Focus.Position - root().Position - Vector3.new(0, 1.5, 0)).Magnitude)
		o.dmin, o.dmax = math.min(o.dmin, d), math.max(o.dmax, d)
		o.moved = math.max(o.moved, (root().Position - from).Magnitude)
		o.type = c.CameraType.Name
	end
	for k, v in o do if type(v) == "number" then o[k] = math.floor(v * 10) / 10 end end
	_G.qa.walk = o
end)
return "1"
'''


def walk(tag):
    client(WALK)
    T["tool"]("user_keyboard_input", datamodel_type="Client", actions=[dict(action="keyDown", key_code="W"), dict(action="wait", wait_time_ms=1500), dict(action="keyUp", key_code="W")])
    put(f"walk {tag}", client('waitFor(function() return _G.qa.walk ~= nil end, 12) return J(_G.qa.walk or {})'))


def turns(tag):
    a = yaw()
    T["tool"]("user_keyboard_input", datamodel_type="Client", actions=[dict(action="keyDown", key_code="Left"), dict(action="wait", wait_time_ms=500), dict(action="keyUp", key_code="Left")])
    b = yaw()
    time.sleep(1.5)
    c = yaw()
    w, h = client('local v = workspace.CurrentCamera.ViewportSize return J({ v.X, v.Y })')
    x, y = int(w * 0.6), int(h * 0.4)
    btn = "left" if MODE == "phone" else "right"
    mouse([dict(action="moveTo", x=x, y=y), dict(action="mouseButtonDown", mouse_button=btn), dict(action="wait", wait_time_ms=80)]
          + [a_ for i in range(1, 7) for a_ in (dict(action="moveTo", x=x + 18 * i, y=y), dict(action="wait", wait_time_ms=40))]
          + [dict(action="mouseButtonUp", mouse_button=btn)])
    d = yaw()
    time.sleep(1.5)
    put(f"turn {tag}", dict(before=a, key=b, keyLater=c, drag=d, dragLater=yaw()))


# playtest only: the candidate fix, the same camera written again AFTER the default camera on the jump frame
FIX = r'''if not _G.qaFix then _G.qaFix = true
local last, left, cf, focus = root().Position, 0, nil, nil
game:GetService("RunService"):BindToRenderStep("QaFix", Enum.RenderPriority.Camera.Value + 1, function()
	local r = me.Character and me.Character:FindFirstChild("HumanoidRootPart")
	if not r then return end
	local c, p = workspace.CurrentCamera, r.Position
	if (p - last).Magnitude >= 40 then
		local w = r.CFrame.LookVector
		left, focus = tonumber(%s), CFrame.new(p + Vector3.new(0, 1.5, 0))
		cf = focus * CFrame.Angles(0, math.atan2(-w.X, -w.Z), 0) * CFrame.Angles(math.rad(-15), 0, 0) * CFrame.new(0, 0, 12.5)
	end
	last = p
	if left > 0 then left -= 1 c.CFrame = cf c.Focus = focus end
end) end
'''
ZONES = 'local t = {} for _, x in workspace.World.TeleportPads:GetChildren() do local id = x.Name:sub(13) if id ~= "market" then table.insert(t, id) end end table.sort(t) return game:GetService("HttpService"):JSONEncode(t)'
STAND = r'''local p = game.Players:GetPlayers()[1]
local at = workspace.World.TeleportPads["TeleportPad_%s"]:GetPivot().Position
p:RequestStreamAroundAsync(at, 8)
p.Character:PivotTo(CFrame.new(at + Vector3.new(0, 4, 0)))
return 1'''
CLEAR = r'''local at = workspace.World.TeleportPads["TeleportPad_%s"]:GetPivot().Position
for _, m in game:GetService("CollectionService"):GetTagged("FieldEnemy") do local r = m:FindFirstChild("HumanoidRootPart") if r and (r.Position - at).Magnitude < 150 then m:Destroy() end end
return 1'''
TURN_AWAY = r'''local c = workspace.CurrentCamera
local f, l = c.Focus.Position, root().CFrame.LookVector
local want = math.atan2(-l.X, -l.Z) + math.pi
local cur = math.atan2(-c.CFrame.LookVector.X, -c.CFrame.LookVector.Z)
c.CFrame = CFrame.new(f) * CFrame.Angles(0, want - cur, 0) * CFrame.new(-f) * c.CFrame
task.wait(1) return "1"'''


def pad(tag, at, dest):
    lua(STAND % at, "Server")
    time.sleep(7)
    client(TURN_AWAY)
    client(WATCH)
    client('game:GetService("ReplicatedStorage"):FindFirstChild("Go", true):FireServer("%s", "%s") return "1"' % (at, dest))
    put(f"pad {tag}", client(READ_HOME))


ARMORY = r'''local prompt
for _, d in workspace:GetDescendants() do if d:IsA("ProximityPrompt") and d.ObjectText:find("兵器部") then prompt = d end end
if not prompt then return J({ noPrompt = true }) end
local at = prompt.Parent:IsA("Attachment") and prompt.Parent.WorldPosition or prompt.Parent.Position
local c = workspace.CurrentCamera
me.Character:PivotTo(CFrame.new(Vector3.new(at.X + 5, root().Position.Y, at.Z)))
game:GetService("RunService").RenderStepped:Wait()
local t0, scr, tries, at1 = os.clock(), 0, 0, nil
local conn = game:GetService("RunService").RenderStepped:Connect(function() if c.CameraType == Enum.CameraType.Scriptable then scr += 1 end end)
local first = c.CameraType.Name
while os.clock() - t0 < 5 and me:GetAttribute("ArmoryOpen") ~= true do
	tries += 1
	prompt:InputHoldBegin() task.wait(prompt.HoldDuration + 0.05) prompt:InputHoldEnd()
	task.wait(0.05)
end
local opened = me:GetAttribute("ArmoryOpen") == true
at1 = math.floor((os.clock() - t0) * 100) / 100
task.wait(1)
conn:Disconnect()
return J({ opened = opened, openSecs = at1, tries = tries, scriptableFrames = scr, typeFirst = first, type1s = c.CameraType.Name })'''
DIE = r'''local RS = game:GetService("RunService")
local c = workspace.CurrentCamera
local old = me.Character
old:PivotTo(old:GetPivot() + Vector3.new(0, 0, %d))
RS.RenderStepped:Wait()
local atDeath = c.CameraType.Name
old.Humanoid.Health = 0
local got = waitFor(function() return me.Character ~= old and me.Character:FindFirstChild("HumanoidRootPart") ~= nil end, 15)
task.wait(3)
return J({ respawned = got, typeAtDeath = atDeath, type = c.CameraType.Name, subjectOk = c.CameraSubject == me.Character:FindFirstChild("Humanoid"),
	focusOff = math.floor((c.Focus.Position - root().Position).Magnitude * 10) / 10 })'''

studio = T["studio"]
studio.connect()
T["SID"] = os.environ["QA_STUDIO_ID"]
mine = [s for s in json.loads(T["tool"]("list_roblox_studios"))["studios"] if s["id"] == T["SID"]]
if not mine or mine[0]["mode"] != "Edit":
    sys.exit("Studio not in Edit: %s" % mine)
started = False
try:
    put("landingView taken", get('local n = 0 for _, d in game:GetService("StarterPlayer"):GetDescendants() do if d.Name == "landingView" and d:IsA("LocalScript") and d.Source:find("taken") then n += 1 end end return game:GetService("HttpService"):JSONEncode(n)', "Edit"))
    if MODE == "phone":
        put("device", T["device"]('sv:SetDeviceAsync("iphone_7") task.wait(1) sv:SetOrientationAsync(Enum.ScreenOrientation.LandscapeRight) task.wait(1) pcall(function() sv:SetScalingModeAsync(Enum.DeviceSimulatorScalingMode.ActualResolution) end) task.wait(1) return tostring(workspace.CurrentCamera.ViewportSize)'))
    T["tool"]("start_stop_play", is_start=True)
    started = True
    time.sleep(6)
    T["HWND"] = T["find_window"]()
    client('task.wait(1) return J(state())')
    if WANT == "probe":
        WATCH = WATCH.replace("_G.qa.home = nil\n", "_G.qa.home = nil\n" + FIX % os.environ.get("QA_K", "1"), 1)
        tutorial_home(1)
        daily()
        walk("fix")
        turns("fix")
        z = get(ZONES, "Server")[0]
        lua(CLEAR % z, "Server")
        pad("home", z, "plot")
        pad("market", z, "market")
    elif WANT == "trace":
        MODE = "trace"
        for run in (1, 2):
            try:
                tutorial_home(run)
                put(f"trace{run} step,camBefore,afterLanding,afterDefault,lord,type", client('return J(_G.qa.tr)')[:8])
            except Exception as exc:
                put(f"run {run} error", repr(exc)[-300:])
            daily()
        z = get(ZONES, "Server")[0]
        lua(CLEAR % z, "Server")
        client('_G.qa.tr = {} return "1"')
        pad("home", z, "plot")
        put("trace pad", client('return J(_G.qa.tr)')[:8])
    elif (tutorial_home(1), daily()) and MODE == "phone":
        screens()
        sheet()
        walk("home1")
        tutorial_home(2)
        turns("home2")
        walk("home2")
    elif MODE == "pc":
        turns("home")
        walk("home")
        z = get(ZONES, "Server")[0]
        lua(CLEAR % z, "Server")
        pad("camp", "market", "camp:" + z)
        lua(CLEAR % z, "Server")
        pad("market", z, "market")
        pad("home", z, "plot")
        turns("pad")
        walk("pad")
    if WANT == "probe":
        raise SystemExit
    put("armory", client(ARMORY))
    client('me:SetAttribute("ArmoryOpen", nil) local g = pg:FindFirstChild("ArmoryUi") or pg:FindFirstChild("Armory") if g then g.Enabled = false end return "1"')
    put("die", client(DIE % 200))
except SystemExit:
    pass
except Exception as exc:
    put("DRIVER ERROR", repr(exc)[:600])
finally:
    try:
        text = T["tool"]("get_console_output")
        (SHOTS / f"qa-phone12-{WANT}-console.txt").write_text(text, encoding="utf-8")
        bad = [x for x in text.splitlines() if any(k in x.lower() for k in ("stack begin", "attempt to", "infinite yield", "error"))]
        put("console", dict(n=len(bad), last=bad[-6:]))
    finally:
        if started:
            T["tool"]("start_stop_play", is_start=False)
            time.sleep(3)
        if MODE != "pc":
            put("device restored", T["device"]('sv:StopSimulationAsync() task.wait(1) return tostring(sv:GetDeviceAsync())'))
        studio.close()
