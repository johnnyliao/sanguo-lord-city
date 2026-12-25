import json, sys
for f in sys.argv[1:]:
    d = json.load(open(f, encoding="utf-8"))
    print("==", f, list(d))
    for k, v in d.items():
        if k.startswith(("home", "pad")):
            b = v.get("before", {})
            r = [v.get(t) for t in ("t05", "t1", "t3", "t5")]
            r = [x for x in r if x]
            print(k, "n", len(r), "err", [x["err"] for x in r], "pitch", [x["pitch"] for x in r], "ddist", [round(x["dist"] - b["dist"], 1) for x in r], {x["type"] for x in r}, "head", [x.get("cover", {}).get("head") for x in r], "chest", [x.get("cover", {}).get("chest") for x in r], "parts", [x.get("cover", {}).get("parts") for x in r], "before_err", b.get("err"))
        elif k.startswith(("turn", "walk", "die", "console", "DRIVER", "src")):
            print(k, v)
