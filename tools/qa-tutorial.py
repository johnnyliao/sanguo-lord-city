"""End-to-end run of the new tutorial (faction -> 3 trials -> choose -> recruit -> city) with real input.

python -B -X utf8 tools/qa-tutorial.py pc|phone|sheet   (needs Pillow; lord-city.rbxl open in Edit, Rojo connected, not minimised)
Frames: scratch-shots/tut-{pc,phone}-*.png, sheets tutorial-{pc,phone}.png, numbers qa-tutorial-{pc,phone}.json.
No require of game modules; setup is limited to the DevResetTutorial attribute and moving the character/bandit."""
import ctypes, json, sys, time
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageGrab

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "scratch-shots"
sys.path.append(str(ROOT / "tools"))
from qa_studio import Studio

ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
MODE = sys.argv[1] if len(sys.argv) > 1 else "pc"
studio = Studio(timeout=90)
SID = HWND = VP = None
report = {}

PRE = r'''
local Http = game:GetService("HttpService")
local rs = game:GetService("ReplicatedStorage")
local CS = game:GetService("CollectionService")
local me = game.Players.LocalPlayer
local pg = me.PlayerGui
local function J(v) return Http:JSONEncode(v) end
local function root() return me.Character.HumanoidRootPart end
local function layer() local g = pg:FindFirstChild("TutorialUi") return g and g:FindFirstChild("Layer") end
local function bandit()
	for _, m in CS:GetTagged("FieldEnemy") do
		local h = m:FindFirstChildOfClass("Humanoid")
		if m:GetAttribute("TutorialOwner") == me.UserId and h and h.Health > 0 and m:FindFirstChild("HumanoidRootPart") then return m end
	end
end
local function phase()
	local l = layer()
	if not l then return "none" end
	if l:FindFirstChild("Faction_shu") then return "faction" end
	if l:FindFirstChild("Trial_Banner") then return "trial" end
	if l:FindFirstChild("Weapon_sword") then return "choose" end
	if l:FindFirstChild("CityButton") then return "recruitOrPrompt" end
	return "city"
end
local function state()
	local o = { phase = phase(), arm = me:GetAttribute("FieldArm"), held = me.Character and me.Character:GetAttribute("FieldWeapon"),
		tut = me:GetAttribute("InTutorial"), lock = me:GetAttribute("FieldInputLocked"), daily = me:GetAttribute("DailyOpen") }
	local b = layer() and layer():FindFirstChild("Trial_Banner")
	if b then
		o.progress, o.name, o.text, o.key = b.Trial_Progress.Text, b.Trial_WeaponName.Text, b.Trial_Instruction.Text, b.Trial_KeyHint.Text
		o.back = b.BackToChoose.Visible
	end
	local hud = pg:FindFirstChild("FieldCombatHud")
	local top = hud and hud:FindFirstChild("Target", true)
	if top then
		local n, v = top, true
		while n and n:IsA("GuiObject") do v = v and n.Visible n = n.Parent end
		o.bar = v and n ~= nil and n.Enabled
	end
	local m = bandit()
	if m then o.hp = math.floor(m.Humanoid.Health) o.dist = math.floor((m.HumanoidRootPart.Position - root().Position).Magnitude) end
	return o
end
local function waitFor(f, t)
	local s = os.clock()
	while os.clock() - s < (t or 8) do
		if f() then return true end
		task.wait(0.1)
	end
	return false
end
'''

# Layout: everything of the tutorial layer against the screen, other HUD objects and the enemy plate.
MEASURE = PRE + r'''
local l = layer()
local cam = workspace.CurrentCamera
local function rect(g) local p, s = g.AbsolutePosition, g.AbsoluteSize return { p.X, p.Y, p.X + s.X, p.Y + s.Y } end
local function hit(a, b) return math.min(a[3], b[3]) - math.max(a[1], b[1]) > 1 and math.min(a[4], b[4]) - math.max(a[2], b[2]) > 1 end
local function shown(g)
	local n = g
	while n and n:IsA("GuiObject") do if not n.Visible then return false end n = n.Parent end
	return n and n:IsA("ScreenGui") and n.Enabled
end
local function ints(r) return math.floor(r[1]) .. "," .. math.floor(r[2]) .. "-" .. math.floor(r[3]) .. "," .. math.floor(r[4]) end
local screen = rect(l)
local o = { vp = tostring(cam.ViewportSize), screen = ints(screen), off = {}, nofit = {}, overlap = {}, boxes = {}, smallText = {} }
local mine = {}
for _, g in l:GetDescendants() do
	if g:IsA("GuiObject") and shown(g) then
		local r = rect(g)
		local path = g:GetFullName():match("Layer%.(.*)$")
		if (g:IsA("TextLabel") or g:IsA("TextButton")) and g.Text ~= "" then
			if not g.TextFits then table.insert(o.nofit, path .. " " .. g.Text) end
			if g.TextScaled and g.TextBounds.Y < 11 then table.insert(o.smallText, g.Text .. "=" .. math.floor(g.TextBounds.Y)) end
		end
		if r[1] < screen[1] - 1 or r[2] < screen[2] - 1 or r[3] > screen[3] + 1 or r[4] > screen[4] + 1 then table.insert(o.off, path .. " " .. ints(r)) end
		if g.Name == "Trial_Banner" or g.Name == "BackToChoose" or g.Name == "Confirm" or g.Name == "Summary" or g.Name == "CityButton" or g.Name:match("^Weapon_") or g.Name:match("^Retry_") or g.Name:match("^Faction_") then
			o.boxes[g.Name] = ints(r)
			mine[g.Name] = r
		end
	end
end
for _, g in pg:GetDescendants() do
	if g:IsA("GuiObject") and g:FindFirstAncestorOfClass("ScreenGui") and g:FindFirstAncestorOfClass("ScreenGui").Name ~= "TutorialUi"
		and not g:FindFirstAncestorOfClass("BillboardGui") and shown(g) then
		local drawn = g.BackgroundTransparency < 0.95 or ((g:IsA("TextLabel") or g:IsA("TextButton")) and g.Text ~= "" and g.TextTransparency < 0.95)
			or ((g:IsA("ImageLabel") or g:IsA("ImageButton")) and g.Image ~= "" and g.ImageTransparency < 0.95)
		local r = rect(g)
		if drawn and r[3] - r[1] > 2 then
			local tag = g:FindFirstAncestorOfClass("ScreenGui").Name .. "/" .. g.Name
			if g.Name:match("Button") then o.boxes[tag] = ints(r) end
			for name, m in mine do if hit(m, r) then table.insert(o.overlap, name .. " x " .. tag .. " " .. ints(r)) end end
		end
	end
end
-- enemy plate projected on screen (same coordinate space as AbsolutePosition)
local m = bandit()
if m then
	for _, p in CS:GetTagged("FieldEnemyPlate") do
		local ad = p.Adornee or p.Parent
		if ad and (ad == m or ad:IsDescendantOf(m)) then
			local pos = ad:IsA("Model") and ad:GetPivot().Position or ad.Position
			local at, on = cam:WorldToScreenPoint(pos + p.StudsOffsetWorldSpace + cam.CFrame.UpVector * p.StudsOffset.Y)
			local w, h = p.Size.X.Offset + p.Size.X.Scale * 20, p.Size.Y.Offset + p.Size.Y.Scale * 20
			local r = { at.X - w / 2, at.Y - h / 2, at.X + w / 2, at.Y + h / 2 }
			o.plate = ints(r) .. (on and "" or " offscreen") .. " size=" .. tostring(p.Size)
			for name, mm in mine do if hit(mm, r) then table.insert(o.overlap, name .. " x enemyPlate") end end
		end
	end
end
-- weapon previews: model bounds projected into each viewport (1 = pane edge)
o.clip = {}
for _, v in l:GetDescendants() do
	if v:IsA("ViewportFrame") and v.CurrentCamera then
		local c, model = v.CurrentCamera, v:FindFirstChildOfClass("Model")
		local t = math.tan(math.rad(c.FieldOfView) / 2)
		local aspect = v.AbsoluteSize.X / v.AbsoluteSize.Y
		local mx, my = 0, 0
		for _, part in model:GetDescendants() do
			if part:IsA("BasePart") and part.Transparency < 0.9 then
				for i = 0, 7 do
					local s = part.Size / 2
					local corner = part.CFrame * Vector3.new(i % 2 == 0 and s.X or -s.X, (i // 2) % 2 == 0 and s.Y or -s.Y, i < 4 and s.Z or -s.Z)
					local q = c.CFrame:PointToObjectSpace(corner)
					if q.Z < 0 then
						mx = math.max(mx, math.abs(q.X) / (-q.Z * t * aspect))
						my = math.max(my, math.abs(q.Y) / (-q.Z * t))
					end
				end
			end
		end
		local card = v.Parent.Parent.Name
		table.insert(o.clip, string.format("%s.%s x=%.2f y=%.2f %dx%d", card, v.Parent.Name, mx, my, v.AbsoluteSize.X, v.AbsoluteSize.Y))
	end
end
local gs = game:GetService("GuiService")
o.topbar = tostring(gs.TopbarInset)
o.strokes, o.corner = {}, {}
for name, r in mine do local g = l:FindFirstChild(name, true) local st = g and g:FindFirstChildOfClass("UIStroke") o.strokes[name] = st and st.Thickness or 0 end
for _, g in pg:GetDescendants() do
	if g:IsA("GuiButton") and shown(g) and g.AbsolutePosition.X < 120 and g.AbsolutePosition.Y < 120 then o.corner[g:GetFullName():match("PlayerGui%.(.*)$")] = ints(rect(g)) end
end
o.texts = {}
if not l:FindFirstChild("Trial_Banner") then
	for _, g in l:GetDescendants() do if (g:IsA("TextLabel") or g:IsA("TextButton")) and g.Text ~= "" and shown(g) then table.insert(o.texts, g.Text) end end
end
return J(o)
'''

# Every shown label of one ScreenGui: TextFits, and inside its parent box.
FITS = r'''
local gui = %s
local n, bad = 0, {}
local function shown(g) while g and g:IsA("GuiObject") do if not g.Visible then return false end g = g.Parent end return true end
for _, g in gui:GetDescendants() do
	if (g:IsA("TextLabel") or g:IsA("TextButton")) and g.Text ~= "" and shown(g) then
		n += 1
		local p, a, s = g.Parent, g.AbsolutePosition, g.AbsoluteSize
		local out = p:IsA("GuiObject") and (a.X < p.AbsolutePosition.X - 2 or a.Y < p.AbsolutePosition.Y - 2
			or a.X + s.X > p.AbsolutePosition.X + p.AbsoluteSize.X + 2 or a.Y + s.Y > p.AbsolutePosition.Y + p.AbsoluteSize.Y + 2)
		if not g.TextFits or out then table.insert(bad, g.Name .. " fits=" .. tostring(g.TextFits) .. " out=" .. tostring(out) .. " " .. g.Text) end
	end
end
return J({ labels = n, bad = bad, vp = tostring(workspace.CurrentCamera.ViewportSize) })
'''

# The advisor's end lines, put into a copy of the guide card (the live one is rewritten by its script).
DIALOGUE = r'''
local src = pg:FindFirstChild("WorldGuide", true)
if not src then return J({ none = true }) end
local g = src:Clone() g.Name = "QaGuideCopy" g.Enabled = true
for _, d in g:GetDescendants() do if d:IsA("LuaSourceContainer") then d:Destroy() end end
local marker = g:FindFirstChild("GuideMarker") if marker then marker:Destroy() end
g.Parent = pg
local card = g:FindFirstChildOfClass("Frame")
card.Visible = true
local labels = {}
for _, c in card:GetChildren() do if c:IsA("TextLabel") then table.insert(labels, c) end end
table.sort(labels, function(a, b) return a.Position.Y.Offset < b.Position.Y.Offset end)
local o = {}
for _, text in { "平安回來了！想換把兵器？去市集的兵器部（張飛）。", "下一計，去市集的兵器部（張飛）挑兵器。", "凱旋！想換把兵器就去市集的兵器部（張飛）。" } do
	labels[2].Text = text
	task.wait(0.3)
	table.insert(o, { fits = labels[2].TextFits, textH = math.floor(labels[2].TextBounds.Y), boxH = math.floor(labels[2].AbsoluteSize.Y), card = tostring(card.AbsoluteSize) })
end
g:Destroy()
return J(o)
'''

# Records when the ultimate button is pressed and when the server says it is ready again.
HOOK = PRE + r'''
_G.qa = { press = {}, ready = {}, attack = 0, hits = 0 }
local ctx
for _, c in rs:GetChildren() do if c:IsA("InputContext") and c.Name == "FieldCombat" then ctx = c end end
ctx.Ultimate.Pressed:Connect(function() table.insert(_G.qa.press, os.clock()) end)
ctx.Attack.Pressed:Connect(function() _G.qa.attack += 1 end)
for _, f in rs:GetChildren() do
	if f:IsA("Folder") and f:FindFirstChild("Ultimate") and f:FindFirstChild("Hit") then
		f.Ultimate.OnClientEvent:Connect(function() table.insert(_G.qa.ready, os.clock()) end)
		f.Hit.OnClientEvent:Connect(function() _G.qa.hits += 1 end)
	end
end
return J(ctx.Enabled)
'''

PROFILE = PRE + r'''
local fn = rs:FindFirstChild("GetProfile", true)
local p = fn:InvokeServer()
local g = {}
for _, x in p.generals do table.insert(g, x.charId) end
return J({ country = p.country, generals = table.concat(g, ","), owned = table.concat(p.armory.owned, ","), equipped = p.armory.equipped, coins = p.coins, goldPaid = p.tutorialGoldPaid })
'''

MAGENTA = PRE + r'''
local g = Instance.new("ScreenGui") g.Name = "QaMagenta" g.DisplayOrder = 999999 g.ScreenInsets = Enum.ScreenInsets.None g.IgnoreGuiInset = true
local fr = Instance.new("Frame") fr.Size = UDim2.fromScale(1, 1) fr.BackgroundColor3 = Color3.fromRGB(255, 0, 255) fr.BorderSizePixel = 0 fr.Parent = g g.Parent = pg
task.delay(2.5, function() g:Destroy() end)
return "1"
'''


def tool(name, **args):
    result = studio.rpc("tools/call", dict(name=name, arguments=dict(args, studio_id=SID) if name != "list_roblox_studios" else args))
    text = result["content"][0]["text"] if result.get("content") else ""
    if result.get("isError"):
        raise RuntimeError(f"{name}: {text[:600]}")
    return text


def lua(code, kind="Client"):
    return tool("execute_luau", datamodel_type=kind, code=code)


def get(code, kind="Client"):
    v = json.loads(lua(code, kind))
    return json.loads(v) if isinstance(v, str) else v


def client(body):
    return get(PRE + body)


def state():
    return client("return J(state())")


def click(path, times=1):
    actions = []
    for i in range(times):
        if i:
            actions.append(dict(action="wait", wait_time_ms=40))
        actions.append(dict(action="mouseButtonClick", mouse_button="left", instance_path="LocalPlayer.PlayerGui." + path))
    actions.append(dict(action="wait", wait_time_ms=60))
    actions.append(dict(action="moveTo", x=3, y=3))  # park the simulated cursor out of the shots
    tool("user_mouse_input", datamodel_type="Client", actions=actions)


def key(code):
    tool("user_keyboard_input", datamodel_type="Client", actions=[dict(action="keyPress", key_code=code)])


def attack():
    if MODE == "phone":
        click("FieldCombatHud.AttackButton")
    else:
        key("J")


def ultimate():
    if MODE == "phone":
        click("FieldCombatHud.UltimateButton")
    else:
        key("L")


def near(d=4.5):
    """Stand d studs from the bandit, facing it."""
    client('''waitFor(bandit, 4) local m = bandit() if not m then return "0" end
local b = m.HumanoidRootPart.Position
local from = Vector3.new(root().Position.X - b.X, 0, root().Position.Z - b.Z)
from = from.Magnitude > 0.5 and from.Unit or Vector3.zAxis
local at = Vector3.new(b.X, root().Position.Y, b.Z) + from * %s
me.Character:PivotTo(CFrame.lookAt(at, Vector3.new(b.X, at.Y, b.Z)))
return "1"''' % d)


def away():
    """30 studs from the bandit towards the arena centre side, facing away from it: the ultimate cannot hit."""
    client('''waitFor(bandit, 4) local m = bandit() if not m then return "0" end
local b = m.HumanoidRootPart.Position
local x = 2000 + math.floor((b.X - 2000) / 400 + 0.5) * 400
local dir = Vector3.new(x - b.X, 0, 2000 - b.Z)
dir = dir.Magnitude > 1 and dir.Unit or Vector3.xAxis
local at = Vector3.new(b.X, root().Position.Y, b.Z) + dir * 34
me.Character:PivotTo(CFrame.lookAt(at, at + dir))
return "1"''')


# ---------- screenshots ----------

def find_window():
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
    if u.IsIconic(ctypes.c_void_p(out[0])):
        u.ShowWindow(ctypes.c_void_p(out[0]), 9)
    return out[0]


def viewport():
    global VP
    lua(MAGENTA)
    time.sleep(0.8)
    r, g, b = ImageGrab.grab(window=HWND).convert("RGB").split()
    mask = ImageChops.multiply(ImageChops.multiply(r.point(lambda v: 255 if v > 230 else 0), b.point(lambda v: 255 if v > 230 else 0)),
                               g.point(lambda v: 255 if v < 30 else 0))
    VP = mask.getbbox()
    if not VP:
        raise RuntimeError("viewport not found")
    time.sleep(2)


def shot(name, caption, measure=True):
    if VP:
        ImageGrab.grab(window=HWND).convert("RGB").crop(VP).save(SHOTS / f"tut-{MODE}-{name}6.png")
        report.setdefault("shots", []).append([name, caption])
    if measure:
        report.setdefault("layout", {})[name] = get(MEASURE)


def sheet():
    data = json.loads((SHOTS / f"qa-tutorial-{MODE}.json").read_text(encoding="utf-8"))
    font = ImageFont.truetype("C:/Windows/Fonts/msjh.ttc", 24)
    width, bar, cols = 720, 40, 3
    tiles = []
    for name, caption in data.get("shots", []):
        path = SHOTS / f"tut-{MODE}-{name}6.png"
        if path.exists():
            im = Image.open(path)
            tiles.append((caption, im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)))
    if not tiles:
        return
    h = max(i.height for _, i in tiles) + bar
    rows = (len(tiles) + cols - 1) // cols
    out = Image.new("RGB", (cols * (width + 6), rows * (h + 6)), (24, 24, 24))
    draw = ImageDraw.Draw(out)
    for k, (caption, im) in enumerate(tiles):
        x, y = (k % cols) * (width + 6), (k // cols) * (h + 6)
        draw.text((x + 8, y + 6), caption, font=font, fill=(255, 224, 150))
        out.paste(im, (x, y + bar))
    out.save(SHOTS / f"tutorial-{MODE}6.png")


# ---------- the guide arrow ----------

GUIDE = PRE + r"""
local cam = workspace.CurrentCamera
local function rect(g) local p, q = g.AbsolutePosition, g.AbsoluteSize return { p.X, p.Y, p.X + q.X, p.Y + q.Y } end
local function hit(a, b) return math.min(a[3], b[3]) - math.max(a[1], b[1]) > 1 and math.min(a[4], b[4]) - math.max(a[2], b[2]) > 1 end
local function shown(g) local n = g while n and n:IsA("GuiObject") do if not n.Visible then return false end n = n.Parent end return n ~= nil and n:IsA("ScreenGui") and n.Enabled end
local o = {}
local m = bandit()
if not m then return J({ none = true }) end
local head = m:FindFirstChild("Head")
local v = cam:WorldToViewportPoint(head.Position)
o.x, o.y = math.floor(v.X / cam.ViewportSize.X * 100) / 100, math.floor(v.Y / cam.ViewportSize.Y * 100) / 100
o.inView = v.Z > 0 and o.x > 0 and o.x < 1 and o.y > 0 and o.y < 1
o.lateral = math.floor((head.Position - cam.CFrame.Position):Dot(cam.CFrame.RightVector))
o.camType = cam.CameraType.Name
local gm = pg.TutorialUi:FindFirstChild("GuideMarker", true)
local mine = {}
if gm and gm.Visible then
	for _, n in { "Pointer", "Destination" } do local g = gm[n] if g.Visible then mine[n] = rect(g) end end
	local w = gm.AbsoluteSize.X
	if mine.Pointer then o.pointer = { math.floor(((mine.Pointer[1] + mine.Pointer[3]) / 2 - gm.AbsolutePosition.X) / w * 100) / 100, math.floor(((mine.Pointer[2] + mine.Pointer[4]) / 2 - gm.AbsolutePosition.Y) / gm.AbsoluteSize.Y * 100) / 100 } end
	o.label = mine.Destination and gm.Destination:FindFirstChildOfClass("TextLabel").Text or "hidden"
end
local over, checked = {}, {}
for _, g in pg:GetDescendants() do
	if not g:IsA("GuiObject") or (gm and (g == gm or g:IsDescendantOf(gm))) or g:FindFirstAncestorOfClass("BillboardGui") or not shown(g) then continue end
	local r = rect(g)
	local drawn = g.BackgroundTransparency < 0.95 or ((g:IsA("TextLabel") or g:IsA("TextButton")) and g.Text ~= "" and g.TextTransparency < 0.95)
		or ((g:IsA("ImageLabel") or g:IsA("ImageButton")) and g.Image ~= "" and g.ImageTransparency < 0.95)
	if not drawn or r[3] - r[1] < 3 or (r[3] - r[1] > cam.ViewportSize.X * 0.9 and r[4] - r[2] > cam.ViewportSize.Y * 0.9) then continue end
	local sg = g:FindFirstAncestorOfClass("ScreenGui").Name
	checked[sg] = (checked[sg] or 0) + 1
	for n, a in mine do if hit(a, r) then table.insert(over, n .. " x " .. sg .. "/" .. g.Name) end end
end
o.over, o.checked = over, checked
do
	local function f(v) return Vector3.new(v.X, 0, v.Z).Unit end
	local er = m.HumanoidRootPart.Position
	o.screenAngle = math.floor(math.deg(math.acos(math.clamp(f(root().Position - cam.CFrame.Position):Dot(f(er - cam.CFrame.Position)), -1, 1))) * 10) / 10
	o.enemyDist = math.floor((er - root().Position).Magnitude)
	o.angleBeside = math.floor(math.deg(math.acos(math.clamp(f(root().Position - cam.CFrame.Position):Dot(f(er - root().Position)), -1, 1))) * 10) / 10
	local function box(model)
		-- body parts only: weapons, effects and hit boxes are not the figure
		local b = { 1e9, 1e9, -1e9, -1e9 }
		for _, part in model:GetChildren() do
			local n = part.Name
			if part:IsA("BasePart") and part.Transparency < 1 and (n == "Head" or n:find("Torso") or n:find("Arm") or n:find("Leg") or n:find("Hand") or n:find("Foot")) then
				local cf, s = part.CFrame, part.Size
				for i = 0, 7 do
					local p = cam:WorldToScreenPoint(cf * Vector3.new((i % 2 - 0.5) * s.X, ((i // 2) % 2 - 0.5) * s.Y, (i // 4 - 0.5) * s.Z))
					b = { math.min(b[1], p.X), math.min(b[2], p.Y), math.max(b[3], p.X), math.max(b[4], p.Y) }
				end
			end
		end
		return b
	end
	local function area(b) return math.max(0, b[3] - b[1]) * math.max(0, b[4] - b[2]) end
	local a, b = box(m), box(me.Character)
	local inter = area({ math.max(a[1], b[1]), math.max(a[2], b[2]), math.min(a[3], b[3]), math.min(a[4], b[4]) })
	o.bodyOverlapPct = math.floor(100 * inter / math.max(1, math.min(area(a), area(b))))
	o.enemyW = math.floor(a[3] - a[1])
	if mine.Pointer then local p = gm.Pointer.AbsolutePosition local q = gm.Pointer.AbsoluteSize o.onEnemy = math.min(p.X + q.X, a[3]) - math.max(p.X, a[1]) > 1 and math.min(p.Y + q.Y, a[4]) - math.max(p.Y, a[2]) > 1 end
	local h = cam:WorldToScreenPoint(head.Position)
	if gm and gm.Visible then
		local pt = gm.Pointer
		local c = pt.AbsolutePosition + pt.AbsoluteSize / 2
		local r = math.rad(pt.Rotation)
		local dir = Vector2.new(-math.sin(r), math.cos(r))
		local tip = c + dir * 27
		local to = Vector2.new(h.X, h.Y) - c
		o.tipDx = math.floor(math.abs(tip.X - h.X))
		o.tipDy = math.floor(h.Y - tip.Y)
		o.aimErrDeg = math.floor(math.deg(math.acos(math.clamp(dir:Dot(to.Unit), -1, 1))))
		local lh = me.Character.Head.Position
		local top = cam:WorldToScreenPoint(lh + Vector3.new(0, 2.4, 0))
		local bot = cam:WorldToScreenPoint(lh - Vector3.new(0, 0.8, 0))
		local mid = cam:WorldToScreenPoint(lh)
		local half = bot.Y - top.Y
		local lb = { mid.X - half, top.Y, mid.X + half, bot.Y }
		o.lordBoxHit = {}
		for n, rr in mine do if hit(rr, lb) then table.insert(o.lordBoxHit, n) end end
	end
end
local hv = cam:WorldToScreenPoint(head.Position)
local mh = me.Character:FindFirstChild("Head")
local q = cam:WorldToScreenPoint(mh.Position)
local e = cam:WorldToScreenPoint(mh.Position + cam.CFrame.UpVector * mh.Size.Y / 2)
local rad = math.abs(q.Y - e.Y)
local l = layer()
local back = l and l:FindFirstChild("BackToChoose", true)
if back and shown(back) then o.backCoversHead = hit(rect(back), { q.X - rad, q.Y - rad, q.X + rad, q.Y + rad }) end
return J(o)
"""


def guide(label):
    log("guide " + label, get(GUIDE))


def arm_start(weapon):
    """Watcher in the client: measures 0.6 s after this weapon's bandit appears, then every 0.3 s to 3 s. No tool latency."""
    body = GUIDE[len(PRE):]
    client("""_G.qa.start = nil task.spawn(function()
if not waitFor(function() local s = state() return s.held == "%s_4" and s.phase == "trial" and bandit() ~= nil end, 60) then return end
local t0 = os.clock() local list = {}
for _, at in { 0.6, 1.0, 2.0 } do task.wait(math.max(0, at - (os.clock() - t0)))
local ok, v = pcall(function()
""" % weapon + body + """
end)
table.insert(list, ok and { math.floor((os.clock() - t0) * 10) / 10, v } or { 0, J({ err = tostring(v) }) })
end
_G.qa.start = list end)
return "1"
""")


def start_result(label):
    rows = client('waitFor(function() return _G.qa.start ~= nil end, 6) return J(_G.qa.start or {})')
    out = [(t, json.loads(v)) for t, v in rows]
    keys = ("screenAngle", "bodyOverlapPct", "enemyDist", "tipDx", "tipDy", "aimErrDeg", "x", "label", "inView", "onEnemy", "enemyW")
    log("start+0.6 " + label, out[0][1] if out else None)
    log("start series " + label, dict(keys=("t",) + keys + ("over", "lordBoxHit"),
        rows=[[t] + [o.get(k) for k in keys] + [o.get("over") or 0, o.get("lordBoxHit") or 0] for t, o in out]))


def offscreen():
    """Camera turned so the enemy is to the right, to the left, and directly behind; then handed back."""
    freeze(True)
    away()
    time.sleep(0.6)
    for tag, deg in (("enemy-left", -90), ("enemy-right", 90), ("enemy-behind", 180)):
        client("""local run = game:GetService("RunService") local m = bandit()
local d = (m.HumanoidRootPart.Position - root().Position) * Vector3.new(1, 0, 1)
local look = CFrame.Angles(0, math.rad(%d), 0) * d.Unit
me:SetAttribute("QaCam", %d)
if not me:GetAttribute("QaCamBound") then me:SetAttribute("QaCamBound", true) end
local key = "QaCam%d"
run:BindToRenderStep(key, Enum.RenderPriority.Camera.Value + 3, function()
	if me:GetAttribute("QaCam") ~= %d then
		run:UnbindFromRenderStep(key)
		if me:GetAttribute("QaCam") == nil then workspace.CurrentCamera.CameraType = Enum.CameraType.Custom end
		return
	end
	local c = workspace.CurrentCamera c.CameraType = Enum.CameraType.Scriptable
	c.CFrame = CFrame.lookAt(root().Position - look * 14 + Vector3.new(0, 7, 0), root().Position + Vector3.new(0, 1.5, 0))
end)
task.wait(1) return "1"
""" % (deg, deg, deg, deg))
        guide(tag)
        shot("off-" + tag, "敵人在畫面外：" + {"enemy-left": "轉離 90 度", "enemy-right": "轉離另一側 90 度", "enemy-behind": "正後方"}[tag], False)
    client('me:SetAttribute("QaCam", nil) me:SetAttribute("QaCamBound", nil) task.wait(0.5) workspace.CurrentCamera.CameraType = Enum.CameraType.Custom return "1"')
    time.sleep(0.4)
    log("camera restored", client('return J({ workspace.CurrentCamera.CameraType.Name })'))
    near(13)
    freeze(False)


# ---------- the run ----------

def log(k, v):
    report.setdefault("steps", []).append([k, v])
    print(k, json.dumps(v, ensure_ascii=False, separators=(",", ":")), flush=True)


SAMPLER = """_G.qa.banner = {} task.spawn(function() local t0 = os.clock() while os.clock() - t0 < 9 do
local b = layer() and layer():FindFirstChild("Trial_Banner") local m = bandit()
table.insert(_G.qa.banner, { os.clock(), b and b.Trial_Instruction.Text or "-", m and math.floor(m.Humanoid.Health) or -1, _G.qa.hits })
task.wait(0.1) end end) return "1"
"""
CHANGES = """local p = _G.qa.press[#_G.qa.press] local o, last = {}, ""
for _, v in _G.qa.banner do local k = v[2] local t = v[1] - p
if k ~= last and t > -0.3 then table.insert(o, { math.floor(t * 100) / 100, v[2], v[3], v[4] }) last = k end end
return J({ changes = o })
"""


def basic(label):
    """Presses attack until the banner asks for the ultimate."""
    for i in range(14):
        near()
        attack()
        time.sleep(0.45)
        s = state()
        if "必殺" in s.get("text", "") or "大招" in s.get("text", "") or "試完" in s.get("text", "") or "很好" in s.get("text", ""):
            log(label, dict(s, presses=i + 1))
            return
    log(label + " FAILED", state())


def freeze(on):
    """Server: pin the tutorial bandit where it stands, so a missed ultimate is really a miss."""
    lua('''for _, m in game:GetService("CollectionService"):GetTagged("FieldEnemy") do
local r, h = m:FindFirstChild("HumanoidRootPart"), m:FindFirstChildOfClass("Humanoid")
if r and h and m:GetAttribute("TutorialOwner") then r.Anchored = %s h.WalkSpeed = %d end end return 1''' % (("true", 0) if on else ("false", 14)), "Server")


def corners():
    """Bandit (server) and lord (client) in opposite corners of the arena, facing away: out of the beam's reach."""
    lua('''local P = game.Players:GetPlayers()[1]
for _, m in game:GetService("CollectionService"):GetTagged("FieldEnemy") do
if m:GetAttribute("TutorialOwner") == P.UserId then local x = 2000 + math.floor((m:GetPivot().Position.X - 2000) / 400 + 0.5) * 400
m:PivotTo(CFrame.new(x - 36, m:GetPivot().Position.Y, 1964)) P:SetAttribute("QaArenaX", x) end end return 1''', "Server")
    time.sleep(0.5)
    client('''local x = me:GetAttribute("QaArenaX") local at = Vector3.new(x + 36, root().Position.Y, 2036)
me.Character:PivotTo(CFrame.lookAt(at, at + Vector3.new(1, 0, 1))) return "1"''')


def one_trial(n, weapon, full):
    if weapon != "spear":
        start_result(weapon)
    log(f"trial{n} start", state())
    shot(f"{n}a-{weapon}", f"試用 {n}/3 {weapon}：開始")
    basic(f"trial{n} after basic")
    if full:
        time.sleep(4)
        log(f"trial{n} basic only +4s", state())
        freeze(True)
        corners() if weapon == "fan" else away()
        time.sleep(0.6)
        before = client("return J(#_G.qa.press)")
        client(SAMPLER)
        ultimate()
        time.sleep(1.0)
        shot(f"{n}b-{weapon}-miss", f"試用 {n}/3：大招打空", False)
        time.sleep(4.2)
        t = client('''local p = _G.qa.press[#_G.qa.press]
local after for _, r in _G.qa.ready do if p and r > p + 0.3 then after = r - p break end end
return J({ presses = #_G.qa.press, refill = after, st = state() })''')
        log(f"trial{n} miss (presses before {before})", t)
        log(f"trial{n} miss banner", client(CHANGES))
        freeze(False)
        st = t["st"]
        if not (st.get("held") == weapon + "_4" and ("必殺" in st.get("text", "") or "大招" in st.get("text", ""))):
            log(f"trial{n} MISS UNEXPECTED", st)
            return st
    near(6)
    time.sleep(0.3)
    if weapon != "fan":
        arm_start({"sword": "spear", "spear": "fan"}[weapon])
    if weapon == "spear":
        client("""_G.qa.banner = {} task.spawn(function() local t0 = os.clock() while os.clock() - t0 < 9 do
local b = layer() and layer():FindFirstChild("Trial_Banner") local m = bandit()
table.insert(_G.qa.banner, { os.clock(), b and b.Trial_Instruction.Text or "-", m and math.floor(m.Humanoid.Health) or -1, _G.qa.hits })
task.wait(0.1) end end) return "1"
""")
        ultimate()
        time.sleep(0.3)
        s = client('waitFor(function() return (state().text or ""):find("很好") ~= nil end, 6) task.wait(0.5) return J(state())')
        shot(f"{n}c-{weapon}-ult", f"試用 {n}/3：大招命中後 0.5 秒", False)
        log(f"trial{n} 0.5s after ult hit (shot)", s)
        time.sleep(5)
        log("spear ult banner [s from cast, text, enemy hp, own hits] on change", client("""local p = _G.qa.press[#_G.qa.press] local o, last = {}, ""
local n = 0
for _, v in _G.qa.banner do local k = v[2] .. "|" .. v[3] .. "|" .. v[4] local t = v[1] - p
if k ~= last and t > -0.3 then table.insert(o, { math.floor(t * 100) / 100, v[2], v[3], v[4] }) last = k end
if t > 0 and t < 4 then n += 1 end end
return J({ changes = o, samplesIn4s = n, sampledUntil = _G.qa.banner[#_G.qa.banner][1] - p })
"""))
        return state()
    ultimate()
    time.sleep(0.5)
    shot(f"{n}c-{weapon}-ult", f"試用 {n}/3：大招命中後 0.5 秒", False)
    log(f"trial{n} 0.5s after ult", state())
    time.sleep(0.4)
    s = state()
    log(f"trial{n} after ult hit", s)
    return s


TOUR = r'''
local function rect(g) local p, q = g.AbsolutePosition, g.AbsoluteSize return { math.floor(p.X), math.floor(p.Y), math.floor(p.X + q.X), math.floor(p.Y + q.Y) } end
local tips, wg = pg:FindFirstChild("GuideTips"), pg:FindFirstChild("WorldGuide", true)
local card = wg and wg:FindFirstChildOfClass("Frame")
local o = { tip = tips and tips.Enabled or false, guide = wg and wg.Enabled and card and card.Visible or false }
if o.tip then for _, d in tips:GetDescendants() do if d:IsA("TextLabel") and d.Text ~= "" then o.tipTitle = d.Text break end end end
if o.guide then for _, d in card:GetChildren() do if d:IsA("TextLabel") and d.Text:find("/3") then o.title = d.Text end end end
local m = wg and wg:FindFirstChild("GuideMarker")
local cam = workspace.CurrentCamera
local head = me.Character.Head.Position
local a, b = cam:WorldToScreenPoint(head + Vector3.new(0, 1, 0)), cam:WorldToScreenPoint(root().Position - Vector3.new(0, 3, 0))
local h = math.abs(b.Y - a.Y)
o.lord = { math.floor(a.X - h / 4), math.floor(a.Y), math.floor(a.X + h / 4), math.floor(b.Y) }
o.over = {}
if o.guide and m and m.Visible then
	for _, n in { "Pointer", "Destination" } do
		local g = m:FindFirstChild(n)
		if g and g.Visible then
			local r = rect(g)
			o[n] = r
			if math.min(r[3], o.lord[3]) - math.max(r[1], o.lord[1]) > 1 and math.min(r[4], o.lord[4]) - math.max(r[2], o.lord[2]) > 1 then table.insert(o.over, n) end
		end
	end
end
o.camDist, o.lookY = math.floor((cam.CFrame.Position - root().Position).Magnitude), math.floor(cam.CFrame.LookVector.Y * 100) / 100
return J(o)
'''


def clear_tips():
    seen = []
    for _ in range(8):
        t = client(TOUR)
        if not t["tip"]:
            time.sleep(3.6)
            t = client(TOUR)
            if not t["tip"]:
                break
        seen.append(t.get("tipTitle"))
        click("GuideTips." + client('for _, d in pg.GuideTips:GetDescendants() do if d:IsA("TextButton") then return J({ d:GetFullName():match("GuideTips%.(.*)$") }) end end return J({ "" })')[0])
        time.sleep(0.4)
    log("tips dismissed", seen)


def run():
    log("after join", client('task.wait(1) return J(state())'))
    lua('game.Players:GetPlayers()[1]:SetAttribute("DevResetTutorial", true) return 1', "Server")
    log("after reset", client('waitFor(function() return phase() == "faction" end) task.wait(1.5) return J(state())'))
    viewport()
    log("hook ctxEnabled", get(HOOK))
    log("profile after reset", get(PROFILE))
    shot("0-faction", "勢力選擇")
    cursor = {}
    for tag, (x, y) in (("A", (120, 200)), ("B", (400, 200))):
        tool("user_mouse_input", datamodel_type="Client", actions=[dict(action="moveTo", x=x, y=y)])
        time.sleep(0.4)
        im = ImageGrab.grab(window=HWND).convert("RGB").crop(VP)
        k = im.width / float(get(PRE + "return J(workspace.CurrentCamera.ViewportSize.X)"))
        for at, (ax, ay) in (("A", (120, 200)), ("B", (400, 200))):
            box = im.crop((int((ax - 30) * k), int((ay - 30) * k), int((ax + 45) * k), int((ay + 60) * k)))
            cursor[f"mouse{tag} yellow@{at}"] = sum(1 for r, g, b in box.getdata() if r > 200 and g > 150 and b < 90)
        cursor[f"guiAt{tag}"] = get(PRE + "local o = {} for _, g in pg:GetGuiObjectsAtPosition(%d, %d) do table.insert(o, g:GetFullName()) end return J(o)" % (x, y))
    log("cursor check", cursor)
    arm_start("sword")
    click("TutorialUi.Layer.Faction_shu")
    for n, weapon in ((1, "sword"), (2, "spear"), (3, "fan")):
        if n == 2:
            start_result("spear")
            client('waitFor(function() local s = state() return s.held == "spear_4" and bandit() ~= nil end, 10) return "1"')
            for kind, op in (("killed", "h.Health = 0"), ("destroyed", "m:Destroy()")):
                log("bandit " + kind, get('''local P = game.Players:GetPlayers()[1]
local CS = game:GetService("CollectionService")
local function find(skip) for _, m in CS:GetTagged("FieldEnemy") do local h = m:FindFirstChildOfClass("Humanoid")
 if m ~= skip and m.Parent and m:GetAttribute("TutorialOwner") == P.UserId and h and h.Health > 0 then return m, h end end end
local m, h = find() if not m then return "no bandit" end
local t = os.clock() %s
local new repeat task.wait(0.05) new = find(m) until new or os.clock() - t > 5
return new and (os.clock() - t) or "none in 5s"''' % op, "Server"))
        s = one_trial(n, weapon, True)
    log("after third", client('waitFor(function() return phase() == "choose" end, 9) task.wait(1) return J(state())'))
    shot("4-choose", "選擇開局武器")
    # retry buttons: sword, then fan last
    for weapon in ("sword", "fan"):
        arm_start(weapon)
        click(f"TutorialUi.Layer.Weapon_{weapon}.Retry_{weapon}")
        start_result("retry " + weapon)
        log(f"retry {weapon}", state())
        shot(f"5-retry-{weapon}", f"再試一次 {weapon}（有回去選武器鈕）")
        if weapon == "fan":
            if "offscreen" in sys.argv:  # the posed camera stays Scriptable afterwards: the city tile is lost
                offscreen()
        basic(f"retry {weapon} basic")
        near(6)
        ultimate()
        time.sleep(5)
        log(f"retry {weapon} both hit +5s", state())
        log(f"retry {weapon} done arrow", client('local g = layer():FindFirstChild("GuideMarker") or pg.TutorialUi:FindFirstChild("GuideMarker", true) local b = layer().Trial_Banner return J({ arrow = g and g.Visible, line3 = b.Trial_KeyHint.Text, instr = b.Trial_Instruction.Text, fits = b.Trial_KeyHint.TextFits })'))
        shot(f"5-retry-{weapon}-done", f"再試一次 {weapon}：試完", False)
        click("TutorialUi.Layer.Trial_Banner.BackToChoose")
        log("back to choose", client('waitFor(function() return phase() == "choose" end, 6) task.wait(0.5) return J(state())'))
    log("profile before confirm", get(PROFILE))
    click("TutorialUi.Layer.Weapon_sword")
    time.sleep(0.7)
    log("picked", state())
    shot("6-picked", "選了劍（試揮）")
    client('''_G.qa.w = { act = 0 }
layer().Confirm.Activated:Connect(function() _G.qa.w.act += 1 _G.qa.w.first = _G.qa.w.first or os.clock() end)
local hb hb = game:GetService("RunService").Heartbeat:Connect(function()
	local b = layer() and layer():FindFirstChild("CityButton")
	if b then _G.qa.w.up = _G.qa.w.up or os.clock() if b.Visible then _G.qa.w.shown = os.clock() hb:Disconnect() end end
end)
return "1"''')
    click("TutorialUi.Layer.Confirm", 2)
    time.sleep(2)
    log("double click", client('local w = _G.qa.w return J({ activated = w.act, upAfter = w.up and w.up - w.first, buttonAfterUp = w.shown and w.shown - w.up, st = state() })'))
    client('for i = 1, 2 do rs.TutorialNet.ConfirmWeapon:FireServer("sword") end rs.TutorialNet.ConfirmWeapon:FireServer("spear") return "1"')
    time.sleep(3)
    log("after confirm", state())
    log("profile after confirm", get(PROFILE))
    if state()["phase"] == "recruitOrPrompt":
        shot("7-recruit", "招募第一位武將")
        click("TutorialUi.Layer.CityButton")
    else:
        log("DOUBLE CLICK SKIPPED RECRUIT", state())
    log("city", client('waitFor(function() return phase() == "city" end, 8) task.wait(3) return J(state())'))
    log("city camera", client('local c = workspace.CurrentCamera local p, on = c:WorldToViewportPoint(root().Position) return J({ type = c.CameraType.Name, lookY = math.floor(c.CFrame.LookVector.Y * 100) / 100, dist = math.floor((c.CFrame.Position - root().Position).Magnitude), lordOnScreen = on })'))
    log("daily wait", client('local t = os.clock() waitFor(function() return me:GetAttribute("DailyOpen") == true end, 12) return J({ open = me:GetAttribute("DailyOpen") or false, secs = os.clock() - t })'))
    if state().get("daily"):
        shot("8b-daily", "回城後彈出每日簽到", False)
        log("daily fit", client(FITS % "pg.DailyUi"))
        click(client('''return J({ pg.DailyUi:FindFirstChild("Close", true):GetFullName():match("PlayerGui%.(.*)$") })''')[0])
        time.sleep(0.8)
        log("daily closed", state())
    time.sleep(1.5)
    log("8a", client(TOUR))
    shot("8a-tip", "回城後（提示框）")
    clear_tips()
    log("8-city", client(TOUR))
    shot("8-city", "城池導覽 1：本命武將")
    log("tour stand", client("""local best, d for _, p in workspace.World:GetChildren() do if p.Name:match("^Plot%d+$") then for _, s in p:GetChildren() do if s.Name:match("^Stand%d") and s:IsA("BasePart") then local x = (s.Position - root().Position).Magnitude if not d or x < d then best, d = p, x end end end end end
if not best then return J("no plot") end
local starter for _, m in best.Displays:GetChildren() do if m:GetAttribute("Bound") == true then starter = m end end
local base = best:FindFirstChild("Stand" .. (starter and starter:GetAttribute("Slot") or 1))
local at = base.CFrame:PointToWorldSpace(Vector3.new(0, 0, -7))
me.Character:PivotTo(CFrame.lookAt(Vector3.new(at.X, root().Position.Y, at.Z), Vector3.new(base.Position.X, root().Position.Y, base.Position.Z)))
task.wait(2.5) return J({ plot = best.Name, daily = me:GetAttribute("DailyOpen") or false })"""))
    log("8c", client(TOUR))
    shot("8c-roster", "城池導覽 2：點武將")
    log("tour gate", client('me:SetAttribute("RosterOpen", true) task.wait(1.2) me:SetAttribute("RosterOpen", false) task.wait(2.5) return J({ daily = me:GetAttribute("DailyOpen") or false })'))
    log("8d", client(TOUR))
    shot("8d-gate", "城池導覽 3：守城")
    log("dialogue lines fit", client(DIALOGUE))
    before = client("return J({_G.qa.attack, _G.qa.hits})")
    lua('workspace:SetAttribute("DevSpawnBandits", 2) return 1', "Server")
    time.sleep(2)
    bars = []
    for _ in range(4):
        client('''local best, d for _, m in CS:GetTagged("FieldEnemy") do local r = m:FindFirstChild("HumanoidRootPart")
if r and m.Humanoid.Health > 0 then local x = (r.Position - root().Position).Magnitude if not d or x < d then best, d = r, x end end end
if best and d < 60 then local at = Vector3.new(best.Position.X, root().Position.Y, best.Position.Z + 4) me.Character:PivotTo(CFrame.lookAt(at, Vector3.new(best.Position.X, at.Y, best.Position.Z))) end return "1"''')
        attack()
        time.sleep(0.25)
        bars.append(state().get("bar"))
        time.sleep(0.25)
    log("city top bar samples", bars)
    log("city attack [pressed,hits] before/after", [before, client("return J({_G.qa.attack, _G.qa.hits})")])
    shot("9-city-attack", "城池：攻擊可用", False)
    log("profile end", get(PROFILE))
    lua('workspace:SetAttribute("DevClearBandits", true) return 1', "Server")


def device(code):
    return lua('local sv = game:GetService("StudioDeviceSimulatorService") ' + code, "Edit")


def main():
    global SID, HWND
    if MODE == "sheet":
        return
    studio.connect()
    for _ in range(10):
        found = [s for s in json.loads(tool("list_roblox_studios"))["studios"] if s.get("file") == "lord-city.rbxl"]
        if found:
            break
        time.sleep(1)
    SID = found[0]["id"]
    if found[0]["mode"] == "Play":
        raise RuntimeError("Studio already in Play; not mine to stop")
    started = False
    try:
        if MODE == "phone":
            report["device"] = device('sv:SetDeviceAsync("iphone_7") task.wait(1) sv:SetOrientationAsync(Enum.ScreenOrientation.LandscapeRight) task.wait(1) return tostring(workspace.CurrentCamera.ViewportSize)')
        tool("start_stop_play", is_start=True)
        started = True
        time.sleep(5)
        HWND = find_window()
        run()
    except Exception as exc:
        log("DRIVER ERROR", repr(exc)[:600])
    finally:
        try:
            text = tool("get_console_output")
            (SHOTS / f"qa-tutorial-{MODE}-console.txt").write_text(text, encoding="utf-8")
            bad = [x for x in text.splitlines() if any(k in x.lower() for k in ("error", "stack begin", "attempt to", "failed", "warn", "infinite yield"))]
            report["console"] = bad[-30:]
            print("CONSOLE", len(bad), "\n".join(bad[-12:]), flush=True)
        except Exception as exc:
            print("console unreadable", exc)
        (SHOTS / f"qa-tutorial-{MODE}.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
        if started:
            tool("start_stop_play", is_start=False)
            time.sleep(3)
        if MODE == "phone":
            print("device restored", device('sv:StopSimulationAsync() task.wait(1) return tostring(sv:GetDeviceAsync())'))
        print("EDIT", lua('local o = {} for k, v in workspace:GetAttributes() do table.insert(o, k .. "=" .. tostring(v)) end return table.concat(o, ";")', "Edit"))
        studio.close()


main()
sheet()
for name, m in report.get("layout", {}).items():
    print("L", name, json.dumps({k: v for k, v in m.items() if v and k not in ("texts",)}, ensure_ascii=False, separators=(",", ":"))[:900])
if "layout" in report:
    print("CHOOSE TEXTS", report["layout"].get("4-choose", {}).get("texts"))
    print("PICKED TEXTS", report["layout"].get("6-picked", {}).get("texts"))
