# -*- coding: utf-8 -*-
"""Urun spec metinlerinden musteriye gorunmemesi gereken IC MALIYET satirlarini siler.

Silinen: katalog/bayi iskontosu, bayi net, Equsto net (kar), KEF katalog satiri,
kur/TCMB cevrimi, tedarikci referansi, kalkmis site indirimi, "daha sonra eklenecek".
Fiyat verisi (fiyat_tl, price, liste_fiyati_eur, iskonto_oran...) alanlari DEGISMEZ.
EN metinleri (products-en-by-id.json) satir hizasi tutuyorsa ayni satirlar silinir,
tutmuyorsa EN etiket regex'i ile silinir.

  python scripts/temizle-spec-ic-maliyet.py          # dry-run
  python scripts/temizle-spec-ic-maliyet.py --apply
"""
from __future__ import annotations

import glob
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EN_PATH = ROOT / "public/data/i18n/products-en-by-id.json"
REPORT = ROOT / "scripts/data/spec-ic-maliyet-temizlik-raporu.json"

TR = [
    r"^katalog %\d+ iskonto",
    r"^Bayi net \(",
    r"^KEF Katalog \d+ · liste",
    r"^Equsto net",
    r"^Kur \((USD|EUR)/TRY\)",
    r"^Satış fiyatı \(EUR",
    r"^s\.\d+[–-]\d+ %\d+ iskonto",
    r"^TCMB çevrim",
    r"^%\d+ iskonto → satış (USD|EUR)",
    r"^Satış EUR",
    r"^Para birimi: TL \(kur çevrimi yok",
    r"^Fiyat: daha sonra eklenecek",
    r"^[^:]{0,40}site indirimi:",
    r"^Yüksel referans",
    r"^Rational liste \(",
    r"^Equsto fiyatı \(%\d+ iskonto",
    r"^Katalog liste fiyatı \(EUR\)",
    r"^Satış oranı: %\d+ \(katalog listesi",
    r"^Liste \(EUR\):",
    r"^Mutbex kod: .*satis",
    r"^liste × %\d+ \(alış",
]
TR_RX = [(p, re.compile(p, re.I)) for p in TR]

EN = [
    r"^(dealer net|Equsto net|Equsto price \(%|catalog %|catalogue %|KEF Cat|Sales price \(EUR|Sale price \(EUR|"
    r"FX rate \((USD|EUR)|Source: .*list|list price \(EUR|Price: to be added|Price: will be added|"
    r"[^:]{0,50}site discount|Yüksel ref|Rational list|Sales ratio|Sale ratio|Currency: TL|TCMB|p\.\d+)",
]
EN_RX = re.compile(EN[0], re.I)


def strip_bullet(s: str) -> str:
    return s.strip().lstrip("•\t ").strip()


def tr_match(line: str):
    s = strip_bullet(line)
    for p, rx in TR_RX:
        if rx.search(s):
            return p
    return None


def detect_fmt(raw: str):
    nl = "\n" if raw.endswith("\n") else ""
    obj = json.loads(raw)
    for ind, sep in ((None, (",", ":")), (2, None), (1, None), (None, None)):
        if json.dumps(obj, ensure_ascii=False, indent=ind, separators=sep) + nl == raw:
            return ind, sep, nl
    raise SystemExit("biçim tespit edilemedi")


def main() -> None:
    apply = "--apply" in sys.argv
    stats = Counter()
    per_pat = Counter()
    en_plan = {}  # id -> ("index", [idx...]) | ("regex",)
    files = {}
    for fp in sorted(glob.glob(str(ROOT / "public/data/dept/*.json"))):
        raw = Path(fp).read_text(encoding="utf-8")
        rows = json.loads(raw)
        touched = False
        for r in rows:
            specs = r.get("specs")
            if not specs:
                continue
            lines = specs.split("\n")
            del_idx = []
            for i, l in enumerate(lines):
                p = tr_match(l)
                if p:
                    del_idx.append(i)
                    per_pat[p] += 1
            if not del_idx:
                continue
            stats["tr_urun"] += 1
            stats["tr_satir"] += len(del_idx)
            keep = [l for i, l in enumerate(lines) if i not in set(del_idx)]
            new = re.sub(r"\n{3,}", "\n\n", "\n".join(keep)).strip("\n")
            r["specs"] = new
            en_plan[r["id"]] = (len(lines), del_idx)
            touched = True
        if touched:
            files[fp] = (rows, raw)

    en_raw = EN_PATH.read_text(encoding="utf-8")
    en = json.loads(en_raw)
    by_id = en["byId"]
    for pid, (n_tr, del_idx) in en_plan.items():
        ent = by_id.get(pid)
        if not ent or not ent.get("s"):
            stats["en_kayit_yok"] += 1
            continue
        el = ent["s"].split("\n")
        if len(el) == n_tr:
            keep = [l for i, l in enumerate(el) if i not in set(del_idx)]
            stats["en_hizali"] += 1
        else:
            keep = [l for l in el if not EN_RX.search(strip_bullet(l))]
            stats["en_regex"] += 1
        ent["s"] = re.sub(r"\n{3,}", "\n\n", "\n".join(keep)).strip("\n")
    # orphan EN: TR'de olmayan ama EN'de kalan kalıplar
    left_en = Counter()
    for pid, ent in by_id.items():
        for l in (ent.get("s") or "").split("\n"):
            if EN_RX.search(strip_bullet(l)):
                left_en[re.sub(r"\d+([\.,]\d+)?", "N", l)[:70]] += 1

    print("istatistik:", dict(stats))
    for p, n in per_pat.most_common():
        print(f"  {n:5} {p}")
    print("EN'de kalan eşleşen (yetim/hizasız) satır:", sum(left_en.values()), dict(left_en.most_common(6)))
    REPORT.write_text(json.dumps({"stats": dict(stats), "kalip": dict(per_pat)}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    if not apply:
        print("DRY-RUN")
        return
    for fp, (rows, raw) in files.items():
        ind, sep, nl = detect_fmt(raw)
        Path(fp).write_text(json.dumps(rows, ensure_ascii=False, indent=ind, separators=sep) + nl, encoding="utf-8")
        print("yazildi:", Path(fp).name)
    ind, sep, nl = detect_fmt(en_raw)
    EN_PATH.write_text(json.dumps(en, ensure_ascii=False, indent=ind, separators=sep) + nl, encoding="utf-8")
    print("yazildi:", EN_PATH.name)


if __name__ == "__main__":
    main()
