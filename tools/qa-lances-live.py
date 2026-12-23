"""python -B -X utf8 tools/qa-lances-live.py LABEL [WAIT] [spear|sword|fan]: a fresh Play, then the first and second real spear ultimate
on three bandits, filmed live (about a minute). Prints ms:near-white% per frame; frames in the temp folder lance-live/LABEL."""
import subprocess, sys, tempfile, time
from collections import Counter
from pathlib import Path
from qa_studio import Studio
ROOT = Path(__file__).resolve().parent.parent
WAIT = float(sys.argv[2]) if len(sys.argv) > 2 else 0  # extra seconds before the first cast; then only that one
WEAPON = sys.argv[3] if len(sys.argv) > 3 else "spear"
OUT = Path(tempfile.gettempdir()) / "lance-live" / sys.argv[1]
st = Studio(timeout=60); st.connect()
def call(tool, **a):
    sid = [s for s in st.call(Counter(), "list_roblox_studios")["studios"] if s.get("placeId") == 93066359830413][0]["id"]
    return st.rpc("tools/call", dict(name=tool, arguments=dict(studio_id=sid, **a)))["content"][0]["text"]
lua = lambda kind, code: call("execute_luau", datamodel_type=kind, code=code)
SETUP = '''local P=game.Players:GetPlayers()[1] local S=Vector3.new(300,3.85,300) P:SetAttribute("DebugFieldWeapon","sword")
local h=P.Character.Humanoid h.MaxHealth,h.Health=1e5,1e5 workspace:SetAttribute("DevClearBandits",true) task.wait(.3)
P.Character:PivotTo(CFrame.lookAt(S,S-Vector3.zAxis)) task.wait(.5) workspace:SetAttribute("DevSpawnBandits",3) task.wait(1.5) return 1'''
PLACE = '''local P=game.Players:GetPlayers()[1] local S=Vector3.new(300,3.85,300) P:SetAttribute("DebugFieldWeapon","spear")
P.Character:PivotTo(CFrame.lookAt(S,S-Vector3.zAxis)) for i,m in game:GetService("CollectionService"):GetTagged("FieldEnemy") do m.Humanoid.WalkSpeed=0
m.Humanoid.MaxHealth,m.Humanoid.Health=1e5,1e5 m:PivotTo(CFrame.new(S+Vector3.new((i-2)*5,0,-11))) end return 1'''
OPEN = '''local P=game.Players.LocalPlayer game:GetService("RunService").Heartbeat:Connect(function() if P:GetAttribute("FieldInputLocked") then P:SetAttribute("FieldInputLocked",false) end end)
for _,g in P.PlayerGui:GetChildren() do if g.Name:find("Tutorial") then g.Enabled=false end end
local c=workspace.CurrentCamera c.CameraType=Enum.CameraType.Scriptable c.CFrame=CFrame.lookAt(Vector3.new(300,11.85,317),Vector3.new(300,6.35,288)) return 1'''
CAST = '''task.delay(DELAY,function() local a=game.ReplicatedStorage.FieldCombat.Ultimate a:Fire(true) task.wait() a:Fire(false) end) return 1'''
PLACE = PLACE.replace('"spear"', f'"{WEAPON}"')
try:
    call("start_stop_play", is_start=True); time.sleep(6)
    lua("Server", SETUP); lua("Client", OPEN); lua("Server", PLACE); time.sleep(2 + WAIT); ult = 0
    for n in ("first",) if WAIT else ("first", "second"):
        time.sleep(max(0, 12.6 - (time.time() - ult))); lua("Server", PLACE)
        film = subprocess.Popen(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(ROOT / "tools/qa-lances-live.ps1"), "-Dir", str(OUT / n), "-Seconds", "5.8"], stdout=subprocess.PIPE, text=True)
        lua("Client", CAST.replace("DELAY", "1.2")); ult = time.time() + 1.2
        print(n, " ".join(film.communicate()[0].split()), flush=True)
finally:
    call("start_stop_play", is_start=False); st.close()
