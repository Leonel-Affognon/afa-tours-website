/* AFA Tours — photos légères et adaptées à chaque appareil (téléphone, tablette, ordinateur).
   Fichier généré par tools/optimize-images.py : ne pas modifier à la main.
   Chaque photo du site (img/…jpg) existe en WebP en plusieurs tailles (img/opt/).
   Ce script remplace automatiquement la photo par la taille juste nécessaire pour l'écran
   (largeur affichée × densité de l'écran : iPhone/Android Retina inclus). Les JPG d'origine
   restent sur le serveur et servent de repli si le navigateur ne lit pas le WebP. */
/* Protection des photos : pas de « Enregistrer l'image » (clic droit, appui long, glisser) sur le site.
   Les visiteurs peuvent toujours télécharger les photos de la galerie avec le bouton « Télécharger »
   (photos filigranées, avec la signature AFA Tours). */
(function () {
  "use strict";
  if (/admin\.html$/.test(location.pathname)) return;
  try {
    var st = document.createElement("style");
    st.textContent = "img,picture,video{-webkit-touch-callout:none;-webkit-user-drag:none;user-select:none;-webkit-user-select:none}" +
      ".lb-dl{display:inline-flex;align-items:center;justify-content:center;font-size:1.15rem;line-height:1;cursor:pointer}";
    (document.head || document.documentElement).appendChild(st);
  } catch (e) {}
  var isMedia = function (t) { return t && t.closest && t.closest("img,picture,video"); };
  document.addEventListener("contextmenu", function (e) {
    if (isMedia(e.target) && !e.target.closest("[data-afa-save]")) e.preventDefault();
  }, true);
  document.addEventListener("dragstart", function (e) { if (isMedia(e.target)) e.preventDefault(); }, true);

  var en = function () { return document.documentElement.classList.contains("en") || /^en/i.test(document.documentElement.lang || ""); };
  function label(b) {
    var t = en() ? "Download" : "Télécharger";
    b.textContent = "⬇"; b.title = t; b.setAttribute("aria-label", en() ? "Download this photo" : "Télécharger cette photo");
  }
  function current() {
    var box = document.getElementById("lbimg"); if (!box) return null;
    var m = box.querySelector("video") || box.querySelector("img"); if (!m) return null;
    var src = m.getAttribute("src") || m.currentSrc; if (!src) return null;
    return { url: new URL(src, location.href).href, video: m.tagName === "VIDEO", title: (document.getElementById("lbcap") || {}).textContent || "" };
  }
  function save(b) {
    var c = current(); if (!c) return;
    var name = "AFA-Tours-" + (c.title.replace(/\s*\(\d+\/\d+\)\s*$/, "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "photo");
    var ext = (c.url.split("?")[0].match(/\.(jpe?g|png|webp|mp4|mov|webm)$/i) || [, c.video ? "mp4" : "jpg"])[1];
    b.disabled = true;
    fetch(c.url, { mode: "cors" }).then(function (r) { if (!r.ok) throw 0; return r.blob(); }).then(function (blob) {
      var a = document.createElement("a"), u = URL.createObjectURL(blob);
      a.href = u; a.download = name + "." + ext.toLowerCase(); document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
    }).catch(function () { window.open(c.url, "_blank", "noopener"); }).then(function () { b.disabled = false; });
  }
  function addButton() {
    var x = document.getElementById("lbx"); if (!x || document.getElementById("lbdl")) return;
    var b = document.createElement("button"); b.id = "lbdl"; b.type = "button"; b.className = "lb-dl"; label(b);
    b.addEventListener("click", function () { save(b); });
    x.parentNode.insertBefore(b, x);
    new MutationObserver(function () { label(b); }).observe(document.documentElement, { attributes: true, attributeFilter: ["class", "lang"] });
  }
  function addRights() {
    var end = document.querySelector("footer .end > span"); if (!end || document.getElementById("afaRights")) return;
    var a = document.createElement("a"); a.id = "afaRights"; a.style.color = "inherit";
    var set = function () { a.textContent = en() ? "Photo rights" : "Droits des photos"; a.href = "droits-photos.html?lang=" + (en() ? "en" : "fr"); };
    set(); end.appendChild(document.createTextNode(" · ")); end.appendChild(a);
    new MutationObserver(set).observe(document.documentElement, { attributes: true, attributeFilter: ["class", "lang"] });
  }
  function init() { addButton(); addRights(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
(function () {
  "use strict";
  var M = {"img/equipe-ferdinand.jpg":{"w":600,"h":600,"v":[480,800],"s":"24e044c2b150","q":"w2400-q82-86"},"img/equipe-leonel.jpg":{"w":600,"h":600,"v":[480,800],"s":"56143d64df74","q":"w2400-q82-86"},"img/og-afa-tours-v2.jpg":{"w":1200,"h":630,"v":[480,800,1200],"s":"dc92a508618c","q":"w2400-q82-86"},"img/og-afa-tours.jpg":{"w":1200,"h":630,"v":[480,800,1200],"s":"3804ee55dce1","q":"w2400-q82-86"},"img/photos/adjarra-poterie.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"564d060a1e7a","q":"w2400-q82-86"},"img/photos/adjarra-riviere-canal.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"0337fe8dc9f1","q":"w2400-q82-86"},"img/photos/adjarra-riviere-poissons.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"0624c730b5b1","q":"w2400-q82-86"},"img/photos/adjarra-tissage.jpg":{"w":844,"h":1500,"v":[480,800,1200],"s":"4d74cbae2503","q":"w2400-q82-86"},"img/photos/adjarra-vannerie.jpg":{"w":844,"h":1500,"v":[480,800,1200],"s":"edb179a8f2c1","q":"w2400-q82-86"},"img/photos/aguegues-galettes-assiette.jpg":{"w":960,"h":1280,"v":[480,800,1200],"s":"96aee3c3e4d8","q":"w2400-q82-86"},"img/photos/aguegues-galettes-degustation-groupe.jpg":{"w":1280,"h":960,"v":[480,800,1200,1600],"s":"bbd7531ae3bd","q":"w2400-q82-86"},"img/photos/aguegues-galettes-degustation.jpg":{"w":960,"h":1280,"v":[480,800,1200],"s":"10af4e11a421","q":"w2400-q82-86"},"img/photos/aguegues-galettes-pause.jpg":{"w":1280,"h":960,"v":[480,800,1200,1600],"s":"95d1f02442f2","q":"w2400-q82-86"},"img/photos/aguegues-galettes-pirogue.jpg":{"w":960,"h":1280,"v":[480,800,1200],"s":"bdea4382f8b3","q":"w2400-q82-86"},"img/photos/aguegues-galettes-preparation.jpg":{"w":960,"h":540,"v":[480,800,1200],"s":"c51af467a4b7","q":"w2400-q82-86"},"img/photos/egungun-danse.jpg":{"w":640,"h":800,"v":[480,800],"s":"eff50332a530","q":"w2400-q82-86"},"img/photos/ouidah-groupe-arbre.jpg":{"w":1500,"h":1125,"v":[480,800,1200,1600],"s":"431631844909","q":"w2400-q82-86"},"img/photos/ouidah-guide-groupe.jpg":{"w":1500,"h":1125,"v":[480,800,1200,1600],"s":"497eb0a5a24b","q":"w2400-q82-86"},"img/photos/ouidah-kpasse-arbre.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"b911c5f747d2","q":"w2400-q82-86"},"img/photos/ouidah-kpasse-offrande.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"fac163132368","q":"w2400-q82-86"},"img/photos/ouidah-kpasse-tissu.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"f51d0ff79167","q":"w2400-q82-86"},"img/photos/ouidah-kpasse-visite.jpg":{"w":1500,"h":1125,"v":[480,800,1200,1600],"s":"fecb9d81610d","q":"w2400-q82-86"},"img/photos/ouidah-legba.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"0cb58de214a4","q":"w2400-q82-86"},"img/photos/ouidah-porte-groupe.jpg":{"w":1500,"h":1125,"v":[480,800,1200,1600],"s":"cc80785c9ef7","q":"w2400-q82-86"},"img/photos/ouidah-porte-portrait.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"c028e455b8dc","q":"w2400-q82-86"},"img/photos/ouidah-porte-sable.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"ffd46f865ae0","q":"w2400-q82-86"},"img/photos/ouidah-python-1.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"f435dacb0b0e","q":"w2400-q82-86"},"img/photos/ouidah-python-2.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"4d2577f9673c","q":"w2400-q82-86"},"img/photos/ouidah-python-3.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"cb6be695d794","q":"w2400-q82-86"},"img/photos/ouidah-python-4.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"6a81697cb9f6","q":"w2400-q82-86"},"img/photos/ouidah-python-5.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"5591dd26a91c","q":"w2400-q82-86"},"img/photos/ouidah-python-fosse.jpg":{"w":1500,"h":1125,"v":[480,800,1200,1600],"s":"e9ece7124261","q":"w2400-q82-86"},"img/photos/ouidah-temple-pythons.jpg":{"w":1500,"h":1125,"v":[480,800,1200,1600],"s":"f6adb63410a0","q":"w2400-q82-86"},"img/photos/ouidah-vers-la-porte.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"7359b2622e8e","q":"w2400-q82-86"},"img/photos/portonovo-afrobresil-arche.jpg":{"w":960,"h":720,"v":[480,800,1200],"s":"f01a017efce2","q":"w2400-q82-86"},"img/photos/portonovo-afrobresil-chapiteau.jpg":{"w":960,"h":720,"v":[480,800,1200],"s":"d17e1d101012","q":"w2400-q82-86"},"img/photos/portonovo-afrobresil-pilastre.jpg":{"w":720,"h":960,"v":[480,800],"s":"b89b3e5349fb","q":"w2400-q82-86"},"img/photos/portonovo-afrobresil-portail.jpg":{"w":960,"h":720,"v":[480,800,1200],"s":"978706ed37de","q":"w2400-q82-86"},"img/photos/portonovo-afrobresil-ruines.jpg":{"w":720,"h":960,"v":[480,800],"s":"dae9808f68d7","q":"w2400-q82-86"},"img/photos/portonovo-afrobresil-sobrado-angle.jpg":{"w":960,"h":720,"v":[480,800,1200],"s":"e47b3b0118e8","q":"w2400-q82-86"},"img/photos/portonovo-afrobresil-sobrado.jpg":{"w":960,"h":720,"v":[480,800,1200],"s":"6fc2d7c208a9","q":"w2400-q82-86"},"img/photos/portonovo-mosquee.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"23353d0c42f5","q":"w2400-q82-86"},"img/photos/portonovo-zangbeto-temple.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"fb624c4df38a","q":"w2400-q82-86"},"img/photos/portonovo-zangbeto.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"83aa0184f9fb","q":"w2400-q82-86"},"img/photos/riviere-noire-pirogue.jpg":{"w":999,"h":1500,"v":[480,800,1200],"s":"76622b66d59b","q":"w2400-q82-86"},"img/photos/voyage-bas-relief.jpg":{"w":1500,"h":1340,"v":[480,800,1200,1600],"s":"5d37fbee441d","q":"w2400-q82-86"},"img/photos/voyage-guide-graines.jpg":{"w":1500,"h":1125,"v":[480,800,1200,1600],"s":"2d70ed45aa07","q":"w2400-q82-86"},"img/photos/voyage-selfie.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"cd7bac012754","q":"w2400-q82-86"},"img/photos/voyage-village-enfants.jpg":{"w":1125,"h":1500,"v":[480,800,1200],"s":"baf4f0bccdab","q":"w2400-q82-86"}};
  // Photos envoyées depuis l'admin : adresse -> [id, largeur, hauteur, tailles]
  var R = {"https://lyynaepphjrszkpcytgl.supabase.co/storage/v1/object/public/afa-public-media/site/54529002-0a03-4203-8a59-6e3c49ac4070.jpg":["739c9ebbe989df",715,563,[480,800]],"https://lyynaepphjrszkpcytgl.supabase.co/storage/v1/object/public/afa-public-media/site/df1c9837-d41f-48de-8baa-f7aff2f171ec.jpg":["faa0d278d82924",1050,1400,[480,800,1200]],"https://lyynaepphjrszkpcytgl.supabase.co/storage/v1/object/public/afa-public-media/visitor/151330cc-980a-4687-b0b1-18ebf98fe71a.jpeg":["1182d2a929b91e",1800,2400,[480,800,1200,1600,2000]],"https://lyynaepphjrszkpcytgl.supabase.co/storage/v1/object/public/afa-public-media/visitor/391454f8-5b52-43c8-8f00-e0c40c2b9cb0.jpeg":["0b02edee5f425a",1800,2400,[480,800,1200,1600,2000]],"https://lyynaepphjrszkpcytgl.supabase.co/storage/v1/object/public/afa-public-media/visitor/3c5a6a31-415e-468a-9303-fe7fb7b22375.jpeg":["7fd11a8d1acc93",1800,2400,[480,800,1200,1600,2000]],"https://lyynaepphjrszkpcytgl.supabase.co/storage/v1/object/public/afa-public-media/visitor/6dedf1f8-6c96-4876-9f50-e88d336a6e35.jpeg":["cf49c46a1a13ec",2400,1800,[480,800,1200,1600,2000,2400]],"https://lyynaepphjrszkpcytgl.supabase.co/storage/v1/object/public/afa-public-media/visitor/baeb134c-dfe6-48ab-8c92-ceda940bde19.jpeg":["6f355ea0df1fcd",1800,2400,[480,800,1200,1600,2000]],"https://lyynaepphjrszkpcytgl.supabase.co/storage/v1/object/public/afa-public-media/visitor/f14ff10c-c1d2-4695-92ba-eda4837862a7.jpeg":["dde48b176e28cc",1350,2400,[480,800,1200,1600]]};
  var ROOT = "";
  try { ROOT = document.currentScript.src.replace(/afa-img\.js(\?.*)?$/, ""); } catch (e) {}
  var webp = false;
  try { webp = document.createElement("canvas").toDataURL("image/webp").indexOf("data:image/webp") === 0; } catch (e) {}
  if (!webp) return;
  // Densité d'écran plafonnée à 2 : au-delà (iPhone Pro, Android haut de gamme), l'œil ne voit
  // aucune différence sur une photo, mais le poids triple.
  var DPR = Math.min(window.devicePixelRatio || 1, 2);

  function key(u) {
    var m = String(u || "").replace(/^\.\//, "");
    var i = m.indexOf("img/");
    if (i < 0) return null;
    var base = m.slice(0, i);
    if (base && !/^(https?:\/\/[^/]*(github\.io|afatours\.com)\/?(afa-tours-website\/)?|\.\.\/|\/)$/i.test(base)) return null;
    m = m.slice(i).split(/[?#]/)[0];
    return M[m] ? m : null;
  }
  function pick(k, need) {
    var v = M[k].v, w = v[v.length - 1];
    for (var i = 0; i < v.length; i++) if (v[i] >= need) { w = v[i]; break; }
    return w;
  }
  function rpick(r, need) {
    var v = r[3], w = v[v.length - 1];
    for (var i = 0; i < v.length; i++) if (v[i] >= need) { w = v[i]; break; }
    return w;
  }
  function file(k, w, prefix) {
    return (prefix || "") + "img/opt/" + k.split("/").pop().replace(/\.jpe?g$/i, "") + "-" + w + ".webp";
  }
  function prefixOf(u) { var i = u.indexOf("img/"); return i > 0 ? u.slice(0, i) : ""; }
  // Le navigateur multiplie « sizes » par la vraie densité de l'écran (3 sur iPhone) :
  // on lui donne une valeur réduite pour qu'il choisisse comme nous (densité plafonnée à 2).
  var REAL = window.devicePixelRatio || 1;
  function css(px) { return Math.max(1, Math.ceil(px / REAL)); }
  function width(el) {
    var w = 0;
    try { w = el.getBoundingClientRect().width; } catch (e) {}
    if (!w || w < 24) return 0; // pas encore affiché : on mesurera quand il apparaîtra
    return Math.ceil(w * DPR);
  }
  function wix(u, need, el) { // photos hébergées chez Wix : on demande la bonne largeur
    var m = u.match(/\/v1\/fill\/w_(\d+)(%2C|,)h_(\d+)/);
    if (!m) return null;
    var w = +m[1], h = +m[3], first = !el.dataset.afaMax;
    if (first) { el.dataset.afaMax = w; el.dataset.afaRatio = h / w; }
    var t = Math.min(+el.dataset.afaMax, Math.max(480, Math.ceil(need / 160) * 160));
    if (t === w || (!first && t < w)) return null;
    return u.replace(m[0], "/v1/fill/w_" + t + m[2] + "h_" + Math.max(1, Math.round(t * el.dataset.afaRatio)));
  }
  function unsplash(u, need) { return u.replace(/([?&])w=\d+/, "$1w=" + need); }
  var OPT = {};
  for (var kk in M) OPT[kk.split("/").pop().replace(/\.jpe?g$/i, "")] = kk;
  function better(u, el) {
    if (!u) return null;
    var need = width(el);
    if (!need) { watch(el); need = 480; }
    var ro = u.match(/img\/opt\/r\/([0-9a-f]+)-(\d+)\.webp$/);
    if (ro) {
      for (var ru in R) if (R[ru][0] === ro[1]) { var rw = rpick(R[ru], need); return rw > +ro[2] ? u.replace(/-\d+\.webp$/, "-" + rw + ".webp") : null; }
      return null;
    }
    var o = u.match(/^(.*?)img\/opt\/([\w-]+)-(\d+)\.webp$/);
    if (o) { // déjà optimisée : on monte en taille seulement si l'écran le demande
      var ok = OPT[o[2]];
      if (!ok) return null;
      var nw = pick(ok, need);
      return nw > +o[3] ? file(ok, nw, o[1]) : null;
    }
    var k = key(u);
    if (k) return file(k, pick(k, need), prefixOf(u.replace(/^\.\//, "")));
    var r = R[u.split("?")[0]];
    if (r && ROOT) return ROOT + "img/opt/r/" + r[0] + "-" + rpick(r, need) + ".webp";
    if (/static\.wixstatic\.com\/media\/.+\/v1\/fill\//.test(u)) return wix(u, need, el);
    if (/images\.unsplash\.com\//.test(u) && /[?&]w=\d+/.test(u)) { var y = unsplash(u, Math.max(480, Math.ceil(need / 160) * 160)); return y !== u ? y : null; }
    return null;
  }
  function img(el) {
    if (el.dataset.afaImg) return;
    var ss = el.getAttribute("srcset");
    if (ss && ss.indexOf("img/opt/") >= 0) { // pages déjà prêtes (circuits, blog) : même plafond de densité
      el.dataset.afaImg = "1";
      var w0 = width(el);
      if (w0) el.sizes = css(w0) + "px"; else { el.sizes = css(360 * DPR) + "px"; watch(el); }
      return;
    }
    var src = el.getAttribute("src");
    var k = key(src);
    if (k) {
      el.dataset.afaImg = "1";
      var pre = prefixOf(src.replace(/^\.\//, ""));
      el.srcset = M[k].v.map(function (w) { return file(k, w, pre) + " " + Math.min(w, M[k].w) + "w"; }).join(", ");
      var cw = width(el);
      if (cw) el.sizes = css(cw) + "px"; else { el.sizes = css(240 * DPR) + "px"; watch(el); }
      if (!el.getAttribute("width")) { el.setAttribute("width", M[k].w); el.setAttribute("height", M[k].h); }
    } else {
      var b = better(src, el);
      if (!b) return;
      el.dataset.afaImg = "1";
      el.src = b;
    }
    if (!el.getAttribute("decoding")) el.decoding = "async";
    if (!el.getAttribute("loading")) {
      try { if (el.getBoundingClientRect().top > (window.innerHeight || 800) * 1.5) el.loading = "lazy"; } catch (e) {}
    }
  }
  function bg(el) {
    var st = el.getAttribute("style");
    if (!st || st.indexOf("url(") < 0) return;
    var changed = st.replace(/url\((["']|&quot;)?([^"')]+?)\1?\)/g, function (all, q, u) {
      var b = better(u, el);
      return b ? "url(" + (q === "&quot;" ? '"' : (q || "")) + b + (q === "&quot;" ? '"' : (q || "")) + ")" : all;
    });
    if (changed !== st) el.setAttribute("style", changed);
  }
  // Mesure différée : quand la photo approche de l'écran, on connaît sa vraie taille.
  var io = "IntersectionObserver" in window ? new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (!e.isIntersecting) return;
      io.unobserve(e.target);
      refresh(e.target);
    });
  }, { rootMargin: "600px 0px" }) : null;
  function watch(el) { if (io && !el.__afaW && (el.__afaN = (el.__afaN || 0) + 1) < 6) { el.__afaW = 1; io.observe(el); } }
  function refresh(el) {
    el.__afaW = 0;
    if (el.tagName === "IMG") {
      var cw = width(el);
      if (el.srcset && cw) { var s2 = css(cw) + "px"; if (el.sizes !== s2 && parseInt(s2) > parseInt(el.sizes || 0)) el.sizes = s2; }
      else if (!el.srcset) { var b = better(el.getAttribute("src"), el); if (b) el.src = b; }
    } else bg(el);
  }
  function scan(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.tagName === "IMG") img(root);
    else if (root.hasAttribute("style")) bg(root);
    var list = root.querySelectorAll ? root.querySelectorAll("img,[style*='url(']") : [];
    for (var i = 0; i < list.length; i++) list[i].tagName === "IMG" ? img(list[i]) : bg(list[i]);
  }
  var mo = new MutationObserver(function (recs) {
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (r.type === "childList") for (var j = 0; j < r.addedNodes.length; j++) scan(r.addedNodes[j]);
      else if (r.attributeName === "src" && r.target.tagName === "IMG") { delete r.target.dataset.afaImg; r.target.removeAttribute("srcset"); img(r.target); }
      else if (r.attributeName === "style") bg(r.target);
    }
  });
  mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["src", "style"] });
  if (document.readyState !== "loading") scan(document.body);
  else document.addEventListener("DOMContentLoaded", function () { scan(document.body); });
  window.AFA_IMG = { manifest: M, best: better };
})();
