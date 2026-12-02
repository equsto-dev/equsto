# -*- coding: utf-8 -*-
"""Urun spec metinlerindeki serbest fiyat satirlarini TEK bicime indirir.

Hedef: fiyatin tek kaynagi `fiyat_tl` (KDV dahil). Spec icindeki eski/etiketli
fiyat satirlari (Cafemarkt -%2, vosco.com.tr, manuel fiyat, ...) kaldirilir ve
tek satir ile degistirilir:
    TR: "Fiyat (KDV dahil): ₺X"       EN: "Price (VAT incl.): ₺X"
X her zaman satirin urunundeki `fiyat_tl` degeridir (gosterilen fiyatla ayni).
Fiyati olmayan / teklif usulu urunlerde satir tamamen silinir.

Kullanim:
  python scripts/normalize-spec-fiyat-satiri.py          # dry-run
  python scripts/normalize-spec-fiyat-satiri.py --apply  # yazar
"""
from __future__ import annotations

import json
import re
import sys
from collections import Counter
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEPT_DIR = ROOT / "public/data/dept"
EN_PATH = ROOT / "public/data/i18n/products-en-by-id.json"
REPORT = ROOT / "scripts/data/spec-fiyat-normalize-raporu.json"

TR_LINE = re.compile(
    r"^(?:Equsto Cafemarkt [−-]%\d+ \(KDV dahil\)"
    r"|Equsto [−-]%\d+ \(KDV dahil\)"
    r"|Equsto manuel fiyat \(KDV dahil\)"
    r"|vosco\.com\.tr satış fiyatı \(KDV dahil\)"
    r"|Piyasa doğrulama"
    r"|Katalog liste \([^)]*vitrine KDV dahil olarak işlendi\)"
    r"): ?₺[\d\.]+(?:,\d{2})?(?: KDV dahil)?$"
)
EN_LINE = re.compile(
    r"^(?:Equsto Cafemarkt [−-]%\d+ \(VAT incl\.\)"
    r"|Equsto [−-]%\d+ \(VAT incl\.\)"
    r"|Equsto manuel fiyat \(VAT incl\.\)"
    r"|vosco\.com\.tr satış fiyatı \(VAT incl\.\)"
    r"|VAT incl\."
    r"): ?₺[\d\.]+(?:,\d{2})?$"
)
# "Piyasa doğrulama: cafemarkt ₺X" etiket/tutar arasinda ':' yok; ayri yakala
TR_PIYASA = re.compile(r"^Piyasa doğrulama: cafemarkt ₺[\d\.]+(?:,\d{2})?$")
AMT = re.compile(r"₺([\d\.]+(?:,\d{2})?)")

TR_LABEL = "Fiyat (KDV dahil)"
EN_LABEL = "Price (VAT incl.)"


def fmt_amount(x: float) -> str:
    d = Decimal(str(x)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    ip, fp = f"{d:.2f}".split(".")
    return f"₺{int(ip):,}".replace(",", ".") + f",{fp}"


def canonical(row: dict):
    """Gosterilen fiyat: fiyat_tl. Teklif/bekleyen urunde None."""
    if row.get("fiyat_bekleniyor"):
        return None
    p = str(row.get("price") or "")
    if re.search(r"teklif\s+iste|teklif\s+için", p, re.I):
        return None
    try:
        v = float(row.get("fiyat_tl"))
    except (TypeError, ValueError):
        return None
    return v if v > 0 else None


def parse_amt(line: str):
    m = AMT.search(line)
    return float(m.group(1).replace(".", "").replace(",", ".")) if m else None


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
    mism = []
    canon_by_id: dict[str, float | None] = {}
    files = {}

    for fp in sorted(DEPT_DIR.glob("*.json")):
        raw = fp.read_text(encoding="utf-8")
        rows = json.loads(raw)
        touched = False
        for row in rows:
            canon = canonical(row)
            canon_by_id[row["id"]] = canon
            specs = row.get("specs")
            if not specs:
                continue
            out, found, seen = [], 0, False
            for line in specs.split("\n"):
                s = line.strip()
                if TR_LINE.match(s) or TR_PIYASA.match(s):
                    found += 1
                    amt = parse_amt(s)
                    if canon is not None and amt is not None and abs(amt - canon) > 1:
                        mism.append({"id": row["id"], "spec": amt, "fiyat_tl": canon})
                    if canon is not None and not seen:
                        out.append(f"{TR_LABEL}: {fmt_amount(canon)}")
                        seen = True
                    continue
                out.append(line)
            if found:
                stats["tr_satir"] += found
                stats["tr_urun"] += 1
                if canon is None:
                    stats["tr_silindi_fiyatsiz"] += 1
                new_specs = "\n".join(out)
                if new_specs != specs:
                    row["specs"] = new_specs
                    touched = True
        if touched:
            files[fp] = (rows, raw)

    # EN
    en_raw = EN_PATH.read_text(encoding="utf-8")
    en = json.loads(en_raw)
    by_id = en["byId"]
    en_changed = 0
    for pid, ent in by_id.items():
        s = ent.get("s")
        if not s or "₺" not in s:
            continue
        canon = canon_by_id.get(pid, "yok")
        out, found, seen = [], 0, False
        for line in s.split("\n"):
            if EN_LINE.match(line.strip()):
                found += 1
                if canon == "yok":
                    stats["en_yetim_satir_silindi"] += 1
                elif canon is not None and not seen:
                    out.append(f"{EN_LABEL}: {fmt_amount(canon)}")
                    seen = True
                continue
            out.append(line)
        if found:
            stats["en_satir"] += found
            ent["s"] = "\n".join(out)
            en_changed += 1
    stats["en_kayit"] = en_changed

    # Kalan TL satirlari (beklenmeyen kalip) kontrolu
    left = Counter()
    for rows, _ in [(r, 0) for r, _ in files.values()]:
        for row in rows:
            for line in (row.get("specs") or "").split("\n"):
                if "₺" in line and not line.startswith(TR_LABEL):
                    left[re.sub(r"₺[\d\.,]+", "₺X", line)[:80]] += 1
    print("istatistik:", dict(stats))
    print("spec fiyatı ≠ fiyat_tl (>1 TL):", len(mism))
    for m in mism[:5]:
        print("  ", m)
    print("beklenmeyen kalan ₺ satırı (değişen dosyalarda):", dict(left.most_common(5)))
    REPORT.write_text(
        json.dumps({"stats": dict(stats), "cakisan": mism}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )

    if not apply:
        print("DRY-RUN: yazılmadı")
        return

    for fp, (rows, raw) in files.items():
        ind, sep, nl = detect_fmt(raw)
        fp.write_text(json.dumps(rows, ensure_ascii=False, indent=ind, separators=sep) + nl, encoding="utf-8")
        print("yazildi:", fp.name)
    ind, sep, nl = detect_fmt(en_raw)
    EN_PATH.write_text(json.dumps(en, ensure_ascii=False, indent=ind, separators=sep) + nl, encoding="utf-8")
    print("yazildi:", EN_PATH.name)


if __name__ == "__main__":
    main()
