"""Landing camera after the tutorial's city button. python -B -X utf8 tools/qa-phone11.py phone|pc  (QA_STUDIO_ID; needs Pillow)
phone: iphone_7, two full tutorials, frames tut-phone-*11.png + tutorial-phone11.png (run 1), turn test (run 2). The camera is never scripted."""
import json, os, sys, time
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageGrab

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "scratch-shots"
MODE = sys.argv[1]
p10 = (ROOT / "tools/qa-phone10.py").read_text(encoding="utf-8")
ADV = p10.split("ADV = r'''")[1].split("'''")[0]
src = (ROOT / "tools/qa-tutorial.py").read_text(encoding="utf-8").split("\nmain()\n")[0]
sys.path.append(str(ROOT / "tools"))
sys.argv = ["qa-tutorial.py", MODE]
T = {"__file__": str(ROOT / "tools/qa-tutorial.py"), "__name__": "qat"}
exec(compile(src, "qa-tutorial.py", "exec"), T)
client, get, click, lua, state = (T[k] for k in ("client", "get", "click", "lua", "state"))
report = {}


def put(k, v):
    report[k] = v
    print(f"[{k}] {json.dumps(v, ensure_ascii=False, separators=(',', ':'))}", flush=True)
    (SHOTS / f"qa-phone11-{MODE}{'-probe' if os.environ.get('QA_CLASSIC') else ''}.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")


T["log"] = lambda k, v: None
T["shot"] = lambda *a, **k: None

WATCH = ADV + r'''
_G.qa.home = nil
local from = root().Position
local function read()
	local c = workspace.CurrentCamera
	local a, b = c.CFrame.LookVector, root().CFrame.LookVector
	local err = math.deg(math.acos(math.clamp(Vector3.new(a.X, 0, a.Z).Unit:Dot(Vector3.new(b.X, 0, b.Z).Unit), -1, 1)))
	return { err = math.floor(err * 10) / 10, pitch = math.floor(math.deg(math.asin(a.Y)) * 10) / 10, yaw = math.floor(math.deg(math.atan2(a.X, a.Z)) * 10) / 10, type = c.CameraType.Name }
end
local out = { before = read() }
task.spawn(function()
	local t = os.clock()
	while os.clock() - t < 30 and (root().Position - from).Magnitude < 100 do task.wait() end
	out.moved = math.floor((root().Position - from).Magnitude)
	local s, at0 = os.clock(), root().Position
	for _, p in { { "t05", 0.5 }, { "t1", 1 }, { "t3", 3 }, { "t5", 5 } } do
		task.wait(p[2] - (os.clock() - s))
		out[p[1]] = read()
		if p[2] >= 1 then out[p[1]].adv = _G.qaAdv() end
	end
	out.lordDrift = math.floor((root().Position - at0).Magnitude * 10) / 10
	_G.qa.home = out
end)
return "1"
'''
TRACE = r'''
local run = game:GetService("RunService")
local P = Enum.RenderPriority.Camera.Value
_G.qa.tr = {}
local from, rec, n, last = root().Position, nil, 0, nil
local function yw(v) return math.floor(math.deg(math.atan2(-v.X, -v.Z))) end
local function cy() return yw(workspace.CurrentCamera.CFrame.LookVector) end
run:BindToRenderStep("QaT1", P - 3, function()
	local p = root().Position
	if last and (p - last).Magnitude >= 40 and #_G.qa.tr < 40 then n = 30 end
	rec = { step = last and math.floor((p - last).Magnitude) or -1, a = cy() }
	last = p
end)
run:BindToRenderStep("QaT2", P - 1, function() if rec then rec.b = cy() end end)
run:BindToRenderStep("QaT3", P + 1, function() if rec then rec.c = cy() rec.lord = yw(root().CFrame.LookVector) rec.type = workspace.CurrentCamera.CameraType.Name:sub(1, 2) end end)
run.RenderStepped:Connect(function()
	if n > 0 and rec then n -= 1 table.insert(_G.qa.tr, { rec.step, rec.a, rec.b, rec.c, rec.lord, rec.type }) end
end)
return "1"
'''
PROBE = r'''
local last, held, old = root().Position, 0, nil
game:GetService("RunService"):BindToRenderStep("QaProbe", Enum.RenderPriority.Camera.Value - 4, function()
	local p = root().Position
	if (p - last).Magnitude >= 40 then held, old = 6, old or me.DevTouchCameraMode me.DevTouchCameraMode = Enum.DevTouchCameraMovementMode.Classic
	elseif held > 0 then held -= 1 elseif old then me.DevTouchCameraMode = old old = nil end
	last = p
end)
return J({ mode = me.DevTouchCameraMode.Name, user = UserSettings():GetService("UserGameSettings").TouchCameraMovementMode.Name })
'''
YAW = 'local l = workspace.CurrentCamera.CFrame.LookVector return J({ math.floor(math.deg(math.atan2(l.X, l.Z)) * 10) / 10 })'


def mouse(actions):
    T["tool"]("user_mouse_input", datamodel_type="Client", actions=actions)


def yaw():
    return client(YAW)[0]


def turn_test():
    a = yaw()
    T["tool"]("user_keyboard_input", datamodel_type="Client", actions=[dict(action="keyDown", key_code="Left"), dict(action="wait", wait_time_ms=500), dict(action="keyUp", key_code="Left")])
    b = yaw()
    time.sleep(1.5)
    c = yaw()
    w, h = client('local v = workspace.CurrentCamera.ViewportSize return J({ v.X, v.Y })')
    x, y = int(w * 0.65), int(h * 0.4)
    mouse([dict(action="moveTo", x=x, y=y), dict(action="mouseButtonDown", mouse_button="left"), dict(action="wait", wait_time_ms=80)]
          + [a_ for i in range(1, 7) for a_ in (dict(action="moveTo", x=x + 18 * i, y=y), dict(action="wait", wait_time_ms=40))]
          + [dict(action="mouseButtonUp", mouse_button="left")])
    d = yaw()
    time.sleep(1.5)
    put("turn", dict(before=a, afterKey=b, later=c, afterDrag=d, dragLater=yaw()))


def snap(tag, label):
    w, h = client('local v = workspace.CurrentCamera.ViewportSize return J({ v.X, v.Y })')
    mouse([dict(action="moveTo", x=int(w) + 60, y=int(h) + 60)])
    time.sleep(0.8)
    im = ImageGrab.grab(window=T["HWND"]).convert("RGB").crop(T["VP"])
    path = SHOTS / f"tut-phone-{tag}11.png"
    n = 1
    while path.exists():
        n += 1
        path = SHOTS / f"tut-phone-{tag}11-{n}.png"
    im.save(path)
    ys = lambda box: sum(1 for r, g, b in im.crop(box).getdata() if r > 200 and g > 150 and b < 110)
    put("shot " + tag, dict(path=str(path), leftEdgeYellow=ys((0, 35, 30, 120)), cornerYellow=ys((im.width - 50, im.height - 50, im.width, im.height))))
    frames.append((path, label))


frames = []


def button(text):
    v = client('for _, d in pg:GetDescendants() do if d:IsA("TextButton") and d.Text == "%s" and d.Visible and d:FindFirstAncestorOfClass("ScreenGui").Enabled then return J({ d:GetFullName():match("PlayerGui%%.(.*)$") }) end end return J({})' % text)
    return v[0] if isinstance(v, list) and v else None


def finger():
    T["clear_tips"]()
    out = {}
    for tag, x, y in (("at400", 400, 200), ("outside", 727, 435)):
        mouse([dict(action="moveTo", x=x, y=y)])
        time.sleep(0.8)
        im = ImageGrab.grab(window=T["HWND"]).convert("RGB").crop(T["VP"])
        for name, box in (("spot", (360, 180, 460, 260)), ("left", (0, 35, 30, 120))):
            out[f"{tag} {name}"] = sum(1 for r, g, b in im.crop(box).getdata() if r > 200 and g > 150 and b < 110)
    out["leftGui"] = client('local o = {} for _, p in { { 20, 70 }, { 20, 90 } } do local v = workspace.CurrentCamera:WorldToViewportPoint(workspace.CurrentCamera.CFrame.Position + workspace.CurrentCamera.CFrame.LookVector) local s = workspace.CurrentCamera:WorldToScreenPoint(workspace.CurrentCamera.CFrame.Position + workspace.CurrentCamera.CFrame.LookVector) for _, g in pg:GetGuiObjectsAtPosition(p[1] - (v.X - s.X), p[2] - (v.Y - s.Y)) do table.insert(o, g:GetFullName():match("PlayerGui%.(.*)$")) end end return J(o)')
    put("finger", out)


def tutorial_home(run):
    lua('game.Players:GetPlayers()[1]:SetAttribute("DevResetTutorial", true) return 1', "Server")
    client('waitFor(function() return phase() == "faction" end) task.wait(1.5) return J(state())')
    if run == 1:
        T["viewport"]()
    get(T["HOOK"])
    T["arm_start"]("sword")
    click("TutorialUi.Layer.Faction_shu")
    for n, weapon in ((1, "sword"), (2, "spear"), (3, "fan")):
        if n == 2:
            T["start_result"]("spear")
        T["one_trial"](n, weapon, False)
    client('waitFor(function() return phase() == "choose" end, 9) task.wait(1) return "1"')
    click("TutorialUi.Layer.Weapon_sword")
    time.sleep(0.8)
    click("TutorialUi.Layer.Confirm")
    client('waitFor(function() return phase() == "recruitOrPrompt" end, 8) task.wait(1.5) return "1"')
    client(WATCH)
    if MODE == "trace":
        put("source", get('local t = {} for _, d in game:GetDescendants() do local ok, n = pcall(function() return d.Name end) if ok and n == "landingView" and d:IsA("LocalScript") then table.insert(t, { d:GetFullName(), d.Enabled, string.find(d.Source, "held") ~= nil }) end end return game:GetService("HttpService"):JSONEncode(t)', "Edit"))
        client(TRACE)
        if os.environ.get("QA_CLASSIC"):  # playtest only: the proposed fix, Classic touch camera for the 6 held frames
            put("probe", client(PROBE))
    click("TutorialUi.Layer.CityButton")
    put(f"home {run}", client('waitFor(function() return _G.qa.home ~= nil end, 40) return J(_G.qa.home or {})'))


def daily():
    v = client('local t = os.clock() waitFor(function() return me:GetAttribute("DailyOpen") == true end, 14) return J({ open = me:GetAttribute("DailyOpen") or false })')
    if v.get("open"):
        click(client('return J({ pg.DailyUi:FindFirstChild("Close", true):GetFullName():match("PlayerGui%.(.*)$") })')[0])
        time.sleep(1)


def screens():
    time.sleep(1.5)
    snap("8a-tip", "回城")
    T["clear_tips"]()
    client(T["TOUR"])
    snap("8-city", "第一步")
    client("""local best, d for _, p in workspace.World:GetChildren() do if p.Name:match("^Plot%d+$") then for _, s in p:GetChildren() do if s.Name:match("^Stand%d") and s:IsA("BasePart") then local x = (s.Position - root().Position).Magnitude if not d or x < d then best, d = p, x end end end end end
local starter for _, m in best.Displays:GetChildren() do if m:GetAttribute("Bound") == true then starter = m end end
local base = best:FindFirstChild("Stand" .. (starter and starter:GetAttribute("Slot") or 1))
local at = base.CFrame:PointToWorldSpace(Vector3.new(0, 0, -7))
me.Character:PivotTo(CFrame.lookAt(Vector3.new(at.X, root().Position.Y, at.Z), Vector3.new(base.Position.X, root().Position.Y, base.Position.Z)))
task.wait(2.5) return J({ plot = best.Name })""")
    T["clear_tips"]()
    snap("8c-roster", "武將")
    roster = client('local b = pg:FindFirstChild("CityMenu") and pg.CityMenu:FindFirstChild("RosterButton", true) return J({ b and b:GetFullName():match("PlayerGui%.(.*)$") or "" })')[0]
    if roster:
        click(roster)
        time.sleep(1.5)
        client('me:SetAttribute("RosterOpen", false) return J({})')
    time.sleep(2)
    T["clear_tips"]()
    snap("8d-gate", "守城")


def sheet():
    font = ImageFont.truetype("C:/Windows/Fonts/msjh.ttc", 22)
    tiles = [(Image.open(p), c) for p, c in frames]
    tiles = [(i.resize((720, round(i.height * 720 / i.width)), Image.LANCZOS), c) for i, c in tiles]
    h = max(i.height for i, _ in tiles) + 34
    out = Image.new("RGB", (2 * 726, 2 * (h + 6)), (30, 30, 30))
    for k, (im, c) in enumerate(tiles):
        x, y = k % 2 * 726, k // 2 * (h + 6)
        ImageDraw.Draw(out).text((x + 8, y + 3), c, font=font, fill=(255, 224, 150))
        out.paste(im, (x, y + 34))
    path = SHOTS / "tutorial-phone11.png"
    n = 1
    while path.exists():
        n += 1
        path = SHOTS / f"tutorial-phone11-{n}.png"
    out.save(path)
    put("sheet", str(path))


studio = T["studio"]
studio.connect()
T["SID"] = os.environ["QA_STUDIO_ID"]
mine = [s for s in json.loads(T["tool"]("list_roblox_studios"))["studios"] if s["id"] == T["SID"]]
if not mine or mine[0]["mode"] != "Edit":
    sys.exit("Studio not in Edit: %s" % mine)
started = False
try:
    if MODE != "pc":
        put("device", T["device"]('sv:SetDeviceAsync("iphone_7") task.wait(1) sv:SetOrientationAsync(Enum.ScreenOrientation.LandscapeRight) task.wait(1) pcall(function() sv:SetScalingModeAsync(Enum.DeviceSimulatorScalingMode.ActualResolution) end) task.wait(1) return tostring(workspace.CurrentCamera.ViewportSize)'))
    T["tool"]("start_stop_play", is_start=True)
    started = True
    time.sleep(6)
    T["HWND"] = T["find_window"]()
    client('task.wait(1) return J(state())')
    tutorial_home(1)
    if MODE == "trace":
        put("trace step,camBefore,camAfterLanding,camAfterDefault,lord,type", client('return J(_G.qa.tr)'))
        daily()
        finger()
        turn_test()
    if MODE == "phone":
        daily()
        screens()
        sheet()
except Exception as exc:
    put("DRIVER ERROR", repr(exc)[:600])
finally:
    try:
        text = T["tool"]("get_console_output")
        (SHOTS / f"qa-phone11-{MODE}-console.txt").write_text(text, encoding="utf-8")
        put("console", [x for x in text.splitlines() if any(k in x.lower() for k in ("error", "stack begin", "attempt to", "infinite yield"))][-10:])
    finally:
        if started:
            T["tool"]("start_stop_play", is_start=False)
            time.sleep(3)
        if MODE != "pc":
            put("device restored", T["device"]('sv:StopSimulationAsync() task.wait(1) return tostring(sv:GetDeviceAsync())'))
        studio.close()
