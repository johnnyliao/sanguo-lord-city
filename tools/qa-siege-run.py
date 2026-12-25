"""python -B tools/qa-siege-run.py <phase>...  drives the running Studio (Play) for the siege QA."""
import json, os, subprocess, sys, threading, time
from collections import Counter
from pathlib import Path
from qa_studio import Studio

ROOT = Path(__file__).resolve().parent.parent
SID = os.environ.get("QA_STUDIO_ID", "ec5ee30b-701f-4ebf-b791-968088e48219")
LIB = (ROOT / "tools/qa-siege-lib.luau").read_text(encoding="utf-8")
studio = Studio(timeout=110)
studio.connect()
time.sleep(2)

def tool(name, **args):
    r = studio.rpc("tools/call", dict(name=name, arguments=dict(studio_id=SID, **args)))
    return "".join(c.get("text", "") for c in r["content"])

def S(code): return tool("execute_luau", datamodel_type="Server", code=LIB + code)
def C(code): return tool("execute_luau", datamodel_type="Client", code=LIB + code)
def say(tag, text): print(tag, str(text)[:1100], flush=True)

def E(hold):
    tool("user_keyboard_input", datamodel_type="Client", actions=[
        dict(action="wait", wait_time_ms=500), dict(action="keyDown", key_code="E"),
        dict(action="wait", wait_time_ms=hold), dict(action="keyUp", key_code="E")])

def snap(name):
    r = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(ROOT / "tools/snap-studio.ps1"), "-Name", name, "-Front"],
                       capture_output=True, text=True)
    say("snap", (r.stdout + r.stderr).strip()[-200:])

def play():
    tool("start_stop_play", is_start=True)
    time.sleep(17)
    hide()
    say("spawn", S('local r=hrp() return r and tostring(r.Position)'))

def hide():
    """the first-run tutorial panel covers the view; Play only, client only (its remotes would move the lord to the arena)"""
    say("hide", C('for _,n in ipairs({"TutorialUi","DailyUi"}) do local g=P.PlayerGui:FindFirstChild(n) if g then g.Enabled=false end end P:SetAttribute("InTutorial",false) P:SetAttribute("DailyOpen",false) P:SetAttribute("FieldInputLocked",false) return 1'))

def shot(name, models):
    say("ev_" + name, C('task.wait(0.2) for _,n in ipairs({"TutorialUi","DailyUi"}) do local g=P.PlayerGui:FindFirstChild(n) if g then g.Enabled=false end end P:SetAttribute("InTutorial",false) P:SetAttribute("DailyOpen",false) task.wait(0.4) return evidence(' + models + ')'))
    snap(name)

def lure():
    """draw the guards away from the display stands, which hide their feet"""
    say("lure", S('local r=hrp() local s,bd for _,p in ipairs(plot(10):GetChildren()) do if p.Name:match("^Stand%d") then local d=flat(r.Position-p.Position).Magnitude if not bd or d<bd then s,bd=p,d end end end local dir=flat(r.Position-s.Position).Unit ch():PivotTo(r.CFrame+dir*18) task.wait(4) local o={} for _,m in ipairs(garr()) do table.insert(o,math.floor(flat(m.HumanoidRootPart.Position-s.Position).Magnitude)) end return J(o)'))

def buff():
    S('local h=hum() h.MaxHealth=5000 h.Health=5000 return 1')

def marker():
    C('local g=Instance.new("ScreenGui") g.Name="QaMark" g.IgnoreGuiInset=true g.ScreenInsets=Enum.ScreenInsets.None g.DisplayOrder=999 local f=Instance.new("Frame",g) f.Size=UDim2.fromScale(1,1) f.BorderSizePixel=0 f.BackgroundColor3=Color3.new(1,0,1) g.Parent=P.PlayerGui task.wait(1) return 1')
    snap("siege-mark")
    C('P.PlayerGui.QaMark:Destroy() return 1')

def approach(n, pick="1"):
    """wait for the gate, stand 6 studs in front of a general on its stand"""
    say("approach", S(f'''local t0=os.clock() while plot({n}):GetAttribute("GateKind")=="locked" and os.clock()-t0<50 do task.wait(0.5) end
local s=stands({n}) local m=s[math.min({pick},#s)] if not m then return "no stand" end
ch():PivotTo(front(m,6)+Vector3.new(0,0.5,0)) workspace:SetAttribute("QaGen",m:GetAttribute("GeneralUid"))
return J({{waited=os.clock()-t0,stands=#s,gate=plot({n}):GetAttribute("GateKind"),uid=m:GetAttribute("GeneralUid")}})'''))
    C(f'''task.wait(0.6) local uid=workspace:GetAttribute("QaGen") for _,m in ipairs(stands({n})) do if m:GetAttribute("GeneralUid")==uid then
local r=m.HumanoidRootPart frame(r.Position,r.CFrame.LookVector,{{35,-35,60,-60,15,90,-90}},14,5,{{m}}) end end task.wait(0.8) return 1''')

def challenge(n):
    approach(n)
    E(1100)
    time.sleep(0.4)
    C('freeCam() return 1')
    say("siege", S(f'return J({{kind=P:GetAttribute("SiegeKind"),garr=#garr(),stands=#stands({n})}})'))

def kill():
    say("attack_s", C('freeCam() return attack(30)'))

def state(n, tag="state"):
    say(tag, S(f'''local s={{}} for _,m in ipairs(stands({n})) do local p=promptOf(m) table.insert(s,p and (p.ActionText..(p.Enabled and "+" or "-")) or "noprompt") end
return J({{kind=P:GetAttribute("SiegeKind"),gate=plot({n}):GetAttribute("GateKind"),stands=s,garr=#garr(),carried=#carried(),hp=hum() and hum().Health}})'''))

def deliver(n):
    say("to_home", S('''local f=plot(1):FindFirstChild("Floor") ch():PivotTo(f.CFrame+Vector3.new(0,4,0))
local t0=os.clock() while #carried()>0 and os.clock()-t0<8 do task.wait(0.2) end return J({delivered=#carried()==0,t=os.clock()-t0})'''))
    say("after3s", S(f'''task.wait(3) return J({{stands=#stands({n}),garr=#garr(),kind=P:GetAttribute("SiegeKind"),gate=plot({n}):GetAttribute("GateKind")}})'''))

def pressNear(expr, hold=1900):
    """stand 5 studs from a model and hold E"""
    say("near", S(f'local m={expr} if not m then return "none" end ch():PivotTo(front(m,5)+Vector3.new(0,0.5,0)) workspace:SetAttribute("QaGen",m:GetAttribute("GeneralUid")) local p=promptOf(m) return J({{a=p and p.ActionText,on=p and p.Enabled}})'))
    E(hold)
    time.sleep(0.4)

for phase in sys.argv[1:]:
    print("==", phase, flush=True)
    exec((ROOT / "tools/qa-siege-phases.py").read_text(encoding="utf-8").split("#== " + phase + "\n")[1].split("#== ")[0])
studio.close()
