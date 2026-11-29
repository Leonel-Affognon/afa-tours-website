// Filigrane AFA TOURS : discret, au centre, couleur adaptée à la photo, appliqué à toute photo envoyée dans « afa-public-media ».
// Utilisé automatiquement par backend.js (toutes les mises en ligne de l'admin) et par l'outil
// « Filigrane des photos déjà en ligne » de l'admin (Photos et vidéos).
export const WATERMARK_TEXT = "AFA TOURS";
const CAN = ["image/jpeg", "image/png", "image/webp"];

export function isWatermarkable(type) {
  return CAN.includes(String(type || "").toLowerCase()) || /^image\/(jpg|pjpeg)$/i.test(String(type || ""));
}

// Retourne un nouveau Blob filigrané, ou null si l'image ne peut pas être lue (ex. HEIC sur certains navigateurs).
export async function watermarkBlob(blob, type) {
  const mime = String(type || blob.type || "image/jpeg").toLowerCase();
  let bmp;
  try { bmp = await createImageBitmap(blob, { imageOrientation: "from-image" }); }
  catch { try { bmp = await createImageBitmap(blob); } catch { return null; } }
  const w = bmp.width, h = bmp.height;
  if (!w || !h) return null;
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d");
  ctx.drawImage(bmp, 0, 0, w, h);
  if (bmp.close) bmp.close();
  // Couleur adaptée au centre de la photo : texte foncé sur photo claire, clair sur photo sombre.
  let lum = 128;
  try {
    const sw = 32, sh = 16, sc = document.createElement("canvas");
    sc.width = sw; sc.height = sh;
    const sx = sc.getContext("2d");
    sx.drawImage(cv, w * 0.2, h * 0.38, w * 0.6, h * 0.24, 0, 0, sw, sh);
    const px = sx.getImageData(0, 0, sw, sh).data;
    let t = 0;
    for (let i = 0; i < px.length; i += 4) t += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    lum = t / (sw * sh);
  } catch (_) {}
  const dark = lum > 150;
  const fs = Math.max(14, Math.round(Math.min(w * 0.085, h * 0.12)));
  ctx.font = "700 " + fs + "px Manrope, 'Helvetica Neue', Arial, sans-serif";
  if ("letterSpacing" in ctx) ctx.letterSpacing = Math.round(fs * 0.18) + "px";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = dark ? "rgba(20,20,20,0.20)" : "rgba(255,255,255,0.30)";
  ctx.fillText(WATERMARK_TEXT, w / 2, h / 2);
  const out = mime === "image/png" ? "image/png" : mime === "image/webp" ? "image/webp" : "image/jpeg";
  const res = await new Promise(r => cv.toBlob(r, out, out === "image/png" ? undefined : 0.9));
  return res || null;
}
