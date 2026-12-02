# Site AFA TOURS : comment le modifier avec Claude

Le site public (`index.html`) est GÉNÉRÉ par `tools/seo-build.py`, lancé chaque heure par le robot GitHub « AFA référencement » (`.github/workflows/seo-refresh.yml`). Ne pas le modifier à la main : les changements seraient écrasés ou divergeraient.
- Source des données : Supabase (contenu publié dans l'admin), copie locale `tools/seo-data.json`. L'ordre du fichier est stable : à `sort` égal, l'ordre existant est conservé.
- Reconstruire en local : `python3 tools/seo-build.py` (hors ligne, il utilise `tools/seo-data.json`).
- ATTENTION : `tools/gen.js` + `tools/prod.js` ne reproduisent plus `index.html` (écart de ~30 Ko et fichiers `tools/p1-3.html` parasites). Ne pas les utiliser pour publier.
- Pour une correction de texte du site : la modifier dans l'admin (contenu) ou dans `tools/seo-build.py` (titre, description, données structurées), puis relancer le robot.
- Textes anglais : toute phrase française visible doit avoir sa traduction dans `tools/en.json` ET dans `window.__EN` d'`index.html` (pages de réservation : `afa-i18n.js`). Avant chaque commit : `python3 tools/check-english.py` doit afficher « OK » (exceptions voulues : `tools/en-allow.txt`).
- Filet de sécurité : `afa-autotr.js` traduit en ligne toute phrase française oubliée (serveur `translate` avec cache `i18n_cache`, sinon traduction depuis le navigateur). Il ne remplace pas une vraie traduction dans le dictionnaire.
- Langue par défaut : français pour les navigateurs en français, anglais pour tous les autres pays (jamais pour les robots de Google).
- Pages du site : `extra9.js` (4 pages : Voyager, S'inspirer, Pratique, AFA Tours + barre fixe).
- Admin : `admin.html`, `admin*.js` (modifiables directement). PDF : `afa-pdf.js` (+ `vendor/jspdf.umd.min.js`). Proposition client : `proposition.html`.
- Base : Supabase (projet AFA-TOURS-PRODUCTION). Contenu (circuits, prix, partenaires, blog) : se modifie dans l'admin, sans Claude.
- Après modification : tester, `git commit`, `git push origin main` (GitHub Pages publie en 1 à 2 minutes).
