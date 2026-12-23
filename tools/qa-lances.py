"""python -B tools/qa-lances.py [label] [stills|real|all]: one Play, stills of the spear ultimate held at given ages (plus
the seal from above), and/or one real cast. Numbers from the stills: tools/qa-lances-pixels.py."""
import json
import subprocess
import sys
import tempfile
import time
from collections import Counter
from pathlib import Path
from qa_studio import Studio

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "scratch-shots"
TMP = Path(tempfile.gettempdir()) / "lance-stills"
PS = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(ROOT / "tools/qa-lances-img.ps1")]
CHUNK = (ROOT / "tools/qa-lances.luau").read_text(encoding="utf-8")
LABEL = sys.argv[1] if len(sys.argv) > 1 else "draft1"
STAGE = sys.argv[2] if len(sys.argv) > 2 else "all"
TMP = TMP / LABEL
TMP.mkdir(parents=True, exist_ok=True)
studio = Studio(timeout=300)


def place():
    for _ in range(10):
        found = [s for s in studio.call(Counter(), "list_roblox_studios")["studios"]
                 if s.get("placeId") == 93066359830413 or str(s.get("name", "")).startswith("拐將城")]
        if len(found) == 1:
            return found[0]
        time.sleep(1)
    raise SystemExit("Studio not found")


def call(tool, **args):
    return studio.rpc("tools/call", dict(name=tool, arguments=dict(studio_id=place()["id"], **args)))["content"][0]["text"]


def lua(mode, age=0, side=False, kind="Client", code=None):
    head = f'local MODE,AGE,SIDE="{mode}",{age},{"true" if side else "false"}\n'
    return call("execute_luau", datamodel_type=kind, code=code or head + CHUNK)


def img(*args):
    r = subprocess.run(PS + list(map(str, args)), capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-800:])
    return r.stdout.strip()


def sheet(name, items, cols):
    path = TMP / f"{name}.txt"
    path.write_text("\n".join(items), encoding="utf-8")
    img("-Mode", "sheet", "-List", path, "-Out", SHOTS / f"lances-{LABEL}-{name}.png", "-Cols", cols)


studio.connect()
try:
    if place().get("mode") != "Edit":
        call("start_stop_play", is_start=False)
        time.sleep(4)
    print("synced", call("script_grep", datamodel_type="Edit", query="ThunderLancesCamera")[:120].replace("\n", " "))
    call("start_stop_play", is_start=True)
    try:
        time.sleep(8)
        lua("", kind="Server", code='local P=game.Players:GetPlayers()[1] P:SetAttribute("DebugFieldWeapon","spear") '
            'local h=P.Character:FindFirstChildOfClass("Humanoid") h.MaxHealth,h.Health=100000,100000 '
            'workspace:SetAttribute("DevClearBandits",true) return 1')
        time.sleep(2)
        print(lua("setup"), flush=True)
        lua("magenta")
        rect = img("-Mode", "find")
        print("viewport", rect)
        lua("unmagenta")
        shot = lambda out: img("-Mode", "shot", "-Rect", rect, "-Out", out)
        if STAGE != "real":
            for name, side in (("game", False), ("side", True)):
                lua("view", 4, side)
                shot(TMP / f"bg-{name}.png")
            print(lua("start"), flush=True)
            for name, side, ages in (("game", False, (0.30, 0.60, 0.95, 1.20, 1.36, 1.90, 2.70, 3.45)),
                                     ("side", True, (1.20, 1.40, 1.90, 2.30))):
                items = []
                for age in ages:
                    lua("view", age, side)
                    out = TMP / f"{name}-{round(age * 100):03}.png"
                    shot(out)
                    items.append(f"{name} t={age:.2f}|{out}")
                sheet(name, items, 2)
            lua("view", 1.9, False)
            shot(SHOTS / f"lances-{LABEL}-erupt.png")
            said = lua("seal")
            print(said, flush=True)
            (TMP / "seal-map.txt").write_text(said.split(" map ")[1].strip().strip('"'), encoding="utf-8")
            shot(TMP / "seal-top.png")
            shot(SHOTS / f"lances-{LABEL}-seal.png")
            lua("sealoff")
            print(lua("noload"), flush=True)
            shot(SHOTS / f"lances-{LABEL}-noload.png")
        print(lua("assets"), flush=True)
        if STAGE != "stills":
            if STAGE == "real":
                lua("view", 4)
            print(lua("real"), flush=True)
        print("stills", TMP)
    finally:
        call("start_stop_play", is_start=False)
finally:
    studio.close()
