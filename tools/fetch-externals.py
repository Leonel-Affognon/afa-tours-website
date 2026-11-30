#!/usr/bin/env python3
"""Télécharge les photos du site rangées sur d'autres sites, pour que Coach Léonel les identifie (branche temporaire)."""
import os, urllib.request
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.makedirs(os.path.join(ROOT, "ext"), exist_ok=True)
for i, line in enumerate(l for l in open(os.path.join(ROOT, "tools", "external-photos.txt")) if l.strip()):
    url = line.strip()
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "image/jpeg,image/*"})
    data = urllib.request.urlopen(req, timeout=60).read()
    open(os.path.join(ROOT, "ext", "%02d.img" % (i + 1)), "wb").write(data)
    print(i + 1, len(data), url)
