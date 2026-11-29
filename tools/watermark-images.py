#!/usr/bin/env python3
"""Filigrane AFA TOURS pour les photos du dépôt (img/).

Même style que afa-watermark.js : « AFA TOURS » discret au centre, couleur adaptée à la photo.
Idempotent : les photos déjà traitées sont listées dans tools/watermarked.txt.
Usage : python3 tools/watermark-images.py   (depuis la racine du dépôt)
"""
import os, sys
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = os.path.join(ROOT, "tools", "manrope700.ttf")
DONE = os.path.join(ROOT, "tools", "watermarked.txt")
TEXT = "AFA TOURS"
EXT = (".jpg", ".jpeg", ".png", ".webp")
SKIP = {"afa-tours-logo.jpg"}


def style_for(im):
    """Couleur adaptée à la zone centrale : texte foncé sur photo claire, clair sur photo sombre."""
    w, h = im.size
    zone = im.convert("L").crop((int(w * 0.2), int(h * 0.38), int(w * 0.8), int(h * 0.62)))
    lum = sum(zone.resize((32, 16)).getdata()) / 512
    return ((20, 20, 20), 0.20) if lum > 150 else ((255, 255, 255), 0.30)


def mark(path):
    im = Image.open(path)
    im = ImageOps.exif_transpose(im)
    fmt = (im.format or os.path.splitext(path)[1][1:]).upper()
    mode = "RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB"
    im = im.convert("RGBA")
    w, h = im.size
    fs = max(14, round(min(w * 0.085, h * 0.12)))
    font = ImageFont.truetype(FONT, fs)
    spacing = round(fs * 0.18)
    widths = [font.getlength(c) for c in TEXT]
    tw = sum(widths) + spacing * (len(TEXT) - 1)
    ascent, descent = font.getmetrics()
    x0, y0 = (w - tw) / 2, (h - ascent) / 2 - descent * 0.2
    color, alpha = style_for(im)
    layer = Image.new("RGBA", im.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    x = x0
    for c, cw in zip(TEXT, widths):
        d.text((x, y0), c, font=font, fill=color + (round(255 * alpha),))
        x += cw + spacing
    out = Image.alpha_composite(im, layer)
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
