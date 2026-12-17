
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
      <td><input name="l_label" value="${esc(l.label)}" required placeholder="Ex. Circuit Adjarra"><input name="l_details" value="${esc(l.details || "")}" placeholder="Détail (facultatif)"></td>
      <td><input name="l_qty" type="number" min="0.01" step="any" value="${esc(l.quantity)}" style="width:80px"></td>
      <td><input name="l_price" type="number" min="0" step="any" value="${esc(l.unit_price_fcfa)}" style="width:120px"></td>
      <td><button type="button" class="sx-btn" data-doc-act="rmline">✕</button></td></tr>`;

  c.innerHTML = `
    <div class="ad-head"><div><h2>${d ? "Modifier le brouillon" : esc(NEW_LABEL[t])}</h2>
      <p class="ad-intro">Renseignez le client et les lignes. Vous pourrez modifier le brouillon tant qu'il n'est pas émis.</p></div>
      <button class="sx-btn" type="button" data-doc-act="back">← Retour</button></div>
    <form data-doc-form="save" data-id="${esc(id || "")}" data-type="${t}" class="admin-grid">
      <label>Nom du client<input name="client_name" list="doc-client-names" required value="${esc(d?.client_name || "")}"></label>
      <datalist id="doc-client-names">${(clients || []).map(x => `<option value="${esc(x.name)}">`).join("")}</datalist>
      <label>Téléphone (WhatsApp)<input name="client_phone" value="${esc(d?.client_phone || "")}" placeholder="+229 …"></label>
      <label>E-mail<input name="client_email" type="email" value="${esc(d?.client_email || "")}"></label>
      <label>Pays<input name="client_country" value="${esc(d?.client_country || "")}"></label>
      <label>Langue du document<select name="lang"><option value="fr" ${d?.lang !== "en" ? "selected" : ""}>Français</option><option value="en" ${d?.lang === "en" ? "selected" : ""}>English</option></select></label>
      <label>Valable jusqu'au<input name="valid_until" type="date" value="${esc(d?.valid_until || (t === "DEV" ? new Date(Date.now() + S.validity_days * 864e5).toISOString().slice(0, 10) : ""))}"></label>
      <fieldset class="catalog-wide"><legend>Devises affichées</legend>
        <label><input type="checkbox" checked disabled> FCFA</label>
        <label><input type="checkbox" name="cur" value="USD" ${curs.includes("USD") ? "checked" : ""}> USD</label>
        <label><input type="checkbox" name="cur" value="EUR" ${curs.includes("EUR") ? "checked" : ""}> EUR</label>
      </fieldset>
      <fieldset class="catalog-wide"><legend>Signataires</legend>
        ${Object.keys(SIGNERS).map(k => `<label><input type="checkbox" name="signer" value="${k}" ${signers.includes(k) ? "checked" : ""}> ${esc(SIGNERS[k].name)} (${esc(SIGNERS[k].title)})</label>`).join("")}
      </fieldset>
      <fieldset class="catalog-wide"><legend>Lignes</legend>
        <table class="admin-table"><thead><tr><th>Désignation / détail</th><th>Qté</th><th>Prix unitaire (F)</th><th></th></tr></thead>
        <tbody data-lines>${rows.map(lineInputs).join("")}</tbody></table>
        <button type="button" class="sx-btn" data-doc-act="addline">+ Ajouter une ligne</button>
      </fieldset>
      <label class="catalog-wide">Participants (un par ligne, facultatif)<textarea name="participants" rows="4">${esc(d?.participants || "")}</textarea></label>
      <label class="catalog-wide">Destinataire du paiement (bloc affiché sur la facture, facultatif)<textarea name="billing_block" rows="5">${esc(d?.billing_block || "")}</textarea></label>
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
    billing_block: String(fd.get("billing_block") || "").trim() || null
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
async function buildPdf(d, lines, pays) {
  await loadJs("vendor/jspdf.umd.min.js");
  const logo = await loadLogo();
  const J = window.jspdf.jsPDF;
  const doc = new J({ unit: "mm", format: "a4" });
  const C = { brown: [42, 12, 7], orange: [232, 131, 47], red: [181, 29, 39], mute: [110, 90, 84], line: [226, 214, 200], cream: [251, 246, 239] };
  const W = 210, M = 16;
  const lang = d.lang === "en" ? "en" : "fr";
  const T = TYPES[d.type][lang];
  const clean = t => String(t ?? "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/ | /g, " ").replace(/[^\x09\x0A\x0D\x20-\x7E -ÿ€]/g, "");
  const money = (v, cur) => clean(cur === "FCFA" ? fmtF(v) : sep(v) + " " + cur);
  let y = 0;

  // En-tête
  doc.setFillColor(...C.brown); doc.rect(0, 0, W, 34, "F");
  doc.setFillColor(...C.orange); doc.rect(0, 34, W, 1.6, "F");
  let x = M;
  if (logo) { doc.addImage(logo, "JPEG", M, 5, 24, 24); x = M + 29; }
  doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(18);
  doc.text("AFA TOURS", x, 16);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...C.orange);
  doc.text(clean(lang === "en" ? "Authentic Innovative Africa" : "Afrique Authentique Innovant"), x, 22);
  doc.setFont("helvetica", "bold"); doc.setFontSize(16); doc.setTextColor(255, 255, 255);
  doc.text(clean(T.toUpperCase()), W - M, 16, { align: "right" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(10);
  doc.text(clean((d.number || "") + "  ·  " + fmtDate(d.issued_at || d.created_at)), W - M, 23, { align: "right" });
  y = 46;

  // Client
  doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(...C.mute);
  doc.text(clean(lang === "en" ? "BILLED TO" : "FACTURÉ À"), M, y);
  doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(...C.brown);
  doc.text(clean(d.client_name), M, y + 6);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...C.mute);
  const cl = [d.client_country, d.client_phone, d.client_email].filter(Boolean).join("  ·  ");
  if (cl) doc.text(clean(cl), M, y + 11);
  if (d.valid_until && d.type === "DEV") {
    doc.text(clean((lang === "en" ? "Valid until: " : "Valable jusqu'au : ") + fmtDate(d.valid_until)), W - M, y + 6, { align: "right" });
  }
  y += 20;

  // Participants (deux colonnes)
  const parts = String(d.participants || "").split("\n").map(s => s.trim()).filter(Boolean);
  if (parts.length) {
    const half = Math.ceil(parts.length / 2);
    if (y + 8 + half * 4.6 > 262) { doc.addPage(); y = 20; }
    doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(...C.mute);
    doc.text(clean(lang === "en" ? "PARTICIPANTS" : "PARTICIPANTS"), M, y);
    y += 5;
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...C.brown);
    parts.forEach((n, i) => {
      const col = i < half ? 0 : 1;
      const row = i < half ? i : i - half;
      doc.text(clean(`${i + 1}. ${n}`), M + col * ((W - 2 * M) / 2), y + row * 4.6);
    });
    y += half * 4.6 + 6;
  }

  // Tableau des lignes
  const cols = [M, W - M - 70, W - M - 40, W - M];
  const PAGE_BOTTOM = 262; // au-delà, on passe à une page suivante
  const drawHead = () => {
    doc.setFillColor(...C.brown); doc.rect(M, y, W - 2 * M, 8, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(255, 255, 255);
    doc.text(clean(lang === "en" ? "Description" : "Désignation"), cols[0] + 2, y + 5.5);
    doc.text(clean(lang === "en" ? "Qty" : "Qté"), cols[1] + 4, y + 5.5, { align: "right" });
    doc.text(clean(lang === "en" ? "Unit price" : "Prix unitaire"), cols[2] + 26, y + 5.5, { align: "right" });
    doc.text(clean(lang === "en" ? "Amount" : "Montant"), cols[3] - 2, y + 5.5, { align: "right" });
    y += 8;
  };
  drawHead();
  lines.forEach((l, i) => {
    const detail = l.details ? doc.splitTextToSize(clean(l.details), 100) : [];
    const h = 8 + detail.length * 4.2;
    if (y + h > PAGE_BOTTOM) { doc.addPage(); y = 20; drawHead(); }
    if (i % 2) { doc.setFillColor(...C.cream); doc.rect(M, y, W - 2 * M, h, "F"); }
    doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(...C.brown);
    doc.text(clean(l.label), cols[0] + 2, y + 5.5);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.8); doc.setTextColor(...C.mute);
    detail.forEach((t, k) => doc.text(t, cols[0] + 2, y + 10 + k * 4.2));
    doc.setFontSize(10); doc.setTextColor(0, 0, 0);
    doc.text(String(num(l.quantity)), cols[1] + 4, y + 5.5, { align: "right" });
    doc.text(money(l.unit_price_fcfa, "FCFA"), cols[2] + 26, y + 5.5, { align: "right" });
    doc.text(money(Math.round(num(l.quantity) * num(l.unit_price_fcfa)), "FCFA"), cols[3] - 2, y + 5.5, { align: "right" });
    y += h;
    doc.setDrawColor(...C.line); doc.setLineWidth(0.2); doc.line(M, y, W - M, y);
  });

  // Totaux (bloc d'environ 70 mm : on change de page si besoin)
  y += 8;
  if (y > 190) { doc.addPage(); y = 20; }
  const total = d.total_fcfa != null ? num(d.total_fcfa) : Math.ceil(subtotalOf(lines) / 500) * 500;
  const paid = paidOf(pays);
  const solde = total - paid;
  const tx = W - M - 78;
  const row = (label, value, bold, color) => {
    doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(10);
    doc.setTextColor(...(color || C.brown));
    doc.text(clean(label), tx, y);
    doc.text(clean(value), W - M, y, { align: "right" });
    y += 6;
  };
  row(lang === "en" ? "Total FCFA" : "Total FCFA", money(total, "FCFA"), true);
  (d.currencies || []).filter(c => c !== "FCFA").forEach(cur => {
    const v = cur === "USD" ? d.total_usd ?? null : d.total_eur ?? null;
    if (v != null) row("Total " + cur, money(v, cur));
  });
  if (pays.length) {
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...C.mute);
    pays.forEach(p => {
      const txt = (lang === "en" ? "Received " : "Reçu ") + fmtDate(p.paid_on) + " · " + p.method;
      doc.text(clean(txt), tx, y);
      doc.text(clean(money(p.amount, p.currency)), W - M, y, { align: "right" });
      y += 5;
    });
    row(lang === "en" ? "Deposits received" : "Acomptes reçus", money(paid, "FCFA"));
  }
  doc.setFillColor(...C.red); doc.roundedRect(tx - 4, y - 5, W - M - tx + 4, 9, 2, 2, "F");
  doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(11);
  doc.text(clean(lang === "en" ? "Balance due" : "Solde à payer"), tx, y + 1);
  doc.text(clean(money(solde, "FCFA")), W - M - 2, y + 1, { align: "right" });
  y += 12;

  // Destinataire du paiement (si renseigné)
  const billing = String(d.billing_block || "").split("\n").map(s => s.trim()).filter(Boolean);
  if (billing.length) {
    if (y + 8 + billing.length * 4.2 > 262) { doc.addPage(); y = 20; }
    doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(...C.mute);
    doc.text(clean(lang === "en" ? "PAYMENT RECIPIENT" : "DESTINATAIRE DU PAIEMENT"), M, y);
    y += 5;
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...C.brown);
    billing.forEach(t => { doc.text(clean(t), M, y); y += 4.2; });
    y += 6;
  }

  // Conditions
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...C.mute);
  const cond = doc.splitTextToSize(clean(S.conditions), W - 2 * M);
  doc.text(cond, M, y);
  y += cond.length * 4 + 10;

  // Signatures + cachet
  const signers = (d.signers || []).map(k => SIGNERS[k]).filter(Boolean);
  if (y + 40 > 262) { doc.addPage(); y = 20; }
  const sigY = Math.max(y, 232);
  const slots = signers.length ? signers.length : 0;
  const colW = 70;
  signers.forEach((s, i) => {
    const sx = slots === 1 ? M : M + i * (W - 2 * M - colW);
    doc.setDrawColor(...C.brown); doc.setLineWidth(0.3); doc.line(sx, sigY + 18, sx + colW, sigY + 18);
    doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(...C.brown);
    doc.text(clean(s.name), sx, sigY + 23);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...C.mute);
    doc.text(clean(s.title), sx, sigY + 27.5);
  });
  // Cachet unique, centré au-dessus des signatures
  doc.setDrawColor(...C.red); doc.setLineWidth(0.6); doc.setLineDashPattern([1.2, 0.8], 0);
  doc.circle(W / 2, sigY + 4, 17, "S");
  doc.setLineDashPattern([], 0);
  doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(...C.red);
  doc.text("CACHET", W / 2, sigY + 2, { align: "center" });
  doc.text("AFA TOURS", W / 2, sigY + 6.5, { align: "center" });

  // Pied de page sur chaque page
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...C.line); doc.setLineWidth(0.3); doc.line(M, 280, W - M, 280);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...C.mute);
    doc.text(clean(S.phones), M, 285);
    doc.text(clean(S.email + "  ·  " + S.address), M, 289.5);
    if (pages > 1) doc.text(clean(`${p} / ${pages}`), W - M, 285, { align: "right" });
  }
  return doc.output("blob");
}
