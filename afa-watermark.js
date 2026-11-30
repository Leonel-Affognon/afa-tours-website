// Filigrane AFA TOURS : discret, au centre de la photo, couleur adaptée (foncé sur zone claire,
// blanc sur zone sombre), et JAMAIS sur un visage : si le centre touche un visage, le filigrane
// se décale (plus bas, plus haut) ou se réduit pour rester sur une zone libre.
// Utilisé automatiquement par backend.js (toute photo mise en ligne dans « afa-public-media »).
export const WATERMARK_TEXT = "AFA TOURS";
const CAN = ["image/jpeg", "image/png", "image/webp"];
const FACE_LIB = new URL("./vendor/face-api/face-api.esm.js", import.meta.url).href;
const FACE_MODEL = new URL("./vendor/face-api/model/", import.meta.url).href;

export function isWatermarkable(type) {
  return CAN.includes(String(type || "").toLowerCase()) || /^image\/(jpg|pjpeg)$/i.test(String(type || ""));
}

// Détection des visages (bibliothèque locale, chargée seulement au premier besoin).
let faceApi = null;
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error("délai dépassé")), ms))]);
async function loadFaceApi() {
  if (!faceApi) faceApi = (async () => {
    const fa = await withTimeout(import(FACE_LIB), 60000);
    let ok = false;
    try { ok = await withTimeout(fa.tf.setBackend("webgl"), 8000); await withTimeout(fa.tf.ready(), 8000); } catch (_) { ok = false; }
    if (!ok) { await fa.tf.setBackend("cpu"); await fa.tf.ready(); }
    await withTimeout(fa.nets.ssdMobilenetv1.loadFromUri(FACE_MODEL), 90000);
    return fa;
  })().catch((e) => { faceApi = null; throw e; });
  return faceApi;
}

// Retourne les visages en fractions de l'image [{x,y,w,h}], ou null si la détection a échoué.
export async function prepareFaces() { try { await loadFaceApi(); return true; } catch (e) { console.warn(e); return false; } }

export async function findFaces(source, w, h) {
  const run = async (fa) => {
    const s = Math.min(1, 640 / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.round(w * s); c.height = Math.round(h * s);
    c.getContext("2d").drawImage(source, 0, 0, c.width, c.height);
    try {
      const dets = await withTimeout(fa.detectAllFaces(c, new fa.SsdMobilenetv1Options({ minConfidence: 0.3, maxResults: 50 })), 20000);
      return dets.map((d) => ({ x: d.box.x / c.width, y: d.box.y / c.height, w: d.box.width / c.width, h: d.box.height / c.height }));
    } finally { c.width = c.height = 0; }
  };
  try {
    const fa = await loadFaceApi();
    try { return await run(fa); }
    catch (e) {
      if (fa.tf.getBackend() !== "cpu") { await fa.tf.setBackend("cpu"); await fa.tf.ready(); return await run(fa); }
      throw e;
    }
  } catch (e) { console.warn("Détection des visages indisponible :", e); return null; }
}

const BASE = (w, h) => Math.min(w * 0.085, h * 0.12);
const SPACING = 0.18;
const MAX_SIDE = 2400; // largeur maximale publiée : suffisante pour le site, plus légère à envoyer

// Choisit la position (cx, cy en fractions) et l'échelle du texte pour ne toucher aucun visage.
// textW / textH : taille du texte à l'échelle 1, en pixels. Même règle que la fonction serveur.
export function choosePlacement(w, h, faces, textW, textH) {
  const zones = (faces || []).map((f) => ({
    x: (f.x - f.w * 0.2) * w, y: (f.y - f.h * 0.4) * h,
    w: f.w * 1.4 * w, h: f.h * 1.7 * h,
  }));
  const overlap = (b) => zones.reduce((t, z) => {
    const ox = Math.max(0, Math.min(b.x + b.w, z.x + z.w) - Math.max(b.x, z.x));
    const oy = Math.max(0, Math.min(b.y + b.h, z.y + z.h) - Math.max(b.y, z.y));
    return t + ox * oy;
  }, 0);
  const ys = [0.5, 0.6, 0.4, 0.7, 0.3, 0.8, 0.2, 0.88, 0.12];
  let best = null;
  for (const scale of [1, 0.85]) {
    const tw = textW * scale, th = textH * scale, m = th * 0.3;
    for (const cy of ys) {
      const box = { x: w / 2 - tw / 2 - m, y: cy * h - th / 2 - m, w: tw + 2 * m, h: th + 2 * m };
      if (box.y < 0 || box.y + box.h > h) continue;
      const o = overlap(box);
      if (o === 0) return { cx: 0.5, cy, scale };
      if (!best || o < best.o) best = { cx: 0.5, cy, scale, o };
    }
  }
  return best ? { cx: best.cx, cy: best.cy, scale: best.scale } : { cx: 0.5, cy: 0.5, scale: 1 };
}
// Si la détection échoue : même taille, dans le bas de la photo (zone rarement occupée par un visage).
const SAFE = { cx: 0.5, cy: 0.85, scale: 1 };

function luminance(cv, x, y, bw, bh) {
  try {
    const sw = 32, sh = 12, sc = document.createElement("canvas");
    sc.width = sw; sc.height = sh;
    const sx = sc.getContext("2d");
    sx.drawImage(cv, Math.max(0, x), Math.max(0, y), Math.max(1, bw), Math.max(1, bh), 0, 0, sw, sh);
    const px = sx.getImageData(0, 0, sw, sh).data;
    let t = 0;
    for (let i = 0; i < px.length; i += 4) t += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    return t / (sw * sh);
  } catch (_) { return 128; }
}

function setFont(ctx, fs) {
  ctx.font = "700 " + fs + "px Manrope, 'Helvetica Neue', Arial, sans-serif";
  if ("letterSpacing" in ctx) ctx.letterSpacing = Math.round(fs * SPACING) + "px";
}

// Prépare le placement d'une image (utilisé pour les photos déjà en ligne, traitées côté serveur).
export async function planFor(blob) {
  let bmp;
  try { bmp = await createImageBitmap(blob, { imageOrientation: "from-image" }); } catch { bmp = await createImageBitmap(blob); }
  const w = bmp.width, h = bmp.height, cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d");
  ctx.drawImage(bmp, 0, 0);
  const faces = await findFaces(cv, w, h);
  const fs = Math.max(14, Math.round(BASE(w, h)));
  setFont(ctx, fs);
  const p = choosePlacement(w, h, faces, ctx.measureText(WATERMARK_TEXT).width, fs);
  return { ...p, faces: faces ? faces.length : -1, w, h };
}

// Retourne un nouveau Blob filigrané, ou null si l'image ne peut pas être lue (ex. HEIC sur certains navigateurs).
export async function watermarkBlob(blob, type) {
  const mime = String(type || blob.type || "image/jpeg").toLowerCase();
  let bmp;
  try { bmp = await createImageBitmap(blob, { imageOrientation: "from-image" }); }
  catch { try { bmp = await createImageBitmap(blob); } catch { return null; } }
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  if (!w || !h) return null;
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d");
  ctx.drawImage(bmp, 0, 0, w, h);
  if (bmp.close) bmp.close();

  const faces = await findFaces(cv, w, h);
  const base = Math.max(14, Math.round(BASE(w, h)));
  setFont(ctx, base);
  const p = faces === null ? SAFE : choosePlacement(w, h, faces, ctx.measureText(WATERMARK_TEXT).width, base);
  const fs = Math.max(12, Math.round(base * p.scale));
  setFont(ctx, fs);
  const tw = ctx.measureText(WATERMARK_TEXT).width;
  const x = p.cx * w, y = p.cy * h;
  const dark = luminance(cv, x - tw / 2, y - fs * 0.6, tw, fs * 1.2) > 150;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // Lettres + fin contour de la couleur opposée : lisible sur toutes les couleurs, sans gâcher la photo.
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(1.5, fs * 0.045);
  ctx.strokeStyle = dark ? "rgba(255,255,255,0.30)" : "rgba(0,0,0,0.28)";
  ctx.shadowColor = dark ? "rgba(255,255,255,0.25)" : "rgba(0,0,0,0.30)";
  ctx.shadowBlur = Math.max(2, fs * 0.12);
  ctx.strokeText(WATERMARK_TEXT, x, y);
  ctx.shadowBlur = 0; ctx.shadowColor = "transparent";
  ctx.fillStyle = dark ? "rgba(20,20,20,0.34)" : "rgba(255,255,255,0.42)";
  ctx.fillText(WATERMARK_TEXT, x, y);

  const out = mime === "image/png" ? "image/png" : mime === "image/webp" ? "image/webp" : "image/jpeg";
  const res = await new Promise((r) => cv.toBlob(r, out, out === "image/png" ? undefined : 0.88));
  cv.width = cv.height = 0; // libère la mémoire (important sur iPhone)
  return res || null;
}
