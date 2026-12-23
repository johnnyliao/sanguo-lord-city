"""python -B tools/qa-storm-measure.py [modes...]：一輪 Play 量一瞬千斬（刀弧、重斬、左腳、fps、殘留、連段）。"""
import sys, time
from collections import Counter
from pathlib import Path
from qa_studio import Studio

ROOT = Path(__file__).resolve().parent.parent
s = Studio(timeout=600)
s.connect()


def call(name, **a):
    c = next(c for c in s.call(Counter(), "list_roblox_studios")["studios"] if c.get("file") == "lord-city.rbxl")
    if name == "mode":
        return c.get("mode")
    return s.rpc("tools/call", dict(name=name, arguments=dict(studio_id=c["id"], **a)))["content"][0]["text"]


def lua(code, kind="Client"):
    return call("execute_luau", datamodel_type=kind, code=code)


pose = (ROOT / "tools/qa-storm-pose.luau").read_text(encoding="utf-8")


def sub(old, new, count=1):
    global pose
    assert pose.count(old) >= count, old
    pose = pose.replace(old, new, count)


# extra per-frame values: the drawn arc, the tip it follows, the left foot, body boxes
sub("\tfor k, j in joints do s[k] = j.Transform.Rotation end", """\tfor k, j in joints do s[k] = j.Transform.Rotation end
	do
		local at = {}
		for _, a in root:GetChildren() do if a.Name == "CutArc" then at[#at + 1] = a end end
		s.arcs = {}
		local bend = blade:GetAttribute("BladeEnd")
		s.arcTip = typeof(bend) == "Vector3" and blade.CFrame:PointToWorldSpace(bend * blade.Size * 0.93) or tip
		s.fullTip, s.root, s.chestPos, s.headW = tip, f, ch.UpperTorso.Position, head.Position
		for g = 0, #at / 11 - 1 do
			local b = at[g * 11 + 1]:FindFirstChildOfClass("Beam")
			if b and b.Enabled then
				local p = {}
				for n = 1, 11 do p[n] = at[g * 11 + n].WorldPosition end
				local alpha = 0
				for n = 1, 10 do
					for _, bb in at[g * 11 + n]:GetChildren() do
						for _, kp in bb.Transparency.Keypoints do alpha = math.max(alpha, 1 - kp.Value) end
					end
				end
				s.arcs[g + 1] = { p = p, alpha = alpha }
			end
		end
		local lf = ch.LeftFoot
		local low = 99
		for _, x in { -1, 1 } do for _, y in { -1, 1 } do for _, z in { -1, 1 } do
			low = math.min(low, lf.CFrame:PointToWorldSpace(lf.Size * Vector3.new(x, y, z) / 2).Y)
		end end end
		local under = workspace:Raycast(lf.Position + Vector3.new(0, 1, 0), Vector3.new(0, -30, 0), ray)
		s.sole = low - (under and under.Position.Y or floorY)
		s.lpos = lf.Position
		for _, side in { "Left", "Right" } do
			local h, k, a = joint(side .. "Hip").Attachment0.WorldPosition, joint(side .. "Knee").Attachment0.WorldPosition, joint(side .. "Ankle").Attachment0.WorldPosition
			s["stretch" .. side] = (h - a).Magnitude / ((h - k).Magnitude + (k - a).Magnitude)
		end
		local rf, rl = ch.RightFoot, 99
		for _, x in { -1, 1 } do for _, y in { -1, 1 } do for _, z in { -1, 1 } do rl = math.min(rl, rf.CFrame:PointToWorldSpace(rf.Size * Vector3.new(x, y, z) / 2).Y) end end end
		local ur = workspace:Raycast(rf.Position + Vector3.new(0, 1, 0), Vector3.new(0, -30, 0), ray)
		s.rsole = rl - (ur and ur.Position.Y or floorY)
		s.solePitch = math.deg(math.acos(math.clamp(lf.CFrame.UpVector.Y, -1, 1)))
		s.solePy = math.deg(math.asin(math.clamp(lf.CFrame.LookVector.Y, -1, 1)))
		s.body = {}
		for _, n in { "UpperTorso", "LowerTorso", "Head", "LeftUpperLeg", "LeftLowerLeg", "LeftFoot", "RightUpperLeg", "RightLowerLeg", "RightFoot" } do
			s.body[n] = { ch[n].CFrame, ch[n].Size }
		end
		s.grip = hand.Position
		for _, side in { "Left", "Right" } do
			local h, k, a = joint(side .. "Hip").Attachment0.WorldPosition, joint(side .. "Knee").Attachment0.WorldPosition, joint(side .. "Ankle").Attachment0.WorldPosition
			s["knee" .. side:sub(1, 1)] = math.deg(math.acos(math.clamp((k - h).Unit:Dot((a - k).Unit), -1, 1)))
		end
		s.rtilt = math.deg(math.acos(math.clamp(ch.RightFoot.CFrame.UpVector.Y, -1, 1)))
	end""")
sub('return string.format("end %.3f walk', 'local HEAD = string.format("end %.3f walk')
sub('table.concat(events, "; "))', 'table.concat(events, "; "))\n' + r'''
local X = {}
local fps = (#samples - 1) / (samples[#samples].t - samples[1].t)
X[#X + 1] = string.format("fps %.1f", fps)
local function yawT(v) return math.deg(math.atan2(v.X, -v.Z)) end
local function arcAt(s)
	local best
	for _, a in s.arcs do if not best or a.alpha > best.alpha then best = a end end
	return best
end
for i, c in CUTS do
	local slam = i == #CUTS
	local seen, lastS, during = 0, nil, 0
	for _, s in samples do
		if s.t >= c.at - 0.045 and s.t <= c.at + 0.05 then
			local a = arcAt(s)
			if a then during += 1 lastS = s end
		end
	end
	if not lastS then X[#X + 1] = string.format("A%d NOARC", i) continue end
	local a = arcAt(lastS)
	local rel = {}
	for n = 1, 11 do rel[n] = lastS.root:PointToObjectSpace(a.p[n]) - lastS.root:PointToObjectSpace(lastS.chestPos) end
	local cover = 0
	for n = 1, 10 do cover += math.deg(math.acos(math.clamp(rel[n].Unit:Dot(rel[n + 1].Unit), -1, 1))) end
	local lead = (a.p[11] - lastS.arcTip).Magnitude
	local drawn = (a.p[11] - samples[math.max(1, table.find(samples, lastS) - 1)].arcTip).Magnitude
	local bTip = at("tip", c.at)
	local line = string.format("A%d n%d t%+.3f cover %.0f lead %.2f full %.2f startYaw %.0f endYaw %.0f startY %.1f endY %.1f", i, during, lastS.t - c.at, cover, lead, (a.p[11] - lastS.fullTip).Magnitude,
		yawT(rel[1]), yawT(rel[11]), rel[1].Y, rel[11].Y)
	-- wind-up side: yaw of the blade just before the strike
	local w = at("blade", c.at - 0.045)
	line ..= string.format(" windBladeYaw %.0f", yawT(w))
	line ..= string.format(" leadDrawn %.2f", drawn)
	if slam then
		local last, al15, top, low = 0, 0, -99, 99
		for _, s in samples do
			local q = s.t >= c.at - 0.1 and s.t <= c.at + 0.4 and arcAt(s)
			if q then
				last = s.t - c.at
				if math.abs(s.t - c.at - 0.15) < 0.5 / math.max(fps, 1) + 0.001 then al15 = math.max(al15, q.alpha) end
				for n = 1, 11 do top = math.max(top, q.p[n].Y - s.headW.Y) low = math.min(low, q.p[n].Y - floorY) end
			end
		end
		line ..= string.format(" lastVisible %+.3f alpha@.15 %.2f arcTopAboveHead %.2f arcLowAboveFloor %.2f endFwd %.1f", last, al15, top, low, -rel[11].Z)
	end
	X[#X + 1] = line
end
-- left foot during the cuts
local mp, mn, mx, air, n = 0, 99, -99, 0, 0
local stn = {}
for _, s in samples do
	if s.t >= 0.1 and s.t <= CUTS[#CUTS].at - 0.2 then
		n += 1
		mp, mn, mx = math.max(mp, s.solePitch), math.min(mn, s.sole), math.max(mx, s.sole)
		if s.sole > 0.05 then air += 1 end
		stn[#stn + 1] = s.solePitch
	end
end
table.sort(stn)
local q90 = stn[math.max(1, math.floor(#stn * 0.9))] or -1
local sm = samples[1]
for _, s in samples do if s.t <= CUTS[#CUTS].at then sm = s end end
X[#X + 1] = string.format("LFOOT tiltMax %.1f tilt90pct %.1f soleMin %.3f soleMax %.3f framesAbove.05 %d/%d atSlam tilt %.1f sole %.3f", mp, q90, mn, mx, air, n, sm.solePitch, sm.sole)
do
	local slide, big, worst, lifted = 0, 0, 0, 0
	local rest = samples[1].sole
	for k = 2, #samples do
		local p, q = samples[k - 1], samples[k]
		if q.t >= 0.15 and q.t <= CUTS[#CUTS].at - 0.2 then
			local d = Vector2.new(q.lpos.X - p.lpos.X, q.lpos.Z - p.lpos.Z).Magnitude
			if q.sole > rest + 0.08 then lifted += 1 else slide += d end
			big = math.max(big, d)
		end
	end
	local ls, rs, ln, rn, lx, rx = 0, 0, 99, -99, 0, 0
	local cnt = 0
	for _, s in samples do
		if s.t >= 0.15 and s.t <= CUTS[#CUTS].at - 0.2 then cnt += 1 ls += s.stretchLeft rs += s.stretchRight lx += s.sole rx += s.rsole ln = math.min(ln, s.rsole) rn = math.max(rn, s.rsole) end
	end
	X[#X + 1] = string.format("LEGS stretch L %.3f R %.3f | meanSole L %.2f R %.2f | R sole %.2f..%.2f restR %.3f", ls / cnt, rs / cnt, lx / cnt, rx / cnt, ln, rn, samples[1].rsole)
	local low, when = 99, 0
	for _, s in samples do if s.t >= STROKES[3].start and s.t < STROKES[4].start and s.tipY < low then low, when = s.tipY, s.t - CUTS[3].at end end
	X[#X + 1] = string.format("LSTANCE restSole %.3f plantedSlide %.2f maxStep %.2f liftedFrames %d | cut3 low %.3f at %+.3f", rest, slide, big, lifted, low, when)
end
-- slam: seen from the camera behind
for _, off in { 0, 0.1 } do
	local c = CUTS[#CUTS]
	local s = samples[#samples]
	for _, q in samples do if q.t >= c.at + off then s = q break end end
	local cam = workspace.CurrentCamera
	local old = cam.CFrame
	local spot = s.root.Position
	cam.CFrame = CFrame.lookAt(spot + Vector3.new(0, 6, 14), spot + Vector3.new(0, 1.5, 0))
	local boxes = {}
	for name, pc in s.body do
		local x0, y0, x1, y1 = 1e9, 1e9, -1e9, -1e9
		for _, x in { -1, 1 } do for _, y in { -1, 1 } do for _, z in { -1, 1 } do
			local p = cam:WorldToViewportPoint(pc[1]:PointToWorldSpace(pc[2] * Vector3.new(x, y, z) / 2))
			x0, y0, x1, y1 = math.min(x0, p.X), math.min(y0, p.Y), math.max(x1, p.X), math.max(y1, p.Y)
		end end end
		boxes[name] = { x0, y0, x1, y1 }
	end
	local g, t = cam:WorldToViewportPoint(s.grip), cam:WorldToViewportPoint(s.fullTip)
	local out, total = 0, 0
	for k = 2, 20 do
		local p = Vector2.new(g.X, g.Y):Lerp(Vector2.new(t.X, t.Y), k / 20)
		local hid = false
		for _, b in boxes do if p.X >= b[1] and p.X <= b[3] and p.Y >= b[2] and p.Y <= b[4] then hid = true end end
		total += 1
		if not hid then out += 1 end
	end
	local tp = Vector2.new(t.X, t.Y)
	local tipOut, gap = true, 1e9
	for _, b in boxes do
		local dx, dy = math.max(b[1] - tp.X, 0, tp.X - b[3]), math.max(b[2] - tp.Y, 0, tp.Y - b[4])
		gap = math.min(gap, math.sqrt(dx * dx + dy * dy))
		if dx == 0 and dy == 0 then tipOut = false end
	end
	local u = boxes.UpperTorso
	X[#X + 1] = string.format("SLAMCAM +%.1f bladeOutside %d/%d tipOutside %s tipGapPx %.0f tip %.0f,%.0f grip %.0f,%.0f torsoBox %.0f..%.0f x %.0f..%.0f y vp %.0f", off, out, total, tostring(tipOut), gap, t.X, t.Y, g.X, g.Y, u[1], u[3], u[2], u[4], cam.ViewportSize.Y)
	cam.CFrame = old
end
do
	local function atT(t)
		local best
		for _, s in samples do if not best or math.abs(s.t - t) < math.abs(best.t - t) then best = s end end
		return best
	end
	local kl, kr, rt, rs, ls, st = {}, {}, {}, {}, {}, {}
	for i = 1, #CUTS - 1 do
		local s = atT(CUTS[i].at)
		kl[#kl + 1] = string.format("%.0f", s.kneeL)
		kr[#kr + 1] = string.format("%.0f", s.kneeR)
		rt[#rt + 1] = string.format("%.0f", s.rtilt)
		rs[#rs + 1] = string.format("%.2f", s.rsole)
		ls[#ls + 1] = string.format("%.2f", s.sole)
		st[#st + 1] = string.format("%.2f/%.2f", s.stretchLeft, s.stretchRight)
	end
	local m1, m2 = 0, 0
	local py = {}
	for i = 1, #CUTS - 1 do py[#py + 1] = string.format("%.2f", atT(CUTS[i].at).pelvis.Y) end
	X[#X + 1] = "NEW kneeL " .. table.concat(kl, " ") .. " | kneeR " .. table.concat(kr, " ")
	X[#X + 1] = "NEW pelvisY " .. table.concat(py, " ") .. " | Rtilt " .. table.concat(rt, " ")
	X[#X + 1] = "NEW Rsole " .. table.concat(rs, " ") .. " | Lsole " .. table.concat(ls, " ")
	X[#X + 1] = "NEW stretch " .. table.concat(st, " ")
	local up = {}
	for k, s in samples do
		if s.t <= CUTS[#CUTS].at - 0.2 and s.sole > 0.05 and #up < 14 then up[#up + 1] = string.format("%.3f:%.2f(st %.2f, Ly %.2f)", s.t, s.sole, s.stretchLeft, s.lpos.Y - floorY) end
	end
	X[#X + 1] = "NEW lifted " .. table.concat(up, " ")
	local c = CUTS[#CUTS]
	local low, when = 99, 0
	for _, s in samples do if s.t >= c.at - 0.2 and s.tipY < low then low, when = s.tipY, s.t - c.at end end
	local a, b = atT(c.at), atT(c.at + 1 / 60)
	local slide = 0
	for k = 2, #samples do
		local p, q = samples[k - 1], samples[k]
		if q.t >= CUTS[#CUTS - 1].at and q.t <= c.at and q.sole < 0.1 and p.sole < 0.1 then slide += Vector2.new(q.lpos.X - p.lpos.X, q.lpos.Z - p.lpos.Z).Magnitude end
	end
	local lift = 0
	for _, s in samples do if s.t >= CUTS[#CUTS - 1].at and s.t <= c.at then lift = math.max(lift, s.sole) end end
	X[#X + 1] = string.format("NEW slamTip at %.2f +1 %.2f +2 %.2f min %.2f at %+.3f | step10to11 lift %.2f grounded slide %.2f | Rsole contact %.2f tilt %.0f Lsole %.2f wr %.0f", a.tipY, b.tipY, atT(c.at + 2 / 60).tipY, low, when, lift, slide, a.rsole, a.rtilt, a.sole, a.swing or -1)
	for i = 1, #CUTS - 1, 2 do
		local c2 = CUTS[i]
		local best, bt = nil, 0
		local worstTurn = 0
		for _, s in samples do
			if s.t >= c2.at - 0.02 and s.t <= c2.at + 0.09 then
				local q = arcAt(s)
				if q and q.alpha > 0.5 then best, bt = q, s end
			end
		end
		local seq = {}
		for _, off in { 0, 1, 2, 3 } do
			local s = atT(c2.at + off / 60)
			local v = s.tip - s.root:PointToObjectSpace(s.chestPos)
			seq[#seq + 1] = string.format("%.0f/%.0f", math.deg(math.atan2(v.X, -v.Z)), math.deg(math.asin(v.Unit.Y)))
		end
		local turn, pe = 0, ""
		if best then
			for n = 2, 10 do
				local u, v = best.p[n] - best.p[n - 1], best.p[n + 1] - best.p[n]
				if u.Magnitude > 0.05 and v.Magnitude > 0.05 then turn = math.max(turn, math.deg(math.acos(math.clamp(u.Unit:Dot(v.Unit), -1, 1)))) end
			end
			local function yp(n) local v = bt.root:PointToObjectSpace(best.p[n]) - bt.root:PointToObjectSpace(bt.chestPos) return string.format("%.0f/%.0f", math.deg(math.atan2(v.X, -v.Z)), math.deg(math.asin(v.Unit.Y))) end
			pe = yp(1) .. " " .. yp(6) .. " " .. yp(9) .. " " .. yp(11)
		end
		X[#X + 1] = string.format("NEW odd%d tip(yaw/pitch +0..3) %s | arc %s maxTurn %.0f", i, table.concat(seq, " "), pe, turn)
	end
end
local left = 0
for _, d in ch:GetDescendants() do if d:IsA("Beam") and d.Parent.Name == "CutArc" and d.Enabled then left += 1 end end
X[#X + 1] = "arcBeamsOnAfter " .. left
do
	local d27, d29, arcs = 0, 0, 0
	for _, s in samples do
		if s.t >= 2.7 and d27 == 0 then d27 = (s.hand - samples[1].hand).Magnitude end
		if s.t >= 2.9 and d29 == 0 then d29 = (s.hand - samples[1].hand).Magnitude end
		if s.t >= 2.8 then for _, a in s.arcs do if a.alpha > 0.02 then arcs += 1 end end end
	end
	X[#X + 1] = string.format("POSE handFromStart @2.7 %.2f @2.9 %.2f arcsAfter2.8 %d", d27, d29, arcs)
end
local hl = string.split(HEAD, "\n")
local keep = { hl[1] }
for k = 2, #hl do
	local l = hl[k]
	if k <= 1 + #CUTS then
		if qaShort then
			local i, dt = l:match("^(%d+) dt (%S+)")
			keep[#keep + 1] = i == "11" and l or (i and (i .. ":" .. dt .. " tip " .. (l:match(" tip (%S+)") or "?")) or l)
		else
			keep[#keep + 1] = l:gsub(" face %S+ clear %S+ %S*", ""):gsub(" pre %S+", "")
		end
	elseif l ~= "" then
		keep[#keep + 1] = (l:sub(1, 500))
	end
end
return table.concat(keep, "\n") .. "\n" .. table.concat(X, "\n")''')

COUNT = """
local n, names = 0, {}
local P = game.Players.LocalPlayer
local list = { P.Character, workspace.CurrentCamera }
for _, c in workspace:GetChildren() do if c.Name:find("Slash") or c.Name:find("Storm") or c.Name:find("Fx") or c.Name:find("FX") then list[#list + 1] = c end end
for _, r in list do
	for _, d in r:GetDescendants() do
		n += 1
		local k = r.Name .. "/" .. d.ClassName .. ":" .. d.Name
		names[k] = (names[k] or 0) + 1
	end
end
local on = 0
for _, r in list do for _, d in r:GetDescendants() do if (d:IsA("Beam") or d:IsA("ParticleEmitter") or d:IsA("Trail")) and d.Enabled and (r.Name:find("Slash") or d.Parent.Name == "CutArc") then on += 1 end end end
return game:GetService("HttpService"):JSONEncode({ n = n, names = names, on = on })
"""
LOG = """
local out = {}
for _, m in game:GetService("LogService"):GetLogHistory() do
	if (m.messageType == Enum.MessageType.MessageError or m.messageType == Enum.MessageType.MessageWarning) and not m.message:find("ContentId") then out[#out + 1] = m.message:sub(1, 140) end
end
return #out .. " " .. table.concat(out, " | "):sub(1, 900)
"""
COMBO = """
local P = game.Players.LocalPlayer
local ch = P.Character
P:SetAttribute("FieldInputLocked", false)
local a = game.ReplicatedStorage.FieldCombat.Attack
local hand, root = ch.RightHand, ch.HumanoidRootPart
local seen = {}
for i = 1, 4 do
	a:Fire(true) task.wait() a:Fire(false)
	local t, travel, trail, arcs, last = os.clock(), 0, false, 0, nil
	while os.clock() - t < 0.55 do
		game:GetService("RunService").Heartbeat:Wait()
		local p = root.CFrame:PointToObjectSpace(hand.Position)
		if last then travel += (p - last).Magnitude end
		last = p
		local tr = ch:FindFirstChild("StrikeTrail", true)
		if tr and tr.Enabled then trail = true end
		for _, d in ch:GetDescendants() do if d:IsA("Beam") and d.Parent.Name == "CutArc" and d.Enabled then arcs += 1 end end
	end
	seen[i] = string.format("%d travel %.1f trail %s arc %d", i, travel, tostring(trail), arcs)
end
return table.concat(seen, "; ")
"""
FPS30 = """
local RS = game:GetService("RunService")
local last = os.clock()
_G.qaCap = RS.RenderStepped:Connect(function()
	while os.clock() - last < 1 / 30 - 0.0002 do end
	last = os.clock()
end)
task.wait(0.5)
return 1
"""


def run(prefix, label):
    print("==", label, flush=True)
    print(lua(prefix + "\n" + pose), flush=True)


if call("mode") != "Edit":
    raise SystemExit("not Edit")
# sync check: Studio sources against the build
for name in ("fieldWeapon", "stormStrokes", "bladePose", "fieldFx", "thousandSlashesFx"):
    src = (ROOT / f"out/client/{name}.luau").read_text(encoding="utf-8").replace("\r", "")
    want = f"{len(src.encode())} {sum(src.encode())}"
    got = lua(f'local d=game.StarterPlayer.StarterPlayerScripts:FindFirstChild("{name}",true) local t=d.Source:gsub("\\r","") local n=0 for i=1,#t do n+=string.byte(t,i) end return #t.." "..n', "Edit")
    newer = (ROOT / f"out/client/{name}.luau").stat().st_mtime >= (ROOT / f"src/client/{name}.ts").stat().st_mtime
    print("sync", name, got.strip() == want, "builtAfterSrc", newer, flush=True)
modes = sys.argv[1:] or ["stand", "walk", "f30", "f144", "again", "combo"]
call("start_stop_play", is_start=True)
try:
    time.sleep(10)
    lua('local P=game.Players:GetPlayers()[1] P:SetAttribute("DebugFieldWeapon","sword") '
        'local h=P.Character:FindFirstChildOfClass("Humanoid") h.MaxHealth,h.Health=100000,100000 '
        'workspace:SetAttribute("DevClearBandits",true) return 1', "Server")
    time.sleep(3)
    before = lua(COUNT)
    casts = 0
    last = 0
    for m in modes:
        if m.startswith("var:"):
            name, code = m[4:].split("=", 1)
            out = lua("local qaWalk=false local qaSim=true local qaPrepare=1.2 local qaShort=true local function qaEdit(S) " + code + " end\n" + pose)
            print("== var", name, "\n" + "\n".join(l for l in out.split("\n") if l.startswith(("end", "11 ", "LFOOT", "LSTANCE", "LEGS", "SLAMCAM", "NEW", "A"))), flush=True)
            continue
        if m == "combo":
            time.sleep(1)
            print("== combo", lua(COMBO), flush=True)
            continue
        time.sleep(max(0, 13 - (time.time() - last)))
        if m == "f30":
            lua(FPS30)
        if m == "f144":
            print("cap144", lua('local ok,e=pcall(function() UserSettings():GetService("UserGameSettings").FramerateCap=144 end) task.wait(0.5) return tostring(ok).." "..tostring(e)'), flush=True)
        walk = "true" if m == "walk" else "false"
        short = "false" if m in ("stand", "walk") else "true"
        try:
            if casts:
                import json
                c = json.loads(lua(COUNT))
                print("count after cast", casts, c["n"], "enabledFx", c["on"], flush=True)
            run(f"local qaWalk={walk} local qaShort={short}", m)
        finally:
            last = time.time()
            casts += 1
            if m == "f30":
                lua("_G.qaCap:Disconnect() return 1")
            if m == "f144":
                lua('pcall(function() UserSettings():GetService("UserGameSettings").FramerateCap=0 end) return 1')
    time.sleep(2)
    after = lua(COUNT)
    import json
    a, b = json.loads(before), json.loads(after)
    grew = {k: v - a["names"].get(k, 0) for k, v in b["names"].items() if v > a["names"].get(k, 0)}
    print("instances", a["n"], "->", b["n"], "casts", casts, "grew", str(grew)[:600])
    print("log", lua(LOG))
finally:
    call("start_stop_play", is_start=False)
    s.close()
