#!/usr/bin/env python3
"""Prévient Bing (et donc Edge, DuckDuckGo, Yahoo, la recherche de ChatGPT), Yandex, Seznam, Naver…
qu'une page du site a changé, via le protocole gratuit IndexNow. Aucun compte nécessaire.
Usage : python3 tools/indexnow.py            (toutes les pages du sitemap)
        python3 tools/indexnow.py URL [URL…] (seulement ces pages)"""
import json, os, re, sys, urllib.request
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cfg = json.load(open(os.path.join(ROOT, "tools", "seo-config.json")))
base = cfg["base"].rstrip("/") + "/"
key = cfg["indexnow_key"]
urls = sys.argv[1:] or sorted(set(re.findall(r"<loc>([^<]+)</loc>", open(os.path.join(ROOT, "sitemap.xml")).read())))
urls = [u.replace("&amp;", "&") for u in urls][:10000]
host = re.match(r"https?://([^/]+)", base).group(1)
body = json.dumps({"host": host, "key": key, "keyLocation": base + key + ".txt", "urlList": urls}).encode()
req = urllib.request.Request("https://api.indexnow.org/indexnow", data=body, headers={"Content-Type": "application/json; charset=utf-8"})
try:
    r = urllib.request.urlopen(req, timeout=30)
    print(f"IndexNow : {len(urls)} adresses envoyées (réponse {r.status})")
except Exception as e:
    print("IndexNow : envoi impossible (" + str(e)[:120] + ")")
