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

WIDTHS = [480, 800, 1200, 1600, 2000, 2400]
# Jusqu'à 1200 px (téléphones, y compris l'image d'accueil) : WebP 82, sans différence visible
# et léger pour la 3G/4G. Grands écrans d'ordinateur (1600 px et plus) : WebP 86, plus net.
def QUALITY_FOR(w):
    return 82 if w <= 1200 else 86
SETTINGS = "w2400-q82-86"  # change cette valeur pour refaire toutes les versions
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
    if old and old.get("s") == sha and old.get("q") == SETTINGS and all(os.path.exists(os.path.join(OUT, f"{base}-{w}.webp")) for w in old["v"]):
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
            img.save(dst, "WEBP", quality=QUALITY_FOR(w), method=6)
        made.append(w)
    manifest[rel] = {"w": w0, "h": h0, "v": made, "s": sha, "q": SETTINGS}

with open(os.path.join(OUT, "manifest.json"), "w") as f:
    json.dump(manifest, f, separators=(",", ":"))

# ---------------------------------------------------------------------------
# Photos envoyées depuis l'admin (stockage Supabase « afa-public-media ») :
# même traitement, versions rangées dans img/opt/r/. Seules les photos du site
# lui-même sont traitées (jamais celles d'autres sites).
import io, urllib.request, urllib.parse
REMOTE_DIR = os.path.join(OUT, "r")
os.makedirs(REMOTE_DIR, exist_ok=True)
remote = {}
try:
    OLD_R = json.load(open(os.path.join(REMOTE_DIR, "manifest.json")))
except Exception:
    OLD_R = {}
def storage_urls():
    cfg = json.load(open(os.path.join(ROOT, "tools", "seo-config.json")))
    base = cfg["supabase_url"] + "/rest/v1/"
    h = {"apikey": cfg["supabase_key"], "Authorization": "Bearer " + cfg["supabase_key"]}
    found = set()
    # Toutes les colonnes de tout ce que le public voit : aucune photo de l'admin n'est oubliée.
    for q in ["site_items?select=*&status=eq.published",
              "public_media?select=*",
              "tours?select=*&status=eq.published",
              "destinations?select=*",
              "afa_site_settings?select=*",
              "reviews?select=*"]:
        try:
            data = json.load(urllib.request.urlopen(urllib.request.Request(base + q, headers=h), timeout=30))
        except Exception as e:
            if q.split("?")[0] in ("afa_site_settings", "reviews"):
                print("  (table facultative illisible : " + q.split("?")[0] + ")")
                continue
            raise RuntimeError("lecture impossible : " + q.split("?")[0])
        txt = json.dumps(data)
        for u in __import__("re").findall(r'https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/afa-public-media/[^"\s?]+', txt):
            if __import__("re").search(r"\.(jpe?g|png|webp)$", u, __import__("re").I):
                found.add(u)
    return sorted(found)
# Photos de Coach Léonel encore hébergées sur un autre site (confirmé par lui) : même photo,
# simplement servie depuis le site AFA Tours en version légère (l'original n'est pas modifié).
OWN_EXTERNAL = [
    "https://www.efratnakash.com/galleries_l_pics/africa/ghana-togo-benin-vodou/45-20260107_144041.jpg",
]
def page_urls():
    found = set()
    for fn in ["index.html"]:
        try:
            t = open(os.path.join(ROOT, fn), encoding="utf-8").read()
        except Exception:
            continue
        for u in __import__("re").findall(r'https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/afa-public-media/[^"\'\s?)]+', t):
            if __import__("re").search(r"\.(jpe?g|png|webp)$", u, __import__("re").I):
                found.add(u)
    return found
try:
    urls = sorted(set(storage_urls()) | page_urls() | set(OWN_EXTERNAL))
except Exception as e:
    urls = []
    print("Stockage injoignable (" + str(e)[:60] + ") : versions précédentes conservées")
    remote = OLD_R
for u in urls:
    rid = hashlib.sha1(u.encode()).hexdigest()[:14]
    try:
        raw = urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "AFA-Tours-optimizer"}), timeout=60).read()
    except Exception as e:
        if u in OLD_R:
            remote[u] = OLD_R[u]
        print("  photo injoignable, gardée telle quelle :", u.rsplit("/", 1)[-1])
        continue
    sha = hashlib.sha1(raw).hexdigest()[:12]
    old = OLD_R.get(u)
    if old and old.get("s") == sha and old.get("q") == SETTINGS and all(os.path.exists(os.path.join(REMOTE_DIR, f"{rid}-{w}.webp")) for w in old["v"]):
        remote[u] = old
        continue
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
    w0, h0 = im.size
    made, full = [], False
    for w in WIDTHS:
        if made and full:
            break
        tw = min(w, w0); full = tw == w0
        img = im if tw == w0 else im.resize((tw, round(h0 * tw / w0)), Image.LANCZOS)
        img.save(os.path.join(REMOTE_DIR, f"{rid}-{w}.webp"), "WEBP", quality=QUALITY_FOR(w), method=6)
        made.append(w)
    remote[u] = {"id": rid, "w": w0, "h": h0, "v": made, "s": sha, "q": SETTINGS}
# versions des photos retirées du site : supprimées
keep = {f"{m['id']}-{w}.webp" for m in remote.values() for w in m["v"]}
for fn in os.listdir(REMOTE_DIR):
    if fn.endswith(".webp") and fn not in keep:
        os.remove(os.path.join(REMOTE_DIR, fn))
with open(os.path.join(REMOTE_DIR, "manifest.json"), "w") as f:
    json.dump(remote, f, separators=(",", ":"), sort_keys=True)
print(f"{len(remote)} photos de l'admin traitées")

tpl = open(os.path.join(ROOT, "tools", "afa-img.template.js")).read()
with open(os.path.join(ROOT, "afa-img.js"), "w") as f:
    f.write(tpl.replace("__MANIFEST__", json.dumps(manifest, separators=(",", ":")))
             .replace("__REMOTE__", json.dumps({u: [m["id"], m["w"], m["h"], m["v"]] for u, m in sorted(remote.items())}, separators=(",", ":"))))

tot_src = sum(os.path.getsize(os.path.join(ROOT, k)) for k in manifest)
tot_mid = sum(os.path.getsize(os.path.join(OUT, f"{os.path.splitext(os.path.basename(k))[0]}-800.webp"))
              for k, m in manifest.items() if 800 in m["v"])
print(f"{len(manifest)} photos · JPG d'origine {tot_src/1e6:.1f} Mo · version téléphone (800) {tot_mid/1e6:.1f} Mo")
