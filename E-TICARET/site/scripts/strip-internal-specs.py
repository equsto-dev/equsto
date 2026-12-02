#!/usr/bin/env python3
"""Dahili fiyat/maliyet bilgisini musteriye gorunen alanlardan temizler.

`specs` metninde liste fiyati, bayi iskontosu, net alis, kar orani, kur, rakip fiyati
gibi satirlar (ve `Kaynak:` satirlari) bulunuyordu. Sayfa verisiyle herkese acik gidiyordu.
Bu script o satirlari siler; `cafemarkt_*` rakip alanlarini da kaldirir.

Sayisal alanlar (liste_fiyati_eur, satis_*, iskonto vb.) ISTEMCI TARAFI FIYAT HESABI icin
kullanildigindan burada DOKUNULMAZ.

Kullanim: python scripts/strip-internal-specs.py [dry|apply]
"""
from __future__ import annotations

import glob
import json
import os
import re
import sys
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEPT_DIR = os.path.join(ROOT, "public", "data", "dept")

INTERNAL = re.compile(
    r"^\s*[•\-]?\s*("
    r"Kaynak(?: fiyat(?: listesi)?(?: \([^)]*\))?| ürün)?"
    r"|Kur"
    r"|Liste fiyatı(?: \([^)]*\))?"
    r"|Equsto (?:satış|kar|iskonto|indirim)(?: \([^)]*\))?"
    r"|Cafemarkt[^:]*"
    r"|Hesap"
    r"|Bayi (?:iskonto|net alış)(?: \([^)]*\))?"
    r"|Formül"
    r"|Satış"
    r"|KDV dahil"
    r"|Stok"
    r"|Havale\s*/\s*EFT"
    r"|Ürün sayfası"
    r"|PDF eşleşme"
    r"|Mutbex"
    r")\s*:.*$",
    re.I,
)
BARE_SOURCE_URL = re.compile(r"^\s*https?://(?:www\.)?(?:yukselsatis|cafemarkt|mutbex|gustomarkt)[^\s]*\s*$", re.I)
DROP_FIELDS = (
    "cafemarkt_id",
    "cafemarkt_url",
    "cafemarkt_fiyat_kdv_dahil",
    "cafemarkt_fiyat_equsto_kdv_dahil",
    "cafemarkt_indirim_oran",
    "cafemarkt_image_source",
)


INTERNAL_EN = re.compile(
    r"^\s*[•\-]?\s*(Source(?: product)?|List price|Bayi net|Dealer net|FX rate|Equsto (?:price|satış|sale|indirim|kar|discount)"
    r"|Cafemarkt|Product page|Stock|Formula|Calculation|Dealer discount|Equsto discount)[^:\n]*:.*$",
    re.I,
)
MASTER = os.path.join(ROOT, "public", "data", "equsto-katalog-master.json")
EN_PATH = os.path.join(ROOT, "public", "data", "i18n", "products-en-by-id.json")


def clean_any(text: str) -> str:
    lines = [
        ln
        for ln in str(text).split("\n")
        if not INTERNAL.match(ln) and not INTERNAL_EN.match(ln) and not BARE_SOURCE_URL.match(ln)
    ]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip("\n")


def other_files(mode: str, stats: Counter) -> None:
    # EN overlay
    with open(EN_PATH, encoding="utf-8", newline="") as f:
        raw = f.read()
    en = json.loads(raw)
    ch = 0
    for rec in (en.get("byId") or {}).values():
        if isinstance(rec, dict):
            for k in ("s", "d"):
                if isinstance(rec.get(k), str):
                    ns = clean_any(rec[k])
                    if ns != rec[k]:
                        rec[k] = ns
                        ch += 1
    stats["en_overlay"] = ch
    if ch and mode == "apply":
        with open(EN_PATH, "w", encoding="utf-8", newline="") as f:
            f.write(json.dumps(en, ensure_ascii=False, separators=(",", ":")) + "\n")
    # master katalog
    with open(MASTER, encoding="utf-8", newline="") as f:
        raw = f.read()
    m = json.loads(raw)
    ch = 0
    for r in m.get("products") or []:
        for k in ("teknik_ozellikler", "aciklama"):
            if isinstance(r.get(k), str):
                ns = clean_any(r[k])
                if ns != r[k]:
                    r[k] = ns
                    ch += 1
    stats["master"] = ch
    if ch and mode == "apply":
        pretty = raw.startswith("{\n")
        with open(MASTER, "w", encoding="utf-8", newline="") as f:
            f.write(json.dumps(m, ensure_ascii=False, indent=2 if pretty else None, separators=None if pretty else (",", ":")) + "\n")


def clean(text: str) -> str:
    lines = [ln for ln in str(text).split("\n") if not INTERNAL.match(ln) and not BARE_SOURCE_URL.match(ln)]
    out = "\n".join(lines)
    out = re.sub(r"\n{3,}", "\n\n", out).strip("\n")
    return out


def main() -> None:
    mode = sys.argv[1] if len(sys.argv) > 1 else "dry"
    stats = Counter()
    for fp in sorted(glob.glob(os.path.join(DEPT_DIR, "*.json"))):
        with open(fp, encoding="utf-8", newline="") as f:
            text = f.read()
        data = json.loads(text)
        if not isinstance(data, list):
            continue
        changed = False
        for r in data:
            if not isinstance(r, dict):
                continue
            sp = r.get("specs")
            if isinstance(sp, str) and sp:
                ns = clean(sp)
                if ns != sp:
                    r["specs"] = ns
                    stats["specs"] += 1
                    changed = True
            for k in DROP_FIELDS:
                if k in r:
                    del r[k]
                    stats["alan_" + k] += 1
                    changed = True
        if changed and mode == "apply":
            crlf = "\r\n" in text
            pretty = text.startswith("[\n") or text.startswith("[\r\n")
            body = (json.dumps(data, ensure_ascii=False, indent=2) if pretty
                    else json.dumps(data, ensure_ascii=False, separators=(",", ":")))
            body += "\n"
            if crlf:
                body = body.replace("\n", "\r\n")
            with open(fp, "w", encoding="utf-8", newline="") as f:
                f.write(body)
            print("wrote", os.path.basename(fp))
    other_files(mode, stats)
    print(dict(stats))


if __name__ == "__main__":
    main()
