#!/usr/bin/env python3
"""Filigrane AFA TOURS pour les photos du dépôt (img/).

Même style que afa-watermark.js : « AFA TOURS » discret, en bas à droite.
Idempotent : les photos déjà traitées sont listées dans tools/watermarked.txt.
Usage : python3 tools/watermark-images.py   (depuis la racine du dépôt)
"""
import os, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = os.path.join(ROOT, "tools", "manrope700.ttf")
DONE = os.path.join(ROOT, "tools", "watermarked.txt")
TEXT = "AFA TOURS"
EXT = (".jpg", ".jpeg", ".png", ".webp")
SKIP = {"afa-tours-logo.jpg"}


def mark(path):
    im = Image.open(path)
    im = ImageOps.exif_transpose(im)
    fmt = (im.format or os.path.splitext(path)[1][1:]).upper()
    mode = "RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB"
    im = im.convert("RGBA")
    w, h = im.size
    fs = max(11, round(min(w, h) * 0.03))
    pad = round(fs * 0.9)
    font = ImageFont.truetype(FONT, fs)
    spacing = round(fs * 0.12)
    # largeur du texte avec espacement des lettres
    widths = [font.getlength(c) for c in TEXT]
    tw = sum(widths) + spacing * (len(TEXT) - 1)
    ascent, _ = font.getmetrics()
    x0, y0 = w - pad - tw, h - pad - ascent

    def draw(layer, fill, dy=0):
        d = ImageDraw.Draw(layer)
        x = x0
        for c, cw in zip(TEXT, widths):
            d.text((x, y0 + dy), c, font=font, fill=fill)
            x += cw + spacing

    shadow = Image.new("RGBA", im.size, (0, 0, 0, 0))
    draw(shadow, (0, 0, 0, 115), dy=max(1, round(fs * 0.05)))
    shadow = shadow.filter(ImageFilter.GaussianBlur(max(1, fs * 0.15)))
    text = Image.new("RGBA", im.size, (0, 0, 0, 0))
    draw(text, (255, 255, 255, 153))
    out = Image.alpha_composite(Image.alpha_composite(im, shadow), text)
    if mode == "RGB" or fmt in ("JPEG", "JPG"):
        out.convert("RGB").save(path, "JPEG", quality=84, optimize=True, progressive=True)
    else:
        out.save(path, fmt if fmt in ("PNG", "WEBP") else "PNG")


def main():
    done = set()
    if os.path.exists(DONE):
        done = {l.strip() for l in open(DONE, encoding="utf-8") if l.strip()}
    new = []
    for base, _, files in os.walk(os.path.join(ROOT, "img")):
        for f in sorted(files):
            if not f.lower().endswith(EXT) or f in SKIP:
                continue
            rel = os.path.relpath(os.path.join(base, f), ROOT).replace(os.sep, "/")
            if rel in done:
                continue
            mark(os.path.join(ROOT, rel))
            new.append(rel)
            print("filigrane :", rel)
    if new:
        with open(DONE, "a", encoding="utf-8") as fh:
            fh.write("".join(r + "\n" for r in new))
    print(len(new), "photo(s) traitée(s),", len(done), "déjà faites.")


if __name__ == "__main__":
    sys.exit(main())
