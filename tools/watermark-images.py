#!/usr/bin/env python3
"""Filigrane AFA TOURS pour les photos du dépôt (img/).

Utilise exactement le code du site (afa-watermark.js) dans Chrome sans écran :
« AFA TOURS / Afrique Authentique Innovant », placé sur une zone calme, jamais sur un visage, une écriture ou le sujet principal.
Idempotent : les photos déjà traitées sont listées dans tools/watermarked.txt.

Usage (depuis la racine du dépôt) :
  python3 tools/watermark-images.py [dossier_des_originaux]
Si un dossier d'originaux est donné, chaque photo y est lue (même chemin relatif) au lieu de img/.
Prérequis : pip install playwright ; Google Chrome ou Chromium.
"""
import base64, functools, http.server, os, sys, threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DONE = os.path.join(ROOT, "tools", "watermarked.txt")
EXT = (".jpg", ".jpeg", ".png", ".webp")
SKIP = {"afa-tours-logo.jpg", "og-afa-tours.jpg"}
SKIP_DIRS = ("img/opt", "img/icons")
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
    src_root = sys.argv[1] if len(sys.argv) > 1 else ROOT
    done = set()
    if os.path.exists(DONE):
        done = {l.strip() for l in open(DONE, encoding="utf-8") if l.strip()}
    todo = []
    for base, _, files in os.walk(os.path.join(ROOT, "img")):
        for f in sorted(files):
            if f.lower().endswith(EXT) and f not in SKIP:
                rel = os.path.relpath(os.path.join(base, f), ROOT).replace(os.sep, "/")
                if rel.startswith(SKIP_DIRS):
                    continue
                if rel not in done:
                    todo.append(rel)
    if not todo:
        print("Rien à faire."); return
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    handler.log_message = lambda *a: None
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = "http://127.0.0.1:%d/robots.txt" % srv.server_address[1]
    new = []
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"]) if CHROME else p.chromium.launch()
        pg = b.new_page()
        pg.goto(url)
        for rel in todo:
            data = open(os.path.join(src_root, rel), "rb").read()
            ext = os.path.splitext(rel)[1].lower()
            mime = "image/png" if ext == ".png" else "image/webp" if ext == ".webp" else "image/jpeg"
            r = pg.evaluate(JS, [base64.b64encode(data).decode(), mime])
            open(os.path.join(ROOT, rel), "wb").write(base64.b64decode(r["b64"]))
            new.append(rel)
            pl = r["plan"]
            print("filigrane : %s  (visages: %s, position: %.2f, taille: %.2f)" % (rel, pl["faces"], pl["cy"], pl["scale"]))
        b.close()
    srv.shutdown()
    with open(DONE, "a", encoding="utf-8") as fh:
        fh.write("".join(r + "\n" for r in new))
    print(len(new), "photo(s) traitée(s).")


if __name__ == "__main__":
    main()
