"""Motion check of a lord spear (default spear_4, spear_1 as the reference): per-frame numbers, ghost and contact sheets.

python -B -X utf8 tools/qa-spear-anim.py   (needs Pillow; lord-city.rbxl open in Edit, Rojo connected, Studio not minimised)
Output: scratch-shots/anim-spear4/{probe.json,ghost.png,sheet.png}. Poses are replayed from the sampled part CFrames
on frozen copies in the sky (classic clothing and effects are not copied)."""
import importlib.util, json, time
from collections import Counter
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "scratch-shots" / "anim-spear4"
spec = importlib.util.spec_from_file_location("qalooks", ROOT / "tools" / "qa-looks.py")
q = importlib.util.module_from_spec(spec)
# qa-looks.py ends with a bare main() call, so it is loaded without that last line.
q.__file__ = spec.origin
exec(compile(Path(spec.origin).read_text(encoding="utf-8").rstrip().removesuffix("main()").rstrip().removesuffix('if __name__ == "__main__":'), spec.origin, "exec"), q.__dict__)

CLIPS = ["idle", "walk", "stroke1", "stroke2", "stroke3", "stroke4", "stroke5", "ultimate"]
VIEWS = ["front", "side", "behind"]
NAMES = {"front": "正面", "side": "側面", "behind": "背面"}

SAMPLE = r'''
toStand()
run:UnbindFromRenderStep("QaCam")
workspace.CurrentCamera.CameraType = Enum.CameraType.Custom
task.wait(2.5)
local ch = char()
local hum = ch:FindFirstChildOfClass("Humanoid")
local hr = root()
local weapon = ch:WaitForChild("Weapon")
local parts = {}
for _, d in ch:GetDescendants() do
	if d:IsA("BasePart") and d.Transparency < 0.95 then table.insert(parts, d) end
end
local ground = hr.Position.Y - hum.HipHeight - hr.Size.Y / 2
local BODY = { "Head", "UpperTorso", "LowerTorso", "LeftUpperLeg", "LeftLowerLeg", "LeftFoot", "RightUpperLeg", "RightLowerLeg", "RightFoot" }
local ALL = { "Head", "UpperTorso", "LowerTorso", "LeftUpperLeg", "LeftLowerLeg", "LeftFoot", "RightUpperLeg", "RightLowerLeg", "RightFoot",
	"LeftUpperArm", "LeftLowerArm", "LeftHand", "RightUpperArm", "RightLowerArm", "RightHand" }
local function grip(name)
	local h = ch:FindFirstChild(name .. "Hand")
	local a = h:FindFirstChild(name .. "GripAttachment")
	return a and a.WorldPosition or h.Position
end
local function segDist(p, a, b)
	local ab = b - a
	local t = math.clamp((p - a):Dot(ab) / ab:Dot(ab), 0, 1)
	return (p - (a + ab * t)).Magnitude
end
_G.qaSpear = _G.qaSpear or {}
local store = { parts = parts, clips = {} }
_G.qaSpear[ARMV] = store
local clip
local function begin(name) clip = { name = name, frames = {}, render = {}, t0 = os.clock() } store.clips[name] = clip end
run:UnbindFromRenderStep("QaGrip")
run:BindToRenderStep("QaGrip", Enum.RenderPriority.Last.Value + 1, function()
	if not clip then return end
	local tip, butt = geo()
	if tip then table.insert(clip.render, segDist(grip("Right"), butt, tip)) end
end)
if _G.qaConn then _G.qaConn:Disconnect() end
_G.qaConn = run.Heartbeat:Connect(function()
	if not clip then return end
	local tip, butt = geo()
	if not tip then return end
	local f = { t = os.clock(), root = hr.CFrame, tip = tip, butt = butt, weapon = weapon.PrimaryPart.CFrame,
		gr = grip("Right"), gl = grip("Left"), right = segDist(grip("Right"), butt, tip), left = segDist(grip("Left"), butt, tip), body = {}, size = {}, cf = {} }
	for _, n in ALL do local p = ch:FindFirstChild(n) f.body[n] = p.CFrame f.size[n] = p.Size end
	for i, p in parts do f.cf[i] = p.CFrame end
	table.insert(clip.frames, f)
end)
begin("idle") task.wait(2)
toStand() task.wait(0.3)
begin("walk")
hum:MoveTo(hr.Position + Vector3.new(0, 0, -40))
task.wait(1.6)
clip = nil
hum:MoveTo(hr.Position) toStand() task.wait(2)
local cd = { 12 / 30, 11 / 30, 12 / 30, 11 / 30, 1.4 }
local marks = {}
for i = 1, 5 do
	begin("stroke" .. i)
	attack:Fire(true) task.wait() attack:Fire(false)
	local wait = i < 5 and COOL[i] or 1.8
	task.wait(wait)
	clip = nil
end
toStand() task.wait(2.5)
begin("ultimate")
rs.FieldCombat.Ultimate:Fire(true) task.wait() rs.FieldCombat.Ultimate:Fire(false)
task.wait(6)
clip = nil
_G.qaConn:Disconnect()
run:UnbindFromRenderStep("QaGrip")

-- The spear is placed in RenderStepped from the hand of the Heartbeat before: hand and body of frame k belong to the spear of k+1.
local raw = {}
for name, c in store.clips do
	local paired, rm, sm = {}, 0, 0
	for _, f in c.frames do rm = math.max(rm, f.right) end
	for _, v in c.render do sm = math.max(sm, v) end
	for k = 1, #c.frames - 1 do
		local a, b = c.frames[k], c.frames[k + 1]
		local g = table.clone(a)
		g.tip, g.butt, g.weapon = b.tip, b.butt, b.weapon
		g.cf = table.clone(a.cf)
		for i, p in parts do if p:IsDescendantOf(weapon) then g.cf[i] = b.cf[i] end end
		g.right = segDist(a.gr, b.butt, b.tip)
		g.left = segDist(a.gl, b.butt, b.tip)
		paired[k] = g
	end
	c.frames = paired
	raw[name] = { unpaired = math.floor(rm * 100) / 100, renderLast = math.floor(sm * 100) / 100 }
end

local out = { raw = raw, speed = hum.WalkSpeed, ground = ground, parts = #parts, clips = {} }
for name, c in store.clips do
	local r = { frames = #c.frames, rightMax = 0, leftMax = 0, leftMin = 99, tipMin = 99, buttMin = 99, pen = {}, slide = 0, slideMax = 0, slideFrames = 0, jumps = {}, jumpCount = 0 }
	local prev
	for k, f in c.frames do
		r.rightMax = math.max(r.rightMax, f.right)
		r.leftMax = math.max(r.leftMax, f.left)
		r.leftMin = math.min(r.leftMin, f.left)
		r.tipMin = math.min(r.tipMin, f.tip.Y - ground)
		r.buttMin = math.min(r.buttMin, f.butt.Y - ground)
		local len = (f.tip - f.butt).Magnitude
		local n = math.ceil(len / 0.1)
		for _, bn in BODY do
			local cf, half = f.body[bn], f.size[bn] / 2
			local deep = 0
			for i = 0, n do
				local p = cf:PointToObjectSpace(f.butt:Lerp(f.tip, i / n))
				deep = math.max(deep, math.min(half.X - math.abs(p.X), half.Y - math.abs(p.Y), half.Z - math.abs(p.Z)))
			end
			if deep > 0.05 then
				local e = r.pen[bn] or { max = 0, frames = 0, at = 0 }
				e.frames += 1
				if deep > e.max then e.max = deep e.at = k end
				r.pen[bn] = e
			end
		end
		if prev then
			local dt = math.max(f.t - prev.t, 1 / 240)
			local moved = (f.root.Position - prev.root.Position) * Vector3.new(1, 0, 1)
			if moved.Magnitude / dt < 0.5 then
				for _, foot in { "LeftFoot", "RightFoot" } do
					local low = f.body[foot].Position.Y - f.size[foot].Y / 2 - ground
					local d = ((f.body[foot].Position - prev.body[foot].Position) * Vector3.new(1, 0, 1)).Magnitude
					if low < 0.2 and d > 0.02 then r.slide += d r.slideMax = math.max(r.slideMax, d) r.slideFrames += 1 end
				end
			end
			local scale = math.min(1, (1 / 60) / dt)
			local function turn(label, a, b)
				local _, ang = (a:ToObjectSpace(b)):ToAxisAngle()
				local deg = math.deg(math.abs(ang))
				if deg > 180 then deg = 360 - deg end
				deg *= scale
				if not r.jumps[label] or deg > r.jumps[label][1] then r.jumps[label] = { deg, k } end
				if deg > 35 then r.jumpCount += 1 end
			end
			for _, bn in ALL do turn(bn, prev.root:ToObjectSpace(prev.body[bn]), f.root:ToObjectSpace(f.body[bn])) end
			turn("Spear", prev.root:ToObjectSpace(prev.weapon), f.root:ToObjectSpace(f.weapon))
		end
		prev = f
	end
	local t0, worst = c.t0, { d = 0, k = 1 }
	for k, f in c.frames do
		if (name ~= "ultimate" or f.t - t0 <= 20 / 30 + 0.02) and f.right > worst.d then worst = { d = f.right, k = k } end
	end
	r.handAt, r.handMax = worst.k, worst.d
	r.handClipFrame = math.floor((c.frames[worst.k].t - t0) * 30 * 10 + 0.5) / 10
	-- keep the three largest turns
	local list = {}
	for k, v in r.jumps do table.insert(list, { k, math.floor(v[1]), v[2] }) end
	table.sort(list, function(a, b) return a[2] > b[2] end)
	r.jumps = { list[1], list[2], list[3] }
	for k, v in r do if type(v) == "number" then r[k] = math.floor(v * 100 + 0.5) / 100 end end
	for _, e in r.pen do e.max = math.floor(e.max * 100) / 100 end
	out.clips[name] = r
end
local tip, butt = geo()
out.length = (tip - butt).Magnitude
return J(out)
'''

# MODE "one": pose INDEXV alone, fitted. "ghost": the poses in LISTV on one spot. "hand": close-up of the right hand.
POSE = r'''
local store = _G.qaSpear["spear_4"]
local c = store.clips[CLIPV]
local old = workspace:FindFirstChild("QaPose") if old then old:Destroy() end
local folder = Instance.new("Folder") folder.Name = "QaPose" folder.Parent = workspace
local mode = MODEV
local list = Http:JSONDecode(LISTV)
local base = Vector3.new(300, 500, 300)
-- the lord faces -Z
local dirs = { front = Vector3.new(0, 0, -1), side = Vector3.new(1, 0, 0), behind = Vector3.new(0, 0, 1) }
local d = dirs[VIEWV]
local right = (-d):Cross(Vector3.yAxis)
local ground = GROUNDV
local first = c.frames[1].root.Position
local points, figure, hand = {}, {}, nil
for i, index in list do
	local f = c.frames[index]
	local origin = Vector3.new(first.X, ground, first.Z)
	if CLIPV == "walk" then origin = Vector3.new(f.root.Position.X, ground, f.root.Position.Z) end
	local shift = base - origin
	for k, p in store.parts do
		local copy = p:Clone()
		for _, x in copy:GetDescendants() do
			if not (x:IsA("SpecialMesh") or x:IsA("SurfaceAppearance") or x:IsA("Decal") or x:IsA("Texture")) then x:Destroy() end
		end
		copy.Anchored = true copy.CanCollide = false copy.CanQuery = false
		copy.CFrame = f.cf[k] + shift
		if mode == "ghost" and i < #list then copy.Transparency = math.max(copy.Transparency, 0.85 - 0.09 * i) end
		copy.Parent = folder
		if p.Name == "RightHand" then hand = copy.CFrame.Position end
	end
	table.insert(points, f.tip + shift) table.insert(points, f.butt + shift)
	for n, cf in f.body do
		local half = f.size[n] / 2
		for j = 0, 7 do
			local q = cf * Vector3.new(j % 2 == 0 and half.X or -half.X, (j // 2) % 2 == 0 and half.Y or -half.Y, j < 4 and half.Z or -half.Z) + shift
			table.insert(points, q) table.insert(figure, q)
		end
	end
end
local floor = Instance.new("Part") floor.Anchored = true floor.Size = Vector3.new(40, 0.1, 40) floor.Position = base - Vector3.new(0, 0.06, 0)
floor.Color = Color3.fromRGB(70, 90, 70) floor.Material = Enum.Material.SmoothPlastic floor.Transparency = 0.35 floor.Parent = folder
local cs = workspace.CurrentCamera.ViewportSize
local fov = 20
local t = math.tan(math.rad(fov / 2))
local aim, dist
if mode == "hand" then
	aim, dist = hand, 1.5 / t
else
	local x0, x1, y0, y1 = 1e9, -1e9, 1e9, -1e9
	for _, q in points do
		local x, y = (q - base):Dot(right), q.Y - base.Y
		x0, x1, y0, y1 = math.min(x0, x), math.max(x1, x), math.min(y0, y), math.max(y1, y)
	end
	aim = base + right * ((x0 + x1) / 2) + Vector3.new(0, (y0 + y1) / 2, 0)
	dist = math.max((x1 - x0) / 2 / (t * cs.X / cs.Y), (y1 - y0) / 2 / t) * 1.12 + 2
	local near = 0 for _, q in points do near = math.max(near, (q - base):Dot(d)) end
	dist += near
end
cam(function() return CFrame.lookAt(aim + d * dist, aim) end, fov)
task.wait(0.35)
local cur = workspace.CurrentCamera
local function box(list_)
	local x0, x1, y0, y1 = 9, -9, 9, -9
	for _, q in list_ do
		local v = cur:WorldToViewportPoint(q)
		local x, y = v.X / cs.X, v.Y / cs.Y
		x0, x1, y0, y1 = math.min(x0, x), math.max(x1, x), math.min(y0, y), math.max(y1, y)
	end
	return { x0, y0, x1, y1 }
end
return J({ all = box(points), figure = box(figure) })
'''


def equip(arm):
    return q.get(q.EQUIP.replace("ARM", json.dumps(arm)))


STILL = r'''
toStand()
cam(function()
	local h = char().RightHand.Position
	local c = root().CFrame
	return CFrame.lookAt(h + c.LookVector * 3 + c.RightVector * 2 + Vector3.new(0, 1.2, 0), h)
end, 40)
task.wait(1.5)
local rows = {}
local t0 = os.clock()
local conn = run.Heartbeat:Connect(function()
	local tip = geo()
	if tip then table.insert(rows, { t = ms(), s = os.clock() - t0, p = root().CFrame:PointToObjectSpace(tip) }) end
end)
attack:Fire(true)
task.wait(2.1)
attack:Fire(false)
task.wait(0.8)
conn:Disconnect()
local out = {}
for name, w in { stroke1 = { 0, 0.42 }, stroke5 = { 46 / 30, 46 / 30 + 0.9 } } do
	local best = { v = 0 }
	for i = 2, #rows do
		local a, b = rows[i - 1], rows[i]
		if b.s >= w[1] and b.s <= w[2] then
			local v = (b.p - a.p).Magnitude / math.max(b.s - a.s, 1 / 240)
			if v > best.v then best = { v = v, t = b.t, s = b.s } end
		end
	end
	out[name] = best
end
run:UnbindFromRenderStep("QaCam")
workspace.CurrentCamera.CameraType = Enum.CameraType.Custom
return J(out)
'''


def stills():
    with q.Film() as film:
        got = q.get(STILL)
    for name, best in got.items():
        t, im = film.at(best["t"] + 16)
        w, h = im.size
        im.crop(((w - h) // 2, 0, (w + h) // 2, h)).resize((900, 900), Image.LANCZOS).save(OUT / f"still-{name}.png")
        print("STILL", name, "speed", round(best["v"]), "at", round(best["s"], 2), "off", round(t - best["t"]), flush=True)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    q.studio.connect()
    found = q.find()
    q.SID = found["id"]
    q.HWND = q.window()
    if found["mode"] == "Play":
        q.tool("start_stop_play", is_start=False)
    report, ghosts, sheets = {}, {}, {}
    q.tool("start_stop_play", is_start=True)
    try:
        time.sleep(4)
        report["setup"] = q.get("task.wait(3)\n" + q.SETUP)
        q.viewport()
        for arm in ["spear_4", "spear_1"]:
            report.setdefault("equip", []).append(equip(arm))
            row = report[arm] = q.get(SAMPLE.replace("ARMV", json.dumps(arm)).replace("COOL", "cd"))
            print(arm, "equipped", report["equip"][-1], "length", row["length"], flush=True)
            print(arm, "RAW", json.dumps(row["raw"]), flush=True)
            if arm == "spear_4":
                stills()
        ground = report["spear_4"]["ground"]
        times = q.get('''local out = {} for n, c in _G.qaSpear["spear_4"].clips do local t = {} for i, f in c.frames do t[i] = math.floor((f.t - c.t0) * 1000) end out[n] = t end return J(out)''')

        def pose(clip, view, mode, indices):
            r = q.get(POSE.replace("CLIPV", json.dumps(clip)).replace("VIEWV", json.dumps(view)).replace("MODEV", json.dumps(mode))
                      .replace("LISTV", json.dumps(json.dumps(indices))).replace("GROUNDV", str(ground)))
            return q.grab(), r

        def fitted(img, r):
            """Crop to the pose (tip included) and scale so that the figure is at least 360 px high."""
            w, h = img.size
            x0, y0, x1, y1 = r["all"]
            box = (max(0, int(x0 * w) - 14), max(0, int(y0 * h) - 14), min(w, int(x1 * w) + 14), min(h, int(y1 * h) + 14))
            fig = (r["figure"][3] - r["figure"][1]) * h
            k = max(1, 360 / fig)
            out = img.crop(box)
            out = out.resize((round(out.width * k), round(out.height * k)), Image.LANCZOS)
            inside = x0 >= 0 and y0 >= 0 and x1 <= 1 and y1 <= 1
            return out, round(fig * k), inside

        picks, small, outside = {}, 9999, 0
        for clip in CLIPS:
            t = times[clip]
            if clip == "ultimate":  # clip frames 0..20, every second one
                indices = [1 + min(range(len(t)), key=lambda i: abs(t[i] - f / 30 * 1000)) for f in range(0, 21, 2)]
                ghost = indices[::2]
            else:
                last = int(len(t) * (0.75 if clip == "stroke5" else 1))
                indices = [1 + round(i * (last - 1) / 7) for i in range(8)]
                ghost = [1 + round(i * (last - 1) / 5) for i in range(6)]
            picks[clip] = indices
            for view in VIEWS:
                for mode, store, lists in [("ghost", ghosts, [ghost]), ("one", sheets, [[i] for i in indices])]:
                    cells = []
                    for one in lists:
                        cell, fig, inside = fitted(*pose(clip, view, mode, one))
                        small, outside = min(small, fig), outside + (not inside)
                        cells.append(cell)
                    store[clip, view] = cells
        hands = []
        for clip in ["stroke1", "stroke5", "ultimate"]:
            r = report["spear_4"]["clips"][clip]
            row = []
            for view in ["front", "side"]:
                img, _ = pose(clip, view, "hand", [r["handAt"]])
                w, h = img.size
                side = int(h * 0.9)
                row.append(img.crop(((w - side) // 2, (h - side) // 2, (w + side) // 2, (h + side) // 2)).resize((600, 600), Image.LANCZOS))
            hands.append((f"spear_4 {clip} 右手離槍最大 {r['handMax']} 格（clip 影格 {r['handClipFrame']}）  左：正面  右：側面", row))
        report["sheet"] = dict(minFigurePx=small, outsideFrame=outside, picks=picks)
        q.lua('workspace.QaPose:Destroy() run:UnbindFromRenderStep("QaCam") return 1')
    finally:
        q.tool("start_stop_play", is_start=False)
        q.studio.close()
    (OUT / "probe.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    font = next((ImageFont.truetype(p, 24) for p in ["C:/Windows/Fonts/msjh.ttc", "/System/Library/Fonts/PingFang.ttc", "/System/Library/Fonts/STHeiti Medium.ttc"] if Path(p).exists()), ImageFont.load_default())

    def stack(rows, path):
        width = max(sum(c.width + 4 for c in cells) for _, cells in rows)
        height = sum(max(c.height for c in cells) + 36 for _, cells in rows)
        page = Image.new("RGB", (width, height), (25, 25, 25))
        draw = ImageDraw.Draw(page)
        y = 0
        for caption, cells in rows:
            draw.text((8, y + 2), caption, font=font, fill=(255, 230, 150))
            x = 0
            for c in cells:
                page.paste(c, (x, y + 34))
                x += c.width + 4
            y += max(c.height for c in cells) + 36
        page.save(path)
        print("sheet", path, page.size)

    stack([(f"spear_4 {c} {NAMES[v]}（8 格，由左到右）" if c != "ultimate" else f"spear_4 大招起手 {NAMES[v]}（clip 影格 0,2,...,20）", sheets[c, v]) for c in CLIPS for v in VIEWS], OUT / "sheet.png")
    flat = [(f"spear_4 {c} {NAMES[v]}（疊影）", ghosts[c, v][0]) for c in CLIPS for v in VIEWS]
    stack([(" ｜ ".join(t for t, _ in flat[i:i + 3]), [im for _, im in flat[i:i + 3]]) for i in range(0, len(flat), 3)], OUT / "ghost.png")
    stack(hands, OUT / "hands.png")
    print("figure px min", report["sheet"]["minFigurePx"], "poses with something outside the frame", report["sheet"]["outsideFrame"])
    for arm in ["spear_4", "spear_1"]:
        print("HAND", arm, {c: [report[arm]["clips"][c]["handMax"], report[arm]["clips"][c]["handClipFrame"]] for c in CLIPS})

    for arm in ["spear_4", "spear_1"]:
        o = report[arm]
        print("==", arm, "ground", round(o["ground"], 2), "speed", o["speed"], "len", round(o["length"], 2))
        for clip in CLIPS:
            r = o["clips"][clip]
            pen = {k: [v["max"], v["frames"]] for k, v in (r["pen"] or {}).items()} if isinstance(r["pen"], dict) else {}
            print(clip, f"n={r['frames']} R={r['rightMax']} L={r['leftMin']}~{r['leftMax']} tip={r['tipMin']} butt={r['buttMin']} slide={r['slide']}/{r['slideFrames']}f max={r['slideMax']} jumpN={r['jumpCount']} top={r['jumps'][:2]} pen={pen}")


if __name__ == "__main__":
    main()
