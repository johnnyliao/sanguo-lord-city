"""Thunder vs fire comparison sheet and the review overview, from the *6.png frames.

python -B -X utf8 tools/qa-compare6.py   (after qa-looks.py look,ult,hits and qa-tutorial.py phone)"""
import importlib.util, json
from pathlib import Path
from PIL import Image

spec = importlib.util.spec_from_file_location("qalooks", Path(__file__).with_name("qa-looks.py"))
q = importlib.util.module_from_spec(spec)
spec.loader.exec_module(q)
S = q.SHOTS
meta = json.loads((S / "qa-compare6.json").read_text(encoding="utf-8"))


def load(path):
    return Image.open(path).convert("RGB") if path.exists() else None


def union(boxes):
    b = [min(x[0] for x in boxes), min(x[1] for x in boxes), max(x[2] for x in boxes), max(x[3] for x in boxes)]
    return [max(0, b[0]), max(0, b[1]), min(1, b[2]), min(1, b[3])]


def pair(part, caption):
    """Both looks cropped by the same box."""
    keys = [f"{l}-{part}" for l in q.LOOKS]
    boxes = []
    for k in keys:
        m = meta.get(k, {})
        if "box" in m:
            boxes.append(m["box"])
        elif "tip" in m:
            boxes.append(union([m["tip"] * 2, m["butt"] * 2]))
    box = union(boxes) if boxes else None
    row = []
    for look, k in zip(q.LOOKS, keys):
        if part == "ult":
            im = load(S / f"ult-{look}-1_356.png")
        else:
            im = load(S / f"cmp6-{k}.png")
            if im is not None and box:
                im = q.cut(im, box, pad=0.04 if part != "idle" else 0.1, aspect=1.5)
        row.append((f"{q.NAMES[look]}版・{caption}", im))
    return row


q.sheet(S / "look-compare6.png", [pair("idle", "待機（斜後 45 度）"), pair("close", "槍身近照"), pair("s3", "普攻第 3 下"),
                                  pair("s5", "普攻第 5 下（側面）"), pair("hit", "命中敵人"), pair("ult", "大招（兩版都是雷電）")], 900, cols=2)


def cell(name, caption):
    im = load(S / f"cmp6-{name}.png")
    if im is not None and "box" in meta.get(name, {}):
        im = q.cut(im, meta[name]["box"], pad=0.04)
    return (caption, im)


rows = [[cell("sword-ring-back", "紅劍 第4下「四連擊！」後約0.05秒（平常視角）"), cell("sword-ring-side", "紅劍 第4下「四連擊！」後（側面）")],
        [cell(f"sword-slash-back-s{n}", f"紅劍 第{n}下斬擊（平常視角）") for n in (1, 2)],
        [cell("sword-slash-back-s3", "紅劍 第3下斬擊（平常視角）"), cell("sword-slash-side-s1", "紅劍 第1下（側面）")],
        [cell(f"sword-slash-side-s{n}", f"紅劍 第{n}下（側面）") for n in (2, 3)]]
tut = [("7-recruit", "手機：招募（回城鈕）"), ("8b-daily", "手機：回城後每日簽到"), ("8a-tip", "手機：回城後提示框（一次一框）"), ("8-city", "手機：城池導覽 1 本命武將"),
       ("8c-roster", "手機：城池導覽 2 點武將"), ("8d-gate", "手機：城池導覽 3 守城"), ("9-city-attack", "手機：城池攻擊可用")]
tiles = [(c, load(S / f"tut-phone-{n}6.png")) for n, c in tut]
rows += [tiles[i:i + 2] for i in range(0, len(tiles), 2)]
q.sheet(S / "final6-overview.png", rows, 900, cols=2)
