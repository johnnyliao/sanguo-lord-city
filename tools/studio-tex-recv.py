"""Receives RGBA pixels POSTed from Studio and writes PNGs. POST /save?name=x&w=W&h=H body = base64 RGBA. GET serves files."""
import base64, http.server, os, struct, sys, urllib.parse, zlib

OUT = sys.argv[1]
CHUNKS = {}
os.makedirs(OUT, exist_ok=True)


def png(path, w, h, rgba):
    rows = b"".join(b"\x00" + rgba[y * w * 4:(y + 1) * w * 4] for y in range(h))
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))


class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=OUT, **k)

    def do_POST(self):
        q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        body = self.rfile.read(int(self.headers["Content-Length"]))
        w, h = int(q["w"][0]), int(q["h"][0])
        name, part, parts = q["name"][0], int(q.get("part", ["0"])[0]), int(q.get("parts", ["1"])[0])
        CHUNKS.setdefault(name, {})[part] = base64.b64decode(body)
        if len(CHUNKS[name]) == parts:
            got = CHUNKS.pop(name)
            png(os.path.join(OUT, name + ".png"), w, h, b"".join(got[i] for i in range(parts)))
        self.send_response(200); self.end_headers(); self.wfile.write(b"ok")


http.server.ThreadingHTTPServer(("127.0.0.1", 34997), H).serve_forever()
