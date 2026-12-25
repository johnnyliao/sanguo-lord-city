"""Checks for the small E-key prompts (promptUi.client.ts). lord-city.rbxl open in Edit, Rojo connected, Studio not minimised.

python -B -X utf8 tools/qa-prompts.py [desktop] [phone]   (needs Pillow; default both)
Numbers: scratch-shots/qa-prompts.json, shots: scratch-shots/prompt-*.png and prompt-overview.png."""
import ctypes, json, sys, time
from collections import Counter
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageGrab

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "scratch-shots"
sys.path.append(str(ROOT / "tools"))
from qa_studio import Studio

ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))

PRELUDE = r'''
local Http = game:GetService("HttpService")
local RS = game:GetService("RunService")
local me = game.Players.LocalPlayer
local function J(v) return Http:JSONEncode(v) end
local W = workspace.World
local function promptAt(path)
	for _, d in workspace:GetDescendants() do
		if d:IsA("ProximityPrompt") and d:GetFullName() == path then return d end
	end
end
local function spot(p) local q = p.Parent return q:IsA("Attachment") and q.WorldPosition or q:IsA("BasePart") and q.Position or q:GetPivot().Position end
local function shownChain(g)
	while g and g:IsA("GuiObject") do if not g.Visible then return false end g = g.Parent end
	return g == nil or not g:IsA("LayerCollector") or g.Enabled
end
local function rectOf(x, y, w, h) return { math.floor(x), math.floor(y), math.floor(x + w), math.floor(y + h) } end
local function cross(a, b)
	local w = math.min(a[3], b[3]) - math.max(a[1], b[1])
	local h = math.min(a[4], b[4]) - math.max(a[2], b[2])
	return (w > 0 and h > 0) and w * h or 0
end
local function things()
	local c = workspace.CurrentCamera
	local out = {}
	for _, place in { workspace, me.PlayerGui } do
		for _, bg in place:GetDescendants() do
			if not bg:IsA("BillboardGui") or not bg.Enabled then continue end
			local at = bg.Adornee or bg.Parent
			if not at or not (at:IsA("BasePart") or at:IsA("Attachment")) then continue end
			local pos = (at:IsA("Attachment") and at.WorldPosition or at.Position) + Vector3.new(0, bg.StudsOffset.Y, 0) + bg.StudsOffsetWorldSpace
			local p, on = c:WorldToViewportPoint(pos)
			if not on or (pos - c.CFrame.Position).Magnitude > bg.MaxDistance then continue end
			local s = bg.AbsoluteSize
			local x0, y0 = p.X + (bg.SizeOffset.X - 0.5) * s.X, p.Y - (bg.SizeOffset.Y + 0.5) * s.Y
			local owner = bg:FindFirstAncestorOfClass("Model")
			owner = owner and owner.Name or bg.Name
			for _, d in bg:GetDescendants() do
				if not d:IsA("GuiObject") or not shownChain(d) then continue end
				local rel = d.AbsolutePosition - bg.AbsolutePosition
				if d:IsA("TextLabel") and d.Text ~= "" and d.TextTransparency < 0.9 then
					local b = d.TextBounds
					local lx = d.TextXAlignment == Enum.TextXAlignment.Left and 0 or d.TextXAlignment == Enum.TextXAlignment.Right and d.AbsoluteSize.X - b.X or (d.AbsoluteSize.X - b.X) / 2
					table.insert(out, { kind = "text", name = owner .. ":" .. d.Text, r = rectOf(x0 + rel.X + lx, y0 + rel.Y + (d.AbsoluteSize.Y - b.Y) / 2, b.X, b.Y) })
				elseif d:IsA("ImageLabel") and d.ImageTransparency < 0.9 and d.Image ~= "" then
					table.insert(out, { kind = "image", name = owner .. ":" .. d.Name, r = rectOf(x0 + rel.X, y0 + rel.Y, d.AbsoluteSize.X, d.AbsoluteSize.Y) })
				elseif d:IsA("Frame") and (d.Name:match("[Ff]ill") or d.Name:match("[Bb]ar") or d.Name:match("HP") or d.Name:match("[Hh]ealth")) then
					table.insert(out, { kind = "bar", name = owner .. ":" .. d.Name, r = rectOf(x0 + rel.X, y0 + rel.Y, d.AbsoluteSize.X, d.AbsoluteSize.Y) })
				end
			end
		end
	end
	for _, h in workspace:GetDescendants() do
		if not h:IsA("Humanoid") then continue end
		local head = h.Parent:FindFirstChild("Head")
		if not head or (head.Position - c.CFrame.Position).Magnitude > 80 or head.Transparency > 0.9 then continue end
		local lo, hi, vis = Vector2.new(1e9, 1e9), Vector2.new(-1e9, -1e9), true
		for i = 0, 7 do
			local q = head.CFrame * (Vector3.new(i % 2 == 0 and 0.5 or -0.5, (i // 2) % 2 == 0 and 0.5 or -0.5, i < 4 and 0.5 or -0.5) * head.Size)
			local v = c:WorldToViewportPoint(q)
			if v.Z <= 0 then vis = false end
			lo = lo:Min(Vector2.new(v.X, v.Y)) hi = hi:Max(Vector2.new(v.X, v.Y))
		end
		if vis then table.insert(out, { kind = "face", name = h.Parent.Name, r = rectOf(lo.X, lo.Y, hi.X - lo.X, hi.Y - lo.Y) }) end
	end
	return out
end
local function pills()
	local out = {}
	for _, g in me.PlayerGui.PromptUi:GetChildren() do
		if not g.Visible then continue end
		local s, t = g.Shell, g.Tap
		local texts = {}
		for _, l in s.Row:GetChildren() do
			if l:IsA("TextLabel") and l.Visible then table.insert(texts, l.Text)
			elseif l:IsA("Frame") then local k = l:FindFirstChildOfClass("TextLabel") table.insert(texts, k and k.Visible and ("[" .. k.Text .. "]") or "[dot]") end
		end
		local p, q = s.AbsolutePosition - me.PlayerGui.PromptUi.AbsolutePosition, s.AbsoluteSize -- viewport pixels
		local sizes, cap = {}, nil
		for _, l in s.Row:GetChildren() do
			if l:IsA("TextLabel") and l.Visible then table.insert(sizes, l.TextSize)
			elseif l:IsA("Frame") then
				local k = l:FindFirstChildOfClass("TextLabel")
				if k and k.Visible then
					local d = (k.AbsolutePosition + k.AbsoluteSize / 2) - (l.AbsolutePosition + l.AbsoluteSize / 2)
					local at = l.AbsolutePosition - me.PlayerGui.PromptUi.AbsolutePosition
					cap = { off = { d.X, d.Y }, r = { at.X, at.Y, at.X + l.AbsoluteSize.X, at.Y + l.AbsoluteSize.Y }, size = k.TextSize }
				end
			end
		end
		table.insert(out, { sizes = sizes, cap = cap, text = table.concat(texts, " "), r = rectOf(p.X, p.Y, q.X, q.Y), size = { math.floor(q.X), math.floor(q.Y) },
			tap = { math.floor(t.AbsoluteSize.X), math.floor(t.AbsoluteSize.Y) }, fill = s.Hold.Fill.Size.X.Scale, hold = s.Hold.Visible })
	end
	return out
end
local function report(path)
	local c = workspace.CurrentCamera
	local p = promptAt(path)
	local v = c:WorldToViewportPoint(spot(p))
	local out = { vw = c.ViewportSize.X, vh = c.ViewportSize.Y, input = game:GetService("UserInputService").PreferredInput.Name,
		target = { math.floor(v.X), math.floor(v.Y) }, pills = pills(), over = {}, near = {}, defaults = 0 }
	local all = things()
	out.seen = {}
	for _, t in all do out.seen[t.kind] = (out.seen[t.kind] or 0) + 1 end
	for _, pill in out.pills do
		for _, t in all do
			local a = cross(pill.r, t.r)
			if a > 4 then table.insert(out.over, { t.kind, t.name, math.floor(a) }) end
		end
	end
	-- own head and name, and the box promptUi's place() keeps clear (ownHead)
	local mine
	for _, t in all do
		if (t.kind == "face" and t.name == me.Name) or (t.kind == "text" and t.name:sub(1, #me.Name + 1) == me.Name .. ":") then
			mine = mine and { math.min(mine[1], t.r[1]), math.min(mine[2], t.r[2]), math.max(mine[3], t.r[3]), math.max(mine[4], t.r[4]) } or table.clone(t.r)
		end
	end
	local head = me.Character:FindFirstChild("Head")
	local top, bot = c:WorldToViewportPoint(head.Position + Vector3.new(0, 2.4, 0)), c:WorldToViewportPoint(head.Position - Vector3.new(0, 0.8, 0))
	local reach = math.max(32, bot.Y - top.Y)
	local box = rectOf(top.X - reach, top.Y - 6, 2 * reach, bot.Y - top.Y + 12)
	out.own = { head = mine, box = box, pills = {} }
	for _, pill in out.pills do
		local r = pill.r
		local side = (r[1] + r[3]) / 2 >= v.X and "right" or "left"
		if r[2] >= box[4] and r[1] < box[3] and r[3] > box[1] then side = "below" end
		table.insert(out.own.pills, { rect = r, branch = side, overHead = mine and cross(r, mine) or 0, overBox = cross(r, box) })
	end
	local at = me.Character:GetPivot().Position
	for _, d in workspace:GetDescendants() do
		if d:IsA("ProximityPrompt") then
			if d.Style == Enum.ProximityPromptStyle.Default then out.defaults += 1 end
			local m = (spot(d) - at).Magnitude
			if d.Enabled and m <= d.MaxActivationDistance then table.insert(out.near, string.format("%s %.1f", d.ObjectText, m)) end
		end
	end
	return out
end
'''

# stand the lord and the gameplay-like camera
SCENE = r'''
local p = promptAt(PATH)
local t = spot(p)
local other = OTHER
if other ~= "" then t = (t + spot(promptAt(other))) / 2 end
local q = p.Parent
local dir = q.Name == "HumanoidRootPart" and q.CFrame.LookVector or Vector3.new(DX, 0, DZ)
dir = (dir * Vector3.new(1, 0, 1)).Unit
local stand = t + dir * K
me.Character:PivotTo(CFrame.lookAt(Vector3.new(stand.X, 3.9, stand.Z), Vector3.new(t.X, 3.9, t.Z) - dir * 0.01))
me.Character.HumanoidRootPart.AssemblyLinearVelocity = Vector3.zero
local gen = (me:GetAttribute("QaGen") or 0) + 1
me:SetAttribute("QaGen", gen)
local key = "QaCam" .. gen
local aim = 0
RS:BindToRenderStep(key, Enum.RenderPriority.Camera.Value + 3, function()
	if me:GetAttribute("QaGen") ~= gen then RS:UnbindFromRenderStep(key) return end
	local c = workspace.CurrentCamera
	c.CameraType = Enum.CameraType.Scriptable
	c.FieldOfView = 70
	local r = me.Character.HumanoidRootPart.Position
	local cf = CFrame.lookAt(r + dir * 16 + Vector3.new(0, 7, 0), r - dir * 3 + Vector3.new(0, 1.5, 0))
	c.CFrame = CFrame.new(cf.Position) * CFrame.Angles(0, aim, 0) * cf.Rotation
end)
task.wait(1.6)
local c = workspace.CurrentCamera
if EDGEX > 0 then
	-- turn the camera until the target sits near the right edge
	for _ = 1, 200 do
		local v = c:WorldToViewportPoint(spot(p))
		if v.X >= c.ViewportSize.X * EDGEX then break end
		aim += math.rad(0.4)
		RS.RenderStepped:Wait() RS.RenderStepped:Wait()
	end
	task.wait(0.8)
end
return J(report(PATH))
'''

GUIS = r'''
local out = {}
for _, sg in me.PlayerGui:GetChildren() do
	if not sg:IsA("ScreenGui") or not sg.Enabled or sg.Name == "PromptUi" then continue end
	for _, d in sg:GetDescendants() do
		if d:IsA("GuiObject") and d.AbsoluteSize.X >= 150 and d.AbsoluteSize.Y >= 100 and shownChain(d) then table.insert(out, d:GetFullName():match("PlayerGui%.(.*)")) end
	end
end
return J(out)
'''

CLOSE = r'''
local only = {}
for _, n in Http:JSONDecode(NAMES) do only[n] = true end
for _, sg in me.PlayerGui:GetChildren() do
	if not sg:IsA("ScreenGui") or not sg.Enabled or not only[sg.Name] then continue end
	for _, d in sg:GetDescendants() do
		if d:IsA("GuiButton") and shownChain(d) and d.AbsoluteSize.X > 0 then
			local t = d:IsA("TextButton") and d.Text or ""
			for _, l in d:GetDescendants() do if l:IsA("TextLabel") then t ..= l.Text end end
			if t == "X" or t == "✕" or t == "×" or t:match("關閉") or t:match("離開") or t:match("取消") or d.Name == "Close" then
				d.Name = "QaClose"
				local parts, x = {}, d
				while x ~= me.PlayerGui do table.insert(parts, 1, x.Name) x = x.Parent end
				return J({ path = "LocalPlayer.PlayerGui." .. table.concat(parts, "."), text = t })
			end
		end
	end
end
return J({})
'''

OPEN = r'''
local out = {}
for _, k in { "RosterOpen", "ArmoryOpen", "InventoryOpen", "StarterPackOpen", "DailyOpen", "RecruitCardOpen" } do
	if me:GetAttribute(k) == true then table.insert(out, k) end
end
return J({ list = table.concat(out, ",") })
'''

WATCH = r'''
_G.qaFill, _G.qaTrig = 0, {}
if not _G.qaWatch then
	_G.qaWatch = true
	RS.Heartbeat:Connect(function()
		for _, g in me.PlayerGui.PromptUi:GetChildren() do _G.qaFill = math.max(_G.qaFill, g.Shell.Hold.Fill.Size.X.Scale) end
	end)
	game:GetService("ProximityPromptService").PromptTriggered:Connect(function(p) table.insert(_G.qaTrig, p:GetFullName()) end)
end
return J({})
'''
READ = 'local a = pills() return J({ fill = _G.qaFill, now = a[1] and a[1].fill or -1, trig = _G.qaTrig, n = #a })'

MAGENTA = r'''
local g = Instance.new("ScreenGui") g.Name = "QaMagenta" g.DisplayOrder = 999999 g.ScreenInsets = Enum.ScreenInsets.None g.IgnoreGuiInset = true
local f = Instance.new("Frame") f.Size = UDim2.fromScale(1, 1) f.BackgroundColor3 = Color3.fromRGB(255, 0, 255) f.BorderSizePixel = 0 f.Parent = g g.Parent = me.PlayerGui
task.delay(2.5, function() g:Destroy() end)
return J({})
'''

SETUP = r'''
task.wait(5)
me:SetAttribute("DailyOpen", false) me:SetAttribute("FieldInputLocked", false)
for _, n in { "DailyUi", "TutorialUi" } do local g = me.PlayerGui:FindFirstChild(n) if g then g.Enabled = false end end
local def = 0
for _, d in workspace:GetDescendants() do if d:IsA("ProximityPrompt") and d.Style == Enum.ProximityPromptStyle.Default then def += 1 end end
return J({ lock = tostring(me:GetAttribute("FieldInputLocked")), tut = tostring(me:GetAttribute("InTutorial")), loaded = def, def = def, vp = tostring(workspace.CurrentCamera.ViewportSize) })
'''

studio = Studio(timeout=150)
report = {}
HWND = VP = SID = None


def tool(name, **a):
    r = studio.rpc("tools/call", dict(name=name, arguments=dict(studio_id=SID, **a)))
    text = r["content"][0]["text"] if r.get("content") else ""
    if r.get("isError"):
        raise RuntimeError(f"{name}: {text[:700]}")
    return text


def lua(code, kind="Client", raw=False, **subs):
    for k, v in subs.items():
        code = code.replace(k, v)
    text = tool("execute_luau", datamodel_type=kind, code=code if raw else PRELUDE + code)
    if raw:
        return text
    value = json.loads(text)
    return json.loads(value) if isinstance(value, str) else value


def window():
    u, out = ctypes.windll.user32, []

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


shots = []


def shot(name, caption):
    if name != "hold":
        viewport()  # Studio panels may have resized the viewport since the last capture
    img = ImageGrab.grab(window=HWND).convert("RGB").crop(VP)
    img.save(SHOTS / f"prompt-{name}.png")
    shots.append((SHOTS / f"prompt-{name}.png", caption))


def key(*actions):
    tool("user_keyboard_input", datamodel_type="Client", actions=list(actions))


def mouse(*actions):
    tool("user_mouse_input", datamodel_type="Client", actions=list(actions))


def path(s):
    return "Workspace." + s


def scene(p, k=4.0, other="", d=(0, 1), edge=0.0):
    return lua(SCENE, PATH=json.dumps(p, ensure_ascii=False), OTHER=json.dumps(other, ensure_ascii=False), K=str(k), DX=str(d[0]), DZ=str(d[1]), EDGEX=str(edge))


G = "Workspace.World.{}.Displays.{}.HumanoidRootPart.StealPrompt"
MARKET = "Workspace.World.TeleportPads.TeleportPad_market.Base.TeleportPrompt"
ALTAR = "Workspace.MutationAltar.Part.MutationAltar"
SMITH = "Workspace.World.Armory.軍械官.HumanoidRootPart.TalkSmith"
SHOP = "Workspace.World.ItemShop.CounterTop.ProximityPrompt"
HOLD = G.format("Plot04", "Display1")
DUEL = G.format("Plot11", "Display2")
SCENES = [
    ("teleport", "傳送陣", dict(p=MARKET, k=5)),
    ("altar", "異變祭壇", dict(p=ALTAR, k=5)),
    ("generals11", "兩名武將之間（張飛／趙雲）", dict(p=G.format("Plot11", "Display2"), other=G.format("Plot11", "Display3"), k=0.8)),
    ("generals12", "兩名武將之間（關羽／周瑜）", dict(p=G.format("Plot12", "Display2"), other=G.format("Plot12", "Display1"), k=0.8)),
    ("general1", "單一武將（趙雲 綁走）", dict(p=HOLD, k=6)),
    ("generalclose", "單一武將（貼近 3 格）", dict(p=HOLD, k=3)),
    ("edge-smith", "右側邊緣：兵器部", dict(p=SMITH, k=7, d=(1, 0), edge=0.93)),
    ("edge-teleport", "右側邊緣：傳送陣", dict(p=MARKET, k=5, edge=0.93)),
    ("between", "傳送陣與祭壇之間", dict(p=MARKET, other=ALTAR, k=0.8)),
]

# which side of its target the pill is on, every frame, standing 3 s and then walking past
SIDE = r'''
local p = promptAt(PATH)
local out = {}
local function sample(t)
	local a = pills()[1]
	local v = workspace.CurrentCamera:WorldToViewportPoint(spot(p))
	table.insert(out, { t, a and ((a.r[1] + a.r[3]) / 2 >= v.X and 1 or -1) or 0, a and a.text or "" })
end
local t0 = os.clock()
while os.clock() - t0 < 3 do RS.Heartbeat:Wait() sample(os.clock() - t0) end
local r = me.Character.HumanoidRootPart
local start = me.Character:GetPivot()
local right = workspace.CurrentCamera.CFrame.RightVector * Vector3.new(1, 0, 1)
local t1 = os.clock()
while os.clock() - t1 < 6 do
	RS.Heartbeat:Wait()
	me.Character:PivotTo(start + right.Unit * ((os.clock() - t1) - 3) * 2)
	sample(os.clock() - t0)
end
me.Character:PivotTo(start)
local function sum(a, b)
	local changes, last, quick, at, n, hidden, names = 0, nil, 0, -9, 0, 0, {}
	for _, s in out do
		if s[1] >= a and s[1] < b then
			n += 1
			if s[2] == 0 then hidden += 1 else
				names[s[3]] = true
				if last and s[2] ~= last then changes += 1 if s[1] - at < 0.6 then quick += 1 end at = s[1] end
				last = s[2]
			end
		end
	end
	local list = {} for k in names do table.insert(list, k) end
	return { frames = n, changes = changes, quickReversals = quick, hidden = hidden, texts = list }
end
return J({ stand = sum(0, 3), walk = sum(3, 20) })
'''
TAPAT = r'''
for _, g in me.PlayerGui.PromptUi:GetChildren() do
	if g.Visible then local t = g.Tap local c = t.AbsolutePosition + t.AbsoluteSize / 2 return J({ x = c.X, y = c.Y }) end
end
return J({})
'''


def start():
    tool("start_stop_play", is_start=True)
    r = lua(SETUP)
    viewport()
    return r


def opened():
    return lua(OPEN)["list"]


def shut(names):
    """Click the close button inside the named ScreenGuis."""
    close = lua(CLOSE, NAMES=json.dumps(json.dumps(sorted(names)))) or {}
    if close:
        try:
            mouse(dict(action="mouseButtonClick", mouse_button="left", instance_path=close["path"]))
        except RuntimeError as e:
            close["error"] = str(e)[:120]
        time.sleep(1.0)
    return close


def clear_card():
    """A roster / recruit card left open hides every pill."""
    was = opened()
    if was:
        names = {g.split(".")[0] for g in lua(GUIS)}
        return dict(was=was, close=shut(names).get("path"), left=opened())


def desktop():
    out = report["desktop"] = {"setup": start(), "scenes": {}}
    out["cardAtStart"] = clear_card()
    for name, caption, kw in SCENES:
        r = scene(**kw)
        out["scenes"][name] = r
        shot(name, "電腦版｜" + caption)
    out["side"] = {}
    for name, p, k, other in [("general", HOLD, 6, ""), ("close", HOLD, 3, ""), ("teleport", MARKET, 5, ""), ("altar", ALTAR, 5, "")]:
        scene(p=p, k=k, other=other)
        out["side"][name] = lua(SIDE, PATH=json.dumps(p, ensure_ascii=False))
    out["windows"] = {}
    for name, caption, p, k, d, how in [("armory", "兵器部", SMITH, 7, (1, 0), "E"), ("shop", "道具商店", SHOP, 4, (0, -1), "E"),
                                        ("inventory", "背包", HOLD, 6, (0, 1), "B"), ("roster", "武將名冊（祭壇）", ALTAR, 5, (0, 1), "E"),
                                        ("teleport", "傳送陣", MARKET, 5, (0, 1), "E")]:
        left = clear_card()
        r = scene(p=p, k=k, d=d)
        if name == "shop":
            for alt in [(0, 1), (1, 0), (-1, 0)]:
                if r["pills"]:
                    break
                r = scene(p=p, k=k, d=alt)
        lua(WATCH)
        before = set(lua(GUIS))
        key(dict(action="keyPress", key_code=how))
        time.sleep(1.4)
        new = sorted(set(lua(GUIS)) - before)
        row = out["windows"][name] = dict(cleared=left, before=[x["text"] for x in r["pills"]], open=opened(), during=lua(READ)["n"], new=new[:3], trig=len(lua(READ)["trig"]))
        shot("open-" + name, "電腦版｜開啟：" + caption)
        close = shut({g.split(".")[0] for g in new})
        row.update(close=close.get("path"), error=close.get("error"), openAfter=opened(), after=lua(READ)["n"])
        shot("closed-" + name, "電腦版｜關閉後：" + caption)
    clear_card()
    # release early, then hold to the end
    scene(p=HOLD, k=6)
    lua(WATCH)
    key(dict(action="keyDown", key_code="E"), dict(action="wait", wait_time_ms=600), dict(action="keyUp", key_code="E"))
    time.sleep(0.4)
    out["holdEarly"] = lua(READ)
    lua(WATCH)
    key(dict(action="keyDown", key_code="E"))
    time.sleep(0.4)
    mid = lua(READ)
    shot("hold", "電腦版｜長按 E 中（進度條）")
    time.sleep(1.8)
    key(dict(action="keyUp", key_code="E"))
    time.sleep(0.8)
    out["holdFull"] = dict(mid=mid, end=lua(READ))
    shot("holddone", "電腦版｜長按完成後")
    tool("start_stop_play", is_start=False)


def phone():
    before = lua('local s=game:GetService("StudioDeviceSimulatorService") local ok,d=pcall(function() return s:GetDeviceAsync() end) s:SetDeviceAsync("iphone_14") task.wait(1) s:SetOrientationAsync(Enum.ScreenOrientation.LandscapeRight) task.wait(1) return tostring(d)', "Edit", raw=True)
    try:
        out = report["phone"] = {"before": before, "setup": start(), "scenes": {}}
        out["cardAtStart"] = clear_card()
        for name, caption, kw in [SCENES[0], SCENES[1], SCENES[2], SCENES[4], SCENES[5], SCENES[6], SCENES[8]]:
            out["scenes"][name] = scene(**kw)
            shot("phone-" + name, "手機版 iPhone 14 橫向｜" + caption)
        tap = "LocalPlayer.PlayerGui.PromptUi.Prompt.Tap"
        for name, p, k, hold in [("tapTeleport", MARKET, 5, 0), ("tapHold", HOLD, 6, 2300)]:
            r = scene(p=p, k=k)
            lua(WATCH)
            before_gui = set(lua(GUIS))
            row = out[name] = dict(n=len(r["pills"]))
            try:
                at = lua(TAPAT)
                xy = dict(x=round(at["x"]) + 47, y=round(at["y"]))  # Studio's simulated pointer is 47 px left of the safe-area GUI
                row["at"] = xy
                if hold:
                    mouse(dict(action="mouseButtonDown", mouse_button="left", **xy), dict(action="wait", wait_time_ms=hold),
                          dict(action="mouseButtonUp", mouse_button="left"))
                else:
                    mouse(dict(action="mouseButtonClick", mouse_button="left", **xy))
            except RuntimeError as e:
                row["error"] = str(e)[:200]
            time.sleep(1.2)
            row.update(read=lua(READ), new=sorted(set(lua(GUIS)) - before_gui)[:3])
            shot("phone-" + name, "手機版｜點按之後：" + ("傳送陣" if not hold else "長按綁走"))
        tool("start_stop_play", is_start=False)
    finally:
        try:
            tool("start_stop_play", is_start=False)
        except RuntimeError:
            pass
        report["restored"] = lua('local s=game:GetService("StudioDeviceSimulatorService") s:StopSimulationAsync() task.wait(1) return tostring(s:GetDeviceAsync())', "Edit", raw=True)


def stitch():
    font = ImageFont.truetype("C:/Windows/Fonts/msjh.ttc", 22)
    cells = []
    for f, caption in shots:
        img = Image.open(f)
        img = img.resize((720, round(img.height * 720 / img.width)))
        cell = Image.new("RGB", (720, img.height + 34), (20, 20, 20))
        cell.paste(img, (0, 34))
        ImageDraw.Draw(cell).text((8, 3), caption, font=font, fill=(255, 255, 255))
        cells.append(cell)
    h = max(c.height for c in cells)
    sheet = Image.new("RGB", (1446, ((len(cells) + 1) // 2) * (h + 6)), (60, 60, 60))
    for i, c in enumerate(cells):
        sheet.paste(c, ((i % 2) * 726, (i // 2) * (h + 6)))
    sheet.save(SHOTS / "prompt-overview.png")


if __name__ == "__main__":
    want = sys.argv[1:] or ["desktop", "phone"]
    studio.connect()
    for _ in range(20):
        found = [s for s in studio.call(Counter(), "list_roblox_studios")["studios"] if s.get("file") == "lord-city.rbxl"]
        if found:
            break
        time.sleep(1)
    SID = found[0]["id"]
    HWND = window()
    if found[0]["mode"] == "Play":
        tool("start_stop_play", is_start=False)
    try:
        if "desktop" in want:
            desktop()
        if "phone" in want:
            phone()
    finally:
        if shots:
            stitch()
        (SHOTS / "qa-prompts.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
        studio.close()

    def brief(r):
        return f"vp={r['vw']:.0f}x{r['vh']:.0f} {r['input']} tgt={r['target']} pills={[(p['text'], p['r'], p['size'], p['tap'], p['hold']) for p in r['pills']]} over={r['over']} near={r['near']} def={r['defaults']}"
    for mode in ("desktop", "phone"):
        for k, v in ((report.get(mode) or {}).get("scenes") or {}).items():
            print("OWN", mode, k, "head", v["own"].get("head"), "box", v["own"]["box"], v["own"]["pills"])
    for mode in ("desktop", "phone"):
        o = report.get(mode)
        if not o:
            continue
        print("==", mode, o["setup"])
        for k, v in o["scenes"].items():
            print(k, brief(v))
        for k, v in o.items():
            if k not in ("setup", "scenes"):
                print(k, json.dumps(v, ensure_ascii=False))
    print("restored", report.get("restored"))
