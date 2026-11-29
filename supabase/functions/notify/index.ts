import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

// Notifications automatiques AFA Tours : e-mail + WhatsApp, côté serveur.
// Déclenchée par les triggers de la base (nouvelle demande) et par pg_cron (rappels quotidiens, 07h Bénin).
// Sécurité : seuls les appels qui portent l'en-tête x-afa-notify (secret « afa_notify_secret » du coffre de la base) sont acceptés.
// Sans clés configurées, la fonction ne casse rien : elle journalise "non configuré".

const NUM_FR = "2290197165646", NUM_EN = "2290161956804";
const ADMIN = "https://leonel-affognon.github.io/afa-tours-website/admin.html";
const env = (k: string) => Deno.env.get(k) || "";
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

const url = env("SUPABASE_URL");
const secret = (() => { try { return JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}").default; } catch { return ""; } })() || env("SUPABASE_SERVICE_ROLE_KEY");
const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

const teamEmails = () => (env("TEAM_EMAILS") || "afatours23@gmail.com,affognonleonelmouidine@gmail.com").split(",").map((s) => s.trim()).filter(Boolean);

// Envoi par le Gmail d'AFA Tours (mot de passe d'application GMAIL_APP_PASSWORD), sinon par Resend.
async function sendGmail(to: string[], subject: string, text: string): Promise<[boolean, string]> {
  const user = env("GMAIL_USER") || "afatours23@gmail.com";
  const client = new SMTPClient({ connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: user, password: env("GMAIL_APP_PASSWORD").replace(/\s+/g, "") } } });
  try {
    await client.send({ from: "AFA Tours <" + user + ">", to, replyTo: "afatours23@gmail.com", subject, content: text });
    return [true, "sent (gmail)"];
  } catch (e) { return [false, ("gmail: " + String(e)).slice(0, 200)]; }
  finally { try { await client.close(); } catch (_) {} }
}

async function sendEmail(to: string[], subject: string, text: string): Promise<[boolean, string]> {
  if (env("GMAIL_APP_PASSWORD")) return sendGmail(to, subject, text);
  const key = env("RESEND_API_KEY");
  if (!key) return [false, "not_configured"];
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env("NOTIFY_FROM") || "AFA Tours <onboarding@resend.dev>", to, subject, text, reply_to: "afatours23@gmail.com" }),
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

// Réserve (kind,ref,channel) : retourne false si déjà traité (pas de doublon).
async function claim(kind: string, ref: string, channel: string) {
  const { data, error } = await db.from("notification_log").insert({ kind, ref, channel, ok: false, detail: "pending" }).select("id").maybeSingle();
  return !error && !!data ? data.id : null;
}
async function done(id: number, r: [boolean, string]) { await db.from("notification_log").update({ ok: r[0], detail: r[1] }).eq("id", id); }

async function alertTeam(kind: string, ref: string, subject: string, fr: string, en: string, lang: string) {
  // e-mail équipe (toujours)
  let id = await claim(kind, ref, "email");
  if (id) await done(id, await sendEmail(teamEmails(), subject, fr + (lang === "en" ? "\n\n— English version —\n" + en : "")));
  // WhatsApp : demande anglophone -> ligne anglaise ; demande francophone -> ligne française + ligne anglaise
  const targets = lang === "en" ? [NUM_EN] : [NUM_FR, NUM_EN];
  for (const n of targets) {
    id = await claim(kind, ref, "wa:" + n);
    if (id) await done(id, await sendWA(n, (n === NUM_EN && lang === "en") ? en : fr));
  }
}

const okMail = (e?: string | null) => !!e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !/sans-email@/.test(e);

async function clientMail(kind: string, ref: string, to: string, lang: string, subjectFr: string, subjectEn: string, bodyFr: string, bodyEn: string) {
  if (!env("CLIENT_MAIL_ON") || !okMail(to)) return;
  const id = await claim(kind, ref, "client-email");
  if (id) await done(id, await sendEmail([to], lang === "en" ? subjectEn : subjectFr, lang === "en" ? bodyEn : bodyFr));
}

const fmt = (d?: string | null) => d ? d.split("-").reverse().join("/") : "-";

async function onEvent(table: string, id: string) {
  const { data: row } = await db.from(table).select("*").eq("id", id).maybeSingle();
  if (!row) return { skipped: "row_not_found" };
  const age = Date.now() - new Date(row.created_at || row.submitted_at || Date.now()).getTime();
  if (age > 15 * 60 * 1000) return { skipped: "too_old" };

  if (table === "bookings") {
    const lang = /Langue\s*:\s*en/i.test(row.message || "") ? "en" : "fr";
    const head = `${row.reference} — ${row.full_name}${row.nationality ? " (" + row.nationality + ")" : ""}`;
    const frT = `🔔 NOUVELLE RÉSERVATION\n${head}\n${row.tour_name || "Demande personnalisée"}\n${row.party_size} voyageur(s) · date : ${fmt(row.preferred_date)}\nTél : ${row.phone || "-"} · ${okMail(row.email) ? row.email : "sans e-mail"}\nLangue du client : ${lang === "en" ? "ANGLAIS" : "français"}\nTraiter : ${ADMIN}`;
    const enT = `🔔 NEW BOOKING REQUEST\n${head}\n${row.tour_name || "Custom request"}\n${row.party_size} traveller(s) · date: ${fmt(row.preferred_date)}\nPhone: ${row.phone || "-"} · ${okMail(row.email) ? row.email : "no email"}\nClient language: ENGLISH\nHandle it: ${ADMIN}`;
    await alertTeam("booking", row.id, `[AFA Tours] Nouvelle réservation ${row.reference}${lang === "en" ? " (client anglophone)" : ""}`, frT, enT, lang);
    await clientMail("booking-ack", row.id, row.email, lang,
      `AFA Tours — demande ${row.reference} bien reçue`, `AFA Tours — request ${row.reference} received`,
      `Bonjour ${row.full_name},\n\nMerci ! Votre demande ${row.reference} (${row.tour_name || "voyage sur mesure"}) est bien enregistrée. Nous vous répondons rapidement.\n\nWhatsApp / appel : +229 01 97 16 56 46\nE-mail : afatours23@gmail.com\n\nAFA Tours — Afrique Authentique Innovant`,
      `Hello ${row.full_name},\n\nThank you! Your request ${row.reference} (${row.tour_name || "tailor-made trip"}) has been received. We will reply shortly.\n\nWhatsApp / call (English): +229 01 61 95 68 04\nEmail: afatours23@gmail.com\n\nAFA Tours — Afrique Authentique Innovant`);
    return { ok: true };
  }
  if (table === "messages") {
    const lang = /Langue\s*:\s*en/i.test(row.body || "") ? "en" : "fr";
    const partner = /partenaire|partner/i.test((row.subject || "") + (row.body || "").slice(0, 80));
    const t = partner ? "🤝 NOUVELLE DEMANDE PARTENAIRE" : "✉️ NOUVEAU MESSAGE";
    const te = partner ? "🤝 NEW PARTNER REQUEST" : "✉️ NEW MESSAGE";
    const body = String(row.body || "").slice(0, 600);
    await alertTeam("message", row.id, `[AFA Tours] ${partner ? "Demande partenaire" : "Nouveau message"} — ${row.full_name}`,
      `${t}\n${row.full_name} · ${okMail(row.email) ? row.email : "-"}\n${row.subject || ""}\n\n${body}\n\nRépondre : ${ADMIN}`,
      `${te}\n${row.full_name} · ${okMail(row.email) ? row.email : "-"}\n${row.subject || ""}\n\n${body}\n\nReply: ${ADMIN}`, lang);
    return { ok: true };
  }
  if (table === "reviews") {
    const stars = "★".repeat(row.rating || 0);
    const b = String(row.body || "").slice(0, 400);
    await alertTeam("review", row.id, `[AFA Tours] Nouvel avis à valider ${stars}`,
      `⭐ NOUVEL AVIS À VALIDER ${stars}\n${row.display_name}${row.country ? " (" + row.country + ")" : ""}\n${b}\n\nValider : ${ADMIN}`,
      `⭐ NEW REVIEW TO APPROVE ${stars}\n${row.display_name}\n${b}\n\nApprove: ${ADMIN}`, "fr");
    return { ok: true };
  }
  if (table === "media_submissions") {
    const bucket = `${row.display_name}|${String(row.created_at || "").slice(0, 16)}`;
    await alertTeam("media", bucket, `[AFA Tours] Nouvelles photos/vidéos à valider`,
      `📷 PHOTOS/VIDÉOS REÇUES de ${row.display_name}\nÀ valider : ${ADMIN}`, `📷 PHOTOS/VIDEOS from ${row.display_name}\nApprove: ${ADMIN}`, "fr");
    return { ok: true };
  }
  return { skipped: "unknown_table" };
}

async function daily() {
  const today = new Date(Date.now() + 3600e3).toISOString().slice(0, 10); // heure du Bénin (UTC+1)
  const day = (n: number) => new Date(Date.now() + 3600e3 + n * 864e5).toISOString().slice(0, 10);
  const live = ["new", "contacted", "quoted", "confirmed"];
  const { data: up } = await db.from("bookings").select("*").gte("preferred_date", today).lte("preferred_date", day(7)).in("status", live).order("preferred_date");
  const { data: stale } = await db.from("bookings").select("reference,full_name,created_at").eq("status", "new").lt("created_at", new Date(Date.now() - 24 * 3600e3).toISOString()).limit(30);
  const ups = up || [], sts = stale || [];
  if (ups.length || sts.length) {
    const l1 = ups.map((b) => `• ${fmt(b.preferred_date)} — ${b.reference} ${b.full_name} (${b.party_size}) ${b.tour_name || ""} [${b.status}]`).join("\n");
    const l2 = sts.map((b) => `• ${b.reference} ${b.full_name}`).join("\n");
    const fr = `📋 RAPPEL AFA TOURS — ${fmt(today)}\n${ups.length ? "\nDéparts dans les 7 jours :\n" + l1 : ""}${sts.length ? "\n\nDemandes sans réponse depuis plus de 24 h :\n" + l2 : ""}\n\n${ADMIN}`;
    const en = `📋 AFA TOURS REMINDER — ${fmt(today)}\n${ups.length ? "\nDepartures within 7 days:\n" + l1 : ""}${sts.length ? "\n\nRequests unanswered for 24h+:\n" + l2 : ""}\n\n${ADMIN}`;
    let id = await claim("daily", today, "email");
    if (id) await done(id, await sendEmail(teamEmails(), `[AFA Tours] Rappel du jour — ${ups.length} départ(s), ${sts.length} en attente`, fr + "\n\n— English —\n" + en));
    id = await claim("daily", today, "wa:" + NUM_FR); if (id) await done(id, await sendWA(NUM_FR, fr));
    id = await claim("daily", today, "wa:" + NUM_EN); if (id) await done(id, await sendWA(NUM_EN, en));
  }
  // Rappels client J-3 et J-1 (e-mail, si activé)
  for (const [n, tag] of [[3, "J3"], [1, "J1"]] as [number, string][]) {
    const { data: c } = await db.from("bookings").select("*").eq("preferred_date", day(n)).in("status", ["confirmed", "quoted", "contacted"]);
    for (const b of c || []) {
      const lang = /Langue\s*:\s*en/i.test(b.message || "") ? "en" : "fr";
      await clientMail("client-" + tag, b.id, b.email, lang,
        `AFA Tours — votre voyage commence dans ${n} jour${n > 1 ? "s" : ""}`, `AFA Tours — your trip starts in ${n} day${n > 1 ? "s" : ""}`,
        `Bonjour ${b.full_name},\n\nVotre voyage (${b.tour_name || b.reference}) commence le ${fmt(b.preferred_date)}. Une question de dernière minute ? WhatsApp / appel : +229 01 97 16 56 46.\n\nÀ très bientôt au Bénin !\nAFA Tours`,
        `Hello ${b.full_name},\n\nYour trip (${b.tour_name || b.reference}) starts on ${fmt(b.preferred_date)}. Any last-minute question? WhatsApp / call (English): +229 01 61 95 68 04.\n\nSee you soon in Benin!\nAFA Tours`);
    }
  }
  return { ok: true, upcoming: ups.length, stale: sts.length };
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
    if (p.kind === "daily") return json(await daily());
    if (p.kind === "status") {
      return json({ gmail: !!env("GMAIL_APP_PASSWORD"), email: !!env("RESEND_API_KEY"), whatsapp_cloud: !!(env("WA_TOKEN") && env("WA_PHONE_ID")), callmebot_fr: !!env("CALLMEBOT_KEY_FR"), callmebot_en: !!env("CALLMEBOT_KEY_EN"), client_mail: !!env("CLIENT_MAIL_ON") });
    }
    return json({ error: "unknown" }, 400);
  } catch (e) { return json({ error: String(e).slice(0, 200) }, 500); }
});
