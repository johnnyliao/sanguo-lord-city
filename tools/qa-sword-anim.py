"""Sword basic attack (five-cut clip) check: numbers and sheets into scratch-shots/anim-sword/.
python -B -X utf8 tools/qa-sword-anim.py [--no-shots]  (QA_STUDIO_ID; needs Pillow; lord-city.rbxl open, Rojo connected)"""
import importlib.util, json, sys, time
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "scratch-shots" / "anim-sword"
spec = importlib.util.spec_from_file_location("qaspear", ROOT / "tools" / "qa-spear-anim.py")
sa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sa)
q = sa.q
CLIENT = (ROOT / "tools" / "qa-sword-client.luau").read_text(encoding="utf-8")

# the spear pose replayer, keyed for the sword, with a front-right view and a two-hand close-up
POSE = (sa.POSE.replace('clips["spear_4"]', 'clips').replace('store = _G.qaSpear["spear_4"]', 'store = _G.qaSpear["sword"]')
        .replace('_G.qaSpear["spear_4"]', '_G.qaSpear["sword"]')
        .replace('behind = Vector3.new(0, 0, 1) }', 'behind = Vector3.new(0, 0, 1), frontside = Vector3.new(1, 0, -1).Unit }')
        .replace('local points, figure, hand = {}, {}, nil', 'local points, figure, hand, left = {}, {}, nil, nil')
        .replace('if p.Name == "RightHand" then hand = copy.CFrame.Position end', 'if p.Name == "RightHand" then hand = copy.CFrame.Position end\n\t\tif p.Name == "LeftHand" then left = copy.CFrame.Position end')
        .replace('aim, dist = hand, 1.5 / t', 'aim = (hand + left) / 2\n\tdist = math.max((hand - left).Magnitude / 2 + 0.9, 1.3) / t'))

SERVER_SETUP = r'''
P:SetAttribute("DebugFieldWeapon", "sword")
task.wait(1)
shield(true)
workspace:SetAttribute("DevClearBandits", true)
_G.swErr = {}
game:GetService("LogService").MessageOut:Connect(function(m, t) if t == Enum.MessageType.MessageError then table.insert(_G.swErr, m:sub(1, 160)) end end)
_G.swReq = {}
game.ReplicatedStorage.FieldNet.Attack.OnServerEvent:Connect(function() table.insert(_G.swReq, workspace:GetServerTimeNow()) end)
return "ok " .. tostring(P:GetAttribute("FieldWeapon")) .. " held " .. tostring(P.Character:GetAttribute("FieldWeapon"))
'''
SERVER_REQ = r'''return game:GetService("HttpService"):JSONEncode({ req = _G.swReq, errors = _G.swErr })'''
# one bandit 4 studs ahead, put back after every hit; per hit: damage, seconds after the request, peak speed and travel in 0.3 s
SERVER_HITS = r'''
shield(true)
local list = spawn(1)
local m = list[1]
local h, r = m:FindFirstChildOfClass("Humanoid"), m.HumanoidRootPart
h.WalkSpeed = 0 h.MaxHealth = 1e6 h.Health = 1e6
local home = CFrame.lookAt(Vector3.new(S.X, r.Position.Y, S.Z - 4), Vector3.new(S.X, r.Position.Y, S.Z))
local function back() m:PivotTo(home * r.CFrame:ToObjectSpace(m:GetPivot())) r.AssemblyLinearVelocity = Vector3.zero end
back()
_G.swHits = {}
local last, req = h.Health, {}
game.ReplicatedStorage.FieldNet.Attack.OnServerEvent:Connect(function() table.insert(req, os.clock()) end)
h.HealthChanged:Connect(function(v)
	if v < last then
		local e = { dmg = last - v, after = req[#req] and math.floor((os.clock() - req[#req]) * 1000) / 1000, speed = 0, travel = 0, at = os.clock() }
		table.insert(_G.swHits, e)
		local from = r.Position
		task.spawn(function()
			local t = os.clock()
			while os.clock() - t < 0.26 do
				game:GetService("RunService").Heartbeat:Wait()
				local vv = r.AssemblyLinearVelocity
				e.speed = math.max(e.speed, math.floor(Vector3.new(vv.X, 0, vv.Z).Magnitude * 10) / 10)
				local d = (r.Position - from) * Vector3.new(1, 0, 1)
				e.travel = math.max(e.travel, math.floor(d.Magnitude * 100) / 100)
			end
			back()
		end)
	end
	last = v
end)
return "bandit ready " .. tostring(r.Anchored)
'''
SERVER_HITS_READ = r'''workspace:SetAttribute("DevClearBandits", true) return game:GetService("HttpService"):JSONEncode(_G.swHits)'''
SERVER_ARM = r'''
local n = 0
local c
c = game.ReplicatedStorage.FieldNet.Attack.OnServerEvent:Connect(function()
	n += 1
	if n == 1 then task.delay(0.1, function() P:SetAttribute("DebugFieldWeapon", "spear") end) task.delay(2, function() P:SetAttribute("DebugFieldWeapon", "sword") end) end
	if n == 3 then c:Disconnect() task.delay(0.1, function() local f = P.Character:FindFirstChild("QaShield") if f then f:Destroy() end P.Character.Humanoid.Health = 0 end) end
end)
P.Character.Humanoid.MaxHealth = 1e6 P.Character.Humanoid.Health = 1e6
return "armed"
'''


def client(step):
    return q.get(CLIENT.replace("STEPV", json.dumps(step)))


def main():
    shots = "--no-shots" not in sys.argv
    OUT.mkdir(parents=True, exist_ok=True)
    q.studio.timeout = 240
    q.studio.connect()
    found = q.find()
    q.SID = found["id"]
    q.HWND = q.window()
    if found["mode"] == "Play":
        raise SystemExit("Studio is already in Play: stop it first")
    report = {}
    q.tool("start_stop_play", is_start=True)
    try:
        time.sleep(4)
        q.get("task.wait(3)\n" + q.SETUP)
        report["p1"] = q.tool("execute_luau", datamodel_type="Server", code=(ROOT / "tools" / "qa-p1.luau").read_text(encoding="utf-8"))[:600]
        report["server"] = q.lua(SERVER_SETUP, "Server")
        time.sleep(3)
        report["setup"] = client("setup")
        print("SETUP", json.dumps(report["setup"]), flush=True)
        client_run = client("scenes")
        report["run"] = client_run
        req = q.get(SERVER_REQ, "Server")
        a = report["analyze"] = client("analyze")
        for c in a["contacts"]:
            before = [x for x in req["req"] if x <= c["st"]]
            c["afterRequest"] = round(c["st"] - before[-1], 3) if before else None
        report["requestGaps"] = [round(b - a_, 3) for a_, b in zip(req["req"], req["req"][1:]) if b - a_ < 0.6]
        if shots:
            take(report)
        q.lua(SERVER_HITS, "Server")
        report["clientHits"] = client("hits")
        report["serverHits"] = q.get(SERVER_HITS_READ, "Server")
        q.lua(SERVER_ARM, "Server")
        report["interrupt"] = client("interrupt")
        report["serverErrors"] = q.get(SERVER_REQ, "Server")["errors"]
        report["console"] = q.tool("get_console_output")[-3000:]
    finally:
        (OUT / "probe.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
        q.tool("start_stop_play", is_start=False)
        q.studio.close()
    a = report["analyze"]
    for k in ["p1", "run", "requestGaps", "clientHits", "serverHits", "interrupt", "serverErrors"]:
        print(k, json.dumps(report.get(k), ensure_ascii=False))
    for k, v in a.items():
        if k != "trace":
            print(k, json.dumps(v, ensure_ascii=False))
    print("shots", report.get("shots"))


def take(report):
    a = report["analyze"]
    q.viewport()
    ground = a["ground"]
    views = {"frontside": "前側", "side": "側面", "behind": "背面"}
    small, outside = [9999], []

    def pose(mode, view, indices):
        r = q.get(POSE.replace("CLIPV", '"a"').replace("VIEWV", json.dumps(view)).replace("MODEV", json.dumps(mode))
                  .replace("LISTV", json.dumps(json.dumps(indices))).replace("GROUNDV", str(ground)))
        return q.grab(), r

    def fitted(img, r, tag):
        w, h = img.size
        x0, y0, x1, y1 = r["all"]
        if not (x0 >= 0 and y0 >= 0 and x1 <= 1 and y1 <= 1):
            outside.append(tag)
        box = (max(0, int(x0 * w) - 14), max(0, int(y0 * h) - 14), min(w, int(x1 * w) + 14), min(h, int(y1 * h) + 14))
        fig = (r["figure"][3] - r["figure"][1]) * h
        k = max(1, 340 / fig)
        small.append(round(fig * k))
        out = img.crop(box)
        return out.resize((round(out.width * k), round(out.height * k)), Image.LANCZOS)

    ghost, sheet, hands = [], [], []
    for p in a["picks"]:
        cut = p["cut"]
        for view, name in views.items():
            cells = [fitted(*pose("one", view, [i]), f"cut{cut}-{view}-{n}") for n, i in enumerate(p["i"])]
            sheet.append((f"第 {cut} 刀 {name}：蓄力 / 命中 / 收勢（列 {p['rows']}）", cells))
            ghost.append((f"第 {cut} 刀 {name}（疊影）", fitted(*pose("ghost", view, p["i"]), f"ghost{cut}-{view}")))
        row = []
        for view in ["frontside", "side", "behind"]:
            img, _ = pose("hand", view, [p["i"][1]])
            w, h = img.size
            row.append(img.crop(((w - h) // 2, 0, (w + h) // 2, h)).resize((500, 500), Image.LANCZOS))
        hands.append((f"第 {cut} 刀命中 雙手：前側 / 側面 / 背面", row))
    q.lua('workspace.QaPose:Destroy() run:UnbindFromRenderStep("QaCam") workspace.CurrentCamera.CameraType = Enum.CameraType.Custom return 1')
    font = ImageFont.truetype("C:/Windows/Fonts/msjh.ttc", 22)

    def stack(rows, path):
        width = max(max(sum(c.width + 4 for c in cells), 640) for _, cells in rows)
        height = sum(max(c.height for c in cells) + 34 for _, cells in rows)
        page = Image.new("RGB", (width, height), (25, 25, 25))
        draw = ImageDraw.Draw(page)
        y = 0
        for caption, cells in rows:
            draw.text((8, y + 2), caption, font=font, fill=(255, 230, 150))
            x = 0
            for c in cells:
                page.paste(c, (x, y + 30))
                x += c.width + 4
            y += max(c.height for c in cells) + 34
        page.save(path)

    stack(sheet, OUT / "sheet.png")
    stack([(" | ".join(t for t, _ in ghost[i:i + 3]), [im for _, im in ghost[i:i + 3]]) for i in range(0, len(ghost), 3)], OUT / "ghost.png")
    stack(hands, OUT / "hands.png")
    report["shots"] = dict(minFigurePx=min(small), outside=outside, dir=str(OUT))


if __name__ == "__main__":
    main()
