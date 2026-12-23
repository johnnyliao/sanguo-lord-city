"""python -B tools/qa-lances-pixels.py LABEL [BG_LABEL]: numbers from the stills of qa-lances.py (stdlib only).

near-white (min channel > 235), saturated gold and blue shares inside the array's screen area, pillar peaks in the column
profile (colour distance from the same view without the array), and the seal sockets seen from above. A label without its
own stills is read from the sheets scratch-shots/lances-LABEL-{game,side}.png; its peaks use BG_LABEL's empty views."""
import colorsys
import math
import struct
import sys
import tempfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "scratch-shots"
STILLS = Path(tempfile.gettempdir()) / "lance-stills"
FOV = 70
# Camera and target relative to the array's centre (the same as view() of qa-lances.luau).
VIEWS = {"game": ((0, 10.8, 30), (0, 5.3, 1)), "side": ((-21, 14, 32), (0, 10, 0))}
SHEETS = {"game": (30, 60, 95, 120, 136, 190, 270, 345), "side": (120, 140, 190, 230)}
OLD_SHEETS = {"game": SHEETS["game"], "side": (60, 120, 140, 230)}
OFFSETS = [(0, 0), (-0.65, -7.35), (0.65, 7.35), (-7.35, 0.65), (7.35, -0.65)]  # [right, ahead], shared/thunderLances


def png(path, alpha=False):
    """(width, height, rows of RGB bytes; with alpha=True rows of the alpha channel alone)."""
    data = Path(path).read_bytes()
    at, idat = 8, []
    while at < len(data):
        n, kind = struct.unpack(">I4s", data[at:at + 8])
        body = data[at + 8:at + 8 + n]
        if kind == b"IHDR":
            w, h, depth, color = struct.unpack(">IIBB", body[:10])
            assert depth == 8 and color in (2, 6), (depth, color)
        elif kind == b"IDAT":
            idat.append(body)
        at += n + 12
    raw = zlib.decompress(b"".join(idat))
    bpp = 3 if color == 2 else 4
    stride = w * bpp
    prev = bytearray(stride)
    rows = []
    for y in range(h):
        f = raw[y * (stride + 1)]
        line = bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        if f == 1:
            for i in range(bpp, stride):
                line[i] = (line[i] + line[i - bpp]) & 255
        elif f == 2:
            line = bytearray((a + b) & 255 for a, b in zip(line, prev))
        elif f == 3:
            for i in range(stride):
                line[i] = (line[i] + (((line[i - bpp] if i >= bpp else 0) + prev[i]) >> 1)) & 255
        elif f == 4:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        prev = line
        rows.append(line[3::4] if alpha else line if bpp == 3 else bytearray(v for i, v in enumerate(line) if i % 4 != 3))
    return w, h, rows


def crop(image, x, y, w, h):
    return w, h, [r[x * 3:(x + w) * 3] for r in image[2][y:y + h]]


def stills(label):
    """{(view, age): image}; own stills if kept, else cut from the sheets."""
    found = {}
    for view, ages in SHEETS.items():
        own = {a: STILLS / label / f"{view}-{a:03}.png" for a in ages}
        if all(p.exists() for p in own.values()):
            found.update({(view, a): png(p) for a, p in own.items()})
            continue
        ages = OLD_SHEETS[view]
        sheet = png(SHOTS / f"lances-{label}-{view}.png")
        w, h = sheet[0] // 2, sheet[1] // math.ceil(len(ages) / 2)
        for i, a in enumerate(ages):
            # An old side sheet was taken from another camera: kept apart.
            name = view if view == "game" else "oldside"
            found[(name, a)] = crop(sheet, (i % 2) * w, (i // 2) * h + 36, w, h - 36)
    return found


def project(view, w, h, p):
    eye, target = VIEWS["side" if view == "oldside" else view]
    if view == "oldside":
        eye, target = (38, 9, 3), (0, 10.5, 0)
    sub = lambda a, b: [a[i] - b[i] for i in range(3)]
    dot = lambda a, b: sum(a[i] * b[i] for i in range(3))
    unit = lambda a: [v / math.sqrt(dot(a, a)) for v in a]
    cross = lambda a, b: [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    f = unit(sub(target, eye))
    r = unit(cross(f, (0, 1, 0)))
    u = cross(r, f)
    d = sub(p, eye)
    k = (h / 2) / math.tan(math.radians(FOV / 2)) / dot(d, f)
    return w / 2 + dot(d, r) * k, h / 2 - dot(d, u) * k


def area(view, w, h, low, high, radius):
    pts = [project(view, w, h, (radius * math.cos(a / 8 * math.pi), y, radius * math.sin(a / 8 * math.pi)))
           for a in range(16) for y in (low, high)]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return max(0, int(min(xs))), max(0, int(min(ys))), min(w, int(max(xs))), min(h, int(max(ys)))


def shares(image, box, bg=None):
    """With bg, only pixels that the array changed can count."""
    x0, y0, x1, y1 = box
    white = gold = blue = n = 0
    for y in range(y0, y1, 2):
        row = image[2][y]
        for x in range(x0, x1, 2):
            r, g, b = row[x * 3:x * 3 + 3]
            n += 1
            if bg and sum(abs(v - o) for v, o in zip((r, g, b), bg[2][y][x * 3:x * 3 + 3])) < 60:
                continue
            if min(r, g, b) > 235:
                white += 1
                continue
            hue, sat, val = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if sat > 0.45 and val > 0.5:
                gold += 30 <= hue * 360 <= 55
                blue += 205 <= hue * 360 <= 240
    return [100 * v / n for v in (white, gold, blue)]


def peaks(view, image, bg):
    w, h = image[0], image[1]
    x0, _, x1, _ = area(view, w, h, 0, 20, 11)
    # Rows: the upper bodies of the pillars, over the lances and the enemies.
    y0 = max(0, int(project(view, w, h, (0, 14, 0))[1]))
    y1 = int(project(view, w, h, (0, 6, 0))[1])
    profile = []
    for x in range(x0, x1):
        total = 0
        for y in range(y0, y1, 2):
            a, b = image[2][y], bg[2][y]
            total += abs(a[x * 3] - b[x * 3]) + abs(a[x * 3 + 1] - b[x * 3 + 1]) + abs(a[x * 3 + 2] - b[x * 3 + 2])
        profile.append(total / 3 / len(range(y0, y1, 2)))
    half = max(2, w // 250)
    smooth = [sum(profile[max(0, i - half):i + half + 1]) / len(profile[max(0, i - half):i + half + 1]) for i in range(len(profile))]
    # A peak stands out of the valley before the next one by 12% of the highest.
    need = 0.12 * max(smooth)
    found, low, high, at, rising = [], smooth[0], smooth[0], 0, True
    for i, v in enumerate(smooth):
        if rising:
            if v > high:
                high, at = v, i
            elif v < high - need:
                found.append(x0 + at)
                low, rising = v, False
        else:
            low = min(low, v)
            if v > low + need:
                high, at, rising = v, i, True
    if rising and high - low > need:
        found.append(x0 + at)
    return found


def pearson(a, b):
    ma, mb = sum(a) / len(a), sum(b) / len(b)
    sa = math.sqrt(sum((v - ma) ** 2 for v in a))
    sb = math.sqrt(sum((v - mb) ** 2 for v in b))
    return sum((x - ma) * (y - mb) for x, y in zip(a, b)) / (sa * sb) if sa and sb else 0


def sockets(label):
    """Where each socket of the drawn seal is in the world: the texture's socket is slid over the top view."""
    path = STILLS / label / "seal-top.png"
    if not path.exists():
        return
    w, h, rows = png(path)
    tw, th, tex = png(ROOT / "art-src/lance/seal.png", alpha=True)
    vw, vh, ox, oy, rx, ry, ax, ay = map(float, (STILLS / label / "seal-map.txt").read_text().split()[:8])
    sx, sy = w / vw, h / vh
    half = 14  # studs: half size of the plate

    def seen(right, ahead):
        x = int((ox + (rx - ox) * right / 10 + (ax - ox) * ahead / 10) * sx)
        y = int((oy + (ry - oy) * right / 10 + (ay - oy) * ahead / 10) * sy)
        return max(rows[y][x * 3:x * 3 + 3]) if 0 <= x < w and 0 <= y < h else 0

    def drawn(right, ahead, fx, fz):
        # fx = fz = 1: image right = world right, image top = ahead.
        x, y = int((right * fx / half + 1) / 2 * tw), int((1 - ahead * fz / half) / 2 * th)
        return tex[y][x] if 0 <= x < tw and 0 <= y < th else 0

    disc = [(i * 0.12, j * 0.12) for i in range(-16, 17) for j in range(-16, 17) if math.hypot(i, j) * 0.12 <= 1.9]
    wide = [(i * 0.4, j * 0.4) for i in range(-28, 29) for j in range(-28, 29) if math.hypot(i, j) * 0.4 <= 11]
    shot = [seen(x, z) for x, z in wide]
    fits = {(fx, fz): pearson(shot, [drawn(x, z, fx, fz) for x, z in wide]) for fx in (1, -1) for fz in (1, -1)}
    print("seal orientation fit (right, ahead flips): " + " ".join(f"{k}={v:.2f}" for k, v in fits.items()))
    out = []
    for right, ahead in OFFSETS[1:]:
        want = [drawn(right + x, ahead + z, 1, 1) for x, z in disc]
        best = max((pearson([seen(right + dx / 20 + x, ahead + dz / 20 + z) for x, z in disc], want), dx / 20, dz / 20)
                   for dx in range(-32, 33, 2) for dz in range(-32, 33, 2))
        best = max((pearson([seen(right + best[1] + dx / 20 + x, ahead + best[2] + dz / 20 + z) for x, z in disc], want),
                    best[1] + dx / 20, best[2] + dz / 20) for dx in (-1, 0, 1) for dz in (-1, 0, 1))
        out.append(f"({right:+.2f},{ahead:+.2f}) off {math.hypot(best[1], best[2]):.2f} fit {best[0]:.2f}")
    print("sockets: " + " | ".join(out))


if __name__ == "__main__":
    label = sys.argv[1]
    bg_label = sys.argv[2] if len(sys.argv) > 2 else label
    images = stills(label)
    bgs = {v: png(STILLS / bg_label / f"bg-{v}.png") for v in VIEWS if (STILLS / bg_label / f"bg-{v}.png").exists()}
    print(f"{label}: view age | near-white gold blue % | gold blue added by the array % | peaks")
    for (view, age), image in images.items():
        w, h = image[0], image[1]
        white, gold, blue = shares(image, area(view, w, h, 0, 20, 10))
        note = ""
        bg = bgs.get(view)
        if bg and age in (136, 140, 190, 230, 270):
            if (bg[0], bg[1]) == (w, h):
                found = peaks(view, image, bg)
                note = f"{len(found)} at x={found}"
            else:
                note = f"size differs {w}x{h} vs {bg[0]}x{bg[1]}"
        added = ""
        if bg and (bg[0], bg[1]) == (w, h):
            _, g2, b2 = shares(image, area(view, w, h, 0, 20, 10), bg)
            added = f"{g2:5.1f} {b2:5.1f}"
        print(f"{view:7} {age / 100:.2f} | {white:5.1f} {gold:5.1f} {blue:5.1f} | {added:11} | {note}")
    sockets(label)
