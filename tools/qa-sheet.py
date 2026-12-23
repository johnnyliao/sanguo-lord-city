"""python -B tools/qa-sheet.py sword|fan|spear side|front：拍連招分鏡（四塊放大拼成一張），存 scratch-shots/sheet-*.png。"""
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path
from qa_studio import Studio

kind, view = sys.argv[1:3]
shots = Path("scratch-shots")
studio = Studio(timeout=45)


def lua(code):
    result = studio.rpc("tools/call", dict(name="execute_luau", arguments=dict(
        studio_id=city["id"], datamodel_type="Client", code=code)))
    return result["content"][0]["text"]


try:
    studio.connect()
    city, = [c for c in studio.call(Counter(), "list_roblox_studios")["studios"] if c.get("file") == "lord-city.rbxl"]
    head = f'local qaKind,qaView="{kind}","{view}"\n'
    print(lua(head + Path("tools/qa-combo-sheet.luau").read_text(encoding="utf-8")))
    parts = []
    for q in range(1, 5):
        lua(f'workspace:SetAttribute("QAQuad",{q}) task.wait(0.15) return 1')
        name = f"quad-{kind}-{view}-{q}"
        subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "tools/snap-studio.ps1", "-Name", name],
                       check=True, capture_output=True)
        parts.append(str(shots / f"{name}.png"))
finally:
    studio.close()
print("quads", len(parts))
