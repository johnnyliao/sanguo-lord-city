"""Receives RGBA chunks from Studio, hue-shifts pinks/lavenders to electric blue-violet, writes <name>.png.
POST /save?name=x&w=W&h=H&part=k&parts=n  body = base64 RGBA rows. GET serves the output folder."""
import base64, colorsys, http.server, os, struct, sys, urllib.parse, zlib

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
CHUNKS = {}
TARGET_H = 255 / 360


def shift(rgba):
    """Fire palette -> lightning palette: warm hues become indigo/blue-violet; bright saturated glow becomes electric blue-white."""
    out = bytearray(rgba)
    lut = {}
    for i in range(0, len(out), 4):
        key = (out[i], out[i + 1], out[i + 2])
        res = lut.get(key)
        if res is None:
            r, g, b = key[0] / 255, key[1] / 255, key[2] / 255
            h, l, s = colorsys.rgb_to_hls(r, g, b)
            v = max(r, g, b)
            hd = h * 360
            if (s > 0.05 or l < 0.35) and (hd <= 105 or hd >= 320 or l < 0.35):
                if v > 0.75 and s > 0.55 and (hd <= 30 or hd >= 345):  # glowing red-orange -> electric blue-white glow
                    r, g, b = colorsys.hls_to_rgb(215 / 360, min(0.78, l + 0.15), 1.0)
                elif l < 0.32:                      # dark red/brown mask -> deep indigo
                    r, g, b = colorsys.hls_to_rgb(250 / 360, l, max(0.35, min(1.0, s)))
                else:                               # gold/orange metal -> blue-violet metal
                    r, g, b = colorsys.hls_to_rgb(258 / 360, l * 0.95, min(1.0, s * 0.42))
            res = (int(r * 255 + 0.5), int(g * 255 + 0.5), int(b * 255 + 0.5))
            lut[key] = res
        out[i], out[i + 1], out[i + 2] = res
    return bytes(out)


def png(path, w, h, rgba):
    rows = b"".join(b"\x00" + rgba[y * w * 4:(y + 1) * w * 4] for y in range(h))
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(rows, 6)) + chunk(b"IEND", b""))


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
            png(os.path.join(OUT, name + ".png"), w, h, shift(b"".join(got[i] for i in range(parts))))
        self.send_response(200); self.end_headers(); self.wfile.write(b"ok")


http.server.ThreadingHTTPServer(("127.0.0.1", 34997), H).serve_forever()
