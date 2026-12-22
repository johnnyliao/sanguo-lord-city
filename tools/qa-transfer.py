"""Studio Play: python -B tools/qa-transfer.py
Runs src/server/transferTest.ts (failures, crashes and server changes during a theft) on the simulated store.
"""
from collections import Counter
import sys
from qa_studio import Studio

PROBE = """
local ok, r = pcall(function() return require(game.ServerScriptService.TS.transferTest).runTransferTest() end)
script:SetAttribute("Report", game:GetService("HttpService"):JSONEncode(ok and r or {error=tostring(r)}))
"""
CODE = """
local run = game:GetService("RunService")
assert(run:IsStudio() and run:IsRunning() and run:IsServer())
local probe = Instance.new("Script")
probe.Name = "QA_Transfer"
probe.Source = [==[""" + PROBE + """]==]
probe.Parent = game.ServerScriptService
local deadline = os.clock() + 60
repeat task.wait() until probe:GetAttribute("Report") or os.clock() >= deadline
local raw = probe:GetAttribute("Report")
probe:Destroy()
return raw and game:GetService("HttpService"):JSONDecode(raw) or {error="timed out"}
"""

studio = Studio(timeout=90)
counts = Counter()
try:
    studio.connect()
    city = studio.find_play(counts)
    report = studio.call(counts, "execute_luau", studio_id=city["id"], datamodel_type="Server", code=CODE)
finally:
    studio.close()
print(report)
sys.exit(1 if report.get("error") or report.get("fails") else 0)
