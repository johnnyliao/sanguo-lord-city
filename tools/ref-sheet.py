"""Contact sheets of the distinct frames of a reference clip. Usage: ref-sheet.py <dir with frames/NNN.jpg> [threshold]"""
import sys, glob, os
from PIL import Image, ImageChops, ImageStat, ImageDraw
R = sys.argv[1]; T = float(sys.argv[2]) if len(sys.argv) > 2 else 1.0
keep, last = [], None
for p in sorted(glob.glob(R + '/frames/*.jpg')):
    im = Image.open(p).convert('RGB')
    d = 99 if last is None else sum(ImageStat.Stat(ImageChops.difference(im, last)).mean) / 3
    if d > T: keep.append((int(os.path.basename(p)[:3]), im, d)); last = im
print(len(keep), ' '.join(f'{n}:{d:.1f}' for n, _, d in keep))
w, h = keep[0][1].size
for s in range(0, len(keep), 20):
    sh = Image.new('RGB', (5 * (w + 4), 4 * (h + 4)))
    for i, (n, im, _) in enumerate(keep[s:s + 20]):
        im = im.copy(); ImageDraw.Draw(im).text((4, 4), f'{n}  {(n-1)/30:.2f}s', fill='red', font_size=24)
        sh.paste(im, (i % 5 * (w + 4), i // 5 * (h + 4)))
    sh.save(f'{R}/ref-{s//20+1}.jpg', quality=88)
