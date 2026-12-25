"""Phone follow camera: which change at the landing frame keeps the view behind the lord. Playtest only, needs QA_STUDIO_ID."""
import json, os, sys, time
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
src = (ROOT / "tools/qa-tutorial.py").read_text(encoding="utf-8").split("\nmain()\n")[0]
sys.path.append(str(ROOT / "tools"))
sys.argv = ["qa-tutorial.py", "phone"]
T = {"__file__": str(ROOT / "tools/qa-tutorial.py"), "__name__": "qat"}
exec(compile(src, "qa-tutorial.py", "exec"), T)

PROBE = r'''
local run = game:GetService("RunService")
local me = game.Players.LocalPlayer
local cam = workspace.CurrentCamera
task.wait(3)
local function root() return me.Character.HumanoidRootPart end
local function yw(v) return math.floor(math.deg(math.atan2(-v.X, -v.Z))) end
local out = { type = cam.CameraType.Name, src = {} }
for _, d in me.PlayerScripts:GetDescendants() do
	if d.Name == "ClassicCamera" then
		local ok, s = pcall(function() return d.Source end)
		if not ok then table.insert(out.src, "no source") continue end
		local n = 0
		for line in (s .. "\n"):gmatch("([^\n]*)\n") do
			n += 1
			if line:find("lastCameraTransform") or line:find("lastUpdate") or line:find("function ClassicCamera:Enable") or line:find("isFollow") then table.insert(out.src, n .. " " .. line:gsub("^%s+", "")) end
		end
	end
end
local function jump(tag, hook)
	local p = root().Position
	local dir = (tag:len() % 2 == 0) and 1 or -1
	me.Character:PivotTo(CFrame.new(p + Vector3.new(120 * dir, 3, 60)) * CFrame.Angles(0, math.rad(math.random(0, 359)), 0))
	local frame = 0
	run:BindToRenderStep("QaHook", Enum.RenderPriority.Camera.Value - 4, function() frame += 1 hook(frame) end)
	task.wait(1.5)
	run:UnbindFromRenderStep("QaHook")
	cam.CameraType = Enum.CameraType.Custom
	local err = math.abs((yw(cam.CFrame.LookVector) - yw(root().CFrame.LookVector) + 180) % 360 - 180)
	out[tag] = { err = err, pitch = math.floor(math.deg(math.asin(cam.CFrame.LookVector.Y))), dist = math.floor((cam.CFrame.Position - cam.Focus.Position).Magnitude) }
	task.wait(1.5)
end
local function behind()
	local look, want = cam.CFrame.LookVector, root().CFrame.LookVector
	local turn = math.atan2(-want.X, -want.Z) - math.atan2(-look.X, -look.Z)
	local focus = root().Position + Vector3.new(0, 1.5, 0)
	local dist = (cam.CFrame.Position - cam.Focus.Position).Magnitude
	local rot = CFrame.Angles(0, turn, 0) * cam.CFrame.Rotation
	cam.CFrame = rot + (focus - rot.LookVector * dist)
	cam.Focus = CFrame.new(focus)
end
local kids = {} for _, c in me.PlayerScripts:GetChildren() do table.insert(kids, c.Name) end out.kids = kids
jump("A_now", function() end)
for _, n in { 1, 3, 8 } do
	jump("B_scriptable" .. n, function(f)
		if f <= n then cam.CameraType = Enum.CameraType.Scriptable behind()
		elseif f == n + 1 then cam.CameraType = Enum.CameraType.Custom end
	end)
end
jump("D_subject", function(f)
	local h = me.Character.Humanoid
	if f == 1 then cam.CameraSubject = root() behind() elseif f == 2 then cam.CameraSubject = h end
end)
jump("A2_now", function() end)
return game:GetService("HttpService"):JSONEncode(out)
'''

studio = T["studio"]
studio.connect()
T["SID"] = os.environ["QA_STUDIO_ID"]
mine = [s for s in json.loads(T["tool"]("list_roblox_studios"))["studios"] if s["id"] == T["SID"]]
if not mine or mine[0]["mode"] != "Edit":
    sys.exit("Studio not in Edit: %s" % mine)
started = False
try:
    T["device"]('sv:SetDeviceAsync("iphone_7") task.wait(1) sv:SetOrientationAsync(Enum.ScreenOrientation.LandscapeRight) task.wait(1) return "1"')
    T["tool"]("start_stop_play", is_start=True)
    started = True
    time.sleep(8)
    out = T["get"](PROBE)
    (ROOT / "scratch-shots/qa-follow-probe.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(out, ensure_ascii=False))
finally:
    if started:
        T["tool"]("start_stop_play", is_start=False)
        time.sleep(3)
    print("device", T["device"]('sv:StopSimulationAsync() task.wait(1) return tostring(sv:GetDeviceAsync())'))
    studio.close()
