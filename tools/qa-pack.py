"""新手主公包驗收：python -B -X utf8 tools/qa-pack.py desktop|phone|portrait
自動試玩，跑規則與存檔自測，從簽到視窗點進購買畫面，發貨兩次，看稱號、重生和道具商店入口，並存截圖到 scratch-shots。
"""
import glob, json, subprocess, sys, time
import os
from pathlib import Path
from qa_studio import Studio

mode = sys.argv[1] if len(sys.argv) > 1 else "desktop"
if not os.environ.get("ROBLOX_STUDIO_MCP"):
    found = glob.glob("C:/Program Files*/Roblox/Versions/*/StudioMCP.exe")
    if found:
        os.environ["ROBLOX_STUDIO_MCP"] = max(found, key=os.path.getmtime)
snap = Path(__file__).with_name("snap-studio.ps1")
studio = Studio(timeout=90)
studio.connect()


def tool(name, **args):
    result = studio.rpc("tools/call", dict(name=name, arguments=args))
    text = "\n".join(c.get("text", "") for c in result.get("content", []))
    return ("ERROR: " if result.get("isError") else "") + text


city = None
for _ in range(15):
    city = next((s for s in json.loads(tool("list_roblox_studios")).get("studios", []) if (s.get("file") == "lord-city.rbxl" or s.get("placeId") == 93066359830413)), None)
    if city:
        break
    time.sleep(1)
assert city, "lord-city.rbxl not open"
sid = city["id"]
run = lambda code, dm: tool("execute_luau", studio_id=sid, datamodel_type=dm, code=code)
show = lambda name, value: print(f"[{name}] {value}", flush=True)
CLIENT = 'local P=game:GetService("Players").LocalPlayer local g=P.PlayerGui local U=g:FindFirstChild("StarterPackUi") local D=g:FindFirstChild("DailyUi") local I=g:FindFirstChild("InventoryGui") '


def server(body):
    """Runs in a Script, so it shares the live modules."""
    probe = 'local ok,r=pcall(function() local P=game:GetService("Players"):GetPlayers()[1] local S=game.ServerScriptService.TS local T=game.ReplicatedStorage.TS ' + body + ' end) script:SetAttribute("R",tostring(ok).." "..tostring(r))'
    return run('local p=Instance.new("Script") p.Source=[==[' + probe + ']==] p.Parent=game.ServerScriptService local d=os.clock()+30 repeat task.wait() until p:GetAttribute("R") or os.clock()>d local r=p:GetAttribute("R") p:Destroy() return r or "timeout"', "Server")


def picture(name):
    r = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(snap), "-Name", f"pack-{name}-{mode}", "-WindowOnly"], capture_output=True)
    show("snap", (r.stdout + r.stderr).decode("utf8", "replace").strip()[-160:])


def click(path):
    # Mouse input counts from the screen edge, the GUI from the safe area behind the 47 px notch.
    at = run(CLIENT + f'local b={path} local q=b.AbsolutePosition+b.AbsoluteSize/2 return math.floor(q.X)..","..math.floor(q.Y)', "Client")
    x, y = (int(v) for v in at.strip().split(","))
    show("click " + path, tool("user_mouse_input", studio_id=sid, datamodel_type="Client", actions=[dict(action="mouseButtonClick", mouse_button="left", x=x + (47 if mode == "phone" else 0), y=y + (47 if mode == "portrait" else 0))])[:120])
    time.sleep(1.2)


STATE = CLIENT + """local c=P.Character local plate=c and c:FindFirstChild("Head") and c.Head:FindFirstChild("LordPlate")
local t={} if plate then for _,l in plate:GetDescendants() do if l:IsA("TextLabel") then table.insert(t,l.Text.."@"..math.floor(l.AbsolutePosition.Y)..(l.TextFits and "" or "!!NOFIT")) end end end
local buy=U.Panel:FindFirstChild("Buy") local w=buy and (buy:FindFirstChildOfClass("TextLabel") or buy)
return ("open=%s attr=%s daily=%s dailyPack=%s buy=%s title=%s plate=%s notice=%s"):format(tostring(U.Enabled),tostring(P:GetAttribute("StarterPackOpen")),tostring(D.Enabled),tostring(D.Panel:FindFirstChild("Pack") and D.Panel.Pack.Visible),w and w.Text or "none",tostring(P:GetAttribute("LordTitle")),table.concat(t,","),g.NoticeUi.Notice:FindFirstChildOfClass("TextLabel").Text)"""
def audit(which):
    return run(CLIENT + "local s=" + which + r""" local out={} local p=s.Panel local a,b,o,z=p.AbsolutePosition,p.AbsoluteSize,s.AbsolutePosition,s.AbsoluteSize
if a.X<o.X or a.Y<o.Y or a.X+b.X>o.X+z.X or a.Y+b.Y>o.Y+z.Y then table.insert(out,"!!OFF panel") end
local kids={} for _,l in p:GetDescendants() do if l:IsA("TextLabel") and l.Text~="" and not l.TextFits then table.insert(out,"!!NOFIT "..l.Text) end end
for _,k in p:GetChildren() do if k:IsA("GuiObject") and k.Visible and k.AbsoluteSize.X>0 then table.insert(kids,k) end end
for i,x in kids do for j=i+1,#kids do local y=kids[j] local q,w,e,r=x.AbsolutePosition,x.AbsoluteSize,y.AbsolutePosition,y.AbsoluteSize if q.X<e.X+r.X-1 and e.X<q.X+w.X-1 and q.Y<e.Y+r.Y-1 and e.Y<q.Y+w.Y-1 then table.insert(out,"overlap "..x.Name.."/"..y.Name) end end end
return ("screen=%s panel=%s | %s"):format(tostring(z),tostring(b),table.concat(out,"; "))""", "Client")
SAVE = 'local p=require(S.profile).getProfile(P) return ("coins=%d shards=%d potion=%d scroll=%d guard=%d pack=%s"):format(p.coins,p.shards.common,p.armory.potions or 0,p.armory.items and p.armory.items.scroll or 0,p.armory.items and p.armory.items.guard or 0,tostring(p.starterPack))'
GRANT = 'local paid require(S.profile).updateProfile(P,function(p) paid=require(T.starterPack).grantStarterPack(p) end) return paid'
ERRORS = 'local e={} for _,m in game:GetService("LogService"):GetLogHistory() do if m.messageType==Enum.MessageType.MessageError and not m.message:find("Failed to upload TexturePack",1,true) then table.insert(e,m.message:sub(1,200)) end end return #e.." "..table.concat(e," // "):sub(1,900)'


# Studio must hold this build, not an older one: compare the pass id line.
built = next(l.strip() for l in open(Path(__file__).parent.parent / "out/shared/starterPack.luau", encoding="utf8") if "gamePassId =" in l)
simulated = started = False
try:
    if city["mode"] != "Edit":
        sys.exit("Studio is in " + city["mode"] + "; stop Play first")
    for _ in range(20):
        synced = run('local m=game.ReplicatedStorage.TS:FindFirstChild("starterPack") return tostring(m~=nil and m.Source:find("%s",1,true)~=nil)' % built, "Edit")
        if synced == "true":
            break
        time.sleep(1)
    show("synced", synced)
    if synced != "true":
        sys.exit(1)
    if mode != "desktop":
        simulated = True
        show("device", run('local d=game:GetService("StudioDeviceSimulatorService") local a,b=pcall(function() d:SetDeviceAsync("iphone_13") d:SetOrientationAsync(Enum.ScreenOrientation.%s) end) return tostring(a)..tostring(b)' % ("Portrait" if mode == "portrait" else "LandscapeRight"), "Edit"))
    started = True
    tool("start_stop_play", studio_id=sid, is_start=True)
    for _ in range(25):
        if "ready" in run('local P=game:GetService("Players").LocalPlayer return P and P.Character and P.PlayerGui:FindFirstChild("StarterPackUi") and P:GetAttribute("InTutorial")~=nil and "ready" or "no"', "Client"):
            break
        time.sleep(1)
    if mode == "desktop":
        for name, body in (("pack rules", "require(T.starterPack).selfTestStarterPack(require(T.profileTypes).defaultProfile)"), ("daily rules", "require(T.daily).selfTestDaily(require(T.profileTypes).defaultProfile)"), ("migrate", "require(S.profile).selfTestMigrate()"), ("sessions", "require(S.profile).selfTestSessions()")):
            show(name, server(f'local f={body} return #f.." "..table.concat(f,"; ")'))
    run('local P=game:GetService("Players").LocalPlayer local g=P.PlayerGui for _,k in {"InTutorial","FieldInputLocked"} do P:SetAttribute(k,false) end for _,n in {"TutorialUi","RecruitShowUi"} do if g:FindFirstChild(n) then g[n].Enabled=false end end return 1', "Client")
    time.sleep(1.5)
    show("start", run(STATE, "Client"))
    show("daily audit", audit("D"))
    picture("daily")
    click("D.Panel.Pack")
    show("opened", run(STATE, "Client"))
    show("pack audit", audit("U"))
    picture("open")
    show("before", server(SAVE))
    show("grant", server(GRANT))
    time.sleep(1.5)
    show("after", server(SAVE))
    show("grant again", server(GRANT))
    show("after again", server(SAVE))
    show("owned, window closed by itself", run(STATE, "Client"))
    picture("title")
    show("respawn", server('P:LoadCharacter() return 1'))
    time.sleep(4)
    show("title after respawn", run(STATE, "Client"))
    # Take the mark away (as GM does), then look at the shop entry.
    show("unmark", server('require(S.profile).updateProfile(P,function(p) p.starterPack=false end) return 1'))
    show("shop", server('local r=P.Character.HumanoidRootPart game.ReplicatedStorage.LordInventory:FireClient(P,"",r.Position) return 1'))
    time.sleep(1.5)
    show("unmarked", run(STATE, "Client"))
    show("shop audit", audit("I"))
    show("shop cells", run(CLIENT + 'local q=I.Panel.Items local c=q.potion return ("cell=%s cut=%s fits=%s"):format(tostring(c.AbsoluteSize),tostring(c.AbsolutePosition.Y+c.AbsoluteSize.Y>q.AbsolutePosition.Y+q.AbsoluteSize.Y),tostring(c.Content.Caption.TextFits))', "Client"))
    picture("shop")
    click("I.Panel.Pack")
    show("from shop", run(STATE + '.." shop="..tostring(I.Panel.Visible)', "Client"))
    click("U.Panel.Close")
    # The GM button gives the pack, a second press takes the mark away.
    click("g.LordCityGM.Open")
    click('(function() for _,b in g.LordCityGM.Panel:GetChildren() do if b:IsA("TextButton") and b.Text=="新手主公包" then return b end end end)()')
    show("gm audit", audit("g.LordCityGM"))
    picture("gm")
    APPLY = '(function() for _,b in g.LordCityGM.Panel:GetChildren() do if b:IsA("TextButton") and b.Text:find("發放",1,true) then return b end end end)()'
    for _ in range(2):
        click(APPLY)
        show("gm", server(SAVE))
    show("server errors", run(ERRORS, "Server"))
    show("client errors", run(ERRORS, "Client"))
finally:
    if started:
        tool("start_stop_play", studio_id=sid, is_start=False)
        time.sleep(2)
    if simulated:
        show("sim off", run('local ok,e=pcall(function() game:GetService("StudioDeviceSimulatorService"):StopSimulationAsync() end) return tostring(ok)..tostring(e)', "Edit"))
    studio.close()
