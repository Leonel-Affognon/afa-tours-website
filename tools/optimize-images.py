#!/usr/bin/env python3
"""Versions légères des photos du site (WebP), adaptées à chaque écran.

Pour chaque photo JPG de img/ (filigrane compris), crée dans img/opt/ :
  <nom>-480.webp   téléphones
  <nom>-800.webp   grands téléphones / tablettes
  <nom>-1200.webp  tablettes / ordinateurs
  <nom>-1600.webp  grands écrans (si la photo est assez grande)
Les JPG d'origine ne sont jamais modifiés : ils restent la référence
(et le repli pour les vieux navigateurs).

Usage : python3 tools/optimize-images.py   (depuis la racine du site)
Le navigateur choisit lui-même la bonne taille (afa-img.js).
"""
import glob, hashlib, json, os
from PIL import Image, ImageOps

WIDTHS = [480, 800, 1200, 1600]
QUALITY = 82  # WebP 82 : aucune différence visible à l'œil nu
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "img", "opt")
os.makedirs(OUT, exist_ok=True)

try:
    OLD = json.load(open(os.path.join(OUT, "manifest.json")))
except Exception:
    OLD = {}
manifest = {}
for src in sorted(glob.glob(os.path.join(ROOT, "img", "**", "*.jp*g"), recursive=True)):
    if os.sep + "opt" + os.sep in src:
        continue
    rel = os.path.relpath(src, ROOT).replace(os.sep, "/")
    base = os.path.splitext(os.path.basename(src))[0]
    sha = hashlib.sha1(open(src, "rb").read()).hexdigest()[:12]
    old = OLD.get(rel)
    if old and old.get("s") == sha and all(os.path.exists(os.path.join(OUT, f"{base}-{w}.webp")) for w in old["v"]):
        manifest[rel] = old  # photo inchangée : on garde ses versions
        continue
    im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
    w0, h0 = im.size
    made = []
    made_full = False
    for w in WIDTHS:
        if made and made_full:
            break
        tw = min(w, w0)
        made_full = tw == w0
        dst = os.path.join(OUT, f"{base}-{w}.webp")
        if True:
            img = im if tw == w0 else im.resize((tw, round(h0 * tw / w0)), Image.LANCZOS)
            img.save(dst, "WEBP", quality=QUALITY, method=6)
        made.append(w)
    manifest[rel] = {"w": w0, "h": h0, "v": made, "s": sha}

with open(os.path.join(OUT, "manifest.json"), "w") as f:
    json.dump(manifest, f, separators=(",", ":"))

tpl = open(os.path.join(ROOT, "tools", "afa-img.template.js")).read()
with open(os.path.join(ROOT, "afa-img.js"), "w") as f:
    f.write(tpl.replace("__MANIFEST__", json.dumps(manifest, separators=(",", ":"))))

tot_src = sum(os.path.getsize(os.path.join(ROOT, k)) for k in manifest)
tot_mid = sum(os.path.getsize(os.path.join(OUT, f"{os.path.splitext(os.path.basename(k))[0]}-800.webp"))
              for k, m in manifest.items() if 800 in m["v"])
print(f"{len(manifest)} photos · JPG d'origine {tot_src/1e6:.1f} Mo · version téléphone (800) {tot_mid/1e6:.1f} Mo")
