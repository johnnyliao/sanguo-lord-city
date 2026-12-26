"""派工前檢查：python -B -X utf8 tools/preflight.py [--no-build]。全過才派 studio-worker；結果 60 分鐘內有效，token-guard hook 會讀。"""
import collections
import ctypes
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MARK = Path(tempfile.gettempdir()) / "lord-city-preflight.json"
STOP_GB, WARN_GB = 3, 5  # 3 是 qa-siege-watchdog.ps1 的停止線，5 是多人守城的開始門檻
sys.path.insert(0, str(Path(__file__).parent))
rows, env = [], {}
ORDER = ["Rojo", "記憶體", "Pillow", "Studio", "build"]


def add(state, name, text):
    rows.append((state, name, text))


def check_rojo():
    for host in ("127.0.0.1", "::1"):
        try:
            socket.create_connection((host, 34873), 2).close()
            return add("OK", "Rojo", "34873 有在聽")
        except OSError:
            pass
    add("NG", "Rojo", "34873 沒在聽，請雙擊 dev-roblox.cmd")


def check_memory():
    class Status(ctypes.Structure):
        _fields_ = [("size", ctypes.c_ulong), ("load", ctypes.c_ulong)] + [
            (n, ctypes.c_ulonglong) for n in ("total", "avail", "page", "page_avail", "virt", "virt_avail", "ext")]
    s = Status()
    s.size = ctypes.sizeof(s)
    if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(s)):
        return add("NG", "記憶體", "讀不到")
    gb = s.page_avail / 2**30  # 與 watchdog 的 FreeVirtualMemory 同義
    state = "NG" if gb < STOP_GB else "注意" if gb < WARN_GB else "OK"
    add(state, "記憶體", f"可用 {gb:.1f} GB（低於 {STOP_GB} 不派工，低於 {WARN_GB} 不做多人測試）")


def check_pillow():
    known = [os.environ.get("QA_PYTHON"), sys.executable, str(Path.home() / "OpenAver/python/python.exe")]
    for exe in filter(None, known):
        try:
            if subprocess.run([exe, "-c", "import PIL"], capture_output=True, timeout=20).returncode == 0:
                env["PY"] = exe.replace("\\", "/")
                return add("OK", "Pillow", env["PY"])
        except (OSError, subprocess.TimeoutExpired):
            pass
    add("NG", "Pillow", "找不到有 Pillow 的 Python，可用環境變數 QA_PYTHON 指定")


def check_studio():
    from qa_studio import Studio
    studio, found = Studio(), []
    try:
        studio.connect()
        for _ in range(8):  # Studio 會在連線後幾秒才出現
            listed = studio.call(collections.Counter(), "list_roblox_studios")["studios"]
            found = [s for s in listed if s.get("file") == "lord-city.rbxl" or s.get("placeId") == 93066359830413]
            if found:
                break
            time.sleep(1)
        if len(found) != 1:
            return add("NG", "Studio", f"要剛好一個 lord-city，現在有 {len(found)} 個")
        env["QA_STUDIO_ID"] = found[0]["id"]
        mode = found[0].get("mode")
        add("OK" if mode == "Edit" else "注意", "Studio", f"{found[0]['id']}（{mode}）")
    except Exception as exc:
        add("NG", "Studio", f"連不上：{type(exc).__name__} {exc}"[:160])
    finally:
        try:
            studio.close()
        except Exception:
            pass


def check_build():
    try:
        done = subprocess.run(["npm.cmd", "run", "build"], cwd=ROOT, capture_output=True, timeout=300)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return add("NG", "build", type(exc).__name__)
    lines = (done.stdout + done.stderr).decode("utf8", "replace").strip().splitlines()
    if done.returncode == 0:
        return add("OK", "build", lines[-1][:120] if lines else "")
    add("NG", "build", "\n    ".join(x[:200] for x in lines[-12:]))


def main():
    MARK.unlink(missing_ok=True)
    check_memory()  # 先單獨量，免得算進 build 自己用掉的記憶體
    jobs = [check_rojo, check_pillow, check_studio]
    if "--no-build" in sys.argv:
        add("注意", "build", "略過，未驗證")
    else:
        jobs.append(check_build)
    with ThreadPoolExecutor() as pool:  # 其餘互不相依，同時跑
        for job in [pool.submit(j) for j in jobs]:
            job.result()
    rows.sort(key=lambda row: ORDER.index(row[1]))
    ok = all(r[0] != "NG" for r in rows)
    for state, name, text in rows:
        print(f"[{state}] {name}：{text}")
    print("派工附上：" + " ".join(f"{k}={v}" for k, v in env.items()))
    print("結果：" + ("可以派工" if ok else "先修 NG，不要派工"))
    MARK.write_text(json.dumps({"ok": ok, "time": time.time(), "ng": [r[1] for r in rows if r[0] == "NG"]}), encoding="utf8")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
