#!/usr/bin/env python3
"""Filigrane des photos déjà dans le stockage Supabase (afa-public-media), avec le même code que le site.

Exécuté par GitHub Actions (le serveur gratuit Supabase n'a pas la puissance nécessaire) :
télécharge l'original (copie temporaire _wm-src/) de chaque photo listée dans tools/storage-photos.txt, applique afa-watermark.js
(centre, couleur adaptée, jamais sur un visage) et écrit le résultat dans wm-out/<chemin>.
"""
import base64, functools, http.server, os, threading, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = "https://lyynaepphjrszkpcytgl.supabase.co/storage/v1/object/public/afa-public-media/"
CHROME = next((p for p in ("/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser") if os.path.exists(p)), None)
JS = """async ([b64, type]) => {
  const wm = await import('/afa-watermark.js');
  const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const blob = new Blob([bin], { type });
  const plan = await wm.planFor(blob);
  const out = await wm.watermarkBlob(blob, type);
  const buf = new Uint8Array(await out.arrayBuffer());
  let s = ''; for (let i = 0; i < buf.length; i += 32768) s += String.fromCharCode(...buf.subarray(i, i + 32768));
  return { b64: btoa(s), plan };
}"""


def main():
    from playwright.sync_api import sync_playwright
    # originaux copiés temporairement dans afa-public-media/_wm-src/ (supprimés après le traitement)
    # ligne « chemin » (original copié dans _wm-src/) ou « chemin<TAB>adresse de l'original »
    items = []
    for l in open(os.path.join(ROOT, "tools", "storage-photos.txt")):
        if not l.strip(): continue
        parts = l.rstrip("\n").split("\t")
        items.append((parts[0].strip(), parts[1].strip() if len(parts) > 1 else BASE + "_wm-src/" + parts[0].strip()))
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    handler.log_message = lambda *a: None
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"]) if CHROME else p.chromium.launch()
        pg = b.new_page()
        pg.goto("http://127.0.0.1:%d/robots.txt" % srv.server_address[1])
        for rel, url in items:
            data = urllib.request.urlopen(url, timeout=120).read()
            r = pg.evaluate(JS, [base64.b64encode(data).decode(), "image/jpeg"])
            out = os.path.join(ROOT, "wm-out", rel)
            os.makedirs(os.path.dirname(out), exist_ok=True)
            open(out, "wb").write(base64.b64decode(r["b64"]))
            pl = r["plan"]
            print("filigrane : %s (visages: %s, position: %.2f, taille: %.2f, %d -> %d octets)" % (rel, pl["faces"], pl["cy"], pl["scale"], len(data), os.path.getsize(out)))
        b.close()
    srv.shutdown()


if __name__ == "__main__":
    main()
