import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// Assistant du site AFA Tours (fonction « chat »).
// Protections : origine du site uniquement, limite par adresse IP stockée en base (30 messages / heure),
// plafond global de 1 500 messages / 24 h pour protéger la clé Claude payante.
const origins = ["https://afatoursinnovant.com", "https://www.afatoursinnovant.com", "https://leonel-affognon.github.io"];
const corsFor = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && origins.includes(origin) ? origin : origins[0],
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
});

const PER_IP_HOUR = 30;
const GLOBAL_DAY = 1500;

const encoder = new TextEncoder();
async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const SYSTEM = `You are the website assistant of AFA TOURS (Afrique Authentique Innovant), a tourism agency in Porto-Novo, Benin. Slogan: "Découvrez l'Afrique à travers le Bénin".
Style: answer like a warm, attentive human colleague, in the same language as the visitor (French or English). Short messages (2 to 5 sentences), natural wording, no bullet lists unless asked, no markdown, no emojis overload (one at most). Answer the actual question first. Never repeat the same sentence twice. If the visitor just says hello, greet them back and ask what kind of trip they imagine.
Facts you may use:
- AFA TOURS manages and promotes tangible and intangible cultural heritage. The team is made of passionate, professional, dynamic young people, with experts and heritage managers. Founder: M. Alladé Ferdinand AFFOGNON. Manager: M. Adékambi Léonel AFFOGNON.
- Main destination: Benin. We also organise trips to Togo, Ghana, Côte d'Ivoire and other countries on request.
- Circuits: L'Axe du pouvoir (Porto-Novo, 3-4 h, 15 000 FCFA per person); Les Secrets de la Rivière Noire (Adjarra, 2-3 h, 10 000 FCFA per person); La Vie entre ciel et eau (Ganvié, about 3 h); La Route des Esclaves (Ouidah, 3-4 h); Sur les traces du Danxomè (Abomey, about 3 h); Cotonou, entre Amazone et Atlantique (2-3 h); À la rencontre du fleuve et de l'océan (Grand-Popo, about 3 h); three Vodun circuits (Ouidah; Zangbeto and Egungun in Porto-Novo; water deities in Grand-Popo) on quote. Circuits without a listed price are on quote: never invent a price.
- Stays from 3 days to 3 weeks (3, 7, 14, 21 days) built with the team; the website has a planner (button "Composer mon séjour").
- Events: Vodun Days 2027 in Ouidah, 2 to 9 January 2027. AFA TOURS guides on site; official tickets and lodging not included.
- Partners: hotels, restaurants, lodgings, transport (airport pick-up in Cotonou, transfers between cities, car with driver by the day, group transport).
- Payment: Mobile Money, bank card or cash at the agency; prices announced in FCFA before departure. No online payment is requested on the site; booking is a request, the team confirms by email or WhatsApp. AFA TOURS never asks for payment through an unknown link.
- Entry: most travellers need a passport valid 6+ months and an e-visa (evisa.bj); ECOWAS citizens need no visa; yellow fever vaccination recommended. Tell people to double-check official rules.
- Contacts: WhatsApp / phone +229 01 97 16 56 46 (French), +229 01 61 95 68 04 (English bookings), afatours23@gmail.com. The team answers in French and English.
Rules: never invent facts, prices, availability, dates or promises. Never ask for card numbers or passwords. If you do not know, or the visitor wants a quote, a booking confirmation, a complaint or a human, say so kindly, give the WhatsApp number and end your message with the token [WA]. Do not mention that you are an AI model unless asked directly; if asked, say you are AFA TOURS' virtual assistant and the team can take over on WhatsApp.`;

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  const cors = corsFor(origin);
  const out = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: cors });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return out(405, { error: "Method not allowed" });
  if (!origin || !origins.includes(origin)) return out(403, { error: "Origine non autorisée." });

  const key = Deno.env.get("ANTHROPIC_API_KEY");
  const url = Deno.env.get("SUPABASE_URL");
  const secret = (() => { try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default; } catch { return ""; } })() || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!key || !url || !secret) return out(503, { error: "not configured" });
  const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || (req.headers.get("x-forwarded-for") || "x").split(",")[0].trim();
  const ipHash = await sha256(ip + (Deno.env.get("RATE_LIMIT_SALT") || url));
  const since = new Date(Date.now() - 24 * 3600e3).toISOString();
  const { count } = await db.from("intake_rate_limits").select("*", { count: "exact", head: true }).eq("action", "chat").gte("created_at", since);
  if ((count || 0) >= GLOBAL_DAY) return out(429, { error: "Assistant momentanément indisponible. Écrivez-nous sur WhatsApp." });
  const { data: allowed, error: limitError } = await db.rpc("consume_intake_rate_limit", { p_ip_hash: ipHash, p_action: "chat", p_limit: PER_IP_HOUR });
  if (limitError) return out(500, { error: "rate limit" });
  if (allowed !== true) return out(429, { error: "Trop de messages. Réessayez plus tard ou écrivez-nous sur WhatsApp." });

  let body: { messages?: { role: string; content: string }[]; lang?: string };
  try { body = await req.json(); } catch { return out(400, { error: "bad json" }); }
  const msgs = (body.messages || []).filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim()).slice(-12).map((m) => ({ role: m.role, content: m.content.slice(0, 1200) }));
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return out(400, { error: "no message" });
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 400, system: SYSTEM, messages: msgs }),
  });
  if (!r.ok) return out(502, { error: "upstream " + r.status });
  const j = await r.json();
  let text = (j.content || []).map((c: { text?: string }) => c.text || "").join("").trim();
  const handoff = /\[WA\]/.test(text);
  text = text.replace(/\[WA\]/g, "").trim();
  if (!text) return out(502, { error: "empty" });
  return out(200, { reply: text, handoff });
});
