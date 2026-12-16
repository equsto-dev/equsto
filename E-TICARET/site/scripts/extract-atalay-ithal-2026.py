# -*- coding: utf-8 -*-
"""ATALAY 2026 İTHAL.pdf → scripts/data/atalay-ithal-2026.json

2025 sayfa aralıkları kullanılmaz. Unox bu dosyada fiyatlı çıkar ama
kod değişimi ayrı iştir; apply adımı Unox'u siteye yazmaz.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(__file__).resolve().parent / "data" / "atalay-ithal-2026.json"
PDF = Path(r"C:\D Disk\FİYAT LİSTELERİ") / "ATALAY 2026 İTHAL.pdf"

# 2026 kitap düzeni (metin taraması). 2025 aralıkları değil.
BRAND_RANGES = [
    (83, 90, "Sayl"),
    (93, 101, "Santos"),
    (103, 118, "Faema"),
    (121, 128, "Casadio"),
    (131, 135, "Animo"),
]

EURO_LINE = re.compile(r"^([\d]{1,3}(?:\.[\d]{3})+|\d+)\s*EURO\s*$", re.I)
SKIP_LINE = {
    "model",
    "fiyat",
    "kapasite",
    "voltaj",
    "güç",
    "guc",
    "frekans",
    "net ölçüler",
    "net ölçüleri",
    "net ağırlık",
    "net ağırlığı",
    "paket ölçüleri",
    "paket ağırlığı",
}


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.strip())


def compact(s: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", s.upper())


def euro_value(line: str):
    m = EURO_LINE.match(line.strip())
    if not m:
        return None
    v = float(m.group(1).replace(".", ""))
    return v if v >= 20 else None


def brand_for(page: int) -> str | None:
    for lo, hi, name in BRAND_RANGES:
        if lo <= page <= hi:
            return name
    return None


def looks_like_model(line: str) -> bool:
    s = norm(line)
    if not s or len(s) > 42:
        return False
    low = s.lower()
    if low in SKIP_LINE or low.startswith("•"):
        return False
    if euro_value(s) is not None:
        return False
    if re.search(r"\b(mm|kg|kw|rpm|hz|lt)\b", low):
        return False
    if re.search(r"\d", s) or (len(compact(s)) >= 2 and compact(s).isalpha() and len(compact(s)) <= 12):
        return True
    return False


def parse_tables(lines: list[str], page: int, brand: str) -> list[dict]:
    products = []
    i = 0
    n = len(lines)
    while i < n:
        if lines[i].lower() != "fiyat":
            i += 1
            continue
        k = i
        while k >= 0 and lines[k].lower() != "model":
            k -= 1
        if k < 0:
            i += 1
            continue
        nhead = i - k + 1
        j = i + 1
        while j < n and lines[j].lower() != "model":
            window = lines[j : j + nhead + 2]
            euro_at = None
            for t, ln in enumerate(window):
                if ln.lower() in ("model", "fiyat") and t > 0:
                    break
                if euro_value(ln) is not None:
                    euro_at = t
                    break
            if euro_at is None or euro_at == 0:
                j += 1
                continue
            model = norm(window[0])
            price = euro_value(window[euro_at])
            if looks_like_model(model) and price is not None:
                products.append(
                    {
                        "brand": brand,
                        "model": model,
                        "code": compact(model),
                        "liste_eur": price,
                        "page": page,
                    }
                )
            j += euro_at + 1
        i = j if j > i else i + 1
    return products


def main() -> None:
    if not PDF.is_file():
        raise SystemExit(f"PDF yok: {PDF}")
    doc = fitz.open(PDF)
    products = []
    seen = set()
    tokens = set()
    for idx, page in enumerate(doc):
        text = page.get_text() or ""
        lines = [norm(l) for l in text.splitlines() if norm(l)]
        for ln in lines:
            c = compact(ln)
            if 2 <= len(c) <= 24:
                tokens.add(c)
            for tok in re.findall(r"[A-Za-z0-9][A-Za-z0-9./-]{1,24}", ln):
                ct = compact(tok)
                if len(ct) >= 4:
                    tokens.add(ct)
        brand = brand_for(idx + 1)
        if not brand:
            continue
        for p in parse_tables(lines, idx + 1, brand):
            key = (p["brand"], p["code"], p["liste_eur"])
            if key in seen:
                continue
            seen.add(key)
            products.append(p)
    by = {}
    for p in products:
        by[p["brand"]] = by.get(p["brand"], 0) + 1
    OUT.write_text(
        json.dumps(
            {
                "source": str(PDF),
                "count": len(products),
                "byBrand": by,
                "formula": "liste × 0.50 × EUR × 1.20 KDV",
                "products": products,
                "tokens": sorted(tokens),
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    print("[atalay-2026]", len(products), by, "tokens", len(tokens))


if __name__ == "__main__":
    main()
