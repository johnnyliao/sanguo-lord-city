"""python -B tools/qa-storm.py [stills]：Play 一輪，量一瞬千斬手部（站定、行走）；加 stills 另拍三視角分鏡。"""
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path
from qa_studio import Studio

studio = Studio(timeout=60)


def call(name, **args):
    result = studio.rpc("tools/call", dict(name=name, arguments=dict(studio_id=city["id"], **args)))
    return result["content"][0]["text"]


def lua(code, kind="Client"):
    return call("execute_luau", datamodel_type=kind, code=code)


def read(name):
    return Path("tools", name).read_text(encoding="utf-8")


try:
    studio.connect()
    city, = [c for c in studio.call(Counter(), "list_roblox_studios")["studios"] if c.get("file") == "lord-city.rbxl"]
    if city.get("mode") != "Edit":
        sys.exit("Studio is not in Edit mode")
    call("start_stop_play", is_start=True)
    try:
        time.sleep(10)
        print(lua("local qaEnemies={}\n" + Path("scratch-shots/backup-barrage-1223/qa-barrage-server.luau").read_text(encoding="utf-8"), "Server"))
        time.sleep(3)
        print(lua("local qaWalk=false\n" + read("qa-storm-pose.luau")))
        time.sleep(12)
        print(lua("local qaWalk=true\n" + read("qa-storm-pose.luau")))
        if "stills" in sys.argv:
            print(lua(read("qa-storm-sheet.luau")))
            for row, view in enumerate(["front", "right", "behind"], 1):
                lua(f'workspace:SetAttribute("QARow",{row}) task.wait(0.3) return 1')
                print(subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "tools/snap-studio.ps1",
                                      "-Name", f"storm-pose-{view}", "-Front"], capture_output=True, text=True).stdout.strip())
    finally:
        call("start_stop_play", is_start=False)
finally:
    studio.close()
