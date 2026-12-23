"""python -B tools/qa-lances-first.py LABEL [WAIT]: a fresh Play, then the very first spear ultimate WAIT seconds in, held at
1.9 s and shot at once and again later. White cards show as near-white pixels that are gone in the later shot."""
import json, subprocess, sys, time
from collections import Counter
from pathlib import Path
from qa_studio import Studio
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "scratch-shots"
CHUNK = (ROOT / "tools/qa-lances.luau").read_text(encoding="utf-8")
PS = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(ROOT / "tools/qa-lances-img.ps1")]
label, wait = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 5
RECT = "3 196 1237 452"
studio = Studio(timeout=120); studio.connect()
def place():
    return [s for s in studio.call(Counter(), "list_roblox_studios")["studios"] if s.get("placeId") == 93066359830413][0]
sid = place()
def call(tool, **a):
    return studio.rpc("tools/call", dict(name=tool, arguments=dict(studio_id=place()["id"], **a)))["content"][0]["text"]
def lua(mode): return call("execute_luau", datamodel_type="Client", code=f'local MODE,AGE,SIDE="{mode}",1.9,false\n' + CHUNK)
# The real key, never require(): that hands back a second copy of the module with its own textures.
FIRST = '''local P=game.Players.LocalPlayer
workspace:SetAttribute("QALanceAge",1.9) P:SetAttribute("FieldInputLocked",false) task.wait(0.3)
local a=game.ReplicatedStorage.FieldCombat.Ultimate a:Fire(true) task.wait() a:Fire(false)
local t0=os.clock() while not workspace:FindFirstChild("ThunderLances") and os.clock()-t0<3 do task.wait() end
if not workspace:FindFirstChild("ThunderLances") then return "NO CAST" end
task.wait(0.1) local by={} for _,b in workspace.ThunderLances.Host:GetChildren() do if b:IsA("Beam") and b.Enabled then local k=b.Texture=="" and "plain" or b.Texture:match("%d+") by[k]=(by[k] or 0)+1 end end
by.readyIn=workspace:GetAttribute("LanceReadyIn")
return string.format("play %.1fs ",time())..game:GetService("HttpService"):JSONEncode(by)'''
END = 'workspace:SetAttribute("QALanceAge",4) return 1'
def white(p):
    code = ("Add-Type -AssemblyName System.Drawing; $b=[Drawing.Bitmap]::FromFile('%s'); $n=0; $t=0; "
            "for($y=0;$y -lt $b.Height;$y+=5){for($x=0;$x -lt $b.Width;$x+=5){$c=$b.GetPixel($x,$y); $t++; "
            "if($c.R -gt 225 -and $c.G -gt 225 -and $c.B -gt 225){$n++}}}; [math]::Round(100*$n/$t,2)" % p)
    return subprocess.run(["powershell", "-NoProfile", "-Command", code], capture_output=True, text=True).stdout.strip()
try:
    if sid.get("mode") != "Edit": call("start_stop_play", is_start=False); time.sleep(3)
    call("start_stop_play", is_start=True)
    try:
        time.sleep(wait)
        call("execute_luau", datamodel_type="Server", code='game.Players:GetPlayers()[1]:SetAttribute("DebugFieldWeapon","spear") workspace:SetAttribute("DevClearBandits",true) return 1')
        print(lua("setup"))
        for n in ("first", "second"):
            print(n, call("execute_luau", datamodel_type="Client", code=FIRST), flush=True)
            began = time.time()
            for i in range(3):
                p = OUT / f"lances-first-{label}-{n}{i}.png"
                subprocess.run(PS + ["-Mode", "shot", "-Rect", RECT, "-Out", str(p)], check=True, capture_output=True)
                print("  near white %", white(p), flush=True)
            call("execute_luau", datamodel_type="Client", code=END)
            if n == "first": time.sleep(max(0, 13 - (time.time() - began)))
    finally: call("start_stop_play", is_start=False)
finally: studio.close()
