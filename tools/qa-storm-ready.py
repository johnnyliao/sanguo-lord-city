"""python -B tools/qa-storm-ready.py probe | first <2|5|10> | plain：一千斬首發是否看得到橘色風暴。
probe 一輪 Play 量貼圖抓取與上畫面的時間；first 一輪 Play 量角色出生 N 秒後首發與稍後再發的橘色比例。"""
import subprocess, sys, tempfile, time, shutil, struct
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
stills = (ROOT / "tools/qa-storm-stills.py").read_text(encoding="utf-8")
exec(stills.split("full, stills, strips = [], {}, {}")[0])
AT = [("cut2", .35), ("mid", 1.2), ("slam", 2.15), ("slam+.1", 2.25)]


def orange(path):
    b = path.read_bytes()
    off = struct.unpack_from("<I", b, 10)[0]
    w, h = struct.unpack_from("<ii", b, 18)
    bpp = struct.unpack_from("<H", b, 28)[0] // 8
    row = (w * bpp + 3) // 4 * 4
    n = 0
    for y in range(0, abs(h), 2):
        line = b[off + y * row: off + y * row + w * bpp]
        for bl, g, r in zip(line[0::bpp * 2], line[1::bpp * 2], line[2::bpp * 2]):
            if r > 185 and 40 < g < 200 and bl < 120 and r - g > 50:
                n += 1
    return 100 * n * 4 / (w * abs(h))


def burst(tag, code, seconds):
    frames = TMP / tag
    frames.mkdir()
    proc = subprocess.Popen(PS + [str(ROOT / "tools/qa-storm-img.ps1"), "-Mode", "burst", "-Dir", str(frames), "-Seconds", str(seconds)])
    t = time.time()
    while not (frames / "ready").exists():
        if time.time() - t > 30:
            raise RuntimeError("burst did not start")
        time.sleep(0.05)
    result = lua(code)
    proc.wait(timeout=120)
    return result, {int(p.stem): p for p in frames.glob("*.bmp")}


def cast(tag, prep):
    result, frames = burst(tag, prep + CAST.replace("task.wait(1.0)\n", 'P:SetAttribute("FieldInputLocked", false) task.wait(1.0)\n').replace('return tostring(began or "none")',
        'return tostring(began or "none") .. " fetched " .. tostring(workspace:GetAttribute("StormFetchedIn")) .. (function() local o={} for k,v in P:GetAttributes() do if v==true then o[#o+1]=k end end local f=workspace:FindFirstChild("ThousandSlashesFx") local bare=0 if f then for _,d in f:GetDescendants() do if d:IsA("Beam") and d.Texture=="" then bare+=1 end end end return " | bare "..bare.." true:"..table.concat(o,",").." stormFolder "..tostring(f~=nil).." sameChar "..tostring(P.Character==ch).." context "..tostring(P.PlayerGui:FindFirstChild("FieldCombatHud") and P.PlayerGui.FieldCombatHud.Enabled) end)()'), 5.5 + float(prep.count("qaAge")) * 8)
    if result.startswith("none"):
        print(tag, "NO CAST", result, lua("local out={} for _,m in game:GetService(\"LogService\"):GetLogHistory() do if m.messageType==Enum.MessageType.MessageError then out[#out+1]=m.message:sub(1,160) end end return table.concat(out,\" | \"):sub(1,900)"), lua("local P=game.Players.LocalPlayer local c=P.Character return tostring(P:GetAttribute(\"DebugFieldWeapon\"))..\" weapon \"..tostring(c:FindFirstChild(\"Weapon\"))..\" attr \"..tostring(c:GetAttribute(\"SlashDbgPhase\"))..\" hp \"..c.Humanoid.Health"))
        return
    began = int(result.split()[0]) - 16
    print(tag, "before cast %.2f" % orange(frames[max([m for m in frames if m < began - 100] or [min(frames)])]), flush=True)
    out = []
    for name, at in AT:
        ms = min(frames, key=lambda m: abs(m - (began + at * 1000 + 30)))
        out.append(f"{name} {orange(frames[ms]):.2f}(off {ms - began - round(at * 1000) - 30})")
    print(tag, "|", " ".join(out), "|", result, flush=True)


# waits until the character is `age` seconds old, so that the cast itself starts then (CAST settles for 1.5 s)
def aged(age):
    return (f"local qaAge={age}\nlocal P=game.Players.LocalPlayer local ch=P.Character or P.CharacterAdded:Wait() "
            "ch:WaitForChild('HumanoidRootPart') ch:WaitForChild('Humanoid') "
            "while not _G.qaSpawn do task.wait() end while os.clock()-_G.qaSpawn<qaAge-1.5 do task.wait() end "
            "print('cast age', os.clock()-_G.qaSpawn+1.5)\n")


ARM = ('local P=game.Players:GetPlayers()[1] local ch=P.Character or P.CharacterAdded:Wait() '
       'P:SetAttribute("DebugFieldWeapon","sword") local h=ch:WaitForChild("Humanoid") h.MaxHealth,h.Health=100000,100000 '
       'workspace:SetAttribute("DevClearBandits",true) return workspace:GetServerTimeNow()')
mode = sys.argv[1]
try:
    studio.connect()
    city = next(c for c in studio.call(Counter(), "list_roblox_studios")["studios"] if c.get("file") == "lord-city.rbxl")
    if city.get("mode") != "Edit":
        raise SystemExit("Studio is not in Edit mode")
    call("start_stop_play", is_start=True)
    try:
        first = lua('local P=game.Players.LocalPlayer local had=P.Character~=nil local ch=P.Character or P.CharacterAdded:Wait() '
                    '_G.qaSpawn=os.clock() return tostring(had).." gameTime "..workspace.DistributedGameTime.." fetched "..tostring(workspace:GetAttribute("StormFetchedIn"))')
        print("spawn seen: already", first, flush=True)
        lua(ARM, "Server")
        if mode == "probe":
            # large opaque strips of the storm's own textures in view: the picture shows when they are really drawable
            code = """
local ids={121388055643949,111294428894364,124178887955532,96301025214960,136829946007349,135048410175032,122364037561618,98691380056383}
local out={}
local CP=game:GetService("ContentProvider")
local cam=workspace.CurrentCamera
local part=Instance.new("Part") part.Anchored=true part.Transparency=1 part.Size=Vector3.new(.2,.2,.2) part.Parent=workspace
for i,id in ids do local a,b=Instance.new("Attachment",part),Instance.new("Attachment",part) local x=(i-4.5)*1.3
 a.Position=Vector3.new(x-.6,0,0) b.Position=Vector3.new(x+.6,0,0) local m=Instance.new("Beam") m.Attachment0,m.Attachment1=a,b m.Texture="rbxassetid://"..id m.Width0,m.Width1=1.5,1.5 m.FaceCamera=true m.LightInfluence=0 m.Brightness=2 m.Transparency=NumberSequence.new(0) m.Parent=part end
local follow=game:GetService("RunService").RenderStepped:Connect(function() part.CFrame=cam.CFrame*CFrame.new(0,1.6,-6) end)
local t0=os.clock()
local seen={}
while os.clock()-t0<14 do
 for i,id in ids do local s=tostring(CP:GetAssetFetchStatus("rbxassetid://"..id).Name) if seen[i]~=s then seen[i]=s table.insert(out,string.format("%d:%s@%.2f",i,s,os.clock()-_G.qaSpawn)) end end
 task.wait(0.1)
end
follow:Disconnect() part:Destroy()
local offset=DateTime.now().UnixTimestampMillis-(os.clock()-_G.qaSpawn)*1000
return string.format("%.0f ",offset)..table.concat(out," ").." fetchedIn "..tostring(workspace:GetAttribute("StormFetchedIn"))
"""
            result, frames = burst("probe", code, 14.5)
            spawn = int(result.split()[0])
            print(result[:900])
            line, lastv = [], None
            for ms in sorted(frames):
                v = round(orange(frames[ms]), 1)
                if lastv is None or abs(v - lastv) > 0.4:
                    line.append(f"{(ms - spawn) / 1000:.2f}:{v}")
                    lastv = v
            print("orange by seconds after spawn", " ".join(line[:60]), "frames", len(frames))
        else:
            prep = ""
            if mode == "plain":
                prep = ""
                lua('workspace:SetAttribute("DebugStormPlain",true) return 1')
                time.sleep(12)
                cast("forced-plain", "")
                lua('workspace:SetAttribute("DebugStormPlain",nil) return 1')
            else:
                cast(f"first{sys.argv[2]}", aged(int(sys.argv[2])))
            time.sleep(13)
            cast("later", "")
            if mode == "first":
                lua('workspace:SetAttribute("DebugStormPlain",true) return 1')
                time.sleep(13)
                cast("forced-plain", "")
                lua('workspace:SetAttribute("DebugStormPlain",nil) return 1')
            log = lua('local out={} for _,m in game:GetService("LogService"):GetLogHistory() do if m.messageType==Enum.MessageType.MessageError or m.message:find("cast age") then out[#out+1]=m.message:sub(1,120) end end return table.concat(out," | "):sub(1,600)')
            print("log", log)
    finally:
        call("start_stop_play", is_start=False)
finally:
    studio.close()
    shutil.rmtree(TMP, ignore_errors=True)
