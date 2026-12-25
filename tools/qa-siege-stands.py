"""QA_STUDIO_ID=<id> python -X utf8 -B tools/qa-siege-stands.py : how deep the garrison stands in the display stands, 6 places + beaten (about 1.5 min)."""
import sys, re, time, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
src = (ROOT / "tools/qa-siege-run.py").read_text(encoding="utf-8")
src = src.replace("for phase in sys.argv[1:]:", "for phase in []:").replace("studio.close()", "pass")
g = {"__file__": str(ROOT / "tools/qa-siege-run.py"), "__name__": "runner"}
sys.argv = ["x"]
exec(compile(src, "qa-siege-run.py", "exec"), g)
sec = (ROOT / "tools/qa-siege-phases.py").read_text(encoding="utf-8").split("#== close5\n")[1].split("#== ")[0]
KIT = re.search(r"KIT = r'''(.*?)'''", sec, re.S).group(1)
T=r'''local out={} local sts=q6stands() table.sort(sts,function(a,b) return a.Name<b.Name end) local sw={} local cur
local con=remote("BuddySwing").OnClientEvent:Connect(function(m) if m and cur then local k=m.Name:sub(-1) cur.sw[k]=(cur.sw[k] or 0)+1 cur.first[k]=cur.first[k] or os.clock()-cur.t0 end end)
local s1,s2=sts[1],sts[2] local fl=plot(10).Floor
local function rel(s,x,z) local v=(s.CFrame*CFrame.new(x,0,z)).Position return Vector3.new(v.X,hrp().Position.Y,v.Z) end
local mid=(s1.Position+s2.Position)/2
local corner=fl.CFrame*Vector3.new(0,0,0) local c0=flat(fl.Position) 
local hugX=5.3
local spots={{"front",rel(s1,0,-6)},{"between",Vector3.new(mid.X,hrp().Position.Y,mid.Z)},{"behind",rel(s1,0,6)},{"hug",rel(s1,0,-4.3)},{"corner",rel(s1,hugX,4.3)},{"walk",rel(s1,0,-9)}}
local function stat(dur,walk,down) local o={} cur={sw={},first={},t0=os.clock()} local h0=hum().Health
 while os.clock()-cur.t0<dur do local t=os.clock()-cur.t0
  if walk then hum():MoveTo(rel(s1,(math.floor(t/1.0)%2==0) and 9 or -9,-7)) end
  for _,m in ipairs(garr()) do local k=m.Name:sub(-1) local r=m.HumanoidRootPart local a=o[k] or {n=0,b=0,w=0,bn=0,wn=0,who="",clr=99,foe=99,mv=0,lp=nil} o[k]=a
   if t>1.4 or down then local d=q6depth(sts,m) a.n+=1 if d.body>a.b then a.b=d.body a.who=tostring(d.bodyWho):sub(-22) end a.w=math.max(a.w,d.weapon) if d.body>0.05 then a.bn+=1 end if d.weapon>0.05 then a.wn+=1 end
    for _,s in ipairs(sts) do local q=s.CFrame:PointToObjectSpace(r.Position) a.clr=math.min(a.clr,math.max(math.abs(q.X)-s.Size.X/2,math.abs(q.Z)-s.Size.Z/2)) end
    a.foe=math.min(a.foe,flat(hrp().Position-r.Position).Magnitude) if a.lp then a.mv+=flat(r.Position-a.lp).Magnitude end a.lp=r.Position end end
  task.wait(0.1) end
 local t={} for k,a in pairs(o) do table.insert(t,string.format("g%s body%.2f(%d/%d %s) weap%.2f(%d) clr%.1f foe%.1f moved%.1f sw%d first%.1f",k,a.b,a.bn,a.n,a.who,a.w,a.wn,a.clr,a.foe,a.mv,cur.sw[k] or 0,cur.first[k] or -1)) end table.sort(t)
 return table.concat(t," | ").." hp-"..math.floor(h0-hum().Health) end
for _,s in ipairs(spots) do hrp().CFrame=CFrame.new(s[2]) table.insert(out,s[1]..": "..stat(4.5,s[1]=="walk")) end
hrp().CFrame=CFrame.new(rel(s1,0,-6)) task.wait(1.5)
local kt=attack(20) task.wait(0.7) table.insert(out,"down kill="..string.format("%.1f",kt)..": "..stat(1.2,false,true))
for _,m in ipairs(garr()) do local pr=promptOf(m) local q=fl.CFrame:PointToObjectSpace(m.HumanoidRootPart.Position) table.insert(out,m.Name.." y"..math.floor(q.Y*10)/10 .." in="..tostring(math.abs(q.X)<fl.Size.X/2 and math.abs(q.Z)<fl.Size.Z/2).." prompt="..tostring(pr and pr.ActionText).."/"..tostring(pr and pr.Enabled)) end
con:Disconnect() return table.concat(out,"\n")'''
g['play']()
try:
    g['buff'](); g['challenge'](10); print(g['C'](KIT+"\n"+T))
finally: g['tool']("start_stop_play",is_start=False)
