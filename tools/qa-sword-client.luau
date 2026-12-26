-- Sword clip QA, Client chunk of tools/qa-sword-anim.py (after its PRELUDE). _G.sw keeps the recorder between calls; STEPV picks the step.
local TS = me.PlayerScripts.TS
local clipData = require(TS.swordClip)
local NAMES_ = clipData.CLIP_JOINTS
local F = clipData.CLIP_FRAMES
local function r2(x) return math.floor(x * 1000 + 0.5) / 1000 end
local function ang(a, b) local _, x = a:ToObjectSpace(b):ToAxisAngle() x = math.deg(math.abs(x)) % 360 return x > 180 and 360 - x or x end
local BODY = { "Head", "UpperTorso", "LowerTorso", "LeftUpperArm", "LeftLowerArm", "LeftHand", "RightUpperArm", "RightLowerArm", "RightHand", "LeftUpperLeg", "LeftLowerLeg", "LeftFoot", "RightUpperLeg", "RightLowerLeg", "RightFoot" }
local function action(n) return rs:WaitForChild("FieldCombat", 5):FindFirstChild(n) end
local S_ = _G.sw
local function joints(ch)
	local J_ = {}
	for _, d in ch:GetDescendants() do
		if d:IsA("AnimationConstraint") then J_[d.Name] = d elseif d:IsA("Motor6D") and not (J_[d.Name] and J_[d.Name]:IsA("AnimationConstraint")) then J_[d.Name] = d end
	end
	return J_
end
local function weapon()
	local w = char() and char():FindFirstChild("Weapon")
	local weld = w and w:FindFirstChild("WeaponGrip", true)
	return w, weld, weld and weld.Parent
end
local function smear()
	local n, on, heads = 0, 0, {}
	for _, a in root():GetChildren() do
		if a.Name == "SwordSmear" then
			n += 1
			local b = a:FindFirstChildOfClass("Beam")
			if b and b.Enabled then on += 1 end
		end
	end
	return n, on
end
local function smearHeads()
	-- newest end of each of the three chains (sheet, halo, rim), only while its last beam is on
	local list = {}
	for _, a in root():GetChildren() do if a.Name == "SwordSmear" then table.insert(list, a) end end
	if #list < 3 or #list % 3 ~= 0 then return {} end
	local per = #list / 3
	local out = {}
	for c = 1, 3 do
		local last, prev = list[c * per], list[c * per - 1]
		local b = prev:FindFirstChildOfClass("Beam")
		if b and b.Enabled and b.Transparency.Keypoints[3].Value < 0.95 then out[c] = last.WorldPosition end
	end
	return out
end
local function install()
	S_ = { frames = {}, rec = false, errors = {}, live = {} }
	_G.sw = S_
	game:GetService("LogService").MessageOut:Connect(function(m, t) if t == Enum.MessageType.MessageError then table.insert(S_.errors, m:sub(1, 160)) end end)
	S_.relive = function()
		if S_.pre then S_.pre:Disconnect() end
		S_.J = joints(char())
		S_.pre = run.PreSimulation:Connect(function()
			S_.live = {}
			for _, n in NAMES_ do local j = S_.J[n] if j then S_.live[n] = j.Transform end end
		end)
	end
	S_.relive()
	run.RenderStepped:Connect(function()
		if not S_.rec then return end
		task.defer(function()
			local ch = char()
			local w, weld, blade = weapon()
			if not ch or not weld or not ch:FindFirstChild("HumanoidRootPart") then return end
			local f = { t = os.clock(), st = workspace:GetServerTimeNow(), tag = S_.tag, root = root().CFrame, T = {}, L = S_.live, C0 = weld.C0, part0 = weld.Part0 and weld.Part0.Name, body = {}, size = {}, cf = {} }
			for _, n in NAMES_ do local j = S_.J[n] if j then f.T[n] = j.Transform end end
			for _, n in BODY do local p = ch:FindFirstChild(n) if p then f.body[n] = p.CFrame f.size[n] = p.Size end end
			for k, p in S_.parts or {} do f.cf[k] = p.CFrame end
			f.blade = blade.CFrame
			f.C1p = weld.C1.Position
			local trail = w:FindFirstChild("StrikeTrail", true)
			f.tip = trail and trail.Attachment1.WorldPosition
			f.grip = blade.CFrame * weld.C1.Position
			f.edge = blade.CFrame:VectorToWorldSpace((blade:GetAttribute("EdgeDir") or Vector3.xAxis).Unit)
			f.butt = f.grip
			f.smN, f.smOn = smear()
			f.heads = smearHeads()
			table.insert(S_.frames, f)
		end)
	end)
end
local function parts()
	S_.parts = {}
	for _, d in char():GetDescendants() do if d:IsA("BasePart") and d.Transparency < 0.95 then table.insert(S_.parts, d) end end
end
local function behind() cam(function() return CFrame.lookAt(S + Vector3.new(0, 7, 16), S + Vector3.new(0, 1, -4)) end, 60) end
local function free() run:UnbindFromRenderStep("QaCam") workspace.CurrentCamera.CameraType = Enum.CameraType.Custom end
local atk, ult = action("Attack"), action("Ultimate")
local function hold(sec) S_.marks[#S_.marks + 1] = { tag = S_.tag, press = os.clock(), pst = workspace:GetServerTimeNow() } atk:Fire(true) task.wait(sec) atk:Fire(false) S_.marks[#S_.marks].release = os.clock() end
local step = STEPV
if step == "setup" then
	install()
	toStand()
	task.wait(1.5)
	parts()
	local w, weld, blade = weapon()
	assert(weld, "no weapon")
	S_.home = weld.C0
	local info = { held = char():GetAttribute("FieldWeapon"), weapon = w and w:GetAttribute("FieldWeaponKind"), blade = blade:GetFullName(), cls = blade.ClassName, part0 = weld.Part0.Name, mesh = {}, attack = atk ~= nil, ult = ult ~= nil, scale = char():GetScale(), size = blade.Size,
		bladeDir = tostring(blade:GetAttribute("BladeDir")), edgeDir = tostring(blade:GetAttribute("EdgeDir")), joints = 0, jclass = S_.J.RightWrist.ClassName }
	for _ in S_.J do info.joints += 1 end
	for _, d in w:GetDescendants() do if d:IsA("BasePart") then table.insert(info.mesh, d.Name .. ":" .. d.ClassName .. ":" .. (d:IsA("MeshPart") and d.MeshId or "") .. ":t" .. d.Transparency) end end
	-- which side of the blade is sharp: thickness of the real mesh next to each extreme across the blade
	local ok, err = pcall(function()
		local mp = blade
		if not mp:IsA("MeshPart") then for _, d in w:GetDescendants() do if d:IsA("MeshPart") and d.Transparency < 0.5 and (not mp:IsA("MeshPart") or d.Size.Magnitude > mp.Size.Magnitude) then mp = d end end end
		assert(mp:IsA("MeshPart"), "no MeshPart")
		local em = game:GetService("AssetService"):CreateEditableMeshAsync(Content.fromUri(mp.MeshId))
		local a = (blade:GetAttribute("BladeDir") or Vector3.yAxis).Unit
		local e = blade:GetAttribute("EdgeDir") or Vector3.xAxis
		e = (e - a * e:Dot(a)).Unit
		local n = a:Cross(e)
		local vs, lo, hi = {}, 1e9, -1e9
		local k = mp.Size / mp.MeshSize
		for _, id in em:GetVertices() do
			local p = blade.CFrame:PointToObjectSpace(mp.CFrame * (em:GetPosition(id) * k)) - weld.C1.Position
			local v = Vector3.new(p:Dot(a), p:Dot(e), p:Dot(n))
			table.insert(vs, v) lo = math.min(lo, v.X) hi = math.max(hi, v.X)
		end
		info.meshVerts, info.along = #vs, { r2(lo), r2(hi) }
		info.sections = {}
		for _, s in { 0.45, 0.6, 0.75 } do
			local x = hi * s
			local e0, e1 = 1e9, -1e9
			local pts = {}
			-- cut every triangle with the plane at x
			for _, face in em:GetFaces() do
				local ids = em:GetFaceVertices(face)
				local q = {}
				for i = 1, 3 do
					local p = blade.CFrame:PointToObjectSpace(mp.CFrame * (em:GetPosition(ids[i]) * k)) - weld.C1.Position
					q[i] = Vector3.new(p:Dot(a), p:Dot(e), p:Dot(n))
				end
				for i = 1, 3 do
					local u, v = q[i], q[i % 3 + 1]
					if (u.X - x) * (v.X - x) < 0 then local c = u:Lerp(v, (x - u.X) / (v.X - u.X)) table.insert(pts, c) e0 = math.min(e0, c.Y) e1 = math.max(e1, c.Y) end
				end
			end
			local wide = e1 - e0
			local function thick(from, to)
				local a0, a1 = 1e9, -1e9
				for _, c in pts do if c.Y >= from and c.Y <= to then a0 = math.min(a0, c.Z) a1 = math.max(a1, c.Z) end end
				return a1 >= a0 and r2(a1 - a0) or -1
			end
			table.insert(info.sections, { at = s, width = r2(wide), edgeLo = r2(e0), edgeHi = r2(e1), thickPlusSide = thick(e1 - wide * 0.2, e1), thickMinusSide = thick(e0, e0 + wide * 0.2) })
		end
	end)
	info.meshErr = not ok and tostring(err) or nil
	return J(info)
elseif step == "scenes" then
	S_.frames, S_.marks = {}, {}
	toStand() behind() task.wait(1)
	S_.rec = true
	local function scene(tag, fn) toStand() root().AssemblyAngularVelocity = Vector3.zero task.wait(0.4) S_.tag = tag fn() end
	scene("A", function() task.wait(0.3) hold(4.75) task.wait(1.5) end)
	scene("R1", function() hold(0.1) task.wait(1.5) end)
	scene("R3", function() hold(0.85) task.wait(1.5) end)
	scene("R5", function() hold(1.6) task.wait(1.5) end)
	free()
	scene("run0", function() cam(function() return CFrame.lookAt(root().Position + Vector3.new(0, 7, 16), root().Position) end, 60) char().Humanoid:MoveTo(S - Vector3.new(0, 0, 90)) task.wait(1.6) S_.tag = "run" hold(2.6) task.wait(1) char().Humanoid:MoveTo(root().Position) task.wait(0.8) end)
	behind()
	local ready = me:GetAttribute("UltimateReady")
	scene("U", function() hold(0.1) task.wait(0.5) S_.tag = "ult" ult:Fire(true) task.wait(0.15) ult:Fire(false) task.wait(3.5) S_.tag = "afterUlt" hold(0.1) task.wait(1.4) end)
	S_.rec = false
	free()
	return J({ frames = #S_.frames, ultReady = tostring(ready), errors = S_.errors })
elseif step == "hits" then
	local got = {}
	local c = rs.FieldNet.Hit.OnClientEvent:Connect(function(m, dmg, pos, arm, w, count, dead) table.insert(got, { dmg, count, w }) end)
	toStand() behind() task.wait(0.5)
	atk:Fire(true) task.wait(4.3) atk:Fire(false) task.wait(1.5)
	c:Disconnect() free()
	return J(got)
elseif step == "interrupt" then
	toStand() task.wait(0.5)
	local out = {}
	local function state(label)
		local w, weld = weapon()
		local n, on = smear()
		local off = 0
		run.PostSimulation:Wait()
		for name, j in S_.J do if j.Parent and S_.live[name] then off = math.max(off, ang(S_.live[name], j.Transform)) end end
		n, on = smear()
		if weld then
			table.insert(out, { label = label, jointVsAnim = r2(off), held = char():GetAttribute("FieldWeapon"), c0 = r2(ang(S_.home, weld.C0)), c0p = r2((S_.home.Position - weld.C0.Position).Magnitude), smearAtt = n, smearOn = on, hp = char().Humanoid.Health > 0, part0 = weld.Part0.Name })
		else table.insert(out, { label = label, smearAtt = n, smearOn = on }) end
	end
	state("before")
	hold_ = nil
	atk:Fire(true) task.wait(0.06) atk:Fire(false)
	task.wait(0.7) S_.relive() state("asSpear")
	task.wait(2) S_.relive() state("backToSword")
	-- attack after the switch back
	atk:Fire(true) task.wait(0.12) local _, weld = weapon() local during = weld and ang(S_.home, weld.C0) atk:Fire(false) task.wait(1.2) state("swordAgain") out[#out].turnedInCut = r2(during or -1)
	task.wait(1)
	local old = char()
	atk:Fire(true) task.wait(0.06) atk:Fire(false)
	local t = os.clock()
	repeat task.wait(0.2) until (char() ~= old and char() and char():FindFirstChild("Weapon")) or os.clock() - t > 12
	task.wait(3)
	S_.relive()
	local _, w2 = weapon()
	S_.home = w2.C0
	state("respawned")
	atk:Fire(true) task.wait(0.12) local _, weld3 = weapon() local during2 = ang(S_.home, weld3.C0) local wr = S_.J.RightShoulder.Transform atk:Fire(false) task.wait(1.4) state("respawnAttackDone") out[#out].turnedInCut = r2(during2)
	return J({ states = out, errors = S_.errors, newChar = char() ~= old })
end

-- step == "analyze"
local frames = S_.frames
local scale = char():GetScale()
local bh = char().Humanoid:FindFirstChild("BodyHeightScale") if bh then scale *= bh.Value end
local cache = {}
local function quat(row, at) return CFrame.new(0, 0, 0, row[at + 1], row[at + 2], row[at + 3], row[at + 4]) end
local function pose(row)
	local n = #F
	local f = row % n
	local i = math.min(math.floor(f), n - 1)
	local a, b, t = F[i + 1], F[(i + 1) % n + 1], f - i
	local turns = {}
	for j = 1, #NAMES_ do turns[j] = quat(a, 3 + (j - 1) * 4):Lerp(quat(b, 3 + (j - 1) * 4), t) end
	local off = Vector3.new(a[1], a[2], a[3]):Lerp(Vector3.new(b[1], b[2], b[3]), t) * scale
	local want = {}
	for j, name in NAMES_ do want[name] = name == "Root" and CFrame.new(off) * turns[1] or turns[j] end
	return want
end
local ARMS = { "Neck", "RightShoulder", "RightElbow", "RightWrist", "LeftShoulder", "LeftElbow", "LeftWrist" }
local function err(f, row)
	local want = pose(row)
	local worst, who, sum = 0, "", 0
	for _, n in (f.tag == "run" and ARMS or NAMES_) do if f.T[n] then local d = ang(want[n], f.T[n]) sum += d * d if d > worst then worst, who = d, n end end end
	return sum, worst, who, (want.Root.Position - f.T.Root.Position).Magnitude
end
local function fit(f, guess)
	local best, br = 1e18, 0
	local function try(r) local s = err(f, r) if s < best then best, br = s, r % #F end end
	if guess then for d = -3, 9, 0.25 do try(guess + d) end end
	if not guess or best > 60 then for r = 0, #F - 0.5, 0.5 do try(r) end end
	local c = br for d = -0.25, 0.25, 0.025 do try(c + d) end
	local _, worst, who, pos = err(f, br)
	return br, worst, who, pos
end
-- the full grip: the most common turned C0
local votes, full = {}, nil
for _, f in frames do
	local d = ang(S_.home, f.C0)
	if d > 1 then local k = tostring(math.floor(d * 100)) votes[k] = votes[k] or { n = 0, c = f.C0 } votes[k].n += 1 if not full or votes[k].n > full.n then full = votes[k] end end
end
local fullC0 = full and full.c or S_.home
local out = { n = #frames, scale = r2(scale), gripTurnDeg = r2(ang(S_.home, fullC0)) }
local guess
for i, f in frames do
	f.i = i
	f.active = ang(S_.home, f.C0) > 0.05
	f.full = ang(fullC0, f.C0) < 0.05
	if f.full and f.tag ~= "ult" then
		f.row, f.err, f.who, f.pos = fit(f, guess)
		guess = f.row
		f.cut = math.floor(f.row / 21) + 1
	else guess = nil end
	if i % 60 == 0 then task.wait() end
end
local dts = {} for i = 2, #frames do if frames[i].tag == frames[i - 1].tag then table.insert(dts, frames[i].t - frames[i - 1].t) end end
table.sort(dts) out.dtMedian, out.dtMax = r2(dts[#dts // 2]), r2(dts[#dts])
-- cuts per scene: a new cut where the cut number changes
local segs = {}
for _, f in frames do
	if f.row and (f.tag == "A" or f.tag == "R1" or f.tag == "R3" or f.tag == "R5" or f.tag == "run" or f.tag == "afterUlt" or f.tag == "U") then
		local into = f.row - (f.cut - 1) * 21
		if into < 0.4 then f.cut = (f.cut - 2) % 5 + 1 into += 21 end
		local s = segs[#segs]
		if not s or s.tag ~= f.tag or s.cut ~= f.cut then
			-- the tail of the previous cut runs a little past ready into the next one's rows
			if not (s and s.tag == f.tag and f.cut == s.cut % 5 + 1 and into < 2.2 and s.last >= 20.5) then segs[#segs + 1] = { tag = f.tag, cut = f.cut, first = f, last = into, frames = {} } s = segs[#segs] end
		end
		if s then
			s.last = into
			table.insert(s.frames, f)
			if not s.contact and s.cut == f.cut and into >= 6.95 then s.contact = f end
		end
	end
end
local seq, contacts, starts = {}, {}, {}
for i = #segs, 1, -1 do if #segs[i].frames < 3 then table.remove(segs, i) end end
for _, s in segs do
	seq[s.tag] = (seq[s.tag] or "") .. s.cut
	if s.contact then
		local mark for _, m in S_.marks do if m.press <= s.first.t + 0.02 and m.tag == s.tag then mark = m end end
		-- clock start of this cut from its own frames before contact
		local est = {} for _, f in s.frames do local into = f.row - (s.cut - 1) * 21 if into > 1 and into < 6.5 then table.insert(est, f.t - 0.12 * into / 7) end end
		table.sort(est)
		local t0 = est[math.max(#est // 2, 1)]
		table.insert(contacts, { tag = s.tag, cut = s.cut, st = s.contact.st, t = s.contact.t, row = r2(s.contact.row), afterStart = t0 and r2(s.contact.t - t0) or -1, afterPress = (mark and #s.frames > 0 and (starts[mark] == nil)) and r2(s.contact.t - mark.press) or nil, i = s.contact.i })
		if mark then starts[mark] = true end
	end
end
out.sequence, out.contacts = seq, contacts
-- fidelity
local fid = { max = 0, maxPos = 0, settled = 0, n = 0, over1 = 0 }
for _, f in frames do
	if f.row and f.tag ~= "run" and f.tag ~= "run0" then
		fid.n += 1
		if f.err > 1 then fid.over1 += 1 end
		if f.err > fid.max then fid.max, fid.joint, fid.row, fid.tag = f.err, f.who, r2(f.row), f.tag end
		if f.row % 21 > 4 and f.row % 21 < 20 then fid.settled = math.max(fid.settled, f.err) fid.maxPos = math.max(fid.maxPos, f.pos) end
	end
end
for k, v in fid do if type(v) == "number" then fid[k] = r2(v) end end
out.fidelity = fid
-- real parts follow the Transforms (grip constant, parts)
local ch = char()
local function corners(cf, size, nx, ny, nz)
	local out_ = {}
	for x = 0, nx do for y = 0, ny do for z = 0, nz do table.insert(out_, cf * (size * Vector3.new(x / nx - 0.5, y / ny - 0.5, z / nz - 0.5))) end end end
	return out_
end
local function boxGap(p, cf, size)
	local q = cf:PointToObjectSpace(p) local h = size / 2
	local d = Vector3.new(math.max(math.abs(q.X) - h.X, 0), math.max(math.abs(q.Y) - h.Y, 0), math.max(math.abs(q.Z) - h.Z, 0)).Magnitude
	if d == 0 then d = -math.min(h.X - math.abs(q.X), h.Y - math.abs(q.Y), h.Z - math.abs(q.Z)) end
	return d
end
local ray = RaycastParams.new() ray.FilterType = Enum.RaycastFilterType.Exclude ray.FilterDescendantsInstances = { ch } ray.RespectCanCollide = true
local hit = workspace:Raycast(S + Vector3.new(0, 4, 0), Vector3.new(0, -40, 0), ray)
local ground = hit.Position.Y
out.ground = r2(ground)
S_.ground = ground
local grip = { pos0 = nil, posDrift = 0, angDrift = 0, palm = 0, part0 = {}, edge = {} }
local clipB, clipL = {}, {}
local function deeper(t, key, d, f) if d < 0 and (not t[key] or -d > t[key][1]) then t[key] = { r2(-d), r2(f.row or -1), f.tag } end end
local leftRows = 0
for _, f in frames do
	if f.full and f.row then
		local hand = f.body.RightHand
		local rel = hand:ToObjectSpace(f.blade)
		local gp = hand:PointToObjectSpace(f.grip)
		if not grip.pos0 then grip.pos0, grip.rel0 = gp, rel end
		grip.posDrift = math.max(grip.posDrift, (gp - grip.pos0).Magnitude)
		grip.angDrift = math.max(grip.angDrift, ang(grip.rel0, rel))
		grip.part0[f.part0] = true
		local dir = (f.tip - f.grip).Unit
		local len = (f.tip - f.grip).Magnitude
		local pts = {}
		for k = -4, 24 do local s = k < 0 and k * 0.12 or len * k / 24 table.insert(pts, { f.grip + dir * s, k < 0 and "hilt" or "blade" }) end
		for _, n in BODY do
			if n ~= "RightHand" then
				for _, p in pts do
					if not (n == "RightLowerArm" and p[2] == "hilt") then deeper(clipB, p[2] .. ">" .. n, boxGap(p[1], f.body[n], f.size[n]), f) end
				end
			end
		end
		for _, ln in { "LeftHand", "LeftLowerArm" } do
			for _, p in corners(f.body[ln], f.size[ln] * 0.85, 3, 4, 3) do
				for _, tn in { "UpperTorso", "LowerTorso", "Head" } do
					local d = boxGap(p, f.body[tn], f.size[tn])
					deeper(clipL, ln .. ">" .. tn, d, f)
					if f.row >= 82 and f.row <= 88 then leftRows = math.max(leftRows, -d) end
				end
			end
		end
	end
end
local meshes = {}
local function mesh(n)
	if meshes[n] == nil then
		local ok, m = pcall(function()
			local p = ch[n]
			local em = game:GetService("AssetService"):CreateEditableMeshAsync(Content.fromUri(p.MeshId))
			local k = p.Size / p.MeshSize
			local lo, hi = Vector3.one * 1e9, -Vector3.one * 1e9
			for _, id in em:GetVertices() do local v = em:GetPosition(id) lo = lo:Min(v) hi = hi:Max(v) end
			local mid = (lo + hi) / 2
			local verts, tris = {}, {}
			for _, id in em:GetVertices() do table.insert(verts, (em:GetPosition(id) - mid) * k) end
			for _, face in em:GetFaces() do local q = em:GetFaceVertices(face) table.insert(tris, { (em:GetPosition(q[1]) - mid) * k, (em:GetPosition(q[2]) - mid) * k, (em:GetPosition(q[3]) - mid) * k }) end
			return { verts = verts, tris = tris }
		end)
		meshes[n] = ok and m or false
		if not ok then out.meshFail = tostring(m):sub(1, 120) end
	end
	return meshes[n]
end
local function inside(m, p)
	local dir = Vector3.new(0.5377, 0.6131, 0.5779).Unit
	local hits = 0
	for _, t in m.tris do
		local e1, e2 = t[2] - t[1], t[3] - t[1]
		local h = dir:Cross(e2) local det = e1:Dot(h)
		if math.abs(det) > 1e-9 then
			local s = p - t[1] local u = s:Dot(h) / det
			if u >= 0 and u <= 1 then local q = s:Cross(e1) local v = dir:Dot(q) / det if v >= 0 and u + v <= 1 and e2:Dot(q) / det > 0 then hits += 1 end end
		end
	end
	return hits % 2 == 1
end
local function closest(p, a, b, c)
	local ab, ac, ap = b - a, c - a, p - a
	local d1, d2 = ab:Dot(ap), ac:Dot(ap)
	local d00, d01, d11 = ab:Dot(ab), ab:Dot(ac), ac:Dot(ac)
	local den = d00 * d11 - d01 * d01
	if den > 1e-12 then
		local v, w = (d11 * d1 - d01 * d2) / den, (d00 * d2 - d01 * d1) / den
		if v >= 0 and w >= 0 and v + w <= 1 then return (p - (a + ab * v + ac * w)).Magnitude end
	end
	local function seg(x, y) local d = y - x local t = math.clamp((p - x):Dot(d) / math.max(d:Dot(d), 1e-12), 0, 1) return (p - (x + d * t)).Magnitude end
	return math.min(seg(a, b), seg(b, c), seg(a, c))
end
local meshClip, count = {}, 0
for k, f in frames do
	if f.full and f.row and k % 2 == 0 then
		for _, ln in { "LeftHand", "LeftLowerArm" } do
			local lm = mesh(ln)
			for _, tn in { "UpperTorso", "LowerTorso", "Head" } do
				local tm = mesh(tn)
				if lm and tm and (f.body[ln].Position - f.body[tn].Position).Magnitude < (f.size[ln].Magnitude + f.size[tn].Magnitude) / 2 then
					local stride = math.max(1, #lm.verts // 60)
					for vi = 1, #lm.verts, stride do
						local w = f.body[ln] * lm.verts[vi]
						local q = f.body[tn]:PointToObjectSpace(w)
						if boxGap(w, f.body[tn], f.size[tn]) < 0 and inside(tm, q) then
							local d = 1e9 for _, t in tm.tris do d = math.min(d, closest(q, t[1], t[2], t[3])) end
							local key = ln .. ">" .. tn .. (f.tag == "run" and " run" or "")
							deeper(meshClip, key, -d, f)
							if f.row >= 82 and f.row <= 88 then out.mesh82to88 = math.max(out.mesh82to88 or 0, r2(d)) end
						end
					end
				end
				count += 1 if count % 40 == 0 then task.wait() end
			end
		end
	end
end
out.meshClip = meshClip
local hand = ch.RightHand
local ga = hand:FindFirstChild("RightGripAttachment")
grip.fromHandCentre = r2(grip.pos0.Magnitude)
grip.fromGripAttachment = ga and r2((grip.pos0 - ga.Position).Magnitude)
grip.inHand = { r2(grip.pos0.X), r2(grip.pos0.Y), r2(grip.pos0.Z) }
grip.posDrift, grip.angDrift = r2(grip.posDrift), r2(grip.angDrift)
-- edge against motion at contact
for _, c in contacts do
	if c.tag == "A" or c.tag == "R5" then
		local i = c.i
		local a, b = frames[i - 1], frames[i + 1]
		local f = frames[i]
		local dir = (f.tip - f.grip).Unit
		local function pt(x) return x.root:PointToObjectSpace(x.grip:Lerp(x.tip, 0.75)) end
		local v = f.root:VectorToWorldSpace(pt(b) - pt(a)) / (b.t - a.t)
		local perp = v - dir * v:Dot(dir)
		local e = (f.edge - dir * f.edge:Dot(dir)).Unit
		-- also over the whole swing before contact: speed weighted
		local num, den = 0, 0
		for k = math.max(i - 5, 2), i + 1 do
			local p, q_, m = frames[k - 1], frames[k], frames[k]
			local d = (m.tip - m.grip).Unit
			local vv = m.root:VectorToWorldSpace(pt(q_) - pt(p))
			vv -= d * vv:Dot(d)
			num += vv:Dot((m.edge - d * m.edge:Dot(d)).Unit) den += vv.Magnitude
		end
		table.insert(grip.edge, { c.tag, c.cut, r2(perp.Unit:Dot(e)), r2(perp.Magnitude), r2(num / den) })
	end
end
grip.pos0, grip.rel0 = nil, nil
out.grip = grip
out.clipBlade, out.clipLeft, out.leftRows82to88 = clipB, clipL, r2(math.max(leftRows, 0))
-- feet (standing scenes)
local feet = {}
for _, foot in { "LeftFoot", "RightFoot" } do
	local r = { pinSlide = 0, pinMax = 0, pinFrames = 0, rootTravel = 0, min = 9, max = -9, slide = 0, slideMax = 0, slideFrames = 0, plantedFrames = 0, travel = 0 }
	local prev
	for _, f in frames do
		if f.tag == "A" and f.active then
			local low = 9 for _, p in corners(f.body[foot], f.size[foot], 1, 1, 1) do low = math.min(low, p.Y - ground) end
			r.min, r.max = math.min(r.min, low), math.max(r.max, low)
			if prev and prev.i == f.i - 1 then
				local d = ((f.body[foot].Position - prev.body[foot].Position) * Vector3.new(1, 0, 1)).Magnitude
				r.travel += d
				r.rootTravel += ((f.root.Position - prev.root.Position) * Vector3.new(1, 0, 1)).Magnitude
				if low < 0.1 and prev.low < 0.1 then
					local least = 9
					for x = -0.5, 0.5, 0.5 do for z = -0.5, 0.5, 0.5 do
						local at = f.size[foot] * Vector3.new(x, -0.5, z)
						least = math.min(least, (((f.body[foot] * at) - (prev.body[foot] * at)) * Vector3.new(1, 0, 1)).Magnitude)
					end end
					if least > 0.02 then r.pinSlide += least r.pinFrames += 1 r.pinMax = math.max(r.pinMax, least) end
				end
				if low < 0.1 and prev.low < 0.1 then r.plantedFrames += 1 if d > 0.02 then r.slide += d r.slideFrames += 1 r.slideMax = math.max(r.slideMax, d) end end
			end
			prev = { i = f.i, body = f.body, low = low, root = f.root }
		end
	end
	local idle for _, f in frames do if f.tag == "A" and not f.active then idle = f break end end
	local low = 9 for _, p in corners(idle.body[foot], idle.size[foot], 1, 1, 1) do low = math.min(low, p.Y - ground) end
	r.idleLow = low
	for k, v in r do r[k] = r2(v) end
	feet[foot] = r
end
out.feet = feet
-- parts against Transforms: rendered wrist vs hand-relative is covered by grip drift; idle root for scale
-- smear
local sm = { all = {}, maxBlade = 0, maxHead = 0, frames = 0, onAfter = 0, perCut = {} }
for _, s in segs do
	if s.tag == "A" then
		local n = 0
		for _, f in s.frames do
			local into = f.row - (s.cut - 1) * 21
			if into >= 3 and into <= 11 then
				for c, p in f.heads do
					local d = f.tip - f.grip
					local t = math.clamp((p - f.grip):Dot(d) / d:Dot(d), 0, 1)
					local gap = (p - (f.grip + d * t)).Magnitude
					n += 1
					table.insert(sm.all or {}, gap)
					if gap > sm.maxBlade then sm.maxBlade, sm.at = gap, { s.cut, r2(into), c } end
				end
			end
		end
		sm.perCut[#sm.perCut + 1] = { s.cut, n }
		sm.frames += n
	end
end
sm.maxBlade = r2(sm.maxBlade)
for i, f in frames do
	-- on = any beam more than 0.5 s after the pose let go
	if f.active then sm.lastActive = f.t elseif sm.lastActive and f.t - sm.lastActive > 0.5 and f.tag ~= "ult" then sm.onAfter = math.max(sm.onAfter, f.smOn) end
end
table.sort(sm.all) sm.median, sm.p90 = r2(sm.all[#sm.all // 2] or -1), r2(sm.all[math.ceil(#sm.all * 0.9)] or -1) sm.all = nil
sm.lastActive, sm.maxHead = nil, nil
out.smear = sm
-- release
local rel = {}
for _, tag in { "R1", "R3", "R5", "A", "U" } do
	local list = {} for _, f in frames do if f.tag == tag or (tag == "U" and f.tag == "afterUlt") then table.insert(list, f) end end
	local r = { releaseMax = 0, swingMax = 0, endC0 = 0 }
	local lastC, start
	for i, f in list do if f.full then start = i end end
	for i = 2, #list do
		local a, b = list[i - 1], list[i]
		for _, n in NAMES_ do
			local d = ang(a.T[n], b.T[n]) * math.min(1, (1 / 60) / math.max(b.t - a.t, 1 / 240))
			if i > start then if d > r.releaseMax then r.releaseMax, r.joint, r.at = d, n, i end elseif b.full then r.swingMax = math.max(r.swingMax, d) end
		end
	end
	if r.at then r.series = {} for i = math.max(r.at - 3, 2), math.min(r.at + 3, #list) do table.insert(r.series, r2(ang(list[i - 1].T[r.joint], list[i].T[r.joint]))) end r.rowBefore = -1 for i = r.at, 1, -1 do if list[i].row then r.rowBefore = r2(list[i].row) r.sinceFull = r2(list[r.at].t - list[i].t) break end end r.at = nil end
	r.endC0 = r2(ang(S_.home, list[#list].C0))
	r.activeAtEnd = list[#list].active
	r.releaseMax, r.swingMax = r2(r.releaseMax), r2(r.swingMax)
	rel[tag] = r
end
out.release = rel
-- running
local run_ = { speed = 0, legVsLive = 0, armVsLive = 0, waistYawMax = 0, hipAmpRun0 = 0, hipAmp = 0, pelvisVsLive = 0 }
local function yaw(f) local v = f.root:VectorToObjectSpace(f.body.UpperTorso.LookVector) return math.deg(math.atan2(-v.X, -v.Z)) end
local amp = {}
local prevf
for _, f in frames do
	if f.tag == "run" or f.tag == "run0" then
		if prevf then
			local v = ((f.root.Position - prevf.root.Position) * Vector3.new(1, 0, 1)).Magnitude / math.max(f.t - prevf.t, 1 / 240)
			if f.tag == "run" and f.full and v > 4 then
				run_.speed = math.max(run_.speed, v)
				for _, n in { "RightHip", "RightKnee", "RightAnkle", "LeftHip", "LeftKnee", "LeftAnkle" } do if f.L[n] then run_.legVsLive = math.max(run_.legVsLive, ang(f.L[n], f.T[n])) end end
				run_.armVsLive = math.max(run_.armVsLive, ang(f.L.RightShoulder, f.T.RightShoulder))
				run_.pelvisVsLive = math.max(run_.pelvisVsLive, ang(f.L.Root, f.T.Root))
				run_.waistYawMax = math.max(run_.waistYawMax, math.abs(yaw(f)))
			end
		end
		local x = f.T.RightHip:ToEulerAnglesXYZ()
		local k = f.tag == "run0" and "a" or (f.full and "b" or "c")
		local e = amp[k] or { 9, -9 } amp[k] = e e[1] = math.min(e[1], x) e[2] = math.max(e[2], x)
		prevf = f
	end
end
if amp.a then run_.hipAmpRun0 = math.deg(amp.a[2] - amp.a[1]) end
if amp.b then run_.hipAmp = math.deg(amp.b[2] - amp.b[1]) end
local standYaw = 0 for _, f in frames do if f.tag == "A" and f.full then standYaw = math.max(standYaw, math.abs(yaw(f))) end end
run_.standWaistYawMax = standYaw
for k, v in run_ do run_[k] = r2(v) end
for _, pair in { { "waistStand", "A" }, { "waistRun", "run" } } do
	local m, step, prevf2 = 0, 0, nil
	for _, f in frames do
		if f.tag == pair[2] and f.full then
			m = math.max(m, ang(CFrame.identity, f.T.Waist))
			if prevf2 and prevf2.i == f.i - 1 then step = math.max(step, ang(prevf2.T.Waist, f.T.Waist)) end
			prevf2 = f
		end
	end
	run_[pair[1]] = r2(m) run_[pair[1] .. "Step"] = r2(step)
end
out.running = run_
-- ultimate then basic
local u = {}
for _, tag in { "U", "ult", "afterUlt" } do
	local e = { n = 0, activeClip = 0, c0Max = 0, part0 = "" }
	for _, f in frames do if f.tag == tag then e.n += 1 if f.full then e.activeClip += 1 end e.c0Max = math.max(e.c0Max, ang(S_.home, f.C0)) e.part0 = f.part0 e.endC0 = r2(ang(S_.home, f.C0)) end end
	e.c0Max = r2(e.c0Max) e.shoulderRange = 0 local first for _, f in frames do if f.tag == tag then first = first or f.T.RightShoulder e.shoulderRange = math.max(e.shoulderRange, r2(ang(first, f.T.RightShoulder))) end end u[tag] = e
end
out.ult = u
-- picture indices: wind-up, contact, follow-through of each cut of the first five in scene A
local picks = {}
local got = 0
for _, s in segs do
	if s.tag == "A" and got < 5 then
		got += 1
		local function at(row) local best, d = s.frames[1], 99 for _, f in s.frames do local x = math.abs(f.row - (s.cut - 1) * 21 - row) if x < d then best, d = f, x end end return best end
		picks[got] = { cut = s.cut, i = { at(3).i, at(7).i, at(14).i }, rows = { r2(at(3).row), r2(at(7).row), r2(at(14).row) } }
	end
end
out.picks = picks
out.errors = S_.errors
local trace = {}
for _, f in frames do if f.row and f.tag == "A" then table.insert(trace, { r2(f.t - frames[1].t), r2(f.row), r2(f.err) }) end end
out.trace = trace
_G.qaSpear = { sword = { parts = S_.parts, clips = { a = { frames = frames } } } }
return J(out)
