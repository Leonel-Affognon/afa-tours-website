import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { Image } from "https://deno.land/x/imagescript@1.3.0/mod.ts";

// Filigrane « AFA TOURS » (centre, couleur adaptée) d'une photo déjà en ligne (afa-public-media), appelée depuis la base
// avec le secret du coffre (comme notify). L'original est copié dans afa-submissions/originals/.
const FONT_URL = "https://raw.githubusercontent.com/Leonel-Affognon/afa-tours-website/main/tools/manrope700.ttf";
const MAX_SIDE = 2400;
const env = (k: string) => Deno.env.get(k) || "";
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const secret = (() => { try { return JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}").default; } catch { return ""; } })() || env("SUPABASE_SERVICE_ROLE_KEY");
const db = createClient(env("SUPABASE_URL"), secret, { auth: { persistSession: false, autoRefreshToken: false } });
let font: Uint8Array | null = null;

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const given = req.headers.get("x-afa-notify") || "";
  if (given.length < 32) return json({ error: "forbidden" }, 403);
  const { data: valid } = await db.rpc("notify_secret_ok", { p_secret: given });
  if (valid !== true) return json({ error: "forbidden" }, 403);
  let path = "";
  try { path = String((await req.json()).path || ""); } catch { return json({ error: "bad json" }, 400); }
  if (!/^[a-z0-9_\-\/]+\.(jpe?g|png)$/i.test(path) || path.includes("..")) return json({ error: "bad path" }, 400);
  try {
    const { data: already } = await db.from("media_watermarks").select("path").eq("path", path).maybeSingle();
    if (already) return json({ path, skipped: "already" });
    // Source : l'original sauvegardé s'il existe déjà (jamais écrasé), sinon la photo en ligne.
    let { data: file } = await db.storage.from("afa-submissions").download("originals/" + path);
    if (!file) {
      const r = await db.storage.from("afa-public-media").download(path);
      if (r.error || !r.data) return json({ path, error: "download" }, 404);
      file = r.data;
      const bk = await db.storage.from("afa-submissions").upload("originals/" + path, new Uint8Array(await file.arrayBuffer()), { upsert: false, contentType: file.type || "image/jpeg" });
      if (bk.error) return json({ path, error: "backup " + bk.error.message }, 500);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!font) font = new Uint8Array(await (await fetch(FONT_URL)).arrayBuffer());
    let img = await Image.decode(bytes) as Image;
    const big = Math.max(img.width, img.height);
    if (big > MAX_SIDE) img = img.resize(img.width >= img.height ? MAX_SIDE : Image.RESIZE_AUTO, img.width >= img.height ? Image.RESIZE_AUTO : MAX_SIDE);
    // Couleur adaptée au centre : texte foncé sur photo claire, clair sur photo sombre.
    let lum = 0, n = 0;
    for (let gy = 0; gy < 16; gy++) for (let gx = 0; gx < 32; gx++) {
      const px = Math.floor(img.width * (0.2 + 0.6 * (gx + 0.5) / 32)) + 1;
      const py = Math.floor(img.height * (0.38 + 0.24 * (gy + 0.5) / 16)) + 1;
      const [r, g, b] = Image.colorToRGBA(img.getPixelAt(px, py));
      lum += 0.299 * r + 0.587 * g + 0.114 * b; n++;
    }
    const dark = lum / n > 150;
    const color = dark ? 0x14141433 : 0xffffff4d; // 20 % noir ou 30 % blanc
    const fs = Math.max(14, Math.round(Math.min(img.width * 0.085, img.height * 0.12)));
    const spacing = Math.round(fs * 0.18);
    const glyphs = await Promise.all([..."AFA TOURS"].map((c) => c === " " ? null : Image.renderText(font!, fs, c, color)));
    const spaceW = Math.round(fs * 0.28);
    const widths = glyphs.map((g) => g ? g.width : spaceW);
    const total = widths.reduce((a, b) => a + b, 0) + spacing * (widths.length - 1);
    const gh = Math.max(...glyphs.map((g) => g ? g.height : 0));
    let x = Math.round((img.width - total) / 2);
    const y = Math.round((img.height - gh) / 2);
    glyphs.forEach((g, i) => { if (g) img.composite(g, x, y + (gh - g.height)); x += widths[i] + spacing; });
    const out = await img.encodeJPEG(84);
    const up = await db.storage.from("afa-public-media").upload(path, out, { upsert: true, contentType: "image/jpeg", cacheControl: "3600" });
    if (up.error) return json({ path, error: "upload " + up.error.message }, 500);
    await db.from("media_watermarks").upsert({ path }, { onConflict: "path" });
    return json({ path, ok: true, w: img.width, h: img.height, before: bytes.length, after: out.length });
  } catch (e) { return json({ path, error: String(e).slice(0, 200) }, 500); }
});
