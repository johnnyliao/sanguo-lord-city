"""Phone check of the guide arrow and the E-prompt pills. python -B -X utf8 tools/qa-phone7.py tut|pc|tower|sheet
(QA_STUDIO_ID; needs Pillow). Frames: scratch-shots/tut-{phone,pc}-*7.png, sheet tutorial-phone7.png, numbers qa-phone10-*.json.
The camera is never scripted, except to pose the close photo of a guard."""
import importlib.util, json, os, sys, time
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageGrab

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "scratch-shots"
sys.path.append(str(ROOT / "tools"))
WHAT = sys.argv[1]


def free_gb():
    import subprocess
    out = subprocess.run(["powershell", "-NoProfile", "-Command", "(Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory"],
                         capture_output=True, text=True, timeout=60).stdout.strip()
    return round(int(out) / 1048576, 1)


def keep(path):
    """Never over an old frame."""
    n, p = 1, path
    while p.exists():
        n += 1
        p = path.with_name(f"{path.stem}-{n}{path.suffix}")
    return p


def save_report(name, data):
    (SHOTS / f"qa-phone10-{name}.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")


def sheet():
    font = ImageFont.truetype("C:/Windows/Fonts/msjh.ttc", 22)
    data = json.loads((SHOTS / "qa-phone10-phone.json").read_text(encoding="utf-8"))
    want = ["8a-tip", "8-city", "8c-roster", "8d-gate"]
    tiles = []
    for tag, label in zip(want, ["回城", "第一步", "武將", "守城"]):
        for f, _ in data.get("shots", []):
            if Path(f).name.startswith(f"tut-phone-{tag}10"):
                im = Image.open(f)
                tiles.append((im.resize((720, round(im.height * 720 / im.width)), Image.LANCZOS), label))
                break
    h = max(i.height for i, _ in tiles) + 34
    out = Image.new("RGB", (3 * 726, (len(tiles) + 2) // 3 * (h + 6)), (30, 30, 30))
    for k, (im, caption) in enumerate(tiles):
        x, y = k % 3 * 726, k // 3 * (h + 6)
        ImageDraw.Draw(out).text((x + 8, y + 3), caption, font=font, fill=(255, 224, 150))
        out.paste(im, (x, y + 34))
    out.save(keep(SHOTS / "tutorial-phone10.png"))


# Every frame for 3.2 s: the shown guide arrow against the lord, every button, text and panel.
SAMPLE = r'''
local cam = workspace.CurrentCamera
local function rect(g) local p, q = g.AbsolutePosition, g.AbsoluteSize return { p.X, p.Y, p.X + q.X, p.Y + q.Y } end
local function inter(a, b) local w, h = math.min(a[3], b[3]) - math.max(a[1], b[1]), math.min(a[4], b[4]) - math.max(a[2], b[2]) return (w > 1 and h > 1) and math.floor(w * h) or 0 end
local function shown(g) local n = g while n and n:IsA("GuiObject") do if not n.Visible then return false end n = n.Parent end return n ~= nil and n:IsA("ScreenGui") and n.Enabled end
local function markers() local t = {} for _, d in pg:GetDescendants() do if d.Name == "GuideMarker" then table.insert(t, d) end end return t end
local function cands(ms)
	local t = {}
	for _, g in pg:GetDescendants() do
		if not g:IsA("GuiObject") or g:FindFirstAncestorOfClass("BillboardGui") then continue end
		local mine = false for _, m in ms do if g == m or g:IsDescendantOf(m) then mine = true end end
		if mine or not shown(g) then continue end
		local r = rect(g)
		local drawn = g:IsA("GuiButton") or g.BackgroundTransparency < 0.95 or (g:IsA("TextLabel") and g.Text ~= "" and g.TextTransparency < 0.95)
			or (g:IsA("ImageLabel") and g.Image ~= "" and g.ImageTransparency < 0.95)
		if not drawn or r[3] - r[1] < 3 or (r[3] - r[1] > cam.ViewportSize.X * 0.9 and r[4] - r[2] > cam.ViewportSize.Y * 0.9) then continue end
		if g.Name == "DynamicThumbstickUIModifier" then
			local u = g:FindFirstChildOfClass("UIGradient")
			_G.qaMod = { class = g.ClassName, bg = g.BackgroundTransparency, gradient = u and tostring(u.Transparency) or "none" }
		else table.insert(t, { g:GetFullName():match("PlayerGui%.(.*)"), r }) end
	end
	return t
end
local o = { frames = 0, pointerFrames = 0, labelFrames = 0, jumps = 0, over = {}, secs = 3.2 }
local ms = markers()
local list, listAt, last = cands(ms), os.clock(), nil
local lastFoe, lastT
local t0 = os.clock()
while os.clock() - t0 < 3.2 do
	game:GetService("RunService").Heartbeat:Wait()
	o.frames += 1
	if os.clock() - listAt > 0.5 then ms = markers() list, listAt = cands(ms), os.clock() end
	local m for _, x in ms do if x.Visible and shown(x) then m = x end end
	local ring = m and m:FindFirstChild("Ring")
	if ring and ring.Visible then
		o.ringFrames = (o.ringFrames or 0) + 1
		local r = rect(ring)
		local mg = m:FindFirstAncestorOfClass("ScreenGui")
		o.ringDO = mg.DisplayOrder
		local b = pg:FindFirstChild("CityMenu") and pg.CityMenu:FindFirstChild("RosterButton", true)
		if b then
			local q = rect(b) local e = 0 for i = 1, 4 do e = math.max(e, math.abs(r[i] - q[i])) end
			o.ringErr = math.max(o.ringErr or 0, e) o.buttonDO = b:FindFirstAncestorOfClass("ScreenGui").DisplayOrder
		end
		for _, t in list do
			local gname = t[1]:match("^[^%.]+")
			local g = pg:FindFirstChild(gname)
			if g and g ~= mg and g.DisplayOrder >= mg.DisplayOrder and not t[1]:match("RosterButton") and inter(r, t[2]) > 0 then
				o.ringCovered = o.ringCovered or {} o.ringCovered[t[1]] = g.DisplayOrder
			end
		end
	end
	if not m then last = nil continue end
	local mine = {}
	for _, n in { "Pointer", "Destination" } do local g = m:FindFirstChild(n) if g and g.Visible then mine[n] = rect(g) end end
	local p = mine.Pointer
	if not p then continue end
	o.pointerFrames += 1
	local label0 = m:FindFirstChild("Destination") and m.Destination:FindFirstChildOfClass("TextLabel")
	o.rot = math.floor(m.Pointer.Rotation)
	if label0 and label0.Text:find("轉身找") then o.behindRot = o.behindRot or {} o.behindRot[tostring(math.floor(m.Pointer.Rotation + 0.5))] = true end
	if mine.Destination then o.labelFrames += 1 o.label = m.Destination:FindFirstChildOfClass("TextLabel").Text end
	local c = Vector2.new((p[1] + p[3]) / 2, (p[2] + p[4]) / 2)
	local foe
	for _, e in game:GetService("CollectionService"):GetTagged("FieldEnemy") do if e:GetAttribute("TutorialOwner") == me.UserId then local h, hm = e:FindFirstChild("Head"), e:FindFirstChildOfClass("Humanoid") if h and hm and hm.Health > 0 then local v = cam:WorldToScreenPoint(h.Position) foe = { math.floor(v.X), math.floor(v.Y) } end end end
	local now = os.clock()
	if last and (c - last).Magnitude > 40 then o.jumps += 1 o.jumpList = o.jumpList or {}
		if #o.jumpList < 4 then table.insert(o.jumpList, { from = { math.floor(last.X), math.floor(last.Y) }, to = { math.floor(c.X), math.floor(c.Y) }, dt = math.floor((now - (lastT or now)) * 1000), foeBefore = lastFoe, foeAfter = foe }) end end
	lastFoe, lastT = foe, now
	last = c
	o.pointer = { math.floor(p[1]), math.floor(p[2]), math.floor(p[3]), math.floor(p[4]) }
	o.gui = m.Parent.Name
	local targets = table.clone(list)
	local head = me.Character:FindFirstChild("Head")
	if head then
		local top = cam:WorldToScreenPoint(head.Position + Vector3.new(0, 2.4, 0))
		local low = cam:WorldToScreenPoint(head.Position - Vector3.new(0, 0.8, 0))
		local feet = cam:WorldToScreenPoint(root().Position - Vector3.new(0, 3, 0))
		local mid = cam:WorldToScreenPoint(head.Position)
		local half = low.Y - top.Y
		if mid.Z > 0 and half > 0 then table.insert(targets, { "LORD", { mid.X - half, top.Y, mid.X + half, feet.Y } }) end
	end
	for n, a in mine do
		for _, t in targets do
			local px = inter(a, t[2])
			if px > 0 and t[1]:match("^WorldEvents") then o.pill = { math.floor(t[2][1]), math.floor(t[2][2]), math.floor(t[2][3]), math.floor(t[2][4]) } o.mineRect = { n, math.floor(a[1]), math.floor(a[2]), math.floor(a[3]), math.floor(a[4]) } end
			if px > 0 then local k = n .. " x " .. t[1] local v = o.over[k] or { 0, 0 } o.over[k] = { math.max(v[1], px), v[2] + 1 } end
		end
	end
end
o.fps = math.floor(o.frames / 3.2) o.mod = _G.qaMod
o.jumpsPerSec = math.floor(o.jumps / 3.2 * 100) / 100
o.screen = { math.floor(cam.ViewportSize.X), math.floor(cam.ViewportSize.Y) }
o.lookY = math.floor(cam.CFrame.LookVector.Y * 100) / 100
o.camDist = math.floor((cam.CFrame.Position - root().Position).Magnitude)
if o.pointerFrames < o.frames * 0.9 then
	local why = {}
	for _, m in markers() do
		local g = m:FindFirstAncestorOfClass("ScreenGui")
		table.insert(why, { gui = g.Name, enabled = g.Enabled, layerVisible = m.Visible, size = { m.AbsoluteSize.X, m.AbsoluteSize.Y },
			pointer = { m.Pointer.AbsolutePosition.X, m.Pointer.AbsolutePosition.Y } })
	end
	o.why = why
	local d = {} for _, a in { "DailyOpen", "RosterOpen", "FieldInputLocked", "InventoryOpen", "StarterPackOpen", "ArmoryOpen" } do if me:GetAttribute(a) then table.insert(d, a) end end
	o.open = d
end
return J(o)
'''

CAMERA = r'''local c = workspace.CurrentCamera return J({ type = c.CameraType.Name, lookY = math.floor(c.CFrame.LookVector.Y * 100) / 100,
dist = math.floor((c.CFrame.Position - root().Position).Magnitude) })'''

# Armed before the city button: waits for the jump home, then reads the camera 1, 3 and 5 s later.
HOMEWATCH = r'''
local function read() local c = workspace.CurrentCamera return { math.floor(c.CFrame.LookVector.Y * 100) / 100, math.floor((c.CFrame.Position - root().Position).Magnitude), c.CameraType.Name } end
_G.qa.home = nil
@ADV@
local from = root().Position
local out = { before = read() }
task.spawn(function()
	local t = os.clock()
	while os.clock() - t < 30 and (root().Position - from).Magnitude < 100 do task.wait() end
	out.moved = math.floor((root().Position - from).Magnitude)
	do
		local cam, t1, pc, pl = workspace.CurrentCamera, os.clock(), nil, nil
		out.trace = {}
		local function yw(v) return math.floor(math.deg(math.atan2(-v.X, -v.Z))) end
		local n = 0
		while os.clock() - t1 < 0.9 do
			local c, l = yw(cam.CFrame.LookVector), yw(root().CFrame.LookVector)
			if n < 3 or ((math.abs(c - (pc or c)) > 4 or math.abs(l - (pl or l)) > 4) and #out.trace < 24) then table.insert(out.trace, { math.floor((os.clock() - t1) * 1000), c, l, cam.CameraType.Name, math.floor((root().Position - from).Magnitude) }) end
			pc, pl, n = c, l, n + 1
			game:GetService("RunService").RenderStepped:Wait()
		end
	end
	local s = os.clock()
	for _, at in { 1, 3, 5 } do task.wait(at - (os.clock() - s)) out["t" .. at] = read() out["adv" .. at] = _G.qaAdv() end
	_G.qa.home = out
end)
return "1"
'''

CLICKABLE = r'''for _, d in pg:GetDescendants() do if d:IsA("TextButton") and d.Text == "%s" and d.Visible and d:FindFirstAncestorOfClass("ScreenGui").Enabled then return J({ d:GetFullName():match("PlayerGui%%.(.*)$") }) end end return J({})'''


# Pitch added before and after the default camera script each frame; what is added after it stays in the next frame.
PITCH = r'''
local run = game:GetService("RunService")
local function pitch() return math.deg(math.asin(math.clamp(workspace.CurrentCamera.CFrame.LookVector.Y, -1, 1))) end
_G.qa.pitch = { afterCameraScript = 0, cameraScript = 0, start = pitch() }
local pre, post
run:BindToRenderStep("QaPitchPre", Enum.RenderPriority.Camera.Value - 3, function() pre = pitch() end)
run:BindToRenderStep("QaPitchMid", Enum.RenderPriority.Camera.Value, function() _G.qa.mid = pitch() end)
run:BindToRenderStep("QaPitchPost", Enum.RenderPriority.Camera.Value + 10, function()
	local now = pitch()
	_G.qa.pitch.afterCameraScript += now - (_G.qa.mid or now)
	_G.qa.pitch.cameraScript += (_G.qa.mid or now) - (pre or now)
	_G.qa.pitch.now = now
end)
return "1"
'''


ADV = r'''
_G.qaAdv = function()
	local a for _, m in workspace:GetChildren() do if m.Name:sub(1, 8) == "Advisor_" then a = m end end
	local cam = workspace.CurrentCamera
	local look, lk = cam.CFrame.LookVector, root().CFrame.LookVector
	local o = { yawToLord = math.floor(math.deg(math.acos(math.clamp(Vector3.new(look.X, 0, look.Z).Unit:Dot(Vector3.new(lk.X, 0, lk.Z).Unit), -1, 1)))), advisor = a and a.Name or "none" }
	if not a then return o end
	local cf, size = a:GetBoundingBox()
	local x0, y0, x1, y1, near = 1e9, 1e9, -1e9, -1e9, 1e9
	for i = -1, 1, 2 do for j = -1, 1, 2 do for k = -1, 1, 2 do
		local v = cam:WorldToViewportPoint(cf:PointToWorldSpace(Vector3.new(i * size.X, j * size.Y, k * size.Z) / 2))
		if v.Z > 0 then x0, y0, x1, y1 = math.min(x0, v.X), math.min(y0, v.Y), math.max(x1, v.X), math.max(y1, v.Y) near = math.min(near, v.Z) end
	end end end
	local rp = RaycastParams.new() rp.FilterType = Enum.RaycastFilterType.Include rp.FilterDescendantsInstances = { a }
	for tag, p in { head = me.Character.Head.Position, chest = root().Position + Vector3.new(0, 0.5, 0) } do
		local v = cam:WorldToViewportPoint(p)
		o[tag] = { ray = workspace:Raycast(cam.CFrame.Position, p - cam.CFrame.Position, rp) ~= nil, box = v.X > x0 and v.X < x1 and v.Y > y0 and v.Y < y1 and near < v.Z }
	end
	return o
end
'''

ROTATE = r'''
local cam = workspace.CurrentCamera
local f = cam.Focus.Position
cam.CFrame = CFrame.new(f) * CFrame.Angles(0, math.rad(%d), 0) * CFrame.new(-f) * cam.CFrame
task.wait(1.2)
return "1"
'''

# every visible thing over screenshot points near (5,55)
AT = r'''
local cam = workspace.CurrentCamera
local head = root().Position
local a, b = cam:WorldToViewportPoint(head), cam:WorldToScreenPoint(head)
local inset = Vector2.new(a.X - b.X, a.Y - b.Y)
local out = { inset = { inset.X, inset.Y }, vp = tostring(cam.ViewportSize), gui = {}, core = {}, board = {} }
local pts = { Vector2.new(2, 75), Vector2.new(5, 55), Vector2.new(5, 70), Vector2.new(5, 90) }
local function scan(rootGui, dest)
	for _, g in rootGui:GetDescendants() do
		if not g:IsA("GuiObject") then continue end
		local n, vis = g, true
		while n and n:IsA("GuiObject") do if not n.Visible then vis = false end n = n.Parent end
		if not vis or (n and n:IsA("LayerCollector") and not n.Enabled) or (n and n:IsA("BillboardGui")) then continue end
		local p, q = g.AbsolutePosition, g.AbsoluteSize
		local hit = false
		for _, pt in pts do for _, off in { inset, Vector2.zero } do local s = p + off if pt.X >= s.X and pt.X <= s.X + q.X and pt.Y >= s.Y and pt.Y <= s.Y + q.Y then hit = true end end end
		local img = g:IsA("ImageLabel") or g:IsA("ImageButton")
		local txt = g:IsA("TextLabel") or g:IsA("TextButton")
		local drawn = (img and g.Image ~= "" and g.ImageTransparency < 0.98) or (txt and g.Text ~= "" and g.TextTransparency < 0.98) or g.BackgroundTransparency < 0.98 or g:IsA("ViewportFrame")
		if hit and drawn and #dest < 25 then table.insert(dest, { g:GetFullName(), img and g.Image or "", txt and g.Text or "", math.floor(p.X), math.floor(p.Y), math.floor(q.X), math.floor(q.Y) }) end
	end
end
scan(pg, out.gui)
local ok, e = pcall(function() scan(game:GetService("CoreGui"), out.core) end)
out.coreOk = ok or tostring(e)
for _, g in workspace:GetDescendants() do if g:IsA("BillboardGui") then table.insert(out.board, g) end end
for _, g in pg:GetChildren() do if g:IsA("BillboardGui") then table.insert(out.board, g) end end
local hits = {}
for _, g in out.board do
	local ad = g.Adornee or g.Parent
	if not g.Enabled or not ad then continue end
	local pos = ad:IsA("BasePart") and ad.Position or ad:IsA("Attachment") and ad.WorldPosition or ad:IsA("Model") and ad:GetPivot().Position
	if not pos then continue end
	local v = cam:WorldToViewportPoint(pos + g.StudsOffsetWorldSpace)
	local s = g.AbsoluteSize
	if v.Z > 0 and math.abs(v.X - 5) < s.X / 2 + 8 and math.abs(v.Y - 70) < s.Y / 2 + 30 then table.insert(hits, { g:GetFullName(), math.floor(v.X), math.floor(v.Y), s.X, s.Y }) end
end
out.board = hits
local u = game:GetService("UserInputService")
out.mouse = { tostring(u:GetMouseLocation()), u.MouseIcon, u.MouseIconEnabled }
return J(out)
'''


def tutorial(mode):
    src = (ROOT / "tools/qa-tutorial.py").read_text(encoding="utf-8").split("\nmain()\n")[0]
    sys.argv = ["qa-tutorial.py", mode]
    T = {"__file__": str(ROOT / "tools/qa-tutorial.py"), "__name__": "qat"}
    exec(compile(src, "qa-tutorial.py", "exec"), T)
    log, client, get, click, lua, state = (T[k] for k in ("log", "client", "get", "click", "lua", "state"))
    report = T["report"]
    name = "phone" if mode == "phone" else "pc"
    if os.environ.get("QA_STOP_HOME"):
        name += "-home"

    def arrow(step):
        v = client(SAMPLE)
        log("arrow " + step, v)
        save_report(name, report)

    def shot(n, caption, measure=True):
        if measure:
            arrow(n)
        path = keep(SHOTS / f"tut-{mode}-{n}10.png")
        ImageGrab.grab(window=T["HWND"]).convert("RGB").crop(T["VP"]).save(path)
        report.setdefault("shots", []).append([str(path), caption])

    T["shot"] = shot

    def yellow(save=None):
        im = ImageGrab.grab(window=T["HWND"]).convert("RGB").crop(T["VP"])
        if save:
            im.crop((0, 30, 80, 130)).resize((320, 400)).save(keep(SHOTS / f"finger10-{save}.png"))
        n = [sum(1 for r, g, b in im.crop(box).getdata() if r > 200 and g > 150 and b < 110) for box in ((0, 35, 10, 120), (10, 35, 30, 120))]
        return n

    def finger():
        out = {"at": client(AT)}
        log("finger list", out["at"])
        def toggle(tag, on, off):
            client(on + ' task.wait(0.6) return "1"')
            out[tag] = yellow(tag if tag in ("noface", "nomouse") else None)
            client(off + ' task.wait(0.3) return "1"')
        out["base"] = yellow("base")
        face = 'local f = pg.FieldCombatHud.Status.Lord.Face '
        toggle("noface", face + "f.Visible = false", face + "f.Visible = true")
        T["tool"]("user_mouse_input", datamodel_type="Client", actions=[dict(action="moveTo", x=400, y=300)])
        time.sleep(0.6)
        out["mouseMoved"] = yellow("nomouse")
        toggle("mouseIconOff", 'game:GetService("UserInputService").MouseIconEnabled = false', 'game:GetService("UserInputService").MouseIconEnabled = true')
        toggle("coreOff", 'game:GetService("StarterGui"):SetCoreGuiEnabled(Enum.CoreGuiType.All, false)', 'game:GetService("StarterGui"):SetCoreGuiEnabled(Enum.CoreGuiType.All, true)')
        names = client('local t = {} for _, g in pg:GetChildren() do if g:IsA("ScreenGui") and g.Enabled then table.insert(t, g.Name) end end return J(t)')
        for n in names:
            find = 'local set = {} for _, g in pg:GetChildren() do if g.Name == "%s" and g:IsA("ScreenGui") then g.Enabled = %s end end'
            toggle("gui " + n, find % (n, "false"), find % (n, "true"))
        out["after"] = yellow()
        log("finger", {k: v for k, v in out.items() if k != "at"})
        save_report(name, report)

    def behind(tag):
        for deg in (180, 90):
            client(ROTATE % deg)
            v = client(SAMPLE)
            client(ROTATE % -deg)
            log(f"behind {tag} {deg}", v)
            if v.get("behindRot"):
                break
        save_report(name, report)

    def button(text):
        v = client(CLICKABLE % text)
        return v[0] if isinstance(v, list) and v else None

    def cursor_check():
        out = {}
        VP = T["VP"]
        k = None
        spots = {"A": (120, 200), "B": (400, 200)}
        for tag, (x, y) in spots.items():
            T["tool"]("user_mouse_input", datamodel_type="Client", actions=[dict(action="moveTo", x=x, y=y)])
            time.sleep(0.5)
            im = ImageGrab.grab(window=T["HWND"]).convert("RGB").crop(VP)
            k = im.width / float(get(T["PRE"] + "return J(workspace.CurrentCamera.ViewportSize.X)"))
            for at, (ax, ay) in spots.items():
                box = im.crop((int((ax - 70) * k), int((ay - 30) * k), int((ax + 50) * k), int((ay + 60) * k)))
                out[f"mouse@{tag} yellow@{at}"] = sum(1 for r, g, b in box.getdata() if r > 200 and g > 150 and b < 90)
            out[f"gui@{tag}"] = client("local o = {} for _, g in pg:GetGuiObjectsAtPosition(%d, %d) do table.insert(o, g:GetFullName()) end return J(o)" % (x, y))
            out[f"icon@{tag}"] = client('local u = game:GetService("UserInputService") return J({ u.MouseIcon, u.MouseIconEnabled, tostring(u:GetMouseLocation()) })')
        log("cursor check", out)

    def camera(tag):
        log("camera " + tag, client(CAMERA))

    def run():
        log("after join", client('task.wait(1) return J(state())'))
        lua('game.Players:GetPlayers()[1]:SetAttribute("DevResetTutorial", true) return 1', "Server")
        log("after reset", client('waitFor(function() return phase() == "faction" end) task.wait(1.5) return J(state())'))
        T["viewport"]()
        report["viewportPx"] = T["VP"]
        log("hook", get(T["HOOK"]))
        shot("0-faction", "勢力選擇", False)
        cursor_check()
        camera("faction")
        client(PITCH)
        T["arm_start"]("sword")
        click("TutorialUi.Layer.Faction_shu")
        for n, weapon in ((1, "sword"), (2, "spear"), (3, "fan")):
            if n == 2:
                T["start_result"]("spear")
            T["one_trial"](n, weapon, False)
            camera(f"trial{n}")
            log(f"pitch sources trial{n} [deg]", client("return J(_G.qa.pitch)"))
        client('waitFor(function() return phase() == "choose" end, 9) task.wait(1) return "1"')
        shot("4-choose", "選擇開局武器")
        click("TutorialUi.Layer.Weapon_sword")
        time.sleep(0.8)
        shot("6-picked", "選了劍（試揮）")
        click("TutorialUi.Layer.Confirm")
        client('waitFor(function() return phase() == "recruitOrPrompt" end, 8) task.wait(1.5) return "1"')
        shot("7-recruit", "招募第一位武將")
        camera("before home")
        client(HOMEWATCH.replace("@ADV@", ADV))
        click("TutorialUi.Layer.CityButton")
        log("home camera", client('waitFor(function() return _G.qa.home ~= nil end, 40) return J(_G.qa.home or {})'))
        if os.environ.get("QA_STOP_HOME"):
            return
        log("daily wait", client('local t = os.clock() waitFor(function() return me:GetAttribute("DailyOpen") == true end, 14) return J({ open = me:GetAttribute("DailyOpen") or false, secs = os.clock() - t })'))
        if state().get("daily"):
            shot("8b-daily", "每日簽到", False)
            click(client('return J({ pg.DailyUi:FindFirstChild("Close", true):GetFullName():match("PlayerGui%.(.*)$") })')[0])
            time.sleep(1)
        time.sleep(1.5)
        camera("city")
        shot("8a-tip", "回城後（提示框）")
        T["clear_tips"]()
        log("8 tour", client(T["TOUR"]))
        shot("8-city", "第一步：跟著金箭頭")
        if mode == "phone":
            finger()
        behind("city")
        log("tour stand", client("""local best, d for _, p in workspace.World:GetChildren() do if p.Name:match("^Plot%d+$") then for _, s in p:GetChildren() do if s.Name:match("^Stand%d") and s:IsA("BasePart") then local x = (s.Position - root().Position).Magnitude if not d or x < d then best, d = p, x end end end end end
local starter for _, m in best.Displays:GetChildren() do if m:GetAttribute("Bound") == true then starter = m end end
local base = best:FindFirstChild("Stand" .. (starter and starter:GetAttribute("Slot") or 1))
local at = base.CFrame:PointToWorldSpace(Vector3.new(0, 0, -7))
me.Character:PivotTo(CFrame.lookAt(Vector3.new(at.X, root().Position.Y, at.Z), Vector3.new(base.Position.X, root().Position.Y, base.Position.Z)))
task.wait(2.5) return J({ plot = best.Name })"""))
        T["clear_tips"]()
        shot("8c-roster", "武將：箭頭指按鈕")
        roster = client('local b = pg:FindFirstChild("CityMenu") and pg.CityMenu:FindFirstChild("RosterButton", true) return J({ b and b:GetFullName():match("PlayerGui%.(.*)$") or "" })')[0]
        if roster:
            click(roster)
            time.sleep(1.5)
            opened = client('return J({ me:GetAttribute("RosterOpen") or false })')[0]
            close = client("""for _, d in pg.CityUi.RosterArea:GetDescendants() do if d:IsA("GuiButton") then local x = d:IsA("TextButton") and d.Text == "×"
for _, c in d:GetDescendants() do if c:IsA("TextLabel") and c.Text == "×" then x = true end end
if x then d.Name = "QaClose" return J({ d:GetFullName():match("PlayerGui%.(.*)$") }) end end end return J({ "" })""")[0]
            if close:
                click(close)
                time.sleep(1)
            left = client('local v = me:GetAttribute("RosterOpen") or false me:SetAttribute("RosterOpen", false) return J({ v })')[0]
            log("roster by button", dict(button=roster, opened=opened, close=close, stillOpenForcedShut=left))
        time.sleep(2)
        T["clear_tips"]()
        shot("8d-gate", "守城：箭頭指城門")
        behind("gate")
        go = button("直接出發")
        if go:
            click(go)
            time.sleep(1.5)
            T["clear_tips"]()
            shot("8e-market", "下一步：市集傳送陣")
        camera("end")
        if mode == "pc":
            log("pc prompt", client('''local best, d for _, p in workspace:GetDescendants() do if p:IsA("ProximityPrompt") and p.Enabled then local at = p.Parent:IsA("Attachment") and p.Parent.WorldPosition or p.Parent:IsA("BasePart") and p.Parent.Position if at then local x = (at - root().Position).Magnitude if not d or x < d then best, d = { p, at }, x end end end end
if not best then return J("none") end
local at = best[2] me.Character:PivotTo(CFrame.lookAt(Vector3.new(at.X + 4, root().Position.Y, at.Z), Vector3.new(at.X, root().Position.Y, at.Z))) task.wait(2)
local pills = {} local ui = pg:FindFirstChild("PromptUi") for _, g in ui and ui:GetChildren() or {} do if g:IsA("GuiObject") and g.Visible then local t = {} for _, l in g:GetDescendants() do if l:IsA("TextLabel") and l.Visible and l.Text ~= "" then table.insert(t, l.Text) end end table.insert(pills, { table.concat(t, " "), math.floor(g.AbsolutePosition.X), math.floor(g.AbsolutePosition.Y) }) end end
return J({ prompt = best[1].ActionText, dist = d, pills = pills })'''))
            shot("e-prompt", "電腦版 E 提示", False)

    studio = T["studio"]
    studio.connect()
    T["SID"] = os.environ["QA_STUDIO_ID"]
    mine = [s for s in json.loads(T["tool"]("list_roblox_studios"))["studios"] if s["id"] == T["SID"]]
    if not mine or mine[0]["mode"] != "Edit":
        sys.exit("Studio not in Edit: %s" % mine)
    if free_gb() < 4:
        sys.exit("memory under 4 GB")
    started = False
    try:
        if mode == "phone":
            report["device"] = T["device"]('sv:SetDeviceAsync("iphone_7") task.wait(1) sv:SetOrientationAsync(Enum.ScreenOrientation.LandscapeRight) task.wait(1) pcall(function() sv:SetScalingModeAsync(Enum.DeviceSimulatorScalingMode.ActualResolution) end) task.wait(1) return tostring(workspace.CurrentCamera.ViewportSize)')
        T["tool"]("start_stop_play", is_start=True)
        started = True
        time.sleep(6)
        T["HWND"] = T["find_window"]()
        run()
    except Exception as exc:
        log("DRIVER ERROR", repr(exc)[:600])
    finally:
        try:
            text = T["tool"]("get_console_output")
            (SHOTS / f"qa-phone10-{name}-console.txt").write_text(text, encoding="utf-8")
            bad = [x for x in text.splitlines() if any(k in x.lower() for k in ("error", "stack begin", "attempt to", "infinite yield"))]
            report["console"] = bad[-20:]
            print("CONSOLE", len(bad), "\n".join(bad[-8:]), flush=True)
        finally:
            save_report(name + ("-home" if os.environ.get("QA_STOP_HOME") else ""), report)
            if started:
                T["tool"]("start_stop_play", is_start=False)
                time.sleep(3)
            if mode == "phone":
                print("device restored", T["device"]('sv:StopSimulationAsync() task.wait(1) return tostring(sv:GetDeviceAsync())'))
            studio.close()


# ---------------------------------------------------------------- tower, pills, bar (iphone_14)

# Pills with shell and tap rectangles against the three touch buttons, in pixels of overlap.
PILLS = r'''
local function shown(g) while g and g:IsA("GuiObject") do if not g.Visible then return false end g=g.Parent end return g==nil or not g:IsA("LayerCollector") or g.Enabled end
local function rect(g) local p,s=g.AbsolutePosition,g.AbsoluteSize return {math.floor(p.X),math.floor(p.Y),math.floor(p.X+s.X),math.floor(p.Y+s.Y)} end
local function inter(a,b) return math.max(0,math.min(a[3],b[3])-math.max(a[1],b[1]))*math.max(0,math.min(a[4],b[4])-math.max(a[2],b[2])) end
local out={vp=tostring(workspace.CurrentCamera.ViewportSize),buttons={},pills={}}
for _,d in ipairs(P.PlayerGui:GetDescendants()) do
	if (d.Name=="AttackButton" or d.Name=="JumpButton" or d.Name=="UltimateButton") and d:IsA("GuiObject") and shown(d) then out.buttons[d.Name]=rect(d) end
end
for _,g in ipairs(P.PlayerGui.PromptUi:GetChildren()) do
	if g.Visible then
		local s,t=g.Shell,g.Tap
		local texts={} for _,l in ipairs(s.Row:GetDescendants()) do if l:IsA("TextLabel") and l.Visible and l.Text~="" then table.insert(texts,l.Text) end end
		local r,tr=rect(s),rect(t)
		local over={} for n,b in pairs(out.buttons) do over[n]={shell=inter(r,b),tap=inter(tr,b)} end
		local tc=t.AbsolutePosition+t.AbsoluteSize/2
		table.insert(out.pills,{text=table.concat(texts," "),shell=r,tapRect=tr,at={math.floor(tc.X),math.floor(tc.Y)},over=over})
	end
end
return out
'''


def tower():
    def load(n):
        spec = importlib.util.spec_from_file_location(n.replace("-", "_"), ROOT / "tools" / f"{n}.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod

    qt, qp = load("qa-tower"), load("qa-prompts")
    old = SHOTS / "qa-phone10-tower.json"
    report = json.loads(old.read_text(encoding="utf-8")) if "bar" in sys.argv and old.exists() else {}
    run = qt.Run(os.environ["QA_STUDIO_ID"])

    def lua(code, side="Client", **subs):
        for k, v in subs.items():
            code = code.replace(k, str(v))
        return run.lua(side, code, kit=side == "Client")

    def put(k, v):
        report[k] = v
        print(f"[{k}] {json.dumps(v, ensure_ascii=False, separators=(',', ':'))}", flush=True)
        save_report("tower", report)

    def shot(n, caption, sheet_cell=False):
        path = keep(SHOTS / f"tut-phone-{n}8.png")
        ImageGrab.grab(window=qp.HWND).convert("RGB").crop(qp.VP).save(path)
        if sheet_cell:
            report.setdefault("shots", []).append([str(path), caption])

    def touch(at, ms):
        x, y = at[0] + 47, at[1]  # Studio's simulated pointer is 47 px left of the safe-area GUI
        run.tool("user_mouse_input", datamodel_type="Client", actions=[
            dict(action="mouseButtonDown", mouse_button="left", x=x, y=y), dict(action="wait", wait_time_ms=ms),
            dict(action="mouseButtonUp", mouse_button="left"), dict(action="moveTo", x=3, y=3)])

    STATE = 'task.wait(1.5) local tw=towerOf() local g=gold() return {state=stateOf(tw),hp=hpOf(tw),gold=g,carried=#carried()}'

    def phase_build():
        lua('closeUi() freeCam() hrp().CFrame=nearTower(3) task.wait(2) return {}')
        ui = lua(PILLS)
        shot("build-pill", "手機 iphone_14：塔前建造膠囊", True)
        before = lua(STATE)
        row = dict(ui=ui, before=before)
        if ui["pills"]:
            touch(ui["pills"][0]["at"], 80)
            row["shortTap"] = lua(STATE)
            if row["shortTap"]["gold"] == before["gold"]:
                touch(ui["pills"][0]["at"], 1500)
                row["hold"] = lua(STATE)
        put("build", row)
        shot("built", "建成後")

    def phase_bar():
        put("damaged", run.lua("Server", '''local p=game:GetService("Players"):GetPlayers()[1]
for _,m in ipairs(workspace.World:GetDescendants()) do if m.Name=="ArrowTower" then local w=m:FindFirstAncestorOfClass("Model") or m.Parent
if m.Parent:GetAttribute("OwnerUserId")==p.UserId then m:SetAttribute("TowerHp",200) return {hp=200} end end end return {hp="none"}'''))
        for d in (8, 15, 25):
            v = lua(r'''
closeUi() freeCam()
local base=towerOf().Base
-- the lord is moved in front of the camera's own heading, so the camera is never written
local c=workspace.CurrentCamera
-- touch cameras follow the lord's heading on their own: one placement, then a long wait
local f=-flatten(c.CFrame.LookVector).Unit
local p=base.Position+f*@D@
local at=Vector3.new(p.X,myPlot().Floor.Position.Y+3.3,p.Z)
hrp().CFrame=CFrame.lookAt(at,Vector3.new(base.Position.X,at.Y,base.Position.Z))
task.wait(14)
local out={lookY=math.floor(c.CFrame.LookVector.Y*100)/100,camDist=math.floor((c.CFrame.Position-hrp().Position).Magnitude),vp=tostring(c.ViewportSize)}
out.facing=math.floor(flatten(c.CFrame.LookVector).Unit:Dot(flatten(base.Position-c.CFrame.Position).Unit)*100)/100
out.dist=math.floor((hrp().Position-base.Position).Magnitude)
local bp=c:WorldToScreenPoint(base.Position) out.base={math.floor(bp.X),math.floor(bp.Y),bp.Z>0}
local function read(x) local v=c:WorldToScreenPoint(x.Adornee.Position+x.StudsOffsetWorldSpace) return {x=math.floor(v.X),y=math.floor(v.Y),front=v.Z>0,h=math.floor(x.AbsoluteSize.Y),w=math.floor(x.AbsoluteSize.X),enabled=x.Enabled,max=x.MaxDistance} end
for _,g in ipairs(P.PlayerGui:GetChildren()) do if g.Name=="TowerHealth" and g.Adornee then out.bar=read(g) end end
return out''', **{"@D@": d})
            put(f"bar{d}", v)
            shot(f"bar{d}", f"塔血條 {d} studs")

    def phase_pad():
        pad = lua('''closeUi() freeCam()
local best,d for _,p in ipairs(workspace:GetDescendants()) do if p:IsA("ProximityPrompt") and p.Name=="TeleportPrompt" and p.Parent:IsA("BasePart") then local x=(p.Parent.Position-hrp().Position).Magnitude if not d or x<d then best,d=p,x end end end
if not best then return {none=true} end
local at=best.Parent.Position
hrp().CFrame=CFrame.lookAt(Vector3.new(at.X+4,at.Y+3,at.Z),Vector3.new(at.X,at.Y+3,at.Z))
task.wait(2.5) return {d=d}''')
        ui = lua(PILLS)
        shot("pad-pill", "傳送陣膠囊")
        row = dict(pad=pad, ui=ui)
        if ui["pills"]:
            touch(ui["pills"][0]["at"], 80)
            row["menu"] = lua('task.wait(1.5) return {open=P.PlayerGui:FindFirstChild("TeleportUi")~=nil and P.PlayerGui.TeleportUi:FindFirstChild("TeleportPanel")~=nil}')
            lua('local u=P.PlayerGui:FindFirstChild("TeleportUi") local p=u and u:FindFirstChild("TeleportPanel") if p then p:Destroy() end return {}')
        put("teleport", row)

    def phase_abduct():
        lua('local t=tick() repeat task.wait(0.5) until myPlot() and towerOf() or tick()-t>10 return {}')
        pick = lua(qt.SHOOT_A)
        run.lua("Server", qt.BUFF)
        time.sleep(1.5)
        ui = lua(PILLS)
        row = dict(pick=pick, challenge=ui["pills"])
        if ui["pills"]:
            touch(ui["pills"][0]["at"], 1800)
        row["guards"] = lua('''local t=tick() repeat task.wait(0.1) until #garr()>0 or tick()-t>6
local o={}
for _,g in ipairs(garr()) do local h=g:FindFirstChildOfClass("Humanoid") local a={} for k,v in pairs(g:GetAttributes()) do a[k]=tostring(v) end table.insert(o,{name=g.Name,hp=h.Health,max=h.MaxHealth,attr=a}) end
return o''')
        # one hit on the lord, read from the health drop
        row["damage"] = lua('''local h=hum() local last=h.Health local drops={} local t=tick()
while tick()-t<8 and #drops<3 do task.wait() if h.Health<last-0.5 then table.insert(drops,math.floor((last-h.Health)*10)/10) end last=h.Health end
return {drops=drops}''')
        if row["guards"]:
            lua('''local g=garr()[1] local r=g:FindFirstChild("HumanoidRootPart")
hold(CFrame.lookAt(r.Position+r.CFrame.LookVector*7+r.CFrame.RightVector*2+Vector3.new(0,1.5,0),r.Position+Vector3.new(0,0.5,0))) task.wait(0.4) return {}''')
            path = keep(SHOTS / "guard-star8.png")
            ImageGrab.grab(window=qp.HWND).convert("RGB").crop(qp.VP).save(path)
            lua('freeCam() return {}')
        run.lua("Server", qt.BUFF)
        row["siege"] = lua(qt.SIEGE)
        if row["siege"].get("down", "none") != "none":
            for x, z in ((3, 0), (0, 3), (-3, 0)):
                aim = lua(qt.AIM, **{"@X@": x, "@Z@": z})
                ui = lua(PILLS)
                row["abduct"] = dict(aim=aim, pills=ui["pills"])
                if not ui["pills"]:
                    continue
                shot("abduct-pill", "綁走膠囊")
                touch(ui["pills"][0]["at"], int(aim.get("hold", 2) * 1000) + 600)
                row["abduct"]["carried"] = lua(qt.SHOOT_C)["carried"]
                if row["abduct"]["carried"]:
                    break
        put("abduct", row)

    run.studio.connect()
    qp.studio, qp.SID = run.studio, run.sid
    qp.HWND = qp.window()
    if run.mode() != "Edit":
        sys.exit("needs Edit")
    if free_gb() < 4:
        sys.exit("memory under 4 GB")
    DEVICE = 'local s=game:GetService("StudioDeviceSimulatorService") s:SetDeviceAsync("iphone_14") task.wait(1) s:SetOrientationAsync(Enum.ScreenOrientation.LandscapeRight) task.wait(1) local ok,e=pcall(function() s:SetScalingModeAsync(Enum.DeviceSimulatorScalingMode.ActualResolution) end) task.wait(1) return {d=tostring(s:GetDeviceAsync()),scale=ok or tostring(e),vp=tostring(workspace.CurrentCamera.ViewportSize)}'
    put("device", run.lua("Edit", DEVICE))
    started = False
    try:
        run.tool("start_stop_play", is_start=True)
        started = True
        qt.wait_until(lambda: run.mode() == "Play", 60, "Play")
        qt.wait_until(lambda: run.lua("Server", qt.OWNED)["ready"], 60, "city")
        run.lua("Server", qt.SERVER_DEBUG_ON)
        put("setup", [run.lua("Server", qt.HOME), lua(qt.SETUP)])
        put("daily", lua('local t=tick() repeat task.wait(0.5) until P:GetAttribute("DailyOpen") or tick()-t>13 local o=P:GetAttribute("DailyOpen")==true closeUi() return {open=o,secs=tick()-t}'))
        lua('return {gm=tostring(gm:InvokeServer("add",40000))}')
        put("card", qp.clear_card() or {})
        qp.viewport()
        report["viewportPx"] = qp.VP
        for phase in ((phase_build, phase_bar) if "bar" in sys.argv else (phase_build, phase_bar, phase_abduct, phase_pad)):
            try:
                phase()
            except Exception as exc:
                put(phase.__name__ + " error", str(exc)[:500])
    except Exception as exc:
        put("DRIVER ERROR", str(exc)[:500])
    finally:
        try:
            if started:
                text = run.tool("get_console_output")
                (SHOTS / "qa-phone10-tower-console.txt").write_text(text, encoding="utf-8")
                put("console", [x for x in text.splitlines() if any(k in x.lower() for k in ("error", "stack begin", "attempt to"))][-10:])
                run.lua("Server", qt.SERVER_DEBUG_OFF)
                run.tool("start_stop_play", is_start=False)
                time.sleep(3)
        finally:
            put("device restored", run.lua("Edit", 'local s=game:GetService("StudioDeviceSimulatorService") s:StopSimulationAsync() task.wait(1) return {d=tostring(s:GetDeviceAsync())}'))
            run.studio.close()


if WHAT == "tut":
    tutorial("phone")
elif WHAT == "pc":
    tutorial("pc")
elif WHAT == "tower":
    tower()
else:
    sheet()
