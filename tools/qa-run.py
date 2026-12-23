"""python -B tools/qa-run.py 檔案.luau [Client|Server|Edit] [前置 Luau]：在 Studio 執行一支 Luau 檔並印出結果。"""
import sys
from collections import Counter
from pathlib import Path
from qa_studio import Studio

studio = Studio(timeout=45)
try:
    studio.connect()
    counts = Counter()
    cities = studio.call(counts, "list_roblox_studios")["studios"]
    city, = [c for c in cities if c.get("file") == "lord-city.rbxl"]
    kind = sys.argv[2] if len(sys.argv) > 2 else "Client"
    result = studio.rpc("tools/call", dict(name="execute_luau", arguments=dict(
        studio_id=city["id"], datamodel_type=kind, code=(sys.argv[3] + "\n" if len(sys.argv) > 3 else "") + Path(sys.argv[1]).read_text(encoding="utf-8"))))
    print(result["content"][0]["text"])
finally:
    studio.close()
