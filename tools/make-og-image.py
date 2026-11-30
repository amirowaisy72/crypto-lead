#!/usr/bin/env python3
"""
Generate the Open Graph share image: public/img/og-image.png (1200x630).

The candlestick artwork is drawn by parsing the rects and polygon straight
out of public/img/logo-icon.svg, so the share image always matches the site
logo exactly. Fonts (Space Grotesk, Inter) are downloaded from Google Fonts
at runtime and cached in tools/fonts/.

Usage:  python3 tools/make-og-image.py
"""
import io
import os
import re
import sys

import requests
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SVG_PATH = os.path.join(ROOT, "public", "img", "logo-icon.svg")
OUT_PATH = os.path.join(ROOT, "public", "img", "og-image.png")
FONT_DIR = os.path.join(ROOT, "tools", "fonts")

W, H = 1200, 630
SS = 3  # supersampling factor for crisp edges

GREEN = (22, 199, 132)        # site accent  #16c784
LOGO_GREEN = (23, 197, 119)   # logo fill    #17C577
WHITE = (242, 246, 252)
SOFT = (205, 216, 236)        # --text-soft
BG_TOP = (20, 31, 54)         # --bg-2
BG_BOT = (11, 20, 36)         # --chrome-bg area


# ------------------------------------------------------------------ fonts
def fetch_font(family, weight):
    """Download one Google Fonts TTF (cached) and return its path."""
    os.makedirs(FONT_DIR, exist_ok=True)
    slug = family.replace(" ", "") + "-" + str(weight) + ".ttf"
    path = os.path.join(FONT_DIR, slug)
    if os.path.exists(path) and os.path.getsize(path) > 10000:
        return path
    css = requests.get(
        "https://fonts.googleapis.com/css2?family="
        + family.replace(" ", "+")
        + ":wght@"
        + str(weight)
        + "&display=swap",
        timeout=30,
    ).text
    m = re.search(r"url\((https://[^)]+\.ttf)\)", css)
    if not m:
        raise RuntimeError("No TTF url found for " + family + " " + str(weight))
    data = requests.get(m.group(1), timeout=30).content
    with open(path, "wb") as f:
        f.write(data)
    return path


def font(family, weight, size):
    return ImageFont.truetype(fetch_font(family, weight), size)


# ------------------------------------------------------------------- logo
def parse_logo(svg_path):
    """Return (view_w, view_h, rects, polygon) from logo-icon.svg."""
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


def draw_logo(base, box_x, box_y, box_w, box_h):
    """Draw the logo geometry into the given box of image `base` (RGBA)."""
    view_w, view_h, rects, polygon = parse_logo(SVG_PATH)
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    sx = box_w / view_w
    sy = box_h / view_h

    def X(x):
        return box_x + x * sx

    def Y(y):
        return box_y + y * sy

    for (x, y, w, h) in rects:
        d.rectangle([X(x), Y(y), X(x + w), Y(y + h)], fill=LOGO_GREEN + (255,))
    d.polygon([(X(x), Y(y)) for (x, y) in polygon], fill=LOGO_GREEN + (255,))
    base.alpha_composite(layer)


# ------------------------------------------------------------------- text
def text_w(draw, s, fnt, spacing=0):
    w = 0
    for ch in s:
        w += draw.textlength(ch, font=fnt)
    if len(s) > 1:
        w += spacing * (len(s) - 1)
    return w


def draw_spaced(draw, cx, y, s, fnt, fill, spacing=0):
    """Draw letter-spaced text centred at cx, top at y. Returns its width."""
    total = text_w(draw, s, fnt, spacing)
    x = cx - total / 2
    for ch in s:
        draw.text((x, y), ch, font=fnt, fill=fill)
        x += draw.textlength(ch, font=fnt) + spacing
    return total


# ------------------------------------------------------------------- main
def main():
    img = Image.new("RGBA", (W * SS, H * SS), BG_BOT + (255,))
    d = ImageDraw.Draw(img)

    # vertical gradient background
    for i in range(H * SS):
        t = i / (H * SS)
        c = tuple(int(BG_TOP[j] + (BG_BOT[j] - BG_TOP[j]) * t) for j in range(3))
        d.line([(0, i), (W * SS, i)], fill=c + (255,))

    # soft radial glows, echoing the site body background
    glow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([W * SS * 0.55, -H * SS * 0.55, W * SS * 1.25, H * SS * 0.45],
               fill=(22, 199, 132, 46))
    gd.ellipse([-W * SS * 0.35, H * SS * 0.45, W * SS * 0.35, H * SS * 1.25],
               fill=(38, 92, 255, 40))
    glow = glow.filter(ImageFilter.GaussianBlur(120 * SS // 2))
    img.alpha_composite(glow)
    d = ImageDraw.Draw(img)

    cx = W * SS // 2

    # eyebrow
    eyebrow_f = font("Space Grotesk", 500, 27 * SS)
    draw_spaced(d, cx, 104 * SS, "NSE · BSE · INDIA", eyebrow_f, GREEN + (255,),
                spacing=10 * SS)

    # lockup: logo icon + wordmark, centred as one group
    icon_h = 190 * SS
    icon_w = icon_h * 832 / 684
    word_f = font("Space Grotesk", 700, 118 * SS)
    w_stock = d.textlength("Stock", font=word_f)
    w_edge = d.textlength("Edge", font=word_f)
    gap = 30 * SS
    group_w = icon_w + gap + w_stock + w_edge
    gx = cx - group_w / 2
    icon_y = 176 * SS
    draw_logo(img, gx, icon_y, icon_w, icon_h)
    d = ImageDraw.Draw(img)
    word_y = icon_y + icon_h / 2 - 118 * SS * 0.78 / 2 - 8 * SS
    d.text((gx + icon_w + gap, word_y), "Stock", font=word_f, fill=WHITE + (255,))
    d.text((gx + icon_w + gap + w_stock, word_y), "Edge", font=word_f,
           fill=GREEN + (255,))

    # slim green rule under the lockup
    rule_w = 64 * SS
    d.rounded_rectangle([cx - rule_w / 2, 420 * SS, cx + rule_w / 2, 424 * SS],
                        radius=2 * SS, fill=GREEN + (255,))

    # tagline
    tag_f = font("Inter", 400, 35 * SS)
    tagline = "Grow your money in the stock market, with a guide beside you."
    tw = d.textlength(tagline, font=tag_f)
    if tw > 1060 * SS:  # wrap into two balanced lines
        lines = ["Grow your money in the stock market,",
                 "with a guide beside you."]
        y = 448 * SS
        for line in lines:
            lw = d.textlength(line, font=tag_f)
            d.text((cx - lw / 2, y), line, font=tag_f, fill=SOFT + (255,))
            y += 52 * SS
    else:
        d.text((cx - tw / 2, 464 * SS), tagline, font=tag_f, fill=SOFT + (255,))

    img = img.convert("RGB").resize((W, H), Image.LANCZOS)
    img.save(OUT_PATH, "PNG")
    print("Wrote", OUT_PATH, img.size)


if __name__ == "__main__":
    sys.exit(main())
