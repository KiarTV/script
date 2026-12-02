# Makes the local-only keyboard photos for the Macros page (ADR 0006) from Kiar's G HUB
# screenshots of the G910: one with the backlight off (1047x515) and one with it on
# (951x451, the same render shifted). Both are cropped to the same frame; the dark one gets
# its pure-black background cut out; the lit one becomes a light mask (lit minus dark).
# Results are gitignored, like the sources, because they're Logitech's render.
#   python scripts/cut-g910-photo.py images/image.png images/g910-lit.png ui/src/features/macros/local
# The crop and the calibration in KeyboardMap.tsx (PHOTO) are measured on these screenshots;
# different ones need both measured again.
import sys
from collections import deque
from PIL import Image, ImageFilter

dark_src, lit_src, out = sys.argv[1], sys.argv[2], sys.argv[3]
FRAME = (104, 122, 966, 486)  # board incl. palm rest in the dark screenshot
LIT_SHIFT = (49, 55)  # the lit screenshot is the dark one moved by this much

im = Image.open(dark_src).convert("RGBA").crop(FRAME)
W, H = im.size
px = im.load()
# Flood the background from the edges: it's pure black, the board almost never is.
bg = bytearray(W * H)
q = deque((x, y) for x in range(W) for y in (0, H - 1))
q.extend((x, y) for y in range(H) for x in (0, W - 1))
while q:
    x, y = q.popleft()
    i = y * W + x
    if bg[i] or max(px[x, y][:3]) > 0:
        continue
    bg[i] = 1
    for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
        if 0 <= nx < W and 0 <= ny < H and not bg[ny * W + nx]:
            q.append((nx, ny))
mask = Image.new("L", (W, H))
mask.putdata([0 if b else 255 for b in bg])
mask = mask.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))  # soft edge
im.putalpha(mask)
im.save(f"{out}/g910.png")

dx, dy = LIT_SHIFT
lit = Image.open(lit_src).convert("RGB").crop((FRAME[0] - dx, FRAME[1] - dy, FRAME[2] - dx, FRAME[3] - dy))
# The light alone: how much brighter each pixel is with the backlight on. Stored as the alpha
# of a white image, so the page can paint it in any colour (CSS mask) over the dark photo.
lp, dp = lit.load(), im.load()
light = Image.new("L", (W, H))
light.putdata([min(255, max(0, max(lp[x, y]) - max(dp[x, y][:3])) * 3 // 2) for y in range(H) for x in range(W)])
out_img = Image.new("RGBA", (W, H), (255, 255, 255, 0))
out_img.putalpha(light)
out_img.save(f"{out}/g910-light.png")
print("wrote", W, "x", H)
