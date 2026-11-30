# Site AFA TOURS : comment le modifier avec Claude

Le site public (`index.html`) est GÉNÉRÉ. Ne pas le modifier à la main.
- Sources : dossier `tools/` (`gen.js`, `prod.js`, `engine.js`, `extra*.js`, `en.json`).
- Reconstruire : copier `tools/` dans un dossier de travail, puis `node gen.js && node prod.js` ; `prod.js` écrit `index.html` (ajuster `ROOT` si besoin).
- Textes anglais : toute phrase française visible doit avoir sa traduction dans `tools/en.json` ET dans `window.__EN` d'`index.html` (pages de réservation : `afa-i18n.js`). Avant chaque commit : `python3 tools/check-english.py` doit afficher « OK » (exceptions voulues : `tools/en-allow.txt`).
- Filet de sécurité : `afa-autotr.js` traduit en ligne toute phrase française oubliée (serveur `translate` avec cache `i18n_cache`, sinon traduction depuis le navigateur). Il ne remplace pas une vraie traduction dans le dictionnaire.
- Langue par défaut : français pour les navigateurs en français, anglais pour tous les autres pays (jamais pour les robots de Google).
- Pages du site : `extra9.js` (4 pages : Voyager, S'inspirer, Pratique, AFA Tours + barre fixe).
- Admin : `admin.html`, `admin*.js` (modifiables directement). PDF : `afa-pdf.js` (+ `vendor/jspdf.umd.min.js`). Proposition client : `proposition.html`.
- Base : Supabase (projet AFA-TOURS-PRODUCTION). Contenu (circuits, prix, partenaires, blog) : se modifie dans l'admin, sans Claude.
- Après modification : tester, `git commit`, `git push origin main` (GitHub Pages publie en 1 à 2 minutes).
