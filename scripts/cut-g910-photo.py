# Makes the local-only keyboard photo for the Macros page (ADR 0006) from Kiar's
# 1047x515 G HUB screenshot of the G910: crops it to the board and cuts out the pure-black
# background. The result is gitignored, like the source, because it's Logitech's render.
#   python scripts/cut-g910-photo.py images/image.png ui/src/features/macros/local/g910.png
# The crop and the calibration in KeyboardMap.tsx (PHOTO) are measured on that screenshot;
# a different one needs both measured again.
import sys
from PIL import Image, ImageFilter
from collections import deque
src, out = sys.argv[1], sys.argv[2]
thr = 0  # the background is pure black; the board almost never is
im = Image.open(src).convert('RGBA').crop((104, 122, 966, 486))
W, H = im.size; px = im.load()
bg = bytearray(W * H); q = deque((x, y) for x in range(W) for y in (0, H - 1))
q.extend((x, y) for y in range(H) for x in (0, W - 1))
while q:
    x, y = q.popleft(); i = y * W + x
    if bg[i] or max(px[x, y][:3]) > thr: continue
    bg[i] = 1
    for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
        if 0 <= nx < W and 0 <= ny < H and not bg[ny * W + nx]: q.append((nx, ny))
mask = Image.new('L', (W, H))
mask.putdata([0 if b else 255 for b in bg])
mask = mask.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))  # soft edge, no black fringe
im.putalpha(mask); im.save(out)
print('bg share', sum(bg) / len(bg))
