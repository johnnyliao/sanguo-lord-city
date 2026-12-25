"""Merge-branch adapters around qa-tower.py / the siege QA. python -B -X utf8 tools/qa-merge-siege.py tower [phases]"""
import importlib.util, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), ROOT / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


if __name__ == "__main__" and sys.argv[1:2] == ["tower"]:
    qt = load("qa-tower")
    # The respawned lord is away from the city (not streamed in): go home before the free repair.
    orig = qt.Run.lua

    def lua(self, datamodel, code, kit=False):
        if code is qt.REPAIR_FREE:
            r = orig(self, "Client", """local t=tick() task.wait(2)
repeat task.wait(0.2) until (hum() and hum().Health>0 and hrp()) or tick()-t>25
task.wait(1)
return {at=tostring(hrp() and hrp().Position),secs=math.floor(tick()-t)+2}""", True)
            print("[respawn]", r, flush=True)
            orig(self, "Server", qt.HOME)
            time.sleep(2)
        return orig(self, datamodel, code, kit)

    qt.Run.lua = lua
    sys.argv = ["qa-tower.py", *sys.argv[2:]]
    qt.main()


# ---------------------------------------------------------------- siege (one Play kept across invocations: setup ... stop)
if __name__ == "__main__" and sys.argv[1:2] != ["tower"]:
    import json
    d = load("qa-merge-dungeon")
    LIB = (ROOT / "qa-siege-lib.luau").read_text(encoding="utf-8")
    PH = (ROOT / "qa-siege-phases.py").read_text(encoding="utf-8")
    FIGHT = PH.split("FIGHT = r'''")[1].split("'''")[0]
    MINE = r'''local function mine() for _,m in ipairs(workspace.World:GetChildren()) do if m:GetAttribute("OwnerUserId")==P.UserId then return m end end end
local function strong() local o={} for _,p in ipairs(workspace.World:GetChildren()) do if p.Name:match("^Plot%d%d$") and tostring(p:GetAttribute("OwnerName")):find("強") then table.insert(o,tonumber(p.Name:sub(5))) end end table.sort(o) return o end
'''

    def run(dm, code):
        return d.tool("execute_luau", studio_id=d.SID, datamodel_type=dm, code=LIB + MINE + code)

    def S(code): return run("Server", code)
    def C(code): return run("Client", code)
    def say(tag, v): print(tag, str(v)[:1500], flush=True)

    def E(ms):
        d.keys([d.wait(400), d.down("E"), d.wait(ms), d.up("E")])

    def hide():
        C('for _,n in ipairs({"TutorialUi","DailyUi"}) do local g=P.PlayerGui:FindFirstChild(n) if g then g.Enabled=false end end P:SetAttribute("InTutorial",false) P:SetAttribute("DailyOpen",false) P:SetAttribute("FieldInputLocked",false) return 1')

    def setup():
        d.setup()
        d.tool("execute_luau", studio_id=d.SID, datamodel_type="Server", code='workspace:SetAttribute("QaHeal",false) return 1')
        src = (ROOT / "qa-merge-dungeon.py").read_text(encoding="utf-8")
        body = src[src.index("def tutorial():"):src.index("WALK = ")].replace('ConfirmWeapon:FireServer("sword")', 'ConfirmWeapon:FireServer("spear")')
        ns = dict(vars(d))
        exec(body, ns)
        ns["tutorial"]()
        hide()
        say("lord", S('return J({hp=hum().Health,max=hum().MaxHealth,arm=P:GetAttribute("FieldArm"),level=P:GetAttribute("LordLevel"),mine=mine() and mine().Name,strong=strong()})'))

    def challenge(n):
        say("approach", S(f'''local h=hum() h.Health=h.MaxHealth P:RequestStreamAroundAsync(plot({n}).Floor.Position,8)
local t0=os.clock() while (plot({n}):GetAttribute("GateKind")=="locked" or #stands({n})==0) and os.clock()-t0<70 do task.wait(0.3) end
local s=stands({n}) local m=s[1] if not m then return "no stand" end ch():PivotTo(front(m,6)+Vector3.new(0,0.5,0))
return J({{plot={n},waited=math.floor(os.clock()-t0),stands=#s,hp=h.Health,max=h.MaxHealth}})'''))
        time.sleep(0.6)
        for _ in range(2):
            E(1200)
            time.sleep(0.4)
            r = S('return J({kind=P:GetAttribute("SiegeKind"),garr=#garr()})')
            if r["garr"]:
                break
        say("siege", r)
        return r["garr"]

    def plots():
        return S('return J(strong())')

    def fight():
        r = C(FIGHT + 'return fightLog(0,30,false)')
        say("fight", r)
        return r

    def carry_and_deliver(dodge=False):
        say("near", S('local m=garr()[1] if not m then return "none" end ch():PivotTo(front(m,4)+Vector3.new(0,0.5,0)) task.wait(0.3) local pr=promptOf(m) return J({a=pr and pr.ActionText,on=pr and pr.Enabled,hold=pr and pr.HoldDuration})'))
        E(2200)
        time.sleep(0.5)
        say("picked", S('return J({carried=#carried(),kind=P:GetAttribute("SiegeKind"),ws=hum().WalkSpeed,hp=hum().Health})'))
        if dodge:
            probe = 'local a=hrp().Position task.wait(0.05) return J({x=a.X,z=a.Z,inv=P.Character:GetAttribute("DodgeInvulnUntil"),dash=hrp():FindFirstChild("DodgeDash")~=nil,carried=#carried()})'
            a = C(probe)
            d.keys([d.press("Q"), d.wait(500)])
            b = C(probe)
            say("dodgeCarrying", dict(before=a, after=b))
            say("dodgeRemoteCarrying", S('RS=game:GetService("ReplicatedStorage") return 1'))
            C('game:GetService("ReplicatedStorage").DodgeNet.Dodge:FireServer(Vector3.xAxis) return 1')
            say("serverAfterRemote", S('task.wait(0.1) return J({inv=P.Character:GetAttribute("DodgeInvulnUntil"),field=P.Character:FindFirstChild("DodgeInvuln")~=nil})'))
        say("deliver", S('''local f=mine().Floor P:RequestStreamAroundAsync(f.Position,8) ch():PivotTo(f.CFrame+Vector3.new(0,4,0))
local t0=os.clock() while #carried()>0 and os.clock()-t0<10 do task.wait(0.2) end task.wait(3)
return J({delivered=#carried()==0,t=math.floor((os.clock()-t0)*10)/10,kind=P:GetAttribute("SiegeKind"),garr=#garr(),deaths=hum() and hum().Health<=0})'''))

    def runs(which="0,1,2"):
        ps = plots()
        for i in map(int, which.split(",")):
            n = ps[i % len(ps)]
            if challenge(n):
                fight()
                carry_and_deliver(dodge=(i == 0))
            time.sleep(2)

    def stop():
        d.tool("start_stop_play", studio_id=d.SID, is_start=False)
        say("stopped", d.base.mode())

    for phase in sys.argv[1:]:
        print("==", phase, flush=True)
        name, _, arg = phase.partition(":")
        if name not in ("setup", "stop"):
            d.base.studio.process or d.base.studio.connect()
        f = globals().get(name)
        ex = ROOT / "qa-merge-siege-extra.py"
        if f is None and ex.exists():
            exec(ex.read_text(encoding="utf-8"), globals())
            f = globals()[name]
        f(arg) if arg else f()
    d.base.studio.process and d.base.studio.close()
