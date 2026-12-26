"""Short Play: does the sword ultimate move the body between two basic attacks, and which avatar meshes can be read.
python -B -X utf8 tools/qa-sword-ult.py  (QA_STUDIO_ID)"""
import importlib.util, json, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("sw", ROOT / "tools" / "qa-sword-anim.py")
sw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sw)
q = sw.q

CODE = r'''
local out = { mesh = {} }
local ch = char()
for _, n in { "Head", "UpperTorso", "LowerTorso", "LeftLowerArm", "LeftHand" } do
	local ok, e = pcall(function() local em = game:GetService("AssetService"):CreateEditableMeshAsync(Content.fromUri(ch[n].MeshId)) return #em:GetVertices() end)
	out.mesh[n] = ch[n].ClassName .. " " .. (ok and tostring(e) or "unreadable")
end
toStand() task.wait(1)
local atk, ult = rs.FieldCombat.Attack, rs.FieldCombat.Ultimate
local w = ch.Weapon:FindFirstChild("WeaponGrip", true)
local home = w.C0
local function turned() local _, a = home:ToObjectSpace(w.C0):ToAxisAngle() return math.floor(math.deg(math.abs(a))) end
local function watch(sec)
	local first, far, t = nil, 0, os.clock()
	while os.clock() - t < sec do
		run.PostSimulation:Wait()
		local p = root().CFrame:PointToObjectSpace(ch.RightHand.Position)
		first = first or p
		far = math.max(far, (p - first).Magnitude)
	end
	return math.floor(far * 100) / 100
end
out.ready0 = tostring(me:GetAttribute("UltimateReady"))
atk:Fire(true) task.wait(0.1) atk:Fire(false)
out.basic1 = watch(1.4)
ult:Fire(true) task.wait(0.15) ult:Fire(false)
out.ready1 = tostring(me:GetAttribute("UltimateReady"))
out.ultHandTravel = watch(3.5)
out.afterUltC0 = turned()
atk:Fire(true) task.wait(0.1) out.basic2C0 = turned() atk:Fire(false)
out.basic2 = watch(1.4)
out.endC0 = turned()
return J(out)
'''

q.studio.timeout = 90
q.studio.connect()
found = q.find()
q.SID = found["id"]
assert found["mode"] != "Play"
q.tool("start_stop_play", is_start=True)
try:
    time.sleep(4)
    q.get("task.wait(3)\n" + q.SETUP)
    q.lua(sw.SERVER_SETUP, "Server")
    time.sleep(3)
    print(json.dumps(q.get(CODE)))
finally:
    q.tool("start_stop_play", is_start=False)
    q.studio.close()
