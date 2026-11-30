#!/usr/bin/env python3
"""Vérifie si une photo porte la signature invisible d'AFA Tours (preuve de propriété).

Usage : python3 tools/verifier-signature.py photo1.jpg [photo2.webp ...]

La signature est ajoutée par afa-watermark.js à toutes les photos publiées : un motif pseudo-aléatoire
très faible, en cellules de 4 px répétées toutes les 128 px. Elle résiste au recadrage, à la compression
et au redimensionnement ; elle disparaît seulement si la photo est fortement retouchée.
Score : 10 ou plus = signature AFA Tours trouvée ; moins de 7 = pas de signature.
"""
import sys
import numpy as np
from PIL import Image, ImageFilter

CELL, N = 4, 32
PERIOD = CELL * N


def pattern():
    a = 0x41464154
    out = []
    M = 0xFFFFFFFF

    def imul(x, y):
        return ((x & M) * (y & M)) & M

    for _ in range(N * N):
        a = (a + 0x6D2B79F5) & M
        t = imul(a ^ (a >> 15), 1 | a)
        t = ((t + imul(t ^ (t >> 7), 61 | t)) & M) ^ t
        r = ((t ^ (t >> 14)) & M) / 4294967296
        out.append(-1.0 if r < 0.5 else 1.0)
    p = np.array(out).reshape(N, N)
    return np.kron(p, np.ones((CELL, CELL)))  # 128 x 128


def residual(img):
    g = np.asarray(img.convert("L"), dtype=np.float64)
    blur = np.asarray(img.convert("L").filter(ImageFilter.BoxBlur(6)), dtype=np.float64)
    r = g - blur
    return np.clip(r, -12, 12)


def score_at(img, scale, P_f):
    w, h = img.size
    im = img.resize((max(PERIOD, round(w / scale)), max(PERIOD, round(h / scale))), Image.BILINEAR)
    r = residual(im)
    H, W = (r.shape[0] // PERIOD) * PERIOD, (r.shape[1] // PERIOD) * PERIOD
    if H == 0 or W == 0:
        return 0.0
    fold = r[:H, :W].reshape(H // PERIOD, PERIOD, W // PERIOD, PERIOD).sum(axis=(0, 2))
    c = np.real(np.fft.ifft2(np.fft.fft2(fold) * np.conj(P_f)))
    return float((c.max() - c.mean()) / (c.std() + 1e-9))


def estimate_scales(img):
    # la répétition du motif crée un pic d'autocorrélation à « 128 × échelle » pixels
    small = img
    if max(img.size) > 1600:
        k = 1600 / max(img.size)
        small = img.resize((round(img.width * k), round(img.height * k)), Image.BILINEAR)
    else:
        k = 1.0
    r = residual(small)
    F = np.fft.fft2(r - r.mean())
    ac = np.real(np.fft.ifft2(np.abs(F) ** 2))
    prof = ac[0, :]
    cands = []
    for lag in range(16, min(len(prof) // 2, 400)):
        if prof[lag] > prof[lag - 1] and prof[lag] >= prof[lag + 1]:
            cands.append((prof[lag], lag))
    cands.sort(reverse=True)
    return [lag / k / PERIOD for _, lag in cands[:6]]


def check(path):
    img = Image.open(path)
    img = img.convert("RGB")
    P_f = np.fft.fft2(pattern())
    best = (0.0, 1.0)
    tried = set()
    guesses = estimate_scales(img) + [1.0, img.width / 2400, img.width / 1600, img.width / 1200, img.width / 800, img.width / 480]
    for g in guesses:
        if not (0.05 < g < 3):
            continue
        for d in np.linspace(-0.02, 0.02, 21):
            s = round(g * (1 + d), 5)
            if s in tried:
                continue
            tried.add(s)
            sc = score_at(img, s, P_f)
            if sc > best[0]:
                best = (sc, s)
        if best[0] > 12:
            break
    return best


if __name__ == "__main__":
    for f in sys.argv[1:]:
        sc, s = check(f)
        verdict = "SIGNATURE AFA TOURS TROUVÉE" if sc >= 10 else ("douteux" if sc >= 7 else "pas de signature")
        print(f"{f} : score {sc:.1f} (échelle {s:.3f}) → {verdict}")
