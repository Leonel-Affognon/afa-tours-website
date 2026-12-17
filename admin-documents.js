
// Numéro WhatsApp au format international (229 + numéro). Le 01 fait partie du numéro au Bénin : on ne le retire jamais.
function afaWaDigits(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("229")) return d;
  if (d.length === 10 && d.startsWith("01")) return "229" + d;
  if (d.length === 8) return "22901" + d;
  return d;
}
// AFA Tours · Facturation (phase 1) : devis, factures proforma, factures, reçus, paiements.
// Fichier préparé en local. Ne pas publier sans validation de Coach Léonel.

const TYPES = {
  DEV: { fr: "Devis", en: "Quotation" },
  FP: { fr: "Facture proforma", en: "Pro forma invoice" },
  FAC: { fr: "Facture", en: "Invoice" },
  REC: { fr: "Reçu", en: "Receipt" }
};
const NEW_LABEL = { DEV: "Nouveau devis", FP: "Nouvelle facture proforma", FAC: "Nouvelle facture", REC: "Nouveau reçu" };
const SIGNERS = {
  leonel: { name: "Léonel", title: "Manager" },
  ferdinand: { name: "Alladé Ferdinand", title: "Promoteur" }
};
const STATUS = {
  brouillon: "Brouillon",
  emis: "Émis",
  accepte: "Accepté",
  annule: "Annulé"
};

let sb = null;
let CONTENT = null;
let TOAST = () => {};
let ROLE = "";
let S = null;        // réglages doc_settings
let MARGIN = 0;      // marge de change du site (afa_site_settings)

const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = v => Number(v) || 0;
const sep = n => String(Math.round(num(n))).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const fmtF = n => sep(n) + " F";
const fmtCur = (n, c) => c === "FCFA" ? fmtF(n) : sep(n) + " " + c;
// Date du jour au fuseau de Porto-Novo (UTC+1, sans changement d'heure)
const today = () => new Date(Date.now() + 3600e3).toISOString().slice(0, 10);
const fmtDate = d => d ? new Date(d).toLocaleDateString("fr-FR") : "—";
const isOwner = () => ROLE === "owner";

function err(c, e) {
  c.innerHTML = `<p>Erreur : ${esc(e?.message || e)}</p>`;
}

// Lit toutes les lignes par pages de 1000 (l'API ne renvoie qu'un nombre limité de lignes par requête).
// build() doit renvoyer une nouvelle requête à chaque appel, sans range ni limit.
async function fetchAll(build, pageSize = 1000) {
  const out = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await build().range(from, from + pageSize - 1);
    if (error) return { data: null, error };
    out.push(...(data || []));
    if ((data || []).length < pageSize) break;
  }
  return { data: out, error: null };
}

async function loadSettings() {
  const { data, error } = await sb.from("doc_settings").select("*").eq("id", true).single();
  if (error) throw error;
  S = data;
  const { data: m } = await sb.from("afa_site_settings").select("exchange_margin_percent").eq("id", true).maybeSingle();
  MARGIN = m?.exchange_margin_percent != null ? num(m.exchange_margin_percent) : 7;  // 7 % par défaut
}

function nav(view, opt = {}) {
  return renderDocuments(CONTENT, sb, TOAST, { ...opt, view, role: ROLE });
}

// Point d'entrée, appelé par admin.js
export async function renderDocuments(content, supabase, toast = () => {}, opt = {}) {
  sb = supabase; CONTENT = content; TOAST = toast || TOAST; ROLE = opt.role || ROLE;
  try { await loadSettings(); } catch (e) { return err(content, "Réglages des documents indisponibles : " + e.message); }
  const view = opt.view || "list";
  if (view === "list") return listView(content);
  if (view === "detail") return detailView(content, opt.id);
  if (view === "edit") return editView(content, opt.id, opt.type);
  if (view === "payments") return paymentsView(content);
  if (view === "points") return pointsView(content);
  if (view === "settings") return settingsView(content);
}

// ---------- Données ----------
async function loadFull(id) {
  const [d, l, p] = await Promise.all([
    sb.from("doc_documents").select("*").eq("id", id).single(),
    sb.from("doc_lines").select("*").eq("document_id", id).order("position"),
    sb.from("doc_payments").select("*").eq("document_id", id).order("paid_on")
  ]);
  if (d.error) throw d.error;
  if (l.error) throw l.error;
  if (p.error) throw p.error;
  return { d: d.data, lines: l.data || [], pays: p.data || [] };
}

function subtotalOf(lines) {
  return lines.reduce((a, l) => a + Math.round(num(l.quantity) * num(l.unit_price_fcfa)), 0);
}
function paidOf(pays) {
  return pays.reduce((a, p) => a + num(p.amount_fcfa), 0);
}
// Total FCFA : figé à l'émission, sinon indicatif (brouillon)
function totalFcfaOf(d, lines) {
  if (d.total_fcfa != null) return num(d.total_fcfa);
  return Math.ceil(subtotalOf(lines) / 500) * 500;
}
// Montant converti (figé si émis, indicatif sinon)
function totalCurOf(d, lines, cur) {
  const key = cur === "USD" ? "total_usd" : "total_eur";
  if (d[key] != null) return num(d[key]);
  const rate = cur === "USD" ? S.rate_usd : S.rate_eur;
  if (!rate) return null;
  return Math.ceil(subtotalOf(lines) / rate * (1 + MARGIN / 100));
}
function soldeOf(d, lines, pays) {
  return totalFcfaOf(d, lines) - paidOf(pays);
}

// ---------- Liste ----------
async function listView(c) {
  const { data, error } = await fetchAll(() => sb.from("doc_documents")
    .select("id,type,number,status,client_name,issued_at,created_at,total_fcfa,doc_payments(amount_fcfa)")
    .order("created_at", { ascending: false }).order("id"));
  if (error) return err(c, error);
  const rows = (data || []).map(r => {
    const paid = (r.doc_payments || []).reduce((a, p) => a + num(p.amount_fcfa), 0);
    const total = r.total_fcfa != null ? num(r.total_fcfa) : null;
    return `<tr data-doc-act="open" data-id="${esc(r.id)}" style="cursor:pointer">
      <td><b>${esc(r.number || "Brouillon")}</b></td>
      <td>${esc(TYPES[r.type].fr)}</td>
      <td>${esc(r.client_name)}</td>
      <td>${fmtDate(r.issued_at || r.created_at)}</td>
      <td style="text-align:right">${total != null ? fmtF(total) : "—"}</td>
      <td style="text-align:right">${total != null ? fmtF(paid) : "—"}</td>
      <td style="text-align:right">${total != null ? fmtF(total - paid) : "—"}</td>
      <td>${esc(STATUS[r.status])}</td></tr>`;
  }).join("");
  c.innerHTML = `
    <div class="ad-head"><div><h2>Documents</h2>
      <p class="ad-intro">Devis, factures proforma, factures et reçus. Un document émis ne se modifie plus : seul un avoir peut le corriger.</p></div>
      <div>${Object.keys(TYPES).map(t => `<button class="sx-btn pri" type="button" data-doc-act="new" data-type="${t}">+ ${TYPES[t].fr}</button>`).join(" ")}</div>
    </div>
    ${rows ? `<div style="overflow:auto"><table class="admin-table"><thead><tr>
      <th>N°</th><th>Type</th><th>Client</th><th>Date</th><th>Total</th><th>Payé</th><th>Solde</th><th>Statut</th>
      </tr></thead><tbody>${rows}</tbody></table></div>` : "<p>Aucun document pour le moment.</p>"}`;
  bind(c);
}

// ---------- Détail ----------
async function detailView(c, id) {
  let full;
  try { full = await loadFull(id); } catch (e) { return err(c, e); }
  const { d, lines, pays } = full;
  const sub = subtotalOf(lines);
  const total = totalFcfaOf(d, lines);
  const paid = paidOf(pays);
  const solde = total - paid;
  const cur = (d.currencies || ["FCFA"]).filter(x => x !== "FCFA");
  const draft = d.status === "brouillon";
  const modes = S.payment_modes || [];

  const lineRows = lines.map(l => `<tr><td><b>${esc(l.label)}</b>${l.details ? `<div style="font-size:12px;color:#6b5444">${esc(l.details)}</div>` : ""}</td>
    <td style="text-align:center">${esc(l.quantity)}</td><td style="text-align:right">${fmtF(l.unit_price_fcfa)}</td>
    <td style="text-align:right">${fmtF(num(l.quantity) * num(l.unit_price_fcfa))}</td></tr>`).join("");

  const curRows = cur.map(x => {
    const v = totalCurOf(d, lines, x);
    return `<div>Total ${x} : <b>${v != null ? fmtCur(v, x) : "taux non renseigné"}</b>${draft ? " <i>(indicatif)</i>" : ""}</div>`;
  }).join("");

  const payRows = pays.map(p => `<tr><td>${fmtDate(p.paid_on)}</td><td>${esc(p.method)}</td>
    <td style="text-align:right">${fmtCur(p.amount, p.currency)}${p.currency !== "FCFA" ? ` <small>(taux ${sep(p.rate)})</small>` : ""}</td>
    <td style="text-align:right">${fmtF(p.amount_fcfa)}</td><td>${esc(p.reference || "")}</td></tr>`).join("");

  const payForm = !draft ? `
    <h3>Enregistrer un paiement</h3>
    <form data-doc-form="pay" data-id="${esc(id)}" class="admin-grid">
      <label>Date<input type="date" name="paid_on" value="${today()}" required></label>
      <label>Mode<select name="method" required>${modes.map(m => `<option>${esc(m)}</option>`).join("")}</select></label>
      <label>Devise reçue<select name="currency">${["FCFA", ...cur].map(x => `<option value="${x}">${x}</option>`).join("")}</select></label>
      <label>Montant reçu<input type="number" name="amount" min="1" step="any" required></label>
      <label>Taux (FCFA pour 1 unité)<input type="number" name="rate" min="0" step="any" value="${S.rate_usd ?? ""}"></label>
      <label>Référence<input name="reference"></label>
      <label class="catalog-wide">Note<input name="note"></label>
      <p class="catalog-wide" style="font-size:12px;color:#6b5444">Le taux est pré-rempli avec le taux enregistré. Modifiez-le si le client a payé à un autre taux.</p>
      <button class="sx-btn pri" type="submit">Enregistrer le paiement</button>
      <p data-feedback></p>
    </form>` : "";

  const actions = `
    ${draft ? `<button class="sx-btn" type="button" data-doc-act="edit" data-id="${esc(id)}">Modifier</button>
               <button class="sx-btn pri" type="button" data-doc-act="issue" data-id="${esc(id)}">Émettre le document</button>` : ""}
    <button class="sx-btn" type="button" data-doc-act="preview" data-id="${esc(id)}">Aperçu du PDF</button>
    <button class="sx-btn" type="button" data-doc-act="pdf" data-id="${esc(id)}">Télécharger le PDF</button>
    <button class="sx-btn" type="button" data-doc-act="wa" data-id="${esc(id)}">Envoyer sur WhatsApp</button>
    <button class="sx-btn" type="button" data-doc-act="mail" data-id="${esc(id)}">Envoyer par e-mail</button>
    <button class="sx-btn" type="button" data-doc-act="back">← Retour à la liste</button>`;

  c.innerHTML = `
    <div class="ad-head"><div><h2>${esc(d.number || "Brouillon")} · ${esc(TYPES[d.type].fr)}</h2>
      <p class="ad-intro">${esc(d.client_name)} · ${esc(STATUS[d.status])}${d.issued_at ? " · émis le " + fmtDate(d.issued_at) : ""}</p></div></div>
    <div class="doc-actions" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">${actions}</div>
    <p data-feedback></p>
    <div data-preview style="margin-bottom:16px"></div>
    <h3>Lignes</h3>
    <div style="overflow:auto"><table class="admin-table"><thead><tr><th>Désignation</th><th>Qté</th><th>Prix unitaire</th><th>Montant</th></tr></thead>
      <tbody>${lineRows || "<tr><td colspan=4>Aucune ligne</td></tr>"}</tbody></table></div>
    <div style="margin:12px 0;line-height:1.7">
      <div>Total FCFA : <b>${fmtF(total)}</b>${draft ? " <i>(indicatif, arrondi au 500 supérieur)</i>" : ""}</div>
      ${curRows}
      <div>Acomptes reçus : <b>${fmtF(paid)}</b></div>
      <div style="font-size:16px">Solde à payer : <b style="color:#B3261E">${fmtF(solde)}</b></div>
    </div>
    ${pays.length ? `<h3>Paiements</h3><div style="overflow:auto"><table class="admin-table"><thead><tr><th>Date</th><th>Mode</th><th>Montant reçu</th><th>Équivalent FCFA</th><th>Référence</th></tr></thead><tbody>${payRows}</tbody></table></div>` : ""}
    ${payForm}`;
  bind(c, { doc: d, lines, pays });
}

// ---------- Création / modification (brouillon) ----------
async function editView(c, id, type) {
  let d = null, lines = [];
  if (id) {
    try { const f = await loadFull(id); d = f.d; lines = f.lines; } catch (e) { return err(c, e); }
    if (d.status !== "brouillon") return detailView(c, id);
  }
  const t = d ? d.type : type;
  if (!TYPES[t]) return err(c, "Type de document inconnu");
  const { data: clients } = await fetchAll(() => sb.from("doc_clients").select("name").order("name").order("id"));
  const signers = d ? d.signers : (S.signers_by_type?.[t] || []);
  const curs = d ? d.currencies : ["FCFA"];
  const rows = lines.length ? lines : [{ label: "", details: "", quantity: 1, unit_price_fcfa: 0 }];
  const lineInputs = l => `<tr data-line>
      <td><input name="l_label" value="${esc(l.label)}" required placeholder="Ex. Circuit touristique combiné"><input name="l_details" value="${esc(l.details || "")}" placeholder="Détail (ex. Porto-Novo et Adjarra – Rivière Noire)"></td>
      <td><input name="l_qty" type="number" min="0.01" step="any" value="${esc(l.quantity)}" style="width:80px"></td>
      <td><input name="l_price" type="number" min="0" step="any" value="${esc(l.unit_price_fcfa)}" style="width:120px"></td>
      <td><button type="button" class="sx-btn" data-doc-act="rmline">✕</button></td></tr>`;

  c.innerHTML = `
    <div class="ad-head"><div><h2>${d ? "Modifier le brouillon" : esc(NEW_LABEL[t])}</h2>
      <p class="ad-intro">Remplissez les blocs dans l'ordre de la facture. Tout reste modifiable tant que le document n'est pas émis.</p></div>
      <button class="sx-btn" type="button" data-doc-act="back">← Retour</button></div>
    <form data-doc-form="save" data-id="${esc(id || "")}" data-type="${t}" class="admin-grid">
      <fieldset class="catalog-wide"><legend>1. Client</legend>
        <label>Nom du client<input name="client_name" list="doc-client-names" required value="${esc(d?.client_name || "")}"></label>
        <datalist id="doc-client-names">${(clients || []).map(x => `<option value="${esc(x.name)}">`).join("")}</datalist>
        <label class="catalog-wide">Destinataire du paiement (bloc affiché en bas de la facture)<textarea name="billing_block" rows="6" placeholder="Une ligne par élément">${esc(d?.billing_block || "")}</textarea></label>
      </fieldset>
      <fieldset class="catalog-wide"><legend>2. Prestation</legend>
        <label class="catalog-wide">Prestation (titre et trajet, 2 lignes maximum)<textarea name="prestation" rows="2" placeholder="Circuit touristique combiné&#10;Porto-Novo • Adjarra – Rivière Noire">${esc(d?.prestation || "")}</textarea></label>
        <label>Date de prestation (texte libre)<input name="date_prestation" value="${esc(d?.date_prestation || "")}" placeholder="Ex. 11 et 13 janvier 2027"></label>
      </fieldset>
      <fieldset class="catalog-wide"><legend>3. Participants</legend>
        <label class="catalog-wide">Un nom par ligne<textarea name="participants" rows="8">${esc(d?.participants || "")}</textarea></label>
      </fieldset>
      <fieldset class="catalog-wide"><legend>4. Programme (facultatif)</legend>
        <label class="catalog-wide">Une étape par ligne, sous la forme « Titre — description »<textarea name="programme" rows="4">${esc(d?.programme || "")}</textarea></label>
      </fieldset>
      <fieldset class="catalog-wide"><legend>5. Détail de facturation</legend>
        <table class="admin-table"><thead><tr><th>Désignation / détail</th><th>Qté</th><th>Prix unitaire (FCFA)</th><th></th></tr></thead>
        <tbody data-lines>${rows.map(lineInputs).join("")}</tbody></table>
        <button type="button" class="sx-btn" data-doc-act="addline">+ Ajouter une ligne</button>
      </fieldset>
      <fieldset><legend>6. Document</legend>
        <label>Langue<select name="lang"><option value="fr" ${d?.lang !== "en" ? "selected" : ""}>Français</option><option value="en" ${d?.lang === "en" ? "selected" : ""}>English</option></select></label>
        ${t === "DEV" ? `<label>Valable jusqu'au<input name="valid_until" type="date" value="${esc(d?.valid_until || new Date(Date.now() + S.validity_days * 864e5).toISOString().slice(0, 10))}"></label>` : ""}
        <fieldset><legend>Devises affichées</legend>
          <label><input type="checkbox" checked disabled> FCFA</label>
          <label><input type="checkbox" name="cur" value="USD" ${curs.includes("USD") ? "checked" : ""}> USD</label>
          <label><input type="checkbox" name="cur" value="EUR" ${curs.includes("EUR") ? "checked" : ""}> EUR</label>
        </fieldset>
        <fieldset><legend>Signataires</legend>
          ${Object.keys(SIGNERS).map(k => `<label><input type="checkbox" name="signer" value="${k}" ${signers.includes(k) ? "checked" : ""}> ${esc(SIGNERS[k].name)} (${esc(SIGNERS[k].title)})</label>`).join("")}
        </fieldset>
      </fieldset>
      <fieldset><legend>7. Contact pour l'envoi</legend>
        <label>Téléphone (WhatsApp)<input name="client_phone" value="${esc(d?.client_phone || "")}" placeholder="+229 …"></label>
        <label>E-mail<input name="client_email" type="email" value="${esc(d?.client_email || "")}"></label>
        <label>Pays<input name="client_country" value="${esc(d?.client_country || "")}"></label>
      </fieldset>
      <label class="catalog-wide">Note (facultative)<input name="notes" value="${esc(d?.notes || "")}"></label>
      <button class="sx-btn pri" type="submit">Enregistrer le brouillon</button>
      <p data-feedback></p>
    </form>`;
  bind(c);
}

// ---------- Paiements (liste globale) ----------
async function paymentsView(c) {
  const { data, error } = await fetchAll(() => sb.from("doc_payments")
    .select("paid_on,method,currency,amount,rate,amount_fcfa,reference,doc_documents(number,client_name)")
    .order("paid_on", { ascending: false }).order("id"));
  if (error) return err(c, error);
  const rows = (data || []).map(p => `<tr><td>${fmtDate(p.paid_on)}</td><td>${esc(p.doc_documents?.number || "")}</td>
    <td>${esc(p.doc_documents?.client_name || "")}</td><td>${esc(p.method)}</td>
    <td style="text-align:right">${fmtCur(p.amount, p.currency)}</td><td style="text-align:right">${fmtF(p.amount_fcfa)}</td>
    <td>${esc(p.reference || "")}</td></tr>`).join("");
  c.innerHTML = `<div class="ad-head"><div><h2>Paiements</h2><p class="ad-intro">Tous les acomptes et soldes, avec leur équivalent en FCFA.</p></div></div>
    ${rows ? `<div style="overflow:auto"><table class="admin-table"><thead><tr><th>Date</th><th>Document</th><th>Client</th><th>Mode</th><th>Montant reçu</th><th>Équivalent FCFA</th><th>Référence</th></tr></thead><tbody>${rows}</tbody></table></div>` : "<p>Aucun paiement enregistré.</p>"}`;
}

// ---------- Points (bilan) ----------
async function pointsView(c) {
  const { data, error } = await fetchAll(() => sb.from("doc_documents")
    .select("id,number,client_name,status,total_fcfa,doc_payments(amount_fcfa,paid_on,method)")
    .neq("status", "brouillon").order("id"));
  if (error) return err(c, error);
  const month = today().slice(0, 7);
  let encaisseMois = 0, soldesRestants = 0;
  const byMethod = {};
  const ouverts = [];
  (data || []).forEach(d => {
    const pays = d.doc_payments || [];
    pays.forEach(p => {
      if (String(p.paid_on).startsWith(month)) {
        encaisseMois += num(p.amount_fcfa);
        byMethod[p.method] = (byMethod[p.method] || 0) + num(p.amount_fcfa);
      }
    });
    const paid = pays.reduce((a, p) => a + num(p.amount_fcfa), 0);
    const bal = num(d.total_fcfa) - paid;
    if (bal > 0) { soldesRestants += bal; ouverts.push({ d, bal }); }
  });
  const methods = Object.entries(byMethod).sort((a, b) => b[1] - a[1])
    .map(([m, v]) => `<tr><td>${esc(m)}</td><td style="text-align:right">${fmtF(v)}</td></tr>`).join("");
  const opens = ouverts.map(x => `<tr><td>${esc(x.d.number)}</td><td>${esc(x.d.client_name)}</td>
    <td style="text-align:right">${fmtF(x.bal)}</td></tr>`).join("");
  c.innerHTML = `<div class="ad-head"><div><h2>Points</h2><p class="ad-intro">Bilan du mois en cours (${esc(month)}) et soldes encore dus.</p></div></div>
    <div class="doc-actions" style="display:flex;gap:24px;margin-bottom:16px">
      <div><div style="font-size:12px">Encaissé ce mois</div><b style="font-size:20px">${fmtF(encaisseMois)}</b></div>
      <div><div style="font-size:12px">Soldes restants à encaisser</div><b style="font-size:20px;color:#B3261E">${fmtF(soldesRestants)}</b></div>
    </div>
    <h3>Encaissements du mois par mode</h3>
    ${methods ? `<table class="admin-table"><tbody>${methods}</tbody></table>` : "<p>Aucun encaissement ce mois-ci.</p>"}
    <h3>Documents avec un solde à encaisser</h3>
    ${opens ? `<table class="admin-table"><thead><tr><th>N°</th><th>Client</th><th>Solde</th></tr></thead><tbody>${opens}</tbody></table>` : "<p>Aucun solde en attente.</p>"}`;
}

// ---------- Réglages (propriétaire) ----------
async function settingsView(c) {
  if (!isOwner()) { c.innerHTML = "<p>Seul le propriétaire peut modifier les réglages des documents.</p>"; return; }
  const modes = (S.payment_modes || []).join("\n");
  const sg = S.signers_by_type || {};
  c.innerHTML = `
    <div class="ad-head"><div><h2>Réglages des documents</h2>
      <p class="ad-intro">Coordonnées, taux de change, signataires par défaut et modes de paiement.</p></div></div>
    <form data-doc-form="settings" class="admin-grid">
      <label>Nom légal<input name="legal_name" value="${esc(S.legal_name)}" required></label>
      <label>Adresse<input name="address" value="${esc(S.address)}"></label>
      <label>Téléphones<input name="phones" value="${esc(S.phones)}"></label>
      <label>E-mail d'envoi<input name="email" type="email" value="${esc(S.email)}"></label>
      <label>Taux USD (FCFA pour 1 USD)<input name="rate_usd" type="number" min="0" step="any" value="${esc(S.rate_usd ?? "")}"></label>
      <label>Taux EUR (FCFA pour 1 EUR)<input name="rate_eur" type="number" min="0" step="any" value="${esc(S.rate_eur ?? "")}"></label>
      <label>Validité d'un devis (jours)<input name="validity_days" type="number" min="1" max="365" value="${esc(S.validity_days)}"></label>
      <p class="catalog-wide" style="font-size:12px">Marge de change : <b>${MARGIN} %</b>, réglée dans « Devises et change » (un seul réglage pour le site et les documents).</p>
      <label class="catalog-wide">Modes de paiement (un par ligne)<textarea name="payment_modes" rows="7">${esc(modes)}</textarea></label>
      <label class="catalog-wide">Conditions (bas du document)<textarea name="conditions" rows="2">${esc(S.conditions)}</textarea></label>
      <fieldset class="catalog-wide"><legend>Signataires par défaut</legend>
        ${Object.keys(TYPES).map(t => `<div><b>${esc(TYPES[t].fr)}</b> ${Object.keys(SIGNERS).map(k =>
          `<label style="margin-left:12px"><input type="checkbox" name="sg_${t}" value="${k}" ${(sg[t] || []).includes(k) ? "checked" : ""}> ${esc(SIGNERS[k].name)}</label>`).join("")}</div>`).join("")}
      </fieldset>
      <button class="sx-btn pri" type="submit">Enregistrer les réglages</button>
      <p data-feedback></p>
    </form>`;
  bind(c);
}

// ---------- Actions ----------
function bind(c, ctx = {}) {
  c.onclick = async e => {
    const b = e.target.closest("[data-doc-act]");
    if (!b) return;
    const a = b.dataset.docAct, id = b.dataset.id;
    try {
      if (a === "new") return nav("edit", { type: b.dataset.type });
      if (a === "open") return nav("detail", { id: b.dataset.id });
      if (a === "edit") return nav("edit", { id });
      if (a === "back") return nav("list");
      if (a === "addline") {
        const body = c.querySelector("[data-lines]");
        body.insertAdjacentHTML("beforeend", editLineTpl());
        return;
      }
      if (a === "rmline") { b.closest("[data-line]")?.remove(); return; }
      if (a === "issue") {
        if (!confirm("Émettre ce document ? Il ne pourra plus être modifié (seul un avoir pourra le corriger).")) return;
        const { error } = await sb.rpc("doc_issue", { p_id: id });
        if (error) return alert(error.message);
        TOAST("Document émis");
        return nav("detail", { id });
      }
      if (a === "preview") {
        const box = c.querySelector("[data-preview]");
        const { d, lines, pays } = await loadFull(id);
        const blob = await buildPdf(d, lines, pays);
        if (box.dataset.url) URL.revokeObjectURL(box.dataset.url);
        const url = URL.createObjectURL(blob);
        box.dataset.url = url;
        box.innerHTML = `<h3>Aperçu avant émission ou envoi</h3>
          <iframe src="${url}" title="Aperçu du document" style="width:100%;height:80vh;border:1px solid #e5d9cc;border-radius:6px"></iframe>
          <p style="font-size:12px;color:#6b5444">Vérifiez le contenu, puis téléchargez le PDF ou envoyez-le par WhatsApp ou e-mail ci-dessous.</p>`;
        return;
      }
      if (a === "pdf") return shareDoc(id, "pdf");
      if (a === "wa") return shareDoc(id, "wa");
      if (a === "mail") return shareDoc(id, "mail");
    } catch (x) { alert(x.message || x); }
  };
  c.onsubmit = async e => {
    const f = e.target;
    const kind = f.dataset.docForm;
    if (!kind) return;
    e.preventDefault();
    const fb = f.querySelector("[data-feedback]");
    const btn = f.querySelector("button[type=submit]");
    if (btn) btn.disabled = true;
    try {
      if (kind === "save") await saveDraft(f, fb);
      if (kind === "pay") await addPayment(f, fb);
      if (kind === "settings") await saveSettings(f, fb);
    } catch (x) {
      if (fb) fb.textContent = "Erreur : " + (x.message || x);
    } finally { if (btn) btn.disabled = false; }
  };
}

function editLineTpl() {
  return `<tr data-line>
      <td><input name="l_label" required placeholder="Ex. Circuit Adjarra"><input name="l_details" placeholder="Détail (facultatif)"></td>
      <td><input name="l_qty" type="number" min="0.01" step="any" value="1" style="width:80px"></td>
      <td><input name="l_price" type="number" min="0" step="any" value="0" style="width:120px"></td>
      <td><button type="button" class="sx-btn" data-doc-act="rmline">✕</button></td></tr>`;
}

async function saveDraft(f, fb) {
  const fd = new FormData(f);
  const id = f.dataset.id || null;
  const type = f.dataset.type;
  const name = String(fd.get("client_name") || "").trim();
  if (!name) throw new Error("Indiquez le nom du client");

  const rows = [...f.querySelectorAll("[data-line]")].map(r => ({
    label: r.querySelector('[name="l_label"]').value.trim(),
    details: r.querySelector('[name="l_details"]').value.trim(),
    quantity: num(r.querySelector('[name="l_qty"]').value),
    unit_price_fcfa: Math.round(num(r.querySelector('[name="l_price"]').value))
  })).filter(r => r.label);
  if (!rows.length) throw new Error("Ajoutez au moins une ligne");
  if (rows.some(r => r.quantity <= 0)) throw new Error("Quantité invalide");

  // Client : retrouvé par nom ou créé
  let clientId = null;
  const { data: found } = await sb.from("doc_clients").select("id").ilike("name", name).maybeSingle();
  const clientFields = { name, phone: fd.get("client_phone") || null, email: fd.get("client_email") || null, country: fd.get("client_country") || null };
  if (found) {
    clientId = found.id;
    await sb.from("doc_clients").update(clientFields).eq("id", clientId);
  } else {
    const { data: created, error: ce } = await sb.from("doc_clients").insert(clientFields).select("id").single();
    if (ce) throw ce;
    clientId = created.id;
  }

  const payload = {
    client_id: clientId,
    client_name: name,
    client_phone: fd.get("client_phone") || null,
    client_email: fd.get("client_email") || null,
    client_country: fd.get("client_country") || null,
    lang: fd.get("lang") === "en" ? "en" : "fr",
    currencies: ["FCFA", ...fd.getAll("cur")].filter((v, i, a) => a.indexOf(v) === i),
    signers: fd.getAll("signer"),
    valid_until: fd.get("valid_until") || null,
    notes: fd.get("notes") || null,
    participants: String(fd.get("participants") || "").trim() || null,
    billing_block: String(fd.get("billing_block") || "").trim() || null,
    prestation: String(fd.get("prestation") || "").trim() || null,
    date_prestation: String(fd.get("date_prestation") || "").trim() || null,
    programme: String(fd.get("programme") || "").trim() || null
  };

  let docId = id;
  if (id) {
    const { error } = await sb.from("doc_documents").update(payload).eq("id", id);
    if (error) throw error;
    const { error: de } = await sb.from("doc_lines").delete().eq("document_id", id);
    if (de) throw de;
  } else {
    const { data, error } = await sb.from("doc_documents").insert({ ...payload, type }).select("id").single();
    if (error) throw error;
    docId = data.id;
  }
  const { error: le } = await sb.from("doc_lines").insert(rows.map((r, i) => ({ ...r, document_id: docId, position: i + 1 })));
  if (le) throw le;
  TOAST("Brouillon enregistré");
  return nav("detail", { id: docId });
}

async function addPayment(f, fb) {
  const fd = new FormData(f);
  const id = f.dataset.id;
  const currency = fd.get("currency");
  const amount = num(fd.get("amount"));
  if (amount <= 0) throw new Error("Montant invalide");
  const rate = currency === "FCFA" ? 1 : num(fd.get("rate"));
  if (currency !== "FCFA" && rate <= 0) throw new Error("Indiquez le taux de change");
  const { error } = await sb.from("doc_payments").insert({
    document_id: id,
    paid_on: fd.get("paid_on"),
    method: fd.get("method"),
    currency,
    amount,
    rate,
    reference: fd.get("reference") || null,
    note: fd.get("note") || null
  });
  if (error) throw error;
  TOAST("Paiement enregistré");
  return nav("detail", { id });
}

async function saveSettings(f, fb) {
  const fd = new FormData(f);
  const patch = {
    legal_name: fd.get("legal_name"),
    address: fd.get("address"),
    phones: fd.get("phones"),
    email: fd.get("email"),
    rate_usd: fd.get("rate_usd") === "" ? null : num(fd.get("rate_usd")),
    rate_eur: fd.get("rate_eur") === "" ? null : num(fd.get("rate_eur")),
    validity_days: Math.round(num(fd.get("validity_days"))),
    payment_modes: String(fd.get("payment_modes") || "").split("\n").map(x => x.trim()).filter(Boolean),
    conditions: fd.get("conditions"),
    signers_by_type: Object.fromEntries(Object.keys(TYPES).map(t => [t, fd.getAll("sg_" + t)])),
    updated_at: new Date().toISOString()
  };
  if (patch.rate_usd !== S.rate_usd || patch.rate_eur !== S.rate_eur) patch.rates_updated_at = new Date().toISOString();
  const { error } = await sb.from("doc_settings").update(patch).eq("id", true);
  if (error) throw error;
  TOAST("Réglages enregistrés");
  return nav("settings");
}

// ---------- Partage et PDF ----------
const LABELS = {
  fr: { wa: (t, n, name, solde) => `Bonjour ${name}, veuillez trouver ci-joint votre ${t} n° ${n} d'AFA Tours. Solde à payer : ${solde}. Merci de votre confiance.`,
        subj: (t, n) => `${t} n° ${n} : AFA Tours` },
  en: { wa: (t, n, name, solde) => `Hello ${name}, please find attached your ${t} no. ${n} from AFA Tours. Balance due: ${solde}. Thank you for your trust.`,
        subj: (t, n) => `${t} no. ${n}: AFA Tours` }
};

async function shareDoc(id, channel) {
  const { d, lines, pays } = await loadFull(id);
  if (d.status === "brouillon") throw new Error("Émettez le document avant de le partager");
  const lang = d.lang === "en" ? "en" : "fr";
  const t = TYPES[d.type][lang];
  const solde = soldeOf(d, lines, pays);
  const text = LABELS[lang].wa(t, d.number, d.client_name, fmtF(solde));
  const subject = LABELS[lang].subj(t, d.number);
  const name = `${d.number}.pdf`;
  const blob = await buildPdf(d, lines, pays);

  if (channel === "pdf") return saveBlob(blob, name);

  const file = new File([blob], name, { type: "application/pdf" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { return await navigator.share({ files: [file], title: subject, text }); }
    catch (e) { if (e.name === "AbortError") return; }
  }
  // Repli (ordinateur) : téléchargement du PDF puis ouverture du message pré-rédigé
  saveBlob(blob, name);
  if (channel === "wa") {
    const phone = afaWaDigits(d.client_phone);
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  } else {
    window.location.href = `mailto:${encodeURIComponent(d.client_email || "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text + "\n\n(PDF joint : " + name + ")")}`;
  }
  TOAST("PDF téléchargé : joignez-le au message ouvert.");
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function loadJs(src) {
  return new Promise((ok, ko) => {
    if (window.jspdf) return ok();
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => ko(new Error("Générateur PDF indisponible"));
    document.head.appendChild(s);
  });
}

function loadLogo() {
  return new Promise(ok => {
    const i = new Image();
    i.onload = () => {
      try {
        const cv = document.createElement("canvas");
        cv.width = i.naturalWidth; cv.height = i.naturalHeight;
        cv.getContext("2d").drawImage(i, 0, 0);
        ok(cv.toDataURL("image/jpeg", 0.92));
      } catch (e) { ok(null); }
    };
    i.onerror = () => ok(null);
    i.src = "afa-tours-logo.jpg";
  });
}

// Document A4 : en-tête charte AFA, lignes, totaux, acomptes, solde, signatures, cachet
// ---------- PDF : mise en page identique à la facture de référence ----------
const NUM_UN = ["", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf"];
const NUM_DIZ = ["", "", "vingt", "trente", "quarante", "cinquante", "soixante", "soixante", "quatre-vingt", "quatre-vingt"];
function nombreSousCent(n) {
  if (n < 20) return NUM_UN[n];
  let d = Math.floor(n / 10), u = n % 10;
  if (d === 7 || d === 9) { // soixante-dix… / quatre-vingt-dix…
    const r = 10 + u;
    if (d === 7) return "soixante-" + (r === 11 ? "et-onze" : NUM_UN[r]);
    return "quatre-vingt-" + NUM_UN[r];
  }
  if (d === 8) return u === 0 ? "quatre-vingts" : "quatre-vingt" + (u ? "-" + NUM_UN[u] : "");
  return NUM_DIZ[d] + (u === 1 ? "-et-un" : u ? "-" + NUM_UN[u] : "");
}
function nombreEnLettres(n) {
  n = Math.round(n);
  if (n === 0) return "zéro";
  const parts = [];
  const mil = Math.floor(n / 1e6), reste = n % 1e6;
  if (mil) parts.push(mil === 1 ? "un million" : nombreEnLettres(mil) + " millions");
  const milliers = Math.floor(reste / 1000), r3 = reste % 1000;
  if (milliers) parts.push(milliers === 1 ? "mille" : nombreEnLettres(milliers) + " mille");
  if (r3) {
    const c = Math.floor(r3 / 100), r2 = r3 % 100;
    if (c) parts.push((c === 1 ? "" : NUM_UN[c] + " ") + "cent" + (c > 1 && r2 === 0 ? "s" : ""));
    if (r2) parts.push(nombreSousCent(r2));
  }
  return parts.join(" ");
}
function loadDataUrl(src) {
  return fetch(src).then(r => r.blob()).then(b => new Promise(ok => {
    const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(b);
  }));
}
const SIGNER_FULL = { leonel: { name: "Léonel Mouïdine AFFOGNON", title: "Manager" }, ferdinand: { name: "Alladé Ferdinand AFFOGNON", title: "Promoteur" } };

async function buildPdf(d, lines, pays) {
  await loadJs("vendor/jspdf.umd.min.js");
  const logo = await loadLogo();
  let sigImg = null;
  try { sigImg = await loadDataUrl("img/signature-ferdinand.png"); } catch (e) { sigImg = null; }
  const J = window.jspdf.jsPDF;
  const doc = new J({ unit: "mm", format: "a4" });
  const ORANGE = [217, 130, 43], DARK = [59, 20, 16], RED = [160, 32, 44], CREAM = [255, 247, 236], GREY = [107, 107, 107], LINE = [221, 221, 221];
  const WHITE = [255, 255, 255];
  const M = 18, R = 192, W = 210, BOTTOM = 262;
  const clean = t => String(t ?? "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/ | /g, " ").replace(/•/g, "·").replace(/[^\x09\x0A\x0D\x20-\x7E -ÿ€]/g, "");
  const f = v => sep(v) + " FCFA";
  const total = d.total_fcfa != null ? num(d.total_fcfa) : Math.ceil(subtotalOf(lines) / 500) * 500;
  const paid = paidOf(pays);
  const solde = total - paid;
  const titre = d.type === "DEV" ? "DEVIS" : d.type === "REC" ? "REÇU" : "FACTURE";
  const sousTitre = d.type === "FP" ? "PRO FORMA" : "";
  const nomDoc = { DEV: "le présent devis", FP: "la présente facture pro forma", FAC: "la présente facture", REC: "le présent reçu" }[d.type];
  const parts = String(d.participants || "").split("\n").map(s => s.trim()).filter(Boolean);
  const effectif = parts.length || lines.reduce((s, l) => s + num(l.quantity), 0);
  const prog = String(d.programme || "").split("\n").map(s => s.trim()).filter(Boolean);
  let y = 0;

  const text = (t, x, yy, opt = {}) => doc.text(clean(t), x, yy, opt);
  const font = (style, size, color) => { doc.setFont("helvetica", style); doc.setFontSize(size); doc.setTextColor(...color); };
  const ensure = h => { if (y + h > BOTTOM) { doc.addPage(); y = 20; } };

  // Bandeau orange et logo
  doc.setFillColor(...ORANGE); doc.rect(0, 0, W, 4, "F");
  if (logo) doc.addImage(logo, "JPEG", M, 14, 33, 33 * 718 / 694);
  font("bold", 13, DARK); text("AFA TOURS INNOVANT", 60, 22);
  font("bold", 8.5, ORANGE); text("AFRIQUE AUTHENTIQUE INNOVANT", 60, 28.5);
  font("normal", 8.5, [70, 60, 55]);
  text("Porto-Novo, Bénin", 60, 37);
  text("Tél. : +229 01 97 16 56 46", 60, 42);
  text("RCCM : RB/PN/25/A 112583  |  IFU : 0301910727532", 60, 47);

  // Titre et références à droite
  font("bold", 22, RED); text(titre, R, 23, { align: "right" });
  if (sousTitre) { font("bold", 13, DARK); text(sousTitre, R, 31, { align: "right" }); }
  font("normal", 8, GREY);
  text("Numéro : " + (d.number || "à l'émission"), R, 38.5, { align: "right" });
  text("Date d'émission : " + fmtDate(d.issued_at || d.created_at), R, 43.5, { align: "right" });
  if (d.date_prestation) { font("bold", 8.5, DARK); text("Date de prestation : " + d.date_prestation, R, 49, { align: "right" }); }

  doc.setDrawColor(...ORANGE); doc.setLineWidth(0.9); doc.line(M, 58, R, 58);

  // Client et prestation
  doc.setFillColor(...CREAM); doc.roundedRect(M, 64, R - M, 28, 3, 3, "F");
  doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(95, 69, 95, 88);
  font("bold", 7.5, ORANGE); text("CLIENT", 22, 70.5);
  font("bold", 10, DARK); text(d.client_name || "", 22, 76.5);
  font("normal", 8.5, GREY);
  const contact = [d.client_country, d.client_phone, d.client_email].filter(Boolean).join("  ·  ");
  if (contact) text(contact, 22, 82);
  font("bold", 7.5, ORANGE); text("PRESTATION", 100, 70.5);
  const presLines = String(d.prestation || (lines[0] ? lines[0].label : "")).split("\n").map(s => s.trim()).filter(Boolean);
  font("bold", 10, DARK);
  presLines.slice(0, 2).forEach((t, i) => text(t, 100, 76.5 + i * 5));
  font("normal", 8.5, GREY);
  if (effectif) text("Effectif prévu : " + effectif + " participants", 100, 86.5);
  y = 100;

  // Programme (facultatif)
  if (prog.length) {
    font("bold", 9, DARK); text("PROGRAMME DU CIRCUIT", M, y); y += 4;
    prog.forEach((ligne, i) => {
      ensure(20);
      const [titreEtape, ...reste] = ligne.split(" — ");
      doc.setFillColor(...CREAM); doc.roundedRect(M, y, R - M, 17, 2.5, 2.5, "F");
      font("bold", 13, ORANGE); text(String(i + 1).padStart(2, "0"), 24, y + 10.5);
      font("bold", 9.5, DARK); text(titreEtape.toUpperCase(), 36, y + 7);
      if (reste.length) { font("normal", 8.5, GREY); doc.splitTextToSize(clean(reste.join(" — ")), R - 40).slice(0, 2).forEach((t, k) => text(t, 36, y + 12 + k * 4)); }
      y += 20;
    });
    y += 2;
  }

  // Participants (colonne gauche) et destinataire du paiement (colonne droite), côte à côte
  const billing = String(d.billing_block || "").split("\n").map(s => s.trim()).filter(Boolean);
  const hauteurBloc = Math.max(
    parts.length ? 5 + Math.ceil(parts.length / 2) * 4.8 : 0,
    billing.length ? 5 + billing.length * 4.2 : 0
  );
  if (hauteurBloc) {
    ensure(hauteurBloc + 4);
    const yBloc = y;
    if (parts.length) {
      font("bold", 9, DARK); text("PARTICIPANTS", M, yBloc);
      const half = Math.ceil(parts.length / 2);
      font("normal", 9, DARK);
      parts.forEach((n, i) => {
        const col = i < half ? 0 : 1, row = i < half ? i : i - half;
        text(`${i + 1}. ${n}`, M + col * 46, yBloc + 5 + row * 4.8);
      });
    }
    if (billing.length) {
      font("bold", 8, GREY); text("DESTINATAIRE DU PAIEMENT", 110, yBloc);
      font("normal", 9, DARK);
      billing.forEach((t, i) => text(t, 110, yBloc + 5 + i * 4.2));
    }
    y += hauteurBloc + 4;
  }

  // Détail de facturation
  ensure(40);
  font("bold", 9, DARK); text("DÉTAIL DE FACTURATION", M, y); y += 4;
  doc.setFillColor(...DARK); doc.rect(M, y, R - M, 9, "F");
  font("bold", 8, WHITE);
  text("DÉSIGNATION", 21, y + 5.8); text("QTÉ", 96, y + 5.8); text("PRIX UNITAIRE", 116, y + 5.8); text("MONTANT", R - 4, y + 5.8, { align: "right" });
  y += 9;
  lines.forEach(l => {
    const detail = l.details ? doc.splitTextToSize(clean(l.details), 70) : [];
    const h = 10 + detail.length * 4;
    ensure(h + 2);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.25); doc.rect(M, y, R - M, h);
    font("bold", 9.5, DARK); text(l.label, 21, y + 6.5);
    if (detail.length) { font("normal", 8, GREY); detail.forEach((t, k) => text(t, 21, y + 11 + k * 4)); }
    font("normal", 9.5, DARK);
    text(`${num(l.quantity)} ${d.type === "FAC" || d.type === "FP" ? "pers." : ""}`.trim(), 96, y + 6.5);
    text(f(l.unit_price_fcfa), 116, y + 6.5);
    font("bold", 9.5, DARK); text(f(Math.round(num(l.quantity) * num(l.unit_price_fcfa))), R - 4, y + 6.5, { align: "right" });
    y += h;
  });
  y += 7;

  // Total
  ensure(40);
  const unit = lines.length === 1 ? num(lines[0].unit_price_fcfa) : 0;
  const soustitre = [
    effectif && unit ? `${effectif} participants × ${sep(unit)} FCFA par personne` : "",
    paid > 0 ? `Total ${f(total)} · Acomptes reçus ${f(paid)}` : ""
  ].filter(Boolean).join("   ");
  doc.setFillColor(...RED); doc.roundedRect(M, y, R - M, 17, 2.5, 2.5, "F");
  font("bold", 11, WHITE); text(paid > 0 ? "SOLDE À PAYER" : "MONTANT TOTAL À PAYER", 23, y + 7.5);
  font("normal", 8, WHITE); if (soustitre) text(soustitre, 23, y + 12.8);
  font("bold", 16, WHITE); text(f(paid > 0 ? solde : total), R - 6, y + 11, { align: "right" });
  y += 20;

  // Arrêté de la somme en lettres
  const etiquette = `Arrêté ${nomDoc} à la somme de : `;
  font("bold", 9, DARK); text(etiquette, M, y);
  const wEt = doc.getTextWidth(clean(etiquette));
  font("normal", 9, DARK);
  const lettres = clean(`${nombreEnLettres(paid > 0 ? solde : total)} francs CFA (${sep(paid > 0 ? solde : total)} FCFA).`);
  const coupe = doc.splitTextToSize(lettres, R - M - wEt);
  text(coupe[0], M + wEt, y);
  coupe.slice(1).forEach((t, i) => text(t, M, y + 5 + i * 5));
  y += 5 + (coupe.length - 1) * 5 + 5;
  font("italic", 8, GREY); text("Aucune TVA n'est ajoutée à ce document.", M, y);
  y += 4;

  // Signatures (sans cachet)
  const sy = Math.max(y + 4, 240);
  // Seule la signature de M. Ferdinand figure sur les documents (comme la facture de référence)
  const signataires = (d.signers || []).filter(k => k === "ferdinand" && SIGNER_FULL[k] && sigImg);
  let sg = sy;
  if (sy + 30 > 284) { doc.addPage(); sg = 30; }
  doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(M, sg - 3, R, sg - 3);
  font("bold", 9, DARK); text("LE CLIENT", M, sg + 1);
  font("normal", 8, GREY); text("Nom et signature", M, sg + 22);
  if (signataires.length) {
    font("bold", 9, DARK); text("POUR AFA TOURS INNOVANT", 109, sg + 1);
    signataires.forEach((k, i) => {
      const x0 = signataires.length === 1 ? 128 : 110 + i * 42;
      if (k === "ferdinand" && sigImg) doc.addImage(sigImg, "PNG", x0, sg + 3, 38, 38 * 144 / 256);
      else { doc.setDrawColor(...DARK); doc.setLineWidth(0.3); doc.line(x0, sg + 21, x0 + 38, sg + 21); }
      font("bold", 8, DARK); text(SIGNER_FULL[k].name, x0, sg + 25.5);
      font("normal", 8, GREY); text(SIGNER_FULL[k].title, x0, sg + 29.5);
    });
  }

  // Pied de page
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    font("normal", 7.5, GREY);
    text("AFA TOURS INNOVANT  ·  AFRIQUE AUTHENTIQUE INNOVANT  ·  Porto-Novo, Bénin", W / 2, 291, { align: "center" });
    if (pages > 1) text(`${p} / ${pages}`, R, 295, { align: "right" });
  }
  return doc.output("blob");
}
