"""送審前篩圖：$PY -B -X utf8 tools/check-shots.py 圖1.png 圖2.png ... [--size 1236x583]。抓全黑、全白、單色、重複、尺寸不符；構圖和外觀仍由審查員看。"""
import hashlib
import sys

from PIL import Image, ImageStat


def problems(path, size, seen):
    try:
        with Image.open(path) as raw:
            img = raw.convert("RGB")
    except OSError as exc:
        return [f"打不開 {type(exc).__name__}"]
    out = []
    if size and img.size != size:
        out.append(f"尺寸 {img.width}x{img.height}")
    grey = ImageStat.Stat(img.convert("L"))
    if grey.mean[0] < 6:
        out.append("幾乎全黑")
    elif grey.mean[0] > 249:
        out.append("幾乎全白")
    elif grey.stddev[0] < 3:
        out.append("幾乎單色")
    key = hashlib.sha256(repr(img.size).encode() + img.tobytes()).hexdigest()
    if key in seen:
        out.append(f"和 {seen[key]} 完全相同")
    seen.setdefault(key, path)
    return out


def main(args):
    size = None
    if "--size" in args:
        at = args.index("--size")
        size = tuple(int(x) for x in args[at + 1].lower().split("x"))
        del args[at:at + 2]
    if not args:
        print(__doc__)
        return 2
    seen, bad = {}, 0
    for path in args:
        found = problems(path, size, seen)
        if found:
            bad += 1
            print(f"[NG] {path}：{'、'.join(found)}")
    print(f"{len(args) - bad}/{len(args)} 張可送審")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
