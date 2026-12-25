"""Stroke timing of the spear sweep arcs against the damage, then the hit sheets again (stroke 4 large).

python -B -X utf8 tools/qa-stroke4.py [timing|shots]   (same needs as qa-looks.py)"""
import importlib.util, json, statistics, sys
from pathlib import Path

spec = importlib.util.spec_from_file_location("qalooks", Path(__file__).with_name("qa-looks.py"))
q = importlib.util.module_from_spec(spec)
spec.loader.exec_module(q)

# head of each sweep arc (0..1) read from the thin edge layer, told apart by its height round the lord
HEADS = r'''
local ARC = { { 80, -80, 0.5, 1.1, -0.7 }, { -80, 80, 0.2, 1.3, 0.7 }, { 85, -75, -0.5, 1.4, -0.4 }, { -80, 85, 0.5, 1, 1.1 } }
local heads = {}
local function headSample()
	local r = root()
	local f = r.CFrame.LookVector * Vector3.new(1, 0, 1)
	f = f.Unit
	local right = f:Cross(Vector3.yAxis)
	local out, any = {}, false
	for b in arcBeams do
		if b.Enabled and math.abs(b.LightEmission - 0.75) < 0.01 and b.Attachment0 and b.Attachment1 then
			local ends = {}
			for _, a in { b.Attachment0, b.Attachment1 } do
				local rel = a.WorldPosition - r.Position
				local x, z = rel:Dot(right), rel:Dot(f)
				table.insert(ends, { az = math.atan2(x, z), y = rel.Y, rad = math.sqrt(x * x + z * z) })
			end
			local found, count = nil, 0
			for n, d in ARC do
				local ok = true
				for _, e in ends do
					if math.abs(d[3] + d[4] * math.cos(e.az) + d[5] * math.sin(e.az) - e.y) > 0.12 then ok = false end
				end
				if ok then found, count = n, count + 1 end
			end
			if count == 1 then
				local d = ARC[found]
				for _, e in ends do
					local s = (math.deg(e.az) - d[1]) / (d[2] - d[1])
					if s >= -0.05 and s <= 1.05 then out[tostring(found)] = math.max(out[tostring(found)] or 0, s) any = true end
				end
			end
		end
	end
	if any then table.insert(heads, { t = ms(), h = out }) end
end
local arcConn = run.Heartbeat:Connect(function()
	headSample()
'''
CODE = q.COMBO.replace("local arcConn = run.Heartbeat:Connect(function()\n", HEADS, 1).replace("return J({ widths = widths,", "return J({ heads = heads, widths = widths,")
assert CODE.count("headSample()") == 2 and "heads = heads" in CODE
# head share at the clip frame of the contact: 1-(1-x)^1.7, x=(contact-at)/(done-at)
CONTACT = {n: 1 - (1 - (c - a) / (d - a)) ** 1.7 for n, (a, c, d) in enumerate([(8.7, 9.7, 11.3), (18.6, 20.8, 21.2), (25, 27.6, 28), (34.7, 36.6, 37.2)], 1)}


def timing():
    out = {}
    follow = q.report["setup"]["follow"]
    for arm in ("spear_1", "spear_4"):
        q.lua('workspace:SetAttribute("SpearLook", "thunder") return 1')
        q.equip(arm)
        for crowd in (1, 6):
            rows = {n: [] for n in CONTACT}
            fps = []
            for rep in range(5):
                q.lua("shield(true) place(spawn(1), {{0,-7.5}}) return 1" if crowd == 1 else f"shield(true) place(spawn({crowd}), cluster({crowd})) return 1", "Server")
                d = q.get(CODE, OLD="false", ALLVIEW="4", STROKES="4", DISTV=str(follow[0]), HEIGHTV=str(follow[1]), FOVV=str(follow[2]))
                fps.append((round(d["avgFps"]), round(d["minFps"])))
                for n in CONTACT:
                    hit = [h["t"] for h in d["hits"] if h["s"] == n]
                    if not hit:
                        rows[n].append(None)
                        continue
                    t0 = hit[0]
                    s = [(x["t"] - t0, x["h"][str(n)]) for x in d["heads"] if str(n) in x["h"] and -350 < x["t"] - t0 < 500]
                    first = lambda v: next((t for t, h in s if h >= v - 0.005), None)
                    rows[n].append(dict(start=first(0.02), half=first(0.5), contact=first(CONTACT[n]), done=first(0.96), at50=round(max([h for t, h in s if t <= 50] or [0]), 2), max=round(max([h for t, h in s] or [0]), 2), series=[(t, round(h, 2)) for t, h in s]))
            key = f"{arm}x{crowd}"
            out[key] = dict(fps=fps, rows=rows)
            for n, r in rows.items():
                line = {k: [x and x[k] for x in r] for k in ("start", "half", "contact", "done", "at50", "max")}
                if n == 3:
                    print("series3", json.dumps([x["series"][:16] for x in r if x][:2], separators=(",", ":")))
                print(key, "stroke", n, json.dumps(line, separators=(",", ":")), flush=True)
            print(key, "fps avg/min", fps, flush=True)
    q.lua('workspace:SetAttribute("SpearLook", nil) return 1')
    q.report["timing"] = out


def shots():
    kept = {}
    sheet = q.sheet

    def spy(path, rows, width, cols=None):
        if path.name == "hitmark-overview4.png":
            kept.update({c: im for row in rows for c, im in row})
        sheet(path, rows, width, cols)
    q.sheet = spy
    q.run_hits()
    q.sheet = sheet
    sheet(q.SHOTS / "arc4-close.png", [[(f"紅階槍 {n} 第4招", kept.get(f"紅階槍 {n} 第4招（平常視角）")) for n in ("雷電", "火焰")]], 900)


what = sys.argv[1] if len(sys.argv) > 1 else "all"
q.run_probe = lambda: [fn() for name, fn in (("timing", timing), ("shots", shots)) if what in ("all", name)]
sys.argv = [sys.argv[0], "probe"]
q.main()
