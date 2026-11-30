/* AFA TOURS : filet de sécurité de la traduction anglaise.
   Quand un visiteur lit le site en anglais, toute phrase française restée sans traduction
   (nouveau texte ajouté dans le code, contenu de l'admin pas encore traduit, légende de
   photo…) est traduite automatiquement :
   1. par le serveur AFA Tours (fonction « translate ») qui garde chaque traduction : elle
      n'est faite qu'une fois, puis servie instantanément à tous les visiteurs ;
   2. si le serveur ne répond pas, directement depuis le navigateur du visiteur
      (Google Traduction, puis MyMemory) : aucune limite qui bloque le site.
   Les traductions sont aussi gardées dans le navigateur (affichage immédiat à la visite suivante).
   Utilisation : AFA_AT.get(texte) → traduction ou "" ; AFA_AT.want(texte) → demande la traduction ;
   AFA_AT.onUpdate(fonction) → appelée quand de nouvelles traductions arrivent ;
   AFA_AT.looksFrench(texte) → vrai si le texte semble français. */
(function () {
  if (window.AFA_AT) return;
  var EP = "https://lyynaepphjrszkpcytgl.supabase.co/functions/v1/translate";
  var PK = "sb_publishable_2DA0GRjPsS36TcShJuve8A_txGFGO35";
  var LS = "afa_at1";
  var C = {};
  try { C = JSON.parse(localStorage.getItem(LS) || "{}") || {}; } catch (e) { C = {}; }
  var queue = {}, pending = {}, failed = {}, subs = [], timer = null;

  var FRW = /(^|[^\wÀ-ÿ’'])(le|la|les|de|des|du|une|un|et|est|sont|pour|avec|vous|votre|vos|nos|notre|sur|dans|aux|au|pas|ce|cette|ces|qui|que|nous|par|plus|sans|tout|tous|toutes|jours?|voir|réserver|réservez|demande|ici|chez|très|aussi|entre|depuis|mais|ou|où|il|elle|ils|leur|leurs|son|sa|ses|mon|ma|mes|je|j’|l’|d’|c’est|qu’|n’|s’)(?=$|[^\wÀ-ÿ])/gi;
  var ENW = /\b(the|and|your|with|for|you|our|is|are|of|to|in|this|book|tour|tours|day|days|see|from|at|by|on|we|it|all|more|about)\b/gi;
  var ACC = /[àâçéèêëîïôûùüÿœæ]/i;
  var LINK = /(^|\s)(de|du|des|la|le|les|d’|l’|et|à|au|aux|en|&|·|–|—|-)(?=\s|$)/gi;

  function properOnly(s) {
    var words = s.replace(LINK, " ").split(/[\s·,–—\-\/()|:]+/).filter(Boolean);
    return words.length > 0 && words.length <= 6 && words.every(function (w) { return /^[A-ZÀ-Ý0-9+]/.test(w); });
  }
  function looksFrench(s) {
    s = String(s || "").trim();
    if (s.length < 3 || s.length > 3000) return false;
    if (!/[A-Za-zÀ-ÿ]{2}/.test(s)) return false;
    if (/^(https?:|www\.|[\w.+-]+@[\w-]+\.)/i.test(s)) return false;
    var f = (s.match(FRW) || []).length, e = (s.match(ENW) || []).length;
    if (f === 0 && !ACC.test(s)) return false;
    if (e > f) return false;
    if (properOnly(s)) return false;
    return true;
  }
  function save() {
    try {
      var keys = Object.keys(C);
      if (keys.length > 2000) keys.slice(0, keys.length - 2000).forEach(function (k) { delete C[k]; });
      localStorage.setItem(LS, JSON.stringify(C));
    } catch (e) { /* stockage plein ou bloqué : on continue sans */ }
  }
  function notify() { subs.forEach(function (f) { try { f(); } catch (e) { } }); }

  /* corrections du vocabulaire AFA Tours pour les traducteurs gratuits du navigateur */
  var FIX = [[/\bVoodoo\b/g, "Vodun"], [/\bvoodoo\b/g, "vodun"], [/\bSlave Road\b/gi, "Slave Route"], [/\bbasketry\b/gi, "basket weaving"],
    [/\bTemple of (the )?Pythons\b/g, "Python Temple"], [/\bdugout canoes?\b/gi, "pirogue"], [/\btravellers\b/g, "travelers"], [/\bprogramme\b/g, "program"]];
  function fix(t) { FIX.forEach(function (p) { t = t.replace(p[0], p[1]); }); return t; }
  function timeout(ms) { var c = new AbortController(); setTimeout(function () { c.abort(); }, ms); return c.signal; }

  function viaGoogle(s) {
    return fetch("https://translate.googleapis.com/translate_a/single?client=gtx&dt=t&sl=fr&tl=en&q=" + encodeURIComponent(s.slice(0, 1800)), { signal: timeout(9000) })
      .then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (j) { var t = (j && j[0] || []).map(function (p) { return p && p[0] || ""; }).join(""); if (!t) throw 0; return t; });
  }
  function viaMyMemory(s) {
    return fetch("https://api.mymemory.translated.net/get?langpair=fr|en&q=" + encodeURIComponent(s.slice(0, 480)), { signal: timeout(9000) })
      .then(function (r) { return r.json(); })
      .then(function (j) { var t = j && j.responseData && j.responseData.translatedText; if (!t || /MYMEMORY WARNING|INVALID|QUERY LENGTH|&#\d+;/i.test(t)) throw 0; return t; });
  }
  function inBrowser(s) {
    // garde les retours à la ligne : une ligne à la fois
    var lines = s.split("\n");
    return Promise.all(lines.map(function (l) {
      if (!l.trim() || !/[A-Za-zÀ-ÿ]{2}/.test(l)) return l;
      return viaGoogle(l).catch(function () { return viaMyMemory(l); });
    })).then(function (a) { return fix(a.join("\n")); });
  }

  function flush() {
    timer = null;
    var list = Object.keys(queue).slice(0, 40);
    list.forEach(function (s) { delete queue[s]; pending[s] = 1; });
    if (!list.length) return;
    fetch(EP, {
      method: "POST",
      headers: { "content-type": "application/json", "apikey": PK, "authorization": "Bearer " + PK },
      body: JSON.stringify({ strings: list, to: "en" }),
      signal: timeout(25000)
    })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .catch(function () { return {}; })
      .then(function (j) {
        var tr = (j && j.translations) || {}, left = [];
        list.forEach(function (s) { if (typeof tr[s] === "string" && tr[s].trim()) C[s] = tr[s]; else left.push(s); });
        save(); notify();
        // ce que le serveur n'a pas pu traduire : le navigateur du visiteur s'en charge
        var i = 0;
        function next() {
          if (i >= left.length) { save(); notify(); return; }
          var s = left[i++];
          inBrowser(s).then(function (t) { C[s] = t; }).catch(function () { failed[s] = Date.now(); })
            .then(function () { delete pending[s]; if (i % 5 === 0) { save(); notify(); } next(); });
        }
        list.forEach(function (s) { if (C[s]) delete pending[s]; });
        next(); next(); next();
      });
    if (Object.keys(queue).length) timer = setTimeout(flush, 300);
  }

  window.AFA_AT = {
    looksFrench: looksFrench,
    get: function (s) { s = String(s || "").trim(); return C[s] || ""; },
    want: function (s) {
      s = String(s || "").trim();
      if (!s || C[s] || pending[s] || queue[s]) return;
      if (failed[s] && Date.now() - failed[s] < 60000) return;
      if (!looksFrench(s)) return;
      queue[s] = 1;
      if (!timer) timer = setTimeout(flush, 250);
    },
    onUpdate: function (f) { if (typeof f === "function") subs.push(f); }
  };
})();
