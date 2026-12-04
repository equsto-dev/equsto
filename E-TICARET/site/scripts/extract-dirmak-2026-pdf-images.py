#!/usr/bin/env python3
"""
Dirmak Fiyat Listesi 2026 V2 PDF'indeki ürün fotoğraflarını (şeffaf maskeli) beyaz zeminli
800x800 JPG olarak public/images/catalog/dirmak/ altına çıkarır.
Yalnızca sitedeki eski görselle eşleşmeyen yeni ürünler için kullanılır.

  python scripts/extract-dirmak-2026-pdf-images.py
"""
import io
import os
import sys

import fitz  # PyMuPDF
from PIL import Image, ImageChops

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PDF = os.path.join(ROOT, "scripts/data/dirmak/Dirmak Fiyat Listesi 2026 V2.pdf")
OUT = os.path.join(ROOT, "public/images/catalog/dirmak")

# dosya adı -> (sayfa, (x0, y0, x1, y1) PDF pt; bbox merkezi bu kutu içinde kalan en büyük görsel)
TARGETS = {
    "iek-stand": (13, (32, 492, 107, 561)),
    "dhm-50": (14, (31, 459, 215, 567)),
    "dhm-50-cr": (14, (214, 442, 387, 576)),
    "dhm-52": (14, (402, 452, 606, 574)),
    "dhm-60-cr": (14, (89, 583, 289, 721)),
    "dhm-62": (14, (316, 561, 516, 716)),
    "ism-p-35": (9, (43, 355, 106, 454)),
    "ism-p-50": (9, (42, 461, 106, 546)),
    "ism-eco": (9, (29, 606, 107, 710)),
    "ism-1600": (11, (13, 518, 99, 600)),
    "ism-200-32s-sl": (11, (18, 655, 109, 748)),
    "dfm-manuel-kucuk": (16, (116, 139, 253, 261)),
    "dfm-manuel-buyuk": (16, (372, 88, 566, 304)),
    "dfm-dijital-kucuk": (17, (98, 129, 263, 275)),
    "dfm-dijital-buyuk": (17, (329, 85, 531, 317)),
    "dlm": (18, (38, 137, 137, 257)),
    "dtm": (18, (38, 276, 137, 426)),
    "dtm-dfm-h": (18, (127, 446, 191, 571)),
    "dtm-dfm-1": (18, (434, 450, 529, 571)),
    "dtm-dfm-2": (18, (176, 594, 277, 695)),
    "dtm-dfm-3": (18, (366, 594, 464, 696)),
}


def load_rgba(doc, xref):
    info = doc.extract_image(xref)
    im = Image.open(io.BytesIO(info["image"])).convert("RGB")
    smask = info.get("smask")
    if smask:
        m = Image.open(io.BytesIO(doc.extract_image(smask)["image"])).convert("L")
        if m.size != im.size:
            m = m.resize(im.size)
        bg = Image.new("RGB", im.size, (255, 255, 255))
        bg.paste(im, mask=m)
        return bg
    return im


def trim(im):
    bg = Image.new("RGB", im.size, (255, 255, 255))
    diff = ImageChops.difference(im, bg).convert("L").point(lambda v: 255 if v > 12 else 0)
    box = diff.getbbox()
    return im.crop(box) if box else im


def pick(page, box):
    x0, y0, x1, y1 = box
    best = None
    for info in page.get_image_info(xrefs=True):
        bx0, by0, bx1, by1 = info["bbox"]
        if info["width"] < 150 or not info.get("xref"):
            continue
        if bx0 >= x0 - 3 and by0 >= y0 - 3 and bx1 <= x1 + 3 and by1 <= y1 + 3:
            area = info["width"] * info["height"]
            if best is None or area > best[0]:
                best = (area, info["xref"])
    if best:
        return best[1]
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    for info in page.get_image_info(xrefs=True):
        bx0, by0, bx1, by1 = info["bbox"]
        if info["width"] >= 150 and info.get("xref") and bx0 <= cx <= bx1 and by0 <= cy <= by1:
            return info["xref"]
    return None


def main():
    os.makedirs(OUT, exist_ok=True)
    doc = fitz.open(PDF)
    for name, (pno, box) in TARGETS.items():
        page = doc[pno - 1]
        xref = pick(page, box)
        if not xref:
            print("YOK", name, file=sys.stderr)
            continue
        im = trim(load_rgba(doc, xref))
        side = 800
        scale = min(side * 0.92 / im.width, side * 0.92 / im.height)
        im = im.resize((max(1, round(im.width * scale)), max(1, round(im.height * scale))), Image.LANCZOS)
        canvas = Image.new("RGB", (side, side), (255, 255, 255))
        canvas.paste(im, ((side - im.width) // 2, (side - im.height) // 2))
        canvas.save(os.path.join(OUT, f"dirmak-2026-{name}.jpg"), quality=88, optimize=True)
        print("OK", name)


if __name__ == "__main__":
    main()
