#!/usr/bin/env python3
"""Pimak ailesi (Pimak, Boğaziçi, Dampak, Gastrolley) ve CSA Inox satırlarına
ürün adından `url_slug` yazar. Vitrin adresi: /shop/{dept}/{url_slug}.

Çakışma: aynı slug birden çok satırda (veya başka bir satırın kod slug'ında)
çıkarsa, çakışan her satıra ürün kodu slug'ı eklenir.
Eski kod adresleri (/shop/pisirme/70s-m173) PDP'de 301 ile yeni adrese yönlenir.

Kullanım: python scripts/apply-name-url-slugs.py [dry|apply]
"""
from __future__ import annotations

import collections
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEPT_DIR = os.path.join(ROOT, "public", "data", "dept")

PIMAK_BRANDS = {"Pimak", "Boğaziçi", "Dampak", "Gastrolley"}
PIMAK_LIST = "pimak-27-27-030426"
FOLD = str.maketrans({"ğ": "g", "ü": "u", "ş": "s", "ö": "o", "ç": "c", "ı": "i", "İ": "i",
                      "Ğ": "g", "Ü": "u", "Ş": "s", "Ö": "o", "Ç": "c"})


def fold(s: str) -> str:
    return str(s or "").translate(FOLD).lower()


def slugify(s: str, limit: int = 100) -> str:
    t = fold(s)
    t = re.sub(r"[/\\]+", "-", t)
    t = re.sub(r"[^a-z0-9+\-]+", "-", t)
    t = re.sub(r"-+", "-", t).strip("-")
    if len(t) > limit:
        cut = t[:limit]
        if "-" in cut[40:]:
            cut = cut[: cut.rfind("-")]
        t = cut.strip("-")
    return t


def sku_slug(row: dict) -> str:
    sku = str(row.get("sku") or row.get("model") or row.get("urun_kodu") or "").strip()
    sku = re.sub(r"^KEF25-", "", sku, flags=re.I)
    t = fold(sku).replace(".", "-")
    t = re.sub(r"[^a-z0-9+\-]+", "-", t)
    return re.sub(r"-+", "-", t).strip("-")[:80]


def is_target(row: dict) -> str | None:
    b = row.get("brand")
    if b in ("CSA Inox", "Karacasan"):
        return "csa"
    if b in PIMAK_BRANDS or row.get("kaynak_fiyat_listesi") == PIMAK_LIST:
        return "pimak"
    return None


def main() -> None:
    mode = sys.argv[1] if len(sys.argv) > 1 else "dry"
    files = {}
    for fp in sorted(glob.glob(os.path.join(DEPT_DIR, "*.json"))):
        with open(fp, encoding="utf-8", newline="") as f:
            text = f.read()
        files[fp] = (text, json.loads(text))

    taken = collections.Counter()  # hedef olmayan satırların mevcut adresleri
    targets = []
    for fp, (_, rows) in files.items():
        for r in rows:
            kind = is_target(r)
            if kind:
                targets.append((fp, r, kind))
            else:
                base = str(r.get("url_slug") or "").strip() or sku_slug(r)
                if base:
                    taken[base] += 1

    base_slug = {}
    for fp, r, kind in targets:
        s = slugify(r.get("name") or "")
        if kind == "csa" and not s.startswith(("csa", "karacasan")):
            s = ("karacasan-" if str(r.get("sku", "")).startswith("KRCS.") else "csa-") + s
        base_slug[id(r)] = s

    count = collections.Counter(base_slug.values())
    changed = coll = 0
    final_seen = collections.Counter()
    for fp, r, kind in targets:
        s = base_slug[id(r)]
        if count[s] > 1 or taken.get(s):
            code = sku_slug(r)
            s = f"{s}-{code}" if code and not s.endswith(code) else s
            coll += 1
        final_seen[s] += 1
        if r.get("url_slug") != s:
            changed += 1
            r["url_slug"] = s

    dup = [k for k, v in final_seen.items() if v > 1]
    print(f"hedef satir {len(targets)} degisen {changed} cakisma {coll} kalan_tekrar {len(dup)}")
    if dup:
        print(dup[:10])
    if mode != "apply":
        for fp, r, kind in targets[:6]:
            print(kind, r.get("sku"), "->", r["url_slug"])
        return
    for fp, (text, rows) in files.items():
        if not any(is_target(r) for r in rows):
            continue
        crlf = "\r\n" in text
        pretty = text.startswith("[\n") or text.startswith("[\r\n")
        body = (json.dumps(rows, ensure_ascii=False, indent=2) if pretty
                else json.dumps(rows, ensure_ascii=False, separators=(",", ":")))
        body += "\n"
        if crlf:
            body = body.replace("\n", "\r\n")
        with open(fp, "w", encoding="utf-8", newline="") as f:
            f.write(body)
        print("wrote", os.path.basename(fp))


if __name__ == "__main__":
    main()
