"""主公城池 QA。現場擷取限符合專案 hook 的驗收者使用。"""
import argparse
import json
import subprocess
import time
from collections import Counter
from pathlib import Path
from uuid import uuid4

TOOLS = Path(__file__).resolve().parent
OUT = TOOLS.parent / "scratch-shots" / "rounds"
PADDING = {"armor": .16, "demon": .35, "vfx": .60}
VIEWS = {"front": "0,2,-14", "side": "14,2,0", "back": "0,2,14"}
# qa-v5 的 M5 鏡頭。在同一次呼叫取得裁切框，不輸出場景。
CAMERA = """
local m=workspace.QA_DemonV5.M5
for _,gui in game.Players.LocalPlayer.PlayerGui:GetChildren() do
    if gui:IsA("ScreenGui") then gui.Enabled=false end
end
local c=workspace.CurrentCamera
local target=Vector3.new(-2,224,0)
local cf=CFrame.lookAt(target+Vector3.new(OFFSET),target)
local rs=game:GetService("RunService")
rs:UnbindFromRenderStep("DemonQA")
rs:BindToRenderStep("DemonQA",10000,function()
    c.CameraType=Enum.CameraType.Scriptable
    c.Focus=CFrame.new(target)
    c.CFrame=cf
    c.FieldOfView=56
end)
task.wait(.9)

local v = c.ViewportSize
local l,t,r,b = v.X,v.Y,0,0
for _,part in m:GetDescendants() do
    if not part:IsA("BasePart") or part.Transparency >= 1 then continue end
    local cf,size=part.CFrame,part.Size
    for x=-1,1,2 do for y=-1,1,2 do for z=-1,1,2 do
    local q = c:WorldToViewportPoint(cf * (size * Vector3.new(x,y,z) / 2))
    if q.Z <= 0 then error("Target behind camera") end
    l,t,r,b = math.min(l,q.X),math.min(t,q.Y),math.max(r,q.X),math.max(b,q.Y)
end end end
end
local pad = math.ceil(math.max(r-l,b-t)*PADDING)
return game:GetService("HttpService"):JSONEncode({
    math.max(0,math.floor(l)-pad),math.max(0,math.floor(t)-pad),
    math.min(v.X,math.ceil(r)+pad),math.min(v.Y,math.ceil(b)+pad),v.X,v.Y})
"""


def powershell(script, *args):
    return subprocess.check_output(
        ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "RemoteSigned",
         "-File", str(TOOLS / script), *args], encoding="utf8")


def capture(studio, report, name, tag, padding):
    code = CAMERA.replace("OFFSET", VIEWS[name]).replace("PADDING", str(padding))
    box = studio.measure(code, report["calls"])
    if not (0 <= box[0] < box[2] <= box[4] and 0 <= box[1] < box[3] <= box[5]):
        raise ValueError("Target outside viewport")
    stem = tag + "-" + name
    powershell("snap-studio.ps1", "-Front", "-WindowOnly", "-Name", stem, "-OutDir", str(OUT))
    report["screenshots"] += 1
    return dict(view=name, box=box, path=str(OUT / (stem + ".png")))


def review(args, names, studio, accepted):
    started = time.perf_counter()
    tag = uuid4().hex[:12]
    manifest = OUT / (tag + ".json")
    report = dict(round=tag, session=args.session, mode=args.mode, padding=args.padding,
                  calls=Counter(), screenshots=0, force=args.force)
    try:
        if args.images:
            frames = [dict(view=p.stem, path=str(p.resolve())) for p in args.images]
        else:
            frames = [capture(studio, report, name, tag, PADDING[args.padding])
                      for name in dict.fromkeys(names.split(","))]
        manifest.write_text(json.dumps(dict(frames=frames, accepted=sorted(accepted))), "utf8")
        flags = ["-Force"] if args.force else []
        report.update(json.loads(powershell("qa-preview.ps1", "-Manifest", str(manifest),
                                            "-Mode", args.mode, *flags)))
        report["preview"] = str(manifest.with_suffix(".png")) if report["previewBytes"] else None
        report["unique"] = sum(i["state"] == "generated" for i in report["images"])
        report["duplicates"] = len(frames) - report["unique"]
        if studio:
            for frame in frames:
                Path(frame["path"]).unlink()
        manifest.unlink()
    except Exception as exc:
        report["error"] = str(exc)[:160]
    finally:
        report["elapsedMs"] = round((time.perf_counter() - started) * 1000)
        with (OUT / "rounds.jsonl").open("a", encoding="utf8") as log:
            print(json.dumps(report), file=log)
        print(json.dumps({k:v for k,v in report.items() if k != "images"}), flush=True)
    return "error" not in report


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("rounds", nargs="*", help="front,side,back")
    parser.add_argument("--mode", choices=["normal", "detail", "preserve"], default="normal")
    parser.add_argument("--padding", choices=PADDING, default="demon")
    parser.add_argument("--session", default=uuid4().hex[:12])
    parser.add_argument("--force", action="store_true")
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--images", type=Path, nargs="+", help="已擷取的圖片，直接合圖")
    source.add_argument("--accept", help="標記已確認的輪次")
    args = parser.parse_args()
    if args.rounds and (args.images or args.accept):
        parser.error("Do not mix offline inputs and live views")
    OUT.mkdir(parents=True, exist_ok=True)
    ledger = OUT / "accepted.jsonl"
    if args.accept:
        with (OUT / "rounds.jsonl").open(encoding="utf8") as log:
            row = next((r for r in map(json.loads, log) if r["round"] == args.accept), None)
        if not row or not row.get("preview") or not Path(row["preview"]).is_file():
            parser.error("No preview for this round")
        keys = [i["key"] for i in row["images"] if i["state"] == "generated"]
        with ledger.open("a", encoding="utf8") as log:
            print(json.dumps(dict(session=row["session"], round=args.accept, keys=keys)), file=log)
        print(json.dumps(dict(session=row["session"], accepted=len(keys))))
        return
    accepted = set()
    if ledger.exists():
        with ledger.open(encoding="utf8") as log:
            for row in map(json.loads, log):
                if row["session"] == args.session:
                    accepted.update(row["keys"])
    studio = None
    if not args.images:
        from qa_studio import Studio
        studio = Studio()
    try:
        for names in args.rounds or ["front,side,back"]:
            if not review(args, names, studio, accepted):
                raise SystemExit(1)
    finally:
        if studio:
            studio.close()


if __name__ == "__main__":
    main()
