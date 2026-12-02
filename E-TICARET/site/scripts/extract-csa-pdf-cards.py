# -*- coding: utf-8 -*-
"""CSA katalog PDF: her kod icin sayfadaki kart basligi (TR), olcu ve resim.

Cikti: scripts/data/csa-pdf-kart.json  {kod: {sayfa, baslik, baslik_en, olcu, resim}}
Basliklar TimesNewRoman 11.5-13.5 pt, TR basligin hemen altinda EN basligi bulunur.
Her kod icin en yakin (ustte, tercihen ayni yarim sayfa) TR baslik secilir.
"""
from __future__ import annotations

import importlib.util
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("apply_csa", ROOT / "scripts/apply-csa-katalog.py")
A = importlib.util.module_from_spec(spec)
spec.loader.exec_module(A)  # type: ignore

OUT = ROOT / "scripts/data/csa-pdf-kart.json"
IMG_DIR = ROOT / "public/images/catalog/csa/pdf"
TR_CHARS = set("ĞÜŞİÖÇ")
DIMS = re.compile(r"^\d{2,4}x\d{2,4}x\d{2,4}$")


def norm(s: str) -> str:
    return s.replace("İ", "I").replace("ı", "I")


def title_spans(page) -> list[dict]:
    out = []
    d = page.get_text("dict")
    for b in d["blocks"]:
        if b["type"] != 0:
            continue
        for l in b["lines"]:
            for s in l["spans"]:
                t = s["text"].strip()
                if not t or not s["font"].startswith("TimesNewRoman"):
                    continue
                if not (8.8 <= s["size"] <= 13.6):
                    continue
                if s["bbox"][0] > 1245 or s["bbox"][0] < 40:
                    continue
                if re.fullmatch(r"[\d\s.,/x-]+", t):  # fiyatlar
                    continue
                if not re.search(r"[A-Za-zÇĞİÖŞÜçğıöşü]{3}", t):
                    continue
                out.append({"x0": s["bbox"][0], "y0": s["bbox"][1], "x1": s["bbox"][2], "y1": s["bbox"][3], "t": t})
    return out


def tr_titles(spans: list[dict]) -> list[dict]:
    """Ust uste ikili basliklardan (TR, EN) TR olanlari al."""
    res = []
    used = set()
    srt = sorted(range(len(spans)), key=lambda i: (round(spans[i]["x0"] / 40), spans[i]["y0"]))
    for i in sorted(range(len(spans)), key=lambda i: spans[i]["y0"]):
        if i in used:
            continue
        a = spans[i]
        en = None
        for j in range(len(spans)):
            if j == i or j in used:
                continue
            b = spans[j]
            if 12 <= b["y0"] - a["y0"] <= 45 and abs(b["x0"] - a["x0"]) < 12:
                en = j
                break
        if en is not None:
            used.add(en)
            used.add(i)
            res.append({**a, "en": spans[en]["t"]})
        else:
            used.add(i)
            res.append({**a, "en": ""})
    return res


def main() -> None:
    import fitz

    doc = fitz.open(A.PDF)
    price = json.loads(A.PRICE_PATH.read_text(encoding="utf-8"))
    out: dict = {}
    IMG_DIR.mkdir(parents=True, exist_ok=True)
    for pno, page in enumerate(doc, start=1):
        words = [
            (w[0], w[1], w[2], w[3], norm(w[4]), *w[5:])
            for w in page.get_text("words")
        ]
        merged = []
        used = set()
        for i, w in enumerate(words):
            if i in used:
                continue
            t = w[4].strip()
            x0, y0, x1, y1 = w[:4]
            if A.CODE_RE.match(t):
                for j, v in enumerate(words):
                    if j == i or j in used:
                        continue
                    if abs(v[1] - y0) < 3 and -1 <= v[0] - x1 <= 4 and v[4].startswith("."):
                        t += v[4].strip()
                        x1 = v[2]
                        used.add(j)
                merged.append((x0, y0, t))
        if not merged:
            continue
        allt = tr_titles(title_spans(page))
        heads = [t for t in allt if t["y0"] < 110]  # sayfa ust serisi: "600 SERİSİ"
        titles = [t for t in allt if t["y0"] >= 110]
        bullets = []
        for b in page.get_text("dict")["blocks"]:
            if b["type"] != 0:
                continue
            for l in b["lines"]:
                for sp in l["spans"]:
                    t = sp["text"].strip()
                    if t and sp["font"].startswith("MyriadPro") and 6.9 <= sp["size"] <= 8.3 and sp["bbox"][1] > 600:
                        bullets.append({"x0": sp["bbox"][0], "y0": sp["bbox"][1], "t": t})
        dims = [w for w in words if DIMS.match(w[4].strip())]
        imgs = []
        for b in page.get_text("dict")["blocks"]:
            if b["type"] == 1:
                bx = b["bbox"]
                if 60 <= (bx[2] - bx[0]) <= 400 and 60 <= (bx[3] - bx[1]) <= 400 and bx[1] > 150:
                    imgs.append(b)
        for cx, cy, code in merged:
            best = None
            for t in titles:
                dy = cy - t["y0"]
                if dy < 15:
                    continue
                off = cx - t["x0"]
                # kodlar basligin ~108 pt sagindan baslar (pisirme) ya da ~26 pt (sogutma)
                dxs = min(abs(off - 108), abs(off - 26))
                score = dxs + dy * 0.12
                if best is None or score < best[0]:
                    best = (score, t)
            baslik = best[1]["t"] if best else ""
            baslik_en = best[1].get("en", "") if best else ""
            hs = [h for h in heads if (h["x0"] < page.rect.width / 2) == (cx < page.rect.width / 2)]
            seri = ""
            for h in hs:
                if re.match(r"^\d{3}( EDGE)? SER[İI]S[İI]$", h["t"].strip()):
                    seri = h["t"].strip()
                    break
            cand = [d for d in dims if 8 <= d[1] - cy <= 40 and -5 <= d[0] - cx <= 60]
            olcu = min(cand, key=lambda d: abs(d[0] - cx - 17))[4] if cand else ""
            # en yakin resim: kodun ustunde, sol-hizali
            best_img = None
            for b in imgs:
                bx = b["bbox"]
                if bx[3] > cy + 20:
                    continue
                dxx = abs((bx[0] + bx[2]) / 2 - (cx + 20))
                dyy = cy - bx[3]
                sc = dxx + max(dyy, 0) * 0.8
                if dxx < 170 and (best_img is None or sc < best_img[0]):
                    best_img = (sc, b)
            resim = None
            if best_img:
                _, b = best_img
                resim = {"w": b.get("width"), "h": b.get("height"), "bbox": [round(v) for v in b["bbox"]]}
                fn = f"csa-pdf-s{pno}-{round(b['bbox'][0])}-{round(b['bbox'][1])}.{b.get('ext') or 'png'}"
                if b.get("image") and not (IMG_DIR / fn).exists():
                    (IMG_DIR / fn).write_bytes(b["image"])
                resim["dosya"] = fn
            ozellik = []
            if best:
                tx0 = best[1]["x0"]
                bl = [sp for sp in bullets if tx0 - 22 <= sp["x0"] <= tx0 - 10 and sp["y0"] > cy + 20]
                bl.sort(key=lambda sp: sp["y0"])
                prev_y = None
                for sp in bl:
                    if prev_y is not None and sp["y0"] - prev_y > 13:
                        break
                    if prev_y is None and not sp["t"].startswith("-"):
                        continue
                    if sp["t"].startswith("-"):
                        ozellik.append(sp["t"].lstrip("- ").strip())
                    elif ozellik:
                        ozellik[-1] += " " + sp["t"]
                    prev_y = sp["y0"]
            rec = {"sayfa": pno, "seri": seri, "baslik": baslik, "baslik_en": baslik_en, "olcu": olcu, "resim": resim, "ozellik": ozellik}
            pp = (price.get(code) or {}).get("pdf_page")
            if code not in out or (pp and pno == pp):
                out[code] = rec
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    print("kod", len(out), "basliksiz", sum(1 for v in out.values() if not v["baslik"]))


if __name__ == "__main__":
    main()
