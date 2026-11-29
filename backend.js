import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";
export const supabase = createClient("https://lyynaepphjrszkpcytgl.supabase.co", "sb_publishable_2DA0GRjPsS36TcShJuve8A_txGFGO35");
// Filigrane automatique : toute photo mise en ligne dans « afa-public-media » (admin, galerie,
// circuits, événements, destinations, photos de visiteurs validées) reçoit le filigrane AFA TOURS.
// Option { afaWatermark: false } : réservée à l'outil qui filigrane les photos déjà en ligne.
const PUBLIC_BUCKET = "afa-public-media";
const rawFrom = supabase.storage.from.bind(supabase.storage);
supabase.storage.from = (bucket) => {
  const api = rawFrom(bucket);
  if (bucket !== PUBLIC_BUCKET) return api;
  const rawUpload = api.upload.bind(api);
  api.upload = async (path, file, options = {}) => {
    const { afaWatermark, ...opts } = options || {};
    const type = String(opts.contentType || file?.type || "").toLowerCase();
    let body = file, marked = false;
    if (afaWatermark !== false && file && typeof file === "object" && "size" in file) {
      try {
        const wm = await import("./afa-watermark.js");
        if (wm.isWatermarkable(type || "image/jpeg") && (type.startsWith("image/") || !type)) {
          const out = await wm.watermarkBlob(file, type);
          if (out) { body = out; marked = true; opts.contentType = out.type; }
          else console.warn("Filigrane impossible (format non lisible) :", path);
        }
      } catch (e) { console.warn("Filigrane non appliqué :", e); }
    }
    const res = await rawUpload(path, body, opts);
    if (!res.error && (marked || afaWatermark === false)) {
      try { await supabase.from("media_watermarks").upsert({ path }, { onConflict: "path" }); } catch (_) {}
    }
    return res;
  };
  return api;
};

export async function submitIntake(payload) {
  const { data, error } = await supabase.functions.invoke("public-intake", { body: payload });
  if (error) throw new Error(error.message || "Erreur de connexion.");
  if (!data?.success) throw new Error(data?.error || "La demande n'a pas été enregistrée.");
  return data;
}
