// Filigrane AFA TOURS (design « Signature élégante ») : discret, au centre de la photo, couleur adaptée (foncé sur zone claire,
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
    const s = Math.min(1, 960 / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.round(w * s); c.height = Math.round(h * s);
    c.getContext("2d").drawImage(source, 0, 0, c.width, c.height);
    try {
      const dets = await withTimeout(fa.detectAllFaces(c, new fa.SsdMobilenetv1Options({ minConfidence: 0.25, maxResults: 80 })), 20000);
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

// Carte de ce qu'il ne faut pas couvrir : détails (écritures, panneaux, motifs) et sujet principal
// (ce qui ressort le plus par sa couleur et son contraste : masque, statue, personne…).
export function detailMap(cv, w, h) {
  try {
    const W = 160, H = Math.max(1, Math.round(160 * h / w));
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(cv, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data;
    // version floutée pour la saillance (sujet principal)
    const b = document.createElement("canvas"); b.width = W; b.height = H;
    const bg = b.getContext("2d", { willReadFrequently: true }); bg.filter = "blur(3px)"; bg.drawImage(c, 0, 0);
    const bd = bg.getImageData(0, 0, W, H).data; c.width = c.height = 0; b.width = b.height = 0;
    const N = W * H, L = new Float32Array(N);
    let mr = 0, mg = 0, mb = 0;
    for (let i = 0; i < N; i++) { L[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; mr += bd[i * 4]; mg += bd[i * 4 + 1]; mb += bd[i * 4 + 2]; }
    mr /= N; mg /= N; mb /= N;
    const ID = new Float64Array((W + 1) * (H + 1)), IS = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) {
      let rd = 0, rs = 0;
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const gx = x > 0 && x < W - 1 ? L[i + 1] - L[i - 1] : 0;
        const gy = y > 0 && y < H - 1 ? L[i + W] - L[i - W] : 0;
        rd += Math.min(120, Math.abs(gx) + Math.abs(gy));
        const dr = bd[i * 4] - mr, dg = bd[i * 4 + 1] - mg, db = bd[i * 4 + 2] - mb;
        rs += Math.sqrt(dr * dr + dg * dg * 1.2 + db * db);
        ID[(y + 1) * (W + 1) + x + 1] = ID[y * (W + 1) + x + 1] + rd;
        IS[(y + 1) * (W + 1) + x + 1] = IS[y * (W + 1) + x + 1] + rs;
      }
    }
    const last = (W + 1) * (H + 1) - 1, meanD = ID[last] / N || 1, meanS = IS[last] / N || 1;
    const box = (I, x0, y0, x1, y1) => I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0];
    // grille de cellules 8×8 px : repère les pics de détails (lettres d'une enseigne, inscriptions)
    const C = 8, GW = Math.ceil(W / C), GH = Math.ceil(H / C), cell = new Float32Array(GW * GH);
    for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
      const x0 = gx * C, y0 = gy * C, x1 = Math.min(W, x0 + C), y1 = Math.min(H, y0 + C);
      cell[gy * GW + gx] = box(ID, x0, y0, x1, y1) / ((x1 - x0) * (y1 - y0)) / meanD;
    }
    return (fx, fy, fw, fh) => {
      const x0 = Math.max(0, Math.floor(fx * W)), y0 = Math.max(0, Math.floor(fy * H));
      const x1 = Math.min(W, Math.ceil((fx + fw) * W)), y1 = Math.min(H, Math.ceil((fy + fh) * H));
      if (x1 <= x0 || y1 <= y0) return 9;
      const n = (x1 - x0) * (y1 - y0);
      let peak = 0;
      for (let gy = Math.floor(y0 / C); gy <= Math.min(GH - 1, Math.floor((y1 - 1) / C)); gy++)
        for (let gx = Math.floor(x0 / C); gx <= Math.min(GW - 1, Math.floor((x1 - 1) / C)); gx++) peak = Math.max(peak, cell[gy * GW + gx]);
      return 1.4 * (box(ID, x0, y0, x1, y1) / n / meanD) + 0.9 * peak + 0.8 * (box(IS, x0, y0, x1, y1) / n / meanS);
    };
  } catch (_) { return null; }
}

// Choisit la position (cx, cy en fractions) et l'échelle : jamais sur un visage, de préférence
// sur une zone calme (ciel, mur, sol) plutôt que sur des écritures ou des détails, et près du centre.
export function choosePlacement(w, h, faces, textW, textH, detail) {
  const zones = (faces || []).map((f) => ({
    x: (f.x - f.w * 0.5) * w, y: (f.y - f.h * 0.6) * h,
    w: f.w * 2 * w, h: f.h * 2.3 * h,
  }));
  const overlap = (b) => zones.reduce((t, z) => {
    const ox = Math.max(0, Math.min(b.x + b.w, z.x + z.w) - Math.max(b.x, z.x));
    const oy = Math.max(0, Math.min(b.y + b.h, z.y + z.h) - Math.max(b.y, z.y));
    return t + ox * oy;
  }, 0);
  // corps des personnes : sous le visage, environ 3 visages de large et 6 de haut
  const bodies = (faces || []).map((f) => ({ x: (f.x - f.w) * w, y: f.y * h, w: f.w * 3 * w, h: f.h * 6 * h }));
  const bodyShare = (b) => bodies.reduce((t, z) => {
    const ox = Math.max(0, Math.min(b.x + b.w, z.x + z.w) - Math.max(b.x, z.x));
    const oy = Math.max(0, Math.min(b.y + b.h, z.y + z.h) - Math.max(b.y, z.y));
    return t + (ox * oy) / (b.w * b.h);
  }, 0);
  const ys = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.12, 0.88];
  const xs = [0.5, 0.42, 0.58, 0.36, 0.64, 0.3, 0.7, 0.25, 0.75];
  let best = null, fallback = null;
  for (const scale of [1.15, 1, 0.85, 0.72]) {
    const tw = textW * scale, th = textH * scale, m = th * 0.25;
    for (const cy of ys) for (const cx of xs) {
      const box = { x: cx * w - tw / 2 - m, y: cy * h - th / 2 - m, w: tw + 2 * m, h: th + 2 * m };
      if (box.x < w * 0.03 || box.x + box.w > w * 0.97 || box.y < h * 0.04 || box.y + box.h > h * 0.96) continue;
      const o = overlap(box);
      const busy = detail ? detail(box.x / w, box.y / h, box.w / w, box.h / h) : 1;
      const sizeCost = scale > 1 ? 0.12 : scale === 1 ? 0 : scale > 0.8 ? 0.25 : 0.5;
      const cost = busy + 2.5 * Math.min(1, bodyShare(box)) + Math.abs(cy - 0.5) * 0.3 + Math.abs(cx - 0.5) * 0.4 + sizeCost;
      if (o === 0) { if (!best || cost < best.cost) best = { cx, cy, scale, cost }; }
      else if (!fallback || o < fallback.o) fallback = { cx, cy, scale, o };
    }
  }
  const p = best || fallback || { cx: 0.5, cy: 0.5, scale: 1 };
  return { cx: p.cx, cy: p.cy, scale: p.scale };
}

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

// Design « Signature élégante » : « AFA Tours » en Fraunces italique, trait fin,
// « Afrique Authentique Innovant » en dessous, en petites lettres espacées.
export const TITLE = "AFA TOURS";
export const SUBTITLE = "Afrique Authentique Innovant";
let fontsP = null;
function loadFonts() {
  if (!fontsP) fontsP = (async () => {
    try {
      const base = new URL("./fonts/", import.meta.url).href;
      const fr = new FontFace("AFAWMSerif", "url(" + base + "fraunces-latin-wght-italic.woff2)", { style: "italic", weight: "100 900" });
      const mr = new FontFace("AFAWMSans", "url(" + base + "manrope-latin-wght-normal.woff2)", { weight: "200 800" });
      (await Promise.all([fr.load(), mr.load()])).forEach((f) => document.fonts.add(f));
    } catch (e) { console.warn("Polices du filigrane indisponibles :", e); }
  })();
  return fontsP;
}
const titleFont = (fs) => "italic 500 " + Math.round(fs * 1.12) + "px AFAWMSerif, Georgia, 'Times New Roman', serif";
const subFont = (fs) => "600 " + Math.max(8, Math.round(fs * 0.29)) + "px AFAWMSans, Manrope, Arial, sans-serif";
function signatureSize(ctx, fs) {
  ctx.font = titleFont(fs); if ("letterSpacing" in ctx) ctx.letterSpacing = Math.round(fs * 0.06) + "px";
  const tw = ctx.measureText(TITLE).width;
  ctx.font = subFont(fs); if ("letterSpacing" in ctx) ctx.letterSpacing = Math.round(fs * 0.12) + "px";
  const sw = ctx.measureText(SUBTITLE).width;
  return { w: Math.max(tw, sw), h: fs * 1.95 };
}
function drawSignature(ctx, cv, x, y, fs) {
  const box = signatureSize(ctx, fs);
  const top = y - box.h / 2, base = top + fs * 1.05;
  const dark = luminance(cv, x - box.w / 2, top, box.w, box.h) > 165;
  // couleurs de la marque : brun profond sur photo claire, ivoire chaud sur photo sombre
  const col = dark ? "rgba(52,30,16," : "rgba(255,247,234,";
  const halo = dark ? "rgba(255,250,240," : "rgba(20,12,6,";
  ctx.textAlign = "center"; ctx.textBaseline = "alphabetic"; ctx.lineJoin = "round";
  ctx.shadowColor = halo + "0.38)"; ctx.shadowBlur = Math.max(2, fs * 0.25);
  ctx.font = titleFont(fs); if ("letterSpacing" in ctx) ctx.letterSpacing = Math.round(fs * 0.06) + "px";
  ctx.lineWidth = Math.max(1, fs * 0.03); ctx.strokeStyle = halo + "0.22)";
  ctx.strokeText(TITLE, x + fs * 0.03, base);
  ctx.fillStyle = col + "0.76)"; ctx.fillText(TITLE, x + fs * 0.03, base);
  const lw = fs * 2.4; ctx.shadowBlur = Math.max(1, fs * 0.15);
  ctx.fillStyle = col + "0.64)"; ctx.fillRect(x - lw / 2, base + fs * 0.32, lw, Math.max(1, fs * 0.035));
  ctx.font = subFont(fs); if ("letterSpacing" in ctx) ctx.letterSpacing = Math.round(fs * 0.1) + "px";
  ctx.fillStyle = col + "0.74)"; ctx.fillText(SUBTITLE, x + fs * 0.05, base + fs * 0.78);
  ctx.shadowBlur = 0; ctx.shadowColor = "transparent";
}

// Motif de sécurité en arrière-plan : « AFA TOURS » répété en diagonale, presque imperceptible
// (teinte ajustée à chaque endroit de la photo), jamais sur la signature ni sur un visage.
// Il rend inutile le recadrage de la signature sans distraire le regard.
function drawGuard(ctx, cv, w, h, sig, faces) {
  const tw = 48, th = Math.max(1, Math.round(48 * h / w)), tc = document.createElement("canvas");
  tc.width = tw; tc.height = th;
  let px = null;
  try { const tx = tc.getContext("2d"); tx.drawImage(cv, 0, 0, tw, th); px = tx.getImageData(0, 0, tw, th).data; } catch (_) {}
  const lumAt = (x, y) => {
    if (!px) return 128;
    const i = (Math.min(th - 1, Math.max(0, Math.floor(y / h * th))) * tw + Math.min(tw - 1, Math.max(0, Math.floor(x / w * tw)))) * 4;
    return 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
  };
  const fs = Math.max(10, Math.round(Math.min(w, h) * 0.026));
  const avoid = [{ x0: sig.x0 - fs * 1.5, y0: sig.y0 - fs * 1.5, x1: sig.x1 + fs * 1.5, y1: sig.y1 + fs * 1.5 }];
  for (const f of faces || []) {
    const mx = f.w * 0.6, my = f.h * 0.6;
    avoid.push({ x0: f.x * w - mx * w, y0: f.y * h - my * h, x1: (f.x + f.w) * w + mx * w, y1: (f.y + f.h) * h + my * h });
  }
  ctx.save();
  ctx.font = "italic 500 " + fs + "px AFAWMSerif, Georgia, serif";
  if ("letterSpacing" in ctx) ctx.letterSpacing = Math.round(fs * 0.08) + "px";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const tW = ctx.measureText(TITLE).width, half = tW / 2 + fs * 0.4;
  const sx = tW * 2.2, sy = fs * 5.6, ang = -30 * Math.PI / 180, ca = Math.cos(ang), sa = Math.sin(ang);
  const R = Math.hypot(w, h);
  for (let j = -Math.ceil(R / sy); j <= Math.ceil(R / sy); j++) {
    for (let i = -Math.ceil(R / sx); i <= Math.ceil(R / sx); i++) {
      const u = i * sx + (j % 2 ? sx / 2 : 0), v = j * sy;
      const x = w / 2 + u * ca - v * sa, y = h / 2 + u * sa + v * ca;
      if (x < -tW || x > w + tW || y < -fs || y > h + fs) continue;
      const ex = Math.abs(ca) * half + fs * 0.6, ey = Math.abs(sa) * half + fs * 0.6;
      if (avoid.some((a) => x + ex > a.x0 && x - ex < a.x1 && y + ey > a.y0 && y - ey < a.y1)) continue;
      const L = lumAt(x, y);
      // double ton régulier (comme les banques d'images professionnelles) : liseré sombre très fin + remplissage clair,
      // lisible de la même façon sur toutes les couleurs, sans taches plus fortes à certains endroits
      ctx.setTransform(ca, sa, -sa, ca, x, y);
      ctx.lineWidth = Math.max(1, fs * 0.05);
      ctx.strokeStyle = "rgba(30,18,8," + (L > 150 ? 0.15 : 0.11) + ")";
      ctx.strokeText(TITLE, 0, 0);
      ctx.fillStyle = "rgba(255,248,236," + (L > 150 ? 0.17 : 0.2) + ")";
      ctx.fillText(TITLE, 0, 0);
    }
  }
  ctx.restore();
}


// Signature invisible : motif pseudo-aléatoire ±1 (clé « AFA TOURS »), en cellules de 4 px répétées
// toutes les 128 px, ajouté très faiblement à la luminosité. Invisible à l'œil, il résiste au recadrage
// et à la compression ; tools/verifier-signature.py le retrouve sur une photo copiée (preuve de propriété).
export const INV_CELL = 4, INV_N = 32;
export function invisiblePattern() {
  let a = 0x41464154; // « AFAT »
  const rnd = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const p = new Int8Array(INV_N * INV_N);
  for (let i = 0; i < p.length; i++) p[i] = rnd() < 0.5 ? -1 : 1;
  return p;
}
function embedInvisible(ctx, w, h) {
  try {
    const img = ctx.getImageData(0, 0, w, h), d = img.data, P = invisiblePattern();
    // force adaptée à chaque zone : presque nulle sur les aplats (ciel, murs lisses), plus forte dans les textures
    const cw = Math.ceil(w / INV_CELL), ch = Math.ceil(h / INV_CELL), mean = new Float32Array(cw * ch), rng = new Float32Array(cw * ch);
    for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
      let t = 0, n = 0, lo = 255, hi = 0;
      for (let y = cy * INV_CELL; y < Math.min(h, cy * INV_CELL + INV_CELL); y++) for (let x = cx * INV_CELL; x < Math.min(w, cx * INV_CELL + INV_CELL); x++) {
        const i = (y * w + x) * 4, L = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        t += L; n++; if (L < lo) lo = L; if (L > hi) hi = L;
      }
      mean[cy * cw + cx] = t / n; rng[cy * cw + cx] = hi - lo;
    }
    const str = new Uint8Array(cw * ch);
    for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
      const k = cy * cw + cx, m = mean[k];
      const nb = (mean[cy * cw + Math.max(0, cx - 1)] + mean[cy * cw + Math.min(cw - 1, cx + 1)] + mean[Math.max(0, cy - 1) * cw + cx] + mean[Math.min(ch - 1, cy + 1) * cw + cx]) / 4;
      const tex = Math.abs(m - nb) + rng[k] / 2;
      str[k] = tex < 3 ? 1 : tex < 8 ? 2 : 4;
    }
    for (let y = 0; y < h; y++) {
      const row = ((y / INV_CELL) | 0) % INV_N * INV_N, crow = ((y / INV_CELL) | 0) * cw;
      for (let x = 0; x < w; x++) {
        const cx = (x / INV_CELL) | 0, v = P[row + cx % INV_N] * str[crow + cx], i = (y * w + x) * 4;
        d[i] = Math.min(255, Math.max(0, d[i] + v)); d[i + 1] = Math.min(255, Math.max(0, d[i + 1] + v)); d[i + 2] = Math.min(255, Math.max(0, d[i + 2] + v));
      }
    }
    ctx.putImageData(img, 0, 0);
  } catch (e) { console.warn("Signature invisible non appliquée :", e); }
}

// Mention de droits d'auteur dans le fichier JPEG (EXIF : Artist, Copyright, ImageDescription).
const COPYRIGHT = "Copyright (c) AFA Tours - Afrique Authentique Innovant. Tous droits reserves. Reproduction interdite sans autorisation.";
function exifSegment() {
  const enc = (t) => { const b = new TextEncoder().encode(t); const o = new Uint8Array(b.length + 1); o.set(b); return o; };
  const tags = [[0x010E, enc("Photo AFA Tours - Benin")], [0x013B, enc("AFA Tours")], [0x8298, enc(COPYRIGHT)]];
  const ifdLen = 2 + tags.length * 12 + 4;
  let dataLen = 0; tags.forEach(([, v]) => { if (v.length > 4) dataLen += v.length + (v.length & 1); });
  const tiff = new Uint8Array(8 + ifdLen + dataLen), dv = new DataView(tiff.buffer);
  tiff.set([0x49, 0x49, 0x2A, 0x00, 8, 0, 0, 0]);
  dv.setUint16(8, tags.length, true);
  let off = 8 + ifdLen, e = 10;
  for (const [tag, v] of tags) {
    dv.setUint16(e, tag, true); dv.setUint16(e + 2, 2, true); dv.setUint32(e + 4, v.length, true);
    if (v.length <= 4) tiff.set(v, e + 8); else { dv.setUint32(e + 8, off, true); tiff.set(v, off); off += v.length + (v.length & 1); }
    e += 12;
  }
  dv.setUint32(e, 0, true);
  const head = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0, 0]);
  const len = 2 + head.length + tiff.length;
  const seg = new Uint8Array(2 + len);
  seg.set([0xFF, 0xE1, len >> 8, len & 255]); seg.set(head, 4); seg.set(tiff, 10);
  return seg;
}
async function addCopyright(blob) {
  try {
    const b = new Uint8Array(await blob.arrayBuffer());
    if (b[0] !== 0xFF || b[1] !== 0xD8) return blob;
    let pos = 2;
    if (b[2] === 0xFF && b[3] === 0xE0) pos = 4 + ((b[4] << 8) | b[5]); // après l'en-tête JFIF
    const seg = exifSegment(), out = new Uint8Array(b.length + seg.length);
    out.set(b.subarray(0, pos)); out.set(seg, pos); out.set(b.subarray(pos), pos + seg.length);
    return new Blob([out], { type: "image/jpeg" });
  } catch (_) { return blob; }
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
  await loadFonts();
  const fs = Math.max(14, Math.round(BASE(w, h)));
  const box = signatureSize(ctx, fs);
  const p = choosePlacement(w, h, faces, box.w, box.h, detailMap(cv, w, h));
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
  await loadFonts();
  const base = Math.max(14, Math.round(BASE(w, h)));
  const box = signatureSize(ctx, base);
  const p = choosePlacement(w, h, faces === null ? [] : faces, box.w, box.h, detailMap(cv, w, h));
  const fs = Math.max(12, Math.round(base * p.scale));
  const sb = signatureSize(ctx, fs), sx = p.cx * w, sy = p.cy * h;
  drawGuard(ctx, cv, w, h, { x0: sx - sb.w / 2, y0: sy - sb.h / 2, x1: sx + sb.w / 2, y1: sy + sb.h / 2 }, faces || []);
  drawSignature(ctx, cv, sx, sy, fs);
  embedInvisible(ctx, w, h);

  const out = mime === "image/png" ? "image/png" : mime === "image/webp" ? "image/webp" : "image/jpeg";
  const res = await new Promise((r) => cv.toBlob(r, out, out === "image/png" ? undefined : 0.88));
  cv.width = cv.height = 0; // libère la mémoire (important sur iPhone)
  if (!res) return null;
  return out === "image/jpeg" ? await addCopyright(res) : res;
}
