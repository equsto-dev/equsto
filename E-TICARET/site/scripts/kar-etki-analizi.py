# -*- coding: utf-8 -*-
"""Tek sabit kar orani + bugunku TCMB kuru uygulanirsa fiyat etkisi (SALT OKUNUR).

Formul: fiyat_tl = lira(lira(money(liste*(1-iskonto)*(1+KAR)) * kur) * 1.20)
Her katalogun kendi alis iskontosu (`iskonto_oran`) korunur. Hicbir dosyaya yazmaz.

  python scripts/kar-etki-analizi.py            # KAR=0.10
  python scripts/kar-etki-analizi.py 0.12
"""
from __future__ import annotations

import glob
import json
import statistics
import sys
import urllib.request
import xml.etree.ElementTree as ET
from collections import defaultdict
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def fetch_kur() -> Decimal:
    raw = urllib.request.urlopen("https://www.tcmb.gov.tr/kurlar/today.xml", timeout=30).read()
    for c in ET.fromstring(raw).findall("Currency"):
        if c.get("Kod") == "EUR":
            return Decimal(c.find("BanknoteSelling").text)
    raise SystemExit("kur yok")


def lira(d: Decimal) -> int:
    return int(d.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def money(d: Decimal) -> Decimal:
    return d.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def main() -> None:
    kar = Decimal(sys.argv[1]) if len(sys.argv) > 1 else Decimal("0.10")
    kur = fetch_kur()
    print(f"KAR=%{kar*100} · kur={kur} · KDV 1.20\n")
    grp = defaultdict(list)
    skipped = defaultdict(int)
    for fp in glob.glob(str(ROOT / "public/data/dept/*.json")):
        for r in json.load(open(fp, encoding="utf-8")):
            liste = r.get("liste_fiyati_eur")
            isk = r.get("iskonto_oran")
            cur = r.get("fiyat_tl")
            src = r.get("fiyat_kaynak") or r.get("kaynak_fiyat_listesi") or "(yok)"
            if not (liste and cur and isk is not None) or r.get("fiyat_bekleniyor"):
                skipped[src] += 1
                continue
            satis = money(Decimal(str(liste)) * (1 - Decimal(str(isk)) / 100) * (1 + kar))
            new = lira(Decimal(lira(satis * kur)) * Decimal("1.20"))
            grp[src].append((cur, new, r["id"]))
    print("kaynak | n | yukselen | dusen | ayni | medyan % | min % | max %")
    tot_up = tot_dn = tot = 0
    for src, v in sorted(grp.items(), key=lambda x: -len(x[1])):
        ch = [(n - c) / c * 100 for c, n, _ in v]
        up = sum(1 for x in ch if x > 0.05)
        dn = sum(1 for x in ch if x < -0.05)
        tot += len(v)
        tot_up += up
        tot_dn += dn
        print(f"{src[:32]:32} | {len(v):5} | {up:5} | {dn:5} | {len(v)-up-dn:5} | {statistics.median(ch):+6.1f} | {min(ch):+6.1f} | {max(ch):+6.1f}")
    print(f"\nTOPLAM {tot} urun: yukselen {tot_up}, dusen {tot_dn}")
    print("hesaplanamayan (liste/iskonto yok veya fiyat bekleniyor), kaynak bazinda ilk 8:", dict(sorted(skipped.items(), key=lambda x: -x[1])[:8]))


if __name__ == "__main__":
    main()
