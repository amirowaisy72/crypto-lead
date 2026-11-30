#!/usr/bin/env python3
"""
Generate the PWA and touch icons in public/img/ from the logo geometry in
public/img/logo-icon.svg (parsed, never redrawn by hand):

  icon-192.png            192x192  navy rounded square, logo centred
  icon-512.png            512x512  navy rounded square, logo centred
  icon-maskable-512.png   512x512  full-bleed navy, logo inside safe zone
  apple-touch-icon.png    180x180  full-bleed navy (iOS masks it itself)

Usage:  python3 tools/make-icons.py
"""
import os
import re
import sys

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SVG_PATH = os.path.join(ROOT, "public", "img", "logo-icon.svg")
IMG_DIR = os.path.join(ROOT, "public", "img")

NAVY = (10, 19, 45, 255)        # #0A132D, same as favicon.svg
LOGO_GREEN = (23, 197, 119)     # #17C577
SS = 4                          # supersampling factor


def parse_logo(svg_path):
    text = open(svg_path, encoding="utf-8").read()
    vb = re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', text)
    view_w, view_h = float(vb.group(1)), float(vb.group(2))
    rects = []
    for m in re.finditer(
        r'<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/>', text
    ):
        rects.append(tuple(float(v) for v in m.groups()))
    pm = re.search(r'<polygon points="([^"]+)"/>', text)
    polygon = []
    for pair in pm.group(1).strip().split():
        x, y = pair.split(",")
        polygon.append((float(x), float(y)))
    return view_w, view_h, rects, polygon


VIEW_W, VIEW_H, RECTS, POLYGON = parse_logo(SVG_PATH)


def draw_logo(canvas, cx, cy, logo_w):
    """Draw the logo centred at (cx, cy) with the given width, in canvas px."""
    scale = logo_w / VIEW_W
    logo_h = VIEW_H * scale
    ox = cx - logo_w / 2
    oy = cy - logo_h / 2
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for (x, y, w, h) in RECTS:
        d.rectangle([ox + x * scale, oy + y * scale,
                     ox + (x + w) * scale, oy + (y + h) * scale],
                    fill=LOGO_GREEN + (255,))
    d.polygon([(ox + x * scale, oy + y * scale) for (x, y) in POLYGON],
              fill=LOGO_GREEN + (255,))
    canvas.alpha_composite(layer)


def make_icon(size, out_name, rounded, logo_frac):
    px = size * SS
    img = Image.new("RGBA", (px, px), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if rounded:
        d.rounded_rectangle([0, 0, px - 1, px - 1], radius=px * 0.18, fill=NAVY)
    else:
        d.rectangle([0, 0, px, px], fill=NAVY)
    draw_logo(img, px / 2, px / 2, px * logo_frac)
    img = img.resize((size, size), Image.LANCZOS)
    path = os.path.join(IMG_DIR, out_name)
    img.save(path, "PNG")
    print("Wrote", path, img.size)


def main():
    # Standard icons: logo at 84% width, like favicon.svg.
    make_icon(192, "icon-192.png", rounded=True, logo_frac=0.84)
    make_icon(512, "icon-512.png", rounded=True, logo_frac=0.84)
    # Maskable: full-bleed background, logo kept inside the safe zone.
    make_icon(512, "icon-maskable-512.png", rounded=False, logo_frac=0.62)
    # Apple touch icon: full-bleed (iOS applies its own corner mask).
    make_icon(180, "apple-touch-icon.png", rounded=False, logo_frac=0.84)


if __name__ == "__main__":
    sys.exit(main())
