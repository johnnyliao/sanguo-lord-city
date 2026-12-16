-- AnimShot: helpers for verification screenshots (Client datamodel, Play mode).
-- Install it as ReplicatedStorage.AnimShot (ModuleScript). Typical use in one execute_luau call:
--   local S = require(game.ReplicatedStorage.AnimShot)
--   S.fxOff(gear)                         -- particles, beams, trails, lights off
--   S.hide({pauldronL, cape})             -- see-through occluders for a limb check (S.unhide() restores)
--   S.frame({head, leftFoot, spearTip}, Vector3.new(4, 1.5, 6), root.CFrame)  -- auto-fit camera, kept bound
--   S.exposure(1.5)
-- Then take the idle shot and the hit shot WITHOUT calling S.frame again, so both images share one camera.
local RS = game:GetService("RunService")
local M = {}
local hidden = {}

-- Safe box in viewport fractions: the bottom area holds the preview's button bar.
M.SAFE = { x0 = 0.06, x1 = 0.94, y0 = 0.06, y1 = 0.66 }

function M.fxOff(root)
	for _, d in root:GetDescendants() do
		if d:IsA("ParticleEmitter") then
			d.Enabled = false
			d:Clear()
		elseif d:IsA("Beam") or d:IsA("Trail") or d:IsA("Light") then
			d.Enabled = false
		end
	end
end

function M.hide(parts)
	for _, p in parts do
		if p:IsA("BasePart") and hidden[p] == nil then
			hidden[p] = p.LocalTransparencyModifier
			p.LocalTransparencyModifier = 1
		end
		for _, d in p:GetDescendants() do
			if d:IsA("BasePart") and hidden[d] == nil then
				hidden[d] = d.LocalTransparencyModifier
				d.LocalTransparencyModifier = 1
			end
		end
	end
end

function M.unhide()
	for p, v in hidden do
		if p.Parent then p.LocalTransparencyModifier = v end
	end
	hidden = {}
end

function M.exposure(v)
	game:GetService("Lighting").ExposureCompensation = v
end

-- Fit the points into M.SAFE. dir is the camera offset in the basis frame (X right, Y up, Z forward).
-- The camera stays bound until M.release(); the real 3D viewport is smaller than the Studio window, so this
-- measures with WorldToViewportPoint instead of guessing from the window size.
function M.frame(items, dir, basis)
	local cam = workspace.CurrentCamera
	local pts = {}
	for _, it in items do
		table.insert(pts, typeof(it) == "Vector3" and it or (it:IsA("Attachment") and it.WorldPosition or it.Position))
	end
	local c = Vector3.zero
	for _, p in pts do c += p end
	c /= #pts
	local offset = basis.RightVector * dir.X + Vector3.new(0, dir.Y, 0) + basis.LookVector * dir.Z
	local unit = offset.Unit
	local dist = offset.Magnitude
	local center = c
	for _ = 1, 12 do
		cam.CameraType = Enum.CameraType.Scriptable
		cam.CFrame = CFrame.lookAt(center + unit * dist, center)
		local vs = cam.ViewportSize
		local x0, x1, y0, y1 = math.huge, -math.huge, math.huge, -math.huge
		for _, p in pts do
			local v = cam:WorldToViewportPoint(p)
			x0, x1 = math.min(x0, v.X / vs.X), math.max(x1, v.X / vs.X)
			y0, y1 = math.min(y0, v.Y / vs.Y), math.max(y1, v.Y / vs.Y)
		end
		local s = M.SAFE
		local need = math.max((x1 - x0) / (s.x1 - s.x0), (y1 - y0) / (s.y1 - s.y0))
		-- shift the aim so the box centre lands on the safe-box centre (screen y grows downward)
		local dx = (x0 + x1) / 2 - (s.x0 + s.x1) / 2
		local dy = (y0 + y1) / 2 - (s.y0 + s.y1) / 2
		local cf = cam.CFrame
		local scale = dist * math.tan(math.rad(cam.FieldOfView) / 2) * 2
		center += cf.RightVector * dx * scale * vs.X / vs.Y - cf.UpVector * dy * scale
		dist *= math.clamp(need / 0.95, 0.5, 2)
		if math.abs(need - 0.95) < 0.03 and math.abs(dx) < 0.01 and math.abs(dy) < 0.01 then break end
	end
	local final = cam.CFrame
	pcall(function() RS:UnbindFromRenderStep("AnimShotCam") end)
	RS:BindToRenderStep("AnimShotCam", Enum.RenderPriority.Last.Value + 10, function()
		cam.CameraType = Enum.CameraType.Scriptable
		cam.CFrame = final
	end)
	return final
end

function M.release()
	pcall(function() RS:UnbindFromRenderStep("AnimShotCam") end)
end

return M
