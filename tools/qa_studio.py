"""沿用 qa-mcp 的 stdio 協定，一個程序共用一條連線。"""
import json
import os
import subprocess
import time
from queue import Queue, Empty
from threading import Thread
from pathlib import Path


class Studio:
    def __init__(self, timeout=15):
        self.timeout = timeout
        self.process = None
        self.selected = None
        self.seq = 0

    def rpc(self, method, params, notify=False):
        data = dict(jsonrpc="2.0", method=method, params=params)
        self.seq += 1
        if not notify:
            data["id"] = self.seq
        process = self.process
        replies = Queue()

        def exchange():
            try:
                print(json.dumps(data), file=process.stdin, flush=True)
                if notify:
                    replies.put(None)
                    return
                for line in process.stdout:
                    response = json.loads(line)
                    if response.get("id") == data["id"]:
                        if "error" in response:
                            raise RuntimeError("MCP request failed")
                        replies.put(response["result"])
                        return
                raise EOFError("Studio disconnected")
            except Exception as exc:
                replies.put(exc)

        Thread(target=exchange, daemon=True).start()
        try:
            result = replies.get(timeout=self.timeout)
        except Empty:
            self.process = self.selected = None
            # 避免主執行緒關閉仍在讀寫的管線而卡住。
            Thread(target=self._shutdown, args=(process,), daemon=True).start()
            raise TimeoutError(f"{method} {params.get('name', '')} timed out after {self.timeout}s") from None
        if isinstance(result, Exception):
            raise result
        return result

    def connect(self):
        batch = Path(os.environ["LOCALAPPDATA"]) / "Roblox" / "mcp.bat"
        # Some Studio installs ship StudioMCP.exe without the mcp.bat launcher.
        exe = os.environ.get("ROBLOX_STUDIO_MCP")
        command = [exe] if exe else ["cmd.exe", "/c", str(batch)]
        self.process = subprocess.Popen(command, stdin=subprocess.PIPE,
                                        stdout=subprocess.PIPE, encoding="utf8")
        self.rpc("initialize", dict(protocolVersion="2025-03-26", capabilities={},
                                    clientInfo=dict(name="qa", version="2")))
        self.rpc("notifications/initialized", {}, True)

    def call(self, counts, name, **args):
        counts[name] += 1
        result = self.rpc("tools/call", dict(name=name, arguments=args))
        if result.get("isError"):
            raise RuntimeError("Studio tool failed")
        return json.loads(result["content"][0]["text"])

    def measure(self, code, counts):
        for attempt in range(2):
            try:
                if not self.process:
                    self.connect()
                if not self.selected:
                    studios = self.call(counts, "list_roblox_studios")["studios"]
                    ids = [s["id"] for s in studios if (s.get("file") == "lord-city.rbxl" or s.get("placeId") == 93066359830413)]
                    if len(ids) != 1:
                        raise ValueError("Expected one lord-city.rbxl Studio")
                    self.selected = ids[0]
                return self.call(counts, "execute_luau", studio_id=self.selected,
                                 datamodel_type="Client", code=code)
            except TimeoutError:
                raise
            except (RuntimeError, EOFError, OSError, json.JSONDecodeError) as exc:
                self.selected = None
                if isinstance(exc, (EOFError, OSError)):
                    self.close()
                if attempt:
                    raise

    def find_play(self, counts):
        """Studio shows up a few seconds after the connection opens."""
        for _ in range(10):
            found = [s for s in self.call(counts, "list_roblox_studios")["studios"]
                     if (s.get("file") == "lord-city.rbxl" or s.get("placeId") == 93066359830413) and s["mode"] == "Play"]
            if found:
                return found[0]
            time.sleep(1)
        raise RuntimeError("lord-city.rbxl is not in Play")

    @staticmethod
    def _shutdown(process):
        try:
            process.stdin.close()
        except OSError:
            pass
        try:
            process.wait(timeout=1)
        except subprocess.TimeoutExpired:
            process.kill()
        process.stdout.close()

    def close(self):
        if self.process:
            process = self.process
            self.process = self.selected = None
            self._shutdown(process)
