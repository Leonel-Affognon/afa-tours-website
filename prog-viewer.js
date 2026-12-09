/* Visionneuse du programme officiel Vodun Days 2027 : s'ouvre dans une fenêtre sur la même page.
   Le PDF est affiché page par page (fonctionne sur iPhone et Android). */
(function () {
  var PDF_REL = 'docs/programme-vodun-days-2027.pdf';
  var WORKER_NAME = 'pdf.worker.min.js';
  var me = document.currentScript ? document.currentScript.src : '';
  var ROOT = me ? me.replace(/prog-viewer\.js.*$/, '') : '';
  var dlg = null, loaded = null, busy = 0;
  function ROOT_VENDOR() { return ROOT + 'vendor/'; }

  var css = '.prog-link{display:inline;background:none!important;border:0!important;padding:0!important;margin:0;font:inherit;font-weight:700;color:var(--red,#B51D27);text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:4px;cursor:pointer;border-radius:0!important;min-height:0!important;box-shadow:none!important;text-align:left}' +
    '.agsec .prog-link,.dark .prog-link{color:#F6B26B!important}' +
    '.prog-line{margin:10px 0 14px}.prog-line .prog-link{font-size:1.05rem}' +
    '.prog-dlg{border:0;padding:0;margin:auto;width:min(960px,96vw);height:min(92vh,920px);max-width:none;max-height:none;border-radius:14px;overflow:hidden;background:#2A0C07;color:#fff;display:none}' +
    '.prog-dlg[open]{display:flex;flex-direction:column}.prog-dlg::backdrop{background:rgba(20,6,3,.72)}' +
    '.prog-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px 8px 14px;flex:0 0 auto}' +
    '.prog-t{font-size:.95rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}' +
    '.prog-x{background:none;border:0;color:#fff;font-size:30px;line-height:1;cursor:pointer;padding:0 6px;min-width:44px;min-height:44px;flex:0 0 auto}' +
    '.prog-pages{flex:1 1 auto;overflow:auto;-webkit-overflow-scrolling:touch;background:#5a3a30;padding:8px;text-align:center}' +
    '.prog-pages canvas{display:block;width:100%;height:auto;margin:0 auto 10px;background:#fff;border-radius:4px}' +
    '.prog-msg{color:#fff;padding:20px;text-align:center}' +
    '@media (max-width:700px){.prog-dlg{width:100vw;height:100dvh;border-radius:0}}';

  function style() {
    var st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);
  }

  function build() {
    if (dlg) return dlg;
    style();
    dlg = document.createElement('dialog');
    dlg.className = 'prog-dlg';
    dlg.setAttribute('aria-label', 'Programme officiel Vodun Days 2027');
    dlg.innerHTML = '<div class="prog-bar"><b class="prog-t"></b><button type="button" class="prog-x" aria-label="Fermer">&times;</button></div><div class="prog-pages"></div>';
    document.body.appendChild(dlg);
    dlg.querySelector('.prog-x').addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', function () { dlg.querySelector('.prog-pages').innerHTML = ''; });
    return dlg;
  }

  function loadPdfJs() {
    if (loaded) return loaded;
    loaded = new Promise(function (ok, ko) {
      if (window.pdfjsLib) return ok(window.pdfjsLib);
      var s = document.createElement('script');
      s.src = ROOT_VENDOR() + 'pdf.min.js';
      s.onload = function () {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = ROOT_VENDOR() + WORKER_NAME;
        ok(window.pdfjsLib);
      };
      s.onerror = ko;
      document.head.appendChild(s);
    });
    return loaded;
  }

  function render(url) {
    var d = build();
    var pages = d.querySelector('.prog-pages');
    pages.innerHTML = '<p class="prog-msg">…</p>';
    if (!d.open) d.showModal();
    var token = ++busy;
    loadPdfJs().then(function (lib) {
      return lib.getDocument(url).promise;
    }).then(function (pdf) {
      if (token !== busy) return;
      pages.innerHTML = '';
      var width = Math.min(pages.clientWidth - 16, 900);
      var n = pdf.numPages, chain = Promise.resolve();
      for (var i = 1; i <= n; i++) {
        (function (num) {
          chain = chain.then(function () {
            return pdf.getPage(num).then(function (page) {
              if (token !== busy) return;
              var vp1 = page.getViewport({ scale: 1 });
              var scale = (width / vp1.width) * Math.min(window.devicePixelRatio || 1, 2);
              var vp = page.getViewport({ scale: scale });
              var c = document.createElement('canvas');
              c.width = Math.floor(vp.width);
              c.height = Math.floor(vp.height);
              c.style.width = Math.floor(vp.width / (scale / (width / vp1.width))) + 'px';
              pages.appendChild(c);
              return page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
            });
          });
        })(i);
      }
    }).catch(function () {
      // Repli : ouverture du PDF dans un nouvel onglet si la visionneuse ne charge pas.
      d.close();
      window.open(url, '_blank', 'noopener');
    });
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-prog-open],[data-prog]');
    if (!b) return;
    e.preventDefault();
    var url = b.getAttribute('data-prog') || (ROOT + PDF_REL);
    if (!window.HTMLDialogElement) { window.open(url, '_blank', 'noopener'); return; }
    build().querySelector('.prog-t').textContent = b.getAttribute('data-title') || 'Programme officiel Vodun Days 2027';
    render(url);
  });
})();
