"""Merge check: tutorial (pc|phone) with hold-to-aim and UI overlap measuring. python -B -X utf8 tools/qa-merge-tutorial.py <phase> (QA_STUDIO_ID)
Phases: start pc|phone, tut pc|phone, lua <client|server|edit> <file>, m <name> [shot], stop, sheet."""
import ctypes, importlib.util, json, sys, time
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageGrab

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "scratch-shots" / "merge-1225"
sys.path.append(str(ROOT / "tools"))
spec = importlib.util.spec_from_file_location("combat", ROOT / "tools/qa-merge-combat.py")
base = importlib.util.module_from_spec(spec); spec.loader.exec_module(base)
SID = base.SID
ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))


def lua(code, kind="Client"):
    v = base.tool("execute_luau", studio_id=SID, datamodel_type=kind, code=code)
    if isinstance(v, str):
        try: return json.loads(v)
        except ValueError: return v
    return v


PRE = r'''
local Http=game:GetService("HttpService") local rs=game:GetService("ReplicatedStorage") local CS=game:GetService("CollectionService")
local GS=game:GetService("GuiService") local me=game.Players.LocalPlayer local pg=me.PlayerGui
local function J(v) return Http:JSONEncode(v) end
local function root() return me.Character and me.Character:FindFirstChild("HumanoidRootPart") end
local function layer() local g=pg:FindFirstChild("TutorialUi") return g and g:FindFirstChild("Layer") end
local function bandit() for _,m in CS:GetTagged("FieldEnemy") do local h=m:FindFirstChildOfClass("Humanoid")
	if m:GetAttribute("TutorialOwner")==me.UserId and h and h.Health>0 and m:FindFirstChild("HumanoidRootPart") then return m end end end
local function phase() local l=layer() if not l then return "none" end
	if l:FindFirstChild("Faction_shu") then return "faction" end if l:FindFirstChild("Trial_Banner") then return "trial" end
	if l:FindFirstChild("Weapon_sword") then return "choose" end if l:FindFirstChild("CityButton") then return "recruit" end return "city" end
local function state() local o={phase=phase(),held=me.Character and me.Character:GetAttribute("FieldWeapon"),inTut=me:GetAttribute("InTutorial"),lock=me:GetAttribute("FieldInputLocked")}
	local b=layer() and layer():FindFirstChild("Trial_Banner") if b then o.text=b.Trial_Instruction.Text o.name=b.Trial_WeaponName.Text end
	local m=root() and bandit() if m then o.hp=math.floor(m.Humanoid.Health) o.d=math.floor((m.HumanoidRootPart.Position-root().Position).Magnitude) end
	local r=root() if r then local p=r.Position o.pos=string.format("%d,%d,%d",p.X,p.Y,p.Z) else o.pos="noRoot" end return o end
local function waitFor(f,t) local s=os.clock() while os.clock()-s<(t or 8) do if f() then return true end task.wait(0.1) end return false end
'''

# Visible drawn rectangles of every ScreenGui under PlayerGui, grouped by widget; all cross-group overlaps and off-screen parts.
MEASURE = PRE + r'''
local cam=workspace.CurrentCamera local vp=cam.ViewportSize
local function probe(ins) local g=Instance.new("ScreenGui") g.Name="QaProbe" g.ScreenInsets=ins local f=Instance.new("Frame") f.Size=UDim2.fromScale(1,1) f.BackgroundTransparency=1 f.Parent=g g.Parent=pg task.wait() local p,s=f.AbsolutePosition,f.AbsoluteSize g:Destroy() return {p.X,p.Y,p.X+s.X,p.Y+s.Y} end
local full=probe(Enum.ScreenInsets.None) local dev=probe(Enum.ScreenInsets.DeviceSafeInsets) local core=probe(Enum.ScreenInsets.CoreUISafeInsets)
local function inter(a,b) local r={math.max(a[1],b[1]),math.max(a[2],b[2]),math.min(a[3],b[3]),math.min(a[4],b[4])} if r[3]-r[1]<=1 or r[4]-r[2]<=1 then return nil end return r end
local function area(r) return (r[3]-r[1])*(r[4]-r[2]) end
local function path(g,sg) local t={} local x=g while x and x~=sg do table.insert(t,1,x.Name) x=x.Parent end return table.concat(t,".") end
local items={}
local function add(sg,key,g,r,circle,txt) table.insert(items,{g=key,n=sg.Name.."."..path(g,sg),r=r,c=circle,t=txt,z=sg.DisplayOrder}) end
local function walk(sg,g,clip,alpha,key)
	if g:IsA("GuiObject") and not g.Visible then return end
	if g:IsA("CanvasGroup") then alpha*=1-g.GroupTransparency end
	if alpha<0.08 then return end
	local myclip=clip
	if g:IsA("GuiObject") then
		local p,s=g.AbsolutePosition,g.AbsoluteSize local r={p.X,p.Y,p.X+s.X,p.Y+s.Y}
		local huge=s.X>vp.X*0.8 and s.Y>vp.Y*0.6
		local stroke=g:FindFirstChildOfClass("UIStroke")
		local bg=g.BackgroundTransparency<0.9
		local img=(g:IsA("ImageLabel") or g:IsA("ImageButton")) and g.Image~="" and g.ImageTransparency<0.9
		local text=(g:IsA("TextLabel") or g:IsA("TextButton")) and g.Text~="" and g.TextTransparency<0.9
		local ring=stroke and stroke.Enabled and stroke.Transparency<0.9 and stroke.ApplyStrokeMode==Enum.ApplyStrokeMode.Border and not g:IsA("TextLabel")
		local corner=g:FindFirstChildOfClass("UICorner")
		local circle=corner and corner.CornerRadius.Scale>=0.45 and math.abs(s.X-s.Y)<3
		if not key and (not huge or bg or img or text) then key=sg.Name.."/"..g.Name end
		if not huge then
			if bg or img or ring or g:IsA("ViewportFrame") then local c=inter(r,clip) if c then add(sg,key,g,c,circle,false) end
			elseif text then
				local b=g.TextBounds local x=p.X+(s.X-b.X)/2 local y=p.Y+(s.Y-b.Y)/2
				if g.TextXAlignment==Enum.TextXAlignment.Left then x=p.X elseif g.TextXAlignment==Enum.TextXAlignment.Right then x=p.X+s.X-b.X end
				if g.TextYAlignment==Enum.TextYAlignment.Top then y=p.Y elseif g.TextYAlignment==Enum.TextYAlignment.Bottom then y=p.Y+s.Y-b.Y end
				local c=inter({x,y,x+b.X,y+b.Y},clip) if c then add(sg,key,g,c,false,true) end
			elseif g:IsA("GuiButton") and sg.Name=="PromptUi" then local c=inter(r,clip) if c then add(sg,key,g,c,false,false) end end
		end
		if g.ClipsDescendants then myclip=inter(r,clip) or {0,0,0,0} end
	end
	for _,c in g:GetChildren() do if c:IsA("GuiObject") or c:IsA("Folder") then walk(sg,c,myclip,alpha,key) end end
end
for _,sg in pg:GetChildren() do if sg:IsA("ScreenGui") and sg.Enabled and sg.Name~="QaProbe" then walk(sg,sg,{-1e5,-1e5,1e5,1e5},1,nil) end end
-- PromptUi holds one Frame per prompt: each is its own widget
local function ints(r) return math.floor(r[1])..","..math.floor(r[2])..","..math.floor(r[3])..","..math.floor(r[4]) end
local groups={} for _,i in items do local G=groups[i.g] or {box={1e9,1e9,-1e9,-1e9},n=0} groups[i.g]=G G.n+=1 G.box={math.min(G.box[1],i.r[1]),math.min(G.box[2],i.r[2]),math.max(G.box[3],i.r[3]),math.max(G.box[4],i.r[4])} end
local pairsOut={}
for a=1,#items do for b=a+1,#items do local A,B=items[a],items[b]
	if A.g~=B.g then local r=inter(A.r,B.r)
		if r then
			local hit,px=true,area(r)
			if A.c and B.c then local d=math.sqrt(((A.r[1]+A.r[3]-B.r[1]-B.r[3])/2)^2+((A.r[2]+A.r[4]-B.r[2]-B.r[4])/2)^2) hit=d<(A.r[3]-A.r[1])/2+(B.r[3]-B.r[1])/2-1 end
			if hit and px>=12 then local k=A.g.." x "..B.g local pct=math.floor(px/math.min(area(A.r),area(B.r))*100)
				local o=pairsOut[k] if not o or px>o.px then pairsOut[k]={px=math.floor(px),pct=pct,a=A.n,b=B.n,ar=ints(A.r),br=ints(B.r)} end end
		end
	end
end end
local off={}
for _,i in items do local r=i.r local function out(s) return math.floor(math.max(s[1]-r[1],s[2]-r[2],r[3]-s[3],r[4]-s[4])) end
	local f,d=out(full),out(dev)
	if f>2 then off[i.g]=off[i.g] or (i.n.." offscreen "..f.."px "..ints(r)) elseif d>2 then off[i.g]=off[i.g] or (i.n.." outside device safe "..d.."px "..ints(r)) end
end
local top=GS.TopbarInset
local res={vp=math.floor(vp.X).."x"..math.floor(vp.Y),full=ints(full),dev=ints(dev),core=ints(core),topbarFree=math.floor(top.Min.X)..","..math.floor(top.Min.Y)..","..math.floor(top.Max.X)..","..math.floor(top.Max.Y),over={},off={},groups={}}
for k,o in pairsOut do table.insert(res.over,k.." | "..o.px.."px "..o.pct.."% | "..o.a.." ["..o.ar.."] / "..o.b.." ["..o.br.."]") end
for _,v in off do table.insert(res.off,v) end
for k,v in groups do table.insert(res.groups,k.." "..ints(v.box)) end
table.sort(res.over) table.sort(res.groups)
return J(res)
'''

MAGENTA = PRE + r'''
local g=Instance.new("ScreenGui") g.Name="QaMagenta" g.DisplayOrder=999999 g.ScreenInsets=Enum.ScreenInsets.None g.IgnoreGuiInset=true
local f=Instance.new("Frame") f.Size=UDim2.fromScale(1,1) f.BackgroundColor3=Color3.fromRGB(255,0,255) f.BorderSizePixel=0 f.Parent=g g.Parent=pg task.delay(2.5,function() g:Destroy() end) return 1
'''


def window():
    u = ctypes.windll.user32
    found = []

    @ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
    def cb(h, _):
        b = ctypes.create_unicode_buffer(300)
        u.GetWindowTextW(ctypes.c_void_p(h), b, 300)
        if "Roblox Studio" in b.value and "lord-city" in b.value and u.IsWindowVisible(ctypes.c_void_p(h)):
            found.append(h)
        return True
    u.EnumWindows(cb, 0)
    if len(found) != 1:
        raise RuntimeError(f"windows {len(found)}")
    if u.IsIconic(ctypes.c_void_p(found[0])):
        u.ShowWindow(ctypes.c_void_p(found[0]), 9)
    return found[0]


def viewport():
    lua(MAGENTA)
    time.sleep(0.8)
    r, g, b = ImageGrab.grab(window=window()).convert("RGB").split()
    hi = lambda c: c.point(lambda v: 255 if v > 230 else 0)
    box = ImageChops.multiply(ImageChops.multiply(hi(r), hi(b)), g.point(lambda v: 255 if v < 30 else 0)).getbbox()
    (OUT / "vp.json").write_text(json.dumps(box))
    time.sleep(2)
    return box


def shot(name):
    box = json.loads((OUT / "vp.json").read_text())
    if box:
        ImageGrab.grab(window=window()).convert("RGB").crop(box).save(OUT / f"{name}.png")


def mouse(*actions):
    base.tool("user_mouse_input", studio_id=SID, datamodel_type="Client", actions=list(actions))


def click(path):
    mouse(dict(action="mouseButtonClick", mouse_button="left", instance_path="LocalPlayer.PlayerGui." + path),
          dict(action="wait", wait_time_ms=60), dict(action="moveTo", x=3, y=3))


def keys(*actions):
    base.tool("user_keyboard_input", studio_id=SID, datamodel_type="Client", actions=list(actions))


def client(body):
    return lua(PRE + body)


def measure(name, take=True):
    mouse(dict(action="moveTo", x=3, y=3))
    time.sleep(0.2)
    if take:
        shot(name)
    m = lua(MEASURE)
    (OUT / f"{name}.json").write_text(json.dumps(m, ensure_ascii=False, indent=1), encoding="utf-8")
    return m


def brief(name, m, groups=False):
    print(f"== {name} vp={m['vp']} full={m['full']} dev={m['dev']} core={m['core']} topbarFree={m['topbarFree']}")
    for o in m["over"]:
        print(" O", o)
    for o in m["off"]:
        print(" X", o)
    if groups:
        print(" G", " ; ".join(m["groups"]))


KEEP = base.KEEPER


def start(mode):
    free = base.free_gb()
    print("freeGB", free)
    if free < 5 or base.mode() != "Edit":
        sys.exit("cannot start")
    if mode != "pc":
        print("device", lua(f'local s=game:GetService("StudioDeviceSimulatorService") _G.qaDev=tostring(s:GetDeviceAsync()) s:SetDeviceAsync("iphone_7") task.wait(1) s:SetOrientationAsync(Enum.ScreenOrientation.LandscapeRight) task.wait(1) pcall(function() s:SetScalingModeAsync(Enum.DeviceSimulatorScalingMode.ActualResolution) end) task.wait(1) return "before=".._G.qaDev.." vp="..tostring(workspace.CurrentCamera.ViewportSize)', "Edit"))
    else:
        print("device", lua('return tostring(game:GetService("StudioDeviceSimulatorService"):GetDeviceAsync())', "Edit"))
    base.tool("start_stop_play", studio_id=SID, is_start=True)
    time.sleep(14)
    print("keeper", lua(KEEP, "Server"))
    print("vp", viewport())


def stop():
    text = base.tool("get_console_output", studio_id=SID)
    text = text if isinstance(text, str) else json.dumps(text, ensure_ascii=False)
    (OUT / f"console-{int(time.time())}.txt").write_text(text, encoding="utf-8")
    base.tool("start_stop_play", studio_id=SID, is_start=False)
    time.sleep(4)
    print("device", lua('local s=game:GetService("StudioDeviceSimulatorService") s:StopSimulationAsync() task.wait(1) local o={} for k,v in workspace:GetAttributes() do table.insert(o,k.."="..tostring(v)) end return tostring(s:GetDeviceAsync()).." attrs="..table.concat(o,";")', "Edit"), base.mode())


REC = r'''
_G.qa={log={},ult=0,atk=0,hits=0,cast=0,preview=false,cancelZone=false,t0=os.clock()}
local last=""
game:GetService("RunService").Heartbeat:Connect(function()
	local l=layer() local ph=phase() local b=l and l:FindFirstChild("Trial_Banner")
	local k=ph..(b and (" "..b.Trial_WeaponName.Text.." | "..b.Trial_Instruction.Text) or "")
	if k~=last then last=k table.insert(_G.qa.log,{math.floor((os.clock()-_G.qa.t0)*10)/10,k}) end
	if workspace:FindFirstChild("UltimateAimPreview") then _G.qa.preview=true end
	local z=pg:FindFirstChild("UltimateCancelZone",true) if z and z.Visible then _G.qa.cancelZone=true end
end)
for _,c in rs:GetChildren() do if c:IsA("InputContext") and c.Name=="FieldCombat" then c.Ultimate.Pressed:Connect(function() _G.qa.ult+=1 end) c.Attack.Pressed:Connect(function() _G.qa.atk+=1 end) end end
for _,f in rs:GetChildren() do if f:IsA("Folder") and f:FindFirstChild("Hit") and f:FindFirstChild("Ultimate") then f.Hit.OnClientEvent:Connect(function() _G.qa.hits+=1 end) end end
return 1
'''

NEAR = r'''waitFor(bandit,5) local m=bandit() if not m then return J("nobandit") end
local b=m.HumanoidRootPart.Position local f=Vector3.new(root().Position.X-b.X,0,root().Position.Z-b.Z) f=f.Magnitude>0.5 and f.Unit or Vector3.zAxis
local at=Vector3.new(b.X,root().Position.Y,b.Z)+f*%s me.Character:PivotTo(CFrame.lookAt(at,Vector3.new(b.X,at.Y,b.Z)))
local c=workspace.CurrentCamera c.CFrame=CFrame.lookAt(at+f*14+Vector3.new(0,7,0),Vector3.new(b.X,at.Y,b.Z)) return J("ok")'''

A4 = PRE + r'''
local function shownIn(gn,n) local g=pg:FindFirstChild(gn) local x=g and g:FindFirstChild(n,true) if not x then return false end local y=x while y and y:IsA("GuiObject") do if not y.Visible then return false end y=y.Parent end return g.Enabled end
local cam=workspace.CurrentCamera
local o={radar=shownIn("RadarMinimap","Radar"),pill=shownIn("RadarMinimap","RadarPill"),lock=shownIn("FieldCombatHud","LockButton"),dodge=shownIn("FieldCombatHud","DodgeButton"),target=shownIn("FieldCombatHud","Target")}
local plates={} local m=bandit()
if m then for _,p in CS:GetTagged("FieldEnemyPlate") do local ad=p.Adornee or p.Parent if ad and (ad==m or ad:IsDescendantOf(m)) then
	local pos=(ad:IsA("Model") and ad:GetPivot().Position) or (ad:IsA("Attachment") and ad.WorldPosition) or ad.Position
	local at=cam:WorldToScreenPoint(pos+p.StudsOffsetWorldSpace+cam.CFrame.UpVector*p.StudsOffset.Y)
	local w,h=p.Size.X.Offset+p.Size.X.Scale*20,p.Size.Y.Offset+p.Size.Y.Scale*20
	table.insert(plates,{at.X-w/2,at.Y-h/2,at.X+w/2,at.Y+h/2}) end end end
local hit={}
for _,pl in plates do for _,n in {{"RadarMinimap","Radar"},{"RadarMinimap","RadarPill"},{"FieldCombatHud","LockButton"},{"FieldCombatHud","DodgeButton"}} do
	local x=pg:FindFirstChild(n[1]) x=x and x:FindFirstChild(n[2],true)
	if x and shownIn(n[1],n[2]) then local p,s=x.AbsolutePosition,x.AbsoluteSize if math.min(p.X+s.X,pl[3])-math.max(p.X,pl[1])>1 and math.min(p.Y+s.Y,pl[4])-math.max(p.Y,pl[2])>1 then table.insert(hit,n[2]) end end end end
o.plates=#plates o.plateHit=hit return J(o)
'''


def tut(mode):
    phone = mode == "phone"
    res = {}
    if client("return J(phase())") != "trial":
        lua('game.Players:GetPlayers()[1]:SetAttribute("DevResetTutorial",true) return 1', "Server")
        client('waitFor(function() return phase()=="faction" end,20) task.wait(2) return J(1)')
        client(REC)
        print("faction", json.dumps(client("return J(state())"), ensure_ascii=False))
        brief("faction", measure(f"{mode}-0-faction"))
        click("TutorialUi.Layer.Faction_shu")
    ultb = "LocalPlayer.PlayerGui.FieldCombatHud.UltimateButton"
    for n, w in enumerate(("sword", "spear", "fan"), 1):
        ok = client(f'return J(waitFor(function() local s=state() return s.held=="{w}_4" and s.phase=="trial" and bandit()~=nil end,15))')
        print(w, "ready", ok, json.dumps(client("return J(state())"), ensure_ascii=False))
        client(NEAR % 8)
        time.sleep(0.8)
        brief(f"{w}-trial", measure(f"{mode}-{n}-{w}"))
        print(" A4", json.dumps(lua(A4)))
        if n == 1:
            before = client("return J(state())")
            client('me.Character:PivotTo(CFrame.new(root().Position.X,-40,root().Position.Z)) return J(1)')
            after = client('local t=os.clock() local c=me.Character local low=0 waitFor(function() local r=root() if r then low=math.min(low,r.Position.Y) end return r~=nil and r.Position.Y>0 and r.Position.Y<20 and (me.Character~=c or os.clock()-t>0.5) end,30) local secs=os.clock()-t task.wait(3) return J({secs=secs,low=low,respawned=me.Character~=c,st=state()})')
            print("A2 fall", json.dumps([before, after], ensure_ascii=False))
        presses = 0
        for presses in range(1, 15):
            client(NEAR % 4.5)
            if phone:
                click("FieldCombatHud.AttackButton")
            else:
                keys(dict(action="keyPress", key_code="J"))
            time.sleep(0.45)
            s = client("return J(state())")
            if "必殺" in s.get("text", "") or "大招" in s.get("text", ""):
                break
        print(w, "basic presses", presses, s.get("text"), "hp", s.get("hp"))
        time.sleep(0.5)
        for attempt in (1, 2, 3):
            client(NEAR % 6)
            client('_G.qa.preview=false _G.qa.cancelZone=false return J(1)')
            u0 = client("return J(_G.qa.ult)")
            if phone:
                mouse(dict(action="mouseButtonDown", mouse_button="left", instance_path=ultb), dict(action="wait", wait_time_ms=600),
                      dict(action="mouseButtonUp", mouse_button="left", instance_path=ultb), dict(action="moveTo", x=3, y=3))
            else:
                keys(dict(action="keyDown", key_code="L"), dict(action="wait", wait_time_ms=600), dict(action="keyUp", key_code="L"))
            r = client('''task.wait(0.3) local mid=state() local done=waitFor(function() local s=state() return s.phase~="trial" or (s.held~="%s_4") or (s.text or ""):find("很好")~=nil or (s.text or ""):find("試完")~=nil end,5)
return J({done=done,preview=_G.qa.preview,cancelZone=_G.qa.cancelZone,ult=_G.qa.ult,mid=mid,now=state()})''' % w)
            print(w, "ult attempt", attempt, "u0", u0, json.dumps(r, ensure_ascii=False))
            if r.get("done"):
                break
            time.sleep(4)
    print("choose", client('return J(waitFor(function() return phase()=="choose" end,12))'))
    time.sleep(1)
    brief("choose", measure(f"{mode}-4-choose"))
    click("TutorialUi.Layer.Weapon_sword")
    time.sleep(1.2)
    brief("picked", measure(f"{mode}-5-picked"))
    click("TutorialUi.Layer.Confirm")
    print("recruit", client('return J(waitFor(function() return phase()=="recruit" end,10))'))
    time.sleep(2)
    brief("recruit", measure(f"{mode}-6-recruit"))
    click("TutorialUi.Layer.CityButton")
    print("city", json.dumps(client('local ok=waitFor(function() return phase()=="city" end,12) task.wait(4) return J({ok=ok,st=state(),daily=me:GetAttribute("DailyOpen"),comp=me:GetAttribute("CompanionChar")})'), ensure_ascii=False))
    print("timeline", json.dumps(client("return J(_G.qa.log)"), ensure_ascii=False))
    brief("city-first", measure(f"{mode}-7-city"), True)


def sheet():
    font = ImageFont.truetype("C:/Windows/Fonts/msjh.ttc", 24)
    files = sorted(p for p in OUT.glob("*.png") if not p.name.startswith("overview"))
    ims = [(p.stem, Image.open(p)) for p in files]
    width, bar, cols = 667, 34, 4
    tiles = [(n, i.resize((width, round(i.height * width / i.width)), Image.LANCZOS)) for n, i in ims]
    h = max(i.height for _, i in tiles) + bar
    out = Image.new("RGB", (cols * (width + 6), (len(tiles) + cols - 1) // cols * (h + 6)), (24, 24, 24))
    d = ImageDraw.Draw(out)
    for k, (n, im) in enumerate(tiles):
        x, y = (k % cols) * (width + 6), (k // cols) * (h + 6)
        d.text((x + 8, y + 4), n, font=font, fill=(255, 224, 150))
        out.paste(im, (x, y + bar))
    out.save(OUT / "overview.png")
    print(OUT / "overview.png", len(tiles))


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "start": start(sys.argv[2])
    elif cmd == "tut": tut(sys.argv[2])
    elif cmd == "stop": stop()
    elif cmd == "sheet": sheet()
