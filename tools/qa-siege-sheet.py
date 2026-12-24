"""Crop the Studio shots to the viewport (magenta marker) and stitch scratch-shots/siege-overview.png."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageChops, ImageStat

D = Path(__file__).resolve().parent.parent / "scratch-shots"
r, g, b = Image.open(D / "siege-mark.png").convert("RGB").split()
mask = ImageChops.multiply(ImageChops.multiply(r.point(lambda v: 255 if v > 230 else 0), g.point(lambda v: 255 if v < 40 else 0)), b.point(lambda v: 255 if v > 230 else 0))
box = mask.getbbox()
names = [n for n in "prompt fight swing down clear carry phone".split() if (D / f"siege-{n}.png").exists()]
tiles = []
for n in names:
    im = Image.open(D / f"siege-{n}.png").convert("RGB")
    if n != "phone":
        im = im.crop(box)
    tiles.append(im)
    print(n, im.size, "std", round(sum(ImageStat.Stat(im).stddev) / 3, 1))
for i in range(len(tiles)):
    for j in range(i + 1, len(tiles)):
        if tiles[i].size == tiles[j].size and ImageStat.Stat(ImageChops.difference(tiles[i], tiles[j])).mean[0] < 1:
            print("IDENTICAL", names[i], names[j])
W = max(760, min(960, box[2] - box[0]))
H = max(round(t.height * W / t.width) for n, t in zip(names, tiles) if n != "phone")
sheet = Image.new("RGB", (W * 2, (H + 34) * ((len(tiles) + 1) // 2)), (24, 24, 24))
draw = ImageDraw.Draw(sheet)
font = ImageFont.truetype("arial.ttf", 24)
for i, (n, t) in enumerate(zip(names, tiles)):
    x, y = (i % 2) * W, (i // 2) * (H + 34)
    k = min(W / t.width, H / t.height)
    t = t.resize((round(t.width * k), round(t.height * k)), Image.LANCZOS)
    sheet.paste(t, (x + (W - t.width) // 2, y + 34))
    draw.text((x + 10, y + 4), "siege-" + n, fill=(255, 230, 120), font=font)
sheet.save(D / "siege-overview.png")
print("box", box, "sheet", sheet.size)
