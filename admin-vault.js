// Coffre-fort privé : photos et vidéos d'origine d'AFA Tours (qualité d'origine, sans filigrane),
// visibles uniquement par le propriétaire et les administrateurs. Jamais publiées sur le site.
import { toast } from "./admin-site.js";
const B = "afa-vault";
const MAX = 50 * 1024 * 1024;
const QUOTA = 1024 * 1024 * 1024; // espace gratuit Supabase pour tout le projet
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const slug = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const size = (n) => n > 1e9 ? (n / 1e9).toFixed(2) + " Go" : n > 1e6 ? (n / 1e6).toFixed(1) + " Mo" : Math.max(1, Math.round(n / 1e3)) + " Ko";
const isVideo = (name) => /\.(mp4|mov|m4v|webm|3gp|avi|mkv)$/i.test(name);
const albumTitle = (f) => f.replace(/-/g, " ");
let current = "";

export async function renderVault(content, supabase) {
  content.innerHTML = '<h2>Coffre-fort photos et vidéos</h2><p>Chargement…</p>';
  const root = await supabase.storage.from(B).list("", { limit: 1000, sortBy: { column: "name", order: "asc" } });
  if (root.error) { content.innerHTML = "<h2>Coffre-fort photos et vidéos</h2><p>Accès refusé. Le coffre-fort est réservé au propriétaire et aux administrateurs, connectés avec leur code à 6 chiffres.</p>"; return; }
  const albums = (root.data || []).filter((x) => x.id === null).map((x) => x.name);
  const counts = {}; let used = 0;
  await Promise.all(albums.map(async (a) => {
    const r = await supabase.storage.from(B).list(a, { limit: 1000 });
    const files = (r.data || []).filter((x) => x.id);
    counts[a] = files.length; files.forEach((f) => { used += f.metadata?.size || 0; });
  }));
  if (current && !albums.includes(current)) current = "";
  content.innerHTML = `
<style>
.vt-top{display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start;justify-content:space-between}
.vt-note{background:#fff;border-left:3px solid var(--orange,#E8832F);padding:12px 14px;margin:12px 0;line-height:1.6;font-size:14px}
.vt-bar{height:10px;background:#eee;border-radius:99px;overflow:hidden;margin:6px 0}.vt-bar i{display:block;height:100%;background:#245c3b}
.vt-albums{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0}.vt-albums button{padding:10px 14px;border:1px solid #ddd;border-radius:99px;background:#fff;cursor:pointer;font-weight:600}.vt-albums button.on{background:#8f2438;color:#fff;border-color:#8f2438}
.vt-up{display:grid;gap:10px;background:#fff;border:1px solid #eee;border-radius:16px;padding:14px;margin:12px 0}
.vt-up input,.vt-up select{width:100%;padding:11px;border:1px solid #ddd;border-radius:10px;font-size:16px}
.vt-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.vt-cell{background:#fff;border:1px solid #eee;border-radius:12px;overflow:hidden;display:flex;flex-direction:column}
.vt-cell .pv{aspect-ratio:1;background:#f3eee9;display:flex;align-items:center;justify-content:center;cursor:pointer}
.vt-cell img,.vt-cell video{width:100%;height:100%;object-fit:cover}
.vt-cell small{padding:6px 8px;color:#6b5a5f;overflow-wrap:anywhere}
.vt-cell .ac{display:flex;gap:6px;padding:0 8px 8px}.vt-cell .ac button{flex:1;padding:8px 4px;border:1px solid #ddd;background:#fff;border-radius:8px;cursor:pointer;font-size:13px}
.vt-help details{background:#fff;border:1px solid #eee;border-radius:14px;padding:12px 14px;margin:10px 0}.vt-help summary{cursor:pointer;font-weight:700}
.vt-help textarea{width:100%;min-height:200px;padding:10px;border:1px solid #ddd;border-radius:10px;font:14px/1.5 system-ui}
</style>
<div class="vt-top"><div><h2 style="margin:0 0 6px">Coffre-fort photos et vidéos</h2>
<p class="ad-intro">Vos photos et vidéos d'origine, en pleine qualité et sans filigrane, rangées par album. Visibles uniquement par le propriétaire et les administrateurs, jamais sur le site.</p></div>
<div style="min-width:220px"><small>Espace utilisé par le coffre-fort : <b>${size(used)}</b></small><div class="vt-bar"><i style="width:${Math.min(100, used / QUOTA * 100).toFixed(1)}%"></i></div><small>L'espace gratuit (1 Go) est partagé avec tout le site.</small></div></div>
<div class="vt-note">Conseil pour ne jamais rien perdre : gardez aussi une deuxième copie de vos albums ailleurs (Google Drive, disque dur). Une vidéo ne peut pas dépasser 50 Mo : pour une vidéo plus longue, envoyez-la en qualité réduite depuis le téléphone ou gardez-la sur Google Drive.</div>
<div class="vt-albums">${albums.length ? albums.map((a) => `<button type="button" data-album="${esc(a)}" class="${a === current ? "on" : ""}">${esc(albumTitle(a))} <small>(${counts[a] || 0})</small></button>`).join("") : "<p>Aucun album pour l'instant : créez le premier en ajoutant des photos ci-dessous.</p>"}</div>
<form class="vt-up" id="vtForm"><b>Ajouter des photos ou des vidéos</b>
<label>Album<select name="album"><option value="">— Nouvel album —</option>${albums.map((a) => `<option value="${esc(a)}" ${a === current ? "selected" : ""}>${esc(albumTitle(a))}</option>`).join("")}</select></label>
<label id="vtNewRow">Nom du nouvel album<input name="newAlbum" maxlength="60" placeholder="Ex. : Ouidah mars 2026"></label>
<label>Fichiers (qualité d'origine)<input type="file" name="files" multiple accept="image/*,video/*" required></label>
<button class="button" type="submit">Envoyer dans le coffre-fort</button><small id="vtProg" aria-live="polite"></small></form>
<div id="vtAlbum"></div>
<section class="vt-help"><h3>Si une de vos photos est copiée</h3>
<details><summary>1. Surveiller les copies (une fois par mois)</summary><p>Ouvrez <a href="https://lens.google.com" target="_blank" rel="noopener">Google Lens</a> ou <a href="https://tineye.com" target="_blank" rel="noopener">TinEye</a>, envoyez une de vos photos phares : le site affiche les pages où elle apparaît. Pour une surveillance automatique, créez un compte gratuit sur <a href="https://www.pixsy.com" target="_blank" rel="noopener">Pixsy</a> et ajoutez-y vos meilleures photos.</p></details>
<details><summary>2. Prouver que la photo est à vous</summary><p>Gardez la photo d'origine dans ce coffre-fort. Envoyez la copie trouvée à votre développeur : l'outil <code>tools/verifier-signature.py</code> retrouve la signature invisible AFA Tours cachée dans vos photos.</p></details>
<details><summary>3. Message à envoyer (français)</summary><textarea readonly id="vtFr">Bonjour,

Je suis le responsable d'AFA Tours (Afrique Authentique Innovant), agence de voyage basée à Porto-Novo, au Bénin.

La photo publiée à l'adresse suivante : [LIEN DE LA PAGE]
est notre propriété. Elle a été publiée sans notre autorisation. Elle porte notre signature AFA Tours et nous détenons la photo d'origine.

Nous vous demandons de la retirer dans un délai de 7 jours, ou de nous contacter pour obtenir une autorisation écrite.

Cordialement,
AFA Tours – afatours23@gmail.com – +229 01 97 16 56 46</textarea><button type="button" class="button" data-copy="vtFr">Copier le message</button></details>
<details><summary>4. Message à envoyer (anglais)</summary><textarea readonly id="vtEn">Hello,

I am the manager of AFA Tours (Afrique Authentique Innovant), a travel agency based in Porto-Novo, Benin.

The photo published at the following address: [PAGE LINK]
belongs to us and was published without our permission. It carries our AFA Tours signature and we hold the original file.

Please remove it within 7 days, or contact us to obtain written permission.

Kind regards,
AFA Tours – afatours23@gmail.com – +229 01 61 95 68 04</textarea><button type="button" class="button" data-copy="vtEn">Copy the message</button></details>
<details><summary>5. Signaler aux plateformes</summary><p>Si la personne ne répond pas, passez par la rubrique « droits d’auteur » de la plateforme : <a href="https://www.facebook.com/help/intellectual_property" target="_blank" rel="noopener">Facebook</a>, <a href="https://help.instagram.com/535503073130320" target="_blank" rel="noopener">Instagram</a>, <a href="https://support.google.com/legal/answer/3110420" target="_blank" rel="noopener">Google</a>, <a href="https://www.tiktok.com/legal/report/Copyright" target="_blank" rel="noopener">TikTok</a>. Indiquez le lien de la copie et le lien de votre photo sur le site AFA Tours.</p></details>
</section>`;

  const form = content.querySelector("#vtForm"), newRow = content.querySelector("#vtNewRow"), prog = content.querySelector("#vtProg");
  const syncRow = () => { newRow.hidden = !!form.album.value; };
  form.album.onchange = syncRow; syncRow();
  content.querySelectorAll("[data-album]").forEach((b) => b.onclick = () => { current = b.dataset.album; renderVault(content, supabase); });
  content.querySelectorAll("[data-copy]").forEach((b) => b.onclick = async () => {
    const t = content.querySelector("#" + b.dataset.copy).value;
    try { await navigator.clipboard.writeText(t); toast("Message copié"); } catch { content.querySelector("#" + b.dataset.copy).select(); toast("Sélectionnez le texte puis copiez-le"); }
  });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const album = form.album.value || slug(form.newAlbum.value);
    if (!album) { toast("Donnez un nom au nouvel album", 1); return; }
    const files = [...form.files.files];
    const big = files.filter((f) => f.size > MAX);
    const ok = files.filter((f) => f.size <= MAX && /^(image|video)\//.test(f.type || (isVideo(f.name) ? "video/" : "")));
    const btn = form.querySelector("button[type=submit]"); btn.disabled = true;
    let done = 0, failed = 0;
    for (const f of ok) {
      prog.textContent = `Envoi ${done + failed + 1}/${ok.length} : ${f.name}…`;
      const ext = (f.name.split(".").pop() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const path = `${album}/${new Date().toISOString().slice(0, 10)}-${Date.now().toString(36)}-${slug(f.name.replace(/\.[^.]+$/, "")) || "fichier"}.${ext || "jpg"}`;
      const { error } = await supabase.storage.from(B).upload(path, f, { contentType: f.type || undefined, upsert: false });
      if (error) { failed++; console.warn(error); } else done++;
    }
    btn.disabled = false;
    prog.textContent = `${done} fichier(s) enregistré(s)` + (failed ? `, ${failed} échec(s)` : "") + (big.length ? `. Trop lourds (plus de 50 Mo), non envoyés : ${big.map((f) => f.name).join(", ")}` : ".");
    toast(failed || big.length ? "Envoi terminé avec des fichiers non enregistrés" : "Fichiers enregistrés dans le coffre-fort", !!(failed || big.length));
    current = album; setTimeout(() => renderVault(content, supabase), big.length || failed ? 2500 : 600);
  };
  if (current) await showAlbum(content, supabase, current);
}

async function showAlbum(content, supabase, album) {
  const box = content.querySelector("#vtAlbum");
  box.innerHTML = "<p>Chargement de l'album…</p>";
  const r = await supabase.storage.from(B).list(album, { limit: 1000, sortBy: { column: "created_at", order: "desc" } });
  const files = (r.data || []).filter((x) => x.id);
  if (!files.length) { box.innerHTML = "<p>Album vide.</p>"; return; }
  const paths = files.map((f) => album + "/" + f.name);
  const { data: signed } = await supabase.storage.from(B).createSignedUrls(paths, 3600);
  const url = {}; (signed || []).forEach((s) => { if (s.signedUrl) url[s.path] = s.signedUrl; });
  box.innerHTML = `<h3>${esc(albumTitle(album))} <small>(${files.length})</small></h3>
<p><button type="button" class="button" id="vtAll">Tout télécharger</button></p>
<div class="vt-grid">${files.map((f) => {
    const p = album + "/" + f.name, u = url[p] || "";
    const pv = isVideo(f.name) ? `<video src="${esc(u)}#t=0.1" preload="metadata" muted playsinline></video>` : `<img src="${esc(u)}" alt="" loading="lazy" decoding="async">`;
    return `<div class="vt-cell"><div class="pv" data-open="${esc(p)}">${pv}</div><small>${esc(f.name.replace(/^\d{4}-\d\d-\d\d-[a-z0-9]+-/, ""))} · ${size(f.metadata?.size || 0)}</small><div class="ac"><button type="button" data-dl="${esc(p)}">Télécharger</button><button type="button" data-del="${esc(p)}">Supprimer</button></div></div>`;
  }).join("")}</div>`;
  const download = async (p) => {
    const name = p.split("/").pop();
    const { data, error } = await supabase.storage.from(B).createSignedUrl(p, 600, { download: name });
    if (error) { toast("Téléchargement impossible : " + error.message, 1); return; }
    const a = document.createElement("a"); a.href = data.signedUrl; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  };
  box.querySelectorAll("[data-open]").forEach((d) => d.onclick = () => { const u = url[d.dataset.open]; if (u) window.open(u, "_blank", "noopener"); });
  box.querySelectorAll("[data-dl]").forEach((b) => b.onclick = () => download(b.dataset.dl));
  box.querySelector("#vtAll").onclick = async () => { for (const p of paths) { await download(p); await new Promise((r) => setTimeout(r, 900)); } toast("Téléchargements lancés (autorisez les téléchargements multiples si le navigateur le demande)"); };
  box.querySelectorAll("[data-del]").forEach((b) => b.onclick = async () => {
    if (!confirm("Supprimer définitivement ce fichier du coffre-fort ? Cette action est irréversible.")) return;
    if (prompt('Pour confirmer, tapez SUPPRIMER') !== "SUPPRIMER") return;
    const { data, error } = await supabase.storage.from(B).remove([b.dataset.del]);
    if (error || !data?.length) { toast("Suppression refusée : seul le propriétaire peut supprimer un fichier du coffre-fort.", 1); return; }
    toast("Fichier supprimé"); renderVault(content, supabase);
  });
}
