import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

/* AFA TOURS : traduction du site (français → anglais), sans limite bloquante.
   Ordre des traducteurs : Claude (si la clé ANTHROPIC_API_KEY marche), sinon Google
   Traduction (gratuit, sans clé), sinon MyMemory (gratuit). Si le serveur ne peut rien traduire,
   le site et l'admin traduisent eux-mêmes depuis le navigateur (afa-autotr.js, admin-site.js). Chaque phrase traduite est
   gardée dans la table i18n_cache : elle n'est traduite qu'une seule fois, puis servie
   instantanément à tous les visiteurs.
   Deux usages :
   - admin (connecté) : { texts: { champ: "texte" }, to: "en" } → { translations: {...} }
   - site public      : { strings: ["texte", ...], to: "en" } → { translations: { "texte": "text" } } */

const origins = [
  "https://afatoursinnovant.com",
  "https://www.afatoursinnovant.com",
  "https://leonel-affognon.github.io",
];
const corsFor = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && origins.includes(origin) ? origin : origins[0],
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
});

const GLOSSARY = `Route des Esclaves = Slave Route; Porte du Non-Retour = Door of No Return; tissage de panier = basket weaving (never "basketry"); pirogue = pirogue; vodun = vodun; Temple des Pythons = Python Temple; Rivière Noire = Black River; circuit = tour; séjour = stay; devis = quote; formule = package; hébergement = accommodation; sur devis = on request; à définir = to be confirmed; eau chaude (source) = hot springs.`;

// Corrections appliquées aux traducteurs gratuits pour garder le vocabulaire AFA Tours et l'anglais américain
const FIX: [RegExp, string][] = [
  [/\bVoodoo\b/g, "Vodun"], [/\bvoodoo\b/g, "vodun"], [/\bVodou\b/g, "Vodun"], [/\bvodou\b/g, "vodun"],
  [/\b(Slaves'? Route|Route of (the )?Slaves|Slave Road|Road of (the )?Slaves)\b/gi, "Slave Route"],
  [/\bbasketry\b/gi, "basket weaving"], [/\bbasket making\b/gi, "basket weaving"],
  [/\bTemple of (the )?Pythons\b/g, "Python Temple"], [/\bPythons Temple\b/g, "Python Temple"],
  [/\bGate of No Return\b/g, "Door of No Return"],
  [/\bdugout canoes?\b/gi, "pirogue"], [/\bquotation\b/gi, "quote"],
  [/\btravellers\b/g, "travelers"], [/\btraveller\b/g, "traveler"], [/\bTravellers\b/g, "Travelers"], [/\bTraveller\b/g, "Traveler"],
  [/\bprogramme\b/g, "program"], [/\bProgramme\b/g, "Program"], [/\bcentre\b/g, "center"], [/\bCentre\b/g, "Center"],
  [/\bcolour/g, "color"], [/\bfavourite/g, "favorite"], [/\borganis(e|ed|es|ing|ation)\b/g, "organiz$1"],
  [/\bcatalogue\b/g, "catalog"], [/\bneighbour/g, "neighbor"], [/\bflavour/g, "flavor"], [/\bFlavour/g, "Flavor"],
];
const decode = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const fix = (s: string) => FIX.reduce((t, [r, v]) => t.replace(r, v), decode(s));
// termes AFA Tours remplacés avant l'envoi aux traducteurs gratuits (ils gardent l'anglais tel quel)
const PRE: [RegExp, string][] = [
  [/\bla Route des Esclaves\b/gi, "the Slave Route"], [/\bRoute des Esclaves\b/g, "Slave Route"],
  [/\bla Porte du Non-Retour\b/gi, "the Door of No Return"], [/\bPorte du Non-Retour\b/g, "Door of No Return"],
  [/\ble Temple des Pythons\b/gi, "the Python Temple"], [/\bTemple des Pythons\b/g, "Python Temple"],
  [/\bla Rivière Noire\b/gi, "the Black River"], [/\bRivière Noire\b/g, "Black River"],
  [/^Jours? (\d+)\b/, "Day $1"],
];
const pre = (s: string) => PRE.reduce((t, [r, v]) => t.replace(r, v), s);
const sane = (src: string, t: string) => !/[\u25A1\uFFFD]|&#\d+;/.test(t) && t.length < src.length * 3 + 40;

const sha = async (s: string) => {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
};

/* ---------- traducteurs gratuits, segment par segment (lignes et « | » toujours conservés) ---------- */
const withTimeout = (ms: number) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };

async function google(text: string, sl: string, tl: string): Promise<string> {
  const r = await fetch("https://translate.googleapis.com/translate_a/single?client=gtx&dt=t&sl=" + sl + "&tl=" + tl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: "q=" + encodeURIComponent(text),
    signal: withTimeout(12000),
  });
  if (!r.ok) throw new Error("google " + r.status);
  const j = await r.json();
  const out = (j?.[0] || []).map((p: unknown[]) => p?.[0] || "").join("");
  if (!out) throw new Error("google vide");
  return out;
}
async function mymemory(text: string, sl: string, tl: string): Promise<string> {
  const parts = text.length > 480 ? text.split(/(?<=[.!?])\s+/) : [text];
  const out: string[] = [];
  for (const p of parts) {
    const r = await fetch("https://api.mymemory.translated.net/get?de=afatours23@gmail.com&langpair=" + sl + "|" + tl + "&q=" + encodeURIComponent(p.slice(0, 480)), { signal: withTimeout(12000) });
    const j = await r.json();
    const t = j?.responseData?.translatedText;
    if (!t || /MYMEMORY WARNING|INVALID|QUERY LENGTH/i.test(t)) throw new Error("mymemory");
    out.push(t);
  }
  return out.join(" ");
}
const LAST_ERR: Record<string, string> = {};
async function freeSegment(seg: string, sl: string, tl: string): Promise<[string, string]> {
  const m = seg.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
  const core = m[2];
  // rien à traduire : nombres, prix, liens, ponctuation
  if (!core || !/\p{L}{2}/u.test(core) || /^(https?:\/\/|www\.|[\w.+-]+@[\w-]+\.)\S*$/i.test(core)) return [seg, "same"];
  const src = sl === "fr" ? pre(core) : core;
  for (const [name, fn] of [["google", google], ["mymemory", mymemory]] as [string, typeof google][]) {
    try { const t = fix(await fn(src, sl, tl)); if (sane(core, t)) return [m[1] + t.trim() + m[3], name]; LAST_ERR[name] = "réponse rejetée"; }
    catch (e) { LAST_ERR[name] = String(e).slice(0, 120); }
  }
  throw new Error("aucun traducteur disponible");
}
async function freeTranslate(text: string, sl: string, tl: string): Promise<[string, string]> {
  // découpe par lignes puis par « | » pour garder exactement la même structure
  const segs: string[] = [];
  const shape = text.split("\n").map((line) => line.split("|").map((s) => (segs.push(s), segs.length - 1)));
  const done: string[] = new Array(segs.length);
  let prov = "same";
  for (let i = 0; i < segs.length; i += 6) {
    const batch = await Promise.all(segs.slice(i, i + 6).map((s) => freeSegment(s, sl, tl)));
    batch.forEach(([t, p], k) => { done[i + k] = t; if (p !== "same") prov = p; });
  }
  return [shape.map((line) => line.map((ix) => done[ix]).join("|")).join("\n"), prov];
}

/* ---------- Claude (meilleure qualité, utilisé seulement si la clé fonctionne) ---------- */
async function claude(entries: [string, string][], to: string): Promise<Record<string, string>> {
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key || !entries.length) return {};
  const lang = to === "fr" ? "French" : "English", from = to === "fr" ? "English" : "French";
  const style = to === "en"
    ? `Write natural, fluent AMERICAN English (US spelling and usage: program, organize, traveler, color, center, catalog, email, "January 2–9, 2027"). Never write word-for-word French. Use this glossary consistently: ${GLOSSARY}`
    : `Write natural, fluent French.`;
  const system = `You translate website content for AFA TOURS, a tourism agency in Benin (West Africa). Translate from ${from} to ${lang}. ${style} Keep a warm, clear, professional tourism tone. Keep proper nouns (places, people, kingdoms, festivals such as Ouidah, Ganvié, Danxomè, Vodun Days) unchanged. Keep numbers, prices, currencies, URLs and markdown unchanged. Keep EXACTLY the same line breaks and the same number of lines as the source, and keep every "|" separator and its position on each line. Do not add or remove information. Reply with ONLY a JSON object that has exactly the same keys as the input and the translated strings as values.`;
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 8000, system, messages: [{ role: "user", content: JSON.stringify(Object.fromEntries(entries)) }] }),
      signal: withTimeout(45000),
    });
    if (!r.ok) return {};
    const j = await r.json();
    const text = (j.content || []).map((c: { text?: string }) => c.text || "").join("");
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return {};
    const parsed = JSON.parse(m[0]);
    const res: Record<string, string> = {};
    const pipes = (s: string) => (s.match(/\|/g) || []).length;
    for (const [k, src] of entries) {
      if (typeof parsed[k] !== "string") continue;
      const a = src.split("\n"), b = parsed[k].split("\n");
      if (a.length !== b.length || a.some((l, i) => pipes(l) !== pipes(b[i]))) continue;
      res[k] = parsed[k];
    }
    return res;
  } catch (_) { return {}; }
}

/* ---------- traduction avec cache ---------- */
// deno-lint-ignore no-explicit-any
async function translateAll(db: any, items: [string, string][], to: string, allowNew: number) {
  const from = to === "fr" ? "en" : "fr";
  const out: Record<string, string> = {};
  const hashes = await Promise.all(items.map(([, s]) => sha(from + ">" + to + "|" + s)));
  const { data: cached } = await db.from("i18n_cache").select("h,out").eq("lang", to).in("h", hashes);
  const hit = new Map((cached || []).map((c: { h: string; out: string }) => [c.h, c.out]));
  const missing: [string, string, string][] = [];
  items.forEach(([k, s], i) => { const c = hit.get(hashes[i]); if (typeof c === "string") out[k] = c; else missing.push([k, s, hashes[i]]); });
  const todo = missing.slice(0, allowNew);
  if (!todo.length) return out;
  const viaClaude = await claude(todo.map(([k, s]) => [k, s]), to);
  const rows: { h: string; lang: string; src: string; out: string; provider: string }[] = [];
  for (const [k, s, h] of todo) {
    let t = viaClaude[k], prov = "claude";
    if (!t) { try { [t, prov] = await freeTranslate(s, from, to); } catch (_) { continue; } }
    out[k] = t;
    rows.push({ h, lang: to, src: s, out: t, provider: prov });
  }
  if (rows.length) await db.from("i18n_cache").upsert(rows, { onConflict: "h,lang" });
  return out;
}

Deno.serve(async (req: Request) => {
  for (const k in LAST_ERR) delete LAST_ERR[k];
  const origin = req.headers.get("Origin");
  const cors = corsFor(origin);
  const out = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: cors });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return out(405, { error: "Method not allowed" });
  if (origin && !origins.includes(origin)) return out(403, { error: "Origine non autorisée." });

  const url = Deno.env.get("SUPABASE_URL");
  const secret = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default;
  if (!url || !secret) return out(500, { error: "Configuration serveur incomplète." });
  const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

  let body: { texts?: Record<string, string>; strings?: string[]; to?: string };
  try { body = await req.json(); } catch { return out(400, { error: "JSON invalide." }); }
  const to = body.to === "fr" ? "fr" : "en";

  /* ---- site public : phrases restées sans traduction ---- */
  if (Array.isArray(body.strings)) {
    const list = [...new Set(body.strings.filter((s) => typeof s === "string" && s.trim() && s.length <= 3000))].slice(0, 60);
    if (!list.length) return out(200, { translations: {} });
    // garde-fou contre les abus : au plus 3 000 nouvelles phrases par jour (les phrases déjà traduites restent illimitées)
    const since = new Date(Date.now() - 86400000).toISOString();
    const { count } = await db.from("i18n_cache").select("h", { count: "exact", head: true }).gte("created_at", since);
    const allowNew = (count || 0) > 3000 ? 0 : 30;
    const res = await translateAll(db, list.map((s) => [s, s]), to, allowNew);
    return out(200, { translations: res, ...(Object.keys(LAST_ERR).length ? { notes: LAST_ERR } : {}) });
  }

  /* ---- admin : réservé aux administrateurs connectés ---- */
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return out(401, { error: "Connexion requise." });
  const { data: u } = await db.auth.getUser(token);
  if (!u?.user) return out(401, { error: "Session invalide." });
  // L'administration AFA impose une session MFA de niveau AAL2.
  // Le client service-role contourne les politiques RLS : vérifier explicitement le niveau du JWT ici.
  const { data: claimsData, error: claimsError } = await db.auth.getClaims(token);
  if (claimsError || claimsData?.claims?.aal !== "aal2") {
    return out(403, { error: "Authentification multifacteur requise." });
  }
  const { data: role } = await db.from("admin_users").select("role").eq("user_id", u.user.id).maybeSingle();
  if (!role) return out(403, { error: "Accès réservé aux administrateurs." });

  const entries = Object.entries(body.texts || {}).filter(([, v]) => typeof v === "string" && v.trim()) as [string, string][];
  if (!entries.length) return out(200, { translations: {} });
  if (entries.length > 60 || entries.reduce((n, [, v]) => n + v.length, 0) > 40000) return out(413, { error: "Texte trop long." });
  const res = await translateAll(db, entries, to, 60);
  if (!Object.keys(res).length) return out(502, { error: "Traduction momentanément impossible. Réessayez dans un instant." });
  return out(200, { translations: res });
});
