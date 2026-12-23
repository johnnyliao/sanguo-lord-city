"""Run from the city root with python -B tools/qa-retention.py during Studio Play."""
from collections import Counter
from pathlib import Path
from qa_studio import Studio

# Run the built module in isolation. Keep real Studio output and capture it for assertions.
source = Path("out/server/retention.luau").read_text(encoding="utf-8")
code = """
local events = {}
local output = print
local function print(line)
    table.insert(events, line)
    output(line)
end
local r = (function()
""" + source + """
end)()
assert(game:GetService("RunService"):IsStudio())
local p = assert(game.Players:GetPlayers()[1])
local t = os.time()
local fresh = {{isStarter=true, gotAt=t-50}}
local old = {{isStarter=true, gotAt=t-86400}}
local function v(n) return Vector3.new(n,0,0) end

-- Standing still, retreating and teleporting must not count as pursuit.
local x = r.TheftObservation.new(p, fresh, 100)
x:sample(v(0), v(40), 101)
x:sample(v(0), v(30), 102)
x:sample(v(-4), v(30), 103)
x:sample(v(12), v(30), 104)
x:sample(v(15), v(30), 159.75)
assert(#events == 1)
x:sample(v(18), v(30), 160)
assert(#events == 2)
x:hit(false, 160)
x:hit(true, 161)
x:hit(true, 162)
r.recordDeparture(p, 220)
r.recordDeparture(p, 220)
assert(#events == 4)

local y = r.TheftObservation.new(p, old, 300)
y:hit(true, 360.01)
r.recordDeparture(p, 420.01)
assert(#events == 6)

local z = r.TheftObservation.new(p, {}, 500)
z:hit(false, 501)
r.TheftObservation.new(p, old, 501)
r.recordDeparture(p, 502)
assert(#events == 11)
r.recordSlotUpgrade(p, old, 4, 5, t)
r.recordSlotUpgrade(p, old, 2, 3, t)
r.recordSlotUpgrade(p, {}, 3, 4, t)
assert(#events == 11)
r.recordSlotUpgrade(p, old, 3, 4, t+43200)
return {events=events}
"""
expected = [
    "GeneralTaken new 1", "Chase60s new 1", "GeneralRecovered new 1", "Exit120s new 1",
    "GeneralTaken returning 1", "GeneralRecovered returning 1", "GeneralTaken unknown 1",
    "Chase60s unknown 1", "GeneralTaken returning 1", "Exit120s unknown 1",
    "Exit120s returning 1", "FourthSlotDays returning 1.5",
]
studio = Studio()
counts = Counter()
try:
    studio.connect()
    cities = studio.call(counts, "list_roblox_studios")["studios"]
    city, = [c for c in cities if (c.get("file") == "lord-city.rbxl" or c.get("placeId") == 93066359830413) and c["mode"] == "Play"]
    result = studio.call(counts, "execute_luau", studio_id=city["id"], datamodel_type="Server", code=code)
    events = result["events"]
    lines = events.values() if isinstance(events, dict) else events
    if Counter(lines) != Counter("[retention] " + item for item in expected):
        raise AssertionError(events)
    print("Retention QA passed (12 events)")
finally:
    studio.close()
