"""python -B -X utf8 tools/qa-spear-grip.py：量長槍握法並拍兩個視角的分鏡牆，拼成 scratch-shots/spear-grip/right.png、back.png。先重開試玩。"""
import subprocess, time
from collections import Counter
from pathlib import Path
from qa_studio import Studio
out = Path("scratch-shots/spear-grip"); out.mkdir(parents=True, exist_ok=True)
studio = Studio(timeout=60)
# One PowerShell takes all the shots: starting one per shot costs two seconds each.
LOOP = f"while($n=[Console]::In.ReadLine()){{ & ./tools/snap-studio.ps1 -WindowOnly -OutDir '{out}' -Name $n | Out-Null; [Console]::Out.WriteLine('done') }}"
shell = subprocess.Popen(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", LOOP], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
def lua(code):
    return studio.rpc("tools/call", dict(name="execute_luau", arguments=dict(studio_id=city["id"], datamodel_type="Client", code=code)))["content"][0]["text"]
def snap(name):
    p = out / f"{name}.png"
    p.unlink(missing_ok=True)
    shell.stdin.write(name + "\n"); shell.stdin.flush()
    while (line := shell.stdout.readline()) and line.strip() != "done": print(line, end="")
    if not p.exists(): raise RuntimeError("no shot " + name)
try:
    studio.connect()
    city, = [c for c in studio.call(Counter(), "list_roblox_studios")["studios"] if c.get("file") == "lord-city.rbxl" or c.get("placeId") == 93066359830413]
    print(lua(Path("tools/qa-spear-grip.luau").read_text(encoding="utf-8")), flush=True)
    for tag, yaw in (("right", 30), ("back", 150)):
        lua(f'workspace:SetAttribute("QAYaw",{yaw}) return 1')
        for q in range(1, 11):
            lua(f'workspace:SetAttribute("QAQuad",{q}) task.wait(0.15) return 1')
            snap(f"{tag}-{q:02d}")
    # Copy 12 (the shaft closest to the head) near, all round and from above: near-01..10.
    for n, (yaw, top) in enumerate([(0, "false"), (40, "false"), (80, "false"), (120, "false"), (180, "false"), (220, "false"), (270, "false"), (320, "false"), (0, "true"), (90, "true")], 1):
        lua(f'workspace:SetAttribute("QAYaw",{yaw}) workspace:SetAttribute("QATop",{top}) workspace:SetAttribute("QANear",12) task.wait(0.15) return 1')
        snap(f"near-{n:02d}")
finally:
    shell.stdin.close(); shell.wait(timeout=10); studio.close()
for job in [subprocess.Popen(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "tools/stitch-shots.ps1", "-Dir", str(out), "-Tags", tag]) for tag in ("right", "back", "near")]:
    job.wait()
