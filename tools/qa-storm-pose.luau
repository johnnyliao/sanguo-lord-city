-- Play, Client datamodel, after tools/qa-storm-server.luau or the barrage server script. Measures 一瞬千斬 per stroke.
-- Prefix: qaWalk (bool, real cast on the run), qaSim (bool: drive the swing with a fake clock; qaEdit(STROKES) may first
-- change the strokes in this context, for tuning without a code edit), qaTrace (stroke number: per-frame dump),
-- qaStart (sim: clock start, strokes before it are skipped). yp = blade yaw/pitch at contact; slam: up = highest tip
-- above the head before contact, lh = left hand to right hand at contact (studs).
local P = game.Players.LocalPlayer
local RS = game:GetService("RunService")
local CUTS = require(game.ReplicatedStorage.TS.thousandSlashes).STORM_CUTS
local TS = P.PlayerScripts:WaitForChild("TS", 10)
local FW = require(TS.fieldWeapon)
local STROKES = require(TS.stormStrokes).STORM_STROKES
local ch = P.Character
local root, hum, hand, head = ch.HumanoidRootPart, ch.Humanoid, ch.RightHand, ch.Head
local SPOT = Vector3.new(300, 3.85, 300)
if (root.Position - SPOT).Magnitude > 0.5 or qaWalk then
	root.CFrame = CFrame.lookAt(SPOT, SPOT + Vector3.new(0, 0, -1))
	task.wait(1.2)
end
P:SetAttribute("FieldInputLocked", false)
task.wait(0.2)
local weapon = ch:FindFirstChild("Weapon")
local weld = weapon:FindFirstChild("WeaponGrip", true)
local blade = weld.Parent
local function joint(name)
	for _, d in ch:GetDescendants() do
		if d.Name == name and (d:IsA("AnimationConstraint") or d:IsA("Motor6D")) then return d end
	end
end
local joints = { wrist = joint("RightWrist"), elbow = joint("RightElbow"), waist = joint("Waist") }
local elbowAt = ch.RightLowerArm:FindFirstChild("RightElbowRigAttachment")
local ray = RaycastParams.new()
ray.FilterType = Enum.RaycastFilterType.Exclude
ray.FilterDescendantsInstances = { ch }
ray.RespectCanCollide = true
local floorY = workspace:Raycast(root.Position, Vector3.new(0, -30, 0), ray).Position.Y
local feet = { ch.RightFoot, ch.LeftFoot }
local rest = { feet[1].Position.Y, feet[2].Position.Y }
local tipAttr = blade:GetAttribute("BladeEnd")
local function tipWorld()
	if typeof(tipAttr) == "Vector3" then return blade.CFrame:PointToWorldSpace(tipAttr * blade.Size) end
	local bd = blade:GetAttribute("BladeDir") or Vector3.new(-0.8184, 0.5747, -0.0003)
	local s = blade.Size
	return blade.CFrame:PointToWorldSpace(weld.C1.Position + bd.Unit * math.max(s.X, s.Y, s.Z))
end
local samples, t0, lastSide = {}, nil, nil
local clock = { time = 0, speed = 1 }
local function sample(t)
	local f = root.CFrame
	local tip = tipWorld()
	local s = {
		t = t, hand = f:PointToObjectSpace(hand.Position), tip = f:PointToObjectSpace(tip),
		blade = f:VectorToObjectSpace((tip - hand.Position).Unit), tipY = tip.Y - floorY,
		lhand = f:PointToObjectSpace(ch.LeftHand.Position),
		pelvis = f:PointToObjectSpace(ch.LowerTorso.Position),
		hipY = f:VectorToObjectSpace(ch.LowerTorso.CFrame.LookVector),
		chestY = f:VectorToObjectSpace(ch.UpperTorso.CFrame.LookVector),
		head = f:PointToObjectSpace(head.Position), elbowPos = f:PointToObjectSpace(elbowAt.WorldPosition),
		clear = ch:GetAttribute("SlashDbgBladeClear"), part = ch:GetAttribute("SlashDbgBladeClearPart"),
		clamp = ch:GetAttribute("SlashDbgClamp"), swing = ch:GetAttribute("SlashDbgWristSwing"),
		side = ch:GetAttribute("SlashDbgLElbowSide"), feet = { feet[1].Position, feet[2].Position },
	}
	for k, j in joints do s[k] = j.Transform.Rotation end
	samples[#samples + 1] = s
end
if qaSim then
	if qaEdit then qaEdit(STROKES) end
	local sw = FW.createWeaponSwing(ch, "sword", clock)
	task.wait(qaPrepare or 1.5)
	local stroke = 1
	clock.time = qaStart or 0
	while stroke <= #STROKES and STROKES[stroke].start < clock.time - 1e-4 do stroke += 1 end
	while clock.time <= (qaEnd or 2.75) do
		while stroke <= #STROKES and clock.time >= STROKES[stroke].start - 1e-4 do
			sw.barrage(stroke - 1)
			stroke += 1
		end
		RS.Heartbeat:Wait()
		local dt = qaDt or 1 / 60
		sample(clock.time + dt)
		clock.time += dt
	end
	sw.destroy()
else
	local action = game.ReplicatedStorage.FieldCombat.Ultimate
	local c1 = action.Pressed:Connect(function() t0 = t0 or os.clock() end)
	local c3 = RS.Heartbeat:Connect(function()
		if t0 then sample(os.clock() - t0) end
	end)
	if qaWalk then
		hum:MoveTo(root.Position + Vector3.new(14, 0, -36))
		task.wait(0.4)
	end
	action:Fire(true)
	task.wait()
	action:Fire(false)
	task.wait(3.0)
	c1:Disconnect() c3:Disconnect()
end
if #samples == 0 then return "no samples: cast did not start (cooldown?)" end

local radius = head.Size.X / 2
local function at(key, t)
	for i = 2, #samples do
		if samples[i].t >= t then
			local p, q = samples[i - 1], samples[i]
			return p[key]:Lerp(q[key], math.clamp((t - p.t) / math.max(q.t - p.t, 1e-5), 0, 1))
		end
	end
	return samples[#samples][key]
end
local function yawOf(b) return math.deg(math.atan2(b.X, -b.Z)) end
local function pitchOf(b) return math.deg(math.asin(math.clamp(b.Y / b.Magnitude, -1, 1))) end
local lines = {}
local total = { clamp = 0, flips = 0 }
local events = {}
for i, c in CUTS do
	local from = i == 1 and 0 or STROKES[i].start
	local to = i == #CUTS and 2.6 or STROKES[i + 1].start
	local slam = i == #CUTS
	-- When the blade passes the front, the way the cut travels (yaw through 0; the slam: pitch through 0 going down).
	local err = nil
	for k = 2, #samples do
		local p, q = samples[k - 1], samples[k]
		if q.t >= c.at - 0.13 and q.t <= c.at + 0.13 then
			local a, b
			if slam then
				if math.abs(yawOf(q.blade)) < 90 then a, b = pitchOf(p.blade), pitchOf(q.blade) end
			else
				local dir = c.cut.X > 0 and -1 or 1
				a, b = yawOf(p.blade) * dir, yawOf(q.blade) * dir
				if math.abs(a - b) > 180 then a = nil end
			end
			if a and a > 0 and b <= 0 then
				local x = p.t + (q.t - p.t) * a / (a - b) - c.at
				if not err or math.abs(x) < math.abs(err) then err = x end
			end
		end
	end
	local b = at("blade", c.at)
	local ang = math.deg(math.acos(math.clamp(-b.Z / b.Magnitude, -1, 1)))
	local m = { wrist = 0, elbow = 0, waist = 0, wb = 0, clamp = 0, tip = 99, bf = 0, br = 0, af = 0, ar = 0, clear = 99, part = "" }
	for k, s in samples do
		if s.t >= from and s.t < to then
			-- Joint rates are held to the limits outside the strike frames only (contact -0.055 .. +0.045; the slam, whose downstroke starts earlier, from -0.085).
			if k > 1 and not (s.t > c.at - (slam and 0.085 or 0.055) and s.t < c.at + 0.045) then
				local p = samples[k - 1]
				local scale = math.min(1, (1 / 60) / math.max(s.t - p.t, 1e-4))
				for name in joints do
					local _, a = (p[name]:Inverse() * s[name]):ToAxisAngle()
					m[name] = math.max(m[name], math.deg(math.abs((a + math.pi) % (2 * math.pi) - math.pi)) * scale)
				end
			end
			if s.clamp == 1 then m.clamp += 1 total.clamp += 1 end
			if slam and (s.clamp == 1 or s.tipY < 0) then events[#events + 1] = string.format("low %.3f tip %.2f clamp %d", s.t - c.at, s.tipY, s.clamp or 0) end
			if s.side and lastSide and s.side ~= lastSide then total.flips += 1 events[#events + 1] = string.format("flip %d@%.3f->%d", i, s.t - c.at, s.side) end
			lastSide = s.side or lastSide
			m.wb = math.max(m.wb, s.swing or 0)
			m.tip = math.min(m.tip, s.tipY)
			if s.clear and s.clear < m.clear then m.clear, m.part = s.clear, s.part end
			local function across(u, v)
				local front, right = false, false
				for n = 0, 12 do
					local q = u:Lerp(v, n / 12)
					-- front view: viewer at -Z (forward). right view: viewer at +X.
					if Vector2.new(q.X - s.head.X, q.Y - s.head.Y).Magnitude < radius + 0.1 and q.Z < s.head.Z - radius * 0.5 then front = true end
					if Vector2.new(q.Z - s.head.Z, q.Y - s.head.Y).Magnitude < radius + 0.1 and q.X > s.head.X + radius * 0.5 then right = true end
				end
				return front, right
			end
			local f1, r1 = across(s.hand, s.tip)
			local f2, r2 = across(s.elbowPos, s.hand)
			if f1 then events[#events + 1] = string.format("face %d@%.3f yp %.0f/%.0f hand %.1f %.1f %.1f head %.1f", i, s.t - c.at, yawOf(s.blade), pitchOf(s.blade), s.hand.X, s.hand.Y, s.hand.Z, s.head.Y) end
			if f1 then m.bf += 1 end if r1 then m.br += 1 end if f2 then m.af += 1 end if r2 then m.ar += 1 end
		end
	end
	if qaSim and c.at < (qaStart or 0) then continue end
	local extra = string.format("yp %.0f/%.0f", yawOf(b), pitchOf(b))
	if slam then
		local up = -99
		for _, s in samples do if s.t >= from and s.t < c.at then up = math.max(up, s.tip.Y - s.head.Y) end end
		extra = string.format("%s up %.2f lh %.2f", extra, up, (at("lhand", c.at) - at("hand", c.at)).Magnitude)
	end
	do
		-- Tip speed at contact; pelvis fall (highest in the wind-up minus at contact), hip and chest turn over the 0.13 s before.
		local spd = (at("tip", c.at + 1 / 60) - at("tip", c.at - 1 / 60)).Magnitude * 30
		local top, h0, h1, k0, k1 = -99, 999, -999, 999, -999
		local a0, a1, b0, b1 = 999, -999, 999, -999
		for _, s in samples do
			if s.t >= c.at - 0.13 and s.t <= c.at + 0.02 then
				top = math.max(top, s.pelvis.Y)
				local h, k = yawOf(s.hipY), yawOf(s.chestY)
				h0, h1, k0, k1 = math.min(h0, h), math.max(h1, h), math.min(k0, k), math.max(k1, k)
				if s.t <= c.at - 0.012 then a0, a1, b0, b1 = math.min(a0, h), math.max(a1, h), math.min(b0, k), math.max(b1, k) end
			end
		end
		-- Peak tip speed near the contact, when it happens, and how long the tip stays above half of it (the strike time).
		local peak, when, wide = 0, 0, 0
		local v = {}
		for k = 2, #samples do
			local p, q = samples[k - 1], samples[k]
			local m = (p.t + q.t) / 2
			if m >= c.at - 0.1 and m <= c.at + 0.08 then
				local speed = (q.tip - p.tip).Magnitude / math.max(q.t - p.t, 1 / 120)
				v[#v + 1] = { m - c.at, speed, q.t - p.t }
				if speed > peak then peak, when = speed, m - c.at end
			end
		end
		for _, e in v do if e[2] >= peak / 2 then wide += e[3] end end
		extra = string.format("%s spd %.0f peak %.0f@%+.3f strike %.3f drop %.2f hip %.0f chest %.0f", extra, spd, peak, when, wide, top - at("pelvis", c.at).Y, h1 - h0, k1 - k0)
		extra = string.format("%s pre %.0f/%.0f", extra, a1 - a0, b1 - b0)
	end
	lines[#lines + 1] = string.format("%d dt %s ang %.0f wr %.0f el %.0f wa %.0f wb %.0f clamp %d tip %.2f face %d/%d/%d/%d clear %.2f %s %s",
		i, err and string.format("%+.3f", err) or "none", ang, m.wrist, m.elbow, m.waist, m.wb, m.clamp, m.tip, m.bf, m.br, m.af, m.ar, m.clear, m.part, extra)
	if qaTrace == i then
		for _, s in samples do
			if s.t >= from and s.t < to then
				lines[#lines + 1] = string.format(" t%.3f yaw %.0f pitch %.0f hand %.1f %.1f %.1f head %.1f", s.t, yawOf(s.blade), pitchOf(s.blade), s.hand.X, s.hand.Y, s.hand.Z, s.head.Y)
			end
		end
	end
end
-- Foot slide: horizontal travel while the sole is on the floor.
local slide = { 0, 0 }
for k = 2, #samples do
	for n = 1, 2 do
		local p, q = samples[k - 1].feet[n], samples[k].feet[n]
		if q.Y < rest[n] + 0.08 and p.Y < rest[n] + 0.08 then slide[n] += Vector2.new(q.X - p.X, q.Z - p.Z).Magnitude end
	end
end
local last = 0
for _, s in samples do if s.swing then last = s.t end end
return string.format("end %.3f walk %s sim %s weapon %s frames %d clamp %d lFlips %d footSlide R %.2f L %.2f\n%s", last, tostring(qaWalk), tostring(qaSim),
	tostring(ch:GetAttribute("FieldWeapon")), #samples, total.clamp, total.flips, slide[1], slide[2], table.concat(lines, "\n") .. "\n" .. table.concat(events, "; "))
