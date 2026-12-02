# -*- coding: utf-8 -*-
"""Öztiryakiler fiyatlarini tek kurala gore yeniden hesaplar.

  liste   = OZTI 2026 Fiyat Listesi (EUR)
  iskonto = urun bazinda, scripts/data/ozti-iskonto-urun.json (2025-3 xlsx)
  satis   = money(liste * (1 - iskonto) * 1.10)
  TL      = lira(lira(satis * kur) * 1.20)     kur: TCMB EUR efektif satis

Dokunulmayanlar: 2026 listesinde olmayanlar, iskontosu bos/%0 olanlar,
fiyat_kilit, "Teklif iste" (fiyat_bekleniyor) satirlari, kaynagi
ozti-fiyat-listesi-2025 olmayan Öztiryakiler satirlari.

Kullanim:
  python scripts/reprice-ozti-2026.py          # dry-run
  python scripts/reprice-ozti-2026.py --apply  # yazar
"""
from __future__ import annotations

import importlib.util
import json
import re
import sys
from collections import Counter
from decimal import Decimal
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
DEPT_DIR = ROOT / "public/data/dept"
EN_FILE = ROOT / "public/data/i18n/products-en-by-id.json"
ISKONTO_FILE = ROOT / "scripts/data/ozti-iskonto-urun.json"
LISTE_2026 = Path(r"C:\D Disk\FİYAT LİSTELERİ\ÖZTİ 2026 Fiyat Listesi.xlsx")
REPORT = ROOT / "scripts/data/ozti-2026-reprice-raporu.json"
KAYNAK = "ozti-fiyat-listesi-2025"
KAR = Decimal("1.10")
KDV = Decimal("1.20")
PRICE_FMT = re.compile(r"₺[\d\.]+,\d{2} KDV dahil")
TR_LINE = re.compile(r"Fiyat \(KDV dahil\): ₺[\d\.]+,\d{2}")
EN_LINE = re.compile(r"Price \(VAT incl\.\): ₺[\d\.]+,\d{2}")


def load_mod(name: str, rel: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / rel)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def read_liste_2026() -> dict[str, float]:
    wb = openpyxl.load_workbook(LISTE_2026, read_only=True, data_only=True)
    out: dict[str, float] = {}
    for ws in wb.worksheets:
        for row in ws.iter_rows(values_only=True):
            if len(row) < 3:
                continue
            code, price = row[0], row[2]
            if isinstance(code, str) and isinstance(price, (int, float)) and price > 0:
                out.setdefault(code.strip().upper(), float(price))
    return out


def detect_format(raw: str):
    nl = "\n" if raw.endswith("\n") else ""
    parsed = json.loads(raw)
    for ind, sep in ((None, (",", ":")), (2, None), (1, None), (None, None)):
        if json.dumps(parsed, ensure_ascii=False, indent=ind, separators=sep) + nl == raw:
            return ind, sep, nl
    return None


def main() -> None:
    apply = "--apply" in sys.argv
    csa_mod = load_mod("csa_mod", "scripts/apply-csa-katalog.py")
    money, lira, fmt_try = csa_mod.money, csa_mod.lira, csa_mod.fmt_try
    kur, tarih = csa_mod.fetch_kur()
    print(f"Kur: 1 EUR = {kur} TRY ({tarih})  mod={'YAZ' if apply else 'DRY-RUN'}")

    liste26 = read_liste_2026()
    iskonto = json.loads(ISKONTO_FILE.read_text(encoding="utf-8"))["iskonto"]
    print("2026 liste kodu:", len(liste26), " iskontolu kod:", len(iskonto))

    stats = Counter()
    changes, eksik = [], []
    new_price: dict[str, int] = {}
    files = {}
    for fp in sorted(DEPT_DIR.glob("*.json")):
        raw = fp.read_text(encoding="utf-8")
        data = json.loads(raw)
        rows = data if isinstance(data, list) else data.get("items") or []
        touched = False
        for row in rows:
            if row.get("kaynak_fiyat_listesi") != KAYNAK:
                continue
            stats["ozti_satir"] += 1
            code = str(row.get("sku") or "").strip().upper()
            if row.get("fiyat_kilit"):
                stats["atla_kilit"] += 1
                continue
            if row.get("fiyat_bekleniyor") or not PRICE_FMT.fullmatch(row.get("price") or ""):
                stats["atla_teklif_iste"] += 1
                continue
            isk = (iskonto.get(code) or {}).get("iskonto")
            if not isk:
                stats["atla_iskonto_bos"] += 1
                continue
            if code not in liste26:
                stats["atla_2026_listede_yok"] += 1
                eksik.append({"id": row["id"], "kod": code, "ad": row.get("name"), "dosya": fp.stem, "fiyat_tl": row.get("fiyat_tl")})
                continue

            liste = money(Decimal(str(liste26[code])))
            oran = Decimal(str(isk)) / 100
            alis = money(liste * (1 - oran))
            satis = money(alis * KAR)
            net = lira(satis * kur)
            fiyat = lira(Decimal(net) * KDV)
            old = row.get("fiyat_tl")
            stats["hesaplandi"] += 1
            if old == fiyat:
                stats["ayni"] += 1
            else:
                stats["degisen"] += 1
                changes.append({
                    "dosya": fp.stem, "id": row["id"], "kod": code, "iskonto": float(isk),
                    "liste_2026": float(liste), "eski_tl": old, "yeni_tl": fiyat,
                    "yuzde": round((fiyat - old) / old * 100, 2) if old else None,
                })
            new_price[row["id"]] = fiyat

            row["liste_fiyati"] = float(liste)
            row["liste_fiyati_eur"] = float(liste)
            row["alis_fiyati"] = float(alis)
            row["alis_fiyati_eur"] = float(alis)
            row["iskontolu_fiyat"] = float(alis)
            row["satis_fiyati_eur"] = float(satis)
            row["satis_eur_indirimli"] = float(satis)
            row["bayi_iskonto"] = float(oran)
            row["odeme_carpani"] = float(1 - oran)
            row["kalan_oran"] = float(1 - oran)
            row["iskonto_yuzde"] = float(isk)
            row["iskonto_oran"] = float(isk)
            row["equsto_kar_oran"] = 0.10
            row["fiyat_kaynagi"] = "ozti-fiyat-listesi-2026"
            row["kur_eur_try"] = float(kur)
            row["fiyat_tl_net"] = net
            row["fiyat_tl"] = fiyat
            row["price"] = f"{fmt_try(fiyat)} KDV dahil"
            for k in ("equsto_site_markup", "buz_makinesi_indirim_oran", "buz_makinesi_indirim_not"):
                row.pop(k, None)
            if row.get("specs"):
                row["specs"] = TR_LINE.sub(f"Fiyat (KDV dahil): {fmt_try(fiyat)}", row["specs"])
            touched = True
        if touched:
            files[fp] = (raw, data)

    print("istatistik:", dict(stats))
    if changes:
        ps = sorted(c["yuzde"] for c in changes if c["yuzde"] is not None)
        print(f"fark %: min {ps[0]}  medyan {ps[len(ps)//2]}  max {ps[-1]}  (artan {sum(p > 0 for p in ps)}, azalan {sum(p < 0 for p in ps)})")
    for c in changes[:6]:
        print(f"  {c['kod']:<20} isk {c['iskonto']:>5}  {c['eski_tl']:>10,} -> {c['yeni_tl']:>10,}  ({c['yuzde']:+.2f}%)")

    REPORT.write_text(json.dumps({
        "kur": str(kur), "tarih": tarih, "istatistik": dict(stats),
        "degisen": changes, "dokunulmadi_2026_listede_yok": eksik,
    }, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

    if not apply:
        print("DRY-RUN: dosya yazilmadi.")
        return

    for fp, (raw, data) in files.items():
        fmt = detect_format(raw)
        if fmt is None:
            raise SystemExit(f"HATA: {fp.name} biçimi tespit edilemedi, yazılmadı")
        ind, sep, nl = fmt
        fp.write_text(json.dumps(data, ensure_ascii=False, indent=ind, separators=sep) + nl, encoding="utf-8")
        print("yazildi:", fp.name)

    raw = EN_FILE.read_text(encoding="utf-8")
    fmt = detect_format(raw)
    if fmt is None:
        raise SystemExit("HATA: EN dosyası biçimi tespit edilemedi")
    en = json.loads(raw)
    n = 0
    for pid, fiyat in new_price.items():
        rec = en["byId"].get(pid)
        if rec and rec.get("s") and EN_LINE.search(rec["s"]):
            rec["s"] = EN_LINE.sub(f"Price (VAT incl.): {fmt_try(fiyat)}", rec["s"])
            n += 1
    ind, sep, nl = fmt
    EN_FILE.write_text(json.dumps(en, ensure_ascii=False, indent=ind, separators=sep) + nl, encoding="utf-8")
    print("EN fiyat satiri guncellendi:", n)


if __name__ == "__main__":
    main()
