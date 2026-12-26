"""Records the sword's five-cut basic attack in Play from three views, for the user to watch.
QA_STUDIO_ID=<id> python -B -X utf8 tools/qa-sword-demo.py  -> scratch-shots/sword-demo/<view>.mp4 (raw paths in raw.json)"""
import importlib.util, json, shutil, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "scratch-shots" / "sword-demo"
spec = importlib.util.spec_from_file_location("qasword", ROOT / "tools" / "qa-sword-anim.py")
a = importlib.util.module_from_spec(spec)
spec.loader.exec_module(a)
q = a.q
VIEWS = {"front": (4, 2.5, -11), "side": (12, 2, -1), "game": (0, 8, 16)}
CUTS = r'''
toStand()
cam(function() return CFrame.lookAt(S + Vector3.new(%s), S + Vector3.new(0, 0.6, -0.5)) end, 50)
task.wait(0.8)
local atk = rs:WaitForChild("FieldCombat", 5):FindFirstChild("Attack")
atk:Fire(true) task.wait(3.45) atk:Fire(false) task.wait(0.9)
return "ok"
'''


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    q.studio.timeout = 240
    q.studio.connect()
    found = q.find()
    q.SID = found["id"]
    q.HWND = q.window()
    if found["mode"] == "Play":
        raise SystemExit("Studio is already in Play: stop it first")
    raw = {}
    q.tool("start_stop_play", is_start=True)
    try:
        time.sleep(4)
        q.get("task.wait(3)\n" + q.SETUP)
        print(q.lua(a.SERVER_SETUP, "Server"))
        time.sleep(3)
        for name, at in VIEWS.items():
            q.tool("video_capture", is_start=True, datamodel_type="Client")
            print(name, q.lua(CUTS % ", ".join(map(str, at))))
            raw[name] = q.tool("video_capture", is_start=False, datamodel_type="Client")
            print(raw[name][:700])
    finally:
        (OUT / "raw.json").write_text(json.dumps(raw, ensure_ascii=False, indent=1), encoding="utf-8")
        q.tool("start_stop_play", is_start=False)
        q.studio.close()


if __name__ == "__main__":
    main()
