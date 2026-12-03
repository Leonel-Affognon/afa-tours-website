import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// Sites autorisés à envoyer réservations, messages, avis et photos.
const allowedOrigins = ["https://afatoursinnovant.com", "https://www.afatoursinnovant.com", "https://leonel-affognon.github.io"];
const corsFor = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigins.includes(origin) ? origin : allowedOrigins[0],
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
});

const encoder = new TextEncoder();
async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
const clean = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : "";

async function inspectUploadedMedia(admin: ReturnType<typeof createClient>, path: string, declaredType: string) {
  const parts = path.split("/");
  const filename = parts[1] || "";
  const ext = filename.split(".").pop()?.toLowerCase() || "";
  const allowedExt = ["jpg","jpeg","png","webp","mp4","webm"];
  if (parts.length !== 2 || parts[0] !== "incoming" || filename.includes("..") || !allowedExt.includes(ext)) throw new Error("Nom ou emplacement de fichier non autorisé.");
  const { data, error } = await admin.storage.from("afa-submissions").download(path);
  if (error || !data) throw new Error("Fichier introuvable dans le stockage.");
  if (data.size <= 0 || data.size > 50 * 1024 * 1024) throw new Error("Taille de fichier invalide.");
  const bytes = new Uint8Array(await data.slice(0, 16).arrayBuffer());
  const starts = (...sig: number[]) => sig.every((v, i) => bytes[i] === v);
  const jpeg = starts(0xff,0xd8,0xff), png = starts(0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a);
  const webp = starts(0x52,0x49,0x46,0x46) && bytes[8]===0x57 && bytes[9]===0x45 && bytes[10]===0x42 && bytes[11]===0x50;
  const mp4 = bytes.length>=12 && bytes[4]===0x66 && bytes[5]===0x74 && bytes[6]===0x79 && bytes[7]===0x70;
  const webm = starts(0x1a,0x45,0xdf,0xa3);
  const actual = jpeg||png||webp ? "image" : mp4||webm ? "video" : "unknown";
  if (actual === "unknown" || actual !== declaredType) throw new Error("Le contenu réel du fichier ne correspond pas au type annoncé.");
  return data.size;
}


Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  const cors = corsFor(origin);
  const json = (status: number, body: Record<string, unknown>) =>
    new Response(JSON.stringify(body), { status, headers: cors });
  if (origin && !allowedOrigins.includes(origin)) return json(403, { error: "Origine non autorisée." });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const url = Deno.env.get("SUPABASE_URL");
  const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
  const secret = secretKeys.default;
  if (!url || !secret) { console.error("intake: configuration incomplete"); return json(500, { error: "Server configuration incomplete" }); }

  const contentType = req.headers.get("Content-Type") || "";
  let payload: Record<string, unknown> = {};
  let voiceFile: File | null = null;
  try {
    const declaredLength = Number(req.headers.get("Content-Length") || 0);
    if (declaredLength > 13 * 1024 * 1024) return json(413, { error: "Le message vocal dépasse la limite autorisée." });
    if (contentType.toLowerCase().includes("multipart/form-data")) {
      const form = await req.formData();
      for (const [key, value] of form.entries()) {
        if (key === "audio" && value instanceof File) voiceFile = value;
        else if (typeof value === "string") payload[key] = value;
      }
    } else if (contentType.toLowerCase().includes("application/json")) {
      const raw = await req.text();
      if (new TextEncoder().encode(raw).length > 80000) return json(413, { error: "Request too large" });
      payload = JSON.parse(raw);
    } else {
      return json(415, { error: "Format de requête non accepté." });
    }
  } catch { return json(400, { error: "Requête invalide." }); }

  const action = clean(payload.action, 20);
  if (!["booking", "message", "review", "media", "voice-note"].includes(action)) return json(400, { error: "Invalid action" });
  if (action === "voice-note" && !voiceFile) return json(400, { error: "Aucun message vocal reçu." });

  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const ipHash = await sha256(ip + (Deno.env.get("RATE_LIMIT_SALT") || url));
  const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

  const limit = action === "booking" ? 20 : action === "message" ? 20 : 8;
  const { data: allowed, error: limitError } = await admin.rpc("consume_intake_rate_limit", {
    p_ip_hash: ipHash,
    p_action: action,
    p_limit: limit
  });
  if (limitError) { console.error("intake: rate limit error", limitError.message); return json(500, { error: "Could not validate request" }); }
  if (allowed !== true) return json(429, { error: "Trop de demandes. Réessayez dans une heure." });

  const full_name = clean(payload.full_name, 100);
  const email = clean(payload.email, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || (action !== "voice-note" && !full_name)) {
    return json(400, { error: action === "voice-note" ? "Adresse email invalide." : "Nom et adresse email valides requis." });
  }

  let result: Record<string, unknown> = {};
  if (action === "voice-note") {
    const reference = clean(payload.reference, 80);
    if (!reference || reference.length < 6 || !voiceFile || voiceFile.size <= 0 || voiceFile.size > 12 * 1024 * 1024) {
      return json(400, { error: "Référence ou taille du message vocal invalide." });
    }
    const { data: booking, error: bookingError } = await admin
      .from("bookings").select("reference").eq("reference", reference).eq("email", email).maybeSingle();
    if (bookingError || !booking) return json(404, { error: "Réservation introuvable pour cette référence et cette adresse email." });

    const mime = voiceFile.type.split(";")[0].toLowerCase();
    if (!["audio/webm", "audio/mp4", "audio/ogg"].includes(mime)) return json(415, { error: "Format audio non accepté." });
    const bytes = new Uint8Array(await voiceFile.slice(0, 16).arrayBuffer());
    const starts = (...sig: number[]) => sig.every((v, i) => bytes[i] === v);
    const webm = starts(0x1a, 0x45, 0xdf, 0xa3);
    const ogg = starts(0x4f, 0x67, 0x67, 0x53);
    const mp4 = bytes.length >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
    if (!webm && !ogg && !mp4) return json(415, { error: "Le contenu du fichier ne correspond pas à un format audio accepté." });
    if ((mime === "audio/webm" && !webm) || (mime === "audio/ogg" && !ogg) || (mime === "audio/mp4" && !mp4)) {
      return json(415, { error: "Le type du fichier audio ne correspond pas à son contenu." });
    }
    const ext = mime === "audio/mp4" ? "m4a" : mime === "audio/ogg" ? "ogg" : "webm";
    const path = "incoming/voice-" + crypto.randomUUID() + "." + ext;
    const { error: uploadError } = await admin.storage.from("afa-submissions").upload(path, voiceFile, {
      contentType: mime, upsert: false
    });
    if (uploadError) {
      console.error("intake: voice upload error", uploadError.message);
      return json(500, { error: "Impossible de transmettre le message vocal." });
    }
    const { error: noteError } = await admin.from("booking_voice_notes").insert({
      booking_reference: reference, audio_path: path, audio_mime_type: mime
    });
    if (noteError) {
      await admin.storage.from("afa-submissions").remove([path]);
      console.error("intake: voice note insert error", noteError.code, noteError.message);
      return json(500, { error: "Impossible de rattacher le message vocal à la réservation." });
    }
    result = { reference };
  } else if (action === "booking") {
    const party = Number(payload.party_size ?? 1);
    const date = clean(payload.preferred_date, 10);
    if (!Number.isInteger(party) || party < 1 || party > 100) return json(400, { error: "Nombre de voyageurs invalide." });
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return json(400, { error: "Date invalide." });
    const request_type = payload.request_type === "custom_trip" ? "custom_trip" : "existing_tour";
    const { data, error } = await admin.from("bookings").insert({
      request_type, tour_name: clean(payload.tour_name, 150) || null, full_name, email,
      phone: clean(payload.phone, 40) || null, preferred_date: date || null,
      party_size: party, budget: request_type === "custom_trip" ? (clean(payload.budget, 120) || null) : null,
      nationality: clean(payload.nationality, 80) || null,
      message: clean(payload.message, 12000)
    }).select("reference").single();
    if (error) { console.error("intake: booking insert error", error.code, error.message, error.details); return json(500, { error: "Impossible d'enregistrer la demande.", code: error.code || null }); }
    result = { reference: data.reference };
  } else if (action === "message") {
    const body = clean(payload.body, 12000);
    if (body.length < 5) return json(400, { error: "Message trop court." });
    const { error } = await admin.from("messages").insert({
      full_name, email, subject: clean(payload.subject, 160) || "Contact depuis le site", body
    });
    if (error) { console.error("intake: message insert error", error.code, error.message); return json(500, { error: "Impossible d'envoyer le message." }); }
  } else if (action === "review") {
    const rating = Number(payload.rating);
    const body = clean(payload.body, 2500);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5 || body.length < 10) return json(400, { error: "Avis incomplet ou note invalide." });
    const { error } = await admin.from("reviews").insert({
      display_name: full_name, country: clean(payload.country, 80) || null,
      rating, title: clean(payload.title, 140) || null, body,
      tour_name: clean(payload.tour_name, 150) || null, status: "pending"
    });
    if (error) { console.error("intake: review insert error", error.code, error.message); return json(500, { error: "Impossible d'enregistrer l'avis." }); }
  } else {
    const files = Array.isArray(payload.media_files) ? payload.media_files : [{ object_path: payload.object_path, media_type: payload.media_type }];
    if (!files.length || files.length > 40) return json(400, { error: "Sélectionnez entre 1 et 40 fichiers par envoi." });
    if (typeof payload.consent_publication !== "boolean" || typeof payload.consent_marketing !== "boolean") return json(400, { error: "Veuillez indiquer clairement vos choix concernant la publication et l’utilisation marketing." });
    const rows = [];
    let totalBytes = 0;
    for (const item of files) {
      const object_path = clean(item?.object_path, 300);
      const media_type = item?.media_type === "video" ? "video" : item?.media_type === "image" ? "image" : "";
      if (!media_type) return json(400, { error: "Type de média invalide." });
      let size: number;
      try { size = await inspectUploadedMedia(admin, object_path, media_type); }
      catch (e) { return json(400, { error: e instanceof Error ? e.message : "Fichier non valide." }); }
      totalBytes += size;
      if (totalBytes > 100 * 1024 * 1024) return json(413, { error: "La taille totale des fichiers dépasse 100 Mo par envoi." });
      rows.push({ display_name: full_name, email, caption: clean(payload.caption, 500), object_path, media_type, consent_publication: payload.consent_publication, consent_marketing: payload.consent_marketing, status: "pending" });
    }
    const { error } = await admin.from("media_submissions").insert(rows);
    if (error) { console.error("intake: media insert error", error.code, error.message); return json(500, { error: "Impossible d'enregistrer les médias." }); }
    result = { received: rows.length };
  }

  return json(200, { success: true, ...result, message: action === "review" ? "Votre avis a été reçu et sera examiné." : action === "media" ? "Votre contribution a été reçue. Vos choix d’autorisation ont été enregistrés." : "Votre demande a bien été enregistrée." });
});
