"""AFA TOURS : contrôle « aucun français sur le site en anglais ».

Ouvre les pages du site en anglais (navigateur sans connexion internet, donc SANS le filet de
traduction automatique) et liste toute phrase qui ressemble encore à du français.
Une phrase listée doit recevoir sa traduction dans le dictionnaire de la page :
  - index.html : window.__EN (et tools/en.json)
  - réservation (reserver-circuit, composer-sejour, demande-sejour) : afa-i18n.js
Les noms propres (lieux, personnes) ne sont pas signalés. Exceptions voulues : tools/en-allow.txt.

Lancer :  python3 tools/check-english.py      (code de sortie 1 s'il reste du français)
"""
import json, os, re, subprocess, sys, time

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8799
PAGES = ["index.html?lang=en", "reserver-circuit.html", "composer-sejour.html", "demande-sejour.html",
         "confidentialite.html", "droits-photos.html", "en/tours/index.html", "en/events/vodun-days.html", "en/blog/galettes-du-benin.html"]
PAGES += ["en/tours/" + f for f in sorted(os.listdir(os.path.join(ROOT, "en", "tours"))) if f != "index.html"]

ALLOW = set()
ap = os.path.join(ROOT, "tools", "en-allow.txt")
if os.path.exists(ap):
    ALLOW = {l.strip() for l in open(ap, encoding="utf-8") if l.strip() and not l.startswith("#")}

GRAB = """()=>{const out=new Set();const vis=e=>{for(let x=e;x&&x.nodeType===1;x=x.parentElement){const s=getComputedStyle(x);if(s.display==='none'||s.visibility==='hidden')return false;if(x.classList&&x.classList.contains('fr')&&document.documentElement.classList.contains('en'))return false}return true};
const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode()){const p=n.parentElement;if(!p||/^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA)$/.test(p.tagName))continue;if(!vis(p))continue;const t=n.nodeValue.trim();if(t.length>1)out.add(t)}
document.querySelectorAll('[placeholder],[aria-label],[title],[alt]').forEach(e=>['placeholder','aria-label','title','alt'].forEach(a=>{const v=e.getAttribute(a);if(v&&v.trim().length>1)out.add(v.trim())}));
out.add(document.title);return [...out].filter(s=>window.AFA_AT?AFA_AT.looksFrench(s):false)}"""

INDEX_ACTIONS = ["openBook('circuit')", "openBook('vodun')", "openBook('plan')", "window.__plan&&window.__plan.open()",
                 "window.__myBk&&window.__myBk.open()"] + [f"window.__popTest&&window.__popTest.show('{x}')" for x in ["vodun", "sejour", "transport", "avis", "partners"]]


def main():
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "-d", ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    found = {}
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            ctx = b.new_context(locale="en-US", viewport={"width": 1280, "height": 900})
            ctx.add_init_script("try{localStorage.setItem('afa_lang','en')}catch(e){}")
            ctx.route(re.compile(r"^https?://(?!localhost)"), lambda r: r.abort())
            for page in PAGES:
                pg = ctx.new_page()
                pg.add_init_script(open(os.path.join(ROOT, "afa-autotr.js"), encoding="utf-8").read())
                S = set()
                try:
                    pg.goto(f"http://localhost:{PORT}/{page}", wait_until="load")
                    pg.wait_for_timeout(2500)
                    S.update(pg.evaluate(GRAB))
                    if page.startswith("index.html"):
                        for js in INDEX_ACTIONS:
                            try:
                                pg.evaluate(js)
                                pg.wait_for_timeout(400)
                                S.update(pg.evaluate(GRAB))
                                pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
                            except Exception:
                                pass
                except Exception as e:
                    print("Page impossible à ouvrir :", page, str(e)[:80])
                left = sorted(s for s in S if s not in ALLOW)
                if left:
                    found[page] = left
                pg.close()
            b.close()
    finally:
        srv.kill()
    if not found:
        print("OK : aucune phrase française sur les pages en anglais.")
        return 0
    print("Phrases encore en français sur le site en anglais (à traduire) :")
    for page, items in found.items():
        print("\n" + page)
        for s in items:
            print("   -", s[:160])
    json.dump(found, open("/tmp/afa-french-left.json", "w"), ensure_ascii=False, indent=1)
    return 1


if __name__ == "__main__":
    sys.exit(main())
