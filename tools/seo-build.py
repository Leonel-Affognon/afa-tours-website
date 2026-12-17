#!/usr/bin/env python3
"""Référencement AFA Tours (Google, Bing, et les IA : ChatGPT, Gemini, Claude, Perplexity).

Génère, à partir du contenu publié dans l'admin (Supabase, table site_items) :
  circuits/<slug>.html          une vraie page par circuit (français)
  en/tours/<slug>.html          la même page en anglais
  circuits/index.html, en/tours/index.html          pages « tous nos circuits »
  evenements/<slug>.html, en/events/<slug>.html      Vodun Days, etc.
  blog/<slug>.html, en/blog/<slug>.html              articles du blog
  sitemap.xml, robots.txt, llms.txt, llms-full.txt
  et met à jour l'en-tête de index.html (balises Google/réseaux sociaux + données structurées).

Ces pages sont du HTML simple, lisible sans JavaScript : c'est ce que les robots de Google
et des IA lisent le mieux. Le design reprend les couleurs et polices du site.

Usage :
  python3 tools/seo-build.py               (lit Supabase, sinon tools/seo-data.json)
  python3 tools/seo-build.py --data X.json (données fournies)
Domaine actif : afatoursinnovant.com (pour en changer : modifier "base" dans tools/seo-config.json et relancer).
"""
import html, json, os, re, sys, urllib.request, urllib.parse, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CFG = json.load(open(os.path.join(ROOT, "tools", "seo-config.json"), encoding="utf-8"))
BASE = CFG["base"].rstrip("/") + "/"
TODAY = datetime.date.today().isoformat()
E = lambda s: html.escape(str(s or ""), quote=True)

# ------------------------------------------------------------------ anglais toujours complet
# Tout texte français publié dans l'admin sans sa version anglaise est traduit ici
# (serveur AFA Tours avec cache, sinon Google Traduction), pour que les pages anglaises
# ne montrent jamais de français.
SKIP_KEYS = {"img", "photo", "gallery", "link", "url", "start", "end", "date", "priceValue", "priceUnit",
             "priceFrom", "days", "sort", "note", "ptype", "net", "video", "slug", "email", "phone", "whatsapp"}
FRW = re.compile(r"(^|[^\wÀ-ÿ’'])(le|la|les|de|des|du|une|un|et|est|sont|pour|avec|vous|votre|vos|nos|notre|sur|dans|aux|au|pas|ce|cette|ces|qui|que|nous|par|plus|sans|tout|tous|toutes|jours?|voir|ici|chez|très|aussi|entre|mais|ou|où|il|elle|leur|son|sa|ses|j’|l’|d’|c’est|qu’)(?=$|[^\wÀ-ÿ])", re.I)
ENW = re.compile(r"\b(the|and|your|with|for|you|our|is|are|of|to|in|this|book|tour|tours|day|days|see|from|at|by|on|we|it|all)\b", re.I)
ACC = re.compile(r"[àâçéèêëîïôûùüÿœæ]", re.I)

def looks_french(v):
    v = str(v or "").strip()
    if len(v) < 3 or not re.search(r"[A-Za-zÀ-ÿ]{2}", v) or re.match(r"^(https?:|www\.|[\w.+-]+@)", v):
        return False
    f, e = len(FRW.findall(v)), len(ENW.findall(v))
    if f == 0 and not ACC.search(v):
        return False
    if e > f:
        return False
    words = [w for w in re.split(r"[\s·,–—\-/()|:]+", re.sub(r"(^|\s)(de|du|des|la|le|les|d’|l’|et|à|au|aux|en)(?=\s|$)", " ", v, flags=re.I)) if w]
    if 0 < len(words) <= 6 and all(re.match(r"^[A-ZÀ-Ý0-9+]", w) for w in words):
        return False  # nom propre (lieu, personne) : reste tel quel
    return True

def _post_json(url, body, headers, timeout=60):
    req = urllib.request.Request(url, data=json.dumps(body).encode("utf-8"), headers={"content-type": "application/json", **headers})
    return json.load(urllib.request.urlopen(req, timeout=timeout))

def _google(text):
    out = []
    for line in text.split("\n"):
        segs = []
        for seg in line.split("|"):
            core = seg.strip()
            if not core or not re.search(r"[A-Za-zÀ-ÿ]{2}", core):
                segs.append(seg); continue
            q = urllib.parse.urlencode({"client": "gtx", "dt": "t", "sl": "fr", "tl": "en", "q": core})
            j = json.load(urllib.request.urlopen("https://translate.googleapis.com/translate_a/single?" + q, timeout=20))
            t = "".join(p[0] or "" for p in (j[0] or []))
            segs.append(seg.replace(core, t) if t else seg)
        out.append("|".join(segs))
    return "\n".join(out)

def fill_english(items):
    need = {}
    for r in items:
        fr, en = r.get("fr") or {}, r.get("en") or {}
        for k, v in fr.items():
            if k in SKIP_KEYS or not isinstance(v, str) or (en.get(k) or "").strip():
                continue
            if looks_french(v):
                need.setdefault(v, []).append((r, k))
    if not need:
        return
    texts, done = list(need), {}
    key = CFG["supabase_key"]
    for i in range(0, len(texts), 30):
        try:
            j = _post_json(CFG["supabase_url"] + "/functions/v1/translate", {"strings": texts[i:i + 30], "to": "en"},
                           {"apikey": key, "authorization": "Bearer " + key}, timeout=120)
            done.update({k: v for k, v in (j.get("translations") or {}).items() if isinstance(v, str) and v.strip()})
        except Exception as e:
            print("Traduction serveur indisponible (" + str(e)[:60] + ")")
    for t in texts:
        if t not in done:
            try:
                done[t] = _google(t)
            except Exception as e:
                print("Pas de traduction pour : " + t[:50] + " (" + str(e)[:40] + ")")
    n = 0
    for t, refs in need.items():
        if t in done:
            for r, k in refs:
                r.setdefault("en", {})
                if r["en"] is None:
                    r["en"] = {}
                r["en"][k] = done[t]
                n += 1
    print(f"Anglais complété automatiquement : {n} champ(s)")

# ------------------------------------------------------------------ données
def load_data():
    if "--data" in sys.argv:
        return json.load(open(sys.argv[sys.argv.index("--data") + 1], encoding="utf-8"))
    try:
        url = CFG["supabase_url"] + "/rest/v1/"
        h = {"apikey": CFG["supabase_key"], "Authorization": "Bearer " + CFG["supabase_key"]}
        def get(q):
            return json.load(urllib.request.urlopen(urllib.request.Request(url + q, headers=h), timeout=30))
        d = {"site_items": get("site_items?select=kind,slug,fr,en,sort&status=eq.published&order=sort"),
             "reviews": get("reviews?select=display_name,country,rating,body,published_at&status=eq.approved&order=published_at.desc&limit=20")}
        fill_english(d["site_items"])
        # Ordre stable : à `sort` égal (ex. un article et un circuit), on garde l'ordre
        # déjà présent dans seo-data.json au lieu de suivre l'ordre renvoyé par Supabase.
        prev = {}
        try:
            for i, it in enumerate(json.load(open(os.path.join(ROOT, "tools", "seo-data.json"), encoding="utf-8"))["site_items"]):
                prev[(it["kind"], it["slug"])] = i
        except Exception:
            pass
        d["site_items"].sort(key=lambda r: (r.get("sort") or 0, prev.get((r["kind"], r["slug"]), 10**9)))
        json.dump(d, open(os.path.join(ROOT, "tools", "seo-data.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        return d
    except Exception as e:
        print("Supabase injoignable (" + str(e)[:80] + ") : utilisation de tools/seo-data.json")
        return json.load(open(os.path.join(ROOT, "tools", "seo-data.json"), encoding="utf-8"))

D = load_data()
ITEMS = {}
for r in D["site_items"]:
    ITEMS.setdefault(r["kind"], []).append(r)
for k in ITEMS:
    ITEMS[k].sort(key=lambda r: r.get("sort") or 0)
REVIEWS = D.get("reviews") or []
MANIFEST = json.load(open(os.path.join(ROOT, "img", "opt", "manifest.json")))
try:
    REMOTE = json.load(open(os.path.join(ROOT, "img", "opt", "r", "manifest.json")))
except Exception:
    REMOTE = {}

def f(r, lang, key):
    """Champ traduit, avec repli sur le français."""
    v = (r.get(lang) or {}).get(key) if lang == "en" else None
    return v if v not in (None, "") else (r.get("fr") or {}).get(key)

def lines(s):
    return [x.strip() for x in str(s or "").split("\n") if x.strip()]

def money(v):
    try:
        return f"{int(float(v)):,}".replace(",", " ")
    except Exception:
        return ""

T = {
 "fr": dict(home="Accueil", tours="Circuits", all_tours="Tous nos circuits", events="Événements", blog="Blog",
            book="Réserver ce circuit", book_ev="Réserver ma place", wa="Écrire sur WhatsApp", call="Appeler",
            prog="Au programme", incl="Inclus", excl="Non inclus", dur="Durée", price="Tarif",
            from_="à partir de", pp="par personne", group="Tarif groupe dès 7 personnes, sur demande.",
            more="Découvrir aussi", lang_other="English", other="en", contact="Nous contacter",
            hub_t="Circuits et visites guidées au Bénin", hub_d="Porto-Novo, Ouidah, Ganvié, Abomey, Grand-Popo, Adjarra, cérémonies vodun : tous les circuits guidés d’AFA Tours, avec programmes, durées et tarifs.",
            sej="Séjours de plusieurs jours", see="Voir le circuit", why="Pourquoi AFA Tours",
            why_t=["Une équipe béninoise, gestionnaire du patrimoine culturel depuis plus de 15 ans",
                   "Des guides qui connaissent chaque lieu et chaque personne que vous rencontrez",
                   "Accueil en français et en anglais, du premier message à votre retour",
                   "Paiement par Mobile Money, carte bancaire ou espèces à l’agence"],
            agency="Agence de voyage et de tourisme culturel au Bénin", pkgs="Nos formules",
            dates="Dates", place="Lieu", read="Lire l’article", reviews="Avis des voyageurs",
            tel_fr="+229 01 97 16 56 46", foot="AFA Tours · Afrique Authentique Innovant · Porto-Novo, Bénin",
            crumb_ev="Vodun Days", unit_day="jours", ask="sur devis",
            prog_btn="Voir le programme", prog_title="Programme officiel Vodun Days 2027", prog_new="Ouvrir le PDF", prog_close="Fermer"),
 "en": dict(home="Home", tours="Tours", all_tours="All our tours", events="Events", blog="Blog",
            book="Book this tour", book_ev="Book my place", wa="Message us on WhatsApp", call="Call",
            prog="Itinerary", incl="Included", excl="Not included", dur="Duration", price="Price",
            from_="from", pp="per person", group="Group rate from 7 people, on request.",
            more="You may also like", lang_other="Français", other="fr", contact="Contact us",
            hub_t="Guided tours and cultural trips in Benin", hub_d="Porto-Novo, Ouidah, Ganvié, Abomey, Grand-Popo, Adjarra and vodun ceremonies: every AFA Tours guided tour, with itineraries, durations and prices.",
            sej="Multi-day trips", see="See the tour", why="Why AFA Tours",
            why_t=["A Beninese team managing cultural heritage for more than 15 years",
                   "Guides who know every place and every person you will meet",
                   "Welcome in English and French, from your first message to your return home",
                   "Pay by Mobile Money, bank card or cash at the agency"],
            agency="Travel agency and cultural tourism in Benin", pkgs="Our packages",
            dates="Dates", place="Place", read="Read the article", reviews="Traveler reviews",
            tel_fr="+229 01 61 95 68 04", foot="AFA Tours · Afrique Authentique Innovant · Porto-Novo, Benin",
            crumb_ev="Vodun Days", unit_day="days", ask="on request",
            prog_btn="View the program", prog_title="Official Vodun Days 2027 program", prog_new="Open the PDF", prog_close="Close"),
}
WA = {"fr": "2290197165646", "en": "2290161956804"}
TEL = {"fr": "+2290197165646", "en": "+2290161956804"}

# ------------------------------------------------------------------ images
def img_tag(src, alt, prefix, sizes, eager=False, cls=""):
    if not src:
        return ""
    key = src.split("?")[0]
    load = ' fetchpriority="high"' if eager else ' loading="lazy"'
    # Téléphones : le navigateur multiplie par la densité réelle (3 sur iPhone) ; 67vw ≈ densité
    # plafonnée à 2, comme sur le reste du site (photo nette, deux fois moins lourde).
    sizes = re.sub(r"\(max-width: (\d+)px\) 100vw", r"(max-width: \1px) 67vw", sizes)
    rm = REMOTE.get(key)
    if rm:  # photo envoyée depuis l'admin : versions légères du site
        srcset = ", ".join(f"{prefix}img/opt/r/{rm['id']}-{w}.webp {min(w, rm['w'])}w" for w in rm["v"])
        return (f'<img class="{cls}" src="{prefix}img/opt/r/{rm["id"]}-{rm["v"][0]}.webp" srcset="{srcset}" sizes="{sizes}" alt="{E(alt)}" '
                f'width="{rm["w"]}" height="{rm["h"]}" decoding="async"{load}>')
    if key in MANIFEST:
        m = MANIFEST[key]
        name = key.split("/")[-1].rsplit(".", 1)[0]
        srcset = ", ".join(f"{prefix}img/opt/{name}-{w}.webp {min(w, m['w'])}w" for w in m["v"])
        return (f'<img class="{cls}" src="{prefix}{E(key)}" srcset="{srcset}" sizes="{sizes}" alt="{E(alt)}" '
                f'width="{m["w"]}" height="{m["h"]}" decoding="async"{load}>')
    if src.startswith("http"):
        return f'<img class="{cls}" src="{E(src)}" alt="{E(alt)}" decoding="async" referrerpolicy="no-referrer"{load}>'
    return f'<img class="{cls}" src="{prefix}{E(src)}" alt="{E(alt)}" decoding="async"{load}>'

def abs_img(src):
    if not src:
        return BASE + "img/og-afa-tours-v2.jpg"
    return src if src.startswith("http") else BASE + src

# ------------------------------------------------------------------ gabarit
def page(lang, path, title, desc, body, ld, alt_path, image=None, ptype="article"):
    t = T[lang]
    depth = path.count("/")
    pre = "../" * depth
    url = BASE + path
    alt_url = BASE + alt_path if alt_path else None
    home = pre + ("index.html" if lang == "fr" else "index.html?lang=en")
    links = (f'<link rel="canonical" href="{url}">'
             + (f'<link rel="alternate" hreflang="{lang}" href="{url}"><link rel="alternate" hreflang="{t["other"]}" href="{alt_url}">'
                f'<link rel="alternate" hreflang="x-default" href="{url if lang == "fr" else alt_url}">' if alt_url else ""))
    og_img = image or (BASE + "img/og-afa-tours-v2.jpg")
    switch = (f'<a class="sw" href="{pre}{alt_path}" hreflang="{t["other"]}" lang="{t["other"]}" '
              f'onclick="try{{localStorage.setItem(\'afa_lang\',\'{t["other"]}\')}}catch(e){{}}">{t["lang_other"]}</a>') if alt_path else ""
    # visiteur qui lit en anglais (choix mémorisé, ou navigateur dans une autre langue que le français) :
    # la page française l'envoie vers sa version anglaise. Jamais pour les robots de Google.
    redirect = ('<script>(function(){try{var s=localStorage.getItem("afa_lang"),'
                'bot=/bot|crawl|spider|slurp|facebookexternalhit|preview|lighthouse/i.test(navigator.userAgent||"");'
                'if(bot||/[?&]lang=fr/.test(location.search))return;'
                'var w=s||((navigator.language||"fr").slice(0,2)==="fr"?"fr":"en");'
                f'if(w==="en")location.replace("{pre}{alt_path}")}}catch(e){{}}}})()</script>') if (alt_path and lang == "fr") else ""
    return f"""<!DOCTYPE html>
<html lang="{lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{E(title)}</title><meta name="description" content="{E(desc)}">{links}
<meta name="theme-color" content="#2A0C07"><meta name="robots" content="index,follow,max-image-preview:large">
<link rel="icon" href="{pre}img/icons/favicon-32.png" sizes="32x32" type="image/png"><link rel="apple-touch-icon" href="{pre}img/icons/apple-touch-icon.png">
<meta property="og:type" content="{ptype}"><meta property="og:site_name" content="AFA Tours"><meta property="og:title" content="{E(title)}">
<meta property="og:description" content="{E(desc)}"><meta property="og:url" content="{url}"><meta property="og:image" content="{E(og_img)}">
<meta property="og:locale" content="{'fr_FR' if lang == 'fr' else 'en_US'}"><meta name="twitter:card" content="summary_large_image">
<link rel="preload" href="{pre}fonts/fraunces-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
{redirect}<link rel="stylesheet" href="{pre}seo-pages.css"><script src="{pre}afa-img.js"></script>
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False, separators=(",", ":"))}</script>
</head><body>
<header class="top"><div class="wrap"><a class="brand" href="{home}"><img src="{pre}img/icons/logo-96.webp" alt="" width="44" height="44"><span><b>AFA TOURS</b><small>Afrique Authentique Innovant</small></span></a>
<nav aria-label="{t['tours']}"><a href="{pre}{'circuits/index.html' if lang == 'fr' else 'en/tours/index.html'}">{t['tours']}</a>{switch}<a class="cta" href="{home}#devis">{t['contact']}</a></nav></div></header>
<main>{body}</main>
<footer class="foot"><div class="wrap"><p><b>AFA TOURS</b> · {t['agency']}</p>
<p><a href="tel:+2290197165646">+229 01 97 16 56 46 (Français)</a> · <a href="tel:+2290161956804">+229 01 61 95 68 04 (English)</a> · <a href="mailto:afatours23@gmail.com">afatours23@gmail.com</a></p>
<p class="sm">{t['foot']}</p></div></footer>
</body></html>
"""

def crumbs(lang, items):
    ld = {"@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i + 1, "name": n, "item": BASE + u} for i, (n, u) in enumerate(items)]}
    return ld

def crumb_html(items, pre):
    return '<nav class="crumb" aria-label="Fil d’Ariane">' + " › ".join(
        f'<a href="{pre}{u}">{E(n)}</a>' if i < len(items) - 1 else f"<span>{E(n)}</span>" for i, (n, u) in enumerate(items)) + "</nav>"

ORG = {"@type": "TravelAgency", "@id": BASE + "#agence", "name": "AFA Tours", "url": BASE}

def cta(lang, pre, book_href, label):
    t = T[lang]
    return (f'<div class="ctas"><a class="btn red" href="{book_href}">{label}</a>'
            f'<a class="btn wa" href="https://wa.me/{WA[lang]}" rel="noopener">{t["wa"]}</a>'
            f'<a class="btn out" href="tel:{TEL[lang]}">{t["call"]}</a></div>')

# ------------------------------------------------------------------ circuits
CIRC = [r for r in ITEMS.get("circuit", [])]
def cpath(lang, slug):
    return f"circuits/{slug}.html" if lang == "fr" else f"en/tours/{slug}.html"

# Prix affichés uniquement pour ces destinations ; ailleurs « Tarif sur demande » (décision du 12 déc. 2026).
PRIX_VILLES = ("porto-novo", "adjarra")
def prix_ok(lieu):
    l = str(lieu or "").lower().replace(" ", "-")
    return any(v in l for v in PRIX_VILLES)

def circuit_price(r):
    if not prix_ok((r.get("fr") or {}).get("destination")):
        return ("", False)
    v = (r.get("fr") or {}).get("priceValue")
    pf = str((r.get("fr") or {}).get("priceFrom")).lower() == "true"
    return (money(v), pf) if v not in (None, "", 0, "0") else ("", False)

def unit(r, lang):
    g = (r.get("fr") or {}).get("priceUnit") == "group"
    return ("par groupe" if lang == "fr" else "per group") if g else T[lang]["pp"]

written = []
CHANGED = set()
OLD_LASTMOD = {}
try:
    for loc, lm in re.findall(r"<loc>([^<]+)</loc><lastmod>([^<]+)</lastmod>", open(os.path.join(ROOT, "sitemap.xml"), encoding="utf-8").read()):
        OLD_LASTMOD[html.unescape(loc)] = lm
except Exception:
    pass
def write(path, content):
    full = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    old = open(full, encoding="utf-8").read() if os.path.exists(full) else None
    if old != content:
        open(full, "w", encoding="utf-8").write(content)
        CHANGED.add(path)
    written.append(path)

def circuit_page(r, lang):
    t = T[lang]; slug = r["slug"]; path = cpath(lang, slug); pre = "../" * path.count("/")
    title = f(r, lang, "title"); dest = (r.get("fr") or {}).get("destination") or ""
    cat = f(r, lang, "category") or ""; short = f(r, lang, "shortDescription") or ""
    desc = f(r, lang, "description") or short; img = (r.get("fr") or {}).get("img") or ""
    dur = f(r, lang, "duration") or ""; dur = "" if dur.lower().startswith(("à définir", "to be")) else dur
    stops = lines(f(r, lang, "stops")); incl = lines(f(r, lang, "incl")); excl = lines(f(r, lang, "excl"))
    price, pfrom = circuit_price(r)
    # Titre Google : le lieu d'abord (c'est ce que les voyageurs cherchent : « Ganvié », « Abomey »), puis le nom du circuit.
    country = "Bénin" if lang == "fr" else "Benin"
    seo_t = (f"{title} | AFA Tours {country}" if (not dest or title.lower().startswith(dest.lower()))
             else f"{dest} : {title} | AFA Tours {country}" if lang == "fr" else f"{dest}: {title} | AFA Tours {country}")
    meta = (short or desc)[:155]
    home = pre + ("index.html" if lang == "fr" else "index.html?lang=en")
    book = pre + "index.html?" + ("" if lang == "fr" else "lang=en&") + "circuit=" + slug + "#circuits"
    hub = "circuits/index.html" if lang == "fr" else "en/tours/index.html"
    cr = [(t["home"], "" if lang == "fr" else "index.html?lang=en"), (t["tours"], hub), (title, path)]
    st_html = "".join(
        f'<li><b>{E(s.split(":", 1)[0].strip())}</b>{(" — " + E(s.split(":", 1)[1].strip())) if ":" in s else ""}</li>' for s in stops)
    facts = ""
    if dest: facts += f'<div><small>{"Destination"}</small><b>{E(dest)}</b></div>'
    if dur: facts += f'<div><small>{t["dur"]}</small><b>{E(dur)}</b></div>'
    if price: facts += f'<div><small>{t["price"]}</small><b>{(t["from_"] + " ") if pfrom else ""}{price} FCFA</b><span>{unit(r, lang)}</span></div>'
    else: facts += f'<div><small>{t["price"]}</small><b>{"Sur demande" if lang == "fr" else "On request"}</b><span>{"devis sous 24 / 72 h" if lang == "fr" else "quote within 24 to 72 hours"}</span></div>'
    others = [o for o in CIRC if o["slug"] != slug][:6]
    more = "".join(
        f'<a class="mini" href="{pre}{cpath(lang, o["slug"])}"><span>{E((o.get("fr") or {}).get("destination"))}</span><b>{E(f(o, lang, "title"))}</b></a>' for o in others)
    body = f"""
<article class="wrap page">
{crumb_html([(n, u or ("index.html" if lang == "fr" else "index.html?lang=en")) for n, u in cr], pre)}
<header class="hero">
 <div class="txt"><p class="eyebrow">{E(cat)}</p><h1>{E(title)}</h1><p class="lede">{E(short)}</p>
 <div class="facts">{facts}</div>{cta(lang, pre, book, t['book'])}</div>
 {('<figure class="ph">' + img_tag(img, title + " — " + dest + (", Bénin" if lang == "fr" else ", Benin"), pre, "(max-width: 900px) 100vw, 540px", eager=True) + '</figure>') if img else ''}
</header>
<section class="txtsec"><p class="big">{E(desc)}</p></section>
{f'<section><h2>{t["prog"]}</h2><ol class="steps">{st_html}</ol></section>' if stops else ''}
<section class="io">{f'<div><h2>{t["incl"]}</h2><ul class="ok">' + "".join(f"<li>{E(x)}</li>" for x in incl) + '</ul></div>' if incl else ''}{f'<div><h2>{t["excl"]}</h2><ul class="no">' + "".join(f"<li>{E(x)}</li>" for x in excl) + '</ul></div>' if excl else ''}</section>
<p class="note">{t['group']}</p>
<section class="why"><h2>{t['why']}</h2><ul>{''.join(f'<li>{E(x)}</li>' for x in t['why_t'])}</ul>{cta(lang, pre, book, t['book'])}</section>
<section><h2>{t['more']}</h2><div class="minis">{more}</div><p><a class="link" href="{pre}{hub}">{t['all_tours']} →</a></p></section>
</article>"""
    trip = {"@type": "TouristTrip", "@id": BASE + path + "#circuit", "name": title, "description": desc,
            "url": BASE + path, "inLanguage": lang, "image": abs_img(img) if img else BASE + "img/og-afa-tours-v2.jpg",
            "touristType": "Cultural tourism", "provider": ORG,
            "itinerary": {"@type": "ItemList", "itemListElement": [
                {"@type": "ListItem", "position": i + 1, "item": {"@type": "TouristAttraction", "name": s.split(":", 1)[0].strip(),
                 **({"description": s.split(":", 1)[1].strip()} if ":" in s else {})}} for i, s in enumerate(stops)]}}
    if dest:
        trip["touristType"] = "Cultural tourism"
        trip["subjectOf"] = {"@type": "Place", "name": dest + ", Bénin", "address": {"@type": "PostalAddress", "addressLocality": dest, "addressCountry": "BJ"}}
    if price:
        trip["offers"] = {"@type": "Offer", "price": str(int(float((r.get('fr') or {}).get('priceValue')))), "priceCurrency": "XOF",
                          "availability": "https://schema.org/InStock", "url": BASE + path,
                          "priceSpecification": {"@type": "UnitPriceSpecification", "price": str(int(float((r.get('fr') or {}).get('priceValue')))),
                                                 "priceCurrency": "XOF", "referenceQuantity": {"@type": "QuantitativeValue", "value": 1, "unitText": "group" if (r.get("fr") or {}).get("priceUnit") == "group" else "person"}}}
    ld = {"@context": "https://schema.org", "@graph": [trip, crumbs(lang, cr)]}
    write(path, page(lang, path, seo_t, meta, body, ld, cpath("en" if lang == "fr" else "fr", slug),
                     image=abs_img(img) if img else None))
    return dict(slug=slug, title=title, dest=dest, short=short, price=price, pfrom=pfrom, dur=dur, img=img, path=path, cat=cat, unit=unit(r, lang))

# ------------------------------------------------------------------ événements
EVS = ITEMS.get("event", [])
def epath(lang, slug):
    return f"evenements/{slug}.html" if lang == "fr" else f"en/events/{slug}.html"

PROG_PDF = "docs/programme-vodun-days-2027.pdf"
def prog_button(lang, pre):
    t = T[lang]
    return f'<button type="button" class="prog-link" data-prog="{pre}{PROG_PDF}" data-title="{E(t["prog_title"])}">{E(t["prog_btn"])}</button>'

def prog_dialog(lang, pre):
    """Visionneuse commune (prog-viewer.js) : ouvre le PDF dans une fenêtre sur la même page."""
    return f'<script src="{pre}prog-viewer.js" defer></script>'

def prog_inline(html, lang, pre):
    """Phrase du programme cliquable directement dans le texte, entre parenthèses."""
    phrase = "Voir le programme officiel" if lang == "fr" else "See the official program"
    if phrase not in html:
        return html
    btn = f'(<button type="button" class="prog-link" data-prog="{pre}{PROG_PDF}" data-title="{E(T[lang]["prog_title"])}">{phrase}</button>)'
    return html.replace(phrase, btn, 1)

def event_page(r, lang):
    t = T[lang]; slug = r["slug"]; path = epath(lang, slug); pre = "../" * path.count("/")
    fr = r.get("fr") or {}
    title = f(r, lang, "title"); desc = f(r, lang, "description") or ""; place = fr.get("place") or "Ouidah"
    start, end = fr.get("start") or "", fr.get("end") or ""
    pk = []
    for ln in lines(f(r, lang, "packages")):
        p = [x.strip() for x in ln.split("|")]
        if len(p) >= 2: pk.append((p[0], p[1] if prix_ok(place) else "", p[2] if len(p) > 2 else ""))
    book = pre + ("index.html" if lang == "fr" else "index.html?lang=en") + "#agenda"
    def dfmt(d):
        try:
            y, m, dd = map(int, d.split("-"))
            mo = (["janvier","février","mars","avril","mai","juin","juillet","août","septembre","octobre","novembre","décembre"] if lang == "fr"
                  else ["January","February","March","April","May","June","July","August","September","October","November","December"])[m - 1]
            return f"{dd} {mo} {y}" if lang == "fr" else f"{mo} {dd}, {y}"
        except Exception:
            return d
    dates = (("du " if lang == "fr" else "") + dfmt(start) + (" au " if lang == "fr" else " – ") + dfmt(end)) if start and end else dfmt(start)
    cards = "".join(f'<div class="pk"><b>{E(n)}</b><p class="pr">{(money(v) + ' FCFA <span>' + t["pp"] + '</span>') if v else ("Tarif sur demande" if lang == "fr" else "Price on request")}</p><p>{E(d)}</p><p>{prog_button(lang, pre)}</p></div>' for n, v, d in pk)
    hub = "circuits/index.html" if lang == "fr" else "en/tours/index.html"
    cr = [(t["home"], "index.html" if lang == "fr" else "index.html?lang=en"), (t["events"], hub), (title, path)]
    seo_t = (f"{title} à {place} : formules et réservation | AFA Tours" if lang == "fr" else f"{title} in {place}: packages and booking | AFA Tours")
    meta = (f"{title}, {dates}, à {place} (Bénin). Accompagnement AFA Tours : guide, entrées, billets et frais de terrain. Formules 3, 5 et 7 jours."
            if lang == "fr" else f"{title}, {dates}, in {place} (Benin). Guided by AFA Tours: guide, entrance fees, tickets and on-site costs. 3, 5 and 7-day packages.")
    ex_img = BASE + "img/photos/ouidah-legba.jpg"
    body = f"""
<article class="wrap page">
{crumb_html(cr, pre)}
<header class="hero"><div class="txt"><p class="eyebrow">{E(place)} · {E(dates)}</p><h1>{E(title)}</h1>
<div class="facts"><div><small>{t['dates']}</small><b>{E(dates)}</b></div><div><small>{t['place']}</small><b>{E(place)}, {'Bénin' if lang == 'fr' else 'Benin'}</b></div></div>
{cta(lang, pre, book, t['book_ev'])} {prog_button(lang, pre)}</div>
<figure class="ph">{img_tag('img/photos/ouidah-legba.jpg', title + ' — ' + place, pre, '(max-width: 900px) 100vw, 540px', eager=True)}</figure></header>
<section class="txtsec"><p class="big">{prog_inline(E(desc), lang, pre)}</p><p>{prog_button(lang, pre)}</p></section>
{f'<section><h2>{t["pkgs"]}</h2><div class="pks">{cards}</div></section>' if cards else ''}
<section class="why"><h2>{t['why']}</h2><ul>{''.join(f'<li>{E(x)}</li>' for x in t['why_t'])}</ul>{cta(lang, pre, book, t['book_ev'])}</section>
</article>{prog_dialog(lang, pre)}"""
    ev = {"@type": "Event", "@id": BASE + path + "#event", "name": title, "description": desc, "startDate": start, "endDate": end,
          "eventStatus": "https://schema.org/EventScheduled", "eventAttendanceMode": "https://schema.org/OfflineEventAttendanceMode",
          "location": {"@type": "Place", "name": place, "address": {"@type": "PostalAddress", "addressLocality": place, "addressCountry": "BJ"}},
          "image": [ex_img], "organizer": {"@type": "Organization", "name": "Vodun Days (Bénin)"},
          "offers": [dict({"@type": "Offer", "name": n, "availability": "https://schema.org/LimitedAvailability", "url": BASE + path, "seller": ORG},
                          **({"price": str(int(float(v))) if v.replace(".", "").isdigit() else v, "priceCurrency": "XOF"} if v else {})) for n, v, d in pk]}
    write(path, page(lang, path, seo_t, meta, body, {"@context": "https://schema.org", "@graph": [ev, crumbs(lang, cr)]},
                     epath("en" if lang == "fr" else "fr", slug), image=ex_img, ptype="website"))
    return dict(slug=slug, title=title, dates=dates, place=place, path=path, pk=pk)

# ------------------------------------------------------------------ blog
BLOG = ITEMS.get("blog", [])
def bpath(lang, slug):
    return f"blog/{slug}.html" if lang == "fr" else f"en/blog/{slug}.html"

def md_seo(src, title, pre):
    """Texte d'article (même syntaxe que l'admin) → HTML simple pour Google : titres, photos, citations, listes."""
    def inl(t):
        t = E(t)
        return re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", t)
    out, ul = [], []
    def fl():
        if ul: out.append("<ul>" + "".join("<li>" + inl(x) + "</li>" for x in ul) + "</ul>"); ul.clear()
    for raw in (src or "").replace("\r", "").split("\n"):
        l = raw.strip()
        if not l: fl(); continue
        m = re.match(r"^!\[([^\]]*)\]\(([^)\s]+)\)", l)
        if m:
            fl(); cap = m.group(1); out.append('<figure class="ph">' + img_tag(m.group(2), cap or title, pre, "(max-width: 900px) 100vw, 820px") + (("<figcaption>" + E(cap) + "</figcaption>") if cap else "") + "</figure>"); continue
        if re.match(r"^[-•] ", l): ul.append(l[2:]); continue
        fl()
        if l.startswith("### "): out.append("<h3>" + inl(l[4:]) + "</h3>")
        elif l.startswith("## "): out.append("<h2>" + inl(l[3:]) + "</h2>")
        elif l.startswith("> "): out.append("<blockquote>" + inl(l[2:]) + "</blockquote>")
        elif l.startswith("!! ") or l.startswith(">> "): out.append("<p><b>" + inl(l[3:]) + "</b></p>")
        elif l == "---": out.append("<hr>")
        else: out.append("<p>" + inl(l) + "</p>")
    fl()
    return "".join(out)

def blog_page(r, lang):
    t = T[lang]; slug = r["slug"]; path = bpath(lang, slug); pre = "../" * path.count("/")
    title = f(r, lang, "title"); body_txt = f(r, lang, "body") or ""; img = (r.get("fr") or {}).get("img") or ""
    date = (r.get("fr") or {}).get("date") or ""
    paras = md_seo(body_txt, title, pre)
    cr = [(t["home"], "index.html" if lang == "fr" else "index.html?lang=en"), (t["blog"], ("index.html" if lang == "fr" else "index.html?lang=en")), (title, path)]
    meta = re.sub(r"\s+", " ", re.sub(r"!\[[^\]]*\]\([^)]*\)(\s*\{[^}]*\})?|^#+ |\*\*|^[>!-]+ ", "", body_txt, flags=re.M))[:155]
    body = f"""<article class="wrap page post">{crumb_html(cr, pre)}<p class="eyebrow">{t['blog']}{(' · ' + E(date)) if date and lang == 'fr' else ''}</p><h1>{E(title)}</h1>
{('<figure class="ph wide">' + img_tag(img, title, pre, '(max-width: 900px) 100vw, 820px', eager=True) + '</figure>') if img else ''}
<div class="prose">{prog_inline(paras, lang, pre)}</div>{cta(lang, pre, pre + ('index.html#devis' if lang == 'fr' else 'index.html?lang=en#devis'), t['contact'])}</article>{prog_dialog(lang, pre) if "Voir le programme officiel" in body_txt or "See the official program" in body_txt else ""}"""
    art = {"@type": "BlogPosting", "headline": title, "inLanguage": lang, "url": BASE + path, "image": abs_img(img),
           "author": ORG, "publisher": {"@type": "Organization", "name": "AFA Tours", "logo": {"@type": "ImageObject", "url": BASE + "img/icons/icon-512.png"}},
           "mainEntityOfPage": BASE + path}
    write(path, page(lang, path, title + " | AFA Tours", meta, body, {"@context": "https://schema.org", "@graph": [art, crumbs(lang, cr)]},
                     bpath("en" if lang == "fr" else "fr", slug), image=abs_img(img) if img else None))
    return dict(slug=slug, title=title, path=path)

# ------------------------------------------------------------------ pages « tous les circuits »
def hub(lang, cs, evs, sejs):
    t = T[lang]; path = "circuits/index.html" if lang == "fr" else "en/tours/index.html"; pre = "../" * path.count("/")
    cards = "".join(
        f'<a class="card" href="{pre}{c["path"]}">{img_tag(c["img"], c["title"] + " — " + c["dest"], pre, "(max-width: 600px) 100vw, (max-width: 1000px) 50vw, 360px") if c["img"] else "<span class=noimg></span>"}'
        f'<span class="cx"><small>{E(c["dest"])}</small><b>{E(c["title"])}</b><span>{E(c["short"])}</span>'
        f'<em>{(t["from_"] + " ") if c["pfrom"] else ""}{c["price"] + " FCFA" if c["price"] else t["ask"]}{(" · " + E(c["dur"])) if c["dur"] else ""}</em></span></a>'
        for c in cs)
    ev_html = "".join(f'<a class="mini" href="{pre}{e["path"]}"><span>{E(e["place"])} · {E(e["dates"])}</span><b>{E(e["title"])}</b></a>' for e in evs)
    sj = "".join(
        f'<div class="pk"><b>{E(f(s, lang, "name"))}</b><p>{E(f(s, lang, "summary"))}</p><ul>' + "".join(f"<li>{E(x)}</li>" for x in lines(f(s, lang, "route"))) + "</ul></div>"
        for s in sejs)
    cr = [(t["home"], "index.html" if lang == "fr" else "index.html?lang=en"), (t["all_tours"], path)]
    body = f"""<div class="wrap page">{crumb_html(cr, pre)}<header class="hub"><p class="eyebrow">AFA TOURS · {'BÉNIN' if lang == 'fr' else 'BENIN'}</p><h1>{t['hub_t']}</h1><p class="lede">{t['hub_d']}</p></header>
{f'<section><h2>{t["events"]}</h2><div class="minis">{ev_html}</div></section>' if ev_html else ''}
<section><h2>{t['tours']}</h2><div class="cards">{cards}</div></section>
{f'<section><h2>{t["sej"]}</h2><div class="pks">{sj}</div></section>' if sj else ''}
<section class="why"><h2>{t['why']}</h2><ul>{''.join(f'<li>{E(x)}</li>' for x in t['why_t'])}</ul>{cta(lang, pre, pre + ('index.html#devis' if lang == 'fr' else 'index.html?lang=en#devis'), t['contact'])}</section></div>"""
    lst = {"@type": "ItemList", "name": t["hub_t"], "itemListElement": [
        {"@type": "ListItem", "position": i + 1, "url": BASE + c["path"], "name": c["title"]} for i, c in enumerate(cs)]}
    write(path, page(lang, path, t["hub_t"] + " | AFA Tours", t["hub_d"], body, {"@context": "https://schema.org", "@graph": [lst, crumbs(lang, cr)]},
                     "en/tours/index.html" if lang == "fr" else "circuits/index.html", ptype="website"))

# ------------------------------------------------------------------ génération
res = {lang: dict(c=[circuit_page(r, lang) for r in CIRC], e=[event_page(r, lang) for r in EVS], b=[blog_page(r, lang) for r in BLOG]) for lang in ("fr", "en")}
SEJ = ITEMS.get("sejour", [])
for lang in ("fr", "en"):
    hub(lang, res[lang]["c"], res[lang]["e"], SEJ)

# nettoyage des pages d'éléments dépubliés
keep = set(written)
for d in ("circuits", "en/tours", "evenements", "en/events", "blog", "en/blog"):
    full = os.path.join(ROOT, d)
    if os.path.isdir(full):
        for fn in os.listdir(full):
            p = d + "/" + fn
            if fn.endswith(".html") and p not in keep:
                os.remove(os.path.join(full, fn)); print("retirée :", p)

# ------------------------------------------------------------------ sitemap
pairs = [("", "index.html?lang=en", "1.0", "weekly")]
pairs += [("circuits/index.html", "en/tours/index.html", "0.9", "weekly")]
pairs += [(cpath("fr", r["slug"]), cpath("en", r["slug"]), "0.8", "monthly") for r in CIRC]
pairs += [(epath("fr", r["slug"]), epath("en", r["slug"]), "0.9", "weekly") for r in EVS]
pairs += [(bpath("fr", r["slug"]), bpath("en", r["slug"]), "0.6", "monthly") for r in BLOG]
sm = ['<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">']
for fr, en, pr, cf in pairs:
    for loc in (fr, en):
        alts = (f'<xhtml:link rel="alternate" hreflang="fr" href="{E(BASE + fr)}"/>'
                f'<xhtml:link rel="alternate" hreflang="en" href="{E(BASE + en)}"/>'
                f'<xhtml:link rel="alternate" hreflang="x-default" href="{E(BASE + fr)}"/>')
        lm = TODAY if (loc in CHANGED or not loc or BASE + loc not in OLD_LASTMOD) else OLD_LASTMOD[BASE + loc]
        if not loc or loc.startswith("index.html"):
            lm = OLD_LASTMOD.get(BASE + loc, TODAY)
        sm.append(f"  <url><loc>{E(BASE + loc)}</loc><lastmod>{lm}</lastmod><changefreq>{cf}</changefreq><priority>{pr}</priority>{alts}</url>")
sm.append("  <url><loc>" + BASE + "confidentialite.html</loc><changefreq>yearly</changefreq><priority>0.2</priority></url>")
sm.append("</urlset>")
open(os.path.join(ROOT, "sitemap.xml"), "w").write("\n".join(sm) + "\n")

open(os.path.join(ROOT, "robots.txt"), "w").write(f"""# AFA Tours — tous les moteurs de recherche et assistants IA sont les bienvenus.
User-agent: *
Allow: /
Disallow: /admin.html
Disallow: /proposition.html

# Assistants IA (ChatGPT, Claude, Gemini, Perplexity…) : accès autorisé au contenu public
User-agent: GPTBot
Allow: /
Disallow: /admin.html
User-agent: OAI-SearchBot
Allow: /
User-agent: ChatGPT-User
Allow: /
User-agent: ClaudeBot
Allow: /
Disallow: /admin.html
User-agent: Claude-SearchBot
Allow: /
User-agent: Claude-User
Allow: /
User-agent: PerplexityBot
Allow: /
User-agent: Perplexity-User
Allow: /
User-agent: Google-Extended
Allow: /
User-agent: Applebot-Extended
Allow: /

Sitemap: {BASE}sitemap.xml
""")

# ------------------------------------------------------------------ llms.txt (résumé pour les IA)
def llms(full=False):
    c_fr = res["fr"]["c"]; c_en = res["en"]["c"]
    out = [f"# AFA Tours", "",
           "> AFA Tours (Afrique Authentique Innovant) is a Beninese travel agency based in Porto-Novo, Benin, specialized in cultural "
           "and heritage tourism: guided tours of Porto-Novo, Ouidah, Ganvié, Abomey, Grand-Popo, Adjarra and vodun ceremonies "
           "(Zangbeto, Egungun, Guèlèdè), multi-day trips from 3 days to 3 weeks, transport, partner hotels and restaurants, and "
           "guided packages for the Vodun Days festival in Ouidah. Trips also to Togo, Ghana and Côte d'Ivoire. Slogan: "
           "« Découvrez l'Afrique à travers le Bénin » (Discover Africa through Benin).", "",
           "Key facts:",
           "- Founder: Alladé Ferdinand AFFOGNON, cultural heritage manager for more than 15 years, crowned customary chief of the OKPOMPULÉRO community. Manager: Adékambi Léonel AFFOGNON.",
           "- Languages: French and English (dedicated English line: +229 01 61 95 68 04; French: +229 01 97 16 56 46, both on WhatsApp).",
           "- Email: afatours23@gmail.com",
           "- Prices in CFA francs (XOF) per person, also shown in EUR and USD on the website. Group rate from 7 people.",
           "- Payment: Mobile Money, bank card, or cash at the agency. Booking by website request, WhatsApp, phone or email; reply within 24 to 72 hours.",
           "- Website: " + BASE + " (English version: " + BASE + "index.html?lang=en)", "",
           "## Guided tours (English pages)"]
    for c in c_en:
        out.append(f"- [{c['title']} — {c['dest']}]({BASE + c['path']}): {c['short']}"
                   + (f" {'From ' if c['pfrom'] else 'Price: '}{c['price'].replace(chr(8239), ',')} XOF {c['unit']}." if c['price'] else "")
                   + (f" Duration: {c['dur']}." if c['dur'] else ""))
    out += ["", "## Circuits (pages en français)"]
    for c in c_fr:
        out.append(f"- [{c['title']} — {c['dest']}]({BASE + c['path']}): {c['short']}")
    out += ["", "## Events"]
    for e in res["en"]["e"]:
        out.append(f"- [{e['title']}]({BASE + e['path']}): {e['place']}, {e['dates']}. Packages: " +
                   "; ".join(f"{n} — " + (f"{money(v).replace(chr(8239), ',')} XOF per person" if v else "price on request") for n, v, d in e["pk"]))
    out += ["", "## Multi-day trips"]
    for s in SEJ:
        out.append(f"- {f(s, 'en', 'name')}: {f(s, 'en', 'summary')}"
                   + (f" From {money((s.get('fr') or {}).get('priceValue')).replace(chr(8239), ',')} XOF." if False else ""))
    out += ["", "## Optional", f"- [All tours]({BASE}en/tours/index.html)", f"- [Tous les circuits]({BASE}circuits/index.html)"]
    for b in res["en"]["b"]:
        out.append(f"- [{b['title']}]({BASE + b['path']})")
    if full:
        out += ["", "## Tour details"]
        for r in CIRC:
            out += ["", f"### {f(r, 'en', 'title')} ({(r.get('fr') or {}).get('destination')})", f(r, "en", "description") or ""]
            out += [f"- {s}" for s in lines(f(r, "en", "stops"))]
    return "\n".join(out) + "\n"
open(os.path.join(ROOT, "llms.txt"), "w", encoding="utf-8").write(llms())
open(os.path.join(ROOT, "llms-full.txt"), "w", encoding="utf-8").write(llms(True))

# ------------------------------------------------------------------ en-tête de index.html
idx = os.path.join(ROOT, "index.html")
s = open(idx, encoding="utf-8").read()
SEO = {
 "fr": {"title": "Visiter le Bénin avec AFA Tours | Agence de voyage, circuits guidés",
        "desc": "Visiter le Bénin avec une agence béninoise : circuits guidés à Ganvié, Ouidah, Porto-Novo, Abomey et Grand-Popo, Vodun Days, séjours et transport. Réservez en ligne.",
        "og_title": "AFA Tours | Voyages et circuits guidés au Bénin",
        "og_desc": "Vivez des voyages inoubliables au cœur des traditions béninoises, avec des experts à chaque étape.",
        "url": BASE},
 "en": {"title": "Visit Benin with AFA Tours | Travel Agency, Guided Tours, Vodun Days",
        "og_title": "AFA Tours | Guided Tours and Travel in Benin",
        "og_desc": "Unforgettable journeys into Benin's living traditions, with expert guides at every step.",
        "desc": "Beninese cultural tourism agency: guided tours of Porto-Novo, Ouidah, Ganvié, Abomey and Grand-Popo, Vodun Days 2027, trips from 3 days to 3 weeks, transport and hotels. Book online.",
        "url": BASE + "index.html?lang=en"}}
ev0 = res["fr"]["e"][0] if res["fr"]["e"] else None
faq_fr = json.load(open(os.path.join(ROOT, "tools", "faq.json"), encoding="utf-8"))["fr"]["faq"] if os.path.exists(os.path.join(ROOT, "tools", "faq.json")) else []
rv = [x for x in REVIEWS if x.get("rating")]
agency = {"@type": "TravelAgency", "@id": BASE + "#agence", "name": "AFA Tours", "alternateName": ["AFA Tours Innovant", "Afrique Authentique Innovant"],
          "slogan": "Découvrez l’Afrique à travers le Bénin", "url": BASE, "logo": BASE + "img/icons/icon-512.png",
          "image": [BASE + "img/og-afa-tours-v2.jpg"], "description": SEO["fr"]["desc"],
          "telephone": "+2290197165646", "email": "afatours23@gmail.com",
          "address": {"@type": "PostalAddress", "addressLocality": "Porto-Novo", "addressRegion": "Ouémé", "addressCountry": "BJ"},
          "areaServed": [{"@type": "Country", "name": n} for n in ("Bénin", "Togo", "Ghana", "Côte d’Ivoire")],
          "knowsLanguage": ["fr", "en"], "currenciesAccepted": "XOF, EUR, USD", "paymentAccepted": "Mobile Money, carte bancaire, espèces",
          "priceRange": "15 000 FCFA – sur demande",
          "founder": {"@type": "Person", "name": "Alladé Ferdinand AFFOGNON", "jobTitle": "Fondateur et promoteur, gestionnaire du patrimoine culturel"},
          "employee": [{"@type": "Person", "name": "Adékambi Léonel AFFOGNON", "jobTitle": "Manager"}],
          "contactPoint": [{"@type": "ContactPoint", "telephone": "+2290197165646", "contactType": "reservations", "availableLanguage": ["French"]},
                           {"@type": "ContactPoint", "telephone": "+2290161956804", "contactType": "reservations", "availableLanguage": ["English"]}],
          "makesOffer": [{"@type": "Offer", "itemOffered": {"@type": "TouristTrip", "name": c["title"], "url": BASE + c["path"]}} for c in res["fr"]["c"]]}
if rv:
    agency["aggregateRating"] = {"@type": "AggregateRating", "ratingValue": round(sum(x["rating"] for x in rv) / len(rv), 1), "reviewCount": len(rv), "bestRating": 5}
    agency["review"] = [{"@type": "Review", "author": {"@type": "Person", "name": x.get("display_name") or "Voyageur"},
                         "reviewRating": {"@type": "Rating", "ratingValue": x["rating"], "bestRating": 5}, "reviewBody": x.get("body") or ""} for x in rv[:5]]
graph = [agency, {"@type": "WebSite", "@id": BASE + "#site", "url": BASE, "name": "AFA Tours", "inLanguage": ["fr", "en"], "publisher": {"@id": BASE + "#agence"}}]
if ev0:
    graph.append({"@type": "Event", "name": ev0["title"], "startDate": EVS[0]["fr"].get("start"), "endDate": EVS[0]["fr"].get("end"),
                  "eventStatus": "https://schema.org/EventScheduled", "eventAttendanceMode": "https://schema.org/OfflineEventAttendanceMode",
                  "location": {"@type": "Place", "name": ev0["place"], "address": {"@type": "PostalAddress", "addressLocality": ev0["place"], "addressCountry": "BJ"}},
                  "url": BASE + ev0["path"], "image": [BASE + "img/photos/ouidah-legba.jpg"], "description": f(EVS[0], "fr", "description"),
                  "offers": [dict({"@type": "Offer", "name": n, "url": BASE + ev0["path"], "availability": "https://schema.org/LimitedAvailability"}, **({"price": v, "priceCurrency": "XOF"} if v else {})) for n, v, d in ev0["pk"]]})
if faq_fr:
    graph.append({"@type": "FAQPage", "inLanguage": "fr", "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in faq_fr]})

fr = SEO["fr"]
head = f"""<!--SEO:start--><title>{E(fr['title'])}</title><meta name="description" content="{E(fr['desc'])}"><meta name="robots" content="index,follow,max-image-preview:large">
<link rel="canonical" href="{BASE}"><script>(function(){{if(!/[?&]lang=en(&|$)/.test(location.search))return;var l=document.querySelector('link[rel="canonical"]')||document.createElement("link");l.rel="canonical";l.href="{BASE}index.html?lang=en";document.head.appendChild(l)}})()</script><link rel="alternate" hreflang="fr" href="{BASE}"><link rel="alternate" hreflang="en" href="{BASE}index.html?lang=en"><link rel="alternate" hreflang="x-default" href="{BASE}">
<meta name="theme-color" content="#2A0C07"><link rel="icon" href="img/icons/favicon-32.png" sizes="32x32" type="image/png"><link rel="icon" href="img/icons/favicon-48.png" sizes="48x48" type="image/png"><link rel="apple-touch-icon" href="img/icons/apple-touch-icon.png">
<meta property="og:type" content="website"><meta property="og:site_name" content="AFA Tours"><meta property="og:title" content="{E(fr['og_title'])}"><meta property="og:description" content="{E(fr['og_desc'])}">
<meta property="og:url" content="{BASE}"><meta property="og:image" content="{BASE}img/og-afa-tours-v2.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="AFA Tours — Découvrez l’Afrique à travers le Bénin">
<meta property="og:locale" content="fr_FR"><meta property="og:locale:alternate" content="en_US"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="{E(fr['og_title'])}"><meta name="twitter:description" content="{E(fr['og_desc'])}"><meta name="twitter:image" content="{BASE}img/og-afa-tours-v2.jpg">
<link rel="alternate" type="text/plain" title="LLM summary" href="llms.txt">
<script>window.AFA_SEO={json.dumps(SEO, ensure_ascii=False)};</script>
<script type="application/ld+json">{json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, separators=(",", ":"))}</script><!--SEO:end-->"""
if "<!--SEO:start-->" in s:
    s = re.sub(r"<!--SEO:start-->.*?<!--SEO:end-->", lambda m: head, s, count=1, flags=re.S)
else:
    # premier passage : on retire les anciennes balises remplacées par le bloc SEO
    s = re.sub(r"<title>.*?</title>", "", s, count=1, flags=re.S)
    for pat in [r'<meta name="description"[^>]*>', r'<meta name="theme-color"[^>]*>', r'<link rel="icon" href="afa-tours-logo\.jpg">',
                r'<meta property="og:type"[^>]*>', r'<meta property="og:title"[^>]*>', r'<meta property="og:description"[^>]*>',
                r'<meta property="og:image"[^>]*>', r'<meta property="og:locale"[^>]*>']:
        s = re.sub(pat, "", s, count=1)
    s = re.sub(r'<script type="application/ld\+json">\{"@context":"https://schema.org","@type":"TravelAgency".*?</script>', "", s, count=1, flags=re.S)
    anchor = '<script src="afa-img.js"></script>'
    assert anchor in s, "afa-img.js absent de index.html"
    s = s.replace(anchor, anchor + head, 1)

# liens visibles vers les pages circuits (pied de page) : aident Google à les trouver
links_fr = " · ".join(f'<a href="{c["path"]}">{E(c["dest"])}</a>' for c in res["fr"]["c"])
foot = (f'<!--SEOLINKS:start--><nav class="seo-links" aria-label="Circuits" style="max-width:1200px;margin:0 auto;padding:14px 20px 4px;font-size:.86rem;line-height:1.9;opacity:.85">'
        f'<b>Circuits :</b> {links_fr} · <a href="circuits/index.html">Tous les circuits</a>'
        + "".join(f' · <a href="{e["path"]}">{E(e["title"])}</a>' for e in res["fr"]["e"])
        + ' · <a href="en/tours/index.html" hreflang="en">Tours in English</a></nav><!--SEOLINKS:end-->')
if "<!--SEOLINKS:start-->" in s:
    s = re.sub(r"<!--SEOLINKS:start-->.*?<!--SEOLINKS:end-->", lambda m: foot, s, count=1, flags=re.S)
else:
    i = s.rfind("</footer>")
    s = s[:i] + foot + s[i:]
open(idx, "w", encoding="utf-8").write(s)

print(f"{len(written)} pages générées · sitemap {len(pairs) * 2 + 1} adresses · llms.txt · robots.txt · en-tête index.html")

# ------------------------------------------------------------------ page anglaise de partage (en/index.html)
en = SEO["en"]
en_stub = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{E(en['title'])}</title><meta name="description" content="{E(en['desc'])}"><meta name="robots" content="noindex,follow">
<link rel="canonical" href="{BASE}index.html?lang=en"><link rel="alternate" hreflang="en" href="{BASE}index.html?lang=en"><link rel="alternate" hreflang="fr" href="{BASE}">
<meta property="og:type" content="website"><meta property="og:site_name" content="AFA Tours"><meta property="og:title" content="{E(en['og_title'])}"><meta property="og:description" content="{E(en['og_desc'])}">
<meta property="og:url" content="{BASE}index.html?lang=en"><meta property="og:image" content="{BASE}img/og-afa-tours-v2.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="AFA Tours — Discover Africa through Benin">
<meta property="og:locale" content="en_US"><meta property="og:locale:alternate" content="fr_FR"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="{E(en['og_title'])}"><meta name="twitter:description" content="{E(en['og_desc'])}"><meta name="twitter:image" content="{BASE}img/og-afa-tours-v2.jpg">
<meta http-equiv="refresh" content="0; url=../index.html?lang=en"><script>location.replace("../index.html?lang=en"+location.hash)</script></head>
<body><p><a href="../index.html?lang=en">AFA Tours — Discover Africa through Benin</a></p></body></html>
"""
open(os.path.join(ROOT, "en", "index.html"), "w", encoding="utf-8").write(en_stub)

# ------------------------------------------------------------------ titre anglais de l'accueil (traduction du titre français)
idx2 = os.path.join(ROOT, "index.html")
t = open(idx2, encoding="utf-8").read()
fr_title = SEO["fr"]["title"]; en_title = SEO["en"]["title"]
if f'"{fr_title}":' not in t and "window.__EN={" in t:
    t = t.replace("window.__EN={", "window.__EN={" + json.dumps(fr_title, ensure_ascii=False) + ":" + json.dumps(en_title, ensure_ascii=False) + ",", 1)
    open(idx2, "w", encoding="utf-8").write(t)
print("page anglaise de partage et titre EN à jour")

