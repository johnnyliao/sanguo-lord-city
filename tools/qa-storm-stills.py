"""python -B tools/qa-storm-stills.py：一輪 Play，先量（站定、行走），再拍一瞬千斬分鏡到 scratch-shots/storm-pose3-*。"""
import hashlib
import shutil
import struct
import subprocess
import tempfile
import time
from collections import Counter
from pathlib import Path
from qa_studio import Studio

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "scratch-shots"
TMP = Path(tempfile.mkdtemp(prefix="storm-stills-"))
PS = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]
studio = Studio(timeout=300)


def call(name, **args):
    city = next(c for c in studio.call(Counter(), "list_roblox_studios")["studios"] if c.get("file") == "lord-city.rbxl")
    return studio.rpc("tools/call", dict(name=name, arguments=dict(studio_id=city["id"], **args)))["content"][0]["text"]


def lua(code, kind="Client"):
    return call("execute_luau", datamodel_type=kind, code=code)


def read(name):
    return (ROOT / "tools" / name).read_text(encoding="utf-8")


def img(*args):
    r = subprocess.run(PS + [str(ROOT / "tools/qa-storm-img.ps1"), *map(str, args)], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-800:])


def listing(name, lines):
    path = TMP / name
    path.write_text("\n".join(lines), encoding="utf-8")
    return path


def measure(prefix):
    out = lua(prefix + "\n" + read("qa-storm-pose.luau")).split("\n")
    keep = [out[0]] + [l for l in out[1:] if l.startswith("11 ") or "low " in l]
    peaks = " ".join(l.split()[0] + ":" + l.split(" peak ")[1].split("@")[0] for l in out[1:] if " peak " in l)
    tips = " ".join(l.split()[0] + ":" + l.split(" tip ")[1].split()[0] for l in out[1:] if " peak " in l)
    print("\n".join(k[:600] for k in keep), "\npeaks", peaks, "\ntips", tips, flush=True)


CAST = """
local P = game.Players.LocalPlayer
local ch = P.Character
local root, hum, cam = ch.HumanoidRootPart, ch.Humanoid, workspace.CurrentCamera
for _, g in P.PlayerGui:GetChildren() do if g:IsA("ScreenGui") then g.Enabled = false end end
pcall(function() game.StarterGui:SetCoreGuiEnabled(Enum.CoreGuiType.All, false) end)
local SPOT = Vector3.new(300, 3.85, 300)
root.CFrame = CFrame.lookAt(SPOT, SPOT + Vector3.new(0, 0, -1))
task.wait(0.5)
cam.CFrame = CFrame.lookAt(SPOT + Vector3.new(0, 6, 14), SPOT + Vector3.new(0, 1.5, 0))
task.wait(1.0)
P:SetAttribute("FieldInputLocked", false)
if qaWalk then hum:MoveTo(root.Position + Vector3.new(0, 0, -44)) task.wait(0.4) end
local began
local c = ch:GetAttributeChangedSignal("SlashDbgPhase"):Connect(function() began = began or DateTime.now().UnixTimestampMillis end)
local action = game.ReplicatedStorage.FieldCombat.Ultimate
action:Fire(true) task.wait() action:Fire(false)
task.wait(3.0)
c:Disconnect()
return tostring(began or "none")
"""


def burst(walk, wanted):
    frames = TMP / ("walk" if walk else "stand")
    frames.mkdir()
    proc = subprocess.Popen(PS + [str(ROOT / "tools/qa-storm-img.ps1"), "-Mode", "burst", "-Dir", str(frames), "-Seconds", "5.5"])
    t = time.time()
    while not (frames / "ready").exists():
        if time.time() - t > 30:
            raise RuntimeError("burst did not start")
        time.sleep(0.05)
    result = lua(f"local qaWalk={'true' if walk else 'false'}\n" + CAST)
    proc.wait(timeout=120)
    began = int("".join(ch for ch in result if ch.isdigit())) - 16
    times = sorted(int(p.stem) for p in frames.glob("*.bmp"))
    print("burst", "walk" if walk else "stand", "frames", len(times), "cast at", began - times[0], "ms", flush=True)
    for name, at in wanted:
        pick = min(times, key=lambda ms: abs(ms - (began + at * 1000 + 30)))
        out = SHOTS / f"storm-pose3-full-{name}.png"
        subprocess.run(["powershell", "-NoProfile", "-Command",
                        f"Add-Type -AssemblyName System.Drawing; $b=New-Object System.Drawing.Bitmap '{frames / (str(pick) + '.bmp')}';"
                        f"$b.Save('{out}',[System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose()"], check=True)
        print(" ", name, "off", pick - began - round(at * 1000) - 30, "ms")
        full.append(f"{name} t={at}|{out}")


def snap(view, name):
    lua(f'workspace:SetAttribute("QAView","{view}") task.wait(0.1) return 1')
    r = subprocess.run(PS + [str(ROOT / "tools/snap-studio.ps1"), "-Name", f"storm-pose3-{view}-{name}", "-Front"],
                       capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-800:])
    return SHOTS / f"storm-pose3-{view}-{name}.png"


def goto(tick, high):
    return lua(f'workspace:SetAttribute("QAHigh",{high}) workspace:SetAttribute("QAT",{tick}) '
               'local t=os.clock() while workspace:GetAttribute("QADone")~=' + str(tick) +
               ' and os.clock()-t<10 do task.wait() end task.wait(0.15) return workspace:GetAttribute("QADone")')


full, stills, strips = [], {}, {}
STILL = {9: "cut1", 21: "cut2", 33: "cut3", 45: "cut4", 117: "cut10", 125: "raise", 129: "slam", 131: "freeze", 144: "hold"}
CUT2, SLAM = range(18, 24), range(125, 131)
try:
    studio.connect()
    city = next(c for c in studio.call(Counter(), "list_roblox_studios")["studios"] if c.get("file") == "lord-city.rbxl")
    if city.get("mode") != "Edit":
        raise SystemExit("Studio is not in Edit mode")
    call("start_stop_play", is_start=True)
    try:
        time.sleep(10)
        lua('local P=game.Players:GetPlayers()[1] P:SetAttribute("DebugFieldWeapon","sword") '
            'local h=P.Character:FindFirstChildOfClass("Humanoid") h.MaxHealth,h.Health=100000,100000 '
            'workspace:SetAttribute("DevClearBandits",true) return 1', "Server")
        time.sleep(3)
        measure("local qaWalk=false local qaSim=true local qaPrepare=1.2")
        measure("local qaWalk=true")
        time.sleep(13)
        burst(False, [("stand-cut2", .35), ("stand-mid", 1.15), ("stand-slam", 2.15), ("stand-slam+0.1", 2.25)])
        time.sleep(13)
        burst(True, [("walk-cut2", .35), ("walk-cut4", .75)])
        time.sleep(1)
        info = lua(read("qa-storm-sheet.luau"))
        print(info, flush=True)
        body = float(info.split("body ")[1].split()[0])
        high = round(body * 452 / 310, 2)
        top = max(high, 10.6)
        print("figure px", round(body * 452 / high), "raise", round(body * 452 / top), flush=True)
        for tick in sorted(set(STILL) | set(CUT2) | set(SLAM)):
            goto(tick, top if tick == 125 else high)
            if tick in STILL:
                for view in ("front", "right", "behind"):
                    stills.setdefault(view, []).append((STILL[tick], tick, snap(view, STILL[tick])))
            for group, ticks in (("cut2", CUT2), ("slam", SLAM)):
                if tick in ticks:
                    goto(tick, top if group == "slam" else high)
                    for view in ("behind", "right"):
                        strips.setdefault((group, view), []).append((tick, snap(view, f"{group}-f{tick - ticks[0] + 1}")))
    finally:
        call("start_stop_play", is_start=False)
finally:
    studio.close()

made = [p for v in stills.values() for *_, p in v] + [p for v in strips.values() for _, p in v]
img("-Mode", "crop", "-List", listing("crop.txt", [str(p) for p in made]))
for view, items in stills.items():
    img("-Mode", "sheet", "-List", listing(f"{view}.txt", [f"{n} t={t / 60:.3f}|{p}" for n, t, p in items]),
        "-Out", SHOTS / f"storm-pose3-sheet-{view}.png", "-Cols", 3, "-Width", 700)
rows = [f"{g} {v} t={t / 60:.3f}|{p}" for g in ("cut2", "slam") for v in ("behind", "right") for t, p in strips[(g, v)]]
img("-Mode", "sheet", "-List", listing("strips.txt", rows), "-Out", SHOTS / "storm-pose3-sheet-strips.png", "-Cols", 6, "-Width", 620)
img("-Mode", "sheet", "-List", listing("full.txt", full), "-Out", SHOTS / "storm-pose3-sheet-full.png", "-Cols", 2)


def size(path):
    return struct.unpack(">II", path.read_bytes()[16:24])


files = made + [Path(l.split("|")[1]) for l in full]
hashes = Counter(hashlib.md5(p.read_bytes()).hexdigest() for p in files)
print("files", len(files), "missing", sum(not p.exists() for p in files), "badsize", sum(size(p) != (1237, 452) for p in files),
      "duplicates", sum(n - 1 for n in hashes.values()))
for n in ("front", "right", "behind", "strips", "full"):
    p = SHOTS / f"storm-pose3-sheet-{n}.png"
    print(p.name, size(p))
shutil.rmtree(TMP, ignore_errors=True)
