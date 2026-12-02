import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { smtpSend } from "./smtp.ts";
import { layout, details, sectionTitle, paragraph, quote, bookingCard, esc, intl, button } from "./email.ts";

// Notifications automatiques AFA Tours : e-mail (HTML soigné + version texte) et WhatsApp, côté serveur.
// Déclenchée par les triggers de la base (nouvelle demande) et par pg_cron (récapitulatif quotidien, 07h Bénin).
// Sécurité : seuls les appels qui portent l'en-tête x-afa-notify (secret « afa_notify_secret » du coffre de la base) sont acceptés.
// Sans clés configurées, la fonction ne casse rien : elle journalise "non configuré".

const NUM_FR = "2290197165646", NUM_EN = "2290161956804";
const ADMIN = "https://afatoursinnovant.com/admin.html";
const env = (k: string) => Deno.env.get(k) || "";
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

const url = env("SUPABASE_URL");
const secret = (() => { try { return JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}").default; } catch { return ""; } })() || env("SUPABASE_SERVICE_ROLE_KEY");
const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

const teamEmails = () => (env("TEAM_EMAILS") || "afatours23@gmail.com,affognonleonelmouidine@gmail.com").split(",").map((s) => s.trim()).filter(Boolean);

type Mail = { subject: string; text: string; html: string };

// Envoi par le Gmail d'AFA Tours (mot de passe d'application GMAIL_APP_PASSWORD), sinon par Resend.
async function sendGmail(to: string[], m: Mail): Promise<[boolean, string]> {
  const user = env("GMAIL_USER") || "afatours23@gmail.com";
  try {
    await smtpSend({ user, pass: env("GMAIL_APP_PASSWORD").replace(/\s+/g, ""), fromName: "AFA Tours", to, replyTo: "afatours23@gmail.com", subject: m.subject, text: m.text, html: m.html });
    return [true, "sent (gmail)"];
  } catch (e) { return [false, ("gmail: " + String(e)).slice(0, 200)]; }
}

async function sendEmail(to: string[], m: Mail): Promise<[boolean, string]> {
  if (env("GMAIL_APP_PASSWORD")) return sendGmail(to, m);
  const key = env("RESEND_API_KEY");
  if (!key) return [false, "not_configured"];
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env("NOTIFY_FROM") || "AFA Tours <onboarding@resend.dev>", to, subject: m.subject, text: m.text, html: m.html, reply_to: "afatours23@gmail.com" }),
    });
    return [r.ok, r.ok ? "sent" : (await r.text()).slice(0, 200)];
  } catch (e) { return [false, String(e).slice(0, 200)]; }
}

async function sendWA(num: string, text: string): Promise<[boolean, string]> {
  try {
    if (env("WA_TOKEN") && env("WA_PHONE_ID")) {
      const r = await fetch("https://graph.facebook.com/v20.0/" + env("WA_PHONE_ID") + "/messages", {
        method: "POST", headers: { Authorization: "Bearer " + env("WA_TOKEN"), "Content-Type": "application/json" },
        body: JSON.stringify({ messaging_product: "whatsapp", to: num, type: "text", text: { body: text } }),
      });
      return [r.ok, r.ok ? "sent" : (await r.text()).slice(0, 200)];
    }
    const key = num === NUM_EN ? env("CALLMEBOT_KEY_EN") : env("CALLMEBOT_KEY_FR");
    if (!key) return [false, "not_configured"];
    const r = await fetch("https://api.callmebot.com/whatsapp.php?phone=" + num + "&text=" + encodeURIComponent(text) + "&apikey=" + encodeURIComponent(key));
    return [r.ok, r.ok ? "sent" : (await r.text()).slice(0, 200)];
  } catch (e) { return [false, String(e).slice(0, 200)]; }
}

// Réserve (kind,ref,channel) : retourne null si déjà traité (pas de doublon).
async function claim(kind: string, ref: string, channel: string) {
  const { data, error } = await db.from("notification_log").insert({ kind, ref, channel, ok: false, detail: "pending" }).select("id").maybeSingle();
  return !error && !!data ? data.id : null;
}
async function done(id: number, r: [boolean, string]) { await db.from("notification_log").update({ ok: r[0], detail: r[1] }).eq("id", id); }

async function alertTeam(kind: string, ref: string, mail: Mail, waFr: string, waEn: string, lang: string) {
  let id = await claim(kind, ref, "email");
  if (id) await done(id, await sendEmail(teamEmails(), mail));
  // WhatsApp : demande anglophone -> ligne anglaise ; demande francophone -> ligne française + ligne anglaise
  const targets = lang === "en" ? [NUM_EN] : [NUM_FR, NUM_EN];
  for (const n of targets) {
    id = await claim(kind, ref, "wa:" + n);
    if (id) await done(id, await sendWA(n, (n === NUM_EN && lang === "en") ? waEn : waFr));
  }
}

const okMail = (e?: string | null) => !!e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !/sans-email@/.test(e);

async function clientMail(kind: string, ref: string, to: string, mail: Mail) {
  if (!env("CLIENT_MAIL_ON") || !okMail(to)) return;
  const id = await claim(kind, ref, "client-email");
  if (id) await done(id, await sendEmail([to], mail));
}

const fmt = (d?: string | null) => d ? d.split("-").reverse().join("/") : "-";
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const longDate = (d?: string | null, en = false) => {
  if (!d) return en ? "date to be set" : "date à définir";
  const [y, m, j] = d.split("-").map(Number);
  return en ? `${MONTHS[m - 1]} ${j}, ${y}` : `${j === 1 ? "1er" : j} ${MOIS[m - 1]} ${y}`;
};
const firstName = (n?: string | null) => String(n || "").trim().split(/\s+/)[0] || "";
const langOf = (t?: string | null) => /Langue\s*:\s*en/i.test(t || "") ? "en" : "fr";
const contactLinks = (phone?: string | null, email?: string | null) => {
  const p = intl(phone);
  return [p ? `<a href="tel:+${p}" style="color:#A8231C;text-decoration:none">${esc(phone)}</a>` : "", okMail(email) ? `<a href="mailto:${esc(email)}" style="color:#A8231C;text-decoration:none">${esc(email)}</a>` : ""];
};

// ---------- Réservation : alerte équipe ----------
function bookingTeamMail(row: any, lang: string): Mail {
  const [tel, mail] = contactLinks(row.phone, row.email);
  const p = intl(row.phone);
  const extra = String(row.message || "").replace(/Langue\s*:\s*\w+/i, "").trim();
  const body =
    paragraph(`Une nouvelle demande vient d’arriver sur le site. Merci de contacter le client rapidement pour lui confirmer son programme.`) +
    details([
      ["Référence", esc(row.reference)],
      ["Client", esc(row.full_name)],
      ["Nationalité", row.nationality ? esc(row.nationality) : null],
      ["Circuit / séjour", esc(row.tour_name || "Demande personnalisée")],
      ["Voyageurs", esc(row.party_size)],
      ["Date souhaitée", esc(longDate(row.preferred_date))],
      ["Budget", row.budget ? esc(row.budget) : null],
      ["Téléphone", tel || "Non renseigné"],
      ["E-mail", mail || "Non renseigné"],
      ["Langue du client", lang === "en" ? "<span style=\"color:#A8231C\">Anglais — à traiter par la ligne anglaise</span>" : "Français"],
    ]) +
    (extra ? sectionTitle("Message du client") + quote(extra.slice(0, 1500)) : "") +
    (p ? `<div style="margin-top:6px">${button("Appeler le client", "tel:+" + p, "#2F0E09")}${button("Écrire sur WhatsApp", "https://wa.me/" + p, "#1E8E4E")}</div>` : "");
  const text = `Nouvelle demande de réservation\n\nRéférence : ${row.reference}\nClient : ${row.full_name}${row.nationality ? " (" + row.nationality + ")" : ""}\nCircuit / séjour : ${row.tour_name || "Demande personnalisée"}\nVoyageurs : ${row.party_size}\nDate souhaitée : ${longDate(row.preferred_date)}\nTéléphone : ${row.phone || "-"}\nE-mail : ${okMail(row.email) ? row.email : "-"}\nLangue : ${lang === "en" ? "anglais" : "français"}\n\nOuvrir l’espace admin : ${ADMIN}`;
  return {
    subject: `Nouvelle demande de réservation · ${row.reference} · ${row.full_name}${lang === "en" ? " (anglophone)" : ""}`,
    text,
    html: layout({ eyebrow: "Nouvelle demande", title: `${row.full_name} souhaite réserver`, preheader: `${row.tour_name || "Demande personnalisée"} · ${row.party_size} voyageur(s) · ${longDate(row.preferred_date)}`, body, cta: ["Traiter la demande dans l’espace admin", ADMIN] }),
  };
}

// ---------- Réservation : accusé de réception client ----------
function bookingAckMail(row: any, lang: string): Mail {
  const en = lang === "en", n = firstName(row.full_name);
  const body = en
    ? paragraph(`Dear ${esc(n)},`) + paragraph(`Thank you for choosing AFA Tours. We have received your request and our team is already preparing your program. We will contact you shortly to confirm every detail.`) +
      details([["Reference", esc(row.reference)], ["Trip", esc(row.tour_name || "Tailor-made trip")], ["Travelers", esc(row.party_size)], ["Preferred date", esc(longDate(row.preferred_date, true))]]) +
      paragraph(`Any question? Reply to this email or reach us on WhatsApp.`)
    : paragraph(`Bonjour ${esc(n)},`) + paragraph(`Merci d’avoir choisi AFA Tours. Nous avons bien reçu votre demande et notre équipe prépare déjà votre programme. Nous vous contactons très vite pour en confirmer chaque détail.`) +
      details([["Référence", esc(row.reference)], ["Voyage", esc(row.tour_name || "Voyage sur mesure")], ["Voyageurs", esc(row.party_size)], ["Date souhaitée", esc(longDate(row.preferred_date))]]) +
      paragraph(`Une question ? Répondez simplement à cet e-mail ou écrivez-nous sur WhatsApp.`);
  const wa = en ? "https://wa.me/" + NUM_EN : "https://wa.me/" + NUM_FR;
  return {
    subject: en ? `Your AFA Tours request ${row.reference} has been received` : `Votre demande ${row.reference} est bien reçue · AFA Tours`,
    text: en ? `Dear ${n},\n\nThank you for choosing AFA Tours. Your request ${row.reference} has been received. We will contact you shortly.\n\nWhatsApp / call (English): +229 01 61 95 68 04\nafatours23@gmail.com` : `Bonjour ${n},\n\nMerci d’avoir choisi AFA Tours. Votre demande ${row.reference} est bien reçue. Nous vous contactons très vite.\n\nWhatsApp / appel : +229 01 97 16 56 46\nafatours23@gmail.com`,
    html: layout({ eyebrow: en ? "Request received" : "Demande reçue", title: en ? "Thank you, your trip is in good hands" : "Merci, votre voyage est entre de bonnes mains", body, cta: [en ? "Chat with us on WhatsApp" : "Nous écrire sur WhatsApp", wa], lang, audience: "client" }),
  };
}

// ---------- Rappel client avant le voyage ----------
function tripReminderMail(b: any, days: number, lang: string): Mail {
  const en = lang === "en", n = firstName(b.full_name);
  const when = en ? (days === 1 ? "tomorrow" : `in ${days} days`) : (days === 1 ? "demain" : `dans ${days} jours`);
  const body = en
    ? paragraph(`Dear ${esc(n)},`) + paragraph(`Your trip with AFA Tours starts ${when}. We are looking forward to welcoming you in Benin.`) +
      details([["Reference", esc(b.reference)], ["Trip", esc(b.tour_name || "Your trip")], ["Date", esc(longDate(b.preferred_date, true))], ["Travelers", esc(b.party_size)]]) +
      paragraph(`A last-minute question about the meeting point or timing? Message us on WhatsApp.`)
    : paragraph(`Bonjour ${esc(n)},`) + paragraph(`Votre voyage avec AFA Tours commence ${when}. Toute l’équipe se réjouit de vous accueillir.`) +
      details([["Référence", esc(b.reference)], ["Voyage", esc(b.tour_name || "Votre voyage")], ["Date", esc(longDate(b.preferred_date))], ["Voyageurs", esc(b.party_size)]]) +
      paragraph(`Une question de dernière minute sur le point de rendez-vous ou l’horaire ? Écrivez-nous sur WhatsApp.`);
  return {
    subject: en ? `Your trip starts ${when} · AFA Tours` : `Votre voyage commence ${when} · AFA Tours`,
    text: en ? `Dear ${n},\n\nYour trip (${b.tour_name || b.reference}) starts ${when}, on ${longDate(b.preferred_date, true)}.\nWhatsApp / call (English): +229 01 61 95 68 04` : `Bonjour ${n},\n\nVotre voyage (${b.tour_name || b.reference}) commence ${when}, le ${longDate(b.preferred_date)}.\nWhatsApp / appel : +229 01 97 16 56 46`,
    html: layout({ eyebrow: en ? "Trip reminder" : "Rappel de voyage", title: en ? `See you ${when}!` : `À ${days === 1 ? "demain" : "très bientôt"} !`, body, cta: [en ? "Message us on WhatsApp" : "Nous écrire sur WhatsApp", "https://wa.me/" + (en ? NUM_EN : NUM_FR)], lang, audience: "client" }),
  };
}

// ---------- Confirmation / annulation de visite (client) ----------
function statusMail(row: any, lang: string, cancelled: boolean): Mail {
  const en = lang === "en", n = firstName(row.full_name);
  const wa = en ? "https://wa.me/" + NUM_EN : "https://wa.me/" + NUM_FR;
  const details_ = details([["Reference", esc(row.reference)], ["Trip", esc(row.tour_name || "Tailor-made trip")], ["Date", esc(longDate(row.preferred_date, en))]]);
  if (!cancelled) {
    return {
      subject: en ? `Your trip ${row.reference} is confirmed · AFA Tours` : `Votre visite ${row.reference} est confirmée · AFA Tours`,
      text: en ? `Dear ${n},\n\nYour trip ${row.reference} (${row.tour_name || "tailor-made"}) is confirmed for ${longDate(row.preferred_date, true)}.\nWhatsApp / call: +229 01 61 95 68 04` : `Bonjour ${n},\n\nVotre visite ${row.reference} (${row.tour_name || "sur mesure"}) est confirmée pour le ${longDate(row.preferred_date)}.\nWhatsApp / appel : +229 01 97 16 56 46`,
      html: layout({ eyebrow: en ? "Booking confirmed" : "Visite confirmée", title: en ? "Your trip is confirmed" : "Votre visite est confirmée", body: paragraph(en ? `Dear ${esc(n)},` : `Bonjour ${esc(n)},`) + paragraph(en ? "Good news: your trip with AFA Tours is confirmed. We look forward to welcoming you." : "Bonne nouvelle : votre voyage avec AFA Tours est confirmé. Toute l’équipe se réjouit de vous accueillir.") + details_ + paragraph(en ? "Any question? Message us on WhatsApp." : "Une question ? Écrivez-nous sur WhatsApp."), cta: [en ? "Chat with us on WhatsApp" : "Nous écrire sur WhatsApp", wa], lang, audience: "client" }),
    };
  }
  return {
    subject: en ? `Your request ${row.reference} has been cancelled · AFA Tours` : `Votre demande ${row.reference} a été annulée · AFA Tours`,
    text: en ? `Dear ${n},\n\nYour request ${row.reference} has been cancelled. If this is a mistake or you want to plan another date, reply to this email or write to us on WhatsApp.\nWhatsApp / call: +229 01 61 95 68 04` : `Bonjour ${n},\n\nVotre demande ${row.reference} a été annulée. Si c’est une erreur ou si vous souhaitez une autre date, répondez à cet e-mail ou écrivez-nous sur WhatsApp.\nWhatsApp / appel : +229 01 97 16 56 46`,
    html: layout({ eyebrow: en ? "Request cancelled" : "Demande annulée", title: en ? "Your request has been cancelled" : "Votre demande a été annulée", body: paragraph(en ? `Dear ${esc(n)},` : `Bonjour ${esc(n)},`) + paragraph(en ? "Your request has been cancelled. If this is a mistake or you would like another date, just reply to this email or write to us on WhatsApp." : "Votre demande a été annulée. Si c’est une erreur ou si vous souhaitez une autre date, répondez simplement à cet e-mail ou écrivez-nous sur WhatsApp.") + details_, cta: [en ? "Chat with us on WhatsApp" : "Nous écrire sur WhatsApp", wa], lang, audience: "client" }),
  };
}

async function onStatus(id: string) {
  const { data: row } = await db.from("bookings").select("*").eq("id", id).maybeSingle();
  if (!row) return { skipped: "row_not_found" };
  const lang = langOf(row.message);
  if (row.status === "confirmed") await clientMail("booking-confirmed", row.id, row.email, statusMail(row, lang, false));
  else if (row.status === "cancelled") await clientMail("booking-cancelled", row.id, row.email, statusMail(row, lang, true));
  return { ok: true, status: row.status };
}

// ---------- Récapitulatif équipe ----------
async function recapData() {
  const today = new Date(Date.now() + 3600e3).toISOString().slice(0, 10); // heure du Bénin (UTC+1)
  const day = (n: number) => new Date(Date.now() + 3600e3 + n * 864e5).toISOString().slice(0, 10);
  const live = ["new", "contacted", "quoted", "confirmed"];
  const { data: up } = await db.from("bookings").select("*").gte("preferred_date", today).lte("preferred_date", day(7)).in("status", live).order("preferred_date");
  const { data: pend } = await db.from("bookings").select("*").eq("status", "new").order("created_at");
  return { today, day, ups: up || [], pend: pend || [] };
}

const STATUS: Record<string, string> = { new: "Non confirmée", contacted: "Client contacté", quoted: "Devis envoyé", confirmed: "Confirmée" };

function recapMail(d: { today: string; day: (n: number) => string; ups: any[]; pend: any[] }, preview = false): Mail {
  const tToday = d.ups.filter((b) => b.preferred_date === d.today);
  const tTomorrow = d.ups.filter((b) => b.preferred_date === d.day(1));
  const tLater = d.ups.filter((b) => b.preferred_date > d.day(1));
  const age = (b: any) => { const h = Math.floor((Date.now() - new Date(b.created_at).getTime()) / 3600e3); return h < 24 ? `reçue il y a ${h} h` : `en attente depuis ${Math.floor(h / 24)} jour${h >= 48 ? "s" : ""}`; };
  const block = (title: string, list: any[], note: (b: any) => string) => list.length ? sectionTitle(`${title} (${list.length})`) + list.map((b) => bookingCard(b, note(b))).join("") : "";
  const empty = !d.ups.length && !d.pend.length;
  const body =
    (preview ? `<div style="margin:0 0 18px;padding:12px 16px;border-radius:8px;background:#EAF6EF;color:#1E6B40;font-size:14px;font-weight:600">Les e-mails automatiques du site sont activés. Voici à quoi ressemblera votre récapitulatif du matin.</div>` : "") +
    paragraph(empty ? "Aucune visite prévue dans les 7 prochains jours et aucune demande en attente. Belle journée !" : "Voici le point du jour sur vos visites et vos demandes.") +
    (empty ? "" : details([["Visites aujourd’hui", String(tToday.length)], ["Visites demain", String(tTomorrow.length)], ["Visites des 7 prochains jours", String(d.ups.length)], ["Demandes à confirmer", d.pend.length ? `<span style="color:#A8231C">${d.pend.length}</span>` : "0"]])) +
    block("Demandes à confirmer", d.pend, age) +
    block("Aujourd’hui", tToday, (b) => STATUS[b.status] || "") +
    block("Demain", tTomorrow, (b) => STATUS[b.status] || "") +
    block("Dans les 7 prochains jours", tLater, (b) => STATUS[b.status] || "");
  const lines = (l: any[]) => l.map((b) => `- ${b.reference} · ${b.full_name} · ${b.tour_name || "Demande personnalisée"} · ${fmt(b.preferred_date)} · ${b.phone || "-"}`).join("\n");
  const text = `Récapitulatif AFA Tours du ${longDate(d.today)}\n\nDemandes à confirmer (${d.pend.length}) :\n${lines(d.pend) || "aucune"}\n\nVisites des 7 prochains jours (${d.ups.length}) :\n${lines(d.ups) || "aucune"}\n\n${ADMIN}`;
  return {
    subject: preview ? "Les e-mails automatiques AFA Tours sont activés" : `Récapitulatif du ${longDate(d.today)} · ${d.ups.length} visite(s), ${d.pend.length} à confirmer`,
    text,
    html: layout({ eyebrow: preview ? "Mise en service" : "Récapitulatif du matin", title: `Le point du ${longDate(d.today)}`, preheader: `${tToday.length} visite(s) aujourd’hui · ${d.pend.length} demande(s) à confirmer`, body, cta: ["Ouvrir l’espace admin", ADMIN] }),
  };
}

async function onEvent(table: string, id: string) {
  const { data: row } = await db.from(table).select("*").eq("id", id).maybeSingle();
  if (!row) return { skipped: "row_not_found" };
  const age = Date.now() - new Date(row.created_at || row.submitted_at || Date.now()).getTime();
  if (age > 15 * 60 * 1000) return { skipped: "too_old" };

  if (table === "bookings") {
    const lang = langOf(row.message);
    const head = `${row.reference} — ${row.full_name}${row.nationality ? " (" + row.nationality + ")" : ""}`;
    const waFr = `NOUVELLE RÉSERVATION\n${head}\n${row.tour_name || "Demande personnalisée"}\n${row.party_size} voyageur(s) · ${longDate(row.preferred_date)}\nTél : ${row.phone || "-"}\nLangue : ${lang === "en" ? "ANGLAIS" : "français"}\n${ADMIN}`;
    const waEn = `NEW BOOKING REQUEST\n${head}\n${row.tour_name || "Custom request"}\n${row.party_size} traveler(s) · ${longDate(row.preferred_date, true)}\nPhone: ${row.phone || "-"}\n${ADMIN}`;
    await alertTeam("booking", row.id, bookingTeamMail(row, lang), waFr, waEn, lang);
    await clientMail("booking-ack", row.id, row.email, bookingAckMail(row, lang));
    return { ok: true };
  }
  if (table === "messages") {
    const lang = langOf(row.body);
    const partner = /partenaire|partner/i.test((row.subject || "") + (row.body || "").slice(0, 80));
    const [, mail] = contactLinks(null, row.email);
    const msg = String(row.body || "").replace(/Langue\s*:\s*\w+/i, "").trim().slice(0, 2000);
    const html = layout({
      eyebrow: partner ? "Demande de partenariat" : "Nouveau message",
      title: partner ? `${row.full_name} souhaite devenir partenaire` : `Message de ${row.full_name}`,
      body: details([["Nom", esc(row.full_name)], ["E-mail", mail || "Non renseigné"], ["Objet", row.subject ? esc(row.subject) : null], ["Langue", lang === "en" ? "Anglais" : "Français"]]) + sectionTitle("Message") + quote(msg),
      cta: okMail(row.email) ? ["Répondre par e-mail", "mailto:" + row.email] : ["Ouvrir l’espace admin", ADMIN],
    });
    const text = `${partner ? "Demande de partenariat" : "Nouveau message"} — ${row.full_name}\n${okMail(row.email) ? row.email : "-"}\n${row.subject || ""}\n\n${msg}\n\n${ADMIN}`;
    await alertTeam("message", row.id, { subject: `${partner ? "Demande de partenariat" : "Nouveau message"} · ${row.full_name}`, text, html }, text, text, lang);
    return { ok: true };
  }
  if (table === "reviews") {
    const stars = "★".repeat(row.rating || 0) + "☆".repeat(Math.max(0, 5 - (row.rating || 0)));
    const b = String(row.body || "").slice(0, 1500);
    const html = layout({
      eyebrow: "Avis à valider", title: `Nouvel avis de ${row.display_name}`,
      body: details([["Note", `<span style="color:#EA8032;font-size:16px;letter-spacing:2px">${stars}</span>`], ["Auteur", esc(row.display_name)], ["Pays", row.country ? esc(row.country) : null]]) + quote(b) + paragraph("L’avis ne sera visible sur le site qu’après votre validation."),
      cta: ["Valider l’avis dans l’espace admin", ADMIN],
    });
    const text = `Nouvel avis à valider ${stars}\n${row.display_name}${row.country ? " (" + row.country + ")" : ""}\n\n${b}\n\n${ADMIN}`;
    await alertTeam("review", row.id, { subject: `Nouvel avis à valider · ${row.display_name} · ${row.rating || 0}/5`, text, html }, text, text, "fr");
    return { ok: true };
  }
  if (table === "media_submissions") {
    const bucket = `${row.display_name}|${String(row.created_at || "").slice(0, 16)}`;
    const html = layout({ eyebrow: "Photos et vidéos", title: `${row.display_name} a partagé des photos`, body: paragraph("De nouvelles photos ou vidéos ont été envoyées depuis le site. Elles ne seront publiées qu’après votre validation."), cta: ["Voir et valider dans l’espace admin", ADMIN] });
    const text = `Photos/vidéos reçues de ${row.display_name}\nÀ valider : ${ADMIN}`;
    await alertTeam("media", bucket, { subject: `Nouvelles photos à valider · ${row.display_name}`, text, html }, text, text, "fr");
    return { ok: true };
  }
  return { skipped: "unknown_table" };
}

async function daily() {
  const d = await recapData();
  if (d.ups.length || d.pend.length) {
    const m = recapMail(d);
    let id = await claim("daily", d.today, "email");
    if (id) await done(id, await sendEmail(teamEmails(), m));
    id = await claim("daily", d.today, "wa:" + NUM_FR); if (id) await done(id, await sendWA(NUM_FR, m.text));
    id = await claim("daily", d.today, "wa:" + NUM_EN); if (id) await done(id, await sendWA(NUM_EN, m.text));
  }
  // Rappels client J-3 et J-1 (e-mail, si activé)
  for (const n of [3, 1]) {
    const { data: c } = await db.from("bookings").select("*").eq("preferred_date", d.day(n)).in("status", ["confirmed", "quoted", "contacted"]);
    for (const b of c || []) await clientMail("client-J" + n, b.id, b.email, tripReminderMail(b, n, langOf(b.message)));
  }
  return { ok: true, upcoming: d.ups.length, pending: d.pend.length };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const given = req.headers.get("x-afa-notify") || "";
  if (given.length < 32) return json({ error: "forbidden" }, 403);
  const { data: valid, error: vErr } = await db.rpc("notify_secret_ok", { p_secret: given });
  if (vErr || valid !== true) return json({ error: "forbidden" }, 403);
  let p: any = {};
  try { p = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  try {
    if (p.kind === "event" && ["bookings", "messages", "reviews", "media_submissions"].includes(p.table) && /^[0-9a-f-]{36}$/i.test(String(p.id))) {
      return json(await onEvent(p.table, p.id));
    }
    if (p.kind === "booking_status" && /^[0-9a-f-]{36}$/i.test(String(p.id))) return json(await onStatus(p.id));
    if (p.kind === "daily") return json(await daily());
    if (p.kind === "test") {
      // Aperçu envoyé à l'équipe : récapitulatif réel + (option) exemples des autres e-mails
      const d = await recapData();
      const out: any = { recap: await sendEmail(teamEmails(), recapMail(d, true)) };
      if (p.samples && d.pend[0]) {
        const b = d.pend[0];
        const tag = (m: Mail): Mail => ({ ...m, subject: "[Aperçu] " + m.subject });
        out.team = await sendEmail(teamEmails(), tag(bookingTeamMail(b, langOf(b.message))));
        out.ackFr = await sendEmail(teamEmails(), tag(bookingAckMail(b, "fr")));
        out.ackEn = await sendEmail(teamEmails(), tag(bookingAckMail(b, "en")));
        out.remind = await sendEmail(teamEmails(), tag(tripReminderMail(b, 1, "fr")));
      }
      return json(out);
    }
    if (p.kind === "status") {
      return json({ gmail: !!env("GMAIL_APP_PASSWORD"), email: !!env("RESEND_API_KEY"), whatsapp_cloud: !!(env("WA_TOKEN") && env("WA_PHONE_ID")), callmebot_fr: !!env("CALLMEBOT_KEY_FR"), callmebot_en: !!env("CALLMEBOT_KEY_EN"), client_mail: !!env("CLIENT_MAIL_ON") });
    }
    return json({ error: "unknown" }, 400);
  } catch (e) { return json({ error: String(e).slice(0, 200) }, 500); }
});
