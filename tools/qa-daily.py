"""每日簽到驗收：python -B -X utf8 tools/qa-daily.py desktop|phone|portrait
自動試玩，跑規則與存檔自測、實際點擊領取、重複領取、跨日，量介面重疊和文字溢出，並存截圖到 scratch-shots。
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
CLIENT = 'local P=game:GetService("Players").LocalPlayer local g=P.PlayerGui local U=g:FindFirstChild("DailyUi") local G=g.CityMenu:FindFirstChild("DailyGift") '


def server(body):
    """Runs in a Script, so it shares the live modules."""
    probe = 'local ok,r=pcall(function() local P=game:GetService("Players"):GetPlayers()[1] local S=game.ServerScriptService.TS local T=game.ReplicatedStorage.TS ' + body + ' end) script:SetAttribute("R",tostring(ok).." "..tostring(r))'
    return run('local p=Instance.new("Script") p.Source=[==[' + probe + ']==] p.Parent=game.ServerScriptService local d=os.clock()+30 repeat task.wait() until p:GetAttribute("R") or os.clock()>d local r=p:GetAttribute("R") p:Destroy() return r or "timeout"', "Server")


def picture(name):
    r = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(snap), "-Name", f"daily-{name}-{mode}", "-Front"], capture_output=True)
    show("snap", (r.stdout + r.stderr).decode("utf8", "replace").strip()[-160:])


def click(path):
    # Mouse input counts from the screen edge, the GUI from the safe area behind the 47 px notch.
    at = run(CLIENT + f'local b={path} local q=b.AbsolutePosition+b.AbsoluteSize/2 return math.floor(q.X)..","..math.floor(q.Y)', "Client")
    x, y = (int(v) for v in at.strip().split(","))
    show("click " + path, tool("user_mouse_input", studio_id=sid, datamodel_type="Client", actions=[dict(action="mouseButtonClick", mouse_button="left", x=x + (47 if mode == "phone" else 0), y=y + (47 if mode == "portrait" else 0))])[:120])
    time.sleep(1.2)


STATE = CLIENT + 'local r=g.NoticeUi.Notice:FindFirstChildOfClass("TextLabel") return ("open=%s attr=%s gift=%s claim=%s notice=%s"):format(tostring(U.Enabled),tostring(P:GetAttribute("DailyOpen")),tostring(G.Visible),U.Panel.Claim:FindFirstChildOfClass("TextLabel").Text,r.Text)'
AUDIT = CLIENT + r'''
local out={} local org,size=U.AbsolutePosition,U.AbsoluteSize
local p=U.Panel local a,b=p.AbsolutePosition,p.AbsoluteSize
if U.Enabled and (a.X<org.X or a.Y<org.Y or a.X+b.X>org.X+size.X or a.Y+b.Y>org.Y+size.Y) then table.insert(out,"!!OFF panel") end
for _,l in p:GetDescendants() do if l:IsA("TextLabel") and not l.TextFits then table.insert(out,"!!NOFIT "..l:GetFullName():gsub("^.-DailyUi.","").." "..l.Text) end end
local function hit(x,y) local q,w,e,r=x.AbsolutePosition,x.AbsoluteSize,y.AbsolutePosition,y.AbsoluteSize return q.X<e.X+r.X and e.X<q.X+w.X and q.Y<e.Y+r.Y and e.Y<q.Y+w.Y end
local others={} for _,n in {"CityMenu","FieldCombatHud","WorldEvents","StealUi","NoticeUi","InventoryGui","WorldGuide","GuideTips","TouchGui"} do local s=g:FindFirstChild(n) if s and s.Enabled then for _,o in s:GetDescendants() do if (o:IsA("GuiButton") or o.Name=="Lord" or o.Name=="Target" or o.Name=="Notice") and o~=G and o:IsA("GuiObject") then local v,q=true,o while q and q~=s do if q:IsA("GuiObject") and not q.Visible then v=false end q=q.Parent end if v and o.AbsoluteSize.X<size.X*0.9 and hit(G,o) then table.insert(out,"!!OVERLAP gift/"..o:GetFullName():gsub("^.-PlayerGui.","")) end end end end end
return ("screen=%s panel=%s gift=%s at %s | %s"):format(tostring(size),tostring(b),tostring(G.AbsoluteSize),tostring(G.AbsolutePosition),table.concat(out,"; "))'''
ERRORS = 'local e={} for _,m in game:GetService("LogService"):GetLogHistory() do if m.messageType==Enum.MessageType.MessageError then table.insert(e,m.message:sub(1,200)) end end return #e.." "..table.concat(e," // "):sub(1,900)'

simulated = started = False
try:
    if city["mode"] != "Edit":
        sys.exit("Studio is in " + city["mode"] + "; stop Play first")
    for _ in range(20):
        synced = run('return tostring(game.StarterPlayer:FindFirstChild("daily",true)~=nil and game.ServerScriptService:FindFirstChild("dailyService",true)~=nil and game.ReplicatedStorage.TS:FindFirstChild("daily")~=nil)', "Edit")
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
    for _ in range(20):
        if "ready" in run('local P=game:GetService("Players").LocalPlayer return P and P.Character and P.PlayerGui:FindFirstChild("DailyUi") and P:GetAttribute("InTutorial")~=nil and "ready" or "no"', "Client"):
            break
        time.sleep(1)
    show("tutorial phase", run(CLIENT + 'return "InTutorial="..tostring(P:GetAttribute("InTutorial")).." locked="..tostring(P:GetAttribute("FieldInputLocked")).." open="..tostring(U.Enabled)', "Client"))
    if mode == "desktop":
        show("rules", server('local f=require(T.daily).selfTestDaily(require(T.profileTypes).defaultProfile) return #f.." "..table.concat(f,"; ")'))
        show("migrate", server('local f=require(S.profile).selfTestMigrate() return #f.." "..table.concat(f,"; ")'))
        show("sessions", server('local f=require(S.profile).selfTestSessions() return #f.." "..table.concat(f,"; ")'))
    # A fresh Studio save starts in the tutorial; release its input lock the way entering the city does.
    run('local P=game:GetService("Players").LocalPlayer local g=P.PlayerGui for _,k in {"InTutorial","FieldInputLocked"} do P:SetAttribute(k,false) end for _,n in {"TutorialUi","RecruitShowUi"} do if g:FindFirstChild(n) then g[n].Enabled=false end end return 1', "Client")
    time.sleep(1.5)
    show("after login", run(STATE, "Client"))
    show("audit", run(AUDIT, "Client"))
    picture("open")
    COINS = 'local p=require(S.profile).getProfile(P) return ("coins=%d day=%d claimed=%d potions=%d shards=%d"):format(p.coins,p.daily.day,p.daily.claimed,p.armory.potions or 0,p.shards.common)'
    show("before", server(COINS))
    click("U.Panel.Claim")
    show("claimed", run(STATE, "Client"))
    show("after", server(COINS))
    picture("claimed")
    show("again", run('local r=game:GetService("ReplicatedStorage").DailyReward local t={} for i=1,5 do t[i]=tostring(r:InvokeServer()) end return table.concat(t,",")', "Client"))
    show("after again", server(COINS))
    click("U.Panel.Close")
    show("closed", run(STATE, "Client"))
    # Yesterday's claim, six gifts taken: the button comes back and the seventh gift is due.
    show("next day", server('require(S.profile).updateProfile(P,function(p) p.daily={day=p.daily.day-1,claimed=6} end) return 1'))
    time.sleep(1.5)
    show("gift back", run(STATE, "Client"))
    show("audit", run(AUDIT, "Client"))
    picture("button")
    click("G")
    show("reopened", run(STATE, "Client"))
    click("U.Panel.Claim")
    show("day 7", server(COINS))
    show("day 7 ui", run(STATE + '.." done="..#(function() local t={} for _,c in U.Panel.Cards:GetChildren() do if c:FindFirstChild("Done") then table.insert(t,1) end end return t end)()', "Client"))
    show("server errors", run(ERRORS, "Server"))
    show("client errors", run(ERRORS, "Client"))
finally:
    if started:
        tool("start_stop_play", studio_id=sid, is_start=False)
        time.sleep(2)
    if simulated:
        show("sim off", run('local ok,e=pcall(function() game:GetService("StudioDeviceSimulatorService"):StopSimulationAsync() end) return tostring(ok)..tostring(e)', "Edit"))
    studio.close()
