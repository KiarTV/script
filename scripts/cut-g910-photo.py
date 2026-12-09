# Makes the local-only keyboard photos for the Macros page (ADR 0006/0009) from two G HUB
# screenshots of the G910: backlight off (1047x515), and Kiar's hand cut-out of the lit one
# with the media keys lit by hand (948x451). The cut-out's outline is used for both.
# Out: g910.png (the dark photo, cut out) and g910-light.png (lit minus dark, as alpha, so
# the page can paint the backlight in any colour). All gitignored: it's Logitech's render.
#   python scripts/cut-g910-photo.py images/image.png images/g910-lit-cutout.png ui/src/features/macros/local
# The frame and the calibration in KeyboardMap.tsx (PHOTO) are measured on these images;
# different ones need both measured again.
import sys
from PIL import Image, ImageFilter

dark_src, lit_src, out = sys.argv[1:4]
FRAME = (112, 65, 958, 481)  # the board in the dark screenshot
LIT_SHIFT = (52, 55)  # the lit cut-out is the dark screenshot moved by this much

dx, dy = LIT_SHIFT
dark = Image.open(dark_src).convert("RGBA").crop(FRAME)
lit = Image.open(lit_src).convert("RGBA").crop((FRAME[0] - dx, FRAME[1] - dy, FRAME[2] - dx, FRAME[3] - dy))
W, H = dark.size
# The hand-cut outline is all-or-nothing; half a pixel of blur takes the stair-steps off.
mask = lit.getchannel("A").filter(ImageFilter.GaussianBlur(0.5))
dark.putalpha(mask)
dark.save(f"{out}/g910.png")

lp, dp = lit.load(), dark.load()
light = Image.new("L", (W, H))
light.putdata([min(255, max(0, max(lp[x, y][:3]) - max(dp[x, y][:3])) * 3 // 2) for y in range(H) for x in range(W)])
light = Image.composite(light, Image.new("L", (W, H)), mask)
out_img = Image.new("RGBA", (W, H), (255, 255, 255, 0))
out_img.putalpha(light)
out_img.save(f"{out}/g910-light.png")
print("wrote", W, "x", H)
