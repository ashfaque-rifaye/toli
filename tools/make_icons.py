"""Renders the Toli PWA icons (dev tool; Pillow is not a runtime dependency)."""

import math
import os

from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(__file__), "..", "web", "public", "icons")
BG, LIME, INK = (10, 11, 13), (215, 255, 58), (244, 245, 247)


def draw(size: int, maskable: bool) -> Image.Image:
    s = 4  # supersample
    W = size * s
    img = Image.new("RGB", (W, W), BG) if maskable else Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if not maskable:
        d.rounded_rectangle([0, 0, W - 1, W - 1], radius=int(W * 0.22), fill=BG)
    scale = 0.78 if maskable else 1.0  # keep the mark inside the maskable safe zone
    c, R, r = W / 2, W * 0.274 * scale, W * 0.059 * scale
    for i in range(6):
        a = -math.pi / 2 + i * math.pi / 3
        x, y = c + R * math.cos(a), c + R * math.sin(a)
        if i == 5:
            d.ellipse([x - r, y - r, x + r, y + r], outline=LIME, width=int(W * 0.02 * scale))
        else:
            d.ellipse([x - r, y - r, x + r, y + r], fill=LIME)
    arm, w = W * 0.098 * scale, int(W * 0.059 * scale)
    d.line([c - arm, c, c + arm, c], fill=INK, width=w)
    d.line([c, c - arm, c, c + arm], fill=INK, width=w)
    return img.resize((size, size), Image.LANCZOS)


for size, mask, name in [(192, False, "icon-192.png"), (512, False, "icon-512.png"), (512, True, "icon-512-maskable.png")]:
    draw(size, mask).save(os.path.join(OUT, name))
    print("wrote", name)
