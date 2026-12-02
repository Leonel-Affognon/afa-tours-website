/* AFA TOURS : mises en page des articles du blog (10 designs).
   Chargé à la demande sur le site (à l'ouverture d'un article qui a une mise en page),
   et directement dans l'admin pour l'aperçu. Une seule source pour les deux : ce que
   l'admin montre est exactement ce que le visiteur voit.
   Photos dans le texte :  ![légende](lien)            → placement automatique selon le design
                           ![légende](lien) {droite}   → à droite, le texte autour
                           ![légende](lien) {gauche}   → à gauche, le texte autour
                           ![légende](lien) {large}    → pleine largeur
   Plusieurs photos à la suite forment une galerie. */
(function () {
  if (window.AFABlog) return;
  var LAYOUTS = [
    ["", "Standard (mise en page actuelle)"],
    ["classique", "1 · Classique : photos à côté du texte"],
    ["recit", "2 · Récit : photos plein cadre et cartes"],
    ["carnet", "3 · Carnet de voyage : polaroïds"],
    ["magazine", "4 · Magazine : colonnes et citation"],
    ["nuit", "5 · Nuit : fond sombre, cérémonies"],
    ["etapes", "6 · Pas à pas : étapes numérotées"],
    ["mosaique", "7 · Mosaïque : photos en grille"],
    ["minimal", "8 · Minimal : épuré, grandes photos"],
    ["fiche", "9 · Fiche pratique : encadré et Réserver"],
    ["arches", "10 · Arches : couleurs du logo"]
  ];
  var IDS = LAYOUTS.map(function (l) { return l[0]; }).filter(Boolean);
  // Designs où une photo seule se pose à côté du texte, à droite puis à gauche
  var FLOAT = { classique: 1, carnet: 1, fiche: 1, arches: 1 };

  var E = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  function inl(t) {
    t = E(t);
    return t.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/\*([^*\n]+)\*/g, "<i>$1</i>")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  }
  var POS = { droite: "r", right: "r", gauche: "l", left: "l", large: "w", wide: "w", full: "w", "pleine largeur": "w", "full width": "w" };
  var IMG = /^!\[([^\]]*)\]\((https?:\/\/[^)\s]+|img\/[^)\s]+)\)\s*(?:\{\s*([^}]*?)\s*\})?$/i;

  /* Photos du site : le navigateur reçoit directement la version WebP légère adaptée à l'écran
     (évite de télécharger d'abord le gros JPG puis la version légère). */
  function SS(u, frac) {
    try {
      var A = window.AFA_IMG, k = String(u || "").replace(/^\.\//, "");
      if (!A || !A.manifest || k.indexOf("img/") !== 0 || !A.manifest[k]) return "";
      var m = A.manifest[k], n = k.split("/").pop().replace(/\.jpe?g$/i, ""), r = window.devicePixelRatio || 1;
      var need = Math.ceil(Math.min(window.innerWidth || 390, 760) * (frac || 1) * Math.min(2, r) / r);
      return ' srcset="' + m.v.map(function (w) { return "img/opt/" + n + "-" + w + ".webp " + Math.min(w, m.w) + "w"; }).join(", ") + '" sizes="' + need + 'px" width="' + m.w + '" height="' + m.h + '"';
    } catch (e) { return ""; }
  }

  function md(src) {
    var lines = String(src || "").replace(/\r/g, "").split("\n"), out = [], para = [], list = [], imgs = [], first = true;
    function fig(m) {
      var p = POS[String(m[3] || "").toLowerCase()] || "";
      return '<figure class="im"' + (p ? ' data-pos="' + p + '"' : "") + '><img loading="lazy" decoding="async" alt="' + E(m[1]) + '" src="' + E(m[2]) + '"' + SS(m[2], p === "w" || !p ? 1 : 0.5) + '>' + (m[1] ? "<figcaption>" + E(m[1]) + "</figcaption>" : "") + "</figure>";
    }
    function fp() { if (para.length) { out.push("<p" + (first ? ' class="first"' : "") + ">" + inl(para.join(" ")) + "</p>"); first = false; para = []; } }
    function fl() { if (list.length) { out.push("<ul>" + list.map(function (x) { return "<li>" + inl(x) + "</li>"; }).join("") + "</ul>"); list = []; } }
    function fi() { if (imgs.length) { var f = imgs.map(fig).join(""); out.push(imgs.length > 1 ? '<div class="fgrid n' + Math.min(imgs.length, 4) + '">' + f + "</div>" : f); imgs = []; } }
    function fa() { fp(); fl(); fi(); }
    lines.forEach(function (raw) {
      var l = raw.trim(), m;
      if (!l) { fa(); return; }
      if ((m = l.match(IMG))) { fp(); fl(); imgs.push(m); return; }
      fi();
      if (l.indexOf("## ") === 0) { fa(); out.push("<h2>" + inl(l.slice(3)) + "</h2>"); return; }
      if (l.indexOf("### ") === 0) { fa(); out.push("<h3>" + inl(l.slice(4)) + "</h3>"); return; }
      if (l === "---") { fa(); out.push("<hr>"); return; }
      if (l.indexOf("> ") === 0) { fa(); var q = l.slice(2), a = "", k = q.lastIndexOf(" — "); if (k > 0) { a = q.slice(k + 3); q = q.slice(0, k); } out.push("<blockquote>" + inl(q) + (a ? "<cite>— " + E(a) + "</cite>" : "") + "</blockquote>"); return; }
      if (l.indexOf("!! ") === 0) { fa(); out.push('<div class="tip">' + inl(l.slice(3)) + "</div>"); return; }
      if (l.indexOf(">> ") === 0) { fa(); out.push('<p class="lead">' + inl(l.slice(3)) + "</p>"); return; }
      if (/^[-•] /.test(l)) { fp(); list.push(l.slice(2)); return; }
      fl(); para.push(l); fp();
    });
    fa();
    return out.join("");
  }

  function fiche(txt, en) {
    var rows = String(txt || "").replace(/\r/g, "").split("\n").map(function (l) { return l.trim(); }).filter(Boolean).map(function (l) {
      var k = l.indexOf(":"); return k > 0 ? [l.slice(0, k).trim(), l.slice(k + 1).trim()] : ["", l];
    });
    return '<aside class="lay-side"><b class="lay-side-t">' + (en ? "At a glance" : "En pratique") + "</b>" +
      (rows.length ? "<dl>" + rows.map(function (r) { return "<dt>" + E(r[0]) + "</dt><dd>" + inl(r[1]) + "</dd>"; }).join("") + "</dl>" : "") +
      '<button type="button" class="lay-btn" data-book data-kind="circuit" data-art-close>' + (en ? "Book this tour" : "Réserver ce circuit") + "</button></aside>";
  }

  /* p : { lay, lang, title, cat, author, date, mins, img, excerpt, body, fiche } */
  function render(p) {
    var lay = IDS.indexOf(p.lay) >= 0 ? p.lay : "classique", en = p.lang === "en";
    var meta = '<div class="lay-meta"><span>' + E(p.author || (en ? "AFA TOURS team" : "Équipe AFA TOURS")) + "</span>" + (p.date ? "<span>" + E(p.date) + "</span>" : "") + "<span>" + (p.mins || 1) + (en ? " min read" : " min de lecture") + "</span></div>";
    var tl = (p.cat ? '<span class="lay-cat">' + E(p.cat) + "</span>" : "") + "<h1>" + E(p.title) + "</h1>" + meta;
    var cover = p.img ? '<img src="' + E(p.img) + '" alt="' + E(p.title) + '" fetchpriority="high"' + SS(p.img, 0.8) + '>' : "";
    var head;
    switch (lay) {
      case "recit": case "magazine":
        head = '<header class="lay-h lay-over' + (cover ? "" : " noimg") + '">' + cover + '<div class="lay-in">' + tl + "</div></header>"; break;
      case "nuit":
        head = '<header class="lay-h lay-fade">' + (cover ? '<div class="lay-fimg">' + cover + "</div>" : "") + '<div class="lay-in">' + tl + "</div></header>"; break;
      case "carnet":
        head = '<header class="lay-h lay-plain"><div class="lay-in">' + tl + "</div>" + (cover ? '<figure class="im lay-pc">' + cover + "</figure>" : "") + "</header>"; break;
      case "minimal":
        head = '<header class="lay-h lay-plain"><div class="lay-in">' + tl + "</div>" + (cover ? '<figure class="im lay-wide">' + cover + "</figure>" : "") + "</header>"; break;
      case "arches":
        head = '<header class="lay-h lay-plain"><div class="lay-in">' + tl + "</div>" + (cover ? '<div class="lay-arch lay-abig">' + cover + "</div>" : "") + '<div class="lay-orn" aria-hidden="true">✦ ✦ ✦</div></header>'; break;
      case "mosaique":
        head = '<header class="lay-h lay-mos">' + (cover ? '<div class="lay-mgrid">' + cover + "</div>" : "") + '<div class="lay-in">' + tl + "</div></header>"; break;
      default: // classique, etapes, fiche
        head = '<header class="lay-h lay-top">' + (cover ? '<div class="lay-timg">' + cover + "</div>" : "") + '<div class="lay-in">' + tl + "</div></header>";
    }
    var lead = p.excerpt && String(p.body || "").indexOf(">> ") < 0 ? '<p class="lead">' + E(p.excerpt) + "</p>" : "";
    var art = '<article class="art-body">' + lead + md(p.body) + "</article>";
    if (lay === "fiche") art = '<div class="lay-grid">' + art + fiche(p.fiche, en) + "</div>";
    return '<div class="lay lay-' + lay + '">' + head + art + "</div>";
  }

  function el(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }
  function kids(n) { return Array.prototype.slice.call(n.children); }
  function single(n) { return n && n.tagName === "FIGURE" && n.classList.contains("im"); }

  /* Mise en forme finale (placement des photos, scènes, étapes…) une fois le HTML inséré */
  function enhance(root) {
    var L = root.querySelector(".lay");
    if (!L) return;
    var lay = (L.className.match(/lay-([a-z]+)/) || [])[1], body = L.querySelector(".art-body");
    if (!body) return;
    /* Les deux premières photos de l'article arrivent tout de suite, les suivantes en douceur pendant la lecture */
    [].forEach.call(body.querySelectorAll("img"), function (im, k) { if (k < 2) { im.loading = "eager"; im.setAttribute("fetchpriority", "high"); } });
    var figs = kids(body).filter(single), side = 0;
    figs.forEach(function (f) {
      var p = f.getAttribute("data-pos");
      if (p === "w") { f.classList.add("lay-w"); return; }
      if (p === "r" || p === "l") { f.classList.add(p === "r" ? "lay-r" : "lay-l"); return; }
      if (FLOAT[lay]) { f.classList.add(side++ % 2 ? "lay-l" : "lay-r"); return; }
      f.classList.add("lay-w");
    });
    if (lay === "carnet") figs.forEach(function (f, i) { if (!f.classList.contains("lay-w")) f.style.setProperty("--rot", (i % 2 ? 2.5 : -3) + "deg"); });
    if (lay === "arches") figs.forEach(function (f) { if (!f.classList.contains("lay-w")) f.classList.add("lay-arch"); });

    if (lay === "mosaique") {
      var g = L.querySelector(".lay-mgrid");
      if (g) {
        var pull = figs.filter(function (f) { return !f.getAttribute("data-pos"); }).slice(0, 2);
        if (pull.length === 2) { pull.forEach(function (f) { var im = f.querySelector("img"); im.loading = "eager"; g.appendChild(im); f.remove(); }); g.classList.add("m3"); }
      }
    }
    if (lay === "magazine") {
      var run = [];
      var flush = function () { if (run.length > 1) { var c = el("div", "lay-cols"); run[0].parentNode.insertBefore(c, run[0]); run.forEach(function (x) { c.appendChild(x); }); } run = []; };
      kids(body).forEach(function (n) { if (n.tagName === "P" && !n.classList.contains("lead")) run.push(n); else flush(); });
      flush();
    }
    if (lay === "recit") {
      var alt = 0;
      kids(body).forEach(function (n) {
        if (!single(n) || n.getAttribute("data-pos") === "r" || n.getAttribute("data-pos") === "l") return;
        var sc = el("section", "lay-scene" + (alt++ % 2 ? " r" : "")), card = el("div", "lay-card"), cap = n.querySelector("figcaption");
        var nx = n.nextElementSibling, took = 0;
        while (nx && took < 3 && !single(nx) && !nx.classList.contains("fgrid") && nx.tagName !== "BLOCKQUOTE" && !(took && /^H[23]$/.test(nx.tagName))) {
          var t = nx; nx = nx.nextElementSibling; card.appendChild(t); if (t.tagName === "P") took++; if (took >= 2) break;
        }
        n.parentNode.insertBefore(sc, n); sc.appendChild(n.querySelector("img")); if (cap) cap.className = "lay-scap";
        if (card.children.length) sc.appendChild(card); else if (cap) sc.appendChild(cap);
        if (card.children.length && cap) card.appendChild(cap);
        n.remove();
      });
    }
    if (lay === "etapes") {
      var hs = kids(body).filter(function (n) { return n.tagName === "H2"; });
      if (!hs.length) hs = kids(body).filter(function (n) { return n.tagName === "H3"; });
      hs.forEach(function (h, i) {
        var st = el("section", "lay-step" + (i % 2 ? " r" : "")), tx = el("div", "lay-stx"), ph = null, nx = h.nextElementSibling;
        h.parentNode.insertBefore(st, h); tx.appendChild(h);
        while (nx && hs.indexOf(nx) < 0 && !(nx.tagName === "H2")) {
          var t = nx; nx = nx.nextElementSibling;
          if (!ph && single(t) && t.getAttribute("data-pos") !== "w") { ph = t; continue; }
          tx.appendChild(t);
        }
        var num = el("span", "lay-num"); num.textContent = i + 1;
        if (ph) { ph.className = "im lay-sph"; ph.appendChild(num); st.appendChild(ph); st.classList.add("hasph"); } else tx.insertBefore(num, tx.firstChild);
        st.appendChild(tx);
      });
    }
  }

  var CSS = [
    /* Base commune (identique au lecteur du site ; utile pour l'aperçu de l'admin) */
    ".lay{--d:Fraunces,Georgia,serif;--or:#E8832F;--rd:#B51D27;--br:#2A0C07;--sd:#FBF6EF;position:relative;background:#fff;color:#33211b}",
    ".lay img{display:block;max-width:100%}",
    ".lay h1{font:600 clamp(1.8rem,5vw,2.9rem)/1.1 var(--d);margin:.25em 0 .35em;color:var(--br);text-wrap:balance}",
    ".lay-cat{display:inline-block;font:800 .74rem/1 var(--b,Manrope,system-ui,sans-serif);letter-spacing:.12em;text-transform:uppercase;color:var(--rd)}",
    ".lay-meta{display:flex;gap:4px 14px;flex-wrap:wrap;font:500 .88rem var(--b,Manrope,system-ui,sans-serif);color:#8a7166}",
    ".lay-in{padding:clamp(22px,5vw,44px) clamp(18px,5vw,40px) 0;max-width:760px}",
    ".lay .art-body{max-width:690px;margin:0 auto;padding:clamp(18px,4vw,34px) clamp(18px,5vw,28px) 10px;font:400 1.1rem/1.82 Georgia,'Times New Roman',serif;color:#33211b}",
    ".lay .art-body::after{content:'';display:block;clear:both}",
    ".lay .art-body p{margin:0 0 1.15em;text-align:justify;hyphens:auto}",
    ".lay .art-body .lead{font-size:1.24rem;line-height:1.6;color:#5a4038;margin:0 0 1.2em;font-style:italic;border-left:4px solid var(--or);padding-left:16px}",
    ".lay .art-body>p.first::first-letter,.lay .lay-cols>p.first::first-letter{float:left;font:700 3.5rem/.86 var(--d);color:var(--rd);padding:.04em .12em 0 0}",
    ".lay .art-body h2{font:600 1.7rem/1.2 var(--d);color:var(--br);margin:1.6em 0 .5em}",
    ".lay .art-body h3{font:600 1.3rem/1.3 var(--d);margin:1.4em 0 .4em;color:var(--rd)}",
    ".lay .art-body a{color:var(--rd)}",
    ".lay .art-body ul{margin:0 0 1.2em;padding-left:1.2em}.lay .art-body li::marker{color:var(--or)}",
    ".lay .art-body blockquote{clear:both;margin:1.8em 0;padding:20px 24px;background:var(--sd);border-radius:16px;border-left:5px solid var(--rd);font:italic 500 1.3rem/1.45 var(--d);color:var(--br)}",
    ".lay .art-body blockquote cite{display:block;margin-top:10px;font:600 .85rem var(--b,sans-serif);font-style:normal;color:var(--rd)}",
    ".lay .art-body .tip{margin:1.5em 0;padding:16px 18px;border-radius:14px;background:#FFF1E2;border:1px solid #f3cfa3;font:500 1rem/1.6 var(--b,sans-serif);color:#5a3410}",
    ".lay .art-body hr{clear:both;border:0;height:2px;width:60px;background:var(--or);margin:2em auto}",
    ".lay .art-body h2,.lay .art-body .fgrid,.lay .art-body figure.lay-w{clear:both}",
    /* Photos : pleine largeur, à droite, à gauche (gardent leur place sur téléphone) */
    ".lay .art-body figure{margin:1.7em 0;text-align:center}",
    ".lay .art-body figure img{width:100%;object-fit:cover;border-radius:14px;box-shadow:0 12px 32px rgba(42,12,7,.16)}",
    ".lay .art-body figure.lay-w img{max-height:520px}",
    ".lay .art-body figcaption{font:italic .86rem/1.4 Georgia,serif;color:#7a6358;margin-top:8px}",
    ".lay .art-body figure.lay-r,.lay .art-body figure.lay-l{width:44%;margin-top:.35em;margin-bottom:.8em}",
    ".lay .art-body figure.lay-r{float:right;margin-left:1.2em;margin-right:0}",
    ".lay .art-body figure.lay-l{float:left;margin-right:1.2em;margin-left:0}",
    ".lay .art-body figure.lay-r img,.lay .art-body figure.lay-l img{aspect-ratio:3/4}",
    ".lay .art-body .fgrid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin:1.7em 0}",
    ".lay .art-body .fgrid.n3{grid-template-columns:repeat(3,1fr)}.lay .art-body .fgrid.n4{grid-template-columns:repeat(2,1fr)}",
    ".lay .art-body .fgrid figure{margin:0}.lay .art-body .fgrid img{aspect-ratio:1/1;height:auto}",
    "@media(max-width:520px){.lay .art-body figure.lay-r,.lay .art-body figure.lay-l{width:46%}.lay .art-body figure.lay-r{margin-left:.9em}.lay .art-body figure.lay-l{margin-right:.9em}.lay .art-body figcaption{font-size:.8rem}}",
    /* En-têtes */
    ".lay-timg img{width:100%;height:clamp(230px,48vw,420px);object-fit:cover;object-position:50% 35%}",
    ".lay-over{position:relative;min-height:clamp(380px,80vw,560px);display:flex;align-items:flex-end;background:var(--br)}",
    ".lay-over>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}",
    ".lay-over::before{content:'';position:absolute;inset:0;background:linear-gradient(180deg,rgba(20,6,3,.05) 30%,rgba(20,6,3,.85));z-index:1}",
    ".lay-over .lay-in{position:relative;z-index:2;padding-bottom:clamp(22px,5vw,40px)}",
    ".lay-over h1{color:#fff}.lay-over .lay-cat{color:#ffd2a6}.lay-over .lay-meta{color:#f3dccb}",
    ".lay-over.noimg{min-height:0}",
    ".lay-plain{text-align:center}.lay-plain .lay-in{margin:0 auto}.lay-plain .lay-meta{justify-content:center}",
    /* 2 · Récit */
    ".lay-recit .art-body{max-width:none;padding-left:0;padding-right:0}",
    ".lay-recit .art-body>:not(.lay-scene){max-width:690px;margin-left:auto;margin-right:auto;padding-left:clamp(18px,5vw,28px);padding-right:clamp(18px,5vw,28px)}",
    ".lay-recit .art-body>blockquote,.lay-recit .art-body>.tip{max-width:634px}",
    ".lay-scene{position:relative;min-height:clamp(380px,90vw,560px);display:flex;align-items:flex-end;padding:clamp(16px,4vw,40px);margin:0 0 4px}",
    ".lay-scene>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}",
    ".lay-scene::before{content:'';position:absolute;inset:0;background:linear-gradient(180deg,rgba(20,6,3,0) 40%,rgba(20,6,3,.5));z-index:1}",
    ".lay-scene.r{justify-content:flex-end}",
    ".lay-card{position:relative;z-index:2;background:rgba(255,255,255,.95);border-radius:18px;padding:clamp(16px,3.5vw,26px);width:min(460px,84%);box-shadow:0 18px 40px rgba(0,0,0,.25);font-size:1rem;line-height:1.65}",
    ".lay-card p{margin:0 0 .7em}.lay-card p:last-child{margin:0}.lay-card h2,.lay-card h3{margin:0 0 .35em!important;font-size:1.3rem!important}",
    ".lay-scap{position:relative;z-index:2;color:#fff;font:italic .9rem Georgia,serif}.lay-card .lay-scap{color:#7a6358;display:block;margin-top:.6em;font-size:.8rem}",
    /* 3 · Carnet */
    ".lay-carnet{background:#f8f1e4}",
    ".lay-carnet .art-body,.lay-carnet .lay-in{background:repeating-linear-gradient(transparent 0 31px,#eadfcb 31px 32px)}",
    ".lay-carnet h1{font-style:italic}",
    ".lay-carnet figure.im{background:#fff;padding:9px 9px 0;box-shadow:0 10px 26px rgba(42,12,7,.22);transform:rotate(var(--rot,-2deg));position:relative}",
    ".lay-carnet figure.im img{border-radius:0;box-shadow:none;aspect-ratio:1/1!important}",
    ".lay-carnet figure.im figcaption{padding:7px 2px 10px;margin:0}",
    ".lay-carnet figure.im::before{content:'';position:absolute;top:-10px;left:50%;width:70px;height:22px;margin-left:-35px;background:rgba(232,131,47,.45);transform:rotate(-4deg)}",
    ".lay-carnet figure.lay-w{max-width:520px;margin-left:auto;margin-right:auto}",
    ".lay-pc{width:min(380px,74%);margin:24px auto 6px;--rot:-2deg}.lay-pc img{aspect-ratio:4/3!important;width:100%;object-fit:cover}",
    ".lay-carnet .fgrid figure.im{transform:rotate(-1.5deg)}.lay-carnet .fgrid figure.im:nth-child(2n){transform:rotate(2deg)}",
    /* 4 · Magazine */
    ".lay-cols{columns:2 260px;column-gap:34px}.lay-cols p{break-inside:avoid-column}",
    ".lay-magazine .art-body{max-width:780px}",
    ".lay-magazine .art-body blockquote{background:none;border:0;border-top:2px solid var(--or);border-bottom:2px solid var(--or);border-radius:0;text-align:center;font-size:clamp(1.25rem,4.4vw,1.8rem);padding:.8em 0}",
    ".lay-magazine .art-body .fgrid.n2{grid-template-columns:1.4fr 1fr}.lay-magazine .art-body .fgrid img{aspect-ratio:auto;height:clamp(180px,40vw,320px);border-radius:6px}",
    ".lay-magazine .art-body figure.lay-w img{border-radius:6px}",
    /* 5 · Nuit */
    ".lay-nuit,.lay-nuit~.art-end{background:#140604;color:#e9dcd2}",
    ".lay-fade{position:relative}.lay-fimg img{width:100%;height:clamp(340px,90vw,560px);object-fit:cover;-webkit-mask-image:linear-gradient(180deg,#000 55%,transparent);mask-image:linear-gradient(180deg,#000 55%,transparent)}",
    ".lay-fimg+.lay-in{margin-top:-110px;position:relative}",
    ".lay-nuit h1{color:#fff}.lay-nuit .lay-cat{color:var(--or)}.lay-nuit .lay-meta{color:#b39a8c}",
    ".lay-nuit .art-body{color:#e9dcd2}.lay-nuit .art-body h2{color:#fff}.lay-nuit .art-body h3{color:#ffd2a6}.lay-nuit .art-body .lead{color:#d9c6b8}.lay-nuit .art-body a{color:#ffb070}",
    ".lay-nuit .art-body figure img{border-radius:4px;box-shadow:0 0 0 1px rgba(232,131,47,.35),0 24px 60px rgba(0,0,0,.6)}",
    ".lay-nuit .art-body figcaption{color:#b39a8c}",
    ".lay-nuit .art-body blockquote{background:rgba(232,131,47,.1);color:#fff}.lay-nuit .art-body .tip{background:rgba(232,131,47,.12);border-color:rgba(232,131,47,.35);color:#f3e6dc}",
    ".lay-nuit~.art-end .art-share a,.lay-nuit~.art-end .art-share button,.lay-nuit~.art-end .art-more button{background:#21100b;color:#f3e6dc;border-color:#4a2a20}",
    /* 6 · Pas à pas */
    ".lay-etapes .lay-in{background:var(--sd);max-width:none;padding-bottom:clamp(18px,4vw,30px)}",
    ".lay-step{margin:0 0 1.8em;clear:both}",
    ".lay-step.hasph{display:grid;grid-template-columns:38% 1fr;gap:clamp(12px,3vw,26px);align-items:start}",
    ".lay-step.hasph.r{grid-template-columns:1fr 38%}.lay-step.hasph.r .lay-sph{order:2}",
    ".lay .art-body .lay-sph{margin:0;position:relative}.lay .art-body .lay-sph img{aspect-ratio:4/5}",
    ".lay-num{display:inline-grid;place-items:center;width:44px;height:44px;border-radius:50%;background:var(--rd);color:#fff;font:700 1.15rem var(--d);box-shadow:0 6px 14px rgba(181,29,39,.35);margin-bottom:6px}",
    ".lay-sph .lay-num{position:absolute;top:-10px;left:-10px;margin:0}",
    ".lay-stx h2,.lay-stx h3{margin-top:0!important}",
    "@media(min-width:701px){.lay-step.hasph{grid-template-columns:30% 1fr}.lay-step.hasph.r{grid-template-columns:1fr 30%}}",
    "@media(max-width:520px){.lay-stx{font-size:.95rem;line-height:1.65}.lay-stx h2{font-size:1.3rem}}",
    /* 7 · Mosaïque */
    ".lay-mgrid img{width:100%;height:clamp(240px,55vw,440px);object-fit:cover}",
    ".lay-mgrid.m3{display:grid;grid-template-columns:2fr 1fr;grid-template-rows:repeat(2,minmax(0,1fr));gap:6px;height:clamp(300px,80vw,520px);overflow:hidden}",
    ".lay-mgrid.m3 img{height:100%;min-height:0}.lay-mgrid.m3 img:first-child{grid-row:1/3}",
    ".lay-mosaique .art-body .fgrid{gap:6px}.lay-mosaique .art-body .fgrid img{border-radius:8px;box-shadow:none}",
    /* 8 · Minimal */
    ".lay-minimal .lay-in{padding-top:clamp(36px,9vw,80px)}",
    ".lay-minimal h1{font-weight:400;letter-spacing:-.01em}.lay-minimal .lay-cat{color:#8a7166;letter-spacing:.22em}",
    ".lay-minimal .art-body{max-width:620px}",
    ".lay-wide{margin:28px 0 0}.lay-wide img{width:100%;height:clamp(230px,56vw,460px);object-fit:cover}",
    ".lay-minimal .art-body figure.lay-w{margin-left:calc(-1*clamp(18px,5vw,28px));margin-right:calc(-1*clamp(18px,5vw,28px))}",
    ".lay-minimal .art-body figure.lay-w img{border-radius:0;box-shadow:none}",
    "@media(min-width:880px){.lay-minimal .art-body figure.lay-w{margin-left:-110px;margin-right:-110px}}",
    /* 9 · Fiche pratique */
    ".lay-grid{display:grid;grid-template-columns:minmax(0,1fr) 240px;gap:28px;align-items:start;max-width:830px;margin:0 auto;padding:0 clamp(18px,4vw,28px)}",
    ".lay-grid .art-body{padding-left:0;padding-right:0;margin:0}",
    ".lay-side{position:sticky;top:16px;margin-top:clamp(18px,4vw,34px);background:var(--sd);border:1px solid #efdcc6;border-radius:18px;padding:18px;font:500 .92rem/1.5 var(--b,Manrope,system-ui,sans-serif)}",
    ".lay-side-t{display:block;font:600 1.1rem var(--d);color:var(--br);margin-bottom:10px}",
    ".lay-side dl{margin:0;display:grid;grid-template-columns:auto 1fr;gap:8px 12px}.lay-side dt{font-weight:700;color:var(--br)}.lay-side dd{margin:0}",
    ".lay-btn{display:block;width:100%;margin-top:14px;border:0;cursor:pointer;background:var(--rd);color:#fff;font:700 .95rem var(--b,sans-serif);padding:13px;border-radius:999px;min-height:46px}",
    "@media(max-width:700px){.lay-grid{grid-template-columns:1fr;gap:0}.lay-side{order:-1;position:relative;top:0}}",
    /* 10 · Arches */
    ".lay-arches{background:linear-gradient(180deg,#fff7ee,#fff 420px)}",
    ".lay-arch{border-radius:999px 999px 18px 18px!important;overflow:hidden;border:5px solid var(--or);box-shadow:0 0 0 5px #fff,0 0 0 7px var(--br)!important;padding:0!important}",
    ".lay .art-body figure.lay-arch img{border-radius:0;box-shadow:none;aspect-ratio:3/4}",
    ".lay .art-body figure.lay-arch figcaption{display:none}",
    ".lay-abig{width:min(400px,76%);aspect-ratio:3/4;margin:22px auto 0}.lay-abig img{width:100%;height:100%;object-fit:cover}",
    ".lay-orn{color:var(--or);letter-spacing:.6em;margin:18px 0 0}",
    ".lay-arches .art-body h3,.lay-arches .art-body h2{color:var(--rd)}",
    "@media(min-width:701px){.lay-arches .art-body figure.lay-r,.lay-arches .art-body figure.lay-l{width:36%}}",
    /* Arches : la photo reste entière (cadrage, format et qualité d'origine) ; l'arche est un dôme posé au-dessus */
    ".lay-arches .lay-arch{border:0!important;border-radius:0!important;box-shadow:none!important;overflow:visible!important;background:none!important;aspect-ratio:auto!important;filter:drop-shadow(0 12px 20px rgba(42,12,7,.16))}",
    ".lay-arches .lay-arch::before{content:'\\2726';display:flex;align-items:center;justify-content:center;aspect-ratio:4/1;background:linear-gradient(180deg,#fff7ee,#fde6cf);color:var(--or);font-size:15px;border:5px solid var(--or);border-bottom:0;border-radius:50% 50% 0 0/100% 100% 0 0;box-sizing:border-box}",
    ".lay-arches .lay-arch img,.lay-arches .art-body figure.lay-arch img,.lay-arches .lay-abig img{display:block;width:100%!important;height:auto!important;aspect-ratio:auto!important;object-fit:contain!important;border:5px solid var(--or);border-top:0;border-radius:0 0 16px 16px!important;box-shadow:none!important;box-sizing:border-box}",
    ".lay-arches .art-body .fgrid img{aspect-ratio:auto!important;height:auto!important}",
    ".lay-arches .art-body .fgrid{align-items:start}",
    ".lay-arches .art-body h2,.lay-arches .art-body h3{clear:both}"
  ].join("\n");

  function css() {
    if (document.getElementById("afa-blog-css")) return;
    var s = document.createElement("style"); s.id = "afa-blog-css"; s.textContent = CSS; document.head.appendChild(s);
  }
  window.AFABlog = { LAYOUTS: LAYOUTS, md: md, render: render, enhance: enhance, css: css };
  css();
})();
