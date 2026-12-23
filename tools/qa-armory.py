"""Run python -B tools/qa-armory.py after npm.cmd run build. No instance or save changes."""
from collections import Counter
from pathlib import Path
from qa_studio import Studio

rules = Path("out/shared/armory.luau").read_text(encoding="utf-8")
code = "local a = (function()\n" + rules + "\nend)()\n" + """
local p = {coins=99,armory=a.sanitizeArmory(nil)}
assert(#a.ARMS == 12)
local invalid = a.sanitizeArmory({owned={"fake","fan_1","fan_1"},equipped="fan_4"})
assert(#invalid.owned == 1 and not invalid.equipped)
assert(not a.armById("sword_5"))
a.useArm(p,a.ARMS[1],true)
assert(p.coins == 99 and #p.armory.owned == 0)
p.coins = 33600
local expected = {sword={13,14,16,19},spear={19,20,23,26},fan={22,24,27,31}}
local base = {sword=12,spear=17,fan=20}
for _,item in a.ARMS do
    local before = p.coins
    a.useArm(p,item,false)
    assert(p.armory.equipped ~= item.id and p.coins == before)
    a.useArm(p,item,true)
    a.useArm(p,item,true)
    assert(p.coins == before-item.price and p.armory.equipped == item.id)
    assert(a.armDamage(base[item.kind],item) == expected[item.kind][item.tier])
    assert(a.armDamage(45,item) == ({50,54,61,70})[item.tier])
end
a.useArm(p,a.armById("spear_2"),false)
local saved = a.sanitizeArmory(p.armory)
assert(p.coins == 0 and #saved.owned == 12 and saved.equipped == "spear_2")
return {count=#saved.owned,coins=p.coins,equipped=saved.equipped}
"""
studio = Studio()
counts = Counter()
try:
    studio.connect()
    cities = studio.call(counts, "list_roblox_studios")["studios"]
    city, = [c for c in cities if (c.get("file") == "lord-city.rbxl" or c.get("placeId") == 93066359830413)]
    result = studio.call(counts, "execute_luau", studio_id=city["id"], datamodel_type="Edit", code=code)
    if result != {"count": 12, "coins": 0, "equipped": "spear_2"}:
        raise AssertionError(result)
    print("Armory QA passed", result)
finally:
    studio.close()
