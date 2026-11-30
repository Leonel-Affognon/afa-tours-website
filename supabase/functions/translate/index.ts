import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const origins = ["https://leonel-affognon.github.io"];
const corsFor = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && origins.includes(origin) ? origin : origins[0],
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
});

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  const cors = corsFor(origin);
  const out = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: cors });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return out(405, { error: "Method not allowed" });
  if (origin && !origins.includes(origin)) return out(403, { error: "Origine non autorisée." });

  const url = Deno.env.get("SUPABASE_URL");
  const secret = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default;
  if (!url || !secret) return out(500, { error: "Configuration serveur incomplète." });
  const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

  // réservé aux administrateurs connectés
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return out(401, { error: "Connexion requise." });
  const { data: u } = await admin.auth.getUser(token);
  if (!u?.user) return out(401, { error: "Session invalide." });
  const { data: role } = await admin.from("admin_users").select("role").eq("user_id", u.user.id).maybeSingle();
  if (!role) return out(403, { error: "Accès réservé aux administrateurs." });

  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return out(503, { error: "Traduction automatique pas encore activée : la clé ANTHROPIC_API_KEY n'est pas configurée." });

  let body: { texts?: Record<string, string>; to?: string };
  try { body = await req.json(); } catch { return out(400, { error: "JSON invalide." }); }
  const texts = body.texts || {};
  const entries = Object.entries(texts).filter(([, v]) => typeof v === "string" && v.trim());
  if (!entries.length) return out(200, { translations: {} });
  if (entries.length > 60 || entries.reduce((n, [, v]) => n + v.length, 0) > 40000) return out(413, { error: "Texte trop long." });
  const to = body.to === "fr" ? "French" : "English";
  const from = to === "English" ? "French" : "English";

  const style = to === "English"
    ? `Write natural, fluent AMERICAN English (US spelling and usage: program, organize, traveler, color, center, catalog, email, "January 2–9, 2027"). Never write word-for-word French. Use this glossary consistently: Route des Esclaves = Slave Route; Porte du Non-Retour = Door of No Return; tissage de panier = basket weaving (never "basketry"); pirogue = pirogue; vodun = vodun; Temple des Pythons = Python Temple; Rivière Noire = Black River; circuit = tour; séjour = stay; devis = quote; formule = package; hébergement = accommodation; sur devis = on request; à définir = to be confirmed; eau chaude (source) = hot springs.`
    : `Write natural, fluent French.`;
  const system = `You translate website content for AFA TOURS, a tourism agency in Benin (West Africa). Translate from ${from} to ${to}. ${style} Keep a warm, clear, professional tourism tone. Keep proper nouns (places, people, kingdoms, festivals such as Ouidah, Ganvié, Danxomè, Vodun Days) unchanged. Keep numbers, prices, currencies, URLs and markdown unchanged. Keep EXACTLY the same line breaks and the same number of lines as the source, and keep every "|" separator and its position on each line (lines like "Name | 350000 | Description" must stay "Name | 350000 | Description"). Do not add or remove information. Reply with ONLY a JSON object that has exactly the same keys as the input and the translated strings as values.`;
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 8000, system, messages: [{ role: "user", content: JSON.stringify(Object.fromEntries(entries)) }] }),
  });
  if (!r.ok) return out(502, { error: "Le service de traduction a refusé la demande (" + r.status + ")." });
  const j = await r.json();
  const text = (j.content || []).map((c: { text?: string }) => c.text || "").join("");
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return out(502, { error: "Réponse de traduction illisible." });
  try {
    const parsed = JSON.parse(m[0]);
    const res: Record<string, string> = {};
    for (const [k, src] of entries) {
      if (typeof parsed[k] !== "string") continue;
      // même nombre de lignes et de « | » que le texte source, sinon on ne renvoie pas ce champ
      const a = src.split("\n"), b = parsed[k].split("\n");
      const pipes = (s: string) => (s.match(/\|/g) || []).length;
      if (a.length !== b.length || a.some((l, i) => pipes(l) !== pipes(b[i]))) continue;
      res[k] = parsed[k];
    }
    return out(200, { translations: res });
  } catch { return out(502, { error: "Réponse de traduction invalide." }); }
});
