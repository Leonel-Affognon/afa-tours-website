// Mise en page des e-mails AFA Tours (HTML compatible Gmail, Outlook, iPhone, Android).
// Couleurs de la marque : brun #2F0E09, orange #EA8032, rouge #A8231C, crème #FFF8F0.

const SITE = "https://afatoursinnovant.com/";
const LOGO = SITE + "afa-tours-logo.jpg";
const BROWN = "#2F0E09", ORANGE = "#EA8032", RED = "#A8231C", CREAM = "#FFF8F0", INK = "#2C211B", MUTED = "#6F625A", LINE = "#EADFD3";
const FONT = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";

export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

// Numéro béninois -> format international pour tel: et WhatsApp
export function intl(phone?: string | null) {
  let d = String(phone || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 10 && d.startsWith("01")) d = "229" + d;
  if (d.length === 8) d = "22901" + d;
  return d;
}

export function button(label: string, href: string, color = ORANGE, text = "#FFFFFF") {
  return `<a href="${esc(href)}" style="${FONT}display:inline-block;background:${color};color:${text};text-decoration:none;font-size:14px;font-weight:600;padding:11px 20px;border-radius:8px;margin:4px 6px 4px 0">${esc(label)}</a>`;
}

const smallBtn = (label: string, href: string, color: string) =>
  `<a href="${esc(href)}" style="${FONT}display:inline-block;border:1px solid ${color};color:${color};text-decoration:none;font-size:13px;font-weight:600;padding:6px 12px;border-radius:6px;margin:6px 6px 0 0">${esc(label)}</a>`;

// Tableau « libellé : valeur »
export function details(rows: [string, string | null | undefined][]) {
  const r = rows.filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== "");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};border-radius:10px;border-collapse:separate;background:${CREAM};margin:18px 0">${
    r.map(([k, v], i) => `<tr><td style="${FONT}padding:11px 16px;font-size:13px;color:${MUTED};width:38%;vertical-align:top;${i ? `border-top:1px solid ${LINE};` : ""}">${esc(k)}</td><td style="${FONT}padding:11px 16px;font-size:14px;color:${INK};font-weight:600;vertical-align:top;${i ? `border-top:1px solid ${LINE};` : ""}">${v}</td></tr>`).join("")
  }</table>`;
}

export function sectionTitle(t: string) {
  return `<p style="${FONT}margin:26px 0 8px;font-size:12px;letter-spacing:1.4px;text-transform:uppercase;color:${RED};font-weight:700">${esc(t)}</p>`;
}

export function paragraph(t: string) {
  return `<p style="${FONT}margin:0 0 14px;font-size:15px;line-height:1.6;color:${INK}">${t}</p>`;
}

export function quote(t: string) {
  return `<div style="${FONT}margin:16px 0;padding:14px 16px;border-left:4px solid ${ORANGE};background:${CREAM};font-size:14px;line-height:1.6;color:${INK};white-space:pre-line">${esc(t)}</div>`;
}

// Carte d'une réservation (récapitulatifs)
export function bookingCard(b: any, note = "") {
  const p = intl(b.phone);
  const line = [b.tour_name || "Demande personnalisée", (b.party_size ? b.party_size + " pers." : ""), b.preferred_date ? "le " + b.preferred_date.split("-").reverse().join("/") : "date à définir"].filter(Boolean).join(" · ");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};border-radius:10px;border-collapse:separate;margin:0 0 10px"><tr><td style="${FONT}padding:14px 16px">
    <span style="display:inline-block;background:${BROWN};color:#fff;font-size:11px;font-weight:700;letter-spacing:.6px;padding:3px 8px;border-radius:4px">${esc(b.reference || "")}</span>
    ${note ? `<span style="display:inline-block;color:${RED};font-size:12px;font-weight:600;margin-left:8px">${esc(note)}</span>` : ""}
    <div style="font-size:16px;font-weight:700;color:${INK};margin-top:8px">${esc(b.full_name || "")}</div>
    <div style="font-size:13px;color:${MUTED};margin-top:3px">${esc(line)}</div>
    ${p ? smallBtn("Appeler", "tel:+" + p, BROWN) + smallBtn("WhatsApp", "https://wa.me/" + p, "#1E8E4E") : ""}
  </td></tr></table>`;
}

// Gabarit complet
export function layout(o: { eyebrow: string; title: string; preheader?: string; body: string; cta?: [string, string]; lang?: string; audience?: "team" | "client" }) {
  const en = o.lang === "en";
  const team = o.audience !== "client";
  const foot = team
    ? (en ? "Automatic message from the AFA Tours website." : "Message automatique envoyé par le site AFA Tours.")
    : (en ? "WhatsApp / call (English): +229 01 61 95 68 04 · afatours23@gmail.com" : "WhatsApp / appel : +229 01 97 16 56 46 · afatours23@gmail.com");
  return `<!DOCTYPE html><html lang="${en ? "en" : "fr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(o.title)}</title></head>
<body style="margin:0;padding:0;background:#F3ECE4">
<span style="display:none!important;opacity:0;color:transparent;height:0;width:0;overflow:hidden">${esc(o.preheader || o.title)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3ECE4"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:14px;overflow:hidden;border-collapse:separate">
  <tr><td style="background:${BROWN};padding:20px 28px">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td style="vertical-align:middle"><img src="${LOGO}" width="52" height="52" alt="AFA Tours" style="display:block;border-radius:8px;border:0"></td>
      <td style="vertical-align:middle;padding-left:14px;${FONT}">
        <div style="color:#FFFFFF;font-size:19px;font-weight:700;letter-spacing:1.5px">AFA TOURS</div>
        <div style="color:${ORANGE};font-size:12px;letter-spacing:.4px;margin-top:2px">${en ? "Discover Africa through Benin" : "Découvrez l’Afrique à travers le Bénin"}</div>
      </td></tr></table>
  </td></tr>
  <tr><td style="height:4px;background:${ORANGE};line-height:4px;font-size:0">&nbsp;</td></tr>
  <tr><td style="padding:30px 28px 10px;${FONT}">
    <p style="margin:0 0 6px;font-size:12px;letter-spacing:1.6px;text-transform:uppercase;color:${ORANGE};font-weight:700">${esc(o.eyebrow)}</p>
    <h1 style="margin:0 0 18px;font-size:23px;line-height:1.3;color:${BROWN};font-weight:700">${esc(o.title)}</h1>
    ${o.body}
    ${o.cta ? `<div style="margin:24px 0 8px">${button(o.cta[0], o.cta[1])}</div>` : ""}
  </td></tr>
  <tr><td style="padding:22px 28px 26px;border-top:1px solid ${LINE};${FONT}">
    <p style="margin:0;font-size:13px;color:${BROWN};font-weight:700">AFA Tours · Afrique Authentique Innovant</p>
    <p style="margin:4px 0 0;font-size:12px;line-height:1.6;color:${MUTED}">Porto-Novo, Bénin · <a href="${SITE}" style="color:${RED};text-decoration:none">${en ? "Website" : "Site web"}</a><br>${esc(foot)}</p>
  </td></tr>
</table>
</td></tr></table></body></html>`;
}
