# -*- coding: utf-8 -*-
"""CSA/Karacasan ve Pimak ailesi fiyatlarini GUNLUK TCMB kuruyla yeniden hesaplar.

Yalnizca fiyat alanlarini ve bunlara bagli spec satirlarini gunceller
(Satış, Kur, KDV dahil). Urun adi, marka, gorsel, anahtar kelime yazilmaz.

Formuller (apply-csa-katalog.py / apply-pimak-satis-45.py ile ayni):
  CSA:   satis_eur = money(liste * 0.42 * 1.10)  ; TL = lira(lira(satis*kur) * 1.20)
  Pimak: satis_eur = money(liste * 0.55)         ; TL = lira(lira(satis*kur) * 1.20)

Kullanim:
  python scripts/refresh-csa-pimak-kur.py          # dry-run (yazmaz)
  python scripts/refresh-csa-pimak-kur.py --apply  # yazar
"""
from __future__ import annotations

import importlib.util
import json
import re
import sys
from collections import Counter
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEPT_DIR = ROOT / "public/data/dept"
CSA_PRICE = ROOT / "scripts/data/csa-fiyat.json"
PIMAK_PRICE = ROOT / "scripts/data/pimak-fiyat.json"
REPORT = ROOT / "scripts/data/kur-yenileme-raporu.json"
FAMILY = {"Pimak", "Boğaziçi", "Gastrolley"}
CODE_RE = re.compile(r"Ürün kodu:\s*([A-Za-z0-9\.\-/]+)")
PRICE_RE = re.compile(r"₺\s*([\d\.]+,\d{2})")


def load_mod(name: str, rel: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / rel)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def compact(s: str) -> str:
    s = str(s or "").upper().replace("İ", "I").replace("ı", "I").replace("O", "0")
    return re.sub(r"[^A-Z0-9]", "", s)


def parse_tl(s: str):
    m = PRICE_RE.search(s or "")
    return float(m.group(1).replace(".", "").replace(",", ".")) if m else None


def patch_specs(specs: str, satis: Decimal, kur: Decimal, fiyat: int, fmt_try) -> str:
    s = specs
    s = re.sub(r"(Satış: (?:listenin %55'i → )?)[\d\.]+( EUR)", lambda m: m.group(1) + format(satis, "f") + m.group(2), s)
    s = re.sub(r"Kur: 1 EUR = [\d\.]+ TRY", f"Kur: 1 EUR = {format(kur, 'f')} TRY", s)
    s = re.sub(r"KDV dahil: ₺[\d\.]+,\d{2}", f"KDV dahil: {fmt_try(fiyat)}", s)
    return s


def main() -> None:
    apply = "--apply" in sys.argv
    csa_mod = load_mod("csa_mod", "scripts/apply-csa-katalog.py")
    pim_mod = load_mod("pim_mod", "scripts/apply-pimak-satis-45.py")

    kur, tarih = csa_mod.fetch_kur()
    print(f"Kur: 1 EUR = {kur} TRY ({tarih})  mod={'YAZ' if apply else 'DRY-RUN'}")

    csa = {k: v for k, v in json.loads(CSA_PRICE.read_text(encoding="utf-8")).items() if not k.startswith("_")}
    pim_raw = json.loads(PIMAK_PRICE.read_text(encoding="utf-8"))
    pim_raw.pop("_meta", None)
    pim_idx = {}
    for k, v in pim_raw.items():
        pim_idx.setdefault(compact(k), v)

    stats = Counter()
    changes = []
    files = {}
    for fp in sorted(DEPT_DIR.glob("*.json")):
        raw = fp.read_text(encoding="utf-8")
        data = json.loads(raw)
        rows = data if isinstance(data, list) else data.get("items") or []
        touched = False
        for row in rows:
            m = CODE_RE.search(row.get("specs") or "")
            code = m.group(1) if m else (row.get("katalog_kodu") or row.get("sku"))
            if not code:
                continue
            old_tl = parse_tl(row.get("price", ""))
            if old_tl is None:
                continue
            if not re.fullmatch(r"₺[\d\.]+,\d{2} KDV dahil", row.get("price", "")):
                stats["atlandi_fiyat_bicimi"] += 1
                continue

            if row.get("brand") in FAMILY and pim_idx.get(compact(code)):
                liste = Decimal(str(pim_idx[compact(code)]["liste_fiyati_eur"]))
                satis = pim_mod.money(liste * pim_mod.SATIS)
                kind = "pimak"
                kdv = pim_mod.KDV
            elif code in csa:
                liste = Decimal(str(csa[code]["liste_fiyati_eur"]))
                satis = csa_mod.money(liste * csa_mod.MALIYET * csa_mod.KAR)
                kind = "csa"
                kdv = csa_mod.KDV
            else:
                continue

            net = csa_mod.lira(satis * kur)
            fiyat = csa_mod.lira(Decimal(net) * kdv)
            stats[kind] += 1
            if float(fiyat) == old_tl:
                stats[kind + "_ayni"] += 1
                continue

            stats[kind + "_degisen"] += 1
            changes.append({
                "dosya": fp.stem, "id": row.get("id"), "marka": row.get("brand"), "kod": code,
                "tur": kind, "liste_eur": float(liste), "eski_tl": old_tl, "yeni_tl": fiyat,
                "yuzde": round((fiyat - old_tl) / old_tl * 100, 3),
            })
            row["satis_fiyati_eur"] = float(satis)
            row["satis_eur_indirimli"] = float(satis)
            row["kur_eur_try"] = float(kur)
            row["fiyat_tl_net"] = net
            row["fiyat_tl"] = fiyat
            row["price"] = f"{csa_mod.fmt_try(fiyat)} KDV dahil"
            row["specs"] = patch_specs(row.get("specs") or "", satis, kur, fiyat, csa_mod.fmt_try)
            touched = True
        if touched:
            files[fp] = (data, rows)

    print("istatistik:", dict(stats))
    print("degisen urun:", len(changes))
    by_kind = Counter(c["tur"] for c in changes)
    print("tur:", dict(by_kind))
    if changes:
        ps = sorted(c["yuzde"] for c in changes)
        print(f"fark %: min {ps[0]}  medyan {ps[len(ps)//2]}  max {ps[-1]}")
    for c in changes[:8]:
        print(f"  {c['marka']:<12} {c['kod']:<22} {c['eski_tl']:>11,.0f} -> {c['yeni_tl']:>11,}  ({c['yuzde']:+.3f}%)")

    REPORT.write_text(json.dumps({"kur": str(kur), "tarih": tarih, "changes": changes}, ensure_ascii=False, indent=1), encoding="utf-8")

    if not apply:
        print("DRY-RUN: dosya yazilmadi.")
        return

    for fp, (data, rows) in files.items():
        raw = fp.read_text(encoding="utf-8")
        # Dosyanin orijinal girintisini koru
        nl = "\n" if raw.endswith("\n") else ""
        fmt = None
        for cand in ((None, (",", ":")), (2, None), (1, None), (None, None)):
            ind, sep = cand
            if json.dumps(json.loads(raw), ensure_ascii=False, indent=ind, separators=sep) + nl == raw:
                fmt = cand
                break
        if fmt is None:
            raise SystemExit(f"HATA: {fp.name} biçimi birebir tespit edilemedi, yazılmadı")
        ind, sep = fmt
        fp.write_text(json.dumps(data, ensure_ascii=False, indent=ind, separators=sep) + nl, encoding="utf-8")
        print("yazildi:", fp.name)


if __name__ == "__main__":
    main()
