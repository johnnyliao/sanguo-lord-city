"""用既有 FFmpeg 排出帶時間的參考圖。在遊戲根目錄執行。"""
import argparse
import hashlib
import math
from pathlib import Path
import shutil
import subprocess
import tempfile


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("video", type=Path)
    p.add_argument("start", type=float)
    p.add_argument("end", type=float)
    p.add_argument("--fps", type=int, default=8)
    args = p.parse_args()
    span = args.end - args.start
    if not (args.video.is_file() and 0 <= args.start < args.end and
            1 <= args.fps <= 60 and span * args.fps <= 60):
        p.error("確認影片存在、起訖秒數和取樣率。每張最多 60 格，請分段或降低 fps。")
    exe = shutil.which("ffmpeg") or Path.home() / "Documents" / "ffmpeg.exe"
    if not Path(exe).is_file():
        p.error("找不到本機 FFmpeg")
    count = math.ceil(span * args.fps - 1e-9)
    cols = min(count, 6)
    rows = math.ceil(count / cols)
    out = Path("scratch-shots")
    out.mkdir(exist_ok=True)
    # 用取樣序號算目標毫秒，避免重新起算時遺漏起始偏移。
    stamp = r"%{eif\:round(" + str(args.start * 1000) + "+n*1000/" + str(args.fps) + r")\:d} ms"
    vf = (f"fps={args.fps}:round=up,trim=end_frame={count},"
          "scale=192:224:force_original_aspect_ratio=decrease,pad=192:248:(ow-iw)/2:(224-ih)/2,"
          r"drawtext=fontfile='C\:/Windows/Fonts/arial.ttf':text='" + stamp +
          f"':fontcolor=white:fontsize=16:x=6:y=226,tile={cols}x{rows}:padding=2")
    with tempfile.TemporaryDirectory(dir=out) as temp:
        img = Path(temp) / "frames.png"
        subprocess.run([str(exe), "-loglevel", "error", "-ss", str(args.start), "-t", str(span),
                        "-i", str(args.video), "-vf", vf, "-frames:v", "1", str(img)], check=True)
        if not img.exists():
            p.error("此時段沒有畫面，請確認影片長度")
        digest = hashlib.sha256(img.read_bytes()).hexdigest()
        target = out / ("motion-" + digest[:16] + ".png")
        if not target.exists():
            img.rename(target)
        print(target.resolve(), digest)


if __name__ == "__main__":
    main()
