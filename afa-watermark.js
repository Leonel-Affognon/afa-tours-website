// Filigrane AFA TOURS : discret, en bas à droite, appliqué à toute photo envoyée dans « afa-public-media ».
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
  const base = Math.min(w, h);
  const fs = Math.max(11, Math.round(base * 0.03));
  const pad = Math.round(fs * 0.9);
  ctx.font = "700 " + fs + "px Manrope, 'Helvetica Neue', Arial, sans-serif";
  if ("letterSpacing" in ctx) ctx.letterSpacing = Math.round(fs * 0.12) + "px";
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = Math.max(2, fs * 0.3);
  ctx.shadowOffsetY = Math.max(1, Math.round(fs * 0.05));
  ctx.fillStyle = "rgba(255,255,255,0.6)";
  ctx.fillText(WATERMARK_TEXT, w - pad, h - pad);
  const out = mime === "image/png" ? "image/png" : mime === "image/webp" ? "image/webp" : "image/jpeg";
  const res = await new Promise(r => cv.toBlob(r, out, out === "image/png" ? undefined : 0.9));
  return res || null;
}
